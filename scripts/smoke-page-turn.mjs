/**
 * Smoke de animaciones y gestos de paso de página.
 *
 * Verifica Ajustes (6 animaciones), persistencia, cada transición, el swipe
 * táctil, el rechazo de gestos verticales y las zonas de toque. Usa el libro
 * demo-3 para no depender del progreso que otras suites dejan en demo-1.
 *
 * Uso: node scripts/smoke-page-turn.mjs [baseUrl]
 */
import { launch } from "/home/lord/.agents/skills/web-premium/scripts/_cdp.mjs";

const BASE = process.argv[2] ?? "http://localhost:1420";
const c = await launch();
let failures = 0;

const check = (name, ok, extra = "") => {
  console.log(ok ? "PASS" : "FAIL", name, extra);
  if (!ok) failures += 1;
};

const host = (expression) => c.evaluate(expression);

async function epubContext() {
  const { frameTree } = await c.send("Page.getFrameTree");
  const child = frameTree.childFrames?.find((f) => f.frame.url.startsWith("blob:"));
  if (!child) return null;
  const { executionContextId } = await c.send("Page.createIsolatedWorld", {
    frameId: child.frame.id,
    worldName: "smoke-page-turn",
  });
  return executionContextId;
}

const epub = async (expression) => {
  const contextId = await epubContext();
  if (!contextId) return null;
  const result = await c.send("Runtime.evaluate", {
    expression,
    contextId,
    returnByValue: true,
    awaitPromise: true,
  });
  return result.result?.value;
};

const key = async (name, code, keyCode) => {
  await c.send("Input.dispatchKeyEvent", {
    type: "rawKeyDown",
    key: name,
    code,
    windowsVirtualKeyCode: keyCode,
  });
  await c.send("Input.dispatchKeyEvent", {
    type: "keyUp",
    key: name,
    code,
    windowsVirtualKeyCode: keyCode,
  });
};

const click = async (x, y) => {
  await c.send("Input.dispatchMouseEvent", {
    type: "mousePressed",
    x,
    y,
    button: "left",
    clickCount: 1,
  });
  await c.send("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x,
    y,
    button: "left",
    clickCount: 1,
  });
};

const progress = () => host(`document.querySelector("footer")?.innerText ?? ""`);
const openBook = async () => {
  await c.goto(`${BASE}/#/libro/demo-3`, 5000);
};
const setPageTurn = (pageTurn) =>
  host(`(() => {
    const key = "reader.settings";
    const current = JSON.parse(localStorage.getItem(key) ?? "{}");
    localStorage.setItem(key, JSON.stringify({ ...current, pageTurn: ${JSON.stringify(pageTurn)} }));
  })()`);

const swipe = async (dx, dy = 0) => {
  const point = await host(`(() => {
    const frame = document.querySelector(".minerva-page-frame")?.getBoundingClientRect();
    if (!frame) return null;
    // El iframe de Foliate abarca todas las columnas de la sección. El gesto
    // tiene que empezar dentro del marco visible, no en medio del documento.
    return { x: frame.left + frame.width * 0.75, y: frame.top + frame.height / 2 };
  })()`);
  if (!point) return false;
  await c.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ id: 1, x: point.x, y: point.y }],
  });
  await c.sleep(60);
  await c.send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [{ id: 1, x: point.x + dx, y: point.y + dy }],
  });
  await c.sleep(60);
  await c.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  return true;
};

await c.viewport(1440, 900);
await c.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
await c.goto(`${BASE}/#/ajustes`, 1200);

const settings = await host(`(() => ({
  title: document.querySelector("h1")?.textContent?.trim(),
  options: document.querySelectorAll("[data-page-animation]").length,
  radio: document.querySelector('[role="radiogroup"][aria-label="Animación al pasar página"]') !== null,
}))()`);
check("ruta Ajustes visible", settings?.title === "Ajustes", settings?.title);
check("selector con 6 animaciones", settings?.options === 6, String(settings?.options));
check("selector como radiogroup", settings?.radio === true);

