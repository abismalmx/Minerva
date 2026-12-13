/**
 * Repositorio de dominio con journal de sincronización.
 *
 * Todas las mutaciones locales (hooks, lector, importación) pasan por aquí:
 * escriben en el almacén activo (SQLite en Tauri, IndexedDB en web) con
 * marcas LWW en ISO-ms y, si la sincronización está activa, coalescen una
 * entrada en el outbox persistente. `applyRemote` aplica registros remotos
 * SIN journalizar (salvo ganadores de conflicto deterministas).
 *
 * El motor inyecta el contexto de sync (store, deviceId, hook de journal) al
 * arrancar y lo retira al parar; fuera de ese contexto el journal es no-op.
 */
import { invoke } from "@tauri-apps/api/core";
import { mkdir, readFile, writeFile } from "@tauri-apps/plugin-fs";

import * as db from "../db.ts";
import { invalidateCover } from "../covers.ts";
import { extractBookMeta } from "../epub-meta.ts";
import { bookFromBytes } from "../foliate.ts";
import { isTauri } from "../platform.ts";
import type {
  Book,
  Bookmark,
  BookWithProgress,
  Entity,
  Highlight,
  Note,
  ReadingProgress,
  ReadingStats,
  Shelf,
  StoragePaths,
} from "../../types/index.ts";
import * as webDb from "../web-db.ts";
import { markBackupDirty } from "../backup/engine.ts";
import { revokeAvatar, warmAvatar } from "../web-avatars.ts";
import { isFixtureId } from "../web-fixtures.ts";
import { normalizeTags } from "../tags.ts";
import { MAX_BLOB_BYTES, type BlobPointer, type RecordPayload, type SyncKind } from "./protocol.ts";
import { cascadeDecision, parseTs, resolveTombstone, resolveUpdate, type CascadeChild, type LocalVersion } from "./merge.ts";
import { coalesce } from "./outbox.ts";
import type { ApplyOutcome, BlobField, DomainPort, MergeCtx, SweepItem } from "./ports.ts";
import type { OutboxEntry, SyncStore, Tombstone } from "./store.ts";

const RECORD_ID = /^[A-Za-z0-9-]{1,64}$/;

interface SyncContext {
  store: SyncStore;
  deviceId: string;
  onJournal: (slotKey: string) => void;
}

let syncCtx: SyncContext | null = null;

export function setSyncContext(ctx: SyncContext): void {
  syncCtx = ctx;
}

export function clearSyncContext(): void {
  syncCtx = null;
}

function nowIso(): string {
  return new Date().toISOString();
}

function slotKey(kind: string, id: string): string {
  return `${kind}:${id}`;
}

function localDeviceId(): string {
  return syncCtx?.deviceId ?? "local";
}

/** Meta de libro neutral para la red: sin rutas locales de plataforma. */
function bookMetaForSync(book: Book): Record<string, unknown> {
  return { ...book, filePath: null, coverImagePath: null };
}

async function journal(
  kind: SyncKind,
  id: string,
  fields: {
    record: Record<string, unknown> | null;
    bookId?: string;
    deleted?: boolean;
    deletedAt?: string;
    updatedAt?: string;
    fileHash?: string;
  },
): Promise<void> {
  // Cualquier cambio local entra en la siguiente copia del respaldo.
  markBackupDirty();
  if (!syncCtx) return;
  const payload: RecordPayload = {
    kind,
    id,
    bookId: fields.bookId,
    record: fields.record,
    deleted: fields.deleted,
    deletedAt: fields.deletedAt,
    updatedAt: fields.updatedAt ?? nowIso(),
    deviceId: syncCtx.deviceId,
    sentAt: Math.floor(Date.now() / 1000),
    fileHash: fields.fileHash,
  };
  const entry: OutboxEntry = {
    slotKey: slotKey(kind, id),
    kind,
    recordId: id,
    payloadJson: JSON.stringify(payload),
    createdAt: nowIso(),
    attempts: 0,
    nextAttemptAt: nowIso(),
  };
  const existing = await syncCtx.store.outboxList();
  const merged = coalesce(existing, entry).find((e) => e.slotKey === entry.slotKey);
  if (merged) await syncCtx.store.outboxPut(merged);
  syncCtx.onJournal(entry.slotKey);
}

async function recordTombstone(kind: SyncKind, recordId: string, bookId?: string): Promise<string> {
  const deletedAt = nowIso();
  const tombstone: Tombstone = {
    kind,
    recordId,
    bookId: bookId ?? null,
    deletedAt,
    deviceId: localDeviceId(),
  };
  if (isTauri) await db.tombstonePut(tombstone);
  else await webDb.putTombstone(tombstone);
  return deletedAt;
}

// ---------------------------------------------------------------------------
// Mutaciones locales (las usan hooks, lector e importación)
// ---------------------------------------------------------------------------

export async function saveNote(note: Note): Promise<Note> {
  const stamped: Note = {
    ...note,
    tags: normalizeTags(note.tags),
    createdAt: note.createdAt ?? nowIso(),
    updatedAt: nowIso(),
  };
  if (isTauri) await db.upsertNote(stamped);
  else await webDb.putNote(stamped);
  await journal("note", stamped.id, {
    record: { ...stamped },
    bookId: stamped.bookId,
    updatedAt: stamped.updatedAt ?? undefined,
  });
  return stamped;
}

export async function removeNote(bookId: string, noteId: string): Promise<void> {
  const deletedAt = await recordTombstone("note", noteId, bookId);
  if (isTauri) await db.deleteNote(noteId);
  else await webDb.deleteNote(noteId);
  await journal("note", noteId, { record: null, bookId, deleted: true, deletedAt });
}

export async function saveEntity(entity: Entity): Promise<Entity> {
  const stamped: Entity = {
    ...entity,
    cfiAnchor: entity.cfiAnchor ?? null,
    createdAt: entity.createdAt ?? nowIso(),
    updatedAt: nowIso(),
  };
  if (isTauri) {
    await db.upsertEntity(stamped);
  } else {
    const existing = await webDb.getEntity(stamped.id);
    await webDb.putEntity({ ...existing, ...stamped });
  }
  await journal("entity", stamped.id, {
    record: { ...stamped, avatarLocalPath: null },
    bookId: stamped.bookId,
    updatedAt: stamped.updatedAt ?? undefined,
  });
  return stamped;
}

