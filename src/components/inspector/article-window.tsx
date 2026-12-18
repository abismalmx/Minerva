/**
 * Ventana de artículo de Wikipedia dentro del lector: no abandona el libro.
 * Navega entre artículos en la propia ventana, y permite seleccionar texto
 * para guardarlo como entidad nueva o ampliar el concepto desde el que se
 * abrió el artículo.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ExternalLink, Link2, UserPlus, X } from "lucide-react";

import { Button } from "../ui/button";
import { fetchArticle, type Article } from "../../lib/article";
import { cn } from "../../lib/utils";
import { useLanguage } from "../../lib/language";

export interface ArticleRequest {
  title: string;
  lang: string;
  entityId: string | null;
}

export interface ArticleWindowProps {
  request: ArticleRequest;
  onClose: () => void;
  onSaveSelection: (text: string, articleTitle: string, pageUrl: string) => void;
  onExpandConcept: (text: string, articleTitle: string, pageUrl: string) => void;
  onOpenExternal: (url: string) => void;
}

interface SelectionPopup {
  text: string;
  x: number;
  y: number;
}

/**
 * Texto plano de la selección para guardar: sin llamadas a cita, índices ni
 * marcadores del artículo. La vista del artículo conserva enlaces y citas;
 * solo lo que se guarda en el concepto queda limpio.
 */
