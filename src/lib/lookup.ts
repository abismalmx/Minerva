/**
 * Consultas externas bajo demanda: RAE (con respaldo Wikcionario), Wikipedia
 * y Wikimedia Commons. En Tauri la red sale por comandos Rust (la CSP del
 * frontend lo exige); en la demo web se intenta fetch directo (best-effort).
 *
 * La caché vive aquí: SQLite vía db.ts en Tauri, Map en memoria en web.
 * Cada palabra consultada sale a la red una sola vez por dispositivo.
 */
import { invoke } from "@tauri-apps/api/core";

import { getAppSetting, getLookupCache, setLookupCache } from "./db";
import { isTauri } from "../hooks/useLibrary";

export interface WordSense {
  description: string;
  categoryLabels: string[];
  examples: string[];
  synonyms: string[];
  fields: string[];
}

export interface WordMeaning {
  origin: string | null;
  senses: WordSense[];
}

export interface WordLookup {
  word: string;
  source: string;
  meanings: WordMeaning[];
  suggestions: string[];
  cached?: boolean;
}

export interface WikiCandidate {
  title: string;
  description: string | null;
  thumbnailUrl: string | null;
}

export interface WikiLookup {
  kind: "summary" | "candidates" | "disambiguation";
  title: string;
  description: string | null;
  extract: string | null;
  thumbnailUrl: string | null;
  pageUrl: string | null;
  candidates: WikiCandidate[];
  cached?: boolean;
}

export interface ImageCandidate {
  url: string;
  thumbUrl: string | null;
  title: string;
  author: string | null;
  license: string | null;
  sourceUrl: string;
}

export class LookupError extends Error {
  retryAfter: number | null;

  constructor(message: string, retryAfter: number | null = null) {
    super(message);
    this.name = "LookupError";
    this.retryAfter = retryAfter;
  }
}

function mapRustError(raw: string): LookupError {
  if (raw.startsWith("RATE_LIMIT:")) {
    const seconds = Number(raw.slice("RATE_LIMIT:".length)) || 60;
    return new LookupError(
      `La RAE limita las consultas gratuitas. Reintenta en ${seconds} s.`,
      seconds,
    );
  }
  return new LookupError(raw);
}

const memoryCache = new Map<string, string>();

async function withCache<T>(
  source: string,
  query: string,
  lang: string,
  fetcher: () => Promise<T>,
): Promise<T> {
  const key = `${source}:${lang}:${query}`;
  const hit = isTauri
    ? await getLookupCache(source, query, lang).catch(() => null)
    : (memoryCache.get(key) ?? null);
  if (hit) {
    try {
      return { ...(JSON.parse(hit) as T), cached: true };
    } catch {
      // Caché corrupta: se vuelve a consultar.
    }
  }
  const result = await fetcher();
  const serialized = JSON.stringify(result);
  if (isTauri) {
    await setLookupCache(source, query, lang, serialized).catch(() => undefined);
  } else {
    memoryCache.set(key, serialized);
  }
  return result;
}

interface RaeSenseRaw {
  description?: string;
  category_labels?: string[];
  examples?: string[];
  synonyms?: string[];
  fields?: string[];
}

interface RaeRaw {
  data?: {
    meanings?: { origin?: { raw?: string }; senses?: RaeSenseRaw[] }[];
  };
  suggestions?: string[];
}

function normalizeRaeWeb(word: string, body: RaeRaw): WordLookup {
  return {
    word,
    source: "rae",
    meanings: (body.data?.meanings ?? []).map((meaning) => ({
      origin: meaning.origin?.raw ?? null,
      senses: (meaning.senses ?? []).map((sense) => ({
        description: sense.description ?? "",
        categoryLabels: sense.category_labels ?? [],
        examples: sense.examples ?? [],
        synonyms: sense.synonyms ?? [],
        fields: sense.fields ?? [],
      })),
    })),
    suggestions: [],
  };
}

async function raeApiKey(): Promise<string | null> {
  if (isTauri) {
    return (await getAppSetting("rae_api_key").catch(() => null)) || null;
  }
  try {
    return localStorage.getItem("rae_api_key") || null;
  } catch {
    return null;
  }
}

export async function lookupWord(word: string): Promise<WordLookup> {
  const query = word.trim().toLowerCase();
  return withCache("rae", query, "es", async () => {
    const apiKey = await raeApiKey();
    if (isTauri) {
      try {
        return await invoke<WordLookup>("lookup_word", { word: query, apiKey });
      } catch (cause) {
        throw mapRustError(String(cause));
      }
    }
    const keyParam = apiKey ? `?api_key=${encodeURIComponent(apiKey)}` : "";
    const response = await fetch(
      `https://rae-api.com/api/words/${encodeURIComponent(query)}${keyParam}`,
    );
    if (response.status === 429) {
      const body = (await response.json().catch(() => null)) as {
        retry_after?: number;
      } | null;
      throw new LookupError(
        "La RAE limita las consultas gratuitas. Reintenta en unos segundos.",
        body?.retry_after ?? 60,
      );
    }
    if (response.status === 404) {
      const body = (await response.json().catch(() => null)) as RaeRaw | null;
      return {
        word: query,
        source: "rae",
        meanings: [],
        suggestions: body?.suggestions ?? [],
      };
    }
    if (!response.ok) {
      throw new LookupError(`El servicio RAE respondió ${response.status}.`);
    }
    return normalizeRaeWeb(query, (await response.json()) as RaeRaw);
  });
}

