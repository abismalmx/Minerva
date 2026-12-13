/**
 * Cableado browser del motor de sincronización: arranca al boot si está
 * activada, expone activar/unir/desbloquear/olvidar/sincronizar-ahora y el
 * código de vinculación. Memoizado e idempotente (StrictMode-safe).
 *
 * La contraseña maestra nunca se persiste: solo las CryptoKey no
 * extractables (llavero IDB). Si el entorno no puede clonarlas, el motor
 * funciona con claves de sesión y el boot queda en `needs-password`.
 */
import { randomBytes } from "../crypto.ts";
import { isTauri } from "../platform.ts";
import * as webDb from "../web-db.ts";
import { SyncBus, type SyncStatus } from "./bus.ts";
import { SyncEngine, type EngineKeys } from "./engine.ts";
import {
  deriveBlobKey,
  deriveHmacKey,
  deriveVaultKey,
  fromBase64,
  generateDeviceId,
  pairingCheck,
  toBase64,
} from "./keys.ts";
import { decodePairing, encodePairing, normalizeRelayList, normalizeServerList } from "./pairing.ts";
import { clearSyncContext, domainPort, setSyncContext } from "./repo.ts";
import { emptySyncState, type SyncConfig, type SyncStore } from "./store.ts";
import { TauriSyncStore } from "./tauri-store.ts";
import { WebSyncStore } from "./web-store.ts";

/** Relays verificados en vivo desde este equipo (2026-11-18). */
export const DEFAULT_RELAYS = [
  "wss://nos.lol",
  "wss://nostr.mom",
  "wss://relay.snort.social",
  "wss://relay.primal.net",
];
/**
 * Servidores Blossom gratuitos abiertos verificados en vivo (kind 24242,
 * roundtrip anónimo 64 B y 1 MB): nostr.download y blssm.us (2026-11-18),
 * blossom.yakihonne.com (2026-11-18, descubierto vía listas BUD-03 kind
 * 10063 publicadas en relays). El resto del ecosistema probeado exige
 * allowlist/suscripción o es media-only; la lista sigue siendo configurable.
 */
export const DEFAULT_BLOSSOM = [
  "https://nostr.download",
  "https://blssm.us",
  "https://blossom.yakihonne.com",
];

export const syncBus = new SyncBus();

let store: SyncStore | null = null;
let engine: SyncEngine | null = null;
let currentKeys: EngineKeys | null = null;
let bootPromise: Promise<void> | null = null;
let disabledStatus: SyncStatus = {
  enabled: false,
  phase: "disabled",
  deviceName: "",
  relays: [],
  lastSyncAt: null,
  pendingCount: 0,
  peers: [],
  lastError: null,
};

function getStore(): SyncStore {
  if (!store) store = isTauri ? new TauriSyncStore() : new WebSyncStore();
  return store;
}

export function getStatus(): SyncStatus {
  return engine?.getStatus() ?? disabledStatus;
}

function emitStatus(): void {
  syncBus.emit({ type: "status", status: getStatus() });
}

async function startEngine(config: SyncConfig, keys: EngineKeys): Promise<void> {
  currentKeys = keys;
  const next = new SyncEngine({
    store: getStore(),
    domain: domainPort,
    bus: syncBus,
    config,
    keys,
    onDisconnected: async () => {
      if (engine !== next) return;
      await forgetSync();
      syncBus.emit({
        type: "toast",
        tone: "info",
        message: "Este dispositivo fue desvinculado. Sus libros y notas siguen disponibles.",
      });
    },
  });
  engine = next;
  setSyncContext({
    store: getStore(),
    deviceId: config.deviceId,
    onJournal: (slotKey) => engine?.onJournal(slotKey),
  });
  await next.start();
}

/** Arranque perezoso: solo toca red si la sincronización está activada. */
export function bootstrapSync(): Promise<void> {
  if (!bootPromise) {
    bootPromise = (async () => {
      if (!isTauri) await webDb.ensureReady();
      const config = await getStore().getConfig();
      if (!config) return;
      disabledStatus = { ...disabledStatus, deviceName: config.deviceName };
      if (!config.enabled) return;
      const vault = await getStore().getKey("vault");
      const blob = await getStore().getKey("blob");
      const hmac = await getStore().getKey("hmac");
      if (!vault || !blob || !hmac) {
        disabledStatus = {
          ...disabledStatus,
          enabled: true,
          phase: "needs-password",
          deviceName: config.deviceName,
        };
        emitStatus();
        return;
      }
      await startEngine(config, { vault, blob, hmac });
    })().catch(() => {
      bootPromise = null;
    });
  }
  return bootPromise;
}

async function persistKeys(keys: EngineKeys): Promise<void> {
  const s = getStore();
  await s.putKey("vault", keys.vault);
  await s.putKey("blob", keys.blob);
  await s.putKey("hmac", keys.hmac);
}

export interface EnableOptions {
  deviceName: string;
  password: string;
  relays?: string[];
  blossom?: string[];
}

