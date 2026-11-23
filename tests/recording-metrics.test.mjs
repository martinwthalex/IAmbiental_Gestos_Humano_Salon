// Pruebas de la repetición y de las métricas de la evaluación (node --test)
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeHand } from "./fixtures/hands.mjs";
import { makeRecording } from "./fixtures/recordings.mjs";
import { makeConfig } from "../configs.js";
import {
  parseRecording,
  replay,
  segments,
  scoreIntentional,
  scoreActivity,
  reactionBucket,
  median,
  sameActions,
  toCSV,
  evaluate,
  liveSet,
  ablationSet,
} from "../recording.js";

const R = (shape, opts = {}) => makeHand({ shape, at: { x: 0.35, y: 0.5 }, ...opts });

// Intentos: activar (OK 900 ms), cerrar (puño 700 ms) y una pausa sin manos al final
const intentional = (version) =>
  makeRecording({
    meta: { participante: "T", sesion: "intencionados", version },
    segments: [
      { ms: 900, hands: () => [R("ok")], mark: "activate" },
      { ms: 700, hands: () => [R("fist")], mark: "close" },
      { ms: 300, hands: () => [] },
    ],
  });

// Actividad: un puño breve (300 ms) sin activar el mando
const activity = (version) =>
  makeRecording({
    meta: { participante: "T", sesion: "actividad", version },
    segments: [
      { ms: 500, hands: () => [] },
      { ms: 300, hands: () => [R("fist")] },
      { ms: 500, hands: () => [] },
    ],
  });

// Grabación mínima con marcas y fotogramas vacíos en los instantes dados
function bare(marks, frameTimes, acciones = []) {
  return parseRecording({
    formato: 1,
    meta: { sesion: "intencionados" },
    frames: frameTimes.map((t) => ({ t, hands: [] })),
    marcas: marks.map(([t, gesto]) => ({ t, gesto })),
    acciones,
  });
}

test("parseRecording: reconstruye fotogramas, marcas y acciones", () => {
  const rec = parseRecording(intentional("final"));
  assert.equal(rec.meta.version, "final");
  assert.ok(rec.frames.length > 50);
  const hand = rec.frames[0].frame.hands[0];
  assert.equal(hand.handedness, "Right");
  assert.equal(hand.landmarks.length, 21);
  assert.equal(typeof hand.world[20].z, "number");
  assert.deepEqual(rec.marks.map((m) => m.gesture), ["activate", "close"]);
  assert.deepEqual(rec.actions.map((a) => a.type), ["activate", "close"]);
});

test("parseRecording: un JSON sin formato ni fotogramas da un error claro", () => {
  assert.throws(() => parseRecording({}), /^Error: Grabación no válida/);
  assert.throws(() => parseRecording(null), /^Error: Grabación no válida/);
  assert.throws(() => parseRecording({ formato: 1, frames: "x" }), /^Error: Grabación no válida/);
});

test("segments: cada intento va de su marca a la siguiente; el último, hasta el último fotograma", () => {
  const rec = bare([[1000, "close"], [3000, "mute"]], [0, 1000, 3000, 5000]);
  assert.deepEqual(segments(rec), [
    { gesture: "close", start: 1000, end: 3000 },
    { gesture: "mute", start: 3000, end: 5000 },
  ]);
  assert.deepEqual(segments(bare([], [0, 100])), []);
});

test("scoreIntentional: acierto solo con exactamente una acción y la esperada", () => {
  const rec = bare([[0, "close"], [1000, "close"], [2000, "close"], [3000, "activate"], [4000, "close"]], [0, 5000]);
  const events = [
    { t: 500, type: "close" }, // intento 1: acierto
    { t: 1200, type: "close" }, // intento 2: dos acciones → fallo
    { t: 1300, type: "close" },
    { t: 2500, type: "mute" }, // intento 3: otra acción → fallo
    { t: 3500, type: "activate" }, // intento de activación: acierto
    { t: 4100, type: "activate" }, // intento 5: activar no cuenta como acción…
    { t: 4200, type: "close" }, // …y el cierre es el acierto
  ];
  const score = scoreIntentional(rec, events, []);
  assert.deepEqual({ attempts: score.close.attempts, hits: score.close.hits }, { attempts: 4, hits: 2 });
  assert.deepEqual({ attempts: score.activate.attempts, hits: score.activate.hits }, { attempts: 1, hits: 1 });
});

test("scoreIntentional: la reacción se mide desde el primer evento de la versión sin defensas en el intento", () => {
  const rec = bare([[0, "close"], [1000, "mute"]], [0, 2000]);
  const events = [{ t: 700, type: "close" }, { t: 1600, type: "mute" }];
  const shadow = [{ t: 100, type: "close" }, { t: 150, type: "close" }];
  const score = scoreIntentional(rec, events, shadow);
  assert.deepEqual(score.close.reactionsMs, [600]);
  assert.deepEqual(score.mute.reactionsMs, []); // sin evento sombra no se mide
});

