/**
 * Smoke de paridad Readest (PRD_V2_PARIDAD_READEST.md).
 * P1: paso animado (atributo `animated` + diff visual del área de lectura),
 * reduced-motion, zonas de paso (solo fondo de márgenes), notas al pie en
 * popup (Schopenhauer real) y visor de imágenes con zoom. Se amplía con
 * P2–P4 en sus puertas.
 *
 * Uso: node scripts/smoke-parity.mjs [baseUrl]
 * Capturas en out/parity-*.png (viewport 2000 px, ventana del propietario).
 * Sale con código 1 si algo falla o hay errores de consola.
 */
import { writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { launch } from "/home/lord/.agents/skills/web-premium/scripts/_cdp.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const BASE = process.argv[2] ?? "http://localhost:1420";
const c = await launch();
let failures = 0;

const check = (name, ok, extra = "") => {
  console.log(ok ? "PASS" : "FAIL", name, extra);
  if (!ok) failures += 1;
};

const shot = async (name, clip) => {
  const params = { format: "png" };
  if (clip) params.clip = { x: clip.left, y: clip.top, width: clip.width, height: clip.height, scale: 1 };
  const { data } = await c.send("Page.captureScreenshot", params);
  writeFileSync(join(ROOT, "out", name), Buffer.from(data, "base64"));
  return data;
};

const host = (expression) => c.evaluate(expression);

async function epubContext() {
  const { frameTree } = await c.send("Page.getFrameTree");
  const child = frameTree.childFrames?.find((f) => f.frame.url.startsWith("blob:"));
  if (!child) return null;
  const { executionContextId } = await c.send("Page.createIsolatedWorld", {
    frameId: child.frame.id,
    worldName: "smoke-parity",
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
  await c.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: name, code, windowsVirtualKeyCode: keyCode });
  await c.send("Input.dispatchKeyEvent", { type: "keyUp", key: name, code, windowsVirtualKeyCode: keyCode });
};

const click = async (x, y) => {
  await c.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
  await c.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
};

// El renderer vive en el shadow DOM cerrado del engine: solo CDP con pierce.
async function rendererAttrs() {
  const { root } = await c.send("DOM.getDocument", { depth: -1, pierce: true });
  let attrs = null;
  const walk = (node) => {
    if (attrs) return;
    if (node.nodeName === "FOLIATE-PAGINATOR") {
      attrs = node.attributes ?? [];
      return;
    }
    for (const child of node.children ?? []) walk(child);
    for (const sr of node.shadowRoots ?? []) walk(sr);
    if (node.contentDocument) walk(node.contentDocument);
  };
  walk(root);
  return attrs;
}
const hasAnimated = async () => {
  const attrs = await rendererAttrs();
  return !!attrs && attrs.includes("animated");
};

const percent = () => host(`document.querySelector("footer span.font-display")?.textContent ?? ""`);
const viewRect = () =>
  host(`(() => {
    const v = document.querySelector("foliate-view");
    if (!v) return null;
    const r = v.getBoundingClientRect();
    return { left: r.left, top: r.top, width: r.width, height: r.height };
  })()`);

const openTypography = async () => {
  await host(`document.querySelector('[aria-label="Tipografía y modo de lectura"]')?.click()`);
  await c.sleep(450);
};
const closeTypography = async () => {
  await key("Escape", "Escape", 27);
  await c.sleep(350);
};
const openSettings = async () => {
  await c.goto(`${BASE}/#/ajustes`, 900);
};
const chooseAnimation = (label) =>
  host(`(() => {
    const card = [...document.querySelectorAll("[data-page-animation]")].find((el) => el.textContent.includes("${label}"));
    if (!card) return false;
    card.click();
    return true;
  })()`);
const returnToBook = async () => {
  await c.goto(`${BASE}/#/libro/demo-1`, 5000);
};
const clickSegment = (groupLabel, optionLabel) =>
  host(`(() => {
    const group = document.querySelector('[role="group"][aria-label="${groupLabel}"]');
    const button = [...(group?.querySelectorAll("button") ?? [])].find((b) => b.textContent.trim() === "${optionLabel}");
    if (!button || button.disabled) return false;
    button.click();
    return true;
  })()`);

// Busca un elemento visible dentro del viewport del iframe (las columnas
// fuera de pantalla en spread tienen coordenadas fuera del frame).
// La ventana visible es el rect de foliate-view en coordenadas host: el
// iframe puede medir toda la tira de columnas (innerWidth/clientWidth no
// sirven de filtro). Un punto solo es clicable si cae dentro de esa ventana.
const visiblePoint = async (selector) => {
  const v = await viewRect();
  if (!v) return null;
  return epub(`(() => {
    const v = ${JSON.stringify(v)};
    const f = document.defaultView.frameElement.getBoundingClientRect();
    const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find((node) => {
      const r = node.getBoundingClientRect();
      if (r.width <= 4 || r.height <= 4) return false;
      const x = f.left + r.left + r.width / 2;
      const y = f.top + r.top + r.height / 2;
      return x >= v.left + 8 && x <= v.left + v.width - 8
        && y >= v.top + 8 && y <= v.top + v.height - 8;
    });
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: f.left + r.left + r.width / 2, y: f.top + r.top + r.height / 2 };
  })()`);
};

// Navega por el TOC hasta encontrar un selector visible en el texto.
async function findByToc(selector, maxEntries = 45) {
  await host(`document.querySelector('[aria-label="Índice"]')?.click()`);
  await c.sleep(600);
  const count = await host(`document.querySelectorAll('nav[aria-label="Índice del libro"] button').length`);
  let found = null;
  for (let i = 0; i < Math.min(count ?? 0, maxEntries) && !found; i += 1) {
    await host(`document.querySelectorAll('nav[aria-label="Índice del libro"] button')[${i}]?.click()`);
    await c.sleep(850);
    found = await visiblePoint(selector);
    for (let turn = 0; turn < 4 && !found; turn += 1) {
      const exists = await epub(`document.querySelectorAll(${JSON.stringify(selector)}).length`);
      if (!exists) break;
      await key("ArrowRight", "ArrowRight", 39);
      await c.sleep(700);
      found = await visiblePoint(selector);
    }
  }
  await key("Escape", "Escape", 27);
  await c.sleep(700);
  if (found) found = (await visiblePoint(selector)) ?? found;
  return found;
}

await c.viewport(2000, 1100);
// El perfil de la suite persiste progreso entre pasadas (IDB): empezar cada
// ejecución desde el inicio del libro demo para que los checks de paso valgan.
await host(`new Promise((res) => {
  const rq = indexedDB.open("minerva", 2);
  rq.onsuccess = () => {
    const db = rq.result;
    if (!db.objectStoreNames.contains("progress")) { db.close(); res(false); return; }
    const tx = db.transaction("progress", "readwrite");
    tx.objectStore("progress").delete("demo-1");
    tx.oncomplete = () => { db.close(); res(true); };
    tx.onerror = () => { db.close(); res(false); };
  };
  rq.onerror = () => res(false);
})`);
await c.goto(`${BASE}/#/libro/demo-1`, 5000);

// ── P1.1 Paso de página animado ────────────────────────────────────────────
const mounted = await host(`!!document.querySelector("foliate-view")`);
check("libro demo montado", mounted === true);
check("«Deslizar» por defecto pone animated", (await hasAnimated()) === true);

// El diff se recorta al área de lectura: el pie (scrubber 400 ms) y la
// cabecera (assemble) animan con cada relocate y contaminarían el frame.
const clip = await viewRect();
const p0 = await percent();
await key("ArrowRight", "ArrowRight", 39);
const burst = [];
for (let i = 0; i < 4; i += 1) burst.push(await shot(`parity-turn-frame-${i}.png`, clip));
const anyDiff = burst.some((a, i) => burst.some((b, j) => j > i && a !== b));
check("el pase animado produce frames distintos", anyDiff);
await c.sleep(500);
const p1 = await percent();
check("el progreso avanza con →", p0 !== p1, `${p0} → ${p1}`);

await openSettings();
await shot("parity-settings-p1-2000.png");
check("Ajustes ofrece Instantáneo", (await chooseAnimation("Instantáneo")) === true);
await returnToBook();
check("«Instantáneo» quita animated", (await hasAnimated()) === false);
const clip2 = await viewRect();
await c.sleep(450);
await key("ArrowRight", "ArrowRight", 39);
await c.sleep(120);
const snapBurst = [];
for (let i = 0; i < 3; i += 1) snapBurst.push(await shot(`parity-snap-frame-${i}.png`, clip2));
check("el pase instantáneo no anima", snapBurst.every((f) => f === snapBurst[0]));
await c.sleep(400);

await openSettings();
check("Ajustes ofrece Deslizar", (await chooseAnimation("Deslizar")) === true);
await returnToBook();
check("volver a «Deslizar» repone animated", (await hasAnimated()) === true);

// Reduced-motion en vivo: el engine se apaga y el control lo explica.
await c.send("Emulation.setEmulatedMedia", {
  features: [{ name: "prefers-reduced-motion", value: "reduce" }],
});
await c.sleep(400);
check("reduced-motion quita animated", (await hasAnimated()) === false);
await openSettings();
const rmHint = await host(`document.body.textContent.includes("movimiento reducido")`);
check("Ajustes explica el movimiento reducido", rmHint === true);
await returnToBook();
await c.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "" }] });
await c.sleep(400);
check("al restaurar movimiento vuelve animated", (await hasAnimated()) === true);

