/**
 * Smoke del lector/biblioteca sobre el WebView real del dispositivo Android.
 * Requiere: APK debug instalado, app abierta con ≥1 libro importado, y
 *   adb -s <serial> forward tcp:9222 localabstract:webview_devtools_remote_<pid>
 * Uso: node scripts/smoke-android.mjs [puerto]
 * Capturas en out/android-cdp-*.png. Sale 1 si algo falla o hay errores de consola.
 */
import { writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { attach } from "./cdp-attach.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const c = await attach(Number(process.argv[2] ?? 9222));
let failures = 0;
const check = (name, ok, extra = "") => {
  console.log(ok ? "PASS" : "FAIL", name, extra);
  if (!ok) failures += 1;
};
const shot = async (name) => {
  const { data } = await c.send("Page.captureScreenshot", { format: "png" });
  writeFileSync(join(ROOT, "out", name), Buffer.from(data, "base64"));
};
const dims = () => c.evaluate("({ w: innerWidth, h: innerHeight })");
const click = (selector) =>
  c.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.click(); return true; })()`);
const menuOption = async (label) => {
  if (!(await click('button[aria-label="Más opciones de lectura"]'))) return false;
  await c.sleep(250);
  return c.evaluate(`(() => {
    const option = [...document.querySelectorAll('header button')]
      .find((button) => button.getClientRects().length && button.textContent.trim() === ${JSON.stringify(label)});
    if (!option) return false;
    option.click();
    return true;
  })()`);
};
const dialogOpen = () => c.evaluate(`Boolean(document.querySelector('[role="dialog"]'))`);
const esc = () => c.key("Escape", "Escape", 27);

check("app nativa Tauri", await c.evaluate(`"__TAURI_INTERNALS__" in window`));
check("biblioteca visible", await c.evaluate(`Boolean(document.querySelector('nav, header'))`));
const cards = await c.evaluate(`document.querySelectorAll('button[aria-label^="Abrir "]').length`);
check("libro importado en biblioteca", cards >= 1, `cards=${cards}`);
await shot("android-cdp-library.png");

check("abrir libro", await click('button[aria-label^="Abrir "]'));
await c.sleep(4500);
const { frameTree } = await c.send("Page.getFrameTree");
const blobFrame = frameTree.childFrames?.find((f) => f.frame.url.startsWith("blob:"));
check("iframe EPUB blob:", Boolean(blobFrame));
const loc = () =>
  c.evaluate(`(() => {
    const v = document.querySelector("foliate-view");
    return {
      page: v?.renderer?.page ?? null,
      percent: document.querySelector("footer span.w-10")?.textContent ?? ""
    };
  })()`);
const before = await loc();
check("progreso en footer", before.percent !== "" || before.page !== null, `antes=${before.percent} p.${before.page}`);
await shot("android-cdp-reader.png");

const { w, h } = await dims();
await c.tap(w * 0.9, h * 0.5);
await c.sleep(1500);
const after = await loc();
const advanced = (after.page !== null && before.page !== null && after.page !== before.page) || after.percent !== before.percent;
check("tap zona derecha avanza", advanced, `p.${before.page} (${before.percent}) -> p.${after.page} (${after.percent})`);

check("modal tema abre", (await menuOption("Tema de lectura")) && (await c.sleep(400), await dialogOpen()));
await esc();
await c.sleep(300);
check("Esc cierra tema", !(await dialogOpen()));

check("modal tipografía abre", (await click('button[aria-label="Tipografía y modo de lectura"]')) && (await c.sleep(400), await dialogOpen()));
check("toggle concentración presente", await c.evaluate(`Boolean(document.querySelector('[role="switch"][aria-label="Modo concentración"]'))`));
await click('[role="switch"][aria-label="Modo concentración"]');
await c.sleep(200);
await esc();
await c.sleep(500);
const hidden = await c.evaluate(`document.querySelector("header").className.includes("-translate-y-full")`);
check("concentración oculta chrome", hidden);
await c.tap(w * 0.5, h * 0.5);
await c.sleep(500);
const pinned = await c.evaluate(`!document.querySelector("header").className.includes("-translate-y-full")`);
check("tap central fija chrome", pinned);
await shot("android-cdp-focus.png");
await click('button[aria-label="Tipografía y modo de lectura"]');
await c.sleep(400);
await click('[role="switch"][aria-label="Modo concentración"]');
await esc();
await c.sleep(400);
check("concentración desactivada", await c.evaluate(`!document.querySelector("header").className.includes("-translate-y-full")`));

const openedOptions = await click('button[aria-label="Más opciones de lectura"]');
await c.sleep(250);
const markerLabel = openedOptions && await c.evaluate(`[...document.querySelectorAll('header button')]
  .find((button) => /^(Añadir|Quitar) marcador$/.test(button.textContent.trim()))?.textContent.trim()`);
await esc();
const createdMarker = markerLabel === "Añadir marcador" && await menuOption(markerLabel);
check("marcador existente o añadido", markerLabel === "Quitar marcador" || createdMarker);
await c.sleep(400);
check("panel marcadores lista", (await menuOption("Marcadores")) && (await c.sleep(500), await c.evaluate(`document.querySelectorAll("aside[aria-label] [role='listitem'], aside[aria-label] li, aside[aria-label] button").length > 0`)));
await esc();
await c.sleep(300);
if (createdMarker) check("marcador temporal retirado", await menuOption("Quitar marcador"));

check("cuaderno abre overlay", (await click('button[aria-label="Cuaderno (Ctrl+B)"]')) && (await c.sleep(500), await c.evaluate(`Boolean(document.querySelector("aside[aria-label]"))`)));
await esc();
await c.sleep(300);
check("Esc cierra cuaderno", await c.evaluate(`!document.querySelector("aside[aria-label]")`));

const errors = c.logs.filter((l) => !/sandbox/i.test(l));
check("consola sin errores", errors.length === 0, errors.slice(0, 4).join(" | "));
await shot("android-cdp-final.png");
c.close();
console.log(failures === 0 ? "SMOKE ANDROID OK" : `SMOKE ANDROID: ${failures} fallos`);
process.exit(failures === 0 ? 0 : 1);
