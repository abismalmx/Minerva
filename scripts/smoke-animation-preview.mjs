/**
 * Smoke del preview táctil de animaciones (adenda D15–D16 del PRD v2).
 *
 * Verifica: tocar tarjeta = seleccionar + reproducir, reinicio a mitad,
 * «Ver de nuevo», réplica fiel (fade secuencial, perspectiva flip/book,
 * swap de instant), barra sin icono de tema y reduced-motion.
 *
 * Uso: node scripts/smoke-animation-preview.mjs [baseUrl]
 */
import { writeFileSync } from "node:fs";
import { launch } from "/home/lord/.agents/skills/web-premium/scripts/_cdp.mjs";

const BASE = process.argv[2] ?? "http://localhost:1420";
const c = await launch();
let failures = 0;

const check = (name, ok, extra = "") => {
  console.log(ok ? "PASS" : "FAIL", name, extra);
  if (!ok) failures += 1;
};
const host = (expression) => c.evaluate(expression);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function shot(name) {
  const { data } = await c.send("Page.captureScreenshot", { format: "png" });
  writeFileSync(new URL(`../out/${name}`, import.meta.url), Buffer.from(data, "base64"));
}

const tapSelector = async (selector) => {
  const box = await host(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return null;
    el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`);
  if (!box) return false;
  await c.send("Input.dispatchMouseEvent", { type: "mousePressed", x: box.x, y: box.y, button: "left", clickCount: 1 });
  await c.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: box.x, y: box.y, button: "left", clickCount: 1 });
  return true;
};

const previewState = (kind) => host(`(() => {
  const card = document.querySelector('[data-page-animation="${kind}"]');
  const preview = card?.querySelector('.page-preview');
  if (!preview) return null;
  const old = preview.querySelector('.page-preview-old');
  const anims = preview.getAnimations({ subtree: true });
  return {
    playing: preview.classList.contains('is-playing'),
    checked: card.getAttribute('aria-checked'),
    oldOpacity: getComputedStyle(old).opacity,
    animations: anims.map(a => ({
      name: a.animationName,
      duration: a.effect?.getTiming?.().duration,
      delay: a.effect?.getTiming?.().delay,
      currentTime: a.currentTime,
    })),
    perspective: getComputedStyle(preview.querySelector('.page-preview-book')).perspective,
  };
})()`);

// --- Móvil 390×844 ---
await c.viewport(390, 844);
await c.goto(`${BASE}/#/ajustes`, 1500);
await sleep(600);

const nav = await host(`(() => {
  const nav = document.querySelector('nav[aria-label="Navegación principal"]');
  return {
    buttons: nav?.querySelectorAll('button').length ?? -1,
    themeButton: !!nav?.querySelector('[aria-label^="Cambiar tema"]'),
  };
})()`);
check("barra móvil sin icono de tema", nav?.themeButton === false && nav?.buttons === 2, JSON.stringify(nav));

const options = await host(`document.querySelectorAll('[data-page-animation]').length`);
check("selector con 6 animaciones", options === 6, String(options));

// La tarjeta activa reproduce una vez al montar (sondeo tras recarga).
await c.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 5 });
await c.send("Page.reload");
let mountPlayed = false;
let activeKind = null;
for (let i = 0; i < 30 && !mountPlayed; i += 1) {
  await sleep(30);
  activeKind = await host(`document.querySelector('[data-page-animation][aria-checked="true"]')?.dataset.pageAnimation ?? null`);
  if (activeKind) {
    const st = await previewState(activeKind);
    mountPlayed = st?.playing === true;
  }
}
check("la activa reproduce al abrir Ajustes", mountPlayed, activeKind);
await sleep(450);

// Tocar = seleccionar + reproducir (sin hover previo).
for (const kind of ["slide", "fade", "cover", "flip", "book", "instant"]) {
  await tapSelector(`[data-page-animation="${kind}"]`);
  await sleep(60);
  const st = await previewState(kind);
  check(`tap ${kind} selecciona y reproduce`, st?.checked === "true" && st?.playing === true, JSON.stringify(st?.animations?.map(a => a.name)));
  if (kind === "fade") {
    const old = st?.animations?.find(a => a.name === "minerva-page-fade-out");
    const neu = st?.animations?.find(a => a.name === "minerva-page-fade-in");
    check("fade preview secuencial 140+140", old?.duration === 140 && neu?.duration === 140 && neu?.delay === 140, `${old?.duration}/${neu?.duration}+${neu?.delay}`);
  }
  if (kind === "flip" || kind === "book") {
    check(`${kind} preview con perspectiva 3D`, st?.perspective === "500px", st?.perspective);
  }
  if (kind === "instant") {
    check("instant preview = swap inmediato", st?.oldOpacity === "0" && st?.animations?.length === 0, st?.oldOpacity);
    await shot("preview-390-instant.png");
  }
  if (kind === "book") {
    await shot("preview-390-book-playing.png");
  }
  await sleep(420);
}

