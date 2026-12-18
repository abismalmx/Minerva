/**
 * Preferencias de lectura (fuente, tamaño, interlineado, márgenes, modo,
 * paso de página, tipografía fina y ayudas de lectura). En Tauri persisten
 * en `app_settings`; en la web, en localStorage. Los valores se sanean al
 * leer: nunca llegan a la vista tamaños absurdos ni modos desconocidos.
 */
import { getAppSetting, setAppSetting } from "./db";
import { isTauri } from "./platform";

export type ReaderFont = "serif" | "garamond" | "sans" | "hyperlegible" | "original";
export type ReaderMode = "paginated" | "scroll";
export type PageTurn = "instant" | "slide" | "fade" | "cover" | "flip" | "book";
export type FocusAid = "none" | "ruler" | "paragraph";

export interface ReaderSettings {
  font: ReaderFont;
  fontSize: number;
  fontScope: "body" | "all";
  textWidth: "narrow" | "current" | "wide";
  columns: "auto" | "single";
  chapterRemaining: boolean;
  lineHeight: number;
  margin: number;
  mode: ReaderMode;
  pageTurn: PageTurn;
  justify: boolean;
  hyphens: boolean;
  /** Espacio entre párrafos (em). Con > 0 la sangría de primera línea pasa a 0. */
  paragraphSpacing: number;
  letterSpacing: number;
  tapZones: boolean;
  footerPages: boolean;
  focusAid: FocusAid;
  autoScrollSpeed: number;
  /** Ancho lateral (px) del panel de notas/cuaderno en escritorio. */
  notebookPanelWidth: number;
  /** Alto máximo visible de la cita encima de una nota (px). */
  notebookQuoteHeight: number;
}

export const DEFAULT_READER_SETTINGS: ReaderSettings = {
  font: "serif",
  fontSize: 19,
  fontScope: "all",
  textWidth: "current",
  columns: "auto",
  chapterRemaining: false,
  lineHeight: 1.7,
  margin: 48,
  mode: "paginated",
  pageTurn: "slide",
  justify: true,
  hyphens: true,
  paragraphSpacing: 0,
  letterSpacing: 0,
  tapZones: true,
  footerPages: true,
  focusAid: "none",
  autoScrollSpeed: 60,
  notebookPanelWidth: 460,
  notebookQuoteHeight: 120,
};

export interface PageTurnOption {
  value: PageTurn;
  label: string;
  description: string;
}

/** Catálogo compartido por Ajustes y el controlador del lector. */
export const PAGE_TURN_OPTIONS: readonly PageTurnOption[] = [
  {
    value: "instant",
    label: "Instantáneo",
    description: "Cambio inmediato, sin movimiento.",
  },
  {
    value: "slide",
    label: "Deslizar",
    description: "La página se desplaza lateralmente.",
  },
  {
    value: "fade",
    label: "Fundido",
    description: "La página se desvanece y aparece la siguiente.",
  },
  {
    value: "cover",
    label: "Cubrir",
    description: "La página nueva tapa la anterior.",
  },
  {
    value: "flip",
    label: "Voltear",
    description: "La hoja gira con perspectiva y volumen.",
  },
  {
    value: "book",
    label: "Libro real",
    description: "La hoja se curva y proyecta sombra, como papel.",
  },
];

/** Duración única de las transiciones (excepto la transición nativa de Foliate). */
export const PAGE_TURN_DURATION_MS = 280;

export function supportsViewTransitions(): boolean {
  return (
    typeof document !== "undefined" &&
    typeof (document as Document & { startViewTransition?: unknown })
      .startViewTransition === "function"
  );
}

export const READER_LIMITS = {
  fontSize: { min: 14, max: 28 },
  lineHeight: { min: 1.3, max: 2.2 },
  margin: { min: 16, max: 96 },
  paragraphSpacing: { min: 0, max: 2 },
  letterSpacing: { min: 0, max: 0.12 },
  autoScrollSpeed: { min: 20, max: 200 },
  notebookPanelWidth: { min: 320, max: 720 },
  notebookQuoteHeight: { min: 48, max: 240 },
} as const;

const KEY = "reader.settings";

const FONTS: readonly ReaderFont[] = ["serif", "garamond", "sans", "hyperlegible", "original"];
const PAGE_TURNS: readonly PageTurn[] = [
  "instant",
  "slide",
  "fade",
  "cover",
  "flip",
  "book",
];
const FOCUS_AIDS: readonly FocusAid[] = ["none", "ruler", "paragraph"];

function sanitizeFont(value: unknown): ReaderFont {
  return FONTS.includes(value as ReaderFont) ? (value as ReaderFont) : "serif";
}

function sanitizeEnum<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

function sanitizeBool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  const num = typeof value === "number" && Number.isFinite(value) ? value : fallback;
  return Math.min(max, Math.max(min, num));
}

