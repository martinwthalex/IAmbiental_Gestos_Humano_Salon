// Medidas de la mano a partir de los 21 puntos de MediaPipe Hand Landmarker.
// Sin DOM ni MediaPipe: se prueba con Node (npm test) y se usa igual en la página y en la repetición.
//
// - Forma de la mano: worldLandmarks (metros), dividida por el tamaño de la mano d(0, 9).
//   Así las medidas valen lo mismo cerca y lejos de la cámara y con manos grandes o pequeñas.
// - Posición y movimiento en pantalla: landmarks (normalizados en la imagen), divididos por el
//   tamaño de la mano en la imagen d2D(0, 9).

export const WRIST = 0;
export const THUMB_TIP = 4;
export const MIDDLE_MCP = 9;

// Para cada dedo: MCP (CMC en el pulgar), PIP (MCP en el pulgar), DIP (IP en el pulgar), TIP
export const FINGERS = {
  thumb: [1, 2, 3, 4],
  index: [5, 6, 7, 8],
  middle: [9, 10, 11, 12],
  ring: [13, 14, 15, 16],
  pinky: [17, 18, 19, 20],
};

const LONG_FINGERS = ["index", "middle", "ring", "pinky"];

export function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

export function distance2D(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

// Tamaño de la mano: muñeca – MCP del corazón (0–9), en metros
export function handSize(world) {
  return distance(world[WRIST], world[MIDDLE_MCP]);
}

// Tamaño de la mano en la imagen (coordenadas normalizadas)
export function handSize2D(landmarks) {
  return distance2D(landmarks[WRIST], landmarks[MIDDLE_MCP]);
}

// Distancia relativa al tamaño de la mano; Infinity si la mano es degenerada (nunca cumple un «menor que»)
function ratio(value, size) {
  return size > 0 ? value / size : Infinity;
}

/**
 * Extensión de un dedo largo: d(muñeca, TIP) / d(muñeca, PIP).
 * Estirado, la punta está más lejos de la muñeca que el PIP (> 1); doblado, más cerca (< 1).
 * @param {"index"|"middle"|"ring"|"pinky"} finger
 */
export function fingerExtension(world, finger) {
  const [, pip, , tip] = FINGERS[finger];
  return ratio(distance(world[WRIST], world[tip]), distance(world[WRIST], world[pip]));
}

// Pinza: distancia pulgar–índice (4–8) relativa al tamaño de la mano (como en el Tutorial 4)
export function pinchRatio(world) {
  return ratio(distance(world[THUMB_TIP], world[8]), handSize(world));
}

// Distancia de cada yema a la del pulgar, relativa al tamaño de la mano (pico: todas pequeñas)
export function tipsToThumb(world) {
  const size = handSize(world);
  const out = {};
  for (const finger of LONG_FINGERS) out[finger] = ratio(distance(world[FINGERS[finger][3]], world[THUMB_TIP]), size);
  return out;
}

// Pulgar junto al índice (círculo 👌): distancia mínima de la punta del pulgar al PIP, DIP o punta del
// índice. A 1 m el modelo no ve bien el contacto exacto de las dos puntas (la pinza 4–8 sale ≈ 0,6 en la
// calibración), pero el pulgar sí queda cerca de algún punto del índice.
export function thumbToIndex(world) {
  const tip = world[THUMB_TIP];
  return ratio(Math.min(distance(tip, world[6]), distance(tip, world[7]), distance(tip, world[8])), handSize(world));
}

// Pulgar recogido: distancia de la punta del pulgar al MCP del corazón (el pulgar no tiene PIP)
export function thumbTuck(world) {
  return ratio(distance(world[THUMB_TIP], world[MIDDLE_MCP]), handSize(world));
}

function sub(a, b) {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function cross(a, b) {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
}

/**
 * Orientación de la palma: +1 hacia la cámara, 0 de canto, −1 de dorso.
 * Normal n = (muñeca→MCP índice) × (muñeca→MCP meñique). Con z creciendo hacia el fondo,
 * en la mano derecha con la palma hacia la cámara n.z < 0; en la izquierda el orden de los
 * dedos se invierte y n.z > 0. Por eso el signo depende de la mano.
 * HAY QUE COMPROBARLO con la cámara (panel de medidas), como pide el enunciado.
 */
export function palmFacing(world, handedness) {
  const n = cross(sub(world[5], world[WRIST]), sub(world[17], world[WRIST]));
  const length = Math.hypot(n.x, n.y, n.z);
  if (!(length > 0)) return 0;
  const sign = handedness === "Left" ? 1 : -1;
  return (sign * n.z) / length;
}

// Dedos hacia arriba: componente vertical (hacia arriba) del vector muñeca → MCP del corazón, de −1 a 1
export function fingersUp(world) {
  const v = sub(world[MIDDLE_MCP], world[WRIST]);
  const length = Math.hypot(v.x, v.y, v.z);
  return length > 0 ? -v.y / length : 0;
}

/**
 * Todas las medidas de una mano en un fotograma.
 * @param {{ handedness: string, landmarks: {x,y,z}[], world: {x,y,z}[] }} hand
 */
export function measureHand(hand) {
  const { world, landmarks, handedness } = hand;
  const ext = {};
  for (const finger of LONG_FINGERS) ext[finger] = fingerExtension(world, finger);
  return {
    ext,
    pinch: pinchRatio(world),
    thumbToIndex: thumbToIndex(world),
    tips: tipsToThumb(world),
    thumbTuck: thumbTuck(world),
    facing: palmFacing(world, handedness),
    up: fingersUp(world),
    size2D: handSize2D(landmarks),
    wrist: { x: landmarks[WRIST].x, y: landmarks[WRIST].y },
  };
}
