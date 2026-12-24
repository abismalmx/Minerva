/**
 * Regresión BUG-2: el toggle de listas debe restringirse a la selección.
 * Cubre selecciones parciales, bordes de bloque, ítems anidados, citas,
 * numeración de listas ordenadas y extracción/limpieza sin tocar texto ajeno.
 * npm run test:lists
 */
import assert from "node:assert/strict";
import { getSchema } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import type { JSONContent } from "@tiptap/core";
import { toggleListInSelection } from "./list-toggle.ts";
import type { ListToggleKind } from "./list-toggle.ts";

const schema = getSchema([StarterKit.configure({ heading: { levels: [1, 2, 3] } })]);

const p = (text?: string): JSONContent => ({
  type: "paragraph",
  ...(text ? { content: [{ type: "text", text }] } : {}),
});
const h = (level: number, text: string): JSONContent => ({
  type: "heading",
  attrs: { level },
  content: [{ type: "text", text }],
});
const li = (text: string): JSONContent => ({ type: "listItem", content: [p(text)] });
const UL = (...texts: string[]): JSONContent => ({
  type: "bulletList",
  content: texts.map(li),
});
const OL = (...texts: string[]): JSONContent => ({
  type: "orderedList",
  attrs: { start: 1, type: null },
  content: texts.map(li),
});
const OLStart = (start: number, ...texts: string[]): JSONContent => ({
  type: "orderedList",
  attrs: { start, type: null },
  content: texts.map(li),
});

function makeDoc(content: JSONContent[]) {
  return schema.nodeFromJSON({ type: "doc", content });
}

function stateFrom(content: JSONContent[]): EditorState {
  const doc = makeDoc(content);
  let firstInline = 1;
  doc.descendants((node, pos) => {
    if (node.isTextblock) {
      firstInline = pos + 1;
      return false;
    }
    return true;
  });
  return EditorState.create({ doc, selection: TextSelection.create(doc, firstInline) });
}

function findPos(doc: EditorState["doc"], needle: string, offset = 0, occurrence = 0): number {
  let found = -1;
  let count = -1;
  doc.descendants((node, pos) => {
    if (found >= 0) return false;
    if (node.isText) {
      let idx = -1;
      while ((idx = node.text!.indexOf(needle, idx + 1)) !== -1) {
        count++;
        if (count === occurrence) {
          found = pos + idx + offset;
          return false;
        }
      }
    }
    return true;
  });
  if (found < 0) throw new Error("Texto no encontrado en la prueba: " + needle);
  return found;
}

interface SelSpec {
  a: string;
  aOffset?: number;
  b: string;
  bOffset?: number;
}

function select(state: EditorState, spec: SelSpec): EditorState {
  const from = findPos(state.doc, spec.a, spec.aOffset ?? 0);
  const to = findPos(state.doc, spec.b, spec.bOffset ?? 0);
  return state.apply(state.tr.setSelection(TextSelection.create(state.doc, from, to)));
}

function runToggle(
  content: JSONContent[],
  spec: SelSpec,
  listType: ListToggleKind,
  expected: JSONContent[],
  name: string,
  options: { expectNull?: boolean; selectionText?: string } = {},
) {
  let state = stateFrom(content);
  state = select(state, spec);
  const beforeText = state.doc.textBetween(state.selection.from, state.selection.to, "/");
  const tr = toggleListInSelection(state, listType);
  if (options.expectNull) {
    assert.equal(tr, null, name + ": debía devolver null");
    return;
  }
  assert.ok(tr, name + ": no devolvió transacción");
  assert.equal(tr.docChanged, true, name + ": la transacción no cambia el documento");
  const next = state.apply(tr);
  const actualDoc = JSON.parse(JSON.stringify(next.doc.toJSON())) as unknown;
  const expectedDoc = JSON.parse(JSON.stringify({ type: "doc", content: expected })) as unknown;
  assert.deepEqual(actualDoc, expectedDoc, name + ": contenido");
  const afterText = next.doc.textBetween(next.selection.from, next.selection.to, "/");
  assert.equal(afterText, options.selectionText ?? beforeText, name + ": selección conservada");
}

