/** Respaldo completo de Minerva: forma del archivo y tipos de la tienda. */
import type {
  Book,
  Bookmark,
  Entity,
  Highlight,
  Note,
  ReadingProgress,
  ReadingStats,
  Shelf,
} from "../../types";

/** Carpeta donde se guardan las copias. */
export interface BackupLocation {
  root: string;
  /** `true` si sobrevive a desinstalar la aplicación. */
  persistent: boolean;
  writable: boolean;
  /** Nombre corto para la lista de opciones. */
  label: string;
  detail: string | null;
}

export interface BackupEntry {
  name: string;
  path: string;
  bytes: number;
  modifiedMs: number;
}

export interface BackupListing {
  root: string;
  persistent: boolean;
  detail: string | null;
  snapshots: BackupEntry[];
  assetCount: number;
  assetBytes: number;
}

/** Familias de archivos que acompaña a cada copia (una vez por nombre). */
export type AssetKind = "books" | "covers" | "entities";

export interface BackupAsset {
  kind: AssetKind;
  name: string;
  size: number;
}

/** Estantería asignada a un libro dentro de la copia. */
export interface BackupAssignment {
  bookId: string;
  shelfId: string | null;
  updatedAt: string | null;
}

/** Un `filePath` vacío marca un libro cuya ruta se recalcula al restaurar. */
export interface BackupSnapshot {
  format: "minerva-backup";
  version: 1;
  createdAt: string;
  books: Book[];
  notes: Note[];
  highlights: Highlight[];
  entities: Entity[];
  progress: ReadingProgress[];
  shelves: Shelf[];
  assignments: BackupAssignment[];
  bookmarks: Bookmark[];
  readingStats: ReadingStats[];
  assets: BackupAsset[];
}

export interface BackupCounts {
  books: number;
  notes: number;
  highlights: number;
  entities: number;
  progress: number;
  shelves: number;
  bookmarks: number;
  readingStats: number;
  assets: number;
}

/** Ajustes persistidos del respaldo automático. */
export interface BackupSettings {
  enabled: boolean;
  root: string | null;
}