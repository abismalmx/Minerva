/**
 * Motor de sincronización con puertos inyectados: relays falsos, domain
 * falso, crypto y protocolo reales. Verifica flush, recepción, eco propio,
 * heartbeat→sync-request→sweep y backoff del outbox.
 * npm run test:sync-engine
 */
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { finalizeEvent, generateSecretKey } from "nostr-tools";

import { randomBytes } from "../crypto.ts";
import { SyncBus } from "./bus.ts";
import { SyncEngine } from "./engine.ts";
import { dTagFor, deriveBlobKey, deriveHmacKey, deriveRoomId, deriveVaultKey, openEnvelope, sealEnvelope } from "./keys.ts";
import { MAILBOX_EXPIRATION_SECONDS, type RecordPayload } from "./protocol.ts";
import type { RelayConnection } from "./relay.ts";
import type { ApplyOutcome, DomainPort, MergeCtx, SweepItem } from "./ports.ts";
import { MemorySyncStore, type SyncConfig } from "./store.ts";

Object.defineProperty(globalThis, "crypto", { value: webcrypto, configurable: true });

const PASSWORD = "contraseña-de-prueba-del-motor";
const SALT = randomBytes(16);
const DEVICE_A = `dev-${"a".repeat(32)}`;
const DEVICE_B = `dev-${"b".repeat(32)}`;

class FakeRelay {
  published: { id: string; content: string; tags: string[][] }[] = [];
  backlog: unknown[] = [];
  handlers: { onEvent: (e: unknown) => void; onState: (s: string) => void; onReconnected: () => void };
  failPublish = false;
  constructor(handlers: FakeRelay["handlers"]) {
    this.handlers = handlers;
  }
  startLive(): void {}
  reconnectNow(): void {}
  destroy(): void {}
  async query(): Promise<{ events: unknown[]; complete: boolean }> {
    return { events: this.backlog, complete: true };
  }
  async publish(event: { id: string; content: string; tags: string[][] }): Promise<void> {
    if (this.failPublish) throw new Error("relay caído");
    this.published.push(event);
  }
}

