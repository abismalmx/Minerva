/**
 * Motor de transición física sobre `<canvas>` para Libro real (page-curl con
 * doblez diagonal, reverso del papel y sombra sobre la página nueva viva) y
 * Voltear (giro 3D con perspectiva real sobre la página nueva).
 */
import type { View } from "foliate-js/view.js";

export type CurlZone = "left" | "right";

/**
 * Captura la página actualmente visible del lector (`<foliate-view>`) en un
 * `<canvas>` offscreen de forma síncrona (~3-6 ms) preservando fuentes, tamaños,
 * colores, resaltados e imágenes.
 */
export function captureReaderPage(
  frame: HTMLElement,
  view: View,
): HTMLCanvasElement | null {
  try {
  const contents = view.renderer?.getContents?.();
  const doc = contents?.[0]?.doc;
  const win = doc?.defaultView;
  if (!doc || !doc.body || !win) return null;

  const rect = frame.getBoundingClientRect();
  const w = Math.round(rect.width);
  const h = Math.round(rect.height);
  if (w <= 0 || h <= 0) return null;

  const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.scale(dpr, dpr);

  const paperBg = resolvePaperColor(doc, frame);
  ctx.fillStyle = paperBg;
  ctx.fillRect(0, 0, w, h);

  const iframe = win.frameElement as HTMLElement | null;
  const iframeRect = iframe?.getBoundingClientRect();
  const offsetX = iframeRect ? iframeRect.left - rect.left : 0;
  const offsetY = iframeRect ? iframeRect.top - rect.top : 0;

  // Dibujar imágenes visibles primero (quedan detrás del texto si se solapan).
  const images = doc.body.querySelectorAll("img, svg");
  for (const img of images) {
    if (!(img instanceof (win as Window & typeof globalThis).HTMLImageElement)) continue;
    const ir = img.getBoundingClientRect();
    const x = ir.left + offsetX;
    const y = ir.top + offsetY;
    if (x + ir.width < 0 || x > w || y + ir.height < 0 || y > h) continue;
    if (img.complete && img.naturalWidth > 0) {
      try {
        ctx.drawImage(img, x, y, ir.width, ir.height);
      } catch {
        // Ignorar imágenes con CORS restringido.
      }
    }
  }

  // Recorrer nodos de texto visibles usando un único Range reutilizable.
  const range = doc.createRange();
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  let node: Node | null;
  while ((node = walker.nextNode())) {
    const text = node.textContent;
    if (!text || !text.trim()) continue;
    const parent = node.parentElement;
    if (!parent) continue;

    const pRect = parent.getBoundingClientRect();
    if (
      pRect.right + offsetX < 0 ||
      pRect.left + offsetX > w ||
      pRect.bottom + offsetY < 0 ||
      pRect.top + offsetY > h
    ) {
      continue;
    }

    const cs = win.getComputedStyle(parent);
    if (cs.visibility === "hidden" || cs.display === "none") continue;

    ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    ctx.fillStyle = cs.color || "#1c1917";
    ctx.textBaseline = "alphabetic";

    const fontSizePx = parseFloat(cs.fontSize) || 16;
    const bgColor = cs.backgroundColor;
    const hasHighlight =
      bgColor && bgColor !== "rgba(0, 0, 0, 0)" && bgColor !== "transparent";

    // Tokenizar por palabras y espacios para posicionar cada fragmento con precisión.
    const regex = /\S+/g;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      const start = match.index;
      const end = start + match[0].length;
      range.setStart(node, start);
      range.setEnd(node, end);
      const rects = range.getClientRects();
      if (rects.length === 0) continue;

      if (rects.length === 1) {
        const r = rects[0];
        const x = r.left + offsetX;
        const y = r.top + offsetY;
        if (x + r.width < 0 || x > w || y + r.height < 0 || y > h) continue;
        if (hasHighlight) {
          ctx.save();
          ctx.fillStyle = bgColor;
          ctx.fillRect(x, y, r.width, r.height);
          ctx.restore();
        }
        ctx.fillText(match[0], x, y + r.height * 0.8 + (r.height - fontSizePx) * 0.05);
      } else {
        // Palabra partida por guionado entre dos líneas.
        for (let i = start; i < end; i++) {
          range.setStart(node, i);
          range.setEnd(node, i + 1);
          const cr = range.getClientRects()[0];
          if (!cr) continue;
          const x = cr.left + offsetX;
          const y = cr.top + offsetY;
          if (x + cr.width < 0 || x > w || y + cr.height < 0 || y > h) continue;
          ctx.fillText(text[i], x, y + cr.height * 0.8);
        }
      }
    }
  }

  return canvas;
  } catch {
    return null;
  }
}

