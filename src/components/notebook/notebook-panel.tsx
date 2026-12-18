/**
 * Cuaderno del libro en tres secciones: «Cuaderno» (apuntes libres de
 * estudio), «Notas» (ancladas a un pasaje) y «Temas» (árbol de etiquetas
 * con pasajes subrayados y notas). Filtros, búsqueda, editor TipTap y
 * exportación por sección, sin salir del libro.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Download, Highlighter, NotebookPen, Plus, Search, Tags } from "lucide-react";

import { Button } from "../ui/button";
import type { UseNotesResult } from "../../hooks/useNotes";
import { isTauri } from "../../hooks/useLibrary";
import { isAndroid } from "../../lib/platform";
import { notePlainText, parseNoteJson } from "../../lib/note-text";
import { collectTagPaths } from "../../lib/tags";
import { cn } from "../../lib/utils";
import type { BookWithProgress, Highlight, Note } from "../../types";
import { NoteCard } from "./note-card";
import { NoteEditor } from "./note-editor";
import { TopicsPanel } from "./topics-panel";
import { useLanguage } from "../../lib/language";

export interface Chapter {
  index: number;
  title: string;
}

export interface NoteDraft {
  quotedText: string | null;
  cfiAnchor: string | null;
  chapterIndex: number | null;
  chapterTitle: string | null;
}

export type NotebookTab = "cuaderno" | "notas" | "temas";

export interface NotebookPanelProps {
  book: BookWithProgress;
  chapters: Chapter[];
  currentChapterIndex: number | null;
  currentChapterTitle: string | null;
  draft: NoteDraft | null;
  onDraftConsumed: () => void;
  onJumpToCfi: (cfi: string) => void;
  tab: NotebookTab;
  onTabChange: (tab: NotebookTab) => void;
  notesState: UseNotesResult;
  highlights: Highlight[];
  tagSuggestions: string[];
  onAnnotateHighlight: (highlight: Highlight) => void;
  onOpenNote: (noteId: string) => void;
  /** Nota concreta que debe abrirse al venir de su tarjeta en el texto. */
  focusNoteId: string | null;
  onFocusConsumed: () => void;
}

type Filter = "all" | "current" | number;

const isNota = (note: Note) => note.cfiAnchor !== null;

const EMPTY_DOC = JSON.stringify({ type: "doc", content: [{ type: "paragraph" }] });

