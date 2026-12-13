/** Piezas puras del respaldo: nombre, validación, fusión y formato.
 * npm run test:backup
 */
import assert from "node:assert/strict";

import {
  BACKUP_KEEP,
  copyTime,
  formatBytes,
  incomingWins,
  isManualCopy,
  parseSnapshot,
  pruneAutomatic,
  snapshotCounts,
  snapshotName,
} from "./model.ts";
import type { BackupSnapshot } from "./types.ts";

// Nombre ordenable y sin caracteres problemáticos para el sistema de archivos.
assert.equal(snapshotName(new Date(2026, 11, 13, 14, 15, 30)), "respaldo-20261213-141530");
assert.equal(snapshotName(new Date(2026, 0, 2, 3, 4, 5)), "respaldo-20260102-030405");

function snapshot(overrides: Partial<BackupSnapshot> = {}): BackupSnapshot {
  return {
    format: "minerva-backup",
    version: 1,
    createdAt: "2026-12-13T20:00:00.000Z",
    books: [],
    notes: [],
    highlights: [],
    entities: [],
    progress: [],
    shelves: [],
    assignments: [],
    bookmarks: [],
    readingStats: [],
    assets: [],
    ...overrides,
  };
}

// Una copia válida se acepta y sus recuentos cuadran.
const valid = parseSnapshot(JSON.stringify(snapshot({ notes: [{ id: "n1" } as never] })));
assert.ok(valid);
assert.deepEqual(snapshotCounts(valid), {
  books: 0,
  notes: 1,
  highlights: 0,
  entities: 0,
  progress: 0,
  shelves: 0,
  bookmarks: 0,
  readingStats: 0,
  assets: 0,
});

// Un archivo ajeno o incompleto no se restaura.
assert.equal(parseSnapshot("no es json"), null);
assert.equal(parseSnapshot(JSON.stringify({ format: "otra-cosa", version: 1 })), null);
assert.equal(parseSnapshot(JSON.stringify({ ...snapshot(), version: 2 })), null);
assert.equal(
  parseSnapshot(JSON.stringify({ ...snapshot(), notes: undefined })),
  null,
  "una copia sin la lista de notas se rechaza",
);

// Regla de fusión: la copia solo pisa lo local si es más reciente.
assert.equal(incomingWins(null, "2026-12-13T20:00:00.000Z"), true);
assert.equal(incomingWins("2026-12-13T21:00:00.000Z", "2026-12-13T20:00:00.000Z"), false);
assert.equal(incomingWins("2026-12-13T19:00:00.000Z", "2026-12-13T20:00:00.000Z"), true);
assert.equal(incomingWins("2026-12-13T19:00:00.000Z", null), false);

// Tamaños legibles para la lista de copias.
assert.equal(formatBytes(0), "0 B");
assert.equal(formatBytes(2048), "2.0 KB");
assert.equal(formatBytes(15 * 1024 * 1024), "15 MB");
assert.equal(formatBytes(Number.NaN), "—");

// Copias manuales: se distinguen por el sufijo y no las recicla la política.
assert.equal(
  snapshotName(new Date(2026, 11, 13, 14, 15, 30), true),
  "respaldo-20261213-141530-manual",
);
assert.equal(isManualCopy("respaldo-20261213-141530-manual.json"), true);
assert.equal(isManualCopy("respaldo-20261213-141530.json"), false);
const stamp = new Date(2026, 11, 13, 14, 15, 30).getTime();
assert.equal(copyTime("respaldo-20261213-141530.json"), stamp);
assert.equal(copyTime("respaldo-20261213-141530-manual.json"), stamp);
assert.equal(copyTime("copia-ajena.json"), null);

// Retención escalonada: dos copias al día en los tres primeros días, una por
// día hasta los 35 y un tope duro de 30; las manuales nunca entran.
const nowMs = new Date(2026, 11, 13, 15, 0, 0).getTime();
function copy(date: Date, manual = false) {
  const name = snapshotName(date, manual) + ".json";
  return { name, path: "/x/" + name, bytes: 1, modifiedMs: date.getTime() };
}
const sameHalf = [copy(new Date(2026, 11, 13, 9, 0, 0)), copy(new Date(2026, 11, 13, 11, 0, 0))];
assert.deepEqual(
  pruneAutomatic(sameHalf, nowMs),
  [sameHalf[0].name],
  "dos copias del mismo medio día → sobrevive la más nueva",
);
const perDay: ReturnType<typeof copy>[] = [];
for (let day = 4; day <= 20; day += 1) {
  perDay.push(copy(new Date(2026, 11, 13 - day, 9, 0, 0)));
  perDay.push(copy(new Date(2026, 11, 13 - day, 21, 0, 0)));
}
assert.equal(pruneAutomatic(perDay, nowMs).length, 17, "a partir de los tres días, una por día");
const expired = [copy(new Date(2026, 11, 13, 9, 0, 0)), copy(new Date(2026, 10, 1, 9, 0, 0))];
assert.deepEqual(pruneAutomatic(expired, nowMs), [expired[1].name], "más de 35 días → fuera");
const manualOld = copy(new Date(2026, 10, 1, 9, 0, 0), true);
assert.deepEqual(
  pruneAutomatic([manualOld, copy(new Date(2026, 11, 13, 9, 0, 0))], nowMs),
  [],
  "las copias manuales nunca se reciclan",
);
const month: ReturnType<typeof copy>[] = [];
for (let day = 0; day < 40; day += 1) month.push(copy(new Date(2026, 11, 13 - day, 9, 0, 0)));
assert.equal(
  pruneAutomatic(month, nowMs).length,
  month.length - BACKUP_KEEP,
  "el tope duro deja 30 copias automáticas",
);
console.log("respaldo: formato, fusión y retención superados.");