// Grabación de sesiones (solo puntos de la mano, sin imagen) y su repetición.
// Sin DOM: se usa en la página, en la página de repetición y en las pruebas.

import { createController } from "./controller.js";
import { makeConfig, CONFIG_NAMES } from "./configs.js";

export const GESTURE_TYPES = ["activate", "forward", "backward", "close", "volumeUp", "volumeDown", "pause", "mute"];

// Filas de la tabla del enunciado: avanzar/retroceder y subir/bajar volumen van juntos
export const TABLE_ROWS = [
  { label: "Activación (círculo 👌)", types: ["activate"] },
  { label: "Avanzar o retroceder", types: ["forward", "backward"] },
  { label: "Cerrar el vídeo", types: ["close"] },
  { label: "Subir o bajar el volumen", types: ["volumeUp", "volumeDown"] },
  { label: "Pausar / reanudar", types: ["pause"] },
  { label: "Silenciar", types: ["mute"] },
];

// Teclas para marcar el inicio de cada intento intencionado durante la evaluación
export const MARK_KEYS = {
  0: "activate",
  1: "forward",
  2: "backward",
  3: "close",
  4: "volumeUp",
  5: "volumeDown",
  6: "pause",
  7: "mute",
};

// 4 decimales: 0,06 px en una imagen de 640 px y 0,1 mm en worldLandmarks
const round4 = (v) => Math.round(v * 1e4) / 1e4;
const roundPoint = ({ x, y, z }) => ({ x: round4(x), y: round4(y), z: round4(z) });

/**
 * Convierte el resultado de HandLandmarker en un fotograma para el controlador.
 * Redondea aquí (y no solo al grabar) para que en vivo y en la repetición entren los mismos números.
 * @returns {{ hands: { handedness: string, score: number, landmarks: object[], world: object[] }[] }}
 */
export function frameFromResult(result) {
  const hands = (result.handedness ?? []).map((categories, i) => ({
    handedness: categories[0].categoryName, // "Left" o "Right": la mano de la persona
    score: round4(categories[0].score),
    landmarks: result.landmarks[i].map(roundPoint),
    world: result.worldLandmarks[i].map(roundPoint),
  }));
  return { hands };
}

const flatten = (points) => points.flatMap(({ x, y, z }) => [x, y, z]);

/**
 * Grabador de una sesión. meta: { participante, sesion: "intencionados"|"actividad", version, distancia_m, notas }
 */
export function createRecorder(meta = {}) {
  const frames = [];
  const marcas = [];
  const acciones = [];
  return {
    addFrame(t, frame) {
      frames.push({
        t,
        hands: frame.hands.map((h) => ({ h: h.handedness, s: h.score, lm: flatten(h.landmarks), wl: flatten(h.world) })),
      });
    },
    addMark(t, gesto) {
      marcas.push({ t, gesto });
    },
    addAction(t, tipo, arg = null) {
      acciones.push({ t, tipo, arg });
    },
    get frameCount() {
      return frames.length;
    },
    toJSON() {
      return { formato: 1, meta: { ...meta }, frames, marcas, acciones };
    },
  };
}

// ───────── Repetición y métricas ─────────

const unflatten = (values) =>
  Array.from({ length: values.length / 3 }, (_, i) => ({ x: values[3 * i], y: values[3 * i + 1], z: values[3 * i + 2] }));

/**
 * Lee una grabación (el JSON descargado) y la deja lista para repetir.
 * @returns {{ meta: object, frames: { t: number, frame: object }[], marks: { t: number, gesture: string }[],
 *             actions: { t: number, type: string, arg: number|null }[] }}
 */
