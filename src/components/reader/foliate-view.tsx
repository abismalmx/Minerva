/**
 * Envoltorio React del elemento <foliate-view>. Crea el elemento fuera del
 * árbol de React (shadow DOM cerrado del motor), conecta los eventos del
 * motor a handlers siempre frescos vía ref y limpia al desmontar.
 */
import { useEffect, useRef } from "react";
import { View } from "foliate-js/view.js";
import type {
  DrawFunction,
  FoliateAnnotation,
  FoliateBook,
  RelocateDetail,
} from "foliate-js/view.js";

export interface DrawOptions {
  color?: string;
  width?: number;
  padding?: number;
}

export interface FoliateHandlers {
  onRelocate: (detail: RelocateDetail) => void;
  onLoad: (doc: Document, index: number) => void;
  onCreateOverlay: (index: number) => void;
  onDrawAnnotation: (
    draw: (func: DrawFunction, options?: DrawOptions) => void,
    annotation: FoliateAnnotation,
    doc: Document,
    range: Range,
  ) => void;
  onShowAnnotation: (value: string, index: number, range: Range) => void;
  /** Evento `link` cancelable tal cual: el handler decide si preventDefault. */
  onLink: (event: CustomEvent<{ a: HTMLAnchorElement; href: string }>) => void;
  onExternalLink: (href: string) => void;
  onError: (message: string) => void;
}

export interface FoliateViewProps {
  book: FoliateBook;
  handlers: FoliateHandlers;
  onReady: (view: View) => void;
  className?: string;
}

export function FoliateView({ book, handlers, onReady, className }: FoliateViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const element = new View();
    element.style.display = "block";
    element.style.width = "100%";
    element.style.height = "100%";
    container.append(element);

    const attached: [string, EventListener][] = [];
    const listen = <T,>(type: string, fn: (detail: T) => void) => {
      const listener = (event: Event) => fn((event as CustomEvent<T>).detail);
      element.addEventListener(type, listener);
      attached.push([type, listener]);
    };

    listen<RelocateDetail>("relocate", (detail) =>
      handlersRef.current.onRelocate(detail),
    );
    listen<{ doc: Document; index: number }>("load", ({ doc, index }) =>
      handlersRef.current.onLoad(doc, index),
    );
    listen<{ index: number }>("create-overlay", ({ index }) =>
      handlersRef.current.onCreateOverlay(index),
    );
    listen<{
      draw: (func: DrawFunction, options?: DrawOptions) => void;
      annotation: FoliateAnnotation;
      doc: Document;
      range: Range;
    }>("draw-annotation", ({ draw, annotation, doc, range }) =>
      handlersRef.current.onDrawAnnotation(draw, annotation, doc, range),
    );
    listen<{ value: string; index: number; range: Range }>(
      "show-annotation",
      ({ value, index, range }) =>
        handlersRef.current.onShowAnnotation(value, index, range),
    );
    const onLink = (event: Event) => {
      handlersRef.current.onLink(
        event as CustomEvent<{ a: HTMLAnchorElement; href: string }>,
      );
    };
    element.addEventListener("link", onLink);
    attached.push(["link", onLink]);

    const onExternal = (event: Event) => {
      event.preventDefault();
      handlersRef.current.onExternalLink(
        (event as CustomEvent<{ href: string }>).detail.href,
      );
    };
    element.addEventListener("external-link", onExternal);
    attached.push(["external-link", onExternal]);

    let disposed = false;
    const opened = element.open(book);
    opened
      .then(() => {
        if (!disposed) onReadyRef.current(element);
      })
      .catch((cause: unknown) => {
        if (!disposed) {
          handlersRef.current.onError(
            cause instanceof Error ? cause.message : "No se pudo abrir el libro.",
          );
        }
      });

    return () => {
      disposed = true;
      for (const [type, listener] of attached) {
        element.removeEventListener(type, listener);
      }
      element.remove();
      // Paginator.destroy() no protege #view cuando aún no hay sección
      // cargada: cerrar tras resolver open() (o fallar) evita el crash.
      void opened.catch(() => undefined).then(() => {
        try {
          element.close();
        } catch {
          // Sección nunca cargada: no hay nada que destruir.
        }
      });
    };
  }, [book]);

  return <div ref={containerRef} className={className} />;
}