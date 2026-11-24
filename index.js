// P2 · El mando gestual del salón
// Cámara → HandLandmarker (21 puntos por mano) → recognizeGestures() → acciones sobre el reproductor
// La lógica de los gestos y de las defensas está en módulos sin DOM (se prueban con `npm test`):
//   gestures.js   medidas de la mano relativas a su tamaño
//   configs.js    umbrales, tiempos y defensas de cada versión
//   controller.js activación, gestos y defensas → acciones
//   recording.js  grabación de los puntos (sin imagen) para repetirla en replay.html

// 1. Importar los elementos necesarios para la tarea.
// Versión fijada (nunca @latest): el .mjs y los ficheros .wasm deben ser de la misma versión
import {
  FilesetResolver,
  HandLandmarker,
  DrawingUtils,
} from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.2/vision_bundle.mjs";
import { createController } from "./controller.js";
import { makeConfig } from "./configs.js";
import { frameFromResult, createRecorder, MARK_KEYS } from "./recording.js";

const MEDIAPIPE_VERSION = "1.2.2"; // la misma que en el import de arriba
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`;
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

const statusEl = document.querySelector("#status");
const btnCamera = document.querySelector("#btnCamera");
const video = document.querySelector("#webcam");
const canvas = document.querySelector("#overlay");
const ctx = canvas.getContext("2d");
const player = document.querySelector("#player");
const modeEl = document.querySelector("#mode");
const logBody = document.querySelector("#log tbody");

let handLandmarker;
let delegate;
let drawingUtils;
let lastVideoTime = -1;
let frames = 0;
let fpsStart = performance.now();

function show(message) {
  statusEl.textContent = message;
  console.log(message);
}

function setText(id, text) {
  const el = document.getElementById(id);
  if (el.textContent !== text) el.textContent = text; // solo tocamos el DOM si cambia
}

function environmentReport() {
  const yesNo = (value) => (value ? "sí" : "no");
  return [
    `MediaPipe Tasks Vision ${MEDIAPIPE_VERSION} · delegado: ${delegate}`,
    `Contexto seguro (necesario para la cámara): ${yesNo(window.isSecureContext)}`,
    `WebGPU: ${yesNo("gpu" in navigator)}`,
  ].join("\n");
}

// 2. Crear la tarea (con GPU si se puede; si no, CPU).
// Para comparar, añade ?delegate=cpu a la URL
async function createHandLandmarker() {
  const vision = await FilesetResolver.forVisionTasks(WASM_URL);
  const options = {
    baseOptions: { modelAssetPath: MODEL_URL },
    runningMode: "VIDEO",
    numHands: 2,
  };
  const requested = new URLSearchParams(location.search).get("delegate")?.toUpperCase();
  const candidates = requested === "CPU" ? ["CPU"] : ["GPU", "CPU"];
  for (const candidate of candidates) {
    try {
      options.baseOptions.delegate = candidate;
      handLandmarker = await HandLandmarker.createFromOptions(vision, options);
      delegate = candidate;
      return;
    } catch (error) {
      console.warn(`No se pudo crear la tarea con ${candidate}:`, error);
    }
  }
  throw new Error("No se pudo crear HandLandmarker");
}

// Activar la cámara web y ajustar el canvas a su resolución real
async function startCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("La cámara no está disponible (¿se sirve la página por HTTPS?)");
  }
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
    audio: false,
  });
  video.srcObject = stream;
  await video.play();

  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  drawingUtils = new DrawingUtils(ctx);
}

// 3. Ejecutar la tarea en cada fotograma nuevo
function predictWebcam() {
  // detectForVideo necesita marcas de tiempo crecientes: solo procesamos fotogramas nuevos
  if (video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    const now = performance.now(); // el mismo instante para el modelo, los gestos y la grabación
    const result = handLandmarker.detectForVideo(video, now);
    drawResults(result);
    showResults(result);
    recognizeGestures(result, now);
    countFrame();
  }
  requestAnimationFrame(predictWebcam);
}

// 4. Entender los resultados: tres listas paralelas, una entrada por mano detectada
function showResults(result) {
  setText("numHands", String(result.landmarks.length));
  const text = { Left: "–", Right: "–" };
  result.handedness.forEach((categories, i) => {
    const { categoryName, score } = categories[0]; // "Left" o "Right": la mano de la persona
    const wrist = result.landmarks[i][0]; // punto 0: muñeca, coordenadas normalizadas
    const where = `(${wrist.x.toFixed(2)}, ${wrist.y.toFixed(2)})`;
    text[categoryName] = Math.round(score * 100) + " % · muñeca en " + where;
  });
  setText("leftHand", text.Left);
  setText("rightHand", text.Right);
}

// 5. Utilizar los resultados: dibujar las conexiones entre articulaciones y un círculo en cada punto
function drawResults(result) {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  for (const landmarks of result.landmarks) {
    drawingUtils.drawConnectors(landmarks, HandLandmarker.HAND_CONNECTIONS, {
      color: "#00e0ff",
      lineWidth: 3,
    });
    drawingUtils.drawLandmarks(landmarks, { color: "#ff6f00", lineWidth: 1, radius: 4 });
  }
}

// 6. VUESTRO TRABAJO: de los puntos a los gestos
// Se llama una vez por fotograma con el resultado de HandLandmarker:
//   result.handedness[i][0].categoryName → "Left" o "Right" (la mano de la persona)
//   result.landmarks[i]      → 21 puntos, x e y normalizadas (0–1) en la imagen
//   result.worldLandmarks[i] → los mismos 21 puntos en metros
// Usad las acciones de la sección 7 (seek, changeVolume, closePlayer, togglePause,
// toggleMute) y setMode() para mostrar si el mando está activado.
//
// recognizeGestures() convierte el resultado en un fotograma (redondeado a 4 decimales, igual que en la
// grabación) y lo pasa a dos controladores: el de la versión elegida, que actúa sobre el reproductor, y
// uno «sombra» sin defensas, que solo sirve para medir cuánto retrasan las defensas cada acción.
const GESTURE_NAMES = {
  activate: "Activar (círculo 👌)",
  forward: "Avanzar",
  backward: "Retroceder",
  close: "Cerrar",
  volumeUp: "Subir volumen",
  volumeDown: "Bajar volumen",
  pause: "Pausar / reanudar",
  mute: "Silenciar",
};
const VERSIONS = { final: "Final (con defensas)", "sin-defensas": "Sin defensas (solo los gestos)" };

const requestedVersion = new URLSearchParams(location.search).get("version");
let versionName = requestedVersion in VERSIONS ? requestedVersion : "final";
let controller;
let shadow;
let shadowEvents = []; // { t, type } del controlador sin defensas en los últimos segundos
let lastActionAt = -Infinity;
let recorder = null;
let lastMeasuresAt = -Infinity;

function setVersion(name) {
  versionName = name;
  controller = createController(makeConfig(name));
  shadow = createController(makeConfig("sin-defensas"));
  shadowEvents = [];
  document.querySelector("#version").value = name;
  setText("versionName", VERSIONS[name]);
  // Estado inicial del mando, antes del primer fotograma de la cámara
  setMode(name === "final" ? "Mando en reposo" : "Sin defensas: siempre escucha", name !== "final");
  const url = new URL(location.href);
  url.searchParams.set("version", name);
  history.replaceState(null, "", url);
}

function recognizeGestures(result, now) {
  const frame = frameFromResult(result);
  const out = controller.update(frame, now);

  // Tiempo de reacción: desde que la versión sin defensas habría reconocido el gesto hasta la acción
  for (const action of shadow.update(frame, now).actions) shadowEvents.push({ t: now, type: action.type });
  shadowEvents = shadowEvents.filter((e) => e.t >= now - 3000);

  for (const action of out.actions) {
    runAction(action);
    recorder?.addAction(now, action.type, action.arg);
    const onset = shadowEvents.find((e) => e.type === action.type && e.t > lastActionAt);
    setText("reaction", onset ? `${Math.round(now - onset.t)} ms (${GESTURE_NAMES[action.type]})` : "–");
    lastActionAt = now;
  }
  recorder?.addFrame(now, frame);

  setMode(out.mode.label, out.mode.active);
  showFeedback(out);
  if (now - lastMeasuresAt > 200) {
    lastMeasuresAt = now;
    showMeasures(out);
  }
}

function runAction({ type, arg }) {
  switch (type) {
    case "activate":
      logAction("activar mando", versionName === "final" ? "escucha 20 s" : "sin efecto en esta versión");
      break;
    case "forward":
    case "backward":
      seek(arg);
      break;
    case "volumeUp":
    case "volumeDown":
      changeVolume(arg);
      break;
    case "close":
      closePlayer();
      break;
    case "pause":
      togglePause();
      break;
    case "mute":
      toggleMute();
      break;
  }
}

// Retroalimentación anticipada: el gesto que se está reconociendo y cuánto falta para que actúe
function showFeedback({ feedback, candidates }) {
  let text = "–";
  if (feedback.gesture) text = `${GESTURE_NAMES[feedback.gesture]}…`;
  else if (candidates.includes("swipePose")) text = "Mano lista: desliza a un lado";
  else if (candidates.includes("volumePose")) text = "Volumen: sube o baja la mano derecha";
  setText("feedback", text);
  document.querySelector("#feedbackBar").value = feedback.progress;
}

// Panel de calibración: las medidas de cada mano, para fijar los umbrales mirando los valores
function showMeasures({ measures, candidates, motion }) {
  const n = (v) => (Number.isFinite(v) ? v.toFixed(2) : "∞");
  const hand = (m) =>
    m
      ? [
          `  extensión  índice ${n(m.ext.index)}  corazón ${n(m.ext.middle)}  anular ${n(m.ext.ring)}  meñique ${n(m.ext.pinky)}`,
          `  pulgar→índice ${n(m.thumbToIndex)}   pinza ${n(m.pinch)}   yemas→pulgar ${n(m.tips.index)} / ${n(m.tips.middle)} / ${n(m.tips.ring)} / ${n(m.tips.pinky)}   pulgar recogido ${n(m.thumbTuck)}`,
          `  palma hacia la cámara ${n(m.facing)}   dedos hacia arriba ${n(m.up)}   tamaño en imagen ${n(m.size2D)}`,
        ].join("\n")
      : "  –";
  setText(
    "measures",
    [
      "Mano derecha",
      hand(measures.Right),
      "Mano izquierda",
      hand(measures.Left),
      `Desplazamiento de la muñeca derecha  dx ${n(motion.dx)}  dy ${n(motion.dy)}  (tamaños de mano)`,
      `Formas reconocidas: ${candidates.join(", ") || "ninguna"}`,
    ].join("\n"),
  );
}

// (De la plantilla; el controlador elige cada mano por su etiqueta y su confianza.)
// Devuelve { landmarks, world } de la mano pedida ("Left" o "Right"), o null si no está
function findHand(result, name) {
  const i = result.handedness.findIndex((categories) => categories[0].categoryName === name);
  return i < 0 ? null : { landmarks: result.landmarks[i], world: result.worldLandmarks[i] };
}

// Distancia entre dos puntos 3D
function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

// Muestra el estado del mando (por ejemplo, "Mando activado: 3 s")
function setMode(text, active) {
  setText("mode", text);
  modeEl.classList.toggle("active", Boolean(active));
}

// 7. Acciones sobre el reproductor (ya implementadas; cada una queda en el registro)
function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function seek(seconds) {
  const end = Number.isFinite(player.duration) ? player.duration : Infinity; // aún sin cargar
  player.currentTime = clamp(player.currentTime + seconds, 0, end);
  logAction(seconds > 0 ? "avanzar" : "retroceder", `${seconds} s → ${player.currentTime.toFixed(1)} s`);
}

function changeVolume(delta) {
  player.volume = clamp(player.volume + delta, 0, 1);
  logAction(delta > 0 ? "subir volumen" : "bajar volumen", `volumen ${player.volume.toFixed(2)}`);
}

function closePlayer() {
  player.pause();
  player.hidden = true;
  logAction("cerrar", "");
}

function togglePause() {
  if (player.paused) player.play();
  else player.pause();
  logAction(player.paused ? "pausar" : "reanudar", "");
}

function toggleMute() {
  player.muted = !player.muted;
  logAction(player.muted ? "silenciar" : "quitar silencio", "");
}

// Registro de acciones: tiempo desde que se cargó la página, acción y detalle
const logRows = [];

function logAction(action, detail) {
  const row = [(performance.now() / 1000).toFixed(2), action, detail];
  logRows.push(row);
  const tr = document.createElement("tr");
  for (const value of row) {
    const td = document.createElement("td");
    td.textContent = value;
    tr.append(td);
  }
  logBody.prepend(tr); // la acción más reciente, arriba
}

function downloadLog() {
  const quote = (value) => `"${String(value).replaceAll('"', '""')}"`;
  const lines = [["tiempo_s", "accion", "detalle"], ...logRows].map((row) => row.map(quote).join(","));
  const blob = new Blob([lines.join("\n")], { type: "text/csv" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "registro-acciones.csv";
  link.click();
  URL.revokeObjectURL(link.href);
}

document.querySelector("#btnDownload").addEventListener("click", downloadLog);
document.querySelector("#btnClear").addEventListener("click", () => {
  logRows.length = 0;
  logBody.replaceChildren();
});

// 8. Evaluación: versión, reabrir el vídeo, grabación (solo puntos, sin imagen) y marcas de los intentos
const versionSelect = document.querySelector("#version");
const recSession = document.querySelector("#recSession");
const btnRecord = document.querySelector("#btnRecord");
const ACTIVITY_MS = 180_000; // la sesión de actividad normal dura 3 minutos
let recStart = 0;
let recTicker = null;
let recName = "";
const markCounts = {};

function downloadFile(name, text, type) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type }));
  link.download = name;
  link.click();
  URL.revokeObjectURL(link.href);
}

