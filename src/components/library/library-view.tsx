/**
 * Minerva — biblioteca como estantería: rejilla uniforme de tarjetas a
 * tamaño de libro (portada real del EPUB arriba, ficha debajo), en el orden
 * elegido en la cabecera. Estados de carga, error, biblioteca vacía y
 * búsqueda sin resultados con voz propia de la marca.
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { CSSProperties, ReactNode } from "react";
import {
  ArrowRight,
  BookPlus,
  Check,
  Folder,
  FolderPlus,
  LayoutGrid,
  List,
  Pencil,
  SearchX,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";

import { Button } from "../ui/button";
import { Progress } from "../ui/progress";
import { CoverPlate } from "./cover-plate";
import { cn } from "../../lib/utils";
import { useCoverUrl } from "../../lib/covers";
import { formatDuration, formatPercent, formatSize } from "../../lib/format";
import * as repo from "../../lib/sync/repo";
import type { LibraryStatus } from "../../hooks/useLibrary";
import type { BookWithProgress, ReadingStats, Shelf } from "../../types";
import { useLanguage } from "../../lib/language";

const VIEW_KEY = "minerva.library-view.v1";

type ViewMode = "grid" | "list";

function readStoredView(): ViewMode {
  try {
    return localStorage.getItem(VIEW_KEY) === "list" ? "list" : "grid";
  } catch {
    return "grid";
  }
}

export interface LibraryStats {
  total: number;
  reading: number;
  done: number;
}

export interface LibraryViewProps {
  /** Entrada escalonada solo en la primera pintura (la decide App). */
  animateEntry?: boolean;
  books: BookWithProgress[];
  stats: LibraryStats;
  status: LibraryStatus;
  error: string | null;
  query: string;
  selectedId: string | null;
  onSelect: (book: BookWithProgress) => void;
  onDeleteBook: (book: BookWithProgress) => void;
  allBooks: BookWithProgress[];
  shelves: Shelf[];
  shelfFilter: string;
  onShelfFilter: (value: string) => void;
  onCreateShelf: (name: string) => Promise<Shelf>;
  onRenameShelf: (shelfId: string, name: string) => Promise<void>;
  onDeleteShelf: (shelfId: string) => Promise<void>;
  onAssignShelf: (bookId: string, shelfId: string | null) => Promise<void>;
  onImport: () => void;
  importing: boolean;
  onClearQuery: () => void;
  onRetry: () => void;
}

/** Lomo y brillo de encuadernación sobre la portada: la hace objeto, no imagen. */
function Binding() {
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute inset-0 rounded-[3px] bg-[linear-gradient(90deg,rgba(0,0,0,0.28)_0,rgba(0,0,0,0.06)_3%,rgba(255,255,255,0.16)_4.5%,transparent_9%,transparent_92%,rgba(0,0,0,0.12)_100%)] shadow-[inset_0_0_0_1px_rgba(0,0,0,0.08)]"
    />
  );
}

const coverShadow =
  "shadow-[0_1px_2px_var(--minerva-shadow),0_10px_22px_-10px_var(--minerva-shadow)]";

function Cover({ book, className }: { book: BookWithProgress; className?: string }) {
  const url = useCoverUrl(book);
  return (
    <div className={cn("relative aspect-[2/3] w-full overflow-hidden rounded-[3px] bg-surface-raised", className)}>
      {url ? (
        <img
          src={url}
          alt={`Portada de ${book.title}`}
          className="h-full w-full object-cover"
        />
      ) : (
        <CoverPlate book={book} className="h-full w-full" />
      )}
      <Binding />
    </div>
  );
}

function relativeOpened(iso: string | null, language: "en" | "es" = "es"): string | null {
  if (!iso) return null;
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return null;
  const days = Math.floor((Date.now() - then) / 86_400_000);
  const locale = language === "en" ? "en-US" : "es-ES";
  if (days <= 0) return language === "en" ? "Today" : "Hoy";
  if (days === 1) return language === "en" ? "Yesterday" : "Ayer";
  if (days < 30) return language === "en" ? `${days} days ago` : `Hace ${days} días`;
  return new Date(iso).toLocaleDateString(locale, { day: "numeric", month: "short" });
}