export function parseRecording(json) {
  if (json === null || typeof json !== "object") throw new Error("Grabación no válida: no es un objeto JSON");
  if (json.formato !== 1) throw new Error("Grabación no válida: falta «formato»: 1");
  if (!Array.isArray(json.frames)) throw new Error("Grabación no válida: «frames» no es una lista");
  return {
    meta: json.meta ?? {},
    frames: json.frames.map(({ t, hands }) => ({
      t,
      frame: {
        hands: hands.map((h) => ({ handedness: h.h, score: h.s, landmarks: unflatten(h.lm), world: unflatten(h.wl) })),
      },
    })),
    marks: (json.marcas ?? []).map(({ t, gesto }) => ({ t, gesture: gesto })).sort((a, b) => a.t - b.t),
    actions: (json.acciones ?? []).map(({ t, tipo, arg }) => ({ t, type: tipo, arg: arg ?? null })),
  };
}

// Pasa la grabación por un controlador nuevo con la configuración dada
export function replay(rec, config) {
  const controller = createController(config);
  const events = [];
  for (const { t, frame } of rec.frames) {
    for (const action of controller.update(frame, t).actions) events.push({ t, type: action.type, arg: action.arg });
  }
  return events;
}

// Intentos: cada uno va de su marca a la siguiente; el último, hasta el último fotograma
export function segments(rec) {
  const end = rec.frames.at(-1)?.t ?? 0;
  return rec.marks.map((mark, i) => ({ gesture: mark.gesture, start: mark.t, end: rec.marks[i + 1]?.t ?? end }));
}

const inSegment = (seg, isLast) => (e) => e.t >= seg.start && (e.t < seg.end || (isLast && e.t <= seg.end));
const emptyScore = () => ({ attempts: 0, hits: 0, reactionsMs: [] });

/**
 * Aciertos y tiempos de reacción de los intentos intencionados.
 * Acierto: exactamente una acción sobre el reproductor en el intento y es la esperada.
 * En un intento de activación: exactamente una activación y ninguna acción sobre el reproductor.
 * Reacción: desde el primer evento de la versión sin defensas (shadowEvents) del mismo tipo en el intento.
 */
export function scoreIntentional(rec, events, shadowEvents) {
  const score = Object.fromEntries(GESTURE_TYPES.map((type) => [type, emptyScore()]));
  const segs = segments(rec);
  segs.forEach((seg, i) => {
    const within = inSegment(seg, i === segs.length - 1);
    const evs = events.filter(within);
    const playerActions = evs.filter((e) => e.type !== "activate");
    const target = (score[seg.gesture] ??= emptyScore());
    target.attempts++;
    const hit =
      seg.gesture === "activate"
        ? evs.filter((e) => e.type === "activate").length === 1 && playerActions.length === 0
        : playerActions.length === 1 && playerActions[0].type === seg.gesture;
    if (!hit) return;
    target.hits++;
    const action = evs.find((e) => e.type === seg.gesture);
    const onset = shadowEvents.filter(within).find((e) => e.type === seg.gesture && e.t <= action.t);
    if (onset) target.reactionsMs.push(action.t - onset.t);
  });
  return score;
}

// Sesión de actividad normal: todas las acciones sobre el reproductor son involuntarias
export function scoreActivity(rec, events) {
  const first = rec.frames[0]?.t ?? 0;
  const last = rec.frames.at(-1)?.t ?? 0;
  return {
    involuntary: events.filter((e) => e.type !== "activate").length,
    activations: events.filter((e) => e.type === "activate").length,
    durationS: (last - first) / 1000,
  };
}

export function reactionBucket(ms) {
  if (ms < 100) return "inmediato";
  if (ms < 500) return "menos de medio segundo";
  return "más de medio segundo";
}

