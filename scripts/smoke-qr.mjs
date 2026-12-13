/**
 * Smoke del escaneo QR de vinculación con cámara real simulada: Chrome
 * headless recibe un vídeo y4m generado con ffmpeg a partir del QR del
 * código de emparejamiento del dispositivo A (--use-file-for-fake-video-
 * capture). B abre el escáner, decodifica el QR con jsQR desde el vídeo,
 * rellena el código y completa la vinculación con la contraseña maestra.
 * Verifica además que la cámara se apaga al terminar (sin fugas de tracks).
 *
 * Uso: node scripts/smoke-qr.mjs [baseUrl]   (requiere ffmpeg + red)
 * Capturas: out/sync-qr-*.png. Exit 1 si algo falla.
 */
import { spawn, spawnSync } from "node:child_process";
import { writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import QRCode from "qrcode";
import { launch, findChrome } from "/home/lord/.agents/skills/web-premium/scripts/_cdp.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const BASE = process.argv[2] ?? "http://localhost:1420";
const PASSWORD = "contraseña-sync-prueba-123";
let failures = 0;
const check = (name, ok, extra = "") => {
  console.log(ok ? "PASS" : "FAIL", name, extra);
  if (!ok) failures += 1;
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// --- Dispositivo A: activar y obtener el código de vinculación ---
const A = await launch();
await A.viewport(1440, 900);
const hostA = (e) => A.evaluate(e);
const setInputA = async (sel, val) =>
  hostA(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, ${JSON.stringify(val)}); el.dispatchEvent(new Event("input", { bubbles: true })); })()`);
const waitForA = async (expr, timeout = 30000) => {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const v = await hostA(expr);
    if (v) return v;
    await sleep(400);
  }
  return null;
};
await A.goto(`${BASE}/#/`);
await sleep(2500);
await hostA(`[...document.querySelectorAll("header button")].find(b => b.textContent.includes("Sincronización"))?.click()`);
await sleep(400);
await setInputA("#sync-device-name", "Equipo QR-A");
await setInputA("#sync-password", PASSWORD);
await setInputA("#sync-password-confirm", PASSWORD);
await hostA(`[...document.querySelectorAll('[role="dialog"] button')].find(b => b.textContent.includes("Activar sincronización"))?.click()`);
await waitForA(`(() => { const b = [...document.querySelectorAll('[role="dialog"] button')].find(b => b.textContent.includes("Vincular otro dispositivo")); return !!b && !b.disabled; })()`);
await hostA(`[...document.querySelectorAll('[role="dialog"] button')].find(b => b.textContent.includes("Vincular otro dispositivo"))?.click()`);
const pairing = await waitForA(`document.querySelector('[aria-label="Código de vinculación"]')?.value || null`);
check("A: código de vinculación generado", typeof pairing === "string" && pairing.startsWith("minerva://sync#"));
const countdown = await waitForA(`(() => { const t = document.querySelector('[role="dialog"]')?.textContent ?? ""; return t.includes("Caduca en") ? t.match(/Caduca en \\d+:\\d\\d/)?.[0] : null; })()`);
check("A: cuenta atrás de caducidad visible", !!countdown, String(countdown));

// --- Vídeo y4m del QR para la cámara falsa de Chrome ---
const work = mkdtempSync(join(tmpdir(), "minerva-qr-"));
const pngPath = join(work, "pairing.png");
const y4mPath = join(work, "pairing.y4m");
await QRCode.toFile(pngPath, pairing, { width: 480, margin: 2 });
const ff = spawnSync("ffmpeg", ["-y", "-loop", "1", "-i", pngPath, "-t", "60", "-r", "15", "-pix_fmt", "yuv420p", "-f", "yuv4mpegpipe", y4mPath], { stdio: "ignore" });
check("ffmpeg generó el vídeo del QR", ff.status === 0);

