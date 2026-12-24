import { PageCurlRenderer } from "./page-turn/pageCurl";
import type { PageTurn } from "./reader-settings";

export interface PageAnimation {
  draw: (progress: number) => void;
  dispose: () => void;
  setIncoming: (source: HTMLCanvasElement) => void;
}

/** Shared compositor for reader pages and the settings preview. */
export function createPageAnimation(
  host: HTMLElement,
  source: HTMLCanvasElement,
  kind: PageTurn,
  backwards: boolean,
): PageAnimation {
  const { width, height } = host.getBoundingClientRect();
  if (width <= 0 || height <= 0) throw new Error("Page frame has no size");
  const overlay = document.createElement("div");
  Object.assign(overlay.style, {
    position: "absolute", inset: "0", overflow: "hidden", pointerEvents: "none",
    zIndex: "40", perspective: "1200px",
  });
  overlay.setAttribute("aria-hidden", "true");
  host.append(overlay);
  let paper: PageCurlRenderer | undefined;
  let disposed = false;
  let incoming: HTMLCanvasElement | undefined;
  const direction = backwards ? 1 : -1;
  const canvas = document.createElement("canvas");
  canvas.width = source.width;
  canvas.height = source.height;
  const context = canvas.getContext("2d");
  context?.drawImage(source, 0, 0);
  Object.assign(canvas.style, {
    position: "absolute", inset: "0", width: "100%", height: "100%",
    transformOrigin: backwards ? "right center" : "left center",
    backfaceVisibility: "hidden",
  });
  overlay.append(canvas);
  if (kind === "book" || kind === "flip") {
    try {
      paper = new PageCurlRenderer({ preserveDrawingBuffer: false, pageFlip: kind === "flip" });
      paper.attach(overlay, width, height, Math.min(2, window.devicePixelRatio || 1));
      if (!paper.isUsable()) throw new Error("Paper compositor unavailable");
      paper.setTexture(source);
      paper.setColumns(1);
      paper.setFlip(kind === "flip");
      canvas.style.visibility = "hidden";
    } catch {
      paper?.dispose();
      paper = undefined;
    }
  }
  return {
    setIncoming(source) {
      incoming = document.createElement("canvas");
      incoming.width = source.width;
      incoming.height = source.height;
      incoming.getContext("2d")?.drawImage(source, 0, 0);
      Object.assign(incoming.style, { position: "absolute", inset: "0", width: "100%", height: "100%",
        transform: `translateX(${-direction * 100}%)`, boxShadow: `${direction * 8}px 0 20px rgb(0 0 0 / .22)` });
      overlay.append(incoming);
    },
    draw(progress) {
      if (disposed) return;
      const p = Math.min(1, Math.max(0, progress));
      if (paper) {
        paper.render(p, { x: 1, y: 0.5 }, backwards);
        return;
      }
      if (kind === "fade") canvas.style.opacity = String(1 - p);
      else if (kind === "cover") {
        if (incoming) incoming.style.transform = `translateX(${-direction * (1 - p) * 100}%)`;
        else canvas.style.opacity = String(1 - p);
      } else if (kind === "book" || kind === "flip") {
        canvas.style.transform = `rotateY(${direction * p * 180}deg)`;
        canvas.style.opacity = String(Math.max(0, 1 - p * p));
      } else {
        canvas.style.transform = `translateX(${direction * p * 100}%)`;
        canvas.style.boxShadow = `${-direction * 8}px 0 20px rgb(0 0 0 / .22)`;
      }
    },
    dispose() {
      disposed = true;
      paper?.dispose();
      overlay.remove();
    },
  };
}

export async function settlePageAnimation(
  animation: PageAnimation,
  from: number,
  to: number,
  duration: number,
): Promise<void> {
  const started = performance.now();
  await new Promise<void>((resolve) => {
    let request = 0;
    let frameDeadline = 0;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      cancelAnimationFrame(request);
      clearTimeout(frameDeadline);
      clearTimeout(timeout);
      document.removeEventListener("visibilitychange", onVisibility);
      animation.draw(to);
      resolve();
    };
    const onVisibility = () => { if (document.hidden) finish(); };
    const timeout = window.setTimeout(finish, duration + 250);
    document.addEventListener("visibilitychange", onVisibility);
    const tick = (now: number) => {
      if (finished) return;
      cancelAnimationFrame(request);
      clearTimeout(frameDeadline);
      const elapsed = Math.min(1, (now - started) / duration);
      const eased = 1 - Math.pow(1 - elapsed, 3);
      animation.draw(from + (to - from) * eased);
      if (elapsed < 1 && !document.hidden) {
        request = requestAnimationFrame(tick);
        frameDeadline = window.setTimeout(() => tick(performance.now()), 32);
      } else finish();
    };
    tick(started);
  });
}
