# P2 · El mando gestual del salón — Memoria

Autor: Alejandro Martín Martínez · Inteligencia Ambiental · Máster Universitario en Inteligencia Artificial Aplicada (UC3M) · Noviembre 2026

## 1. El sistema

La plantilla de la práctica detecta las manos con MediaPipe Hand Landmarker 1.2.2 (21 puntos por mano, en la imagen y en metros, y qué mano es) y ya trae las acciones sobre el reproductor. El trabajo entra por `recognizeGestures()`, que pasa cada fotograma a un **controlador** sin DOM (`controller.js`). El controlador calcula medidas de la mano (`gestures.js`), decide si hay un gesto, aplica las defensas y devuelve las acciones. Los umbrales y las defensas de cada versión están en `configs.js`.

Separar la lógica del navegador tiene dos ventajas:

- Se puede **probar sin cámara**: 62 pruebas automáticas con manos sintéticas (`npm test`).
- Es **determinista**: los mismos fotogramas dan siempre las mismas acciones, lo que permite grabar y repetir (§6).

Todas las medidas de forma son **relativas al tamaño de la mano**: se calculan con `worldLandmarks` y se dividen por la distancia muñeca–MCP del corazón (0–9). Las de movimiento se calculan con `landmarks` y se dividen por esa misma distancia en la imagen. Así valen lo mismo cerca y lejos de la cámara y con manos grandes o pequeñas.

## 2. Gestos: heurísticas, medidas y umbrales

### Medidas base

| Medida | Definición | Para qué |
| --- | --- | --- |
| Extensión de un dedo | d(muñeca, punta) / d(muñeca, PIP) | > 1,20 estirado; < 0,95 doblado. Con el dedo doblado la punta queda más cerca de la muñeca que el PIP |
| Pulgar junto al índice | mín. de d(4, 6), d(4, 7), d(4, 8) / tamaño | Círculo. A 1 m el contacto exacto de las puntas no se ve (§2.1) |
| Pinza | d(4, 8) / tamaño | Una mano con pinza no cuenta como «mano abierta» |
| Yemas → pulgar | d(punta del dedo, 4) / tamaño, para cada dedo | Pico cerrado |
| Pulgar recogido | d(4, 9) / tamaño | Puño. El pulgar no tiene PIP: se compara con el MCP del corazón, como sugiere el enunciado |
| Orientación de la palma | n = (0→5) × (0→17) normalizado; −n.z en la mano derecha y +n.z en la izquierda | +1 hacia la cámara, 0 de canto, −1 de dorso. Signo comprobado con las grabaciones: con las dos palmas de frente sale 0,82–0,96 (mediana por persona, mano derecha) y 0,91–0,95 (izquierda) en las cuatro personas |
| Dedos hacia arriba | componente vertical de 0→9 | > 0,60 con la mano vertical |
| Desplazamiento | dx, dy de la muñeca en una ventana de tiempo / tamaño en la imagen | Gestos dinámicos |

Las formas combinan estas medidas. «Mano abierta» = los cuatro dedos estirados, sin las yemas juntas y sin pinza; «palma» = mano abierta con la palma hacia la cámara. Las dos condiciones negativas hacen falta porque en el pico los dedos también cuentan como estirados y la punta del índice toca el pulgar.

### Los seis gestos

| Gesto | Heurística | Umbrales | Por qué |
| --- | --- | --- | --- |
| **Activación: círculo («signo OK»)** (mano derecha) | índice medio doblado con el pulgar junto a él; corazón, anular y meñique estirados; yemas no juntas | extensión del índice < 1,12 (sale > 1,18); pulgar→índice < 0,65 (sale > 0,75); mantenido 800 ms | Forma que no comparte ningún otro gesto y que casi nunca se hace sin querer. La palma abierta, que es el ejemplo del enunciado, ya está en avanzar, en el volumen y en la pausa |
| **Avanzar / retroceder** | mano derecha abierta y dedos hacia arriba, y dx > 1,2 tamaños de mano en 350 ms | dx < −1,2 → avanzar (los datos no están en espejo: hacia la derecha de la persona, la x baja); dx > 1,2 → retroceder | Por velocidad y no por posición: la vuelta lenta de la mano no dispara nada |
| **Cerrar** | los cuatro dedos doblados y el pulgar recogido | extensión < 0,95; pulgar < 0,90; mantenido 600 ms | Es la acción más «grave» (oculta el vídeo): el tiempo mínimo es más largo que en la pausa o el silencio |
| **Volumen** | índice derecho estirado con corazón, anular y meñique doblados, más la palma izquierda hacia la cámara; postura quieta 300 ms y después dy > 1,0 en 400 ms | dy < −1,0 → subir; dy > 1,0 → bajar | Dos manos: muy difícil de hacer por casualidad |
| **Pausar / reanudar: dos palmas** | las dos manos en palma hacia la cámara, quietas | palma > 0,6 (sale < 0,4); mantenido 600 ms | Gesto «stop», sin conflicto con avanzar (una mano) ni con el volumen (índice) |
| **Silenciar: pico cerrado** | yemas de índice, corazón y anular (media) a < 0,65 del pulgar, meñique a < 0,90, dedos sin doblar | mantenido 500 ms | «Cierra el pico» = a callar. Se distingue del puño porque los dedos no están doblados hacia la palma, y del OK porque se juntan todas las yemas |

