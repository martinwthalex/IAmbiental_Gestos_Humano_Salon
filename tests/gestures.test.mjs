// Pruebas de las medidas de la mano (gestures.js): node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeHand } from "./fixtures/hands.mjs";
import {
  fingerExtension,
  pinchRatio,
  tipsToThumb,
  thumbToIndex,
  thumbTuck,
  palmFacing,
  fingersUp,
  measureHand,
} from "../gestures.js";

const FOUR = ["index", "middle", "ring", "pinky"];

test("extensión: mano abierta > 1,2 en los cuatro dedos; puño < 0,95", () => {
  const open = makeHand({ shape: "open" }).world;
  const fist = makeHand({ shape: "fist" }).world;
  for (const f of FOUR) {
    assert.ok(fingerExtension(open, f) > 1.2, `abierta ${f}: ${fingerExtension(open, f)}`);
    assert.ok(fingerExtension(fist, f) < 0.95, `puño ${f}: ${fingerExtension(fist, f)}`);
  }
});

test("pinza: OK < 0,3 con el corazón lejos del pulgar; abierta > 0,6", () => {
  const ok = makeHand({ shape: "ok" }).world;
  assert.ok(pinchRatio(ok) < 0.3);
  assert.ok(tipsToThumb(ok).middle > 0.6);
  assert.ok(pinchRatio(makeHand({ shape: "open" }).world) > 0.6);
});

test("círculo 👌 a 1 m: la pinza a la punta es grande, pero el pulgar queda cerca del índice", () => {
  const loose = makeHand({ shape: "okLoose" }).world;
  assert.ok(pinchRatio(loose) > 0.5, `pinza ${pinchRatio(loose)}`);
  assert.ok(thumbToIndex(loose) < 0.5, `pulgar→índice ${thumbToIndex(loose)}`);
  assert.ok(fingerExtension(loose, "index") < 1.12, `ext índice ${fingerExtension(loose, "index")}`);
  assert.ok(thumbToIndex(makeHand({ shape: "open" }).world) > thumbToIndex(loose));
});

test("pico: yemas de índice, corazón y anular < 0,35 del pulgar, meñique < 0,5 y dedos sin doblar", () => {
  const beak = makeHand({ shape: "beak" }).world;
  const tips = tipsToThumb(beak);
  assert.ok(tips.index < 0.35 && tips.middle < 0.35 && tips.ring < 0.35, JSON.stringify(tips));
  assert.ok(tips.pinky < 0.5);
  for (const f of ["index", "middle", "ring"]) assert.ok(fingerExtension(beak, f) > 1.0);
});

test("puño: pulgar recogido (< 0,9)", () => {
  assert.ok(thumbTuck(makeHand({ shape: "fist" }).world) < 0.9);
});

test("orientación de la palma: de frente ≈ +1, de dorso ≈ −1, de canto ≈ 0, en las dos manos", () => {
  const facing = (opts) => {
    const hand = makeHand({ shape: "open", ...opts });
    return palmFacing(hand.world, hand.handedness);
  };
  assert.ok(facing({ facing: "camera" }) > 0.9);
  assert.ok(facing({ facing: "back" }) < -0.9);
  assert.ok(Math.abs(facing({ facing: "edge" })) < 0.2);
  assert.ok(facing({ facing: "camera", handedness: "Left" }) > 0.9);
  assert.ok(facing({ facing: "back", handedness: "Left" }) < -0.9);
});

test("dedos hacia arriba: vertical > 0,9; horizontal ≈ 0", () => {
  assert.ok(fingersUp(makeHand({ shape: "open" }).world) > 0.9);
  assert.ok(Math.abs(fingersUp(makeHand({ shape: "open", up: false }).world)) < 0.2);
});

test("las medidas no cambian al escalar la mano (cerca o lejos de la cámara)", () => {
  for (const shape of ["open", "ok", "beak"]) {
    const hand = makeHand({ shape });
    const big = hand.world.map(({ x, y, z }) => ({ x: x * 2, y: y * 2, z: z * 2 }));
    assert.ok(Math.abs(pinchRatio(big) - pinchRatio(hand.world)) < 1e-9);
    assert.ok(Math.abs(fingerExtension(big, "middle") - fingerExtension(hand.world, "middle")) < 1e-9);
    assert.ok(Math.abs(tipsToThumb(big).ring - tipsToThumb(hand.world).ring) < 1e-9);
    assert.ok(Math.abs(palmFacing(big, "Right") - palmFacing(hand.world, "Right")) < 1e-9);
  }
});

test("measureHand devuelve todas las medidas, con la muñeca y el tamaño en la imagen", () => {
  const hand = makeHand({ shape: "open", at: { x: 0.2, y: 0.7 }, scale2D: 0.15 });
  const m = measureHand(hand);
  assert.deepEqual(Object.keys(m.ext).sort(), ["index", "middle", "pinky", "ring"]);
  assert.deepEqual(Object.keys(m.tips).sort(), ["index", "middle", "pinky", "ring"]);
  for (const key of ["pinch", "thumbTuck", "facing", "up", "size2D"]) assert.equal(typeof m[key], "number");
  assert.ok(Math.abs(m.wrist.x - 0.2) < 1e-12 && Math.abs(m.wrist.y - 0.7) < 1e-12);
  assert.ok(Math.abs(m.size2D - 0.15) < 1e-9);
});

test("mano degenerada (todos los puntos iguales): ninguna medida es NaN", () => {
  const pt = { x: 0.5, y: 0.5, z: 0 };
  const m = measureHand({ handedness: "Right", score: 0.9, landmarks: Array(21).fill(pt), world: Array(21).fill(pt) });
  const values = [...Object.values(m.ext), ...Object.values(m.tips), m.pinch, m.thumbTuck, m.facing, m.up, m.size2D];
  for (const v of values) assert.equal(Number.isNaN(v), false);
  assert.equal(m.facing, 0);
  assert.equal(m.up, 0);
  assert.equal(m.pinch, Infinity);
});
