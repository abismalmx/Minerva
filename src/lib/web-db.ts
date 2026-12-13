/**
 * Almacén local persistente de la vista previa web (IndexedDB).
 *
 * Espeja el esquema SQLite de Tauri para que la sincronización descentralizada
 * opere sobre los mismos registros en ambas plataformas. Los libros guardan
 * sus bytes y portada como Blobs en la misma fila; las entidades su avatar.
 * `ensureReady()` repone las muestras que falten y migra el localStorage
 * antiguo una sola vez; es memoizado e idempotente (seguro bajo StrictMode).
 *
 * Reglas de transacción: nunca se awaits trabajo ajeno a IDB dentro de una
 * transacción; meta + Blob se escriben en la misma tx; el éxito se espera con
 * `tx.oncomplete`. Ningún path emite ruido de consola: los fallos se propagan
 * como errores tipados o se tragan en la migración best-effort.
 */
import { FIXTURE_BOOKS } from "./web-fixtures";
import { normalizeTags, parseTagsJson } from "./tags.ts";
import { emptySyncState, type SyncState } from "./sync/store.ts";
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
} from "../types";

const DB_NAME = "minerva";
const DB_VERSION = 2;

export interface BookRow extends Book {
  fixture?: boolean;
  bytes?: Blob;
  coverBlob?: Blob;
}

export interface EntityRow extends Entity {
  avatarBlob?: Blob;
}

export interface AssignmentRow {
  bookId: string;
  shelfId: string;
  updatedAt: string | null;
}

export interface TombstoneRow {
  kind: string;
  recordId: string;
  bookId?: string | null;
  deletedAt: string;
  deviceId: string;
}

export interface OutboxRow {
  slotKey: string;
  kind: string;
  recordId: string;
  payloadJson: string;
  createdAt: string;
  attempts: number;
  nextAttemptAt: string;
}

export interface SyncConfigRow {
  key: "config";
  v: 1;
  saltB64: string;
  deviceId: string;
  deviceName: string;
  relays: string[];
  blossomServers: string[];
  enabled: boolean;
  check: string;
}

export type SyncStateRow = SyncState & { key: "state" };

const STORES = [
  "books",
  "notes",
  "highlights",
  "entities",
  "progress",
  "shelves",
  "assignments",
  "tombstones",
  "outbox",
  "syncState",
  "bookmarks",
  "readingStats",
] as const;

type StoreName = (typeof STORES)[number];

let readyPromise: Promise<IDBDatabase> | null = null;

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Fallo de IndexedDB."));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Transacción fallida."));
    tx.onabort = () => reject(tx.error ?? new Error("Transacción abortada."));
  });
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, DB_VERSION);
    open.onupgradeneeded = () => {
      const db = open.result;
      if (!db.objectStoreNames.contains("books")) {
        const books = db.createObjectStore("books", { keyPath: "id" });
        books.createIndex("fileHash", "fileHash", { unique: false });
        books.createIndex("updatedAt", "updatedAt", { unique: false });
      }
      for (const name of ["notes", "highlights", "entities"] as const) {
        if (!db.objectStoreNames.contains(name)) {
          const store = db.createObjectStore(name, { keyPath: "id" });
          store.createIndex("bookId", "bookId", { unique: false });
        }
      }
      if (!db.objectStoreNames.contains("progress")) {
        db.createObjectStore("progress", { keyPath: "bookId" });
      }
      if (!db.objectStoreNames.contains("shelves")) {
        db.createObjectStore("shelves", { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains("assignments")) {
        db.createObjectStore("assignments", { keyPath: "bookId" });
      }
      if (!db.objectStoreNames.contains("tombstones")) {
        const tombstones = db.createObjectStore("tombstones", {
          keyPath: ["kind", "recordId"],
        });
        tombstones.createIndex("bookId", "bookId", { unique: false });
      }
      if (!db.objectStoreNames.contains("outbox")) {
        const outbox = db.createObjectStore("outbox", { keyPath: "slotKey" });
        outbox.createIndex("nextAttemptAt", "nextAttemptAt", { unique: false });
      }
      if (!db.objectStoreNames.contains("syncState")) {
        db.createObjectStore("syncState", { keyPath: "key" });
      }
      // v2 (paridad Readest): marcadores y stats, locales por dispositivo.
      if (!db.objectStoreNames.contains("bookmarks")) {
        const bookmarks = db.createObjectStore("bookmarks", { keyPath: "id" });
        bookmarks.createIndex("bookId", "bookId", { unique: false });
      }
      if (!db.objectStoreNames.contains("readingStats")) {
        db.createObjectStore("readingStats", { keyPath: "bookId" });
      }
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error ?? new Error("No se pudo abrir IndexedDB."));
    open.onblocked = () => reject(new Error("IndexedDB bloqueada por otra pestaña."));
  });
}