const formatTime = (ms) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

function startRecording() {
  if (!video.srcObject) {
    setText("recStatus", "Activa la cámara antes de grabar");
    return;
  }
  const participante = document.querySelector("#recParticipant").value.trim() || "P";
  const sesion = recSession.value;
  recorder = createRecorder({
    participante,
    sesion,
    version: versionName,
    distancia_m: Number(document.querySelector("#recDistance").value),
    fecha: new Date().toISOString(),
    delegado: delegate,
  });
  recName = `grabacion-${participante.replace(/[^\w-]+/g, "_")}-${sesion}-${versionName}.json`;
  recStart = performance.now();
  for (const key of Object.keys(markCounts)) delete markCounts[key];
  updateMarkButtons();
  versionSelect.disabled = true;
  recSession.disabled = true;
  btnRecord.textContent = "Parar y descargar";
  recTicker = setInterval(updateRecStatus, 250);
  updateRecStatus();
}

function updateRecStatus() {
  const elapsed = performance.now() - recStart;
  if (recSession.value === "actividad" && elapsed >= ACTIVITY_MS) {
    stopRecording();
    return;
  }
  const rest = recSession.value === "actividad" ? ` · quedan ${formatTime(ACTIVITY_MS - elapsed)}` : "";
  setText("recStatus", `● Grabando ${formatTime(elapsed)} · ${recorder.frameCount} fotogramas${rest}`);
}

