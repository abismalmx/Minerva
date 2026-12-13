/**
 * Adaptador SyncStore para la vista previa web: IndexedDB de dominio
 * (`lib/web-db.ts`) + llavero de CryptoKey (`key-store.ts`).
 */
import * as webDb from "../web-db.ts";
import { clearKeys, getKey, putKey } from "./key-store.ts";
import type { OutboxEntry, SyncConfig, SyncState, SyncStore, Tombstone } from "./store.ts";

export class WebSyncStore implements SyncStore {
  async getConfig(): Promise<SyncConfig | null> {
    const row = await webDb.getSyncConfig();
    if (!row) return null;
    const { key: _key, ...config } = row;
    return config;
  }
  async setConfig(config: SyncConfig): Promise<void> {
    await webDb.setSyncConfig({ key: "config", ...config });
  }
  async getState(): Promise<SyncState> {
    const row = await webDb.getSyncState();
    const { key: _key, ...state } = row;
    return state;
  }
  async setState(state: SyncState): Promise<void> {
    await webDb.setSyncState({ key: "state", ...state });
  }
  async outboxList(): Promise<OutboxEntry[]> {
    return webDb.outboxList();
  }
  async outboxPut(entry: OutboxEntry): Promise<void> {
    await webDb.outboxPut(entry);
  }
  async outboxDelete(slotKey: string): Promise<void> {
    await webDb.outboxDelete(slotKey);
  }
  async outboxClear(): Promise<void> {
    await webDb.outboxClear();
  }
  async tombstoneList(): Promise<Tombstone[]> {
    return webDb.listTombstones();
  }
  async tombstonePut(tombstone: Tombstone): Promise<void> {
    await webDb.putTombstone(tombstone);
  }
  async tombstoneDeleteFor(kind: string, recordId: string): Promise<void> {
    await webDb.deleteTombstone(kind, recordId);
  }
  async tombstoneClear(): Promise<void> {
    await webDb.clearTombstones();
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
