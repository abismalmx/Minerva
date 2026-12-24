/**
 * Editor TipTap de una nota: barra de formato (H1–H3, negrita, cursiva,
 * subrayado, tachado, listas, cita, código, separador, deshacer/rehacer),
 * selector de capítulo y autoguardado con debounce de 600 ms.
 */
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import type { ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import { Extension } from "@tiptap/core";
import type { Editor, JSONContent } from "@tiptap/core";
import {
  ArrowLeft,
  Bold,
  ClipboardPaste,
  Code,
  Copy,
  Eye,
  Heading1,
  Heading2,
  Heading3,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  Pencil,
  Redo2,
  Strikethrough,
  TextQuote,
  Underline,
  Undo2,
} from "lucide-react";

import { copyText, readClipboardText } from "../../lib/clipboard";
import { caretScrollDelta } from "../../lib/keyboard";
import { toggleListInSelection } from "../../lib/list-toggle";
import type { ListToggleKind } from "../../lib/list-toggle";
import { noteToMarkdown } from "../../lib/note-markdown";
import { parseNoteJson } from "../../lib/note-text";
import { normalizeTags } from "../../lib/tags";
import { isTauri } from "../../lib/platform";
import { cn } from "../../lib/utils";
import type { Note } from "../../types";
import type { Chapter } from "./notebook-panel";
import { TagInput } from "./tag-input";
import { isSafeNoteImageSource, NoteImage } from "./note-image";
import { useLanguage } from "../../lib/language";

const MAX_PASTED_IMAGE_BYTES = 5 * 1024 * 1024;

function fileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("No se pudo leer la imagen."));
    reader.onerror = () => reject(reader.error ?? new Error("No se pudo leer la imagen."));
    reader.readAsDataURL(file);
  });
}

export interface NoteEditorProps {
  note: Note;
  chapters: Chapter[];
  tagSuggestions: string[];
  onSave: (note: Note) => Promise<void>;
  onClose: () => void;
  onJump: (cfi: string) => void;
}

function ToolButton({
  label,
  active,
  disabled,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className={cn(
        "inline-flex h-7 w-7 items-center justify-center rounded-control transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40",
        active ? "bg-accent-soft text-accent" : "text-ink-muted hover:bg-surface-raised hover:text-ink",
      )}
    >
      {children}
    </button>
  );
}

function applyListToggle(editor: Editor | null, kind: ListToggleKind) {
  if (!editor || editor.isDestroyed) return;
  if (!editor.state.selection.empty) {
    let tr = null;
    try {
      tr = toggleListInSelection(editor.state, kind);
    } catch {
      tr = null;
    }
    if (tr && tr.docChanged) {
      editor.view.dispatch(tr);
      editor.view.focus();
      return;
    }
  }
  if (kind === "bulletList") editor.chain().focus().toggleBulletList().run();
  else editor.chain().focus().toggleOrderedList().run();
}

// Los atajos de StarterKit llaman a toggleBulletList/toggleOrderedList por
// bloques; con prioridad alta los sustituimos por el toggle restringido a la
// selección sin cambiar el comportamiento con el cursor colapsado.
const ListSelectionShortcuts = Extension.create({
  name: "listSelectionShortcuts",
  priority: 1000,
  addKeyboardShortcuts() {
    return {
      "Mod-Shift-8": () => {
        applyListToggle(this.editor, "bulletList");
        return true;
      },
      "Mod-Shift-7": () => {
        applyListToggle(this.editor, "orderedList");
        return true;
      },
    };
  },
});

