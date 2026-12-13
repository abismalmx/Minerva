/**
 * Conexión relay con WebSocket falso: REQ viva, OK de publicación, EOSE de
 * consulta, timeouts y destrucción.
 * npm run test:sync-relay
 */
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";

import { RelayConnection } from "./relay.ts";

Object.defineProperty(globalThis, "crypto", { value: webcrypto, configurable: true });

class FakeWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 3;
  static instances: FakeWebSocket[] = [];
  readyState = FakeWebSocket.CONNECTING;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((message: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  url: string;

  constructor(url: string) {
    this.url = url;
    FakeWebSocket.instances.push(this);
    queueMicrotask(() => {
      this.readyState = FakeWebSocket.OPEN;
      this.onopen?.();
    });
  }
  send(data: string): void {
    this.sent.push(data);
  }
  close(): void {
    if (this.readyState === FakeWebSocket.CLOSED) return;
    this.readyState = FakeWebSocket.CLOSED;
    this.onclose?.();
  }
  server(message: unknown): void {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
}

const ROOM = "a".repeat(64);

function makeConn(handlers: Partial<{ onEvent: (e: unknown) => void; onState: (s: string) => void; onReconnected: () => void }> = {}) {
  return new RelayConnection("wss://relay.test", {
    roomId: ROOM,
    WebSocketImpl: FakeWebSocket as unknown as typeof WebSocket,
    onEvent: handlers.onEvent ?? (() => {}),
    onState: (handlers.onState ?? (() => {})) as never,
    onReconnected: handlers.onReconnected ?? (() => {}),
  });
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 10));

async function run() {
  FakeWebSocket.instances = [];

  // Suscripción viva: REQ kind 30078 con #t de la sala.
  const events: unknown[] = [];
  const conn = makeConn({ onEvent: (e) => events.push(e) });
  conn.startLive();
  await tick();
  const live = FakeWebSocket.instances[0];
  const req = JSON.parse(live.sent[0]);
  assert.equal(req[0], "REQ");
  assert.deepEqual(req[2].kinds, [30078]);
  assert.deepEqual(req[2]["#t"], [ROOM]);
  assert.ok(req[2].since > 0);

  // Eventos vivos llegan al handler.
  live.server(["EVENT", req[1], { id: "e1" }]);
  assert.equal(events.length, 1);

  // Publicación con OK del relay.
  const publishPromise = conn.publish({ id: "pub1" });
  await tick();
  live.server(["OK", "pub1", true]);
  await publishPromise;

  // OK false → rechazo con motivo saneado.
  const rejected = conn.publish({ id: "pub2" });
  await tick();
  live.server(["OK", "pub2", false, "rate-limited"]);
  await assert.rejects(() => rejected, /rate-limited/);

  // OK que nunca llega → timeout.
  await assert.rejects(() => conn.publish({ id: "pub3" }, 50), /confirmó/);

  // Consulta one-shot reutilizando el socket vivo: EVENT + EOSE → complete.
  const queryPromise = conn.query(1000, 2000);
  await tick();
  const queryReq = JSON.parse(live.sent[live.sent.length - 1]);
  assert.equal(queryReq[0], "REQ");
  assert.equal(queryReq[2].since, 1000);
  live.server(["EVENT", queryReq[1], { id: "q1" }]);
  live.server(["EVENT", queryReq[1], { id: "q2" }]);
  live.server(["EOSE", queryReq[1]]);
  const result = await queryPromise;
  assert.equal(result.events.length, 2);
  assert.equal(result.complete, true);

  // Consulta sin EOSE (timeout) → complete false.
  const slowQuery = conn.query(null, 50);
  const slowResult = await slowQuery;
  assert.equal(slowResult.complete, false);

  // Sin socket vivo: consulta dedicada en un socket nuevo.
  const connDedicated = makeConn();
  const dedicatedPromise = connDedicated.query(500, 2000);
  await tick();
  const dedicatedSocket = FakeWebSocket.instances[FakeWebSocket.instances.length - 1];
  const dedicatedReq = JSON.parse(dedicatedSocket.sent[0]);
  dedicatedSocket.server(["EOSE", dedicatedReq[1]]);
  const dedicatedResult = await dedicatedPromise;
  assert.equal(dedicatedResult.complete, true);
  connDedicated.destroy();

  // Caída del socket → estado reconnecting.
  const states: string[] = [];
  const conn2 = makeConn({ onState: (s) => states.push(s) });
  conn2.startLive();
  await tick();
  FakeWebSocket.instances[FakeWebSocket.instances.length - 1].close();
  assert.ok(states.includes("reconnecting"));

  // destroy rechaza publicaciones pendientes y cierra.
  const conn3 = makeConn();
  conn3.startLive();
  await tick();
  const pending = conn3.publish({ id: "pend" }, 5000);
  conn3.destroy();
  await assert.rejects(() => pending);
  assert.equal(conn3.state, "closed");

  conn.destroy();
  conn2.destroy();
  console.log("✔ sync/relay: 14 comprobaciones superadas.");
}

run().catch((error: unknown) => {
  console.error("✖ Fallo en sync/relay:", error);
  process.exit(1);
});
