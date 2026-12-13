/**
 * Cadena de validación de eventos del buzón: cada eslabón se prueba con
 * eventos firmados reales (nostr-tools) y con manipulaciones dirigidas.
 * npm run test:sync-protocol
 */
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { finalizeEvent, generateSecretKey } from "nostr-tools";

import { randomBytes } from "../crypto.ts";
import { dTagFor, deriveHmacKey, deriveRoomId, deriveVaultKey, sealEnvelope } from "./keys.ts";
import { MAILBOX_EXPIRATION_SECONDS, validateIncoming, type RecordPayload, type ValidationContext } from "./protocol.ts";
import { ReplayGuard } from "./replay.ts";

Object.defineProperty(globalThis, "crypto", { value: webcrypto, configurable: true });

const PASSWORD = "contraseña-de-prueba";
const SALT = randomBytes(16);
const SERVERS = ["https://nostr.download"];

interface MakeOpts {
  payload?: Partial<RecordPayload>;
  createdAt?: number;
  dTag?: string;
  tTag?: string;
  expiration?: number;
  content?: string;
  extraTag?: string[];
  tamperSig?: boolean;
}

async function run() {
  const vaultKey = await deriveVaultKey(PASSWORD, SALT);
  const hmacKey = await deriveHmacKey(PASSWORD, SALT);
  const roomId = await deriveRoomId(hmacKey);
  const deviceId = `dev-${[...randomBytes(16)].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
  const replay = new ReplayGuard(8 * 24 * 3600 * 1000, 5000);
  const ctx: ValidationContext = { roomId, vaultKey, hmacKey, blossomServers: SERVERS, replay };

  async function makeEvent(opts: MakeOpts = {}) {
    const nowSec = Math.floor(Date.now() / 1000);
    const payload: RecordPayload = {
      kind: "note",
      id: "nota-1",
      bookId: "libro-1",
      record: { content: "hola" },
      updatedAt: new Date().toISOString(),
      deviceId,
      sentAt: opts.createdAt ?? nowSec,
      ...opts.payload,
    };
    const envelope = await sealEnvelope(payload, vaultKey);
    const dTag = opts.dTag ?? (await dTagFor(hmacKey, payload.kind, payload.id));
    const tags: string[][] = [
      ["d", dTag],
      ["t", opts.tTag ?? roomId],
      ["expiration", String(opts.expiration ?? nowSec + MAILBOX_EXPIRATION_SECONDS)],
    ];
    if (opts.extraTag) tags.push(opts.extraTag);
    const event = finalizeEvent(
      {
        kind: 30078,
        created_at: opts.createdAt ?? nowSec,
        tags,
        content: opts.content ?? JSON.stringify(envelope),
      },
      generateSecretKey(),
    );
    if (opts.tamperSig) {
      // Clon JSON como llegaría del relay: sin el symbol de verificación
      // cacheada que finalizeEvent deja en el objeto original.
      return JSON.parse(JSON.stringify({ ...event, sig: "f".repeat(128) }));
    }
    return JSON.parse(JSON.stringify(event));
  }

  // Camino feliz.
  const good = await makeEvent();
  const validated = await validateIncoming(good, ctx);
  assert.ok(validated, "evento válido aceptado");
  assert.equal(validated.payload.id, "nota-1");
  assert.equal(validated.eventId, good.id);

  // Replay: el mismo evento no se acepta dos veces; liberado, se reintenta.
  assert.equal(await validateIncoming(good, ctx), null, "replay rechazado");
  replay.release(good.id);
  assert.ok(await validateIncoming(good, ctx), "tras release se reacepta");

  // Firma inválida.
  assert.equal(await validateIncoming(await makeEvent({ tamperSig: true }), ctx), null);

  // Ventana temporal del evento.
  const nowSec = Math.floor(Date.now() / 1000);
  assert.equal(
    await validateIncoming(await makeEvent({ createdAt: nowSec - 9 * 24 * 3600 }), ctx),
    null,
    "evento de más de 8 días",
  );
  assert.equal(
    await validateIncoming(await makeEvent({ createdAt: nowSec + 120 }), ctx),
    null,
    "evento demasiado futuro",
  );

  // Tags: t duplicado, t ajeno, expiration ausente o caducada, d duplicado.
  assert.equal(await validateIncoming(await makeEvent({ extraTag: ["t", roomId] }), ctx), null);
  assert.equal(await validateIncoming(await makeEvent({ tTag: "sala-ajena" }), ctx), null);
  assert.equal(
    await validateIncoming(await makeEvent({ expiration: nowSec - 10 }), ctx),
    null,
    "expiration caducada",
  );
  assert.equal(
    await validateIncoming(await makeEvent({ extraTag: ["d", "a".repeat(64)] }), ctx),
    null,
    "d duplicado",
  );

  // Contenido sobredimensionado.
  assert.equal(
    await validateIncoming(await makeEvent({ content: "x".repeat(256 * 1024 + 1) }), ctx),
    null,
  );

  // Vinculación del d-tag al payload descifrado.
  assert.equal(
    await validateIncoming(await makeEvent({ dTag: await dTagFor(hmacKey, "note", "otra-id") }), ctx),
    null,
    "d-tag de otro slot",
  );

  // sentAt desincronizado de created_at (anti re-firmado).
  assert.equal(
    await validateIncoming(await makeEvent({ payload: { sentAt: nowSec + 300 } }), ctx),
    null,
  );

  // updatedAt demasiado futuro.
  assert.equal(
    await validateIncoming(
      await makeEvent({ payload: { updatedAt: new Date(Date.now() + 10 * 60 * 1000).toISOString() } }),
      ctx,
    ),
    null,
  );

  // Clave equivocada: no descifra.
  const wrongKey = await deriveVaultKey("otra-contraseña", SALT);
  assert.equal(await validateIncoming(good, { ...ctx, vaultKey: wrongKey, replay: new ReplayGuard(1000, 10) }), null);

  // Tombstones: record null + deletedAt obligatorio.
  const tomb = await makeEvent({
    payload: { deleted: true, record: null, deletedAt: new Date().toISOString() },
  });
  assert.ok(await validateIncoming(tomb, ctx), "tombstone válido");
  assert.equal(
    await validateIncoming(
      await makeEvent({ payload: { deleted: true, record: { x: 1 }, deletedAt: new Date().toISOString() } }),
      ctx,
    ),
    null,
    "tombstone con record no-null",
  );

  // Regresión H1: deletedAt lleva la misma cota de reloj que updatedAt.
  // Sin ella, un tombstone con fecha lejana borra ediciones locales futuras
  // para siempre (edit-after-delete neutralizado).
  assert.equal(
    await validateIncoming(
      await makeEvent({
        payload: { deleted: true, record: null, deletedAt: new Date(Date.now() + 10 * 365 * 24 * 3600 * 1000).toISOString() },
      }),
      ctx,
    ),
    null,
    "tombstone con deletedAt 10 años futuro rechazado",
  );
  assert.ok(
    await validateIncoming(
      await makeEvent({
        payload: { deleted: true, record: null, deletedAt: new Date(Date.now() + 60 * 1000).toISOString() },
      }),
      ctx,
    ),
    "tombstone con deletedAt dentro del margen de reloj aceptado",
  );

  // Punteros blob: allowlist y forma.
  const withBlob = await makeEvent({
    payload: {
      kind: "book",
      id: "libro-1",
      record: { title: "Libro" },
      fileHash: "a".repeat(64),
      epubBlob: { sha256: "b".repeat(64), size: 1000, server: "https://nostr.download/" },
    },
  });
  const blobValidated = await validateIncoming(withBlob, ctx);
  assert.ok(blobValidated, "libro con blob válido");
  assert.equal(blobValidated.payload.epubBlob?.server, "https://nostr.download", "server canonicalizado");
  assert.equal(
    await validateIncoming(
      await makeEvent({
        payload: {
          kind: "book",
          id: "libro-2",
          record: { title: "Libro" },
          epubBlob: { sha256: "b".repeat(64), size: 1000, server: "https://malicioso.example" },
        },
      }),
      ctx,
    ),
    null,
    "blob fuera de la allowlist",
  );

  // Heartbeat: changeCounter obligatorio y acotado.
  const heartbeat = await makeEvent({
    payload: { kind: "device-heartbeat", id: deviceId, record: null, changeCounter: 5, name: "Equipo A" },
  });
  assert.ok(await validateIncoming(heartbeat, ctx), "heartbeat válido");
  assert.equal(
    await validateIncoming(
      await makeEvent({ payload: { kind: "device-heartbeat", id: deviceId, record: null } }),
      ctx,
    ),
    null,
    "heartbeat sin counter",
  );

  // Regresión H8: lastSeen con tipo/rango inválido se rechaza (orden de peers
  // y selección de par para re-subida de blobs no deben ser manipulables).
  for (const bad of ["no-soy-un-número", 1e308, -5, null]) {
    assert.equal(
      await validateIncoming(
        await makeEvent({
          payload: { kind: "device-heartbeat", id: deviceId, record: null, changeCounter: 1, lastSeen: bad as unknown as number },
        }),
        ctx,
      ),
      null,
      `heartbeat lastSeen inválido (${JSON.stringify(bad)})`,
    );
  }
  assert.ok(
    await validateIncoming(
      await makeEvent({
        payload: { kind: "device-heartbeat", id: deviceId, record: null, changeCounter: 1, lastSeen: nowSec },
      }),
      ctx,
    ),
    "heartbeat lastSeen válido",
  );

  // sync-request: targetDeviceId obligatorio.
  const request = await makeEvent({
    payload: { kind: "sync-request", id: deviceId, record: null, targetDeviceId: deviceId, blobHashes: ["c".repeat(64)] },
  });
  assert.ok(await validateIncoming(request, ctx), "sync-request válido");

  console.log("✔ sync/protocol: 29 comprobaciones superadas.");
}

run().catch((error: unknown) => {
  console.error("✖ Fallo en sync/protocol:", error);
  process.exit(1);
});
