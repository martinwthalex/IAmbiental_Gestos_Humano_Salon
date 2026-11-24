// Calibración a partir de grabaciones: «calibrar los umbrales mirando los valores, no a ojo».
//
//   node tools/calibrar.mjs <intentos.json> [actividad.json]
//
// Para cada gesto marcado en la grabación de intentos (teclas 0–7) muestra la distribución de cada
// medida de la mano derecha (y de la izquierda cuando el gesto la usa), la compara con los umbrales de
// configs.js y repite la grabación con la versión final para ver cuántos intentos acierta.
// Con una grabación de actividad normal, muestra también esas medidas mientras no se pide nada
// (lo que los umbrales deben dejar fuera) y cuántas acciones involuntarias produce cada versión.
import { readFileSync } from "node:fs";
import { measureHand } from "../gestures.js";
import { makeConfig, PARAMS } from "../configs.js";
import { createController } from "../controller.js";
import { parseRecording, segments, replay, scoreIntentional } from "../recording.js";

const [intentFile, activityFile] = process.argv.slice(2);
if (!intentFile) {
  console.error("Uso: node tools/calibrar.mjs <intentos.json> [actividad.json]");
  process.exit(1);
}
const load = (file) => parseRecording(JSON.parse(readFileSync(file, "utf8")));

const NAMES = {
  activate: "círculo 👌",
  forward: "avanzar",
  backward: "retroceder",
  close: "puño",
  volumeUp: "subir vol.",
  volumeDown: "bajar vol.",
  pause: "dos palmas",
  mute: "pico",
  actividad: "actividad",
};

// Medidas por fotograma (mano derecha, salvo las marcadas con «izq.»)
const FEATURES = [
  ["ext índice", (r) => r?.ext.index],
  ["ext corazón", (r) => r?.ext.middle],
  ["ext anular", (r) => r?.ext.ring],
  ["ext meñique", (r) => r?.ext.pinky],
  ["pinza", (r) => r?.pinch],
  ["yemas→pulgar (media 3)", (r) => r && (r.tips.index + r.tips.middle + r.tips.ring) / 3],
  ["yema meñique→pulgar", (r) => r?.tips.pinky],
  ["pulgar recogido", (r) => r?.thumbTuck],
  ["palma hacia cámara", (r) => r?.facing],
  ["dedos arriba", (r) => r?.up],
  ["izq. palma hacia cámara", (_, l) => l?.facing],
  ["izq. ext mínima", (_, l) => l && Math.min(l.ext.index, l.ext.middle, l.ext.ring, l.ext.pinky)],
  ["velocidad muñeca (tam/s)", (r, l, f) => f.speed],
  ["tamaño en imagen", (r) => r?.size2D],
];

const fmt = (v) => (v === undefined ? "–" : v.toFixed(2));
function stats(values) {
  const s = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!s.length) return "–";
  const at = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  return `${fmt(at(0.1))} · ${fmt(at(0.5))} · ${fmt(at(0.9))}`;
}

// Recorre la grabación con la versión final y guarda, por fotograma, medidas, desplazamiento y velocidad
function frames(rec) {
  const controller = createController(makeConfig("final"));
  const history = [];
  return rec.frames.map(({ t, frame }) => {
    const out = controller.update(frame, t);
    const right = frame.hands.find((h) => h.handedness === "Right");
    const left = frame.hands.find((h) => h.handedness === "Left");
    const r = right ? measureHand(right) : null;
    const l = left ? measureHand(left) : null;
    let speed;
    if (r) {
      history.push({ t, ...r.wrist, size2D: r.size2D });
      while (history[0].t < t - PARAMS.stillWindowMs) history.shift();
      const dt = (t - history[0].t) / 1000;
      speed = dt > 0 ? Math.hypot(r.wrist.x - history[0].x, r.wrist.y - history[0].y) / r.size2D / dt : 0;
    } else history.length = 0;
    return { t, r, l, speed, motion: out.motion };
  });
}

