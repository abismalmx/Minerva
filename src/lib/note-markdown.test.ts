/**
 * Pruebas del serializador TipTap JSON → Markdown del cuaderno.
 * Ejecutar: node --experimental-strip-types --no-warnings src/lib/note-markdown.test.ts
 */
import assert from "node:assert/strict";
import type { JSONContent } from "@tiptap/core";

import { noteToMarkdown } from "./note-markdown.ts";

const text = (value: string, marks?: { type: string; attrs?: Record<string, unknown> }[]): JSONContent => ({
  type: "text",
  text: value,
  ...(marks ? { marks } : {}),
});

const paragraph = (...content: JSONContent[]): JSONContent => ({
  type: "paragraph",
  content,
});

const doc = (...content: JSONContent[]): JSONContent => ({
  type: "doc",
  content,
});

// Encabezados
assert.equal(
  noteToMarkdown(doc({ type: "heading", attrs: { level: 1 }, content: [text("Título")] })),
  "# Título\n",
);
assert.equal(
  noteToMarkdown(doc({ type: "heading", attrs: { level: 2 }, content: [text("Sección")] })),
  "## Sección\n",
);

// Marcas inline
assert.equal(
  noteToMarkdown(
    doc(
      paragraph(
        text("negrita", [{ type: "bold" }]),
        text(" y "),
        text("cursiva", [{ type: "italic" }]),
        text(" y "),
        text("subrayado", [{ type: "underline" }]),
        text(" y "),
        text("tachado", [{ type: "strike" }]),
      ),
    ),
  ),
  "**negrita** y *cursiva* y <u>subrayado</u> y ~~tachado~~\n",
);

// Código inline y enlace
assert.equal(
  noteToMarkdown(doc(paragraph(text("código", [{ type: "code" }])))),
  "`código`\n",
);
assert.equal(
  noteToMarkdown(
    doc(paragraph(text("RAE", [{ type: "link", attrs: { href: "https://dle.rae.es" } }]))),
  ),
  "[RAE](https://dle.rae.es)\n",
);

// Escapado de caracteres Markdown en texto plano
assert.equal(
  noteToMarkdown(doc(paragraph(text("2 * 3 _ 4 [x] `y`")))),
  "2 \\* 3 \\_ 4 \\[x\\] \\`y\\`\n",
);

// Listas
assert.equal(
  noteToMarkdown(
    doc({
      type: "bulletList",
      content: [
        { type: "listItem", content: [paragraph(text("uno"))] },
        { type: "listItem", content: [paragraph(text("dos"))] },
      ],
    }),
  ),
  "- uno\n- dos\n",
);
assert.equal(
  noteToMarkdown(
    doc({
      type: "orderedList",
      attrs: { start: 3 },
      content: [
        { type: "listItem", content: [paragraph(text("tercero"))] },
        { type: "listItem", content: [paragraph(text("cuarto"))] },
      ],
    }),
  ),
  "3. tercero\n4. cuarto\n",
);

// Lista anidada
assert.equal(
  noteToMarkdown(
    doc({
      type: "bulletList",
      content: [
        {
          type: "listItem",
          content: [
            paragraph(text("padre")),
            {
              type: "bulletList",
              content: [{ type: "listItem", content: [paragraph(text("hijo"))] }],
            },
          ],
        },
      ],
    }),
  ),
  "- padre\n  - hijo\n",
);

// Cita, código de bloque, separador, salto duro
assert.equal(
  noteToMarkdown(doc({ type: "blockquote", content: [paragraph(text("cita"))] })),
  "> cita\n",
);
assert.equal(
  noteToMarkdown(
    doc({ type: "codeBlock", attrs: { language: "js" }, content: [text("const a = 1;")] }),
  ),
  "```js\nconst a = 1;\n```\n",
);
assert.equal(noteToMarkdown(doc({ type: "horizontalRule" })), "---\n");
assert.equal(
  noteToMarkdown(doc(paragraph(text("línea"), { type: "hardBreak" }, text("otra")))),
  "línea  \notra\n",
);

// Documento vacío
assert.equal(noteToMarkdown(doc()), "");
assert.equal(noteToMarkdown({ type: "doc" }), "");

// Párrafos separados por línea en blanco
assert.equal(
  noteToMarkdown(doc(paragraph(text("a")), paragraph(text("b")))),
  "a\n\nb\n",
);

console.log("note-markdown: todas las pruebas pasan");