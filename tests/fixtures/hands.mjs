// Manos sintéticas para las pruebas (no se usan en la página).
//
// Ejes como en MediaPipe: x hacia la derecha de la imagen (sin espejo), y hacia abajo y z alejándose
// de la cámara (más pequeña = más cerca). Mano derecha canónica: palma hacia la cámara, dedos
// hacia arriba (−y), muñeca en el origen. Con la palma hacia la cámara, el pulgar y el MCP
// del índice de la mano derecha quedan a +x y el meñique a −x (la persona está de frente).

const p = (x, y, z = 0) => ({ x, y, z });

// MCP de cada dedo (índice, corazón, anular, meñique)
const MCP = { 5: p(0.03, -0.08), 9: p(0.01, -0.08), 13: p(-0.01, -0.08), 17: p(-0.03, -0.07) };

// Dedo estirado: PIP, DIP y TIP en línea hacia −y
function extended(mcp) {
  return [p(mcp.x, mcp.y - 0.035), p(mcp.x, mcp.y - 0.06), p(mcp.x, mcp.y - 0.08)];
}

// Dedo doblado hacia la palma (hacia la cámara, −z): la punta queda más cerca de la muñeca que el PIP
function curled(mcp) {
  return [p(mcp.x, mcp.y - 0.03, -0.01), p(mcp.x, mcp.y - 0.015, -0.035), p(mcp.x, mcp.y + 0.01, -0.03)];
}

const THUMB = {
  spread: [p(0.02, -0.02), p(0.045, -0.035), p(0.07, -0.05), p(0.09, -0.065)],
  tucked: [p(0.02, -0.02), p(0.04, -0.04, -0.01), p(0.03, -0.07, -0.03), p(0.005, -0.09, -0.04)],
  ok: [p(0.02, -0.02), p(0.045, -0.04), p(0.06, -0.07, -0.015), p(0.06, -0.1, -0.03)],
  beak: [p(0.02, -0.02), p(0.035, -0.05, -0.02), p(0.025, -0.09, -0.04), p(0, -0.13, -0.05)],
};

// Pico: las yemas se juntan con la del pulgar delante de la palma, con los dedos casi rectos
const BEAK = {
  5: [p(0.025, -0.11, -0.02), p(0.018, -0.123, -0.035), p(0.01, -0.135, -0.05)],
  9: [p(0.008, -0.115, -0.02), p(0.004, -0.128, -0.035), p(0, -0.14, -0.05)],
  13: [p(-0.008, -0.11, -0.02), p(-0.008, -0.123, -0.035), p(-0.008, -0.135, -0.05)],
  17: [p(-0.022, -0.1, -0.02), p(-0.018, -0.113, -0.033), p(-0.015, -0.125, -0.045)],
};

// Signo OK: el índice forma un círculo con el pulgar
const OK_INDEX = [p(0.035, -0.11, -0.01), p(0.045, -0.12, -0.03), p(0.055, -0.105, -0.035)];

// Círculo «real» a 1 m (como en la calibración): índice medio doblado y la punta del pulgar junto a su
// DIP, pero lejos de su punta (pinza 4–8 ≈ 0,58, muy por encima del umbral clásico de 0,30)
const OK_LOOSE_INDEX = [p(0.035, -0.11, -0.01), p(0.045, -0.125, -0.03), p(0.04, -0.1, -0.06)];
const OK_LOOSE_THUMB = [p(0.02, -0.02), p(0.045, -0.04), p(0.06, -0.07, -0.01), p(0.065, -0.1, -0.02)];

function canonical(shape) {
  const fingerShape = {
    open: { 5: "ext", 9: "ext", 13: "ext", 17: "ext", thumb: "spread" },
    fist: { 5: "curl", 9: "curl", 13: "curl", 17: "curl", thumb: "tucked" },
    pointer: { 5: "ext", 9: "curl", 13: "curl", 17: "curl", thumb: "tucked" },
    ok: { 5: "ok", 9: "ext", 13: "ext", 17: "ext", thumb: "ok" },
    okLoose: { 5: "okLoose", 9: "ext", 13: "ext", 17: "ext", thumb: "okLoose" },
    beak: { 5: "beak", 9: "beak", 13: "beak", 17: "beak", thumb: "beak" },
  }[shape];
  if (!fingerShape) throw new Error(`Forma desconocida: ${shape}`);

  const hand = Array(21);
  hand[0] = p(0, 0);
  (fingerShape.thumb === "okLoose" ? OK_LOOSE_THUMB : THUMB[fingerShape.thumb]).forEach((pt, k) => (hand[1 + k] = pt));
  for (const mcp of [5, 9, 13, 17]) {
    hand[mcp] = MCP[mcp];
    const kind = fingerShape[mcp];
    const rest = {
      ext: () => extended(MCP[mcp]),
      curl: () => curled(MCP[mcp]),
      ok: () => OK_INDEX,
      okLoose: () => OK_LOOSE_INDEX,
      beak: () => BEAK[mcp],
    }[kind]();
    rest.forEach((pt, k) => (hand[mcp + 1 + k] = pt));
  }
  return hand;
}

// Giro sobre el eje y (palma de frente → de canto → de dorso)
function rotateY(pt, degrees) {
  const a = (degrees * Math.PI) / 180;
  return p(pt.x * Math.cos(a) + pt.z * Math.sin(a), pt.y, -pt.x * Math.sin(a) + pt.z * Math.cos(a));
}

// Giro sobre el eje z (dedos hacia arriba → dedos horizontales)
function rotateZ(pt, degrees) {
  const a = (degrees * Math.PI) / 180;
  return p(pt.x * Math.cos(a) - pt.y * Math.sin(a), pt.x * Math.sin(a) + pt.y * Math.cos(a), pt.z);
}

/**
 * @param {{ shape: "open"|"fist"|"ok"|"beak"|"pointer", handedness?: "Left"|"Right",
 *           facing?: "camera"|"back"|"edge", up?: boolean, at?: {x:number,y:number},
 *           scale2D?: number, score?: number }} opts
 * @returns {{ handedness: string, score: number, landmarks: {x,y,z}[], world: {x,y,z}[] }}
 */
export function makeHand({
  shape,
  handedness = "Right",
  facing = "camera",
  up = true,
  at = { x: 0.5, y: 0.5 },
  scale2D = 0.1,
  score = 0.95,
} = {}) {
  const turn = { camera: 0, edge: 90, back: 180 }[facing];
  let world = canonical(shape).map((pt) => rotateY(pt, turn));
  if (!up) world = world.map((pt) => rotateZ(pt, 90));
  if (handedness === "Left") world = world.map((pt) => p(-pt.x, pt.y, pt.z));

  const size2D = Math.hypot(world[9].x - world[0].x, world[9].y - world[0].y);
  const k = scale2D / size2D;
  const landmarks = world.map((pt) => p(at.x + pt.x * k, at.y + pt.y * k, pt.z));
  return { handedness, score, landmarks, world };
}

/**
 * Secuencia de fotogramas a `fps` durante `durationMs`, empezando en `startMs`.
 * @param {(now: number, i: number) => {hands: object[]}} fn  fotograma para cada instante
 * @returns {{ now: number, frame: {hands: object[]} }[]}
 */
export function sequence(fps, durationMs, fn, startMs = 0) {
  const n = Math.round((durationMs * fps) / 1000);
  return Array.from({ length: n }, (_, i) => {
    const now = startMs + (i * 1000) / fps;
    return { now, frame: fn(now, i) };
  });
}
