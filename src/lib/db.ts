/**
 * Cliente de la base de datos local de Minerva.
 *
 * Toda la comunicación con SQLite pasa por `@tauri-apps/plugin-sql`. El
 * esquema se crea y migra en el lado Rust (ver `src-tauri/src/db/mod.rs`),
 * por lo que este módulo solo necesita abrir la conexión y exponer
 * consultas tipadas.
 */
import Database from "@tauri-apps/plugin-sql";

import type {
  Book,
  Bookmark,
  BookWithProgress,
  Entity,
  EntityType,
  Highlight,
  HighlightColor,
  Note,
  ReadingProgress,
  ReadingStats,
  Shelf,
  SyncMeta,
} from "../types";
import type { OutboxEntry, Tombstone } from "./sync/store.ts";
import { parseTagsJson, serializeTags } from "./tags.ts";

/**
 * Conexión lógica a la base de datos. `tauri-plugin-sql` la resuelve contra
 * el directorio de datos de la aplicación (`$APPDATA/minerva`).
 */
export const DB_URL = "sqlite:minerva.db";

/** Fila cruda devuelta por SQLite. */
type Row = Record<string, unknown>;

let connection: Promise<Database> | null = null;

/** Abre (o reutiliza) la conexión con la base de datos local. */
export function getDatabase(): Promise<Database> {
  if (!connection) {
    connection = Database.load(DB_URL);
  }
  return connection;
}

