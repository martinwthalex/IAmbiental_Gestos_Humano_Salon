# Mando gestual del salón · Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mando gestual para el reproductor de la plantilla P2 (activación OK, 3 gestos del estudio, dos palmas = pausa, pico = silencio) con 7 defensas activables y una herramienta de grabación y repetición que mide aciertos, involuntarias y reacción en ms.

**Architecture:** La plantilla se conserva; `recognizeGestures(result, now)` convierte el resultado de MediaPipe en un `Frame` y lo pasa a un controlador puro (`controller.js`) que usa medidas puras (`gestures.js`) y una configuración (`configs.js`). La grabación guarda `Frame`s con su marca de tiempo; `recording.js` los repite por el mismo controlador con cualquier configuración y calcula las métricas. `replay.html` es la interfaz de la repetición.

**Tech Stack:** JavaScript ES modules en el navegador, MediaPipe `@mediapipe/tasks-vision@1.2.2` (CDN, como la plantilla), Node 24 `node:test` para las pruebas. Sin dependencias npm.

**Spec:** `docs/superpowers/specs/2026-11-23-mando-gestual-design.md`

## Global Constraints

- MediaPipe fijado en 1.2.2; no cambiar `MODEL_URL` ni `WASM_URL` de la plantilla.
- Secciones 1–5 y 7 de `index.js` de la plantilla: solo los cambios mínimos indicados en la Tarea 5.
- `gestures.js`, `configs.js`, `controller.js` y `recording.js` no tocan el DOM ni `performance` (el tiempo siempre llega como parámetro `now` en ms).
- Forma con `world` (`worldLandmarks`) dividida por `d(0,9)`; movimiento con `landmarks` dividido por `d2D(0,9)`.
- Textos de la interfaz y comentarios en español.
- Sin librerías nuevas: ni npm ni CDN aparte del de MediaPipe.
- Commits: solo si el usuario lo ha autorizado, y en una rama, no en `main`.
- Pruebas: `npm test` = `node --test tests/`.

## Review Focus

- **Fotogramas sin manos o mano perdida a mitad de gesto**: no hay error, los tiempos mínimos se reinician y la cuenta atrás de la ventana sigue → prueba en la Tarea 3.
- **Las dos manos etiquetadas como "Right"** (error típico de `handedness`): se usa la de mayor `score` y no hay excepción → prueba en la Tarea 3.
- **Pocos FPS (delegado CPU, unos 10 fps)**: los tiempos en ms y los deslizamientos siguen funcionando → prueba en la Tarea 4.
- **Mano degenerada (`size` = 0)**: las medidas no producen `NaN` y ninguna forma se cumple → prueba en la Tarea 2.
- **Grabación inválida o sin marcas en la página de repetición**: mensaje claro, sin excepción no capturada → prueba en la Tarea 6 (`parseRecording` lanza `Error` con mensaje).

---

### Tarea 1: Proyecto base desde la plantilla

**Files:**
- Create: `index.html`, `index.js`, `style.css` (copia exacta de `p2-plantilla/`), `README.md` (provisional, se reescribe en la Tarea 8), `package.json`, `.gitignore`, `tests/fixtures/hands.mjs`, `tests/fixtures.test.mjs`

**Interfaces:**
- Produces: `makeHand(opts) -> Hand` y `sequence(fps, durationMs, fn) -> Array<{ now, frame }>` en `tests/fixtures/hands.mjs`.
  - `Hand = { handedness: "Left"|"Right", score: number, landmarks: Pt[21], world: Pt[21] }`, `Pt = { x, y, z }`
  - `Frame = { hands: Hand[] }`
  - `opts = { shape: "open"|"fist"|"ok"|"beak"|"pointer", handedness = "Right", facing: "camera"|"back"|"edge" = "camera", up = true, at = { x: 0.5, y: 0.5 }, scale2D = 0.1, score = 0.95 }`
  - Geometría en `world` (metros, x a la derecha de la imagen, y hacia abajo, z alejándose de la cámara): muñeca en el origen y dedos hacia −y. En la mano derecha con la palma hacia la cámara, el pulgar y el MCP del índice quedan hacia +x y el meñique hacia −x. La izquierda es la misma con x invertida. `facing: "back"` gira 180° sobre y; `"edge"`, 90°. `up: false` gira 90° sobre z (dedos horizontales). `landmarks = at + world·(scale2D / d(0,9))` en x e y, y `z = world.z`.

