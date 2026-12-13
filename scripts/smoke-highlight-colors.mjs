/** Run against Vite with node scripts/smoke-highlight-colors.mjs [baseUrl]. */
import assert from "node:assert/strict";
import { homedir } from "node:os";
import { join } from "node:path";

const { launch } = await import(process.env.MINERVA_CDP_HELPER ??
  join(homedir(), ".agents/skills/web-premium/scripts/_cdp.mjs"));
const browser = await launch();
const base = process.argv[2] ?? "http://127.0.0.1:1420";
const color = "#2863b9";

async function waitFor(expression, message) {
  for (let attempt = 0; attempt < 50; attempt++) {
    const result = await browser.evaluate(expression);
    if (result) return result;
    await browser.sleep(100);
  }
  assert.fail(message);
}

const popup = '[aria-label="Acciones sobre el resaltado"]';
const swatch = (name) => JSON.stringify(`${popup} [aria-label="Cambiar el resaltado a ${name}"]`);

try {
  await browser.viewport(1440, 900);
  await browser.goto(`${base}/#/libro/demo-1`);
  const paragraph = await waitFor(`(() => {
    const doc = document.querySelector("foliate-view")?.renderer?.getContents()[0]?.doc;
    const p = [...(doc?.querySelectorAll("p") ?? [])].find((el) =>
      el.firstChild?.nodeType === 3 && el.firstChild.length > 40 &&
      el.getBoundingClientRect().top > 0 && el.getBoundingClientRect().bottom < doc.defaultView.innerHeight);
    if (!p) return null;
    const range = doc.createRange();
    range.setStart(p.firstChild, 0);
    range.setEnd(p.firstChild, 40);
    doc.defaultView.focus();
    doc.getSelection().removeAllRanges();
    doc.getSelection().addRange(range);
    doc.dispatchEvent(new Event("selectionchange"));
    const rect = range.getClientRects()[0];
    const frame = doc.defaultView.frameElement.getBoundingClientRect();
    return { x: frame.left + rect.left + rect.width / 2, y: frame.top + rect.top + rect.height / 2 };
  })()`, "No se pudo seleccionar un pasaje");
  await waitFor('document.querySelector(\'[aria-label="Acciones sobre la selección"] input[type=color]\') !== null',
    "No apareció el selector de color");
  await browser.evaluate(`(() => {
    const input = document.querySelector('[aria-label="Acciones sobre la selección"] input[type=color]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "${color}");
    input.dispatchEvent(new Event("change", { bubbles: true }));
  })()`);
  await waitFor(`localStorage.getItem("minerva.custom_highlight_colors")?.includes("${color}")`,
    "El selector no guardó el color personalizado");
  await browser.sleep(500);

  for (const type of ["mousePressed", "mouseReleased"]) {
    await browser.send("Input.dispatchMouseEvent", { type, ...paragraph, button: "left", clickCount: 1 });
  }
  await waitFor(`document.querySelector(${JSON.stringify(popup)}) !== null`, "No se abrió el menú con un clic");
  await waitFor(`document.querySelector(${swatch(color)})?.getAttribute("aria-pressed") === "true"`,
    "El menú omite el color personalizado activo");

  for (const name of ["amarillo", color]) {
    await browser.evaluate(`document.querySelector(${swatch(name)})?.click()`);
    await waitFor(`document.querySelector(${swatch(name)})?.getAttribute("aria-pressed") === "true"`,
      `No se pudo cambiar el resaltado a ${name}`);
  }
  console.log("PASS: el color personalizado guardado aparece con un clic y se puede volver a aplicar.");
} finally {
  browser.close();
}