export async function removeEntity(bookId: string, entityId: string): Promise<void> {
  const deletedAt = await recordTombstone("entity", entityId, bookId);
  if (isTauri) await db.deleteEntity(entityId);
  else {
    await webDb.deleteEntity(entityId);
    revokeAvatar(entityId);
  }
  await journal("entity", entityId, { record: null, bookId, deleted: true, deletedAt });
}

export async function addHighlight(highlight: Highlight): Promise<Highlight> {
  const now = nowIso();
  const stamped: Highlight = {
    ...highlight,
    tags: normalizeTags(highlight.tags),
    createdAt: highlight.createdAt ?? now,
    updatedAt: now,
  };
  if (isTauri) await db.insertHighlight(stamped);
  else await webDb.putHighlight(stamped);
  await journal("highlight", stamped.id, {
    record: { ...stamped },
    bookId: stamped.bookId,
    updatedAt: stamped.updatedAt ?? undefined,
  });
  return stamped;
}

/** Cambia el color de un resaltado y lo journaliza con una marca LWW nueva. */
export async function updateHighlightColor(
  highlight: Highlight,
  color: Highlight["color"],
): Promise<Highlight> {
  const stamped: Highlight = {
    ...highlight,
    color,
    tags: normalizeTags(highlight.tags),
    updatedAt: nowIso(),
  };
  if (isTauri) await db.insertHighlight(stamped);
  else await webDb.putHighlight(stamped);
  await journal("highlight", stamped.id, {
    record: { ...stamped },
    bookId: stamped.bookId,
    updatedAt: stamped.updatedAt ?? undefined,
  });
  return stamped;
}

/** Reemplaza las etiquetas de un resaltado con una marca LWW nueva. */
export async function updateHighlightTags(
  highlight: Highlight,
  tags: string[],
): Promise<Highlight> {
  const stamped: Highlight = {
    ...highlight,
    tags: normalizeTags(tags),
    updatedAt: nowIso(),
  };
  if (isTauri) await db.insertHighlight(stamped);
  else await webDb.putHighlight(stamped);
  await journal("highlight", stamped.id, {
    record: { ...stamped },
    bookId: stamped.bookId,
    updatedAt: stamped.updatedAt ?? undefined,
  });
  return stamped;
}

export async function removeHighlight(bookId: string, highlightId: string): Promise<void> {
  const deletedAt = await recordTombstone("highlight", highlightId, bookId);
  if (isTauri) await db.deleteHighlight(highlightId);
  else await webDb.deleteHighlight(highlightId);
  await journal("highlight", highlightId, { record: null, bookId, deleted: true, deletedAt });
}

export async function saveProgress(progress: ReadingProgress): Promise<void> {
  const stamped: ReadingProgress = { ...progress, updatedAt: nowIso() };
  if (isTauri) await db.saveReadingProgress(stamped);
  else await webDb.putProgress(stamped);
  await journal("progress", stamped.bookId, {
    record: { ...stamped },
    bookId: stamped.bookId,
    updatedAt: stamped.updatedAt ?? undefined,
  });
}

/**
 * Reinicia el progreso de lectura de un libro (posición, capítulo y
 * porcentaje). No toca notas, resaltados, entidades, marcadores, estanterías
 * ni el tiempo de lectura acumulado.
 */
export async function resetReadingProgress(bookId: string): Promise<void> {
  const deletedAt = await recordTombstone("progress", bookId, bookId);
  if (isTauri) await db.deleteReadingProgress(bookId);
  else await webDb.deleteProgress(bookId);
  await journal("progress", bookId, { record: null, bookId, deleted: true, deletedAt });
}

export async function addBook(
  book: Book,
  bytes?: ArrayBuffer,
  coverBlob?: Blob | null,
): Promise<void> {
  const stamped: Book = { ...book, createdAt: book.createdAt ?? nowIso(), updatedAt: nowIso() };
  if (isTauri) {
    await db.insertBook(stamped);
  } else {
    await webDb.putBook({
      ...stamped,
      bytes: bytes ? new Blob([bytes], { type: "application/epub+zip" }) : undefined,
      coverBlob: coverBlob ?? undefined,
    });
  }
  await journal("book", stamped.id, {
    record: bookMetaForSync(stamped),
    updatedAt: stamped.updatedAt ?? undefined,
    fileHash: stamped.fileHash,
  });
}

/** Importación web con journal: bytes y portada persisten en IndexedDB. */
/** Importación rechazada porque el archivo ya está en la biblioteca. */
export class DuplicateBookError extends Error {
  readonly book: { title: string };

  constructor(book: { title: string }) {
    super(`«${book.title}» ya está en tu biblioteca.`);
    this.name = "DuplicateBookError";
    this.book = book;
  }
}

export async function importWebBook(file: File): Promise<BookWithProgress> {
  const bytes = await file.arrayBuffer();
  const foliateBook = await bookFromBytes(bytes, file.name || "libro.epub");
  const meta = extractBookMeta(foliateBook, file.name);
  const fileHash = await sha256Hex(new Uint8Array(bytes));
  const existing = await webDb.listBookRows();
  const duplicate = existing.find((row) => row.fileHash === fileHash);
  if (duplicate) {
    throw new DuplicateBookError(duplicate);
  }
  let coverBlob: Blob | null = null;
  const cover = await foliateBook.getCover?.();
  if (cover && cover.size > 0) coverBlob = cover;
  const id = `web-${crypto.randomUUID()}`;
  const now = nowIso();
  const book: Book = {
    id,
    title: meta.title,
    author: meta.author,
    language: meta.language,
    description: meta.description,
    coverImagePath: null,
    filePath: `web-session://${id}`,
    fileHash,
    fileSizeBytes: file.size,
    totalChapters: meta.totalChapters,
    createdAt: now,
    lastOpenedAt: null,
    updatedAt: now,
  };
  await addBook(book, bytes, coverBlob);
  return { ...book, percentage: 0, chapterTitle: null, shelfId: null };
}

