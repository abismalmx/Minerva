/**
 * Notas del cuaderno de un libro. En Tauri persisten en SQLite; en la vista
 * previa web persisten en IndexedDB (`lib/web-db.ts`).
 */
import { useCallback, useEffect, useState } from "react";

import { syncBus } from "../lib/sync/bootstrap";
import * as repo from "../lib/sync/repo";
import type { Note } from "../types";

export type NotesStatus = "loading" | "ready" | "error";

export interface UseNotesResult {
  notes: Note[];
  status: NotesStatus;
  save: (note: Note) => Promise<void>;
  remove: (noteId: string) => Promise<void>;
}

export function useNotes(bookId: string): UseNotesResult {
  const [notes, setNotes] = useState<Note[]>([]);
  const [status, setStatus] = useState<NotesStatus>("loading");

  const load = useCallback(async () => {
    try {
      const loaded = await repo.listNotes(bookId);
      setNotes(loaded);
      setStatus("ready");
    } catch {
      setNotes([]);
      setStatus("error");
    }
  }, [bookId]);

  useEffect(() => {
    setStatus("loading");
    void load();
  }, [load]);

  // Notas recibidas por sincronización para este libro.
  useEffect(
    () =>
      syncBus.on((event) => {
        if (
          event.type === "records" &&
          event.kinds.includes("note") &&
          event.bookIds.includes(bookId)
        ) {
          void load();
        }
      }),
    [bookId, load],
  );

  const save = useCallback(
    async (note: Note) => {
      const stamped = await repo.saveNote(note);
      setNotes((current) => {
        const index = current.findIndex((entry) => entry.id === stamped.id);
        if (index >= 0) {
          const next = [...current];
          next[index] = stamped;
          return next;
        }
        return [...current, stamped];
      });
    },
    [],
  );

  const remove = useCallback(
    async (noteId: string) => {
      await repo.removeNote(bookId, noteId);
      setNotes((current) => current.filter((entry) => entry.id !== noteId));
    },
    [bookId],
  );

  return { notes, status, save, remove };
}