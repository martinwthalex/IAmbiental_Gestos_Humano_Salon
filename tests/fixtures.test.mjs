// Pruebas de las manos sintéticas que usan el resto de pruebas
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeHand, sequence } from "./fixtures/hands.mjs";

const d2D = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

test("makeHand: 21 puntos en world y en landmarks", () => {
  const hand = makeHand({ shape: "open" });
  assert.equal(hand.world.length, 21);
  assert.equal(hand.landmarks.length, 21);
  assert.equal(hand.handedness, "Right");
  assert.equal(hand.score, 0.95);
});

test("makeHand: la muñeca está en `at` y el tamaño 2D es scale2D", () => {
  const hand = makeHand({ shape: "open", at: { x: 0.3, y: 0.4 }, scale2D: 0.12 });
  assert.ok(Math.abs(hand.landmarks[0].x - 0.3) < 1e-12);
  assert.ok(Math.abs(hand.landmarks[0].y - 0.4) < 1e-12);
  assert.ok(Math.abs(d2D(hand.landmarks[0], hand.landmarks[9]) - 0.12) < 1e-9);
});

test("makeHand: con la palma hacia la cámara, el MCP del índice va a +x en la derecha y a −x en la izquierda", () => {
  assert.ok(makeHand({ shape: "open" }).world[5].x > 0);
  assert.ok(makeHand({ shape: "open", handedness: "Left" }).world[5].x < 0);
});

test("sequence: fotogramas a la frecuencia pedida, con su marca de tiempo", () => {
  const frames = sequence(30, 100, (now) => ({ hands: [], now }), 1000);
  assert.equal(frames.length, 3);
  assert.equal(frames[0].now, 1000);
  assert.ok(Math.abs(frames[2].now - (1000 + 2000 / 30)) < 1e-9);
  assert.deepEqual(frames[1].frame.hands, []);
});
