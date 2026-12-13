/**
 * Minerva — modelo de datos en TypeScript.
 *
 * These interfaces mirror one-to-one the SQLite schema defined in
 * `src-tauri/src/db/schema.sql`. Field names use `camelCase` here and are
 * converted to `snake_case` at the query boundary by `src/lib/db.ts`.
 */

/** A book stored in the local library. */
export interface Book {
  id: string;
  title: string;
  author: string | null;
  language: string | null;
  description: string | null;
  /** Absolute path of the cover image inside `$APPDATA/covers/`. */
  coverImagePath: string | null;
  /** Absolute path of the `.epub` file inside `$APPDATA/books/`. */
  filePath: string;
  /** SHA-256 of the file, used to detect duplicates. */
  fileHash: string;
  fileSizeBytes: number;
  totalChapters: number;
  createdAt: string | null;
  lastOpenedAt: string | null;
  /** Marca LWW para sincronización; los registros legacy pueden no tenerla. */
  updatedAt?: string | null;
}

/** Reading position of a book, anchored to a CFI range. */
export interface ReadingProgress {
  bookId: string;
  currentCfi: string;
  percentage: number;
  chapterIndex: number;
  chapterTitle: string | null;
  updatedAt: string | null;
}

/** A highlighted passage inside the EPUB text. */
export interface Highlight {
  id: string;
  bookId: string;
  cfiRange: string;
  textContent: string;
  color: HighlightColor;
  chapterIndex: number | null;
  /** Etiquetas canónicas `tema/subtema`; legacy sin columna → `[]`. */
  tags: string[];
  createdAt: string | null;
  /** Marca LWW para sincronización; null en resaltados legacy. */
  updatedAt: string | null;
}

/** Available highlight colors. */
export const HIGHLIGHT_COLORS = [
  "yellow",
  "green",
  "blue",
  "pink",
  "purple",
] as const;

export type HighlightPresetColor = (typeof HIGHLIGHT_COLORS)[number];
export type HighlightColor = HighlightPresetColor | (string & {});

/**
 * Side-panel entry. With `cfiAnchor` it is a «nota» anchored to a passage
 * (created from a selection or a highlight); without it, a free «apunte»
 * of the book notebook, catalogued by chapter or whole book.
 */
export interface Note {
  id: string;
  bookId: string;
  /** `null` means the note is a global note for the whole book. */
  chapterIndex: number | null;
  chapterTitle: string | null;
  cfiAnchor: string | null;
  quotedText: string | null;
  /** TipTap document serialized as JSON. */
  contentJson: string;
  /** Markdown rendering of the note, ready to export. */
  contentMarkdown: string;
  /** Etiquetas canónicas `tema/subtema`; legacy sin columna → `[]`. */
  tags: string[];
  createdAt: string | null;
  updatedAt: string | null;
}

/** Kind of entity tracked by the inspector. */
export const ENTITY_TYPES = ["character", "concept", "location", "term"] as const;

export type EntityType = (typeof ENTITY_TYPES)[number];

/** A character, concept, place or term associated with a book. */
export interface Entity {
  id: string;
  bookId: string;
  name: string;
  entityType: EntityType;
  /** Absolute path of the avatar inside `$APPDATA/entities/`. */
  avatarLocalPath: string | null;
  description: string | null;
  wikiUrl: string | null;
  wikiSummary: string | null;
  raeDefinition: string | null;
  /** Source page of the avatar image (Wikimedia attribution). */
  imageSourceUrl: string | null;
  imageAuthor: string | null;
  imageLicense: string | null;
  /** Variantes del nombre para búsquedas y filtros (no generan marcas). */
  aliases: string | null;
  /** CFI de la ocurrencia concreta que se subraya; null = sin marca. */
  cfiAnchor: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

/** SHA-256 fingerprint of a source file, computed by the Rust backend. */
export interface FileFingerprint {
  fileHash: string;
  fileSizeBytes: number;
}

/** A source `.epub` copied into the local store by `import_book`. */
export interface ImportedFile {
  filePath: string;
  fileHash: string;
  fileSizeBytes: number;
}

/** Key/value store used to track the state of the optional cloud sync. */
export interface SyncMeta {
  key: string;
  value: string | null;
  updatedAt: string | null;
}

/** Absolute paths of the local storage, resolved by the Rust backend. */
export interface StoragePaths {
  dataDir: string;
  booksDir: string;
  coversDir: string;
  entitiesDir: string;
  databaseFile: string;
}

/** A book joined with its reading progress, as shown in the library grid. */
export interface BookWithProgress extends Book {
  percentage: number;
  chapterTitle: string | null;
  /** Estantería a la que pertenece el libro, si alguna. */
  shelfId?: string | null;
}

/** Marcador de posición (v2): local por dispositivo, sin journal de sync. */
export interface Bookmark {
  id: string;
  bookId: string;
  cfi: string;
  label: string;
  createdAt: string | null;
}

/** Estadísticas de lectura locales (v2): tiempo solo con lector visible. */
export interface ReadingStats {
  bookId: string;
  totalSeconds: number;
  /** Segundos por fecha local YYYY-MM-DD (poda a 365 días en cada flush). */
  dailySeconds: Record<string, number>;
  sessions: number;
  lastReadAt: string | null;
}

/** Estantería de la biblioteca: agrupación con nombre elegida por el dueño. */
export interface Shelf {
  id: string;
  name: string;
  createdAt: string | null;
  /** Marca LWW para sincronización; los registros legacy pueden no tenerla. */
  updatedAt?: string | null;
}
