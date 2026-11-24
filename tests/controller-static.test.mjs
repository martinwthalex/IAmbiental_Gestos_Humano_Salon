// Pruebas del controlador: activación, gestos estáticos y defensas (node --test)
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeHand, sequence } from "./fixtures/hands.mjs";
import { createController } from "../controller.js";
import { makeConfig, CONFIG_NAMES, DEFENSES } from "../configs.js";

const FPS = 30;
const R = (shape, opts = {}) => makeHand({ shape, at: { x: 0.35, y: 0.5 }, ...opts });
const L = (shape, opts = {}) => makeHand({ shape, handedness: "Left", at: { x: 0.65, y: 0.5 }, ...opts });

// Ejecuta tramos [{ ms, hands: (now) => Hand[] }] seguidos y devuelve las acciones con su instante
function run(controller, segments, fps = FPS) {
  const actions = [];
  const outputs = [];
  let start = 0;
  for (const { ms, hands } of segments) {
    for (const { now, frame } of sequence(fps, ms, (t) => ({ hands: hands(t) }), start)) {
      const out = controller.update(frame, now);
      outputs.push({ now, out });
      for (const a of out.actions) actions.push({ t: now, ...a });
    }
    start += ms;
  }
  return { actions, outputs, last: outputs.at(-1)?.out };
}

const types = (actions) => actions.map((a) => a.type);
const ACTIVATE = { ms: 900, hands: () => [R("ok")] }; // OK 900 ms: activa a los 800 ms

// Círculo 👌 con la punta del pulgar a una distancia relativa dada de la punta del índice (la más cercana)
function okWithThumbAt(ratio) {
  const hand = R("ok");
  const size = Math.hypot(hand.world[9].x - hand.world[0].x, hand.world[9].y - hand.world[0].y, hand.world[9].z - hand.world[0].z);
  const world = hand.world.slice();
  world[4] = { ...world[8], x: world[8].x + ratio * size };
  return { ...hand, world };
}

test("configs: nueve configuraciones; final-sin-X solo apaga X; un nombre desconocido falla", () => {
  assert.equal(CONFIG_NAMES.length, 9);
  assert.ok(Object.values(makeConfig("final").defenses).every(Boolean));
  assert.ok(Object.values(makeConfig("sin-defensas").defenses).every((on) => !on));
  const noHold = makeConfig("final-sin-hold").defenses;
  for (const d of DEFENSES) assert.equal(noHold[d], d !== "hold");
  assert.equal(makeConfig("final", { activationWindowMs: 3000 }).params.activationWindowMs, 3000);
  assert.equal(makeConfig("final", { holdMs: { close: 1000 } }).params.holdMs.activate, 800);
  assert.throws(() => makeConfig("inventada"));
});

test("sin defensas: el puño cierra en el primer fotograma y solo una vez mientras se mantiene", () => {
  const { actions, last } = run(createController(makeConfig("sin-defensas")), [{ ms: 1000, hands: () => [R("fist")] }]);
  assert.deepEqual(types(actions), ["close"]);
  assert.equal(actions[0].t, 0);
  assert.equal(last.mode.label, "Sin defensas: siempre escucha");
  assert.equal(last.mode.active, true);
});

test("final: el puño sin activar no hace nada", () => {
  const { actions, last } = run(createController(makeConfig("final")), [{ ms: 1500, hands: () => [R("fist")] }]);
  assert.deepEqual(actions, []);
  assert.equal(last.mode.label, "Mando en reposo");
});

test("final: el círculo 👌 «real» a 1 m (pulgar junto al índice sin tocar la punta) también activa", () => {
  const { actions } = run(createController(makeConfig("final")), [{ ms: 900, hands: () => [R("okLoose")] }]);
  assert.deepEqual(types(actions), ["activate"]);
});

test("el círculo 👌 no se confunde con el puño, el índice del volumen ni la mano abierta", () => {
  for (const shape of ["fist", "pointer", "open", "beak"]) {
    const { actions } = run(createController(makeConfig("final")), [{ ms: 1500, hands: () => [R(shape)] }]);
    assert.ok(!types(actions).includes("activate"), shape);
  }
});

test("final: el OK mantenido activa entre 800 y 834 ms y abre 20 s de escucha", () => {
  const { actions, outputs } = run(createController(makeConfig("final")), [ACTIVATE]);
  assert.deepEqual(types(actions), ["activate"]);
  assert.ok(actions[0].t >= 800 && actions[0].t <= 834, `t=${actions[0].t}`);
  const at = outputs.find((o) => o.now === actions[0].t).out;
  assert.equal(at.mode.active, true);
  assert.ok(Math.abs(at.mode.remainingMs - 20000) < 1);
  assert.equal(at.mode.label, "Mando activado: 20 s");
});

test("final: OK y después puño 700 ms → cerrar entre 600 y 634 ms tras empezar el puño, y el mando se apaga", () => {
  const { actions, last } = run(createController(makeConfig("final")), [ACTIVATE, { ms: 700, hands: () => [R("fist")] }]);
  assert.deepEqual(types(actions), ["activate", "close"]);
  const dt = actions[1].t - 900;
  assert.ok(dt >= 600 && dt <= 634, `dt=${dt}`);
  assert.equal(last.mode.active, false);
});

test("final: la ventana caduca a los 20 s sin órdenes y una orden la renueva", () => {
  const idle = run(createController(makeConfig("final")), [ACTIVATE, { ms: 20100, hands: () => [] }]);
  assert.equal(idle.last.mode.active, false);

  const c = createController(makeConfig("final"));
  const { actions, outputs } = run(c, [ACTIVATE, { ms: 3000, hands: () => [] }, { ms: 700, hands: () => [R("beak")] }]);
  assert.deepEqual(types(actions), ["activate", "mute"]);
  const atMute = outputs.find((o) => o.now === actions[1].t).out;
  assert.ok(Math.abs(atMute.mode.remainingMs - 20000) < 1);
});