// ── P1.4 Zonas de paso (solo el fondo de los márgenes) ─────────────────────
const rect = await viewRect();
check("área de lectura medible", !!rect && rect.width > 0);
const cy = rect.top + rect.height / 2;
const rightMargin = rect.left + rect.width - 12;
const leftMargin = rect.left + 12;
const beforeTap = await percent();
await click(rightMargin, cy);
await c.sleep(700);
const afterRight = await percent();
check("clic en margen derecho pasa página", beforeTap !== afterRight, `${beforeTap} → ${afterRight}`);
await click(leftMargin, cy);
await c.sleep(700);
const afterLeft = await percent();
check("clic en margen izquierdo retrocede", afterRight !== afterLeft, `${afterRight} → ${afterLeft}`);
await click(rect.left + rect.width * 0.5, cy);
await c.sleep(500);
check("clic en el centro no pasa página", (await percent()) === afterLeft);
await click(rect.left + rect.width * 0.93, cy);
await c.sleep(500);
check("clic sobre texto en la banda no pasa página", (await percent()) === afterLeft);

await openTypography();
await host(`document.querySelector('[role="switch"][aria-label="Zonas de paso"]')?.click()`);
await c.sleep(350);
const toggled = await host(`document.querySelector('[role="switch"][aria-label="Zonas de paso"]')?.getAttribute("aria-checked")`);
await closeTypography();
check("toggle Zonas de paso apaga", toggled === "false", `aria-checked=${toggled}`);
const beforeOff = await percent();
await click(rightMargin, cy);
await c.sleep(600);
check("con zonas apagadas el margen no pasa", (await percent()) === beforeOff);
await openTypography();
await host(`document.querySelector('[role="switch"][aria-label="Zonas de paso"]')?.click()`);
await c.sleep(350);
await closeTypography();

