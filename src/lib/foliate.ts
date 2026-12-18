/**
 * Helpers del motor Foliate: carga de libros, colores de resaltado y CSS
 * del texto derivado de los tokens de marca del tema activo.
 */
import { readFile } from "@tauri-apps/plugin-fs";
import { makeBook, type FoliateBook } from "foliate-js/view.js";

import { readerFontFaces } from "./reader-fonts";
import type { ReaderSettings } from "./reader-settings";

export const HIGHLIGHT_HEX: Record<string, string> = {
  yellow: "#e8b93c",
  green: "#79a85d",
  blue: "#5f97d1",
  pink: "#d982a8",
  purple: "#a583d6",
};

export function resolveHighlightHex(color: string): string {
  return HIGHLIGHT_HEX[color] ?? color;
}

export async function loadBookFile(filePath: string): Promise<FoliateBook> {
  const bytes = await readFile(filePath);
  // File, no Blob: el detector de formato de Foliate lee `file.name`.
  return makeBook(new File([new Uint8Array(bytes)], "libro.epub", { type: "application/epub+zip" }));
}

export function bookFromBytes(bytes: ArrayBuffer, name: string): Promise<FoliateBook> {
  const fileName = name.toLowerCase().endsWith(".epub") ? name : `${name}.epub`;
  return makeBook(new File([bytes], fileName, { type: "application/epub+zip" }));
}

export async function loadDemoBook(url: string): Promise<FoliateBook> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`No se pudo cargar el libro de ejemplo (${response.status}).`);
  }
  return makeBook(
    new File([await response.arrayBuffer()], "demo.epub", { type: "application/epub+zip" }),
  );
}

