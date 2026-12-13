/**
 * Importación de un `.epub` a la biblioteca local.
 *
 * Orquesta el diálogo nativo, la huella SHA-256 (Rust), el dedupe contra la
 * biblioteca existente, la copia al almacén local, la extracción de
 * metadatos y portada con Foliate y el alta en SQLite. El SQL vive solo en
 * `db.ts`; Rust solo toca el sistema de archivos.
 */
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { readFile } from "@tauri-apps/plugin-fs";
import { makeBook } from "foliate-js/view.js";

import { listBooks } from "./db";
import { extractBookMeta } from "./epub-meta";
import * as repo from "./sync/repo";
import type { Book, BookWithProgress, FileFingerprint, ImportedFile } from "../types";

export type ImportOutcome =
  | { status: "imported"; book: Book }
  | { status: "duplicate"; book: BookWithProgress }
  | { status: "cancelled" };

function coverExtension(mime: string): "jpg" | "png" | "webp" {
  if (mime === "image/png") return "png";
  if (mime === "image/webp") return "webp";
  return "jpg";
}

/** Resultado de una selección múltiple: añadidos, repetidos y fallidos. */
export interface ImportBatch {
  /** Libros nuevos, en el orden en que se eligieron. */
  imported: Book[];
  /** Ya existentes en la biblioteca (mismo SHA-256). */
  duplicates: BookWithProgress[];
  /** Archivos que no se pudieron importar, con su motivo. */
  failed: { name: string; message: string }[];
  /** El diálogo se cerró sin elegir nada. */
  cancelled: boolean;
}

function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

async function importEpubPath(selected: string): Promise<ImportOutcome> {
  const fingerprint = await invoke<FileFingerprint>("hash_file", {
    srcPath: selected,
  });
  const existing = (await listBooks()).find(
    (book) => book.fileHash === fingerprint.fileHash,
  );
  if (existing) return { status: "duplicate", book: existing };

  const id = crypto.randomUUID();
  const imported = await invoke<ImportedFile>("import_book", {
    srcPath: selected,
    id,
  });

  const bytes = await readFile(imported.filePath);
  const book = await makeBook(
    new File([new Uint8Array(bytes)], "import.epub", { type: "application/epub+zip" }),
  );
  const meta = extractBookMeta(book, selected);

  let coverImagePath: string | null = null;
  const cover = await book.getCover?.();
  if (cover && cover.size > 0) {
    coverImagePath = await invoke<string>("save_cover", {
      bookId: id,
      bytes: new Uint8Array(await cover.arrayBuffer()),
      ext: coverExtension(cover.type),
    });
  }

  const record: Book = {
    id,
    title: meta.title,
    author: meta.author,
    language: meta.language,
    description: meta.description,
    coverImagePath,
    filePath: imported.filePath,
    fileHash: imported.fileHash,
    fileSizeBytes: imported.fileSizeBytes,
    totalChapters: meta.totalChapters,
    createdAt: null,
    lastOpenedAt: null,
  };
  await repo.addBook(record, bytes.buffer as ArrayBuffer, cover);
  return { status: "imported", book: record };
}

/**
 * Abre el diálogo nativo con selección múltiple e importa todos los EPUB
 * elegidos. Un archivo repetido o roto no detiene al resto del lote.
 */
export async function importEpubs(): Promise<ImportBatch> {
  const selected = await open({
    multiple: true,
    directory: false,
    filters: [{ name: "Libros EPUB", extensions: ["epub"] }],
  });
  const paths =
    typeof selected === "string" ? [selected] : Array.isArray(selected) ? selected : [];
  return importPaths(paths);
}

async function importPaths(paths: string[]): Promise<ImportBatch> {
  const batch: ImportBatch = {
    imported: [],
    duplicates: [],
    failed: [],
    cancelled: paths.length === 0,
  };
  for (const path of paths) {
    try {
      const outcome = await importEpubPath(path);
      if (outcome.status === "imported") batch.imported.push(outcome.book);
      else if (outcome.status === "duplicate") batch.duplicates.push(outcome.book);
    } catch (cause) {
      batch.failed.push({
        name: baseName(path),
        message: cause instanceof Error ? cause.message : "No se pudo importar el libro.",
      });
    }
  }
  return batch;
}

export async function importEpubFromFile(file: File): Promise<ImportOutcome> {
  const bytes = await file.arrayBuffer();
  const fileHash = await repo.sha256Hex(new Uint8Array(bytes));
  const existing = (await listBooks()).find((book) => book.fileHash === fileHash);
  if (existing) return { status: "duplicate", book: existing };

  const id = crypto.randomUUID();
  const imported = await invoke<ImportedFile>("import_book_bytes", {
    id,
    bytes: new Uint8Array(bytes),
  });

  const book = await makeBook(
    new File([bytes], file.name || "import.epub", { type: "application/epub+zip" }),
  );
  const meta = extractBookMeta(book, file.name);

  let coverImagePath: string | null = null;
  const cover = await book.getCover?.();
  if (cover && cover.size > 0) {
    coverImagePath = await invoke<string>("save_cover", {
      bookId: id,
      bytes: new Uint8Array(await cover.arrayBuffer()),
      ext: coverExtension(cover.type),
    });
  }

  const record: Book = {
    id,
    title: meta.title,
    author: meta.author,
    language: meta.language,
    description: meta.description,
    coverImagePath,
    filePath: imported.filePath,
    fileHash: imported.fileHash,
    fileSizeBytes: imported.fileSizeBytes,
    totalChapters: meta.totalChapters,
    createdAt: null,
    lastOpenedAt: null,
  };
  await repo.addBook(record, bytes, cover);
  return { status: "imported", book: record };
}
