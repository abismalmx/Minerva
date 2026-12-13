/**
 * Búsqueda de texto en todo el libro con el motor de Foliate.
 * Recorre las secciones lineales, crea su documento y aplica el matcher
 * (insensible a mayúsculas y tildes con sensitivity "base"). Cede el turno
 * al hilo principal entre secciones y respeta la cancelación.
 */
import { searchMatcher, type SearchExcerpt } from "foliate-js/search.js";
import { textWalker } from "foliate-js/text-walker.js";
import type { FoliateBook, View } from "foliate-js/view.js";

export interface BookSearchResult {
  cfi: string;
  index: number;
  excerpt: SearchExcerpt;
}

export interface SearchCancellation {
  cancelled: boolean;
}

/** Rangos de coincidencia de una sección ya cargada (pintado en el texto). */
export function matchSectionRanges(doc: Document, query: string, locales = "es"): Range[] {
  const matcher = searchMatcher(textWalker, { locales, sensitivity: "base" });
  const ranges: Range[] = [];
  for (const match of matcher(doc, query)) ranges.push(match.range);
  return ranges;
}

export async function searchBook(
  book: FoliateBook,
  view: View,
  query: string,
  options: { locales?: string; limit?: number; signal?: SearchCancellation } = {},
): Promise<BookSearchResult[]> {
  const { locales = "es", limit = 200, signal } = options;
  const matcher = searchMatcher(textWalker, { locales, sensitivity: "base" });
  const results: BookSearchResult[] = [];

  for (let index = 0; index < book.sections.length; index += 1) {
    if (signal?.cancelled) break;
    const section = book.sections[index];
    if (section.linear === "no" || !section.createDocument) continue;
    const doc = await section.createDocument();
    if (signal?.cancelled) break;
    for (const match of matcher(doc, query)) {
      results.push({
        cfi: view.getCFI(index, match.range),
        index,
        excerpt: match.excerpt,
      });
      if (results.length >= limit) return results;
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return results;
}