// Selección vacía: se delega al comportamiento estándar del editor.
{
  const state = stateFrom([p("Uno"), p("Dos")]);
  assert.equal(toggleListInSelection(state, "bulletList"), null, "cursor colapsado → null");
}

const doc5 = [
  p("AAAA primer parrafo"),
  p("BBBB segundo parrafo"),
  p("CCCC tercer parrafo"),
  p("DDDD cuarto parrafo"),
  p("EEEE quinto parrafo"),
];

runToggle(
  doc5,
  { a: "segundo", b: "segundo", bOffset: 7 },
  "bulletList",
  [
    p("AAAA primer parrafo"),
    p("BBBB "),
    UL("segundo"),
    p(" parrafo"),
    p("CCCC tercer parrafo"),
    p("DDDD cuarto parrafo"),
    p("EEEE quinto parrafo"),
  ],
  "párrafo: solo la palabra seleccionada se convierte en viñeta",
);

runToggle(
  doc5,
  { a: "segundo", b: "tercer", bOffset: 5 },
  "bulletList",
  [
    p("AAAA primer parrafo"),
    p("BBBB "),
    UL("segundo parrafo", "CCCC terce"),
    p("r parrafo"),
    p("DDDD cuarto parrafo"),
    p("EEEE quinto parrafo"),
  ],
  "varios párrafos: se dividen ambos bordes",
);

runToggle(
  [h(1, "Titulo grande"), p("Cuerpo del texto")],
  { a: "grande", b: "del", bOffset: 3 },
  "bulletList",
  [h(1, "Titulo "), UL("grande", "Cuerpo del"), p(" texto")],
  "encabezado parcial: conserva el H1 no seleccionado",
);

runToggle(
  [h(1, "Titulo"), p("Cuerpo")],
  { a: "Titulo", b: "Cuerpo", bOffset: 6 },
  "bulletList",
  [UL("Titulo", "Cuerpo")],
  "encabezado + párrafo completos: ambos son ítems",
);

runToggle(
  [p("A"), UL("BBBB segundo parrafo", "CCCC tercer parrafo"), p("D")],
  { a: "segundo", b: "segundo", bOffset: 7 },
  "bulletList",
  [p("A"), UL("BBBB "), p("segundo"), UL(" parrafo", "CCCC tercer parrafo"), p("D")],
  "quitar viñeta en selección parcial dentro de un ítem",
);

runToggle(
  [p("A"), UL("BBBB segundo parrafo", "CCCC tercer parrafo"), p("D")],
  { a: "segundo", b: "CCCC", bOffset: 4 },
  "orderedList",
  [
    p("A"),
    UL("BBBB "),
    OL("segundo parrafo", "CCCC"),
    UL(" tercer parrafo"),
    p("D"),
  ],
  "cambiar tipo: solo los tramos seleccionados pasan a numerada",
);

runToggle(
  [p("A"), UL("AAAA", "BBBB", "CCCC"), p("D")],
  { a: "BBBB", b: "BBBB", bOffset: 4 },
  "bulletList",
  [p("A"), UL("AAAA"), p("BBBB"), UL("CCCC"), p("D")],
  "quitar viñeta de un ítem completo",
);

runToggle(
  [p("A"), UL("AAAA", "BBBB", "CCCC"), p("D")],
  { a: "BBBB", b: "BBBB", bOffset: 4 },
  "orderedList",
  [p("A"), UL("AAAA"), OL("BBBB"), UL("CCCC"), p("D")],
  "convertir a numerada un ítem completo sin tocar sus vecinos",
);

runToggle(
  [p("A"), UL("AAAA", "BBBB", "CCCC", "DDDD"), p("D")],
  { a: "BBBB", b: "CCCC", bOffset: 4 },
  "bulletList",
  [p("A"), UL("AAAA"), p("BBBB"), p("CCCC"), UL("DDDD"), p("D")],
  "quitar viñeta de dos ítems consecutivos",
);

runToggle(
  [p("A"), UL("AAAA", "BBBB", "CCCC", "DDDD"), p("D")],
  { a: "BBBB", b: "CCCC", bOffset: 4 },
  "orderedList",
  [p("A"), UL("AAAA"), OL("BBBB", "CCCC"), UL("DDDD"), p("D")],
  "convertir a numerada dos ítems consecutivos",
);

