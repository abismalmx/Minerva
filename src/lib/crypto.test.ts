/**
 * Pruebas del módulo criptográfico de Minerva.
 *
 * Se ejecutan con el intérprete de Node, que expone la misma Web Crypto API
 * que el WebView de Tauri:
 *
 * ```bash
 * npm run test:crypto
 * ```
 */
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";

import {
  decryptBytes,
  decryptText,
  deriveKey,
  encryptBytes,
  encryptText,
  fromBase64,
  generateSalt,
  PBKDF2_ITERATIONS,
  randomBytes,
  toBase64,
} from "./crypto.ts";

// `crypto` es una API global del navegador; en Node se inyecta explícitamente.
Object.defineProperty(globalThis, "crypto", {
  value: webcrypto,
  configurable: true,
});

const MASTER_PASSWORD = "contraseña-maestra-de-prueba";
const SECRET = "Contenido secreto de Minerva: notas, resaltados y progreso.";

async function run() {
  // --- Conversiones base64 ---
  const bytes = new Uint8Array([0, 1, 127, 128, 255]);
  assert.deepEqual(fromBase64(toBase64(bytes)), bytes, "base64 debe ser reversible");
  assert.equal(toBase64(new Uint8Array([0])).length, 4, "base64 con padding");

  // --- Aleatoriedad ---
  const salt = generateSalt();
  assert.equal(salt.length, 16, "la sal debe tener 16 bytes");
  assert.notDeepEqual(randomBytes(32), randomBytes(32), "la aleatoriedad debe variar");

  // --- Derivación de clave ---
  const key = await deriveKey(MASTER_PASSWORD, salt);
  assert.equal(key.algorithm.name, "AES-GCM");
  assert.equal(
    (key.algorithm as AesKeyAlgorithm).length,
    256,
    "la clave derivada debe ser AES-256",
  );
  assert.equal(key.usages.length, 2, "la clave debe permitir cifrar y descifrar");
  assert.equal(PBKDF2_ITERATIONS, 100_000, "PBKDF2 debe usar 100 000 iteraciones");

  const sameKey = await deriveKey(MASTER_PASSWORD, salt);
  assert.notDeepEqual(
    await encryptText(SECRET, sameKey).then((r) => r.iv),
    await encryptText(SECRET, key).then((r) => r.iv),
    "cada cifrado debe usar un IV distinto",
  );

  // --- Cifrado de texto ---
  const { ciphertext, iv } = await encryptText(SECRET, key);
  assert.equal(fromBase64(iv).length, 12, "el IV debe tener 12 bytes");
  assert.notEqual(ciphertext, SECRET, "el texto cifrado no debe parecerse al original");
  assert.equal(await decryptText(ciphertext, iv, key), SECRET, "el texto debe descifrarse");

  // --- Cifrado de binarios ---
  const binary = new Uint8Array([1, 2, 3, 250, 251, 252]);
  const encrypted = await encryptBytes(binary, key);
  const decrypted = await decryptBytes(encrypted.ciphertext, encrypted.iv, key);
  assert.deepEqual(decrypted, binary, "el binario debe descifrarse");

  // --- Una clave distinta no puede descifrar ---
  const otherKey = await deriveKey("otra-contraseña-distinta", salt);
  await assert.rejects(
    () => decryptText(ciphertext, iv, otherKey),
    "una contraseña maestra incorrecta debe fallar",
  );

  // --- Una contraseña vacía se rechaza ---
  await assert.rejects(
    () => deriveKey("", salt),
    "la contraseña maestra no puede estar vacía",
  );

  console.log("✔ Módulo criptográfico: 8 comprobaciones superadas.");
}

run().catch((error: unknown) => {
  console.error("✖ Fallo en las pruebas criptográficas:", error);
  process.exit(1);
});