test("reactionBucket y median", () => {
  assert.equal(reactionBucket(50), "inmediato");
  assert.equal(reactionBucket(300), "menos de medio segundo");
  assert.equal(reactionBucket(700), "más de medio segundo");
  assert.equal(median([]), null);
  assert.equal(median([300, 100, 200]), 200);
  assert.equal(median([100, 200, 300, 400]), 250);
});

test("scoreActivity: cuenta las acciones sobre el reproductor y aparte las activaciones", () => {
  const rec = bare([], [0, 180000]);
  const s = scoreActivity(rec, [{ t: 1, type: "activate" }, { t: 2, type: "close" }, { t: 3, type: "mute" }]);
  assert.deepEqual(s, { involuntary: 2, activations: 1, durationS: 180 });
});

test("reproducibilidad: repetir una grabación con su versión da exactamente las acciones del directo", () => {
  for (const version of ["final", "sin-defensas"]) {
    const rec = parseRecording(intentional(version));
    assert.equal(sameActions(rec.actions, replay(rec, makeConfig(version))), true, version);
  }
  const rec = parseRecording(intentional("final"));
  assert.equal(sameActions(rec.actions, replay(rec, makeConfig("sin-defensas"))), false);
});

test("toCSV: comillas dobles escapadas, como el registro de la plantilla", () => {
  assert.equal(toCSV([['a"b', "c"]]), '"a""b","c"');
  assert.equal(toCSV([["x"], ["y"]]), '"x"\n"y"');
});

test("liveSet: para la tabla del enunciado, cada versión solo con sus propias grabaciones", () => {
  const recs = [intentional("final"), intentional("sin-defensas"), activity("final"), activity("sin-defensas")].map(parseRecording);
  assert.deepEqual(liveSet(recs, "final").map((r) => `${r.meta.sesion}/${r.meta.version}`), ["intencionados/final", "actividad/final"]);
  assert.deepEqual(liveSet(recs, "sin-defensas").map((r) => r.meta.version), ["sin-defensas", "sin-defensas"]);
});

test("ablationSet: intentos grabados con la final (con OK) y todas las sesiones de actividad", () => {
  const recs = [intentional("final"), intentional("sin-defensas"), activity("final"), activity("sin-defensas")].map(parseRecording);
  assert.deepEqual(
    ablationSet(recs).map((r) => `${r.meta.sesion}/${r.meta.version}`),
    ["intencionados/final", "actividad/final", "actividad/sin-defensas"],
  );
  // Por qué: con la versión sin defensas nadie hace el OK, y esos intentos con la final no dan aciertos
  const noOk = makeRecording({
    meta: { participante: "T", sesion: "intencionados", version: "sin-defensas" },
    segments: [{ ms: 700, hands: () => [R("fist")], mark: "close" }, { ms: 300, hands: () => [] }],
  });
  const row = (config) => evaluate([parseRecording(noOk)], [config]).table.find((r) => r.label === "Cerrar el vídeo");
  assert.equal(row("sin-defensas").hits, 1);
  assert.equal(row("final").hits, 0);
});

test("evaluate: acepta configuraciones ya construidas (barrido del tiempo mínimo)", () => {
  const recs = [parseRecording(intentional("final"))];
  const half = { ...makeConfig("final", { holdMs: { close: 300 } }), name: "final ×0,5" };
  const { table } = evaluate(recs, [half]);
  const close = table.find((r) => r.config === "final ×0,5" && r.label === "Cerrar el vídeo");
  assert.ok(Math.abs(close.reactionMedianMs - 300) < 1, `reacción ${close.reactionMedianMs}`);
});

test("evaluate: tabla por versión y gesto, con reacción e involuntarias", () => {
  const recs = [parseRecording(intentional("final")), parseRecording(activity("final"))];
  const { table, totals, reproducibility } = evaluate(recs, ["sin-defensas", "final"]);

  const row = (config, label) => table.find((r) => r.config === config && r.label === label);
  const closeFinal = row("final", "Cerrar el vídeo");
  assert.deepEqual({ attempts: closeFinal.attempts, hits: closeFinal.hits }, { attempts: 1, hits: 1 });
  assert.ok(Math.abs(closeFinal.reactionMedianMs - 600) < 1, `reacción ${closeFinal.reactionMedianMs}`);
  assert.equal(closeFinal.bucket, "más de medio segundo");
  assert.equal(closeFinal.involuntary, 0);
  assert.equal(row("sin-defensas", "Cerrar el vídeo").involuntary, 1);
  assert.equal(row("sin-defensas", "Cerrar el vídeo").reactionMedianMs, 0);

  const totalFinal = totals.find((t) => t.config === "final");
  assert.equal(totalFinal.involuntary, 0);
  assert.ok(totalFinal.activityMinutes > 0);
  assert.equal(reproducibility.length, 2);
  assert.ok(reproducibility.every((r) => r.ok));
});