runToggle(
  [p("A"), UL("AAAA", "BBBB"), p("CCCC cuerpo"), p("D")],
  { a: "BBBB", b: "CCCC", bOffset: 4 },
  "bulletList",
  [p("A"), UL("AAAA", "BBBB", "CCCC"), p(" cuerpo"), p("D")],
  "mezcla de ítem y párrafo: no anida la lista existente",
);

runToggle(
  [p("A"), UL("BBBB"), OL("CCCC"), p("DDDD")],
  { a: "BBBB", b: "DDDD", bOffset: 4 },
  "bulletList",
  [p("A"), UL("BBBB", "CCCC", "DDDD")],
  "mezcla de viñetas, numerada y párrafo en una sola lista",
);

runToggle(
  [p("A"), { type: "blockquote", content: [p("Cita completa aqui"), p("Otro parrafo")] }, p("D")],
  { a: "Cita", b: "completa", bOffset: 3 },
  "bulletList",
  [
    p("A"),
    { type: "blockquote", content: [UL("Cita com"), p("pleta aqui"), p("Otro parrafo")] },
    p("D"),
  ],
  "cita: selección parcial no se come los párrafos hermanos",
);

runToggle(
  [p("A"), { type: "blockquote", content: [p("Uno"), p("Dos"), p("Tres")] }, p("D")],
  { a: "Uno", b: "Dos", bOffset: 3 },
  "bulletList",
  [p("A"), { type: "blockquote", content: [UL("Uno", "Dos"), p("Tres")] }, p("D")],
  "cita: varios párrafos seleccionados en una lista dentro de la cita",
);

runToggle(
  [UL("Uno", "Dos"), p("Tres nuevo")],
  { a: "Tres", b: "Tres nuevo", bOffset: 10 },
  "bulletList",
  [UL("Uno", "Dos", "Tres nuevo")],
  "párrafo debajo de lista: se une a la lista existente",
);

runToggle(
  [p("Cero nuevo"), UL("Uno", "Dos")],
  { a: "Cero", b: "Cero nuevo", bOffset: 10 },
  "bulletList",
  [UL("Cero nuevo", "Uno", "Dos")],
  "párrafo encima de lista: se une a la lista existente",
);

runToggle(
  [{ type: "codeBlock", content: [{ type: "text", text: "const valor = 42;" }] }],
  { a: "const", b: "valor = 42;", bOffset: 0 },
  "bulletList",
  [UL("const "), { type: "codeBlock", attrs: { language: null }, content: [{ type: "text", text: "valor = 42;" }] }],
  "bloque de código: solo el tramo seleccionado sale como ítem",
);

runToggle(
  [
    {
      type: "bulletList",
      content: [
        { type: "listItem", content: [p("Primero"), p("Segundo")] },
        li("Tercero"),
      ],
    },
  ],
  { a: "Segundo", b: "Segundo", bOffset: 7 },
  "bulletList",
  [UL("Primero"), p("Segundo"), UL("Tercero")],
  "ítem con dos párrafos: seleccionar el segundo no levanta el primero",
);

runToggle(
  [
    {
      type: "bulletList",
      content: [
        { type: "listItem", content: [p("Primero"), p("Segundo")] },
        li("Tercero"),
      ],
    },
  ],
  { a: "Primero", b: "Primero", bOffset: 7 },
  "bulletList",
  [p("Primero"), UL("Segundo", "Tercero")],
  "ítem con dos párrafos: seleccionar el primero conserva el segundo en lista",
);

runToggle(
  [OL("Uno dos", "Tres cuatro")],
  { a: "dos", b: "dos", bOffset: 3 },
  "orderedList",
  [OL("Uno "), p("dos"), OLStart(2, "Tres cuatro")],
  "numerada: quitar un tramo parcial continúa la numeración original",
);