export async function removeBook(bookId: string): Promise<void> {
  // Enumerar hijos ANTES de borrar para propagar todos los tombstones.
  const notes = isTauri ? await db.listNotes(bookId) : await webDb.listNotes(bookId);
  const highlights = isTauri ? await db.listHighlights(bookId) : await webDb.listHighlights(bookId);
  const entities = isTauri ? await db.listEntities(bookId) : await webDb.listEntities(bookId);
  const progress = isTauri ? await db.getReadingProgress(bookId) : await webDb.getProgress(bookId);
  const assignment = isTauri
    ? (await db.listAllAssignments()).find((a) => a.bookId === bookId) ?? null
    : await webDb.getAssignment(bookId);

  const deletedAt = await recordTombstone("book", bookId, bookId);
  for (const note of notes) await recordTombstone("note", note.id, bookId);
  for (const highlight of highlights) await recordTombstone("highlight", highlight.id, bookId);
  for (const entity of entities) await recordTombstone("entity", entity.id, bookId);
  if (progress) await recordTombstone("progress", bookId, bookId);
  if (assignment) await recordTombstone("assignment", bookId, bookId);

  if (isTauri) {
    await invoke("delete_book_files", { bookId }).catch(() => undefined);
    await db.deleteBook(bookId);
  } else {
    await webDb.deleteBook(bookId);
    invalidateCover(bookId);
  }

  await journal("book", bookId, { record: null, deleted: true, deletedAt });
  for (const note of notes) {
    await journal("note", note.id, { record: null, bookId, deleted: true, deletedAt });
  }
  for (const highlight of highlights) {
    await journal("highlight", highlight.id, { record: null, bookId, deleted: true, deletedAt });
  }
  for (const entity of entities) {
    await journal("entity", entity.id, { record: null, bookId, deleted: true, deletedAt });
  }
  if (progress) await journal("progress", bookId, { record: null, bookId, deleted: true, deletedAt });
  if (assignment) await journal("assignment", bookId, { record: null, bookId, deleted: true, deletedAt });
}

export async function openBook(bookId: string): Promise<void> {
  const at = nowIso();
  let meta: Book | null = null;
  if (isTauri) {
    await db.touchBook(bookId, at);
    meta = await db.getBook(bookId);
  } else {
    const row = await webDb.getBook(bookId);
    if (row) {
      await webDb.putBook({ ...row, lastOpenedAt: at, updatedAt: at });
      const { bytes: _b, coverBlob: _c, fixture: _f, ...rest } = row;
      meta = { ...rest, lastOpenedAt: at, updatedAt: at };
    }
  }
  if (meta && !isFixtureId(bookId)) {
    await journal("book", bookId, {
      record: bookMetaForSync(meta),
      updatedAt: at,
      fileHash: meta.fileHash,
    });
  }
}

export async function createShelf(name: string): Promise<Shelf> {
  const trimmed = name.trim();
  if (!trimmed) throw new Error("La estantería necesita un nombre.");
  const shelf: Shelf = {
    id: crypto.randomUUID(),
    name: trimmed,
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };
  if (isTauri) await db.insertShelf(shelf);
  else await webDb.putShelf(shelf);
  await journal("shelf", shelf.id, { record: { ...shelf }, updatedAt: shelf.updatedAt ?? undefined });
  return shelf;
}

export async function renameShelf(shelfId: string, name: string): Promise<void> {
  const trimmed = name.trim();
  if (!trimmed) throw new Error("La estantería necesita un nombre.");
  const at = nowIso();
  if (isTauri) {
    await db.renameShelf(shelfId, trimmed, at);
  } else {
    const current = (await webDb.listShelves()).find((s) => s.id === shelfId);
    if (current) await webDb.putShelf({ ...current, name: trimmed, updatedAt: at });
  }
  const shelf = isTauri ? await db.getShelf(shelfId) : (await webDb.listShelves()).find((s) => s.id === shelfId);
  if (shelf) await journal("shelf", shelfId, { record: { ...shelf }, updatedAt: at });
}

export async function removeShelf(shelfId: string): Promise<void> {
  const deletedAt = await recordTombstone("shelf", shelfId);
  if (isTauri) await db.deleteShelf(shelfId);
  else await webDb.deleteShelf(shelfId);
  await journal("shelf", shelfId, { record: null, deleted: true, deletedAt });
}

export async function assignBook(bookId: string, shelfId: string | null): Promise<void> {
  const at = nowIso();
  if (shelfId === null) {
    const deletedAt = await recordTombstone("assignment", bookId, bookId);
    if (isTauri) await db.setBookShelf(bookId, null);
    else await webDb.deleteAssignment(bookId);
    await journal("assignment", bookId, { record: null, bookId, deleted: true, deletedAt });
    return;
  }
  if (isTauri) await db.setBookShelf(bookId, shelfId, at);
  else await webDb.putAssignment({ bookId, shelfId, updatedAt: at });
  await journal("assignment", bookId, {
    record: { bookId, shelfId, updatedAt: at },
    bookId,
    updatedAt: at,
  });
}

// ---------------------------------------------------------------------------
// Lecturas unificadas (hooks y lector)
// ---------------------------------------------------------------------------

export async function listNotes(bookId: string): Promise<Note[]> {
  return isTauri ? db.listNotes(bookId) : webDb.listNotes(bookId);
}

export async function listHighlights(bookId: string): Promise<Highlight[]> {
  return isTauri ? db.listHighlights(bookId) : webDb.listHighlights(bookId);
}

export async function listEntities(bookId: string): Promise<Entity[]> {
  return isTauri ? db.listEntities(bookId) : webDb.listEntities(bookId);
}

