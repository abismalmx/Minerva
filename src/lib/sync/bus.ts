/**
 * Bus tipado de eventos de sincronización. El motor emite estado, cambios de
 * registros aplicados y toasts; la UI y los hooks se suscriben. Ningún fallo
 * de un listener se propaga ni ensucia la consola: el bus aísla cada callback.
 */

export type SyncPhase =
  | "disabled"
  | "starting"
  | "catch-up"
  | "live"
  | "needs-password"
  | "error";

export type RelayState = "connecting" | "open" | "reconnecting" | "closed";

export const DEVICE_PRESENCE_SECONDS = 180;

export interface SyncPeer {
  deviceId: string;
  name: string;
  lastSeen: number;
  disconnected: boolean;
}

export interface SyncStatus {
  enabled: boolean;
  phase: SyncPhase;
  deviceName: string;
  relays: { url: string; state: RelayState }[];
  lastSyncAt: string | null;
  pendingCount: number;
  peers: SyncPeer[];
  /** Último error de publicación/transferencia, para un estado honesto. */
  lastError: string | null;
}

export type SyncBusEvent =
  | { type: "status"; status: SyncStatus }
  | { type: "records"; kinds: string[]; bookIds: string[] }
  | { type: "toast"; message: string; tone: "success" | "error" | "info" };

export type SyncBusListener = (event: SyncBusEvent) => void;

export class SyncBus {
  private readonly listeners = new Set<SyncBusListener>();

  public on(listener: SyncBusListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public emit(event: SyncBusEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // Un listener roto no debe tumbar el motor ni el resto de listeners.
      }
    }
  }
}
