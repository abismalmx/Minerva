/** Restauración de una copia sobre la biblioteca actual.
 *
 * Nunca borra: los libros que ya están en el dispositivo conservan su archivo
 * y sus datos; los registros de la copia solo pisan lo local cuando son más
 * recientes (`incomingWins`). Si la copia no trae el `.epub` de un libro, ese
 * libro se omite y se informa, en lugar de dejar una fila sin archivo.
 */
import type { Bookmark } from "../../types";
import * as db from "../db";
import { isTauri } from "../platform";
import * as webDb from "../web-db";
import { incomingWins } from "./model";
import * as tauriStore from "./store-tauri";
import * as webStore from "./store-web";
import type { BackupSnapshot } from "./types";

export interface RestoreReport {
  added: number;
  updated: number;
  /** Registros que ya estaban igual de nuevos en el dispositivo. */
  kept: number;
  /** Títulos que no se pudieron restaurar porque la copia no trae el EPUB. */
  missing: string[];
}

function emptyReport(): RestoreReport {
  return { added: 0, updated: 0, kept: 0, missing: [] };
}

export async function restoreSnapshot(
  root: string | null,
  snapshot: BackupSnapshot,
): Promise<RestoreReport> {
  return isTauri ? restoreNative(root, snapshot) : restorePreview(root, snapshot);
}

async function restoreNative(root: string | null, snapshot: BackupSnapshot): Promise<RestoreReport> {
  const report = emptyReport();
  const dataDir = await tauriStore.dataDir();
  const booksDir = `${dataDir}/books`;
  const coversDir = `${dataDir}/covers`;
  const entitiesDir = `${dataDir}/entities`;

  const shelves = new Map((await db.listShelves()).map((shelf) => [shelf.id, shelf]));
  for (const shelf of snapshot.shelves) {
    const local = shelves.get(shelf.id);
    if (!local) {
      await db.insertShelf(shelf);
      report.added += 1;
    } else if (incomingWins(local.updatedAt, shelf.updatedAt)) {
      await db.renameShelf(shelf.id, shelf.name, shelf.updatedAt ?? undefined);
      report.updated += 1;
    }
  }

  const localBooks = new Map((await db.listBooks()).map((book) => [book.id, book]));
  for (const book of snapshot.books) {
    if (localBooks.has(book.id)) {
      report.kept += 1;
      continue;
    }
    let filePath: string;
    try {
      filePath = await tauriStore.restoreFile(
        root,
        "books",
        `${book.fileHash}.epub`,
        `${booksDir}/${book.id}.epub`,
      );
    } catch {
      report.missing.push(book.title);
      continue;
    }
    let coverImagePath: string | null = null;
    if (book.coverImagePath) {
      try {
        coverImagePath = await tauriStore.restoreFile(
          root,
          "covers",
          book.coverImagePath,
          `${coversDir}/${book.coverImagePath}`,
        );
      } catch {
        coverImagePath = null;
      }
    }
    await db.insertBook({ ...book, filePath, coverImagePath }, { updateExisting: false });
    report.added += 1;
  }

  const progress = new Map((await db.listAllProgress()).map((row) => [row.bookId, row]));
  for (const row of snapshot.progress) {
    if (incomingWins(progress.get(row.bookId)?.updatedAt, row.updatedAt)) {
      await db.saveReadingProgress(row);
      report.updated += 1;
    }
  }

  const notes = new Map((await db.listAllNotes()).map((row) => [row.id, row]));
  for (const note of snapshot.notes) {
    const local = notes.get(note.id);
    if (!local || incomingWins(local.updatedAt, note.updatedAt)) {
      await db.upsertNote(note);
      if (local) report.updated += 1;
      else report.added += 1;
    } else {
      report.kept += 1;
    }
  }

  const highlights = new Map((await db.listAllHighlights()).map((row) => [row.id, row]));
  for (const highlight of snapshot.highlights) {
    const local = highlights.get(highlight.id);
    if (!local || incomingWins(local.updatedAt, highlight.updatedAt)) {
      await db.insertHighlight(highlight);
      if (local) report.updated += 1;
      else report.added += 1;
    } else {
      report.kept += 1;
    }
  }

  const entities = new Map((await db.listAllEntities()).map((row) => [row.id, row]));
  for (const entity of snapshot.entities) {
    const local = entities.get(entity.id);
    if (local && !incomingWins(local.updatedAt, entity.updatedAt)) {
      report.kept += 1;
      continue;
    }
    let avatarLocalPath: string | null = local?.avatarLocalPath ?? null;
    if (entity.avatarLocalPath) {
      try {
        avatarLocalPath = await tauriStore.restoreFile(
          root,
          "entities",
          entity.avatarLocalPath,
          `${entitiesDir}/${entity.avatarLocalPath}`,
        );
      } catch {
        avatarLocalPath = local?.avatarLocalPath ?? null;
      }
    }
    await db.upsertEntity({ ...entity, avatarLocalPath });
    if (local) report.updated += 1;
    else report.added += 1;
  }

  for (const assignment of snapshot.assignments) {
    await db.setBookShelf(
      assignment.bookId,
      assignment.shelfId,
      assignment.updatedAt ?? new Date().toISOString(),
    );
  }

  const bookmarks = new Map((await collectBookmarks()).map((row) => [row.id, row]));
  for (const bookmark of snapshot.bookmarks) {
    if (bookmarks.has(bookmark.id)) continue;
    try {
      await db.insertBookmark(bookmark);
      report.added += 1;
    } catch {
      // Un marcador repetido no debe abortar la restauración completa.
    }
  }

  const stats = new Map((await db.listReadingStats()).map((row) => [row.bookId, row]));
  for (const row of snapshot.readingStats) {
    const local = stats.get(row.bookId);
    if (!local || row.totalSeconds > local.totalSeconds) {
      await db.saveReadingStats(row);
      report.updated += 1;
    }
  }

  return report;
}