/** Abre la BD, repone las muestras que falten y migra el localStorage antiguo. */
export function ensureReady(): Promise<IDBDatabase> {
  if (!readyPromise) {
    readyPromise = (async () => {
      const db = await openDatabase();
      await seedFixtures(db);
      migrateLegacy(db);
      return db;
    })().catch((cause) => {
      readyPromise = null;
      throw cause;
    });
  }
  return readyPromise;
}

async function seedFixtures(db: IDBDatabase): Promise<void> {
  // Se repone cada muestra que falte, no solo al estrenar la base: un perfil
  // que ya tenía libros importados (o al que le borraron una muestra) se
  // quedaría sin la biblioteca de prueba y la vista previa abriría la
  // estantería con una sola portada.
  const tx = db.transaction("books", "readwrite");
  const store = tx.objectStore("books");
  for (const fixture of FIXTURE_BOOKS) {
    const existing = await request(store.getKey(fixture.id));
    if (existing !== undefined) continue;
    const { percentage: _p, chapterTitle: _c, shelfId: _s, ...meta } = fixture;
    store.put({ ...meta, fixture: true } satisfies BookRow);
  }
  await txDone(tx);
}

const MIGRATED_KEY = "minerva.web-migrated.v1";

function migrateLegacy(db: IDBDatabase): void {
  try {
    if (localStorage.getItem(MIGRATED_KEY)) return;
    const deletedRaw = localStorage.getItem("minerva.deleted.books");
    const lastOpenedRaw = localStorage.getItem("minerva.last-opened.v1");
    const shelvesRaw = localStorage.getItem("minerva.shelves.v1");
    const tx = db.transaction(
      ["books", "shelves", "assignments", "tombstones"],
      "readwrite",
    );
    const books = tx.objectStore("books");
    const now = new Date().toISOString();
    if (deletedRaw) {
      for (const id of JSON.parse(deletedRaw) as string[]) {
        books.delete(id);
        tx.objectStore("tombstones").put({
          kind: "book",
          recordId: id,
          bookId: id,
          deletedAt: now,
          deviceId: "legacy",
        } satisfies TombstoneRow);
      }
    }
    if (lastOpenedRaw) {
      const entries = Object.entries(JSON.parse(lastOpenedRaw) as Record<string, string>);
      for (const [id, at] of entries) {
        const get = books.get(id);
        get.onsuccess = () => {
          const row = get.result as BookRow | undefined;
          if (row) books.put({ ...row, lastOpenedAt: at, updatedAt: at });
        };
      }
    }
    if (shelvesRaw) {
      const parsed = JSON.parse(shelvesRaw) as {
        shelves?: Shelf[];
        assignments?: Record<string, string>;
      };
      for (const shelf of parsed.shelves ?? []) {
        tx.objectStore("shelves").put({ ...shelf, updatedAt: shelf.updatedAt ?? now });
      }
      for (const [bookId, shelfId] of Object.entries(parsed.assignments ?? {})) {
        tx.objectStore("assignments").put({ bookId, shelfId, updatedAt: now });
      }
    }
    tx.oncomplete = () => {
      try {
        localStorage.setItem(MIGRATED_KEY, "1");
        localStorage.removeItem("minerva.deleted.books");
        localStorage.removeItem("minerva.last-opened.v1");
        localStorage.removeItem("minerva.shelves.v1");
      } catch {
        // Sin localStorage: la migración ya se aplicó a IDB.
      }
    };
  } catch {
    // Migración best-effort: el almacén nuevo funciona aunque falle.
  }
}