- [ ] **Paso 1:** Copiar los cuatro ficheros de la plantilla a la raíz. Crear `package.json` (`{"name":"mando-gestual-salon","private":true,"type":"module","scripts":{"test":"node --test tests/"}}`) y `.gitignore` (`video.mp4`, `node_modules/`, `grabaciones/`).
- [ ] **Paso 2:** Escribir `tests/fixtures.test.mjs`: `makeHand({shape:"open"})` tiene 21 puntos en `world` y en `landmarks`; con `at={x:0.3,y:0.4}` la muñeca está en `landmarks[0] = (0.3, 0.4)`; `d2D(landmarks[0], landmarks[9]) ≈ 0.1` (`scale2D`); en la izquierda, `world[5].x < 0` y en la derecha, `world[5].x > 0` (con la palma hacia la cámara).
- [ ] **Paso 3:** `npm test` → FAIL (no existe `hands.mjs`).
- [ ] **Paso 4:** Implementar `tests/fixtures/hands.mjs`.
- [ ] **Paso 5:** `npm test` → PASS.
- [ ] **Paso 6:** Commit `chore: proyecto base desde la plantilla P2 y manos sintéticas para pruebas`.

### Tarea 2: Medidas de la mano (`gestures.js`)

**Files:**
- Create: `gestures.js`, `tests/gestures.test.mjs`

**Interfaces:**
- Consumes: `makeHand` (Tarea 1).
- Produces:
  - `distance(a, b)`, `distance2D(a, b)`, `handSize(world)`, `handSize2D(landmarks)`
  - `fingerExtension(world, finger) -> number` con `finger ∈ "index"|"middle"|"ring"|"pinky"`, igual a `d(0,TIP)/d(0,PIP)`
  - `pinchRatio(world)` = `d(4,8)/size`
  - `tipsToThumb(world) -> { index, middle, ring, pinky }` = `d(TIP,4)/size`
  - `thumbTuck(world)` = `d(4,9)/size`
  - `palmFacing(world, handedness) -> number ∈ [-1, 1]`: `n = (w5−w0)×(w17−w0)` unitario; `−n.z` en la derecha y `+n.z` en la izquierda
  - `fingersUp(world) -> number ∈ [-1, 1]` = `−(w9−w0).y / |w9−w0|`
  - `measureHand(hand) -> Measures = { ext: {index,middle,ring,pinky}, pinch, tips: {index,middle,ring,pinky}, thumbTuck, facing, up, size2D, wrist: {x, y} }` (`wrist` en `landmarks`)
  - Con `size` = 0, todas las razones valen `Infinity` y `facing` y `up` valen 0 (nunca `NaN`).

- [ ] **Paso 1:** Escribir las pruebas:
  - `open`: `ext` > 1,2 en los cuatro dedos; `fist`: `ext` < 0,95 en los cuatro.
  - `ok`: `pinch` < 0,3 y `tips.middle` > 0,6; `open`: `pinch` > 0,6.
  - `beak`: `tips.index`, `tips.middle` y `tips.ring` < 0,35, `tips.pinky` < 0,5, y `ext` de índice, corazón y anular > 1,0.
  - `fist`: `thumbTuck` < 0,9.
  - `palmFacing`: derecha y `"camera"` > 0,9; derecha y `"back"` < −0,9; derecha y `"edge"` con `|·|` < 0,2; izquierda y `"camera"` > 0,9.
  - `fingersUp`: `up: true` > 0,9; `up: false` con `|·|` < 0,2.
  - Invariancia: escalar `world` ×2 deja `pinch`, `ext`, `tips` y `facing` iguales (1e-9).
  - Degenerada: 21 puntos iguales → `measureHand` sin `NaN` (`Number.isNaN` falso en todos los campos).