function resolvePaperColor(doc: Document, frame: HTMLElement): string {
  const rootVar = getComputedStyle(document.documentElement)
    .getPropertyValue("--minerva-canvas")
    .trim();
  if (rootVar) return rootVar;
  const bodyBg = doc.defaultView?.getComputedStyle(doc.body).backgroundColor;
  if (bodyBg && bodyBg !== "rgba(0, 0, 0, 0)" && bodyBg !== "transparent") {
    return bodyBg;
  }
  const frameBg = getComputedStyle(frame).backgroundColor;
  if (frameBg && frameBg !== "rgba(0, 0, 0, 0)" && frameBg !== "transparent") {
    return frameBg;
  }
  return "#fbf8f1";
}

function createOverlayCanvas(
  frame: HTMLElement,
  w: number,
  h: number,
  dpr: number,
): HTMLCanvasElement {
  const overlay = document.createElement("canvas");
  overlay.width = Math.round(w * dpr);
  overlay.height = Math.round(h * dpr);
  overlay.style.position = "absolute";
  overlay.style.inset = "0";
  overlay.style.width = "100%";
  overlay.style.height = "100%";
  overlay.style.pointerEvents = "none";
  overlay.style.zIndex = "30";
  const host = frame.parentElement ?? frame;
  host.appendChild(overlay);
  return overlay;
}

/**
 * Anima un doblez de página físico («Libro real») sobre la página nueva viva.
 */
