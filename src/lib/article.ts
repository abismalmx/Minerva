/**
 * Artículo de Wikipedia para la ventana de lectura interna: descarga el HTML
 * (Rust en Tauri por la CSP, fetch CORS en web) y lo sanea a un subconjunto
 * legible y temable, sin scripts ni estilos del sitio original.
 */
import { invoke } from "@tauri-apps/api/core";

import { getLookupCache, setLookupCache } from "./db";
import { isTauri } from "../hooks/useLibrary";
import { LookupError } from "./lookup";

export interface Article {
  title: string;
  html: string;
  cached?: boolean;
}

const memoryCache = new Map<string, string>();

const DROP_SELECTORS = [
  "script",
  "style",
  "link",
  "meta",
  "iframe",
  "form",
  "input",
  "select",
  "button",
  "sup.reference",
  ".mw-editsection",
  ".navbox",
  ".vertical-navbox",
  ".metadata",
  ".ambox",
  ".tmbox",
  ".mbox-small",
  ".sistersitebox",
  ".noprint",
  ".mw-empty-elt",
  ".reflist",
  ".mw-references-wrap",
  "#toc",
  ".toc",
  ".catlinks",
  ".mw-jump-link",
  ".printfooter",
  ".mw-headline-number",
].join(",");

export function sanitizeArticleHtml(raw: string): string {
  const doc = new DOMParser().parseFromString(raw, "text/html");
  doc.querySelectorAll(DROP_SELECTORS).forEach((el) => el.remove());
  doc.querySelectorAll("*").forEach((el) => {
    for (const attr of [...el.attributes]) {
      const name = attr.name.toLowerCase();
      if (name.startsWith("on") || name === "srcdoc" || name === "formaction") {
        el.removeAttribute(attr.name);
      }
    }
    el.removeAttribute("style");
    el.removeAttribute("class");
    el.removeAttribute("id");
    el.removeAttribute("width");
    el.removeAttribute("height");
    el.removeAttribute("align");
    el.removeAttribute("bgcolor");
  });
  doc.querySelectorAll("img").forEach((img) => {
    const src = img.getAttribute("src") ?? "";
    if (!src.startsWith("https://")) {
      img.remove();
      return;
    }
    img.removeAttribute("srcset");
    img.setAttribute("loading", "lazy");
    img.setAttribute("alt", img.getAttribute("alt") ?? "");
  });
  // Los enlaces internos se resuelven dentro de la ventana; el resto abre fuera.
  doc.querySelectorAll("a[href]").forEach((a) => {
    const href = a.getAttribute("href") ?? "";
    if (href.startsWith("#")) {
      a.removeAttribute("href");
      return;
    }
    if (href.startsWith("/wiki/")) {
      a.setAttribute("data-article", decodeURIComponent(href.slice(6)).split("#")[0]);
      return;
    }
    if (!href.startsWith("http")) a.removeAttribute("href");
  });
  return doc.body.innerHTML;
}

export async function fetchArticle(title: string, lang = "es"): Promise<Article> {
  const trimmed = title.trim();
  const language = lang.trim() || "es";
  const key = `wiki-article:${language}:${trimmed}`;
  const hit = isTauri
    ? await getLookupCache("wiki-article", trimmed, language).catch(() => null)
    : (memoryCache.get(key) ?? null);
  if (hit) {
    try {
      return { ...(JSON.parse(hit) as Article), cached: true };
    } catch {
      // caché corrupta: reconsultar
    }
  }
  let result: Article;
  if (isTauri) {
    result = await invoke<Article>("fetch_article", { title: trimmed, lang: language }).catch(
      (cause) => {
        throw new LookupError(String(cause));
      },
    );
  } else {
    const url = `https://${language}.wikipedia.org/w/api.php?action=parse&page=${encodeURIComponent(trimmed)}&prop=text|displaytitle&format=json&formatversion=2&origin=*`;
    const response = await fetch(url);
    if (!response.ok) throw new LookupError(`Wikipedia respondió ${response.status}.`);
    const body = (await response.json()) as {
      parse?: { title?: string; displaytitle?: string; text?: string };
    };
    if (!body.parse?.text) throw new LookupError("Wikipedia no devolvió el artículo.");
    result = {
      title: (body.parse.displaytitle ?? body.parse.title ?? trimmed).replace(/<[^>]*>/g, ""),
      html: body.parse.text,
    };
  }
  const clean: Article = { title: result.title, html: sanitizeArticleHtml(result.html) };
  const serialized = JSON.stringify(clean);
  if (isTauri) {
    await setLookupCache("wiki-article", trimmed, language, serialized).catch(() => undefined);
  } else {
    memoryCache.set(key, serialized);
  }
  return clean;
}