- [ ] **Paso 2:** `npm test` → FAIL.
- [ ] **Paso 3:** Implementar `gestures.js`, partiendo de las funciones del `gestures.js` del Tutorial 4.
- [ ] **Paso 4:** `npm test` → PASS.
- [ ] **Paso 5:** Commit `feat: medidas de la mano relativas a su tamaño`.

### Tarea 3: Configuración y controlador: activación, gestos estáticos y defensas

**Files:**
- Create: `configs.js`, `controller.js`, `tests/controller-static.test.mjs`

**Interfaces:**
- Consumes: `measureHand` (Tarea 2), `makeHand` y `sequence` (Tarea 1).
- Produces (`configs.js`):
  - `DEFENSES = ["activation","hold","hysteresis","cooldown","handConfidence","exclusion","stillness"]`
  - `PARAMS` (valores del spec §5–§6): `ext {extended:{enter:1.20,exit:1.05}, curled:{enter:0.95,exit:1.05}}`, `pinch {enter:0.30,exit:0.45}`, `tips {enter:0.35,exit:0.50}`, `pinkyTip {enter:0.50,exit:0.65}`, `thumbTuck {enter:0.90,exit:1.05}`, `facing {enter:0.6,exit:0.4}`, `up {enter:0.6,exit:0.45}`, `holdMs {activate:800, close:600, pause:600, mute:500, pose:150}`, `activationWindowMs 5000`, `cooldownMs 800`, `oppositeLockMs 1000`, `minScore 0.8`, `stillSpeed 1.5` (en size2D/s, sobre 200 ms), `swipe {windowMs:350, minDisp:1.2, seekS:10}`, `volume {windowMs:400, minDisp:0.8, step:0.1}`
  - `CONFIG_NAMES = ["sin-defensas","final", ...DEFENSES.map(d => "final-sin-" + d)]`
  - `makeConfig(name, overrides = {}) -> Config = { name, defenses: Record<Defense, boolean>, params }`. `"sin-defensas"` = todas a `false`; `"final"` = todas a `true`; `overrides` se mezcla en profundidad con `params`.
  - Regla de umbrales: con `hysteresis` desactivada, cada par `{enter, exit}` usa un único umbral `(enter + exit) / 2`.
- Produces (`controller.js`):
  - `createController(config) -> { update(frame, now) -> Output, reset() }`
  - `GestureType = "activate"|"forward"|"backward"|"close"|"volumeUp"|"volumeDown"|"pause"|"mute"`
  - `Output = { actions: Array<{ type: GestureType, arg: number|null }>, mode: { active, remainingMs, label }, feedback: { gesture: GestureType|null, progress: 0..1 }, candidates: string[], measures: { Right: Measures|null, Left: Measures|null } }`
  - Etiquetas de `mode.label`: `"Sin defensas: siempre escucha"`, `"Mando activado: N s"` (N redondeado hacia arriba), `"Mando en reposo"`.
  - Formas (`candidates`): `ok`, `fist`, `beak`, `pause` (palmas derecha e izquierda), `volumePose` (índice derecho + palma izquierda), `swipePose` (derecha abierta y hacia arriba; con `exclusion`, además sin palma izquierda).
  - Disparo de los estáticos: por flanco; con `hold`, tras `holdMs[tipo]` seguidos; con `stillness`, solo con la muñeca por debajo de `stillSpeed` (en las dos manos para `pause`). `exclusion`: si hay más de un candidato, ninguno avanza. Con `activation`, las órdenes solo se aceptan en la ventana, cada orden ejecutada la renueva, `close` la cierra y `ok` emite `activate` (también para renovar). Sin `activation`, `ok` emite `activate` por flanco y no bloquea nada.
  - `cooldown`: `cooldownMs` sin aceptar ninguna orden tras una acción (salvo `activate`).
  - `handConfidence`: el rol se asigna a la mano de mayor `score` con esa etiqueta, y con la defensa activada se exige `score ≥ minScore`.