**Cuánto cambia cada gesto.** ±10 s por deslizamiento, como los mandos y reproductores habituales, y ±0,1 de volumen por movimiento (10 pasos de 0 a 1). Se eligió «por gesto» y no «por segundo» por dos motivos. Un cambio continuo seguiría cambiando el volumen mientras la mano tiembla o se desplaza, que es otra forma del problema de Midas. Y así cada intento es exactamente «una acción, una vez», como pide la evaluación. El coste es que los cambios grandes necesitan repetir el gesto.

**Ventana de activación.** 20 s tras el OK (5 s resultaron demasiado cortos al probarlo); cada orden ejecutada la renueva, para poder encadenar órdenes sin volver a activar, y cerrar el vídeo apaga el mando. La página muestra siempre el estado («Mando en reposo», «Mando activado: N s»).

**Pérdidas breves de la mano.** En un movimiento rápido MediaPipe pierde la mano durante unos fotogramas. En los gestos dinámicos se toleran huecos de hasta 250 ms: se conservan el historial de la muñeca y la postura. En los estáticos, perder la mano reinicia el tiempo mínimo, que es lo más prudente.

### 2.1 Calibración con datos

Los umbrales de partida eran razonables con manos sintéticas, pero fallaban con la mano real. Se calibraron con dos grabaciones del autor a **1 m**, la distancia más realista entre el sofá y la pantalla en el salón y la habitación donde se usa. La primera tiene 3–9 intentos de cada gesto, cada uno marcado con su tecla; la segunda, 2,2 min de actividad normal. `tools/calibrar.mjs` calcula la distribución (p10 · mediana · p90) de cada medida en cada gesto y en la actividad, y repite las grabaciones con cada configuración. Lo que se encontró:

- **«OK» es ambiguo.** En la prueba piloto se hizo el pulgar arriba y no el círculo. Con el resto de la mano cerrada, el sistema lo veía como un puño en el 100 % de los fotogramas, y en la versión final el mando no se activaba nunca. La interfaz ahora dice «círculo (no el pulgar arriba)».
- **Círculo a 1 m.** La pinza a la punta del índice sale 0,58–0,72 aunque los dedos se toquen: el modelo no resuelve el contacto a esa distancia. En cambio, el índice medio doblado (extensión ≈ 1,00, frente a ≈ 1,30 en cualquier mano abierta) y el pulgar cerca de algún punto del índice (≈ 0,49) lo separan bien. Esta regla recoge el 94,5 % de los fotogramas del círculo, ninguno de los demás gestos y el 0,9 % de la actividad, en fotogramas sueltos que el tiempo mínimo descarta.
- **Pico.** Las yemas quedan a 0,50 del pulgar (mediana), no a < 0,35. Con 0,65 y 0,90 (meñique) pasa de 3/6 a 6/6.
- **Retroceder.** El revés con la mano derecha es un latigazo, y MediaPipe pierde la mano entre 77 y 230 ms en 5 de 6 intentos. Por eso se añadió la gracia de 250 ms: retroceder pasó de 1/6 a 4/6.
- **Volumen.** Al colocar la mano en la postura subiéndola, contaba como «subir». Con la postura quieta 300 ms y |dy| > 1,0 sale 8/8 en subir y 8/8 en bajar.
- **Avanzar.** Los fallos que quedan (4/9) son deslizamientos cortos: un recorrido total de 0,5–1,0 tamaños de mano. No se bajó el umbral para no aceptar los movimientos de la conversación; en su lugar, la instrucción es «desliza de lado a lado».

