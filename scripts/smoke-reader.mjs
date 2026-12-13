/**
 * Smoke test funcional del lector en la vista previa web (Chrome headless).
 * Verifica: carga del EPUB demo, paso de página con teclado, progreso,
 * selección → barra flotante → resaltado dibujado en el Overlayer, cuaderno
 * (crear nota, autoguardado, tarjeta), búsqueda interna, índice y temas.
 *
 * Uso: node scripts/smoke-reader.mjs [baseUrl]
 * Capturas en out/. Sale con código 1 si algo falla o hay errores de consola.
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

const shot = async (name) => {
  const { data } = await c.send("Page.captureScreenshot", { format: "png" });
  writeFileSync(join(ROOT, "out", name), Buffer.from(data, "base64"));
};

const host = (expression) => c.evaluate(expression);

// Mundo aislado en el iframe del EPUB (shadow DOM cerrado del motor).
async function epubContext() {
  const { frameTree } = await c.send("Page.getFrameTree");
  const child = frameTree.childFrames?.find((f) => f.frame.url.startsWith("blob:"));
  if (!child) return null;
  const { executionContextId } = await c.send("Page.createIsolatedWorld", {
    frameId: child.frame.id,
    worldName: "smoke",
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

const clickAt = async (x, y) => {
  await c.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
  await c.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
};

await c.viewport(1440, 900);
await c.goto(`${BASE}/#/libro/demo-1`, 4500);

// 1. Carga del libro
const loaded = await host(`(() => {
  const view = document.querySelector("foliate-view");
  const footer = document.querySelector("footer");
  return {
    view: !!view,
    title: document.querySelector("h1")?.textContent ?? "",
    percent: footer?.textContent ?? "",
  };
})()`);
check("foliate-view montado", loaded?.view === true);
check("título del libro en cabecera", loaded?.title.includes("Ex libris"), loaded?.title);

const textLen = await epub(`document.body?.innerText?.length ?? 0`);
check("texto del EPUB renderizado", (textLen ?? 0) > 500, `${textLen} caracteres`);
await shot("smoke-reader-1440.png");

// 2. Paso de página y progreso
const before = await host(`document.querySelector("footer span")?.textContent`);
await key("ArrowRight", "ArrowRight", 39);
await c.sleep(700);
await key("ArrowRight", "ArrowRight", 39);
await c.sleep(900);
const after = await host(`document.querySelector("footer span")?.textContent`);
check("el progreso avanza con →", before !== after, `${before} → ${after}`);

// 3. Selección → barra flotante → resaltado
const selected = await epub(`(() => {
  const p = document.querySelector("p");
  if (!p || !p.firstChild) return null;
  const range = document.createRange();
  range.setStart(p.firstChild, 0);
  range.setEnd(p.firstChild, Math.min(40, p.firstChild.textContent.length));
  const sel = document.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  return sel.toString();
})()`);
check("selección creada en el texto", !!selected, String(selected).slice(0, 40));
await c.sleep(500);
const toolbar = await host(`!!document.querySelector('[role="toolbar"][aria-label="Acciones sobre la selección"]')`);
check("barra de selección visible", toolbar === true);
await shot("smoke-selection-toolbar.png");

await host(`document.querySelector('[aria-label="Resaltar en amarillo"]')?.click()`);
await c.sleep(1000);
// El Overlayer dibuja un SVG en el lado host (sobre el iframe), dentro del
// shadow DOM cerrado del motor: hay que atravesarlo con CDP pierce.
const { root } = await c.send("DOM.getDocument", { depth: -1, pierce: true });
let rects = 0;
const walk = (node) => {
  if (node.nodeName === "rect") rects += 1;
  (node.children ?? []).forEach(walk);
  (node.shadowRoots ?? []).forEach(walk);
  if (node.contentDocument) walk(node.contentDocument);
};
walk(root);
check("resaltado dibujado en Overlayer", rects > 0, `${rects} rect`);
await shot("smoke-highlight.png");

// 3b. Un toque en el resaltado permite cambiar su color
const highlightPos = await epub(`(() => {
  const p = document.querySelector("p");
  if (!p || !p.firstChild) return null;
  const range = document.createRange();
  range.setStart(p.firstChild, 0);
  range.setEnd(p.firstChild, Math.min(40, p.firstChild.textContent.length));
  const rect = range.getBoundingClientRect();
  const frame = document.defaultView.frameElement.getBoundingClientRect();
  return { x: frame.left + rect.left + rect.width / 2, y: frame.top + rect.top + rect.height / 2 };
})()`);
await c.sleep(300);
await clickAt(highlightPos.x, highlightPos.y);
await c.sleep(600);
const highlightMenu = await host(`!!document.querySelector('[role="toolbar"][aria-label="Acciones sobre el resaltado"]')`);
check("un toque abre el menú del resaltado", highlightMenu === true);
const colorSwatches = await host(`document.querySelectorAll('[role="group"][aria-label="Color del resaltado"] button').length`);
check("menú del resaltado ofrece colores", colorSwatches === 5, String(colorSwatches));
await host(`document.querySelector('[aria-label="Cambiar el resaltado a azul"]')?.click()`);
await c.sleep(600);
const blueActive = await host(`document.querySelector('[aria-label="Cambiar el resaltado a azul"]')?.getAttribute("aria-pressed") === "true"`);
check("cambio de color del resaltado", blueActive === true);
await key("Escape", "Escape", 27);
await c.sleep(300);
const popupGone = await host(`!document.querySelector('[role="toolbar"][aria-label="Acciones sobre el resaltado"]')`);
check("Esc cierra el menú del resaltado", popupGone === true);

// 4. Cuaderno: crear nota, escribir, autoguardar, tarjeta
await host(`document.querySelector('[aria-label="Cuaderno (Ctrl+B)"]')?.click()`);
await c.sleep(600);
const panelOpen = await host(`!!document.querySelector('aside[aria-label="Cuaderno"]')`);
check("cuaderno abierto", panelOpen === true);
await host(`[...document.querySelectorAll("aside button")].find(b => b.textContent.includes("Nuevo apunte"))?.click()`);
await c.sleep(700);
const editorReady = await host(`!!document.querySelector(".note-prose")`);
check("editor TipTap montado", editorReady === true);
await host(`document.querySelector(".note-prose")?.focus()`);
await c.send("Input.insertText", { text: "Nota de prueba del smoke test" });
await c.sleep(1100);
await host(`document.querySelector('[aria-label^="Volver a la lista"]')?.click()`);
await c.sleep(600);
const cardText = await host(`document.querySelector("aside article")?.textContent ?? ""`);
check("apunte guardado y visible como tarjeta", cardText.includes("Nota de prueba del smoke test"), cardText.slice(0, 60));
await shot("smoke-notebook.png");

// 4b. Separación cuaderno / notas: «Anotar» crea una nota anclada en Notas
await epub(`(() => {
  const p = document.querySelector("p");
  if (!p || !p.firstChild) return null;
  const range = document.createRange();
  range.setStart(p.firstChild, 0);
  range.setEnd(p.firstChild, Math.min(30, p.firstChild.textContent.length));
  const sel = document.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  return sel.toString();
})()`);
await c.sleep(500);
await host(`[...document.querySelectorAll('[role="toolbar"] button')].find(b => b.textContent.includes("Anotar"))?.click()`);
await c.sleep(900);
const editorTitle = await host(`document.querySelector("aside h2")?.textContent ?? ""`);
check("«Anotar» edita en la sección Notas", editorTitle.trim() === "Notas", editorTitle);
await host(`document.querySelector(".note-prose")?.focus()`);
await c.send("Input.insertText", { text: "Nota anclada del smoke" });
await c.sleep(1100);
await host(`document.querySelector('[aria-label^="Volver a la lista"]')?.click()`);
await c.sleep(600);
const notasTabActive = await host(`[...document.querySelectorAll('[role="tab"]')].find(b => b.textContent.includes("Notas"))?.getAttribute("aria-selected") === "true"`);
check("«Anotar» deja la pestaña Notas activa", notasTabActive === true);
const notaCard = await host(`document.querySelector("aside article")?.textContent ?? ""`);
check("nota anclada con cita del pasaje", notaCard.includes("Nota anclada del smoke") && notaCard.includes("«"), notaCard.slice(0, 60));
await host(`[...document.querySelectorAll('[role="tab"]')].find(b => b.textContent.includes("Cuaderno"))?.click()`);
await c.sleep(500);
const cuadernoList = await host(`[...document.querySelectorAll("aside article")].map(a => a.textContent).join(" | ")`);
check("cuaderno solo apuntes libres", cuadernoList.includes("Nota de prueba del smoke test") && !cuadernoList.includes("Nota anclada del smoke"), cuadernoList.slice(0, 60));
await host(`[...document.querySelectorAll('[role="tab"]')].find(b => b.textContent.includes("Notas"))?.click()`);
await c.sleep(500);
const notasList = await host(`[...document.querySelectorAll("aside article")].map(a => a.textContent).join(" | ")`);
check("notas solo ancladas a pasaje", notasList.includes("Nota anclada del smoke") && !notasList.includes("Nota de prueba del smoke test"), notasList.slice(0, 60));
await shot("smoke-notas-tab.png");

// 4c. Un mismo pasaje solo admite una nota anclada
await host(`document.querySelector('[aria-label="Cuaderno (Ctrl+B)"]')?.click()`);
await c.sleep(500);
await epub(`(() => {
  const p = document.querySelector("p");
  if (!p || !p.firstChild) return null;
  const range = document.createRange();
  range.setStart(p.firstChild, 0);
  range.setEnd(p.firstChild, Math.min(30, p.firstChild.textContent.length));
  const sel = document.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  return sel.toString();
})()`);
await c.sleep(500);
const reopenLabel = await host(`[...document.querySelectorAll('[role="toolbar"] button')].find(b => b.textContent.includes("Abrir nota"))?.textContent?.trim() ?? ""`);
check("segunda anotación ofrece abrir la existente", reopenLabel.includes("Abrir nota"), reopenLabel);
await host(`[...document.querySelectorAll('[role="toolbar"] button')].find(b => b.textContent.includes("Abrir nota"))?.click()`);
await c.sleep(900);
const existingEditorTitle = await host(`document.querySelector("aside h2")?.textContent ?? ""`);
const existingEditorBody = await host(`document.querySelector(".note-prose")?.textContent ?? ""`);
check("abre la nota existente sin crear otra", existingEditorTitle.trim() === "Notas" && existingEditorBody.includes("Nota anclada del smoke"), `${existingEditorTitle}: ${existingEditorBody.slice(0, 60)}`);
await host(`document.querySelector('[aria-label^="Volver a la lista"]')?.click()`);
await c.sleep(600);
const anchoredNoteCount = await host(`[...document.querySelectorAll("aside article")].filter(a => a.textContent.includes("Nota anclada del smoke")).length`);
check("sigue habiendo una sola nota anclada", anchoredNoteCount === 1, String(anchoredNoteCount));

// 5. Búsqueda interna
await host(`document.querySelector('[aria-label="Buscar en el libro (Ctrl+F)"]')?.click()`);
await c.sleep(500);
await host(`(() => {
  const input = document.querySelector('aside input[type="search"]');
  if (!input) return;
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
  setter.call(input, "cuaderno");
  input.dispatchEvent(new Event("input", { bubbles: true }));
})()`);
await c.sleep(2200);
const searchStatus = await host(`document.querySelector('aside [role="status"]')?.textContent ?? ""`);
check("búsqueda devuelve coincidencias", /coincidencia/.test(searchStatus) && !/Sin coincidencias/.test(searchStatus), searchStatus);
await shot("smoke-search.png");

// 6. Índice
await host(`document.querySelector('[aria-label="Índice"]')?.click()`);
await c.sleep(500);
const tocItems = await host(`document.querySelectorAll('aside nav ol button').length`);
check("índice con entradas", (tocItems ?? 0) >= 6, `${tocItems} entradas`);
const tocCount = await host(`document.querySelectorAll('aside nav ol button').length`);
await host(`document.querySelectorAll('aside nav ol button')[${tocCount - 1}]?.click()`);
await c.sleep(1200);
const chapterAfterToc = await host(`document.querySelector("footer span")?.textContent`);
check("salto de índice cambia posición", chapterAfterToc !== after, `${after} → ${chapterAfterToc}`);

// 7. Tema oscuro aplicado al texto
await host(`document.querySelector('[aria-label="Tema de lectura"]')?.click()`);
await c.sleep(500);
await host(`[...document.querySelectorAll('[role="dialog"][aria-label="Tema de lectura"] button')].find(b => b.textContent.includes("Modo oscuro"))?.click()`);
await c.sleep(800);
const themeNow = await host(`document.documentElement.dataset.theme`);
const bg = await epub(`getComputedStyle(document.documentElement).backgroundColor`);
check("tema oscuro activo", themeNow === "dark", themeNow);
check("el texto del EPUB hereda el tema", bg === "rgb(21, 20, 18)", bg);
await shot("smoke-reader-dark.png");
await key("Escape", "Escape", 27);
await c.sleep(350);

const epubShortcutHandled = await host(`(() => {
  const doc = document.querySelector("foliate-view")?.renderer.getContents()[0]?.doc;
  if (!doc) return false;
  return !doc.body.dispatchEvent(new doc.defaultView.KeyboardEvent("keydown", {
    key: "b", ctrlKey: true, bubbles: true, cancelable: true,
  }));
})()`);
await c.sleep(400);
check("Ctrl+B desde el EPUB abre el cuaderno",
  epubShortcutHandled === true && await host(`!!document.querySelector('aside[aria-label="Cuaderno"]')`),
  `atajo interceptado: ${epubShortcutHandled}`);
await key("Escape", "Escape", 27);
await c.sleep(400);

await host(`document.querySelector("foliate-view")?.goToFraction(0.35)`);
await c.sleep(600);
await host(`(() => {
  const slider = document.querySelector('input[aria-label="Posición en el libro"]');
  const view = document.querySelector("foliate-view");
  const goToFraction = view.goToFraction.bind(view);
  window.smokePageDownSeeks = [];
  view.goToFraction = (fraction) => {
    window.smokePageDownSeeks.push(fraction);
    return goToFraction(fraction);
  };
  slider?.focus();
})()`);
await key("PageDown", "PageDown", 34);
await c.sleep(1000);
const afterPageDown = await host(`({
  preview: document.querySelector('input[aria-label="Posición en el libro"]')?.hasAttribute("aria-describedby"),
  seeks: window.smokePageDownSeeks,
})`);
check("Page Down confirma el salto de progreso",
  afterPageDown?.preview === false && afterPageDown.seeks.length === 1,
  `saltos: ${JSON.stringify(afterPageDown?.seeks)}, previsualización: ${afterPageDown?.preview}`);

await host(`location.hash = "#/libro/demo-3"`);
await c.sleep(1600);
check("cambiar a otro EPUB sin recargar monta su lector",
  await host(`document.querySelector("header h1")?.textContent === "Teoría del conocimiento" &&
    !!document.querySelector("foliate-view")?.renderer.getContents()[0]?.doc?.body`));

// 8. Móvil
await c.viewport(390, 844);
await c.goto(`${BASE}/#/libro/demo-1`, 4000);
await shot("smoke-reader-390.png");
const mobileOk = await host(`!!document.querySelector("foliate-view") && document.documentElement.scrollWidth <= innerWidth`);
check("lector móvil sin scroll horizontal", mobileOk === true);
await host(`document.querySelector('[aria-label="Cuaderno (Ctrl+B)"]')?.click()`);
await c.sleep(600);
await shot("smoke-notebook-390.png");
const mobilePanel = await host(`(() => { const a = document.querySelector('aside[aria-label="Cuaderno"]'); if (!a) return false; const r = a.getBoundingClientRect(); return r.width >= innerWidth - 1; })()`);
check("cuaderno móvil a pantalla completa", mobilePanel === true);
await key("Escape", "Escape", 27);
await c.sleep(400);
const panelClosed = await host(`!document.querySelector('aside[aria-label="Cuaderno"]')`);
check("Esc cierra el cuaderno", panelClosed === true);
await key("Escape", "Escape", 27);
await c.sleep(600);
const backHome = await host(`location.hash === "#/"`);
check("Esc vuelve a la biblioteca", backHome === true);

// Aviso inherente al sandbox de Foliate (allow-scripts + allow-same-origin
// para acceder al DOM del EPUB). Los scripts del EPUB siguen bloqueados por
// la CSP script-src 'self' de la aplicación. Se acepta como ruido del motor.
const logs = c.logs.filter((line) => !line.includes("can escape its sandboxing"));
console.log("console:", logs.length ? logs : "clean (sandbox warning del motor aceptado)");
if (logs.length) failures += logs.length;
c.close();
process.exit(failures ? 1 : 0);
