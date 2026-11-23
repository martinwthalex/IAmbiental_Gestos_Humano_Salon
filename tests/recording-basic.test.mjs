// Pruebas del paso de MediaPipe a fotograma y de la grabación (node --test)
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeHand } from "./fixtures/hands.mjs";
import { frameFromResult, createRecorder, MARK_KEYS } from "../recording.js";

// Resultado con la forma de HandLandmarkerResult (tres listas paralelas)
function fakeResult(hands) {
  return {
    handedness: hands.map((h) => [{ categoryName: h.handedness, score: h.score, index: 0, displayName: h.handedness }]),
    landmarks: hands.map((h) => h.landmarks),
    worldLandmarks: hands.map((h) => h.world),
  };
}

const right = makeHand({ shape: "open", score: 0.912345678 });
const left = makeHand({ shape: "fist", handedness: "Left", at: { x: 0.7, y: 0.4 } });

test("frameFromResult: una mano por entrada, con su etiqueta, confianza y puntos", () => {
  const frame = frameFromResult(fakeResult([right, left]));
  assert.equal(frame.hands.length, 2);
  assert.deepEqual(frame.hands.map((h) => h.handedness), ["Right", "Left"]);
  assert.equal(frame.hands[0].landmarks.length, 21);
  assert.equal(frame.hands[1].world.length, 21);
  assert.ok(Math.abs(frame.hands[1].landmarks[0].x - 0.7) < 1e-4);
});

test("frameFromResult: redondea a 4 decimales (los mismos números en vivo y en la repetición)", () => {
  const frame = frameFromResult(fakeResult([right]));
  assert.equal(frame.hands[0].score, 0.9123);
  for (const pt of [...frame.hands[0].landmarks, ...frame.hands[0].world]) {
    for (const v of [pt.x, pt.y, pt.z]) assert.equal(Math.round(v * 1e4) / 1e4, v);
  }
});

test("frameFromResult: sin manos devuelve una lista vacía", () => {
  assert.deepEqual(frameFromResult({ handedness: [], landmarks: [], worldLandmarks: [] }).hands, []);
});

test("grabador: guarda fotogramas, marcas y acciones en el formato 1", () => {
  const rec = createRecorder({ participante: "P1", sesion: "intencionados", version: "final", distancia_m: 1.8 });
  const frame = frameFromResult(fakeResult([right, left]));
  rec.addFrame(1234.5678, frame);
  rec.addMark(1300, "close");
  rec.addAction(1900.25, "close", null);
  const json = JSON.parse(JSON.stringify(rec.toJSON()));

  assert.equal(json.formato, 1);
  assert.equal(json.meta.participante, "P1");
  assert.equal(json.meta.version, "final");
  assert.equal(json.frames.length, 1);
  assert.equal(json.frames[0].t, 1234.5678);
  const [h0] = json.frames[0].hands;
  assert.equal(h0.h, "Right");
  assert.equal(h0.lm.length, 63);
  assert.equal(h0.wl.length, 63);
  assert.ok(Math.abs(h0.lm[0] - frame.hands[0].landmarks[0].x) < 1e-4);
  assert.ok(Math.abs(h0.wl[63 - 1] - frame.hands[0].world[20].z) < 1e-4);
  assert.deepEqual(json.marcas, [{ t: 1300, gesto: "close" }]);
  assert.deepEqual(json.acciones, [{ t: 1900.25, tipo: "close", arg: null }]);
});

test("teclas de marca: del 0 al 7, un gesto cada una", () => {
  assert.deepEqual(Object.keys(MARK_KEYS), ["0", "1", "2", "3", "4", "5", "6", "7"]);
  assert.equal(MARK_KEYS["0"], "activate");
  assert.equal(MARK_KEYS["7"], "mute");
});