function ShelfMenu({
  book,
  shelves,
  onAssign,
  inline = false,
}: {
  book: BookWithProgress;
  shelves: Shelf[];
  onAssign: (bookId: string, shelfId: string | null) => void;
  inline?: boolean;
}) {
  const { t, language } = useLanguage();
  const [open, setOpen] = useState(false);
  const shelf = shelves.find((entry) => entry.id === book.shelfId) ?? null;

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-label={t(`Estantería de ${book.title}`)}
        aria-expanded={open}
        aria-haspopup="dialog"
        title={shelf ? (t("Estantería") + `: ${shelf.name}`) : t("Mover a una estantería")}
        className={cn(
          "inline-flex h-8 items-center gap-1.5 rounded-control border px-2 font-mono text-[10px] uppercase tracking-wide transition-colors",
          inline
            ? "border-border-strong bg-surface text-ink-muted hover:text-accent"
            : "border-border-strong/60 bg-surface/90 text-ink-muted backdrop-blur hover:text-accent",
          open && "text-accent",
        )}
      >
        <Folder aria-hidden className="h-3.5 w-3.5" />
        {inline && (shelf?.name ?? "Estantería")}
      </button>
      {open &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
            onClick={() => setOpen(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={t(`Estantería de ${book.title}`)}
              className="assemble flex w-full max-w-sm flex-col rounded-panel border border-border-strong bg-surface p-4 shadow-[0_24px_64px_-24px_var(--minerva-shadow)]"
              style={{ "--assemble-from": "translateY(12px)" } as CSSProperties}
              onClick={(event) => event.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="font-display text-xs font-bold uppercase tracking-[0.1em] text-ink-muted">
                    {t("Estantería")}
                  </h2>
                  <p className="mt-1 line-clamp-2 text-sm font-medium text-ink">{book.title}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label={t("Cerrar estantería")}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-control text-ink-muted transition-colors hover:bg-surface-raised hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <X aria-hidden className="h-4 w-4" />
                </button>
              </div>

              <div
                role="menu"
                aria-label={`${language === "en" ? "Move" : "Mover"} ${book.title} ${language === "en" ? "to a shelf" : "a una estantería"}`}
                className="mt-3 flex flex-col gap-1"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onAssign(book.id, null);
                    setOpen(false);
                  }}
                  className="flex h-9 items-center gap-2 rounded-control px-2.5 text-left text-xs text-ink-muted transition-colors hover:bg-surface-raised hover:text-ink"
                >
                  {t("Sin estantería")}
                  {!book.shelfId && <Check aria-hidden className="ml-auto h-3.5 w-3.5 text-accent" />}
                </button>
                {shelves.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onAssign(book.id, entry.id);
                      setOpen(false);
                    }}
                    className="flex h-9 items-center gap-2 rounded-control px-2.5 text-left text-xs text-ink transition-colors hover:bg-surface-raised"
                  >
                    <Folder aria-hidden className="h-3.5 w-3.5 text-ink-muted" />
                    <span className="truncate">{entry.name}</span>
                    {book.shelfId === entry.id && (
                      <Check aria-hidden className="ml-auto h-3.5 w-3.5 text-accent" />
                    )}
                  </button>
                ))}
                {shelves.length === 0 && (
                  <p className="px-2.5 py-1 text-[11px] leading-snug text-ink-muted">
                    {t("Crea una estantería arriba para organizar.")}
                  </p>
                )}
              </div>

              <div className="mt-3 flex justify-end">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="inline-flex h-8 items-center rounded-control px-3 text-xs font-medium text-ink-muted transition-colors hover:bg-surface-raised hover:text-ink"
                >
                  {language === "en" ? "Close" : "Cerrar"}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}