/** Primer dispositivo: genera sal e identidad, activa y publica el estado. */
export async function enableSync(opts: EnableOptions): Promise<void> {
  if (!opts.password || opts.password.length < 8) {
    throw new Error("La contraseña maestra necesita al menos 8 caracteres.");
  }
  const salt = randomBytes(16);
  const keys: EngineKeys = {
    vault: await deriveVaultKey(opts.password, salt),
    blob: await deriveBlobKey(opts.password, salt),
    hmac: await deriveHmacKey(opts.password, salt),
  };
  const relays = normalizeRelayList(opts.relays ?? DEFAULT_RELAYS);
  const blossom = normalizeServerList(opts.blossom ?? DEFAULT_BLOSSOM);
  if (relays.length === 0) throw new Error("Añade al menos un relay wss:// válido.");
  if (blossom.length === 0) throw new Error("Añade al menos un servidor Blossom https:// válido.");
  const config: SyncConfig = {
    v: 1,
    saltB64: toBase64(salt),
    deviceId: generateDeviceId(),
    deviceName: opts.deviceName.trim() || "Mi equipo",
    relays,
    blossomServers: blossom,
    enabled: true,
    check: await pairingCheck(keys.hmac),
  };
  const s = getStore();
  await persistKeys(keys);
  await s.setConfig(config);
  await s.setState(emptySyncState());
  // start() ya hace catch-up + heartbeat + sweep inicial (lastSyncAt null).
  await startEngine(config, keys);
  if (typeof navigator !== "undefined" && navigator.storage?.persist) {
    navigator.storage.persist().catch(() => undefined);
  }
}

export interface JoinOptions {
  pairing: string;
  password: string;
  deviceName: string;
}

/** Dispositivo que se une: verifica la contraseña offline contra el check. */
export async function joinSync(opts: JoinOptions): Promise<void> {
  const payload = decodePairing(opts.pairing);
  const salt = fromBase64(payload.salt);
  const hmac = await deriveHmacKey(opts.password, salt);
  const check = await pairingCheck(hmac);
  if (check !== payload.check) {
    throw new Error("La contraseña no coincide con este código de vinculación.");
  }
  const keys: EngineKeys = {
    vault: await deriveVaultKey(opts.password, salt),
    blob: await deriveBlobKey(opts.password, salt),
    hmac,
  };
  const config: SyncConfig = {
    v: 1,
    saltB64: payload.salt,
    deviceId: generateDeviceId(),
    deviceName: opts.deviceName.trim() || "Mi equipo",
    relays: payload.relays,
    blossomServers: payload.blossom,
    enabled: true,
    check: payload.check,
  };
  const s = getStore();
  await persistKeys(keys);
  await s.setConfig(config);
  await s.setState(emptySyncState());
  await startEngine(config, keys);
  if (typeof navigator !== "undefined" && navigator.storage?.persist) {
    navigator.storage.persist().catch(() => undefined);
  }
}

/** Desbloqueo por sesión cuando el llavero no pudo persistir las claves. */
export async function unlockSync(password: string): Promise<void> {
  const config = await getStore().getConfig();
  if (!config) throw new Error("La sincronización no está configurada.");
  const salt = fromBase64(config.saltB64);
  const keys: EngineKeys = {
    vault: await deriveVaultKey(password, salt),
    blob: await deriveBlobKey(password, salt),
    hmac: await deriveHmacKey(password, salt),
  };
  if (config.check && (await pairingCheck(keys.hmac)) !== config.check) {
    throw new Error("La contraseña maestra no es correcta.");
  }
  await persistKeys(keys);
  await startEngine({ ...config, enabled: true }, keys);
}

/** Olvidar clave: purga claves y estado de sync; los datos locales quedan. */
export async function forgetSync(): Promise<void> {
  engine?.stop();
  engine = null;
  currentKeys = null;
  clearSyncContext();
  const s = getStore();
  const config = await s.getConfig();
  await s.clearKeys();
  await s.outboxClear();
  await s.tombstoneClear();
  await s.setState(emptySyncState());
  if (config) await s.setConfig({ ...config, enabled: false });
  disabledStatus = {
    enabled: false,
    phase: "disabled",
    deviceName: config?.deviceName ?? "",
    relays: [],
    lastSyncAt: null,
    pendingCount: 0,
    peers: [],
    lastError: null,
  };
  emitStatus();
}

export async function syncNow(): Promise<void> {
  await engine?.syncNow();
}

export async function disconnectSyncDevice(deviceId: string): Promise<void> {
  if (!engine) throw new Error("La sincronización no está activa.");
  await engine.disconnectDevice(deviceId);
}

/** Código de vinculación re-exportable desde cualquier dispositivo activo. */
export async function getPairingString(): Promise<string> {
  const config = await getStore().getConfig();
  if (!config) throw new Error("La sincronización no está configurada.");
  const hmac = currentKeys?.hmac ?? (await getStore().getKey("hmac"));
  if (!hmac) throw new Error("Desbloquea la sincronización para ver el código.");
  return encodePairing({
    v: 1,
    salt: config.saltB64,
    relays: config.relays,
    blossom: config.blossomServers,
    check: await pairingCheck(hmac),
  });
}

export async function getSyncConfig(): Promise<SyncConfig | null> {
  return getStore().getConfig();
}

export function getEngine(): SyncEngine | null {
  return engine;
}
