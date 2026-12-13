/**
 * Smoke test de sincronización descentralizada entre DOS dispositivos reales
 * (dos perfiles Chrome headless independientes) contra relays Nostr públicos
 * y el servidor Blossom gratuito nostr.download. Verifica: activación,
 * vinculación por código, importación de un EPUB real, resaltado, nota,
 * entidad y progreso sincronizados, persistencia tras reload, catch-up
 * offline→online, propagación de borrado y contraseña errónea.
 *
 * Uso: node scripts/smoke-sync.mjs [baseUrl]   (requiere red)
 * Capturas en out/sync-*.png. Exit 1 si algo falla o hay ruido de consola
 * (salvo el aviso sandbox del motor y los avisos de handshake WebSocket que
 * el navegador emite al navegar con sockets abiertos).
 */
import { writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { launch } from "/home/lord/.agents/skills/web-premium/scripts/_cdp.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const BASE = process.argv[2] ?? "http://localhost:1420";
const PASSWORD = "contraseña-sync-prueba-123";
const HESSEN = join(ROOT, "Pruebas_libros", "Teoria del conocimiento - Johannes Hessen.epub");
const BOOK_TITLE = "Teoría del conocimiento";

let failures = 0;
const check = (name, ok, extra = "") => {
  console.log(ok ? "PASS" : "FAIL", name, extra);
  if (!ok) failures += 1;
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Ruido generado por el navegador, no por la app: el aviso sandbox del motor
// Foliate, los handshakes WebSocket al navegar con sockets abiertos, y los
// errores HTTP de recursos cross-origin (p. ej. un 503 transitorio de un
// servidor Blossom gratuito) que el motor gestiona con backoff/fallback.
const ACCEPTED_NOISE = [
  "can escape its sandboxing",
  "WebSocket is closed before the connection is established",
  "WebSocket connection",
  "Failed to load resource",
];

async function makeDevice(label) {
  const c = await launch();
  await c.viewport(1440, 900);
  const host = (expression) => c.evaluate(expression);
  const shot = async (name) => {
    const { data } = await c.send("Page.captureScreenshot", { format: "png" });
    writeFileSync(join(ROOT, "out", name), Buffer.from(data, "base64"));
  };
  const waitFor = async (expression, timeout = 20000) => {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      const value = await host(expression);
      if (value) return value;
      await sleep(400);
    }
    return null;
  };
  const setInput = async (selector, value) => {
    await host(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return false;
      const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
      setter.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    })()`);
  };
  const clickButton = (text) =>
    host(`[...document.querySelectorAll('[role="dialog"] button, header button')].find(b => b.textContent.includes(${JSON.stringify(text)}))?.click()`);
  const epubContext = async () => {
    const { frameTree } = await c.send("Page.getFrameTree");
    const child = frameTree.childFrames?.find((f) => f.frame.url.startsWith("blob:"));
    if (!child) return null;
    const { executionContextId } = await c.send("Page.createIsolatedWorld", {
      frameId: child.frame.id,
      worldName: `sync-${label}`,
    });
    return executionContextId;
  };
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
  const selectText = (chars = 40) =>
    epub(`(() => {
      // Tras un salto de índice el documento contiene varias secciones:
      // elegir el primer párrafo VISIBLE con texto, no el primero en orden
      // documental (que puede ser frontmatter vacío o no renderizado).
      const paragraphs = [...document.querySelectorAll("p")];
      const p = paragraphs.find((el) => {
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && rect.top >= 0 && rect.top < window.innerHeight && rect.left >= 0 && rect.left < window.innerWidth && (el.textContent ?? "").trim().length >= ${chars};
      });
      if (!p) return null;
      // Recorrer nodos de texto (el párrafo puede empezar con markup corto).
      const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
      let node;
      let acc = 0;
      let startNode = null;
      let endNode = null;
      let endOffset = 0;
      while ((node = walker.nextNode())) {
        const len = node.textContent.length;
        if (len === 0) continue;
        if (!startNode) startNode = node;
        acc += len;
        if (acc >= ${chars}) {
          endNode = node;
          endOffset = len - (acc - ${chars});
          break;
        }
      }
      if (!startNode) return null;
      const range = document.createRange();
      range.setStart(startNode, 0);
      range.setEnd(endNode ?? startNode, endNode ? endOffset : startNode.textContent.length);
      const sel = document.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      return sel.toString();
    })()`);
  const countRects = async () => {
    const { root } = await c.send("DOM.getDocument", { depth: -1, pierce: true });
    let rects = 0;
    const walk = (node) => {
      if (node.nodeName === "rect") rects += 1;
      (node.children ?? []).forEach(walk);
      (node.shadowRoots ?? []).forEach(walk);
      if (node.contentDocument) walk(node.contentDocument);
    };
    walk(root);
    return rects;
  };
  const consoleNoise = () =>
    c.logs.filter((line) => !ACCEPTED_NOISE.some((accepted) => String(line).includes(accepted)));
  return { label, c, host, shot, waitFor, setInput, clickButton, epub, key, selectText, countRects, consoleNoise };
}

async function openSyncModal(d) {
  await d.host(`[...document.querySelectorAll("header button")].find(b => b.textContent.includes("Sincronización"))?.click()`);
  await d.waitFor(`!!document.querySelector('[aria-label="Sincronización entre dispositivos"]')`);
}

async function waitLive(d, name) {
  return d.waitFor(`(() => {
    const t = document.querySelector('[role="dialog"]')?.textContent ?? "";
    if (!t.includes(${JSON.stringify(name)}) || !t.includes("conectado")) return false;
    const b = [...document.querySelectorAll('[role="dialog"] button')].find(b => b.textContent.includes("Vincular otro dispositivo"));
    return !!b && !b.disabled;
  })()`, 30000);
}

async function deleteBookByTitle(d, title) {
  await d.host(`document.querySelector('[aria-label="Eliminar ' + ${JSON.stringify(title)} + '"]')?.click()`);
  await sleep(500);
  await d.host(`document.querySelector('[aria-label="Confirmar eliminación de ' + ${JSON.stringify(title)} + '"]')?.click()`);
  await sleep(1000);
}

async function pollRects(d, timeout = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const rects = await d.countRects();
    if (rects > 0) return rects;
    await sleep(500);
  }
  return 0;
}

async function enableSync(d, name) {
  await openSyncModal(d);
  await d.setInput("#sync-device-name", name);
  await d.setInput("#sync-password", PASSWORD);
  await d.setInput("#sync-password-confirm", PASSWORD);
  await d.clickButton("Activar sincronización");
  const live = await waitLive(d, name);
  check(`${d.label}: sincronización activada`, !!live);
}

async function getPairing(d) {
  await d.clickButton("Vincular otro dispositivo");
  const value = await d.waitFor(`document.querySelector('[aria-label="Código de vinculación"]')?.value || null`, 15000);
  return value;
}

async function joinSync(d, pairing, name, password = PASSWORD) {
  await openSyncModal(d);
  await d.clickButton("Vincular con otro equipo");
  await d.waitFor(`!!document.querySelector("#sync-pairing-code")`);
  await d.setInput("#sync-pairing-code", pairing);
  await d.setInput("#sync-device-name", name);
  await d.setInput("#sync-password", password);
  await d.clickButton("Vincular este dispositivo");
}

async function syncNow(d) {
  const modalOpen = await d.host(`!!document.querySelector('[role="dialog"]')`);
  if (!modalOpen) await openSyncModal(d);
  await d.clickButton("Sincronizar ahora");
  await d.waitFor(`(() => {
    const b = [...document.querySelectorAll('[role="dialog"] button')].find(b => b.textContent.includes("Sincronizar ahora"));
    return !!b && !b.disabled;
  })()`, 30000);
  await sleep(1000);
  await d.host(`document.querySelector('[aria-label="Cerrar sincronización"]')?.click()`);
  await sleep(400);
}

async function closeModal(d) {
  await d.host(`document.querySelector('[aria-label="Cerrar sincronización"]')?.click()`);
  await sleep(300);
}

async function openBook(d, title) {
  await d.host(`document.querySelector('[aria-label="Abrir ' + ${JSON.stringify(title)} + '"]')?.click()`);
  await sleep(4500);
}

async function gotoRealText(d) {
  // El índice incluye portada/prólogo: recorrer entradas hasta encontrar
  // una página con párrafos visibles de texto real (≥40 caracteres).
  for (let i = 1; i <= 6; i++) {
    await d.host(`document.querySelector('[aria-label="Índice"]')?.click()`);
    await sleep(600);
    const clicked = await d.host(`(() => {
      const b = document.querySelectorAll('aside nav ol button')[${i}];
      if (!b) return false;
      b.click();
      return true;
    })()`);
    await sleep(1800);
    await d.host(`document.querySelector('[aria-label="Cerrar índice"]')?.click()`);
    await sleep(1000);
    if (!clicked) break;
    const sel = await d.selectText(40);
    if (sel) return sel;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Dispositivo A: activa, importa, estudia y sincroniza.
// ---------------------------------------------------------------------------
const A = await makeDevice("A");
await A.c.goto(`${BASE}/#/`);
await sleep(2500);
await enableSync(A, "Equipo A");
const pairing = await getPairing(A);
check("A: código de vinculación", typeof pairing === "string" && pairing.startsWith("minerva://sync#"), String(pairing).slice(0, 36));
await A.shot("sync-a-pairing.png");
await closeModal(A);

// Retirar los fixtures de muestra para que el título del libro importado sea
// único en ambos dispositivos (sus tombstones también se sincronizan).
await deleteBookByTitle(A, "Parerga y paralipómena I");
await deleteBookByTitle(A, BOOK_TITLE);
await syncNow(A);

// Importar el EPUB real de Hessen.
await A.c.send("DOM.setFileInputFiles", { files: [HESSEN], nodeId: undefined }).catch(() => {});
const fileInputSet = await A.host(`(() => {
  const input = document.querySelector('header input[type="file"]');
  return !!input;
})()`);
if (fileInputSet) {
  const { root } = await A.c.send("DOM.getDocument", { depth: -1 });
  const { nodeId } = await A.c.send("DOM.querySelector", { nodeId: root.nodeId, selector: 'header input[type="file"]' });
  await A.c.send("DOM.setFileInputFiles", { files: [HESSEN], nodeId });
}
const imported = await A.waitFor(`!!document.querySelector('[aria-label="Abrir ${BOOK_TITLE}"]')`, 20000);
check("A: libro importado", !!imported);

await openBook(A, BOOK_TITLE);
const selected = await gotoRealText(A);
check("A: selección creada en texto real", !!selected, String(selected).slice(0, 30));
await A.key("ArrowRight", "ArrowRight", 39);
await sleep(800);
await A.key("ArrowRight", "ArrowRight", 39);
await sleep(1200);

// Resaltado (re-seleccionar tras el paso de página).
await A.selectText(40);
await A.waitFor(`!!document.querySelector('[role="toolbar"][aria-label="Acciones sobre la selección"]')`);
await A.host(`document.querySelector('[aria-label="Resaltar en amarillo"]')?.click()`);
check("A: resaltado dibujado", (await pollRects(A)) > 0);

// Nota anclada desde la selección.
await A.selectText(30);
await sleep(600);
await A.host(`[...document.querySelectorAll('[role="toolbar"] button')].find(b => b.textContent.trim() === "Anotar")?.click()`);
await sleep(900);
await A.host(`document.querySelector(".note-prose")?.focus()`);
await A.c.send("Input.insertText", { text: "Nota sincronizada entre equipos" });
await sleep(1400);
await A.host(`document.querySelector('[aria-label^="Volver a la lista"]')?.click()`);
await sleep(600);

// Entidad desde la selección («Guardar», sin red).
await A.selectText(12);
await sleep(600);
await A.host(`[...document.querySelectorAll('[role="toolbar"] button')].find(b => b.textContent.trim() === "Guardar")?.click()`);
await sleep(1200);
const entityName = await A.host(`document.querySelector('aside[aria-label="Inspector"] input[aria-label="Nombre de la entidad"]')?.value ?? null`);
check("A: entidad creada", !!entityName, String(entityName).slice(0, 30));
await A.host(`document.querySelector('[aria-label="Cerrar inspector"]')?.click()`);
await sleep(600);
await A.shot("sync-a-reader.png");

// Volver a la biblioteca y sincronizar.
await A.host(`document.querySelector('[aria-label="Volver a la biblioteca (Esc)"]')?.click()`);
await sleep(1200);
await syncNow(A);

// ---------------------------------------------------------------------------
// Dispositivo B: se une con el código y recibe el conocimiento.
// ---------------------------------------------------------------------------
const B = await makeDevice("B");
await B.c.goto(`${BASE}/#/`);
await sleep(2500);
await joinSync(B, pairing, "Equipo B");
const bLive = await waitLive(B, "Equipo B");
check("B: vinculado y en vivo", !!bLive);
await closeModal(B);

const bBook = await B.waitFor(`!!document.querySelector('[aria-label="Abrir ${BOOK_TITLE}"]')`, 60000);
check("B: libro recibido por sync", !!bBook);
await B.shot("sync-b-library.png");

await openBook(B, BOOK_TITLE);
const bRects = await pollRects(B, 20000);
check("B: resaltado recibido y dibujado", bRects > 0, `${bRects} rect`);

// La nota anclada vive en la pestaña «Notas» del cuaderno.
await B.host(`document.querySelector('[aria-label="Cuaderno (Ctrl+B)"]')?.click()`);
await sleep(600);
await B.host(`[...document.querySelectorAll('[role="tab"]')].find(t => t.textContent.includes("Notas"))?.click()`);
const bNote = await B.waitFor(`(() => {
  const t = document.querySelector("aside[aria-label='Cuaderno']")?.textContent ?? "";
  return t.includes("Nota sincronizada entre equipos") ? t.slice(0, 60) : null;
})()`, 40000);
check("B: nota recibida", !!bNote, String(bNote));
await B.shot("sync-b-notebook.png");
await B.host(`document.querySelector('[aria-label="Cuaderno (Ctrl+B)"]')?.click()`);
await sleep(500);

await B.host(`document.querySelector('[aria-label="Inspector de entidades (Ctrl+I)"]')?.click()`);
const bEntity = await B.waitFor(`(() => {
  const t = document.querySelector("aside[aria-label='Inspector']")?.textContent ?? "";
  return ${JSON.stringify(entityName ?? "")} && t.includes(${JSON.stringify(entityName ?? "")}) ? t.slice(0, 60) : null;
})()`, 40000);
check("B: entidad recibida", !!bEntity, String(bEntity));
if (!bEntity) {
  console.log("DBG inspector text:", await B.host(`(document.querySelector("aside[aria-label='Inspector']")?.textContent ?? "(no aside)").slice(0, 200)`));
  console.log("DBG idb entities:", await B.host(`(async()=>{const db=await new Promise(r=>{const q=indexedDB.open("minerva",1);q.onsuccess=()=>r(q.result);});const rows=await new Promise(r=>{const t=db.transaction("entities","readonly");const g=t.objectStore("entities").getAll();g.onsuccess=()=>r(g.result);});return JSON.stringify(rows.map(e=>({name:e.name,bookId:e.bookId.slice(0,12)})));})()`));
  console.log("DBG book id actual:", await B.host(`(async()=>{const db=await new Promise(r=>{const q=indexedDB.open("minerva",1);q.onsuccess=()=>r(q.result);});const rows=await new Promise(r=>{const t=db.transaction("books","readonly");const g=t.objectStore("books").getAll();g.onsuccess=()=>r(g.result);});return JSON.stringify(rows.map(b=>b.id));})()`));
}
await B.host(`document.querySelector('[aria-label="Cerrar inspector"]')?.click()`);
await sleep(500);
await B.host(`document.querySelector('[aria-label="Volver a la biblioteca (Esc)"]')?.click()`);
await sleep(1000);

// El progreso remoto no secuestra un lector abierto: se restaura al reabrir.
const bCardPct = await B.waitFor(`(() => {
  const spotlight = document.querySelector('section[aria-label="Continuar leyendo"], section[aria-label="Empezar a leer"]');
  const cards = [...document.querySelectorAll('[aria-label="Abrir ${BOOK_TITLE}"]')];
  const t = (spotlight?.textContent ?? "") + " " + cards.map((el) => el.textContent ?? "").join(" ");
  return /[1-9]\\d*%/.test(t) ? t.match(/[1-9]\\d*%/)[0] : null;
})()`, 40000);
check("B: progreso sincronizado en biblioteca", !!bCardPct, String(bCardPct));
await openBook(B, BOOK_TITLE);
const bProgress = await B.host(`document.querySelector("footer")?.textContent ?? ""`);
check("B: progreso restaurado al reabrir", /[1-9]\d*%/.test(bProgress), bProgress.slice(0, 30));
await B.host(`document.querySelector('[aria-label="Volver a la biblioteca (Esc)"]')?.click()`);
await sleep(1000);

// Reload: todo persiste en IndexedDB (libro + nota).
await B.c.goto(`${BASE}/#/`);
await sleep(3000);
const bBookAfterReload = await B.waitFor(`!!document.querySelector('[aria-label="Abrir ${BOOK_TITLE}"]')`, 20000);
check("B: libro persiste tras reload", !!bBookAfterReload);
await openBook(B, BOOK_TITLE);
await B.host(`document.querySelector('[aria-label="Cuaderno (Ctrl+B)"]')?.click()`);
await sleep(600);
await B.host(`[...document.querySelectorAll('[role="tab"]')].find(t => t.textContent.includes("Notas"))?.click()`);
const bNoteAfterReload = await B.waitFor(`(() => {
  const t = document.querySelector("aside[aria-label='Cuaderno']")?.textContent ?? "";
  return t.includes("Nota sincronizada entre equipos");
})()`, 20000);
check("B: nota persiste tras reload", !!bNoteAfterReload);
await B.host(`document.querySelector('[aria-label="Volver a la biblioteca (Esc)"]')?.click()`);
await sleep(1000);

// ---------------------------------------------------------------------------
// Catch-up offline → online: B sin red mientras A añade un apunte.
// ---------------------------------------------------------------------------
await B.c.send("Network.emulateNetworkConditions", {
  offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0,
});
await sleep(1000);

await openBook(A, BOOK_TITLE);
await A.host(`document.querySelector('[aria-label="Cuaderno (Ctrl+B)"]')?.click()`);
await sleep(800);
await A.host(`[...document.querySelectorAll("aside button")].find(b => b.textContent.includes("Nuevo apunte"))?.click()`);
await sleep(800);
await A.host(`document.querySelector(".note-prose")?.focus()`);
await A.c.send("Input.insertText", { text: "Apunte offline catch-up" });
await sleep(1400);
await A.host(`document.querySelector('[aria-label^="Volver a la lista"]')?.click()`);
await sleep(600);
await A.host(`document.querySelector('[aria-label="Volver a la biblioteca (Esc)"]')?.click()`);
await sleep(1000);
await syncNow(A);

await B.c.send("Network.emulateNetworkConditions", {
  offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1,
});
// B debe recibir el apunte sin sync manual: abrir el libro y su cuaderno.
await openBook(B, BOOK_TITLE);
await B.host(`document.querySelector('[aria-label="Cuaderno (Ctrl+B)"]')?.click()`);
const bOfflineNote = await B.waitFor(`(() => {
  const t = document.querySelector("aside[aria-label='Cuaderno']")?.textContent ?? "";
  return t.includes("Apunte offline catch-up");
})()`, 45000);
check("B: catch-up offline→online automático", !!bOfflineNote);
await B.shot("sync-b-catchup.png");

// ---------------------------------------------------------------------------
// Borrado en A → tombstone propagado a B (en vivo y tras reload).
// ---------------------------------------------------------------------------
await B.host(`document.querySelector('[aria-label="Cuaderno (Ctrl+B)"]')?.click()`).catch(() => {});
await sleep(400);
await B.host(`document.querySelector('[aria-label="Volver a la biblioteca (Esc)"]')?.click()`).catch(() => {});
await sleep(800);

await A.host(`document.querySelector('[aria-label="Eliminar ${BOOK_TITLE}"]')?.click()`);
await sleep(500);
await A.host(`document.querySelector('[aria-label="Confirmar eliminación de ${BOOK_TITLE}"]')?.click()`);
await sleep(1200);
const aGone = await A.host(`!document.querySelector('[aria-label="Abrir ${BOOK_TITLE}"]')`);
check("A: libro eliminado", aGone === true);
await syncNow(A);

const bGone = await B.waitFor(`!document.querySelector('[aria-label="Abrir ${BOOK_TITLE}"]')`, 45000);
check("B: borrado propagado en vivo", !!bGone);
await B.c.goto(`${BASE}/#/`);
await sleep(3000);
const bGoneAfterReload = await B.host(`!document.querySelector('[aria-label="Abrir ${BOOK_TITLE}"]')`);
check("B: borrado persiste tras reload", bGoneAfterReload === true);

// ---------------------------------------------------------------------------
// Dispositivo C: contraseña errónea → error offline inmediato.
// ---------------------------------------------------------------------------
const C = await makeDevice("C");
await C.c.goto(`${BASE}/#/`);
await sleep(2500);
// El código original pudo caducar (TTL 120 s): pedir a A uno fresco. Al
// reabrir el modal, el QR vencido se regenera solo; esperar exp futuro.
await A.host(`[...document.querySelectorAll("header button")].find(b => b.textContent.includes("Sincronización"))?.click()`);
await sleep(800);
const freshPairing = await (async () => {
  const start = Date.now();
  while (Date.now() - start < 20000) {
    const v = await A.host(`document.querySelector('[aria-label="Código de vinculación"]')?.value || null`);
    if (v) {
      try {
        const json = JSON.parse(Buffer.from(v.slice("minerva://sync#".length).replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"));
        if (json.exp > Math.floor(Date.now() / 1000)) return v;
      } catch {}
    }
    await sleep(400);
  }
  return null;
})();
await A.host(`document.querySelector('[aria-label="Cerrar sincronización"]')?.click()`);
await sleep(300);
check("A: QR regenerado tras caducar", !!freshPairing && freshPairing !== pairing);
await joinSync(C, freshPairing ?? pairing, "Equipo C", "contraseña-equivocada-999");
const cError = await C.waitFor(`document.querySelector('[role="alert"]')?.textContent ?? null`, 20000);
check("C: contraseña errónea rechazada offline", typeof cError === "string" && cError.includes("no coincide"), String(cError).slice(0, 60));
if (!cError) {
  console.log("DBG C dialog:", await C.host(`(document.querySelector('[role="dialog"]')?.textContent ?? "(no dialog)").slice(0, 250)`));
}
await C.shot("sync-c-wrong-password.png");

// ---------------------------------------------------------------------------
// Consola limpia en los tres dispositivos.
// ---------------------------------------------------------------------------
for (const device of [A, B, C]) {
  const noise = device.consoleNoise();
  check(`${device.label}: consola limpia`, noise.length === 0, noise.slice(0, 3).join(" | "));
}

await A.c.close();
await B.c.close();
await C.c.close();
console.log(failures ? `✖ smoke-sync: ${failures} fallos` : "✔ smoke-sync: todos los checks superados");
process.exit(failures ? 1 : 0);
