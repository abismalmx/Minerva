/**
 * Minerva — raíz de la aplicación.
 *
 * Shell de riel de iconos + panel contextual, biblioteca bento y enrutado por
 * hash. `#/` es la biblioteca; `#/libro/:id` abre el lector a pantalla completa
 * dentro del shell. Esc vuelve a la biblioteca y devuelve el foco a la tarjeta
 * que lo abrió.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { BookPlus, ChevronDown, HardDriveDownload, RefreshCw, Search } from "lucide-react";

import { LibraryView } from "./components/library/library-view";
import { ReaderView } from "./components/reader/reader-view";
import { SettingsView } from "./components/settings/settings-view";
import { SyncModal } from "./components/sync/sync-modal";
import { BackupModal } from "./components/backup/backup-modal";
import { startBackupEngine, useBackup } from "./hooks/useBackup";
import { MobileNav, Sidebar } from "./components/ui/sidebar";
import { Button } from "./components/ui/button";
import { Toast, type ToastData } from "./components/ui/toast";
import { useHashRoute, bookIdFromHash } from "./hooks/useHashRoute";
import { useKeyboardInset } from "./hooks/useKeyboardInset";
import { DuplicateBookError, importWebBook, useLibrary } from "./hooks/useLibrary";
import { useSyncStatus } from "./hooks/useSyncStatus";
import { useTheme } from "./hooks/useTheme";
import { ThemeModal } from "./components/reader/theme-modal";
import { importEpubs, importEpubFromFile } from "./lib/import";
import { cn } from "./lib/utils";
import { isAndroid, isTauri } from "./lib/platform";
import { bootstrapSync, syncBus } from "./lib/sync/bootstrap";
import type { BookWithProgress } from "./types";
import { useLanguage } from "./lib/language";

type SortKey = "recent" | "title" | "progress";

/** Resumen legible de una importación en lote: un solo aviso para todo. */
function describeImport(
  imported: string[],
  duplicates: string[],
  failed: { name: string; message: string }[],
): { message: string; tone: ToastData["tone"] } {
  if (imported.length === 0 && failed.length === 0) {
    if (duplicates.length === 1) {
      return { message: `«${duplicates[0]}» ya está en tu biblioteca.`, tone: "info" };
    }
    if (duplicates.length > 1) {
      return { message: `${duplicates.length} libros ya estaban en tu biblioteca.`, tone: "info" };
    }
    return { message: "", tone: "info" };
  }
  if (imported.length === 0) {
    const rest = failed.length > 1 ? ` (+${failed.length - 1} más)` : "";
    return { message: failed[0].message + rest, tone: "error" };
  }
  const parts: string[] = [];
  parts.push(
    imported.length === 1
      ? `«${imported[0]}» añadido a tu biblioteca`
      : `${imported.length} libros añadidos a tu biblioteca`,
  );
  if (duplicates.length === 1) parts.push(`«${duplicates[0]}» ya estaba`);
  else if (duplicates.length > 1) parts.push(`${duplicates.length} ya estaban`);
  if (failed.length > 0) {
    const rest = failed.length > 1 ? ` (+${failed.length - 1} más)` : "";
    const detail = failed[0].message.replace(/\.$/, "");
    parts.push(`${failed.length === 1 ? "1 falló" : `${failed.length} fallaron`}: ${detail}${rest}`);
  }
  return {
    message: `${parts.join(" · ")}.`,
    tone: failed.length === 0 ? "success" : "info",
  };
}

