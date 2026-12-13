/**
 * Hook de tema de la aplicación y del lector.
 *
 * Los temas se aplican como atributo `data-theme` sobre el elemento raíz,
 * de forma que las variables CSS de `src/index.css` cambian sin recargar.
 * Cuatro presets de marca (claro, sepia, oscuro y OLED) más el modo
 * automático, que resuelve en vivo al claro/oscuro que pida el sistema.
 */
import { useCallback, useEffect, useRef, useState } from "react";

export const THEMES = ["light", "sepia", "dark", "oled"] as const;

export type Theme = (typeof THEMES)[number];

const STORAGE_KEY = "minerva.theme";
const AUTO_KEY = "minerva.theme-auto";

function isDarkTheme(theme: Theme | undefined): boolean {
  return theme === "dark" || theme === "oled";
}

/** Convierte `rgb(r, g, b)` (getComputedStyle) al hex que espera Android. */
function backgroundColorHex(): string {
  const match = getComputedStyle(document.body).backgroundColor.match(/\d+/g);
  if (!match || match.length < 3) return "#FAF8F4";
  return (
    "#" +
    match
      .slice(0, 3)
      .map((part) => Number(part).toString(16).padStart(2, "0"))
      .join("")
  );
}

/**
 * Android pinta las franjas de las barras del sistema con el color del
 * canvas: así no aparecen líneas blancas en temas oscuros (ni al contrario).
 */
function syncNativeBars(theme: Theme | undefined): void {
  const value = backgroundColorHex();
  const dark = isDarkTheme(theme);
  window.MinervaNative?.setTheme?.(value, dark);
}

function isTheme(value: unknown): value is Theme {
  return typeof value === "string" && (THEMES as readonly string[]).includes(value);
}

function readStoredTheme(): Theme {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (isTheme(stored)) return stored;
  } catch {
    // localStorage puede estar bloqueado; se usa el tema por defecto.
  }
  return "light";
}

function readStoredAuto(): boolean {
  try {
    return localStorage.getItem(AUTO_KEY) === "1";
  } catch {
    return false;
  }
}

/** Tema claro/oscuro que pide el sistema (Android, navegador o escritorio). */
function systemTheme(): Theme {
  if (typeof window === "undefined" || !window.matchMedia) return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export interface UseThemeResult {
  /** Tema concreto aplicado (claro/sepia/oscuro/OLED). */
  theme: Theme;
  /** Si el tema sigue automáticamente al sistema. */
  auto: boolean;
  setTheme: (theme: Theme) => void;
  setAuto: (auto: boolean) => void;
}

export function useTheme(): UseThemeResult {
  const [auto, setAutoState] = useState<boolean>(readStoredAuto);
  const [theme, setThemeState] = useState<Theme>(() =>
    readStoredAuto() ? systemTheme() : readStoredTheme(),
  );
  const themeRef = useRef(theme);
  themeRef.current = theme;

  // Mientras el modo automático está activo, sigue en vivo al sistema.
  useEffect(() => {
    if (!auto || typeof window === "undefined" || !window.matchMedia) return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => setThemeState(media.matches ? "dark" : "light");
    apply();
    media.addEventListener?.("change", apply);
    return () => media.removeEventListener?.("change", apply);
  }, [auto]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    const frame = requestAnimationFrame(() => syncNativeBars(theme));
    return () => cancelAnimationFrame(frame);
  }, [theme]);

  const setTheme = useCallback((next: Theme) => {
    setAutoState(false);
    setThemeState(next);
    try {
      localStorage.setItem(AUTO_KEY, "0");
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Sin persistencia disponible: el tema solo vive en esta sesión.
    }
  }, []);

  const setAuto = useCallback((enabled: boolean) => {
    setAutoState(enabled);
    try {
      localStorage.setItem(AUTO_KEY, enabled ? "1" : "0");
      // Al desactivar, fija el tema resuelto actual como elección explícita.
      if (!enabled) localStorage.setItem(STORAGE_KEY, themeRef.current);
    } catch {
      // Ignorado de forma intencionada.
    }
    if (enabled) setThemeState(systemTheme());
  }, []);

  return { theme, auto, setTheme, setAuto };
}