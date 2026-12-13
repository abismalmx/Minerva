/**
 * Codec de emparejamiento y validadores de endpoints.
 * npm run test:sync-pairing
 */
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";

import { toBase64 } from "../crypto.ts";
import {
  PAIRING_URI_PREFIX,
  decodePairing,
  encodePairing,
  normalizeRelayList,
  normalizeServerList,
  validateSecureHttpUrl,
  validateSecureWebSocketUrl,
} from "./pairing.ts";

Object.defineProperty(globalThis, "crypto", { value: webcrypto, configurable: true });

const SALT = toBase64(new Uint8Array(16).fill(7));
const PAYLOAD = {
  v: 1 as const,
  salt: SALT,
  relays: ["wss://nos.lol/", "wss://nostr.mom/"],
  blossom: ["https://nostr.download"],
  check: "0123456789abcdef",
};

async function run() {
  // Roundtrip URI y base64url suelto; el emisor añade caducidad y nonce.
  const uri = encodePairing(PAYLOAD);
  assert.ok(uri.startsWith(PAIRING_URI_PREFIX));
  const assertPayload = (decoded: ReturnType<typeof decodePairing>) => {
    assert.equal(decoded.salt, PAYLOAD.salt);
    assert.deepEqual(decoded.relays, PAYLOAD.relays);
    assert.deepEqual(decoded.blossom, PAYLOAD.blossom);
    assert.equal(decoded.check, PAYLOAD.check);
    const now = Math.floor(Date.now() / 1000);
    assert.ok(decoded.exp > now && decoded.exp <= now + 120, "TTL de 120 s");
    assert.match(decoded.nonce ?? "", /^[a-f0-9]{16}$/);
  };
  assertPayload(decodePairing(uri));
  assertPayload(decodePairing(uri.slice(PAIRING_URI_PREFIX.length)));
  assertPayload(decodePairing(`  ${uri}  `));

  // Caducidad: vencido se rechaza; dentro del margen de reloj se acepta.
  const now = Math.floor(Date.now() / 1000);
  assert.throws(
    () => decodePairing(encodePairing({ ...PAYLOAD, exp: now - 100 })),
    /caducado/,
  );
  const skewDecoded = decodePairing(encodePairing({ ...PAYLOAD, exp: now - 20 }));
  assert.equal(skewDecoded.exp, now - 20, "margen de reloj de 30 s acepta exp pasado reciente");
  assert.equal(skewDecoded.salt, PAYLOAD.salt);
  assert.throws(
    () => decodePairing(JSON.stringify({ ...PAYLOAD, relays: PAYLOAD.relays, blossom: PAYLOAD.blossom })),
    /caducidad/,
  );
  assert.throws(() => decodePairing(encodePairing({ ...PAYLOAD, nonce: "no-hex" })));

  // Normalización: slash final, dedupe, mayúsculas de esquema.
  assert.deepEqual(normalizeServerList(["https://nostr.download/", "https://nostr.download"]), [
    "https://nostr.download",
  ]);
  assert.deepEqual(normalizeServerList(["http://inseguro.example", "basura"]), []);
  assert.deepEqual(normalizeRelayList(["wss://nos.lol", "ws://inseguro.example"]), ["wss://nos.lol/"]);

  // Validadores: TLS obligatorio, sin credenciales ni query/fragmento.
  assert.throws(() => validateSecureWebSocketUrl("ws://nos.lol"));
  assert.throws(() => validateSecureWebSocketUrl("wss://user:pass@nos.lol"));
  assert.throws(() => validateSecureWebSocketUrl("wss://nos.lol#frag"));
  assert.throws(() => validateSecureHttpUrl("https://nostr.download/?q=1"));
  assert.throws(() => validateSecureHttpUrl("http://nostr.download"));
  assert.equal(validateSecureHttpUrl("https://nostr.download"), "https://nostr.download/");

  // Rechazos del codec.
  assert.throws(() => decodePairing(""));
  assert.throws(() => decodePairing("x".repeat(9000)));
  assert.throws(() => decodePairing("minerva://sync#%%%"));
  assert.throws(() => encodePairing({ ...PAYLOAD, salt: toBase64(new Uint8Array(8)) }));
  assert.throws(() => encodePairing({ ...PAYLOAD, check: "no-hex" }));
  assert.throws(() => encodePairing({ ...PAYLOAD, relays: [] }));
  assert.throws(() => decodePairing(JSON.stringify({ ...PAYLOAD, v: 2 })));
  assert.throws(() => decodePairing(JSON.stringify({ ...PAYLOAD, relays: ["ws://x"] })));

  console.log("✔ sync/pairing: 25 comprobaciones superadas.");
}

run().catch((error: unknown) => {
  console.error("✖ Fallo en sync/pairing:", error);
  process.exit(1);
});