// ── Marcadores y stats de lectura (spec v2) ────────────────────────────────
// Locales por dispositivo (D10/D11): paso directo al almacén activo, SIN
// journal ni outbox. No son kinds de sync; el borrado de libro los limpia
// en db.deleteBook / webDb.deleteBook.
export async function listBookmarks(bookId: string): Promise<Bookmark[]> {
  return isTauri ? db.listBookmarks(bookId) : webDb.listBookmarks(bookId);
}

export async function addBookmark(bookmark: Bookmark): Promise<Bookmark> {
  const stamped = { ...bookmark, createdAt: bookmark.createdAt ?? nowIso() };
  if (isTauri) await db.insertBookmark(stamped);
  else await webDb.putBookmark(stamped);
  markBackupDirty();
  return stamped;
}

export async function removeBookmark(bookmarkId: string): Promise<void> {
  if (isTauri) await db.deleteBookmark(bookmarkId);
  else await webDb.deleteBookmark(bookmarkId);
  markBackupDirty();
}

export async function updateBookmark(bookmarkId: string, label: string): Promise<void> {
  if (isTauri) await db.updateBookmark(bookmarkId, label);
  else await webDb.updateBookmark(bookmarkId, label);
  markBackupDirty();
}

export async function getReadingStats(bookId: string): Promise<ReadingStats | null> {
  return isTauri ? db.getReadingStats(bookId) : webDb.getReadingStats(bookId);
}

export async function saveReadingStats(stats: ReadingStats): Promise<void> {
  if (isTauri) await db.saveReadingStats(stats);
  else await webDb.putReadingStats(stats);
  markBackupDirty();
}

export async function listReadingStats(): Promise<ReadingStats[]> {
  return isTauri ? db.listReadingStats() : webDb.listReadingStats();
}

export async function getProgress(bookId: string): Promise<ReadingProgress | null> {
  return isTauri ? db.getReadingProgress(bookId) : webDb.getProgress(bookId);
}

export async function getBookBytes(bookId: string): Promise<ArrayBuffer | null> {
  if (!isTauri) return webDb.getBookBytes(bookId);
  const book = await db.getBook(bookId);
  if (!book) return null;
  try {
    const bytes = await readFile(book.filePath);
    return bytes.buffer as ArrayBuffer;
  } catch {
    return null;
  }
}

export async function getCoverBlob(bookId: string): Promise<Blob | null> {
  if (!isTauri) return webDb.getCoverBlob(bookId);
  const book = await db.getBook(bookId);
  if (!book?.coverImagePath) return null;
  try {
    const bytes = await readFile(book.coverImagePath);
    return new Blob([bytes as unknown as BlobPart]);
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Aplicación remota (DomainPort)
// ---------------------------------------------------------------------------

let pathsPromise: Promise<StoragePaths> | null = null;
function storagePaths(): Promise<StoragePaths> {
  if (!pathsPromise) {
    pathsPromise = invoke<StoragePaths>("storage_paths").catch((cause) => {
      pathsPromise = null;
      throw cause;
    });
  }
  return pathsPromise;
}

function imageExtension(bytes: Uint8Array): "jpg" | "png" | "webp" | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "png";
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) {
    return "webp";
  }
  return null;
}

function isZip(bytes: Uint8Array): boolean {
  return bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as unknown as BufferSource);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function localRecord(kind: SyncKind, id: string): Promise<Record<string, unknown> | null> {
  if (isTauri) {
    switch (kind) {
      case "book": return (await db.getBook(id)) as unknown as Record<string, unknown> | null;
      case "note": return (await db.getNote(id)) as unknown as Record<string, unknown> | null;
      case "highlight": return (await db.getHighlight(id)) as unknown as Record<string, unknown> | null;
      case "entity": return (await db.getEntity(id)) as unknown as Record<string, unknown> | null;
      case "shelf": return (await db.getShelf(id)) as unknown as Record<string, unknown> | null;
      case "progress": return (await db.getReadingProgress(id)) as unknown as Record<string, unknown> | null;
      case "assignment": {
        const row = (await db.listAllAssignments()).find((a) => a.bookId === id);
        return row ? { ...row } : null;
      }
      default: return null;
    }
  }
  switch (kind) {
    case "book": {
      const row = await webDb.getBook(id);
      if (!row) return null;
      const { bytes: _b, coverBlob: _c, fixture: _f, ...meta } = row;
      return meta;
    }
    case "note": return ((await webDb.listAllNotes()).find((n) => n.id === id) ?? null) as unknown as Record<string, unknown> | null;
    case "highlight": return ((await webDb.listAllHighlights()).find((h) => h.id === id) ?? null) as unknown as Record<string, unknown> | null;
    case "entity": {
      const row = await webDb.getEntity(id);
      if (!row) return null;
      const { avatarBlob: _a, ...meta } = row;
      return meta;
    }
    case "shelf": return ((await webDb.listShelves()).find((s) => s.id === id) ?? null) as unknown as Record<string, unknown> | null;
    case "progress": return (await webDb.getProgress(id)) as unknown as Record<string, unknown> | null;
    case "assignment": return (await webDb.getAssignment(id)) as unknown as Record<string, unknown> | null;
    default: return null;
  }
}

function versionOf(record: Record<string, unknown> | null, writerId: string): LocalVersion | null {
  if (!record) return null;
  const updatedAt = parseTs(
    (record.updatedAt as string | null) ?? (record.createdAt as string | null) ?? null,
  );
  return { updatedAt, writerId };
}

async function bookExists(bookId: string): Promise<boolean> {
  return (await localRecord("book", bookId)) !== null;
}

/**
 * Tombstone local retenido para un slot. Al re-consultar el relay (margen de
 * 120 s o sweep de un par), un update antiguo puede llegar DESPUÉS del
 * tombstone: sin registro local que comparara, resucitaría el borrado. El
 * tombstone retained gana si deletedAt >= updatedAt del update.
 */
async function retainedTombstone(kind: SyncKind, id: string): Promise<Tombstone | null> {
  if (!syncCtx) return null;
  const list = await syncCtx.store.tombstoneList();
  return list.find((t) => t.kind === kind && t.recordId === id) ?? null;
}

