/** Panel «Marcadores»: posiciones guardadas del libro, con salto, edición y borrado. */
import { useState } from "react";
import { BookmarkCheck, Check, Pencil, Trash2, X } from "lucide-react";

import { Button } from "../ui/button";
import type { Bookmark } from "../../types";
import { useLanguage } from "../../lib/language";

export interface BookmarksPanelProps {
  bookmarks: Bookmark[];
  onJump: (cfi: string) => void;
  onDelete: (id: string) => void;
  onUpdateLabel?: (id: string, label: string) => void;
}

export function BookmarksPanel({
  bookmarks,
  onJump,
  onDelete,
  onUpdateLabel,
}: BookmarksPanelProps) {
  const { t, language } = useLanguage();
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState("");

  const handleStartEdit = (bookmark: Bookmark) => {
    setEditingId(bookmark.id);
    setEditLabel(bookmark.label);
    setConfirmId(null);
  };

  const handleSave = (id: string) => {
    const trimmed = editLabel.trim();
    if (trimmed && onUpdateLabel) {
      onUpdateLabel(id, trimmed);
    }
    setEditingId(null);
  };

  if (bookmarks.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
        <BookmarkCheck aria-hidden className="h-8 w-8 text-ink-muted" />
        <p className="font-display text-sm font-bold uppercase tracking-[0.08em] text-ink-muted">
          {t("Sin marcadores")}
        </p>
        <p className="max-w-xs text-sm leading-relaxed text-ink-muted">
          {t("Marca tu posición con el botón «Marcador» de la cabecera o con la tecla M.")}
        </p>
      </div>
    );
  }

  return (
    <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto p-3">
      <ol className="flex flex-col gap-1.5">
        {bookmarks.map((bookmark) => (
          <li
            key={bookmark.id}
            className="rounded-panel border border-border-subtle bg-surface px-3 py-2.5"
          >
            {editingId === bookmark.id ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSave(bookmark.id);
                }}
                className="flex flex-col gap-2"
              >
                <input
                  type="text"
                  value={editLabel}
                  onChange={(e) => setEditLabel(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      e.stopPropagation();
                      setEditingId(null);
                    }
                  }}
                  autoFocus
                  placeholder={t("Título del marcador…")}
                  aria-label={t("Editar título del marcador")}
                  className="w-full rounded-control border border-border-strong bg-canvas px-2.5 py-1 text-sm font-medium text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent"
                />
                <div className="flex items-center gap-1.5">
                  <Button type="submit" variant="secondary" size="sm" disabled={!editLabel.trim()}>
                    <Check aria-hidden className="h-3.5 w-3.5 text-accent" />
                    {t("Guardar")}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setEditingId(null)}
                  >
                    <X aria-hidden className="h-3.5 w-3.5" />
                    {t("Cancelar")}
                  </Button>
                </div>
              </form>
            ) : (
              <>
                <p className="text-sm font-medium leading-snug text-ink">{bookmark.label}</p>
                <p className="mt-0.5 font-mono text-[10px] uppercase tracking-wide text-ink-muted">
                  {bookmark.createdAt ? bookmark.createdAt.slice(0, 10) : "—"}
                </p>
                <div className="mt-2 flex items-center gap-1.5">
                  <Button variant="secondary" size="sm" onClick={() => onJump(bookmark.cfi)}>
                    {language === "en" ? "Go" : "Ir"}
                  </Button>
                  {onUpdateLabel && (
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`${language === "en" ? "Edit title of" : "Editar título de"} ${bookmark.label}`}
                      onClick={() => handleStartEdit(bookmark)}
                    >
                      <Pencil aria-hidden className="h-3.5 w-3.5" />
                      {t("Editar")}
                    </Button>
                  )}
                  {confirmId === bookmark.id ? (
                    <>
                      <Button
                        variant="outline"
                        size="sm"
                        className="text-danger"
                        onClick={() => {
                          onDelete(bookmark.id);
                          setConfirmId(null);
                        }}
                      >
                        {t("Confirmar borrado")}
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => setConfirmId(null)}>
                        {t("Cancelar")}
                      </Button>
                    </>
                  ) : (
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`${language === "en" ? "Delete bookmark" : "Eliminar marcador"} ${bookmark.label}`}
                      onClick={() => setConfirmId(bookmark.id)}
                    >
                      <Trash2 aria-hidden className="h-3.5 w-3.5" />
                      {t("Eliminar")}
                    </Button>
                  )}
                </div>
              </>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
