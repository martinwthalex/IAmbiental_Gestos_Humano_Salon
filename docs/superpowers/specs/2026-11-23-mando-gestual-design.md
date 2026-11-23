# Diseño · P2 «El mando gestual del salón»

Fecha: 2026-11-23 · Entrega: domingo 29-nov, 23:55 (Aula Global)
Fuentes: enunciado P2, Tutorial 4 (MediaPipe y Midas), transparencias `2026-lab3.pdf`, `p2-plantilla.zip` y la solución propia del Tutorial 4 (`gestures.js`, `HoldGesture`).

## 1. Intención

Una televisión que se controla con gestos desde el sofá y que **no reacciona** a lo que la gente hace sin querer (hablar gesticulando, beber, mirar el móvil). La práctica se evalúa por: gestos (1,5), robustez y evaluación (1), memoria y vídeo (0,5).

Extra diferenciador elegido: **grabar y repetir**. Se graban los puntos de la mano de cada fotograma durante la evaluación (sin imagen) y se vuelven a pasar por el mismo código con varias configuraciones. Esto permite:

- comparar versiones con **exactamente la misma entrada** (el Tutorial 4 reconoce que repetir los mismos gestos «a mano» no es justo);
- medir **qué aporta cada defensa por separado** (ablación: la versión final quitando una defensa cada vez);
- dar el **tiempo de reacción en milisegundos**, y no solo en la escala «inmediato / < 0,5 s / > 0,5 s»;
- comprobar que la repetición reproduce el registro grabado en vivo (prueba de que la medida es fiable).

## 2. Objetivos, no objetivos y antiobjetivos

**Objetivos**
- Gesto de activación + los 3 gestos del estudio + 2 gestos propios, funcionando con la plantilla.
- Al menos dos defensas (se ponen siete, todas activables por separado), con su coste justificado.
- Una versión «sin defensas» y una «final» que se cambian sin tocar el código.
- Grabación y repetición offline con tabla de resultados por configuración.
- Pruebas automáticas de la lógica con `node --test`.
- Borrador de la memoria con la parte técnica escrita y huecos para los datos.

**No objetivos**
- Modo zurdo, varias personas o calibración por persona: van a «Limitaciones» en la memoria.
- La mini-elicitación: el usuario ha decidido elegir los gestos sin hacerla (ver §9).
- Grabar vídeo de la cámara.

**Antiobjetivos** (cosas que harían fracasar el trabajo aunque funcione)
- Usar tecnologías no vistas en clase sin documentarlas. Este diseño solo usa MediaPipe Hand Landmarker 1.2.2, JavaScript del navegador y Node para las pruebas (`node:test`, de la librería estándar, ya usado en el Tutorial 4).
- Tocar las secciones de la plantilla que ya funcionan (cámara, detección, dibujo, acciones, registro) más de lo necesario.
- Inventar datos de la evaluación o de la elicitación.

## 3. Restricciones

- Plantilla oficial: el trabajo entra por `recognizeGestures(result)`. Hay que usar las acciones de la plantilla: `seek`, `changeVolume`, `closePlayer`, `togglePause`, `toggleMute`, y `setMode()` para mostrar el estado.
- MediaPipe `@mediapipe/tasks-vision@1.2.2`, fijado. Todo corre en el navegador.
- Servidor que admita peticiones parciales para poder saltar en el vídeo: Live Server o `npx serve`, no `python -m http.server`.
- La vista está en espejo (CSS) pero los datos no. `handedness` da la mano de la persona.
- Medidas relativas al tamaño de la mano: `worldLandmarks` para la forma y `landmarks` para la posición y el movimiento en pantalla.
- Memoria en PDF de 10 páginas como máximo; vídeo de 2 minutos como máximo.

## 4. Enfoques considerados

| Enfoque | Qué supone | Decisión |
| --- | --- | --- |
| **A. Lógica pura aparte** | `recognizeGestures()` llama a `controller.js` y este a `gestures.js`, ninguno con DOM. La repetición pasa el mismo código por los fotogramas grabados. | **Elegido.** Es determinista, se puede probar con Node, no guarda imágenes y la repetición usa exactamente el código del modo en vivo. |
| B. Todo en `recognizeGestures` | La lógica va en `index.js`; para repetir se llama a `recognizeGestures()` con las acciones desactivadas. | Descartado: no se puede probar sin navegador y cuesta aislar cada defensa. |
| C. Grabar vídeo de la cámara | Se graba con MediaRecorder y se vuelve a pasar MediaPipe. | Descartado: guarda las caras de los participantes, pesa mucho y el tiempo no se puede reproducir exactamente. |

## 5. Gestos (decididos con el usuario)

