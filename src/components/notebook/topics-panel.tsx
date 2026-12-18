/**
 * Pestaña Temas: árbol derivado de las etiquetas del libro y lista de
 * pasajes subrayados + notas que caen bajo el tema elegido. Un subrayado
 * con nota anclada se muestra una sola vez.
 */
import { useMemo, useState } from "react";
import {
  Hash,
  Highlighter,
  Link2,
  NotebookPen,
  Pencil,
  Search,
  Tags,
} from "lucide-react";

import { resolveHighlightHex } from "../../lib/foliate";
import { notePlainText, notePreviewText, parseNoteJson } from "../../lib/note-text";
import {
  buildTagTree,
  collectTagPaths,
  filterByTag,
  normalizeTag,
  normalizeTags,
} from "../../lib/tags";
import { cn } from "../../lib/utils";
import type { Highlight, Note } from "../../types";
import type { Chapter } from "./notebook-panel";
import { TagChips } from "./tag-input";
import { useLanguage } from "../../lib/language";

export interface TopicsPanelProps {
  notes: Note[];
  highlights: Highlight[];
  chapters: Chapter[];
  selectedTag: string | null;
  onSelectTag: (tag: string | null) => void;
  onJump: (cfi: string) => void;
  onEditNote: (noteId: string) => void;
  onOpenNote: (noteId: string) => void;
  onAnnotateHighlight: (highlight: Highlight) => void;
}

interface TopicEntry {
  key: string;
  kind: "highlight" | "note";
  highlight?: Highlight;
  note?: Note;
  cfi: string | null;
  quote: string | null;
  chapterIndex: number | null;
  tags: string[];
  searchText: string;
}

function noteBody(note: Note): string {
  return (
    notePreviewText(parseNoteJson(note.contentJson)).trim() ||
    note.contentMarkdown.trim()
  );
}

/** Texto para la búsqueda: plano y sin saltos, para que una consulta de
 * varias palabras cruce líneas y párrafos. */
function noteSearch(note: Note): string {
  return notePlainText(parseNoteJson(note.contentJson)) || note.contentMarkdown;
}

function buildEntries(
  notes: Note[],
  highlights: Highlight[],
  allNotes: Note[],
): TopicEntry[] {
  const entries: TopicEntry[] = [];
  const notesByAnchor = new Map<string, Note>();
  for (const note of allNotes) {
    if (note.cfiAnchor && !notesByAnchor.has(note.cfiAnchor)) {
      notesByAnchor.set(note.cfiAnchor, note);
    }
  }

  const taggedAnchors = new Set(
    highlights
      .filter((highlight) => highlight.tags.length > 0)
      .map((highlight) => highlight.cfiRange),
  );

  for (const highlight of highlights) {
    const note = notesByAnchor.get(highlight.cfiRange);
    entries.push({
      key: `h:${highlight.id}`,
      kind: "highlight",
      highlight,
      note,
      cfi: highlight.cfiRange,
      quote: highlight.textContent,
      chapterIndex: highlight.chapterIndex,
      tags: normalizeTags([...highlight.tags, ...(note?.tags ?? [])]),
      searchText: [
        highlight.textContent,
        note ? noteSearch(note) : "",
        note?.quotedText ?? "",
      ].join(" "),
    });
  }

  for (const note of notes) {
    if (note.cfiAnchor && taggedAnchors.has(note.cfiAnchor)) continue;
    entries.push({
      key: `n:${note.id}`,
      kind: "note",
      note,
      cfi: note.cfiAnchor,
      quote: note.quotedText,
      chapterIndex: note.chapterIndex,
      tags: note.tags,
      searchText: [note.quotedText ?? "", noteSearch(note)].join(" "),
    });
  }

  return entries.sort(
    (a, b) =>
      (a.chapterIndex === null ? 1 : 0) - (b.chapterIndex === null ? 1 : 0) ||
      (a.chapterIndex ?? 0) - (b.chapterIndex ?? 0) ||
      a.key.localeCompare(b.key),
  );
}