function stopRecording() {
  clearInterval(recTicker);
  const frames = recorder.frameCount;
  downloadFile(recName, JSON.stringify(recorder.toJSON()), "application/json");
  recorder = null;
  versionSelect.disabled = false;
  recSession.disabled = false;
  btnRecord.textContent = "Grabar";
  setText("recStatus", `Guardado ${recName} (${frames} fotogramas)`);
}

function addMark(gesture) {
  if (!recorder) {
    setText("recStatus", "Pulsa «Grabar» antes de marcar intentos");
    return;
  }
  recorder.addMark(performance.now(), gesture);
  markCounts[gesture] = (markCounts[gesture] ?? 0) + 1;
  updateMarkButtons();
}

function updateMarkButtons() {
  for (const button of document.querySelectorAll("#marks button")) {
    button.querySelector(".count").textContent = String(markCounts[button.dataset.gesture] ?? 0);
  }
}

for (const [key, gesture] of Object.entries(MARK_KEYS)) {
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.gesture = gesture;
  button.innerHTML = `<kbd>${key}</kbd> ${GESTURE_NAMES[gesture]} <span class="count">0</span>`;
  button.addEventListener("click", () => addMark(gesture));
  document.querySelector("#marks").append(button);
}

document.addEventListener("keydown", (event) => {
  if (event.target.closest("input, select, textarea") || event.ctrlKey || event.metaKey || event.altKey) return;
  const gesture = MARK_KEYS[event.key];
  if (gesture) addMark(gesture);
});

