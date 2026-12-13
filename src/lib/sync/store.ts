/**
 * Puerto de persistencia del motor de sincronización, agnóstico de
 * plataforma. Los adaptadores reales (web-db IndexedDB / tauri-store SQLite)
 * y la implementación en memoria para tests implementan esta interfaz.
 * El motor nunca importa código de navegador ni de Tauri directamente.
 */

export interface SyncConfig {
  v: 1;
  saltB64: string;
  deviceId: string;
  deviceName: string;
  relays: string[];
  blossomServers: string[];
  enabled: boolean;
  /** Check HMAC de 16 hex para verificar la contraseña offline. */
  check: string;
}

export interface PendingBlob {
  sha256: string;
  size: number;
  server: string;
  kind: string;
  recordId: string;
  field: "epubBlob" | "coverBlob" | "avatarBlob";
  payloadJson: string;
  receivedAt: string;
}

export interface PendingChild {
  payloadJson: string;
  receivedAt: string;
}

export interface SyncState {
  changeCounter: number;
  lastSyncAt: string | null;
  cursors: Record<string, number>;
  lastSeenCounters: Record<string, number>;
  peers: Record<string, { name: string; lastSeen: number }>;
  disconnectedDevices: Record<string, true>;
  writers: Record<string, string>;
  uploadedHashes: Record<string, { server: string; size: number; at: string }>;
  aliases: Record<string, string>;
  pendingBlobs: PendingBlob[];
  pendingChildren: PendingChild[];
  sweepPending: boolean;
  sweepOffset: number;
}

export function emptySyncState(): SyncState {
  return {
    changeCounter: 0,
    lastSyncAt: null,
    cursors: {},
    lastSeenCounters: {},
    peers: {},
    disconnectedDevices: {},
    writers: {},
    uploadedHashes: {},
    aliases: {},
    pendingBlobs: [],
    pendingChildren: [],
    sweepPending: false,
    sweepOffset: 0,
  };
}

export interface Tombstone {
  kind: string;
  recordId: string;
  bookId?: string | null;
  deletedAt: string;
  deviceId: string;
}

export interface OutboxEntry {
  slotKey: string;
  kind: string;
  recordId: string;
  payloadJson: string;
  createdAt: string;
  attempts: number;
  nextAttemptAt: string;
}

export interface SyncStore {
  getConfig(): Promise<SyncConfig | null>;
  setConfig(config: SyncConfig): Promise<void>;
  getState(): Promise<SyncState>;
  setState(state: SyncState): Promise<void>;
  outboxList(): Promise<OutboxEntry[]>;
  outboxPut(entry: OutboxEntry): Promise<void>;
  outboxDelete(slotKey: string): Promise<void>;
  outboxClear(): Promise<void>;
  tombstoneList(): Promise<Tombstone[]>;
  tombstonePut(tombstone: Tombstone): Promise<void>;
  tombstoneDeleteFor(kind: string, recordId: string): Promise<void>;
  tombstoneClear(): Promise<void>;
  getKey(name: string): Promise<CryptoKey | null>;
  /** false si el entorno no permite clonar CryptoKey (p. ej. WebKitGTK). */
  putKey(name: string, key: CryptoKey): Promise<boolean>;
  clearKeys(): Promise<void>;
}

/** Implementación en memoria para tests del motor en Node. */
export class MemorySyncStore implements SyncStore {
  private config: SyncConfig | null = null;
  private state: SyncState = emptySyncState();
  private readonly outbox = new Map<string, OutboxEntry>();
  private readonly tombstones = new Map<string, Tombstone>();
  private readonly keys = new Map<string, CryptoKey>();

  async getConfig(): Promise<SyncConfig | null> {
    return this.config;
  }
  async setConfig(config: SyncConfig): Promise<void> {
    this.config = config;
  }
  async getState(): Promise<SyncState> {
    return structuredClone(this.state);
  }
  async setState(state: SyncState): Promise<void> {
    this.state = structuredClone(state);
  }
  async outboxList(): Promise<OutboxEntry[]> {
    return [...this.outbox.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }
  async outboxPut(entry: OutboxEntry): Promise<void> {
    this.outbox.set(entry.slotKey, entry);
  }
  async outboxDelete(slotKey: string): Promise<void> {
    this.outbox.delete(slotKey);
  }
  async outboxClear(): Promise<void> {
    this.outbox.clear();
  }
  async tombstoneList(): Promise<Tombstone[]> {
    return [...this.tombstones.values()];
  }
  async tombstonePut(tombstone: Tombstone): Promise<void> {
    this.tombstones.set(`${tombstone.kind}:${tombstone.recordId}`, tombstone);
  }
  async tombstoneDeleteFor(kind: string, recordId: string): Promise<void> {
    this.tombstones.delete(`${kind}:${recordId}`);
  }
  async tombstoneClear(): Promise<void> {
    this.tombstones.clear();
  }
  async getKey(name: string): Promise<CryptoKey | null> {
    return this.keys.get(name) ?? null;
  }
  async putKey(name: string, key: CryptoKey): Promise<boolean> {
    this.keys.set(name, key);
    return true;
  }
  async clearKeys(): Promise<void> {
    this.keys.clear();
  }
}