function plainSelectionText(selection: Selection): string {
  if (selection.rangeCount === 0) return "";
  const fragment = selection.getRangeAt(0).cloneContents();
  fragment
    .querySelectorAll("sup, .reference, .noprint, .mw-ref, .Inline-Template, .Template-Fact")
    .forEach((el) => el.remove());
  return (fragment.textContent ?? "")
    .replace(/\[(cita requerida|citación requerida|\d+)\]/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function ArticleWindow({
  request,
  onClose,
  onSaveSelection,
  onExpandConcept,
  onOpenExternal,
}: ArticleWindowProps) {
  const { t } = useLanguage();
  const [stack, setStack] = useState<ArticleRequest[]>([request]);
  const current = stack[stack.length - 1];
  const [article, setArticle] = useState<Article | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [popup, setPopup] = useState<SelectionPopup | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    setArticle(null);
    setPopup(null);
    fetchArticle(current.title, current.lang)
      .then((next) => {
        if (alive) setArticle(next);
      })
      .catch((cause) => {
        if (alive) setError(cause instanceof Error ? cause.message : String(cause));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [current.title, current.lang]);

  const navigate = useCallback((title: string) => {
    setStack((prev) => [...prev, { title, lang: current.lang, entityId: null }]);
  }, [current.lang]);

  const pageUrl = `https://${current.lang}.wikipedia.org/wiki/${encodeURIComponent(current.title)}`;

  function handleClick(event: React.MouseEvent) {
    const anchor = (event.target as HTMLElement).closest("a");
    if (!anchor) return;
    const internal = anchor.getAttribute("data-article");
    if (internal) {
      event.preventDefault();
      navigate(internal);
      return;
    }
    const href = anchor.getAttribute("href") ?? "";
    if (href.startsWith("http")) {
      event.preventDefault();
      onOpenExternal(href);
    }
  }

  function captureSelection() {
    const selection = window.getSelection();
    const text = selection ? plainSelectionText(selection) : "";
    if (!text || !selection || selection.rangeCount === 0 || !panelRef.current) {
      setPopup(null);
      return;
    }
    const rect = selection.getRangeAt(0).getBoundingClientRect();
    const panel = panelRef.current.getBoundingClientRect();
    setPopup({
      text,
      x: rect.left - panel.left + rect.width / 2,
      y: rect.top - panel.top,
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 md:p-8">
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={`${t("Artículo")}: ${current.title}`}
        className="assemble relative flex h-full max-h-[860px] w-full max-w-3xl flex-col overflow-hidden rounded-panel border border-border-strong bg-surface shadow-[0_24px_64px_-24px_var(--minerva-shadow)]"
        style={{ "--assemble-from": "translateY(16px)" } as React.CSSProperties}
      >
        <div className="flex items-center gap-2 border-b border-border-subtle p-3">
          {stack.length > 1 && (
            <button
              type="button"
              onClick={() => setStack((prev) => prev.slice(0, -1))}
              aria-label={t("Volver al artículo anterior")}
              className="inline-flex h-8 w-8 items-center justify-center rounded-control text-ink-muted transition-colors hover:bg-surface-raised hover:text-ink"
            >
              <ArrowLeft aria-hidden className="h-4 w-4" />
            </button>
          )}
          <div className="min-w-0 flex-1">
            <p className="font-mono text-[10px] uppercase tracking-wide text-ink-muted">
              Wikipedia · {current.lang}
            </p>
            <h2 className="truncate font-display text-sm font-bold uppercase tracking-[0.06em]">
              {article?.title ?? current.title}
            </h2>
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => onOpenExternal(pageUrl)}
            aria-label={t("Abrir en el navegador")}
            title={t("Abrir en el navegador")}
          >
            <ExternalLink aria-hidden className="h-4 w-4" />
          </Button>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label={t("Cerrar artículo")} title={t("Cerrar (Esc)")}>
            <X aria-hidden className="h-4 w-4" />
          </Button>
        </div>

        <div
          ref={bodyRef}
          onClick={handleClick}
          onMouseUp={captureSelection}
          onKeyUp={captureSelection}
          className="scrollbar-thin min-h-0 flex-1 overflow-y-auto p-5 md:p-7"
        >
          {loading ? (
            <p className="py-10 text-center text-sm text-ink-muted">{t("Cargando artículo…")}</p>
          ) : error ? (
            <div className="flex flex-col items-center gap-3 py-10 text-center">
              <p className="max-w-sm text-sm leading-relaxed text-ink">{error}</p>
              <Button variant="outline" size="sm" onClick={() => onOpenExternal(pageUrl)}>
                <ExternalLink aria-hidden className="h-4 w-4" />
                Abrir en el navegador
              </Button>
            </div>
          ) : article ? (
            <div className="article-prose" dangerouslySetInnerHTML={{ __html: article.html }} />
          ) : null}
        </div>

        <p className="border-t border-border-subtle px-4 py-2 font-mono text-[10px] text-ink-muted">
          {t("Selecciona texto del artículo para guardarlo como entidad o ampliar el concepto.")}
        </p>

        {popup && (
          <div
            role="toolbar"
            aria-label={t("Acciones sobre la selección del artículo")}
            className="absolute z-10 flex -translate-x-1/2 -translate-y-full items-center gap-1 rounded-control border border-border-strong bg-surface-raised p-1 shadow-[0_8px_24px_-8px_var(--minerva-shadow)]"
            style={{ left: popup.x, top: popup.y - 8 }}
          >
            <button
              type="button"
              onClick={() => {
                onSaveSelection(popup.text, article?.title ?? current.title, pageUrl);
                setPopup(null);
                window.getSelection()?.removeAllRanges();
              }}
              className="inline-flex h-7 items-center gap-1 rounded-control px-2 text-xs font-medium text-ink transition-colors hover:bg-surface"
            >
              <UserPlus aria-hidden className="h-3.5 w-3.5" />
              Nueva entidad
            </button>
            <button
              type="button"
              onClick={() => {
                onExpandConcept(popup.text, article?.title ?? current.title, pageUrl);
                setPopup(null);
                window.getSelection()?.removeAllRanges();
              }}
              className={cn(
                "inline-flex h-7 items-center gap-1 rounded-control px-2 text-xs font-medium transition-colors",
                "bg-accent text-accent-contrast hover:opacity-90",
              )}
            >
              <Link2 aria-hidden className="h-3.5 w-3.5" />
              {request.entityId ? t("Ampliar concepto") : t("Guardar en el concepto")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