- [ ] **Paso 1:** Escribir las pruebas, con secuencias a 30 fps:
  - sin-defensas: `fist` → `close` en el primer fotograma y solo una vez mientras se mantiene; `mode.label` igual a `"Sin defensas: siempre escucha"`.
  - final: `fist` sin activar → ninguna acción.
  - final: `ok` 900 ms → `activate` entre 800 y 834 ms; `mode.active`; `remainingMs` ≈ 5000.
  - final: `ok` → `fist` 700 ms → `close` entre 600 y 634 ms tras empezar el puño; después, `mode.active === false`.
  - final: la ventana caduca a los 5 s sin órdenes; una orden la renueva (`remainingMs` vuelve a ≈ 5000).
  - final: `fist` 300 ms tras activar → nada (`hold`).
  - Histéresis: tras entrar en `ok`, una pinza que oscila 0,33 / 0,40 sigue en `ok` (final) y en sin-defensas da más de un `activate`.
  - `handConfidence`: `fist` con `score` 0,6 → nada en final y `close` en sin-defensas.
  - `stillness`: `fist` con la muñeca a 3 size2D/s → nada en final.
  - `pause`: dos palmas 700 ms → `pause`; `volumePose` mantenido 1 s → nunca `pause`.
  - `beak` 600 ms → `mute`; `ok` y `fist` mantenidos → nunca `mute`.
  - `cooldown`: `pause` seguido de `beak` a los 200 ms → solo `pause` (final).
  - `feedback`: `ok` mantenido 400 ms → `gesture` igual a `"activate"` y `progress` ≈ 0,5 (±0,05).
  - Review Focus: fotogramas sin manos a mitad del puño → no hay `close` y no se lanza nada; dos manos `"Right"` (score 0,7 y 0,95) → se usa la de 0,95.
  - Determinismo: la misma secuencia en dos controladores nuevos da salidas iguales (`deepEqual` sobre las acciones).
- [ ] **Paso 2:** `npm test` → FAIL.
- [ ] **Paso 3:** Implementar `configs.js` y la parte estática de `controller.js` (ayudantes internos: `Hyst {enter, exit, below}` y el temporizador de mantenimiento, adaptado de `HoldGesture` del Tutorial 4, en ms).
- [ ] **Paso 4:** `npm test` → PASS.
- [ ] **Paso 5:** Commit `feat: controlador con activación OK, gestos estáticos y defensas`.

### Tarea 4: Gestos dinámicos: deslizamiento y volumen

**Files:**
- Modify: `controller.js`
- Create: `tests/controller-dynamic.test.mjs`

**Interfaces:**
- Consumes: `createController`, `makeConfig` (Tarea 3).
- Produces: acciones `forward` (`arg` +10), `backward` (`arg` −10), `volumeUp` (`arg` +0,1) y `volumeDown` (`arg` −0,1).
  - Historial por rol: `{ t, x, y, size2D }` de la muñeca de los últimos 1000 ms. `dx` y `dy` = actual − la muestra más antigua dentro de `windowMs`, divididos por el `size2D` actual.
  - Deslizamiento: con `swipePose`, `dx < −minDisp` → `forward` y `dx > minDisp` → `backward`. Volumen: con `volumePose`, `dy < −minDisp` → `volumeUp` y `dy > minDisp` → `volumeDown`. Siempre por flanco de la condición de movimiento.
  - Con `hold`, la postura debe ser estable durante `holdMs.pose` antes del movimiento. Con `cooldown`, se aplica `cooldownMs` y además `oppositeLockMs` para la dirección contraria del mismo gesto.

