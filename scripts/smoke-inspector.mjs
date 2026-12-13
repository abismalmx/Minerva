/**
 * Smoke test del circuito de estudio en la vista previa web:
 * selección → Wikipedia → guardar entidad → imagen Commons con atribución
 * → marcas en el texto → tarjeta hover → RAE (best-effort en web) → caché.
 *
 * Uso: node scripts/smoke-inspector.mjs [baseUrl]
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
// Espera activa contra servicios vivos: los sleeps fijos producían flakes.
const waitFor = async (expression, timeoutMs = 15000) => {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await host(expression)) return true;
    await c.sleep(300);
  }
  return false;
};
async function epub(expression) {
  const { frameTree } = await c.send("Page.getFrameTree");
  const child = frameTree.childFrames?.find((f) => f.frame.url.startsWith("blob:"));
  if (!child) return null;
  const { executionContextId } = await c.send("Page.createIsolatedWorld", {
    frameId: child.frame.id,
    worldName: "smoke-inspector",
  });
  return (
    await c.send("Runtime.evaluate", {
      expression,
      contextId: executionContextId,
      returnByValue: true,
      awaitPromise: true,
    })
  ).result?.value;
}
const selectWord = (word) =>
  epub(`(() => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node) {
      const index = node.nodeValue.toLowerCase().indexOf(${JSON.stringify(word.toLowerCase())});
      if (index >= 0) {
        const range = document.createRange();
        range.setStart(node, index);
        range.setEnd(node, index + ${word.length});
        const sel = document.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        const rect = range.getBoundingClientRect();
        const frame = document.defaultView.frameElement.getBoundingClientRect();
        return { text: sel.toString(), x: frame.left + rect.left + rect.width / 2, y: frame.top + rect.top };
      }
      node = walker.nextNode();
    }
    return null;
  })()`);
const pierceRects = async () => {
  const { root } = await c.send("DOM.getDocument", { depth: -1, pierce: true });
  let rects = 0;
  const walk = (n) => {
    if (n.nodeName === "rect") rects += 1;
    (n.children ?? []).forEach(walk);
    (n.shadowRoots ?? []).forEach(walk);
    if (n.contentDocument) walk(n.contentDocument);
  };
  walk(root);
  return rects;
};

await c.viewport(1440, 900);
await c.goto(`${BASE}/#/libro/demo-1`, 4500);

// 0. «filosofía» vive en el capítulo III: navegar por el índice primero
await host(`document.querySelector('[aria-label="Índice"]')?.click()`);
await c.sleep(500);
await host(`document.querySelectorAll('aside nav ol button')[2]?.click()`);
await c.sleep(2000);
await host(`document.querySelector('[aria-label="Cerrar índice"]')?.click()`);
await c.sleep(1200);

// 1. Selección de concepto → Wikipedia → resumen
const sel = await selectWord("filosofía");
check("palabra seleccionada", sel?.text?.toLowerCase() === "filosofía", sel?.text);
await c.sleep(500);
await host(`[...document.querySelectorAll('[role="toolbar"] button')].find(b => b.textContent.trim() === "Wikipedia")?.click()`);
await waitFor(`(() => { const t = document.querySelector('aside[aria-label="Inspector"]')?.innerText ?? ""; return /Wikipedia/i.test(t) && !/Consultando/.test(t); })()`);
const wikiState = await host(`(() => {
  const aside = document.querySelector('aside[aria-label="Inspector"]');
  return { open: !!aside, text: aside?.innerText?.slice(0, 300) ?? "" };
})()`);
check("inspector abierto con consulta Wikipedia", wikiState.open === true);
check("resumen de Wikipedia recibido", /Filosofía/i.test(wikiState.text) && /Wikipedia/.test(wikiState.text), wikiState.text.slice(0, 80));
await shot("smoke-wiki-lookup.png");

// 2. Guardar entidad → ficha
await host(`[...document.querySelectorAll("aside button")].find(b => b.textContent.includes("Guardar como entidad"))?.click()`);
await c.sleep(900);
const detail = await host(`(() => {
  const aside = document.querySelector('aside[aria-label="Inspector"]');
  return { nameInput: aside?.querySelector('input[aria-label="Nombre de la entidad"]')?.value ?? null, text: aside?.innerText ?? "" };
})()`);
check("ficha de entidad creada", detail.nameInput?.toLowerCase().includes("filosofía"), detail.nameInput);
await shot("smoke-entity-detail.png");

// 3. Imagen Commons con atribución
await host(`[...document.querySelectorAll("aside button")].find(b => b.textContent.includes("Buscar imagen"))?.click()`);
await waitFor(`document.querySelectorAll('aside section img[alt]').length > 0`);
const candidates = await host(`document.querySelectorAll('aside section img[alt]').length`);
check("candidatos de imagen Commons", (candidates ?? 0) > 0, `${candidates} candidatos`);
await shot("smoke-commons-candidates.png");
await host(`[...document.querySelectorAll("aside section button")].find(b => b.querySelector("img"))?.click()`);
await waitFor(`!!document.querySelector('aside img[alt^="Avatar"]')`, 10000);
const attribution = await host(`(() => {
  const aside = document.querySelector('aside[aria-label="Inspector"]');
  const text = aside?.innerText ?? "";
  return { hasImage: !!aside?.querySelector('img[alt^="Avatar"]'), attribution: /Imagen:/.test(text), license: /CC|Public|Domain|GNU|Free/i.test(text) };
})()`);
check("avatar guardado", attribution.hasImage === true);
check("atribución visible (autor/licencia/fuente)", attribution.attribution === true);
await shot("smoke-entity-avatar.png");

// 4. Marcas en el texto + tarjeta hover
await host(`document.querySelector('[aria-label="Cerrar inspector"]')?.click()`);
await c.sleep(1800);
const rects = await pierceRects();
check("marcas de entidad dibujadas (subrayado)", rects > 0, `${rects} rect`);
const markPos = await epub(`(() => {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    const index = node.nodeValue.toLowerCase().indexOf("filosofía");
    if (index >= 0) {
      const range = document.createRange();
      range.setStart(node, index);
      range.setEnd(node, index + 9);
      const rect = range.getBoundingClientRect();
      const frame = document.defaultView.frameElement.getBoundingClientRect();
      return { x: frame.left + rect.left + rect.width / 2, y: frame.top + rect.top + rect.height / 2 };
    }
    node = walker.nextNode();
  }
  return null;
})()`);
if (markPos) {
  await c.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: markPos.x, y: markPos.y });
  await c.sleep(600);
}
const card = await host(`!!([...document.querySelectorAll("button")].find(b => b.textContent.includes("Ver en inspector")))`);
check("tarjeta hover de entidad", card === true);
await shot("smoke-entity-card.png");

// 5. RAE best-effort en web (CORS del servicio puede fallar: estado honesto)
await host(`document.querySelector('[aria-label="Cerrar tarjeta de entidad"]')?.click()`);
await c.sleep(300);
const wordSel = await selectWord("libro");
await c.sleep(500);
await host(`[...document.querySelectorAll('[role="toolbar"] button')].find(b => b.textContent.trim() === "RAE")?.click()`);
await waitFor(`!/Consultando/.test(document.querySelector('aside[aria-label="Inspector"]')?.innerText ?? "Consultando")`);
const raeState = await host(`document.querySelector('aside[aria-label="Inspector"]')?.innerText ?? ""`);
const raeOk = /acepción|Conocimiento|RAE/i.test(raeState) && !/Consultando/.test(raeState);
const raeGraceful = /Reintentar|Abrir en el navegador|falló|respondió|Sin conexión/i.test(raeState);
check("RAE: resultado o estado de error honesto", raeOk || raeGraceful, raeState.slice(0, 90).replace(/\n/g, " | "));
await shot("smoke-rae-lookup.png");

// 6. Caché: segunda consulta Wikipedia del mismo término
await host(`document.querySelector('[aria-label="Volver a la galería"]')?.click()`);
await c.sleep(400);
const sel2 = await selectWord("filosofía");
await c.sleep(500);
await host(`[...document.querySelectorAll('[role="toolbar"] button')].find(b => b.textContent.trim() === "Wikipedia")?.click()`);
await waitFor(`/caché/i.test(document.querySelector('aside[aria-label="Inspector"]')?.innerText ?? "")`, 6000);
const cached = await host(`/caché/i.test(document.querySelector('aside[aria-label="Inspector"]')?.innerText ?? "")`);
check("segunda consulta servida de caché", cached === true);

// 7. Ctrl+I y Esc
await host(`document.querySelector('[aria-label="Cerrar inspector"]')?.click()`);
await c.sleep(300);
await c.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "i", code: "KeyI", windowsVirtualKeyCode: 73, modifiers: 2 });
await c.send("Input.dispatchKeyEvent", { type: "keyUp", key: "i", code: "KeyI", windowsVirtualKeyCode: 73, modifiers: 2 });
await c.sleep(500);
const ctrlI = await host(`!!document.querySelector('aside[aria-label="Inspector"]')`);
check("Ctrl+I abre el inspector", ctrlI === true);
await c.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
await c.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
await c.sleep(400);
const escClosed = await host(`!document.querySelector('aside[aria-label="Inspector"]')`);
check("Esc cierra el inspector", escClosed === true);

const logs = c.logs.filter((line) => !line.includes("can escape its sandboxing"));
console.log("console:", logs.length ? logs : "clean (sandbox warning del motor aceptado)");
if (logs.length) failures += logs.length;
c.close();
process.exit(failures ? 1 : 0);