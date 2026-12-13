/** Aviso efímero inferior (importación, borrado, errores recuperables). */
import { useEffect } from "react";
import type { CSSProperties } from "react";

import { cn } from "../../lib/utils";

export type ToastTone = "info" | "success" | "error";

export interface ToastData {
  id: number;
  message: string;
  tone: ToastTone;
}

const TONE_STYLES: Record<ToastTone, string> = {
  info: "border-info/40",
  success: "border-success/40",
  error: "border-danger/50",
};

export interface ToastProps {
  toast: ToastData;
  onDismiss: () => void;
}

export function Toast({ toast, onDismiss }: ToastProps) {
  useEffect(() => {
    const timer = window.setTimeout(onDismiss, 5000);
    return () => window.clearTimeout(timer);
  }, [toast.id, onDismiss]);

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-6 z-50 flex justify-center px-4">
      <div
        role="status"
        aria-live="polite"
        className={cn(
          "assemble pointer-events-auto max-w-md rounded-control border bg-surface px-5 py-3 text-sm text-ink",
          "shadow-[0_8px_24px_-12px_var(--minerva-shadow)]",
          TONE_STYLES[toast.tone],
        )}
        style={{ "--assemble-from": "translateY(12px)" } as CSSProperties}
      >
        {toast.message}
      </div>
    </div>
  );
}