- [ ] **Paso 1:** Escribir las pruebas (final, con la activación previa ya hecha, salvo que se indique otra cosa):
  - Mano abierta hacia arriba que se mueve −1,5·size2D en x en 300 ms → un solo `forward` con `arg` 10; +1,5 → `backward` con −10.
  - El mismo desplazamiento en 1,5 s (lento) → nada.
  - `forward` y vuelta rápida antes de 1 s → no hay `backward` en final, y sí hay `backward` en sin-defensas.
  - `volumePose` con la muñeca derecha −1·size2D en y en 300 ms → `volumeUp` con `arg` 0,1; +1 → `volumeDown`.
  - `exclusion`: derecha abierta + palma izquierda moviéndose −1,5 → nada en final y `forward` en sin-defensas.
  - Review Focus: a 10 fps, un deslizamiento de −1,5 en 300 ms → un `forward`.
- [ ] **Paso 2:** `npm test` → FAIL.
- [ ] **Paso 3:** Implementar los gestos dinámicos en `controller.js`.
- [ ] **Paso 4:** `npm test` → PASS (también las pruebas de la Tarea 3).
- [ ] **Paso 5:** Commit `feat: deslizamiento para avanzar o retroceder y volumen por gesto`.

### Tarea 5: Integración en la página (en vivo)

**Files:**
- Modify: `index.js` (sección 3: `const now = performance.now()` pasado a `detectForVideo` y a `recognizeGestures(result, now)`; la sección 6 se reescribe; la sección 7 no cambia), `index.html`, `style.css` (estilos añadidos al final)
- Create: `recording.js` (solo `frameFromResult` y `createRecorder` en esta tarea), `tests/recording-basic.test.mjs`

**Interfaces:**
- Consumes: `createController`, `makeConfig`, `CONFIG_NAMES`.
- Produces (`recording.js`):
  - `frameFromResult(result) -> Frame`
  - `MARK_KEYS = { "0":"activate","1":"forward","2":"backward","3":"close","4":"volumeUp","5":"volumeDown","6":"pause","7":"mute" }`
  - `createRecorder(meta) -> { addFrame(t, frame), addMark(t, gesture), addAction(t, type, arg), toJSON() -> object }`. Formato del spec §7: `formato: 1`, `meta`, `frames` (cada mano `{ h, s, lm: number[63], wl: number[63] }` con 4 decimales), `marcas`, `acciones`.
- Página:
  - Versión elegida con `?version=sin-defensas|final` y un `<select id="version">`, que reinicia los controladores.
  - Dos controladores: el **activo** (la versión elegida) y uno **sombra** (`sin-defensas`) para calcular el tiempo de reacción en vivo.
  - Acciones → funciones de la plantilla (`forward` → `seek(arg)`, `volumeUp` → `changeVolume(arg)`, `close` → `closePlayer()`, `pause` → `togglePause()`, `mute` → `toggleMute()`, `activate` → `logAction("activar mando", detalle)`). `setMode(mode.label, mode.active)` en cada fotograma.
  - Retroalimentación: `#feedback` (nombre del gesto en español) y `<progress id="feedbackBar" max="1">`. `#reaction`: último tiempo de reacción en ms.
  - `<details>` «Medidas (calibración)»: `measures` de cada mano y `candidates`, refrescados a unos 5 Hz.
  - Panel de grabación: participante, sesión (`intencionados` | `actividad`), distancia en m, «Grabar» / «Parar y descargar» (`grabacion-<participante>-<sesion>-<version>.json`), botones de marca 0–7 y teclas 0–7; la sesión `actividad` se para sola a los 180 s, con cronómetro visible.
  - Botón «Reabrir vídeo» (`player.hidden = false`), sin entrada en el registro.