Todos los gestos de una mano se hacen con la **derecha**. Las medidas de forma salen de `worldLandmarks` y se dividen por el tamaño de la mano, `size = d(0, 9)`. Las de movimiento salen de `landmarks`, divididas por `size2D = d2D(0, 9)` en la imagen.

### Medidas base (`gestures.js`)
- **Extensión de un dedo** (índice, corazón, anular, meñique): `ext = d(0, TIP) / d(0, PIP)`. Extendido si `ext` es alto; doblado si es bajo (con el dedo doblado la punta queda más cerca de la muñeca que el PIP).
- **Pinza**: `d(4, 8) / size` (como en el Tutorial 4).
- **Yemas juntas** (pico): media de `d(TIP_k, 4) / size` para k = índice, corazón y anular, y el meñique por separado.
- **Pulgar recogido** (para el puño): `d(4, 9) / size`. El pulgar no tiene PIP: se compara con el MCP del corazón, como recomienda el enunciado («comprobadlo»).
- **Orientación de la palma**: `n = (w5 − w0) × (w17 − w0)`, normalizado. `facing = −n.z` en la mano derecha y `+n.z` en la izquierda, para que valga ≈ +1 con la palma hacia la cámara, ≈ 0 de canto y ≈ −1 de dorso. El signo sale de las cuentas con los ejes de MediaPipe (z más pequeña = más cerca), pero **hay que verificarlo con la cámara** mirando el panel de medidas, como pide el enunciado.
- **Dedos hacia arriba**: `up = −(w9 − w0).y / |w9 − w0|` (la y crece hacia abajo).
- **Desplazamiento**: posición de la muñeca en `landmarks` guardada con su marca de tiempo. `dx` y `dy` en una ventana W, divididos por `size2D`.

### Gestos

| Gesto | Mano(s) | Condición por fotograma (forma) | Disparo | Acción |
| --- | --- | --- | --- | --- |
| **Activación: signo OK** | D | pinza < 0,30 y corazón, anular y meñique extendidos | mantenido 800 ms | abre una ventana de 5 s (`setMode`) |
| **Avanzar / retroceder** | D | 4 dedos extendidos y `up > 0,6` | `|dx| > 1,2·size2D` en W = 350 ms | `seek(±10)` |
| **Cerrar** | D | 4 dedos doblados y pulgar recogido | mantenido 600 ms | `closePlayer()` |
| **Volumen** | D + I | D: índice extendido, corazón, anular y meñique doblados. I: 4 dedos extendidos y `facing > 0,6` | `|dy| > 0,8·size2D` en W = 400 ms | `changeVolume(±0,1)` |
| **Pausar / reanudar: dos palmas «stop»** | D + I | las dos manos con los 4 dedos extendidos y `facing > 0,6` | mantenido 600 ms | `togglePause()` |
| **Silenciar: pico cerrado** | D | yemas de índice, corazón y anular a < 0,35·size del pulgar, meñique a < 0,5, y dedos **no** doblados (`ext` > umbral de doblado) | mantenido 500 ms | `toggleMute()` |

Dirección (los datos no están en espejo): si la persona mueve la mano hacia **su derecha**, en la imagen que recibe el modelo la x **disminuye**. Por tanto `dx < 0` significa avanzar. En el volumen, `dy < 0` (subir en la imagen) significa subir el volumen. Ambas direcciones se comprueban en el panel antes de fijarlas.

Los umbrales son **valores de partida** y se calibran con el panel de medidas (§7), «mirando los valores, no a ojo» como dicen las transparencias. Los definitivos quedan en `CONFIG` y en la memoria.

### Cuánto cambia cada gesto (decisión de experiencia de usuario, decisión mía)
- **Avanzar o retroceder: ±10 s por deslizamiento**, como los mandos y los reproductores habituales. Es un salto predecible y se cuenta en el registro como una acción.
- **Volumen: ±0,1 por movimiento** (10 pasos de 0 a 1). Se ha preferido «por gesto» a «por segundo» porque un cambio continuo seguiría cambiando el volumen mientras la mano se mueve por temblor o deriva, que es justo el problema de Midas, y porque así cada intento se cuenta como «una acción, una vez». Coste: para cambios grandes hay que repetir el gesto.
- La vuelta lenta de la mano a la posición inicial no dispara nada, porque el gesto exige velocidad (desplazamiento dentro de la ventana W). Una vuelta rápida la frena la defensa antirrebote (§6).

### Ventana de activación (decisión mía)
- El signo OK abre 5 s de escucha. **Cada orden ejecutada la renueva** otros 5 s, para poder encadenar (volumen +, +, +) sin volver a activar. Repetir el OK con la ventana abierta también la renueva.
- Cerrar el vídeo apaga el mando.
- `setMode()` muestra en todo momento «Mando en reposo» o «Mando activado: N s». En la versión sin defensas muestra «Sin defensas: siempre escucha».