function buildNotebookMarkdown(
  book: BookWithProgress,
  notes: Note[],
  chapters: Chapter[],
  tab: NotebookTab,
): string {
  const lines: string[] = [`# ${book.title}`, ""];
  if (book.author) lines.push(`*${book.author}*`, "");
  lines.push(
    tab === "notas"
      ? "Notas de lectura exportadas desde Minerva."
      : "Cuaderno de apuntes exportado desde Minerva.",
    "",
  );

  const renderNote = (note: Note): string[] => {
    const parts: string[] = [];
    if (note.quotedText) {
      parts.push(`> ${note.quotedText.replace(/\n/g, "\n> ")}`, "");
    }
    parts.push(note.contentMarkdown.trim() || "*(nota vacía)*", "");
    if (note.tags.length > 0) {
      parts.push(`*Temas: ${note.tags.map((tag) => `#${tag}`).join(", ")}*`, "");
    }
    return parts;
  };

  const globals = notes.filter((note) => note.chapterIndex === null);
  if (globals.length > 0) {
    lines.push(tab === "notas" ? "## Notas del libro" : "## Apuntes del libro", "");
    for (const note of globals) lines.push(...renderNote(note));
  }

  const byChapter = new Map<number, Note[]>();
  for (const note of notes) {
    if (note.chapterIndex === null) continue;
    const list = byChapter.get(note.chapterIndex) ?? [];
    list.push(note);
    byChapter.set(note.chapterIndex, list);
  }
  const indexes = [...byChapter.keys()].sort((a, b) => a - b);
  for (const index of indexes) {
    const title =
      chapters.find((chapter) => chapter.index === index)?.title ??
      `Sección ${index + 1}`;
    lines.push(`## ${title}`, "");
    for (const note of byChapter.get(index) ?? []) lines.push(...renderNote(note));
  }

  return `${lines.join("\n").trim()}\n`;
}

function buildTopicsMarkdown(
  book: BookWithProgress,
  notes: Note[],
  highlights: Highlight[],
  chapters: Chapter[],
): string {
  const lines: string[] = [`# ${book.title}`, ""];
  if (book.author) lines.push(`*${book.author}*`, "");
  lines.push("Temas de estudio exportados desde Minerva.", "");

  const paths = collectTagPaths([...notes, ...highlights]);
  if (paths.length === 0) {
    lines.push("*(sin temas)*", "");
    return `${lines.join("\n").trim()}\n`;
  }

  for (const tag of paths) {
    // Exportar por etiqueta explícita evita duplicar el mismo pasaje bajo
    // cada padre jerárquico; el filtro del panel sí incluye descendientes.
    const taggedNotes = notes.filter((note) => note.tags.includes(tag));
    const taggedHighlights = highlights.filter((highlight) => highlight.tags.includes(tag));
    if (taggedNotes.length === 0 && taggedHighlights.length === 0) continue;

    lines.push(`## #${tag}`, "");

    const noteAnchors = new Set(
      taggedNotes
        .map((note) => note.cfiAnchor)
        .filter((cfi): cfi is string => Boolean(cfi)),
    );

    for (const highlight of taggedHighlights) {
      if (noteAnchors.has(highlight.cfiRange)) continue;
      lines.push(`> ${highlight.textContent.replace(/\n/g, "\n> ")}`, "");
      const chapter =
        highlight.chapterIndex === null
          ? null
          : (chapters.find((entry) => entry.index === highlight.chapterIndex)?.title ??
            `Sección ${highlight.chapterIndex + 1}`);
      if (chapter) lines.push(`*${chapter}*`, "");
      lines.push(`*Temas: ${highlight.tags.map((entry) => `#${entry}`).join(", ")}*`, "");
    }

    for (const note of taggedNotes) {
      if (note.quotedText) {
        lines.push(`> ${note.quotedText.replace(/\n/g, "\n> ")}`, "");
      }
      lines.push(note.contentMarkdown.trim() || "*(nota vacía)*", "");
      if (note.tags.length > 0) {
        lines.push(`*Temas: ${note.tags.map((entry) => `#${entry}`).join(", ")}*`, "");
      } else {
        lines.push("");
      }
    }

    if (lines[lines.length - 1] !== "") lines.push("");
  }

  return `${lines.join("\n").trim()}\n`;
}

export function NotebookPanel({
  book,
  chapters,
  currentChapterIndex,
  currentChapterTitle,
  draft,
  onDraftConsumed,
  onJumpToCfi,
  tab,
  onTabChange,
  notesState,
  highlights,
  tagSuggestions,
  onAnnotateHighlight,
  onOpenNote,
  focusNoteId,
  onFocusConsumed,
}: NotebookPanelProps) {
  const { t } = useLanguage();
  const { notes, status, save, remove } = notesState;
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [exportState, setExportState] = useState<string | null>(null);
  const [selectedTag, setSelectedTag] = useState<string | null>(null);

  const tagPaths = useMemo(
    () => collectTagPaths([...notes, ...highlights]),
    [notes, highlights],
  );
  useEffect(() => {
    if (selectedTag && !tagPaths.includes(selectedTag)) setSelectedTag(null);
  }, [selectedTag, tagPaths]);

  // StrictMode ejecuta el efecto dos veces: sin guarda, cada «Anotar»
  // crearía dos notas con ids distintos (y la sync las duplicaría).
  const consumedDraftRef = useRef<NoteDraft | null>(null);
  // Un pasaje resaltado admite una sola nota: si ya existe, se abre esa.
  // El set evita duplicados si llegan dos borradores antes de guardar.
  const savingAnchorsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!draft || consumedDraftRef.current === draft) return;
    if (status === "loading") return;
    consumedDraftRef.current = draft;
    const existing = draft.cfiAnchor
      ? notes.find((entry) => entry.cfiAnchor === draft.cfiAnchor)
      : undefined;
    if (existing) {
      onDraftConsumed();
      setEditingId(existing.id);
      return;
    }
    if (draft.cfiAnchor && savingAnchorsRef.current.has(draft.cfiAnchor)) {
      onDraftConsumed();
      return;
    }
    if (draft.cfiAnchor) savingAnchorsRef.current.add(draft.cfiAnchor);
    const note: Note = {
      id: crypto.randomUUID(),
      bookId: book.id,
      chapterIndex: draft.chapterIndex,
      chapterTitle: draft.chapterTitle,
      cfiAnchor: draft.cfiAnchor,
      quotedText: draft.quotedText,
      contentJson: EMPTY_DOC,
      contentMarkdown: "",
      tags: [],
      createdAt: null,
      updatedAt: null,
    };
    onDraftConsumed();
    void save(note)
      .then(() => setEditingId(note.id))
      .finally(() => {
        if (draft.cfiAnchor) savingAnchorsRef.current.delete(draft.cfiAnchor);
      });
  }, [draft, book.id, save, onDraftConsumed, notes, status]);

  // «Abrir en cuaderno» desde la tarjeta del texto: abre el editor de esa
  // nota, no la lista completa del cuaderno.
  useEffect(() => {
    if (!focusNoteId || status === "loading") return;
    const note = notes.find((entry) => entry.id === focusNoteId);
    if (note) setEditingId(note.id);
    onFocusConsumed();
  }, [focusNoteId, notes, status, onFocusConsumed]);

  const tabNotes = useMemo(() => {
    if (tab === "temas") return notes;
    return notes.filter((note) => (tab === "notas" ? isNota(note) : !isNota(note)));
  }, [notes, tab]);

  const counts = useMemo(() => {
    let cuaderno = 0;
    let notas = 0;
    for (const note of notes) {
      if (isNota(note)) notas += 1;
      else cuaderno += 1;
    }
    return { cuaderno, notas, temas: tagPaths.length };
  }, [notes, tagPaths]);

  const taggedRecordCount = useMemo(
    () =>
      notes.filter((note) => note.tags.length > 0).length +
      highlights.filter((highlight) => highlight.tags.length > 0).length,
    [notes, highlights],
  );

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tabNotes
      .filter((note) => {
        if (filter === "current") return note.chapterIndex === currentChapterIndex;
        if (typeof filter === "number") return note.chapterIndex === filter;
        return true;
      })
      .filter(
        (note) =>
          !q ||
          notePlainText(parseNoteJson(note.contentJson)).toLowerCase().includes(q) ||
          (note.quotedText ?? "").toLowerCase().includes(q),
      )
      .sort(
        (a, b) =>
          (a.chapterIndex === null ? 1 : 0) - (b.chapterIndex === null ? 1 : 0) ||
          (a.chapterIndex ?? 0) - (b.chapterIndex ?? 0) ||
          (a.createdAt ?? "").localeCompare(b.createdAt ?? ""),
      );
  }, [tabNotes, filter, query, currentChapterIndex]);

  const editingNote = editingId
    ? (notes.find((note) => note.id === editingId) ?? null)
    : null;

  async function createNote() {
    const chapterIndex = typeof filter === "number" ? filter : currentChapterIndex;
    const chapterTitle =
      chapterIndex === null
        ? null
        : (chapters.find((chapter) => chapter.index === chapterIndex)?.title ??
          currentChapterTitle);
    const note: Note = {
      id: crypto.randomUUID(),
      bookId: book.id,
      chapterIndex,
      chapterTitle,
      cfiAnchor: null,
      quotedText: null,
      contentJson: EMPTY_DOC,
      contentMarkdown: "",
      tags: [],
      createdAt: null,
      updatedAt: null,
    };
    await save(note);
    setEditingId(note.id);
  }

  async function exportNotebook() {
    const markdown =
      tab === "temas"
        ? buildTopicsMarkdown(book, notes, highlights, chapters)
        : buildNotebookMarkdown(book, tabNotes, chapters, tab);
    const suffix = tab === "notas" ? "notas" : tab === "temas" ? "temas" : "cuaderno";
    const fileName = `${
      book.title
        .toLowerCase()
        .replace(/[^a-z0-9áéíóúñü]+/gi, "-")
        .replace(/^-+|-+$/g, "") || "cuaderno"
    }-${suffix}.md`;
    try {
      if (isTauri && !isAndroid) {
        const path = await invoke<string | null>("export_markdown", {
          defaultName: fileName,
          content: markdown,
        });
        setExportState(path ? `Exportado: ${path}` : null);
      } else {
        const url = URL.createObjectURL(
          new Blob([markdown], { type: "text/markdown;charset=utf-8" }),
        );
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = fileName;
        anchor.click();
        URL.revokeObjectURL(url);
        setExportState("Descargado.");
      }
    } catch (cause) {
      setExportState(
        cause instanceof Error ? cause.message : "No se pudo exportar el cuaderno.",
      );
    }
  }

  if (editingNote) {
    return (
      <NoteEditor
        key={editingNote.id}
        note={editingNote}
        chapters={chapters}
        tagSuggestions={tagSuggestions}
        onSave={save}
        onClose={() => setEditingId(null)}
        onJump={onJumpToCfi}
      />
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      
      <div
        role="tablist"
        aria-label={t("Secciones del cuaderno")}
        className="flex gap-1 px-3 pt-3"
      >
        {(
          [
            ["cuaderno", t("Cuaderno"), NotebookPen],
            ["notas", t("Notas"), Highlighter],
            ["temas", t("Temas"), Tags],
          ] as const
        ).map(([value, label, Icon]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            onClick={() => onTabChange(value)}
            className={cn(
              "inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-control text-[11px] font-medium transition-colors",
              tab === value
                ? "bg-accent text-accent-contrast"
                : "bg-surface-raised text-ink-muted hover:text-ink",
            )}
          >
            <Icon aria-hidden className="h-3.5 w-3.5" />
            {label}
            <span className="font-mono text-[10px] tabular-nums opacity-70">
              {counts[value]}
            </span>
          </button>
        ))}
      </div>

      {tab !== "temas" && (
      <div className="flex flex-col gap-2 p-3 pb-0">
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => setFilter("all")}
            aria-pressed={filter === "all"}
            className={cn(
              "h-7 rounded-control px-3 text-[11px] font-medium transition-colors",
              filter === "all"
                ? "bg-accent text-accent-contrast"
                : "bg-surface-raised text-ink-muted hover:text-ink",
            )}
          >
            {t("Todo el libro")}
          </button>
          <button
            type="button"
            onClick={() => setFilter("current")}
            disabled={currentChapterIndex === null}
            aria-pressed={filter === "current"}
            className={cn(
              "h-7 rounded-control px-3 text-[11px] font-medium transition-colors disabled:opacity-40",
              filter === "current"
                ? "bg-accent text-accent-contrast"
                : "bg-surface-raised text-ink-muted hover:text-ink",
            )}
          >
            {t("Capítulo actual")}
          </button>
          <select
            value={typeof filter === "number" ? String(filter) : ""}
            onChange={(event) =>
              event.target.value === "" ? setFilter("all") : setFilter(Number(event.target.value))
            }
            aria-label={t("Filtrar por capítulo")}
            className="h-7 min-w-0 flex-1 appearance-none rounded-control border border-border-strong bg-surface px-2.5 text-[11px] outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <option value="">{t("Por capítulo…")}</option>
            {chapters.map((chapter) => (
              <option key={chapter.index} value={chapter.index}>
                {chapter.title}
              </option>
            ))}
          </select>
        </div>

        <div className="relative">
          <Search
            aria-hidden
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted"
          />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={tab === "notas" ? t("Buscar en las notas") : t("Buscar en el cuaderno")}
            aria-label={tab === "notas" ? t("Buscar en las notas") : t("Buscar en el cuaderno")}
            className="h-9 w-full rounded-control border border-border-strong bg-surface pl-8 pr-3 text-xs outline-none placeholder:text-ink-muted/80 focus-visible:ring-2 focus-visible:ring-accent"
          />
        </div>
      </div>
      )}

      <div className="flex items-center gap-2 p-3">
        {tab === "cuaderno" && (
          <Button size="sm" onClick={() => void createNote()}>
            <Plus aria-hidden className="h-4 w-4" />
            {t("Nuevo apunte")}
          </Button>
        )}
        <Button
          variant="outline"
          size="sm"
          onClick={() => void exportNotebook()}
          disabled={
            tab === "temas" ? taggedRecordCount === 0 : tabNotes.length === 0
          }
        >
          <Download aria-hidden className="h-4 w-4" />
          {t("Exportar")}
        </Button>
      </div>

      {exportState && (
        <p role="status" className="break-all px-4 pb-2 font-mono text-[10px] text-ink-muted">
          {exportState}
        </p>
      )}

      <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        {tab === "temas" ? (
          <TopicsPanel
            notes={notes}
            highlights={highlights}
            chapters={chapters}
            selectedTag={selectedTag}
            onSelectTag={setSelectedTag}
            onJump={onJumpToCfi}
            onEditNote={setEditingId}
            onOpenNote={onOpenNote}
            onAnnotateHighlight={onAnnotateHighlight}
          />
        ) : status === "loading" ? (
          <p className="px-1 py-6 text-sm text-ink-muted">{t("Cargando notas…")}</p>
        ) : visible.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-4 py-10 text-center">
            {tab === "notas" ? (
              <Highlighter aria-hidden className="h-8 w-8 text-ink-muted/60" />
            ) : (
              <NotebookPen aria-hidden className="h-8 w-8 text-ink-muted/60" />
            )}
            <p className="font-display text-sm font-bold uppercase tracking-[0.08em] text-ink-muted">
              {tabNotes.length === 0
                ? tab === "notas"
                  ? t("Sin notas de pasaje")
                  : t("El cuaderno está en blanco")
                : t("Nada por aquí")}
            </p>
            <p className="max-w-56 text-xs leading-relaxed text-ink-muted">
              {tabNotes.length === 0
                ? tab === "notas"
                  ? t("Selecciona un pasaje del libro y pulsa «Anotar», o anota sobre un resaltado: la nota quedará anclada a ese texto.")
                  : t("Apuntes libres de estudio: crea uno para el libro entero o para un capítulo concreto.")
                : t("Ninguna nota coincide con el filtro o la búsqueda.")}
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {visible.map((note) => (
              <NoteCard
                key={note.id}
                note={note}
                onEdit={setEditingId}
                onDelete={remove}
                onJump={onJumpToCfi}
                onSelectTag={(tag) => {
                  setSelectedTag(tag);
                  onTabChange("temas");
                }}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
