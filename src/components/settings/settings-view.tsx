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
import { useLanguage, type LanguagePreference } from "../../lib/language";

const THEME_LABELS: Record<Theme, [string, string]> = {
  light: ["Light", "Claro"],
  sepia: ["Sepia", "Sepia"],
  dark: ["Dark", "Oscuro"],
  oled: ["OLED", "OLED"],
};

export interface SettingsViewProps {
  theme: Theme;
  auto: boolean;
  onOpenLibrary: () => void;
  onOpenThemeMenu: () => void;
  onOpenSync: () => void;
  languagePreference: LanguagePreference;
  onLanguageChange: (value: LanguagePreference) => void;
}

export function SettingsView({
  theme,
  auto,
  onOpenLibrary,
  onOpenThemeMenu,
  onOpenSync,
  languagePreference,
  onLanguageChange,
}: SettingsViewProps) {
  const { t, language } = useLanguage();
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

  const themeName = THEME_LABELS[theme][language === "en" ? 0 : 1];
  const themeLabel = auto ? `${language === "en" ? "Automatic" : "Automático"} · ${themeName}` : themeName;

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
            {t("Biblioteca")}
          </Button>
          <div className="flex items-center gap-2">
            <Settings2 aria-hidden className="h-5 w-5 text-accent" />
            <div>
              <h1 className="font-display text-xl font-bold uppercase tracking-[0.08em]">
                {t("Ajustes")}
              </h1>
              <p className="text-sm leading-relaxed text-ink-muted">
                {t("Preferencias globales de lectura, tema y sincronización.")}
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
              {t("Lectura")}
            </h2>
            <p className="text-xs leading-relaxed text-ink-muted">
              {language === "en" ? "Page turn animation. Typography, margins, and line spacing are adjusted inside the book with the Aa button." : <>Animación al pasar página. La tipografía, los márgenes y el
              interlineado se ajustan dentro del libro con el botón Aa.
              </>}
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
              {language === "en" ? "Loading settings…" : "Cargando ajustes…"}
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
                {t("Tema")}
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                {language === "en" ? "Light, sepia, dark, OLED, or automatic. Current: " : "Claro, sepia, oscuro, OLED o automático. Actual: "}
                <span className="text-ink">{themeLabel}</span>.
              </p>
            </div>
          </div>
          <Button variant="outline" onClick={onOpenThemeMenu}>
            {language === "en" ? "Open theme selector" : "Abrir selector de tema"}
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
                {t("Sincronización")}
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                {language === "en" ? "Link your devices with end-to-end encryption. Sync stays off until you enable it." :
                <>Vincula tus dispositivos con cifrado de extremo a extremo. La
                sincronización permanece desactivada hasta que la actives.
                </>
                }
              </p>
            </div>
          </div>
          <Button variant="outline" onClick={onOpenSync}>
            {language === "en" ? "Open sync" : "Abrir Sincronización"}
          </Button>
        </section>

        <section aria-labelledby="settings-language" className="flex flex-col gap-4 rounded-panel border border-border-strong bg-surface p-4 md:flex-row md:items-center md:justify-between md:p-5">
          <div>
            <h2 id="settings-language" className="font-display text-sm font-bold uppercase tracking-[0.08em]">{language === "en" ? "Language" : "Idioma"}</h2>
            <p className="mt-1 text-xs leading-relaxed text-ink-muted">{language === "en" ? "Automatic follows your device language. Languages other than English or Spanish use English." : "Automático sigue el idioma de tu dispositivo. Si no es inglés ni español, se usará inglés."}</p>
          </div>
          <select aria-label={language === "en" ? "Interface language" : "Idioma de la interfaz"} value={languagePreference} onChange={(event) => onLanguageChange(event.target.value as LanguagePreference)} className="h-10 rounded-control border border-border-strong bg-surface px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-accent">
            <option value="auto">{language === "en" ? "Automatic" : "Automático"}</option>
            <option value="en">English</option>
            <option value="es">Español</option>
          </select>
        </section>
      </div>
    </div>
  );
}