function tombstoneWins(tombstone: Tombstone, payload: RecordPayload): boolean {
  const deletedAt = parseTs(tombstone.deletedAt);
  const updatedAt = parseTs(payload.updatedAt);
  return deletedAt !== null && updatedAt !== null && deletedAt >= updatedAt;
}

async function childVersions(bookId: string): Promise<CascadeChild[]> {
  const children: CascadeChild[] = [];
  const notes = isTauri ? await db.listNotes(bookId) : await webDb.listNotes(bookId);
  const highlights = isTauri ? await db.listHighlights(bookId) : await webDb.listHighlights(bookId);
  const entities = isTauri ? await db.listEntities(bookId) : await webDb.listEntities(bookId);
  const progress = isTauri ? await db.getReadingProgress(bookId) : await webDb.getProgress(bookId);
  for (const note of notes) {
    children.push({ slotKey: slotKey("note", note.id), version: { updatedAt: parseTs(note.updatedAt ?? note.createdAt), writerId: "" } });
  }
  for (const highlight of highlights) {
    children.push({ slotKey: slotKey("highlight", highlight.id), version: { updatedAt: parseTs(highlight.updatedAt ?? highlight.createdAt), writerId: "" } });
  }
  for (const entity of entities) {
    children.push({ slotKey: slotKey("entity", entity.id), version: { updatedAt: parseTs(entity.updatedAt ?? entity.createdAt), writerId: "" } });
  }
  if (progress) {
    children.push({ slotKey: slotKey("progress", bookId), version: { updatedAt: parseTs(progress.updatedAt), writerId: "" } });
  }
  return children;
}

async function deleteLocalBook(bookId: string): Promise<void> {
  if (isTauri) {
    await invoke("delete_book_files", { bookId }).catch(() => undefined);
    await db.deleteBook(bookId);
  } else {
    await webDb.deleteBook(bookId);
    invalidateCover(bookId);
  }
}

async function writeReceivedBook(
  payload: RecordPayload,
  epubBytes: Uint8Array | null,
  coverBytes: Uint8Array | null,
): Promise<void> {
  const record = payload.record as Record<string, unknown>;
  const id = payload.id;
  if (!RECORD_ID.test(id)) throw new Error("Id de libro remoto inválido.");
  if (isTauri) {
    const paths = await storagePaths();
    if (epubBytes) {
      if (!isZip(epubBytes)) throw new Error("El EPUB recibido no es un ZIP válido.");
      await writeFile(`${paths.booksDir}/${id}.epub`, epubBytes);
    }
    let coverImagePath: string | null = null;
    if (coverBytes) {
      const ext = imageExtension(coverBytes);
      if (ext) {
        coverImagePath = await invoke<string>("save_cover", {
          bookId: id,
          bytes: coverBytes,
          ext,
        });
      }
    }
    const book: Book = {
      id,
      title: String(record.title ?? "Libro sincronizado"),
      author: (record.author as string | null) ?? null,
      language: (record.language as string | null) ?? null,
      description: (record.description as string | null) ?? null,
      coverImagePath,
      filePath: `${paths.booksDir}/${id}.epub`,
      fileHash: payload.fileHash ?? (record.fileHash as string) ?? "",
      fileSizeBytes: Number(record.fileSizeBytes ?? epubBytes?.byteLength ?? 0),
      totalChapters: Number(record.totalChapters ?? 0),
      createdAt: (record.createdAt as string | null) ?? nowIso(),
      lastOpenedAt: (record.lastOpenedAt as string | null) ?? null,
      updatedAt: payload.updatedAt,
    };
    await db.insertBook(book, { updateExisting: true });
  } else {
    const existing = await webDb.getBook(id);
    await webDb.putBook({
      id,
      title: String(record.title ?? "Libro sincronizado"),
      author: (record.author as string | null) ?? null,
      language: (record.language as string | null) ?? null,
      description: (record.description as string | null) ?? null,
      coverImagePath: null,
      filePath: `web-session://${id}`,
      fileHash: payload.fileHash ?? (record.fileHash as string) ?? "",
      fileSizeBytes: Number(record.fileSizeBytes ?? epubBytes?.byteLength ?? 0),
      totalChapters: Number(record.totalChapters ?? 0),
      createdAt: (record.createdAt as string | null) ?? nowIso(),
      lastOpenedAt: (record.lastOpenedAt as string | null) ?? null,
      updatedAt: payload.updatedAt,
      bytes: epubBytes ? new Blob([epubBytes as unknown as BlobPart], { type: "application/epub+zip" }) : existing?.bytes,
      coverBlob: coverBytes ? new Blob([coverBytes as unknown as BlobPart]) : existing?.coverBlob,
    });
    invalidateCover(id);
  }
}

/** Espejo web de image_host_allowed (Rust): un record remoto no puede dirigir
 * peticiones a un host arbitrario (fuga de IP/timing del lector). */
function remoteAvatarUrlAllowed(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return false;
    const host = url.hostname;
    return (
      host === "wikipedia.org" ||
      host === "wikimedia.org" ||
      host.endsWith(".wikipedia.org") ||
      host.endsWith(".wikimedia.org")
    );
  } catch {
    return false;
  }
}

async function writeReceivedAvatar(
  bookId: string,
  entityId: string,
  avatarBytes: Uint8Array | null,
  remotePath: string | null,
): Promise<string | null> {
  if (isTauri) {
    if (avatarBytes) {
      const ext = imageExtension(avatarBytes);
      if (!ext) return null;
      if (!RECORD_ID.test(bookId) || !RECORD_ID.test(entityId)) return null;
      const paths = await storagePaths();
      const dir = `${paths.entitiesDir}/${bookId}`;
      await mkdir(dir, { recursive: true });
      const dest = `${dir}/${entityId}.${ext}`;
      await writeFile(dest, avatarBytes);
      return dest;
    }
    if (remotePath && remoteAvatarUrlAllowed(remotePath)) {
      // Avatar web (URL de Wikimedia): Rust lo descarga al almacén local.
      return invoke<string>("save_entity_image", { bookId, entityId, url: remotePath }).catch(() => null);
    }
    return null;
  }
  if (avatarBytes) {
    warmAvatar(entityId, new Blob([avatarBytes as unknown as BlobPart]));
    return `web-avatar://${entityId}`;
  }
  return remotePath && remoteAvatarUrlAllowed(remotePath) ? remotePath : null;
}

