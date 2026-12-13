/**
 * Outbox: coalescing por slot y schedule de reintentos. Un slot reemplazable
 * del buzón solo necesita su último payload; los reintentos siguen el backoff
 * de OmniSync (2 s → 5 s → 15 s → 60 s).
 */
import type { OutboxEntry } from "./store.ts";

export const BACKOFF_MS = [2000, 5000, 15000, 60000] as const;

export function nextDelay(attempts: number): number {
  const index = Math.min(Math.max(attempts, 0), BACKOFF_MS.length - 1);
  return BACKOFF_MS[index];
}

/**
 * Inserta o reemplaza una entrada por slotKey. Conserva el createdAt más
 * antiguo (orden estable); si el payload cambió, reinicia el backoff para
 * publicar los datos nuevos cuanto antes.
 */
export function coalesce(entries: OutboxEntry[], entry: OutboxEntry): OutboxEntry[] {
  const index = entries.findIndex((existing) => existing.slotKey === entry.slotKey);
  if (index < 0) return [...entries, entry];
  const previous = entries[index];
  const changed = previous.payloadJson !== entry.payloadJson;
  const merged: OutboxEntry = {
    ...entry,
    createdAt: previous.createdAt < entry.createdAt ? previous.createdAt : entry.createdAt,
    attempts: changed ? 0 : previous.attempts,
    nextAttemptAt: changed ? entry.nextAttemptAt : previous.nextAttemptAt,
  };
  const next = [...entries];
  next[index] = merged;
  return next;
}
