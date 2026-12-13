/** Uso: node scripts/smoke-reader-frame.mjs [URL de Vite]. */
import assert from "node:assert/strict";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const helper = process.env.MINERVA_CDP_HELPER ??
  join(homedir(), ".agents/skills/web-premium/scripts/_cdp.mjs");
const { launch } = await import(pathToFileURL(helper).href);
const browser = await launch();
const base = process.argv[2] ?? "http://127.0.0.1:1420";

async function waitFor(expression) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const result = await browser.evaluate(expression);
    if (result) return result;
    await browser.sleep(50);
  }
  return null;
}

const readable = `(() => {
  const view = document.querySelector("foliate-view");
  const contents = view?.renderer?.getContents()[0]?.doc?.body;
  return contents?.textContent.trim().length > 0 && Number.isFinite(view.lastLocation?.fraction);
})()`;

try {
  await browser.viewport(1440, 900);
  await browser.send("Page.addScriptToEvaluateOnNewDocument", { source: `
    if (window === window.top && location.search.includes("block-epub")) {
      window.blockEpub = true;
      const iframe = HTMLIFrameElement.prototype;
      const descriptor = Object.getOwnPropertyDescriptor(iframe, "contentDocument");
      Object.defineProperty(iframe, "contentDocument", {
        ...descriptor,
        get() {
          if (window.blockEpub && this.src.startsWith("blob:")) return null;
          return descriptor.get.call(this);
        },
      });
    }
  ` });

  await browser.goto(new URL("/?block-epub#/libro/demo-1", base).href);
  assert.ok(await waitFor('document.body.innerText.includes("No se pudo mostrar el contenido del EPUB.")'),
    "Un iframe ilegible debe mostrar un error y permitir reintentar.");
  await browser.evaluate(`(() => {
    window.blockEpub = false;
    [...document.querySelectorAll("button")].find((button) => button.textContent === "Reintentar")?.click();
  })()`);
  assert.ok(await waitFor(readable), "El reintento debe abrir el EPUB con progreso válido.");

  const displayed = await browser.evaluate(`(() => {
    const view = document.querySelector("foliate-view");
    view.dispatchEvent(new CustomEvent("relocate", {
      detail: { ...view.lastLocation, fraction: NaN },
    }));
    return new Promise((resolve) => requestAnimationFrame(() =>
      resolve(document.querySelector("footer")?.textContent)));
  })()`);
  assert.match(displayed, /\d+\s*%/);
  assert.doesNotMatch(displayed, /NaN/);
  console.log("PASS: error recuperable, reintento funcional y progreso válido.");
} finally {
  browser.close();
}