/** Cierra la conexión. Se usa al desmontar la aplicación. */
export async function closeDatabase(): Promise<void> {
  if (!connection) return;
  const db = await connection;
  await db.close();
  connection = null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function asNumber(value: unknown): number {
  return typeof value === "number" ? value : 0;
}

/** Marca LWW en ISO-ms; toda comparación de fusión ocurre en TS, no en SQL. */
function nowIso(): string {
  return new Date().toISOString();
}

function toBook(row: Row): Book {
  return {
    id: String(row.id),
    title: String(row.title),
    author: asString(row.author),
    language: asString(row.language),
    description: asString(row.description),
    coverImagePath: asString(row.cover_image_path),
    filePath: String(row.file_path),
    fileHash: String(row.file_hash),
    fileSizeBytes: asNumber(row.file_size_bytes),
    totalChapters: asNumber(row.total_chapters),
    createdAt: asString(row.created_at),
    lastOpenedAt: asString(row.last_opened_at),
    updatedAt: asString(row.updated_at),
  };
}

function toProgress(row: Row): ReadingProgress {
  return {
    bookId: String(row.book_id),
    currentCfi: String(row.current_cfi),
    percentage: asNumber(row.percentage),
    chapterIndex: asNumber(row.chapter_index),
    chapterTitle: asString(row.chapter_title),
    updatedAt: asString(row.updated_at),
  };
}

function toHighlight(row: Row): Highlight {
  return {
    id: String(row.id),
    bookId: String(row.book_id),
    cfiRange: String(row.cfi_range),
    textContent: String(row.text_content),
    color: asString(row.color) as HighlightColor,
    chapterIndex:
      typeof row.chapter_index === "number" ? row.chapter_index : null,
    tags: parseTagsJson(row.tags),
    createdAt: asString(row.created_at),
    updatedAt: asString(row.updated_at),
  };
}

function toNote(row: Row): Note {
  return {
    id: String(row.id),
    bookId: String(row.book_id),
    chapterIndex: typeof row.chapter_index === "number" ? row.chapter_index : null,
    chapterTitle: asString(row.chapter_title),
    cfiAnchor: asString(row.cfi_anchor),
    quotedText: asString(row.quoted_text),
    contentJson: String(row.content_json),
    contentMarkdown: String(row.content_markdown),
    tags: parseTagsJson(row.tags),
    createdAt: asString(row.created_at),
    updatedAt: asString(row.updated_at),
  };
}

function toEntity(row: Row): Entity {
  return {
    id: String(row.id),
    bookId: String(row.book_id),
    name: String(row.name),
    entityType: (asString(row.entity_type) ?? "character") as EntityType,
    avatarLocalPath: asString(row.avatar_local_path),
    description: asString(row.description),
    wikiUrl: asString(row.wiki_url),
    wikiSummary: asString(row.wiki_summary),
    raeDefinition: asString(row.rae_definition),
    imageSourceUrl: asString(row.image_source_url),
    imageAuthor: asString(row.image_author),
    imageLicense: asString(row.image_license),
    aliases: asString(row.aliases),
    cfiAnchor: asString(row.cfi_anchor),
    createdAt: asString(row.created_at),
    updatedAt: asString(row.updated_at),
  };
}

function toSyncMeta(row: Row): SyncMeta {
  return {
    key: String(row.key),
    value: asString(row.value),
    updatedAt: asString(row.updated_at),
  };
}

/** Lista la biblioteca completa, de la lectura más reciente a la más antigua. */
export async function listBooks(): Promise<BookWithProgress[]> {
  const db = await getDatabase();
  const rows = await db.select<Row[]>(
    `SELECT b.*,
            COALESCE(p.percentage, 0) AS percentage,
            p.chapter_title AS chapter_title,
            bs.shelf_id AS shelf_id
       FROM books b
       LEFT JOIN reading_progress p ON p.book_id = b.id
       LEFT JOIN book_shelves bs ON bs.book_id = b.id
      ORDER BY COALESCE(b.last_opened_at, b.created_at) DESC`,
  );

  return rows.map((row) => ({
    ...toBook(row),
    percentage: asNumber(row.percentage),
    chapterTitle: asString(row.chapter_title),
    shelfId: asString(row.shelf_id),
  }));
}

/** Lista las estanterías por orden de creación. */
export async function listShelves(): Promise<Shelf[]> {
  const db = await getDatabase();
  const rows = await db.select<Row[]>(
    "SELECT * FROM shelves ORDER BY created_at, name",
  );
  return rows.map((row) => ({
    id: String(row.id),
    name: String(row.name),
    createdAt: asString(row.created_at),
    updatedAt: asString(row.updated_at),
  }));
}

/** Crea una estantería nueva. */
export async function insertShelf(shelf: Shelf): Promise<void> {
  const db = await getDatabase();
  await db.execute(
    "INSERT INTO shelves (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)",
    [shelf.id, shelf.name, shelf.createdAt ?? nowIso(), shelf.updatedAt ?? nowIso()],
  );
}

/** Renombra una estantería existente. */
export async function renameShelf(
  shelfId: string,
  name: string,
  at: string = nowIso(),
): Promise<void> {
  const db = await getDatabase();
  await db.execute("UPDATE shelves SET name = ?, updated_at = ? WHERE id = ?", [
    name,
    at,
    shelfId,
  ]);
}

/** Borra una estantería; sus libros quedan sin estantería (cascada). */
export async function deleteShelf(shelfId: string): Promise<void> {
  const db = await getDatabase();
  await db.execute("DELETE FROM shelves WHERE id = ?", [shelfId]);
}

/** Asigna un libro a una estantería (o lo deja sin ella con `null`). */
export async function setBookShelf(
  bookId: string,
  shelfId: string | null,
  at: string = nowIso(),
): Promise<void> {
  const db = await getDatabase();
  if (shelfId === null) {
    await db.execute("DELETE FROM book_shelves WHERE book_id = ?", [bookId]);
    return;
  }
  await db.execute(
    `INSERT INTO book_shelves (book_id, shelf_id, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(book_id) DO UPDATE SET
        shelf_id = excluded.shelf_id,
        updated_at = excluded.updated_at`,
    [bookId, shelfId, at],
  );
}

/** Obtiene un libro por su identificador. */
export async function getBook(bookId: string): Promise<Book | null> {
  const db = await getDatabase();
  const rows = await db.select<Row[]>("SELECT * FROM books WHERE id = ?", [bookId]);
  if (rows.length === 0) return null;
  return toBook(rows[0]);
}

/** Inserta un libro. La sync puede actualizar su fila conservando los datos asociados. */
export async function insertBook(book: Book, { updateExisting = false } = {}): Promise<void> {
  const db = await getDatabase();
  await db.execute(
    `INSERT INTO books (
        id, title, author, language, description, cover_image_path,
        file_path, file_hash, file_size_bytes, total_chapters,
        created_at, last_opened_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ${updateExisting ? `ON CONFLICT(id) DO UPDATE SET
        title = excluded.title,
        author = excluded.author,
        language = excluded.language,
        description = excluded.description,
        cover_image_path = COALESCE(excluded.cover_image_path, books.cover_image_path),
        file_path = excluded.file_path,
        file_hash = excluded.file_hash,
        file_size_bytes = excluded.file_size_bytes,
        total_chapters = excluded.total_chapters,
        created_at = excluded.created_at,
        last_opened_at = excluded.last_opened_at,
        updated_at = excluded.updated_at` : ""}`,
    [
      book.id,
      book.title,
      book.author,
      book.language,
      book.description,
      book.coverImagePath,
      book.filePath,
      book.fileHash,
      book.fileSizeBytes,
      book.totalChapters,
      book.createdAt ?? nowIso(),
      book.lastOpenedAt,
      book.updatedAt ?? nowIso(),
    ],
  );
}

/** Elimina un libro de la biblioteca. Las filas dependientes se borran en cascada. */
export async function deleteBook(bookId: string): Promise<void> {
  const db = await getDatabase();
  // Sin pragma foreign_keys activo: la cascada de hijos locales es explícita.
  await db.execute("DELETE FROM bookmarks WHERE book_id = ?", [bookId]);
  await db.execute("DELETE FROM reading_stats WHERE book_id = ?", [bookId]);
  await db.execute("DELETE FROM books WHERE id = ?", [bookId]);
}

// ── Marcadores y stats de lectura (v2, locales por dispositivo) ────────────
function toBookmark(row: Row): Bookmark {
  return {
    id: String(row.id),
    bookId: String(row.book_id),
    cfi: String(row.cfi),
    label: String(row.label),
    createdAt: asString(row.created_at),
  };
}

export async function listBookmarks(bookId: string): Promise<Bookmark[]> {
  const db = await getDatabase();
  const rows = await db.select<Row[]>(
    "SELECT * FROM bookmarks WHERE book_id = ? ORDER BY created_at",
    [bookId],
  );
  return rows.map(toBookmark);
}

export async function insertBookmark(bookmark: Bookmark): Promise<void> {
  const db = await getDatabase();
  await db.execute(
    "INSERT INTO bookmarks (id, book_id, cfi, label, created_at) VALUES (?, ?, ?, ?, ?)",
    [bookmark.id, bookmark.bookId, bookmark.cfi, bookmark.label, bookmark.createdAt ?? nowIso()],
  );
}

export async function deleteBookmark(bookmarkId: string): Promise<void> {
  const db = await getDatabase();
  await db.execute("DELETE FROM bookmarks WHERE id = ?", [bookmarkId]);
}

export async function updateBookmark(bookmarkId: string, label: string): Promise<void> {
  const db = await getDatabase();
  await db.execute("UPDATE bookmarks SET label = ? WHERE id = ?", [label, bookmarkId]);
}

function toReadingStats(row: Row): ReadingStats {
  let daily: Record<string, number> = {};
  try {
    const parsed = JSON.parse(String(row.daily_seconds ?? "{}")) as Record<string, number>;
    if (parsed && typeof parsed === "object") daily = parsed;
  } catch {
    // JSON corrupto: se empieza de cero sin romper la lectura.
  }
  return {
    bookId: String(row.book_id),
    totalSeconds: typeof row.total_seconds === "number" ? row.total_seconds : 0,
    dailySeconds: daily,
    sessions: typeof row.sessions === "number" ? row.sessions : 0,
    lastReadAt: asString(row.last_read_at),
  };
}

export async function getReadingStats(bookId: string): Promise<ReadingStats | null> {
  const db = await getDatabase();
  const rows = await db.select<Row[]>(
    "SELECT * FROM reading_stats WHERE book_id = ?",
    [bookId],
  );
  return rows.length ? toReadingStats(rows[0]) : null;
}

export async function listReadingStats(): Promise<ReadingStats[]> {
  const db = await getDatabase();
  const rows = await db.select<Row[]>("SELECT * FROM reading_stats");
  return rows.map(toReadingStats);
}

export async function saveReadingStats(stats: ReadingStats): Promise<void> {
  const db = await getDatabase();
  await db.execute(
    `INSERT INTO reading_stats (book_id, total_seconds, daily_seconds, sessions, last_read_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(book_id) DO UPDATE SET
       total_seconds = excluded.total_seconds,
       daily_seconds = excluded.daily_seconds,
       sessions = excluded.sessions,
       last_read_at = excluded.last_read_at`,
    [stats.bookId, stats.totalSeconds, JSON.stringify(stats.dailySeconds), stats.sessions, stats.lastReadAt],
  );
}

/** Marca un libro como abierto ahora mismo. */
export async function touchBook(bookId: string, at: string = nowIso()): Promise<void> {
  const db = await getDatabase();
  await db.execute("UPDATE books SET last_opened_at = ?, updated_at = ? WHERE id = ?", [
    at,
    at,
    bookId,
  ]);
}

/** Recupera el progreso de lectura de un libro. */
export async function getReadingProgress(
  bookId: string,
): Promise<ReadingProgress | null> {
  const db = await getDatabase();
  const rows = await db.select<Row[]>(
    "SELECT * FROM reading_progress WHERE book_id = ?",
    [bookId],
  );
  if (rows.length === 0) return null;
  return toProgress(rows[0]);
}

/** Guarda (o actualiza) el progreso de lectura de un libro. */
export async function saveReadingProgress(
  progress: ReadingProgress,
): Promise<void> {
  const db = await getDatabase();
  await db.execute(
    `INSERT INTO reading_progress (
        book_id, current_cfi, percentage, chapter_index, chapter_title, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(book_id) DO UPDATE SET
        current_cfi = excluded.current_cfi,
        percentage = excluded.percentage,
        chapter_index = excluded.chapter_index,
        chapter_title = excluded.chapter_title,
        updated_at = excluded.updated_at`,
    [
      progress.bookId,
      progress.currentCfi,
      progress.percentage,
      progress.chapterIndex,
      progress.chapterTitle,
      progress.updatedAt ?? nowIso(),
    ],
  );
}

/** Borra el progreso de lectura sin tocar notas, resaltados, entidades ni estadísticas. */
export async function deleteReadingProgress(bookId: string): Promise<void> {
  const db = await getDatabase();
  await db.execute("DELETE FROM reading_progress WHERE book_id = ?", [bookId]);
}

/** Lista los resaltados de un libro, opcionalmente filtrados por capítulo. */
export async function listHighlights(
  bookId: string,
  chapterIndex?: number,
): Promise<Highlight[]> {
  const db = await getDatabase();
  const rows =
    chapterIndex === undefined
      ? await db.select<Row[]>(
          "SELECT * FROM highlights WHERE book_id = ? ORDER BY chapter_index, created_at",
          [bookId],
        )
      : await db.select<Row[]>(
          "SELECT * FROM highlights WHERE book_id = ? AND chapter_index = ? ORDER BY created_at",
          [bookId, chapterIndex],
        );

  return rows.map(toHighlight);
}

/** Inserta o actualiza un resaltado (incluye cambios de color). */
export async function insertHighlight(highlight: Highlight): Promise<void> {
  const db = await getDatabase();
  await db.execute(
    `INSERT INTO highlights (
        id, book_id, cfi_range, text_content, color, chapter_index, tags,
        created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
        book_id = excluded.book_id,
        cfi_range = excluded.cfi_range,
        text_content = excluded.text_content,
        color = excluded.color,
        chapter_index = excluded.chapter_index,
        tags = excluded.tags,
        updated_at = excluded.updated_at`,
    [
      highlight.id,
      highlight.bookId,
      highlight.cfiRange,
      highlight.textContent,
      highlight.color,
      highlight.chapterIndex,
      serializeTags(highlight.tags),
      highlight.createdAt,
      highlight.updatedAt ?? highlight.createdAt ?? null,
    ],
  );
}

/** Elimina un resaltado por su identificador. */
export async function deleteHighlight(highlightId: string): Promise<void> {
  const db = await getDatabase();
  await db.execute("DELETE FROM highlights WHERE id = ?", [highlightId]);
}

/** Lista todas las notas de todos los libros (sweep de sincronización). */
export async function listAllNotes(): Promise<Note[]> {
  const db = await getDatabase();
  const rows = await db.select<Row[]>("SELECT * FROM notes");
  return rows.map(toNote);
}

/** Lista todos los resaltados (sweep de sincronización). */
export async function listAllHighlights(): Promise<Highlight[]> {
  const db = await getDatabase();
  const rows = await db.select<Row[]>("SELECT * FROM highlights");
  return rows.map(toHighlight);
}

/** Lista todas las entidades (sweep de sincronización). */
export async function listAllEntities(): Promise<Entity[]> {
  const db = await getDatabase();
  const rows = await db.select<Row[]>("SELECT * FROM entities");
  return rows.map(toEntity);
}

/** Lista todo el progreso de lectura (sweep de sincronización). */
export async function listAllProgress(): Promise<ReadingProgress[]> {
  const db = await getDatabase();
  const rows = await db.select<Row[]>("SELECT * FROM reading_progress");
  return rows.map(toProgress);
}

/** Lista todas las asignaciones libro → estantería (sweep). */
export async function listAllAssignments(): Promise<
  { bookId: string; shelfId: string; updatedAt: string | null }[]
> {
  const db = await getDatabase();
  const rows = await db.select<Row[]>("SELECT * FROM book_shelves");
  return rows.map((row) => ({
    bookId: String(row.book_id),
    shelfId: String(row.shelf_id),
    updatedAt: asString(row.updated_at),
  }));
}

/** Obtiene una entidad por id (sincronización). */
export async function getEntity(entityId: string): Promise<Entity | null> {
  const db = await getDatabase();
  const rows = await db.select<Row[]>("SELECT * FROM entities WHERE id = ?", [entityId]);
  if (rows.length === 0) return null;
  return toEntity(rows[0]);
}

/** Obtiene una nota por id (sincronización). */
export async function getNote(noteId: string): Promise<Note | null> {
  const db = await getDatabase();
  const rows = await db.select<Row[]>("SELECT * FROM notes WHERE id = ?", [noteId]);
  if (rows.length === 0) return null;
  return toNote(rows[0]);
}

/** Obtiene un resaltado por id (sincronización). */
export async function getHighlight(highlightId: string): Promise<Highlight | null> {
  const db = await getDatabase();
  const rows = await db.select<Row[]>("SELECT * FROM highlights WHERE id = ?", [highlightId]);
  if (rows.length === 0) return null;
  return toHighlight(rows[0]);
}

/** Obtiene una estantería por id (sincronización). */
export async function getShelf(shelfId: string): Promise<Shelf | null> {
  const db = await getDatabase();
  const rows = await db.select<Row[]>("SELECT * FROM shelves WHERE id = ?", [shelfId]);
  if (rows.length === 0) return null;
  const row = rows[0];
  return {
    id: String(row.id),
    name: String(row.name),
    createdAt: asString(row.created_at),
    updatedAt: asString(row.updated_at),
  };
}

/** Lista las notas de un libro, opcionalmente filtradas por capítulo. */
export async function listNotes(
  bookId: string,
  chapterIndex?: number,
): Promise<Note[]> {
  const db = await getDatabase();
  const rows =
    chapterIndex === undefined
      ? await db.select<Row[]>(
          "SELECT * FROM notes WHERE book_id = ? ORDER BY chapter_index IS NULL, chapter_index, created_at",
          [bookId],
        )
      : await db.select<Row[]>(
          "SELECT * FROM notes WHERE book_id = ? AND chapter_index = ? ORDER BY created_at",
          [bookId, chapterIndex],
        );

  return rows.map(toNote);
}

/** Inserta o actualiza una nota del cuaderno. */
export async function upsertNote(note: Note): Promise<void> {
  const db = await getDatabase();
  await db.execute(
    `INSERT INTO notes (
        id, book_id, chapter_index, chapter_title, cfi_anchor,
        quoted_text, content_json, content_markdown, tags, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
        chapter_index = excluded.chapter_index,
        chapter_title = excluded.chapter_title,
        cfi_anchor = excluded.cfi_anchor,
        quoted_text = excluded.quoted_text,
        content_json = excluded.content_json,
        content_markdown = excluded.content_markdown,
        tags = excluded.tags,
        updated_at = excluded.updated_at`,
    [
      note.id,
      note.bookId,
      note.chapterIndex,
      note.chapterTitle,
      note.cfiAnchor,
      note.quotedText,
      note.contentJson,
      note.contentMarkdown,
      serializeTags(note.tags),
      note.createdAt ?? nowIso(),
      note.updatedAt ?? nowIso(),
    ],
  );
}

/** Elimina una nota del cuaderno. */
export async function deleteNote(noteId: string): Promise<void> {
  const db = await getDatabase();
  await db.execute("DELETE FROM notes WHERE id = ?", [noteId]);
}

/** Lista las entidades (personajes, conceptos, lugares y términos) de un libro. */
export async function listEntities(bookId: string): Promise<Entity[]> {
  const db = await getDatabase();
  const rows = await db.select<Row[]>(
    "SELECT * FROM entities WHERE book_id = ? ORDER BY name",
    [bookId],
  );

  return rows.map(toEntity);
}

/** Inserta o actualiza una entidad del inspector. */
export async function upsertEntity(entity: Entity): Promise<void> {
  const db = await getDatabase();
  await db.execute(
    `INSERT INTO entities (
        id, book_id, name, entity_type, avatar_local_path,
        description, wiki_url, wiki_summary, rae_definition,
        image_source_url, image_author, image_license, aliases, cfi_anchor,
        created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        entity_type = excluded.entity_type,
        avatar_local_path = excluded.avatar_local_path,
        description = excluded.description,
        wiki_url = excluded.wiki_url,
        wiki_summary = excluded.wiki_summary,
        rae_definition = excluded.rae_definition,
        image_source_url = excluded.image_source_url,
        image_author = excluded.image_author,
        image_license = excluded.image_license,
        aliases = excluded.aliases,
        cfi_anchor = excluded.cfi_anchor,
        updated_at = excluded.updated_at`,
    [
      entity.id,
      entity.bookId,
      entity.name,
      entity.entityType,
      entity.avatarLocalPath,
      entity.description,
      entity.wikiUrl,
      entity.wikiSummary,
      entity.raeDefinition,
      entity.imageSourceUrl,
      entity.imageAuthor,
      entity.imageLicense,
      entity.aliases,
      entity.cfiAnchor ?? null,
      entity.createdAt ?? nowIso(),
      entity.updatedAt ?? nowIso(),
    ],
  );
}

/** Elimina una entidad del inspector. */
export async function deleteEntity(entityId: string): Promise<void> {
  const db = await getDatabase();
  await db.execute("DELETE FROM entities WHERE id = ?", [entityId]);
}

/** Lee una clave del estado de sincronización. */
export async function getSyncMeta(key: string): Promise<string | null> {
  const db = await getDatabase();
  const rows = await db.select<Row[]>(
    "SELECT value FROM sync_meta WHERE key = ?",
    [key],
  );
  if (rows.length === 0) return null;
  return asString(rows[0].value);
}

/** Guarda una clave del estado de sincronización. */
export async function setSyncMeta(key: string, value: string): Promise<void> {
  const db = await getDatabase();
  await db.execute(
    `INSERT INTO sync_meta (key, value, updated_at)
     VALUES (?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(key) DO UPDATE SET
        value = excluded.value,
        updated_at = CURRENT_TIMESTAMP`,
    [key, value],
  );
}

/** Lista todas las claves del estado de sincronización. */
export async function listSyncMeta(): Promise<SyncMeta[]> {
  const db = await getDatabase();
  const rows = await db.select<Row[]>("SELECT * FROM sync_meta ORDER BY key");
  return rows.map(toSyncMeta);
}

/** Lee un ajuste local de la aplicación (p. ej. tipografía del lector). */
export async function getAppSetting(key: string): Promise<string | null> {
  const db = await getDatabase();
  const rows = await db.select<Row[]>(
    "SELECT value FROM app_settings WHERE key = ?",
    [key],
  );
  if (rows.length === 0) return null;
  return asString(rows[0].value);
}

/** Lee una consulta cacheada (RAE / Wikipedia / Wikcionario). */
export async function getLookupCache(
  source: string,
  query: string,
  lang: string,
): Promise<string | null> {
  const db = await getDatabase();
  const rows = await db.select<Row[]>(
    "SELECT response_json FROM lookup_cache WHERE source = ? AND query = ? AND lang = ?",
    [source, query, lang],
  );
  if (rows.length === 0) return null;
  return asString(rows[0].response_json);
}

/** Guarda (o actualiza) una consulta en la caché local. */
export async function setLookupCache(
  source: string,
  query: string,
  lang: string,
  responseJson: string,
): Promise<void> {
  const db = await getDatabase();
  await db.execute(
    `INSERT INTO lookup_cache (source, query, lang, response_json, fetched_at)
     VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(source, query, lang) DO UPDATE SET
        response_json = excluded.response_json,
        fetched_at = CURRENT_TIMESTAMP`,
    [source, query, lang, responseJson],
  );
}

/** Guarda un ajuste local de la aplicación. */
export async function setAppSetting(key: string, value: string): Promise<void> {
  const db = await getDatabase();
  await db.execute(
    `INSERT INTO app_settings (key, value, updated_at)
     VALUES (?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(key) DO UPDATE SET
        value = excluded.value,
        updated_at = CURRENT_TIMESTAMP`,
    [key, value],
  );
}

function toOutbox(row: Row): OutboxEntry {
  return {
    slotKey: String(row.slot_key),
    kind: String(row.kind),
    recordId: String(row.record_id),
    payloadJson: String(row.payload_json),
    createdAt: String(row.created_at),
    attempts: asNumber(row.attempts),
    nextAttemptAt: String(row.next_attempt_at),
  };
}

/** Lista el outbox persistente ordenado por antigüedad. */
export async function outboxList(): Promise<OutboxEntry[]> {
  const db = await getDatabase();
  const rows = await db.select<Row[]>("SELECT * FROM sync_outbox ORDER BY created_at");
  return rows.map(toOutbox);
}

/** Inserta o reemplaza una entrada del outbox por slot. */
export async function outboxPut(entry: OutboxEntry): Promise<void> {
  const db = await getDatabase();
  await db.execute(
    `INSERT INTO sync_outbox (
        slot_key, kind, record_id, payload_json, created_at, attempts, next_attempt_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(slot_key) DO UPDATE SET
        kind = excluded.kind,
        record_id = excluded.record_id,
        payload_json = excluded.payload_json,
        created_at = excluded.created_at,
        attempts = excluded.attempts,
        next_attempt_at = excluded.next_attempt_at`,
    [
      entry.slotKey,
      entry.kind,
      entry.recordId,
      entry.payloadJson,
      entry.createdAt,
      entry.attempts,
      entry.nextAttemptAt,
    ],
  );
}

/** Elimina una entrada publicada del outbox. */
export async function outboxDelete(slotKey: string): Promise<void> {
  const db = await getDatabase();
  await db.execute("DELETE FROM sync_outbox WHERE slot_key = ?", [slotKey]);
}

/** Vacía el outbox (olvidar clave). */
export async function outboxClear(): Promise<void> {
  const db = await getDatabase();
  await db.execute("DELETE FROM sync_outbox");
}

function toTombstone(row: Row): Tombstone {
  return {
    kind: String(row.kind),
    recordId: String(row.record_id),
    bookId: asString(row.book_id),
    deletedAt: String(row.deleted_at),
    deviceId: String(row.device_id),
  };
}

/** Lista los tombstones retenidos para propagar borrados. */
export async function tombstoneList(): Promise<Tombstone[]> {
  const db = await getDatabase();
  const rows = await db.select<Row[]>("SELECT * FROM sync_tombstones");
  return rows.map(toTombstone);
}

/** Registra (o actualiza) un tombstone. */
export async function tombstonePut(tombstone: Tombstone): Promise<void> {
  const db = await getDatabase();
  await db.execute(
    `INSERT INTO sync_tombstones (kind, record_id, book_id, deleted_at, device_id)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(kind, record_id) DO UPDATE SET
        book_id = excluded.book_id,
        deleted_at = excluded.deleted_at,
        device_id = excluded.device_id`,
    [
      tombstone.kind,
      tombstone.recordId,
      tombstone.bookId ?? null,
      tombstone.deletedAt,
      tombstone.deviceId,
    ],
  );
}

/** Elimina un tombstone (p. ej. tras resurrección por edit-after-delete). */
export async function tombstoneDeleteFor(kind: string, recordId: string): Promise<void> {
  const db = await getDatabase();
  await db.execute("DELETE FROM sync_tombstones WHERE kind = ? AND record_id = ?", [
    kind,
    recordId,
  ]);
}

/** Vacía los tombstones (olvidar clave). */
export async function tombstoneClear(): Promise<void> {
  const db = await getDatabase();
  await db.execute("DELETE FROM sync_tombstones");
}
