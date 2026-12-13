/**
 * Minerva — módulo criptográfico (E2EE).
 *
 * Usa la Web Crypto API del WebView, disponible de forma nativa en todos los
 * sistemas de escritorio soportados. La contraseña maestra nunca sale del
 * dispositivo: de ella se deriva una clave AES-256-GCM mediante PBKDF2 con
 * SHA-256 y 100 000 iteraciones.
 */

/** Iteraciones de PBKDF2 exigidas por la especificación de Minerva. */
export const PBKDF2_ITERATIONS = 100_000;

/** Longitud de la clave derivada en bits (AES-256). */
export const KEY_LENGTH_BITS = 256;

/** Longitud de la sal en bytes. */
export const SALT_LENGTH_BYTES = 16;

/** Longitud del vector de inicialización en bytes. */
export const IV_LENGTH_BYTES = 12;

/** Longitud de la etiqueta de autenticación GCM en bits. */
const AUTH_TAG_LENGTH_BITS = 128;

/** Error de dominio para cualquier fallo criptográfico de Minerva. */
export class CryptoError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "CryptoError";
  }
}

/** Convierte un `ArrayBuffer` en una cadena base64. */
export function toBase64(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

/** Convierte una cadena base64 en un `Uint8Array`. */
export function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

/** Genera bytes aleatorios criptográficamente seguros. */
export function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  // getRandomValues rechaza peticiones de más de 65 536 bytes por llamada.
  for (let offset = 0; offset < length; offset += 65_536) {
    crypto.getRandomValues(bytes.subarray(offset, Math.min(offset + 65_536, length)));
  }
  return bytes;
}

/** Deriva la clave maestra a partir de la contraseña y una sal. */
export async function deriveKey(
  masterPassword: string,
  salt: Uint8Array,
  iterations: number = PBKDF2_ITERATIONS,
): Promise<CryptoKey> {
  if (!masterPassword) {
    throw new CryptoError("La contraseña maestra no puede estar vacía.");
  }

  const material = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(masterPassword),
    "PBKDF2",
    false,
    ["deriveKey"],
  );

  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: salt as unknown as BufferSource,
      iterations,
    },
    material,
    { name: "AES-GCM", length: KEY_LENGTH_BITS },
    false,
    ["encrypt", "decrypt"],
  );
}

/** Cifra un texto con AES-256-GCM usando una clave derivada. */
export async function encryptText(
  plaintext: string,
  key: CryptoKey,
  iv: Uint8Array = randomBytes(IV_LENGTH_BYTES),
): Promise<{ ciphertext: string; iv: string }> {
  const encoded = new TextEncoder().encode(plaintext);
  // Sin `additionalData`: Chrome rechaza el miembro presente con valor
  // undefined («Not a BufferSource»); Node y Firefox lo toleraban.
  const buffer = await crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv: iv as unknown as BufferSource,
      tagLength: AUTH_TAG_LENGTH_BITS,
    },
    key,
    encoded as unknown as BufferSource,
  );

  return { ciphertext: toBase64(buffer), iv: toBase64(iv) };
}

/** Descifra un texto previamente cifrado con AES-256-GCM. */
export async function decryptText(
  ciphertext: string,
  iv: string,
  key: CryptoKey,
): Promise<string> {
  const buffer = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: fromBase64(iv) as unknown as BufferSource,
      tagLength: AUTH_TAG_LENGTH_BITS,
    },
    key,
    fromBase64(ciphertext) as unknown as BufferSource,
  );

  return new TextDecoder().decode(buffer);
}

/** Cifra un archivo binario completo (por ejemplo, un `.epub`). */
export async function encryptBytes(
  data: Uint8Array,
  key: CryptoKey,
  iv: Uint8Array = randomBytes(IV_LENGTH_BYTES),
): Promise<{ ciphertext: Uint8Array; iv: string }> {
  const buffer = await crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv: iv as unknown as BufferSource,
      tagLength: AUTH_TAG_LENGTH_BITS,
    },
    key,
    data as unknown as BufferSource,
  );

  return { ciphertext: new Uint8Array(buffer), iv: toBase64(iv) };
}

/** Descifra un archivo binario previamente cifrado. */
export async function decryptBytes(
  data: Uint8Array,
  iv: string,
  key: CryptoKey,
): Promise<Uint8Array> {
  const buffer = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: fromBase64(iv) as unknown as BufferSource,
      tagLength: AUTH_TAG_LENGTH_BITS,
    },
    key,
    data as unknown as BufferSource,
  );

  return new Uint8Array(buffer);
}

/** Genera una sal aleatoria para la derivación de la clave maestra. */
export function generateSalt(): Uint8Array {
  return randomBytes(SALT_LENGTH_BYTES);
}