btnRecord.addEventListener("click", () => (recorder ? stopRecording() : startRecording()));
versionSelect.addEventListener("change", () => setVersion(versionSelect.value));
// closePlayer() oculta el reproductor y la plantilla no trae cómo volver a mostrarlo:
// este botón permite encadenar los 10 intentos de «cerrar». No es un gesto ni entra en el registro.
document.querySelector("#btnReopen").addEventListener("click", () => {
  player.hidden = false;
});
setVersion(versionName);

function countFrame() {
  frames++;
  const elapsed = performance.now() - fpsStart;
  if (elapsed >= 1000) {
    setText("fps", (frames / (elapsed / 1000)).toFixed(1));
    frames = 0;
    fpsStart = performance.now();
  }
}

async function app() {
  await createHandLandmarker();
  show(environmentReport());
  btnCamera.disabled = false;
  btnCamera.addEventListener("click", async () => {
    btnCamera.disabled = true;
    try {
      await startCamera();
      btnCamera.hidden = true;
      requestAnimationFrame(predictWebcam);
    } catch (error) {
      console.error(error);
      show(`Error con la cámara: ${error.message}`);
      btnCamera.disabled = false;
    }
  });
}

try {
  await app();
} catch (error) {
  console.error(error);
  show(`Error: ${error.message}`);
}