// ── P1.2 Notas al pie (Schopenhauer real, demo-2) ──────────────────────────
// Clic sintético sobre la llamada (el handler del engine no exige isTrusted;
// el camino de clic por coordenadas reales lo cubre el visor de imágenes).
await c.goto(`${BASE}/#/libro/demo-2`, 7000);
await host(`document.querySelector('[aria-label="Índice"]')?.click()`);
await c.sleep(600);
const tocCount = await host(`document.querySelectorAll('nav[aria-label="Índice del libro"] button').length`);
let entryWithNote = -1;
for (let i = 0; i < (tocCount ?? 0) && entryWithNote < 0; i += 1) {
  await host(`document.querySelectorAll('nav[aria-label="Índice del libro"] button')[${i}]?.click()`);
  await c.sleep(850);
  const has = await epub(`!!document.querySelector("sup a[href]")`);
  if (has) entryWithNote = i;
}
await key("Escape", "Escape", 27);
await c.sleep(700);
let clickedHref = null;
if (entryWithNote >= 0) {
  clickedHref = await epub(`(() => {
    const a = document.querySelector("sup a[href]");
    if (!a) return null;
    a.click();
    return a.getAttribute("href");
  })()`);
}
check("Schopenhauer trae llamadas a nota", !!clickedHref, clickedHref ?? "");
if (clickedHref) {
  const beforeNote = await percent();
  // El segundo open() del fragmento sobre un EPUB grande tarda: sondear.
  let noteDialog = null;
  for (let i = 0; i < 20 && !noteDialog?.fragment; i += 1) {
    await c.sleep(300);
    noteDialog = await host(`(() => {
      const d = document.querySelector('[role="dialog"][aria-label^="Nota"]');
      if (!d) return null;
      return { label: d.getAttribute("aria-label"), fragment: !!d.querySelector("foliate-view") };
    })()`);
  }
  check("popup de nota con fragmento montado", !!noteDialog?.fragment, noteDialog?.label ?? "");
  check("la posición de lectura no cambia", (await percent()) === beforeNote);
  await shot("parity-footnote-2000.png");
  await key("Escape", "Escape", 27);
  await c.sleep(500);
  check("Esc cierra la nota", (await host(`!document.querySelector('[role="dialog"][aria-label^="Nota"]')`)) === true);
  check("tras cerrar, la posición sigue intacta", (await percent()) === beforeNote);
}

