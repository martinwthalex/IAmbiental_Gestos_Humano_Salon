// Grabaciones sintéticas hechas igual que en la página: resultado de MediaPipe → frameFromResult →
// controlador de la versión de la grabación → acciones y fotogramas al grabador.
import { sequence } from "./hands.mjs";
import { createController } from "../../controller.js";
import { makeConfig } from "../../configs.js";
import { frameFromResult, createRecorder } from "../../recording.js";

// Lista de manos → resultado con la forma de HandLandmarkerResult
export function toResult(hands) {
  return {
    handedness: hands.map((h) => [{ categoryName: h.handedness, score: h.score, index: 0, displayName: h.handedness }]),
    landmarks: hands.map((h) => h.landmarks),
    worldLandmarks: hands.map((h) => h.world),
  };
}

/**
 * @param {{ meta: object, segments: { ms: number, hands: (t: number) => object[], mark?: string }[], fps?: number }} opts
 *   meta.version es la versión con la que se «graba» en vivo. mark: marca al empezar el tramo.
 * @returns {object} el JSON del grabador (formato 1)
 */
export function makeRecording({ meta, segments, fps = 30 }) {
  const recorder = createRecorder(meta);
  const controller = createController(makeConfig(meta.version));
  let start = 0;
  for (const { ms, hands, mark } of segments) {
    if (mark) recorder.addMark(start, mark);
    for (const { now, frame } of sequence(fps, ms, (t) => frameFromResult(toResult(hands(t))), start)) {
      for (const a of controller.update(frame, now).actions) recorder.addAction(now, a.type, a.arg);
      recorder.addFrame(now, frame);
    }
    start += ms;
  }
  return JSON.parse(JSON.stringify(recorder.toJSON())); // como si se descargara y se volviera a cargar
}