- [ ] **Paso 1:** Escribir `tests/recording-basic.test.mjs`: `frameFromResult` con un resultado falso de 2 manos devuelve `hands` con `handedness`, `score`, `landmarks` y `world`; el `toJSON()` del grabador recupera las coordenadas a ±1e-4, guarda las marcas y las acciones, y tiene `formato === 1`.
- [ ] **Paso 2:** `npm test` → FAIL.
- [ ] **Paso 3:** Implementar `frameFromResult` y `createRecorder` en `recording.js`.
- [ ] **Paso 4:** `npm test` → PASS.
- [ ] **Paso 5:** Integrar en `index.js`, `index.html` y `style.css`.
- [ ] **Paso 6:** Verificación en el navegador: servir con `npx serve` y abrir la página. Esperado: la página carga y el estado muestra «MediaPipe Tasks Vision 1.2.2 · delegado: …», sin errores en la consola; el selector de versión cambia `#mode` a «Sin defensas: siempre escucha» o «Mando en reposo»; «Reabrir vídeo» vuelve a mostrar el reproductor. Si el navegador del entorno no da acceso a la cámara, se dice en el informe y la prueba con cámara queda para el usuario.
- [ ] **Paso 7:** Commit `feat: mando gestual integrado en la plantilla con grabación`.

### Tarea 6: Repetición y métricas

**Files:**
- Modify: `recording.js`
- Create: `replay.html`, `replay.js`, `tests/recording-metrics.test.mjs`, `tools/demo-recording.mjs` (genera `grabaciones/demo-intencionados.json` y `grabaciones/demo-actividad.json` con manos sintéticas)

**Interfaces:**
- Consumes: `createController`, `makeConfig`, `CONFIG_NAMES`, `createRecorder`, `MARK_KEYS`.
- Produces (`recording.js`):
  - `parseRecording(json) -> { meta, frames: Array<{ t, frame }>, marks, actions }`; lanza `Error("Grabación no válida: …")` si falta `formato` o `frames`.
  - `replay(rec, config) -> Array<{ t, type, arg }>`
  - `segments(rec) -> Array<{ gesture, start, end }>` (el último segmento acaba en el último fotograma)
  - `scoreIntentional(rec, events, shadowEvents) -> Record<GestureType, { attempts, hits, reactionsMs: number[] }>`. En `forward`/`backward` y `volumeUp`/`volumeDown`, la fila del enunciado agrupa las dos direcciones; esta función las devuelve por separado.
  - `scoreActivity(rec, events) -> { involuntary, activations, durationS }`
  - `reactionBucket(ms) -> "inmediato" | "menos de medio segundo" | "más de medio segundo"` (< 100 ms, < 500 ms, ≥ 500 ms)
  - `median(numbers) -> number|null`
  - `sameActions(liveActions, events) -> boolean`: mismos tipos en el mismo orden y con la misma `t`. Las acciones en vivo se guardan con su `type` del controlador.
  - `toCSV(rows: string[][]) -> string` (comillas dobles escapadas, como `downloadLog` de la plantilla)
- `replay.html`: selector de ficheros múltiple, casillas de configuraciones (todas marcadas), botón «Ejecutar». Muestra: (a) la tabla del enunciado (versión × gesto: aciertos de N, involuntarias en 3 min, mediana de reacción en ms y escala), (b) la tabla de ablación (final frente a cada «final-sin-X»: aciertos totales, involuntarias y mediana de reacción), (c) la reproducibilidad por grabación (✔/✘ frente a `meta.version`), y «Descargar CSV». Los errores se muestran en `#status`.