/** Pieza protagonista: el libro que estás leyendo, a lo grande, con un solo gesto. */
function Spotlight({
  animateEntry,
  book,
  reading,
  stats,
  shelves,
  onOpen,
  onAssign,
  onDelete,
}: {
  animateEntry: boolean;
  book: BookWithProgress;
  reading: ReadingStats | null;
  stats: LibraryStats;
  shelves: Shelf[];
  onOpen: (book: BookWithProgress) => void;
  onAssign: (bookId: string, shelfId: string | null) => void;
  onDelete: (book: BookWithProgress) => void;
}) {
  const { t, language } = useLanguage();
  const started = book.percentage > 0;
  const when = relativeOpened(book.lastOpenedAt, language);
  const [confirming, setConfirming] = useState(false);
  return (
    <section
      aria-label={t(started ? "Continuar leyendo" : "Empezar a leer")}
      className={cn(
        "relative overflow-hidden rounded-panel border border-border-subtle bg-surface shadow-[0_1px_2px_var(--minerva-shadow),0_24px_48px_-32px_var(--minerva-shadow)]",
        animateEntry && "assemble",
      )}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-foil to-transparent opacity-70"
      />
      <div className="flex flex-col gap-5 p-5 sm:flex-row sm:items-center sm:gap-8 sm:p-7">
        <button
          type="button"
          onClick={() => onOpen(book)}
          aria-label={t(`Abrir ${book.title}`)}
          className={cn(
            "mx-auto w-36 shrink-0 rounded-[3px] transition-transform duration-300 ease-out hover:-translate-y-1 hover:rotate-[-1deg] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface sm:mx-0 sm:w-44",
            coverShadow,
          )}
        >
          <Cover book={book} />
        </button>

        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <p className="text-xs font-medium text-accent">
            {t(started ? "Continúa donde lo dejaste" : when ? "Tu última lectura" : "Tu próxima lectura")}
            {when ? <span className="font-normal text-ink-muted"> · {when}</span> : null}
          </p>
          <div>
            <h2 className="font-display text-2xl font-semibold leading-tight tracking-[0.03em] [text-wrap:balance] sm:text-[1.75rem]">
              {book.title}
            </h2>
            <p className="mt-1 text-sm text-ink-muted">{book.author ?? t("Autor desconocido")}</p>
          </div>

          {started && (
            <div className="max-w-md">
              <div className="mb-1.5 flex items-baseline justify-between gap-3 text-xs">
                <span className="line-clamp-1 text-ink-muted">
                  {book.chapterTitle ?? t("En curso")}
                </span>
                <span className="font-mono tabular-nums text-ink">{formatPercent(book.percentage)}</span>
              </div>
              <Progress value={book.percentage} />
              {reading && reading.totalSeconds > 0 && (
                <p className="mt-1 font-mono text-[10px] tabular-nums text-ink-muted">
                  {formatDuration(reading.totalSeconds)} {language === "en" ? "read" : "leídos"} · {reading.sessions}{" "}
                  {t(reading.sessions === 1 ? "sesión" : "sesiones")}
                </p>
              )}
            </div>
          )}

          <div className="mt-1 flex flex-wrap items-center gap-2">
            <Button size="lg" onClick={() => onOpen(book)}>
              {t(started ? "Continuar leyendo" : "Empezar a leer")}
              <ArrowRight aria-hidden className="h-4 w-4" />
            </Button>
            <ShelfMenu
              book={book}
              shelves={shelves}
              onAssign={onAssign}
              inline
            />
            <Button
              variant={confirming ? "danger" : "outline"}
              size="lg"
              onClick={() => {
                if (confirming) onDelete(book);
                else setConfirming(true);
              }}
              onBlur={() => setConfirming(false)}
              aria-label={
                confirming ? t(`Confirmar eliminación de ${book.title}`) : t(`Eliminar ${book.title}`)
              }
              title={t(confirming ? "Pulsa de nuevo para eliminar" : "Eliminar de la biblioteca")}
            >
              <Trash2 aria-hidden className="h-4 w-4" />
              {t(confirming ? "¿Eliminar?" : "Eliminar")}
            </Button>
          </div>
        </div>

        <dl className="hidden shrink-0 self-stretch border-l border-border-subtle pl-8 lg:flex lg:flex-col lg:justify-center lg:gap-5">
          {(
            [
              [t("En la estantería"), stats.total],
              [t("En lectura"), stats.reading],
              [t("Terminados"), stats.done],
            ] as const
          ).map(([label, value]) => (
            <div key={label} className="flex items-baseline gap-3">
              <dd className="w-10 text-right font-display text-3xl font-semibold tabular-nums leading-none text-ink">
                {value}
              </dd>
              <dt className="text-xs text-ink-muted">{label}</dt>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

function ShelfBar({
  books,
  shelves,
  filter,
  onFilter,
  onCreate,
  onRename,
  onDelete,
}: {
  books: BookWithProgress[];
  shelves: Shelf[];
  filter: string;
  onFilter: (value: string) => void;
  onCreate: (name: string) => Promise<Shelf>;
  onRename: (shelfId: string, name: string) => Promise<void>;
  onDelete: (shelfId: string) => Promise<void>;
}) {
  const { t, language } = useLanguage();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameName, setRenameName] = useState("");
  const [menuShelfId, setMenuShelfId] = useState<string | null>(null);
  const pressTimer = useRef(0);

  const startLongPress = (shelfId: string) => {
    window.clearTimeout(pressTimer.current);
    // Pulsación larga (táctil): abre el menú de la estantería.
    pressTimer.current = window.setTimeout(() => setMenuShelfId(shelfId), 550);
  };
  const cancelLongPress = () => window.clearTimeout(pressTimer.current);
  const [error, setError] = useState<string | null>(null);
  const unshelved = books.filter((book) => !book.shelfId).length;

  const pill = (active: boolean) =>
    cn(
      "inline-flex h-8 items-center gap-1.5 rounded-control px-2.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
      active
        ? "bg-accent text-accent-contrast"
        : "bg-surface-raised text-ink-muted hover:text-ink",
    );

  async function submit() {
    const trimmed = name.trim();
    if (!trimmed) {
      setCreating(false);
      return;
    }
    try {
      const shelf = await onCreate(trimmed);
      setName("");
      setCreating(false);
      setError(null);
      onFilter(shelf.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("No se pudo crear la estantería."));
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="mr-1 font-mono text-[10px] uppercase tracking-wide text-ink-muted">
        {t("Estanterías")}
      </span>
      <button type="button" onClick={() => onFilter("all")} aria-pressed={filter === "all"} className={pill(filter === "all")}>
        {t("Todas")}
        <span className="font-mono text-[10px] tabular-nums opacity-70">{books.length}</span>
      </button>
      {unshelved > 0 && (
        <button type="button" onClick={() => onFilter("none")} aria-pressed={filter === "none"} className={pill(filter === "none")}>
          {t("Sin estantería")}
          <span className="font-mono text-[10px] tabular-nums opacity-70">{unshelved}</span>
        </button>
      )}
      {shelves.map((shelf) => {
        const count = books.filter((book) => book.shelfId === shelf.id).length;
        const active = filter === shelf.id;
        if (renamingId === shelf.id) {
          return (
            <form
              key={shelf.id}
              className="flex items-center gap-1"
              onSubmit={(event) => {
                event.preventDefault();
                void onRename(shelf.id, renameName)
                  .then(() => setRenamingId(null))
                  .catch((cause: unknown) =>
                    setError(
                      cause instanceof Error ? cause.message : t("No se pudo renombrar."),
                    ),
                  );
              }}
            >
              <input
                autoFocus
                value={renameName}
                onChange={(event) => setRenameName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    setRenamingId(null);
                    setError(null);
                  }
                }}
                aria-label={`${language === "en" ? "New name for shelf" : "Nuevo nombre para la estantería"} ${shelf.name}`}
                className="h-7 w-40 rounded-control border border-border-strong bg-surface px-2 text-[11px] outline-none focus-visible:ring-2 focus-visible:ring-accent"
              />
              <button
                type="submit"
                aria-label={t("Guardar nombre")}
                className="inline-flex h-7 w-7 items-center justify-center rounded-control bg-accent text-accent-contrast"
              >
                <Check aria-hidden className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setRenamingId(null)}
                aria-label={t("Cancelar renombrado")}
                className="inline-flex h-7 w-7 items-center justify-center rounded-control text-ink-muted hover:bg-surface-raised hover:text-ink"
              >
                <X aria-hidden className="h-3 w-3" />
              </button>
            </form>
          );
        }
        return (
          <span
            key={shelf.id}
            className="relative inline-flex items-center"
            onContextMenu={(event) => {
              event.preventDefault();
              setMenuShelfId(shelf.id);
            }}
          >
            <button
              type="button"
              onClick={() => onFilter(shelf.id)}
              onPointerDown={() => startLongPress(shelf.id)}
              onPointerUp={cancelLongPress}
              onPointerLeave={cancelLongPress}
              onPointerCancel={cancelLongPress}
              aria-pressed={active}
              className={pill(active)}
            >
              <Folder aria-hidden className="h-3 w-3" />
              {shelf.name}
              <span className="font-mono text-[10px] tabular-nums opacity-70">{count}</span>
            </button>
            {menuShelfId === shelf.id && (
              <>
                <div className="fixed inset-0 z-20" onClick={() => setMenuShelfId(null)} />
                <div
                  role="menu"
                  aria-label={`${language === "en" ? "Shelf options" : "Opciones de la estantería"} ${shelf.name}`}
                  className="absolute left-0 top-full z-30 mt-1 flex w-52 flex-col gap-0.5 rounded-panel border border-border-strong bg-surface p-1 shadow-[0_12px_32px_-12px_var(--minerva-shadow)]"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuShelfId(null);
                      setRenamingId(shelf.id);
                      setRenameName(shelf.name);
                    }}
                    className="flex h-8 items-center gap-2 rounded-control px-2 text-left text-xs text-ink transition-colors hover:bg-surface-raised"
                  >
                    <Pencil aria-hidden className="h-3.5 w-3.5 text-ink-muted" />
                    {t("Renombrar")}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuShelfId(null);
                      void onDelete(shelf.id);
                    }}
                    className="flex h-8 items-center gap-2 rounded-control px-2 text-left text-xs text-danger transition-colors hover:bg-danger/10"
                  >
                    <Trash2 aria-hidden className="h-3.5 w-3.5" />
                    {t("Eliminar estantería")}
                  </button>
                  <p className="px-2 pb-1 pt-0.5 text-[10px] leading-snug text-ink-muted">
                    {t("Los libros quedan sin estantería.")}
                  </p>
                </div>
              </>
            )}
          </span>
        );
      })}
      {creating ? (
        <form
          className="flex items-center gap-1"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <input
            autoFocus
            value={name}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                setCreating(false);
                setName("");
                setError(null);
              }
            }}
            placeholder={t("Nombre…")}
            aria-label={t("Nombre de la nueva estantería")}
            className="h-7 w-32 rounded-control border border-border-strong bg-surface px-2 text-[11px] outline-none focus-visible:ring-2 focus-visible:ring-accent"
          />
          <button
            type="submit"
            aria-label={t("Crear estantería")}
            className="inline-flex h-7 w-7 items-center justify-center rounded-control bg-accent text-accent-contrast"
          >
            <Check aria-hidden className="h-3.5 w-3.5" />
          </button>
        </form>
      ) : (
        <button
          type="button"
          onClick={() => setCreating(true)}
          className="inline-flex h-8 items-center gap-1 rounded-control border border-dashed border-border-strong px-2 text-[11px] text-ink-muted transition-colors hover:text-ink"
        >
          <FolderPlus aria-hidden className="h-3.5 w-3.5" />
          {t("Nueva estantería")}
        </button>
      )}
      {error && (
        <span role="alert" className="text-[11px] text-danger">
          {error}
        </span>
      )}
    </div>
  );
}