// ── P1.3 Visor de imágenes ─────────────────────────────────────────────────
await c.goto(`${BASE}/#/libro/demo-2`, 7000);
const imgPoint = await findByToc("img", 8);
check("imagen visible en el libro", !!imgPoint);
if (imgPoint) {
  await click(imgPoint.x, imgPoint.y);
  await c.sleep(900);
  check("visor de imagen abierto", (await host(`!!document.querySelector('[role="dialog"][aria-label="Imagen del libro"]')`)) === true);
  const zoomIn = await host(`(() => {
    const b = document.querySelector('[aria-label="Acercar"]');
    if (!b) return null;
    b.click();
    return true;
  })()`);
  await c.sleep(400);
  const scaleLabel = await host(`document.querySelector('[role="dialog"][aria-label="Imagen del libro"] span')?.textContent ?? ""`);
  check("Acercar sube el zoom", zoomIn === true && scaleLabel !== "100%", scaleLabel);
  await shot("parity-image-zoom-2000.png");
  await host(`document.querySelector('[aria-label="Restablecer zoom"]')?.click()`);
  await c.sleep(400);
  const resetLabel = await host(`document.querySelector('[role="dialog"][aria-label="Imagen del libro"] span')?.textContent ?? ""`);
  check("Restablecer vuelve a 100%", resetLabel === "100%", resetLabel);
  await key("Escape", "Escape", 27);
  await c.sleep(450);
  check("Esc cierra el visor", (await host(`!document.querySelector('[role="dialog"][aria-label="Imagen del libro"]')`)) === true);
}

// ── P2 Personalización profunda ────────────────────────────────────────────
await c.goto(`${BASE}/#/libro/demo-1`, 5000);
await openTypography();
await shot("parity-typography-2000.png");

await clickSegment("Justificación", "A bandera");
await c.sleep(500);
const alignLeft = await epub(`getComputedStyle(document.querySelector("p")).textAlign`);
check("justificación a bandera aplicada en el libro", alignLeft === "left", alignLeft);
await clickSegment("Justificación", "Justificado");
await c.sleep(500);
const alignJust = await epub(`getComputedStyle(document.querySelector("p")).textAlign`);
check("justificado aplicado en el libro", alignJust === "justify", alignJust);

await host(`document.querySelector('[role="switch"][aria-label="Guionado"]')?.click()`);
await c.sleep(500);
const hyphOff = await epub(`getComputedStyle(document.querySelector("p")).hyphens`);
check("guionado desactivado", hyphOff === "none", hyphOff);
await host(`document.querySelector('[role="switch"][aria-label="Guionado"]')?.click()`);
await c.sleep(400);

const setSlider = (label, value) =>
  host(`(() => {
    const lab = [...document.querySelectorAll("label")].find((l) => l.textContent.includes("${label}"));
    const input = lab?.querySelector('input[type="range"]');
    if (!input) return false;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
    setter.call(input, "${value}");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  })()`);

check("slider de espacio entre párrafos existe", (await setSlider("Espacio entre párrafos", "1")) === true);
await c.sleep(500);
// El primer <p> del doc suele ser un caso sin sangría (h1+p, p:first-child):
// medir sobre un párrafo que sí la lleva por convención.
const INDENT_P = `[...document.querySelectorAll("p")].find((p) => !p.matches("h1+p,h2+p,h3+p,h4+p,hr+p,blockquote+p,figure+p,p:first-child,.noindent,.first"))`;
const paraStyle = await epub(`(() => {
  const p = ${INDENT_P};
  if (!p) return null;
  const s = getComputedStyle(p);
  return { margin: s.marginBottom, indent: s.textIndent };
})()`);
check("espacio entre párrafos sustituye la sangría", paraStyle?.margin !== "0px" && paraStyle?.indent === "0px", JSON.stringify(paraStyle));
await setSlider("Espacio entre párrafos", "0");
await c.sleep(500);
const indentBack = await epub(`(() => { const p = ${INDENT_P}; return p ? getComputedStyle(p).textIndent : null; })()`);
check("sin espacio vuelve la sangría", indentBack !== "0px", indentBack);

await setSlider("Espacio entre letras", "0.05");
await c.sleep(500);
const tracking = await epub(`getComputedStyle(document.body).letterSpacing`);
check("espacio entre letras aplicado", tracking !== "normal" && tracking !== "0px", tracking);
await setSlider("Espacio entre letras", "0");
await c.sleep(400);

