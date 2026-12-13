/**
 * Normalización de metadatos EPUB al modelo de Minerva.
 *
 * Foliate devuelve el título como mapa de idiomas, los autores como lista de
 * contribuyentes y el idioma como lista; el esquema de Minerva quiere texto
 * plano. Aquí se resuelven todas esas formas sin depender de la estructura
 * interna de un EPUB concreto.
 */
import type { FoliateBook, FoliateMetadata } from "foliate-js/view.js";

export interface BookMeta {
  title: string;
  author: string | null;
  language: string;
  description: string | null;
  totalChapters: number;
}

function plainText(value: unknown): string | null {
  if (typeof value === "string") return value.trim() || null;
  if (value && typeof value === "object") {
    const first = Object.values(value as Record<string, unknown>).find(
      (entry): entry is string => typeof entry === "string" && entry.trim() !== "",
    );
    return first?.trim() ?? null;
  }
  return null;
}

function contributorNames(value: FoliateMetadata["author"]): string | null {
  if (!value) return null;
  const list = Array.isArray(value) ? value : [value];
  const names = list
    .map((entry) => (typeof entry === "string" ? entry : entry?.name))
    .filter((name): name is string => typeof name === "string" && name.trim() !== "");
  return names.length > 0 ? names.join(", ") : null;
}

export function extractBookMeta(book: FoliateBook, srcPath: string): BookMeta {
  const meta = book.metadata ?? {};
  const fileName = srcPath.split(/[\\/]/).pop() ?? "";
  const fallbackTitle = fileName.replace(/\.epub$/i, "").trim() || "Libro sin título";
  const language = Array.isArray(meta.language) ? meta.language[0] : meta.language;

  return {
    title: plainText(meta.title) ?? fallbackTitle,
    author: contributorNames(meta.author),
    language:
      typeof language === "string" && language.trim() !== ""
        ? language.trim()
        : "es",
    description: plainText(meta.description),
    totalChapters:
      book.sections?.filter((section) => section.linear !== "no").length ?? 0,
  };
}