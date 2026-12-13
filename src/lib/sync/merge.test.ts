/**
 * Matriz de fusión LWW + tombstones + cascada.
 * npm run test:sync-merge
 */
import assert from "node:assert/strict";

import {
  cascadeDecision,
  parseTs,
  resolveTombstone,
  resolveUpdate,
  type LocalVersion,
} from "./merge.ts";

const T0 = Date.parse("2026-11-18T10:00:00.000Z");
const T1 = T0 + 1000;
const T2 = T0 + 2000;

function local(updatedAt: number | null, writerId = "dev-a"): LocalVersion {
  return { updatedAt, writerId };
}

async function run() {
  // parseTs: ISO-ms y formato SQLite legacy (UTC sin zona).
  assert.equal(parseTs("2026-11-18T10:00:00.000Z"), T0);
  assert.equal(parseTs("2026-11-18 10:00:00"), T0);
  assert.equal(parseTs(null), null);
  assert.equal(parseTs(undefined), null);
  assert.equal(parseTs("basura"), null);

  // LWW: gana el más reciente; local ausente o sin marca → apply.
  assert.equal(resolveUpdate(null, { updatedAt: T1, deviceId: "dev-b" }), "apply");
  assert.equal(resolveUpdate(local(null), { updatedAt: T1, deviceId: "dev-b" }), "apply");
  assert.equal(resolveUpdate(local(T1), { updatedAt: T2, deviceId: "dev-b" }), "apply");
  assert.equal(resolveUpdate(local(T2), { updatedAt: T1, deviceId: "dev-b" }), "skip");

  // Empate → deviceId lexicográficamente mayor gana, en ambos sentidos.
  assert.equal(resolveUpdate(local(T1, "dev-a"), { updatedAt: T1, deviceId: "dev-b" }), "apply");
  assert.equal(resolveUpdate(local(T1, "dev-b"), { updatedAt: T1, deviceId: "dev-a" }), "skip");
  assert.equal(resolveUpdate(local(T1, "dev-b"), { updatedAt: T1, deviceId: "dev-b" }), "skip");

  // Tombstone: borra iff local.updatedAt <= deletedAt; editar después gana.
  assert.equal(resolveTombstone(null, T1), "delete");
  assert.equal(resolveTombstone(local(null), T1), "delete");
  assert.equal(resolveTombstone(local(T0), T1), "delete");
  assert.equal(resolveTombstone(local(T1), T1), "delete");
  assert.equal(resolveTombstone(local(T2), T1), "republish-local");

  // Cascada: todo viejo → borrar libro + hijos.
  const children = [
    { slotKey: "note:n1", version: local(T0) },
    { slotKey: "highlight:h1", version: local(T0) },
  ];
  const allOld = cascadeDecision("book:b1", local(T0), children, T1);
  assert.deepEqual(allOld.delete, ["book:b1", "note:n1", "highlight:h1"]);
  assert.deepEqual(allOld.republish, []);

  // Un hijo más nuevo → resurrección completa del libro con todos los hijos.
  const childWins = cascadeDecision(
    "book:b1",
    local(T0),
    [{ slotKey: "note:n1", version: local(T2) }, { slotKey: "highlight:h1", version: local(T0) }],
    T1,
  );
  assert.deepEqual(childWins.delete, []);
  assert.deepEqual(childWins.republish, ["book:b1", "note:n1", "highlight:h1"]);

  // El propio libro más nuevo → resurrección aunque los hijos sean viejos.
  const bookWins = cascadeDecision("book:b1", local(T2), children, T1);
  assert.deepEqual(bookWins.delete, []);
  assert.deepEqual(bookWins.republish, ["book:b1", "note:n1", "highlight:h1"]);

  // Libro ausente localmente → borrar solo los hijos conocidos.
  const noBook = cascadeDecision("book:b1", null, children, T1);
  assert.deepEqual(noBook.delete, ["book:b1", "note:n1", "highlight:h1"]);

  console.log("✔ sync/merge: 21 comprobaciones superadas.");
}

run().catch((error: unknown) => {
  console.error("✖ Fallo en sync/merge:", error);
  process.exit(1);
});
