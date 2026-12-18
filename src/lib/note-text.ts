/** Texto plano de una nota TipTap: versión de una línea para búsqueda y
 * versión con párrafos para las vistas previas. */
import type { JSONContent } from "@tiptap/core";

const BLOCK_TYPES = new Set([
  "paragraph",
  "heading",
  "blockquote",
  "listItem",
  "codeBlock",
]);

export function notePlainText(doc: JSONContent): string {
  const parts: string[] = [];
  const walk = (node: JSONContent) => {
    if (node.type === "text" && node.text) parts.push(node.text);
    if (node.type === "hardBreak") parts.push(" ");
    node.content?.forEach(walk);
    if (node.type && BLOCK_TYPES.has(node.type)) parts.push(" ");
  };
  walk(doc);
  return parts.join("").replace(/\s+/g, " ").trim();
}

/** Texto en línea de un bloque, sin formato: los saltos duros pasan a salto. */
function inlineText(nodes: JSONContent[] = []): string {
  return nodes
    .map((node) => {
      if (node.type === "text") return node.text ?? "";
      if (node.type === "hardBreak") return "\n";
      return inlineText(node.content);
    })
    .join("");
}

/** Normaliza un bloque: espacios repetidos a uno y como mucho una línea en
 * blanco entre saltos duros (dos saltos seguidos son un hueco intencionado). */
function normalizeBlock(raw: string): string {
  return raw
    .replace(/[^\S\n]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Texto propio de un bloque; vacío cuando el nodo solo contiene otros. */
function blockText(node: JSONContent): string {
  switch (node.type) {
    case "paragraph":
    case "heading":
      return inlineText(node.content);
    case "codeBlock":
      return (node.content ?? []).map((child) => child.text ?? "").join("");
    default:
      return "";
  }
}

/** Líneas de una lista o de una cita: sus ítems van seguidos, sin hueco. */
function groupLines(node: JSONContent): string[] {
  const lines: string[] = [];
  for (const child of node.content ?? []) {
    const own = blockText(child) || (child.type === "text" ? (child.text ?? "") : "");
    const text = normalizeBlock(own);
    if (text) {
      lines.push(text);
      continue;
    }
    // Un ítem puede anidar listas o citas: sus líneas siguen aquí mismo.
    if (child.type !== "paragraph" && child.type !== "heading" && child.type !== "codeBlock") {
      lines.push(...groupLines(child));
    }
  }
  return lines;
}

/** Texto legible de una nota para vistas previas: entre bloques deja una
 * línea en blanco, igual que se ve en el editor, y conserva los saltos
 * internos en lugar de fundir la nota en un bloque continuo. Los ítems de una
 * lista y los párrafos de una cita van seguidos; los espacios repetidos dentro
 * de una línea se normalizan y los párrafos vacíos no añaden huecos extra. */
export function notePreviewText(doc: JSONContent): string {
  const blocks: string[] = [];

  const walk = (node: JSONContent) => {
    switch (node.type) {
      case "paragraph":
      case "heading":
      case "codeBlock": {
        const text = normalizeBlock(blockText(node));
        if (text) blocks.push(text);
        return;
      }
      case "bulletList":
      case "orderedList":
      case "blockquote": {
        const lines = groupLines(node);
        if (lines.length > 0) blocks.push(lines.join("\n"));
        return;
      }
      case "horizontalRule":
        return;
      case "image":
        blocks.push("Imagen adjunta");
        return;
      case "text": {
        // Un text suelto fuera de un párrafo (JSON remoto raro) se conserva.
        const text = normalizeBlock(node.text ?? "");
        if (text) blocks.push(text);
        return;
      }
      default:
        for (const child of node.content ?? []) walk(child);
    }
  };

  walk(doc);
  return blocks.join("\n\n").trim();
}

/** Título de la ficha de nota: el primer bloque con texto, solo si es un
 * encabezado de nivel 1. Devuelve su texto en una línea, o null si la nota
 * empieza por otro tipo de bloque. */
export function noteFirstHeading(doc: JSONContent): string | null {
  for (const node of doc.content ?? []) {
    if (node.type === "horizontalRule") continue;
    if (node.type !== "paragraph" && node.type !== "heading") return null;
    const text = inlineText(node.content)
      .replace(/[^\S\n]+/g, " ")
      .replace(/\n+/g, " ")
      .trim();
    if (!text) continue; // Un párrafo vacío no cuenta como primer texto.
    if (node.type !== "heading") return null;
    return Number(node.attrs?.level ?? 1) === 1 ? text : null;
  }
  return null;
}

/** Cotas structuralmente iterativas: un contentJson remoto (≤180 KB) puede
 * anidar miles de niveles y desbordar la pila en las recursiones de vista
 * previa/búsqueda/exportación. Se comprueba sin recursión antes de aceptar. */
const MAX_NOTE_DEPTH = 64;
const MAX_NOTE_NODES = 20_000;

function withinNoteLimits(root: unknown): boolean {
  const stack: { node: unknown; depth: number }[] = [{ node: root, depth: 0 }];
  let count = 0;
  while (stack.length > 0) {
    const item = stack.pop();
    if (!item) break;
    if (item.depth > MAX_NOTE_DEPTH) return false;
    count += 1;
    if (count > MAX_NOTE_NODES) return false;
    if (item.node && typeof item.node === "object") {
      const content = (item.node as { content?: unknown }).content;
      if (Array.isArray(content)) {
        for (const child of content) stack.push({ node: child, depth: item.depth + 1 });
      }
    }
  }
  return true;
}

export function parseNoteJson(raw: string): JSONContent {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && "type" in parsed && withinNoteLimits(parsed)) {
      return parsed as JSONContent;
    }
  } catch {
    // Nota corrupta: se muestra vacía en lugar de romper el cuaderno.
  }
  return { type: "doc", content: [{ type: "paragraph" }] };
}