test("tiempo mínimo: un puño de 300 ms tras activar no cierra", () => {
  const { actions } = run(createController(makeConfig("final")), [ACTIVATE, { ms: 300, hands: () => [R("fist")] }, { ms: 500, hands: () => [] }]);
  assert.deepEqual(types(actions), ["activate"]);
});

test("histéresis: un pulgar que oscila a 0,67 / 0,73 del índice sigue siendo un 👌 en la final; sin defensas da varios", () => {
  const wobble = { ms: 1000, hands: (t) => [okWithThumbAt(Math.round(t / (1000 / FPS)) % 2 ? 0.73 : 0.67)] };
  const final = run(createController(makeConfig("final")), [ACTIVATE, wobble]);
  assert.deepEqual(types(final.actions), ["activate"]);
  const naive = run(createController(makeConfig("sin-defensas")), [{ ms: 100, hands: () => [R("ok")] }, wobble]);
  assert.ok(types(naive.actions).filter((t) => t === "activate").length > 1);
});

test("confianza de la mano: un puño con score 0,6 no cuenta en la final y sí sin defensas", () => {
  const weakFist = { ms: 1000, hands: () => [R("fist", { score: 0.6 })] };
  assert.deepEqual(types(run(createController(makeConfig("final")), [ACTIVATE, weakFist]).actions), ["activate"]);
  assert.deepEqual(types(run(createController(makeConfig("sin-defensas")), [weakFist]).actions), ["close"]);
});

test("quietud: un puño que se mueve a 3 tamaños de mano por segundo no cierra en la final", () => {
  const moving = { ms: 1000, hands: (t) => [R("fist", { at: { x: 0.2 + (0.3 * (t - 900)) / 1000, y: 0.5 } })] };
  assert.deepEqual(types(run(createController(makeConfig("final")), [ACTIVATE, moving]).actions), ["activate"]);
});

test("pausa: dos palmas de frente 700 ms → pausar; la postura del volumen nunca pausa", () => {
  const palms = { ms: 700, hands: () => [R("open"), L("open")] };
  assert.deepEqual(types(run(createController(makeConfig("final")), [ACTIVATE, palms]).actions), ["activate", "pause"]);
  const volumePose = { ms: 1000, hands: () => [R("pointer"), L("open")] };
  for (const name of ["final", "sin-defensas"]) {
    const { actions } = run(createController(makeConfig(name)), [ACTIVATE, volumePose]);
    assert.ok(!types(actions).includes("pause"), name);
  }
});

test("silenciar: pico 600 ms → silenciar; OK y puño mantenidos nunca silencian", () => {
  assert.deepEqual(types(run(createController(makeConfig("final")), [ACTIVATE, { ms: 600, hands: () => [R("beak")] }]).actions), ["activate", "mute"]);
  for (const name of ["final", "sin-defensas"]) {
    const { actions } = run(createController(makeConfig(name)), [ACTIVATE, { ms: 1000, hands: () => [R("fist")] }, { ms: 1000, hands: () => [R("ok")] }]);
    assert.ok(!types(actions).includes("mute"), name);
  }
});

test("tiempo de espera: un pico justo después de pausar no silencia", () => {
  const { actions } = run(createController(makeConfig("final")), [
    ACTIVATE,
    { ms: 633, hands: () => [R("open"), L("open")] }, // pausa a los 600 ms
    { ms: 1000, hands: () => [R("beak")] }, // el pico se completaría ~533 ms después de pausar
  ]);
  assert.deepEqual(types(actions), ["activate", "pause"]);
});

test("retroalimentación: con el OK mantenido 400 ms el progreso va por la mitad", () => {
  const { last } = run(createController(makeConfig("final")), [{ ms: 434, hands: () => [R("ok")] }]);
  assert.equal(last.feedback.gesture, "activate");
  assert.ok(Math.abs(last.feedback.progress - 0.5) < 0.05, `progress=${last.feedback.progress}`);
});

test("fotogramas sin manos a mitad del puño: no cierra y no falla", () => {
  const { actions } = run(createController(makeConfig("final")), [
    ACTIVATE,
    { ms: 300, hands: () => [R("fist")] },
    { ms: 100, hands: () => [] },
    { ms: 400, hands: () => [R("fist")] },
  ]);
  assert.deepEqual(types(actions), ["activate"]);
});

test("dos manos etiquetadas como derecha: se usa la de mayor confianza", () => {
  const twoRights = { ms: 300, hands: () => [R("fist", { score: 0.7 }), R("beak", { score: 0.95, at: { x: 0.6, y: 0.5 } })] };
  const { actions, last } = run(createController(makeConfig("sin-defensas")), [twoRights]);
  assert.deepEqual(types(actions), ["mute"]);
  assert.ok(Math.abs(last.measures.Right.wrist.x - 0.6) < 1e-9);
});

test("determinismo: la misma secuencia en dos controladores nuevos da las mismas acciones", () => {
  const segments = [ACTIVATE, { ms: 700, hands: () => [R("open"), L("open")] }, { ms: 300, hands: () => [] }, { ms: 700, hands: () => [R("beak")] }];
  const a = run(createController(makeConfig("final")), segments).actions;
  const b = run(createController(makeConfig("final")), segments).actions;
  assert.deepEqual(a, b);
  assert.ok(a.length >= 2);
});
