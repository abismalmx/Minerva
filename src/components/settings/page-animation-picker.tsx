/**
 * Selector de la animación de paso de página. Tocar una tarjeta la elige y
 * reproduce su réplica CSS fiel; «Ver de nuevo» reinicia el modo activo.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { RotateCcw } from "lucide-react";

import { useReducedMotion } from "../../hooks/useReducedMotion";
import {
  PAGE_TURN_DURATION_MS,
  PAGE_TURN_OPTIONS,
  type PageTurn,
} from "../../lib/reader-settings";
import { createPageAnimation } from "../../lib/page-animation";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { useLanguage } from "../../lib/language";

interface PageAnimationPickerProps {
  value: PageTurn;
  onChange: (value: PageTurn) => void;
}

function PagePreview({ kind, playing, tick, language }: { kind: PageTurn; playing: boolean; tick: number; language: string }) {
  const hostRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const { width, height } = host.getBoundingClientRect();
    const makePage = (next: boolean) => {
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(width * 2);
      canvas.height = Math.round(height * 2);
      const context = canvas.getContext("2d");
      if (!context) return canvas;
      context.scale(2, 2);
      const theme = getComputedStyle(document.documentElement);
      context.fillStyle = theme.getPropertyValue("--minerva-canvas").trim() || "#faf8f4";
      context.fillRect(0, 0, width, height);
      context.fillStyle = theme.getPropertyValue("--minerva-ink").trim() || "#29251f";
      context.font = "bold 13px Georgia";
      context.fillText(
        language === "en"
          ? (next ? "The journey continues" : "A new chapter")
          : (next ? "El viaje continúa" : "Un nuevo capítulo"),
        16,
        24,
      );
      context.font = "10px Georgia";
      const lines = next
        ? (language === "en"
            ? ["Light came in through the window.", "Across the river, the road", "wound between trees and gardens.", "It was the start of another story."]
            : ["La luz entraba por la ventana.", "Al otro lado del río, el camino", "seguía entre árboles y jardines.", "Era el comienzo de otra historia."])
        : (language === "en"
            ? ["Opened the book and kept reading.", "Each page held a place", "they could always return to.", "Outside, the afternoon faded slowly."]
            : ["Abrió el libro y siguió leyendo.", "Cada página guardaba un lugar", "al que siempre podía regresar.", "Afuera, la tarde caía despacio."]);
      lines.forEach((line, index) => context.fillText(line, 16, 43 + index * 15));
      context.fillStyle = theme.getPropertyValue("--minerva-accent").trim() || "#b48a37";
      context.fillText(next ? "13" : "12", width - 28, height - 12);
      return canvas;
    };
    const oldPage = makePage(false);
    const nextPage = makePage(true);
    Object.assign(nextPage.style, { position: "absolute", inset: "0", width: "100%", height: "100%" });
    host.replaceChildren(nextPage);
    if (!playing) {
      Object.assign(oldPage.style, { position: "absolute", inset: "0", width: "100%", height: "100%" });
      host.append(oldPage);
      return () => host.replaceChildren();
    }
    const animation = createPageAnimation(host, oldPage, kind, false);
    if (kind === "cover") animation.setIncoming(nextPage);
    animation.draw(0);
    let request = 0;
    if (playing) {
      const start = performance.now();
      const duration = kind === "book" || kind === "flip" ? 480 : PAGE_TURN_DURATION_MS;
      const draw = (now: number) => {
        const p = Math.min(1, (now - start) / duration);
        animation.draw(kind === "instant" ? Number(p > 0.45) : 1 - Math.pow(1 - p, 3));
        if (p < 1) request = requestAnimationFrame(draw);
      };
      request = requestAnimationFrame(draw);
    }
    return () => {
      cancelAnimationFrame(request);
      animation.dispose();
      host.replaceChildren();
    };
  }, [kind, playing, tick, language]);
  return <div ref={hostRef} data-kind={kind} aria-hidden
    className="page-preview relative h-36 w-full overflow-hidden rounded-lg border border-border-strong bg-canvas" />;
}

export function PageAnimationPicker({ value, onChange }: PageAnimationPickerProps) {
  const { language } = useLanguage();
  const reduceMotion = useReducedMotion();
  const [playing, setPlaying] = useState<PageTurn | null>(null);
  const [playTick, setPlayTick] = useState(0);
  const timerRef = useRef(0);
  const replayRef = useRef(0);
  const valueRef = useRef(value);
  valueRef.current = value;
  const reduceRef = useRef(reduceMotion);
  reduceRef.current = reduceMotion;

  const play = useCallback((kind: PageTurn) => {
    if (reduceRef.current) return;
    window.clearTimeout(timerRef.current);
    window.clearTimeout(replayRef.current);
    setPlaying(kind);
    setPlayTick((tick) => tick + 1);
    // Dos ciclos por reproducción: un pase de 280 ms se pierde en un vistazo.
    if (kind !== "instant") {
      replayRef.current = window.setTimeout(
        () => setPlayTick((tick) => tick + 1),
        620,
      );
    }
    const hold = kind === "instant" ? 500 : 1200;
    timerRef.current = window.setTimeout(() => setPlaying(null), hold);
  }, []);

  useEffect(() => {
    play(valueRef.current);
    return () => {
      window.clearTimeout(timerRef.current);
      window.clearTimeout(replayRef.current);
    };
  }, [play]);

  const focusOption = (next: PageTurn) => {
    const button = document.querySelector<HTMLButtonElement>(
      `[data-page-animation="${next}"]`,
    );
    button?.focus();
  };

  return (
    <div className="flex flex-col gap-3">
      <div
        role="radiogroup"
                aria-label={language === "en" ? "Page turn animation" : "Animación al pasar página"}
        className="grid grid-cols-2 gap-2 lg:grid-cols-3"
      >
        {PAGE_TURN_OPTIONS.map((option, index) => {
          const selected = value === option.value;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={selected}
              data-page-animation={option.value}
              tabIndex={selected ? 0 : -1}
              onClick={() => {
                onChange(option.value);
                play(option.value);
              }}
              // Sin stop en mouseleave: el touch real emite mouseleave tras
              // el click y mataría el preview en el mismo tick.
              onMouseEnter={() => play(option.value)}
              onKeyDown={(event) => {
                const forward =
                  event.key === "ArrowRight" || event.key === "ArrowDown";
                const backward =
                  event.key === "ArrowLeft" || event.key === "ArrowUp";
                if (!forward && !backward) return;
                event.preventDefault();
                const delta = forward ? 1 : -1;
                const next =
                  PAGE_TURN_OPTIONS[
                    (index + delta + PAGE_TURN_OPTIONS.length) %
                      PAGE_TURN_OPTIONS.length
                  ];
                onChange(next.value);
                play(next.value);
                focusOption(next.value);
              }}
              className={cn(
                "flex touch-manipulation flex-col gap-2 rounded-panel border p-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                selected
                  ? "border-accent bg-accent-soft"
                  : "border-border-strong bg-surface hover:border-accent/60",
              )}
            >
              <PagePreview kind={option.value} playing={playing === option.value} tick={playTick} language={language} />
              <span className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-ink">{language === "en" ? ({ instant: "Instant", slide: "Slide", fade: "Fade", cover: "Cover", flip: "Flip", book: "Real book" } as Record<string, string>)[option.value] : option.label}</span>
                {selected && (
                  <span className="font-mono text-[10px] uppercase tracking-wide text-accent">
                    {language === "en" ? "Active" : "Activa"}
                  </span>
                )}
              </span>
              <span className="text-[11px] leading-snug text-ink-muted">
                {language === "en" ? ({ instant: "Immediate change, no movement.", slide: "The page slides sideways.", fade: "The page fades out and the next appears.", cover: "The new page covers the previous one.", flip: "The sheet turns with perspective and volume.", book: "The page curls and casts a shadow, like paper." } as Record<string, string>)[option.value] : option.description}
              </span>
            </button>
          );
        })}
      </div>
      {!reduceMotion && (
        <Button
          variant="outline"
          size="sm"
          className="touch-manipulation self-start"
          onClick={() => play(value)}
        >
          <RotateCcw aria-hidden className="h-4 w-4" />
          {language === "en" ? "Replay" : "Ver de nuevo"}
        </Button>
      )}
      {reduceMotion && (
        <p role="status" className="text-xs leading-relaxed text-ink-muted">
          {language === "en" ? "Reduced motion is enabled: pages will change instantly. Your selection is saved for when you turn it off." : "El sistema pide movimiento reducido: las páginas cambiarán de forma instantánea. Tu elección se conserva para cuando lo desactives."}
        </p>
      )}
    </div>
  );
}
