/**
 * Puertos del motor de sincronización: el engine (puro, Node-testable)
 * depende de estas interfaces, nunca de código de navegador o Tauri.
 * `repo.ts` implementa DomainPort; el engine construye BlobPort tras cargar
 * las claves y los servidores configurados.
 */
import type { BlobPointer, RecordPayload, SyncKind } from "./protocol.ts";
import type { PendingBlob, PendingChild } from "./store.ts";

export type BlobField = "epubBlob" | "coverBlob" | "avatarBlob";

export interface BlobJob {
  field: BlobField;
  bytes: Uint8Array;
}

/** Registro local listo para publicar (sweep o re-publicación por conflicto). */
export interface SweepItem {
  kind: SyncKind;
  id: string;
  bookId?: string;
  record: Record<string, unknown> | null;
  updatedAt: string;
  deleted?: boolean;
  deletedAt?: string;
  fileHash?: string;
  blobJobs: BlobJob[];
}

export interface BlobPort {
  /** Descarga bytes cifrados verificados (tamaño + SHA-256). Lanza BlobNotFoundError si expiró. */
  download(pointer: BlobPointer): Promise<Uint8Array>;
  decrypt(packed: Uint8Array): Promise<Uint8Array>;
  encrypt(data: Uint8Array): Promise<Uint8Array>;
  /** Hash + subida con fallback y caché de hashes ya subidos. */
  upload(packed: Uint8Array): Promise<BlobPointer>;
}

export interface MergeCtx {
  deviceId: string;
  writers: Record<string, string>;
  aliases: Record<string, string>;
  blobs: BlobPort;
  now: number;
  /** Bytes ya descargados/descifrados en un reintento de blob pendiente. */
  preloadedBlobs?: Partial<Record<BlobField, Uint8Array>>;
}

export interface StateUpdates {
  aliases?: Record<string, string>;
  pendingBlobs?: PendingBlob[];
  pendingChildren?: PendingChild[];
}

export interface ApplyOutcome {
  result: "applied" | "skipped" | "republished" | "deferred";
  /** Ganadores de conflicto a re-journalizar (única re-publicación en apply remoto). */
  republish?: SweepItem[];
  stateUpdates?: StateUpdates;
  bookIds?: string[];
  kinds?: SyncKind[];
  toast?: { message: string; tone: "success" | "error" | "info" };
}

export interface DomainPort {
  applyRemote(payload: RecordPayload, ctx: MergeCtx): Promise<ApplyOutcome>;
  /** Estado local completo para el sweep (sin fixtures; sin tombstones). */
  collectSweep(deviceId: string): Promise<SweepItem[]>;
  /** Bytes locales de un blob para re-subida entre pares. */
  getBlobBytes(kind: SyncKind, id: string, field: BlobField): Promise<Uint8Array | null>;
}