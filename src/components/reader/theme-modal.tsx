/**
 * Modal de tema: los cuatro presets de marca (claro, sepia, oscuro, OLED)
 * y el modo automático que sigue al sistema. Cada tarjeta usa los colores
 * reales del preset.
 */
import { useEffect, type CSSProperties } from "react";
import { X } from "lucide-react";

import { Button } from "../ui/button";
import { THEMES, type Theme } from "../../hooks/useTheme";
import { cn } from "../../lib/utils";
import { useLanguage } from "../../lib/language";

const PREVIEW: Record<Theme, { bg: string; fg: string; accent: string }> = {
  light: { bg: "#faf8f4", fg: "#26211b", accent: "#82540f" },
  sepia: { bg: "#f3ecdd", fg: "#33291d", accent: "#7c4f0d" },
  dark: { bg: "#151412", fg: "#e8e3d8", accent: "#d6a84e" },
  oled: { bg: "#000000", fg: "#ffffff", accent: "#f2c45c" },
};

const LABELS: Record<Theme, string> = {
  light: "Modo claro",
  sepia: "Modo sepia",
  dark: "Modo oscuro",
  oled: "Modo OLED",
};

export interface ThemeModalProps {
  theme: Theme;
  auto: boolean;
  onSelect: (theme: Theme) => void;
  onAutoChange: (auto: boolean) => void;
  onClose: () => void;
}

export function ThemeModal({ theme, auto, onSelect, onAutoChange, onClose }: ThemeModalProps) {
  const { t } = useLanguage();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("Tema de lectura")}
        onClick={(event) => event.stopPropagation()}
        className="assemble flex max-h-[86vh] w-full max-w-md flex-col overflow-hidden rounded-panel border border-border-strong bg-surface shadow-[0_24px_64px_-24px_var(--minerva-shadow)]"
        style={{ "--assemble-from": "translateY(16px)" } as CSSProperties}
      >
        <div className="flex items-center justify-between gap-3 border-b border-border-subtle p-4">
          <h2 className="font-display text-sm font-bold uppercase tracking-[0.1em] text-ink-muted">
            {t("Tema de lectura")}
          </h2>
          <Button
            variant="ghost"
            size="icon"
            onClick={onClose}
                aria-label={t("Cerrar tema")}
                title={t("Cerrar (Esc)")}
            autoFocus
          >
            <X aria-hidden className="h-4 w-4" />
          </Button>
        </div>
        <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto p-4">
          <div role="group" aria-label={t("Tema")} className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <button
              type="button"
              aria-pressed={auto}
              title={t("Sigue el tema claro/oscuro del sistema")}
              onClick={() => onAutoChange(!auto)}
              className={cn(
                "flex flex-col gap-1.5 rounded-panel border p-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                auto
                  ? "border-accent bg-accent-soft"
                  : "border-border-strong hover:bg-surface-raised",
              )}
            >
              <span
                aria-hidden
                className="flex h-10 overflow-hidden rounded-control border border-border-subtle"
              >
                <span className="flex w-1/2 items-center justify-center bg-[#faf8f4] font-display text-xs font-bold text-[#82540f]">
                  Aa
                </span>
                <span className="flex w-1/2 items-center justify-center bg-[#000000] font-display text-xs font-bold text-[#f2c45c]">
                  Aa
                </span>
              </span>
              <span className="text-[11px] font-medium text-ink">{t("Modo automático")}</span>
            </button>
            {THEMES.map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={!auto && theme === option}
                onClick={() => onSelect(option)}
                className={cn(
                  "flex flex-col gap-1.5 rounded-panel border p-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                  !auto && theme === option
                    ? "border-accent bg-accent-soft"
                    : "border-border-strong hover:bg-surface-raised",
                )}
              >
                <span
                  aria-hidden
                  className="flex h-10 items-center justify-center rounded-control border border-border-subtle"
                  style={{ background: PREVIEW[option].bg }}
                >
                  <span
                    className="font-display text-xs font-bold"
                    style={{ color: PREVIEW[option].accent }}
                  >
                    Aa
                  </span>
                </span>
                <span className="text-[11px] font-medium text-ink">{t(LABELS[option])}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
