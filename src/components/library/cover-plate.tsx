/**
 * Portada grabada: cuando el EPUB no trae portada, Minerva estampa una
 * cubierta clásica en oro sobre lapislázuli, como el medallón de la marca.
 * El filete y la ornamenta varían de forma determinista por libro.
 */
import { cn } from "../../lib/utils";
import type { BookWithProgress } from "../../types";

function Fleuron({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 48 8"
      aria-hidden
      className={cn("h-2 w-12", className)}
      fill="none"
    >
      <path d="M24 0l3.2 4L24 8l-3.2-4z" fill="currentColor" />
      <path d="M0 4h17M31 4h48" stroke="currentColor" strokeWidth="1" />
    </svg>
  );
}

export interface CoverPlateProps {
  book: BookWithProgress;
  size?: "sm" | "lg";
  className?: string;
}

export function CoverPlate({ book, size = "sm", className }: CoverPlateProps) {
  const hash = [...book.id].reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  const variant = hash % 3;
  const lg = size === "lg";

  return (
    <div
      aria-hidden
      className={cn(
        "plate-stipple relative flex aspect-[2/3] flex-col items-center justify-between overflow-hidden bg-plate text-plate-foil",
        "shadow-[inset_0_1px_0_rgba(255,255,255,0.08),inset_8px_0_16px_-8px_rgba(0,0,0,0.55)]",
        className,
      )}
    >
      <div className="pointer-events-none absolute inset-2 border border-plate-foil/70" />
      <div
        className={cn(
          "pointer-events-none absolute inset-3 border border-plate-foil/35",
          variant === 1 && "inset-x-4",
          variant === 2 && "inset-y-4",
        )}
      />
      <div className="pointer-events-none absolute inset-y-0 left-0 w-1.5 bg-plate-ink/70" />

      <div className="relative flex w-full flex-1 flex-col items-center justify-center gap-3 px-5 py-6">
        <Fleuron className={cn(!lg && "h-1.5 w-8")} />
        <p
          className={cn(
            "font-display line-clamp-4 text-center font-bold uppercase leading-snug tracking-[0.08em]",
            lg ? "text-lg md:text-xl" : "text-[13px]",
          )}
        >
          {book.title}
        </p>
        <p
          className={cn(
            "line-clamp-1 text-center uppercase tracking-[0.22em] text-plate-foil/80",
            lg ? "text-[11px]" : "text-[9px]",
          )}
        >
          {book.author ?? "Autor desconocido"}
        </p>
      </div>

      <div className="relative flex w-full flex-col items-center gap-1.5 pb-5">
        <div className="h-px w-2/3 bg-plate-foil/50" />
        <svg viewBox="0 0 8 8" aria-hidden className="h-1.5 w-1.5">
          <path d="M4 0l4 4-4 4-4-4z" fill="currentColor" />
        </svg>
      </div>
    </div>
  );
}
