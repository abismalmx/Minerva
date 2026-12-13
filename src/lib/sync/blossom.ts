/**
 * Cliente Blossom (BUD-01) para blobs binarios pesados: EPUB, portadas y
 * avatares cifrados en el cliente con AES-256-GCM (12 B IV || ciphertext).
 *
 * Port de blossom-client.ts de OmniSync con una corrección de contrato
 * verificada en vivo (2026-11-18): los servidores públicos actuales exigen
 * evento de autorización **kind 24242** con tags `t=upload`, `x=sha256` y
 * `expiration` — no el kind 27235 (NIP-98) que usaba OmniSync.
 *
 * Seguridad: hash recalculado localmente antes de subir, redirecciones
 * bloqueadas (nunca seguir un redirect con la petición firmada), timeouts,
 * descriptor BUD-01 validado contra los bytes enviados, descarga verificada
 * en tamaño Y SHA-256 antes de descifrar, servidor preferido remoto solo si
 * está en la allowlist local. Si todos los servidores responden 404 el blob
 * expiró → BlobNotFoundError (el motor pide re-subida a los pares).
 */
import { finalizeEvent } from "nostr-tools";

import { normalizeServerList, normalizeServerUrl } from "./pairing.ts";

export const BLOSSOM_AUTH_KIND = 24242;
export const BLOSSOM_AUTH_EXPIRATION_SECONDS = 5 * 60;
export const MAX_BLOSSOM_FILE_SIZE_BYTES = 25 * 1024 * 1024;
export const BLOSSOM_ENCRYPTION_OVERHEAD_BYTES = 28;
export const MAX_BLOSSOM_ENCRYPTED_SIZE_BYTES =
  MAX_BLOSSOM_FILE_SIZE_BYTES + BLOSSOM_ENCRYPTION_OVERHEAD_BYTES;
const MAX_BLOSSOM_DESCRIPTOR_BYTES = 16 * 1024;
const SHA256_HEX = /^[a-f0-9]{64}$/;

export interface BlossomUploadResult {
  sha256: string;
  serverUrl: string;
  size: number;
}

/** Todos los servidores candidatos respondieron 404: el blob ya no existe. */
export class BlobNotFoundError extends Error {
  public readonly statuses: Record<string, number>;
  constructor(statuses: Record<string, number>) {
    super("El blob no está disponible en ningún servidor Blossom.");
    this.name = "BlobNotFoundError";
    this.statuses = statuses;
  }
}

function safeErrorText(value: unknown): string {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .trim()
    .slice(0, 160);
}

export async function computeSha256Hex(data: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", data as unknown as BufferSource);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Cabecera `Authorization: Nostr <base64>` con evento kind 24242 (BUD-01). */
export function createBlossomAuthHeader(
  sha256Hex: string,
  secretKey: Uint8Array,
  nowSec: number = Math.floor(Date.now() / 1000),
): string {
  if (!SHA256_HEX.test(sha256Hex)) {
    throw new Error("El hash SHA-256 del blob no es válido.");
  }
  if (!(secretKey instanceof Uint8Array) || secretKey.byteLength !== 32) {
    throw new Error("La clave secreta Nostr no es válida.");
  }
  const event = finalizeEvent(
    {
      kind: BLOSSOM_AUTH_KIND,
      created_at: nowSec,
      tags: [
        ["t", "upload"],
        ["x", sha256Hex],
        ["expiration", String(nowSec + BLOSSOM_AUTH_EXPIRATION_SECONDS)],
      ],
      content: "",
    },
    secretKey,
  );
  const bytes = new TextEncoder().encode(JSON.stringify(event));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `Nostr ${btoa(binary)}`;
}

async function readUploadDescriptor(
  response: Response,
  expectedHash: string,
  expectedSize: number,
): Promise<"valid" | "absent" | "invalid"> {
  if (!response.body) return "absent";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    totalBytes += value.byteLength;
    if (totalBytes > MAX_BLOSSOM_DESCRIPTOR_BYTES) {
      try {
        await reader.cancel();
      } catch {
        // El cuerpo ya se descartó por superar el tope.
      }
      return "invalid";
    }
    chunks.push(value);
  }
  if (totalBytes === 0) return "absent";
  const body = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  let descriptor: unknown;
  try {
    descriptor = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body));
  } catch {
    return "invalid";
  }
  if (!descriptor || typeof descriptor !== "object" || Array.isArray(descriptor)) {
    return "invalid";
  }
  const value = descriptor as Record<string, unknown>;
  if (
    typeof value.sha256 !== "string" ||
    value.sha256.toLowerCase() !== expectedHash ||
    typeof value.size !== "number" ||
    !Number.isSafeInteger(value.size) ||
    value.size !== expectedSize ||
    typeof value.url !== "string"
  ) {
    return "invalid";
  }
  try {
    const descriptorUrl = new URL(value.url);
    if (
      descriptorUrl.protocol !== "https:" ||
      !descriptorUrl.hostname ||
      descriptorUrl.username ||
      descriptorUrl.password
    ) {
      return "invalid";
    }
  } catch {
    return "invalid";
  }
  return "valid";
}

