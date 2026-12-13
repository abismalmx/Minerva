/**
 * Emparejamiento de dispositivos y validación de endpoints.
 *
 * El código de vinculación (`minerva://sync#<base64url>`) lleva la sal, los
 * relays, los servidores Blossom y un `check` HMAC de 16 hex para verificar
 * la contraseña maestra OFFLINE antes de tocar la red. La contraseña nunca
 * viaja en el código: se teclea aparte en el dispositivo que se une.
 *
 * Los validadores wss/https son port de network-security.ts de OmniSync:
 * solo TLS, sin credenciales, sin query/fragmento en URLs base.
 */
import { fromBase64, randomBytes, toBase64 } from "../crypto.ts";

export const PAIRING_URI_PREFIX = "minerva://sync#";
export const MAX_PAIRING_INPUT_LENGTH = 8192;
export const MAX_RELAYS = 8;
export const MAX_BLOSSOM_SERVERS = 16;
/** Vida del código/QR: quien lo capture solo puede usarlo en esta ventana. */
export const PAIRING_TTL_SECONDS = 120;
/** Margen de reloj entre dispositivos al aceptar un código. */
export const PAIRING_CLOCK_SKEW_SECONDS = 30;
const MAX_URL_LENGTH = 2048;

export interface PairingPayload {
  v: 1;
  salt: string;
  relays: string[];
  blossom: string[];
  check: string;
  /** Unix seconds de caducidad; el emisor lo regenera cada TTL. */
  exp: number;
  nonce?: string;
}

export type PairingInput = Omit<PairingPayload, "exp" | "nonce"> & {
  exp?: number;
  nonce?: string;
};

function validateUrl(value: unknown, protocol: "wss:" | "https:"): string {
  if (typeof value !== "string" || value.length === 0 || value.length > MAX_URL_LENGTH) {
    throw new Error("La dirección del servidor no es válida.");
  }
  if (/[\u0000-\u001f\u007f]/.test(value)) {
    throw new Error("La dirección del servidor contiene caracteres no permitidos.");
  }
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error("La dirección del servidor no es válida.");
  }
  if (parsed.protocol !== protocol) {
    throw new Error(`El servidor debe usar ${protocol}// (TLS).`);
  }
  if (!parsed.hostname || parsed.username || parsed.password) {
    throw new Error("La dirección del servidor no es válida.");
  }
  if (parsed.hash || (protocol === "https:" && parsed.search)) {
    throw new Error("La dirección base del servidor no puede contener query ni fragmento.");
  }
  return parsed.toString();
}

export function validateSecureWebSocketUrl(value: unknown): string {
  return validateUrl(value, "wss:");
}

export function validateSecureHttpUrl(value: unknown): string {
  return validateUrl(value, "https:");
}

export function normalizeServerUrl(value: unknown): string {
  const validated = validateSecureHttpUrl(value);
  const parsed = new URL(validated);
  return `${parsed.origin}${parsed.pathname.replace(/\/+$/, "")}`;
}

export function normalizeServerList(servers: unknown): string[] {
  if (!Array.isArray(servers)) return [];
  const normalized: string[] = [];
  for (const server of servers) {
    if (typeof server !== "string") continue;
    try {
      const canonical = normalizeServerUrl(server);
      if (!normalized.includes(canonical)) normalized.push(canonical);
      if (normalized.length >= MAX_BLOSSOM_SERVERS) break;
    } catch {
      // Una URL inválida se ignora; nunca se intenta contactar.
    }
  }
  return normalized;
}

export function normalizeRelayList(relays: unknown): string[] {
  if (!Array.isArray(relays)) return [];
  const normalized: string[] = [];
  for (const relay of relays) {
    if (typeof relay !== "string") continue;
    try {
      const canonical = validateSecureWebSocketUrl(relay);
      if (!normalized.includes(canonical)) normalized.push(canonical);
      if (normalized.length >= MAX_RELAYS) break;
    } catch {
      // Relay inválido: se ignora.
    }
  }
  return normalized;
}

