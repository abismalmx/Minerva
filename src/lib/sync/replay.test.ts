/**
 * ReplayGuard: reserva, liberación, TTL y eviction.
 * npm run test:sync-replay
 */
import assert from "node:assert/strict";

import { ReplayGuard } from "./replay.ts";

async function run() {
  const guard = new ReplayGuard(1000, 3);
  const now = 10_000;

  assert.equal(guard.accept("a", now), true);
  assert.equal(guard.accept("a", now + 10), false, "replay dentro de la ventana");
  assert.equal(guard.isAccepted("a", now + 10), true);

  // Liberar permite reintentar un apply fallido.
  guard.release("a");
  assert.equal(guard.accept("a", now + 20), true);

  // TTL: expirado vuelve a aceptarse.
  assert.equal(guard.accept("a", now + 2000), true);
  assert.equal(guard.isAccepted("a", now + 2000), true);

  // Tope de entradas: la más antigua se descarta.
  guard.accept("b", now + 3000);
  guard.accept("c", now + 3000);
  guard.accept("d", now + 3000);
  assert.equal(guard.isAccepted("a", now + 3000), false, "eviction de la más antigua");
  assert.equal(guard.isAccepted("d", now + 3000), true);

  guard.clear();
  assert.equal(guard.isAccepted("d", now + 3000), false);

  console.log("✔ sync/replay: 9 comprobaciones superadas.");
}

run().catch((error: unknown) => {
  console.error("✖ Fallo en sync/replay:", error);
  process.exit(1);
});