const MERRIAM_API_KEY_SETTING = "merriam_webster_api_key";
export const MERRIAM_API_KEY_REQUIRED = "MERRIAM_API_KEY_REQUIRED";

export async function lookupMerriamWebster(word: string): Promise<WordLookup> {
  const query = word.trim().toLowerCase();
  return withCache("merriam-webster", query, "en", async () => {
    const apiKey = isTauri
      ? await getAppSetting(MERRIAM_API_KEY_SETTING).catch(() => null)
      : (() => {
          try { return localStorage.getItem(MERRIAM_API_KEY_SETTING); } catch { return null; }
        })();
    if (!apiKey?.trim()) throw new LookupError(MERRIAM_API_KEY_REQUIRED);

    if (isTauri) {
      try {
        return await invoke<WordLookup>("lookup_merriam_word", { word: query, apiKey });
      } catch (cause) {
        throw mapRustError(String(cause));
      }
    }

    const response = await fetch(
      `https://www.dictionaryapi.com/api/v3/references/collegiate/json/${encodeURIComponent(query)}?key=${encodeURIComponent(apiKey.trim())}`,
    );
    if (!response.ok) throw new LookupError(`Merriam-Webster respondió ${response.status}.`);
    const entries = (await response.json()) as (MerriamEntry | string)[];
    return normalizeMerriamWebster(query, entries);
  });
}

interface MerriamEntry {
  fl?: string;
  shortdef?: string[];
}

function normalizeMerriamWebster(word: string, entries: (MerriamEntry | string)[]): WordLookup {
  const validEntries = entries.filter((entry): entry is MerriamEntry => typeof entry === "object");
  const suggestions = entries.filter((entry): entry is string => typeof entry === "string");
  return {
    word,
    source: "merriam-webster",
    meanings: validEntries.flatMap((entry) => {
      const senses = (entry.shortdef ?? []).filter(Boolean).map((description) => ({
        description,
        categoryLabels: entry.fl ? [entry.fl] : [],
        examples: [],
        synonyms: [],
        fields: [],
      }));
      return senses.length ? [{ origin: null, senses }] : [];
    }),
    suggestions,
  };
}

interface WikiSummaryRaw {
  type?: string;
  title?: string;
  description?: string;
  extract?: string;
  thumbnail?: { source?: string };
  content_urls?: { desktop?: { page?: string } };
}

interface WikiSearchRaw {
  pages?: {
    title?: string;
    description?: string;
    thumbnail?: { source?: string };
  }[];
}

function normalizeSummaryWeb(query: string, body: WikiSummaryRaw): WikiLookup {
  return {
    kind: body.type === "disambiguation" ? "disambiguation" : "summary",
    title: body.title ?? query,
    description: body.description ?? null,
    extract: body.extract ?? null,
    thumbnailUrl: body.thumbnail?.source ?? null,
    pageUrl: body.content_urls?.desktop?.page ?? null,
    candidates: [],
  };
}

function normalizeCandidatesWeb(body: WikiSearchRaw): WikiCandidate[] {
  return (body.pages ?? []).map((page) => ({
    title: page.title ?? "",
    description: page.description ?? null,
    thumbnailUrl: page.thumbnail?.source ?? null,
  }));
}

async function wikiCandidatesWeb(query: string, lang: string): Promise<WikiCandidate[]> {
  const response = await fetch(
    `https://${lang}.wikipedia.org/w/rest.php/v1/search/title?q=${encodeURIComponent(query)}&limit=8`,
  );
  if (!response.ok) throw new LookupError(`Wikipedia respondió ${response.status}.`);
  return normalizeCandidatesWeb((await response.json()) as WikiSearchRaw);
}

export async function lookupWikipedia(query: string, lang = "es"): Promise<WikiLookup> {
  const trimmed = query.trim();
  const language = lang.trim() || "es";
  return withCache("wikipedia", trimmed, language, async () => {
    if (isTauri) {
      try {
        return await invoke<WikiLookup>("lookup_wikipedia", {
          query: trimmed,
          lang: language,
        });
      } catch (cause) {
        throw mapRustError(String(cause));
      }
    }
    const response = await fetch(
      `https://${language}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(trimmed)}`,
    );
    if (response.status === 404) {
      return {
        kind: "candidates",
        title: trimmed,
        description: null,
        extract: null,
        thumbnailUrl: null,
        pageUrl: null,
        candidates: await wikiCandidatesWeb(trimmed, language),
      };
    }
    if (!response.ok) {
      throw new LookupError(`Wikipedia respondió ${response.status}.`);
    }
    const summary = normalizeSummaryWeb(
      trimmed,
      (await response.json()) as WikiSummaryRaw,
    );
    if (summary.kind === "disambiguation") {
      return {
        ...summary,
        kind: "candidates",
        candidates: await wikiCandidatesWeb(trimmed, language).catch(() => []),
      };
    }
    return summary;
  });
}

