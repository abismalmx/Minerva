/**
 * Verificación tangible del circuito de estudio sobre los libros de prueba
 * reales (servidos en local desde Pruebas_libros/): RAE en Hessen y
 * Wikipedia + entidad + marcas en Schopenhauer. Capturas en out/.
 *
 * Uso: node scripts/verify-real-books.mjs [baseUrl]
 */
import { writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { launch } from "/home/lord/.agents/skills/web-premium/scripts/_cdp.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const BASE = process.argv[2] ?? "http://localhost:1420";
const c = await launch();
await c.viewport(1600, 950);

const shot = async (name) => {
  const { data } = await c.send("Page.captureScreenshot", { format: "png" });
  writeFileSync(join(ROOT, "out", `${name}.png`), Buffer.from(data, "base64"));
};
const waitFor = async (expression, ms = 15000) => {
  const start = Date.now();
  while (Date.now() - start < ms) {
    if (await c.evaluate(expression)) return true;
    await c.sleep(300);
  }
  return false;
};
const selectWord = async (word) => {
  const { frameTree } = await c.send("Page.getFrameTree");
  const child = frameTree.childFrames?.find((f) => f.frame.url.startsWith("blob:"));
  if (!child) return null;
  const { executionContextId } = await c.send("Page.createIsolatedWorld", {
    frameId: child.frame.id,
    worldName: "real-books",
  });
  const expression = `(() => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node) {
      const i = node.nodeValue.toLowerCase().indexOf(${JSON.stringify(word.toLowerCase())});
      if (i >= 0) {
        const r = document.createRange();
        r.setStart(node, i);
        r.setEnd(node, i + ${word.length});
        const s = document.getSelection();
        s.removeAllRanges();
        s.addRange(r);
        return s.toString();
      }
      node = walker.nextNode();
    }
    return null;
  })()`;
  return (
    await c.send("Runtime.evaluate", {
      contextId: executionContextId,
      expression,
      returnByValue: true,
    })
  ).result?.value;
};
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
const turn = async (times) => {
  for (let i = 0; i < times; i += 1) {
    await c.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 });
    await c.send("Input.dispatchKeyEvent", { type: "keyUp", key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 });
    await c.sleep(600);
  }
};

// Hessen → RAE sobre «conocimiento»
await c.goto(`${BASE}/#/libro/demo-3`, 5000);
await c.evaluate(`document.querySelector('[aria-label="Índice"]')?.click()`);
await c.sleep(500);
await c.evaluate(`document.querySelectorAll('aside nav ol button')[1]?.click()`);
await c.sleep(1500);
await c.evaluate(`document.querySelector('[aria-label="Cerrar índice"]')?.click()`);
await c.sleep(800);
console.log("hessen selección:", await selectWord("conocimiento"));
await c.sleep(500);
await c.evaluate(`[...document.querySelectorAll('[role="toolbar"] button')].find(b => b.textContent.trim() === 'RAE')?.click()`);
await waitFor(`!/Consultando/.test(document.querySelector('aside[aria-label="Inspector"]')?.innerText ?? 'Consultando')`);
const rae = await c.evaluate(`document.querySelector('aside[aria-label="Inspector"]')?.innerText.slice(0, 200) ?? ""`);
console.log("RAE en Hessen:", rae.replace(/\n/g, " | "));
await shot("real-hessen-rae");

// Schopenhauer → Wikipedia → guardar entidad → marcas en el texto
await c.goto(`${BASE}/#/libro/demo-2`, 5000);
await turn(3);
console.log("schopenhauer selección:", await selectWord("Schopenhauer"));
await c.sleep(500);
await c.evaluate(`[...document.querySelectorAll('[role="toolbar"] button')].find(b => b.textContent.trim() === 'Wikipedia')?.click()`);
await waitFor(`/Wikipedia/i.test(document.querySelector('aside[aria-label="Inspector"]')?.innerText ?? '') && !/Consultando/.test(document.querySelector('aside[aria-label="Inspector"]')?.innerText ?? '')`);
await c.evaluate(`[...document.querySelectorAll("aside button")].find(b => b.textContent.includes('Guardar como entidad'))?.click()`);
await c.sleep(1000);
await shot("real-schopenhauer-entity");
await c.evaluate(`document.querySelector('[aria-label="Cerrar inspector"]')?.click()`);
await c.sleep(1500);
console.log("marcas en Schopenhauer:", await pierceRects(), "rect");
await shot("real-schopenhauer-marks");

const logs = c.logs.filter((line) => !line.includes("can escape its sandboxing"));
console.log("console:", logs.length ? logs : "clean");
c.close();
process.exit(logs.length ? 1 : 0);