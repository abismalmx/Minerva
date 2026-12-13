/**
 * Carga del libro para el lector: el EPUB real en Tauri, el fixture de
 * dominio público en la demo web (solo demo-1). El resto de libros demo
 * muestran el aviso honesto de marca. El progreso inicial viene de SQLite
 * o, en web, del almacén de sesión.
 */
import { useEffect, useState } from "react";
import type { FoliateBook } from "foliate-js/view.js";

import { getReadingProgress } from "../lib/db";
import { bookFromBytes, loadBookFile, loadDemoBook } from "../lib/foliate";
import * as webDb from "../lib/web-db";
import { isTauri } from "./useLibrary";
import type { BookWithProgress } from "../types";

export interface LoadedBook {
  foliateBook: FoliateBook;
  lastCfi: string | null;
}

export interface UseReaderBookResult {
  loaded: LoadedBook | null;
  error: string | null;
  unavailable: boolean;
}

export function useReaderBook(book: BookWithProgress, attempt = 0): UseReaderBookResult {
  const [loaded, setLoaded] = useState<LoadedBook | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoaded(null);
    setError(null);
    setUnavailable(false);

    // En web: las muestras servidas desde public/books y los libros de prueba
    // servidos en local desde Pruebas_libros/ (solo dev/preview, sin
    // redistribuir).
    const sessionBook = !isTauri && book.filePath.startsWith("web-session://");
    const webReadable =
      book.filePath.startsWith("/books/") ||
      book.filePath.startsWith("/pruebas/") ||
      sessionBook;
    if (!isTauri && !webReadable) {
      setUnavailable(true);
      return;
    }

    (async () => {
      try {
        const bytes = sessionBook ? await webDb.getBookBytes(book.id) : null;
        const foliateBook = isTauri
          ? await loadBookFile(book.filePath)
          : bytes
            ? await bookFromBytes(bytes, `${book.title}.epub`)
            : await loadDemoBook(book.filePath);
        const progress = isTauri
          ? await getReadingProgress(book.id)
          : await webDb.getProgress(book.id);
        if (!cancelled) {
          setLoaded({ foliateBook, lastCfi: progress?.currentCfi ?? null });
        }
      } catch (cause) {
        if (!cancelled) {
          setError(
            cause instanceof Error
              ? cause.message
              : "No se pudo abrir el libro.",
          );
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [book.id, book.filePath, attempt]);

  return { loaded, error, unavailable };
}