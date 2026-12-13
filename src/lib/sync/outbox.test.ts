/**
 * Coalescing del outbox y backoff.
 * npm run test:sync-outbox
 */
import assert from "node:assert/strict";

import { BACKOFF_MS, coalesce, nextDelay } from "./outbox.ts";
import type { OutboxEntry } from "./store.ts";

function entry(slotKey: string, payloadJson: string, at: string): OutboxEntry {
  return {
    slotKey,
    kind: "note",
    recordId: slotKey,
    payloadJson,
    createdAt: at,
    attempts: 2,
    nextAttemptAt: "2026-11-18T10:00:30.000Z",
  };
}

async function run() {
  assert.deepEqual(BACKOFF_MS, [2000, 5000, 15000, 60000]);
  assert.equal(nextDelay(0), 2000);
  assert.equal(nextDelay(1), 5000);
  assert.equal(nextDelay(3), 60000);
  assert.equal(nextDelay(99), 60000);
  assert.equal(nextDelay(-5), 2000);

  const a = entry("note:n1", '{"v":1}', "2026-11-18T10:00:00.000Z");
  const inserted = coalesce([], a);
  assert.equal(inserted.length, 1);

  // Payload nuevo → reemplaza, conserva createdAt antiguo, reinicia backoff.
  const b = { ...entry("note:n1", '{"v":2}', "2026-11-18T10:00:10.000Z"), attempts: 0, nextAttemptAt: "2026-11-18T10:00:10.000Z" };
  const replaced = coalesce(inserted, b);
  assert.equal(replaced.length, 1);
  assert.equal(replaced[0].payloadJson, '{"v":2}');
  assert.equal(replaced[0].createdAt, a.createdAt);
  assert.equal(replaced[0].attempts, 0);
  assert.equal(replaced[0].nextAttemptAt, b.nextAttemptAt);

  // Mismo payload → conserva el schedule de reintento existente.
  const same = coalesce(replaced, { ...b, payloadJson: '{"v":2}' });
  assert.equal(same[0].attempts, 0);
  const scheduled = coalesce([a], { ...a, payloadJson: '{"v":1}' });
  assert.equal(scheduled[0].attempts, 2);
  assert.equal(scheduled[0].nextAttemptAt, a.nextAttemptAt);

  // Slots distintos coexisten.
  const two = coalesce(inserted, entry("note:n2", "{}", "2026-11-18T10:00:05.000Z"));
  assert.equal(two.length, 2);

  console.log("✔ sync/outbox: 12 comprobaciones superadas.");
}

run().catch((error: unknown) => {
  console.error("✖ Fallo en sync/outbox:", error);
  process.exit(1);
});