## 6. Defensas contra el problema de Midas

La versión **sin defensas** es «solo los gestos»: sin gesto de activación y con un único umbral por medida. Dispara en el **primer fotograma** en que se cumple la condición, y por flanco, como la versión ingenua del Tutorial 4 (solo al empezar, no en cada fotograma). Los roles de mano se asignan por la etiqueta, sin mirar la confianza.

La versión **final** activa las siete defensas. Cada una es un interruptor en la configuración, de modo que la repetición puede quitarlas de una en una:

| # | Defensa (interruptor) | Qué hace | Coste esperado |
| --- | --- | --- | --- |
| 1 | `activation` · gesto de activación | Solo se aceptan órdenes en los 5 s siguientes al signo OK | Un paso más y unos 0,8 s antes de la primera orden |
| 2 | `hold` · tiempo mínimo (varios fotogramas, en ms) | Los gestos estáticos deben mantenerse (500–800 ms). Los dinámicos exigen la postura estable ≥ 150 ms antes de moverse | Más tiempo de reacción |
| 3 | `hysteresis` · histéresis | Dos umbrales por medida (entrar y salir), p. ej. pinza 0,30 / 0,45 y `facing` 0,6 / 0,4 | Más valores que calibrar |
| 4 | `cooldown` · tiempo de espera y antirrebote | 800 ms sin aceptar órdenes tras cualquier acción y 1 s sin aceptar la dirección contraria tras un deslizamiento o un movimiento de volumen | No se pueden repetir órdenes rápido |
| 5 | `handConfidence` · confianza de la mano | Solo cuentan las manos con `handedness.score ≥ 0,8` | Puede ignorar manos reales con mala luz o en el borde |
| 6 | `exclusion` · exclusión entre gestos | Si en un fotograma encajan dos gestos, no avanza ninguno (p. ej., avanzar no cuenta si la mano izquierda está en palma abierta) | Hace falta una postura «limpia» |
| 7 | `stillness` · quietud | Los gestos estáticos solo cuentan con la muñeca casi quieta (velocidad < umbral en `size2D`/s) | Falla con temblor o si la persona se mueve |

**Retroalimentación anticipada** (en la interfaz, no se puede repetir offline): el nombre del gesto que se está reconociendo y una barra que se llena durante el tiempo mínimo, para poder abortar cambiando la mano antes de que se complete. Su efecto se valora en la memoria de forma cualitativa.

## 7. Arquitectura y ficheros

```
index.html      plantilla + selector de versión, panel de retroalimentación, panel de medidas,
                panel de grabación, botón «Reabrir vídeo»
style.css       plantilla + estilos añadidos al final
index.js        plantilla: secciones 1–5 y 7 casi intactas; la sección 6 llama al controlador
gestures.js     medidas y formas (puro, sin DOM)
controller.js   estado: activación, defensas, gestos dinámicos y acciones (puro, sin DOM)
configs.js      CONFIG (umbrales) y configuraciones: sin-defensas, final y final-sin-<defensa>
recording.js    formato de grabación, segmentos por marcas y métricas (puro)
replay.html/.js página offline: carga grabaciones, ejecuta configuraciones y muestra y exporta tablas
tests/*.test.mjs  node --test
docs/memoria.md   borrador de la memoria
README.md         cómo ejecutar, evaluar y repetir
```

**Contrato del controlador**
`controller.update(frame, now)` recibe `frame = { hands: [{ handedness, score, landmarks, world }] }` y devuelve `{ actions: [{ type, arg }], mode: { active, remainingMs, label }, feedback: { gesture, progress }, measures }`. No llama a nada del DOM. `index.js` traduce cada acción a la función de la plantilla (`seek(arg)`, etc.) y llama a `setMode()`.

**Grabación** (JSON, sin imágenes): `{ formato: 1, meta: { participante, sesion: "intencionados" | "actividad", version, distancia_m, notas, fecha }, frames: [{ t, hands: [{ h, s, lm: [63 números], wl: [63 números] }] }], marcas: [{ t, gesto }], acciones: [{ t, accion, detalle }] }`. Los números se redondean a 4 decimales; 3 min a unos 30 fps ocupan unos 10 MB.

**Marcas**: en la sesión de intentos intencionados, quien evalúa pulsa una tecla al empezar cada intento: 0 activación, 1 avanzar, 2 retroceder, 3 cerrar, 4 subir volumen, 5 bajar volumen, 6 pausar, 7 silenciar. También hay botones en pantalla. Cada intento va de su marca a la siguiente.