export function NoteEditor({
  note,
  chapters,
  tagSuggestions,
  onSave,
  onClose,
  onJump,
}: NoteEditorProps) {
  const { t } = useLanguage();
  const noteRef = useRef(note);
  noteRef.current = note;
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;
  // Modo lectura por defecto: al abrir una nota no se puede modificar nada
  // hasta pulsar «Editar», para no tocar lo ya escrito por accidente.
  const [editing, setEditing] = useState(false);
  const [tags, setTags] = useState(note.tags);
  const tagsRef = useRef(note.tags);
  const tagsKey = note.tags.join("\u0000");
  useEffect(() => {
    tagsRef.current = note.tags;
    setTags(note.tags);
  }, [note.id, tagsKey]);
  const pendingRef = useRef<{ timer: number; note: Note | null }>({ timer: 0, note: null });
  const noticeTimerRef = useRef(0);
  const [clipboardNotice, setClipboardNotice] = useState<string | null>(null);
  const [pasteFallbackOpen, setPasteFallbackOpen] = useState(false);
  const [pasteDraft, setPasteDraft] = useState("");
  const [, rerender] = useReducer((value: number) => value + 1, 0);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const revealFrameRef = useRef(0);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3] } }),
      NoteImage,
      ListSelectionShortcuts,
      Placeholder.configure({
        placeholder: note.cfiAnchor ? t("Escribe tu nota…") : t("Escribe tu apunte…"),
      }),
    ],
    content: parseNoteJson(note.contentJson),
    editable: false,
    editorProps: {
      attributes: { class: "note-prose min-h-[180px]" },
      handlePaste: (view, event) => {
        const images = Array.from(event.clipboardData?.items ?? [])
          .filter((item) => item.type.startsWith("image/"))
          .map((item) => item.getAsFile())
          .filter((file): file is File => file !== null);
        if (images.length === 0) return false;
        event.preventDefault();
        const { from, to } = view.state.selection;
        void insertImages(images, { from, to });
        return true;
      },
    },
    onUpdate: ({ editor: current }) => {
      const json = current.getJSON();
      const updated: Note = {
        ...noteRef.current,
        tags: tagsRef.current,
        contentJson: JSON.stringify(json),
        contentMarkdown: noteToMarkdown(json),
        updatedAt: null,
      };
      pendingRef.current.note = updated;
      window.clearTimeout(pendingRef.current.timer);
      pendingRef.current.timer = window.setTimeout(() => {
        pendingRef.current.note = null;
        void onSaveRef.current(updated);
      }, 600);
    },
  });

  // Mantiene el cursor (y con él la última línea escrita) dentro de la zona
  // visible cuando el teclado en pantalla reduce la altura del panel.
  const revealCaret = useCallback(() => {
    const scroller = scrollRef.current;
    if (!scroller || !editor || editor.isDestroyed || !editor.isFocused) return;
    let top: number;
    let bottom: number;
    const selection = window.getSelection();
    const range =
      selection && selection.rangeCount > 0 && scroller.contains(selection.anchorNode)
        ? selection.getRangeAt(0)
        : null;
    const rects = range ? Array.from(range.getClientRects()) : [];
    const caretRect = rects.length > 0 ? rects[rects.length - 1] : null;
    if (caretRect && (caretRect.height > 0 || caretRect.top !== 0)) {
      top = caretRect.top;
      bottom = caretRect.bottom;
    } else {
      try {
        const coords = editor.view.coordsAtPos(editor.state.selection.to, 1);
        top = coords.top;
        bottom = coords.bottom;
      } catch {
        return;
      }
    }
    const box = scroller.getBoundingClientRect();
    const delta = caretScrollDelta({
      caretTop: top,
      caretBottom: bottom,
      boxTop: box.top,
      boxBottom: box.bottom,
    });
    if (delta !== 0) scroller.scrollTop += delta;
  }, [editor]);

  const scheduleReveal = useCallback(() => {
    window.cancelAnimationFrame(revealFrameRef.current);
    revealFrameRef.current = window.requestAnimationFrame(() => {
      revealFrameRef.current = 0;
      revealCaret();
    });
  }, [revealCaret]);

  // El modo lectura solo quita la edición: el texto sigue seleccionable y
  // el autoguardado pendiente termina sin cambios.
  useEffect(() => {
    if (!editor) return;
    editor.setEditable(editing);
    if (editing) {
      editor.commands.focus("end");
      scheduleReveal();
    }
  }, [editor, editing, scheduleReveal]);

  useEffect(() => {
    if (!editor) return;
    editor.on("transaction", rerender);
    return () => {
      editor.off("transaction", rerender);
    };
  }, [editor]);

  useEffect(() => {
    if (!editor) return;
    const onEdit = () => scheduleReveal();
    editor.on("focus", onEdit);
    editor.on("update", onEdit);
    editor.on("selectionUpdate", onEdit);
    return () => {
      editor.off("focus", onEdit);
      editor.off("update", onEdit);
      editor.off("selectionUpdate", onEdit);
      window.cancelAnimationFrame(revealFrameRef.current);
    };
  }, [editor, scheduleReveal]);

  useEffect(() => {
    if (!editor) return;
    const onViewportChange = () => scheduleReveal();
    window.addEventListener("resize", onViewportChange);
    window.visualViewport?.addEventListener("resize", onViewportChange);
    window.visualViewport?.addEventListener("scroll", onViewportChange);
    return () => {
      window.removeEventListener("resize", onViewportChange);
      window.visualViewport?.removeEventListener("resize", onViewportChange);
      window.visualViewport?.removeEventListener("scroll", onViewportChange);
    };
  }, [editor, scheduleReveal]);

  useEffect(
    () => () => {
      window.clearTimeout(pendingRef.current.timer);
      window.clearTimeout(noticeTimerRef.current);
      if (pendingRef.current.note) void onSaveRef.current(pendingRef.current.note);
    },
    [],
  );

  function commitTags(next: string[]) {
    const normalized = normalizeTags(next);
    tagsRef.current = normalized;
    setTags(normalized);
    const json = editor?.getJSON() ?? parseNoteJson(noteRef.current.contentJson);
    const updated: Note = {
      ...noteRef.current,
      tags: normalized,
      contentJson: JSON.stringify(json),
      contentMarkdown: noteToMarkdown(json),
      updatedAt: null,
    };
    // Cancelar el autoguardado pendiente evita que escriba después con las
    // etiquetas viejas y pise este cambio.
    window.clearTimeout(pendingRef.current.timer);
    pendingRef.current.note = null;
    void onSaveRef.current(updated);
  }

  function showClipboardNotice(message: string) {
    setClipboardNotice(message);
    window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setClipboardNotice(null), 2000);
  }

  async function copyNoteText() {
    if (!editor) return;
    const { from, to } = editor.state.selection;
    const text =
      from !== to
        ? editor.state.doc.textBetween(from, to, "\n")
        : editor.getText({ blockSeparator: "\n" });
    if (!text.trim()) {
      showClipboardNotice(t("No hay texto que copiar."));
      return;
    }
    showClipboardNotice((await copyText(text)) ? t("Texto copiado.") : t("No se pudo copiar."));
  }

  function insertPlainText(text: string) {
    if (!editor) return;
    const safe = text
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/\r\n/g, "\n")
      .replace(/\n/g, "<br>");
    editor.chain().focus().insertContent(safe).run();
  }

  async function insertImages(files: File[], position?: number | { from: number; to: number }) {
    if (!editor) return;
    const accepted = files.filter(
      (file) =>
        ["image/png", "image/jpeg", "image/webp", "image/gif"].includes(file.type) &&
        file.size <= MAX_PASTED_IMAGE_BYTES,
    );
    if (accepted.length === 0) {
      showClipboardNotice(t("La imagen supera 5 MB o su formato no es compatible."));
      return;
    }
    try {
      const sources = await Promise.all(accepted.map(fileAsDataUrl));
      insertImageSources(sources, position, accepted.map((file) => file.name || "Imagen pegada"));
    } catch {
      showClipboardNotice(t("No se pudo pegar la imagen."));
    }
  }

  function insertImageSources(
    sources: string[],
    position?: number | { from: number; to: number },
    alts: string[] = [],
  ) {
    if (!editor) return;
    const content: JSONContent[] = sources
      .filter(isSafeNoteImageSource)
      .map((src, index) => ({
        type: "image",
        attrs: { src, alt: alts[index] || "Imagen pegada" },
      }));
    if (content.length === 0) return;
    try {
      const chain = editor.chain().focus();
      if (position !== undefined) chain.setTextSelection(position);
      chain.insertContent(content).run();
      showClipboardNotice("Imagen pegada.");
    } catch {
      showClipboardNotice(t("No se pudo pegar la imagen."));
    }
  }

  async function pasteText() {
    if (!editor) return;
    const nativeImage = window.MinervaNative?.readClipboardImage?.();
    if (nativeImage && isSafeNoteImageSource(nativeImage)) {
      insertImageSources([nativeImage]);
      return;
    }
    if (isTauri) {
      try {
        const desktopImage = await invoke<string | null>("read_clipboard_image");
        if (desktopImage && isSafeNoteImageSource(desktopImage)) {
          insertImageSources([desktopImage]);
          return;
        }
      } catch {
        // En navegador o en plataformas sin lectura nativa se intenta la API web.
      }
    }
    try {
      const clipboardItems = await navigator.clipboard?.read?.();
      const imageFiles: File[] = [];
      for (const item of clipboardItems ?? []) {
        const imageType = item.types.find((type) => type.startsWith("image/"));
        if (imageType) {
          const blob = await item.getType(imageType);
          imageFiles.push(new File([blob], "imagen-pegada", { type: blob.type }));
        }
      }
      if (imageFiles.length > 0) {
        await insertImages(imageFiles);
        return;
      }
    } catch {
      // Algunos WebView permiten pegar con Ctrl+V pero bloquean la lectura web.
    }
    const text = await readClipboardText();
    if (text === null || text === "") {
      // El navegador/WebView puede negar la lectura del portapapeles: se
      // ofrece pegarla a mano con Ctrl+V, que siempre funciona en un textarea.
      setPasteDraft("");
      setPasteFallbackOpen(true);
      showClipboardNotice(t("Pega aquí con Ctrl+V y pulsa «Insertar»."));
      return;
    }
    insertPlainText(text);
    showClipboardNotice(t("Pegado."));
  }

  function setChapter(value: string) {
    const chapterIndex = value === "global" ? null : Number(value);
    const chapterTitle =
      chapterIndex === null
        ? null
        : (chapters.find((chapter) => chapter.index === chapterIndex)?.title ?? null);
    void onSave({
      ...noteRef.current,
      tags: tagsRef.current,
      chapterIndex,
      chapterTitle,
      updatedAt: null,
    });
  }

  const chain = () => editor?.chain().focus();

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 border-b border-border-subtle p-3">
        <button
          type="button"
          onClick={onClose}
          aria-label={t(note.cfiAnchor ? "Volver a la lista de notas" : "Volver a la lista de apuntes")}
          className="inline-flex h-8 w-8 items-center justify-center rounded-control text-ink-muted transition-colors hover:bg-surface-raised hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <ArrowLeft aria-hidden className="h-4 w-4" />
        </button>
        <select
          value={note.chapterIndex === null ? "global" : String(note.chapterIndex)}
          onChange={(event) => setChapter(event.target.value)}
          disabled={!editing}
          aria-label={t("Capítulo de la nota")}
          className="h-8 min-w-0 flex-1 appearance-none rounded-control border border-border-strong bg-surface px-3 text-xs outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-60"
        >
          <option value="global">{t("Todo el libro")}</option>
          {chapters.map((chapter) => (
            <option key={chapter.index} value={chapter.index}>
              {chapter.title}
            </option>
          ))}
        </select>
        <div
          role="group"
          aria-label={t("Modo del editor")}
          className="flex h-8 shrink-0 items-center gap-0.5 rounded-control bg-surface-raised p-0.5"
        >
          <button
            type="button"
            aria-pressed={!editing}
            title={t("Consultar sin modificar la nota")}
            onClick={() => setEditing(false)}
            className={cn(
              "inline-flex h-7 items-center gap-1 rounded-control px-2 text-[11px] font-medium transition-colors",
              !editing ? "bg-accent text-accent-contrast" : "text-ink-muted hover:text-ink",
            )}
          >
            <Eye aria-hidden className="h-3.5 w-3.5" />
            {t("Lectura")}
          </button>
          <button
            type="button"
            aria-pressed={editing}
            title={t("Permitir escribir y dar formato")}
            onClick={() => setEditing(true)}
            className={cn(
              "inline-flex h-7 items-center gap-1 rounded-control px-2 text-[11px] font-medium transition-colors",
              editing ? "bg-accent text-accent-contrast" : "text-ink-muted hover:text-ink",
            )}
          >
            <Pencil aria-hidden className="h-3.5 w-3.5" />
            {t("Editar")}
          </button>
        </div>
      </div>

      {note.quotedText && (
        <button
          type="button"
          onClick={() => note.cfiAnchor && onJump(note.cfiAnchor)}
          disabled={!note.cfiAnchor}
          title={t(note.cfiAnchor ? "Ir al pasaje citado" : "Posición no disponible")}
          className="note-quote mx-3 mt-3 border-l border-border-strong pl-2.5 text-left text-xs italic leading-relaxed text-ink-muted transition-colors enabled:hover:text-ink disabled:cursor-default"
        >
          <span className="note-quote-text">«{note.quotedText}»</span>
          {note.cfiAnchor && <Link2 aria-hidden className="ml-1 inline h-3 w-3" />}
        </button>
      )}

      <div className="px-3 pt-3">
        <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-ink-muted">
          {t("Temas")}
        </p>
        <TagInput
          value={tags}
          suggestions={tagSuggestions}
          onChange={commitTags}
          disabled={!editing}
          label={t("Temas de la nota")}
          placeholder={t("Añadir tema… (#tema/subtema)")}
        />
      </div>

      {editing && (
      <div className="flex flex-wrap items-center gap-0.5 border-b border-border-subtle px-3 py-2">
        <ToolButton label={t("Deshacer")} disabled={!editor?.can().undo()} onClick={() => chain()?.undo().run()}>
          <Undo2 aria-hidden className="h-3.5 w-3.5" />
        </ToolButton>
        <ToolButton label={t("Rehacer")} disabled={!editor?.can().redo()} onClick={() => chain()?.redo().run()}>
          <Redo2 aria-hidden className="h-3.5 w-3.5" />
        </ToolButton>
        <div aria-hidden className="mx-1 h-5 w-px bg-border-subtle" />
        <ToolButton label={t("Encabezado 1")} active={editor?.isActive("heading", { level: 1 })} onClick={() => chain()?.toggleHeading({ level: 1 }).run()}>
          <Heading1 aria-hidden className="h-3.5 w-3.5" />
        </ToolButton>
        <ToolButton label={t("Encabezado 2")} active={editor?.isActive("heading", { level: 2 })} onClick={() => chain()?.toggleHeading({ level: 2 }).run()}>
          <Heading2 aria-hidden className="h-3.5 w-3.5" />
        </ToolButton>
        <ToolButton label={t("Encabezado 3")} active={editor?.isActive("heading", { level: 3 })} onClick={() => chain()?.toggleHeading({ level: 3 }).run()}>
          <Heading3 aria-hidden className="h-3.5 w-3.5" />
        </ToolButton>
        <div aria-hidden className="mx-1 h-5 w-px bg-border-subtle" />
        <ToolButton label={t("Negrita")} active={editor?.isActive("bold")} onClick={() => chain()?.toggleBold().run()}>
          <Bold aria-hidden className="h-3.5 w-3.5" />
        </ToolButton>
        <ToolButton label={t("Cursiva")} active={editor?.isActive("italic")} onClick={() => chain()?.toggleItalic().run()}>
          <Italic aria-hidden className="h-3.5 w-3.5" />
        </ToolButton>
        <ToolButton label={t("Subrayado")} active={editor?.isActive("underline")} onClick={() => chain()?.toggleUnderline().run()}>
          <Underline aria-hidden className="h-3.5 w-3.5" />
        </ToolButton>
        <ToolButton label={t("Tachado")} active={editor?.isActive("strike")} onClick={() => chain()?.toggleStrike().run()}>
          <Strikethrough aria-hidden className="h-3.5 w-3.5" />
        </ToolButton>
        <div aria-hidden className="mx-1 h-5 w-px bg-border-subtle" />
        <ToolButton label={t("Lista de viñetas")} active={editor?.isActive("bulletList")} onClick={() => applyListToggle(editor, "bulletList")}>
          <List aria-hidden className="h-3.5 w-3.5" />
        </ToolButton>
        <ToolButton label={t("Lista numerada")} active={editor?.isActive("orderedList")} onClick={() => applyListToggle(editor, "orderedList")}>
          <ListOrdered aria-hidden className="h-3.5 w-3.5" />
        </ToolButton>
        <ToolButton label={t("Cita")} active={editor?.isActive("blockquote")} onClick={() => chain()?.toggleBlockquote().run()}>
          <TextQuote aria-hidden className="h-3.5 w-3.5" />
        </ToolButton>
        <ToolButton label={t("Código")} active={editor?.isActive("codeBlock")} onClick={() => chain()?.toggleCodeBlock().run()}>
          <Code aria-hidden className="h-3.5 w-3.5" />
        </ToolButton>
        <ToolButton label={t("Separador")} onClick={() => chain()?.setHorizontalRule().run()}>
          <Minus aria-hidden className="h-3.5 w-3.5" />
        </ToolButton>
        <div aria-hidden className="mx-1 h-5 w-px bg-border-subtle" />
        <ToolButton label={t("Copiar texto")} onClick={() => void copyNoteText()}>
          <Copy aria-hidden className="h-3.5 w-3.5" />
        </ToolButton>
        <ToolButton label={t("Pegar texto")} onClick={() => void pasteText()}>
          <ClipboardPaste aria-hidden className="h-3.5 w-3.5" />
        </ToolButton>
      </div>
      )}

      {pasteFallbackOpen && (
        <div className="border-b border-border-subtle bg-surface-raised px-3 py-2.5">
          <label
            htmlFor="note-paste-fallback"
            className="block text-[11px] leading-relaxed text-ink-muted"
          >
            {t("El navegador no permite leer el portapapeles. Pega aquí con Ctrl+V y pulsa «Insertar».")}
          </label>
          <textarea
            id="note-paste-fallback"
            autoFocus
            rows={3}
            value={pasteDraft}
            onChange={(event) => setPasteDraft(event.target.value)}
            className="mt-1.5 w-full resize-y rounded-control border border-border-strong bg-surface px-2.5 py-2 text-xs text-ink outline-none focus-visible:ring-2 focus-visible:ring-accent"
          />
          <div className="mt-2 flex items-center gap-2">
            <button
              type="button"
              disabled={!pasteDraft.trim()}
              onClick={() => {
                insertPlainText(pasteDraft);
                setPasteDraft("");
                setPasteFallbackOpen(false);
                showClipboardNotice(t("Pegado."));
              }}
              className="inline-flex h-7 items-center rounded-control bg-accent px-3 text-[11px] font-medium text-accent-contrast transition-colors disabled:opacity-40"
            >
              {t("Insertar")}
            </button>
            <button
              type="button"
              onClick={() => {
                setPasteDraft("");
                setPasteFallbackOpen(false);
              }}
              className="inline-flex h-7 items-center rounded-control px-2 text-[11px] text-ink-muted transition-colors hover:bg-surface hover:text-ink"
            >
              {t("Cancelar")}
            </button>
          </div>
        </div>
      )}

      <div ref={scrollRef} className="scrollbar-thin min-h-0 flex-1 overflow-y-auto p-4">
        {!editing && editor?.isEmpty && (
          <p className="text-sm italic leading-relaxed text-ink-muted">
            {t("Nota vacía. Pulsa «Editar» para escribir.")}
          </p>
        )}
        <EditorContent editor={editor} />
      </div>

      <p className="border-t border-border-subtle px-4 py-2 font-mono text-[10px] text-ink-muted" role="status">
        {clipboardNotice ??
          (editing
            ? t("Se guarda solo mientras escribes.")
            : t("Modo lectura · pulsa «Editar» para modificar la nota."))}
      </p>
    </div>
  );
}