const footerText = await host(`[...document.querySelectorAll("footer span")].map((s) => s.textContent).join("|")`);
check("pie muestra p. X / Y", /p\. \d+ \/ \d+/.test(footerText), footerText);
// demo-1 en spread tiene 1 página por sección: la progresión se mide en un
// capítulo largo de Schopenhauer (varias páginas por sección).
const pageSeq = [];
await c.goto(`${BASE}/#/libro/demo-2`, 7000);
await host(`document.querySelector('[aria-label="Índice"]')?.click()`);
await c.sleep(600);
await host(`document.querySelectorAll('nav[aria-label="Índice del libro"] button')[35]?.click()`);
await c.sleep(1200);
await key("Escape", "Escape", 27);
await c.sleep(600);
for (let i = 0; i < 3; i += 1) {
  const m = (await host(`[...document.querySelectorAll("footer span")].map((s) => s.textContent).join("|")`)).match(/p\. (\d+) \/ (\d+)/);
  if (m) pageSeq.push([Number(m[1]), Number(m[2])]);
  await key("ArrowRight", "ArrowRight", 39);
  await c.sleep(700);
}
check("p. X avanza con el paso y Y estable en la sección", pageSeq.length === 3 && pageSeq[0][1] > 1 && pageSeq[1][0] === pageSeq[0][0] + 1 && pageSeq[2][0] === pageSeq[1][0] + 1 && pageSeq.every(([, y]) => y === pageSeq[0][1]), JSON.stringify(pageSeq));
await c.goto(`${BASE}/#/libro/demo-1`, 5000);
await openTypography();
await host(`document.querySelector('[role="switch"][aria-label="Números de página"]')?.click()`);
await c.sleep(400);
const footerOff = await host(`[...document.querySelectorAll("footer span")].map((s) => s.textContent).join("|")`);
check("toggle oculta los números de página", !/p\. \d+ \/ \d+/.test(footerOff));
await host(`document.querySelector('[role="switch"][aria-label="Números de página"]')?.click()`);
await c.sleep(300);
await closeTypography();

// Tema OLED: negro puro, claramente distinto de Oscuro
await host(`document.querySelector('[aria-label="Tema de lectura"]')?.click()`);
await c.sleep(500);
const pickTheme = (label) =>
  host(`(() => {
    const g = document.querySelector('[role="group"][aria-label="Tema"]');
    const b = [...(g?.querySelectorAll("button") ?? [])].find((x) => x.textContent.toLowerCase().includes("${label}".toLowerCase()));
    if (!b) return false;
    b.click();
    return true;
  })()`);
check("tarjeta OLED aplica", (await pickTheme("OLED")) === true);
await c.sleep(600);
check("data-theme OLED activo", (await host(`document.documentElement.dataset.theme`)) === "oled");
const canvasOled = await host(`getComputedStyle(document.documentElement).getPropertyValue("--minerva-canvas").trim()`);
const surfaceOled = await host(`getComputedStyle(document.documentElement).getPropertyValue("--minerva-surface").trim()`);
const inkOled = await host(`getComputedStyle(document.documentElement).getPropertyValue("--minerva-ink").trim()`);
check("OLED canvas negro puro", canvasOled === "#000000", canvasOled);
check("OLED superficies negras puras", surfaceOled === "#000000", surfaceOled);
check("OLED texto blanco", inkOled === "#ffffff", inkOled);
const bookOled = await epub(`getComputedStyle(document.documentElement).backgroundColor`);
check("el libro queda en negro puro", bookOled === "rgb(0, 0, 0)", bookOled);
await shot("parity-theme-oled-2000.png");

check("preset Claro restaura tokens de marca", (await pickTheme("Claro")) === true);
await c.sleep(600);
const canvasLight = await host(`getComputedStyle(document.documentElement).getPropertyValue("--minerva-canvas").trim()`);
check("preset claro intacto", canvasLight === "#faf8f4", canvasLight);
await shot("parity-theme-presets-2000.png");

// Persistencia tras recarga y vuelta a marca para las puertas siguientes
await key("Escape", "Escape", 27);
await c.sleep(400);
await openTypography();
await setSlider("Espacio entre párrafos", "0.5");
await c.sleep(400);
await closeTypography();
await host(`document.querySelector('[aria-label="Tema de lectura"]')?.click()`);
await c.sleep(500);
await pickTheme("OLED");
await c.sleep(500);
await key("Escape", "Escape", 27);
await c.sleep(400);
await c.goto(`${BASE}/#/libro/demo-1`, 5000);
check("tema OLED persiste tras recarga", (await host(`document.documentElement.dataset.theme`)) === "oled");
const paraPersist = await epub(`getComputedStyle(document.querySelector("p")).marginBottom`);
check("ajustes tipográficos persisten tras recarga", paraPersist !== "0px", paraPersist);
await openTypography();
await setSlider("Espacio entre párrafos", "0");
await c.sleep(400);
await closeTypography();
await host(`document.querySelector('[aria-label="Tema de lectura"]')?.click()`);
await c.sleep(500);
await pickTheme("Claro");
await c.sleep(500);
await key("Escape", "Escape", 27);
await c.sleep(400);

