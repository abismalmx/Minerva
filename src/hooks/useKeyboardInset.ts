/**
 * Publica en `--minerva-keyboard-inset` la franja inferior que tapa el teclado
 * en pantalla cuando el sistema no encoge el layout (Android edge-to-edge).
 * Si el WebView ya se redimensiona (adjustResize / padding nativo), la franja
 * es 0 y el panel no se desplaza dos veces.
 */
import { useEffect } from "react";

import { keyboardInsetFromViewport } from "../lib/keyboard";

const KEYBOARD_INSET_PROPERTY = "--minerva-keyboard-inset";

export function useKeyboardInset() {
  useEffect(() => {
    const root = document.documentElement;
    let frame = 0;

    const update = () => {
      frame = 0;
      const viewport = window.visualViewport;
      const inset = viewport
        ? keyboardInsetFromViewport({
            innerHeight: window.innerHeight,
            height: viewport.height,
            offsetTop: viewport.offsetTop,
            scale: viewport.scale,
          })
        : 0;
      root.style.setProperty(KEYBOARD_INSET_PROPERTY, `${inset}px`);
      if (inset > 0) root.setAttribute("data-keyboard-open", "true");
      else root.removeAttribute("data-keyboard-open");
    };

    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(update);
    };

    update();
    const viewport = window.visualViewport;
    viewport?.addEventListener("resize", schedule);
    viewport?.addEventListener("scroll", schedule);
    window.addEventListener("resize", schedule);
    window.addEventListener("orientationchange", schedule);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      viewport?.removeEventListener("resize", schedule);
      viewport?.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("orientationchange", schedule);
      root.style.removeProperty(KEYBOARD_INSET_PROPERTY);
      root.removeAttribute("data-keyboard-open");
    };
  }, []);
}
