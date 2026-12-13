/**
 * Regresión H2b: parseNoteJson acota estructuralmente el contentJson remoto
 * (anidamiento y nº de nodos) para que las recursiones de vista previa,
 * búsqueda y exportación no desborden la pila con un payload de ≤180 KB.
 * npm run test:note-text
 */
import assert from "node:assert/strict";

import { noteFirstHeading, notePlainText, notePreviewText, parseNoteJson } from "./note-text.ts";

const EMPTY = { type: "doc", content: [{ type: "paragraph" }] };

function nestedRaw(depth: number): string {
  return (
    '{"type":"doc","content":[' +
    '{"type":"paragraph","content":['.repeat(depth) +
    '{"type":"text","text":"x"}' +
    "]}".repeat(depth) +
    "]}"
  );
}

// Nota normal: se acepta y el texto plano funciona.
const normal = '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"Hola"}]}]}';
const parsed = parseNoteJson(normal);
assert.equal(notePlainText(parsed), "Hola");

// Vista previa: conserva el corte entre párrafos (una línea en blanco), los
// saltos internos y los ítems de lista; normaliza espacios y omite párrafos
// vacíos. La búsqueda sigue usando notePlainText, que funde todo en una línea.
const blocks = {
  type: "doc",
  content: [
    { type: "paragraph", content: [{ type: "text", text: "Primer párrafo." }] },
    { type: "paragraph" },
    { type: "paragraph", content: [{ type: "text", text: "Segundo    párrafo." }] },
    {
      type: "paragraph",
      content: [
        { type: "text", text: "Línea A" },
        { type: "hardBreak" },
        { type: "text", text: "Línea B" },
      ],
    },
    {
      type: "bulletList",
      content: [
        { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "uno" }] }] },
        { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "dos" }] }] },
      ],
    },
  ],
};
assert.equal(
  notePreviewText(blocks),
  "Primer párrafo.\n\nSegundo párrafo.\n\nLínea A\nLínea B\n\nuno\ndos",
  "la vista previa respeta párrafos, saltos y listas",
);
assert.equal(
  notePlainText(blocks),
  "Primer párrafo. Segundo párrafo. Línea A Línea B uno dos",
  "la búsqueda sigue en una sola línea",
);
// Dos saltos duros seguidos son una línea en blanco intencionada: se
// conservan (tres o más se reducen a una) para que el hueco no se pierda.
const huecos = {
  type: "doc",
  content: [
    {
      type: "paragraph",
      content: [
        { type: "text", text: "Arriba" },
        { type: "hardBreak" },
        { type: "hardBreak" },
        { type: "text", text: "Abajo" },
      ],
    },
  ],
};
assert.equal(notePreviewText(huecos), "Arriba\n\nAbajo", "el hueco entre líneas se conserva");
assert.equal(notePreviewText({ type: "doc", content: [{ type: "paragraph" }] }), "");

// Ficha de la nota: si el primer texto es un H1, se usa como título junto
// al capítulo; un párrafo normal o un H2 no aportan título.
const headingDoc = {
  type: "doc",
  content: [
    {
      type: "heading",
      attrs: { level: 1 },
      content: [{ type: "text", text: "La inversión entre el creador y su creación" }],
    },
    { type: "paragraph", content: [{ type: "text", text: "Cuerpo" }] },
  ],
};
assert.equal(noteFirstHeading(headingDoc), "La inversión entre el creador y su creación");
assert.equal(
  noteFirstHeading({ type: "doc", content: [{ type: "paragraph" }, ...headingDoc.content] }),
  "La inversión entre el creador y su creación",
  "los párrafos vacíos iniciales no cuentan como primer texto",
);
assert.equal(
  noteFirstHeading({
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text: "Texto" }] }],
  }),
  null,
  "una nota sin H1 inicial no aporta título",
);
assert.equal(
  noteFirstHeading({
    type: "doc",
    content: [{ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "H2" }] }],
  }),
  null,
  "solo el H1 se usa como título",
);

// Anidamiento profundo que cabe en el payload del buzón (≤180 KB): se rechaza
// como nota vacía en lugar de propagar un RangeError a la app.
const deep = nestedRaw(5500);
assert.ok(deep.length <= 180 * 1024, "el ataque cabe en el tope del payload");
assert.deepEqual(parseNoteJson(deep), EMPTY, "anidamiento profundo → nota vacía");
assert.equal(notePlainText(parseNoteJson(deep)), "", "sin excepción tras el rechazo");
assert.equal(notePreviewText(parseNoteJson(deep)), "", "vista previa sin excepción tras el rechazo");
assert.equal(noteFirstHeading(parseNoteJson(deep)), null, "título sin excepción tras el rechazo");

// Nodos mínimos sin tipo (walk recursa por content aunque no haya type):
// ~13 000 niveles caben en 180 KB y también se rechazan.
const minimal = '{"type":"doc","content":[' + '{"content":['.repeat(13000) + "{}" + "]}".repeat(13000) + "]}";
assert.ok(minimal.length <= 180 * 1024);
assert.deepEqual(parseNoteJson(minimal), EMPTY, "anidamiento mínimo profundo → nota vacía");

// Límite de profundidad justo: 64 niveles se aceptan, 65 se rechazan.
assert.notDeepEqual(parseNoteJson(nestedRaw(63)), EMPTY, "profundidad 64 aceptada (doc + 63)");
assert.deepEqual(parseNoteJson(nestedRaw(65)), EMPTY, "profundidad 66 rechazada");

// JSON corrupto o sin type: nota vacía (comportamiento existente).
assert.deepEqual(parseNoteJson("{roto"), EMPTY);
assert.deepEqual(parseNoteJson('{"content":[]}'), EMPTY);

console.log("✔ note-text: 20 comprobaciones superadas.");
