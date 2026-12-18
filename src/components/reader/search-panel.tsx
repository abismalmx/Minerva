/**
 * Búsqueda de texto en todo el libro, con contexto, salto al pasaje y
 * navegación activa entre coincidencias (‹ ›, Enter / Shift+Enter). El
 * estado (query, resultados, coincidencia activa) se publica al lector para
 * que pinte las coincidencias de la sección visible en el texto.
 */
import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import type { FoliateBook, View } from "foliate-js/view.js";

import { searchBook, type BookSearchResult } from "../../lib/book-search";
import { Button } from "../ui/button";
import { useLanguage } from "../../lib/language";

export interface SearchPanelProps {
  book: FoliateBook;
  view: View;
  locales: string;
  onNavigate: (cfi: string) => void;
  onSearchState: (query: string, results: BookSearchResult[], activeCfi: string | null) => void;
}

export function SearchPanel({ book, view, locales, onNavigate, onSearchState }: SearchPanelProps) {
  const { t, language } = useLanguage();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<BookSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const stateRef = useRef({ query, results, activeIndex });
  stateRef.current = { query, results, activeIndex };
  const publishRef = useRef(onSearchState);
  publishRef.current = onSearchState;

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // Al desmontar (cerrar el panel) el lector limpia el pintado del texto.
  useEffect(
    () => () => {
      publishRef.current("", [], null);
    },
    [],
  );

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setSearching(false);
      setSearched(false);
      setActiveIndex(-1);
      return;
    }
    const signal = { cancelled: false };
    setSearching(true);
    const timer = window.setTimeout(() => {
      searchBook(book, view, trimmed, { locales, signal })
        .then((found) => {
          if (signal.cancelled) return;
          setResults(found);
          setSearched(true);
          setActiveIndex(-1);
        })
        .catch(() => {
          if (!signal.cancelled) {
            setResults([]);
            setSearched(true);
            setActiveIndex(-1);
          }
        })
        .finally(() => {
          if (!signal.cancelled) setSearching(false);
        });
    }, 350);
    return () => {
      signal.cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, book, view, locales]);

  useEffect(() => {
    publishRef.current(
      stateRef.current.query.trim(),
      stateRef.current.results,
      stateRef.current.activeIndex >= 0
        ? stateRef.current.results[stateRef.current.activeIndex]?.cfi ?? null
        : null,
    );
  }, [query, results, activeIndex]);

  const goToIndex = (index: number) => {
    if (index < 0 || index >= results.length) return;
    setActiveIndex(index);
    onNavigate(results[index].cfi);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="relative p-3 pb-0">
        <Search
          aria-hidden
          className="pointer-events-none absolute left-6 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
        />
        <input
          ref={inputRef}
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              goToIndex(event.shiftKey ? activeIndex - 1 : activeIndex + 1);
            }
          }}
          placeholder={t("Buscar en el libro")}
          aria-label={t("Buscar en el libro")}
          className="h-10 w-full rounded-control border border-border-strong bg-surface pl-9 pr-3 text-sm outline-none placeholder:text-ink-muted/80 focus-visible:ring-2 focus-visible:ring-accent"
        />
      </div>

      <div className="flex items-center justify-between gap-2 px-4 py-2">
        <p className="font-mono text-[11px] text-ink-muted" role="status">
          {searching
            ? t("Buscando…")
            : searched
              ? results.length > 0
                ? `${results.length} ${t(results.length === 1 ? "coincidencia" : "coincidencias")}`
                : `${language === "en" ? "No matches for" : "Sin coincidencias para"} «${query.trim()}»`
              : t("Escribe al menos dos caracteres.")}
        </p>
        {results.length > 0 && (
          <div className="flex items-center gap-1">
            <span className="font-mono text-[11px] tabular-nums text-ink-muted">
              {activeIndex >= 0 ? `${activeIndex + 1} / ${results.length}` : `– / ${results.length}`}
            </span>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("Coincidencia anterior")}
              title={t("Anterior (Shift+Enter)")}
              disabled={activeIndex <= 0}
              onClick={() => goToIndex(activeIndex - 1)}
            >
              <ChevronLeft aria-hidden className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("Coincidencia siguiente")}
              title={t("Siguiente (Enter)")}
              disabled={activeIndex >= results.length - 1}
              onClick={() => goToIndex(activeIndex + 1)}
            >
              <ChevronRight aria-hidden className="h-4 w-4" />
            </Button>
          </div>
        )}
      </div>

      <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        <ol className="flex flex-col gap-1">
          {results.map((result, index) => (
            <li key={result.cfi}>
              <button
                type="button"
                onClick={() => goToIndex(index)}
                aria-current={index === activeIndex ? "true" : undefined}
                className={
                  "w-full rounded-panel border px-3 py-2.5 text-left text-sm leading-relaxed transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent " +
                  (index === activeIndex
                    ? "border-accent bg-accent-soft"
                    : "border-border-subtle bg-surface hover:bg-surface-raised")
                }
              >
                <span className="text-ink-muted">{result.excerpt.pre}</span>
                <mark className="rounded bg-accent-soft px-0.5 font-medium text-accent">
                  {result.excerpt.match}
                </mark>
                <span className="text-ink-muted">{result.excerpt.post}</span>
                <span className="mt-1 block font-mono text-[10px] uppercase tracking-wide text-ink-muted">
                  {language === "en" ? `Section ${result.index + 1}` : `Sección ${result.index + 1}`}
                </span>
              </button>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
