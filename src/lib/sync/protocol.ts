/**
 * Protocolo del buzón de sincronización: tipos de payload y cadena completa
 * de validación de eventos recibidos (port adaptado de nostr-mailbox.ts de
 * OmniSync). Ningún campo remoto se usa sin comprobar: formato, identidad,
 * antigüedad, firma Schnorr, vinculación del d-tag al payload descifrado y
 * reserva anti-replay como último paso. Cualquier fallo → null (silencioso).
 */
import { verifyEvent, type Event } from "nostr-tools";

import { dTagFor, MAX_EVENT_CONTENT_BYTES, openEnvelope } from "./keys.ts";
import { parseTs } from "./merge.ts";
import { normalizeServerUrl } from "./pairing.ts";
import type { ReplayGuard } from "./replay.ts";

export const MAILBOX_KIND = 30078;
export const MAILBOX_EXPIRATION_SECONDS = 7 * 24 * 60 * 60;
export const MAX_EVENT_AGE_SECONDS = 8 * 24 * 60 * 60;
export const MAX_FUTURE_SKEW_SECONDS = 60;
export const MAX_SENT_AT_SKEW_SECONDS = 120;
export const MAX_UPDATED_AT_SKEW_MS = 5 * 60 * 1000;
export const MAX_EVENTS_PER_FETCH = 500;
export const MAX_EVENT_TAGS = 16;
export const MAX_TAG_PARAMETERS = 8;
export const MAX_TAG_VALUE_LENGTH = 1024;
export const MAX_BLOB_BYTES = 25 * 1024 * 1024;
export const BLOB_OVERHEAD_BYTES = 28;

export const SYNC_KINDS = [
  "book",
  "progress",
  "highlight",
  "note",
  "entity",
  "shelf",
  "assignment",
  "device-heartbeat",
  "device-disconnect",
  "sync-request",
] as const;

export type SyncKind = (typeof SYNC_KINDS)[number];

const CONTROL_KINDS: ReadonlySet<string> = new Set(["device-heartbeat", "device-disconnect", "sync-request"]);
const RECORD_ID = /^[A-Za-z0-9-]{1,64}$/;
const DEVICE_ID = /^dev-[a-f0-9]{32}$/;
const SHA256_HEX = /^[a-f0-9]{64}$/;
const HEX64 = /^[a-f0-9]{64}$/;
const HEX128 = /^[a-f0-9]{128}$/;

export interface BlobPointer {
  sha256: string;
  size: number;
  server: string;
}

export interface RecordPayload {
  kind: SyncKind;
  id: string;
  bookId?: string;
  record: Record<string, unknown> | null;
  deleted?: boolean;
  deletedAt?: string;
  updatedAt: string;
  deviceId: string;
  sentAt: number;
  epubBlob?: BlobPointer;
  coverBlob?: BlobPointer;
  avatarBlob?: BlobPointer;
  fileHash?: string;
  targetDeviceId?: string;
  requesterDeviceId?: string;
  blobHashes?: string[];
  changeCounter?: number;
  name?: string;
  lastSeen?: number;
}

export interface ValidatedEvent {
  payload: RecordPayload;
  eventId: string;
  eventCreatedAt: number;
}