// ── P3 Utilidad de lectura ─────────────────────────────────────────────────
await c.goto(`${BASE}/#/libro/demo-1`, 5000);
const BM_TOGGLE = '[title="Marcador de posición (M)"]';
const bmPressed = () => host(`document.querySelector('${BM_TOGGLE}')?.getAttribute("aria-pressed")`);

await host(`document.querySelector('${BM_TOGGLE}')?.click()`);
await c.sleep(700);
check("marcador añadido (aria-pressed)", (await bmPressed()) === "true");
await host(`document.querySelector('[aria-label="Marcadores"]')?.click()`);
await c.sleep(600);
const bmRow = await host(`document.querySelector('aside[aria-label="Marcadores"]')?.textContent ?? ""`);
check("panel Marcadores lista el marcador con etiqueta", bmRow.includes("·"), bmRow.slice(0, 60));
await shot("parity-bookmarks-2000.png");

await key("ArrowRight", "ArrowRight", 39);
await c.sleep(800);
const beforeJump = await percent();
await host(`[...document.querySelectorAll('aside[aria-label="Marcadores"] button')].find((b) => b.textContent.trim() === "Ir")?.click()`);
await c.sleep(900);
check("«Ir» restaura la posición del marcador", (await percent()) !== beforeJump, `${beforeJump} → ${await percent()}`);
await host(`document.querySelector('${BM_TOGGLE}')?.click()`);
await c.sleep(700);
check("toggle en la posición elimina el marcador", (await bmPressed()) === "false");
const emptyTxt = await host(`document.querySelector('aside[aria-label="Marcadores"]')?.textContent ?? ""`);
check("estado vacío de marcadores con affordance", emptyTxt.includes("Sin marcadores") && emptyTxt.includes("M"));

await key("m", "KeyM", 77);
await c.sleep(700);
check("tecla M crea marcador", (await bmPressed()) === "true");
await host(`[...document.querySelectorAll('aside[aria-label="Marcadores"] button')].find((b) => b.textContent.includes("Eliminar"))?.click()`);
await c.sleep(400);
await host(`[...document.querySelectorAll('aside[aria-label="Marcadores"] button')].find((b) => b.textContent.trim() === "Confirmar borrado")?.click()`);
await c.sleep(700);
check("borrado en dos pasos deja el panel vacío", (await host(`document.querySelector('aside[aria-label="Marcadores"]')?.textContent ?? ""`)).includes("Sin marcadores"));
await key("Escape", "Escape", 27);
await c.sleep(400);

// Persistencia IDB tras recarga
await host(`document.querySelector('${BM_TOGGLE}')?.click()`);
await c.sleep(700);
await c.goto(`${BASE}/#/libro/demo-1`, 5000);
await host(`document.querySelector('[aria-label="Marcadores"]')?.click()`);
await c.sleep(600);
check("marcador persiste tras recarga (IDB)", (await host(`document.querySelector('aside[aria-label="Marcadores"]')?.textContent ?? ""`)).includes("·"));
await key("Escape", "Escape", 27);
await c.sleep(400);
await host(`document.querySelector('${BM_TOGGLE}')?.click()`);
await c.sleep(600);

// Búsqueda con navegación activa y pintado en el texto
const countRects = async () => {
  const { root } = await c.send("DOM.getDocument", { depth: -1, pierce: true });
  let n = 0;
  const walk = (node) => {
    if (node.localName === "rect") n += 1;
    for (const ch of node.children ?? []) walk(ch);
    for (const sr of node.shadowRoots ?? []) walk(sr);
    if (node.contentDocument) walk(node.contentDocument);
  };
  walk(root);
  return n;
};
await host(`document.querySelector('[aria-label="Buscar en el libro (Ctrl+F)"]')?.click()`);
await c.sleep(600);
await host(`(() => {
  const input = document.querySelector('aside[aria-label="Buscar"] input[type="search"]');
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
  setter.call(input, "el");
  input.dispatchEvent(new Event("input", { bubbles: true }));
})()`);
await c.sleep(1600);
const searchStatus = await host(`document.querySelector('aside[aria-label="Buscar"] [role="status"]')?.textContent ?? ""`);
check("búsqueda devuelve coincidencias", /\d+ coincidencia/.test(searchStatus), searchStatus);
await host(`document.querySelector('[aria-label="Coincidencia siguiente"]')?.click()`);
await c.sleep(900);
const counter1 = await host(`(document.querySelector('aside[aria-label="Buscar"]')?.textContent ?? "").match(/\\d+ \\/ \\d+/)?.[0] ?? ""`);
check("contador activo tras «siguiente»", counter1.startsWith("1 /"), counter1);
const rectsPainted = await countRects();
check("coincidencias pintadas en el texto", rectsPainted > 0, `${rectsPainted} rects`);
await shot("parity-search-active-2000.png");
await host(`document.querySelector('aside[aria-label="Buscar"] input[type="search"]')?.focus()`);
await key("Enter", "Enter", 13);
await c.sleep(900);
const counter2 = await host(`(document.querySelector('aside[aria-label="Buscar"]')?.textContent ?? "").match(/\\d+ \\/ \\d+/)?.[0] ?? ""`);
check("Enter avanza a la siguiente coincidencia", counter2.startsWith("2 /"), counter2);
await key("Escape", "Escape", 27);
await c.sleep(800);
check("cerrar búsqueda limpia el pintado", (await countRects()) === 0);

