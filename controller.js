// Controlador del mando gestual: de las manos de cada fotograma a las acciones sobre el reproductor.
// Sin DOM ni reloj: el instante llega como parámetro (ms), así que la misma secuencia de fotogramas
// produce siempre las mismas acciones. Lo usan la página (en vivo) y la repetición de grabaciones.

import { measureHand } from "./gestures.js";

const LONG_FINGERS = ["index", "middle", "ring", "pinky"];

// Gestos estáticos: forma → tipo de acción
const STATIC = { ok: "activate", fist: "close", beak: "mute", pause: "pause" };

// Gestos dinámicos: postura + desplazamiento de la muñeca derecha en una ventana de tiempo.
// Los datos no están en espejo: si la persona mueve la mano hacia SU derecha, la x de la imagen
// disminuye (dx < 0) → avanzar. Subir la mano hace disminuir la y (dy < 0) → subir el volumen.
const DYNAMIC = [
  { pose: "swipePose", axis: "x", params: "swipe", neg: "forward", pos: "backward", amount: (p) => p.swipe.seekS },
  { pose: "volumePose", axis: "y", params: "volume", neg: "volumeUp", pos: "volumeDown", amount: (p) => p.volume.step },
];

// Umbral con histéresis. below = true: el rasgo está activo por debajo del umbral.
class Hyst {
  constructor({ enter, exit }, below, enabled) {
    Object.assign(this, { enter, exit, below, enabled, on: false });
  }

  update(value) {
    const { enter, exit, below } = this;
    if (!this.enabled) {
      const single = (enter + exit) / 2;
      this.on = below ? value < single : value > single;
    } else if (!this.on) {
      this.on = below ? value < enter : value > enter;
    } else {
      this.on = below ? value <= exit : value >= exit;
    }
    return this.on;
  }
}

// Estado de una mano (rol "Right" o "Left"): rasgos con histéresis e historial de la muñeca
function createRole(params, hysteresis) {
  const h = (pair, below) => new Hyst(pair, below, hysteresis);
  const perFinger = (pair, below) => Object.fromEntries(LONG_FINGERS.map((f) => [f, h(pair, below)]));
  return {
    hyst: {
      extended: perFinger(params.ext.extended, false),
      curled: perFinger(params.ext.curled, true),
      pinch: h(params.pinch, true),
      indexBent: h(params.okIndexBent, true),
      thumbToIndex: h(params.thumbToIndex, true),
      tips: h(params.tips, true),
      pinkyTip: h(params.pinkyTip, true),
      thumbTuck: h(params.thumbTuck, true),
      facing: h(params.facing, false),
      up: h(params.up, false),
    },
    history: [], // { t, x, y, size2D } de la muñeca (landmarks)
  };
}

// Rasgos booleanos de una mano en este fotograma
function features(role, m) {
  const { hyst } = role;
  const extended = {};
  const curled = {};
  for (const f of LONG_FINGERS) {
    extended[f] = hyst.extended[f].update(m.ext[f]);
    curled[f] = hyst.curled[f].update(m.ext[f]);
  }
  return {
    extended,
    curled,
    pinch: hyst.pinch.update(m.pinch),
    indexBent: hyst.indexBent.update(m.ext.index),
    thumbNearIndex: hyst.thumbToIndex.update(m.thumbToIndex),
    tipsTogether: hyst.tips.update((m.tips.index + m.tips.middle + m.tips.ring) / 3),
    pinkyNear: hyst.pinkyTip.update(m.tips.pinky),
    thumbTucked: hyst.thumbTuck.update(m.thumbTuck),
    facing: hyst.facing.update(m.facing),
    up: hyst.up.update(m.up),
  };
}

// Formas de la mano a partir de los rasgos
const fourExtended = (F) => LONG_FINGERS.every((f) => F.extended[f]);
const openHand = (F) => fourExtended(F) && !F.tipsTogether && !F.pinch;
const palm = (F) => openHand(F) && F.facing; // mano abierta con la palma hacia la cámara
const openUp = (F) => openHand(F) && F.up; // mano abierta con los dedos hacia arriba
const pointer = (F) => F.extended.index && F.curled.middle && F.curled.ring && F.curled.pinky;
// Círculo 👌: índice medio doblado con el pulgar junto a él y los otros tres dedos estirados
const okSign = (F) =>
  F.indexBent && F.thumbNearIndex && F.extended.middle && F.extended.ring && F.extended.pinky && !F.tipsTogether;