async function store(name: StoreName, mode: IDBTransactionMode): Promise<IDBObjectStore> {
  const db = await ensureReady();
  return db.transaction(name, mode).objectStore(name);
}

async function getAll<T>(name: StoreName): Promise<T[]> {
  return request((await store(name, "readonly")).getAll() as IDBRequest<T[]>);
}

async function getOne<T>(name: StoreName, key: IDBValidKey): Promise<T | undefined> {
  return request((await store(name, "readonly")).get(key) as IDBRequest<T | undefined>);
}

async function putOne(name: StoreName, value: unknown): Promise<void> {
  const db = await ensureReady();
  const tx = db.transaction(name, "readwrite");
  tx.objectStore(name).put(value);
  await txDone(tx);
}

async function deleteOne(name: StoreName, key: IDBValidKey): Promise<void> {
  const db = await ensureReady();
  const tx = db.transaction(name, "readwrite");
  tx.objectStore(name).delete(key);
  await txDone(tx);
}

function byRecent(a: BookWithProgress, b: BookWithProgress): number {
  return (b.lastOpenedAt ?? b.createdAt ?? "").localeCompare(
    a.lastOpenedAt ?? a.createdAt ?? "",
  );
}

/** Biblioteca completa con progreso y estantería, como el SELECT de Tauri. */
export async function listBooks(): Promise<BookWithProgress[]> {
  const db = await ensureReady();
  const tx = db.transaction(["books", "progress", "assignments"], "readonly");
  const [rows, progress, assignments] = await Promise.all([
    request(tx.objectStore("books").getAll() as IDBRequest<BookRow[]>),
    request(tx.objectStore("progress").getAll() as IDBRequest<ReadingProgress[]>),
    request(tx.objectStore("assignments").getAll() as IDBRequest<AssignmentRow[]>),
  ]);
  await txDone(tx);
  const progressByBook = new Map(progress.map((p) => [p.bookId, p]));
  const shelfByBook = new Map(assignments.map((a) => [a.bookId, a.shelfId]));
  return rows
    .map((row) => {
      const p = progressByBook.get(row.id);
      const { bytes: _b, coverBlob: _c, fixture: _f, ...meta } = row;
      return {
        ...meta,
        percentage: p?.percentage ?? 0,
        chapterTitle: p?.chapterTitle ?? null,
        shelfId: shelfByBook.get(row.id) ?? null,
      } satisfies BookWithProgress;
    })
    .sort(byRecent);
}

export async function getBook(bookId: string): Promise<BookRow | null> {
  return (await getOne<BookRow>("books", bookId)) ?? null;
}

/** Filas completas de libros (con bytes/portada) para el sweep de sync. */
export async function listBookRows(): Promise<BookRow[]> {
  return getAll<BookRow>("books");
}

export async function putBook(row: BookRow): Promise<void> {
  await putOne("books", row);
}

/** Borra el libro y todos sus hijos en una sola transacción. */
export async function deleteBook(bookId: string): Promise<void> {
  const db = await ensureReady();
  const tx = db.transaction(
    ["books", "notes", "highlights", "entities", "progress", "assignments", "tombstones", "bookmarks", "readingStats"],
    "readwrite",
  );
  tx.objectStore("books").delete(bookId);
  for (const name of ["notes", "highlights", "entities", "bookmarks"] as const) {
    const index = tx.objectStore(name).index("bookId");
    const keys = await request(index.getAllKeys(IDBKeyRange.only(bookId)));
    for (const key of keys) tx.objectStore(name).delete(key);
  }
  tx.objectStore("progress").delete(bookId);
  tx.objectStore("assignments").delete(bookId);
  tx.objectStore("readingStats").delete(bookId);
  const tombIndex = tx.objectStore("tombstones").index("bookId");
  const tombKeys = await request(tombIndex.getAllKeys(IDBKeyRange.only(bookId)));
  for (const key of tombKeys) tx.objectStore("tombstones").delete(key);
  await txDone(tx);
}