await host(`document.querySelector('[data-page-animation="book"]')?.click()`);
await c.sleep(400);
const stored = await host(
  `JSON.parse(localStorage.getItem("reader.settings") ?? "{}").pageTurn`,
);
check("Libro real se guarda", stored === "book", String(stored));
await c.goto(`${BASE}/#/ajustes`, 1000);
const selected = await host(
  `document.querySelector('[data-page-animation="book"]')?.getAttribute("aria-checked")`,
);
check("Libro real persiste al recargar Ajustes", selected === "true", String(selected));
const supportsViewTransition = await host(
  `typeof document.startViewTransition === "function"`,
);
check("View Transitions disponible", supportsViewTransition === true);

const animations = ["instant", "fade", "cover", "flip", "book", "slide"];
for (const kind of animations) {
  await setPageTurn(kind);
  await openBook();
  check(`libro cargado (${kind})`, (await host(`!!document.querySelector("foliate-view")`)) === true);
  await host(`(() => {
    window.__turnAttrs = [];
    window.__turnObserver?.disconnect();
    window.__turnObserver = new MutationObserver(() => {
      const value = document.documentElement.getAttribute("data-page-turn");
      if (value) window.__turnAttrs.push(value);
    });
    window.__turnObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-page-turn"],
    });
  })()`);
  const before = await progress();
  await key("ArrowRight", "ArrowRight", 39);
  await c.sleep(kind === "slide" ? 700 : 500);
  const after = await progress();
  check(`paso de página con ${kind}`, before !== after, `${before} -> ${after}`);
  if (supportsViewTransition && ["cover", "flip", "book"].includes(kind)) {
    const attrs = await host(`window.__turnAttrs`);
    check(`View Transition activa ${kind}`, Array.isArray(attrs) && attrs.includes(kind), String(attrs));
    const readTurnAttribute = () => host(`document.documentElement.getAttribute("data-page-turn")`);
    const deadline = Date.now() + 1500;
    let afterAttr = await readTurnAttribute();
    while (afterAttr !== null && Date.now() < deadline) {
      await c.sleep(75);
      afterAttr = await readTurnAttribute();
    }
    check(`View Transition limpia ${kind}`, afterAttr === null, String(afterAttr));
  }
}

await setPageTurn("instant");
await openBook();
const swipeStart = await progress();
check("libro cargado para gestos", (await host(`!!document.querySelector("foliate-view")`)) === true);
await swipe(-140);
await c.sleep(500);
const swipeAfter = await progress();
check("swipe izquierda pasa página", swipeStart !== swipeAfter, `${swipeStart} -> ${swipeAfter}`);

const verticalStart = await progress();
await swipe(0, -140);
await c.sleep(500);
check("swipe vertical no pasa página", (await progress()) === verticalStart);

const tapPoint = await host(`(() => {
  const frame = document.querySelector(".minerva-page-frame")?.getBoundingClientRect();
  if (!frame) return null;
  return { x: frame.right - 3, y: frame.top + frame.height / 2 };
})()`);
const tapStart = await progress();
if (tapPoint) {
  await c.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ id: 2, x: tapPoint.x, y: tapPoint.y }],
  });
  await c.sleep(60);
  await c.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}
await c.sleep(500);
check("toque en zona derecha pasa página", tapStart !== (await progress()), tapStart);

await c.viewport(390, 844);
await setPageTurn("slide");
await openBook();
// La ubicación de Foliate permite comprobar la dirección sin depender del porcentaje redondeado.
const mobileLocation = () => host(`(() => {
  const reader = document.querySelector("foliate-view");
  return [reader.renderer.getContents()[0].index, reader.renderer.page];
})()`);
let mobileStart = await mobileLocation();
for (let i = 0; i < 2; i++) {
  await swipe(-120);
  await c.sleep(700);
  const mobileAfter = await mobileLocation();
  const advanced = mobileAfter[0] > mobileStart[0] ||
    (mobileAfter[0] === mobileStart[0] && mobileAfter[1] > mobileStart[1]);
  check(`swipe móvil ${i + 1} avanza con Deslizar`, advanced, `${mobileStart} -> ${mobileAfter}`);
  mobileStart = mobileAfter;
}

console.log(failures === 0 ? "PAGE TURN SMOKE OK" : `PAGE TURN SMOKE FAILURES: ${failures}`);
await c.close?.();
process.exit(failures === 0 ? 0 : 1);
