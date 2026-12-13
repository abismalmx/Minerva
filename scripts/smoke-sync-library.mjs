/** Uso: node scripts/smoke-sync-library.mjs [URL de Vite]. */
import assert from "node:assert/strict";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const helper = process.env.MINERVA_CDP_HELPER ??
  join(homedir(), ".agents/skills/web-premium/scripts/_cdp.mjs");
const { launch } = await import(pathToFileURL(helper).href);
const browser = await launch();

try {
  await browser.viewport(1440, 900);
  await browser.goto(process.argv[2] ?? "http://127.0.0.1:1420");
  const result = await browser.evaluate(`(async () => {
    const { syncBus } = await import("/src/lib/sync/bootstrap.ts");
    const { getBook, putBook } = await import("/src/lib/web-db.ts");
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const existing = () => document.querySelector('button[aria-label^="Abrir Parerga"]');
    for (let attempt = 0; attempt < 100 && !existing(); attempt++) await wait(50);

    const card = existing();
    if (!card) return { error: "No cargó el libro de prueba. " + document.body.innerText.slice(0, 300) };
    card.focus();
    let skeletons = 0;
    const isSkeleton = (node) =>
      node instanceof Element && node.textContent.includes("Cargando biblioteca…");
    const observer = new MutationObserver((changes) => {
      for (const change of changes) {
        skeletons += [...change.addedNodes].filter(isSkeleton).length;
      }
    });
    observer.observe(document.getElementById("root"), { childList: true, subtree: true });

    const id = "sync-library-smoke";
    const fixture = await getBook("demo-1");
    await putBook({ ...fixture, id, fixture: false, lastOpenedAt: null, createdAt: "2000-01-01", title: "Libro nuevo de sincronización" });
    syncBus.emit({ type: "records", kinds: ["book"], bookIds: [id] });
    const hasNewBook = () => document.body.textContent.includes("Libro nuevo de sincronización");
    for (let attempt = 0; attempt < 100 && !hasNewBook(); attempt++) await wait(50);

    syncBus.emit({ type: "records", kinds: ["progress"], bookIds: [id] });
    await wait(150);
    observer.disconnect();
    return {
      incomingVisible: hasNewBook(),
      skeletons,
      retainedCard: card.isConnected,
      retainedFocus: document.activeElement === card,
    };
  })()`);
  assert.equal(result?.error, undefined, result?.error);
  assert.equal(result?.incomingVisible, true, "El libro nuevo debe aparecer.");
  assert.equal(result?.skeletons, 0, "La sincronización no debe reinstalar el esqueleto.");
  assert.equal(result?.retainedCard, true, "La tarjeta existente debe permanecer montada.");
  assert.equal(result?.retainedFocus, true, "La tarjeta existente debe conservar el foco.");
  console.log("PASS: el libro sincronizado aparece sin desmontar la biblioteca ni perder el foco.");
} finally {
  browser.close();
}
