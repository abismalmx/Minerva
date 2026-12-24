/** Cálculos puros del teclado en pantalla y del desplazamiento del cursor. */

export interface VisualViewportMetrics {
  innerHeight: number;
  height: number;
  offsetTop: number;
  scale: number;
}

export interface CaretBox {
  caretTop: number;
  caretBottom: number;
  boxTop: number;
  boxBottom: number;
}

const MIN_KEYBOARD_HEIGHT = 80;
const MAX_NORMAL_SCALE = 1.05;
const REVEAL_MARGIN = 16;

/** Altura tapada por el teclado cuando el sistema no encoge el layout. */
export function keyboardInsetFromViewport(metrics: VisualViewportMetrics): number {
  if (metrics.scale > MAX_NORMAL_SCALE) return 0;
  const hidden = metrics.innerHeight - (metrics.height + metrics.offsetTop);
  return hidden >= MIN_KEYBOARD_HEIGHT ? Math.round(hidden) : 0;
}

/** Delta que debe sumarse a scrollTop para dejar visible el cursor. */
export function caretScrollDelta({
  caretTop,
  caretBottom,
  boxTop,
  boxBottom,
}: CaretBox): number {
  const margin = Math.min(REVEAL_MARGIN, Math.max(0, (boxBottom - boxTop) / 4));
  if (caretBottom > boxBottom - margin) return caretBottom - (boxBottom - margin);
  if (caretTop < boxTop + margin) return caretTop - (boxTop + margin);
  return 0;
}