| Configuración (intentos sin hacer el círculo antes, actividad 2,2 min) | Aciertos | Involuntarias (final) | Involuntarias sin activación (peor caso) |
| --- | --- | --- | --- |
| Umbrales de partida con la regla nueva del círculo y la gracia | 32/46 | 0 | 3 |
| Calibrada | 39/46 (85 %) | 0 | 2 |

Coste: los umbrales más permisivos castigan a la versión sin defensas, que no tiene histéresis ni tiempo mínimo. En la misma actividad, el pico salta 158 veces en 2,2 min. Además, la calibración se hizo con una sola mano, la del autor, y puede no generalizar a los participantes (§5).

## 3. Mini-elicitación

**No se hizo.** Los dos gestos propios (pausar con dos palmas y silenciar con el pico cerrado) se eligieron por diseño, sin la mini-elicitación con 3–5 personas que pide el enunciado. La evaluación sugiere que habría servido: una de las tres personas hizo el «pico» de otra forma (§5).

Criterios con los que se eligieron:
- **Compatibilidad**: el gesto más intuitivo para pausar es probablemente la palma «stop» con una mano, pero tendría la misma forma que avanzar (mano abierta) y sería parecido a la mano izquierda del volumen. Con **dos palmas** no se confunde con ninguno.
- **Silenciar**: el «shh» (índice en los labios) necesitaría saber dónde está la boca, es decir, otro modelo (Pose Landmarker), con menos FPS y más complejidad. Su forma, el índice estirado, además coincide con la de la mano derecha del volumen. El **pico cerrado** solo necesita la mano y en España se entiende como «a callar».

## 4. Defensas contra el problema de Midas

La versión **sin defensas** son solo los gestos. Cada gesto dispara en el primer fotograma en que se cumple su condición, con un umbral único por medida y por flanco (solo al empezar, como la versión ingenua del Tutorial 4). No hay gesto de activación: el OK se registra, pero no bloquea nada. La versión **final** añade siete defensas:

| Defensa | Qué hace | Por qué | Coste |
| --- | --- | --- | --- |
| Gesto de activación | Órdenes solo en los 20 s siguientes al OK | Lo exige el enunciado. Es la que más filtra: fuera de la ventana no hay nada que filtrar | Un paso más (~0,8 s) antes de la primera orden |
| Tiempo mínimo («varios fotogramas», en ms) | Estáticos: 500–800 ms; dinámicos: postura estable 300 ms | Coger un vaso o tocarse la cara pasa por un puño o un pico durante muy poco tiempo. Va en ms, no en fotogramas, para que no dependa de los FPS | Más tiempo de reacción |
| Histéresis | Umbral de entrada y otro de salida en cada medida | El ruido alrededor de un umbral no abre y cierra el gesto | Dos valores por medida que calibrar |
| Tiempo de espera y antirrebote | 0,8 s sin órdenes tras una acción; 1 s sin la dirección contraria | La mano vuelve a su sitio después de deslizar: sin esto, cada avanzar iría seguido de un retroceder | No se pueden repetir órdenes muy rápido |
| Confianza de la mano | `handedness.score` ≥ 0,8 | Las manos mal etiquetadas o a medio detectar no dan órdenes | Puede ignorar manos reales con poca luz o en el borde |
| Exclusión entre gestos | Si encajan dos gestos, no cuenta ninguno; avanzar no cuenta con la palma izquierda levantada | Las transiciones entre posturas pasan por formas intermedias | Hace falta una postura «limpia» |
| Quietud | Los estáticos solo cuentan con la muñeca casi quieta (< 1,5 tamaños de mano/s) | Al hablar, las manos se mueven mientras cambian de forma | Falla con temblor o si la persona se mueve |

**Retroalimentación anticipada**: la página muestra el gesto que se está reconociendo y una barra que se llena durante el tiempo mínimo. Así la persona puede abortar cambiando la mano. Como depende de que la persona la vea, no se puede medir en la repetición. Los tres participantes opinaron que la barra se entendía bien y que el tiempo que tarda en llenarse era el adecuado.

## 5. Evaluación

