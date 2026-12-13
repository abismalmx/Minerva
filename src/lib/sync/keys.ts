/**
 * Jerarquía de claves y direccionamiento ciego de la sincronización.
 *
 * Una única contraseña maestra + sal compartida derivan, por PBKDF2-SHA256
 * con 100 000 iteraciones y contextos independientes (patrón OmniSync):
 *  - clave AES-256-GCM para registros (`Minerva-Vault-v1`),
 *  - clave AES-256-GCM para blobs binarios (`Minerva-Blob-v1`),
 *  - clave HMAC-SHA256 para room y d-tags ciegos (`Minerva-HMAC-v1`).
 *
 * La contraseña nunca se persiste; las CryptoKey no extractables sí (IDB).
 * Los relays solo ven hashes HMAC de 64 caracteres, indistinguibles de
 * tráfico aleatorio: ni remitente, ni destinatario, ni contenido.
 */
import {
  CryptoError,
  decryptText,
  deriveKey,
  encryptText,
  fromBase64,
  PBKDF2_ITERATIONS,
  randomBytes,
  toBase64,
} from "../crypto.ts";

export const SYNC_CONTEXTS = {
  vault: "Minerva-Vault-v1",
  blob: "Minerva-Blob-v1",
  hmac: "Minerva-HMAC-v1",
} as const;

/** Tope de plaintext de un registro: el base64 resultante cabe en el evento. */
export const MAX_RECORD_PLAINTEXT_BYTES = 180 * 1024;
export const MAX_EVENT_CONTENT_BYTES = 256 * 1024;

/**
 * Buckets de tamaño del plaintext antes de cifrar: un observador de red ve
 * el tamaño del ciphertext, así que todos los registros de un mismo bucket
 * resultan indistinguibles por tamaño. El relleno son espacios finales que
 * `JSON.parse` ignora: los dispositivos antiguos abren eventos nuevos y los
 * nuevos abren eventos antiguos sin padding (compatible, sin re-emparejar).
 */
export const RECORD_SIZE_BUCKETS = [
  512,
  2048,
  8192,
  32768,
  131072,
  MAX_RECORD_PLAINTEXT_BYTES,
] as const;

export function paddedRecordSize(byteLength: number): number {
  for (const bucket of RECORD_SIZE_BUCKETS) {
    if (byteLength <= bucket) return bucket;
  }
  return MAX_RECORD_PLAINTEXT_BYTES;
}

const HMAC_DOMAIN_PREFIX = "Minerva-HMAC-v1";

export interface Envelope {
  v: 1;
  iv: string;
  ct: string;
}

function contextSalt(context: string, salt: Uint8Array): Uint8Array {
  const prefix = new TextEncoder().encode(context);
  const combined = new Uint8Array(prefix.length + salt.length);
  combined.set(prefix, 0);
  combined.set(salt, prefix.length);
  return combined;
}

export function deriveVaultKey(password: string, salt: Uint8Array): Promise<CryptoKey> {
  return deriveKey(password, contextSalt(SYNC_CONTEXTS.vault, salt));
}

export function deriveBlobKey(password: string, salt: Uint8Array): Promise<CryptoKey> {
  return deriveKey(password, contextSalt(SYNC_CONTEXTS.blob, salt));
}

export async function deriveHmacKey(password: string, salt: Uint8Array): Promise<CryptoKey> {
  if (!password) {
    throw new CryptoError("La contraseña maestra no puede estar vacía.");
  }
  const material = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: contextSalt(SYNC_CONTEXTS.hmac, salt) as unknown as BufferSource,
      iterations: PBKDF2_ITERATIONS,
    },
    material,
    256,
  );
  return crypto.subtle.importKey(
    "raw",
    bits,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
}

function toHex(bytes: Uint8Array): string {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** HMAC-SHA256 hex con dominio separado, patrón OmniSync-HMAC-v1. */
export async function hmacHex(key: CryptoKey, domain: string, data: string): Promise<string> {
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(`${HMAC_DOMAIN_PREFIX}\0${domain}\0${data}`) as unknown as BufferSource,
  );
  return toHex(new Uint8Array(signature));
}

/** Identificador pseudónimo de la sala (tag `t` del buzón). */
export function deriveRoomId(hmacKey: CryptoKey): Promise<string> {
  return hmacHex(hmacKey, "room", "mailbox");
}

/** Slot ciego de un registro (tag `d` reemplazable del buzón). */
export function dTagFor(hmacKey: CryptoKey, kind: string, id: string): Promise<string> {
  return hmacHex(hmacKey, "dtag", `${kind}:${id}`);
}

/** Verificación offline de contraseña en el emparejamiento (16 hex). */
export async function pairingCheck(hmacKey: CryptoKey): Promise<string> {
  return (await hmacHex(hmacKey, "verify", "pairing-check")).slice(0, 16);
}

export function generateDeviceId(): string {
  return `dev-${toHex(randomBytes(16))}`;
}

/** Sella un objeto como envelope AEAD {v:1, iv, ct} con padding de tamaño. */
export async function sealEnvelope(value: unknown, vaultKey: CryptoKey): Promise<Envelope> {
  const json = JSON.stringify(value);
  if (typeof json !== "string") {
    throw new CryptoError("El registro no es serializable.");
  }
  const rawBytes = new TextEncoder().encode(json).byteLength;
  if (rawBytes > MAX_RECORD_PLAINTEXT_BYTES) {
    throw new CryptoError("El registro supera el límite del buzón.");
  }
  const plaintext = json + " ".repeat(paddedRecordSize(rawBytes) - rawBytes);
  const { ciphertext, iv } = await encryptText(plaintext, vaultKey);
  return { v: 1, iv, ct: ciphertext };
}

/** Abre un envelope AEAD con validación estricta de forma y tamaños. */
export async function openEnvelope(value: unknown, vaultKey: CryptoKey): Promise<unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new CryptoError("Envelope criptográfico inválido.");
  }
  const env = value as Record<string, unknown>;
  if (env.v !== 1 || typeof env.iv !== "string" || typeof env.ct !== "string") {
    throw new CryptoError("Versión de envelope no soportada.");
  }
  const iv = fromBase64(env.iv);
  if (iv.length !== 12) {
    throw new CryptoError("El IV AES-GCM no tiene 12 bytes.");
  }
  const ciphertext = fromBase64(env.ct);
  if (ciphertext.length < 16 || ciphertext.length > MAX_RECORD_PLAINTEXT_BYTES + 16) {
    throw new CryptoError("Ciphertext fuera de los límites permitidos.");
  }
  const plaintext = await decryptText(env.ct, env.iv, vaultKey);
  try {
    return JSON.parse(plaintext) as unknown;
  } catch {
    throw new CryptoError("El plaintext descifrado no es JSON válido.");
  }
}

export { toBase64, fromBase64 };
