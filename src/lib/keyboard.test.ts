import assert from "node:assert/strict";
import { test } from "node:test";

import { caretScrollDelta, keyboardInsetFromViewport } from "./keyboard.ts";

test("detecta la franja del teclado cuando el viewport visual se encoge", () => {
  assert.equal(
    keyboardInsetFromViewport({ innerHeight: 915, height: 615, offsetTop: 0, scale: 1 }),
    300,
  );
});

test("no hay franja si el WebView ya se redimensionó", () => {
  assert.equal(
    keyboardInsetFromViewport({ innerHeight: 615, height: 615, offsetTop: 0, scale: 1 }),
    0,
  );
});

test("ignora el pinch-zoom y las franjas pequeñas", () => {
  assert.equal(
    keyboardInsetFromViewport({ innerHeight: 915, height: 500, offsetTop: 0, scale: 2 }),
    0,
  );
  assert.equal(
    keyboardInsetFromViewport({ innerHeight: 915, height: 880, offsetTop: 0, scale: 1 }),
    0,
  );
});

test("desplaza el editor para ver el cursor bajo el teclado", () => {
  // Caso reproducido en Android 412x915 con teclado de 300 px: el cursor
  // quedaba en 862..878 y el área visible terminaba en 583.
  assert.equal(
    caretScrollDelta({ caretTop: 862, caretBottom: 878, boxTop: 269, boxBottom: 583 }),
    311,
  );
});

test("no desplaza si el cursor ya está visible y lo sube si queda arriba", () => {
  assert.equal(
    caretScrollDelta({ caretTop: 300, caretBottom: 317, boxTop: 269, boxBottom: 583 }),
    0,
  );
  assert.equal(
    caretScrollDelta({ caretTop: 216, caretBottom: 233, boxTop: 269, boxBottom: 583 }),
    -69,
  );
});
