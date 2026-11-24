// Genera dos grabaciones SINTÉTICAS (manos generadas por código, no personas) para probar replay.html
// sin cámara:  node tools/demo-recording.mjs  →  grabaciones/demo-intencionados.json y demo-actividad.json
// No son datos de la evaluación: la evaluación se hace con personas y la cámara.
import { mkdirSync, writeFileSync } from "node:fs";
import { makeHand } from "../tests/fixtures/hands.mjs";
import { makeRecording } from "../tests/fixtures/recordings.mjs";

const S = 0.1; // tamaño de la mano en la imagen
const right = (shape, x = 0.35, y = 0.5, opts = {}) => makeHand({ shape, at: { x, y }, scale2D: S, ...opts });
const leftPalm = () => makeHand({ shape: "open", handedness: "Left", at: { x: 0.7, y: 0.5 }, scale2D: S });
const none = () => [];
const lerp = (a, b, ms) => (t, t0) => a + (b - a) * Math.min(1, Math.max(0, (t - t0) / ms));

// Cada intento: marca + OK para activar (donde empieza el gesto) + el gesto + descanso
function attempt(mark, gestureSegments, okAt = { x: 0.35, y: 0.5 }) {
  return [{ ms: 900, hands: () => [right("ok", okAt.x, okAt.y)], mark }, ...gestureSegments, { ms: 600, hands: none }];
}

function swipe(mark, from, to) {
  let t0 = null;
  const x = lerp(from, to, 300);
  return attempt(mark, [
    { ms: 300, hands: () => [right("open", from, 0.5, { facing: "edge" })] },
    { ms: 600, hands: (t) => [right("open", x(t, (t0 ??= t)), 0.5, { facing: "edge" })] },
  ], { x: from, y: 0.5 });
}

function volume(mark, from, to) {
  let t0 = null;
  const y = lerp(from, to, 300);
  return attempt(mark, [
    { ms: 300, hands: () => [right("pointer", 0.35, from), leftPalm()] },
    { ms: 600, hands: (t) => [right("pointer", 0.35, y(t, (t0 ??= t))), leftPalm()] },
  ], { x: 0.35, y: from });
}

const intentionalSegments = [];
for (let round = 0; round < 2; round++) {
  intentionalSegments.push(
    { ms: 1000, hands: () => [right("ok")], mark: "activate" },
    { ms: 600, hands: none },
    ...swipe("forward", 0.5, 0.35),
    ...swipe("backward", 0.35, 0.5),
    ...attempt("close", [{ ms: 700, hands: () => [right("fist")] }]),
    ...volume("volumeUp", 0.62, 0.48),
    ...volume("volumeDown", 0.48, 0.62),
    ...attempt("pause", [{ ms: 700, hands: () => [right("open"), leftPalm()] }]),
    ...attempt("mute", [{ ms: 600, hands: () => [right("beak")] }]),
  );
}

// Actividad: gestos breves y movimientos de hablar gesticulando, sin activar el mando
const activitySegments = [];
for (let i = 0; i < 15; i++) {
  let t0 = null;
  const wave = lerp(0.3, 0.55, 250);
  activitySegments.push(
    { ms: 600, hands: (t) => [right("open", wave(t, (t0 ??= t)), 0.55)] }, // gesticular de lado
    { ms: 400, hands: () => [right("ok", 0.4, 0.6)] }, // pinza breve (coger algo)
    { ms: 300, hands: () => [right("fist", 0.4, 0.65)] }, // cerrar la mano un momento
    { ms: 500, hands: () => [right("open", 0.35, 0.55), leftPalm()] }, // las dos manos abiertas al hablar
    { ms: 2200, hands: none },
  );
}

mkdirSync("grabaciones", { recursive: true });
const meta = { participante: "demo-sintetica", distancia_m: null, notas: "Manos sintéticas generadas por código" };
for (const version of ["final", "sin-defensas"]) {
  for (const [sesion, segments] of [
    ["intencionados", intentionalSegments],
    ["actividad", activitySegments],
  ]) {
    const rec = makeRecording({ meta: { ...meta, version, sesion }, segments });
    const file = `grabaciones/demo-${sesion}-${version}.json`;
    writeFileSync(file, JSON.stringify(rec));
    console.log(`${file}: ${rec.frames.length} fotogramas, ${rec.marcas.length} marcas, ${rec.acciones.length} acciones en vivo`);
  }
}
