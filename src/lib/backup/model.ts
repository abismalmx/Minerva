/** Piezas puras del respaldo: nombre de la copia, lectura y resumen. */
import type { BackupCounts, BackupEntry, BackupSnapshot } from "./types";

const DATE_PAD = (value: number) => String(value).padStart(2, "0");

/** `respaldo-20261213-141530`: ordenable por nombre y sin caracteres raros.
 * Las manuales (`Respaldar ahora`) llevan el sufijo `-manual`: nunca se
 * reciclan, porque las pidió el usuario a propósito. */
export function snapshotName(date: Date, manual = false): string {
  const day = `${date.getFullYear()}${DATE_PAD(date.getMonth() + 1)}${DATE_PAD(date.getDate())}`;
  const time = `${DATE_PAD(date.getHours())}${DATE_PAD(date.getMinutes())}${DATE_PAD(date.getSeconds())}`;
  return `respaldo-${day}-${time}${manual ? "-manual" : ""}`;
}

const NAME_PATTERN = /^respaldo-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})(-manual)?(\.json)?$/;

/** `true` si la copia la pidió el usuario y no el respaldo automático. */
export function isManualCopy(name: string): boolean {
  return name.replace(/\.json$/, "").endsWith("-manual");
}

/** Marca de tiempo del nombre de la copia (hora local), o `null` si el
 * archivo no lo puso Minerva. Evita depender del `mtime`, que cambia al
 * copiar la carpeta a otro disco. */
export function copyTime(name: string): number | null {
  const match = NAME_PATTERN.exec(name);
  if (!match) return null;
  const [, year, month, day, hour, minute, second] = match;
  const at = new Date(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour),
    Number(minute),
    Number(second),
  ).getTime();
  return Number.isFinite(at) ? at : null;
}

/** Retención de las copias automáticas: escalonada, no acumulativa.
 *
 * La copia más reciente se reescribe mientras tenga menos de 12 h (dos
 * archivos nuevos al día); en los primeros tres días se conserva la más nueva
 * de cada medio día; de ahí a 35 días, una por día; y nunca más de 30 copias.
 * Así un mes de cambios ocupa unas treinta copias en lugar de crecer sin fin. */
export const BACKUP_REWRITE_MS = 12 * 60 * 60 * 1000;
export const BACKUP_RECENT_MS = 3 * 24 * 60 * 60 * 1000;
export const BACKUP_MAX_AGE_MS = 35 * 24 * 60 * 60 * 1000;
export const BACKUP_KEEP = 30;

/** Tramo al que pertenece una copia: medio día si es reciente y día completo
 * a partir de los tres días. */
function slotKey(at: number, recent: boolean): string {
  const date = new Date(at);
  const day = `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
  if (!recent) return day;
  return `${day}·${date.getHours() < 12 ? "am" : "pm"}`;
}

/** Copias automáticas que sobran, para borrarlas justo después de escribir
 * una nueva. Las manuales nunca aparecen aquí: solo se van si el usuario las
 * borra a mano. */
export function pruneAutomatic(entries: BackupEntry[], now = Date.now()): string[] {
  const ordered = entries
    .filter((entry) => !isManualCopy(entry.name))
    .map((entry) => ({ name: entry.name, at: copyTime(entry.name) ?? entry.modifiedMs }))
    .filter((item) => Number.isFinite(item.at) && item.at > 0)
    .sort((a, b) => b.at - a.at);

  const doomed = new Set<string>();
  const taken = new Set<string>();
  const kept: string[] = [];

  for (const item of ordered) {
    const age = now - item.at;
    if (age > BACKUP_MAX_AGE_MS) {
      doomed.add(item.name);
      continue;
    }
    const slot = slotKey(item.at, age < BACKUP_RECENT_MS);
    if (taken.has(slot)) {
      doomed.add(item.name);
      continue;
    }
    taken.add(slot);
    kept.push(item.name);
  }

  // Tope duro: si aun así sobran, se van las conservadas más antiguas.
  for (const name of kept.slice(BACKUP_KEEP)) doomed.add(name);
  return [...doomed];
}

const ARRAYS = [
  "books",
  "notes",
  "highlights",
  "entities",
  "progress",
  "shelves",
  "assignments",
  "bookmarks",
  "readingStats",
  "assets",
] as const;

/** Valida el archivo antes de restaurar: un JSON ajeno no debe romper la app. */
export function parseSnapshot(raw: string): BackupSnapshot | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const candidate = parsed as Record<string, unknown>;
  if (candidate.format !== "minerva-backup" || candidate.version !== 1) return null;
  if (typeof candidate.createdAt !== "string") return null;
  for (const key of ARRAYS) {
    if (!Array.isArray(candidate[key])) return null;
  }
  return candidate as unknown as BackupSnapshot;
}

export function snapshotCounts(snapshot: BackupSnapshot): BackupCounts {
  return {
    books: snapshot.books.length,
    notes: snapshot.notes.length,
    highlights: snapshot.highlights.length,
    entities: snapshot.entities.length,
    progress: snapshot.progress.length,
    shelves: snapshot.shelves.length,
    bookmarks: snapshot.bookmarks.length,
    readingStats: snapshot.readingStats.length,
    assets: snapshot.assets.length,
  };
}

/** Un registro local solo se sobrescribe si la copia es más reciente. */
export function incomingWins(
  localUpdatedAt: string | null | undefined,
  snapshotUpdatedAt: string | null | undefined,
): boolean {
  if (!localUpdatedAt) return true;
  if (!snapshotUpdatedAt) return false;
  return Date.parse(snapshotUpdatedAt) > Date.parse(localUpdatedAt);
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[unit]}`;
}

export function formatBackupDate(ms: number, locale = "es-MX"): string {
  if (!Number.isFinite(ms) || ms <= 0) return "—";
  return new Date(ms).toLocaleString(locale, {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}