export default function App() {
  useKeyboardInset();
  const { language, preference, setPreference, t } = useLanguage();
  const sortLabels: Record<SortKey, string> = language === "en"
    ? { recent: "Recent", title: "Title", progress: "Progress" }
    : { recent: "Recientes", title: "Título", progress: "Progreso" };
  const { theme, auto, setTheme, setAuto } = useTheme();
  const {
    books,
    shelves,
    status,
    error,
    refresh,
    removeBook,
    openBook: markBookOpened,
    createShelf,
    renameShelf,
    removeShelf,
    assignBook,
  } = useLibrary();
  const [shelfFilter, setShelfFilter] = useState<string>("all");

  const handleRemoveShelf = useCallback(
    async (shelfId: string) => {
      await removeShelf(shelfId);
      setShelfFilter((current) => (current === shelfId ? "all" : current));
    },
    [removeShelf],
  );
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortKey>("recent");
  const [toast, setToast] = useState<ToastData | null>(null);
  const [importing, setImporting] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [syncOpen, setSyncOpen] = useState(false);
  const [backupOpen, setBackupOpen] = useState(false);
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const syncStatus = useSyncStatus();
  const backup = useBackup();
  const hash = useHashRoute();
  const triggerRef = useRef<HTMLElement | null>(null);

  const routeId = bookIdFromHash(hash);
  const selected = books.find((b) => b.id === routeId) ?? null;
  const settingsRoute = hash === "#/ajustes";

  // La entrada escalonada (".assemble") es la firma de la primera pintura de la
  // biblioteca. Al volver del lector o de ajustes React remonta ese subárbol y
  // volvería a animarlo entero (0,55 s más hasta 400 ms de desfase), que se
  // percibe como un parpadeo de la pantalla: solo se anima la primera vez.
  const leftLibrary = useRef(false);
  const animateEntry = !leftLibrary.current;
  useEffect(() => {
    if (selected || settingsRoute) leftLibrary.current = true;
  }, [selected, settingsRoute]);

  // El respaldo automático arranca con la aplicación: recupera sus ajustes y,
  // si está activo, deja una copia al día en cuanto haya algún cambio.
  useEffect(() => {
    startBackupEngine();
  }, []);

  const openBook = useCallback(
    (book: BookWithProgress) => {
      triggerRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      // Registrar la apertura mantiene «Recientes» y la última lectura al día.
      void markBookOpened(book.id);
      window.location.hash = `#/libro/${encodeURIComponent(book.id)}`;
    },
    [markBookOpened],
  );

  const closeDetail = useCallback(() => {
    window.location.hash = "#/";
    const trigger = triggerRef.current;
    requestAnimationFrame(() => trigger?.focus());
  }, []);

  const openLibrary = useCallback(() => {
    window.location.hash = "#/";
  }, []);

  const openSettings = useCallback(() => {
    window.location.hash = "#/ajustes";
  }, []);

  const openThemeMenu = useCallback(() => setThemeMenuOpen(true), []);

  useEffect(() => {
    if (!routeId) void refresh();
  }, [routeId, refresh]);

  const dismissToast = useCallback(() => setToast(null), []);

  const notify = useCallback((message: string, tone: ToastData["tone"]) => {
    setToast({ id: Date.now(), message, tone });
  }, []);

  // Arranque perezoso de la sincronización (solo toca red si está activada)
  // y puente del bus del motor hacia la UI: toasts y refresco de biblioteca.
  useEffect(() => {
    void bootstrapSync();
  }, []);
  useEffect(
    () =>
      syncBus.on((event) => {
        if (event.type === "toast") {
          setToast({ id: Date.now(), message: event.message, tone: event.tone });
        } else if (
          event.type === "records" &&
          event.kinds.some((kind) =>
            kind === "book" || kind === "progress" || kind === "shelf" || kind === "assignment",
          )
        ) {
          void refresh();
        }
      }),
    [refresh],
  );

  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleWebFiles = useCallback(
    async (files: FileList | null) => {
      if (!files || files.length === 0) return;
      setImporting(true);
      const imported: string[] = [];
      const duplicates: string[] = [];
      const failed: { name: string; message: string }[] = [];
      try {
        for (const file of Array.from(files)) {
          try {
            if (isAndroid) {
              const outcome = await importEpubFromFile(file);
              if (outcome.status === "imported") imported.push(outcome.book.title);
              else if (outcome.status === "duplicate") duplicates.push(outcome.book.title);
            } else {
              const book = await importWebBook(file);
              imported.push(book.title);
            }
          } catch (cause) {
            // Un EPUB repetido o roto no detiene el resto de la selección.
            if (cause instanceof DuplicateBookError) duplicates.push(cause.book.title);
            else {
              failed.push({
                name: file.name,
                message: cause instanceof Error ? cause.message : "No se pudo importar el libro.",
              });
            }
          }
        }
        await refresh();
        const summary = describeImport(imported, duplicates, failed);
        if (summary.message) notify(summary.message, summary.tone);
      } catch (cause) {
        notify(
          cause instanceof Error ? cause.message : "No se pudo importar el libro.",
          "error",
        );
      } finally {
        setImporting(false);
        if (fileInputRef.current) fileInputRef.current.value = "";
      }
    },
    [refresh, notify],
  );

  const handleImport = useCallback(async () => {
    if (!isTauri || isAndroid) {
      fileInputRef.current?.click();
      return;
    }
    setImporting(true);
    try {
      const batch = await importEpubs();
      if (batch.cancelled) return;
      await refresh();
      const summary = describeImport(
        batch.imported.map((book) => book.title),
        batch.duplicates.map((book) => book.title),
        batch.failed,
      );
      if (summary.message) notify(summary.message, summary.tone);
      // Un único repetido y nada nuevo: se abre, como antes.
      if (batch.imported.length === 0 && batch.duplicates.length === 1 && batch.failed.length === 0) {
        openBook(batch.duplicates[0]);
      }
    } catch (cause) {
      notify(
        cause instanceof Error ? cause.message : "No se pudo importar el libro.",
        "error",
      );
    } finally {
      setImporting(false);
    }
  }, [notify, openBook, refresh]);

  const handleDelete = useCallback(
    async (book: BookWithProgress) => {
      try {
        await removeBook(book.id);
        closeDetail();
        notify(`«${book.title}» eliminado de tu biblioteca.`, "success");
      } catch (cause) {
        notify(
          cause instanceof Error
            ? cause.message
            : "No se pudo eliminar el libro.",
          "error",
        );
      }
    },
    [removeBook, closeDetail, notify],
  );

  // El fixture generado (demo-1) solo existe para las suites de humo; la
  // biblioteca del usuario muestra únicamente libros reales.
  const shelfBooks = useMemo(() => books.filter((b) => b.id !== "demo-1"), [books]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const byShelf =
      shelfFilter === "all"
        ? shelfBooks
        : shelfFilter === "none"
          ? shelfBooks.filter((b) => !b.shelfId)
          : shelfBooks.filter((b) => b.shelfId === shelfFilter);
    const list = q
      ? byShelf.filter(
          (b) =>
            b.title.toLowerCase().includes(q) ||
            (b.author ?? "").toLowerCase().includes(q),
        )
      : [...byShelf];
    switch (sort) {
      case "title":
        return list.sort((a, b) => a.title.localeCompare(b.title, "es"));
      case "progress":
        return list.sort((a, b) => b.percentage - a.percentage);
      default:
        return list.sort((a, b) =>
          (b.lastOpenedAt ?? "").localeCompare(a.lastOpenedAt ?? ""),
        );
    }
  }, [shelfBooks, query, sort, shelfFilter]);

  const stats = useMemo(
    () => ({
      total: shelfBooks.length,
      reading: shelfBooks.filter((b) => b.percentage > 0 && b.percentage < 100).length,
      done: shelfBooks.filter((b) => b.percentage >= 100).length,
    }),
    [shelfBooks],
  );

  return (
    <div
      className="flex h-full w-full overflow-hidden bg-canvas text-ink"
      onPointerDownCapture={() => window.MinervaNative?.setReaderMode?.(false)}
    >
      <Sidebar
        onOpenLibrary={openLibrary}
        onOpenSettings={openSettings}
        activeView={selected ? "reader" : settingsRoute ? "settings" : "library"}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        {selected ? (
          <ReaderView
            key={selected.id}
            book={selected}
            onClose={closeDetail}
            onDelete={handleDelete}
            theme={theme}
            auto={auto}
            onThemeChange={setTheme}
            onAutoChange={setAuto}
          />
        ) : settingsRoute ? (
          <SettingsView
            theme={theme}
            auto={auto}
            onOpenLibrary={openLibrary}
            onOpenThemeMenu={openThemeMenu}
            onOpenSync={() => setSyncOpen(true)}
            languagePreference={preference}
            onLanguageChange={setPreference}
          />
        ) : (
          <>
            <header
              className={cn(
                "flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border-subtle bg-surface px-4 py-3 md:h-16 md:flex-nowrap md:px-6 md:py-0",
                animateEntry && "assemble",
              )}
              style={
                animateEntry
                  ? ({ "--assemble-from": "translateY(-12px)" } as CSSProperties)
                  : undefined
              }
            >
              <h1 className="font-display text-base font-bold uppercase tracking-[0.1em] md:text-lg">
                {t("Biblioteca")}
              </h1>

              
              <div className="order-last flex w-full items-center gap-2 overflow-x-auto scrollbar-none py-1 -mx-4 px-4 touch-pan-x md:order-none md:ml-auto md:w-auto md:overflow-visible md:p-0 md:m-0">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".epub,application/epub+zip"
                  multiple
                  className="hidden"
                  aria-hidden
                  tabIndex={-1}
                  onChange={(event) => void handleWebFiles(event.target.files)}
                />
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setSyncOpen(true)}
                  aria-label="Sincronización entre dispositivos"
                  title="Sincronización entre dispositivos"
                  className="shrink-0"
                >
                  <RefreshCw aria-hidden className="h-4 w-4" />
                  {t("Sincronización")}
                  <span
                    aria-hidden
                    className="h-2 w-2 rounded-full"
                    style={{
                      backgroundColor:
                        syncStatus.phase === "live"
                          ? "var(--minerva-accent)"
                          : syncStatus.phase === "disabled"
                            ? "var(--minerva-ink-muted)"
                            : "var(--minerva-foil)",
                    }}
                  />
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setBackupOpen(true)}
                  aria-label="Respaldo automático de tus datos"
                  title={
                    backup.settings.enabled
                      ? "Respaldo automático activo"
                      : "Configurar el respaldo automático"
                  }
                  className="shrink-0"
                >
                  <HardDriveDownload aria-hidden className="h-4 w-4" />
                  {language === "en" ? "Backup" : "Respaldo"}
                  <span
                    aria-hidden
                    className="h-2 w-2 rounded-full"
                    style={{
                      backgroundColor: backup.settings.enabled
                        ? "var(--minerva-accent)"
                        : "var(--minerva-ink-muted)",
                    }}
                  />
                </Button>
                <Button
                  size="sm"
                  onClick={() => void handleImport()}
                  disabled={importing}
                  aria-label="Añadir libros EPUB"
                  title="Puedes seleccionar varios EPUB a la vez"
                  className="shrink-0"
                >
                  <BookPlus aria-hidden className="h-4 w-4" />
                  {importing ? t("Importando…") : t("Añadir libro")}
                </Button>
                <div className="relative shrink-0 w-44 md:w-56">
                  <Search
                    aria-hidden
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
                  />
                  <input
                    type="search"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder={t("Buscar título o autor")}
                    aria-label={t("Buscar por título o autor")}
                    className="h-10 w-full rounded-control border border-border-strong bg-surface pl-9 pr-3 text-sm outline-none placeholder:text-ink-muted/80 focus-visible:ring-2 focus-visible:ring-accent md:w-56"
                  />
                </div>

                <div className="relative shrink-0">
                  <select
                    value={sort}
                    onChange={(event) => setSort(event.target.value as SortKey)}
                    aria-label={t("Ordenar biblioteca")}
                    className="h-10 appearance-none rounded-control border border-border-strong bg-surface pl-4 pr-9 text-sm outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    {(Object.keys(sortLabels) as SortKey[]).map((key) => (
                      <option key={key} value={key}>
                        {sortLabels[key]}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    aria-hidden
                    className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
                  />
                </div>
              </div>
            </header>

            <div className="flex min-h-0 flex-1">
              <section
                className="scrollbar-thin relative min-w-0 flex-1 overflow-y-auto p-4 pb-20 md:p-8 md:pb-8"
                onDragOver={(event) => {
                  if (isTauri || !event.dataTransfer.types.includes("Files")) return;
                  event.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={(event) => {
                  if (event.currentTarget === event.target) setDragging(false);
                }}
                onDrop={(event) => {
                  if (isTauri) return;
                  event.preventDefault();
                  setDragging(false);
                  const epubs = Array.from(event.dataTransfer.files).filter((f) =>
                    f.name.toLowerCase().endsWith(".epub"),
                  );
                  if (epubs.length === 0) {
                    notify("Solo se pueden añadir archivos .epub.", "error");
                    return;
                  }
                  const list = new DataTransfer();
                  epubs.forEach((f) => list.items.add(f));
                  void handleWebFiles(list.files);
                }}
              >
                {dragging && (
                  <div
                    aria-hidden
                    className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-canvas/80 backdrop-blur-sm md:left-16"
                  >
                    <div className="flex flex-col items-center gap-3 rounded-panel border-2 border-dashed border-accent bg-surface px-12 py-10 text-center">
                      <BookPlus aria-hidden className="h-7 w-7 text-accent" />
                      <p className="font-display text-lg font-semibold tracking-[0.05em]">
                        Suelta tus libros aquí
                      </p>
                      <p className="text-sm text-ink-muted">Se guardarán en tu dispositivo.</p>
                    </div>
                  </div>
                )}
                <LibraryView
                  animateEntry={animateEntry}
                  books={filtered}
                  stats={stats}
                  status={status}
                  error={error}
                  query={query}
                  selectedId={null}
                  onSelect={openBook}
                  onDeleteBook={handleDelete}
                  allBooks={shelfBooks}
                  shelves={shelves}
                  shelfFilter={shelfFilter}
                  onShelfFilter={setShelfFilter}
                  onCreateShelf={createShelf}
                  onRenameShelf={renameShelf}
                  onDeleteShelf={handleRemoveShelf}
                  onAssignShelf={assignBook}
                  onImport={() => void handleImport()}
                  importing={importing}
                  onClearQuery={() => setQuery("")}
                  onRetry={() => void refresh()}
                />
                </section>
            </div>
          </>
        )}
      </div>

      {!selected && (
        <MobileNav
          onOpenLibrary={openLibrary}
          onOpenSettings={openSettings}
          activeView={settingsRoute ? "settings" : "library"}
        />
      )}
      <SyncModal open={syncOpen} onClose={() => setSyncOpen(false)} />
      <BackupModal open={backupOpen} onClose={() => setBackupOpen(false)} />
      {themeMenuOpen && (
        <ThemeModal
          theme={theme}
          auto={auto}
          onSelect={(next) => {
            setTheme(next);
            setThemeMenuOpen(false);
          }}
          onAutoChange={(enabled) => {
            setAuto(enabled);
            setThemeMenuOpen(false);
          }}
          onClose={() => setThemeMenuOpen(false)}
        />
      )}
      {toast && <Toast toast={toast} onDismiss={dismissToast} />}
    </div>
  );
}
