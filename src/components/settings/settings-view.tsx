/**
 * Ajustes globales de Minerva. La lectura se configura aquí; la tipografía
 * fina sigue viviendo dentro del libro (botón Aa). Los accesos de tema y
 * sincronización reutilizan los modales existentes de la app.
 */
import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Palette, RefreshCw, Settings2 } from "lucide-react";

import { Button } from "../ui/button";
import type { Theme } from "../../hooks/useTheme";
import {
  DEFAULT_READER_SETTINGS,
  loadReaderSettings,
  saveReaderSettings,
  type ReaderSettings,
} from "../../lib/reader-settings";
import { PageAnimationPicker } from "./page-animation-picker";

const THEME_LABELS: Record<Theme, string> = {
  light: "Claro",
  sepia: "Sepia",
  dark: "Oscuro",
  oled: "OLED",
};

export interface SettingsViewProps {
  theme: Theme;
  auto: boolean;
  onOpenLibrary: () => void;
  onOpenThemeMenu: () => void;
  onOpenSync: () => void;
}

export function SettingsView({
  theme,
  auto,
  onOpenLibrary,
  onOpenThemeMenu,
  onOpenSync,
}: SettingsViewProps) {
  const [settings, setSettings] = useState<ReaderSettings | null>(null);

  useEffect(() => {
    let cancelled = false;
    void loadReaderSettings().then((stored) => {
      if (!cancelled) setSettings(stored);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const updateSettings = useCallback((patch: Partial<ReaderSettings>) => {
    setSettings((current) => {
      const next = { ...(current ?? DEFAULT_READER_SETTINGS), ...patch };
      void saveReaderSettings(next);
      return next;
    });
  }, []);

  const themeLabel = auto ? `Automático · ${THEME_LABELS[theme]}` : THEME_LABELS[theme];

  return (
    <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto px-4 pb-24 pt-5 md:px-8 md:pb-8 md:pt-8">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
        <header className="flex flex-col gap-3">
          <Button
            variant="ghost"
            size="sm"
            onClick={onOpenLibrary}
            className="self-start"
          >
            <ArrowLeft aria-hidden className="h-4 w-4" />
            Biblioteca
          </Button>
          <div className="flex items-center gap-2">
            <Settings2 aria-hidden className="h-5 w-5 text-accent" />
            <div>
              <h1 className="font-display text-xl font-bold uppercase tracking-[0.08em]">
                Ajustes
              </h1>
              <p className="text-sm leading-relaxed text-ink-muted">
                Preferencias globales de lectura, tema y sincronización.
              </p>
            </div>
          </div>
        </header>

        <section
          aria-labelledby="settings-lectura"
          className="rounded-panel border border-border-strong bg-surface p-4 md:p-5"
        >
          <div className="mb-4 flex flex-col gap-1">
            <h2
              id="settings-lectura"
              className="font-display text-sm font-bold uppercase tracking-[0.08em]"
            >
              Lectura
            </h2>
            <p className="text-xs leading-relaxed text-ink-muted">
              Animación al pasar página. La tipografía, los márgenes y el
              interlineado se ajustan dentro del libro con el botón Aa.
            </p>
            {settings?.mode === "scroll" && (
              <p className="mt-1 text-xs leading-relaxed text-accent">
                Estás en modo Continuo: las animaciones de paso de página aplican
                en modo Paginado (cámbialo dentro del libro con el botón Aa).
              </p>
            )}
          </div>
          {settings ? (
            <PageAnimationPicker
              value={settings.pageTurn}
              onChange={(pageTurn) => updateSettings({ pageTurn })}
            />
          ) : (
            <p role="status" className="text-sm text-ink-muted">
              Cargando ajustes…
            </p>
          )}
        </section>

        <section
          aria-labelledby="settings-temas"
          className="flex flex-col gap-4 rounded-panel border border-border-strong bg-surface p-4 md:flex-row md:items-center md:justify-between md:p-5"
        >
          <div className="flex items-start gap-3">
            <Palette aria-hidden className="mt-0.5 h-5 w-5 text-accent" />
            <div>
              <h2
                id="settings-temas"
                className="font-display text-sm font-bold uppercase tracking-[0.08em]"
              >
                Tema
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                Claro, sepia, oscuro, OLED o automático. Actual:{" "}
                <span className="text-ink">{themeLabel}</span>.
              </p>
            </div>
          </div>
          <Button variant="outline" onClick={onOpenThemeMenu}>
            Abrir selector de tema
          </Button>
        </section>

        <section
          aria-labelledby="settings-sync"
          className="flex flex-col gap-4 rounded-panel border border-border-strong bg-surface p-4 md:flex-row md:items-center md:justify-between md:p-5"
        >
          <div className="flex items-start gap-3">
            <RefreshCw aria-hidden className="mt-0.5 h-5 w-5 text-accent" />
            <div>
              <h2
                id="settings-sync"
                className="font-display text-sm font-bold uppercase tracking-[0.08em]"
              >
                Sincronización
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                Vincula tus dispositivos con cifrado de extremo a extremo. La
                sincronización permanece desactivada hasta que la actives.
              </p>
            </div>
          </div>
          <Button variant="outline" onClick={onOpenSync}>
            Abrir Sincronización
          </Button>
        </section>
      </div>
    </div>
  );
}