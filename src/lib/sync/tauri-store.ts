/**
 * Adaptador SyncStore para escritorio: SQLite vía `lib/db.ts` (config y
 * estado como JSON en `sync_meta`, outbox y tombstones en tablas v4) +
 * llavero de CryptoKey en IndexedDB del WebView.
 */
import * as db from "../db.ts";
import { clearKeys, getKey, putKey } from "./key-store.ts";
import { emptySyncState, type OutboxEntry, type SyncConfig, type SyncState, type SyncStore, type Tombstone } from "./store.ts";

const CONFIG_KEY = "sync.config";
const STATE_KEY = "sync.state";

export class TauriSyncStore implements SyncStore {
  async getConfig(): Promise<SyncConfig | null> {
    const raw = await db.getSyncMeta(CONFIG_KEY);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as SyncConfig;
    } catch {
      return null;
    }
  }
  async setConfig(config: SyncConfig): Promise<void> {
    await db.setSyncMeta(CONFIG_KEY, JSON.stringify(config));
  }
  async getState(): Promise<SyncState> {
    const raw = await db.getSyncMeta(STATE_KEY);
    if (!raw) return emptySyncState();
    try {
      return { ...emptySyncState(), ...(JSON.parse(raw) as Partial<SyncState>) };
    } catch {
      return emptySyncState();
    }
  }
  async setState(state: SyncState): Promise<void> {
    await db.setSyncMeta(STATE_KEY, JSON.stringify(state));
  }
  async outboxList(): Promise<OutboxEntry[]> {
    return db.outboxList();
  }
  async outboxPut(entry: OutboxEntry): Promise<void> {
    await db.outboxPut(entry);
  }
  async outboxDelete(slotKey: string): Promise<void> {
    await db.outboxDelete(slotKey);
  }
  async outboxClear(): Promise<void> {
    await db.outboxClear();
  }
  async tombstoneList(): Promise<Tombstone[]> {
    return db.tombstoneList();
  }
  async tombstonePut(tombstone: Tombstone): Promise<void> {
    await db.tombstonePut(tombstone);
  }
  async tombstoneDeleteFor(kind: string, recordId: string): Promise<void> {
    await db.tombstoneDeleteFor(kind, recordId);
  }
  async tombstoneClear(): Promise<void> {
    await db.tombstoneClear();
  }
  async getKey(name: string): Promise<CryptoKey | null> {
    return getKey(name);
  }
  async putKey(name: string, key: CryptoKey): Promise<boolean> {
    return putKey(name, key);
  }
  async clearKeys(): Promise<void> {
    await clearKeys();
  }
}
