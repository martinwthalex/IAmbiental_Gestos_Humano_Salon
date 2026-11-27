// Pruebas de los gestos dinámicos: deslizar para avanzar o retroceder y mover la mano para el volumen
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeHand, sequence } from "./fixtures/hands.mjs";
import { createController } from "../controller.js";
import { makeConfig } from "../configs.js";

const SCALE = 0.1; // tamaño de la mano en la imagen (size2D)

// Posición lineal a tramos: [[t0, v0], [t1, v1], ...] → valor en t (constante fuera)
function path(points) {
  return (t) => {
    if (t <= points[0][0]) return points[0][1];
    for (let i = 1; i < points.length; i++) {
      const [t0, v0] = points[i - 1];
      const [t1, v1] = points[i];
      if (t <= t1) return v0 + ((v1 - v0) * (t - t0)) / (t1 - t0);
    }
    return points.at(-1)[1];
  };
}

function run(config, totalMs, hands, fps = 30) {
  const controller = createController(typeof config === "string" ? makeConfig(config) : config);
  const actions = [];
  for (const { now, frame } of sequence(fps, totalMs, (t) => ({ hands: hands(t) }))) {
    for (const a of controller.update(frame, now).actions) actions.push({ t: now, ...a });
  }
  return actions.filter((a) => a.type !== "activate");
}

// 0–900 ms: OK para activar (en la versión final); después, la mano del gesto
const okThen = (after) => (t) => (t < 900 ? [makeHand({ shape: "ok", at: { x: 0.5, y: 0.5 } })] : after(t));

// Mano abierta, de canto y con los dedos hacia arriba (como en la imagen del enunciado)
const swipeHand = (x) => makeHand({ shape: "open", facing: "edge", at: { x, y: 0.5 }, scale2D: SCALE });

test("deslizar: −1,5 tamaños de mano en x en 300 ms → un avanzar de +10 s; +1,5 → retroceder −10 s", () => {
  const forwardX = path([[1200, 0.5], [1500, 0.5 - 1.5 * SCALE]]);
  const fwd = run("final", 2500, okThen((t) => [swipeHand(forwardX(t))]));
  assert.deepEqual(fwd.map((a) => [a.type, a.arg]), [["forward", 10]]);

  const backwardX = path([[1200, 0.4], [1500, 0.4 + 1.5 * SCALE]]);
  const back = run("final", 2500, okThen((t) => [swipeHand(backwardX(t))]));
  assert.deepEqual(back.map((a) => [a.type, a.arg]), [["backward", -10]]);
});

test("deslizar despacio (el mismo recorrido en 1,5 s) no hace nada", () => {
  const slowX = path([[1200, 0.5], [2700, 0.5 - 1.5 * SCALE]]);
  assert.deepEqual(run("final", 3500, okThen((t) => [swipeHand(slowX(t))])), []);
});

test("antirrebote: la vuelta rápida tras avanzar no retrocede en la final; sin defensas, sí", () => {
  const goAndBack = path([[1200, 0.5], [1500, 0.35], [1800, 0.5]]);
  const final = run("final", 2800, okThen((t) => [swipeHand(goAndBack(t))]));
  assert.deepEqual(final.map((a) => a.type), ["forward"]);
  const naive = run("sin-defensas", 2800, okThen((t) => [swipeHand(goAndBack(t))]));
  assert.deepEqual(naive.map((a) => a.type), ["forward", "backward"]);
});

test("antirrebote solo con el bloqueo de dirección (sin tiempo de espera global): la vuelta a los 900 ms no retrocede", () => {
  const config = makeConfig("final", { cooldownMs: 0 });
  // avanza en 1200–1500 y vuelve en 2100–2400: la vuelta llega ~900 ms después de avanzar (< 1000 ms)
  const x = path([[1200, 0.5], [1500, 0.35], [2100, 0.35], [2400, 0.5]]);
  assert.deepEqual(run(config, 3000, okThen((t) => [swipeHand(x(t))])).map((a) => a.type), ["forward"]);
});

test("volumen: índice derecho + palma izquierda; subir la mano 1,3 tamaños en 300 ms → +0,1; bajarla → −0,1", () => {
  const volumeHands = (y) => [
    makeHand({ shape: "pointer", at: { x: 0.35, y }, scale2D: SCALE }),
    makeHand({ shape: "open", handedness: "Left", at: { x: 0.7, y: 0.5 }, scale2D: SCALE }),
  ];
  const upY = path([[1200, 0.6], [1500, 0.6 - 1.3 * SCALE]]);
  assert.deepEqual(run("final", 2500, okThen((t) => volumeHands(upY(t)))).map((a) => [a.type, a.arg]), [["volumeUp", 0.1]]);
  const downY = path([[1200, 0.5], [1500, 0.5 + 1.3 * SCALE]]);
  assert.deepEqual(run("final", 2500, okThen((t) => volumeHands(downY(t)))).map((a) => [a.type, a.arg]), [["volumeDown", -0.1]]);
});