async function applyBookUpdate(payload: RecordPayload, mctx: MergeCtx): Promise<ApplyOutcome> {
  const record = payload.record as Record<string, unknown>;
  const fileHash = payload.fileHash ?? (record.fileHash as string | undefined);

  // Dedupe entre dispositivos: el mismo archivo importado con distinto id.
  // Los fixtures nunca son destino de alias: su tombstone puede llegar después
  // y dejaría huérfanos a los hijos del libro real.
  if (fileHash) {
    const sameFile = isTauri
      ? (await db.listBooks()).find((b) => b.fileHash === fileHash && b.id !== payload.id)
      : (await webDb.listBookRows()).find(
          (b) => !b.fixture && b.fileHash === fileHash && b.id !== payload.id,
        );
    if (sameFile) {
      return {
        result: "skipped",
        stateUpdates: { aliases: { [payload.id]: sameFile.id } },
      };
    }
  }

  const local = await localRecord("book", payload.id);
  if (!local) {
    const tombstone = await retainedTombstone("book", payload.id);
    if (tombstone && tombstoneWins(tombstone, payload)) return { result: "skipped" };
  }
  const decision = resolveUpdate(
    versionOf(local, mctx.writers[slotKey("book", payload.id)] ?? mctx.deviceId),
    { updatedAt: parseTs(payload.updatedAt) ?? mctx.now, deviceId: payload.deviceId },
  );
  if (decision === "skip") return { result: "skipped" };

  let epubBytes: Uint8Array | null = null;
  let coverBytes: Uint8Array | null = null;
  if (payload.epubBlob) {
    try {
      epubBytes =
        mctx.preloadedBlobs?.epubBlob ??
        (await mctx.blobs.decrypt(await mctx.blobs.download(payload.epubBlob)));
      if (fileHash && (await sha256Hex(epubBytes)) !== fileHash) {
        return { result: "skipped", toast: { message: "Un libro recibido no superó la verificación de integridad.", tone: "error" } };
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.name === "BlobNotFoundError") {
        return {
          result: "deferred",
          stateUpdates: {
            pendingBlobs: [
              {
                sha256: payload.epubBlob.sha256,
                size: payload.epubBlob.size,
                server: payload.epubBlob.server,
                kind: "book",
                recordId: payload.id,
                field: "epubBlob",
                payloadJson: JSON.stringify(payload),
                receivedAt: nowIso(),
              },
            ],
          },
        };
      }
      throw err;
    }
  }
  if (payload.coverBlob) {
    try {
      coverBytes =
        mctx.preloadedBlobs?.coverBlob ??
        (await mctx.blobs.decrypt(await mctx.blobs.download(payload.coverBlob)));
    } catch {
      // La portada es opcional: el libro llega igual y se extrae del EPUB.
      coverBytes = null;
    }
  }

  await writeReceivedBook(payload, epubBytes, coverBytes);
  return {
    result: "applied",
    bookIds: [payload.id],
    kinds: ["book"],
    toast: { message: `«${String(record.title ?? "Libro")}» sincronizado en este dispositivo.`, tone: "success" },
  };
}

async function applyChildUpdate(payload: RecordPayload, mctx: MergeCtx): Promise<ApplyOutcome> {
  const kind = payload.kind;
  const remoteBookId = payload.bookId ?? (payload.record as Record<string, unknown>).bookId as string | undefined;
  const bookId = remoteBookId ? mctx.aliases[remoteBookId] ?? remoteBookId : undefined;

  if (bookId && !(await bookExists(bookId))) {
    // El libro aún no llegó (p. ej. Tauri sin fixtures): esperar al padre.
    return {
      result: "deferred",
      stateUpdates: {
        pendingChildren: [{ payloadJson: JSON.stringify(payload), receivedAt: nowIso() }],
      },
    };
  }

  const id = kind === "progress" || kind === "assignment" ? (bookId ?? payload.id) : payload.id;
  const local = await localRecord(kind, id);
  if (!local) {
    const tombstone = await retainedTombstone(kind, id);
    if (tombstone && tombstoneWins(tombstone, payload)) return { result: "skipped" };
  }
  const decision = resolveUpdate(
    versionOf(local, mctx.writers[slotKey(kind, id)] ?? mctx.deviceId),
    { updatedAt: parseTs(payload.updatedAt) ?? mctx.now, deviceId: payload.deviceId },
  );
  if (decision === "skip") return { result: "skipped" };

  const record = { ...(payload.record as Record<string, unknown>) };
  if (bookId) record.bookId = bookId;
  // El slot (payload.id) es la identidad LWW/tombstone: la fila debe vivir bajo
  // ese mismo id o queda huérfana e imborrable por el slot.
  if (kind !== "progress" && kind !== "assignment") record.id = payload.id;
  if (kind === "note" || kind === "highlight") {
    // El protocolo valida el sobre, no los campos del record: normalizar en
    // la frontera impide que un par envíe una etiqueta no canónica o enorme.
    record.tags = normalizeTags(record.tags);
  }

  if (kind === "note") {
    const note = record as unknown as Note;
    if (isTauri) await db.upsertNote(note);
    else await webDb.putNote(note);
  } else if (kind === "highlight") {
    const highlight = record as unknown as Highlight;
    if (isTauri) await db.insertHighlight(highlight);
    else await webDb.putHighlight(highlight);
  } else if (kind === "progress") {
    const progress = record as unknown as ReadingProgress;
    if (isTauri) await db.saveReadingProgress(progress);
    else await webDb.putProgress(progress);
  } else if (kind === "shelf") {
    const shelf = record as unknown as Shelf;
    if (isTauri) {
      const existing = await db.getShelf(payload.id);
      if (existing) await db.renameShelf(payload.id, shelf.name, payload.updatedAt);
      else await db.insertShelf({ ...shelf, updatedAt: payload.updatedAt });
    } else {
      await webDb.putShelf({ ...shelf, updatedAt: payload.updatedAt });
    }
  } else if (kind === "assignment") {
    const shelfId = (record.shelfId as string | null) ?? null;
    if (shelfId && !(await localRecord("shelf", shelfId))) {
      return {
        result: "deferred",
        stateUpdates: {
          pendingChildren: [{ payloadJson: JSON.stringify(payload), receivedAt: nowIso() }],
        },
      };
    }
    if (isTauri) await db.setBookShelf(id, shelfId, payload.updatedAt);
    else if (shelfId) await webDb.putAssignment({ bookId: id, shelfId, updatedAt: payload.updatedAt });
    else await webDb.deleteAssignment(id);
  } else if (kind === "entity") {
    let avatarBytes: Uint8Array | null = null;
    if (payload.avatarBlob) {
      try {
        avatarBytes =
          mctx.preloadedBlobs?.avatarBlob ??
          (await mctx.blobs.decrypt(await mctx.blobs.download(payload.avatarBlob)));
      } catch {
        avatarBytes = null;
      }
    }
    const avatarLocalPath = await writeReceivedAvatar(
      bookId ?? "",
      payload.id,
      avatarBytes,
      (record.avatarLocalPath as string | null) ?? null,
    );
    const entity = { ...record, avatarLocalPath } as unknown as Entity;
    if (isTauri) {
      await db.upsertEntity(entity);
    } else {
      const existing = await webDb.getEntity(payload.id);
      await webDb.putEntity({
        ...existing,
        ...entity,
        avatarBlob: avatarBytes ? new Blob([avatarBytes as unknown as BlobPart]) : existing?.avatarBlob,
      });
    }
  }

  return { result: "applied", bookIds: bookId ? [bookId] : [], kinds: [kind] };
}

