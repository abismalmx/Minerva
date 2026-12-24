/**
 * Lector de la ruta #/libro/:id. Orquesta el motor Foliate (carga, progreso
 * CFI, temas, tipografía, modos), la selección de texto con su barra de
 * acciones, los resaltados persistentes, el teclado y los paneles laterales
 * (índice, búsqueda, cuaderno). El inspector de entidades llega en fase 4.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { CSSProperties, ReactNode } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  ArrowLeft,
  Bookmark as BookmarkIcon,
  BookmarkCheck,
  ChevronLeft,
  ChevronRight,
  Copy,
  Ellipsis,
  Focus,
  Info,
  List,
  Maximize2,
  Minimize2,
  Moon,
  NotebookPen,
  Search,
  Sun,
  Tags,
  Trash2,
  TriangleAlert,
  Type,
  Users,
  Undo2,
  X,
} from "lucide-react";
import { Overlayer } from "foliate-js/overlayer.js";
import { FootnoteHandler } from "foliate-js/footnotes.js";
import type { FoliateTocItem, RelocateDetail, View } from "foliate-js/view.js";

import { AboutPopover } from "./about-popover";
import { BookmarksPanel } from "./bookmarks-panel";
import { FootnoteWindow, type FootnoteInfo } from "./footnote-window";
import { ImageWindow } from "./image-window";
import { ThemeModal } from "./theme-modal";
import { FoliateView, type FoliateHandlers } from "./foliate-view";
import { SearchPanel } from "./search-panel";
import { getStoredCustomColors, SelectionToolbar, type SelectionInfo } from "./selection-toolbar";
import { TocPanel } from "./toc-panel";
import { TypographyPopover } from "./typography-popover";
import {
  NotebookPanel,
  type Chapter,
  type NoteDraft,
  type NotebookTab,
} from "../notebook/notebook-panel";
import { InspectorPanel } from "../inspector/inspector-panel";
import { ArticleWindow, type ArticleRequest } from "../inspector/article-window";
import type { LookupRequest } from "../inspector/lookup-result";
import { collectEntityMarks } from "../inspector/entity-marks";
import { Button } from "../ui/button";
import { Popover } from "../ui/popover";
import { ProgressScrubber } from "./progress-scrubber";
import { useReaderBook } from "../../hooks/useReaderBook";
import { useReducedMotion } from "../../hooks/useReducedMotion";
import {
  applyDragPreview,
  resetDragPreview,
  usePageTurn,
  usesPageSnapshots,
  type PageTurnZone,
} from "../../hooks/usePageTurn";
import { useReadingTimer } from "../../hooks/useReadingTimer";
import { useEntities } from "../../hooks/useEntities";
import { useHighlights } from "../../hooks/useHighlights";
import { useNotes } from "../../hooks/useNotes";
import { isTauri } from "../../hooks/useLibrary";
import type { Theme } from "../../hooks/useTheme";
import * as repo from "../../lib/sync/repo";
import { syncBus } from "../../lib/sync/bootstrap";
import { matchSectionRanges } from "../../lib/book-search";
import { useLanguage } from "../../lib/language";
import { buildReaderCss, resolveHighlightHex } from "../../lib/foliate";
import { formatPercent } from "../../lib/format";
import { notePreviewText, parseNoteJson } from "../../lib/note-text";
import { collectTagPaths, normalizeTags } from "../../lib/tags";
import { TagChips, TagInput } from "../notebook/tag-input";
import {
  DEFAULT_READER_SETTINGS,
  READER_TEXT_WIDTH,
  getBookReaderSettings,
  loadBookReaderSettings,
  saveBookReaderSettings,
  loadReaderSettings,
  saveReaderSettings,
  type ReaderSettings,
} from "../../lib/reader-settings";
import { avatarSrc, cn } from "../../lib/utils";
import {
  HIGHLIGHT_COLORS,
  type Bookmark,
  type BookWithProgress,
  type Entity,
  type Highlight,
  type HighlightColor,
  type Note,
} from "../../types";

type Panel = "toc" | "search" | "notebook" | "inspector" | "bookmarks" | null;

const SPREAD_BREAKPOINT = 1200;

const PANEL_TITLES: Record<Exclude<Panel, null>, string> = {
  toc: "Índice",
  search: "Buscar",
  notebook: "Cuaderno",
  inspector: "Inspector",
  bookmarks: "Marcadores",
};

const ENTITY_TYPE_LABELS: Record<Entity["entityType"], string> = {
  character: "Personaje",
  concept: "Concepto",
  location: "Lugar",
  term: "Término",
};

const THEME_LABELS: Record<Theme, string> = {
  light: "Claro",
  sepia: "Sepia",
  dark: "Oscuro",
  oled: "OLED",
};

const HIGHLIGHT_COLOR_LABELS: Record<string, string> = {
  yellow: "amarillo",
  green: "verde",
  blue: "azul",
  pink: "rosa",
  purple: "púrpura",
};

interface LiveProgress {
  fraction: number;
  cfi: string;
  chapterIndex: number;
  chapterTitle: string | null;
  tocHref: string | null;
  current: number;
  total: number;
}

interface HighlightPopupState {
  highlight: Highlight;
  x: number;
  y: number;
}

// Ventana para reconocer el doble toque sobre una nota anclada.
const ANNOTATION_DOUBLE_TAP_MS = 450;

// Umbrales de gestos: horizontal dominante, tap corto, bloqueo entre giros.
const SWIPE_MIN_DX = 48;
const SWIPE_MAX_MS = 800;
const SWIPE_HORIZONTAL_RATIO = 1.3;
const TAP_MAX_DISTANCE = 8;
const TAP_MAX_MS = 350;
// Arrastre nacido en el borde: basta un desplazamiento corto (pedido del
// propietario: dedo en el borde derecho + arrastre a la izquierda = siguiente).
const EDGE_DRAG_MIN_DX = 24;
const WHEEL_MIN_DX = 24;
const CLICK_SUPPRESS_MS = 450;

export interface ReaderViewProps {
  book: BookWithProgress;
  onClose: () => void;
  onDelete: (book: BookWithProgress) => Promise<void>;
  theme: Theme;
  auto: boolean;
  onThemeChange: (theme: Theme) => void;
  onAutoChange: (auto: boolean) => void;
}

function HighlightPopup({
  popup,
  hasNote,
  tagSuggestions,
  onColor,
  onNote,
  onTags,
  onDelete,
}: {
  popup: HighlightPopupState;
  hasNote: boolean;
  tagSuggestions: string[];
  onColor: (color: HighlightColor) => void;
  onNote: () => void;
  onTags: (tags: string[]) => void;
  onDelete: () => void;
}) {
  const { t, language } = useLanguage();
  const [copied, setCopied] = useState(false);
  const [tagsOpen, setTagsOpen] = useState(false);
  const currentColor = popup.highlight.color;
  const colors = new Set<HighlightColor>([...HIGHLIGHT_COLORS, ...getStoredCustomColors(), currentColor]);
  return (
    <div
      className="absolute z-20 w-64 max-w-[calc(100vw-24px)] -translate-x-1/2"
      style={{ left: `clamp(136px, ${popup.x}px, calc(100% - 136px))`, top: popup.y + 8 }}
      onClick={(event) => event.stopPropagation()}
    >
      <div
        role="toolbar"
        aria-label={t("Acciones sobre el resaltado")}
        className="assemble flex w-full flex-col gap-1.5 rounded-panel border border-border-subtle bg-surface px-2 py-1.5 shadow-[0_2px_4px_var(--minerva-shadow),0_18px_36px_-18px_var(--minerva-shadow)]"
        style={{ "--assemble-from": "translateY(-6px)" } as CSSProperties}
      >
        <div role="group" aria-label={t("Color del resaltado")} className="flex flex-wrap items-center justify-center gap-1.5">
          {[...colors].map((color) => (
            <button
              key={color}
              type="button"
              onClick={() => onColor(color)}
              aria-label={`${language === "en" ? "Change highlight to" : "Cambiar el resaltado a"} ${t(HIGHLIGHT_COLOR_LABELS[color] ?? color)}`}
              aria-pressed={currentColor === color}
              title={`${language === "en" ? "Change to" : "Cambiar a"} ${t(HIGHLIGHT_COLOR_LABELS[color] ?? color)}`}
              className={cn(
                "h-5 w-5 rounded-full transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                currentColor === color
                  ? "ring-2 ring-accent"
                  : "ring-1 ring-border-strong",
              )}
              style={{ backgroundColor: resolveHighlightHex(color) }}
            />
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-center gap-1">
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard.writeText(popup.highlight.textContent).then(() => {
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1500);
              });
            }}
            className="inline-flex h-7 items-center gap-1.5 rounded-control px-2.5 text-xs font-medium text-ink transition-colors hover:bg-surface-raised"
          >
            <Copy aria-hidden className="h-3.5 w-3.5" />
            {t(copied ? "Copiado" : "Copiar")}
          </button>
          <button
            type="button"
            onClick={onNote}
            title={t(hasNote ? "Este pasaje ya tiene una nota" : "Anotar este pasaje")}
            className="inline-flex h-7 items-center gap-1.5 rounded-control px-2.5 text-xs font-medium text-ink transition-colors hover:bg-surface-raised"
          >
            <NotebookPen aria-hidden className="h-3.5 w-3.5" />
            {t(hasNote ? "Abrir nota" : "Anotar")}
          </button>
          <button
            type="button"
            onClick={onDelete}
            className="inline-flex h-7 items-center gap-1.5 rounded-control px-2.5 text-xs font-medium text-danger transition-colors hover:bg-danger/10"
          >
            <Trash2 aria-hidden className="h-3.5 w-3.5" />
            {t("Eliminar")}
          </button>
        </div>

        <div className="flex flex-col gap-1 border-t border-border-subtle pt-1.5">
          <div className="flex items-center gap-1.5">
            <span className="inline-flex shrink-0 items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-ink-muted">
              <Tags aria-hidden className="h-3 w-3" />
              {t("Temas")}
            </span>
            {popup.highlight.tags.length > 0 ? (
              <div className="min-w-0 flex-1">
                <TagChips tags={popup.highlight.tags} compact />
              </div>
            ) : (
              <span className="min-w-0 flex-1 text-[10px] text-ink-muted">{t("Sin temas")}</span>
            )}
            <button
              type="button"
              onClick={() => setTagsOpen((current) => !current)}
              aria-expanded={tagsOpen}
              className="inline-flex h-6 shrink-0 items-center rounded-control px-2 text-[11px] font-medium text-accent transition-colors hover:bg-accent-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {t(tagsOpen ? "Listo" : popup.highlight.tags.length > 0 ? "Editar" : "Etiquetar")}
            </button>
          </div>
          {tagsOpen && (
            <TagInput
              compact
              autoFocus
              label={t("Temas del resaltado")}
              placeholder={t("Añadir tema…")}
              value={popup.highlight.tags}
              suggestions={tagSuggestions}
              onChange={onTags}
            />
          )}
        </div>
      </div>
    </div>
  );
}

export function ReaderView({
  book,
  onClose,
  onDelete,
  theme,
  auto,
  onThemeChange,
  onAutoChange,
}: ReaderViewProps) {
  const { t, language } = useLanguage();
  const [attempt, setAttempt] = useState(0);
  const { loaded, error, unavailable } = useReaderBook(book, attempt);
  useReadingTimer(loaded ? book.id : null);
  const [view, setView] = useState<View | null>(null);
  const [globalSettings, setGlobalSettings] = useState<ReaderSettings>(DEFAULT_READER_SETTINGS);
  const [bookSettings, setBookSettings] = useState<ReturnType<typeof getBookReaderSettings>>({});
  const [editBookSettings, setEditBookSettings] = useState(false);
  const settings = useMemo(() => ({ ...globalSettings, ...bookSettings }), [globalSettings, bookSettings]);
  const settingsWrites = useRef<Promise<void>>(Promise.resolve());
  const [progress, setProgress] = useState<LiveProgress | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const panelTriggerRef = useRef<HTMLButtonElement | null>(null);
  const panelHeadingRef = useRef<HTMLHeadingElement>(null);
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  const [selection, setSelection] = useState<SelectionInfo | null>(null);
  const [noteDraft, setNoteDraft] = useState<NoteDraft | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);
  const [highlightPopup, setHighlightPopup] = useState<HighlightPopupState | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [lookupRequest, setLookupRequest] = useState<LookupRequest | null>(null);
  const [focusEntityId, setFocusEntityId] = useState<string | null>(null);
  const [entityCard, setEntityCard] = useState<{ entity: Entity; x: number; y: number } | null>(null);
  const [noteCard, setNoteCard] = useState<{ notes: Note[]; x: number; y: number } | null>(null);
  const [articleRequest, setArticleRequest] = useState<ArticleRequest | null>(null);
  const [typographyOpen, setTypographyOpen] = useState(false);
  const [themeOpen, setThemeOpen] = useState(false);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [rulerY, setRulerY] = useState<number | null>(null);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [footnote, setFootnote] = useState<FootnoteInfo | null>(null);
  const [imageViewer, setImageViewer] = useState<{ src: string; alt: string | null } | null>(null);
  // Modo concentración: cabecera y pie se retiran y reaparecen al acercar el puntero.
  const [focusMode, setFocusMode] = useState(false);
  // En táctil no hay hover: el tap central fija/libera el chrome en modo concentración.
  const [chromePinned, setChromePinned] = useState(false);
  const [chromeVisible, setChromeVisible] = useState(true);
  const chromeVisibleRef = useRef(chromeVisible);
  chromeVisibleRef.current = chromeVisible;

  const isChromeHidden = !chromeVisible || (focusMode && !chromePinned);

  const toggleFocusChrome = useCallback(() => {
    if (focusMode) {
      setChromeVisible(true);
      setChromePinned((pinned) => !pinned);
      return;
    }
    setChromeVisible((visible) => !visible);
  }, [focusMode]);
  const toggleFocusChromeRef = useRef(toggleFocusChrome);
  toggleFocusChromeRef.current = toggleFocusChrome;

  useEffect(() => {
    if (!focusMode) setChromePinned(false);
  }, [focusMode]);

  useEffect(() => {
    if (panel) {
      if (window.matchMedia("(width < 768px)").matches) panelHeadingRef.current?.focus();
      return;
    }
    panelTriggerRef.current?.focus();
    panelTriggerRef.current = null;
  }, [panel]);
  // Pantalla completa real (API Fullscreen): el botón ⤢ expande la ventana.
  // Es distinto del modo concentración (tecla F), que solo retira la interfaz.
  const [isFullscreen, setIsFullscreen] = useState(false);
  useEffect(() => {
    const onChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);
  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
    } else {
      void document.documentElement.requestFullscreen().catch(() => undefined);
    }
  }, []);

  const containerRef = useRef<HTMLDivElement>(null);
  const pageFrameRef = useRef<HTMLDivElement>(null);
  const reduceMotion = useReducedMotion();
  const [spread, setSpread] = useState(false);
  const spreadRef = useRef(false);
  const [notebookTab, setNotebookTab] = useState<NotebookTab>("cuaderno");
  // Nota concreta que debe abrirse al entrar desde su tarjeta en el texto.
  const [focusNoteId, setFocusNoteId] = useState<string | null>(null);
  // Cambiar atributos del renderer durante init() recrea el iframe y deja
  // huérfana la carga en curso (documento vacío y navegación bloqueada).
  const initDoneRef = useRef(false);
  const viewRef = useRef<View | null>(null);
  const highlightsRef = useRef<Highlight[]>([]);
  const progressRef = useRef<LiveProgress | null>(null);
  const saveTimerRef = useRef(0);
  const repaintOverlaysRef = useRef<() => void>(() => {});
  const selectionTimerRef = useRef(0);
  const settingsReadyRef = useRef(false);
  const marksRef = useRef<Map<string, string>>(new Map());
  const hoverTimerRef = useRef(0);
  // La tarjeta de entidad se abre por hover. Cuando el puntero está sobre
  // ella el iframe del libro deja de emitir eventos, así que un
  // temporizador pendiente del último movimiento no debe cerrarla: sin
  // esta guarda la tarjeta desaparecía al ir a pulsar «Ver en inspector».
  const entityCardHoverRef = useRef(false);
  const entityCardOpenRef = useRef(false);
  // Notas ancladas: un toque abre el menú del resaltado; dos abren/cierran
  // la nota. Esta ref permite saber si la primera pulsación de una pareja
  // debe abrir el menú o solo preparar el cierre de la nota.
  const annotationTapRef = useRef<{ value: string; at: number }>({ value: "", at: 0 });
  const noteCardRef = useRef(noteCard);
  noteCardRef.current = noteCard;
  entityCardOpenRef.current = entityCard !== null;
  // Cerrada la tarjeta, se olvida el hover para que el temporizador vuelva
  // a poder cerrarla en la siguiente aparición.
  useEffect(() => {
    if (!entityCard) entityCardHoverRef.current = false;
  }, [entityCard]);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const bookmarksRef = useRef(bookmarks);
  bookmarksRef.current = bookmarks;
  const searchQueryRef = useRef("");
  const searchActiveCfiRef = useRef<string | null>(null);
  // CFIs crudos: addAnnotation resuelve `value` como destino de navegación,
  // así que un prefijo propio rompería la resolución (view.js:358).
  const searchCfisRef = useRef<Set<string>>(new Set());
  // Un popup, tarjeta o panel abierto tiene prioridad sobre el gesto de paso.
  const overlayOpenRef = useRef(false);
  overlayOpenRef.current = Boolean(
    selection || highlightPopup || noteCard || entityCard || panel,
  );
  const swipeRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startedAt: number;
    moved: boolean;
    lastX: number;
    lastAt: number;
    velocity: number;
    vertical: boolean;
    edge: "left" | "right" | null;
  } | null>(null);
  const suppressClickUntilRef = useRef(0);
  const wheelLockRef = useRef(false);
  const scrollAnimRef = useRef(0);
  const gestureOwnerRef = useRef<"pointer" | "touch" | null>(null);
  const lastPointerAtRef = useRef(0);
  const lastTouchAtRef = useRef(0);

  const { turn: turnPage, waitForTurn } = usePageTurn({
    viewRef,
    pageFrameRef,
    pageTurn: settings.pageTurn,
    reducedMotion: reduceMotion,
  });

  const {
    entities,
    status: entitiesStatus,
    save: saveEntity,
    remove: removeEntity,
  } = useEntities(book.id);
  const entitiesRef = useRef(entities);
  entitiesRef.current = entities;

  const notesState = useNotes(book.id);
  const notesRef = useRef<Note[]>(notesState.notes);
  notesRef.current = notesState.notes;
  const highlightsState = useHighlights(book.id);
  highlightsRef.current = highlightsState.highlights;
  const prevNoteCfisRef = useRef<Set<string>>(new Set());
  // Cola de guardado de etiquetas del popup: dos ediciones rápidas no deben
  // resolverse fuera de orden y dejar un conjunto viejo como último escrito.
  const tagSaveChainRef = useRef<Promise<void>>(Promise.resolve());
  const highlightPopupRef = useRef(highlightPopup);
  highlightPopupRef.current = highlightPopup;

  const commitHighlights = useCallback((next: Highlight[]) => {
    highlightsRef.current = next;
    highlightsState.setAll(next);
  }, [highlightsState.setAll]);

  const tagSuggestions = useMemo(
    () => collectTagPaths([...notesState.notes, ...highlightsState.highlights]),
    [notesState.notes, highlightsState.highlights],
  );

  useEffect(() => {
    let cancelled = false;
    void Promise.all([loadReaderSettings(), loadBookReaderSettings(book.id)]).then(([stored, overrides]) => {
      if (cancelled) return;
      settingsReadyRef.current = true;
      setGlobalSettings(stored);
      setBookSettings(overrides);
      setEditBookSettings(Object.keys(overrides).length > 0);
    });
    return () => {
      cancelled = true;
    };
  }, [book.id]);

  useEffect(() => {
    if (!settingsReadyRef.current) return;
    settingsWrites.current = settingsWrites.current
      .then(() => Promise.all([saveReaderSettings(globalSettings), saveBookReaderSettings(book.id, bookSettings)]))
      .then(() => undefined)
      .catch(() => setNotice(t("No se pudieron guardar los ajustes de lectura.")));
  }, [book.id, globalSettings, bookSettings]);

  useEffect(() => {
    highlightsRef.current = [];
    highlightsState.setAll([]);
    prevNoteCfisRef.current = new Set();
    annotationTapRef.current = { value: "", at: 0 };
    marksRef.current = new Map();
    progressRef.current = null;
    setView(null);
    setProgress(null);
    setSelection(null);
    setHighlightPopup(null);
    setNoteCard(null);
    setFocusNoteId(null);
    setPanel(null);
    setOpenError(null);
    setFootnote(null);
    setImageViewer(null);
    setBookmarks([]);
    searchQueryRef.current = "";
    searchActiveCfiRef.current = null;
    searchCfisRef.current = new Set();
    let cancelled = false;
    void repo
      .listBookmarks(book.id)
      .then((list) => {
        if (!cancelled) setBookmarks(list);
      })
      .catch(() => undefined);
    if (isTauri) void repo.openBook(book.id).catch(() => undefined);
    return () => {
      cancelled = true;
      window.MinervaNative?.setReaderMode?.(false);
    };
  }, [book.id]);

  // La carga de useHighlights puede resolverse antes o después de que el
  // motor cree el Overlayer: repintar cuando cambie la lista.
  useEffect(() => {
    if (highlightsState.status === "loading") return;
    repaintOverlaysRef.current();
  }, [highlightsState.highlights, highlightsState.status]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  // Resaltados recibidos por sincronización: aplicar deltas sobre el texto.
  useEffect(
    () =>
      syncBus.on((event) => {
        if (
          event.type !== "records" ||
          !event.kinds.includes("highlight") ||
          !event.bookIds.includes(book.id)
        ) {
          return;
        }
        void repo
          .listHighlights(book.id)
          .then((list) => {
            const previous = highlightsRef.current;
            const nextIds = new Set(list.map((entry) => entry.id));
            for (const entry of previous) {
              if (!nextIds.has(entry.id)) {
                void viewRef.current?.deleteAnnotation({ value: entry.cfiRange });
              }
            }
            const previousIds = new Set(previous.map((entry) => entry.id));
            commitHighlights(list);
            for (const entry of list) {
              if (!previousIds.has(entry.id)) {
                void viewRef.current?.addAnnotation({ value: entry.cfiRange, color: entry.color });
              }
            }
            repaintOverlaysRef.current();
          })
          .catch(() => undefined);
      }),
    [book.id, commitHighlights],
  );

  // Notas ancladas: pintarlas como resaltado si no tienen un Highlight explícito.
  useEffect(() => {
    const currentView = viewRef.current;
    if (!currentView) return;
    const nextCfis = new Set(
      notesState.notes.map((entry) => entry.cfiAnchor).filter((cfi): cfi is string => Boolean(cfi)),
    );
    const highlightCfis = new Set(highlightsRef.current.map((entry) => entry.cfiRange));
    for (const cfi of prevNoteCfisRef.current) {
      if (
        !nextCfis.has(cfi) &&
        !highlightCfis.has(cfi) &&
        !marksRef.current.has(cfi) &&
        !searchCfisRef.current.has(cfi)
      ) {
        void currentView.deleteAnnotation({ value: cfi });
      }
    }
    for (const cfi of nextCfis) {
      if (!prevNoteCfisRef.current.has(cfi) && !highlightCfis.has(cfi)) {
        void currentView.addAnnotation({ value: cfi, color: "yellow" });
      }
    }
    prevNoteCfisRef.current = nextCfis;
  }, [notesState.notes, view]);

  const chapters = useMemo<Chapter[]>(() => {
    if (!loaded) return [];
    const foliateBook = loaded.foliateBook;
    const list: Chapter[] = [];
    const seen = new Set<number>();
    const walk = (items: FoliateTocItem[]) => {
      for (const item of items) {
        const id = foliateBook.splitTOCHref?.(item.href)?.[0];
        const index = foliateBook.sections.findIndex((section) => section.id === id);
        if (index >= 0 && !seen.has(index)) {
          seen.add(index);
          list.push({ index, title: item.label });
        }
        if (item.subitems) walk(item.subitems);
      }
    };
    walk(foliateBook.toc ?? []);
    foliateBook.sections.forEach((section, index) => {
      if (section.linear !== "no" && !seen.has(index)) {
        list.push({ index, title: `Sección ${index + 1}` });
      }
    });
    return list.sort((a, b) => a.index - b.index);
  }, [loaded]);

  const persistProgress = useCallback(
    (live: LiveProgress) => {
      const record = {
        bookId: book.id,
        currentCfi: live.cfi,
        percentage: live.fraction * 100,
        chapterIndex: live.chapterIndex,
        chapterTitle: live.chapterTitle,
        updatedAt: null,
      };
      void repo.saveProgress(record).catch(() => undefined);
    },
    [book.id],
  );

  // Pintado de coincidencias de búsqueda en la sección visible (valores
  // `search:<cfi>`); se repinta al relocar y al recrearse el Overlayer.
  const repaintSearch = useCallback(() => {
    const currentView = viewRef.current;
    if (!currentView) return;
    for (const value of searchCfisRef.current) {
      void currentView.deleteAnnotation({ value });
    }
    searchCfisRef.current = new Set();
    const query = searchQueryRef.current;
    if (query.length < 2) return;
    for (const { doc, index } of currentView.renderer.getContents()) {
      for (const range of matchSectionRanges(doc, query, book.language ?? "es")) {
        const value = currentView.getCFI(index, range);
        searchCfisRef.current.add(value);
        void currentView.addAnnotation({ value });
      }
    }
  }, [book.language]);

  const handleSearchState = useCallback(
    (query: string, _results: unknown[], activeCfi: string | null) => {
      searchQueryRef.current = query;
      searchActiveCfiRef.current = activeCfi;
      repaintSearch();
    },
    [repaintSearch],
  );

  const handleRelocate = useCallback(
    (detail: RelocateDetail) => {
      const fraction = detail.fraction ?? 0;
      if (!Number.isFinite(fraction)) return;
      const index = viewRef.current?.renderer.getContents()[0]?.index ?? 0;
      const live: LiveProgress = {
        fraction,
        cfi: detail.cfi,
        chapterIndex: index,
        chapterTitle: detail.tocItem?.label ?? null,
        tocHref: detail.tocItem?.href ?? null,
        current: viewRef.current?.renderer.page ?? 0,
        total: viewRef.current?.renderer.pages ?? 0,
      };
      const previous = progressRef.current;
      progressRef.current = live;
      setProgress(live);
      setSelection(null);
      setEntityCard(null);
      if (!previous || previous.cfi !== live.cfi) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = window.setTimeout(() => persistProgress(live), 500);
      }
      repaintSearch();
    },
    [persistProgress, repaintSearch],
  );

  const refreshAllMarks = useCallback(() => {
    const currentView = viewRef.current;
    if (!currentView) return;
    const next = new Map<string, string>();
    for (const mark of collectEntityMarks(entitiesRef.current)) {
      next.set(mark.cfi, mark.entityId);
    }
    for (const cfi of marksRef.current.keys()) {
      if (!next.has(cfi)) void currentView.deleteAnnotation({ value: cfi });
    }
    for (const cfi of next.keys()) {
      if (!marksRef.current.has(cfi)) void currentView.addAnnotation({ value: cfi });
    }
    marksRef.current = next;
  }, []);

  useEffect(() => {
    refreshAllMarks();
  }, [entities, view, refreshAllMarks]);

  const pageTurnAt = useCallback(
    (zone: PageTurnZone, release?: { progress: number; velocity: number }) => {
      const currentView = viewRef.current;
      if (!currentView) return;
      if (settingsRef.current.mode === "scroll") {
        // En continuo la "página" es una pantalla: desplaza suavemente y, si ya
        // no hay margen, encadena la sección vecina con la transición elegida.
        window.cancelAnimationFrame(scrollAnimRef.current);
        const renderer = currentView.renderer;
        const step = (containerRef.current?.clientHeight ?? window.innerHeight) * 0.85;
        const before = renderer.containerPosition;
        renderer.scrollBy(0, zone === "left" ? -step : step);
        const after = renderer.containerPosition;
        if (after === before) {
          void turnPage(zone);
          return;
        }
        if (settingsRef.current.pageTurn !== "instant" && !reduceMotion) {
          renderer.containerPosition = before;
          const startedAt = performance.now();
          const duration = 220;
          const tick = (now: number) => {
            const t = Math.min(1, (now - startedAt) / duration);
            const eased = 1 - Math.pow(1 - t, 3);
            renderer.containerPosition = before + (after - before) * eased;
            if (t < 1) {
              scrollAnimRef.current = window.requestAnimationFrame(tick);
            }
          };
          scrollAnimRef.current = window.requestAnimationFrame(tick);
        }
        return;
      }
      void turnPage(zone, release);
    },
    [turnPage, reduceMotion],
  );

  const handleLoad = useCallback((doc: Document, index: number) => {
    // El doble clic con ratón selecciona el rango completo de la anotación;
    // en táctil se deja intacto el gesto de doble toque (nota).
    let lastPointerType = "mouse";

    // Suprimir el menú contextual nativo del navegador/sistema para evitar
    // que compita o se superponga con la barra de selección de Minerva.
    doc.addEventListener("contextmenu", (event) => {
      event.preventDefault();
    });

    // Un toque en el texto del libro activa el modo lector: el ActionMode
    // nativo se anula solo aquí. En el cuaderno/buscador (fuera del iframe)
    // se restaura para poder copiar/pegar con el sistema.
    doc.addEventListener(
      "pointerdown",
      (event) => {
        lastPointerType = event.pointerType || "mouse";
        window.MinervaNative?.setReaderMode?.(true);
      },
      true,
    );

    doc.addEventListener("dblclick", (event) => {
      if (lastPointerType !== "mouse") return;
      const currentView = viewRef.current;
      if (!currentView) return;
      const content = currentView.renderer
        .getContents()
        .find((entry) => entry.index === index);
      const overlayer = content?.overlayer as Overlayer | undefined;
      const hit = overlayer?.hitTest(event) as [string, Range] | undefined;
      const range = hit?.[1];
      if (!range) return;
      event.preventDefault();
      const applySelection = () => {
        const selection = doc.getSelection();
        if (!selection) return;
        selection.removeAllRanges();
        selection.addRange(range);
      };
      // El navegador aplica la selección de palabra por defecto; se repite
      // en el siguiente turno para que gane el rango completo.
      applySelection();
      window.setTimeout(applySelection, 0);
    });

    doc.documentElement.style.touchAction =
      settingsRef.current.mode === "paginated" ? "pan-y" : "";

    doc.addEventListener("keydown", (event) => {
      const currentView = viewRef.current;
      const key = event.key.toLowerCase();
      const readerShortcut = !event.isComposing && !event.altKey &&
        ((event.ctrlKey || event.metaKey) ? ["b", "f", "i"].includes(key) : key === "f" || key === "m");
      if (event.key === "Escape" || readerShortcut) {
        const target = event.target as Element | null;
        if (readerShortcut && target?.closest?.("input, textarea, select, [contenteditable]:not([contenteditable=false])")) return;
        const unhandled = window.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: event.key,
            code: event.code,
            ctrlKey: event.ctrlKey,
            metaKey: event.metaKey,
            shiftKey: event.shiftKey,
            bubbles: true,
            cancelable: true,
          }),
        );
        if (!unhandled) event.preventDefault();
        return;
      }
      if (!currentView) return;
      if (event.key === "ArrowRight" || event.key === "PageDown") {
        event.preventDefault();
        pageTurnAt("right");
      } else if (event.key === "ArrowLeft" || event.key === "PageUp") {
        event.preventDefault();
        pageTurnAt("left");
      } else if (event.key === " " && !event.shiftKey) {
        event.preventDefault();
        pageTurnAt("right");
      }
    });

    doc.addEventListener("selectionchange", () => {
      window.clearTimeout(selectionTimerRef.current);
      selectionTimerRef.current = window.setTimeout(() => {
        const currentView = viewRef.current;
        const host = containerRef.current;
        if (!currentView || !host) return;
        const sel = doc.getSelection();
        if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
          setSelection(null);
          return;
        }
        const text = sel.toString().trim();
        if (!text) {
          setSelection(null);
          return;
        }
        const range = sel.getRangeAt(0);
        const rect = range.getBoundingClientRect();
        const frame = doc.defaultView?.frameElement as HTMLElement | null;
        const frameRect = frame?.getBoundingClientRect();
        const hostRect = host.getBoundingClientRect();
        if (!frameRect) return;
        setSelection({
          text,
          cfi: currentView.getCFI(index, range),
          x: frameRect.left - hostRect.left + rect.left + rect.width / 2,
          y: frameRect.top - hostRect.top + rect.top,
          bottom: frameRect.top - hostRect.top + rect.bottom,
          index,
        });
      }, 150);
    });

    doc.addEventListener("click", (event) => {
      if (performance.now() < suppressClickUntilRef.current) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      const target = event.target as Element | null;
      if (!target) return;
      const img = target.closest("img");
      if (img && !target.closest("a")) {
        const src = (img as HTMLImageElement).currentSrc || img.getAttribute("src");
        if (src) {
          event.preventDefault();
          setImageViewer({ src, alt: img.getAttribute("alt") });
        }
        return;
      }
    });

    const getNormalizedX = (clientX: number) => {
      const hostRect = containerRef.current?.getBoundingClientRect();
      const iframeRect = (doc.defaultView?.frameElement as HTMLElement | null)?.getBoundingClientRect();
      if (hostRect && hostRect.width > 0 && iframeRect) {
        return (iframeRect.left + clientX - hostRect.left) / hostRect.width;
      }
      const width = doc.defaultView?.innerWidth ?? doc.documentElement.clientWidth;
      return width ? clientX / width : 0.5;
    };

    // En móvil y pantallas táctiles el iframe ocupa todo el ancho y los clics del libro no llegan
    // al host: las zonas de paso se atienden también dentro del documento.
    doc.addEventListener("click", (event) => {
      if (performance.now() < suppressClickUntilRef.current) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      const target = event.target as Element | null;
      if (target?.closest("a, button, input, textarea, select, [contenteditable], [data-foliate-wide-table], img")) return;
      if (!doc.getSelection()?.isCollapsed) return;
      const content = viewRef.current?.renderer
        .getContents()
        .find((entry) => entry.index === index);
      const overlayer = content?.overlayer as Overlayer | undefined;
      const hitValue = overlayer?.hitTest(event)?.[0];
      if (
        hitValue &&
        (marksRef.current.has(hitValue) ||
          highlightsRef.current.some((entry) => entry.cfiRange === hitValue) ||
          notesRef.current.some((entry) => entry.cfiAnchor === hitValue))
      ) {
        return;
      }
      setHighlightPopup(null);
      setNoteCard(null);
      setEntityCard(null);
      const x = getNormalizedX(event.clientX);
      if (x > 0.2 && x < 0.8) {
        toggleFocusChromeRef.current();
        return;
      }
      if (!settingsRef.current.tapZones) return;
      // Una pulsación sobre una palabra lateral se queda en el texto.
      const caret = doc.caretRangeFromPoint?.(event.clientX, event.clientY);
      const text = caret?.startContainer;
      if (caret && text?.nodeType === Node.TEXT_NODE) {
        const offset = caret.startOffset;
        caret.setStart(text, Math.max(0, offset - 1));
        caret.setEnd(text, Math.min(text.textContent?.length ?? 0, offset + 1));
        if (Array.from(caret.getClientRects()).some((rect) =>
          event.clientX >= rect.left && event.clientX <= rect.right &&
          event.clientY >= rect.top && event.clientY <= rect.bottom
        )) return;
      }
      if (x <= 0.2) pageTurnAt("left");
      else if (x >= 0.8) pageTurnAt("right");
    });

    // Gestos táctiles: swipe horizontal dominante, con prioridad para la
    // selección, los popups y los controles. El click posterior se suprime.
    // Las coordenadas de pantalla se mantienen estables al transformar el iframe.
    doc.addEventListener("pointerdown", (event) => {
      if (settingsRef.current.mode !== "paginated") return;
      if (!event.isPrimary || event.pointerType === "mouse") return;
      if (gestureOwnerRef.current === "touch" && performance.now() - lastTouchAtRef.current < 350) return;
      if (overlayOpenRef.current) return;
      if (!doc.getSelection()?.isCollapsed) return;
      const target = event.target as Element | null;
      if (target?.closest("a, button, input, textarea, select, [contenteditable], [data-foliate-wide-table]")) return;
      const x = getNormalizedX(event.clientX);
      gestureOwnerRef.current = "pointer";
      lastPointerAtRef.current = performance.now();
      swipeRef.current = {
        pointerId: event.pointerId,
        startX: event.screenX,
        startY: event.screenY,
        startedAt: performance.now(),
        moved: false,
        lastX: event.screenX, lastAt: performance.now(), velocity: 0, vertical: false,
        edge: x <= 0.2 ? "left" : x >= 0.8 ? "right" : null,
      };
    });

    const moveSwipe = (x: number, y: number, event: Event) => {
      const swipe = swipeRef.current;
      if (!swipe || swipe.vertical || !doc.getSelection()?.isCollapsed) return;
      const dx = x - swipe.startX;
      const dy = y - swipe.startY;
      if (!swipe.moved && Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
        swipe.vertical = true;
        return;
      }
      if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.2) swipe.moved = true;
      if (!swipe.moved) return;
      event.preventDefault();
      const now = performance.now();
      const interval = now - swipe.lastAt;
      if (interval > 0) swipe.velocity = (x - swipe.lastX) / interval;
      swipe.lastX = x;
      swipe.lastAt = now;
      if (waitForTurn() || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const width = doc.defaultView?.innerWidth ?? doc.documentElement.clientWidth ?? 360;
      applyDragPreview(pageFrameRef.current, settingsRef.current.pageTurn, dx < 0 ? "right" : "left",
        Math.abs(dx) / Math.max(180, width * 0.45));
    };

    doc.addEventListener(
      "pointermove",
      (event) => {
        const swipe = swipeRef.current;
        if (!swipe || swipe.pointerId !== event.pointerId) return;
        moveSwipe(event.screenX, event.screenY, event);
      },
      { passive: false },
    );

    const finishSwipe = (screenX: number, screenY: number, cancelled: boolean) => {
      const resetPreview = (animate: boolean) => {
        if (!waitForTurn()) resetDragPreview(pageFrameRef.current, animate);
      };
      const swipe = swipeRef.current;
      swipeRef.current = null;
      gestureOwnerRef.current = null;
      if (!swipe || cancelled) {
        resetPreview(true);
        return;
      }
      const dx = screenX - swipe.startX;
      const dy = screenY - swipe.startY;
      const elapsed = performance.now() - swipe.startedAt;
      const isTap =
        Math.abs(dx) <= TAP_MAX_DISTANCE &&
        Math.abs(dy) <= TAP_MAX_DISTANCE &&
        elapsed <= TAP_MAX_MS;
      if (isTap || !swipe.moved || !doc.getSelection()?.isCollapsed) {
        resetPreview(true);
        return;
      }
      // Cualquier arrastre horizontal real ya no debe convertirse en un
      // click de zona al soltar; solo el gesto decide.
      suppressClickUntilRef.current = performance.now() + CLICK_SUPPRESS_MS;
      if (swipe.edge && (swipe.edge === "right" ? dx >= 0 : dx <= 0)) {
        resetPreview(true);
        return;
      }
      const minDx = swipe.edge ? EDGE_DRAG_MIN_DX : SWIPE_MIN_DX;
      const velocity = performance.now() - swipe.lastAt <= 80 ? swipe.velocity * Math.sign(dx) : 0;
      const projectedDistance = Math.abs(dx) + Math.max(-24, Math.min(24, velocity * 35));
      const slowEdgeDrag = Boolean(swipe.edge) && Math.abs(dx) >= minDx;
      if (
        projectedDistance < minDx ||
        Math.abs(dx) <= Math.abs(dy) * SWIPE_HORIZONTAL_RATIO ||
        (!slowEdgeDrag && elapsed > SWIPE_MAX_MS)
      ) {
        resetPreview(true);
        return;
      }
      const width = doc.defaultView?.innerWidth ?? doc.documentElement.clientWidth ?? 360;
      const release = settingsRef.current.pageTurn === "slide"
        ? { progress: Math.min(1, Math.abs(swipe.lastX - swipe.startX) / Math.max(180, width * 0.45)), velocity }
        : undefined;
      resetPreview(false);
      pageTurnAt(dx < 0 ? "right" : "left", release);
    };

    doc.addEventListener("pointerup", (event) => {
      if (gestureOwnerRef.current !== "pointer") return;
      finishSwipe(event.screenX, event.screenY, false);
    });
    doc.addEventListener("pointercancel", (event) => {
      if (gestureOwnerRef.current !== "pointer") return;
      finishSwipe(event.screenX, event.screenY, true);
    });

    // Respaldo para WebViews que no emiten pointer events en gestos táctiles
    // (algunos OEM/WebView solo entregan touchstart/move/end).
    doc.addEventListener(
      "touchstart",
      (event) => {
        if (settingsRef.current.mode !== "paginated") return;
        if (event.touches.length !== 1) return;
        if (performance.now() - lastPointerAtRef.current < 350) return;
        if (overlayOpenRef.current) return;
        if (!doc.getSelection()?.isCollapsed) return;
        const target = event.target as Element | null;
        if (target?.closest("a, button, input, textarea, select, [contenteditable], [data-foliate-wide-table]")) return;
        const touch = event.touches[0];
        if (!touch) return;
        const x = getNormalizedX(touch.clientX);
        gestureOwnerRef.current = "touch";
        lastTouchAtRef.current = performance.now();
        swipeRef.current = {
          pointerId: -1,
          startX: touch.screenX,
          startY: touch.screenY,
          startedAt: performance.now(),
          moved: false,
          lastX: touch.screenX, lastAt: performance.now(), velocity: 0, vertical: false,
          edge: x <= 0.2 ? "left" : x >= 0.8 ? "right" : null,
        };
      },
      { passive: true },
    );

    doc.addEventListener(
      "touchmove",
      (event) => {
        if (gestureOwnerRef.current !== "touch") return;
        const swipe = swipeRef.current;
        const touch = event.touches[0];
        if (!swipe || !touch) return;
        moveSwipe(touch.screenX, touch.screenY, event);
      },
      { passive: false },
    );

    doc.addEventListener("touchend", (event) => {
      if (gestureOwnerRef.current !== "touch") return;
      const touch = event.changedTouches[0];
      finishSwipe(touch?.screenX ?? 0, touch?.screenY ?? 0, !touch);
    });
    doc.addEventListener("touchcancel", (event) => {
      if (gestureOwnerRef.current !== "touch") return;
      const touch = event.changedTouches[0];
      finishSwipe(touch?.screenX ?? 0, touch?.screenY ?? 0, true);
    });

    doc.addEventListener(
      "wheel",
      (event) => {
        if (settingsRef.current.mode !== "paginated" || overlayOpenRef.current) return;
        if ((event.target as Element | null)?.closest("[data-foliate-wide-table]")) return;
        if (
          Math.abs(event.deltaX) < WHEEL_MIN_DX ||
          Math.abs(event.deltaX) <= Math.abs(event.deltaY) * 1.2
        ) {
          return;
        }
        event.preventDefault();
        if (wheelLockRef.current) return;
        wheelLockRef.current = true;
        window.setTimeout(() => {
          wheelLockRef.current = false;
        }, 360);
        pageTurnAt(event.deltaX < 0 ? "right" : "left");
      },
      { passive: false },
    );

    doc.addEventListener("mousemove", (event) => {
      const aid = settingsRef.current.focusAid;
      if (aid === "paragraph") {
        doc.querySelectorAll(".focus-para").forEach((el) => el.classList.remove("focus-para"));
        (event.target as Element | null)?.closest("p, li, blockquote")?.classList.add("focus-para");
      }
      if (aid === "ruler") {
        const frame = doc.defaultView?.frameElement as HTMLElement | null;
        const host = containerRef.current;
        if (frame && host) {
          setRulerY(frame.getBoundingClientRect().top - host.getBoundingClientRect().top + event.clientY);
        }
      }
      window.clearTimeout(hoverTimerRef.current);
      // Con una tarjeta abierta se da margen para llegar a sus botones;
      // sin tarjeta, el hover responde rápido.
      const hoverDelay = entityCardOpenRef.current ? 320 : 120;
      hoverTimerRef.current = window.setTimeout(() => {
        const currentView = viewRef.current;
        const host = containerRef.current;
        if (!currentView || !host) return;
        const content = currentView.renderer
          .getContents()
          .find((entry) => entry.index === index);
        const overlayer = content?.overlayer as Overlayer | undefined;
        const hit = overlayer?.hitTest(event);
        const value = hit && hit[0];
        const frame = doc.defaultView?.frameElement as HTMLElement | null;
        const frameRect = frame?.getBoundingClientRect();
        const hostRect = host.getBoundingClientRect();
        if (!value || !frameRect) {
          if (!entityCardHoverRef.current) setEntityCard(null);
          return;
        }
        const x = frameRect.left - hostRect.left + event.clientX;
        const y = frameRect.top - hostRect.top + event.clientY;
        const entityId = marksRef.current.get(value);
        if (entityId) {
          const entity = entitiesRef.current.find((entry) => entry.id === entityId);
          if (entity) {
            setNoteCard(null);
            // La tarjeta no sigue al puntero: si ya está abierta para esta
            // entidad se deja donde está, para poder llevarle el cursor.
            setEntityCard((current) =>
              current && current.entity.id === entity.id ? current : { entity, x, y },
            );
            return;
          }
        }
        const anchoredNotes = notesRef.current.filter((entry) => entry.cfiAnchor === value);
        if (anchoredNotes.length > 0) {
          // La nota se abre y cierra solo con doble toque; el hover no la
          // anticipa ni la cierra al mover el puntero fuera del pasaje.
          if (!entityCardHoverRef.current) setEntityCard(null);
          return;
        }
        if (!entityCardHoverRef.current) setEntityCard(null);
      }, hoverDelay);
    });
  }, [pageTurnAt, waitForTurn]);

  const handleCreateOverlay = useCallback(() => {
    const currentView = viewRef.current;
    if (!currentView) return;
    // El motor recrea el Overlayer en cada render (p. ej. al redimensionar
    // por abrir/cerrar un panel): repintar resaltados, notas ancladas y marcas de entidad.
    const highlightCfis = new Set(highlightsRef.current.map((entry) => entry.cfiRange));
    for (const highlight of highlightsRef.current) {
      void currentView.addAnnotation({ value: highlight.cfiRange, color: highlight.color });
    }
    for (const note of notesRef.current) {
      if (note.cfiAnchor && !highlightCfis.has(note.cfiAnchor)) {
        void currentView.addAnnotation({ value: note.cfiAnchor, color: "yellow" });
      }
    }
    for (const cfi of marksRef.current.keys()) {
      void currentView.addAnnotation({ value: cfi });
    }
    for (const value of searchCfisRef.current) {
      void currentView.addAnnotation({ value });
    }
  }, []);
  repaintOverlaysRef.current = handleCreateOverlay;

  const handleDrawAnnotation = useCallback(
    (draw: Parameters<FoliateHandlers["onDrawAnnotation"]>[0], annotation: { value: string }) => {
      if (marksRef.current.has(annotation.value)) {
        const accent = getComputedStyle(document.documentElement)
          .getPropertyValue("--minerva-accent")
          .trim();
        draw(Overlayer.underline, { color: accent, width: 1.5 });
        return;
      }
      const highlight = highlightsRef.current.find(
        (entry) => entry.cfiRange === annotation.value,
      );
      if (highlight) {
        draw(Overlayer.highlight, { color: resolveHighlightHex(highlight.color) });
        return;
      }
      if (notesRef.current.some((entry) => entry.cfiAnchor === annotation.value)) {
        draw(Overlayer.highlight, { color: resolveHighlightHex("yellow") });
        return;
      }
      if (searchCfisRef.current.has(annotation.value)) {
        const styles = getComputedStyle(document.documentElement);
        const active = annotation.value === searchActiveCfiRef.current;
        draw(Overlayer.highlight, {
          color: styles
            .getPropertyValue(active ? "--minerva-accent" : "--minerva-accent-soft")
            .trim(),
        });
      }
    },
    [],
  );

  const handleShowAnnotation = useCallback((value: string, _index: number, range: Range) => {
    if (searchCfisRef.current.has(value)) return;
    const host = containerRef.current;
    const anchoredNotes = notesRef.current.filter((entry) => entry.cfiAnchor === value);

    // Nota anclada al pasaje: un toque abre el menú del resaltado; dos
    // toques seguidos muestran su texto y otros dos la ocultan.
    if (anchoredNotes.length > 0) {
      const now = performance.now();
      const last = annotationTapRef.current;
      if (last.value === value && now - last.at <= ANNOTATION_DOUBLE_TAP_MS) {
        annotationTapRef.current = { value: "", at: 0 };
        if (!host) return;
        const doc = range.startContainer.ownerDocument;
        const frame = doc?.defaultView?.frameElement as HTMLElement | null;
        const frameRect = frame?.getBoundingClientRect();
        if (!frameRect) return;
        const rect = range.getBoundingClientRect();
        const hostRect = host.getBoundingClientRect();
        setSelection(null);
        setHighlightPopup(null);
        setEntityCard(null);
        setNoteCard((current) => {
          const same =
            current !== null &&
            current.notes.length === anchoredNotes.length &&
            current.notes.every((entry) =>
              anchoredNotes.some((note) => note.id === entry.id),
            );
          return same
            ? null
            : {
                notes: anchoredNotes,
                x: frameRect.left - hostRect.left + rect.left + rect.width / 2,
                y: frameRect.top - hostRect.top + rect.bottom,
              };
        });
        return;
      }

      annotationTapRef.current = { value, at: now };
      const openCard = noteCardRef.current;
      const noteIsOpen =
        openCard !== null &&
        openCard.notes.length === anchoredNotes.length &&
        openCard.notes.every((entry) =>
          anchoredNotes.some((note) => note.id === entry.id),
        );
      // Primera pulsación de la pareja que cierra la nota: no abrir el menú.
      if (noteIsOpen) return;
      // Con la nota cerrada, la primera pulsación cae al menú del resaltado.
    }

    const entityId = marksRef.current.get(value);
    if (entityId && host) {
      const entity = entitiesRef.current.find((entry) => entry.id === entityId);
      const doc = range.startContainer.ownerDocument;
      const frame = doc?.defaultView?.frameElement as HTMLElement | null;
      const frameRect = frame?.getBoundingClientRect();
      if (entity && frameRect) {
        const rect = range.getBoundingClientRect();
        const hostRect = host.getBoundingClientRect();
        setSelection(null);
        setHighlightPopup(null);
        setNoteCard(null);
        setEntityCard({
          entity,
          x: frameRect.left - hostRect.left + rect.left + rect.width / 2,
          y: frameRect.top - hostRect.top + rect.bottom,
        });
        return;
      }
    }
    const highlight = highlightsRef.current.find((entry) => entry.cfiRange === value);
    if (!highlight || !host) return;
    const doc = range.startContainer.ownerDocument;
    if (!doc) return;
    const frame = doc.defaultView?.frameElement as HTMLElement | null;
    const frameRect = frame?.getBoundingClientRect();
    if (!frameRect) return;
    const rect = range.getBoundingClientRect();
    const hostRect = host.getBoundingClientRect();
    setSelection(null);
    setNoteCard(null);
    setHighlightPopup((current) =>
      current?.highlight.id === highlight.id
        ? null
        : {
            highlight,
            x: frameRect.left - hostRect.left + rect.left + rect.width / 2,
            y: frameRect.top - hostRect.top + rect.bottom,
          },
    );
  }, []);

  const handleExternalLink = useCallback((href: string) => {
    if (isTauri) void openUrl(href).catch(() => undefined);
    else window.open(href, "_blank", "noopener");
  }, []);

  const handleViewError = useCallback((message: string) => setOpenError(message), []);

  // Notas al pie: un handler por libro. El engine emite `link` cancelable;
  // si el handler reconoce la referencia hace preventDefault y entrega un
  // <foliate-view> fragmento en `render`. La configuración del fragmento se
  // aplica en `before-render` (tras open(), antes de su primer goTo).
  const footnoteHandler = useMemo(() => (loaded ? new FootnoteHandler() : null), [loaded]);
  useEffect(() => {
    if (!footnoteHandler) return;
    const onBeforeRender = (event: Event) => {
      const fragment = (event as CustomEvent<{ view: View }>).detail.view;
      fragment.renderer.setStyles?.(buildReaderCss(settingsRef.current));
      fragment.renderer.setAttribute("flow", "scrolled");
      fragment.renderer.setAttribute("margin", "24px");
      // Montaje síncrono: el goTo del engine corre justo después y necesita
      // el fragmento ya attachado al documento (con layout real).
      flushSync(() => setFootnote({ view: fragment, href: "", type: null }));
    };
    const onRender = (event: Event) => {
      const detail = (event as CustomEvent<{ view: View; href: string; type: string | null }>).detail;
      setFootnote((current) =>
        current?.view === detail.view
          ? { view: detail.view, href: detail.href, type: detail.type }
          : current,
      );
    };
    footnoteHandler.addEventListener("before-render", onBeforeRender);
    footnoteHandler.addEventListener("render", onRender);
    return () => {
      footnoteHandler.removeEventListener("before-render", onBeforeRender);
      footnoteHandler.removeEventListener("render", onRender);
    };
  }, [footnoteHandler]);

  // Cada atributo del renderer dispara render() y recrea el iframe: aplicar
  // solo los que cambian, y la configuración inicial antes de init(), nunca
  // durante una navegación (el iframe viejo quedaría detached y el motor
  // leería contentDocument null).
  const applyRendererConfig = useCallback((target: View, config: ReaderSettings) => {
    const renderer = target.renderer;
    renderer.setAttribute("external-touch-navigation", "");
    renderer.setStyles?.(buildReaderCss(config));
    // Los atributos del motor alimentan variables CSS con unidades: margin
    // en px y gap en % (sin unidad, el grid interno queda inválido y la
    // página se congela en una geometría rota). Con espacio de sobra el
    // motor compone doble página; el envoltorio centrado remata la
    // composición de libro.
    const spread = spreadRef.current && config.mode !== "scroll" && config.columns !== "single";
    const desired: [string, string][] = [
      ["flow", config.mode === "scroll" ? "scrolled" : "paginated"],
      ["margin", `${config.margin}px`],
      ["gap", "5%"],
      ["max-inline-size", `${READER_TEXT_WIDTH[config.textWidth]}px`],
      ["max-column-count", spread ? "2" : "1"],
    ];
    for (const [name, value] of desired) {
      if (renderer.getAttribute(name) !== value) renderer.setAttribute(name, value);
    }
    for (const content of renderer.getContents?.() ?? []) {
      content.doc.documentElement.style.touchAction =
        config.mode === "paginated" ? "pan-y" : "";
    }
    // `animated` NO está en observedAttributes del paginator: alternarlo en
    // caliente no recrea el iframe (a diferencia de los attrs de layout).
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const wantAnimated = config.pageTurn === "slide" && !reduceMotion && !usesPageSnapshots();
    if (wantAnimated !== renderer.hasAttribute("animated")) {
      if (wantAnimated) renderer.setAttribute("animated", "");
      else renderer.removeAttribute("animated");
    }
  }, []);

  const [returnCfi, setReturnCfi] = useState<string | null>(null);
  const navigationQueue = useRef<Promise<void>>(Promise.resolve());
  const navigationId = useRef(0);
  const navigate = useCallback((target: string | number, remember = true) => {
    const current = viewRef.current;
    if (!current) return;
    const id = ++navigationId.current;
    const origin = current.lastLocation?.cfi;
    if (remember && origin) setReturnCfi((saved) => saved ?? origin);
    navigationQueue.current = navigationQueue.current.then(async () => {
      try {
        await waitForTurn();
        if (id !== navigationId.current || viewRef.current !== current || !current.isConnected) return;
        if (typeof target === "number") await current.goToFraction(target);
        else await current.goTo(target);
        if (!remember && id === navigationId.current && current.lastLocation?.cfi === target) {
          setReturnCfi(null);
        }
      } catch {
        // A failed destination leaves the current location available for retry.
      }
    });
  }, [waitForTurn]);

  // El diálogo «Acerca de este libro» ya borró el progreso: volver al inicio
  // (la reubicación guarda el nuevo marcador ≈0 %) y descartar el guardado
  // pendiente de la posición anterior.
  const handleProgressReset = useCallback(() => {
    setAboutOpen(false);
    window.clearTimeout(saveTimerRef.current);
    progressRef.current = null;
    navigate(0, false);
  }, [navigate]);

  const handleLink = useCallback(
    (event: CustomEvent<{ a: HTMLAnchorElement; href: string }>) => {
      const book_ = loaded?.foliateBook;
      const destination = event.detail.href;
      const openNote = footnoteHandler && book_ ? footnoteHandler.handle(book_, event) : undefined;
      if (event.defaultPrevented) {
        void Promise.resolve(openNote).catch(() => {
          setFootnote((current) => current?.href === "" ? null : current);
          navigate(destination);
        });
      } else {
        event.preventDefault();
        navigate(destination);
      }
    },
    [loaded, footnoteHandler, navigate],
  );

  const handlers: FoliateHandlers = {
    onRelocate: handleRelocate,
    onLoad: handleLoad,
    onCreateOverlay: handleCreateOverlay,
    onDrawAnnotation: handleDrawAnnotation,
    onShowAnnotation: handleShowAnnotation,
    onLink: handleLink,
    onExternalLink: handleExternalLink,
    onError: handleViewError,
  };

  const handleReady = useCallback(
    (readyView: View) => {
      viewRef.current = readyView;
      // El ancho ya es medible aquí: fijar el spread antes de init() evita
      // el flip de atributos justo después, que recreaba el iframe.
      const next =
        (containerRef.current?.getBoundingClientRect().width ?? 0) >=
        SPREAD_BREAKPOINT;
      spreadRef.current = next;
      setSpread(next);
      applyRendererConfig(readyView, settingsRef.current);
      setView(readyView);
    },
    [applyRendererConfig],
  );

  useEffect(() => {
    if (!view || !loaded) return;
    initDoneRef.current = false;
    void view
      .init({ lastLocation: loaded.lastCfi, showTextStart: true })
      .then(() => {
        if (viewRef.current !== view) return;
        initDoneRef.current = true;
        applyRendererConfig(view, settingsRef.current);
      })
      .catch((cause: unknown) => {
        if (viewRef.current !== view) return;
        setOpenError(cause instanceof Error ? cause.message : "No se pudo abrir el libro.");
      });
  }, [view, loaded, applyRendererConfig]);

  useEffect(() => {
    if (!view || !initDoneRef.current) return;
    // rAF: el tema se aplica como data-theme en un efecto del padre, que
    // corre después de este; así los tokens leídos ya son los del tema nuevo.
    const frame = requestAnimationFrame(() => applyRendererConfig(view, settings));
    return () => cancelAnimationFrame(frame);
  }, [view, settings, theme, spread, applyRendererConfig]);

  // Modo párrafo: marca el doc visible y limpia clases al salir del modo.
  useEffect(() => {
    const currentView = viewRef.current;
    if (!currentView) return;
    for (const { doc } of currentView.renderer.getContents()) {
      if (settings.focusAid === "paragraph") {
        doc.body.dataset.focusParagraph = "1";
      } else {
        delete doc.body.dataset.focusParagraph;
        doc.querySelectorAll(".focus-para").forEach((el) => el.classList.remove("focus-para"));
      }
    }
  }, [settings.focusAid, view]);

  // Cambio en vivo de la preferencia de movimiento reducido del sistema.
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => {
      const currentView = viewRef.current;
      if (currentView && initDoneRef.current) {
        applyRendererConfig(currentView, settingsRef.current);
      }
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [applyRendererConfig]);

  // El ancho útil decide doble página: observer sobre el área de lectura
  // (no sobre la ventana) para que abrir un panel lateral vuelva a una
  // sola columna sin resterizar de más.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      const next = entry.contentRect.width >= SPREAD_BREAKPOINT;
      spreadRef.current = next;
      setSpread(next);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [loaded]);

  const toggleBookmark = useCallback(async () => {
    const live = progressRef.current;
    if (!live) return;
    const existing = bookmarksRef.current.find((entry) => entry.cfi === live.cfi);
    if (existing) {
      try {
        await repo.removeBookmark(existing.id);
        setBookmarks((current) => current.filter((entry) => entry.id !== existing.id));
        setNotice(t("Marcador eliminado."));
      } catch {
        setNotice(t("No se pudo eliminar el marcador."));
      }
      return;
    }
    const bookmark: Bookmark = {
      id: crypto.randomUUID(),
      bookId: book.id,
      cfi: live.cfi,
      label: `${live.chapterTitle ?? "Sección"} · ${formatPercent(live.fraction * 100)}`,
      createdAt: null,
    };
    try {
      const stamped = await repo.addBookmark(bookmark);
      setBookmarks((current) => [...current, stamped]);
      setNotice(t("Marcador añadido."));
    } catch {
      setNotice(t("No se pudo guardar el marcador."));
    }
  }, [book.id]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        !!target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if (event.key === "Escape") {
        if (articleRequest) setArticleRequest(null);
        else if (footnote) setFootnote(null);
        else if (imageViewer) setImageViewer(null);
        else if (themeOpen) setThemeOpen(false);
        else if (typographyOpen) setTypographyOpen(false);
        else if (aboutOpen) setAboutOpen(false);
        else if (selection) setSelection(null);
        else if (highlightPopup) setHighlightPopup(null);
        else if (entityCard) setEntityCard(null);
        else if (noteCard) setNoteCard(null);
        else if (panel) setPanel(null);
        else if (!chromeVisible) setChromeVisible(true);
        else if (chromePinned) setChromePinned(false);
        else if (focusMode) setFocusMode(false);
        else onClose();
        return;
      }
      if (articleRequest || footnote || imageViewer || themeOpen || typographyOpen || aboutOpen) return;
      if (typing) return;

      if (!event.ctrlKey && !event.metaKey && !event.altKey && event.key.toLowerCase() === "f") {
        event.preventDefault();
        setFocusMode((current) => !current);
        return;
      }
      if (!event.ctrlKey && !event.metaKey && !event.altKey && event.key.toLowerCase() === "m") {
        event.preventDefault();
        void toggleBookmark();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
        event.preventDefault();
        setPanel("search");
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "b") {
        event.preventDefault();
        setPanel((current) => (current === "notebook" ? null : "notebook"));
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "i") {
        event.preventDefault();
        setPanel((current) => (current === "inspector" ? null : "inspector"));
        return;
      }
      if (!viewRef.current) return;
      if (event.key === "ArrowRight" || event.key === "PageDown") {
        event.preventDefault();
        pageTurnAt("right");
      } else if (event.key === "ArrowLeft" || event.key === "PageUp") {
        event.preventDefault();
        pageTurnAt("left");
      } else if (event.key === " " && !target?.closest?.("button, a[href], [role=button], [role=tab]")) {
        event.preventDefault();
        pageTurnAt("right");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selection, highlightPopup, entityCard, noteCard, panel, articleRequest, footnote, imageViewer, themeOpen, typographyOpen, aboutOpen, focusMode, chromePinned, chromeVisible, onClose, toggleBookmark, pageTurnAt]);

  useEffect(
    () => () => {
      window.clearTimeout(saveTimerRef.current);
      window.clearTimeout(selectionTimerRef.current);
      if (progressRef.current) persistProgress(progressRef.current);
    },
    [persistProgress],
  );

  const clearDocSelection = useCallback(() => {
    viewRef.current?.renderer
      .getContents()
      .forEach(({ doc }) => doc.getSelection()?.removeAllRanges());
  }, []);

  const addHighlight = useCallback(
    async (color: HighlightColor | string) => {
      if (!selection || !viewRef.current) return;
      const highlight: Highlight = {
        id: crypto.randomUUID(),
        bookId: book.id,
        cfiRange: selection.cfi,
        textContent: selection.text,
        color: color as HighlightColor,
        chapterIndex: selection.index,
        tags: [],
        createdAt: null,
        updatedAt: null,
      };
      try {
        const stamped = await repo.addHighlight(highlight);
        commitHighlights([...highlightsRef.current, stamped]);
        void viewRef.current
          .addAnnotation({ value: highlight.cfiRange, color })
          .catch(() => setNotice(t("No se pudo dibujar el resaltado en el texto.")));
      } catch {
        setNotice(t("No se pudo guardar el resaltado; vive solo en esta sesión."));
        commitHighlights([...highlightsRef.current, highlight]);
        void viewRef.current
          .addAnnotation({ value: highlight.cfiRange, color })
          .catch(() => setNotice(t("No se pudo dibujar el resaltado en el texto.")));
      }
      setSelection(null);
      clearDocSelection();
    },
    [selection, book.id, clearDocSelection, commitHighlights],
  );

  const changeHighlightColor = useCallback(
    async (color: HighlightColor) => {
      const popup = highlightPopupRef.current;
      if (!popup) return;
      const current = popup.highlight;
      if (current.color === color) return;
      let updated: Highlight;
      try {
        updated = await repo.updateHighlightColor(current, color);
      } catch {
        setNotice(t("No se pudo cambiar el color del resaltado."));
        return;
      }
      commitHighlights(
        highlightsRef.current.map((entry) =>
          entry.id === updated.id ? updated : entry,
        ),
      );
      const nextPopup = { ...popup, highlight: updated };
      highlightPopupRef.current = nextPopup;
      setHighlightPopup((entry) =>
        entry && entry.highlight.id === current.id ? nextPopup : entry,
      );
      try {
        await viewRef.current?.deleteAnnotation({ value: current.cfiRange });
        await viewRef.current?.addAnnotation({
          value: updated.cfiRange,
          color: updated.color,
        });
      } catch {
        setNotice(t("Color guardado, pero no se pudo repintar el resaltado."));
      }
    },
    [commitHighlights],
  );

  const changeHighlightTags = useCallback(
    (tags: string[]) => {
      const popup = highlightPopupRef.current;
      if (!popup) return;
      const current = popup.highlight;
      const normalized = normalizeTags(tags);
      if (
        normalized.length === current.tags.length &&
        normalized.every((tag, index) => tag === current.tags[index])
      ) {
        return;
      }

      const optimistic: Highlight = { ...current, tags: normalized };
      highlightPopupRef.current = { ...popup, highlight: optimistic };
      setHighlightPopup((entry) =>
        entry && entry.highlight.id === current.id
          ? { ...entry, highlight: optimistic }
          : entry,
      );
      commitHighlights(
        highlightsRef.current.map((entry) =>
          entry.id === current.id ? optimistic : entry,
        ),
      );

      tagSaveChainRef.current = tagSaveChainRef.current.then(async () => {
        try {
          await repo.updateHighlightTags(optimistic, normalized);
        } catch {
          setNotice(t("No se pudieron guardar los temas del resaltado."));
        }
      });
    },
    [commitHighlights],
  );

  const openAnchoredNote = useCallback(
    (noteId: string) => {
      setNoteDraft(null);
      setHighlightPopup(null);
      setNoteCard(null);
      setSelection(null);
      clearDocSelection();
      setNotebookTab("notas");
      setFocusNoteId(noteId);
      setPanel("notebook");
    },
    [clearDocSelection],
  );

  const noteFromSelection = useCallback(() => {
    if (!selection) return;
    const existing = notesRef.current.find(
      (entry) => entry.cfiAnchor === selection.cfi,
    );
    if (existing) {
      openAnchoredNote(existing.id);
      return;
    }
    const chapterTitle =
      chapters.find((chapter) => chapter.index === selection.index)?.title ??
      progressRef.current?.chapterTitle ??
      null;
    setNoteDraft({
      quotedText: selection.text,
      cfiAnchor: selection.cfi,
      chapterIndex: selection.index,
      chapterTitle,
    });
    setNotebookTab("notas");
    setPanel("notebook");
    setSelection(null);
    clearDocSelection();
  }, [selection, chapters, clearDocSelection, openAnchoredNote]);

  const lookupFromSelection = useCallback(
    (kind: "rae" | "merriam" | "wiki") => {
      if (!selection) return;
      const query =
        kind === "rae"
          ? selection.text.trim().split(/\s+/)[0]
          : selection.text.trim().replace(/\s+/g, " ");
      setLookupRequest({ kind, query, cfiAnchor: selection.cfi });
      setPanel("inspector");
      setSelection(null);
      clearDocSelection();
    },
    [selection, clearDocSelection],
  );

  const lookupEnglishDictionaryFromSelection = useCallback(
    () => lookupFromSelection("merriam"),
    [lookupFromSelection],
  );

  const saveEntityFromSelection = useCallback(async () => {
    if (!selection) return;
    const entity: Entity = {
      id: crypto.randomUUID(),
      bookId: book.id,
      name: selection.text.trim().slice(0, 80),
      entityType: "character",
      avatarLocalPath: null,
      description: null,
      wikiUrl: null,
      wikiSummary: null,
      raeDefinition: null,
      imageSourceUrl: null,
      imageAuthor: null,
      imageLicense: null,
      aliases: null,
      cfiAnchor: selection.cfi,
      createdAt: null,
      updatedAt: null,
    };
    await saveEntity(entity);
    setFocusEntityId(entity.id);
    setPanel("inspector");
    setSelection(null);
    clearDocSelection();
  }, [selection, book.id, saveEntity, clearDocSelection]);

  const openNoteForHighlight = useCallback(
    (highlight: Highlight) => {
      const existing = notesRef.current.find(
        (entry) => entry.cfiAnchor === highlight.cfiRange,
      );
      if (existing) {
        openAnchoredNote(existing.id);
        return;
      }
      setNoteDraft({
        quotedText: highlight.textContent,
        cfiAnchor: highlight.cfiRange,
        chapterIndex: highlight.chapterIndex,
        chapterTitle:
          chapters.find((chapter) => chapter.index === highlight.chapterIndex)?.title ?? null,
      });
      setNotebookTab("notas");
      setPanel("notebook");
      setHighlightPopup(null);
    },
    [chapters, openAnchoredNote],
  );

  const noteFromHighlight = useCallback(() => {
    const popup = highlightPopupRef.current;
    if (popup) openNoteForHighlight(popup.highlight);
  }, [openNoteForHighlight]);

  const openArticle = useCallback(
    (title: string, entityId?: string | null) => {
      setArticleRequest({ title, lang: language, entityId: entityId ?? null });
    },
    [language],
  );

  const newEntityFromArticle = useCallback(
    (name: string, description: string, pageUrl: string, wikiSummary: string | null) => {
      const entity: Entity = {
        id: crypto.randomUUID(),
        bookId: book.id,
        name: name.slice(0, 80),
        entityType: "concept",
        avatarLocalPath: null,
        description,
        wikiUrl: pageUrl,
        wikiSummary,
        raeDefinition: null,
        imageSourceUrl: null,
        imageAuthor: null,
        imageLicense: null,
        aliases: null,
        cfiAnchor: null,
        createdAt: null,
        updatedAt: null,
      };
      void saveEntity(entity);
        setNotice(language === "en" ? `Entity “${entity.name}” saved.` : `Entidad «${entity.name}» guardada.`);
    },
    [book.id, saveEntity],
  );

  const saveArticleSelection = useCallback(
    (text: string, articleTitle: string, pageUrl: string) => {
      newEntityFromArticle(text, text, pageUrl, articleTitle);
    },
    [newEntityFromArticle],
  );

  const expandArticleConcept = useCallback(
    (text: string, articleTitle: string, pageUrl: string) => {
      const target = articleRequest?.entityId
        ? entitiesRef.current.find((entry) => entry.id === articleRequest.entityId)
        : undefined;
      if (target) {
        void saveEntity({
          ...target,
          description: [target.description, text].filter(Boolean).join("\n\n"),
          wikiUrl: target.wikiUrl ?? pageUrl,
          updatedAt: null,
        });
        setNotice(language === "en" ? `Concept “${target.name}” expanded.` : `Concepto «${target.name}» ampliado.`);
      } else {
        newEntityFromArticle(articleTitle, text, pageUrl, null);
      }
    },
    [articleRequest, newEntityFromArticle, saveEntity],
  );

  const removeHighlight = useCallback(async () => {
    const popup = highlightPopupRef.current;
    if (!popup) return;
    const { highlight } = popup;
    try {
      await repo.removeHighlight(book.id, highlight.id);
    } catch {
      setNotice(t("No se pudo eliminar el resaltado de la base de datos."));
    }
    commitHighlights(
      highlightsRef.current.filter((entry) => entry.id !== highlight.id),
    );
    void viewRef.current?.deleteAnnotation({ value: highlight.cfiRange });
    highlightPopupRef.current = null;
    setHighlightPopup(null);
  }, [book.id, commitHighlights]);

  const jumpToCfi = useCallback((cfi: string) => {
    navigate(cfi);
    if (!window.matchMedia("(min-width: 768px)").matches) setPanel(null);
  }, [navigate]);

  const clearFocusNote = useCallback(() => setFocusNoteId(null), []);

  const updateSettings = useCallback((patch: Partial<ReaderSettings>) => {
    if (!settingsReadyRef.current) return;
    if (!editBookSettings) {
      setGlobalSettings((current) => ({ ...current, ...patch }));
      return;
    }
    const bookPatch = getBookReaderSettings(patch);
    setBookSettings((current) => ({ ...current, ...bookPatch }));
    const generalPatch = Object.fromEntries(Object.entries(patch).filter(([key]) => !(key in bookPatch)));
    if (Object.keys(generalPatch).length > 0) {
      setGlobalSettings((current) => ({ ...current, ...generalPatch }));
    }
  }, [editBookSettings]);

  const scrubberChapters = useMemo(() => {
    if (!view) return [];
    const fractions = view.getSectionFractions();
    return chapters
      .filter((chapter) => chapter.index > 0 && fractions[chapter.index] !== undefined)
      .map((chapter) => ({ fraction: fractions[chapter.index], title: chapter.title }));
  }, [view, chapters]);

  const chapterPosition = useMemo(() => {
    if (!progress || chapters.length === 0) return null;
    const at = chapters.findIndex((chapter) => chapter.index === progress.chapterIndex);
    return at < 0 ? null : { n: at + 1, total: chapters.length };
  }, [progress, chapters]);

  // Paginación POR SECCIÓN: page es 0-based con sentinela 0 en portada de
  // sección (el índice es el número de página real) y pages incluye las dos
  // sentinela en blanco. Verificado: demo-1 pages=3 → 1 página real.
  const pageLabel = useMemo(() => {
    if (!progress) return "—";
    const real = progress.total - 2;
    const current = progress.current;
    if (!Number.isFinite(real) || !Number.isFinite(current) || real <= 0 || current <= 0) return "—";
    return `p. ${Math.min(current, real)} / ${real}`;
  }, [progress]);

  const remainingPages = settings.chapterRemaining && settings.mode === "paginated" && chapterPosition && progress && progress.current > 0 && progress.total > 2
    ? Math.max(0, progress.total - 2 - progress.current - (spread && settings.columns !== "single" ? 1 : 0))
    : null;
  const displayError = error ?? openError;
  const percent = (progress?.fraction ?? 0) * 100;

  const panelButton = (target: Exclude<Panel, null>, label: string, icon: ReactNode) => (
    <Button
      variant="ghost"
      size="icon"
      title={label}
      aria-label={label}
      aria-pressed={panel === target}
      onClick={(event) => {
        panelTriggerRef.current = event.currentTarget;
        setPanel((current) => (current === target ? null : target));
      }}
      className={cn(
        panel === target &&
          "bg-accent-soft text-accent shadow-[inset_0_0_0_2px_var(--minerva-accent)] hover:bg-accent-soft hover:text-accent",
      )}
    >
      {icon}
    </Button>
  );

  if (unavailable || displayError || !loaded) {
    return (
      <div className="flex h-full min-h-0 flex-1 flex-col">
        <header className="flex items-center gap-2 border-b border-border-subtle bg-surface px-3 py-2">
          <Button variant="ghost" size="icon" onClick={onClose} aria-label={t("Volver a la biblioteca (Esc)")}>
            <ArrowLeft aria-hidden className="h-4 w-4" />
          </Button>
          <h1 className="truncate font-display text-sm font-bold uppercase tracking-[0.06em]">
            {book.title}
          </h1>
        </header>
        <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
          {unavailable ? (
            <>
              <img
                src="/minerva-logo.png"
                alt=""
                aria-hidden
                className="h-16 w-16 object-contain"
              />
              <p className="font-display text-sm font-bold uppercase tracking-[0.08em] text-ink-muted">
                {t("Libro de ejemplo")}
              </p>
              <p className="max-w-sm text-sm leading-relaxed text-ink-muted">
                {language === "en" ? "This sample title is only available in the desktop app. The “Ex libris” and Pruebas_libros test books are served locally and are not redistributed." : <>Este título de la demostración solo está disponible en la aplicación de escritorio. Aquí sí se leen «Ex libris» y los libros de prueba de Pruebas_libros (servidos en local, sin redistribuir).</>}
              </p>
              <Button variant="outline" onClick={onClose}>{t("Volver a la biblioteca")}</Button>
            </>
          ) : displayError ? (
            <>
              <TriangleAlert aria-hidden className="h-8 w-8 text-warning" />
              <p className="font-display text-sm font-bold uppercase tracking-[0.08em] text-ink-muted">
                {t("No se pudo abrir el libro")}
              </p>
              <p className="max-w-sm text-sm leading-relaxed text-ink-muted">{t(displayError)}</p>
              <div className="flex gap-2">
                <Button
                  onClick={() => {
                    setOpenError(null);
                    setAttempt((current) => current + 1);
                  }}
                >
                  {t("Reintentar")}
                </Button>
                <Button variant="outline" onClick={onClose}>{t("Volver")}</Button>
              </div>
            </>
          ) : (
            <>
              <img
                src="/minerva-logo.png"
                alt=""
                aria-hidden
                className="h-14 w-14 animate-pulse object-contain"
              />
              <p className="font-mono text-xs text-ink-muted" role="status">{t("Abriendo libro…")}</p>
            </>
          )}
        </div>
      </div>
    );
  }

  const rtlPages = settings.mode !== "scroll" && loaded.foliateBook.dir === "rtl";
  const overlayChrome = isChromeHidden || focusMode;

  return (
    <div className="relative flex h-full min-h-0 flex-1 flex-col">
      <div
        className={cn(
          "group/chrome z-30 shrink-0",
          overlayChrome && "absolute inset-x-0 top-0",
        )}
      >
        {isChromeHidden && <div aria-hidden className="absolute inset-x-0 top-0 h-5" />}
        <header
          className={cn(
            "assemble flex items-center gap-1 border-b border-border-subtle bg-surface px-2 py-2 motion-reduce:transition-none md:gap-1.5 md:px-3",
            isChromeHidden
              ? "transition-[transform,box-shadow] duration-300 ease-out -translate-y-full group-hover/chrome:translate-y-0 group-hover/chrome:shadow-[0_12px_32px_-16px_var(--minerva-shadow)] group-focus-within/chrome:translate-y-0 group-focus-within/chrome:shadow-[0_12px_32px_-16px_var(--minerva-shadow)]"
              : focusMode
                ? "transition-[transform,box-shadow] duration-300 ease-out translate-y-0 shadow-[0_12px_32px_-16px_var(--minerva-shadow)]"
                : "",
          )}
          style={{ "--assemble-from": "translateY(-12px)" } as CSSProperties}
        >
          <Button variant="ghost" size="icon" onClick={onClose} aria-label={t("Volver a la biblioteca (Esc)")} title={t("Volver a la biblioteca (Esc)")}>
            <ArrowLeft aria-hidden className="h-4 w-4" />
          </Button>
          <div className="min-w-0 flex-1 pl-1">
            <h1 className="truncate font-display text-[13px] font-semibold leading-tight md:text-[15px]" title={book.title}>
              {book.title}
            </h1>
            <p className="truncate text-[11px] leading-tight text-ink-muted">
              {progress?.chapterTitle ?? book.author}
            </p>
          </div>
          <div role="group" aria-label={t("Herramientas de lectura")} className="flex shrink-0 items-center gap-0.5">
            {panelButton("toc", t("Índice"), <List aria-hidden className="h-4 w-4" />)}
            <div className="hidden md:block">
              {panelButton("search", t("Buscar en el libro (Ctrl+F)"), <Search aria-hidden className="h-4 w-4" />)}
            </div>
            {panelButton("notebook", t("Cuaderno (Ctrl+B)"), <NotebookPen aria-hidden className="h-4 w-4" />)}
            <Button variant="ghost" size="icon" title={t("Tipografía y modo de lectura")}
              aria-label={t("Tipografía y modo de lectura")} aria-expanded={typographyOpen}
              onClick={() => setTypographyOpen(true)}>
              <Type aria-hidden className="h-4 w-4" />
            </Button>
            <Button variant="ghost" size="icon" aria-label={t("Tema de lectura")} title={`${t("Tema de lectura")} · ${t(THEME_LABELS[theme])}`}
              aria-expanded={themeOpen} className="hidden md:inline-flex"
              onClick={() => setThemeOpen(true)}>
              {theme === "light" || theme === "sepia" ? <Sun aria-hidden size={16} /> : <Moon aria-hidden size={16} />}
            </Button>
            <Popover className="w-60 p-1.5" render={({ open, toggle }) => (
              <Button ref={moreButtonRef} variant="ghost" size="icon" aria-label={t("Más opciones de lectura")}
                aria-expanded={open} onClick={toggle}>
                <Ellipsis aria-hidden className="h-5 w-5" />
              </Button>
            )}>
              {(close) => {
                const option = (label: string, icon: ReactNode, run: () => void, className?: string) => (
                  <Button variant="ghost" className={cn("w-full justify-start px-2.5 text-ink", className)}
                    onClick={() => { close(); run(); }}>
                    {icon}
                    {label}
                  </Button>
                );
                const showPanel = (target: Exclude<Panel, null>) => {
                  panelTriggerRef.current = moreButtonRef.current;
                  setPanel(target);
                };
                const marked = bookmarks.some((entry) => entry.cfi === progress?.cfi);
                return <>
                  {option(t("Buscar en el libro"), <Search aria-hidden size={16} />, () => showPanel("search"), "md:hidden")}
                  {option(t("Inspector de entidades"), <Users aria-hidden size={16} />, () => showPanel("inspector"))}
                  {option(t(marked ? "Quitar marcador" : "Añadir marcador"), <BookmarkIcon aria-hidden size={16} />, () => void toggleBookmark())}
                  {option(t("Marcadores"), <BookmarkCheck aria-hidden size={16} />, () => showPanel("bookmarks"))}
                  <div className="my-1 border-t border-border-subtle" />
                  {option(t("Tema de lectura"), <Sun aria-hidden size={16} />, () => setThemeOpen(true), "md:hidden")}
                  {option(t(focusMode ? "Salir de concentración" : "Modo concentración"), <Focus aria-hidden size={16} />,
                    () => setFocusMode((current) => !current))}
                  {option(t(isFullscreen ? "Salir de pantalla completa" : "Pantalla completa"),
                    isFullscreen ? <Minimize2 aria-hidden size={16} /> : <Maximize2 aria-hidden size={16} />,
                    toggleFullscreen, "max-md:hidden")}
                  {option(t("Acerca de este libro"), <Info aria-hidden size={16} />, () => setAboutOpen(true))}
                </>;
              }}
            </Popover>
          </div>
        </header>
      </div>

      <div className="flex min-h-0 flex-1">
        <div
          ref={containerRef}
          className="relative min-w-0 flex-1 bg-canvas"
          onClick={(event) => {
            setHighlightPopup(null);
            const config = settingsRef.current;
            const target = event.target as HTMLElement | null;
            if (target?.closest('[role="toolbar"], [role="dialog"], [role="status"], button, a, input')) return;
            const hostRect = containerRef.current?.getBoundingClientRect();
            if (!hostRect || hostRect.width === 0) return;
            const x = (event.clientX - hostRect.left) / hostRect.width;
            if (x > 0.2 && x < 0.8) {
              toggleFocusChrome();
              return;
            }
            if (!config.tapZones) return;
            if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
            const zone = x <= 0.2 ? "left" : x >= 0.8 ? "right" : null;
            if (!zone) return;
            pageTurnAt(zone);
          }}
          onMouseMove={(event) => {
            if (settingsRef.current.focusAid !== "ruler") return;
            const hostRect = containerRef.current?.getBoundingClientRect();
            if (hostRect) setRulerY(event.clientY - hostRect.top);
          }}
        >
          <div
            ref={pageFrameRef}
            className="minerva-page-frame relative isolate mx-auto h-full w-full overflow-hidden"
            style={{
              maxWidth:
                (spread && settings.mode !== "scroll" && settings.columns !== "single"
                  ? READER_TEXT_WIDTH[settings.textWidth] * 2
                  : READER_TEXT_WIDTH[settings.textWidth]) +
                settings.margin * 2,
            }}
          >
            <FoliateView
              book={loaded.foliateBook}
              handlers={handlers}
              onReady={handleReady}
              className="h-full w-full"
            />
          </div>
          {settings.focusAid === "ruler" && rulerY !== null && (
            <div aria-hidden className="pointer-events-none absolute inset-0 z-10">
              <div
                className="absolute inset-x-0 top-0"
                style={{
                  height: Math.max(0, rulerY - settings.fontSize * 1.5),
                  background: "color-mix(in srgb, var(--minerva-canvas) 55%, transparent)",
                }}
              />
              <div
                className="absolute inset-x-0 bottom-0"
                style={{
                  top: rulerY + settings.fontSize * 1.5,
                  background: "color-mix(in srgb, var(--minerva-canvas) 55%, transparent)",
                }}
              />
            </div>
          )}
          {selection && (
            <SelectionToolbar
              selection={selection}
              hasNote={notesState.notes.some(
                (entry) => entry.cfiAnchor === selection.cfi,
              )}
              onHighlight={(color) => void addHighlight(color)}
              onNote={noteFromSelection}
              onRae={() => lookupFromSelection("rae")}
              onMerriamWebster={lookupEnglishDictionaryFromSelection}
              onWiki={() => lookupFromSelection("wiki")}
              onEntity={() => void saveEntityFromSelection()}
              onCopy={() => setNotice(t("Texto copiado al portapapeles"))}
            />
          )}
          {highlightPopup && (
            <HighlightPopup
              popup={highlightPopup}
              hasNote={notesState.notes.some(
                (entry) => entry.cfiAnchor === highlightPopup.highlight.cfiRange,
              )}
              tagSuggestions={tagSuggestions}
              onColor={changeHighlightColor}
              onNote={noteFromHighlight}
              onTags={changeHighlightTags}
              onDelete={() => void removeHighlight()}
            />
          )}
          {noteCard && (
            <div
              className="absolute z-20 -translate-x-1/2"
              style={{
                left: `clamp(136px, ${noteCard.x}px, calc(100% - 136px))`,
                top: noteCard.y + 12,
              }}
              onClick={(event) => event.stopPropagation()}
            >
              <div
                className="assemble w-64 rounded-panel border border-border-subtle bg-surface p-3 shadow-[0_2px_4px_var(--minerva-shadow),0_18px_36px_-18px_var(--minerva-shadow)]"
                style={{ "--assemble-from": "translateY(-6px)" } as CSSProperties}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-accent">
                    <NotebookPen aria-hidden className="h-3 w-3" />
                    {noteCard.notes.length > 1 ? (language === "en" ? `Notes (${noteCard.notes.length})` : `Notas (${noteCard.notes.length})`) : t("Nota")}
                  </span>
                  <button
                    type="button"
                    onClick={() => setNoteCard(null)}
                    aria-label={t("Cerrar nota")}
                    className="inline-flex h-5 w-5 items-center justify-center rounded-control text-ink-muted hover:bg-surface-raised hover:text-ink"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
                <div className="mt-1.5 flex flex-col gap-2">
                  {noteCard.notes.map((entry) => {
                    const text =
                      notePreviewText(parseNoteJson(entry.contentJson)).trim() ||
                      entry.contentMarkdown.trim();
                    return (
                      <p
                        key={entry.id}
                        className={cn(
                          "line-clamp-5 whitespace-pre-wrap text-xs leading-relaxed",
                          text ? "text-ink" : "italic text-ink-muted",
                        )}
                      >
                        {text || t("Nota sin texto")}
                      </p>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const note = noteCard.notes[0];
                    setNoteCard(null);
                    setNotebookTab("notas");
                    setFocusNoteId(note?.id ?? null);
                    setPanel("notebook");
                  }}
                  className="mt-2.5 text-[11px] font-medium text-accent underline-offset-2 hover:underline"
                >
                  Abrir en cuaderno
                </button>
              </div>
            </div>
          )}
          {entityCard && (
            <div
              className="absolute z-20 -translate-x-1/2"
              style={{
                left: `clamp(136px, ${entityCard.x}px, calc(100% - 136px))`,
                top: entityCard.y + 12,
              }}
              onClick={(event) => event.stopPropagation()}
              onMouseEnter={() => {
                entityCardHoverRef.current = true;
              }}
              onMouseLeave={() => {
                entityCardHoverRef.current = false;
              }}
            >
              <div
                className="assemble w-64 rounded-panel border border-border-subtle bg-surface p-3 shadow-[0_2px_4px_var(--minerva-shadow),0_18px_36px_-18px_var(--minerva-shadow)]"
                style={{ "--assemble-from": "translateY(-6px)" } as CSSProperties}
              >
                <div className="flex items-start gap-2.5">
                  {avatarSrc(entityCard.entity.avatarLocalPath) ? (
                    <img
                      src={avatarSrc(entityCard.entity.avatarLocalPath)!}
                      alt={`Avatar de ${entityCard.entity.name}`}
                      className="h-12 w-12 shrink-0 rounded-control object-cover ring-1 ring-border-subtle"
                    />
                  ) : (
                    <span
                      aria-hidden
                      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-control bg-plate font-display text-sm font-bold text-plate-foil"
                    >
                      {entityCard.entity.name
                        .split(/\s+/)
                        .slice(0, 2)
                        .map((word) => word[0]?.toUpperCase() ?? "")
                        .join("") || "?"}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{entityCard.entity.name}</p>
                    <p className="font-mono text-[9px] uppercase tracking-wide text-ink-muted">
                      {ENTITY_TYPE_LABELS[entityCard.entity.entityType]}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEntityCard(null)}
                    aria-label={t("Cerrar tarjeta de entidad")}
                    className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-control text-ink-muted transition-colors hover:bg-surface-raised hover:text-ink"
                  >
                    <X aria-hidden className="h-3.5 w-3.5" />
                  </button>
                </div>
                {entityCard.entity.wikiSummary && (
                  <p className="mt-2 line-clamp-4 text-xs leading-relaxed text-ink-muted">
                    {entityCard.entity.wikiSummary.slice(0, 200)}
                  </p>
                )}
                <Button
                  variant="secondary"
                  size="sm"
                  className="mt-2.5 w-full"
                  onClick={() => {
                    setFocusEntityId(entityCard.entity.id);
                    setPanel("inspector");
                    setEntityCard(null);
                  }}
                >
                  Ver en inspector
                </Button>
              </div>
            </div>
          )}
          {notice && (
            <p
              role="status"
              className="absolute bottom-4 left-1/2 z-20 -translate-x-1/2 rounded-control border border-warning/40 bg-surface px-4 py-2 text-xs text-ink shadow-[0_8px_24px_-12px_var(--minerva-shadow)]"
            >
              {t(notice)}
            </p>
          )}
        </div>

        {panel && (
          <aside
            aria-label={t(PANEL_TITLES[panel])}
            className={cn(
              "assemble fixed inset-0 z-40 flex flex-col bg-surface md:shrink-0 md:border-l md:border-border-subtle",
              panel === "notebook"
                ? "md:relative md:z-40 md:w-[var(--notebook-panel-width)]"
                : "md:static md:z-auto md:w-[360px]",
            )}
            style={{
              "--assemble-from": "translateX(24px)",
              "--notebook-panel-width": `${globalSettings.notebookPanelWidth}px`,
              "--notebook-quote-height": `${globalSettings.notebookQuoteHeight}px`,
              bottom: "var(--minerva-keyboard-inset, 0px)",
            } as CSSProperties}
          >
            <div className="flex items-center justify-between gap-3 border-b border-border-subtle p-4">
              <h2 ref={panelHeadingRef} tabIndex={-1} className="font-display text-sm font-bold uppercase tracking-[0.1em] text-ink-muted">
                {panel === "notebook"
                  ? notebookTab === "notas"
                    ? t("Notas")
                    : t("Cuaderno")
                  : t(PANEL_TITLES[panel])}
              </h2>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setPanel(null)}
                aria-label={`${language === "en" ? "Close" : "Cerrar"} ${t(PANEL_TITLES[panel]).toLowerCase()}`}
                title={t("Cerrar (Esc)")}
              >
                <X aria-hidden className="h-4 w-4" />
              </Button>
            </div>
            {panel === "toc" && (
              <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">
                <TocPanel
                  toc={loaded.foliateBook.toc ?? []}
                  currentHref={progress?.tocHref ?? null}
                  onNavigate={navigate}
                />
              </div>
            )}
            {panel === "search" && view && (
              <SearchPanel
                book={loaded.foliateBook}
                view={view}
                locales={book.language ?? "es"}
                onNavigate={jumpToCfi}
                onSearchState={handleSearchState}
              />
            )}
            {panel === "notebook" && (
              <NotebookPanel
                book={book}
                chapters={chapters}
                currentChapterIndex={progress?.chapterIndex ?? null}
                currentChapterTitle={progress?.chapterTitle ?? null}
                draft={noteDraft}
                onDraftConsumed={() => setNoteDraft(null)}
                onJumpToCfi={jumpToCfi}
                tab={notebookTab}
                onTabChange={setNotebookTab}
                notesState={notesState}
                highlights={highlightsState.highlights}
                tagSuggestions={tagSuggestions}
                onAnnotateHighlight={openNoteForHighlight}
                onOpenNote={openAnchoredNote}
                focusNoteId={focusNoteId}
                onFocusConsumed={clearFocusNote}
              />
            )}
            {panel === "bookmarks" && (
              <BookmarksPanel
                bookmarks={bookmarks}
                onJump={jumpToCfi}
                onDelete={(id) => {
                  void repo
                    .removeBookmark(id)
                    .then(() => setBookmarks((current) => current.filter((entry) => entry.id !== id)))
                    .catch(() => setNotice(t("No se pudo eliminar el marcador.")));
                }}
                onUpdateLabel={(id, label) => {
                  void repo
                    .updateBookmark(id, label)
                    .then(() => {
                      setBookmarks((current) =>
                        current.map((b) => (b.id === id ? { ...b, label } : b)),
                      );
                      setNotice(t("Título de marcador actualizado."));
                    })
                    .catch(() => setNotice(t("No se pudo actualizar el marcador.")));
                }}
              />
            )}
            {panel === "inspector" && (
              <InspectorPanel
                book={book}
                entities={entities}
                status={entitiesStatus}
                save={saveEntity}
                remove={removeEntity}
                lookupRequest={lookupRequest}
                onLookupConsumed={() => setLookupRequest(null)}
                focusEntityId={focusEntityId}
                onFocusConsumed={() => setFocusEntityId(null)}
                onOpenArticle={openArticle}
              />
            )}
          </aside>
        )}
      </div>

      {articleRequest && (
        <ArticleWindow
          request={articleRequest}
          onClose={() => setArticleRequest(null)}
          onSaveSelection={saveArticleSelection}
          onExpandConcept={expandArticleConcept}
          onOpenExternal={handleExternalLink}
        />
      )}

      {footnote && (
        <FootnoteWindow
          detail={footnote}
          settings={settings}
          onClose={() => setFootnote(null)}
          onNavigate={(href) => {
            setFootnote(null);
            navigate(href);
          }}
          onOpenExternal={handleExternalLink}
        />
      )}

      {imageViewer && (
        <ImageWindow
          src={imageViewer.src}
          alt={imageViewer.alt}
          onClose={() => setImageViewer(null)}
        />
      )}

      {themeOpen && (
        <ThemeModal
          theme={theme}
          auto={auto}
          onSelect={onThemeChange}
          onAutoChange={onAutoChange}
          onClose={() => setThemeOpen(false)}
        />
      )}

      {typographyOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          onClick={() => setTypographyOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t("Tipografía y modo de lectura")}
            onClick={(event) => event.stopPropagation()}
            className="assemble flex max-h-[86vh] w-full max-w-sm flex-col overflow-hidden rounded-panel border border-border-strong bg-surface shadow-[0_24px_64px_-24px_var(--minerva-shadow)]"
            style={{ "--assemble-from": "translateY(16px)" } as CSSProperties}
          >
            <div className="flex items-center justify-between gap-3 border-b border-border-subtle p-4">
              <h2 className="font-display text-sm font-bold uppercase tracking-[0.1em] text-ink-muted">
                {t("Tipografía y lectura")}
              </h2>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setTypographyOpen(false)}
                aria-label={t("Cerrar tipografía")}
                title={t("Cerrar (Esc)")}
              >
                <X aria-hidden className="h-4 w-4" />
              </Button>
            </div>
            <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto p-4">
              <TypographyPopover
                settings={editBookSettings ? settings : globalSettings}
                editBookSettings={editBookSettings}
                onEditBookSettings={setEditBookSettings}
                hasBookSettings={Object.keys(bookSettings).length > 0}
                onResetBookSettings={() => setBookSettings({})}
                onChange={updateSettings}
                focusMode={focusMode}
                onToggleFocus={setFocusMode}
              />
            </div>
          </div>
        </div>
      )}

      {aboutOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          onClick={() => setAboutOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t("Acerca de este libro")}
            onClick={(event) => event.stopPropagation()}
            className="assemble flex max-h-[86vh] w-full max-w-sm flex-col overflow-hidden rounded-panel border border-border-strong bg-surface shadow-[0_24px_64px_-24px_var(--minerva-shadow)]"
            style={{ "--assemble-from": "translateY(16px)" } as CSSProperties}
          >
            <div className="flex items-center justify-between gap-3 border-b border-border-subtle p-4">
              <h2 className="font-display text-sm font-bold uppercase tracking-[0.1em] text-ink-muted">
                {t("Acerca de este libro")}
              </h2>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setAboutOpen(false)}
                aria-label={t("Cerrar acerca de")}
                title={t("Cerrar (Esc)")}
              >
                <X aria-hidden className="h-4 w-4" />
              </Button>
            </div>
            <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto p-4">
              <AboutPopover
                book={book}
                onDelete={onDelete}
                onProgressReset={handleProgressReset}
              />
            </div>
          </div>
        </div>
      )}

      <div
        className={cn(
          "group/foot z-30 shrink-0",
          overlayChrome && "absolute inset-x-0 bottom-0",
        )}
      >
        {isChromeHidden && <div aria-hidden className="absolute inset-x-0 bottom-0 h-5" />}
        <footer
          className={cn(
            "flex items-center gap-3 border-t border-border-subtle bg-surface px-4 py-1.5 motion-reduce:transition-none",
            isChromeHidden
              ? "transition-[transform,box-shadow] duration-300 ease-out translate-y-full group-hover/foot:translate-y-0 group-hover/foot:shadow-[0_-12px_32px_-16px_var(--minerva-shadow)] group-focus-within/foot:translate-y-0 group-focus-within/foot:shadow-[0_-12px_32px_-16px_var(--minerva-shadow)]"
              : focusMode
                ? "transition-[transform,box-shadow] duration-300 ease-out translate-y-0 shadow-[0_-12px_32px_-16px_var(--minerva-shadow)]"
                : "",
          )}
        >
          <span className="w-10 shrink-0 font-display text-sm font-semibold tabular-nums text-accent">
            {formatPercent(percent)}
          </span>
          <ProgressScrubber
            fraction={progress?.fraction ?? 0}
            chapters={scrubberChapters}
            disabled={!view || !progress}
            onSeek={navigate}
          />
          <span className="hidden shrink-0 text-right font-mono text-[11px] tabular-nums text-ink-muted sm:block">
          {chapterPosition ? (language === "en" ? `Ch. ${chapterPosition.n} of ${chapterPosition.total}` : `Cap. ${chapterPosition.n} de ${chapterPosition.total}`) : "—"}
          </span>
          {remainingPages !== null && (
            <span className="shrink-0 text-xs text-ink-muted" title={t("Páginas aproximadas hasta el final del capítulo")}>
              {remainingPages === 0 ? t("Fin del capítulo") : (language === "en" ? `≈ ${remainingPages} pages left` : `≈ ${remainingPages} p. restantes`)}
            </span>
          )}
          {settings.footerPages && settings.mode !== "scroll" && (
            <span className="hidden shrink-0 font-mono text-[11px] tabular-nums text-ink-muted md:block">
              {pageLabel}
            </span>
          )}
          {returnCfi && (
            <Button variant="ghost" size="icon" className="size-9 shrink-0"
              aria-label={t("Volver al punto de lectura")} title={t("Volver al punto de lectura")}
              onClick={() => navigate(returnCfi, false)}>
              <Undo2 aria-hidden size={18} />
            </Button>
          )}
          <div role="group" aria-label={t("Cambiar página")} className="flex shrink-0 items-center border-l border-border-subtle pl-1 md:pl-2">
            <Button variant="ghost" size="icon" className="size-9" disabled={!view}
              aria-label={t(rtlPages ? "Avanzar" : "Retroceder")}
              title={t(rtlPages ? "Avanzar" : "Retroceder")} onClick={() => pageTurnAt("left")}>
              <ChevronLeft aria-hidden size={18} />
            </Button>
            <Button variant="ghost" size="icon" className="size-9" disabled={!view}
              aria-label={t(rtlPages ? "Retroceder" : "Avanzar")}
              title={t(rtlPages ? "Retroceder" : "Avanzar")} onClick={() => pageTurnAt("right")}>
              <ChevronRight aria-hidden size={18} />
            </Button>
          </div>
        </footer>
      </div>
    </div>
  );
}