function BookCell({
  animateEntry,
  book,
  seconds,
  shelves,
  selected,
  delay,
  onSelect,
  onDelete,
  onAssign,
}: {
  animateEntry: boolean;
  book: BookWithProgress;
  seconds: number;
  shelves: Shelf[];
  selected: boolean;
  delay: number;
  onSelect: (book: BookWithProgress) => void;
  onDelete: (book: BookWithProgress) => void;
  onAssign: (bookId: string, shelfId: string | null) => void;
}) {
  const { t } = useLanguage();
  const [confirming, setConfirming] = useState(false);
  const shelf = shelves.find((entry) => entry.id === book.shelfId) ?? null;
  const started = book.percentage > 0;
  return (
    <div className="group/book relative">
      <button
        type="button"
        onClick={() => onSelect(book)}
        aria-label={t(`Abrir ${book.title}`)}
        className={cn(
          "flex w-full flex-col gap-2.5 rounded-[3px] text-left outline-none",
          animateEntry && "assemble",
          "focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-4 focus-visible:ring-offset-canvas",
          selected && "ring-2 ring-accent ring-offset-4 ring-offset-canvas",
        )}
        style={
          animateEntry
            ? ({ "--assemble-delay": `${delay}ms` } as CSSProperties)
            : undefined
        }
      >
        <span
          className={cn(
            "relative block transition-[transform,box-shadow] duration-300 ease-out group-hover/book:-translate-y-1.5",
            coverShadow,
            "group-hover/book:shadow-[0_2px_4px_var(--minerva-shadow),0_22px_30px_-14px_var(--minerva-shadow)]",
          )}
        >
          <Cover book={book} />
          {started && (
            <span
              aria-hidden
              className="absolute inset-x-0 bottom-0 h-1 bg-black/25"
            >
              <span
                className="block h-full bg-foil"
                style={{ width: `${Math.min(100, book.percentage)}%` }}
              />
            </span>
          )}
        </span>

        <span className="flex flex-col gap-0.5 px-0.5">
          <span className="line-clamp-2 font-display text-[12px] font-semibold leading-snug tracking-[0.04em]">
            {book.title}
          </span>
          <span className="line-clamp-1 text-xs text-ink-muted">
            {book.author ?? t("Autor desconocido")}
          </span>
          <span className="font-mono text-[10px] tabular-nums text-ink-muted">
            {started ? `${formatPercent(book.percentage)} ${t("leído")}` : t("Sin empezar")}
            {" · "}
            {formatSize(book.fileSizeBytes)}
            {seconds > 0 && ` · ${formatDuration(seconds)}`}
          </span>
          {shelf && (
            <span className="inline-flex items-center gap-1 self-start rounded-control bg-accent-soft px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wide text-accent">
              <Folder aria-hidden className="h-2.5 w-2.5" />
              {shelf.name}
            </span>
          )}
        </span>
      </button>

      <button
        type="button"
        onClick={() => {
          if (confirming) onDelete(book);
          else setConfirming(true);
        }}
        onBlur={() => setConfirming(false)}
        onMouseLeave={() => setConfirming(false)}
        aria-label={
          confirming ? t(`Confirmar eliminación de ${book.title}`) : t(`Eliminar ${book.title}`)
        }
        title={t(confirming ? "Pulsa de nuevo para eliminar" : "Eliminar de la biblioteca")}
        className={cn(
          // Retirada instantánea (duration-0) y entrada breve: así el aparato
          // del libro que se abandona no se queda fundiéndose sobre la portada
          // siguiente mientras el nuevo aparece.
          "absolute right-2 top-2 z-10 inline-flex h-8 items-center gap-1 rounded-control border px-2 font-mono text-[10px] backdrop-blur transition-[opacity,color,background-color,border-color] duration-0 focus-visible:opacity-100",
          confirming
            ? "border-danger/40 bg-danger/90 text-white opacity-100"
            : "border-border-strong/60 bg-surface/90 text-ink-muted opacity-0 hover:border-danger/40 hover:text-danger group-hover/book:opacity-100 group-hover/book:duration-100 max-md:opacity-100",
        )}
      >
        <Trash2 aria-hidden className="h-3.5 w-3.5" />
        {confirming && t("¿Eliminar?")}
      </button>

      <div className="absolute left-2 top-2 z-10 opacity-0 transition-opacity duration-0 focus-within:opacity-100 group-hover/book:opacity-100 group-hover/book:duration-100 max-md:opacity-100">
        <ShelfMenu book={book} shelves={shelves} onAssign={onAssign} />
      </div>
    </div>
  );
}