// Auto-scroll en modo continuo
await openTypography();
await clickSegment("Modo", "Continuo");
await closeTypography();
await c.sleep(900);
check("control de auto-scroll visible en continuo", (await host(`!!document.querySelector('[aria-label="Velocidad de auto-scroll"]')`)) === true);
const scrollPos = async () => {
  const { root } = await c.send("DOM.getDocument", { depth: -1, pierce: true });
  let nodeId = null;
  const walk = (n) => {
    if (nodeId) return;
    if (n.nodeName === "FOLIATE-PAGINATOR") { nodeId = n.nodeId; return; }
    for (const ch of n.children ?? []) walk(ch);
    for (const sr of n.shadowRoots ?? []) walk(sr);
    if (n.contentDocument) walk(n.contentDocument);
  };
  walk(root);
  if (!nodeId) return null;
  const { object } = await c.send("DOM.resolveNode", { nodeId });
  const r = await c.send("Runtime.callFunctionOn", {
    objectId: object.objectId,
    functionDeclaration: "function(){ return this.containerPosition; }",
    returnByValue: true,
  });
  return r.result?.value;
};
const scrollTapPct = await percent();
const scrollTapPos = await scrollPos();
await click(rect.left + rect.width * 0.9, cy);
await c.sleep(700);
const scrollTapPct2 = await percent();
const scrollTapPos2 = await scrollPos();
check("clic en margen derecho avanza en continuo", scrollTapPct !== scrollTapPct2 || scrollTapPos !== scrollTapPos2, `${scrollTapPct}/${scrollTapPos} → ${scrollTapPct2}/${scrollTapPos2}`);
await click(rect.left + rect.width * 0.1, cy);
await c.sleep(700);
const scrollTapPct3 = await percent();
const scrollTapPos3 = await scrollPos();
check("clic en margen izquierdo retrocede en continuo", scrollTapPct2 !== scrollTapPct3 || scrollTapPos2 !== scrollTapPos3, `${scrollTapPct2}/${scrollTapPos2} → ${scrollTapPct3}/${scrollTapPos3}`);
// El avance en continuo puede ser por scrollTop o por cadena de secciones
// (secciones cortas): se mide con el % del pie, que refleja ambos.
const pctBefore = await percent();
await host(`[...document.querySelectorAll("footer button")].find((b) => b.textContent.includes("Auto-scroll"))?.click()`);
await c.sleep(2500);
const pctAfter = await percent();
check("auto-scroll avanza en continuo", pctBefore !== pctAfter, `${pctBefore} → ${pctAfter}`);
await c.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: 1000, y: 500, deltaX: 0, deltaY: 120 });
await c.sleep(600);
check("rueda pausa el auto-scroll", (await host(`[...document.querySelectorAll("footer button")].find((b) => b.textContent.includes("Auto-scroll"))?.getAttribute("aria-pressed")`)) === "false");
// En móvil el toque dispara touchstart y luego click: el primero no debe
// pausar antes de que el segundo haga el toggle (bug de pausa reportado).
await host(`[...document.querySelectorAll("footer button")].find((b) => b.textContent.includes("Auto-scroll"))?.click()`);
await c.sleep(500);
await host(`(() => {
  const b = [...document.querySelectorAll("footer button")].find((x) => x.textContent.includes("Auto-scroll"));
  b?.dispatchEvent(new Event("touchstart", { bubbles: true }));
  b?.click();
})()`);
await c.sleep(400);
const touchPaused = await host(`[...document.querySelectorAll("footer button")].find((b) => b.textContent.includes("Auto-scroll"))?.getAttribute("aria-pressed")`);
check("toque en el botón pausa el auto-scroll", touchPaused === "false", `aria-pressed=${touchPaused}`);
await openTypography();
await clickSegment("Modo", "Paginado");
await closeTypography();
await c.sleep(700);
check("auto-scroll oculto en paginado", (await host(`!document.querySelector('[aria-label="Velocidad de auto-scroll"]')`)) === true);