const intent = load(intentFile);
const intentFrames = frames(intent);
const segs = segments(intent);
const groups = {};
for (const seg of segs) {
  const inSeg = intentFrames.filter((f) => f.t >= seg.start && f.t < seg.end && f.r);
  (groups[seg.gesture] ??= { frames: [], peaksX: [], peaksY: [] }).frames.push(...inSeg);
  groups[seg.gesture].peaksX.push(Math.max(0, ...inSeg.map((f) => Math.abs(f.motion.dx))));
  groups[seg.gesture].peaksY.push(Math.max(0, ...inSeg.map((f) => Math.abs(f.motion.dy))));
}
if (activityFile) groups.actividad = { frames: frames(load(activityFile)).filter((f) => f.r), peaksX: [], peaksY: [] };

const order = ["activate", "close", "pause", "mute", "forward", "backward", "volumeUp", "volumeDown", "actividad"].filter((g) => groups[g]);
console.log(`# Calibración · ${intent.meta.participante ?? "?"} · ${intent.meta.distancia_m ?? "?"} m · ${intentFrames.length} fotogramas`);
console.log("\nCada celda: p10 · mediana · p90 de los fotogramas con mano derecha en ese gesto.\n");
console.log(`| Medida | ${order.map((g) => NAMES[g]).join(" | ")} |`);
console.log(`| --- | ${order.map(() => "---").join(" | ")} |`);
console.log(`| fotogramas | ${order.map((g) => groups[g].frames.length).join(" | ")} |`);
for (const [name, pick] of FEATURES) {
  console.log(`| ${name} | ${order.map((g) => stats(groups[g].frames.map((f) => pick(f.r, f.l, f)))).join(" | ")} |`);
}
console.log(`| pico \\|dx\\| por intento | ${order.map((g) => (groups[g].peaksX.length ? groups[g].peaksX.map(fmt).join(" ") : "–")).join(" | ")} |`);
console.log(`| pico \\|dy\\| por intento | ${order.map((g) => (groups[g].peaksY.length ? groups[g].peaksY.map(fmt).join(" ") : "–")).join(" | ")} |`);

const P = PARAMS;
console.log("\nUmbrales actuales (entrar / salir):");
console.log(
  `  extendido > ${P.ext.extended.enter} / ${P.ext.extended.exit} · doblado < ${P.ext.curled.enter} / ${P.ext.curled.exit} · pinza < ${P.pinch.enter} / ${P.pinch.exit}`,
);
console.log(
  `  yemas < ${P.tips.enter} / ${P.tips.exit} · meñique < ${P.pinkyTip.enter} / ${P.pinkyTip.exit} · pulgar recogido < ${P.thumbTuck.enter} / ${P.thumbTuck.exit}`,
);
console.log(
  `  palma > ${P.facing.enter} / ${P.facing.exit} · arriba > ${P.up.enter} / ${P.up.exit} · quietud < ${P.stillSpeed} tam/s · |dx| > ${P.swipe.minDisp} · |dy| > ${P.volume.minDisp} · confianza ≥ ${P.minScore}`,
);

console.log("\nAciertos por gesto al repetir los intentos:");
const shadow = replay(intent, makeConfig("sin-defensas"));
for (const name of ["sin-defensas", "final", "final-sin-activation"]) {
  const score = scoreIntentional(intent, replay(intent, makeConfig(name)), shadow);
  const line = Object.entries(score)
    .filter(([, s]) => s.attempts)
    .map(([g, s]) => `${NAMES[g]} ${s.hits}/${s.attempts}`)
    .join(" · ");
  console.log(`  ${name.padEnd(21)} ${line}`);
}
if (activityFile) {
  const activity = load(activityFile);
  const minutes = (activity.frames.at(-1).t - activity.frames[0].t) / 60000;
  for (const name of ["sin-defensas", "final", "final-sin-activation"]) {
    const events = replay(activity, makeConfig(name));
    const count = {};
    for (const e of events) count[e.type] = (count[e.type] ?? 0) + 1;
    console.log(`  involuntarias ${name.padEnd(13)} en ${minutes.toFixed(1)} min: ${JSON.stringify(count)}`);
  }
}