runToggle(
  [OL("Uno dos", "Tres cuatro")],
  { a: "dos", b: "Tres", bOffset: 4 },
  "bulletList",
  [OL("Uno "), UL("dos", "Tres"), OLStart(2, " cuatro")],
  "numerada a viñetas: conserva la numeración de los ítems no tocados",
);

runToggle(
  [p("Uno"), p(), p("Tres")],
  { a: "Uno", b: "Tres", bOffset: 4 },
  "bulletList",
  [UL("Uno", "", "Tres")],
  "incluye párrafos vacíos intermedios",
);

runToggle(
  [p("Uno"), p("Dos")],
  { a: "Uno", b: "Dos", bOffset: 3 },
  "orderedList",
  [OL("Uno", "Dos")],
  "toda la nota a lista numerada",
);

runToggle(
  [OL("Uno dos", "Tres cuatro")],
  { a: "dos", b: "dos", bOffset: 3 },
  "bulletList",
  [OL("Uno "), UL("dos"), OLStart(2, "Tres cuatro")],
  "cambiar numerada a viñetas solo en la palabra seleccionada",
);

runToggle(
  [OL("Uno", "Dos", "Tres")],
  { a: "Dos", b: "Dos", bOffset: 3 },
  "orderedList",
  [OL("Uno"), p("Dos"), OLStart(3, "Tres")],
  "quitar un ítem completo conserva el número de los siguientes",
);

runToggle(
  [p("Primero"), p("Segundo")],
  { a: "Primero", b: "Segundo", bOffset: 0 },
  "bulletList",
  [UL("Primero"), p("Segundo")],
  "selección que termina al inicio del bloque siguiente",
  { selectionText: "Primero" },
);

runToggle(
  [
    { type: "blockquote", content: [p("Cita uno")] },
    p("Medio"),
    { type: "blockquote", content: [p("Cita dos")] },
  ],
  { a: "Cita", b: "dos", bOffset: 3 },
  "bulletList",
  [
    { type: "blockquote", content: [UL("Cita uno")] },
    UL("Medio"),
    { type: "blockquote", content: [UL("Cita dos")] },
  ],
  "selección que cruza dos citas: cada tramo en su contenedor",
  { selectionText: "Cita uno/Medio/Cita dos" },
);

runToggle(
  [
    {
      type: "bulletList",
      content: [
        {
          type: "listItem",
          content: [p("Outer"), { type: "bulletList", content: [li("Inner uno"), li("Inner dos")] }],
        },
        li("Second"),
      ],
    },
  ],
  { a: "Inner", b: "Inner uno", bOffset: 9 },
  "bulletList",
  [
    {
      type: "bulletList",
      content: [
        {
          type: "listItem",
          content: [
            p("Outer"),
            p("Inner uno"),
            { type: "bulletList", content: [li("Inner dos")] },
          ],
        },
        li("Second"),
      ],
    },
  ],
  "lista anidada: quitar un ítem interno no toca el ítem exterior",
);

runToggle(
  [p("A"), { type: "blockquote", content: [p("Cita completa aqui")] }, p("DDDD despues")],
  { a: "completa", b: "DDDD", bOffset: 4 },
  "bulletList",
  [
    p("A"),
    { type: "blockquote", content: [p("Cita "), UL("completa aqui")] },
    UL("DDDD"),
    p(" despues"),
  ],
  "cita + párrafo exterior: cada parte se convierte en su contenedor",
);

// Las marcas (negrita, etc.) del texto seleccionado se conservan.
runToggle(
  [
    {
      type: "paragraph",
      content: [
        { type: "text", text: "BBBB " },
        { type: "text", text: "segundo", marks: [{ type: "bold" }] },
        { type: "text", text: " parrafo" },
      ],
    },
  ],
  { a: "segundo", b: "segundo", bOffset: 7 },
  "bulletList",
  [
    p("BBBB "),
    {
      type: "bulletList",
      content: [
        {
          type: "listItem",
          content: [
            {
              type: "paragraph",
              content: [{ type: "text", text: "segundo", marks: [{ type: "bold" }] }],
            },
          ],
        },
      ],
    },
    p(" parrafo"),
  ],
  "marcas: la negrita se conserva en el ítem",
);

console.log("✔ list-toggle: comprobaciones superadas.");