export interface ValidationContext {
  roomId: string;
  vaultKey: CryptoKey;
  hmacKey: CryptoKey;
  blossomServers: string[];
  replay: ReplayGuard;
  now?: number;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validateBlobPointer(
  value: unknown,
  allowlist: string[],
): BlobPointer | null {
  if (!isPlainObject(value)) return null;
  if (typeof value.sha256 !== "string" || !SHA256_HEX.test(value.sha256)) return null;
  if (
    typeof value.size !== "number" ||
    !Number.isSafeInteger(value.size) ||
    value.size <= BLOB_OVERHEAD_BYTES ||
    value.size > MAX_BLOB_BYTES + BLOB_OVERHEAD_BYTES
  ) {
    return null;
  }
  if (typeof value.server !== "string") return null;
  let canonical: string;
  try {
    canonical = normalizeServerUrl(value.server);
  } catch {
    return null;
  }
  // El servidor preferido del evento remoto solo se acepta si está en la
  // allowlist local: un payload no puede dirigirnos a un destino arbitrario.
  if (!allowlist.includes(canonical)) return null;
  return { sha256: value.sha256, size: value.size, server: canonical };
}

export async function validateIncoming(
  value: unknown,
  ctx: ValidationContext,
): Promise<ValidatedEvent | null> {
  try {
    if (!isPlainObject(value)) return null;
    if (value.kind !== MAILBOX_KIND) return null;
    if (typeof value.id !== "string" || !HEX64.test(value.id)) return null;
    if (typeof value.pubkey !== "string" || !HEX64.test(value.pubkey)) return null;
    if (typeof value.sig !== "string" || !HEX128.test(value.sig)) return null;
    if (typeof value.created_at !== "number" || !Number.isSafeInteger(value.created_at)) {
      return null;
    }
    if (typeof value.content !== "string") return null;
    if (
      value.content.length > MAX_EVENT_CONTENT_BYTES ||
      new TextEncoder().encode(value.content).byteLength > MAX_EVENT_CONTENT_BYTES
    ) {
      return null;
    }

    const now = ctx.now ?? Date.now();
    const nowSec = Math.floor(now / 1000);
    if (
      value.created_at < nowSec - MAX_EVENT_AGE_SECONDS ||
      value.created_at > nowSec + MAX_FUTURE_SKEW_SECONDS
    ) {
      return null;
    }

    if (!Array.isArray(value.tags) || value.tags.length > MAX_EVENT_TAGS) return null;
    let dTag: string | null = null;
    let tCount = 0;
    let expiration: number | null = null;
    for (const tag of value.tags) {
      if (!Array.isArray(tag) || tag.length === 0 || tag.length > MAX_TAG_PARAMETERS) return null;
      for (const param of tag) {
        if (typeof param !== "string" || param.length > MAX_TAG_VALUE_LENGTH) return null;
      }
      if (tag[0] === "d") {
        if (dTag !== null || !HEX64.test(tag[1] ?? "")) return null;
        dTag = tag[1];
      } else if (tag[0] === "t") {
        tCount += 1;
        if (tag[1] !== ctx.roomId) return null;
      } else if (tag[0] === "expiration") {
        if (expiration !== null) return null;
        const parsed = Number(tag[1]);
        if (!Number.isSafeInteger(parsed)) return null;
        expiration = parsed;
      }
    }
    if (dTag === null || tCount !== 1 || expiration === null) return null;
    if (expiration <= nowSec || expiration > nowSec + MAILBOX_EXPIRATION_SECONDS + MAX_FUTURE_SKEW_SECONDS) {
      return null;
    }

    // verifyEvent de nostr-tools cachea el resultado en un symbol del objeto;
    // un clon estructural garantiza que la firma se comprueba de verdad (los
    // eventos del relay llegan de JSON.parse, pero nunca se confía en eso).
    const canonical = JSON.parse(JSON.stringify(value)) as Event;
    if (!verifyEvent(canonical)) return null;

    const envelope: unknown = JSON.parse(value.content);
    const opened = await openEnvelope(envelope, ctx.vaultKey);
    if (!isPlainObject(opened)) return null;
    const payload = opened as unknown as RecordPayload;

    if (typeof payload.kind !== "string" || !(SYNC_KINDS as readonly string[]).includes(payload.kind)) {
      return null;
    }
    if (typeof payload.id !== "string" || !RECORD_ID.test(payload.id)) return null;
    if (typeof payload.deviceId !== "string" || !DEVICE_ID.test(payload.deviceId)) return null;
    if (typeof payload.updatedAt !== "string") return null;
    const updatedAt = parseTs(payload.updatedAt);
    if (updatedAt === null || updatedAt > now + MAX_UPDATED_AT_SKEW_MS) return null;
    if (typeof payload.sentAt !== "number" || !Number.isSafeInteger(payload.sentAt)) return null;
    if (Math.abs(payload.sentAt - value.created_at) > MAX_SENT_AT_SKEW_SECONDS) return null;

    const isControl = CONTROL_KINDS.has(payload.kind);
    if (payload.deleted === true) {
      if (payload.record !== null) return null;
      const deletedAtMs = typeof payload.deletedAt === "string" ? parseTs(payload.deletedAt) : null;
      // deletedAt lleva la misma cota de reloj que updatedAt: un tombstone con
      // fecha lejana ganaría a cualquier edición local futura para siempre.
      if (deletedAtMs === null || deletedAtMs > now + MAX_UPDATED_AT_SKEW_MS) return null;
    } else if (!isControl && !isPlainObject(payload.record)) {
      return null;
    }
    if (payload.bookId !== undefined && (typeof payload.bookId !== "string" || !RECORD_ID.test(payload.bookId))) {
      return null;
    }
    if (payload.fileHash !== undefined && (typeof payload.fileHash !== "string" || !SHA256_HEX.test(payload.fileHash))) {
      return null;
    }

    const allowlist = ctx.blossomServers;
    for (const field of ["epubBlob", "coverBlob", "avatarBlob"] as const) {
      if (payload[field] !== undefined) {
        const pointer = validateBlobPointer(payload[field], allowlist);
        if (!pointer) return null;
        payload[field] = pointer;
      }
    }

    if (payload.kind === "device-heartbeat") {
      if (
        typeof payload.changeCounter !== "number" ||
        !Number.isSafeInteger(payload.changeCounter) ||
        payload.changeCounter < 0
      ) {
        return null;
      }
      if (
        payload.name !== undefined &&
        (typeof payload.name !== "string" || payload.name.length > 100 || /[\u0000-\u001f\u007f]/.test(payload.name))
      ) {
        return null;
      }
      if (
        payload.lastSeen !== undefined &&
        (typeof payload.lastSeen !== "number" ||
          !Number.isSafeInteger(payload.lastSeen) ||
          payload.lastSeen < 0 ||
          payload.lastSeen > nowSec + MAX_FUTURE_SKEW_SECONDS)
      ) {
        return null;
      }
    }
    if (payload.kind === "device-disconnect") {
      if (
        typeof payload.targetDeviceId !== "string" ||
        !DEVICE_ID.test(payload.targetDeviceId) ||
        payload.id !== payload.targetDeviceId ||
        payload.deviceId === payload.targetDeviceId ||
        payload.record !== null ||
        payload.deleted === true
      ) return null;
    }
    if (payload.kind === "sync-request") {
      if (typeof payload.targetDeviceId !== "string" || !DEVICE_ID.test(payload.targetDeviceId)) {
        return null;
      }
      if (payload.blobHashes !== undefined) {
        if (!Array.isArray(payload.blobHashes) || payload.blobHashes.length > 32) return null;
        for (const hash of payload.blobHashes) {
          if (typeof hash !== "string" || !SHA256_HEX.test(hash)) return null;
        }
      }
    }

    // Vinculación criptográfica: el slot ciego debe corresponder al payload
    // descifrado; un evento re-firmado en otro slot no pasa.
    const expectedDTag = await dTagFor(ctx.hmacKey, payload.kind, payload.id);
    if (expectedDTag !== dTag) return null;

    // La reserva anti-replay es el ÚLTIMO paso: si algo falló antes, el
    // evento no queda consumido y puede reintentarse.
    if (!ctx.replay.accept(value.id, now)) return null;

    return { payload, eventId: value.id, eventCreatedAt: value.created_at };
  } catch {
    return null;
  }
}
