/**
 * Portada real del EPUB para la biblioteca. En Tauri los libros importados ya
 * la guardan en disco (`save_cover`). En web la portada persiste como Blob en
 * IndexedDB; si aún no existe (fixtures o libros antiguos) se extrae del
 * propio EPUB bajo demanda, se guarda y se cachea como objectURL por sesión.
 */
import { useEffect, useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";

import { isTauri } from "./platform";
import type { BookWithProgress } from "../types";
import { bookFromBytes, loadBookFile, loadDemoBook } from "./foliate";
import * as webDb from "./web-db";

const cache = new Map<string, string | null>();
const pending = new Map<string, Promise<string | null>>();

function storedUrl(book: BookWithProgress): string | null {
  if (!book.coverImagePath) return null;
  if (isTauri) return convertFileSrc(book.coverImagePath);
  return book.coverImagePath.startsWith("http") ? book.coverImagePath : null;
}

async function extract(book: BookWithProgress): Promise<string | null> {
  if (!isTauri) {
    const stored = await webDb.getCoverBlob(book.id);
    if (stored && stored.size > 0) return URL.createObjectURL(stored);
  }
  const foliateBook = isTauri
    ? await loadBookFile(book.filePath)
    : book.filePath.startsWith("web-session://")
      ? await (async () => {
          const bytes = await webDb.getBookBytes(book.id);
          if (!bytes) throw new Error("El libro no tiene bytes locales.");
          return bookFromBytes(bytes, `${book.title}.epub`);
        })()
      : await loadDemoBook(book.filePath);
  const cover = await foliateBook.getCover?.();
  if (!cover || cover.size === 0) return null;
  if (!isTauri) {
    // Persistir la portada extraída evita reabrir el EPUB en cada sesión.
    const row = await webDb.getBook(book.id);
    if (row && !row.coverBlob) {
      await webDb.putBook({ ...row, coverBlob: cover }).catch(() => undefined);
    }
  }
  return URL.createObjectURL(cover);
}

export function coverUrl(book: BookWithProgress): Promise<string | null> {
  const stored = storedUrl(book);
  if (stored) return Promise.resolve(stored);
  if (cache.has(book.id)) return Promise.resolve(cache.get(book.id) ?? null);
  let promise = pending.get(book.id);
  if (!promise) {
    promise = extract(book)
      .catch(() => null)
      .then((url) => {
        cache.set(book.id, url);
        pending.delete(book.id);
        return url;
      });
    pending.set(book.id, promise);
  }
  return promise;
}

/** Invalida la caché de sesión tras un cambio remoto de libro/portada. */
export function invalidateCover(bookId: string): void {
  const url = cache.get(bookId);
  if (url && url.startsWith("blob:")) URL.revokeObjectURL(url);
  cache.delete(bookId);
  pending.delete(bookId);
}

export function useCoverUrl(book: BookWithProgress): string | null {
  const [url, setUrl] = useState<string | null>(
    () => storedUrl(book) ?? cache.get(book.id) ?? null,
  );
  useEffect(() => {
    let alive = true;
    void coverUrl(book).then((next) => {
      if (alive) setUrl(next);
    });
    return () => {
      alive = false;
    };
  }, [book]);
  return url;
}