**Métricas** (`recording.js`, las mismas en vivo y en la repetición):
- Las acciones se comparan por **tipo de gesto**, no por la etiqueta del registro: `pausar` y `reanudar` cuentan las dos como «pausar»; `silenciar` y `quitar silencio`, como «silenciar».
- **Acierto**: dentro del segmento hay exactamente una acción sobre el reproductor y es la esperada. Las activaciones del mando no cuentan como acción, salvo en la fila del gesto de activación, donde el acierto es que el mando se active exactamente una vez.
- **Activaciones involuntarias**: todas las acciones sobre el reproductor de la sesión «actividad» (3 min). Las activaciones del mando se cuentan aparte.
- **Tiempo de reacción**: desde el instante en que la versión sin defensas habría reconocido el gesto esperado dentro del segmento (un detector «sombra» sin defensas que se ejecuta en paralelo) hasta la acción. En los gestos estáticos es cuando aparece la forma; en los dinámicos, cuando el movimiento supera el umbral. Así no se cuenta el rato que la persona tarda en prepararse y lo que se mide es justo la **latencia que añaden las defensas**. No incluye la latencia de la cámara ni la del modelo. Se da la mediana y la escala del enunciado.
- **Comprobación de reproducibilidad**: al repetir una grabación con la misma versión con la que se grabó, las acciones deben coincidir con el registro en vivo.

**Página de repetición**: se cargan una o varias grabaciones, se eligen configuraciones (por defecto: sin defensas, final y las siete «final sin X»), se ve la tabla con el formato del enunciado más una tabla de ablación y se exporta a CSV. Si da tiempo, un barrido del tiempo mínimo (0–1000 ms) para dibujar aciertos e involuntarias frente al tiempo de reacción en una gráfica SVG hecha a mano, sin librerías.

**Panel de medidas** (calibración): para cada mano muestra `ext` de cada dedo, pinza, yemas, `facing`, `up`, `dx`/`dy` y el gesto candidato. Se puede ocultar.

**Botón «Reabrir vídeo»**: `closePlayer()` oculta el reproductor y la plantilla no trae forma de volver a mostrarlo, así que este botón sirve para encadenar los 10 intentos de cerrar. No es un gesto y no entra en el registro de acciones.

Las activaciones del mando se escriben también en el registro de la plantilla (acción «activar mando») para poder contarlas.

## 8. Protocolo de evaluación (para la memoria y el README)

Al menos 3 personas que no han programado el sistema, a ≥ 1,5 m (anotar la distancia).
1. **Sin defensas** (`?version=sin-defensas`): por persona, sesión «intencionados» (10 intentos por gesto, con marca) y sesión «actividad» de 3 min. Grabar las dos.
2. **Final** (`?version=final`): lo mismo.
3. Tabla del enunciado con los datos en vivo, y en la página de repetición la ablación sobre las grabaciones de la versión final (en las grabaciones sin defensas no hay signo OK, así que la versión final no dispararía nada).

## 9. Elicitación

El usuario ha decidido no hacer la mini-elicitación y elegir los gestos por diseño. Aviso dado: la rúbrica la incluye dentro de los 1,5 puntos de gestos y la memoria tiene un apartado para ella. En el borrador de la memoria ese apartado queda **pendiente**, sin participantes inventados, con la justificación de los gestos elegidos (compatibilidad con los demás y significado cultural). Si se hace más adelante, solo hay que rellenar ese apartado.

## 10. Decisiones mías (para revisar)

1. La versión sin defensas tampoco tiene gesto de activación, porque el enunciado dice «solo los gestos». El signo OK se sigue detectando y registrando (por flanco, sin tiempo mínimo) para poder rellenar su fila en las dos versiones, pero no bloquea las órdenes.
2. Saltos de ±10 s, volumen de ±0,1 por gesto y ventana de activación de 5 s que se renueva con cada orden.
3. Siete defensas activables (el enunciado pide dos más la activación) para poder hacer la ablación.
4. Umbrales iniciales del §5, que se calibrarán con la cámara.
5. Estructura en módulos sin DOM, con `recognizeGestures()` como único punto de entrada desde la plantilla.
6. Tiempo de reacción medido desde la forma del gesto hasta la acción, sin contar la latencia de cámara ni del modelo.
7. Activaciones del mando escritas en el registro de la plantilla.
8. `video.mp4` fuera de git (`.gitignore`); hay que poner uno en la carpeta para ejecutar.

## 11. Lo que queda a quien construye

Nombres internos, estilos concretos de los paneles, el redondeo exacto de la grabación y si se hace el barrido con gráfica (opcional, según el tiempo).