test("exclusión: deslizar la derecha con la palma izquierda levantada no avanza en la final; sin defensas, sí", () => {
  const x = path([[1100, 0.4], [1400, 0.25]]);
  const hands = okThen((t) =>
    t > 1400
      ? []
      : [makeHand({ shape: "open", at: { x: x(t), y: 0.5 }, scale2D: SCALE }), makeHand({ shape: "open", handedness: "Left", at: { x: 0.7, y: 0.5 }, scale2D: SCALE })],
  );
  assert.deepEqual(run("final", 1800, hands), []);
  assert.ok(run("sin-defensas", 1800, hands).some((a) => a.type === "forward"));
});

test("deslizar rápido con la mano perdida 150 ms a mitad del movimiento sigue retrocediendo (como en la calibración)", () => {
  // Latigazo de revés: la muñeca salta 1,5 tamaños de mano y MediaPipe pierde la mano 150 ms durante el salto
  const x = path([[1200, 0.35], [1300, 0.4], [1450, 0.5]]);
  const hands = okThen((t) => (t > 1300 && t < 1450 ? [] : [swipeHand(x(t))]));
  assert.deepEqual(run("final", 2500, hands).map((a) => a.type), ["backward"]);
});

test("si la mano desaparece más tiempo que la gracia (600 ms), el movimiento no se une a través del hueco", () => {
  const x = path([[1200, 0.35], [1300, 0.36], [1950, 0.5]]);
  const hands = okThen((t) => (t > 1300 && t < 1900 ? [] : [swipeHand(x(t))]));
  assert.deepEqual(run("final", 2800, hands), []);
});

test("salida: motion da dx y dy de la muñeca derecha para el panel de medidas", () => {
  const controller = createController(makeConfig("final"));
  const x = path([[0, 0.5], [300, 0.35]]);
  let out;
  for (const { now, frame } of sequence(30, 334, (t) => ({ hands: [swipeHand(x(t))] }))) out = controller.update(frame, now);
  assert.ok(Math.abs(out.motion.dx - -1.5) < 1e-9, `dx=${out.motion.dx}`);
  assert.ok(Math.abs(out.motion.dy) < 1e-9);
  assert.deepEqual(createController(makeConfig("final")).update({ hands: [] }, 0).motion, { dx: 0, dy: 0 });
});

test("pocos FPS (10 fps, como con CPU): un deslizamiento de −1,5 en 300 ms sigue avanzando una vez", () => {
  const x = path([[1200, 0.5], [1500, 0.35]]);
  assert.deepEqual(run("final", 2500, okThen((t) => [swipeHand(x(t))]), 10).map((a) => a.type), ["forward"]);
});

test("calibración a 1 m: el volumen pide más de 1 tamaño de mano y la postura estable 300 ms", () => {
  const volumeHands = (y) => [
    makeHand({ shape: "pointer", at: { x: 0.35, y }, scale2D: SCALE }),
    makeHand({ shape: "open", handedness: "Left", at: { x: 0.7, y: 0.5 }, scale2D: SCALE }),
  ];
  // 0,9 tamaños: con el umbral antiguo (0,8) subía; con el calibrado (1,0) no
  const smallY = path([[1200, 0.6], [1500, 0.6 - 0.9 * SCALE]]);
  assert.deepEqual(run("final", 2500, okThen((t) => volumeHands(smallY(t)))), []);
  // Colocar la mano subiéndola mientras se forma la postura (llega en 250 ms) no cuenta como «subir»
  const placeY = path([[900, 0.7], [1150, 0.55]]);
  const okHere = makeHand({ shape: "ok", at: { x: 0.35, y: 0.7 }, scale2D: SCALE }); // el círculo donde empieza la mano
  assert.deepEqual(run("final", 2500, (t) => (t < 900 ? [okHere] : volumeHands(placeY(t)))), []);
  // Con la postura estable solo 150 ms (valor antiguo), esa misma colocación sí subía el volumen
  const old = makeConfig("final", { holdMs: { pose: 150 } });
  assert.deepEqual(run(old, 2500, (t) => (t < 900 ? [okHere] : volumeHands(placeY(t)))).map((a) => a.type), ["volumeUp"]);
});