async function applyTombstone(payload: RecordPayload, mctx: MergeCtx): Promise<ApplyOutcome> {
  const deletedAt = parseTs(payload.deletedAt ?? payload.updatedAt) ?? mctx.now;
  const kind = payload.kind;
  const remoteBookId = payload.bookId;
  const bookId = remoteBookId ? mctx.aliases[remoteBookId] ?? remoteBookId : undefined;
  const id = kind === "progress" || kind === "assignment" ? (bookId ?? payload.id) : payload.id;

  if (kind === "book") {
    const localBook = await localRecord("book", id);
    const children = await childVersions(id);
    const result = cascadeDecision(
      slotKey("book", id),
      versionOf(localBook, mctx.writers[slotKey("book", id)] ?? mctx.deviceId),
      children,
      deletedAt,
    );
    if (result.republish.length > 0) {
      // Edit-after-delete: resucitar el libro completo con sus hijos locales.
      const republish: SweepItem[] = [];
      const book = await localRecord("book", id);
      if (book) {
        republish.push({
          kind: "book",
          id,
          record: bookMetaForSync(book as unknown as Book),
          updatedAt: nowIso(),
          fileHash: (book.fileHash as string) ?? undefined,
          blobJobs: await bookBlobJobs(id),
        });
      }
      for (const child of children) {
        const [childKind, childId] = child.slotKey.split(":") as [SyncKind, string];
        const childRecord = await localRecord(childKind, childId);
        if (childRecord) {
          republish.push({
            kind: childKind,
            id: childId,
            bookId: id,
            record: childRecord,
            updatedAt: nowIso(),
            blobJobs: [],
          });
        }
      }
      if (syncCtx) await syncCtx.store.tombstoneDeleteFor("book", id);
      return { result: "republished", republish, bookIds: [id], kinds: ["book"] };
    }
    await deleteLocalBook(id);
    if (syncCtx) {
      await syncCtx.store.tombstonePut({ kind: "book", recordId: id, bookId: id, deletedAt: payload.deletedAt ?? payload.updatedAt, deviceId: payload.deviceId });
    }
    return { result: "applied", bookIds: [id], kinds: ["book"] };
  }

  const local = await localRecord(kind, id);
  const decision = resolveTombstone(
    versionOf(local, mctx.writers[slotKey(kind, id)] ?? mctx.deviceId),
    deletedAt,
  );
  if (decision === "republish-local" && local) {
    if (syncCtx) await syncCtx.store.tombstoneDeleteFor(kind, id);
    return {
      result: "republished",
      republish: [
        {
          kind,
          id,
          bookId,
          record: local,
          updatedAt: nowIso(),
          blobJobs: [],
        },
      ],
      bookIds: bookId ? [bookId] : [],
      kinds: [kind],
    };
  }

  if (kind === "note") {
    if (isTauri) await db.deleteNote(id);
    else await webDb.deleteNote(id);
  } else if (kind === "highlight") {
    if (isTauri) await db.deleteHighlight(id);
    else await webDb.deleteHighlight(id);
  } else if (kind === "entity") {
    if (isTauri) await db.deleteEntity(id);
    else {
      await webDb.deleteEntity(id);
      revokeAvatar(id);
    }
  } else if (kind === "progress") {
    // El progreso no tiene borrado físico: se deja como estaba (LWW lo sobreescribe).
  } else if (kind === "shelf") {
    if (isTauri) await db.deleteShelf(id);
    else await webDb.deleteShelf(id);
  } else if (kind === "assignment") {
    if (isTauri) await db.setBookShelf(id, null);
    else await webDb.deleteAssignment(id);
  }
  if (syncCtx) {
    await syncCtx.store.tombstonePut({
      kind,
      recordId: id,
      bookId: bookId ?? null,
      deletedAt: payload.deletedAt ?? payload.updatedAt,
      deviceId: payload.deviceId,
    });
  }
  return { result: "applied", bookIds: bookId ? [bookId] : [], kinds: [kind] };
}

