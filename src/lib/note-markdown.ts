/**
 * Serializador TipTap JSON → Markdown para el conjunto cerrado de nodos que
 * ofrece el cuaderno (H1–H3, párrafo, listas, cita, código, separador,
 * salto de línea; marcas: negrita, cursiva, subrayado, tachado, código,
 * enlace). Sin dependencias externas: el subrayado no existe en Markdown y
 * se emite como `<u>` inline, documentado en el PRD.
 */
import type { JSONContent } from "@tiptap/core";

function escapeText(text: string): string {
  return text.replace(/([\\`*_[\]])/g, "\\$1");
}

function renderText(node: JSONContent): string {
  const raw = node.text ?? "";
  const marks = node.marks ?? [];
  const has = (type: string) => marks.some((mark) => mark.type === type);

  if (has("code")) return `\`${raw}\``;

  let out = escapeText(raw);
  if (has("bold")) out = `**${out}**`;
  if (has("italic")) out = `*${out}*`;
  if (has("strike")) out = `~~${out}~~`;
  if (has("underline")) out = `<u>${out}</u>`;

  const link = marks.find((mark) => mark.type === "link");
  if (link) {
    const href = typeof link.attrs?.href === "string" ? link.attrs.href : "";
    out = `[${out}](${href})`;
  }
  return out;
}

function renderInline(nodes: JSONContent[] = []): string {
  return nodes
    .map((node) => {
      if (node.type === "text") return renderText(node);
      if (node.type === "hardBreak") return "  \n";
      return renderInline(node.content);
    })
    .join("");
}

function renderBlock(node: JSONContent, indent: string): string {
  switch (node.type) {
    case "heading": {
      const level = Math.min(Math.max(Number(node.attrs?.level ?? 1), 1), 6);
      return `${"#".repeat(level)} ${renderInline(node.content)}`;
    }
    case "paragraph":
      return renderInline(node.content);
    case "bulletList":
      return renderList(node, false, indent);
    case "orderedList":
      return renderList(node, true, indent);
    case "blockquote": {
      const inner = renderBlocks(node.content, indent);
      return inner
        .split("\n")
        .map((line) => (line ? `> ${line}` : ">"))
        .join("\n");
    }
    case "codeBlock": {
      const language =
        typeof node.attrs?.language === "string" ? node.attrs.language : "";
      const text = (node.content ?? []).map((child) => child.text ?? "").join("");
      return `\`\`\`${language}\n${text}\n\`\`\``;
    }
    case "horizontalRule":
      return "---";
    case "image": {
      const src = typeof node.attrs?.src === "string" ? node.attrs.src : "";
      const alt = typeof node.attrs?.alt === "string" ? node.attrs.alt : "Imagen";
      return src ? `![${alt}](${src})` : "[Imagen]";
    }
    default:
      return node.content ? renderBlocks(node.content, indent) : "";
  }
}

function renderList(node: JSONContent, ordered: boolean, indent: string): string {
  const items = node.content ?? [];
  const start = ordered ? Number(node.attrs?.start ?? 1) : 1;
  return items
    .map((item, position) => {
      const marker = ordered ? `${start + position}. ` : "- ";
      // Dentro de un ítem los bloques van tight (sin línea en blanco) y la
      // indentación de las sublistas ya viene de renderBlock.
      const body = (item.content ?? [])
        .map((child) => renderBlock(child, `${indent}  `))
        .filter((block) => block !== "")
        .join("\n");
      const [first, ...rest] = body.split("\n");
      return indent + marker + (first ?? "") + (rest.length > 0 ? `\n${rest.join("\n")}` : "");
    })
    .join("\n");
}

function renderBlocks(nodes: JSONContent[] = [], indent = ""): string {
  return nodes
    .map((node) => renderBlock(node, indent))
    .filter((block) => block !== "")
    .join("\n\n");
}

export function noteToMarkdown(doc: JSONContent): string {
  const markdown = renderBlocks(doc.content ?? []).trim();
  return markdown ? `${markdown}\n` : "";
}