export function TopicsPanel({
  notes,
  highlights,
  chapters,
  selectedTag,
  onSelectTag,
  onJump,
  onEditNote,
  onOpenNote,
  onAnnotateHighlight,
}: TopicsPanelProps) {
  const { t } = useLanguage();
  const [query, setQuery] = useState("");
  const allRecords = useMemo(() => [...notes, ...highlights], [notes, highlights]);
  const paths = useMemo(() => collectTagPaths(allRecords), [allRecords]);
  const counts = useMemo(() => {
    const map = new Map<string, number>();
    const walk = (nodes: ReturnType<typeof buildTagTree>) => {
      for (const node of nodes) {
        map.set(node.path, node.count);
        walk(node.children);
      }
    };
    walk(buildTagTree(allRecords));
    return map;
  }, [allRecords]);

  const q = query.trim().toLocaleLowerCase("es");
  const tagQuery = normalizeTag(query) ?? "";
  const visiblePaths = useMemo(() => {
    if (!tagQuery) return paths;
    const matches = paths.filter((path) => path.includes(tagQuery));
    return matches.length > 0 ? matches : paths;
  }, [paths, tagQuery]);

  const todosCount = useMemo(
    () =>
      buildEntries(
        notes.filter((note) => note.tags.length > 0),
        highlights.filter((highlight) => highlight.tags.length > 0),
        notes,
      ).length,
    [notes, highlights],
  );

  const entries = useMemo(() => {
    // «Todos» significa todos los registros etiquetados, no todo el cuaderno.
    const taggedNotes = selectedTag
      ? filterByTag(notes, selectedTag)
      : notes.filter((note) => note.tags.length > 0);
    const taggedHighlights = selectedTag
      ? filterByTag(highlights, selectedTag)
      : highlights.filter((highlight) => highlight.tags.length > 0);
    const built = buildEntries(taggedNotes, taggedHighlights, notes);
    if (!q) return built;
    return built.filter(
      (entry) =>
        entry.searchText.toLocaleLowerCase("es").includes(q) ||
        entry.tags.some((tag) => tag.includes(tagQuery)),
    );
  }, [notes, highlights, selectedTag, q, tagQuery]);

  const themeLabel = selectedTag ? `#${selectedTag}` : t("Todos los temas");

  return (
    <div className="flex flex-col gap-3 pt-3">
      {paths.length === 0 ? (
        <div className="flex flex-col items-center gap-3 px-4 py-10 text-center">
          <Tags aria-hidden className="h-8 w-8 text-ink-muted/60" />
          <p className="font-display text-sm font-bold uppercase tracking-[0.08em] text-ink-muted">
            {t("Sin temas todavía")}
          </p>
          <p className="max-w-56 text-xs leading-relaxed text-ink-muted">
            {t("Subraya un pasaje o abre una nota y añade un tema con «#tema/subtema». Aquí se agruparán todos sus textos.")}
          </p>
        </div>
      ) : (
        <>
          <div className="relative">
            <Search
              aria-hidden
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted"
            />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("Buscar tema, cita o nota")}
              aria-label={t("Buscar en los temas")}
              className="h-9 w-full rounded-control border border-border-strong bg-surface pl-8 pr-3 text-xs outline-none placeholder:text-ink-muted/80 focus-visible:ring-2 focus-visible:ring-accent"
            />
          </div>

          <section aria-label={t("Árbol de temas")}>
            <div className="mb-1 flex items-center justify-between px-1">
              <h3 className="text-[10px] font-semibold uppercase tracking-wide text-ink-muted">
                {t("Temas")}
              </h3>
              <span className="font-mono text-[10px] tabular-nums text-ink-muted">
                {paths.length}
              </span>
            </div>
            <div className="scrollbar-thin max-h-56 overflow-y-auto rounded-panel border border-border-subtle bg-surface p-1">
              <button
                type="button"
                onClick={() => onSelectTag(null)}
                aria-pressed={selectedTag === null}
                className={cn(
                  "flex h-8 w-full items-center gap-1.5 rounded-control px-2 text-left text-[11px] font-medium transition-colors",
                  selectedTag === null
                    ? "bg-accent text-accent-contrast"
                    : "text-ink-muted hover:bg-surface-raised hover:text-ink",
                )}
              >
                <Hash aria-hidden className="h-3 w-3 shrink-0" />
                <span className="min-w-0 flex-1 truncate">{t("Todos")}</span>
                <span className="font-mono text-[10px] tabular-nums opacity-70">
                  {todosCount}
                </span>
              </button>

              {visiblePaths.map((path) => {
                  const depth = path.split("/").length - 1;
                  const label = path.split("/")[depth];
                  return (
                    <button
                      key={path}
                      type="button"
                      onClick={() => onSelectTag(path)}
                      aria-pressed={selectedTag === path}
                      title={`#${path}`}
                      style={{ paddingLeft: 8 + depth * 14 }}
                      className={cn(
                        "flex h-8 w-full items-center gap-1.5 rounded-control pr-2 text-left text-[11px] font-medium transition-colors",
                        selectedTag === path
                          ? "bg-accent text-accent-contrast"
                          : "text-ink-muted hover:bg-surface-raised hover:text-ink",
                      )}
                    >
                      <Hash aria-hidden className="h-3 w-3 shrink-0" />
                      <span className="min-w-0 flex-1 truncate">{label}</span>
                      <span className="font-mono text-[10px] tabular-nums opacity-70">
                        {counts.get(path) ?? 0}
                      </span>
                    </button>
                  );
                })}
            </div>
          </section>

          <section aria-label={t("Contenido del tema")} className="flex flex-col gap-2">
            <div className="flex items-baseline justify-between gap-2 px-1">
              <h3 className="min-w-0 truncate font-display text-xs font-bold uppercase tracking-[0.08em] text-ink">
                {themeLabel}
              </h3>
              <span className="shrink-0 font-mono text-[10px] tabular-nums text-ink-muted">
                {entries.length}
              </span>
            </div>

            {entries.length === 0 ? (
              <p className="rounded-panel border border-border-subtle bg-surface px-3 py-6 text-center text-xs leading-relaxed text-ink-muted">
                {q
                  ? t("Nada coincide con la búsqueda en este tema.")
                  : selectedTag
                    ? t("Este tema aún no tiene pasajes ni notas.")
                    : t("Añade temas a tus subrayados y notas para verlos aquí.")}
              </p>
            ) : (
              entries.map((entry) => {
                const chapter =
                  entry.chapterIndex === null
                    ? t("Libro completo")
                    : (chapters.find((item) => item.index === entry.chapterIndex)?.title ??
                      `Sección ${entry.chapterIndex + 1}`);
                const body = entry.note ? noteBody(entry.note) : "";
                return (
                  <article
                    key={entry.key}
                    className="rounded-panel border border-border-subtle bg-surface p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex min-w-0 items-center gap-1 font-mono text-[10px] uppercase tracking-wide text-ink-muted">
                        {entry.kind === "highlight" ? (
                          <Highlighter aria-hidden className="h-3 w-3 shrink-0 text-accent" />
                        ) : (
                          <NotebookPen aria-hidden className="h-3 w-3 shrink-0 text-accent" />
                        )}
                        <span className="truncate">
                          {t(entry.kind === "highlight" ? "Pasaje" : "Nota")} · {chapter}
                        </span>
                      </span>
                      {entry.highlight && (
                        <span
                          aria-hidden
                          className="h-2 w-2 shrink-0 rounded-full ring-1 ring-border-strong"
                          style={{ backgroundColor: resolveHighlightHex(entry.highlight.color) }}
                        />
                      )}
                    </div>

                    {entry.quote && (
                      <button
                        type="button"
                        disabled={!entry.cfi}
                        onClick={() => entry.cfi && onJump(entry.cfi)}
                        title={t(entry.cfi ? "Ir al pasaje citado" : "Posición no disponible")}
                        className="mt-1.5 line-clamp-3 w-full border-l border-border-strong pl-2.5 text-left text-xs italic leading-relaxed text-ink-muted transition-colors enabled:hover:text-ink disabled:cursor-default"
                      >
                        «{entry.quote}»
                      </button>
                    )}

                    {body && (
                      <p className="mt-1.5 line-clamp-3 whitespace-pre-wrap text-xs leading-relaxed text-ink">
                        {body}
                      </p>
                    )}

                    <div className="mt-2">
                      <TagChips
                        tags={entry.tags}
                        compact
                        onSelect={(tag) => onSelectTag(tag)}
                      />
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-1 border-t border-border-subtle pt-2">
                      {entry.cfi && (
                        <button
                          type="button"
                          onClick={() => onJump(entry.cfi!)}
                          className="inline-flex h-7 items-center gap-1 rounded-control px-2 text-[11px] text-ink-muted transition-colors hover:bg-surface-raised hover:text-ink"
                        >
                          <Link2 aria-hidden className="h-3 w-3" />
                          Ir al pasaje
                        </button>
                      )}
                      {entry.note ? (
                        <button
                          type="button"
                          onClick={() =>
                            entry.kind === "note" && !entry.cfi
                              ? onEditNote(entry.note!.id)
                              : onOpenNote(entry.note!.id)
                          }
                          className="inline-flex h-7 items-center gap-1 rounded-control px-2 text-[11px] text-ink-muted transition-colors hover:bg-surface-raised hover:text-ink"
                        >
                          {entry.kind === "note" && !entry.cfi ? (
                            <Pencil aria-hidden className="h-3 w-3" />
                          ) : (
                            <NotebookPen aria-hidden className="h-3 w-3" />
                          )}
                          {t(entry.kind === "note" && !entry.cfi ? "Editar nota" : "Abrir nota")}
                        </button>
                      ) : (
                        entry.highlight && (
                          <button
                            type="button"
                            onClick={() => onAnnotateHighlight(entry.highlight!)}
                            className="inline-flex h-7 items-center gap-1 rounded-control px-2 text-[11px] text-ink-muted transition-colors hover:bg-surface-raised hover:text-ink"
                          >
                            <NotebookPen aria-hidden className="h-3 w-3" />
                            Anotar
                          </button>
                        )
                      )}
                    </div>
                  </article>
                );
              })
            )}
          </section>
        </>
      )}
    </div>
  );
}
