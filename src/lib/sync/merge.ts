/**
 * Política de fusión LWW (last-write-wins) con tombstones, portada de la
 * semántica de OmniSync a registros estructurados:
 *  - gana el `updatedAt` más reciente (ms);
 *  - empate → deviceId lexicográficamente mayor (determinista en ambos lados);
 *  - un tombstone borra lo local iff local.updatedAt <= deletedAt;
 *  - editar después de borrar gana y se re-publica (edit-after-delete);
 *  - el borrado de un libro cascadea, pero si el libro o algún hijo es más
 *    nuevo que el tombstone, el libro entero se re-publica (sin pérdida).
 *
 * Toda comparación ocurre aquí, en TS, nunca en SQL. `parseTs` acepta ISO-ms
 * y el formato legacy de SQLite `YYYY-MM-DD HH:MM:SS` (UTC, sin zona).
 */

export function parseTs(value: string | null | undefined): number | null {
  if (!value) return null;
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)
    ? `${value.replace(" ", "T")}Z`
    : value;
  const time = Date.parse(normalized);
  return Number.isFinite(time) ? time : null;
}

export interface LocalVersion {
  updatedAt: number | null;
  writerId: string;
}

export interface IncomingVersion {
  updatedAt: number;
  deviceId: string;
}

export type MergeDecision = "apply" | "skip";

export function resolveUpdate(
  local: LocalVersion | null,
  incoming: IncomingVersion,
): MergeDecision {
  if (!local || local.updatedAt === null) return "apply";
  if (incoming.updatedAt > local.updatedAt) return "apply";
  if (incoming.updatedAt < local.updatedAt) return "skip";
  return incoming.deviceId > local.writerId ? "apply" : "skip";
}

export type TombstoneDecision = "delete" | "republish-local";

export function resolveTombstone(
  local: LocalVersion | null,
  deletedAt: number,
): TombstoneDecision {
  if (!local || local.updatedAt === null) return "delete";
  return local.updatedAt <= deletedAt ? "delete" : "republish-local";
}

export interface CascadeChild {
  slotKey: string;
  version: LocalVersion;
}

export interface CascadeResult {
  /** Slots a borrar localmente (libro incluido). */
  delete: string[];
  /** Slots a re-publicar porque ganaron al tombstone. */
  republish: string[];
}

/**
 * Borrado en cascada de un libro. Si el libro o cualquier hijo es más nuevo
 * que el tombstone, se re-publica el libro con TODOS sus hijos locales
 * (resurrección completa, sin huérfanos ni pérdida); si no, se borra todo.
 */
export function cascadeDecision(
  bookSlotKey: string,
  book: LocalVersion | null,
  children: CascadeChild[],
  deletedAt: number,
): CascadeResult {
  const bookWins = book !== null && book.updatedAt !== null && book.updatedAt > deletedAt;
  const anyChildWins = children.some(
    (child) => child.version.updatedAt !== null && child.version.updatedAt > deletedAt,
  );
  if (bookWins || anyChildWins) {
    return {
      delete: [],
      republish: [bookSlotKey, ...children.map((child) => child.slotKey)],
    };
  }
  return {
    delete: [bookSlotKey, ...children.map((child) => child.slotKey)],
    republish: [],
  };
}
