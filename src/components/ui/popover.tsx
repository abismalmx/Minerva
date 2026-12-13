/** Popover anclado con cierre por clic exterior y Escape. */
import { useEffect, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";

import { cn } from "../../lib/utils";

export interface PopoverProps {
  render: (state: { open: boolean; toggle: () => void }) => ReactNode;
  children: ReactNode | ((close: () => void) => ReactNode);
  align?: "start" | "end";
  className?: string;
}

export function Popover({ render, children, align = "end", className }: PopoverProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const close = () => setOpen(false);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
        rootRef.current?.querySelector("button")?.focus();
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      {render({ open, toggle: () => setOpen((current) => !current) })}
      {open && (
        <div
          className={cn(
            "assemble absolute top-full z-30 mt-2 rounded-panel border border-border-subtle bg-surface p-4",
            "shadow-[0_2px_4px_var(--minerva-shadow),0_18px_36px_-18px_var(--minerva-shadow)]",
            align === "end" ? "right-0" : "left-0",
            className,
          )}
          style={{ "--assemble-from": "translateY(-8px)" } as CSSProperties}
        >
          {typeof children === "function" ? children(close) : children}
        </div>
      )}
    </div>
  );
}
