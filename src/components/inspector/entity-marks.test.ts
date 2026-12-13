/**
 * Marcas de entidades ancladas: solo se subraya la ocurrencia concreta
 * guardada en `cfiAnchor`. No hay búsqueda de nombre/alias por el texto,
 * así que una palabra repetida no se marca en todas sus apariciones.
 * npm run test:entity-marks
 */
import assert from "node:assert/strict";

import { collectEntityMarks } from "./entity-marks.ts";
import type { Entity } from "../../types/index.ts";

function entity(overrides: Partial<Entity>): Entity {
  return {
    id: "e1",
    bookId: "b1",
    name: "Mercurio",
    entityType: "concept",
    avatarLocalPath: null,
    description: null,
    wikiUrl: null,
    wikiSummary: null,
    raeDefinition: null,
    imageSourceUrl: null,
    imageAuthor: null,
    imageLicense: null,
    aliases: null,
    cfiAnchor: null,
    createdAt: null,
    updatedAt: null,
    ...overrides,
  };
}

const anchored = collectEntityMarks([entity({ cfiAnchor: "cfi:mercurio" })]);
assert.deepEqual(anchored, [{ cfi: "cfi:mercurio", entityId: "e1" }], "ancla única marcada");

const unanchored = collectEntityMarks([
  entity({ name: "Mercurio", aliases: "El planeta", cfiAnchor: null }),
]);
assert.equal(unanchored.length, 0, "sin ancla no hay marca aunque el nombre exista");

const duplicate = collectEntityMarks([
  entity({ id: "e1", cfiAnchor: "cfi:same" }),
  entity({ id: "e2", cfiAnchor: "cfi:same" }),
]);
assert.deepEqual(duplicate, [{ cfi: "cfi:same", entityId: "e1" }], "un solo subrayado por rango");

const twoAnchors = collectEntityMarks([
  entity({ id: "e1", cfiAnchor: "cfi:a" }),
  entity({ id: "e2", cfiAnchor: "cfi:b" }),
]);
assert.equal(twoAnchors.length, 2, "cada ocurrencia anclada conserva su marca");

console.log("✔ entity-marks: 4 comprobaciones superadas (solo anclas, sin barrido de alias).");