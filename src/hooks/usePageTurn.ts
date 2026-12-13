/**
 * Controlador de paso de página del lector: bloquea dobles pulsaciones,
 * coordina Foliate con las transiciones de la app. Cuando el motor no
 * compone instantáneas, los efectos se aplican sobre el marco del lector.
 */
import { useCallback, useRef } from "react";
import type { RefObject } from "react";
import type { View } from "foliate-js/view.js";

import {
  PAGE_TURN_DURATION_MS,
  type PageTurn,
} from "../lib/reader-settings";
import { captureReaderPage } from "../lib/page-curl";
import { createPageAnimation, settlePageAnimation } from "../lib/page-animation";

export type PageTurnZone = "left" | "right";

interface DragRelease {
  progress: number;
  velocity: number;
}

interface PageTurnOptions {
  viewRef: RefObject<View | null>;
  pageFrameRef: RefObject<HTMLElement | null>;
  pageTurn: PageTurn;
  reducedMotion: boolean;
}

/**
 * Aplica una vista previa en vivo sobre el marco del lector mientras el usuario
 * arrastra el dedo para pasar de página (progress en [0, 1]).
 */
export function applyDragPreview(
  frame: HTMLElement | null,
  kind: PageTurn,
  zone: PageTurnZone,
  progress: number,
) {
  if (!frame || kind === "instant") return;
  const p = Math.max(0, Math.min(1, progress));
  const dir = zone === "right" ? 1 : -1;
  frame.style.transition = "none";
  if (kind === "fade") {
    frame.style.opacity = String(1 - p * 0.7);
    return;
  }
  if (kind === "slide" || kind === "cover") {
    frame.style.transform = `translateX(${-dir * p * 45}%)`;
    if (kind === "cover") {
      frame.style.filter = `drop-shadow(${-dir * 10}px 0 18px rgb(0 0 0 / ${0.35 * p}))`;
    }
    return;
  }
  frame.style.transformOrigin =
    kind === "flip"
      ? "center center"
      : zone === "right"
        ? "left center"
        : "right center";
  const angle = -dir * p * 65;
  if (kind === "book") {
    const bend = -dir * p * 6;
    const scale = 1 - p * 0.04;
    const shadow = 0.35 * p;
    frame.style.transform = `perspective(850px) rotateY(${angle}deg) skewY(${bend}deg) scale(${scale})`;
    frame.style.filter = `drop-shadow(${-dir * 12 * p}px 8px 14px rgb(0 0 0 / ${shadow})) brightness(${1 - p * 0.1})`;
  } else {
    frame.style.transform = `perspective(950px) rotateY(${angle}deg) scale(${1 - p * 0.04})`;
  }
}

export function resetDragPreview(frame: HTMLElement | null, animate = true) {
  if (!frame) return;
  frame.style.transition = animate
    ? "transform 180ms cubic-bezier(0.22, 0.61, 0.36, 1), opacity 180ms ease-out, filter 180ms ease-out"
    : "";
  frame.style.transform = "";
  frame.style.transformOrigin = "";
  frame.style.filter = "";
  frame.style.opacity = "";
}

export function usesPageSnapshots(): boolean {
  return true;
}

export function usePageTurn({
  viewRef,
  pageFrameRef,
  pageTurn,
  reducedMotion,
}: PageTurnOptions) {
  const pageTurnRef = useRef(pageTurn);
  pageTurnRef.current = pageTurn;
  const reducedMotionRef = useRef(reducedMotion);
  reducedMotionRef.current = reducedMotion;
  const activeTurnRef = useRef<Promise<boolean> | null>(null);
  const pendingRef = useRef<PageTurnZone | null>(null);

  const turnOnce = useCallback(
    async (zone: PageTurnZone, release?: DragRelease): Promise<boolean> => {
      const view = viewRef.current;
      if (!view?.isConnected) return false;

      const renderer = view.renderer as unknown as {
        atStart?: boolean;
        atEnd?: boolean;
      };
      const forward = (zone === "right") !== (view.book.dir === "rtl");
      if (forward ? renderer.atEnd : renderer.atStart) return false;

      const kind = pageTurnRef.current;
      const reduce = reducedMotionRef.current;
      let navigation: Promise<void> | undefined;
      const go = () => (navigation ??= Promise.resolve().then(() =>
        zone === "left" ? view.goLeft() : view.goRight(),
      ));

      let turned = false;
      try {
        if (reduce || kind === "instant") {
          await go();
          turned = true;
          return true;
        }
        const frame = pageFrameRef.current;
        if (!frame) {
          await go();
          return true;
        }
        resetDragPreview(frame, false);
        const snapshot = captureReaderPage(frame, view);
        if (!snapshot) {
          await go();
          return true;
        }
        const animation = createPageAnimation(frame, snapshot, kind, zone === "left");
        const from = kind === "slide" ? (release?.progress ?? 0) * 0.45 : 0;
        animation.draw(from);
        const wasAnimated = view.renderer.hasAttribute("animated");
        view.renderer.removeAttribute("animated");
        document.documentElement.dataset.pageTurn = kind;
        document.documentElement.dataset.pageTurnZone = zone;
        try {
          await go();
          // Embedded and background WebViews can postpone animation frames.
          await new Promise<void>((resolve) => {
            const deadline = window.setTimeout(resolve, 100);
            requestAnimationFrame(() => requestAnimationFrame(() => {
              window.clearTimeout(deadline);
              resolve();
            }));
          });
          if (kind === "cover") {
            const incoming = captureReaderPage(frame, view);
            if (incoming) animation.setIncoming(incoming);
          }
          await settlePageAnimation(animation, from, 1,
            Math.max(140, (kind === "book" || kind === "flip" ? 480 : PAGE_TURN_DURATION_MS) *
              (1 - from) - Math.max(0, release?.velocity ?? 0) * 30));
        } finally {
          animation.dispose();
          delete document.documentElement.dataset.pageTurn;
          delete document.documentElement.dataset.pageTurnZone;
          if (wasAnimated && pageTurnRef.current === "slide" && !reducedMotionRef.current) {
            view.renderer.setAttribute("animated", "");
          }
        }
        turned = true;
        return true;
      } catch {
        if (!turned) {
          try {
            await go();
            turned = true;
          } catch {
            // Si el motor también falla, no se bloquea la lectura.
          }
        }
        return turned;
      }
    },
    [pageFrameRef, viewRef],
  );

  const turn = useCallback((zone: PageTurnZone, release?: DragRelease): Promise<boolean> => {
    if (activeTurnRef.current) {
      pendingRef.current = zone;
      return Promise.resolve(false);
    }
    const view = viewRef.current;
    const run = async () => {
      try {
        const turned = await turnOnce(zone, release);
        while (pendingRef.current && view?.isConnected && viewRef.current === view) {
          const pending = pendingRef.current;
          pendingRef.current = null;
          await turnOnce(pending);
        }
        return turned;
      } finally {
        pendingRef.current = null;
        activeTurnRef.current = null;
      }
    };
    const active = run();
    activeTurnRef.current = active;
    return active;
  }, [turnOnce, viewRef]);

  const waitForTurn = useCallback(() => activeTurnRef.current, []);
  return { turn, waitForTurn };
}