// --- Dispositivo B con cámara falsa alimentada por el vídeo ---
const port = 9900 + Math.floor(Math.random() * 90);
const profile = join(work, "profile-b");
const proc = spawn(findChrome(), [
  "--headless=new", "--no-sandbox", "--disable-gpu", "--hide-scrollbars",
  "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream",
  `--use-file-for-fake-video-capture=${y4mPath}`,
  `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "about:blank",
], { stdio: "ignore" });
let tabs;
for (let i = 0; i < 40; i++) {
  try { tabs = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (tabs.length) break; } catch {}
  await sleep(250);
}
const ws = new WebSocket(tabs.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let msgId = 0;
const pending = new Map();
const logs = [];
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === "Runtime.consoleAPICalled" && ["error", "warning"].includes(m.params.type)) {
    logs.push(m.params.args.map((a) => a.value ?? a.description).join(" "));
  }
  if (m.method === "Runtime.exceptionThrown") logs.push("EXC " + (m.params.exceptionDetails?.exception?.description ?? ""));
};
const send = (method, params = {}) => new Promise((resolve) => { const id = ++msgId; pending.set(id, resolve); ws.send(JSON.stringify({ id, method, params })); });
const hostB = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  return r.result?.result?.value;
};
const waitForB = async (expr, timeout = 30000) => {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const v = await hostB(expr);
    if (v) return v;
    await sleep(400);
  }
  return null;
};
const setInputB = async (sel, val) =>
  hostB(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return; const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, "value").set.call(el, ${JSON.stringify(val)}); el.dispatchEvent(new Event("input", { bubbles: true })); })()`);
await send("Page.enable");
await send("Runtime.enable");
await send("Page.navigate", { url: `${BASE}/#/` });
await sleep(3000);
await hostB(`[...document.querySelectorAll("header button")].find(b => b.textContent.includes("Sincronización"))?.click()`);
await sleep(500);
await hostB(`[...document.querySelectorAll('[role="dialog"] button')].find(b => b.textContent.includes("Vincular con otro equipo"))?.click()`);
await waitForB(`!!document.querySelector("#sync-pairing-code")`);

// El escaneo puede completarse en 1-2 s y desmontar el vídeo: un sondeo desde
// Node no alcanza esa ventana. Sembrar un muestreador in-page a 50 ms que
// registra la evidencia real de cámara (presencia, readyState, ancho).
await hostB(`(() => {
  window.__camEvidence = { seen: false, maxReady: 0, maxWidth: 0 };
  const record = (v) => {
    window.__camEvidence.seen = true;
    window.__camEvidence.maxReady = Math.max(window.__camEvidence.maxReady, v.readyState);
    window.__camEvidence.maxWidth = Math.max(window.__camEvidence.maxWidth, v.videoWidth);
  };
  // Eventos del propio vídeo: el escaneo puede vivir <50 ms y un sondeo
  // por intervalo perdería los frames; loadeddata/playing no se pierden.
  const mo = new MutationObserver(() => {
    const v = document.querySelector("video");
    if (!v || v.__hooked) return;
    v.__hooked = true;
    record(v);
    v.addEventListener("loadeddata", () => record(v));
    v.addEventListener("playing", () => record(v));
  });
  mo.observe(document.body, { childList: true, subtree: true });
  setInterval(() => {
    const v = document.querySelector("video");
    if (v) record(v);
  }, 25);
})()`);
await hostB(`[...document.querySelectorAll('[role="dialog"] button')].find(b => b.textContent.includes("Escanear QR con la cámara"))?.click()`);
await sleep(600);
const shot1 = await send("Page.captureScreenshot", { format: "png" });
writeFileSync(join(ROOT, "out", "sync-qr-scanner.png"), Buffer.from(shot1.result.data, "base64"));

// jsQR decodifica el frame y rellena el código; el escáner se cierra solo.
const scanned = await waitForB(`(() => { const t = document.querySelector("#sync-pairing-code"); return t && t.value.startsWith("minerva://sync#") ? t.value : null; })()`, 40000);
check("B: QR escaneado y código rellenado", scanned === pairing, String(scanned).slice(0, 36));
const evidence = await hostB(`window.__camEvidence`);
check(
  "B: cámara abierta y vídeo entregado (evidencia in-page)",
  !!evidence && evidence.seen && evidence.maxReady >= 2 && evidence.maxWidth > 0,
  JSON.stringify(evidence),
);
const scannerClosed = await hostB(`!document.querySelector("video")`);
check("B: escáner cerrado tras decodificar (cámara apagada)", scannerClosed === true);

// Completar la vinculación con la contraseña maestra.
await setInputB("#sync-device-name", "Equipo QR-B");
await setInputB("#sync-password", PASSWORD);
await hostB(`[...document.querySelectorAll('[role="dialog"] button')].find(b => b.textContent.includes("Vincular este dispositivo"))?.click()`);
const live = await waitForB(`(() => { const t = document.querySelector('[role="dialog"]')?.textContent ?? ""; return t.includes("Equipo QR-B") && t.includes("conectado"); })()`, 30000);
check("B: vinculado por QR y en vivo", !!live);
const shot2 = await send("Page.captureScreenshot", { format: "png" });
writeFileSync(join(ROOT, "out", "sync-qr-joined.png"), Buffer.from(shot2.result.data, "base64"));

const noise = logs.filter((l) => !String(l).includes("sandbox") && !String(l).includes("WebSocket") && !String(l).includes("Failed to load resource"));
check("B: consola limpia", noise.length === 0, noise.slice(0, 3).join(" | "));

ws.close();
proc.kill();
await A.close();
// El y4m pesa ~300 MB: limpiar el scratch propio al terminar.
rmSync(work, { recursive: true, force: true });
console.log(failures ? `✖ smoke-qr: ${failures} fallos` : "✔ smoke-qr: todos los checks superados");
process.exit(failures ? 1 : 0);
