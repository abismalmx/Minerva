/**
 * Pruebas de la jerarquía de claves y el envelope AEAD.
 * npm run test:sync-keys
 */
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";

import { encryptText, randomBytes } from "../crypto.ts";
import {
  MAX_RECORD_PLAINTEXT_BYTES,
  dTagFor,
  deriveBlobKey,
  deriveHmacKey,
  deriveRoomId,
  deriveVaultKey,
  fromBase64,
  generateDeviceId,
  openEnvelope,
  paddedRecordSize,
  pairingCheck,
  sealEnvelope,
} from "./keys.ts";

Object.defineProperty(globalThis, "crypto", { value: webcrypto, configurable: true });

const PASSWORD = "contraseña-maestra-de-prueba";

async function run() {
  const salt = randomBytes(16);

  // Dos dispositivos con la misma contraseña + sal derivan la misma identidad.
  const vaultA = await deriveVaultKey(PASSWORD, salt);
  const vaultB = await deriveVaultKey(PASSWORD, salt);
  const hmacA = await deriveHmacKey(PASSWORD, salt);
  const hmacB = await deriveHmacKey(PASSWORD, salt);
  const blobA = await deriveBlobKey(PASSWORD, salt);
  const blobB = await deriveBlobKey(PASSWORD, salt);

  assert.equal(await deriveRoomId(hmacA), await deriveRoomId(hmacB), "room determinista");
  assert.equal(
    await dTagFor(hmacA, "note", "nota-1"),
    await dTagFor(hmacB, "note", "nota-1"),
    "d-tag determinista",
  );
  assert.equal(await pairingCheck(hmacA), await pairingCheck(hmacB), "check determinista");
  assert.match(await pairingCheck(hmacA), /^[a-f0-9]{16}$/);
  assert.match(await deriveRoomId(hmacA), /^[a-f0-9]{64}$/);

  // Contextos independientes: vault ≠ blob ≠ hmac.
  const sealed = await sealEnvelope({ hola: "mundo" }, vaultA);
  assert.deepEqual(await openEnvelope(sealed, vaultB), { hola: "mundo" }, "cruce entre dispositivos");
  await assert.rejects(() => openEnvelope(sealed, blobA), "clave de blob no abre registros");

  // Sal distinta → sala distinta.
  const otherSalt = randomBytes(16);
  const hmacOther = await deriveHmacKey(PASSWORD, otherSalt);
  assert.notEqual(await deriveRoomId(hmacA), await deriveRoomId(hmacOther));

  // Contraseña distinta → check distinto (verificación offline).
  const hmacWrong = await deriveHmacKey("otra-contraseña", salt);
  assert.notEqual(await pairingCheck(hmacA), await pairingCheck(hmacWrong));

  // Envelope: forma y límites.
  assert.equal(sealed.v, 1);
  await assert.rejects(() => openEnvelope({ v: 2, iv: sealed.iv, ct: sealed.ct }, vaultA));
  await assert.rejects(() => openEnvelope({ v: 1, iv: "corto", ct: sealed.ct }, vaultA));
  await assert.rejects(() => openEnvelope(null, vaultA));
  const big = { data: "x".repeat(MAX_RECORD_PLAINTEXT_BYTES + 1) };
  await assert.rejects(() => sealEnvelope(big, vaultA), "plaintext por encima del tope");

  // Ofuscación de tamaños: padding por buckets dentro del sobre cifrado.
  assert.equal(paddedRecordSize(1), 512, "bucket mínimo");
  assert.equal(paddedRecordSize(512), 512, "borde exacto del bucket");
  assert.equal(paddedRecordSize(513), 2048, "salto al siguiente bucket");
  assert.equal(paddedRecordSize(MAX_RECORD_PLAINTEXT_BYTES), MAX_RECORD_PLAINTEXT_BYTES, "bucket máximo");
  const tiny = await sealEnvelope({ a: 1 }, vaultA);
  const tiny2 = await sealEnvelope({ a: 1, b: "x".repeat(200) }, vaultA);
  assert.equal(fromBase64(tiny.ct).length, 512 + 16, "ciphertext = bucket + tag GCM");
  assert.equal(fromBase64(tiny.ct).length, fromBase64(tiny2.ct).length, "tamaños indistinguibles en el mismo bucket");
  assert.deepEqual(await openEnvelope(tiny, vaultA), { a: 1 }, "roundtrip con padding");
  // Compatibilidad: un envelope antiguo SIN padding sigue abriendo.
  const legacy = await encryptText(JSON.stringify({ legacy: true }), vaultA);
  assert.deepEqual(
    await openEnvelope({ v: 1, iv: legacy.iv, ct: legacy.ciphertext }, vaultA),
    { legacy: true },
    "envelope legacy sin padding compatible",
  );

  // Aleatoriedad chunked (>65 536 B) y formato de deviceId.
  const large = randomBytes(100_000);
  assert.equal(large.length, 100_000);
  assert.notDeepEqual(large.subarray(0, 32), randomBytes(100_000).subarray(0, 32));
  assert.match(generateDeviceId(), /^dev-[a-f0-9]{32}$/);
  assert.notEqual(generateDeviceId(), generateDeviceId());

  console.log("✔ sync/keys: 22 comprobaciones superadas.");
}

run().catch((error: unknown) => {
  console.error("✖ Fallo en sync/keys:", error);
  process.exit(1);
});