async function collectBookmarks(): Promise<Bookmark[]> {
  const rows: Bookmark[] = [];
  for (const book of await db.listBooks()) {
    rows.push(...(await db.listBookmarks(book.id)));
  }
  return rows;
}

async function restorePreview(root: string | null, snapshot: BackupSnapshot): Promise<RestoreReport> {
  const report = emptyReport();

  const shelves = new Map((await webDb.listShelves()).map((shelf) => [shelf.id, shelf]));
  for (const shelf of snapshot.shelves) {
    const local = shelves.get(shelf.id);
    if (!local || incomingWins(local.updatedAt, shelf.updatedAt)) {
      await webDb.putShelf(shelf);
      if (local) report.updated += 1;
      else report.added += 1;
    }
  }

  const localBooks = new Map((await webDb.listBooks()).map((book) => [book.id, book]));
  for (const book of snapshot.books) {
    if (localBooks.has(book.id)) {
      report.kept += 1;
      continue;
    }
    const bytes = await webStore.getBlob("books", `${book.fileHash}.epub`);
    if (!bytes) {
      report.missing.push(book.title);
      continue;
    }
    const cover = book.coverImagePath
      ? await webStore.getBlob("covers", book.coverImagePath)
      : null;
    const row: webDb.BookRow = {
      ...book,
      filePath: `web-session://${book.id}`,
      coverImagePath: null,
      bytes,
      coverBlob: cover ?? undefined,
    };
    await webDb.putBook(row);
    report.added += 1;
  }

  const progress = new Map((await webDb.listAllProgress()).map((row) => [row.bookId, row]));
  for (const row of snapshot.progress) {
    if (incomingWins(progress.get(row.bookId)?.updatedAt, row.updatedAt)) {
      await webDb.putProgress(row);
      report.updated += 1;
    }
  }

  const notes = new Map((await webDb.listAllNotes()).map((row) => [row.id, row]));
  for (const note of snapshot.notes) {
    const local = notes.get(note.id);
    if (!local || incomingWins(local.updatedAt, note.updatedAt)) {
      await webDb.putNote(note);
      if (local) report.updated += 1;
      else report.added += 1;
    }
  }

  const highlights = new Map((await webDb.listAllHighlights()).map((row) => [row.id, row]));
  for (const highlight of snapshot.highlights) {
    const local = highlights.get(highlight.id);
    if (!local || incomingWins(local.updatedAt, highlight.updatedAt)) {
      await webDb.putHighlight(highlight);
      if (local) report.updated += 1;
      else report.added += 1;
    }
  }

  const entities = new Map((await webDb.listAllEntities()).map((row) => [row.id, row]));
  for (const entity of snapshot.entities) {
    const local = entities.get(entity.id);
    if (local && !incomingWins(local.updatedAt, entity.updatedAt)) continue;
    const avatar = entity.avatarLocalPath
      ? await webStore.getBlob("entities", entity.avatarLocalPath)
      : null;
    await webDb.putEntity({ ...entity, avatarLocalPath: null, avatarBlob: avatar ?? local?.avatarBlob });
    if (local) report.updated += 1;
    else report.added += 1;
  }

  for (const assignment of snapshot.assignments) {
    if (!assignment.shelfId) {
      await webDb.deleteAssignment(assignment.bookId);
      continue;
    }
    await webDb.putAssignment({
      bookId: assignment.bookId,
      shelfId: assignment.shelfId,
      updatedAt: assignment.updatedAt,
    });
  }

  const bookmarks: Bookmark[] = [];
  const knownBooks = await webDb.listBooks();
  for (const book of knownBooks) bookmarks.push(...(await webDb.listBookmarks(book.id)));
  const knownIds = new Set(bookmarks.map((row) => row.id));
  for (const bookmark of snapshot.bookmarks) {
    if (knownIds.has(bookmark.id)) continue;
    await webDb.putBookmark(bookmark);
    report.added += 1;
  }

  const stats = new Map((await webDb.listReadingStats()).map((row) => [row.bookId, row]));
  for (const row of snapshot.readingStats) {
    const local = stats.get(row.bookId);
    if (!local || row.totalSeconds > local.totalSeconds) {
      await webDb.putReadingStats(row);
      report.updated += 1;
    }
  }

  void root;
  return report;
}