function token(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

const FONT_STACKS: Record<ReaderSettings["font"], string> = {
  serif: '"Literata", Georgia, "Times New Roman", serif',
  garamond: '"EB Garamond", Georgia, "Times New Roman", serif',
  sans: '"Inter Variable", ui-sans-serif, system-ui, sans-serif',
  hyperlegible: '"Atkinson Hyperlegible", "Inter Variable", ui-sans-serif, sans-serif',
  /** «Original» no fuerza familia: se deja la tipografía declarada por el EPUB. */
  original: "",
};

/**
 * CSS que se inyecta en cada sección del EPUB vía `renderer.setStyles`.
 * Compone una página de libro, no una página web: justificado con guionado,
 * ritmo de párrafo por sangría, títulos en la familia elegida y blockquotes con
 * filete de bronce. Las reglas usan `:where()` donde el EPUB trae las suyas,
 * para ganar al CSS del libro solo en lo tipográfico de base.
 */
export function buildReaderCss(settings: ReaderSettings): string {
  const canvas = token("--minerva-canvas");
  const ink = token("--minerva-ink");
  const inkMuted = token("--minerva-ink-muted");
  const accent = token("--minerva-accent");
  const accentSoft = token("--minerva-accent-soft");
  const border = token("--minerva-border-strong");
  const foil = token("--minerva-foil");
  const originalFont = settings.font === "original";
  return `
${originalFont ? "" : readerFontFaces(settings.font)}
html {
  background: ${canvas};
  color: ${ink};
  /* Algunos EPUB ponen font-size: 1em en una clase aplicada al propio
     <html>; su especificidad puede neutralizar el tamaño del lector. */
  font-size: ${settings.fontSize}px !important;
  -webkit-text-size-adjust: 100%;
  -webkit-touch-callout: none;
  /* Permite pellizcar para zoom, pero evita el zoom por doble toque: las
     notas ancladas usan doble toque para abrirse y cerrarse. */
  touch-action: manipulation;
  text-rendering: optimizeLegibility;
  font-kerning: normal;
  font-variant-ligatures: common-ligatures;
  -webkit-font-smoothing: antialiased;
}
${
  originalFont
    ? ""
    : `/* El EPUB fija familias propias en títulos (p. ej. un <i> con OldStandard):
   el lector manda en todo el texto salvo código. */
${settings.fontScope === "all"
  ? "body *:not(pre, code, kbd, samp, pre *, code *, kbd *, samp *)"
  : ":is(p, li, blockquote, figcaption, td, th):not(:is(h1, h2, h3, h4, h5, h6) *), :is(p, li, blockquote, figcaption, td, th) *:not(:is(h1, h2, h3, h4, h5, h6, pre, code, kbd, samp), :is(h1, h2, h3, h4, h5, h6, pre, code, kbd, samp) *)"} {
  font-family: ${FONT_STACKS[settings.font]} !important;
}`
}
body {
  -webkit-touch-callout: none;
  touch-action: manipulation;
  ${originalFont || settings.fontScope === "body" ? "" : `font-family: ${FONT_STACKS[settings.font]};`}
  /* EPUB de Calibre suelen definir .calibre1 { font-size: 1em } en body.
     El tamaño del lector debe ganar, manteniendo proporciones en em. */
  font-size: ${settings.fontSize}px !important;
  line-height: ${settings.lineHeight};
  letter-spacing: ${settings.letterSpacing}em;
  color: ${ink};
  background: transparent;
  overflow-wrap: break-word;
  hanging-punctuation: first last;
}
p {
  margin: 0 0 ${settings.paragraphSpacing}em;
  text-align: ${settings.justify ? "justify" : "left"};
  text-justify: inter-word;
  hyphens: ${settings.hyphens ? "auto" : "none"};
  -webkit-hyphens: ${settings.hyphens ? "auto" : "none"};
  text-wrap: pretty;
  /* Convención tipográfica: sangría de primera línea O espacio entre
     párrafos, nunca ambos. */
  text-indent: ${settings.paragraphSpacing > 0 ? "0" : "1.4em"};
}
/* Sin sangría tras un título, un salto o una cita: convención tipográfica. */
h1 + p, h2 + p, h3 + p, h4 + p, hr + p, blockquote + p, figure + p,
p:first-child, p.noindent, p.first {
  text-indent: 0;
}
p, li, blockquote, figcaption {
  orphans: 2;
  widows: 2;
}
li { text-align: left; hyphens: ${settings.hyphens ? "auto" : "none"}; }
h1, h2, h3, h4, h5, h6 {
  ${
    originalFont || settings.fontScope === "body"
      ? ""
      : `/* Los títulos siguen la familia elegida; el EPUB suele fijar familias
     propias en encabezados y clases .title, así que se fuerza con !important. */
  font-family: ${FONT_STACKS[settings.font]} !important;`
  }
  font-weight: 600;
  line-height: 1.25;
  letter-spacing: 0.05em;
  text-wrap: balance;
  text-indent: 0;
  hyphens: manual;
  color: ${ink};
  margin: 1.6em 0 0.7em;
}
h1 { font-size: 1.7em; text-align: center; margin-top: 0.6em; margin-bottom: 1em; }
h1::after {
  content: "";
  display: block;
  width: 3.2em;
  height: 1px;
  margin: 0.7em auto 0;
  background: linear-gradient(90deg, transparent, ${foil}, transparent);
}
h2 { font-size: 1.3em; text-align: center; }
h3 { font-size: 1.1em; }
h4, h5, h6 { font-size: 1em; }
a { color: ${accent}; text-decoration-thickness: 1px; text-underline-offset: 0.18em; }
/* Los EPUB no siempre declaran las referencias como epub:type="noteref":
   algunos usan roles ARIA, clases de Calibre, enlaces con fragmento o enlaces
   dentro de un superíndice. El texto puede ser "3" o "[3]"; el color depende
   de la estructura/enlace, no del contenido visible del marcador. */
a[epub\\:type~="noteref"], a[epub\\:type~="biblioref"], a[epub\\:type~="glossref"],
a[role~="doc-noteref"], a[role~="doc-biblioref"], a[role~="doc-glossref"],
a.footnote-ref, a[href*="#"], sup a, a sup {
  color: ${accent} !important;
  text-decoration-color: ${accent};
}
blockquote {
  border-inline-start: 2px solid ${foil};
  color: ${inkMuted};
  font-style: italic;
  margin-block: 1.1em;
  margin-inline: 1.2em 0.4em;
  padding-inline-start: 1em;
}
blockquote p { text-indent: 0; }
hr {
  border: none;
  border-top: 1px solid ${border};
  width: 30%;
  margin: 1.8em auto;
}
img, svg, video, canvas {
  max-width: 100%;
  height: auto;
}
img { cursor: zoom-in; }
figure { margin: 1.2em 0; text-align: center; }
figcaption { font-size: 0.85em; color: ${inkMuted}; text-align: center; }
::selection { background: ${accentSoft}; }
${
  settings.focusAid === "paragraph"
    ? `body[data-focus-paragraph] p:not(.focus-para),
body[data-focus-paragraph] li:not(.focus-para),
body[data-focus-paragraph] blockquote:not(.focus-para) {
  opacity: .35;
  transition: opacity 150ms;
}`
    : ""
}
`;
}
