/** Tarjeta de nota del cuaderno: vista previa, anclaje y acciones. */
import { useEffect, useRef, useState } from "react";
import { Check, Copy, Link2, Pencil, Trash2 } from "lucide-react";

import { copyText } from "../../lib/clipboard";
import { formatDate } from "../../lib/format";
import { noteFirstHeading, notePreviewText, parseNoteJson } from "../../lib/note-text";
import type { Note } from "../../types";
import { TagChips } from "./tag-input";
import { useLanguage } from "../../lib/language";

export interface NoteCardProps {
  note: Note;
  onEdit: (noteId: string) => void;
  onDelete: (noteId: string) => Promise<void>;
  onJump: (cfi: string) => void;
  onSelectTag?: (tag: string) => void;
}

export function NoteCard({ note, onEdit, onDelete, onJump, onSelectTag }: NoteCardProps) {
  const { t } = useLanguage();
  const [confirming, setConfirming] = useState(false);
  const [copied, setCopied] = useState(false);
  const copiedTimerRef = useRef(0);
  const doc = parseNoteJson(note.contentJson);
  const preview = notePreviewText(doc);
  const previewBlocks = preview.split(/\n{2,}/).filter(Boolean);
  // Si la nota abre con un H1, ese título acompaña al del capítulo.
  const heading = noteFirstHeading(doc);

  useEffect(() => () => window.clearTimeout(copiedTimerRef.current), []);

  async function copyNote() {
    const body = [note.quotedText ? `«${note.quotedText}»` : "", preview]
      .filter(Boolean)
      .join("\n\n");
    if (!body.trim()) return;
    if (await copyText(body)) {
      setCopied(true);
      window.clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = window.setTimeout(() => setCopied(false), 1500);
    }
  }

  return (
    <article className="rounded-panel border border-border-subtle bg-surface p-3.5">
      <div className="flex items-center justify-between gap-2">
        <span
          title={
            heading
              ? `${note.chapterTitle ?? t("Libro completo")} · ${heading}`
              : undefined
          }
          className="inline-flex h-5 min-w-0 items-center gap-1 rounded-control bg-accent-soft px-2 font-mono text-[10px] uppercase tracking-wide text-accent"
        >
          <span className="min-w-0 truncate">{note.chapterTitle ?? t("Libro completo")}</span>
          {heading && (
            <span className="min-w-0 truncate opacity-70">· {heading}</span>
          )}
        </span>
        <span className="shrink-0 font-mono text-[10px] tabular-nums text-ink-muted">
          {formatDate(note.updatedAt ?? note.createdAt)}
        </span>
      </div>

      {note.quotedText && (
        <button
          type="button"
          onClick={() => note.cfiAnchor && onJump(note.cfiAnchor)}
          disabled={!note.cfiAnchor}
          title={t(note.cfiAnchor ? "Ir al pasaje citado" : "Posición no disponible")}
        className="note-quote mt-2 w-full border-l border-border-strong pl-2.5 text-left text-xs italic leading-relaxed text-ink-muted transition-colors enabled:hover:text-ink disabled:cursor-default"
        >
          <span className="note-quote-text">«{note.quotedText}»</span>
        </button>
      )}

      <button
        type="button"
        onClick={() => onEdit(note.id)}
        className="note-card-preview mt-2 w-full text-left text-sm leading-relaxed text-ink transition-colors hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        {previewBlocks.length > 0 ? (
          previewBlocks.map((block, index) => (
            <span className="note-preview-block" key={`${index}-${block.slice(0, 24)}`}>
              {block}
            </span>
          ))
        ) : (
          t("Nota vacía — pulsa para escribir.")
        )}
      </button>

      {note.tags.length > 0 && (
        <div className="mt-2">
          <TagChips tags={note.tags} onSelect={onSelectTag} />
        </div>
      )}

      <div className="mt-2.5 flex items-center gap-1 border-t border-border-subtle pt-2">
        {note.cfiAnchor && (
          <button
            type="button"
            onClick={() => onJump(note.cfiAnchor!)}
            className="inline-flex h-7 items-center gap-1 rounded-control px-2 text-[11px] text-ink-muted transition-colors hover:bg-surface-raised hover:text-ink"
          >
            <Link2 aria-hidden className="h-3 w-3" />
            {t("Pasaje")}
          </button>
        )}
        <button
          type="button"
          onClick={() => onEdit(note.id)}
          className="inline-flex h-7 items-center gap-1 rounded-control px-2 text-[11px] text-ink-muted transition-colors hover:bg-surface-raised hover:text-ink"
        >
          <Pencil aria-hidden className="h-3 w-3" />
          {t("Editar")}
        </button>
        <button
          type="button"
          onClick={() => void copyNote()}
          className="inline-flex h-7 items-center gap-1 rounded-control px-2 text-[11px] text-ink-muted transition-colors hover:bg-surface-raised hover:text-ink"
        >
          {copied ? (
            <Check aria-hidden className="h-3 w-3 text-accent" />
          ) : (
            <Copy aria-hidden className="h-3 w-3" />
          )}
          {t(copied ? "Copiado" : "Copiar")}
        </button>
        <button
          type="button"
          onClick={() => {
            if (confirming) void onDelete(note.id);
            else setConfirming(true);
          }}
          onBlur={() => setConfirming(false)}
          className="ml-auto inline-flex h-7 items-center gap-1 rounded-control px-2 text-[11px] text-ink-muted transition-colors hover:bg-danger/10 hover:text-danger"
        >
          <Trash2 aria-hidden className="h-3 w-3" />
          {t(confirming ? "¿Seguro?" : "Eliminar")}
        </button>
      </div>
    </article>
  );
}