const fist = (F) => LONG_FINGERS.every((f) => F.curled[f]) && F.thumbTucked;
const beak = (F) => F.tipsTogether && F.pinkyNear && !F.curled.index && !F.curled.middle && !F.curled.ring;

/**
 * @param {{ name: string, defenses: Record<string, boolean>, params: object }} config  (configs.js)
 */
export function createController(config) {
  const D = config.defenses;
  const P = config.params;
  let roles;
  let timers;
  let poses;
  let lockUntil;
  let activeUntil;
  let cooldownUntil;

  function reset() {
    roles = { Right: null, Left: null };
    timers = Object.fromEntries(Object.keys(STATIC).map((shape) => [shape, { state: "idle", since: 0 }]));
    poses = Object.fromEntries(DYNAMIC.map((g) => [g.pose, { since: null, prev: { neg: false, pos: false } }]));
    lockUntil = {}; // antirrebote: instante hasta el que cada tipo de acción dinámica está bloqueado
    activeUntil = -Infinity;
    cooldownUntil = -Infinity;
  }
  reset();

  // La mano con esa etiqueta y mayor confianza (con la defensa, solo si llega al mínimo)
  function pick(hands, label) {
    let best = null;
    for (const hand of hands) {
      if (hand.handedness !== label) continue;
      if (D.handConfidence && !(hand.score >= P.minScore)) continue;
      if (!best || hand.score > best.score) best = hand;
    }
    return best;
  }

  // Velocidad de la muñeca en tamaños de mano por segundo, en la ventana de quietud
  function speed(role, now) {
    const { history } = role;
    const current = history.at(-1);
    const oldest = history.find((s) => s.t >= now - P.stillWindowMs) ?? current;
    const dt = (current.t - oldest.t) / 1000;
    if (!(dt > 0) || !(current.size2D > 0)) return 0;
    return Math.hypot(current.x - oldest.x, current.y - oldest.y) / current.size2D / dt;
  }

  // Desplazamiento de la muñeca en un eje durante la ventana, en tamaños de mano
  function displacement(role, now, windowMs, axis) {
    const { history } = role;
    const current = history.at(-1);
    const oldest = history.find((s) => s.t >= now - windowMs) ?? current;
    return current.size2D > 0 ? (current[axis] - oldest[axis]) / current.size2D : 0;
  }

  function modeOf(now) {
    if (!D.activation) {
      const none = Object.values(D).every((on) => !on);
      return {
        active: true,
        remainingMs: Infinity,
        label: none ? "Sin defensas: siempre escucha" : "Siempre escucha (sin gesto de activación)",
      };
    }
    const remainingMs = Math.max(0, activeUntil - now);
    const active = remainingMs > 0;
    return { active, remainingMs, label: active ? `Mando activado: ${Math.ceil(remainingMs / 1000)} s` : "Mando en reposo" };
  }

  /**
   * @param {{ hands: { handedness: string, score: number, landmarks: object[], world: object[] }[] }} frame
   * @param {number} now  instante del fotograma en ms
   */
  function update(frame, now) {
    const actions = [];
    const measures = { Right: null, Left: null };
    const F = { Right: null, Left: null };

    const lost = { Right: false, Left: false }; // mano perdida hace poco (dentro de la gracia)
    for (const label of ["Right", "Left"]) {
      const hand = pick(frame.hands ?? [], label);
      if (!hand) {
        // En un movimiento rápido MediaPipe pierde la mano unos fotogramas (77–230 ms en la calibración):
        // durante la gracia se conservan el historial y la postura de los gestos dinámicos.
        if (roles[label] && now - roles[label].lastSeen <= P.lostGraceMs) lost[label] = true;
        else roles[label] = null; // mano perdida: rasgos e historial vuelven a empezar
        continue;
      }
      roles[label] ??= createRole(P, D.hysteresis);
      roles[label].lastSeen = now;
      const m = measureHand(hand);
      measures[label] = m;
      F[label] = features(roles[label], m);
      const { history } = roles[label];
      history.push({ t: now, x: m.wrist.x, y: m.wrist.y, size2D: m.size2D });
      while (history.length && history[0].t < now - 1000) history.shift();
    }

    const R = F.Right;
    const Lf = F.Left;
    const leftPalm = Boolean(Lf && palm(Lf));
    const shapes = {
      ok: Boolean(R && okSign(R)),
      fist: Boolean(R && fist(R)),
      beak: Boolean(R && beak(R)),
      pause: Boolean(R && palm(R) && leftPalm),
      volumePose: Boolean(R && pointer(R) && leftPalm),
      swipePose: Boolean(R && openUp(R) && (!D.exclusion || !leftPalm)),
    };
    const candidates = Object.keys(shapes).filter((s) => shapes[s]);
    const excluded = D.exclusion && candidates.length > 1;

    // Ejecuta la orden si las defensas lo permiten; devuelve si se ha ejecutado
    function fire(type, arg = null) {
      if (type === "activate") {
        if (D.activation) activeUntil = now + P.activationWindowMs;
        actions.push({ type, arg });
        return true;
      }
      if (D.activation && now >= activeUntil) return false; // mando en reposo
      if (D.cooldown && (now < cooldownUntil || now < (lockUntil[type] ?? -Infinity))) return false; // espera
      actions.push({ type, arg });
      if (D.cooldown) cooldownUntil = now + P.cooldownMs;
      if (D.activation) activeUntil = type === "close" ? now : now + P.activationWindowMs;
      return true;
    }

    let feedback = { gesture: null, progress: 0 };

    // Gestos estáticos: forma mantenida (y quieta) durante el tiempo mínimo, por flanco
    for (const [shape, type] of Object.entries(STATIC)) {
      let cond = shapes[shape] && !excluded;
      if (cond && D.stillness) {
        cond = speed(roles.Right, now) < P.stillSpeed && (shape !== "pause" || speed(roles.Left, now) < P.stillSpeed);
      }
      const timer = timers[shape];
      if (!cond) {
        timer.state = "idle";
        continue;
      }
      if (timer.state === "idle") {
        timer.state = "holding";
        timer.since = now;
      }
      if (timer.state !== "holding") continue;
      const hold = D.hold ? P.holdMs[type] : 0;
      if (now - timer.since >= hold) {
        timer.state = "fired"; // hay que soltar el gesto para repetirlo
        fire(type);
      } else {
        const progress = (now - timer.since) / hold;
        if (progress >= feedback.progress) feedback = { gesture: type, progress };
      }
    }

    // Gestos dinámicos: postura estable y desplazamiento rápido, por flanco y en cada dirección
    for (const g of DYNAMIC) {
      const state = poses[g.pose];
      if (!shapes[g.pose] && lost.Right) continue; // hueco breve de detección: se espera a que vuelva la mano
      if (!shapes[g.pose] || excluded) {
        state.since = null;
        state.prev = { neg: false, pos: false };
        continue;
      }
      state.since ??= now;
      const { windowMs, minDisp } = P[g.params];
      const disp = displacement(roles.Right, now, windowMs, g.axis);
      const stable = !D.hold || now - state.since >= P.holdMs.pose;
      for (const [dir, type, opposite, sign] of [
        ["neg", g.neg, g.pos, -1],
        ["pos", g.pos, g.neg, 1],
      ]) {
        const cond = sign * disp > minDisp;
        if (cond && !state.prev[dir] && stable && fire(type, -sign * g.amount(P))) {
          if (D.cooldown) lockUntil[opposite] = now + P.oppositeLockMs; // la vuelta de la mano no cuenta
        }
        state.prev[dir] = cond; // un flanco que no se ejecuta se consume: hay que repetir el gesto
      }
    }

    // Desplazamiento actual de la muñeca derecha (para calibrar minDisp en el panel de medidas)
    const motion = roles.Right
      ? {
          dx: displacement(roles.Right, now, P.swipe.windowMs, "x"),
          dy: displacement(roles.Right, now, P.volume.windowMs, "y"),
        }
      : { dx: 0, dy: 0 };

    return { actions, mode: modeOf(now), feedback, candidates, measures, motion };
  }

  return { update, reset, config };
}