async function bookBlobJobs(bookId: string): Promise<SweepItem["blobJobs"]> {
  const jobs: SweepItem["blobJobs"] = [];
  const bytes = await getBookBytes(bookId);
  if (bytes && bytes.byteLength <= MAX_BLOB_BYTES) {
    jobs.push({ field: "epubBlob", bytes: new Uint8Array(bytes) });
  }
  const cover = await getCoverBlob(bookId);
  if (cover && cover.size > 0 && cover.size <= MAX_BLOB_BYTES) {
    jobs.push({ field: "coverBlob", bytes: new Uint8Array(await cover.arrayBuffer()) });
  }
  return jobs;
}

export const domainPort: DomainPort = {
  async applyRemote(payload: RecordPayload, mctx: MergeCtx): Promise<ApplyOutcome> {
    if (payload.kind === "device-heartbeat" || payload.kind === "sync-request") {
      return { result: "skipped" };
    }
    // Lo que llega de otro dispositivo (o se borra por sync) entra en la
    // siguiente copia local igual que un cambio hecho aquí.
    markBackupDirty();
    if (payload.deleted === true) {
      return applyTombstone(payload, mctx);
    }
    if (payload.kind === "book") {
      return applyBookUpdate(payload, mctx);
    }
    return applyChildUpdate(payload, mctx);
  },

  async collectSweep(): Promise<SweepItem[]> {
    const items: SweepItem[] = [];
    const books = isTauri ? await db.listBooks() : await webDb.listBookRows();
    for (const book of books) {
      if (isFixtureId(book.id)) continue;
      const jobs = await bookBlobJobs(book.id);
      if (jobs.length === 0) continue;
      const meta = isTauri
        ? book
        : (() => {
            const { bytes: _b, coverBlob: _c, fixture: _f, ...rest } = book as webDb.BookRow;
            return rest;
          })();
      items.push({
        kind: "book",
        id: book.id,
        record: bookMetaForSync(meta as Book),
        updatedAt: book.updatedAt ?? book.createdAt ?? nowIso(),
        fileHash: book.fileHash,
        blobJobs: jobs,
      });
    }
    const notes = isTauri ? await db.listAllNotes() : await webDb.listAllNotes();
    for (const note of notes) {
      items.push({ kind: "note", id: note.id, bookId: note.bookId, record: { ...note }, updatedAt: note.updatedAt ?? note.createdAt ?? nowIso(), blobJobs: [] });
    }
    const highlights = isTauri ? await db.listAllHighlights() : await webDb.listAllHighlights();
    for (const highlight of highlights) {
      items.push({ kind: "highlight", id: highlight.id, bookId: highlight.bookId, record: { ...highlight }, updatedAt: highlight.updatedAt ?? highlight.createdAt ?? nowIso(), blobJobs: [] });
    }
    const entities = isTauri ? await db.listAllEntities() : await webDb.listAllEntities();
    for (const entity of entities) {
      const jobs: SweepItem["blobJobs"] = [];
      if (isTauri) {
        if (entity.avatarLocalPath && !entity.avatarLocalPath.startsWith("http")) {
          try {
            const bytes = await readFile(entity.avatarLocalPath);
            if (bytes.byteLength <= MAX_BLOB_BYTES) jobs.push({ field: "avatarBlob", bytes });
          } catch {
            // Avatar ilegible: la entidad viaja sin él.
          }
        }
      } else {
        const row = entity as webDb.EntityRow;
        if (row.avatarBlob && row.avatarBlob.size <= MAX_BLOB_BYTES) {
          jobs.push({ field: "avatarBlob", bytes: new Uint8Array(await row.avatarBlob.arrayBuffer()) });
        }
      }
      const { avatarBlob: _a, ...meta } = entity as webDb.EntityRow;
      items.push({
        kind: "entity",
        id: entity.id,
        bookId: entity.bookId,
        record: { ...meta, avatarLocalPath: entity.avatarLocalPath?.startsWith("http") ? entity.avatarLocalPath : null },
        updatedAt: entity.updatedAt ?? entity.createdAt ?? nowIso(),
        blobJobs: jobs,
      });
    }
    const progress = isTauri ? await db.listAllProgress() : await webDb.listAllProgress();
    for (const p of progress) {
      items.push({ kind: "progress", id: p.bookId, bookId: p.bookId, record: { ...p }, updatedAt: p.updatedAt ?? nowIso(), blobJobs: [] });
    }
    const shelves = isTauri ? await db.listShelves() : await webDb.listShelves();
    for (const shelf of shelves) {
      items.push({ kind: "shelf", id: shelf.id, record: { ...shelf }, updatedAt: shelf.updatedAt ?? shelf.createdAt ?? nowIso(), blobJobs: [] });
    }
    const assignments = isTauri ? await db.listAllAssignments() : await webDb.listAllAssignments();
    for (const assignment of assignments) {
      items.push({ kind: "assignment", id: assignment.bookId, bookId: assignment.bookId, record: { ...assignment }, updatedAt: assignment.updatedAt ?? nowIso(), blobJobs: [] });
    }
    return items;
  },

  async getBlobBytes(kind: SyncKind, id: string, field: BlobField): Promise<Uint8Array | null> {
    if (kind === "book" && field === "epubBlob") {
      const bytes = await getBookBytes(id);
      return bytes ? new Uint8Array(bytes) : null;
    }
    if (kind === "book" && field === "coverBlob") {
      const cover = await getCoverBlob(id);
      return cover ? new Uint8Array(await cover.arrayBuffer()) : null;
    }
    if (kind === "entity" && field === "avatarBlob") {
      if (!isTauri) {
        const row = await webDb.getEntity(id);
        return row?.avatarBlob ? new Uint8Array(await row.avatarBlob.arrayBuffer()) : null;
      }
      const entity = await db.getEntity(id);
      if (!entity?.avatarLocalPath || entity.avatarLocalPath.startsWith("http")) return null;
      try {
        return await readFile(entity.avatarLocalPath);
      } catch {
        return null;
      }
    }
    return null;
  },
};

export type { BlobPointer };
