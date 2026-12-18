/**
 * Visor de imágenes del libro: zoom 1–4× (botones y rueda), paneo por
 * arrastre cuando hay zoom, restablecer y pie con el texto alternativo.
 * La rueda usa un listener nativo no pasivo: el onWheel de React es pasivo
 * y no puede impedir el scroll de la página anfitriona.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties, PointerEvent as ReactPointerEvent } from "react";
import { RotateCcw, X, ZoomIn, ZoomOut } from "lucide-react";

import { Button } from "../ui/button";
import { cn } from "../../lib/utils";
import { useLanguage } from "../../lib/language";

const MIN_SCALE = 1;
const MAX_SCALE = 4;

export interface ImageWindowProps {
  src: string;
  alt: string | null;
  onClose: () => void;
}

export function ImageWindow({ src, alt, onClose }: ImageWindowProps) {
  const { t } = useLanguage();
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [failed, setFailed] = useState(false);
  const [dragging, setDragging] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const scaleRef = useRef(scale);
  scaleRef.current = scale;
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  const clampOffset = useCallback((next: { x: number; y: number }, nextScale: number) => {
    const stage = stageRef.current;
    if (!stage || nextScale <= MIN_SCALE) return { x: 0, y: 0 };
    const rect = stage.getBoundingClientRect();
    const maxX = ((nextScale - 1) * rect.width) / 2;
    const maxY = ((nextScale - 1) * rect.height) / 2;
    return {
      x: Math.min(maxX, Math.max(-maxX, next.x)),
      y: Math.min(maxY, Math.max(-maxY, next.y)),
    };
  }, []);

  const zoomTo = useCallback(
    (next: number) => {
      const clamped = Math.min(MAX_SCALE, Math.max(MIN_SCALE, next));
      setScale(clamped);
      setOffset((current) => clampOffset(current, clamped));
    },
    [clampOffset],
  );

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      zoomTo(scaleRef.current * (event.deltaY < 0 ? 1.2 : 1 / 1.2));
    };
    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => stage.removeEventListener("wheel", onWheel);
  }, [zoomTo]);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (scale <= MIN_SCALE || failed) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: offset.x,
      originY: offset.y,
    };
    setDragging(true);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    setOffset(
      clampOffset(
        {
          x: drag.originX + (event.clientX - drag.startX),
          y: drag.originY + (event.clientY - drag.startY),
        },
        scale,
      ),
    );
  };

  const endDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId === event.pointerId) {
      dragRef.current = null;
      setDragging(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("Imagen del libro")}
        onClick={(event) => event.stopPropagation()}
        className="assemble flex max-h-[92vh] w-full max-w-[92vw] flex-col overflow-hidden rounded-panel border border-border-strong bg-surface shadow-[0_24px_64px_-24px_var(--minerva-shadow)]"
        style={{ "--assemble-from": "translateY(16px)" } as CSSProperties}
      >
        <div className="flex items-center justify-between gap-3 border-b border-border-subtle p-3">
          <h2 className="font-display text-sm font-bold uppercase tracking-[0.1em] text-ink-muted">
            Imagen
          </h2>
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("Alejar")}
              title={t("Alejar")}
              disabled={scale <= MIN_SCALE || failed}
              onClick={() => zoomTo(scale / 1.4)}
            >
              <ZoomOut aria-hidden className="h-4 w-4" />
            </Button>
            <span className="w-12 text-center font-mono text-[11px] tabular-nums text-ink-muted">
              {Math.round(scale * 100)}%
            </span>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("Acercar")}
              title={t("Acercar")}
              disabled={scale >= MAX_SCALE || failed}
              onClick={() => zoomTo(scale * 1.4)}
            >
              <ZoomIn aria-hidden className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("Restablecer zoom")}
              title={t("Restablecer")}
              disabled={failed}
              onClick={() => {
                setScale(MIN_SCALE);
                setOffset({ x: 0, y: 0 });
              }}
            >
              <RotateCcw aria-hidden className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={onClose}
              aria-label={t("Cerrar imagen")}
              title={t("Cerrar (Esc)")}
              autoFocus
            >
              <X aria-hidden className="h-4 w-4" />
            </Button>
          </div>
        </div>
        <div
          ref={stageRef}
          className={cn(
            "relative flex h-[70vh] min-h-0 flex-1 touch-none items-center justify-center overflow-hidden bg-canvas",
            scale > MIN_SCALE && !failed && (dragging ? "cursor-grabbing" : "cursor-grab"),
          )}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        >
          {failed ? (
            <p role="status" className="px-6 text-center text-sm text-ink-muted">
              No se pudo ampliar esta imagen.
            </p>
          ) : (
            <img
              src={src}
              alt={alt ?? ""}
              draggable={false}
              onError={() => setFailed(true)}
              className="max-h-full max-w-full select-none object-contain"
              style={{
                transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})`,
                transition: dragging ? "none" : "transform 150ms ease-out",
              }}
            />
          )}
        </div>
        {alt && !failed && (
          <p className="border-t border-border-subtle px-4 py-2 text-xs leading-relaxed text-ink-muted">
            {alt}
          </p>
        )}
      </div>
    </div>
  );
}
