/**
 * Motor de sincronización descentralizada de Minerva.
 *
 * Máquina de estados sobre el buzón ciego Nostr (kind 30078, un slot
 * reemplazable por registro) y blobs Blossom cifrados. Puerto inyectado
 * (store, domain, bus, relays, fetch) → testeable en Node sin navegador.
 *
 * Rondas: flush del outbox coalescido con backoff, catch-up por cursor con
 * EOSE, suscripción viva, heartbeat con changeCounter (si un par avanzó más
 * que lo visto → sync-request → sweep completo), poll de 60 s mientras la
 * pestaña es visible, y catch-up al volver de segundo plano o recuperar red.
 * La retención NIP-40 de 7 días se cubre con sweeps bajo demanda.
 */
import { finalizeEvent, generateSecretKey } from "nostr-tools";

import { decryptBytes, encryptBytes, fromBase64, toBase64 } from "../crypto.ts";
import {
  BlobNotFoundError,
  computeSha256Hex,
  downloadBlob,
  uploadBlob,
  MAX_BLOSSOM_ENCRYPTED_SIZE_BYTES,
} from "./blossom.ts";
import type { RelayState, SyncBus, SyncPhase, SyncStatus } from "./bus.ts";
import { dTagFor, deriveRoomId, sealEnvelope } from "./keys.ts";
import { ConcurrencyLimiter } from "./limiter.ts";
import { nextDelay } from "./outbox.ts";
import {
  MAILBOX_EXPIRATION_SECONDS,
  MAILBOX_KIND,
  validateIncoming,
  type BlobPointer,
  type RecordPayload,
  type ValidatedEvent,
} from "./protocol.ts";
import { RelayConnection } from "./relay.ts";
import { ReplayGuard } from "./replay.ts";
import type { ApplyOutcome, BlobPort, DomainPort, MergeCtx, SweepItem } from "./ports.ts";
import type { OutboxEntry, SyncConfig, SyncState, SyncStore } from "./store.ts";

/**
 * Envío en tiempo real: cada mutación se publica tras una ráfaga corta (así
 * un autoguardado seguido va en un solo evento) y nunca espera más del tope,
 * aunque el usuario no deje de escribir.
 */
const FLUSH_DEBOUNCE_MS = 250;
const FLUSH_DEBOUNCE_JITTER_MS = 150;
const MAX_FLUSH_WAIT_MS = 1200;
const POLL_INTERVAL_MS = 60_000;
const SWEEP_EVENT_GAP_MS = 50;
const SWEEP_BATCH_SIZE = 500;
const ABSENCE_SWEEP_MS = 3 * 24 * 3600 * 1000;
const MAX_ALIASES = 200;
const MAX_PENDING_BLOBS = 32;
const MAX_UPLOADED_HASHES = 500;

export interface EngineKeys {
  vault: CryptoKey;
  blob: CryptoKey;
  hmac: CryptoKey;
}

export interface EngineOptions {
  store: SyncStore;
  domain: DomainPort;
  bus: SyncBus;
  config: SyncConfig;
  keys: EngineKeys;
  makeRelay?: (
    url: string,
    handlers: {
      onEvent: (event: unknown) => void;
      onState: (state: RelayState) => void;
      onReconnected: () => void;
    },
  ) => RelayConnection;
  fetchImpl?: typeof fetch;
  now?: () => number;
  onDisconnected?: () => Promise<void>;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Jitter no criptográfico: solo rompe los patrones de tiempo fijos (flush
 * 1,5 s, gap de sweep 50 ms, poll 60 s) ante un observador de red. */
function jitterMs(spread: number): number {
  return Math.floor(Math.random() * spread);
}

export class SyncEngine {
  private readonly store: SyncStore;
  private readonly domain: DomainPort;
  private readonly bus: SyncBus;
  private readonly config: SyncConfig;
  private readonly keys: EngineKeys;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;
  private readonly makeRelay: NonNullable<EngineOptions["makeRelay"]>;
  private readonly onDisconnected?: EngineOptions["onDisconnected"];

  private phase: SyncPhase = "disabled";
  private roomId = "";
  private state: SyncState | null = null;
  private stateWrite: Promise<void> = Promise.resolve();
  private readonly relays = new Map<string, RelayConnection>();
  private readonly relayStates = new Map<string, RelayState>();
  private readonly replay = new ReplayGuard(8 * 24 * 3600 * 1000, 5000);
  private readonly applyQueues = new Map<string, Promise<void>>();
  private readonly blobLimiter = new ConcurrencyLimiter(1, 4);
  private readonly mailboxSk = generateSecretKey();
  private readonly blossomSk = generateSecretKey();
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private flushDueAt: number | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private flushing = false;
  private flushQueued = false;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private sweeping = false;
  private destroyed = false;
  private disconnecting = false;
  private lastError: string | null = null;
  private oldestFailedCreatedAt: number | null = null;
  private recordsBatch: { kinds: Set<string>; bookIds: Set<string> } | null = null;
  private recordsTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly visibilityHandler: () => void;
  private readonly onlineHandler: () => void;

