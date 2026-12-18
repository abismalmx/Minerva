/** Índice navegable del libro (TOC real del EPUB, recursivo). */
import type { FoliateTocItem } from "foliate-js/view.js";

import { cn } from "../../lib/utils";
import { useLanguage } from "../../lib/language";

export interface TocPanelProps {
  toc: FoliateTocItem[];
  currentHref: string | null;
  onNavigate: (href: string) => void;
}

function TocList({
  items,
  depth,
  currentHref,
  onNavigate,
}: {
  items: FoliateTocItem[];
  depth: number;
  currentHref: string | null;
  onNavigate: (href: string) => void;
}) {
  return (
    <ol className={cn("flex flex-col gap-0.5", depth > 0 && "ml-3 border-l border-border-subtle pl-2")}>
      {items.map((item, position) => {
        const active = currentHref !== null && item.href === currentHref;
        return (
          <li key={`${item.href}-${position}`}>
            <button
              type="button"
              onClick={() => onNavigate(item.href)}
              aria-current={active ? "location" : undefined}
              className={cn(
                "w-full rounded-control px-3 py-2 text-left text-sm leading-snug transition-colors",
                "hover:bg-surface-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                active ? "bg-accent-soft font-medium text-accent" : "text-ink",
              )}
            >
              {item.label}
            </button>
            {item.subitems && item.subitems.length > 0 && (
              <TocList
                items={item.subitems}
                depth={depth + 1}
                currentHref={currentHref}
                onNavigate={onNavigate}
              />
            )}
          </li>
        );
      })}
    </ol>
  );
}

export function TocPanel({ toc, currentHref, onNavigate }: TocPanelProps) {
  const { t } = useLanguage();
  if (toc.length === 0) {
    return (
      <p className="px-4 py-6 text-sm text-ink-muted">
        {t("Este libro no trae índice.")}
      </p>
    );
  }
  return (
    <nav aria-label={t("Índice del libro")} className="p-3">
      <TocList items={toc} depth={0} currentHref={currentHref} onNavigate={onNavigate} />
    </nav>
  );
}
