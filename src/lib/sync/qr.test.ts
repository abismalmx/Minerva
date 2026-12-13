/**
 * Pipeline QR de vinculación: el código que genera el dispositivo A (qrcode)
 * debe decodificarse píxel a píxel con jsQR —el mismo decodificador que usa
 * el escáner de cámara del modal— y producir exactamente el payload de
 * emparejamiento. Un QR ajeno debe decodificar pero ser rechazado por
 * decodePairing (el escáner lo ignora y sigue buscando).
 * npm run test:sync-qr
 */
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import jsQR from "jsqr";
import QRCode from "qrcode";

import { toBase64 } from "../crypto.ts";
import { decodePairing, encodePairing } from "./pairing.ts";

Object.defineProperty(globalThis, "crypto", { value: webcrypto, configurable: true });

/** Matriz de módulos QR → buffer RGBA con quiet zone, como un frame de cámara. */
function qrToRgba(text: string): { rgba: Uint8ClampedArray; dim: number } {
  const qr = QRCode.create(text, { errorCorrectionLevel: "M" });
  const size = qr.modules.size;
  const bits = qr.modules.data;
  const scale = 4;
  const quiet = 4;
  const dim = (size + quiet * 2) * scale;
  const rgba = new Uint8ClampedArray(dim * dim * 4).fill(255);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (!bits[y * size + x]) continue;
      for (let dy = 0; dy < scale; dy += 1) {
        for (let dx = 0; dx < scale; dx += 1) {
          const px = ((y + quiet) * scale + dy) * dim + (x + quiet) * scale + dx;
          rgba[px * 4] = 0;
          rgba[px * 4 + 1] = 0;
          rgba[px * 4 + 2] = 0;
        }
      }
    }
  }
  return { rgba, dim };
}

async function run() {
  const pairing = encodePairing({
    v: 1,
    salt: toBase64(new Uint8Array(16).fill(3)),
    relays: ["wss://nos.lol", "wss://nostr.mom"],
    blossom: ["https://nostr.download", "https://blssm.us"],
    check: "0123456789abcdef",
  });

  const { rgba, dim } = qrToRgba(pairing);
  const decoded = jsQR(rgba, dim, dim);
  assert.ok(decoded, "jsQR decodifica el frame");
  assert.equal(decoded.data, pairing, "el QR devuelve el código exacto");
  assert.deepEqual(decodePairing(decoded.data), decodePairing(pairing));

  // QR ajeno: decodifica pero no es un código de vinculación válido.
  const other = qrToRgba("https://example.com/ajeno");
  const otherDecoded = jsQR(other.rgba, other.dim, other.dim);
  assert.equal(otherDecoded?.data, "https://example.com/ajeno");
  assert.throws(() => decodePairing(otherDecoded!.data));

  // Código truncado/corrupto: decodePairing rechaza (el escáner seguiría).
  assert.throws(() => decodePairing(pairing.slice(0, pairing.length - 8)));

  console.log("✔ sync/qr: 6 comprobaciones superadas.");
}

run().catch((error: unknown) => {
  console.error("✖ Fallo en sync/qr:", error);
  process.exit(1);
});