export async function uploadBlob(
  encryptedBytes: Uint8Array,
  sha256Hex: string,
  servers: string[],
  secretKey: Uint8Array,
  timeoutMs: number = 45000,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<BlossomUploadResult> {
  if (!(encryptedBytes instanceof Uint8Array) || encryptedBytes.byteLength === 0) {
    throw new Error("El blob cifrado está vacío o tiene un formato inválido.");
  }
  if (encryptedBytes.byteLength > MAX_BLOSSOM_ENCRYPTED_SIZE_BYTES) {
    throw new Error("El blob cifrado supera el límite máximo de Blossom.");
  }
  if (!SHA256_HEX.test(sha256Hex)) {
    throw new Error("El hash SHA-256 del blob no es válido.");
  }
  const computedHash = await computeSha256Hex(encryptedBytes);
  if (computedHash !== sha256Hex) {
    throw new Error("El hash SHA-256 del blob no coincide con su contenido.");
  }
  const normalizedServers = normalizeServerList(servers);
  if (normalizedServers.length === 0) {
    throw new Error("No hay servidores Blossom configurados para la subida.");
  }
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > 5 * 60 * 1000) {
    throw new Error("El timeout de subida Blossom no es válido.");
  }

  const errors: string[] = [];
  const statuses: Record<string, number> = {};
  for (const serverUrl of normalizedServers) {
    const uploadUrl = `${serverUrl}/upload`;
    try {
      const authHeader = createBlossomAuthHeader(sha256Hex, secretKey);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetchImpl(uploadUrl, {
          method: "PUT",
          headers: {
            Authorization: authHeader,
            "Content-Type": "application/octet-stream",
            "X-SHA-256": sha256Hex,
          },
          body: encryptedBytes as unknown as BodyInit,
          signal: controller.signal,
          redirect: "error",
        });
        statuses[serverUrl] = response.status;
        if (response.status === 200 || response.status === 201 || response.status === 409) {
          const descriptor = await readUploadDescriptor(response, computedHash, encryptedBytes.byteLength);
          if (descriptor === "valid" || (response.status === 409 && descriptor === "absent")) {
            return { sha256: computedHash, serverUrl, size: encryptedBytes.byteLength };
          }
          errors.push(`${serverUrl}: descriptor Blossom ausente o inválido`);
          continue;
        }
        errors.push(`${serverUrl}: HTTP ${response.status}`);
      } finally {
        clearTimeout(timer);
      }
    } catch (err: unknown) {
      errors.push(`${serverUrl}: ${safeErrorText(err instanceof Error ? err.message : err)}`);
    }
  }

  const tried = Object.keys(statuses);
  if (tried.length > 0 && tried.every((server) => statuses[server] === 404)) {
    throw new BlobNotFoundError(statuses);
  }
  throw new Error(`Falló la subida Blossom: ${errors.join("; ")}`);
}

async function readBodyWithLimit(
  body: ReadableStream<Uint8Array>,
  maxBytes: number,
): Promise<Uint8Array | null> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    totalBytes += value.byteLength;
    if (totalBytes > maxBytes) {
      try {
        await reader.cancel();
      } catch {
        // Cuerpo descartado por superar el tope.
      }
      return null;
    }
    chunks.push(value);
  }
  if (totalBytes === 0) return null;
  const result = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

