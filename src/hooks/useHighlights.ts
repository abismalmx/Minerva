/**
 * Resaltados de un libro como estado reactivo del lector. La sincronización
 * de overlays (altas, bajas, cambios de color) la reconcilia `reader-view`;
 * por eso este hook no se suscribe al syncBus y solo carga al montar.
 */
import { useEffect, useState, type Dispatch, type SetStateAction } from "react";

import * as repo from "../lib/sync/repo";
import type { Highlight } from "../types";

export type HighlightsStatus = "loading" | "ready" | "error";

export interface UseHighlightsResult {
  highlights: Highlight[];
  status: HighlightsStatus;
  setAll: Dispatch<SetStateAction<Highlight[]>>;
}

export function useHighlights(bookId: string): UseHighlightsResult {
  const [highlights, setAll] = useState<Highlight[]>([]);
  const [status, setStatus] = useState<HighlightsStatus>("loading");

  useEffect(() => {
    let cancelled = false;
    setStatus("loading");
    void repo
      .listHighlights(bookId)
      .then((loaded) => {
        if (cancelled) return;
        setAll(loaded);
        setStatus("ready");
      })
      .catch(() => {
        if (cancelled) return;
        setAll([]);
        setStatus("error");
      });
    return () => {
      cancelled = true;
    };
  }, [bookId]);

  return { highlights, status, setAll };
}