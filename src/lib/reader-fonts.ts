/**
 * Fuentes del texto del libro. El EPUB se renderiza en un iframe `blob:` que
 * no hereda los @font-face de la aplicación, así que sin esto "Literata" o
 * "EB Garamond" caían en silencio a Times. Se incrustan como data URI (la CSP
 * ya permite `font-src data:`) y solo la familia elegida.
 */
import literata400 from "@fontsource/literata/files/literata-latin-400-normal.woff2?inline";
import literata400i from "@fontsource/literata/files/literata-latin-400-italic.woff2?inline";
import literata700 from "@fontsource/literata/files/literata-latin-700-normal.woff2?inline";
import literata700i from "@fontsource/literata/files/literata-latin-700-italic.woff2?inline";
import garamond400 from "@fontsource/eb-garamond/files/eb-garamond-latin-400-normal.woff2?inline";
import garamond400i from "@fontsource/eb-garamond/files/eb-garamond-latin-400-italic.woff2?inline";
import garamond700 from "@fontsource/eb-garamond/files/eb-garamond-latin-700-normal.woff2?inline";
import garamond700i from "@fontsource/eb-garamond/files/eb-garamond-latin-700-italic.woff2?inline";
import atkinson400 from "@fontsource/atkinson-hyperlegible/files/atkinson-hyperlegible-latin-400-normal.woff2?inline";
import atkinson400i from "@fontsource/atkinson-hyperlegible/files/atkinson-hyperlegible-latin-400-italic.woff2?inline";
import atkinson700 from "@fontsource/atkinson-hyperlegible/files/atkinson-hyperlegible-latin-700-normal.woff2?inline";
import atkinson700i from "@fontsource/atkinson-hyperlegible/files/atkinson-hyperlegible-latin-700-italic.woff2?inline";
import interNormal from "@fontsource-variable/inter/files/inter-latin-wght-normal.woff2?inline";
import interItalic from "@fontsource-variable/inter/files/inter-latin-wght-italic.woff2?inline";
import type { ReaderFont } from "./reader-settings";

interface Face {
  family: string;
  /** Rango para fuentes variables ("100 900") o peso único. */
  weight: number | string;
  style: "normal" | "italic";
  src: string;
}

const FACES: Partial<Record<ReaderFont, Face[]>> = {
  serif: [
    { family: "Literata", weight: 400, style: "normal", src: literata400 },
    { family: "Literata", weight: 400, style: "italic", src: literata400i },
    { family: "Literata", weight: 700, style: "normal", src: literata700 },
    { family: "Literata", weight: 700, style: "italic", src: literata700i },
  ],
  garamond: [
    { family: "EB Garamond", weight: 400, style: "normal", src: garamond400 },
    { family: "EB Garamond", weight: 400, style: "italic", src: garamond400i },
    { family: "EB Garamond", weight: 700, style: "normal", src: garamond700 },
    { family: "EB Garamond", weight: 700, style: "italic", src: garamond700i },
  ],
  sans: [
    { family: "Inter Variable", weight: "100 900", style: "normal", src: interNormal },
    { family: "Inter Variable", weight: "100 900", style: "italic", src: interItalic },
  ],
  hyperlegible: [
    { family: "Atkinson Hyperlegible", weight: 400, style: "normal", src: atkinson400 },
    { family: "Atkinson Hyperlegible", weight: 400, style: "italic", src: atkinson400i },
    { family: "Atkinson Hyperlegible", weight: 700, style: "normal", src: atkinson700 },
    { family: "Atkinson Hyperlegible", weight: 700, style: "italic", src: atkinson700i },
  ],
};

const cache = new Map<ReaderFont, string>();

/** `@font-face` de la familia de lectura elegida. */
export function readerFontFaces(font: ReaderFont): string {
  const hit = cache.get(font);
  if (hit) return hit;
  const css = [...(FACES[font] ?? [])]
    .map(
      (face) =>
        `@font-face{font-family:"${face.family}";font-style:${face.style};font-weight:${face.weight};font-display:block;src:url(${face.src}) format("woff2");}`,
    )
    .join("\n");
  cache.set(font, css);
  return css;
}