/** Fila de la vista lista: mismos datos y acciones que la tarjeta. */
function BookRow({
  animateEntry,
  book,
  seconds,
  shelves,
  delay,
  onSelect,
  onDelete,
  onAssign,
}: {
  animateEntry: boolean;
  book: BookWithProgress;
  seconds: number;
  shelves: Shelf[];
  delay: number;
  onSelect: (book: BookWithProgress) => void;
  onDelete: (book: BookWithProgress) => void;
  onAssign: (bookId: string, shelfId: string | null) => void;
}) {
  const { t, language } = useLanguage();
  const [confirming, setConfirming] = useState(false);
  const shelf = shelves.find((entry) => entry.id === book.shelfId) ?? null;
  const when = relativeOpened(book.lastOpenedAt, language);
  return (
    <li
      className={cn(
        "relative flex items-center gap-3 rounded-panel border border-border-subtle bg-surface p-3 sm:gap-4",
        animateEntry && "assemble",
      )}
      style={
        animateEntry
          ? ({ "--assemble-delay": `${delay}ms` } as CSSProperties)
          : undefined
      }
    >
      <button
        type="button"
        onClick={() => onSelect(book)}
        aria-label={t(`Abrir ${book.title}`)}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-control text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:gap-4"
      >
        <span className="w-12 shrink-0">
          <Cover book={book} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="line-clamp-1 font-display text-[13px] font-semibold leading-snug tracking-[0.04em]">
            {book.title}
          </span>
          <span className="line-clamp-1 text-xs text-ink-muted">
            {book.author ?? t("Autor desconocido")}
          </span>
          <span className="font-mono text-[10px] tabular-nums text-ink-muted">
            {book.percentage > 0 ? `${formatPercent(book.percentage)} ${t("leído")}` : t("Sin empezar")}
            {seconds > 0 && ` · ${formatDuration(seconds)}`}
            {when && ` · ${when}`}
          </span>
        </span>
        <span className="hidden w-32 shrink-0 sm:block">
          <Progress value={book.percentage} />
        </span>
        {shelf && (
          <span className="hidden shrink-0 items-center gap-1 rounded-control bg-accent-soft px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wide text-accent md:inline-flex">
            <Folder aria-hidden className="h-2.5 w-2.5" />
            {shelf.name}
          </span>
        )}
      </button>
      <div className="flex shrink-0 items-center gap-1.5">
        <ShelfMenu book={book} shelves={shelves} onAssign={onAssign} />
        <button
          type="button"
          onClick={() => {
            if (confirming) onDelete(book);
            else setConfirming(true);
          }}
          onBlur={() => setConfirming(false)}
          aria-label={
            confirming ? t(`Confirmar eliminación de ${book.title}`) : t(`Eliminar ${book.title}`)
          }
          title={t(confirming ? "Pulsa de nuevo para eliminar" : "Eliminar de la biblioteca")}
          className={cn(
            "inline-flex h-8 items-center gap-1 rounded-control border px-2 font-mono text-[10px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
            confirming
              ? "border-danger/40 bg-danger/90 text-white"
              : "border-border-strong/60 bg-surface text-ink-muted hover:border-danger/40 hover:text-danger",
          )}
        >
          <Trash2 aria-hidden className="h-3.5 w-3.5" />
          {t(confirming ? "¿Eliminar?" : "Eliminar")}
        </button>
      </div>
    </li>
  );
}

