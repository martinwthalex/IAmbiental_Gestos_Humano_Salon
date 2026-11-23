// Grabación de sesiones (solo puntos de la mano, sin imagen) y su repetición.
// Sin DOM: se usa en la página, en la página de repetición y en las pruebas.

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