// Ayudas de foco: regla y párrafo
await openTypography();
await clickSegment("Ayuda de foco", "Regla");
await closeTypography();
await c.sleep(500);
await c.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1000, y: 400 });
await c.sleep(400);
const ruler1 = await host(`(() => { const o = document.querySelector(".pointer-events-none.absolute.inset-0.z-10"); return o ? o.children[0].getBoundingClientRect().height : -1; })()`);
await c.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1000, y: 700 });
await c.sleep(400);
const ruler2 = await host(`(() => { const o = document.querySelector(".pointer-events-none.absolute.inset-0.z-10"); return o ? o.children[0].getBoundingClientRect().height : -1; })()`);
check("regla de lectura sigue el puntero", ruler1 >= 0 && ruler2 > ruler1, `${ruler1} → ${ruler2}`);
await shot("parity-ruler-2000.png");
await openTypography();
await clickSegment("Ayuda de foco", "Párrafo");
await closeTypography();
await c.sleep(500);
const textPoint = await epub(`(() => {
  const frame = document.defaultView.frameElement;
  const f = frame.getBoundingClientRect();
  const p = [...document.querySelectorAll("p")].find((el) => { const r = el.getBoundingClientRect(); return r.height > 20 && r.left >= 0 && r.right <= f.width; });
  if (!p) return null;
  const r = p.getBoundingClientRect();
  return { x: f.left + r.left + r.width / 2, y: f.top + r.top + r.height / 2 };
})()`);
if (textPoint) {
  await c.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: textPoint.x, y: textPoint.y });
  await c.sleep(500);
}
const paraState = await epub(`(() => ({ marked: !!document.querySelector(".focus-para"), flag: document.body.dataset.focusParagraph === "1" }))()`);
check("modo párrafo marca el párrafo hovered", paraState?.marked === true && paraState?.flag === true, JSON.stringify(paraState));
await openTypography();
await clickSegment("Ayuda de foco", "Ninguna");
await closeTypography();
await c.sleep(500);
const paraClean = await epub(`(() => ({ marked: !!document.querySelector(".focus-para"), flag: document.body.dataset.focusParagraph === "1" }))()`);
check("salir del modo párrafo limpia clases y flag", paraClean?.marked === false && paraClean?.flag === false);

// ── P4 Biblioteca y stats de lectura ───────────────────────────────────────
await c.goto(`${BASE}/#/libro/demo-1`, 5000);
await c.sleep(4000);
await key("Escape", "Escape", 27);
await c.sleep(1500);
const libText = await host(`document.body.textContent ?? ""`);
check("la biblioteca muestra tiempo leído", /\d+ s\b|\d+ min\b|\d+ h \d+ min/.test(libText));
await shot("parity-stats-2000.png");

await c.goto(`${BASE}/#/libro/demo-1`, 5000);
await host(`document.querySelector('[aria-label="Acerca de este libro"]')?.click()`);
await c.sleep(900);
const aboutTxt = await host(`document.querySelector('[role="dialog"][aria-label="Acerca de este libro"]')?.textContent ?? ""`);
check("«Acerca de» muestra tiempo, hoy y sesiones", aboutTxt.includes("Tiempo leído") && aboutTxt.includes("Hoy") && aboutTxt.includes("Sesiones"));
await shot("parity-about-stats-2000.png");
await key("Escape", "Escape", 27);
await c.sleep(400);
await key("Escape", "Escape", 27);
await c.sleep(1200);

const pickView = (label) =>
  host(`[...document.querySelectorAll('[role="group"][aria-label="Vista de la estantería"] button')].find((b) => b.textContent.includes("${label}"))?.click()`);
await pickView("Lista");
await c.sleep(900);
const rowCount = await host(`document.querySelectorAll("ol li").length`);
// Con 2 libros reales el spotlight se lleva uno: la lista muestra el resto.
check("vista lista renderiza filas", rowCount >= 1, `${rowCount} filas`);
const rowTxt = await host(`document.querySelector("ol li")?.textContent ?? ""`);
check("fila con acción de eliminar visible", rowTxt.includes("Eliminar"));
await shot("parity-list-2000.png");
await c.goto(`${BASE}/#/`, 4000);
check("vista lista persiste tras recarga", (await host(`document.querySelectorAll("ol li").length`)) >= 1);
await pickView("Rejilla");
await c.sleep(800);
check("volver a rejilla restaura la cuadrícula", (await host(`!!document.querySelector(".grid.grid-cols-2")`)) === true);

const logs = c.logs.filter((line) => !line.includes("can escape its sandboxing"));
console.log("console:", logs.length ? logs : "clean (sandbox warning del motor aceptado)");
if (logs.length) failures += logs.length;
c.close();
process.exit(failures ? 1 : 0);
