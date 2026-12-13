/**
 * Temporizador de lectura local (D11): cuenta solo con el lector montado y
 * el documento visible. Acumula en memoria y hace flush cada 15 s, al pasar
 * a hidden y al desmontar; los buckets diarios se podan a 365 días.
 * Best-effort en beforeunload (IndexedDB/SQLite son asíncronos).
 */
import { useEffect, useRef } from "react";

import { localDayKey } from "../lib/format";
import * as repo from "../lib/sync/repo";
import type { ReadingStats } from "../types";

const FLUSH_MS = 15_000;
const MAX_DAY_KEYS = 365;

export function useReadingTimer(bookId: string | null): void {
  const pendingRef = useRef(0);
  const statsRef = useRef<ReadingStats | null>(null);

  useEffect(() => {
    if (!bookId) return;
    let cancelled = false;
    pendingRef.current = 0;
    statsRef.current = null;
    const empty: ReadingStats = {
      bookId,
      totalSeconds: 0,
      dailySeconds: {},
      sessions: 0,
      lastReadAt: null,
    };
    void repo
      .getReadingStats(bookId)
      .then((stored) => {
        if (cancelled) return;
        statsRef.current = { ...(stored ?? empty), sessions: (stored ?? empty).sessions + 1 };
      })
      .catch(() => {
        if (!cancelled) statsRef.current = { ...empty, sessions: 1 };
      });

    const flush = () => {
      const stats = statsRef.current;
      if (!stats || pendingRef.current <= 0) return;
      const add = pendingRef.current;
      pendingRef.current = 0;
      stats.totalSeconds += add;
      const day = localDayKey();
      stats.dailySeconds[day] = (stats.dailySeconds[day] ?? 0) + add;
      const keys = Object.keys(stats.dailySeconds).sort();
      while (keys.length > MAX_DAY_KEYS) {
        const oldest = keys.shift();
        if (oldest === undefined) break;
        delete stats.dailySeconds[oldest];
      }
      stats.lastReadAt = new Date().toISOString();
      void repo.saveReadingStats(stats).catch(() => undefined);
    };

    const tick = window.setInterval(() => {
      if (document.visibilityState === "visible") pendingRef.current += 1;
    }, 1000);
    const flushTimer = window.setInterval(flush, FLUSH_MS);
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("beforeunload", flush);
    return () => {
      cancelled = true;
      window.clearInterval(tick);
      window.clearInterval(flushTimer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("beforeunload", flush);
      flush();
    };
  }, [bookId]);
}
