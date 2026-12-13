/**
 * Cliente Blossom con fetch inyectado: contrato kind 24242, descriptores,
 * fallback, límites y BlobNotFoundError.
 * npm run test:sync-blossom
 */
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { generateSecretKey } from "nostr-tools";

import {
  BlobNotFoundError,
  computeSha256Hex,
  createBlossomAuthHeader,
  downloadBlob,
  uploadBlob,
} from "./blossom.ts";

Object.defineProperty(globalThis, "crypto", { value: webcrypto, configurable: true });

const SK = generateSecretKey();
const SERVERS = ["https://nostr.download", "https://respaldo.example"];

async function run() {
  const bytes = new Uint8Array([1, 2, 3, 4, 5]);
  const hash = await computeSha256Hex(bytes);

  // La cabecera de autorización es kind 24242 con los tags BUD-01 exactos.
  const header = createBlossomAuthHeader(hash, SK, 1_800_000_000);
  assert.ok(header.startsWith("Nostr "));
  const event = JSON.parse(atob(header.slice(6)));
  assert.equal(event.kind, 24242);
  assert.deepEqual(event.tags.find((t: string[]) => t[0] === "t"), ["t", "upload"]);
  assert.deepEqual(event.tags.find((t: string[]) => t[0] === "x"), ["x", hash]);
  assert.deepEqual(event.tags.find((t: string[]) => t[0] === "expiration"), [
    "expiration",
    String(1_800_000_000 + 300),
  ]);
  assert.throws(() => createBlossomAuthHeader("no-hex", SK));

  const descriptor = (sha256: string, size: number) =>
    JSON.stringify({ url: `https://nostr.download/${sha256}.bin`, sha256, size });

  // Subida 201 con descriptor coherente.
  const calls: { url: string; init: RequestInit }[] = [];
  const okFetch: typeof fetch = async (url, init) => {
    calls.push({ url: String(url), init: init ?? {} });
    return new Response(descriptor(hash, bytes.length), { status: 201 });
  };
  const result = await uploadBlob(bytes, hash, SERVERS, SK, 5000, okFetch);
  assert.equal(result.sha256, hash);
  assert.equal(result.serverUrl, "https://nostr.download");
  assert.equal(calls[0].url, "https://nostr.download/upload");
  assert.equal(calls[0].init.redirect, "error", "redirecciones bloqueadas");
  assert.equal(calls[0].init.method, "PUT");

  // Hash que no coincide con los bytes → rechazo local antes de subir.
  await assert.rejects(() => uploadBlob(bytes, "f".repeat(64), SERVERS, SK, 5000, okFetch));

  // Descriptor incoherente → fallback al segundo servidor.
  const badDescriptorFetch: typeof fetch = async (url) => {
    if (String(url).startsWith("https://nostr.download")) {
      return new Response(descriptor("0".repeat(64), bytes.length), { status: 201 });
    }
    return new Response(descriptor(hash, bytes.length), { status: 200 });
  };
  const fallback = await uploadBlob(bytes, hash, SERVERS, SK, 5000, badDescriptorFetch);
  assert.equal(fallback.serverUrl, "https://respaldo.example");

  // 409 sin cuerpo = idempotente, aceptado.
  const conflictFetch: typeof fetch = async () => new Response(null, { status: 409 });
  const conflict = await uploadBlob(bytes, hash, SERVERS, SK, 5000, conflictFetch);
  assert.equal(conflict.sha256, hash);

  // Todos 404 → BlobNotFoundError (el blob expiró).
  const goneFetch: typeof fetch = async () => new Response(null, { status: 404 });
  await assert.rejects(
    () => uploadBlob(bytes, hash, SERVERS, SK, 5000, goneFetch),
    (err: unknown) => err instanceof BlobNotFoundError,
  );

  // Descarga correcta: tamaño y hash verificados.
  const downloadFetch: typeof fetch = async () =>
    new Response(bytes, { status: 200, headers: { "Content-Length": String(bytes.length) } });
  const downloaded = await downloadBlob(hash, SERVERS[0], SERVERS, computeSha256Hex, 5000, 1024, bytes.length, downloadFetch);
  assert.deepEqual(downloaded, bytes);

  // Tamaño distinto al autenticado → rechazo.
  await assert.rejects(() =>
    downloadBlob(hash, SERVERS[0], SERVERS, computeSha256Hex, 5000, 1024, bytes.length + 1, downloadFetch),
  );

  // Hash distinto → rechazo.
  const corruptFetch: typeof fetch = async () => new Response(new Uint8Array([9, 9, 9]), { status: 200 });
  await assert.rejects(() =>
    downloadBlob(hash, SERVERS[0], SERVERS, computeSha256Hex, 5000, 1024, undefined, corruptFetch),
  );

  // Descarga con todos 404 → BlobNotFoundError.
  await assert.rejects(
    () => downloadBlob(hash, SERVERS[0], SERVERS, computeSha256Hex, 5000, 1024, undefined, goneFetch),
    (err: unknown) => err instanceof BlobNotFoundError,
  );

  // Servidor preferido remoto fuera de allowlist → se ignora, usa el local.
  const preferredCalls: string[] = [];
  const preferredFetch: typeof fetch = async (url) => {
    preferredCalls.push(String(url));
    return new Response(bytes, { status: 200 });
  };
  await downloadBlob(hash, "https://ajeno.example", SERVERS, computeSha256Hex, 5000, 1024, bytes.length, preferredFetch);
  assert.ok(preferredCalls[0].startsWith("https://nostr.download/"), "preferido ajeno descartado");

  console.log("✔ sync/blossom: 14 comprobaciones superadas.");
}

run().catch((error: unknown) => {
  console.error("✖ Fallo en sync/blossom:", error);
  process.exit(1);
});
