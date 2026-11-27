// Configuración del mando: umbrales, tiempos y defensas activadas.
// Los umbrales son valores de partida: se calibran con el panel «Medidas (calibración)» de la página.

// Defensas contra el problema de Midas; cada una se puede apagar por separado (ablación)
export const DEFENSES = ["activation", "hold", "hysteresis", "cooldown", "handConfidence", "exclusion", "stillness"];

// Pares { enter, exit }: con histéresis se entra con un umbral y se sale con otro.
// Sin histéresis se usa un único umbral, (enter + exit) / 2.
export const PARAMS = {
  ext: {
    extended: { enter: 1.2, exit: 1.05 }, // d(muñeca, punta) / d(muñeca, PIP) por encima → dedo estirado
    curled: { enter: 0.95, exit: 1.05 }, // por debajo → dedo doblado
  },
  pinch: { enter: 0.3, exit: 0.45 }, // pinza pulgar–índice (4–8): una mano con pinza no es «mano abierta»
  // Círculo (calibrado con grabaciones a 1 m): índice medio doblado y pulgar junto al índice
  okIndexBent: { enter: 1.12, exit: 1.18 }, // extensión del índice por debajo (en el círculo ≈ 1,00; abierto ≈ 1,30)
  thumbToIndex: { enter: 0.65, exit: 0.75 }, // punta del pulgar al PIP/DIP/punta del índice (en el círculo ≈ 0,49)
  tips: { enter: 0.65, exit: 0.8 }, // media de las yemas de índice, corazón y anular al pulgar (pico; calibrado a 1 m: mediana 0,50)
  pinkyTip: { enter: 0.9, exit: 1.05 }, // yema del meñique al pulgar (pico; calibrado a 1 m: mediana 0,68)
  thumbTuck: { enter: 0.9, exit: 1.05 }, // punta del pulgar al MCP del corazón (puño)
  facing: { enter: 0.6, exit: 0.4 }, // palma hacia la cámara (+1) / de canto (0) / de dorso (−1)
  up: { enter: 0.6, exit: 0.45 }, // dedos hacia arriba

  // Tiempo mínimo (defensa «hold»), en ms. pose: postura estable antes de un gesto dinámico
  holdMs: { activate: 800, close: 600, pause: 600, mute: 500, pose: 300 }, // pose: 300 tras la calibración
  activationWindowMs: 20000, // cuánto escucha el mando tras el OK (cada orden lo renueva)
  cooldownMs: 800, // tras una orden, ninguna otra durante este tiempo
  oppositeLockMs: 1000, // tras deslizar o mover el volumen, la dirección contraria espera esto
  minScore: 0.8, // confianza mínima de handedness
  lostGraceMs: 250, // gestos dinámicos: hueco de detección tolerado (en la calibración, hasta 230 ms al deslizar)
  stillSpeed: 1.5, // quietud: velocidad de la muñeca por debajo de esto (tamaños de mano por segundo)
  stillWindowMs: 200,

  // Gestos dinámicos: desplazamiento de la muñeca en una ventana, en tamaños de mano (size2D)
  swipe: { windowMs: 350, minDisp: 1.2, seekS: 10 },
  volume: { windowMs: 400, minDisp: 1.0, step: 0.1 }, // minDisp calibrado a 1 m (antes 0,8)
};

export const CONFIG_NAMES = ["sin-defensas", "final", ...DEFENSES.map((d) => `final-sin-${d}`)];

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function deepMerge(base, overrides) {
  const out = structuredClone(base);
  for (const [key, value] of Object.entries(overrides)) {
    out[key] = isObject(value) && isObject(out[key]) ? deepMerge(out[key], value) : value;
  }
  return out;
}

/**
 * @param {string} name  "sin-defensas", "final" o "final-sin-<defensa>"
 * @param {object} overrides  cambios sobre PARAMS (se mezclan en profundidad)
 * @returns {{ name: string, defenses: Record<string, boolean>, params: typeof PARAMS }}
 */
export function makeConfig(name, overrides = {}) {
  if (!CONFIG_NAMES.includes(name)) throw new Error(`Configuración desconocida: ${name}`);
  const without = name.startsWith("final-sin-") ? name.slice("final-sin-".length) : null;
  const defenses = {};
  for (const d of DEFENSES) defenses[d] = name !== "sin-defensas" && d !== without;
  return { name, defenses, params: deepMerge(PARAMS, overrides) };
}