// Regresión dispositivo: el touch real emite mouseleave tras el click;
// salir el puntero no debe matar el preview en curso.
await tapSelector('[data-page-animation="book"]');
await sleep(60);
await c.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 5 });
await sleep(60);
const afterLeave = await previewState("book");
check("mouseleave posterior no mata el preview", afterLeave?.playing === true);
await sleep(450);

// Reinicio a mitad de la animación (transición cancelable).
await tapSelector('[data-page-animation="book"]');
await sleep(120);
await tapSelector('[data-page-animation="book"]');
await sleep(30);
const mid = await previewState("book");
const curl = mid?.animations?.find(a => a.name === "minerva-page-curl-out");
check("re-tocar reinicia aunque esté a mitad", mid?.playing === true && curl && curl.currentTime < 100, `currentTime=${curl?.currentTime}`);

// «Ver de nuevo» reproduce el modo activo.
await sleep(500);
const replayVisible = await host(`(() => {
  const btn = [...document.querySelectorAll('button')].find(b => b.textContent.includes('Ver de nuevo'));
  if (!btn) return null;
  const r = btn.getBoundingClientRect();
  return { visible: r.width > 0 && r.height > 0, height: r.height };
})()`);
check("botón «Ver de nuevo» visible", replayVisible?.visible === true, JSON.stringify(replayVisible));
await tapSelector('[data-page-animation="book"]'); // asegura activa = book
await sleep(500);
const replayBtn = await host(`(() => {
  const btn = [...document.querySelectorAll('button')].find(b => b.textContent.includes('Ver de nuevo'));
  btn.scrollIntoView({ block: 'center' });
  const r = btn.getBoundingClientRect();
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
})()`);
await c.send("Input.dispatchMouseEvent", { type: "mousePressed", x: replayBtn.x, y: replayBtn.y, button: "left", clickCount: 1 });
await c.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: replayBtn.x, y: replayBtn.y, button: "left", clickCount: 1 });
await sleep(60);
const replayed = await previewState("book");
check("«Ver de nuevo» reproduce la activa", replayed?.playing === true);
await shot("preview-390-rest.png");

// Regresión perceptual: los píxeles deben cambiar durante el preview
// (hojas vieja/nueva con contenido distinto; estado solo no basta).
await sleep(750);
const restShot = (await c.send("Page.captureScreenshot", { format: "png" })).data;
await tapSelector('[data-page-animation="slide"]');
await sleep(150);
const midShot = (await c.send("Page.captureScreenshot", { format: "png" })).data;
check("los píxeles cambian durante el preview", restShot !== midShot);
await sleep(750);

// --- Reduced motion ---
await c.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
await c.goto(`${BASE}/#/ajustes`, 1200);
await sleep(500);
await tapSelector('[data-page-animation="slide"]');
await sleep(80);
const rm = await previewState("slide");
const rmNotice = await host(`!!document.querySelector('[role="status"]')?.textContent?.includes('movimiento reducido')`);
check("reduced-motion: sin preview animada", rm?.playing === false && rmNotice === true);
await c.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "" }] });

// --- Escritorio 1280: riel sin tema, modal de tema intacto ---
await c.viewport(1280, 800);
await c.goto(`${BASE}/#/ajustes`, 1200);
await sleep(500);
const rail = await host(`(() => {
  const aside = document.querySelector('aside');
  return {
    themeButton: !!aside?.querySelector('[aria-label^="Cambiar tema"]'),
    buttons: aside?.querySelectorAll('button').length ?? -1,
  };
})()`);
check("riel de escritorio sin icono de tema", rail?.themeButton === false && rail?.buttons === 2, JSON.stringify(rail));
const themeSection = await host(`[...document.querySelectorAll('button')].some(b => b.textContent.includes('Abrir selector de tema'))`);
check("Ajustes conserva «Abrir selector de tema»", themeSection === true);
await tapSelector('section[aria-labelledby="settings-temas"] button');
await sleep(400);
const modal = await host(`!!document.querySelector('[role="dialog"][aria-label="Tema de lectura"]')`);
check("modal de tema abre desde Ajustes", modal === true);
await shot("preview-desktop-settings.png");

console.log(failures === 0 ? "ANIMATION PREVIEW SMOKE OK" : `ANIMATION PREVIEW SMOKE: ${failures} fallos`);
process.exit(failures === 0 ? 0 : 1);