export function animateBookCurl(
  frame: HTMLElement,
  snapshot: HTMLCanvasElement,
  zone: CurlZone,
  durationMs = 380,
): Promise<void> {
  return new Promise((resolve) => {
    const rect = frame.getBoundingClientRect();
    const w = rect.width;
    const h = rect.height;
    if (w <= 0 || h <= 0) {
      resolve();
      return;
    }

    const dpr = snapshot.width / w;
    const overlay = createOverlayCanvas(frame, w, h, dpr);
    const ctx = overlay.getContext("2d");
    if (!ctx) {
      overlay.remove();
      resolve();
      return;
    }

    const paperBack = mixPaperColor(
      getComputedStyle(document.documentElement)
        .getPropertyValue("--minerva-canvas")
        .trim() || "#fbf8f1",
    );

    const start = performance.now();
    const drawFrame = (now: number) => {
      const raw = Math.min(1, (now - start) / durationMs);
      // Curva suave con aceleración inicial y asentamiento natural.
      const t = 1 - Math.pow(1 - raw, 2.4);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      // Esquina origen C y posición actual P del extremo doblado.
      const cx = zone === "right" ? w : 0;
      const cy = h;
      const targetX = zone === "right" ? -w * 0.98 : w * 1.98;
      const px = cx + (targetX - cx) * t;
      const py = h - Math.sin(t * Math.PI) * h * 0.14 - t * h * 0.16;

      const mx = (cx + px) / 2;
      const my = (cy + py) / 2;
      const dx = cx - px;
      const dy = cy - py;
      const len = Math.hypot(dx, dy) || 1;
      // Vector normal unitario apuntando hacia la esquina levantada (lado revelado).
      const nx = dx / len;
      const ny = dy / len;

      const pageRect: Point[] = [
        { x: 0, y: 0 },
        { x: w, y: 0 },
        { x: w, y: h },
        { x: 0, y: h },
      ];

      // 1. Mitad de la página VIEJA que aún no se ha levantado: (X - M)·N <= 0
      const oldPoly = clipPolygonHalfPlane(pageRect, mx, my, -nx, -ny);
      if (oldPoly.length >= 3) {
        ctx.save();
        tracePolygon(ctx, oldPoly);
        ctx.clip();
        ctx.drawImage(snapshot, 0, 0, w, h);
        ctx.restore();
      }

      // 2. Sombra proyectada sobre la página NUEVA viva (lado (X - M)·N >= 0)
      const newPoly = clipPolygonHalfPlane(pageRect, mx, my, nx, ny);
      if (newPoly.length >= 3) {
        ctx.save();
        tracePolygon(ctx, newPoly);
        ctx.clip();
        const shadowDepth = Math.min(48, 18 + t * 34);
        const grad = ctx.createLinearGradient(
          mx,
          my,
          mx + nx * shadowDepth,
          my + ny * shadowDepth,
        );
        grad.addColorStop(0, `rgba(0, 0, 0, ${0.26 * (1 - t * 0.35)})`);
        grad.addColorStop(1, "rgba(0, 0, 0, 0)");
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
      }

      // 3. Reverso de la hoja doblada: reflejar `newPoly` respecto a la recta de doblez.
      if (newPoly.length >= 3) {
        const flapPoly = newPoly.map((p) => reflectPoint(p, mx, my, nx, ny));
        ctx.save();
        tracePolygon(ctx, flapPoly);
        ctx.clip();

        // Color base del reverso del papel.
        ctx.fillStyle = paperBack;
        ctx.fillRect(-w, -h, w * 3, h * 3);

        // Transparencia sutil del texto antiguo reflejado en el reverso.
        ctx.save();
        ctx.globalAlpha = 0.09;
        // Matriz de reflexión respecto a la línea (mx, my) con normal (nx, ny).
        const a = 1 - 2 * nx * nx;
        const b = -2 * nx * ny;
        const c = -2 * nx * ny;
        const d = 1 - 2 * ny * ny;
        const dotM = mx * nx + my * ny;
        const e = 2 * dotM * nx;
        const f = 2 * dotM * ny;
        ctx.transform(a, b, c, d, e, f);
        ctx.drawImage(snapshot, 0, 0, w, h);
        ctx.restore();

        // Sombreado cilíndrico del lomo del doblez (pliegue -> brillo -> borde).
        const curlWidth = Math.min(w * 0.55, Math.max(24, len * 0.45));
        const curlGrad = ctx.createLinearGradient(
          mx,
          my,
          mx - nx * curlWidth,
          my - ny * curlWidth,
        );
        curlGrad.addColorStop(0, "rgba(0, 0, 0, 0.2)");
        curlGrad.addColorStop(0.18, "rgba(255, 255, 255, 0.32)");
        curlGrad.addColorStop(0.55, "rgba(0, 0, 0, 0.04)");
        curlGrad.addColorStop(1, "rgba(0, 0, 0, 0.14)");
        ctx.fillStyle = curlGrad;
        ctx.fillRect(-w, -h, w * 3, h * 3);

        ctx.restore();

        // Borde sutil de la hoja levantada.
        ctx.save();
        tracePolygon(ctx, flapPoly);
        ctx.strokeStyle = "rgba(0, 0, 0, 0.12)";
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.restore();
      }

      if (raw < 1) {
        requestAnimationFrame(drawFrame);
      } else {
        overlay.remove();
        resolve();
      }
    };

    requestAnimationFrame(drawFrame);
  });
}

/**
 * Anima un giro 3D con perspectiva real («Voltear») sobre la página nueva viva
 * usando tiras verticales proyectadas en `<canvas>`.
 */