export async function getBookBytes(bookId: string): Promise<ArrayBuffer | null> {
  const row = await getBook(bookId);
  if (!row?.bytes) return null;
  return row.bytes.arrayBuffer();
}

export async function getCoverBlob(bookId: string): Promise<Blob | null> {
  const row = await getBook(bookId);
  return row?.coverBlob ?? null;
}

export async function listNotes(bookId: string): Promise<Note[]> {
  const rows = await getAll<Note>("notes");
  return rows
    .filter((note) => note.bookId === bookId)
    .map((note) => ({ ...note, tags: parseTagsJson(note.tags) }))
    .sort(
      (a, b) =>
        (a.chapterIndex === null ? 1 : 0) - (b.chapterIndex === null ? 1 : 0) ||
        (a.chapterIndex ?? 0) - (b.chapterIndex ?? 0) ||
        (a.createdAt ?? "").localeCompare(b.createdAt ?? ""),
    );
}

export async function listAllNotes(): Promise<Note[]> {
  const rows = await getAll<Note>("notes");
  return rows.map((note) => ({ ...note, tags: parseTagsJson(note.tags) }));
}

export async function putNote(note: Note): Promise<void> {
  await putOne("notes", { ...note, tags: normalizeTags(note.tags) });
}

export async function deleteNote(noteId: string): Promise<void> {
  await deleteOne("notes", noteId);
}

export async function listHighlights(bookId: string): Promise<Highlight[]> {
  const rows = await getAll<Highlight>("highlights");
  return rows
    .filter((h) => h.bookId === bookId)
    .map((highlight) => ({ ...highlight, tags: parseTagsJson(highlight.tags) }))
    .sort(
      (a, b) =>
        (a.chapterIndex ?? 0) - (b.chapterIndex ?? 0) ||
        (a.createdAt ?? "").localeCompare(b.createdAt ?? ""),
    );
}

export async function listAllHighlights(): Promise<Highlight[]> {
  const rows = await getAll<Highlight>("highlights");
  return rows.map((highlight) => ({ ...highlight, tags: parseTagsJson(highlight.tags) }));
}

export async function putHighlight(highlight: Highlight): Promise<void> {
  await putOne("highlights", { ...highlight, tags: normalizeTags(highlight.tags) });
}

export async function deleteHighlight(highlightId: string): Promise<void> {
  await deleteOne("highlights", highlightId);
}

export async function listEntities(bookId: string): Promise<EntityRow[]> {
  const rows = await getAll<EntityRow>("entities");
  return rows
    .filter((entity) => entity.bookId === bookId)
    .sort((a, b) => a.name.localeCompare(b.name, "es"));
}

export async function listAllEntities(): Promise<EntityRow[]> {
  return getAll<EntityRow>("entities");
}

export async function getEntity(entityId: string): Promise<EntityRow | null> {
  return (await getOne<EntityRow>("entities", entityId)) ?? null;
}

export async function putEntity(entity: EntityRow): Promise<void> {
  await putOne("entities", entity);
}

export async function deleteEntity(entityId: string): Promise<void> {
  await deleteOne("entities", entityId);
}

export async function getProgress(bookId: string): Promise<ReadingProgress | null> {
  return (await getOne<ReadingProgress>("progress", bookId)) ?? null;
}

export async function listAllProgress(): Promise<ReadingProgress[]> {
  return getAll<ReadingProgress>("progress");
}

export async function putProgress(progress: ReadingProgress): Promise<void> {
  await putOne("progress", progress);
}

/** Borra solo el marcador de progreso; notas, resaltados y tiempo leído siguen. */
export async function deleteProgress(bookId: string): Promise<void> {
  await deleteOne("progress", bookId);
}

export async function listShelves(): Promise<Shelf[]> {
  const rows = await getAll<Shelf>("shelves");
  return rows.sort(
    (a, b) =>
      (a.createdAt ?? "").localeCompare(b.createdAt ?? "") ||
      a.name.localeCompare(b.name, "es"),
  );
}