class FakeDomain implements DomainPort {
  applied: RecordPayload[] = [];
  sweepItems: SweepItem[] = [];
  async applyRemote(payload: RecordPayload): Promise<ApplyOutcome> {
    this.applied.push(payload);
    return { result: "applied", kinds: [payload.kind], bookIds: payload.bookId ? [payload.bookId] : [] };
  }
  async collectSweep(): Promise<SweepItem[]> {
    return this.sweepItems;
  }
  async getBlobBytes(): Promise<Uint8Array | null> {
    return null;
  }
  async drainPending(_ctx: MergeCtx): Promise<ApplyOutcome[]> {
    return [];
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function run() {
  const keys = {
    vault: await deriveVaultKey(PASSWORD, SALT),
    blob: await deriveBlobKey(PASSWORD, SALT),
    hmac: await deriveHmacKey(PASSWORD, SALT),
  };
  const roomId = await deriveRoomId(keys.hmac);
  const store = new MemorySyncStore();
  const config: SyncConfig = {
    v: 1,
    saltB64: Buffer.from(SALT).toString("base64"),
    deviceId: DEVICE_A,
    deviceName: "Equipo A",
    relays: ["wss://relay.falso"],
    blossomServers: ["https://nostr.download"],
    enabled: true,
    check: "0".repeat(16),
  };
  await store.setConfig(config);
  const domain = new FakeDomain();
  const bus = new SyncBus();
  const relays: FakeRelay[] = [];
  const engine = new SyncEngine({
    store,
    domain,
    bus,
    config,
    keys,
    makeRelay: (_url, handlers) => {
      const relay = new FakeRelay(handlers);
      relays.push(relay);
      return relay as unknown as RelayConnection;
    },
  });

  async function makeRemoteEvent(payload: RecordPayload, sk = generateSecretKey()) {
    const envelope = await sealEnvelope(payload, keys.vault);
    const dTag = await dTagFor(keys.hmac, payload.kind, payload.id);
    const nowSec = Math.floor(Date.now() / 1000);
    return finalizeEvent(
      {
        kind: 30078,
        created_at: nowSec,
        tags: [
          ["d", dTag],
          ["t", roomId],
          ["expiration", String(nowSec + MAILBOX_EXPIRATION_SECONDS)],
        ],
        content: JSON.stringify(envelope),
      },
      sk,
    );
  }

  function basePayload(overrides: Partial<RecordPayload> = {}): RecordPayload {
    return {
      kind: "note",
      id: "nota-remota-1",
      bookId: "libro-1",
      record: { content: "hola desde B" },
      updatedAt: new Date().toISOString(),
      deviceId: DEVICE_B,
      sentAt: Math.floor(Date.now() / 1000),
      ...overrides,
    };
  }

  // Arranque: fase live y heartbeat publicado.
  await engine.start();
  assert.equal(engine.getStatus().phase, "live");
  assert.ok(relays[0].published.length >= 1, "heartbeat publicado");
  const heartbeatEnv = JSON.parse(relays[0].published[0].content);
  const heartbeat = (await openEnvelope(heartbeatEnv, keys.vault)) as RecordPayload;
  assert.equal(heartbeat.kind, "device-heartbeat");
  assert.equal(heartbeat.deviceId, DEVICE_A);

  // Outbox: journal + flush publica y vacía.
  const notePayload = basePayload({ kind: "note", id: "nota-local-1", deviceId: DEVICE_A });
  await store.outboxPut({
    slotKey: "note:nota-local-1",
    kind: "note",
    recordId: "nota-local-1",
    payloadJson: JSON.stringify(notePayload),
    createdAt: new Date().toISOString(),
    attempts: 0,
    nextAttemptAt: new Date().toISOString(),
  });
  engine.onJournal("note:nota-local-1");
  await engine.syncNow();
  assert.equal((await store.outboxList()).length, 0, "outbox vaciado tras publicar");
  const noteEvents = relays[0].published.filter((e) => e.tags.some((t) => t[0] === "d"));
  assert.ok(noteEvents.length >= 2);

  // Tiempo real: una mutación journalizada se publica sola, sin pulsar nada.
  await store.outboxPut({
    slotKey: "note:nota-tiempo-real",
    kind: "note",
    recordId: "nota-tiempo-real",
    payloadJson: JSON.stringify(
      basePayload({ id: "nota-tiempo-real", deviceId: DEVICE_A, record: { content: "tecla" } }),
    ),
    createdAt: new Date().toISOString(),
    attempts: 0,
    nextAttemptAt: new Date().toISOString(),
  });
  const autoStartedAt = Date.now();
  engine.onJournal("note:nota-tiempo-real");
  while (Date.now() - autoStartedAt < 3000) {
    if ((await store.outboxList()).length === 0) break;
    await sleep(40);
  }
  const autoElapsed = Date.now() - autoStartedAt;
  assert.equal((await store.outboxList()).length, 0, "flush automático sin sincronizar a mano");
  assert.ok(autoElapsed < 1500, `publicado en ${autoElapsed} ms (esperado < 1500)`);

  // Recepción válida → applyRemote; eco propio → ignorado.
  const remote = await makeRemoteEvent(basePayload());
  relays[0].handlers.onEvent(remote);
  await sleep(80);
  assert.equal(domain.applied.length, 1, "evento remoto aplicado");
  assert.equal(domain.applied[0].id, "nota-remota-1");
  const state = await store.getState();
  assert.equal(state.writers["note:nota-remota-1"], DEVICE_B);

  const echo = await makeRemoteEvent(basePayload({ id: "nota-eco", deviceId: DEVICE_A }));
  relays[0].handlers.onEvent(echo);
  await sleep(80);
  assert.equal(domain.applied.length, 1, "eco propio ignorado");

  // Replay del mismo evento → no se reaplica.
  relays[0].handlers.onEvent(remote);
  await sleep(80);
  assert.equal(domain.applied.length, 1, "replay ignorado");

  // Evento con firma inválida → descartado.
  const badSig = { ...(await makeRemoteEvent(basePayload({ id: "nota-mala" }))), sig: "f".repeat(128) };
  relays[0].handlers.onEvent(JSON.parse(JSON.stringify(badSig)));
  await sleep(80);
  assert.equal(domain.applied.length, 1, "firma inválida descartada");

  // Heartbeat de B: primero registra, segundo con counter mayor → sync-request.
  const hb1 = await makeRemoteEvent(basePayload({
    kind: "device-heartbeat", id: DEVICE_B, record: null, changeCounter: 3, name: "Equipo B", lastSeen: Math.floor(Date.now() / 1000),
  }));
  relays[0].handlers.onEvent(hb1);
  await sleep(80);
  const hb2 = await makeRemoteEvent(basePayload({
    kind: "device-heartbeat", id: DEVICE_B, record: null, changeCounter: 7, name: "Equipo B", lastSeen: Math.floor(Date.now() / 1000),
  }));
  relays[0].handlers.onEvent(hb2);
  await sleep(120);
  const requests: RecordPayload[] = [];
  for (const event of relays[0].published) {
    const payload = (await openEnvelope(JSON.parse(event.content), keys.vault)) as RecordPayload;
    if (payload.kind === "sync-request") requests.push(payload);
  }
  assert.ok(requests.some((r) => r.targetDeviceId === DEVICE_B), "sync-request enviado a B");
  assert.equal(engine.getStatus().peers[0]?.name, "Equipo B");

  // sync-request dirigido a A → sweep del estado local.
  domain.sweepItems = [
    { kind: "shelf", id: "estante-1", record: { name: "Filosofía" }, updatedAt: new Date().toISOString(), blobJobs: [] },
  ];
  const request = await makeRemoteEvent(basePayload({
    kind: "sync-request", id: DEVICE_B, record: null, targetDeviceId: DEVICE_A,
  }));
  relays[0].handlers.onEvent(request);
  await sleep(200);
  const swept: RecordPayload[] = [];
  for (const event of relays[0].published) {
    const payload = (await openEnvelope(JSON.parse(event.content), keys.vault)) as RecordPayload;
    if (payload.kind === "shelf" && payload.id === "estante-1") swept.push(payload);
  }
  assert.ok(swept.length >= 1, "sweep publicó el estante local");

  // Backoff: relay que falla → attempts sube y nextAttemptAt se pospone.
  relays[0].failPublish = true;
  await store.outboxPut({
    slotKey: "note:nota-fallida",
    kind: "note",
    recordId: "nota-fallida",
    payloadJson: JSON.stringify(basePayload({ id: "nota-fallida", deviceId: DEVICE_A })),
    createdAt: new Date().toISOString(),
    attempts: 0,
    nextAttemptAt: new Date().toISOString(),
  });
  await engine.syncNow();
  const failed = (await store.outboxList()).find((e) => e.slotKey === "note:nota-fallida");
  assert.ok(failed, "entrada fallida retenida");
  assert.equal(failed.attempts, 1);
  assert.ok(Date.parse(failed.nextAttemptAt) > Date.now(), "reintento pospuesto");
  relays[0].failPublish = false;

  // Tombstone remoto llega al domain.
  const tomb = await makeRemoteEvent(basePayload({
    id: "nota-borrada", deleted: true, record: null, deletedAt: new Date().toISOString(),
  }));
  relays[0].handlers.onEvent(tomb);
  await sleep(80);
  assert.ok(domain.applied.some((p) => p.id === "nota-borrada" && p.deleted === true));

  const oldHeartbeat = await makeRemoteEvent(basePayload({
    kind: "device-heartbeat", id: DEVICE_B, record: null, changeCounter: 7,
    name: "Nombre anterior", lastSeen: Math.floor(Date.now() / 1000) - 3600,
  }));
  relays[0].handlers.onEvent(oldHeartbeat);
  await sleep(80);
  assert.equal((await store.getState()).peers[DEVICE_B]?.name, "Equipo B");

  relays[0].failPublish = true;
  await assert.rejects(engine.disconnectDevice(DEVICE_B), /Ningún relay/);
  assert.equal(engine.getStatus().peers[0]?.disconnected, false);
  relays[0].failPublish = false;
  await engine.disconnectDevice(DEVICE_B);
  const disconnect = relays[0].published.at(-1);
  assert.ok(disconnect);
  const command = (await openEnvelope(JSON.parse(disconnect.content), keys.vault)) as RecordPayload;
  assert.equal(command.kind, "device-disconnect");
  assert.equal(command.targetDeviceId, DEVICE_B);
  assert.equal((await store.getState()).disconnectedDevices[DEVICE_B], true);

  engine.stop();
  assert.equal(engine.getStatus().phase, "disabled");

  const queuedUpdate = await makeRemoteEvent(basePayload({ id: "nota-de-dispositivo-bloqueado" }));
  const restarted = new SyncEngine({
    store, domain, bus, config, keys,
    makeRelay: (_url, handlers) => {
      const relay = new FakeRelay(handlers);
      relay.backlog = [queuedUpdate];
      return relay as unknown as RelayConnection;
    },
  });
  await restarted.start();
  assert.equal(restarted.getStatus().peers[0]?.disconnected, true);
  assert.ok(!domain.applied.some((entry) => entry.id === "nota-de-dispositivo-bloqueado"));
  restarted.stop();

  const offlineStore = new MemorySyncStore();
  const offlineConfig = { ...config, deviceId: DEVICE_B, deviceName: "Equipo B" };
  await offlineStore.setConfig(offlineConfig);
  let disconnected = false;
  const offlineEngine = new SyncEngine({
    store: offlineStore, domain: new FakeDomain(), bus, config: offlineConfig, keys,
    onDisconnected: async () => { disconnected = true; },
    makeRelay: (_url, handlers) => {
      const relay = new FakeRelay(handlers);
      relay.backlog = [disconnect];
      return relay as unknown as RelayConnection;
    },
  });
  await offlineEngine.start();
  assert.equal(disconnected, true, "B aplica la orden al reconectar.");
  assert.equal((await offlineStore.getConfig())?.enabled, false);
  assert.equal(offlineEngine.getStatus().phase, "disabled");
  assert.equal((await store.getConfig())?.enabled, true, "A sigue sincronizando.");
  console.log("✔ sync/engine: sincronización y desvinculación verificadas.");
}

run().catch((error: unknown) => {
  console.error("✖ Fallo en sync/engine:", error);
  process.exit(1);
});