- [ ] **Paso 1:** Escribir las pruebas:
  - `segments` con marcas en 1000 (`"close"`) y 3000 (`"mute"`) y el último fotograma en 5000 → `[{close,1000,3000},{mute,3000,5000}]`.
  - `scoreIntentional`: un segmento con un `close` → acierto; con dos `close` → fallo; con un `mute` → fallo; el `activate` dentro de un segmento de `close` no cuenta; en el segmento de `activate`, exactamente un `activate` → acierto.
  - La reacción es `t(acción) − t(primer evento sombra del mismo tipo en el segmento)`; sin evento sombra → no se añade.
  - `reactionBucket(50)`, `(300)` y `(700)` → las tres etiquetas.
  - `scoreActivity` cuenta las acciones excepto `activate` y da `activations` aparte.
  - Reproducibilidad: se graba una secuencia sintética pasándola por `createController(makeConfig("final"))` y guardando las acciones con `addAction`; `replay(parseRecording(json), makeConfig("final"))` → `sameActions === true`.
  - `toCSV([["a\"b","c"]])` → `"\"a\"\"b\"","\"c\""`.
  - Review Focus: `parseRecording({})` lanza un `Error` cuyo mensaje empieza por `"Grabación no válida"`.
- [ ] **Paso 2:** `npm test` → FAIL.
- [ ] **Paso 3:** Implementar las funciones de `recording.js`.
- [ ] **Paso 4:** `npm test` → PASS.
- [ ] **Paso 5:** Implementar `tools/demo-recording.mjs` (`node tools/demo-recording.mjs`), `replay.html` y `replay.js`.
- [ ] **Paso 6:** Verificación en el navegador: cargar las dos grabaciones de demostración. Esperado: la tabla tiene filas para sin-defensas y final; la ablación muestra 7 filas «final-sin-X»; la reproducibilidad es ✔ en las dos; el CSV se descarga. Cargar un JSON inválido muestra «Grabación no válida…» en `#status`.
- [ ] **Paso 7 (opcional, si da tiempo):** Barrido de `holdMs` ×{0; 0,25; 0,5; 0,75; 1; 1,5} con una gráfica SVG hecha a mano (aciertos e involuntarias frente a la mediana de reacción).
- [ ] **Paso 8:** Commit `feat: repetición de grabaciones con ablación de defensas`.

### Tarea 7: Calibración asistida y repaso de umbrales

**Files:**
- Modify: `configs.js` (solo si la verificación lo pide), `index.html` (leyenda del panel de medidas)

- [ ] **Paso 1:** En la leyenda del panel de medidas, explicar qué valor mirar para cada umbral y en qué postura (palma de frente, de canto, puño, OK, pico, a 1,5 m), para que el usuario los calibre con la cámara.
- [ ] **Paso 2:** `npm test` → PASS (ninguna prueba depende de la leyenda).
- [ ] **Paso 3:** Commit `docs: guía de calibración en el panel de medidas`.

### Tarea 8: README, borrador de la memoria y guion del vídeo

**Files:**
- Create/Modify: `README.md`, `docs/memoria.md`, `docs/guion-video.md`

- [ ] **Paso 1:** `README.md`: cómo ejecutar (`npx serve` o Live Server; poner `video.mp4`), versiones (`?version=`), calibración, protocolo de evaluación (spec §8) con las teclas de marca, página de repetición, pruebas (`npm test`) y estructura de ficheros.
- [ ] **Paso 2:** `docs/memoria.md` (≤ 10 páginas al pasarlo a PDF), con los apartados del enunciado: cada gesto (heurística, medidas, umbrales y por qué, tomando los valores de `configs.js`); elicitación (**pendiente**, sin datos inventados, con la justificación de diseño del spec §9); defensas y su coste (tabla del spec §6); evaluación (protocolo, tablas vacías con el formato del enunciado y la ablación); limitaciones (zurdos, luz, varias personas, distancia, temblor); reflexión y uso de IA (**la escribe el usuario**: se deja indicado).
- [ ] **Paso 3:** `docs/guion-video.md`: 2 minutos, con cada gesto funcionando y unos segundos de actividad normal.
- [ ] **Paso 4:** `npm test` → PASS.
- [ ] **Paso 5:** Commit `docs: README, borrador de memoria y guion del vídeo`.
