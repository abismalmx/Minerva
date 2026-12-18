/**
 * Nota al pie del EPUB en modal temado. Monta el <foliate-view> fragmento
 * que entrega FootnoteHandler (configurado en `before-render`, antes de su
 * primera navegación) y lo destruye al cerrar. Los enlaces internos saltan
 * al lector principal; los externos se abren fuera.
 */
import { useEffect, useLayoutEffect, useRef } from "react";
import type { CSSProperties } from "react";
import { X } from "lucide-react";
import type { View } from "foliate-js/view.js";

import { Button } from "../ui/button";
import { buildReaderCss } from "../../lib/foliate";
import type { ReaderSettings } from "../../lib/reader-settings";
import { useLanguage } from "../../lib/language";

/** Dos fases: la vista llega en `before-render` (hay que montarla YA para
 * que el paginator tenga layout antes de su goTo); href/type en `render`. */
export interface FootnoteInfo {
  view: View;
  href: string;
  type: string | null;
}

const TYPE_LABELS: Record<string, string> = {
  footnote: "Nota al pie",
  endnote: "Nota final",
  definition: "Definición",
  biblioentry: "Bibliografía",
  note: "Nota",
};

export interface FootnoteWindowProps {
  detail: FootnoteInfo;
  settings: ReaderSettings;
  onClose: () => void;
  onNavigate: (href: string) => void;
  onOpenExternal: (href: string) => void;
}

export function FootnoteWindow({
  detail,
  settings,
  onClose,
  onNavigate,
  onOpenExternal,
}: FootnoteWindowProps) {
  const { t } = useLanguage();
  const hostRef = useRef<HTMLDivElement>(null);
  const navigateRef = useRef(onNavigate);
  navigateRef.current = onNavigate;
  const externalRef = useRef(onOpenExternal);
  externalRef.current = onOpenExternal;

  // useLayoutEffect: el montaje debe ser síncrono dentro del flushSync de
  // `before-render`; un useEffect pasivo llegaría después del goTo del
  // engine y el paginator, sin layout, quedaría colgado para siempre.
  useLayoutEffect(() => {
    const host = hostRef.current;
    const fragment = detail.view;
    if (!host) return;
    fragment.style.display = "block";
    fragment.style.width = "100%";
    fragment.style.height = "100%";
    host.append(fragment);

    const onLink = (event: Event) => {
      event.preventDefault();
      navigateRef.current((event as CustomEvent<{ href: string }>).detail.href);
    };
    const onExternal = (event: Event) => {
      event.preventDefault();
      externalRef.current((event as CustomEvent<{ href: string }>).detail.href);
    };
    fragment.addEventListener("link", onLink);
    fragment.addEventListener("external-link", onExternal);
    return () => {
      fragment.removeEventListener("link", onLink);
      fragment.removeEventListener("external-link", onExternal);
      fragment.remove();
      try {
        fragment.close();
      } catch {
        // Sección nunca cargada: no hay renderer que destruir.
      }
    };
  }, [detail.view]);

  // Tema y tipografía en vivo mientras el popup está abierto: solo estilos,
  // nunca atributos de layout (recrearían el iframe tras la carga).
  useEffect(() => {
    detail.view.renderer.setStyles?.(buildReaderCss(settings));
  }, [detail.view, settings]);

  const title = t(TYPE_LABELS[detail.type ?? "note"] ?? "Nota");

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(event) => event.stopPropagation()}
        className="assemble flex max-h-[86vh] w-full max-w-[min(560px,92vw)] flex-col overflow-hidden rounded-panel border border-border-strong bg-surface shadow-[0_24px_64px_-24px_var(--minerva-shadow)]"
        style={{ "--assemble-from": "translateY(16px)" } as CSSProperties}
      >
        <div className="flex items-center justify-between gap-3 border-b border-border-subtle p-4">
          <h2 className="font-display text-sm font-bold uppercase tracking-[0.1em] text-ink-muted">
            {title}
          </h2>
          <Button
            variant="ghost"
            size="icon"
            onClick={onClose}
            aria-label={t("Cerrar nota")}
            title={t("Cerrar (Esc)")}
            autoFocus
          >
            <X aria-hidden className="h-4 w-4" />
          </Button>
        </div>
        <div ref={hostRef} className="h-[45vh] min-h-0 w-full overflow-hidden bg-canvas" />
      </div>
    </div>
  );
}
