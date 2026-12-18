/**
 * Barra de progreso del libro, navegable: pista con una muesca por capítulo,
 * relleno de bronce y tirador. Arrastrar (o usar flechas) previsualiza el
 * punto de destino; el salto se confirma al soltar, no en cada píxel, para no
 * recomponer el libro mientras se desliza.
 */
import { useId, useState } from "react";

import { formatPercent } from "../../lib/format";
import { useLanguage } from "../../lib/language";

const STEPS = 1000;

export interface ScrubberChapter {
  fraction: number;
  title: string;
}

export interface ProgressScrubberProps {
  fraction: number;
  chapters: ScrubberChapter[];
  onSeek: (fraction: number) => void;
  disabled?: boolean;
}

export function ProgressScrubber({
  fraction,
  chapters,
  onSeek,
  disabled,
}: ProgressScrubberProps) {
  const { t } = useLanguage();
  const [drag, setDrag] = useState<number | null>(null);
  const tipId = useId();
  // Antes del primer relocate la fracción puede no ser finita: nunca debe
  // llegar NaN al `value` del control (React lo reporta y rompe el control).
  const raw = drag ?? (Number.isFinite(fraction) ? fraction : 0);
  const shown = Math.min(1, Math.max(0, raw));
  const percent = shown * 100;

  const previewChapter = [...chapters].reverse().find((c) => c.fraction <= shown + 0.0005);

  const commit = () => {
    if (drag === null) return;
    onSeek(drag);
    setDrag(null);
  };

  return (
    <div className="scrubber group relative flex h-8 min-w-0 flex-1 items-center">
      <div className="pointer-events-none absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-border-strong/70">
        <div
          className="h-full rounded-full bg-accent"
          style={{ width: `${percent}%`, transition: drag === null ? "width 400ms ease-out" : "none" }}
        />
        {chapters.map((chapter) => (
          <span
            key={chapter.fraction}
            aria-hidden
            className="absolute top-1/2 h-2 w-px -translate-y-1/2 bg-ink-muted/45"
            style={{ left: `${chapter.fraction * 100}%` }}
          />
        ))}
      </div>

      <span
        aria-hidden
        className="pointer-events-none absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-accent bg-surface shadow-[0_1px_3px_var(--minerva-shadow)] transition-transform group-hover:scale-125 group-focus-within:scale-125"
        style={{ left: `${percent}%` }}
      />

      <input
        type="range"
        min={0}
        max={STEPS}
        step={1}
        value={Math.round(shown * STEPS)}
        disabled={disabled}
        aria-label={t("Posición en el libro")}
        aria-valuetext={`${formatPercent(percent)}${previewChapter ? ` · ${previewChapter.title}` : ""}`}
        aria-describedby={drag !== null ? tipId : undefined}
        onChange={(event) => setDrag(Number(event.target.value) / STEPS)}
        onPointerUp={commit}
        onPointerCancel={() => setDrag(null)}
        onKeyUp={(event) => {
          if (event.key.startsWith("Arrow") || ["Home", "End", "PageUp", "PageDown"].includes(event.key)) commit();
        }}
        onBlur={commit}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-default"
      />

      {drag !== null && (
        <div
          id={tipId}
          role="status"
          className="pointer-events-none absolute bottom-full z-10 mb-1 max-w-56 -translate-x-1/2 rounded-panel border border-border-subtle bg-surface px-2.5 py-1.5 text-center shadow-[0_8px_24px_-12px_var(--minerva-shadow)]"
          style={{ left: `clamp(7rem, ${percent}%, calc(100% - 7rem))` }}
        >
          <p className="font-mono text-[11px] tabular-nums text-accent">{formatPercent(percent)}</p>
          {previewChapter && (
            <p className="truncate text-[11px] text-ink-muted">{previewChapter.title}</p>
          )}
        </div>
      )}
    </div>
  );
}