  constructor(opts: EngineOptions) {
    this.store = opts.store;
    this.domain = opts.domain;
    this.bus = opts.bus;
    this.config = opts.config;
    this.keys = opts.keys;
    this.fetchImpl = opts.fetchImpl ?? globalThis.fetch;
    this.now = opts.now ?? (() => Date.now());
    this.onDisconnected = opts.onDisconnected;
    this.makeRelay =
      opts.makeRelay ??
      ((url, handlers) =>
        new RelayConnection(url, {
          roomId: this.roomId,
          onEvent: handlers.onEvent,
          onState: handlers.onState,
          onReconnected: handlers.onReconnected,
        }));
    this.visibilityHandler = () => {
      if (typeof document === "undefined") return;
      if (document.visibilityState === "visible") {
        void this.onWake();
        return;
      }
      // Al pasar a segundo plano se vacía el outbox: los cambios no esperan al
      // temporizador si el usuario cierra la pestaña o cambia de aplicación.
      void this.flushOutbox();
    };
    this.onlineHandler = () => void this.onWake();
  }

  // -------------------------------------------------------------------------
  // Ciclo de vida
  // -------------------------------------------------------------------------

  async start(): Promise<void> {
    if (this.destroyed || this.phase !== "disabled") return;
    this.setPhase("starting");
    this.roomId = await deriveRoomId(this.keys.hmac);
    this.state = await this.store.getState();
    this.state.disconnectedDevices ??= {};
    this.state.peers ??= {};
    if (this.destroyed) return;
    for (const url of this.config.relays) {
      const relay = this.makeRelay(url, {
        onEvent: (event) => void this.handleIncoming(event),
        onState: (state) => {
          this.relayStates.set(url, state);
          this.emitStatus();
        },
        onReconnected: () => void this.catchUp(),
      });
      this.relays.set(url, relay);
      this.relayStates.set(url, "connecting");
      relay.startLive();
    }
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", this.visibilityHandler);
    }
    if (typeof window !== "undefined") {
      window.addEventListener("online", this.onlineHandler);
    }
    this.setPhase("catch-up");
    await this.catchUp();
    if (this.destroyed) return;
    await this.publishHeartbeat();
    const lastSync = this.state.lastSyncAt ? Date.parse(this.state.lastSyncAt) : 0;
    if (!lastSync || this.now() - lastSync > ABSENCE_SWEEP_MS || this.state.sweepPending) {
      await this.sweep();
    }
    if (this.destroyed) return;
    this.setPhase("live");
    this.schedulePoll();
    this.emitStatus();
  }

  private schedulePoll(): void {
    if (this.destroyed) return;
    this.pollTimer = setTimeout(() => {
      this.pollTimer = null;
      if (this.destroyed) return;
      if (typeof document === "undefined" || document.visibilityState === "visible") {
        void this.poll();
      }
      this.schedulePoll();
    }, POLL_INTERVAL_MS + jitterMs(30000) - 15000);
  }

