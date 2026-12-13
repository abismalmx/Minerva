/**
 * Hook de acceso a las rutas del almacenamiento local.
 *
 * Las rutas se resuelven en Rust (`storage_paths`) para que el frontend nunca
 * tenga que asumir la estructura de carpetas del sistema operativo.
 */
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

import type { StoragePaths } from "../types";

export interface UseStoragePathsResult {
  paths: StoragePaths | null;
  error: string | null;
}

export function useStoragePaths(): UseStoragePathsResult {
  const [paths, setPaths] = useState<StoragePaths | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    if (typeof window !== "undefined" && !("__TAURI_INTERNALS__" in window)) {
      setPaths({
        dataDir: "~/.local/share/minerva (Vista previa web)",
        booksDir: "~/.local/share/minerva/books",
        coversDir: "~/.local/share/minerva/covers",
        entitiesDir: "~/.local/share/minerva/entities",
        databaseFile: "~/.local/share/minerva/minerva.db",
      });
      return;
    }

    invoke<StoragePaths>("storage_paths")
      .then((result) => {
        if (!cancelled) setPaths(result);
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        setError(
          cause instanceof Error
            ? cause.message
            : "No se pudieron resolver las rutas de almacenamiento.",
        );
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return { paths, error };
}
