/** Lectura de todos los datos de Minerva para empaquetarlos en una copia. */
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
import * as db from "../db";
import { isTauri } from "../platform";
import * as webDb from "../web-db";
import type { AssetKind, BackupAssignment, BackupSnapshot } from "./types";

/** Archivo que acompaña a la copia y hay que copiar al almacén. */
export interface BackupFile {
  kind: AssetKind;
  name: string;
  source: string;
}

export interface CollectedBackup {
  snapshot: BackupSnapshot;
  files: BackupFile[];
}

function basename(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] ?? path;
}

/** Las rutas absolutas no viajan: solo el nombre del archivo. Al restaurar
 * se recompone la ruta dentro del almacén de la aplicación. */
function sanitizeBook(book: Book): Book {
  return {
    ...book,
    filePath: "",
    coverImagePath: book.coverImagePath ? basename(book.coverImagePath) : null,
  };
}

function sanitizeEntity(entity: Entity): Entity {
  return {
    ...entity,
    avatarLocalPath: entity.avatarLocalPath ? basename(entity.avatarLocalPath) : null,
  };
}

export async function collectSnapshot(): Promise<CollectedBackup> {
  const books: Book[] = isTauri ? await db.listBooks() : await webDb.listBooks();
  const notes: Note[] = isTauri ? await db.listAllNotes() : await webDb.listAllNotes();
  const highlights: Highlight[] = isTauri
    ? await db.listAllHighlights()
    : await webDb.listAllHighlights();
  const entities: Entity[] = isTauri
    ? await db.listAllEntities()
    : (await webDb.listAllEntities()).map((row) => {
        const { avatarBlob: _blob, ...rest } = row;
        return rest;
      });
  const progress: ReadingProgress[] = isTauri
    ? await db.listAllProgress()
    : await webDb.listAllProgress();
  const shelves: Shelf[] = isTauri ? await db.listShelves() : await webDb.listShelves();
  const rawAssignments = isTauri
    ? await db.listAllAssignments()
    : await webDb.listAllAssignments();
  const readingStats: ReadingStats[] = isTauri
    ? await db.listReadingStats()
    : await webDb.listReadingStats();

  const bookmarks: Bookmark[] = [];
  for (const book of books) {
    const rows = isTauri ? await db.listBookmarks(book.id) : await webDb.listBookmarks(book.id);
    bookmarks.push(...rows);
  }

  const assignments: BackupAssignment[] = rawAssignments.map((row) => ({
    bookId: row.bookId,
    shelfId: row.shelfId ?? null,
    updatedAt: row.updatedAt ?? null,
  }));

  // Los archivos solo existen en la app nativa; la vista previa guarda
  // los bytes dentro de IndexedDB y los copia el motor con `putBlob`.
  const files: BackupFile[] = [];
  if (isTauri) {
    for (const book of books) {
      if (book.filePath && book.fileHash) {
        files.push({ kind: "books", name: `${book.fileHash}.epub`, source: book.filePath });
      }
      if (book.coverImagePath) {
        files.push({ kind: "covers", name: basename(book.coverImagePath), source: book.coverImagePath });
      }
    }
    const rawEntities: Entity[] = await db.listAllEntities();
    for (const entity of rawEntities) {
      if (entity.avatarLocalPath) {
        files.push({
          kind: "entities",
          name: basename(entity.avatarLocalPath),
          source: entity.avatarLocalPath,
        });
      }
    }
  }

  return {
    snapshot: {
      format: "minerva-backup",
      version: 1,
      createdAt: new Date().toISOString(),
      books: books.map(sanitizeBook),
      notes,
      highlights,
      entities: entities.map(sanitizeEntity),
      progress,
      shelves,
      assignments,
      bookmarks,
      readingStats,
      assets: [],
    },
    files,
  };
}