interface CommonsRaw {
  query?: {
    pages?: Record<
      string,
      {
        title?: string;
        imageinfo?: {
          url?: string;
          thumburl?: string;
          descriptionurl?: string;
          extmetadata?: Record<string, { value?: string }>;
        }[];
      }
    >;
  };
}

function stripHtml(raw: string): string {
  return raw
    .replace(/<[^>]*>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export async function searchImages(query: string): Promise<ImageCandidate[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  if (isTauri) {
    try {
      const results = await invoke<ImageCandidate[]>("search_commons", { query: trimmed });
      if (Array.isArray(results) && results.length > 0) {
        return results;
      }
    } catch (cause) {
      throw mapRustError(String(cause));
    }
  }

  // En modo web o fallback: buscar imágenes web directas y Wikipedia
  const candidates: ImageCandidate[] = [];
  const seenUrls = new Set<string>();

  // 1. Imágenes web directas (middleware de Vite)
  try {
    const webRes = await fetch(`/api/web-images?q=${encodeURIComponent(trimmed)}`);
    if (webRes.ok) {
      const webList = (await webRes.json()) as ImageCandidate[];
      if (Array.isArray(webList)) {
        for (const item of webList) {
          if (item?.url && !seenUrls.has(item.url)) {
            seenUrls.add(item.url);
            candidates.push(item);
          }
        }
      }
    }
  } catch {
    // Si no está disponible el endpoint de Vite, continuar a Wikipedia
  }

  // 2. Wikipedia Page Images API (soporta CORS origin=*)
  try {
    const wikiUrl = `https://es.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(trimmed)}&gsrlimit=8&prop=pageimages|description|info&piprop=thumbnail|original&pithumbsize=400&inprop=url&format=json&origin=*`;
    const res = await fetch(wikiUrl);
    if (res.ok) {
      const data = (await res.json()) as { query?: { pages?: Record<string, { title?: string; description?: string; fullurl?: string; thumbnail?: { source?: string }; original?: { source?: string } }> } };
      const pages = Object.values(data.query?.pages ?? {});
      for (const page of pages) {
        const thumb = page.thumbnail?.source;
        const orig = page.original?.source;
        const imgUrl = orig || thumb;
        if (imgUrl && !seenUrls.has(imgUrl)) {
          seenUrls.add(imgUrl);
          candidates.push({
            url: imgUrl,
            thumbUrl: thumb || orig || null,
            title: page.title || trimmed,
            author: page.description || "Wikipedia",
            license: "Wikimedia CC",
            sourceUrl: page.fullurl || "https://es.wikipedia.org",
          });
        }
      }
    }
  } catch {
    // continuar al fallback de commons
  }

  // 3. Fallback a Wikimedia Commons si tenemos pocas imágenes
  if (candidates.length < 8) {
    try {
      const commonsUrl = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(trimmed)}&gsrlimit=8&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=320&format=json&origin=*`;
      const res = await fetch(commonsUrl);
      if (res.ok) {
        const body = (await res.json()) as CommonsRaw;
        const pages = Object.values(body.query?.pages ?? {});
        for (const page of pages) {
          const info = page.imageinfo?.[0];
          if (!info?.url || seenUrls.has(info.url)) continue;
          seenUrls.add(info.url);
          const meta = info.extmetadata ?? {};
          candidates.push({
            url: info.url,
            thumbUrl: info.thumburl ?? null,
            title: page.title ?? "Imagen",
            author: meta.Artist?.value ? stripHtml(meta.Artist.value) : null,
            license: meta.LicenseShortName?.value ? stripHtml(meta.LicenseShortName.value) : null,
            sourceUrl: info.descriptionurl ?? "https://commons.wikimedia.org",
          });
        }
      }
    } catch {
      // ignorar
    }
  }

  return candidates;
}

export const searchCommons = searchImages;

/** En Tauri descarga al almacén local; en demo web la URL https es el avatar. */
export async function saveEntityImage(
  bookId: string,
  entityId: string,
  url: string,
): Promise<string> {
  if (isTauri) {
    return invoke<string>("save_entity_image", { bookId, entityId, url });
  }
  return url;
}

/** Definición RAE formateada para guardar en la ficha de la entidad. */
export function formatRaeDefinition(lookup: WordLookup): string {
  const lines: string[] = [];
  lookup.meanings.forEach((meaning, meaningIndex) => {
    if (meaning.origin) lines.push(meaning.origin);
    meaning.senses.forEach((sense, senseIndex) => {
      const labels = sense.categoryLabels.length
        ? ` (${sense.categoryLabels.join(", ")})`
        : "";
      const fields = sense.fields.length ? ` [${sense.fields.join(", ")}]` : "";
      lines.push(
        `${meaningIndex + 1}.${senseIndex + 1}. ${sense.description}${labels}${fields}`,
      );
    });
  });
  return lines.join("\n");
}