export async function putShelf(shelf: Shelf): Promise<void> {
  await putOne("shelves", shelf);
}

export async function deleteShelf(shelfId: string): Promise<void> {
  const db = await ensureReady();
  const tx = db.transaction(["shelves", "assignments"], "readwrite");
  tx.objectStore("shelves").delete(shelfId);
  const assignments = tx.objectStore("assignments");
  const all = await request(assignments.getAll() as IDBRequest<AssignmentRow[]>);
  for (const row of all) {
    if (row.shelfId === shelfId) assignments.delete(row.bookId);
  }
  await txDone(tx);
}

export async function getAssignment(bookId: string): Promise<AssignmentRow | null> {
  return (await getOne<AssignmentRow>("assignments", bookId)) ?? null;
}

export async function listAllAssignments(): Promise<AssignmentRow[]> {
  return getAll<AssignmentRow>("assignments");
}

export async function putAssignment(row: AssignmentRow): Promise<void> {
  await putOne("assignments", row);
}

export async function deleteAssignment(bookId: string): Promise<void> {
  await deleteOne("assignments", bookId);
}

export async function listTombstones(): Promise<TombstoneRow[]> {
  return getAll<TombstoneRow>("tombstones");
}

export async function putTombstone(row: TombstoneRow): Promise<void> {
  await putOne("tombstones", row);
}

export async function deleteTombstone(kind: string, recordId: string): Promise<void> {
  await deleteOne("tombstones", [kind, recordId]);
}

export async function clearTombstones(): Promise<void> {
  const db = await ensureReady();
  const tx = db.transaction("tombstones", "readwrite");
  tx.objectStore("tombstones").clear();
  await txDone(tx);
}

export async function outboxList(): Promise<OutboxRow[]> {
  const rows = await getAll<OutboxRow>("outbox");
  return rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function outboxPut(row: OutboxRow): Promise<void> {
  await putOne("outbox", row);
}

export async function outboxDelete(slotKey: string): Promise<void> {
  await deleteOne("outbox", slotKey);
}

export async function outboxClear(): Promise<void> {
  const db = await ensureReady();
  const tx = db.transaction("outbox", "readwrite");
  tx.objectStore("outbox").clear();
  await txDone(tx);
}

// ── Marcadores y stats de lectura (v2, locales por dispositivo) ────────────
export async function listBookmarks(bookId: string): Promise<Bookmark[]> {
  const rows = await getAll<Bookmark>("bookmarks");
  return rows
    .filter((b) => b.bookId === bookId)
    .sort((a, b) => (a.createdAt ?? "").localeCompare(b.createdAt ?? ""));
}

export async function putBookmark(bookmark: Bookmark): Promise<void> {
  await putOne("bookmarks", bookmark);
}

export async function deleteBookmark(bookmarkId: string): Promise<void> {
  await deleteOne("bookmarks", bookmarkId);
}

export async function updateBookmark(bookmarkId: string, label: string): Promise<void> {
  const existing = await getOne<Bookmark>("bookmarks", bookmarkId);
  if (!existing) return;
  await putOne("bookmarks", { ...existing, label });
}

export async function getReadingStats(bookId: string): Promise<ReadingStats | null> {
  return (await getOne<ReadingStats>("readingStats", bookId)) ?? null;
}

export async function putReadingStats(stats: ReadingStats): Promise<void> {
  await putOne("readingStats", stats);
}

export async function listReadingStats(): Promise<ReadingStats[]> {
  return getAll<ReadingStats>("readingStats");
}

export async function getSyncConfig(): Promise<SyncConfigRow | null> {
  return (await getOne<SyncConfigRow>("syncState", "config")) ?? null;
}

export async function setSyncConfig(config: SyncConfigRow): Promise<void> {
  await putOne("syncState", config);
}

export async function getSyncState(): Promise<SyncStateRow> {
  const stored = await getOne<SyncStateRow>("syncState", "state");
  return { ...emptySyncState(), ...stored, key: "state" };
}

export async function setSyncState(state: SyncStateRow): Promise<void> {
  await putOne("syncState", state);
}