export function median(numbers) {
  if (!numbers.length) return null;
  const sorted = [...numbers].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// ¿La repetición produce exactamente las acciones registradas en vivo (mismo tipo, instante y valor)?
export function sameActions(liveActions, events) {
  return (
    liveActions.length === events.length &&
    liveActions.every(
      (a, i) => a.type === events[i].type && a.t === events[i].t && (a.arg ?? null) === (events[i].arg ?? null),
    )
  );
}

export function toCSV(rows) {
  const quote = (value) => `"${String(value).replaceAll('"', '""')}"`;
  return rows.map((row) => row.map(quote).join(",")).join("\n");
}

const sum = (items, pick) => items.reduce((total, item) => total + pick(item), 0);

// Tabla del enunciado («datos en vivo»): cada versión solo con las grabaciones hechas con ella
export function liveSet(recordings, version) {
  return recordings.filter((rec) => rec.meta.version === version);
}

// Misma entrada para todas las configuraciones (ablación y barrido): los intentos grabados con la
// versión final, en los que la persona hace el OK antes de cada orden, y todas las sesiones de
// actividad, que valen para cualquier versión. Los intentos grabados sin defensas no tienen OK:
// con una configuración con gesto de activación no darían ningún acierto.
export function ablationSet(recordings) {
  return recordings.filter((rec) => rec.meta.sesion === "actividad" || rec.meta.version === "final");
}

/**
 * Evalúa varias grabaciones con varias configuraciones.
 * @param {ReturnType<typeof parseRecording>[]} recordings  sesiones «intencionados» y «actividad»
 * @param {(string|object)[]} configs  nombres de configs.js o configuraciones ya construidas (con su `name`)
 * @returns {{ table: object[], totals: object[], reproducibility: { name: string, version: string, ok: boolean }[] }}
 */
export function evaluate(recordings, configs) {
  const intentional = recordings.filter((r) => r.meta.sesion !== "actividad");
  const activity = recordings.filter((r) => r.meta.sesion === "actividad");
  const naive = makeConfig("sin-defensas");
  const shadows = new Map(intentional.map((rec) => [rec, replay(rec, naive)]));
  const activityMinutes = sum(activity, (rec) => scoreActivity(rec, []).durationS / 60);

  const table = [];
  const totals = [];
  for (const entry of configs) {
    const config = typeof entry === "string" ? makeConfig(entry) : entry;
    const { name } = config;
    const perType = Object.fromEntries(GESTURE_TYPES.map((type) => [type, { ...emptyScore(), involuntary: 0 }]));
    for (const rec of intentional) {
      for (const [type, s] of Object.entries(scoreIntentional(rec, replay(rec, config), shadows.get(rec)))) {
        if (!perType[type]) continue;
        perType[type].attempts += s.attempts;
        perType[type].hits += s.hits;
        perType[type].reactionsMs.push(...s.reactionsMs);
      }
    }
    for (const rec of activity) {
      for (const e of replay(rec, config)) if (perType[e.type]) perType[e.type].involuntary++;
    }

    for (const { label, types } of TABLE_ROWS) {
      const parts = types.map((type) => perType[type]);
      const reactionMedianMs = median(parts.flatMap((p) => p.reactionsMs));
      table.push({
        config: name,
        label,
        attempts: sum(parts, (p) => p.attempts),
        hits: sum(parts, (p) => p.hits),
        involuntary: sum(parts, (p) => p.involuntary),
        reactionMedianMs,
        bucket: reactionMedianMs === null ? "–" : reactionBucket(reactionMedianMs),
      });
    }

    const all = GESTURE_TYPES.map((type) => perType[type]);
    totals.push({
      config: name,
      attempts: sum(all, (p) => p.attempts),
      hits: sum(all, (p) => p.hits),
      involuntary: sum(GESTURE_TYPES.filter((t) => t !== "activate"), (t) => perType[t].involuntary),
      activations: perType.activate.involuntary,
      reactionMedianMs: median(all.flatMap((p) => p.reactionsMs)),
      activityMinutes,
    });
  }

  const reproducibility = recordings
    .filter((rec) => CONFIG_NAMES.includes(rec.meta.version))
    .map((rec) => ({
      name: `${rec.meta.participante ?? "?"} · ${rec.meta.sesion ?? "?"} · ${rec.meta.version}`,
      version: rec.meta.version,
      ok: sameActions(rec.actions, replay(rec, makeConfig(rec.meta.version))),
    }));

  return { table, totals, reproducibility };
}