function base64UrlEncode(bytes: Uint8Array): string {
  return toBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlDecode(value: string): Uint8Array {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/");
  const withPadding = padded + "=".repeat((4 - (padded.length % 4)) % 4);
  return fromBase64(withPadding);
}

export function encodePairing(payload: PairingInput): string {
  const salt = fromBase64(payload.salt);
  if (salt.length !== 16) throw new Error("La sal de sincronización debe tener 16 bytes.");
  const relays = payload.relays.map(validateSecureWebSocketUrl);
  if (relays.length === 0 || relays.length > MAX_RELAYS) {
    throw new Error("La lista de relays no es válida.");
  }
  const blossom = normalizeServerList(payload.blossom);
  if (blossom.length === 0) throw new Error("La lista de servidores Blossom no es válida.");
  if (!/^[a-f0-9]{16}$/.test(payload.check)) {
    throw new Error("El check de emparejamiento no es válido.");
  }
  const exp = payload.exp ?? Math.floor(Date.now() / 1000) + PAIRING_TTL_SECONDS;
  if (!Number.isSafeInteger(exp) || exp <= 0) {
    throw new Error("La caducidad del código no es válida.");
  }
  const nonce =
    payload.nonce ??
    [...randomBytes(8)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const json = JSON.stringify({
    v: 1,
    salt: payload.salt,
    relays,
    blossom,
    check: payload.check,
    exp,
    nonce,
  });
  return PAIRING_URI_PREFIX + base64UrlEncode(new TextEncoder().encode(json));
}

/** Acepta la URI completa, el base64url suelto o el JSON suelto. */
export function decodePairing(input: string): PairingPayload {
  if (typeof input !== "string" || input.length === 0 || input.length > MAX_PAIRING_INPUT_LENGTH) {
    throw new Error("El código de vinculación no es válido.");
  }
  let body = input.trim();
  if (body.startsWith(PAIRING_URI_PREFIX)) body = body.slice(PAIRING_URI_PREFIX.length);
  let json: string;
  if (body.startsWith("{")) {
    json = body;
  } else {
    if (!/^[A-Za-z0-9_-]+$/.test(body)) {
      throw new Error("El código de vinculación no es válido.");
    }
    json = new TextDecoder("utf-8", { fatal: true }).decode(base64UrlDecode(body));
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error("El código de vinculación no es válido.");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("El código de vinculación no es válido.");
  }
  const value = parsed as Record<string, unknown>;
  if (value.v !== 1 || typeof value.salt !== "string" || typeof value.check !== "string") {
    throw new Error("Versión de código de vinculación no soportada.");
  }
  const salt = fromBase64(value.salt);
  if (salt.length !== 16) throw new Error("La sal del código no tiene 16 bytes.");
  if (!/^[a-f0-9]{16}$/.test(value.check)) {
    throw new Error("El check del código no es válido.");
  }
  // Sin caducidad no se acepta: un código filtrado no debe servir para
  // verificar contraseñas offline indefinidamente.
  if (typeof value.exp !== "number" || !Number.isSafeInteger(value.exp)) {
    throw new Error("El código de vinculación no lleva caducidad.");
  }
  if (Math.floor(Date.now() / 1000) > value.exp + PAIRING_CLOCK_SKEW_SECONDS) {
    throw new Error("El código de vinculación ha caducado; muestra uno nuevo en el otro equipo.");
  }
  if (value.nonce !== undefined && (typeof value.nonce !== "string" || !/^[a-f0-9]{8,64}$/.test(value.nonce))) {
    throw new Error("El nonce del código no es válido.");
  }
  const relays = normalizeRelayList(value.relays);
  if (relays.length === 0) throw new Error("El código no contiene relays válidos.");
  const blossom = normalizeServerList(value.blossom);
  if (blossom.length === 0) throw new Error("El código no contiene servidores Blossom válidos.");
  return {
    v: 1,
    salt: value.salt,
    relays,
    blossom,
    check: value.check,
    exp: value.exp,
    nonce: typeof value.nonce === "string" ? value.nonce : undefined,
  };
}
