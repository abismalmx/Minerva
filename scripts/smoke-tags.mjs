/**
 * Smoke test de etiquetas jerárquicas en la vista previa web.
 * Verifica: subrayado → etiqueta en el popup → persistencia IndexedDB →
 * pestaña Temas (árbol, contadores, pasaje) → nota libre etiquetada →
 * recarga → borrar último uso → el tema desaparece → exportación.
 *
 * Uso: node scripts/smoke-tags.mjs [baseUrl]
 * Capturas en out/. Sale con código 1 si algo falla o hay errores de consola.
 */
import { writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { launch } from "/home/lord/.agents/skills/web-premium/scripts/_cdp.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const BASE = process.argv[2] ?? "http://127.0.0.1:1420";
const TEMA = "filosofia/etica";
const NOTA_TEMA = "memoria";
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

async function epubContext() {
  const { frameTree } = await c.send("Page.getFrameTree");
  const child = frameTree.childFrames?.find((f) => f.frame.url.startsWith("blob:"));
  if (!child) return null;
  const { executionContextId } = await c.send("Page.createIsolatedWorld", {
    frameId: child.frame.id,
    worldName: "smoke-tags",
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

const clickAt = async (x, y) => {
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

/** Clic sintético sobre el pasaje ya subrayado. Identifica el párrafo por el
 * texto seleccionado (no por «el primero visible», que cambia al repaginar)
 * y evita depender de la síntesis de click del emulador táctil de Chrome. */
const clickSnippet = (snippet) => {
  const needle = JSON.stringify(snippet.trim().slice(0, 20));
  return epub(`(() => {
    const p = [...document.querySelectorAll("p")].find(
      (el) => el.firstChild && el.textContent?.startsWith(${needle}),
    );
    if (!p || !p.firstChild) return null;
    const range = document.createRange();
    range.setStart(p.firstChild, 0);
    range.setEnd(p.firstChild, Math.min(40, p.firstChild.textContent.length));
    const rect = range.getClientRects()[0] ?? range.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    document.getSelection()?.removeAllRanges();
    const target = document.elementFromPoint(x, y);
    if (!target) return null;
    target.dispatchEvent(
      new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        clientX: x,
        clientY: y,
        view: window,
      }),
    );
    return { x, y, tag: target.tagName, collapsed: document.getSelection()?.isCollapsed };
  })()`);
};

const selectFirstLine = () =>
  epub(`(() => {
    const p = [...document.querySelectorAll("p")].find((el) => {
      if (!el.firstChild) return false;
      const r = el.getBoundingClientRect();
      return r.bottom > 0 && r.top < innerHeight;
    });
    if (!p || !p.firstChild) return null;
    const range = document.createRange();
    range.setStart(p.firstChild, 0);
    range.setEnd(p.firstChild, Math.min(40, p.firstChild.textContent.length));
    const sel = document.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    return sel.toString();
  })()`);

const highlightCenter = () =>
  epub(`(() => {
    const p = [...document.querySelectorAll("p")].find((el) => {
      if (!el.firstChild) return false;
      const r = el.getBoundingClientRect();
      return r.bottom > 0 && r.top < innerHeight;
    });
    if (!p || !p.firstChild) return null;
    const range = document.createRange();
    range.setStart(p.firstChild, 0);
    range.setEnd(p.firstChild, Math.min(40, p.firstChild.textContent.length));
    const rect = range.getBoundingClientRect();
    const frame = document.defaultView.frameElement.getBoundingClientRect();
    return { x: frame.left + rect.left + rect.width / 2, y: frame.top + rect.top + rect.height / 2 };
  })()`);

const openNotebook = async () => {
  await host(`document.querySelector('[aria-label="Cuaderno (Ctrl+B)"]')?.click()`);
  await c.sleep(700);
};

const openTopics = async () => {
  await host(
    `[...document.querySelectorAll('[role="tab"]')].find(b => b.textContent.includes("Temas"))?.click()`,
  );
  await c.sleep(600);
};

const readHighlights = () =>
  host(`(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("minerva");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const rows = await new Promise((resolve, reject) => {
      const tx = db.transaction("highlights", "readonly");
      const request = tx.objectStore("highlights").getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return rows.map((row) => ({ id: row.id, tags: row.tags }));
  })()`);

const setTag = async (label, value) => {
  const focused = await host(`(() => {
    const input = document.querySelector('[aria-label="${label}"]');
    if (!input) return false;
    input.focus();
    return document.activeElement === input;
  })()`);
  check(`campo de etiquetas visible (${label})`, focused === true);
  if (!focused) return;
  await c.send("Input.insertText", { text: value });
  await c.sleep(200);
  await key("Enter", "Enter", 13);
  await c.sleep(900);
};

await c.viewport(1440, 900);
await c.goto(`${BASE}/#/libro/demo-1`, 4500);

// 1. Subrayado
const selected = await selectFirstLine();
check("selección creada en el texto", Boolean(selected), String(selected).slice(0, 40));
await c.sleep(500);
await host(`document.querySelector('[aria-label="Resaltar en amarillo"]')?.click()`);
await c.sleep(1100);

// 2. Etiquetar desde el popup del resaltado
const pos = await highlightCenter();
check("posición del resaltado", Boolean(pos));
await clickAt(pos.x, pos.y);
await c.sleep(600);
const popup = await host(
  `!!document.querySelector('[role="toolbar"][aria-label="Acciones sobre el resaltado"]')`,
);
check("menú del resaltado abierto", popup === true);
await host(
  `[...document.querySelectorAll('[role="toolbar"][aria-label="Acciones sobre el resaltado"] button')].find(b => b.textContent.trim() === "Etiquetar")?.click()`,
);
await c.sleep(400);
await setTag("Temas del resaltado", TEMA);

const chipInPopup = await host(
  `(() => {
    const popup = document.querySelector('[role="toolbar"][aria-label="Acciones sobre el resaltado"]');
    return popup?.textContent?.includes("#${TEMA}") ?? false;
  })()`,
);
check("chip de tema visible en el popup", chipInPopup === true);
await c.send("Input.insertText", { text: "fil" });
await c.sleep(400);
const tagSuggestionsText = await host(
  `[...document.querySelectorAll('[role="listbox"] [role="option"]')].map(o => o.textContent).join(" | ")`,
);
check(
  "sugerencias de temas del libro",
  tagSuggestionsText.includes("filosofia"),
  tagSuggestionsText,
);
await host(`(() => {
  const input = document.querySelector('[aria-label="Temas del resaltado"]');
  if (!input) return;
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
  setter.call(input, "");
  input.dispatchEvent(new Event("input", { bubbles: true }));
})()`);
await c.sleep(200);
const popupRect = await host(`(() => {
  const el = document.querySelector('[role="toolbar"][aria-label="Acciones sobre el resaltado"]');
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, vw: innerWidth, vh: innerHeight };
})()`);
check(
  "popup de etiquetas dentro del viewport",
  Boolean(popupRect) &&
    popupRect.left >= 0 &&
    popupRect.right <= popupRect.vw + 1 &&
    popupRect.top >= 0 &&
    popupRect.bottom <= popupRect.vh + 1,
  JSON.stringify(popupRect),
);
await shot("smoke-tags-popup.png");

// 3. Persistencia en IndexedDB
const stored = await readHighlights();
check(
  "el resaltado guarda la etiqueta canónica",
  Array.isArray(stored) &&
    stored.some((row) => Array.isArray(row.tags) && row.tags.includes(TEMA)),
  JSON.stringify(stored),
);

// 4. Pestaña Temas: árbol y pasaje, incluido el padre implícito
await openNotebook();
await openTopics();
const asideText = await host(`document.querySelector('aside[aria-label="Cuaderno"]')?.textContent ?? ""`);
check("Temas muestra el tema raíz", asideText.includes("filosofia"), asideText.slice(0, 120));
check("Temas muestra el subtema", asideText.includes("etica"), asideText.slice(0, 120));
check("Temas lista el pasaje subrayado", asideText.includes("Pasaje") && asideText.includes("«"), asideText.slice(0, 160));
const topicsOverflow = await host(`(() => {
  const aside = document.querySelector('aside[aria-label="Cuaderno"]');
  if (!aside) return null;
  return aside.scrollWidth - aside.clientWidth;
})()`);
check("Temas sin desbordamiento horizontal", typeof topicsOverflow === "number" && topicsOverflow <= 1, String(topicsOverflow));
await shot("smoke-tags-topics.png");

// 4b. El filtro del padre incluye al descendiente
await host(
  `[...document.querySelectorAll('section[aria-label="Árbol de temas"] button')].find(b => b.textContent.includes("filosofia"))?.click()`,
);
await c.sleep(500);
const parentFilter = await host(
  `document.querySelector('section[aria-label="Contenido del tema"]')?.textContent ?? ""`,
);
check("el tema padre incluye al subtema", parentFilter.includes("#filosofia") && parentFilter.includes("Pasaje"), parentFilter.slice(0, 120));

// 5. Nota libre etiquetada
await host(`[...document.querySelectorAll('[role="tab"]')].find(b => b.textContent.includes("Cuaderno"))?.click()`);
await c.sleep(400);
await host(
  `[...document.querySelectorAll("aside button")].find(b => b.textContent.includes("Nuevo apunte"))?.click()`,
);
await c.sleep(700);
await setTag("Temas de la nota", NOTA_TEMA);
await host(`document.querySelector(".note-prose")?.focus()`);
await c.send("Input.insertText", { text: "Apunte libre con tema de memoria" });
await c.sleep(1200);
await host(`document.querySelector('[aria-label^="Volver a la lista"]')?.click()`);
await c.sleep(700);
const cardText = await host(`document.querySelector("aside article")?.textContent ?? ""`);
check("la tarjeta del apunte muestra su tema", cardText.includes("#memoria"), cardText.slice(0, 120));
await openTopics();
await host(
  `[...document.querySelectorAll('section[aria-label="Árbol de temas"] button')].find(b => b.textContent.includes("Todos"))?.click()`,
);
await c.sleep(500);
const topicsWithNote = await host(`document.querySelector('aside[aria-label="Cuaderno"]')?.textContent ?? ""`);
check("Temas lista la nota libre etiquetada", topicsWithNote.includes("memoria") && topicsWithNote.includes("Apunte libre con tema de memoria"), topicsWithNote.slice(0, 200));

// 5b. Una nota sin tema no contamina «Todos» en Temas
await host(`[...document.querySelectorAll('[role="tab"]')].find(b => b.textContent.includes("Cuaderno"))?.click()`);
await c.sleep(400);
await host(
  `[...document.querySelectorAll("aside button")].find(b => b.textContent.includes("Nuevo apunte"))?.click()`,
);
await c.sleep(700);
await host(`document.querySelector(".note-prose")?.focus()`);
await c.send("Input.insertText", { text: "Apunte sin tema" });
await c.sleep(1100);
await host(`document.querySelector('[aria-label^="Volver a la lista"]')?.click()`);
await c.sleep(600);
await openTopics();
await host(
  `[...document.querySelectorAll('section[aria-label="Árbol de temas"] button')].find(b => b.textContent.includes("Todos"))?.click()`,
);
await c.sleep(500);
const topicsNoUntagged = await host(`document.querySelector('aside[aria-label="Cuaderno"]')?.textContent ?? ""`);
check(
  "Temas «Todos» excluye los registros sin tema",
  !topicsNoUntagged.includes("Apunte sin tema") && topicsNoUntagged.includes("Apunte libre con tema de memoria"),
  topicsNoUntagged.slice(0, 200),
);
await shot("smoke-tags-note.png");

// 6. Recarga: persistencia real
await c.goto(`${BASE}/#/libro/demo-1`, 4500);
await openNotebook();
await openTopics();
const afterReload = await host(`document.querySelector('aside[aria-label="Cuaderno"]')?.textContent ?? ""`);
check(
  "los temas sobreviven a la recarga",
  afterReload.includes("filosofia") && afterReload.includes("memoria"),
  afterReload.slice(0, 160),
);

// 7. Exportación desde Temas
await host(
  `[...document.querySelectorAll("aside button")].find(b => b.textContent.includes("Exportar"))?.click()`,
);
await c.sleep(900);
const exportStatus = await host(`document.querySelector('aside [role="status"]')?.textContent ?? ""`);
check("exportación de temas descargada", exportStatus.includes("Descargado"), exportStatus);

// 8. Borrar el último uso de #filosofia/etica → desaparece del árbol
await key("Escape", "Escape", 27);
await c.sleep(400);
const pos2 = await highlightCenter();
await clickAt(pos2.x, pos2.y);
await c.sleep(600);
await host(
  `[...document.querySelectorAll('[role="toolbar"][aria-label="Acciones sobre el resaltado"] button')].find(b => b.textContent.trim() === "Editar")?.click()`,
);
await c.sleep(400);
const removed = await host(`(() => {
  const button = document.querySelector('[aria-label="Quitar etiqueta #${TEMA}"]');
  if (!button) return false;
  button.click();
  return true;
})()`);
check("la etiqueta se puede quitar desde el popup", removed === true);
await c.sleep(1000);
const afterRemove = await readHighlights();
check(
  "IndexedDB deja de tener el tema",
  Array.isArray(afterRemove) &&
    afterRemove.every((row) => !Array.isArray(row.tags) || !row.tags.includes(TEMA)),
  JSON.stringify(afterRemove),
);
await key("Escape", "Escape", 27);
await c.sleep(300);
await openNotebook();
await openTopics();
const treeAfterRemove = await host(`document.querySelector('aside[aria-label="Cuaderno"]')?.textContent ?? ""`);
check(
  "el tema huérfano desaparece del árbol",
  !treeAfterRemove.includes("filosofia") && treeAfterRemove.includes("memoria"),
  treeAfterRemove.slice(0, 160),
);

// 9. Móvil: Temas legible sin scroll horizontal
await c.viewport(390, 844);
await c.goto(`${BASE}/#/libro/demo-1`, 4000);
await openNotebook();
await openTopics();
const mobileOk = await host(
  `document.documentElement.scrollWidth <= innerWidth && !!document.querySelector('aside[aria-label="Cuaderno"]')`,
);
check("Temas móvil sin scroll horizontal", mobileOk === true);
await key("Escape", "Escape", 27);
await c.sleep(500);
const mobileSelection = await selectFirstLine();
check("selección creada en móvil", Boolean(mobileSelection), String(mobileSelection).slice(0, 40));
await c.sleep(500);
const mobileToolbar = await host(`!!document.querySelector('[aria-label="Resaltar en amarillo"]')`);
check("barra de selección móvil visible", mobileToolbar === true);
await host(`document.querySelector('[aria-label="Resaltar en amarillo"]')?.click()`);
await c.sleep(1100);
const mobileStored = await readHighlights();
check("resaltado móvil creado", mobileStored.length >= 2, String(mobileStored.length));
const { root: piercedRoot } = await c.send("DOM.getDocument", { depth: -1, pierce: true });
let mobileRects = 0;
const countRects = (node) => {
  if (node.nodeName === "rect") mobileRects += 1;
  (node.children ?? []).forEach(countRects);
  (node.shadowRoots ?? []).forEach(countRects);
  if (node.contentDocument) countRects(node.contentDocument);
};
countRects(piercedRoot);
check("resaltado móvil dibujado", mobileRects > 0, `${mobileRects} rect`);
const mobileClicked = await clickSnippet(mobileSelection);
check("clic sintético sobre el resaltado móvil", Boolean(mobileClicked), JSON.stringify(mobileClicked));
await c.sleep(700);
const mobileToolbarLabels = await host(
  `[...document.querySelectorAll('[role="toolbar"]')].map(t => t.getAttribute("aria-label")).join(" | ")`,
);
check("menú del resaltado móvil abierto", mobileToolbarLabels.includes("Acciones sobre el resaltado"), mobileToolbarLabels);
await host(
  `[...document.querySelectorAll('[role="toolbar"][aria-label="Acciones sobre el resaltado"] button')].find(b => b.textContent.trim() === "Sin temas" || b.textContent.trim() === "Etiquetar")?.click()`,
);
await c.sleep(400);
const mobileTagInput = await host(`!!document.querySelector('[aria-label="Temas del resaltado"]')`);
check("campo de etiquetas móvil visible", mobileTagInput === true);
const mobilePopup = await host(`(() => {
  const el = document.querySelector('[role="toolbar"][aria-label="Acciones sobre el resaltado"]');
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, vw: innerWidth, vh: innerHeight };
})()`);
check(
  "popup de etiquetas móvil dentro del viewport",
  Boolean(mobilePopup) &&
    mobilePopup.left >= 0 &&
    mobilePopup.right <= mobilePopup.vw + 1 &&
    mobilePopup.top >= 0 &&
    mobilePopup.bottom <= mobilePopup.vh + 1,
  JSON.stringify(mobilePopup),
);
await shot("smoke-tags-390.png");

// 10. Ventana ancha del propietario: panel estable y sin desbordes
await c.viewport(2000, 1200);
await c.goto(`${BASE}/#/libro/demo-1`, 4500);
await openNotebook();
await openTopics();
const wide = await host(`(() => {
  const aside = document.querySelector('aside[aria-label="Cuaderno"]');
  if (!aside) return null;
  const r = aside.getBoundingClientRect();
  return { width: r.width, overflow: aside.scrollWidth - aside.clientWidth, vw: innerWidth };
})()`);
check(
  "Temas en ventana ancha sin desbordamiento",
  Boolean(wide) && wide.overflow <= 1 && wide.width >= 300 && wide.width <= 420,
  JSON.stringify(wide),
);
await shot("smoke-tags-2000.png");

const logs = c.logs.filter((line) => !line.includes("can escape its sandboxing"));
console.log("console:", logs.length ? logs : "clean (sandbox warning del motor aceptado)");
if (logs.length) failures += logs.length;
c.close();
process.exit(failures ? 1 : 0);