export function animatePageFlip3D(
  frame: HTMLElement,
  snapshot: HTMLCanvasElement,
  zone: CurlZone,
  durationMs = 340,
): Promise<void> {
  return new Promise((resolve) => {
    const rect = frame.getBoundingClientRect();
    const w = rect.width;
    const h = rect.height;
    if (w <= 0 || h <= 0) {
      resolve();
      return;
    }

    const dpr = snapshot.width / w;
    const overlay = createOverlayCanvas(frame, w, h, dpr);
    const ctx = overlay.getContext("2d");
    if (!ctx) {
      overlay.remove();
      resolve();
      return;
    }

    const strips = 28;
    const sw = snapshot.width / strips;
    const perspectiveDist = w * 1.6;
    const start = performance.now();

    const drawFrame = (now: number) => {
      const raw = Math.min(1, (now - start) / durationMs);
      const t = 1 - Math.pow(1 - raw, 2.3);
      const angle = (t * 100 * Math.PI) / 180;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      // Sombra proyectada sobre la página nueva debajo.
      ctx.fillStyle = `rgba(0, 0, 0, ${0.22 * (1 - t)})`;
      ctx.fillRect(0, 0, w, h);

      if (cosA > 0.02) {
        for (let i = 0; i < strips; i++) {
          const u0 = i / strips;
          const u1 = (i + 1) / strips;
          // Distancia desde el lomo (izq si zone === "right", der si "left").
          const dist0 = zone === "right" ? u0 * w : (1 - u0) * w;
          const dist1 = zone === "right" ? u1 * w : (1 - u1) * w;

          // Al girar hacia el lector, z es negativo (más cerca => más alto).
          const z0 = -dist0 * sinA * 0.45;
          const z1 = -dist1 * sinA * 0.45;
          const scale0 = perspectiveDist / Math.max(200, perspectiveDist + z0);
          const scale1 = perspectiveDist / Math.max(200, perspectiveDist + z1);

          const x0 =
            zone === "right"
              ? dist0 * cosA
              : w - dist0 * cosA;
          const x1 =
            zone === "right"
              ? dist1 * cosA
              : w - dist1 * cosA;

          const drawX = Math.min(x0, x1);
          const drawW = Math.max(0.8, Math.abs(x1 - x0) + 0.6);
          const avgScale = (scale0 + scale1) / 2;
          const drawH = h * avgScale;
          const drawY = (h - drawH) / 2;

          ctx.drawImage(
            snapshot,
            i * sw,
            0,
            sw,
            snapshot.height,
            drawX,
            drawY,
            drawW,
            drawH,
          );
        }

        // Oscurecimiento sutil al girar la hoja.
        const edgeX = zone === "right" ? w * cosA : w * (1 - cosA);
        const shade = ctx.createLinearGradient(
          zone === "right" ? 0 : w,
          0,
          edgeX,
          0,
        );
        shade.addColorStop(0, "rgba(0, 0, 0, 0)");
        shade.addColorStop(1, `rgba(0, 0, 0, ${0.24 * t})`);
        ctx.fillStyle = shade;
        ctx.fillRect(
          zone === "right" ? 0 : edgeX,
          0,
          Math.max(1, w * cosA),
          h,
        );
      }

      if (raw < 1) {
        requestAnimationFrame(drawFrame);
      } else {
        overlay.remove();
        resolve();
      }
    };

    requestAnimationFrame(drawFrame);
  });
}

interface Point {
  x: number;
  y: number;
}

/** Recorta un polígono convexo al semiplano (P - M)·(nx, ny) >= 0 (Sutherland-Hodgman). */
function clipPolygonHalfPlane(
  poly: Point[],
  mx: number,
  my: number,
  nx: number,
  ny: number,
): Point[] {
  const out: Point[] = [];
  const side = (p: Point) => (p.x - mx) * nx + (p.y - my) * ny;
  for (let i = 0; i < poly.length; i++) {
    const cur = poly[i];
    const prev = poly[(i + poly.length - 1) % poly.length];
    const dc = side(cur);
    const dp = side(prev);
    if (dc >= 0) {
      if (dp < 0) out.push(intersect(prev, cur, dp, dc));
      out.push(cur);
    } else if (dp >= 0) {
      out.push(intersect(prev, cur, dp, dc));
    }
  }
  return out;
}

function intersect(a: Point, b: Point, da: number, db: number): Point {
  const t = da / (da - db);
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

function reflectPoint(
  p: Point,
  mx: number,
  my: number,
  nx: number,
  ny: number,
): Point {
  const d = (p.x - mx) * nx + (p.y - my) * ny;
  return { x: p.x - 2 * d * nx, y: p.y - 2 * d * ny };
}

function tracePolygon(ctx: CanvasRenderingContext2D, poly: Point[]) {
  ctx.beginPath();
  ctx.moveTo(poly[0].x, poly[0].y);
  for (let i = 1; i < poly.length; i++) {
    ctx.lineTo(poly[i].x, poly[i].y);
  }
  ctx.closePath();
}

function mixPaperColor(color: string): string {
  // Si es oscuro, aclarar ligeramente el reverso; si es claro, entibiarlo un poco.
  if (color.startsWith("#") && color.length === 7) {
    const r = parseInt(color.slice(1, 3), 16);
    const g = parseInt(color.slice(3, 5), 16);
    const b = parseInt(color.slice(5, 7), 16);
    const lum = (r * 299 + g * 587 + b * 114) / 1000;
    const delta = lum > 128 ? -10 : 14;
    const clamp = (v: number) => Math.max(0, Math.min(255, v));
    return `rgb(${clamp(r + delta)}, ${clamp(g + delta)}, ${clamp(b + delta)})`;
  }
  return "#f3eee3";
}