export async function downloadBlob(
  sha256Hex: string,
  preferredServer: string,
  fallbackServers: string[],
  hashFn: (bytes: Uint8Array) => Promise<string> = computeSha256Hex,
  timeoutMs: number = 30000,
  maxBytes: number = MAX_BLOSSOM_ENCRYPTED_SIZE_BYTES,
  expectedSize?: number,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<Uint8Array> {
  if (!SHA256_HEX.test(sha256Hex)) {
    throw new Error("El hash SHA-256 del blob no es válido.");
  }
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0 || maxBytes > MAX_BLOSSOM_ENCRYPTED_SIZE_BYTES) {
    throw new Error("El límite de descarga Blossom no es válido.");
  }
  if (
    expectedSize !== undefined &&
    (!Number.isSafeInteger(expectedSize) || expectedSize <= 0 || expectedSize > maxBytes)
  ) {
    throw new Error("El tamaño declarado del blob no es válido.");
  }
  const normalizedFallbacks = normalizeServerList(fallbackServers);
  if (normalizedFallbacks.length === 0) {
    throw new Error("No hay servidores Blossom configurados para la descarga.");
  }
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > 5 * 60 * 1000) {
    throw new Error("El timeout de descarga Blossom no es válido.");
  }

  let normalizedPreferred = "";
  try {
    normalizedPreferred = normalizeServerUrl(preferredServer);
  } catch {
    // Un puntero remoto inválido no se usa; se prueban los servidores locales.
  }
  if (!normalizedPreferred || !normalizedFallbacks.includes(normalizedPreferred)) {
    normalizedPreferred = normalizedFallbacks[0];
  }
  const candidates = [
    normalizedPreferred,
    ...normalizedFallbacks.filter((server) => server !== normalizedPreferred),
  ];

  const errors: string[] = [];
  const statuses: Record<string, number> = {};
  for (const serverUrl of candidates) {
    const downloadUrl = `${serverUrl}/${sha256Hex}`;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetchImpl(downloadUrl, {
          method: "GET",
          signal: controller.signal,
          redirect: "error",
        });
        statuses[serverUrl] = response.status;
        if (!response.ok) {
          errors.push(`${serverUrl}: HTTP ${response.status}`);
          continue;
        }
        const contentLength = response.headers.get("content-length");
        if (contentLength !== null) {
          const declaredSize = Number(contentLength);
          if (!Number.isSafeInteger(declaredSize) || declaredSize < 0) {
            errors.push(`${serverUrl}: Content-Length inválido`);
            continue;
          }
          if (declaredSize > maxBytes) {
            errors.push(`${serverUrl}: respuesta de ${declaredSize} bytes supera el límite`);
            continue;
          }
          if (expectedSize !== undefined && declaredSize !== expectedSize) {
            errors.push(`${serverUrl}: tamaño HTTP distinto al tamaño autenticado`);
            continue;
          }
        }
        if (!response.body) {
          errors.push(`${serverUrl}: respuesta sin cuerpo legible`);
          continue;
        }
        const downloaded = await readBodyWithLimit(response.body, maxBytes);
        if (!downloaded) {
          errors.push(`${serverUrl}: respuesta vacía o superior al límite`);
          continue;
        }
        if (expectedSize !== undefined && downloaded.byteLength !== expectedSize) {
          errors.push(`${serverUrl}: tamaño descargado distinto al tamaño autenticado`);
          continue;
        }
        const actualHash = await hashFn(downloaded);
        if (actualHash.toLowerCase() !== sha256Hex.toLowerCase()) {
          errors.push(`${serverUrl}: hash SHA-256 no coincide`);
          continue;
        }
        return downloaded;
      } finally {
        clearTimeout(timer);
      }
    } catch (err: unknown) {
      errors.push(`${serverUrl}: ${safeErrorText(err instanceof Error ? err.message : err)}`);
    }
  }

  const tried = Object.keys(statuses);
  if (tried.length > 0 && tried.every((server) => statuses[server] === 404)) {
    throw new BlobNotFoundError(statuses);
  }
  throw new Error(`No se pudo descargar el blob '${sha256Hex}': ${errors.join("; ")}`);
}

export { normalizeServerList, normalizeServerUrl };