**Participantes**: 3 personas que no habían programado el sistema (P1, P2, P3; 22 años, los tres diestros, uno con gafas). **Condiciones**: a 1 m de la cámara integrada del mismo portátil para todos, con luz artificial para P1 y P2 y luz natural para P3, 52–58 fps con el delegado GPU (medido en las grabaciones). Se grabó el 25-nov-2026.

**Protocolo**: cada persona hizo, con la versión final, **3 intentos de cada gesto** (24 intentos; avanzar y retroceder, y subir y bajar, cuentan por separado), marcando el inicio de cada intento con una tecla, y una sesión de **actividad normal** (2,0, 2,5 y 1,0 min; 5,5 min en total). El mando se activa con el círculo al principio: los tres primeros intentos son de activación. Todo se grabó (solo los puntos de las manos). La versión **sin defensas** se evaluó repitiendo esas mismas grabaciones con su configuración (§6), así que recibe exactamente los mismos movimientos.

**Medidas**:
- Acierto: exactamente una acción en el intento, y la correcta.
- Involuntaria: cualquier acción en la sesión de actividad.
- Tiempo de reacción: desde que la versión sin defensas habría reconocido el gesto hasta que actúa la versión evaluada. Mide la latencia que añaden las defensas, sin la de la cámara ni la del modelo (mediana de los aciertos).

| Versión | Gesto | Aciertos | Activaciones involuntarias (5,5 min) | Tiempo de reacción |
| --- | --- | --- | --- | --- |
| Sin defensas | Activación (círculo) | 4/9 | 34 | 0 ms · inmediato |
| Final | Activación (círculo) | 8/9 | 0 | 1191 ms · más de medio segundo |
| Sin defensas | Avanzar o retroceder | 4/18 | 12 | 0 ms · inmediato |
| Final | Avanzar o retroceder | 12/18 | 0 | 0 ms · inmediato |
| Sin defensas | Cerrar el vídeo | 1/9 | 214 | 0 ms · inmediato |
| Final | Cerrar el vídeo | 3/9 | 0 | 985 ms · más de medio segundo |
| Sin defensas | Subir o bajar el volumen | 0/18 | 1 | – |
| Final | Subir o bajar el volumen | 0/18 | 0 | – |
| Sin defensas | Pausar / reanudar | 1/9 | 4 | 0 ms · inmediato |
| Final | Pausar / reanudar | 0/9 | 0 | – |
| Sin defensas | Silenciar | 3/9 | 281 | 0 ms · inmediato |
| Final | Silenciar | 0/9 | 0 | – |
| **Sin defensas** | **Total** | **13/72 (18 %)** | **512 (≈ 93/min)** | |
| **Final** | **Total** | **23/72 (32 %)** | **0** | |

Por persona, la versión final acierta 9/24, 9/24 y 5/24; sin defensas, 7/24, 3/24 y 3/24, con 214, 186 y 112 acciones involuntarias. En la fila de activación, las «involuntarias» sin defensas son círculos detectados durante la actividad: en esa versión no bloquean nada.

**Diagnóstico: la final sin el gesto de activación** (mismas grabaciones). Sirve para separar si un gesto no se reconoce o si el mando estaba en reposo:

| Gesto | Círculo | Avanzar o retroceder | Cerrar | Volumen | Pausar | Silenciar | Total | Involuntarias |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Final sin activación | 8/9 | 12/18 | 9/9 | 15/18 | 9/9 | 4/9 | **57/72 (79 %)** | 20 |

**Ablación** (todas las configuraciones con la misma entrada):

| Configuración | Aciertos | Acciones involuntarias | Activaciones del mando involuntarias |
| --- | --- | --- | --- |
| Final | 23/72 | 0 | 0 |
| Final sin gesto de activación | 57/72 | 20 | – |
| Final sin tiempo mínimo | 8/72 | 20 | 8 |
| Final sin histéresis | 23/72 | 0 | 0 |
| Final sin tiempo de espera y antirrebote | 19/72 | 0 | 0 |
| Final sin confianza de la mano | 22/72 | 0 | 0 |
| Final sin exclusión entre gestos | 23/72 | 0 | 0 |
| Final sin quietud | 24/72 | 0 | 0 |
| Sin defensas | 13/72 | 512 | 34 |

Barrido del tiempo mínimo (versión final): ×0 → 8/72 y 20 involuntarias; ×0,5 → 24/72 y 0; ×1 → 23/72 y 0; ×1,5 → 20/72 y 0.

