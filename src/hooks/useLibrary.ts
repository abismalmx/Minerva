/**
 * Hook de acceso a la biblioteca local.
 *
 * En Tauri los datos viven en SQLite; en la vista previa web persisten en
 * IndexedDB (`lib/web-db.ts`) con los mismos registros, de modo que la
 * sincronización descentralizada opera igual en ambas plataformas. Los
 * fixtures de muestra se siembran en el primer arranque y se enriquecen con
 * los metadatos reales del OPF.
 */
import { useCallback, useEffect, useRef, useState } from "react";

import {
  listBooks,
  listShelves,
} from "../lib/db";
import { extractBookMeta } from "../lib/epub-meta";
import { loadDemoBook } from "../lib/foliate";
import { isTauri } from "../lib/platform";
import * as repo from "../lib/sync/repo";
import * as webDb from "../lib/web-db";
import { isFixtureId } from "../lib/web-fixtures";
import type { Book, BookWithProgress, Shelf } from "../types";

export type LibraryStatus = "idle" | "loading" | "ready" | "error";

export { isTauri } from "../lib/platform";

export { DuplicateBookError, importWebBook } from "../lib/sync/repo";

/**
 * Los libros de muestra se leen del propio EPUB: título, autor, idioma,
 * descripción y capítulos salen del OPF, no de datos inventados. El fixture
 * demo-1 conserva sus metadatos fijos; los importados/sincronizados ya traen
 * los suyos.
 */
const webMetaCache = new Map<string, Partial<BookWithProgress>>();

async function withEpubMeta(book: BookWithProgress): Promise<BookWithProgress> {
  if (!isFixtureId(book.id) || book.id === "demo-1") return book;
  const cached = webMetaCache.get(book.filePath);
  if (cached) return { ...book, ...cached };
  try {
    const foliateBook = await loadDemoBook(book.filePath);
    const meta = extractBookMeta(foliateBook, book.filePath);
    const patch: Partial<BookWithProgress> = {
      title: meta.title,
      author: meta.author,
      language: meta.language,
      description: meta.description,
      totalChapters: meta.totalChapters,
    };
    webMetaCache.set(book.filePath, patch);
    return { ...book, ...patch };
  } catch {
    return book;
  }
}

export interface UseLibraryResult {
  books: BookWithProgress[];
  shelves: Shelf[];
  status: LibraryStatus;
  error: string | null;
  refresh: () => Promise<void>;
  addBook: (book: Book) => Promise<void>;
  openBook: (bookId: string) => Promise<void>;
  removeBook: (bookId: string) => Promise<void>;
  createShelf: (name: string) => Promise<Shelf>;
  renameShelf: (shelfId: string, name: string) => Promise<void>;
  removeShelf: (shelfId: string) => Promise<void>;
  assignBook: (bookId: string, shelfId: string | null) => Promise<void>;
}

export function useLibrary(): UseLibraryResult {
  const [books, setBooks] = useState<BookWithProgress[]>([]);
  const [shelves, setShelves] = useState<Shelf[]>([]);
  const [status, setStatus] = useState<LibraryStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const refreshSequence = useRef(0);

  const refresh = useCallback(async () => {
    const sequence = ++refreshSequence.current;
    // Mantener visibles los libros mientras llegan los cambios en segundo plano.
    setStatus((current) => current === "ready" ? current : "loading");
    try {
      const [rows, nextShelves] = isTauri
        ? await Promise.all([listBooks(), listShelves().catch(() => [])])
        : await Promise.all([webDb.listBooks(), webDb.listShelves()]);
      const nextBooks = isTauri ? rows : await Promise.all(rows.map(withEpubMeta));
      if (sequence !== refreshSequence.current) return;
      setBooks(nextBooks);
      setShelves(nextShelves);
      setError(null);
      setStatus("ready");
    } catch (cause) {
      if (sequence !== refreshSequence.current) return;
      setError(
        cause instanceof Error ? cause.message : "No se pudo leer la biblioteca.",
      );
      setStatus((current) => current === "ready" ? current : "error");
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const addBook = useCallback(
    async (book: Book) => {
      await repo.addBook(book);
      await refresh();
    },
    [refresh],
  );

  const openBook = useCallback(
    async (bookId: string) => {
      await repo.openBook(bookId);
      await refresh();
    },
    [refresh],
  );

  const removeBook = useCallback(
    async (bookId: string) => {
      await repo.removeBook(bookId);
      await refresh();
    },
    [refresh],
  );

  const createShelf = useCallback(
    async (name: string): Promise<Shelf> => {
      const shelf = await repo.createShelf(name);
      setShelves(isTauri ? await listShelves() : await webDb.listShelves());
      return shelf;
    },
    [],
  );

  const renameShelf = useCallback(
    async (shelfId: string, name: string) => {
      await repo.renameShelf(shelfId, name);
      setShelves(isTauri ? await listShelves() : await webDb.listShelves());
    },
    [],
  );

  const removeShelf = useCallback(
    async (shelfId: string) => {
      await repo.removeShelf(shelfId);
      await refresh();
    },
    [refresh],
  );

  const assignBook = useCallback(
    async (bookId: string, shelfId: string | null) => {
      await repo.assignBook(bookId, shelfId);
      await refresh();
    },
    [refresh],
  );

  return {
    books,
    shelves,
    status,
    error,
    refresh,
    addBook,
    openBook,
    removeBook,
    createShelf,
    renameShelf,
    removeShelf,
    assignBook,
  };
}