  stop(): void {
    this.destroyed = true;
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushDueAt = null;
    this.flushQueued = false;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    if (this.pollTimer) clearTimeout(this.pollTimer);
    if (this.recordsTimer) clearTimeout(this.recordsTimer);
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", this.visibilityHandler);
    }
    if (typeof window !== "undefined") {
      window.removeEventListener("online", this.onlineHandler);
    }
    for (const relay of this.relays.values()) relay.destroy();
    this.relays.clear();
    this.setPhase("disabled");
  }

  /** Hook del repositorio: una mutación local acaba de journalizarse. */
  onJournal(slotKey: string): void {
    if (!this.state || this.destroyed) return;
    this.state.changeCounter += 1;
    this.state.writers[slotKey] = this.config.deviceId;
    this.persistState();
    this.scheduleFlush();
    this.emitStatus();
  }

  async syncNow(): Promise<void> {
    if (this.destroyed || !this.state) return;
    await this.catchUp();
    await this.flushOutbox();
    await this.sweep(true);
    await this.publishHeartbeat();
    this.emitStatus();
  }

  async disconnectDevice(deviceId: string): Promise<void> {
    if (!this.state || this.destroyed || !Object.hasOwn(this.state.peers, deviceId)) {
      throw new Error("El dispositivo no está disponible.");
    }
    if (this.state.disconnectedDevices[deviceId]) return;
    const now = this.now();
    const sent = await this.publishEvent({
      kind: "device-disconnect",
      id: deviceId,
      targetDeviceId: deviceId,
      record: null,
      updatedAt: new Date(now).toISOString(),
      deviceId: this.config.deviceId,
      sentAt: Math.floor(now / 1000),
    });
    if (!sent) throw new Error("Ningún relay aceptó la desvinculación. Intenta de nuevo cuando haya conexión.");
    if (this.destroyed) return;
    this.state.disconnectedDevices[deviceId] = true;
    await this.persistState();
    this.emitStatus();
  }

  getStatus(): SyncStatus {
    return {
      enabled: this.phase !== "disabled",
      phase: this.phase,
      deviceName: this.config.deviceName,
      relays: [...this.relayStates.entries()].map(([url, state]) => ({ url, state })),
      lastSyncAt: this.state?.lastSyncAt ?? null,
      pendingCount: this.pendingCount,
      peers: Object.entries(this.state?.peers ?? {}).map(([deviceId, peer]) => ({
        deviceId,
        name: peer.name,
        lastSeen: peer.lastSeen,
        disconnected: this.state?.disconnectedDevices[deviceId] === true,
      })),
      lastError: this.lastError,
    };
  }

  private noteError(err: unknown): void {
    this.lastError = err instanceof Error ? err.message.slice(0, 200) : String(err).slice(0, 200);
    this.emitStatus();
  }

  private pendingCount = 0;

  private setPhase(phase: SyncPhase): void {
    this.phase = phase;
    this.emitStatus();
  }

  private emitStatus(): void {
    this.bus.emit({ type: "status", status: this.getStatus() });
  }

  private persistState(): Promise<void> {
    if (!this.state || this.destroyed) return Promise.resolve();
    const snapshot = this.state;
    const write = this.stateWrite.then(() => this.store.setState(snapshot));
    this.stateWrite = write.catch(() => undefined);
    return write;
  }

  private mergeCtx(): MergeCtx {
    return {
      deviceId: this.config.deviceId,
      writers: this.state?.writers ?? {},
      aliases: this.state?.aliases ?? {},
      blobs: this.blobPort,
      now: this.now(),
    };
  }

  // -------------------------------------------------------------------------
  // Recepción
  // -------------------------------------------------------------------------

  private async handleIncoming(raw: unknown): Promise<void> {
    if (this.destroyed || !this.state) return;
    const validated = await validateIncoming(raw, {
      roomId: this.roomId,
      vaultKey: this.keys.vault,
      hmacKey: this.keys.hmac,
      blossomServers: this.config.blossomServers,
      replay: this.replay,
      now: this.now(),
    });
    if (!validated || this.destroyed) return;
    const { payload } = validated;
    if (payload.deviceId === this.config.deviceId || this.state.disconnectedDevices[payload.deviceId]) return;

    if (payload.kind === "device-heartbeat") {
      this.handleHeartbeat(payload, validated.eventCreatedAt);
      return;
    }
    if (payload.kind === "device-disconnect") {
      try {
        await this.handleDisconnect(payload.id);
      } catch (error) {
        this.replay.release(validated.eventId);
        this.oldestFailedCreatedAt = Math.min(this.oldestFailedCreatedAt ?? Infinity, validated.eventCreatedAt);
        this.noteError(error);
      }
      return;
    }
    if (payload.kind === "sync-request") {
      if (payload.targetDeviceId === this.config.deviceId) {
        void this.handleSyncRequest(payload);
      }
      return;
    }

    const key = `${payload.kind}:${payload.id}`;
    const previous = this.applyQueues.get(key) ?? Promise.resolve();
    const next = previous
      .then(() => this.applyValidated(validated))
      .catch(() => undefined);
    this.applyQueues.set(key, next);
  }

  private async handleDisconnect(deviceId: string): Promise<void> {
    if (!this.state || this.destroyed) return;
    if (deviceId !== this.config.deviceId) {
      this.state.disconnectedDevices[deviceId] = true;
      await this.persistState();
      this.emitStatus();
      return;
    }
    if (this.disconnecting) return;
    this.disconnecting = true;
    try {
      await this.store.setConfig({ ...this.config, enabled: false });
      this.stop();
      await this.stateWrite;
      await this.onDisconnected?.();
    } finally {
      this.disconnecting = false;
    }
  }

  private handleHeartbeat(payload: RecordPayload, eventCreatedAt: number): void {
    if (!this.state) return;
    const counter = payload.changeCounter ?? 0;
    const previous = this.state.lastSeenCounters[payload.deviceId] ?? -1;
    const lastSeen = Math.min(payload.lastSeen ?? eventCreatedAt, eventCreatedAt);
    const previousPeer = this.state.peers[payload.deviceId];
    if (!previousPeer || lastSeen >= previousPeer.lastSeen) {
      this.state.peers[payload.deviceId] = { name: payload.name ?? previousPeer?.name ?? "Dispositivo", lastSeen };
    }
    this.state.lastSeenCounters[payload.deviceId] = Math.max(previous, counter);
    this.persistState();
    this.emitStatus();
    if (counter > previous && previous >= 0) {
      // El par cambió desde la última vez: pedirle su estado completo.
      void this.sendSyncRequest(payload.deviceId);
    }
    void this.retryPendingBlobs();
  }

  private readonly lastSyncRequestAt = new Map<string, number>();

  private async handleSyncRequest(payload: RecordPayload): Promise<void> {
    // Un par puede pedir sweeps completos repetidamente (cada sweep publica
    // hasta 500 eventos y re-cifra blobs): cooldown por solicitante.
    const last = this.lastSyncRequestAt.get(payload.deviceId) ?? 0;
    if (this.now() - last < 60_000) return;
    if (this.lastSyncRequestAt.size >= 64) {
      const oldest = [...this.lastSyncRequestAt.entries()].sort((a, b) => a[1] - b[1])[0];
      if (oldest) this.lastSyncRequestAt.delete(oldest[0]);
    }
    this.lastSyncRequestAt.set(payload.deviceId, this.now());
    if (payload.blobHashes && payload.blobHashes.length > 0) {
      await this.reuploadBlobs(payload.blobHashes);
    }
    await this.sweep(true);
  }

  private async applyValidated(validated: ValidatedEvent): Promise<void> {
    if (!this.state || this.destroyed) return;
    const { payload, eventId, eventCreatedAt } = validated;
    if (this.state.disconnectedDevices[payload.deviceId]) return;
    let outcome: ApplyOutcome;
    try {
      outcome = await this.domain.applyRemote(payload, this.mergeCtx());
    } catch {
      // Apply fallido: liberar la reserva para que el evento se reintente y
      // mantener el cursor por debajo de él.
      this.replay.release(eventId);
      this.oldestFailedCreatedAt =
        this.oldestFailedCreatedAt === null
          ? eventCreatedAt
          : Math.min(this.oldestFailedCreatedAt, eventCreatedAt);
      return;
    }
    this.applyStateUpdates(outcome);
    if (outcome.result === "applied") {
      this.state.writers[`${payload.kind}:${payload.id}`] = payload.deviceId;
      this.persistState();
    }
    if (outcome.republish && outcome.republish.length > 0) {
      for (const item of outcome.republish) {
        await this.journalSweepItem(item);
      }
      this.scheduleFlush();
    }
    if (outcome.result === "applied" || outcome.result === "republished") {
      this.queueRecords(outcome);
      if (outcome.toast) this.bus.emit({ type: "toast", ...outcome.toast });
      if (payload.kind === "book" || payload.kind === "shelf") {
        await this.drainPendingChildren();
      }
    }
    this.emitStatus();
  }

  /**
   * Reintenta hijos pendientes cuyo libro/estantería ya llegó. Opera sobre el
   * estado EN VIVO del motor (no relee el store: la escritura async podría
   * no haber completado y se perderían los pendientes).
   */
  private async drainPendingChildren(): Promise<void> {
    if (!this.state || this.destroyed || this.state.pendingChildren.length === 0) return;
    const pending = this.state.pendingChildren;
    const remaining: typeof pending = [];
    const cutoff = this.now() - 8 * 24 * 3600 * 1000;
    for (const item of pending) {
      if (Date.parse(item.receivedAt) < cutoff) continue;
      let payload: RecordPayload;
      try {
        payload = JSON.parse(item.payloadJson) as RecordPayload;
      } catch {
        continue;
      }
      if (this.state.disconnectedDevices[payload.deviceId]) continue;
      let outcome: ApplyOutcome;
      try {
        outcome = await this.domain.applyRemote(payload, this.mergeCtx());
      } catch {
        remaining.push(item);
        continue;
      }
      if (outcome.result === "deferred") {
        remaining.push(item);
        continue;
      }
      if (outcome.stateUpdates?.aliases || outcome.stateUpdates?.pendingBlobs) {
        this.applyStateUpdates({
          result: outcome.result,
          stateUpdates: {
            aliases: outcome.stateUpdates.aliases,
            pendingBlobs: outcome.stateUpdates.pendingBlobs,
          },
        });
      }
      if (outcome.result === "applied") {
        this.state.writers[`${payload.kind}:${payload.id}`] = payload.deviceId;
      }
      this.queueRecords(outcome);
    }
    this.state.pendingChildren = remaining.slice(-200);
    this.persistState();
  }

  private applyStateUpdates(outcome: ApplyOutcome): void {
    if (!this.state || !outcome.stateUpdates) return;
    const updates = outcome.stateUpdates;
    if (updates.aliases) {
      const aliases = { ...this.state.aliases, ...updates.aliases };
      const entries = Object.entries(aliases).slice(-MAX_ALIASES);
      this.state.aliases = Object.fromEntries(entries);
    }
    if (updates.pendingBlobs) {
      const known = new Set(this.state.pendingBlobs.map((b) => b.sha256));
      for (const blob of updates.pendingBlobs) {
        if (!known.has(blob.sha256)) this.state.pendingBlobs.push(blob);
      }
      this.state.pendingBlobs = this.state.pendingBlobs.slice(-MAX_PENDING_BLOBS);
    }
    if (updates.pendingChildren) {
      this.state.pendingChildren = [
        ...this.state.pendingChildren,
        ...updates.pendingChildren,
      ].slice(-200);
    }
    this.persistState();
  }

  private queueRecords(outcome: ApplyOutcome): void {
    if (!outcome.kinds && !outcome.bookIds) return;
    if (!this.recordsBatch) this.recordsBatch = { kinds: new Set(), bookIds: new Set() };
    for (const kind of outcome.kinds ?? []) this.recordsBatch.kinds.add(kind);
    for (const bookId of outcome.bookIds ?? []) this.recordsBatch.bookIds.add(bookId);
    if (this.recordsTimer) return;
    this.recordsTimer = setTimeout(() => {
      this.recordsTimer = null;
      const batch = this.recordsBatch;
      this.recordsBatch = null;
      if (batch) {
        this.bus.emit({
          type: "records",
          kinds: [...batch.kinds],
          bookIds: [...batch.bookIds],
        });
      }
    }, 50);
  }

  // -------------------------------------------------------------------------
  // Catch-up y sondeo
  // -------------------------------------------------------------------------

  private async catchUp(): Promise<void> {
    if (!this.state || this.destroyed) return;
    this.oldestFailedCreatedAt = null;
    const seen = new Set<string>();
    const nowSec = Math.floor(this.now() / 1000);
    // Consultas en paralelo: el arranque no suma los timeouts de cada relay.
    const results = await Promise.allSettled(
      [...this.relays.entries()].map(async ([url, relay]) => {
        const cursor = this.state?.cursors[url];
        const since = cursor === undefined ? null : Math.max(0, cursor - 120);
        const { events, complete } = await relay.query(since);
        return { url, cursor, events, complete };
      }),
    );
    for (const result of results) {
      if (result.status !== "fulfilled" || !this.state) continue;
      const { url, cursor, events, complete } = result.value;
      for (const event of events) {
        if (this.destroyed) return;
        const id = (event as { id?: string }).id;
        if (typeof id !== "string" || seen.has(id)) continue;
        seen.add(id);
        await this.handleIncoming(event);
      }
      if (this.destroyed) return;
      if (complete) {
        let next = nowSec;
        if (this.oldestFailedCreatedAt !== null) {
          next = Math.min(next, this.oldestFailedCreatedAt - 1);
        }
        this.state.cursors[url] = Math.max(cursor ?? 0, next);
      }
    }
    // Esperar a que las colas de apply terminen antes de fijar el cursor.
    await Promise.allSettled([...this.applyQueues.values()]);
    if (this.destroyed) return;
    this.state.lastSyncAt = new Date(this.now()).toISOString();
    this.persistState();
    await this.retryPendingBlobs();
    this.emitStatus();
  }

  private async poll(): Promise<void> {
    if (this.destroyed || !this.state) return;
    await this.catchUp();
    await this.flushOutbox();
    await this.publishHeartbeat();
    if (this.state.sweepPending) await this.sweep();
    await this.drainPendingChildren();
    this.emitStatus();
  }

  private async onWake(): Promise<void> {
    if (this.destroyed) return;
    for (const relay of this.relays.values()) relay.reconnectNow();
    await this.catchUp();
    await this.flushOutbox();
  }

  // -------------------------------------------------------------------------
  // Publicación: outbox, heartbeat, sweep, sync-request
  // -------------------------------------------------------------------------

  private scheduleFlush(): void {
    if (this.destroyed) return;
    const nowMs = this.now();
    // El primer cambio de una ráfaga fija el tope máximo de espera; los
    // siguientes solo reinician la ráfaga corta, nunca más allá del tope.
    if (this.flushDueAt === null) this.flushDueAt = nowMs + MAX_FLUSH_WAIT_MS;
    const burst = FLUSH_DEBOUNCE_MS + jitterMs(FLUSH_DEBOUNCE_JITTER_MS);
    const delay = Math.max(0, Math.min(burst, this.flushDueAt - nowMs));
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      this.flushDueAt = null;
      void this.flushOutbox();
    }, delay);
  }

  private async publishEvent(payload: RecordPayload): Promise<boolean> {
    if (this.destroyed) return false;
    const envelope = await sealEnvelope(payload, this.keys.vault);
    const dTag = await dTagFor(this.keys.hmac, payload.kind, payload.id);
    const nowSec = Math.floor(this.now() / 1000);
    const event = finalizeEvent(
      {
        kind: MAILBOX_KIND,
        created_at: nowSec,
        tags: [
          ["d", dTag],
          ["t", this.roomId],
          ["expiration", String(nowSec + MAILBOX_EXPIRATION_SECONDS)],
        ],
        content: JSON.stringify(envelope),
      },
      this.mailboxSk,
    );
    const results = await Promise.allSettled(
      [...this.relays.values()].map((relay) => relay.publish(event)),
    );
    return results.some((result) => result.status === "fulfilled");
  }

  /** Despierta el flush en el próximo vencimiento de backoff (máx. 60 s). */
  private scheduleRetryAt(atMs: number): void {
    if (this.destroyed) return;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    const delay = Math.max(0, Math.min(atMs - this.now(), 60_000));
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.flushOutbox();
    }, delay);
  }

  private async flushOutbox(): Promise<void> {
    if (this.destroyed || !this.state) return;
    if (this.flushing) {
      // Un cambio llegó mientras se publicaba: se reintenta al terminar en
      // lugar de esperar al sondeo de 60 s.
      this.flushQueued = true;
      return;
    }
    this.flushing = true;
    try {
      const entries = await this.store.outboxList();
      const nowMs = this.now();
      let published = 0;
      const nextAttempts: number[] = [];
      const rememberNext = (entry: OutboxEntry): void => {
        const at = Date.parse(entry.nextAttemptAt);
        if (Number.isFinite(at)) nextAttempts.push(at);
      };
      for (const entry of entries) {
        if (Date.parse(entry.nextAttemptAt) > nowMs) {
          rememberNext(entry);
          continue;
        }
        let payload: RecordPayload;
        try {
          payload = JSON.parse(entry.payloadJson) as RecordPayload;
        } catch {
          await this.store.outboxDelete(entry.slotKey);
          continue;
        }
        try {
          await this.attachBlobPointers(payload);
        } catch (err) {
          this.noteError(err);
          rememberNext(await this.bumpEntry(entry));
          continue;
        }
        payload.sentAt = Math.floor(this.now() / 1000);
        const ok = await this.publishEvent(payload).catch((err) => {
          this.noteError(err);
          return false;
        });
        if (ok) {
          await this.store.outboxDelete(entry.slotKey);
          published += 1;
          this.lastError = null;
        } else {
          rememberNext(await this.bumpEntry(entry));
        }
      }
      if (published > 0 && this.state) {
        this.state.lastSyncAt = new Date(this.now()).toISOString();
        this.persistState();
      }
      this.pendingCount = (await this.store.outboxList()).length + (this.state?.pendingBlobs.length ?? 0);
      // Un reintento con backoff no espera al sondeo: se programa solo.
      if (nextAttempts.length > 0) this.scheduleRetryAt(Math.min(...nextAttempts));
      this.emitStatus();
    } finally {
      this.flushing = false;
      if (this.flushQueued) {
        this.flushQueued = false;
        this.scheduleFlush();
      }
    }
  }

  private async bumpEntry(entry: OutboxEntry): Promise<OutboxEntry> {
    const attempts = entry.attempts + 1;
    const bumped: OutboxEntry = {
      ...entry,
      attempts,
      nextAttemptAt: new Date(this.now() + nextDelay(attempts)).toISOString(),
    };
    await this.store.outboxPut(bumped);
    return bumped;
  }

  /** Sube los blobs locales del registro y adjunta sus punteros al payload. */
  private async attachBlobPointers(payload: RecordPayload): Promise<void> {
    if (payload.deleted) return;
    if (payload.kind === "book") {
      const epub = await this.domain.getBlobBytes("book", payload.id, "epubBlob");
      if (epub) payload.epubBlob = await this.blobPort.upload(await this.blobPort.encrypt(epub));
      const cover = await this.domain.getBlobBytes("book", payload.id, "coverBlob");
      if (cover) payload.coverBlob = await this.blobPort.upload(await this.blobPort.encrypt(cover));
    } else if (payload.kind === "entity") {
      const avatar = await this.domain.getBlobBytes("entity", payload.id, "avatarBlob");
      if (avatar) payload.avatarBlob = await this.blobPort.upload(await this.blobPort.encrypt(avatar));
    }
  }

  private async journalSweepItem(item: SweepItem): Promise<void> {
    if (!this.state) return;
    const payload: RecordPayload = {
      kind: item.kind,
      id: item.id,
      bookId: item.bookId,
      record: item.record,
      deleted: item.deleted,
      deletedAt: item.deletedAt,
      updatedAt: item.updatedAt,
      deviceId: this.config.deviceId,
      sentAt: Math.floor(this.now() / 1000),
      fileHash: item.fileHash,
    };
    const entry: OutboxEntry = {
      slotKey: `${item.kind}:${item.id}`,
      kind: item.kind,
      recordId: item.id,
      payloadJson: JSON.stringify(payload),
      createdAt: new Date(this.now()).toISOString(),
      attempts: 0,
      nextAttemptAt: new Date(this.now()).toISOString(),
    };
    await this.store.outboxPut(entry);
    this.state.changeCounter += 1;
    this.state.writers[entry.slotKey] = this.config.deviceId;
    this.persistState();
  }

  private async publishHeartbeat(): Promise<void> {
    if (!this.state || this.destroyed) return;
    const nowSec = Math.floor(this.now() / 1000);
    await this.publishEvent({
      kind: "device-heartbeat",
      id: this.config.deviceId,
      record: null,
      updatedAt: new Date(this.now()).toISOString(),
      deviceId: this.config.deviceId,
      sentAt: nowSec,
      changeCounter: this.state.changeCounter,
      name: this.config.deviceName,
      lastSeen: nowSec,
    }).catch(() => false);
  }

  private async sendSyncRequest(targetDeviceId: string, blobHashes?: string[]): Promise<void> {
    const nowSec = Math.floor(this.now() / 1000);
    await this.publishEvent({
      kind: "sync-request",
      id: this.config.deviceId,
      record: null,
      updatedAt: new Date(this.now()).toISOString(),
      deviceId: this.config.deviceId,
      sentAt: nowSec,
      targetDeviceId,
      blobHashes,
    }).catch(() => false);
  }

  /** Sweep completo del estado local (bajo demanda o por retención). */
  private async sweep(force = false): Promise<void> {
    if (this.sweeping || this.destroyed || !this.state) return;
    this.sweeping = true;
    try {
      const items = await this.domain.collectSweep(this.config.deviceId);
      const tombstones = await this.store.tombstoneList();
      const tombItems: SweepItem[] = tombstones.map((tombstone) => ({
        kind: tombstone.kind as SweepItem["kind"],
        id: tombstone.recordId,
        bookId: tombstone.bookId ?? undefined,
        record: null,
        deleted: true,
        deletedAt: tombstone.deletedAt,
        updatedAt: tombstone.deletedAt,
        blobJobs: [],
      }));
      // Tombstones primero: los borrados se propagan antes que las altas,
      // evitando alias/dedupes contra registros que están a punto de borrarse.
      const all = [...tombItems, ...items];
      const offset = force ? 0 : this.state.sweepOffset;
      const batch = all.slice(offset, offset + SWEEP_BATCH_SIZE);
      for (const item of batch) {
        if (this.destroyed) break;
        const payload: RecordPayload = {
          kind: item.kind,
          id: item.id,
          bookId: item.bookId,
          record: item.record,
          deleted: item.deleted,
          deletedAt: item.deletedAt,
          updatedAt: item.updatedAt,
          deviceId: this.config.deviceId,
          sentAt: Math.floor(this.now() / 1000),
          fileHash: item.fileHash,
        };
        try {
          for (const job of item.blobJobs) {
            payload[job.field] = await this.blobPort.upload(await this.blobPort.encrypt(job.bytes));
          }
          await this.publishEvent(payload);
        } catch {
          // Un registro problemático no detiene el sweep entero.
        }
        await sleep(SWEEP_EVENT_GAP_MS + jitterMs(100));
      }
      const nextOffset = offset + batch.length;
      this.state.sweepOffset = nextOffset >= all.length ? 0 : nextOffset;
      this.state.sweepPending = nextOffset < all.length;
      this.state.lastSyncAt = new Date(this.now()).toISOString();
      this.persistState();
      this.emitStatus();
    } finally {
      this.sweeping = false;
    }
  }

  // -------------------------------------------------------------------------
  // Blobs
  // -------------------------------------------------------------------------

  private readonly blobPort: BlobPort = {
    download: (pointer: BlobPointer) =>
      this.blobLimiter.run(() =>
        downloadBlob(
          pointer.sha256,
          pointer.server,
          this.config.blossomServers,
          computeSha256Hex,
          30000,
          MAX_BLOSSOM_ENCRYPTED_SIZE_BYTES,
          pointer.size,
          this.fetchImpl,
        ),
      ),
    decrypt: async (packed: Uint8Array) => {
      if (packed.length < 28) throw new Error("Blob cifrado demasiado corto.");
      return decryptBytes(packed.slice(12), toBase64(packed.slice(0, 12)), this.keys.blob);
    },
    encrypt: async (data: Uint8Array) => {
      const { ciphertext, iv } = await encryptBytes(data, this.keys.blob);
      const ivBytes = fromBase64(iv);
      const packed = new Uint8Array(ivBytes.length + ciphertext.length);
      packed.set(ivBytes, 0);
      packed.set(ciphertext, ivBytes.length);
      return packed;
    },
    upload: (packed: Uint8Array) =>
      this.blobLimiter.run(async () => {
        const sha256 = await computeSha256Hex(packed);
        const cached = this.state?.uploadedHashes[sha256];
        if (cached) {
          return { sha256, size: cached.size, server: cached.server };
        }
        const result = await uploadBlob(
          packed,
          sha256,
          this.config.blossomServers,
          this.blossomSk,
          45000,
          this.fetchImpl,
        );
        if (this.state) {
          this.state.uploadedHashes[sha256] = {
            server: result.serverUrl,
            size: result.size,
            at: new Date(this.now()).toISOString(),
          };
          const entries = Object.entries(this.state.uploadedHashes);
          if (entries.length > MAX_UPLOADED_HASHES) {
            entries.sort((a, b) => a[1].at.localeCompare(b[1].at));
            this.state.uploadedHashes = Object.fromEntries(
              entries.slice(entries.length - MAX_UPLOADED_HASHES),
            );
          }
          this.persistState();
        }
        return { sha256, size: result.size, server: result.serverUrl };
      }),
  };

  private async retryPendingBlobs(): Promise<void> {
    if (!this.state || this.destroyed) return;
    if (this.state.pendingBlobs.length === 0) return;
    const remaining: typeof this.state.pendingBlobs = [];
    for (const pending of this.state.pendingBlobs) {
      let payload: RecordPayload;
      try {
        payload = JSON.parse(pending.payloadJson) as RecordPayload;
      } catch {
        continue;
      }
      if (this.state.disconnectedDevices[payload.deviceId]) continue;
      try {
        const packed = await this.blobPort.download({
          sha256: pending.sha256,
          size: pending.size,
          server: pending.server,
        });
        const bytes = await this.blobPort.decrypt(packed);
        if (this.destroyed || this.state.disconnectedDevices[payload.deviceId]) continue;
        const ctx: MergeCtx = {
          ...this.mergeCtx(),
          preloadedBlobs: { [pending.field]: bytes },
        };
        const outcome = await this.domain.applyRemote(payload, ctx);
        this.applyStateUpdates(outcome);
        if (outcome.result !== "deferred") {
          this.queueRecords(outcome);
          continue;
        }
        remaining.push(pending);
      } catch (err: unknown) {
        remaining.push(pending);
        if (err instanceof BlobNotFoundError) {
          const peer = Object.entries(this.state.peers)
            .filter(([id]) => !this.state?.disconnectedDevices[id])
            .sort((a, b) => b[1].lastSeen - a[1].lastSeen)[0];
          if (peer) void this.sendSyncRequest(peer[0], [pending.sha256]);
        }
      }
    }
    this.state.pendingBlobs = remaining;
    this.persistState();
  }

  private async reuploadBlobs(hashes: string[]): Promise<void> {
    if (!this.state) return;
    for (const hash of hashes) {
      const entry = Object.entries(this.state.uploadedHashes).find(([sha]) => sha === hash);
      if (!entry) continue;
      // Buscar el registro local que referencia este blob y re-subirlo.
      const items = await this.domain.collectSweep(this.config.deviceId);
      for (const item of items) {
        for (const job of item.blobJobs) {
          const packed = await this.blobPort.encrypt(job.bytes).catch(() => null);
          if (!packed) continue;
          const sha = await computeSha256Hex(packed);
          if (sha !== hash) continue;
          delete this.state.uploadedHashes[hash];
          await this.blobPort.upload(packed).catch(() => undefined);
          await this.journalSweepItem(item);
        }
      }
    }
    this.scheduleFlush();
  }
}