**Análisis: qué falla, cuándo y por qué**

1. **El mando en reposo después de cerrar causa 42 de los 49 fallos de la versión final (86 %).** Por diseño, cerrar el vídeo apaga el mando. En las tres sesiones ocurrió lo mismo: el primer puño acierta, el vídeo se cierra y los participantes siguieron con los demás gestos sin volver a hacer el círculo ni fijarse en el indicador «Mando en reposo». Los 14 intentos siguientes de cada persona (los otros dos puños, el volumen, la pausa y el silencio) se hicieron con el mando apagado. Sin la activación, las mismas grabaciones dan 57/72 (79 %): los gestos se reconocen; lo que falló fue un cambio de estado que el usuario no ve. Es el coste de la defensa de activación: añade un estado que hay que vigilar. Mejoras posibles: que cerrar no apague el mando, o avisar del cambio de forma más visible (sonido, color de toda la pantalla).
2. **Los 7 fallos restantes con el mando activo**:
   - Retroceder de P3 (3/3) por pérdida de la mano: el revés hace que MediaPipe la pierda 243–297 ms, algo más que los 250 ms tolerados (§2).
   - Un avanzar de P1: la mano se perdió 1,5 s.
   - Dos deslizamientos cortos: |dx| 1,17 y 1,01, con umbral 1,2.
   - Un círculo de P3 mantenido unos 0,6 s, cuando hacen falta 0,8.
3. **Silencio (4/9 incluso sin activación).** P1 hizo otro «pico»: los dedos juntos y estirados sin tocar el pulgar (yemas a 0,96 del pulgar). El sistema lo veía como una mano abierta. Igual que «OK», «pico cerrado» se interpreta de formas distintas. En P2 y P3, con los dedos agrupados, MediaPipe pierde la mano en muchos fotogramas, y en los gestos estáticos perder la mano reinicia el tiempo mínimo.
4. **Volumen (15/18 sin activación).** Los fallos son dobles acciones: la vuelta de la mano llega después del bloqueo de 1 s y cuenta como la orden contraria.
5. **Involuntarias sin defensas: 512 en 5,5 min**, casi todas silenciar (281) y cerrar (214). Es la forma de puño o de pico que tiene la mano en reposo o al sujetar algo. Con los umbrales calibrados, más permisivos, y sin histéresis ni tiempo mínimo, cualquier mano medio cerrada dispara. Con las defensas: 0.
6. **Qué aporta cada defensa.** Las dos que importan son la **activación** (sin ella, 20 involuntarias) y el **tiempo mínimo** (sin él, 20 involuntarias, 8 activaciones del mando sin querer y los aciertos caen a 8/72 porque cada intento dispara varias veces). El tiempo de espera y antirrebote sube 4 aciertos (evita dobles acciones) y la confianza de la mano, 1. Con estos datos, la **histéresis** y la **exclusión** no cambian nada: el tiempo mínimo ya estabiliza los gestos. La **quietud** cuesta 1 acierto sin beneficio medible aquí.
7. **Tiempo de reacción.** Los gestos estáticos tardan 1,0–1,2 s, que es su tiempo mínimo (0,6–0,8 s) más lo que tarda la mano en quedarse quieta. Los dinámicos no añaden latencia: la espera está en la postura previa, no en el movimiento.
8. **Reproducibilidad.** En las 6 grabaciones, la repetición con la versión final da exactamente las acciones registradas en vivo.

## 6. Extra: grabar y repetir

Durante la evaluación se graban los 21 puntos de cada mano en cada fotograma, **sin imagen**: no se guardan caras ni el salón de nadie. Como el controlador es determinista, `replay.html` puede pasar esas grabaciones por cualquier configuración:

- **Comparación justa**: todas las versiones reciben exactamente los mismos movimientos. En el Tutorial 4, la «saboteadora» tenía que intentar repetir sus gestos; aquí no hace falta.
- **Ablación**: qué aporta cada defensa por separado (la tabla anterior), no solo «con o sin defensas».
- **Tiempo de reacción en milisegundos**, en lugar de la escala «inmediato / < 0,5 s / > 0,5 s».
- **Barrido del tiempo mínimo** (×0 … ×1,5): curva de coste y beneficio entre involuntarias y reacción.
- **Reproducibilidad**: al repetir una grabación con la versión con la que se hizo salen exactamente las acciones registradas en vivo. Para ello los números se redondean a 4 decimales antes de usarlos también en vivo. En la evaluación se cumplió en las 6 grabaciones.
- **La versión sin defensas, evaluada con los mismos movimientos**: en la evaluación, la versión sin defensas se obtuvo repitiendo las grabaciones de la final. Limitación: las personas se movían sabiendo que había un tiempo mínimo (mantenían los gestos). Con la versión sin defensas en vivo quizá lo habrían hecho más rápido.

