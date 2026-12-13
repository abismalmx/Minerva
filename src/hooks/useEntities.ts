/**
 * Entidades (personajes, conceptos, lugares, términos) de un libro.
 * En Tauri persisten en SQLite; en la vista previa web en IndexedDB.
 */
import { useCallback, useEffect, useState } from "react";

import { syncBus } from "../lib/sync/bootstrap";
import * as repo from "../lib/sync/repo";
import type { EntityRow } from "../lib/web-db";
import { warmAvatar } from "../lib/web-avatars";
import type { Entity } from "../types";

export type EntitiesStatus = "loading" | "ready" | "error";

export interface UseEntitiesResult {
  entities: Entity[];
  status: EntitiesStatus;
  save: (entity: Entity) => Promise<void>;
  remove: (entityId: string) => Promise<void>;
}

export function useEntities(bookId: string): UseEntitiesResult {
  const [entities, setEntities] = useState<Entity[]>([]);
  const [status, setStatus] = useState<EntitiesStatus>("loading");

  const load = useCallback(async () => {
    try {
      const loaded = await repo.listEntities(bookId);
      for (const entity of loaded) {
        const row = entity as EntityRow;
        if (row.avatarBlob && row.avatarLocalPath?.startsWith("web-avatar://")) {
          warmAvatar(row.id, row.avatarBlob);
        }
      }
      setEntities(loaded);
      setStatus("ready");
    } catch {
      setEntities([]);
      setStatus("error");
    }
  }, [bookId]);

  useEffect(() => {
    setStatus("loading");
    void load();
  }, [load]);

  // Entidades recibidas por sincronización para este libro.
  useEffect(
    () =>
      syncBus.on((event) => {
        if (
          event.type === "records" &&
          event.kinds.includes("entity") &&
          event.bookIds.includes(bookId)
        ) {
          void load();
        }
      }),
    [bookId, load],
  );

  const save = useCallback(
    async (entity: Entity) => {
      const stamped = await repo.saveEntity(entity);
      setEntities((current) => {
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
    async (entityId: string) => {
      await repo.removeEntity(bookId, entityId);
      setEntities((current) => current.filter((entry) => entry.id !== entityId));
    },
    [bookId],
  );

  return { entities, status, save, remove };
}