function sanitize(raw: unknown): ReaderSettings {
  if (!raw || typeof raw !== "object") return DEFAULT_READER_SETTINGS;
  const obj = raw as Record<string, unknown>;
  return {
    font: sanitizeFont(obj.font),
    fontScope: sanitizeEnum(obj.fontScope, ["body", "all"], "all"),
    textWidth: sanitizeEnum(obj.textWidth, ["narrow", "current", "wide"], "current"),
    columns: sanitizeEnum(obj.columns, ["auto", "single"], "auto"),
    chapterRemaining: sanitizeBool(obj.chapterRemaining, false),
    fontSize: clamp(obj.fontSize, READER_LIMITS.fontSize.min, READER_LIMITS.fontSize.max, DEFAULT_READER_SETTINGS.fontSize),
    lineHeight: clamp(obj.lineHeight, READER_LIMITS.lineHeight.min, READER_LIMITS.lineHeight.max, DEFAULT_READER_SETTINGS.lineHeight),
    margin: clamp(obj.margin, READER_LIMITS.margin.min, READER_LIMITS.margin.max, DEFAULT_READER_SETTINGS.margin),
    mode: obj.mode === "scroll" ? "scroll" : "paginated",
    pageTurn: sanitizeEnum(obj.pageTurn, PAGE_TURNS, DEFAULT_READER_SETTINGS.pageTurn),
    justify: sanitizeBool(obj.justify, DEFAULT_READER_SETTINGS.justify),
    hyphens: sanitizeBool(obj.hyphens, DEFAULT_READER_SETTINGS.hyphens),
    paragraphSpacing: clamp(obj.paragraphSpacing, READER_LIMITS.paragraphSpacing.min, READER_LIMITS.paragraphSpacing.max, DEFAULT_READER_SETTINGS.paragraphSpacing),
    letterSpacing: clamp(obj.letterSpacing, READER_LIMITS.letterSpacing.min, READER_LIMITS.letterSpacing.max, DEFAULT_READER_SETTINGS.letterSpacing),
    tapZones: sanitizeBool(obj.tapZones, DEFAULT_READER_SETTINGS.tapZones),
    footerPages: sanitizeBool(obj.footerPages, DEFAULT_READER_SETTINGS.footerPages),
    focusAid: sanitizeEnum(obj.focusAid, FOCUS_AIDS, DEFAULT_READER_SETTINGS.focusAid),
    autoScrollSpeed: clamp(obj.autoScrollSpeed, READER_LIMITS.autoScrollSpeed.min, READER_LIMITS.autoScrollSpeed.max, DEFAULT_READER_SETTINGS.autoScrollSpeed),
    notebookPanelWidth: clamp(obj.notebookPanelWidth, READER_LIMITS.notebookPanelWidth.min, READER_LIMITS.notebookPanelWidth.max, DEFAULT_READER_SETTINGS.notebookPanelWidth),
    notebookQuoteHeight: clamp(obj.notebookQuoteHeight, READER_LIMITS.notebookQuoteHeight.min, READER_LIMITS.notebookQuoteHeight.max, DEFAULT_READER_SETTINGS.notebookQuoteHeight),
  };
}

function parseStored(raw: string | null): ReaderSettings {
  if (!raw) return DEFAULT_READER_SETTINGS;
  try {
    return sanitize(JSON.parse(raw));
  } catch {
    return DEFAULT_READER_SETTINGS;
  }
}

export const READER_TEXT_WIDTH = { narrow: 600, current: 760, wide: 900 } as const;

const BOOK_SETTING_KEYS = ["font", "fontScope", "fontSize", "lineHeight", "margin", "textWidth", "columns", "mode", "justify", "hyphens", "paragraphSpacing", "letterSpacing"] as const;
type BookSettings = Partial<Pick<ReaderSettings, typeof BOOK_SETTING_KEYS[number]>>;

export function getBookReaderSettings(patch: Partial<ReaderSettings>): BookSettings {
  return Object.fromEntries(BOOK_SETTING_KEYS.filter((key) => key in patch).map((key) => [key, patch[key]]));
}

export async function loadBookReaderSettings(bookId: string): Promise<BookSettings> {
  const key = `${KEY}.book.${bookId}`;
  try {
    const raw = isTauri ? await getAppSetting(key) : localStorage.getItem(key);
    const parsed = JSON.parse(raw ?? "{}");
    if (!parsed || typeof parsed !== "object") return {};
    const clean = sanitize(parsed);
    return getBookReaderSettings(Object.fromEntries(Object.keys(parsed).filter((field) => Object.hasOwn(clean, field)).map((field) => [field, clean[field as keyof ReaderSettings]])));
  } catch {
    return {};
  }
}

export async function saveBookReaderSettings(bookId: string, settings: BookSettings): Promise<void> {
  const key = `${KEY}.book.${bookId}`;
  const raw = JSON.stringify(settings);
  if (isTauri) await setAppSetting(key, raw);
  else localStorage.setItem(key, raw);
}

export async function loadReaderSettings(): Promise<ReaderSettings> {
  if (isTauri) {
    try {
      return parseStored(await getAppSetting(KEY));
    } catch {
      return DEFAULT_READER_SETTINGS;
    }
  }
  try {
    return parseStored(localStorage.getItem(KEY));
  } catch {
    return DEFAULT_READER_SETTINGS;
  }
}

export async function saveReaderSettings(settings: ReaderSettings): Promise<void> {
  const raw = JSON.stringify(settings);
  if (isTauri) {
    await setAppSetting(KEY, raw);
    return;
  }
  try {
    localStorage.setItem(KEY, raw);
  } catch {
    // Sin persistencia disponible: los ajustes solo viven en esta sesión.
  }
}