## 7. Limitaciones

- **Personas zurdas**: los papeles de las manos son fijos (las órdenes con la derecha). Habría que intercambiarlos con una opción de configuración.
- **Varias personas**: se usa la mano con más confianza de cada etiqueta, pero no se sabe de quién es. Una segunda persona puede dar órdenes o romper un gesto.
- **Distancia**: se usó 1 m y no los 1,5 m del enunciado, porque era la distancia realista en el salón y la habitación donde se usa. Incluso a 1 m, el contacto entre las puntas del pulgar y el índice no se resuelve (§2.1), y con los dedos agrupados (pico) MediaPipe pierde la mano en muchos fotogramas.
- **Protocolo reducido**: 3 intentos por gesto y persona (no 10), actividad de 1–2,5 min (no 3) y la versión sin defensas evaluada por repetición. Con 9 intentos por gesto, un acierto más o menos mueve el porcentaje 11 puntos.
- **Estado del mando poco visible**: el indicador «Mando en reposo» no bastó; tras cerrar, nadie se dio cuenta de que el mando se había apagado (§5).
- **Gestos con nombre ambiguo**: «OK» (pulgar arriba o círculo) y «pico cerrado» (con o sin tocar el pulgar) se hicieron de formas distintas a las programadas. Una demostración visual antes de empezar ayudaría más que la descripción.
- **Iluminación**: con poca luz bajan la confianza y los FPS; la defensa de confianza descarta más manos.
- **Temblor y movilidad reducida**: la quietud y el tiempo mínimo penalizan el temblor, y el pico y el OK piden destreza en los dedos.
- **Etiqueta de la mano**: MediaPipe a veces confunde derecha e izquierda, y el volumen y la pausa dependen de ello.
- **Orientación de la palma**: el signo se ha deducido de los ejes de MediaPipe y hay que comprobarlo con cada cámara.
- **Elicitación**: los gestos propios no se eligieron con personas (§3).
- **Nombre del gesto de activación**: «OK» es ambiguo. En la prueba piloto se hizo el pulgar arriba en vez del círculo, y como el resto de la mano está cerrada el sistema lo veía como un puño (en el 100 % de los fotogramas la punta del pulgar era el punto más alto, frente al 0 % en los puños). Desde entonces la interfaz lo describe como «círculo (no el pulgar arriba)».

## 8. Reflexión y uso de herramientas de IA

⟪**A escribir por el autor**, de forma honesta. Para ayudar a escribirla, esto es lo que se hizo con una herramienta de IA (Claude Code):⟫
- ⟪Lectura del enunciado, el tutorial y las transparencias, y propuesta de opciones para el gesto de activación, los gestos propios y el extra; las decisiones las tomó el autor.⟫
- ⟪Diseño y plan de implementación, código (`gestures.js`, `configs.js`, `controller.js`, `recording.js`, la interfaz de evaluación y `replay.html`), pruebas automáticas con manos sintéticas y este borrador.⟫
- ⟪Lo que hizo el autor: elegir los gestos y el enfoque, calibrar con la cámara, hacer la evaluación con personas, analizar los resultados, grabar el vídeo y revisar la memoria.⟫
- ⟪Qué se aprendió; qué no habría salido igual sin la herramienta; en qué se equivocó o qué hubo que corregir.⟫

## Referencias

1. Vatavu, R.-D. y Zaiti, I.-A. (2014). Leap gestures for TV: insights from an elicitation study. *TVX '14*, 131–138.
2. Li, X., Chen, Y. y Tang, X. (2022). GesPlayer: Using augmented gestures to empower video players. *ISS Companion '22*, 4–8.
3. Jacob, R. J. K. (1990). What you look at is what you get: eye movement-based interaction techniques. *CHI '90*, 11–18.
4. Google AI Edge. Guía de Hand Landmarker para la Web.
