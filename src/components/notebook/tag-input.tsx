/**
 * Entrada de etiquetas `#tema/subtema` con chips y sugerencias del libro.
 * Controlada: cada alta o baja entrega el array canónico al padre.
 */
import { useId, useMemo, useRef, useState } from "react";
import { Hash, X } from "lucide-react";

import { normalizeTags, splitTagInput, suggestTags } from "../../lib/tags";
import { cn } from "../../lib/utils";
import { useLanguage } from "../../lib/language";

export interface TagInputProps {
  value: string[];
  onChange: (tags: string[]) => void;
  suggestions?: string[];
  placeholder?: string;
  autoFocus?: boolean;
  compact?: boolean;
  disabled?: boolean;
  label?: string;
}

export function TagInput({
  value,
  onChange,
  suggestions = [],
  placeholder,
  autoFocus = false,
  compact = false,
  disabled = false,
  label,
}: TagInputProps) {
  const { t } = useLanguage();
  const [draft, setDraft] = useState("");
  const [active, setActive] = useState(-1);
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  const filtered = useMemo(() => {
    if (!draft.trim()) return [];
    return suggestTags(suggestions, draft, 8).filter((tag) => !value.includes(tag));
  }, [draft, suggestions, value]);

  function emit(next: string[]) {
    const normalized = normalizeTags(next);
    if (
      normalized.length === value.length &&
      normalized.every((tag, index) => tag === value[index])
    ) {
      return;
    }
    onChange(normalized);
  }

  function addTags(raw: string) {
    const added = splitTagInput(raw);
    if (added.length === 0) {
      setDraft("");
      return;
    }
    emit([...value, ...added]);
    setDraft("");
    setActive(-1);
    inputRef.current?.focus();
  }

  function removeTag(tag: string) {
    emit(value.filter((entry) => entry !== tag));
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      if (filtered.length === 0) return;
      event.preventDefault();
      setActive((current) => (current + 1) % filtered.length);
      return;
    }
    if (event.key === "ArrowUp") {
      if (filtered.length === 0) return;
      event.preventDefault();
      setActive((current) => (current <= 0 ? filtered.length - 1 : current - 1));
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      if (active >= 0 && filtered[active]) addTags(filtered[active]);
      else addTags(draft);
      return;
    }
    if (event.key === "," || event.key === ";") {
      event.preventDefault();
      addTags(draft);
      return;
    }
    if (event.key === "Backspace" && draft === "" && value.length > 0) {
      event.preventDefault();
      removeTag(value[value.length - 1]);
      return;
    }
    if (event.key === "Escape") {
      setActive(-1);
      setOpen(false);
    }
  }

  const chipClass = compact
    ? "inline-flex h-6 max-w-full items-center gap-0.5 rounded-control bg-accent-soft px-1.5 text-[11px] font-medium text-accent"
    : "inline-flex h-7 max-w-full items-center gap-1 rounded-control bg-accent-soft px-2 text-xs font-medium text-accent";

  return (
    <div className="relative min-w-0">
      <div
        className={cn(
          "flex min-w-0 flex-wrap items-center gap-1 rounded-control border border-border-strong bg-surface",
          compact ? "px-1.5 py-1" : "px-2 py-1.5",
          disabled && "opacity-50",
        )}
        onClick={() => inputRef.current?.focus()}
      >
        {value.map((tag) => (
          <span key={tag} className={chipClass} title={`#${tag}`}>
            <span className="min-w-0 truncate">#{tag}</span>
            <button
              type="button"
              disabled={disabled}
              onClick={(event) => {
                event.stopPropagation();
                removeTag(tag);
              }}
              aria-label={`${t("Quitar etiqueta")} #${tag}`}
              className="-mr-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-accent/80 transition-colors hover:bg-accent/15 hover:text-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
            >
              <X aria-hidden className="h-2.5 w-2.5" />
            </button>
          </span>
        ))}

        <label className="flex min-w-20 flex-1 items-center gap-1">
          <span className="sr-only">{label ?? t("Etiquetas")}</span>
          <Hash aria-hidden className="h-3 w-3 shrink-0 text-ink-muted" />
          <input
            ref={inputRef}
            type="text"
            value={draft}
            disabled={disabled}
            autoFocus={autoFocus}
            autoComplete="off"
            spellCheck={false}
          placeholder={placeholder ?? t("Añadir tema…")}
            aria-label={label ?? t("Etiquetas")}
            aria-autocomplete="list"
            aria-expanded={open && filtered.length > 0}
            aria-controls={open && filtered.length > 0 ? listId : undefined}
            aria-activedescendant={
              active >= 0 ? `${listId}-${active}` : undefined
            }
            onFocus={() => setOpen(true)}
            onChange={(event) => {
              setDraft(event.target.value);
              setActive(-1);
              setOpen(true);
            }}
            onKeyDown={handleKeyDown}
            onBlur={() => {
              setActive(-1);
              setOpen(false);
            }}
            className={cn(
              "min-w-0 flex-1 bg-transparent text-ink outline-none placeholder:text-ink-muted/70",
              compact ? "h-5 text-[11px]" : "h-5 text-xs",
            )}
          />
        </label>
      </div>

      {open && filtered.length > 0 && (
        <ul
          id={listId}
          role="listbox"
          aria-label={t("Sugerencias de etiquetas")}
          className="absolute left-0 right-0 top-full z-50 mt-1 max-h-44 overflow-y-auto rounded-control border border-border-subtle bg-surface py-1 shadow-[0_2px_6px_var(--minerva-shadow),0_16px_28px_-18px_var(--minerva-shadow)]"
        >
          {filtered.map((tag, index) => (
            <li key={tag} role="presentation">
              <button
                id={`${listId}-${index}`}
                type="button"
                role="option"
                aria-selected={index === active}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => addTags(tag)}
                className={cn(
                  "flex w-full items-center gap-1.5 px-2.5 py-1.5 text-left text-[11px] text-ink transition-colors",
                  index === active ? "bg-surface-raised" : "hover:bg-surface-raised",
                )}
              >
                <Hash aria-hidden className="h-3 w-3 shrink-0 text-accent" />
                <span className="truncate">{tag}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Chips de solo lectura; se usan en tarjetas y resúmenes. */
export function TagChips({
  tags,
  onSelect,
  compact = false,
}: {
  tags: string[];
  onSelect?: (tag: string) => void;
  compact?: boolean;
}) {
  if (tags.length === 0) return null;
  return (
    <div className="flex min-w-0 flex-wrap gap-1">
      {tags.map((tag) => {
        const className = cn(
          "inline-flex max-w-full items-center rounded-control bg-accent-soft font-medium text-accent",
          compact ? "h-5 px-1.5 text-[10px]" : "h-6 px-2 text-[11px]",
          onSelect && "transition-colors hover:bg-accent/15",
        );
        const content = <span className="truncate">#{tag}</span>;
        return onSelect ? (
          <button
            key={tag}
            type="button"
            onClick={() => onSelect(tag)}
            title={`Filtrar por #${tag}`}
            className={cn(className, "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent")}
          >
            {content}
          </button>
        ) : (
          <span key={tag} className={className} title={`#${tag}`}>
            {content}
          </span>
        );
      })}
    </div>
  );
}