function Skeleton() {
  const { t } = useLanguage();
  return (
    <div
      aria-busy
      className="grid grid-cols-2 gap-x-5 gap-y-8 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6"
    >
      <span className="sr-only">{t("Cargando biblioteca…")}</span>
      {Array.from({ length: 12 }, (_, i) => (
        <div key={i} className="flex flex-col gap-2">
          <div className="aspect-[2/3] animate-pulse rounded-panel bg-surface-raised" />
          <div className="h-3 animate-pulse rounded-control bg-surface-raised" />
          <div className="h-3 w-2/3 animate-pulse rounded-control bg-surface-raised" />
        </div>
      ))}
    </div>
  );
}

function CenteredState({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-full min-h-[320px] flex-col items-center justify-center gap-4 px-6 text-center">
      {children}
    </div>
  );
}

export function LibraryView({
  animateEntry = true,
  books,
  stats,
  status,
  error,
  query,
  selectedId,
  onSelect,
  onDeleteBook,
  allBooks,
  shelves,
  shelfFilter,
  onShelfFilter,
  onCreateShelf,
  onRenameShelf,
  onDeleteShelf,
  onAssignShelf,
  onImport,
  importing,
  onClearQuery,
  onRetry,
}: LibraryViewProps) {
  const { t, language } = useLanguage();
  const [viewMode, setViewMode] = useState<ViewMode>(readStoredView);
  const [readingStats, setReadingStats] = useState<Record<string, ReadingStats>>({});
  useEffect(() => {
    let cancelled = false;
    void repo
      .listReadingStats()
      .then((list) => {
        if (!cancelled) {
          setReadingStats(Object.fromEntries(list.map((entry) => [entry.bookId, entry])));
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [books]);
  const changeView = (mode: ViewMode) => {
    setViewMode(mode);
    try {
      localStorage.setItem(VIEW_KEY, mode);
    } catch {
      // Sin persistencia: la vista solo vive en esta sesión.
    }
  };
  const secondsFor = (bookId: string) => readingStats[bookId]?.totalSeconds ?? 0;

  if (status === "loading" || status === "idle") return <Skeleton />;

  if (status === "error") {
    return (
      <CenteredState>
        <TriangleAlert aria-hidden className="h-6 w-6 text-danger" />
        <p className="max-w-sm text-sm leading-relaxed text-ink">
          {error ? t(error) : t("No se pudo leer la biblioteca.")}
        </p>
        <Button variant="outline" onClick={onRetry}>
          {t("Reintentar")}
        </Button>
      </CenteredState>
    );
  }

  if (books.length === 0 && query.trim()) {
    return (
      <CenteredState>
        <SearchX aria-hidden className="h-6 w-6 text-ink-muted" />
        <h2 className="font-display text-xl font-bold uppercase tracking-[0.06em]">
          {t("Sin resultados")}
        </h2>
        <p className="max-w-sm text-sm leading-relaxed text-ink-muted">
          {language === "en" ? `No books in your collection match “${query.trim()}”.` : `Ningún libro de tu colección coincide con «${query.trim()}».`}
        </p>
        <Button variant="secondary" onClick={onClearQuery}>
          {t("Limpiar búsqueda")}
        </Button>
      </CenteredState>
    );
  }

  if (books.length === 0 && stats.total > 0) {
    return (
      <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-6">
        <ShelfBar
          books={allBooks}
          shelves={shelves}
          filter={shelfFilter}
          onFilter={onShelfFilter}
          onCreate={onCreateShelf}
          onRename={onRenameShelf}
          onDelete={onDeleteShelf}
        />
        <CenteredState>
          <Folder aria-hidden className="h-6 w-6 text-ink-muted" />
          <h2 className="font-display text-xl font-bold uppercase tracking-[0.06em]">
            {t("Estantería vacía")}
          </h2>
          <p className="max-w-sm text-sm leading-relaxed text-ink-muted">
            {t("Asigna libros con el botón de carpeta sobre cada portada, o vuelve a «Todas» para ver la biblioteca completa.")}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button variant="secondary" onClick={() => onShelfFilter("all")}>
              {t("Ver todos los libros")}
            </Button>
            {(() => {
              const activeShelf = shelves.find((shelf) => shelf.id === shelfFilter);
              if (!activeShelf) return null;
              return (
                <Button
                  variant="danger"
                  onClick={() => void onDeleteShelf(activeShelf.id)}
                >
                  <Trash2 aria-hidden className="h-4 w-4" />
                  {t("Eliminar esta estantería")}
                </Button>
              );
            })()}
          </div>
        </CenteredState>
      </div>
    );
  }

  if (books.length === 0) {
    return (
      <CenteredState>
        <img
          src="/minerva-logo.png"
          alt=""
          className="h-28 w-28 object-contain"
        />
        <h2 className="font-display text-xl font-bold uppercase tracking-[0.06em]">
          {t("La biblioteca está vacía")}
        </h2>
        <p className="max-w-sm text-sm leading-relaxed text-ink-muted">
          {t("Los libros .epub que importes se guardarán aquí, en tu dispositivo. Nada sale de tu equipo.")}
        </p>
        <Button
          onClick={onImport}
          disabled={importing}
          title={t("Puedes seleccionar varios EPUB a la vez")}
        >
          <BookPlus aria-hidden className="h-4 w-4" />
          {importing ? t("Importando…") : t("Añadir libro")}
        </Button>
      </CenteredState>
    );
  }

  // Pieza protagonista: el libro más reciente en curso (o el primero sin empezar).
  const recentlyOpened = [...books]
    .filter((book) => book.lastOpenedAt)
    .sort((a, b) =>
      (b.lastOpenedAt ?? "").localeCompare(a.lastOpenedAt ?? ""),
    )[0];
  const spotlight = query.trim()
    ? null
    : (recentlyOpened ??
      books.find((b) => b.percentage > 0 && b.percentage < 100) ??
      books[0]);
  const rest = spotlight ? books.filter((b) => b.id !== spotlight.id) : books;

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-8">
      <ShelfBar
        books={allBooks}
        shelves={shelves}
        filter={shelfFilter}
        onFilter={onShelfFilter}
        onCreate={onCreateShelf}
        onRename={onRenameShelf}
        onDelete={onDeleteShelf}
      />
      {spotlight && (
        <Spotlight
          animateEntry={animateEntry}
          book={spotlight}
          reading={readingStats[spotlight.id] ?? null}
          stats={stats}
          shelves={shelves}
          onOpen={onSelect}
          onAssign={(bookId, shelfId) => void onAssignShelf(bookId, shelfId)}
          onDelete={onDeleteBook}
        />
      )}

      {rest.length > 0 && (
        <section aria-label={t("Estantería")} className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle pb-2">
            <h2 className="font-display text-sm font-semibold tracking-[0.12em] text-ink-muted">
              {t(query.trim() ? "Resultados" : "Estantería")}
            </h2>
            <div className="flex items-center gap-3">
              <div
                role="group"
                aria-label={t("Vista de la estantería")}
                className="flex rounded-control border border-border-strong p-0.5"
              >
                {(
                  [
                    ["grid", t("Rejilla"), LayoutGrid],
                    ["list", t("Lista"), List],
                  ] as const
                ).map(([mode, label, Icon]) => (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={viewMode === mode}
                    onClick={() => changeView(mode)}
                    className={cn(
                      "inline-flex h-8 items-center gap-1.5 rounded-control px-2.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                      viewMode === mode
                        ? "bg-accent text-accent-contrast"
                        : "text-ink-muted hover:text-ink",
                    )}
                  >
                    <Icon aria-hidden className="h-3.5 w-3.5" />
                    {label}
                  </button>
                ))}
              </div>
              <p className="font-mono text-[11px] tabular-nums text-ink-muted">
                <span className="text-ink">{rest.length}</span>{" "}
                {rest.length === 1 ? "libro" : "libros"}
              </p>
            </div>
          </div>
          {viewMode === "grid" ? (
            <div className="grid grid-cols-2 gap-x-5 gap-y-8 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
              {rest.map((book, i) => (
                <BookCell
                  animateEntry={animateEntry}
                  key={book.id}
                  book={book}
                  seconds={secondsFor(book.id)}
                  selected={selectedId === book.id}
                  delay={Math.min(120 + i * 45, 400)}
                  onSelect={onSelect}
                  onDelete={onDeleteBook}
                  shelves={shelves}
                  onAssign={(bookId, shelfId) => void onAssignShelf(bookId, shelfId)}
                />
              ))}
            </div>
          ) : (
            <ol className="flex flex-col gap-2">
              {rest.map((book, i) => (
                <BookRow
                  animateEntry={animateEntry}
                  key={book.id}
                  book={book}
                  seconds={secondsFor(book.id)}
                  delay={Math.min(120 + i * 35, 350)}
                  onSelect={onSelect}
                  onDelete={onDeleteBook}
                  shelves={shelves}
                  onAssign={(bookId, shelfId) => void onAssignShelf(bookId, shelfId)}
                />
              ))}
            </ol>
          )}
        </section>
      )}
    </div>
  );
}
