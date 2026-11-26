# P2 · El mando gestual del salón

Mando gestual para la televisión del salón con **MediaPipe Hand Landmarker 1.2.2**, hecho sobre la plantilla de la práctica. Responde a los gestos intencionados y no al resto de lo que se hace en un salón (el problema de Midas).

## Cómo ejecutarlo

1. Copia un vídeo en esta carpeta con el nombre `video.mp4`. No está en el repositorio por su tamaño.
2. Sirve la carpeta con un servidor que admita peticiones parciales, para poder saltar en el vídeo:
   - `npx serve` y abre la dirección que indique (por ejemplo, http://localhost:3000), o
   - Live Server en VS Code.

   Con `python -m http.server` el vídeo se reproduce, pero no se puede saltar a otro instante.
3. Pulsa **Activar cámara**. Siéntate a la distancia del sofá. Los umbrales están calibrados a 1 m (ver «Calibración»).

| URL | Qué abre |
| --- | --- |
| `index.html?version=final` | Versión final, con todas las defensas (por defecto) |
| `index.html?version=sin-defensas` | Solo los gestos: sin gesto de activación y sin defensas |
| `index.html?delegate=cpu` | Fuerza la CPU (de la plantilla) |
| `replay.html` | Repetición de grabaciones y tablas de la evaluación |

## Gestos

Los gestos de una mano se hacen con la **derecha**.

| Gesto | Cómo | Acción |
| --- | --- | --- |
| Activar | **Círculo 👌**: pulgar e índice en círculo y los demás dedos estirados (no el pulgar arriba 👍), durante 0,8 s | El mando escucha 20 s; cada orden los renueva |
| Avanzar / retroceder | Mano abierta, dedos hacia arriba, **deslizar** hacia tu derecha o tu izquierda | ±10 s |
| Cerrar | **Puño** durante 0,6 s | Cierra el vídeo (el botón «Reabrir vídeo» lo vuelve a mostrar) |
| Volumen | **Índice** derecho estirado + **palma izquierda** hacia la cámara; subir o bajar la mano derecha | ±10 % |
| Pausar / reanudar | **Dos palmas** hacia la cámara, quietas, durante 0,6 s | Pausa o reanuda |
| Silenciar | **Pico cerrado** (las yemas tocan el pulgar) durante 0,5 s | Silencia o quita el silencio |

## Defensas contra el problema de Midas

En la versión final están todas activadas. Cada una se puede apagar por separado en `configs.js` (`makeConfig("final-sin-<defensa>")`), que es lo que hace la ablación de `replay.html`.

| Defensa | Qué hace |
| --- | --- |
| `activation` | Solo se aceptan órdenes en los 20 s siguientes al OK |
| `hold` | Los gestos estáticos se mantienen 0,5–0,8 s; los dinámicos, con la postura estable 150 ms |
| `hysteresis` | Dos umbrales por medida: uno para entrar y otro para salir |
| `cooldown` | 0,8 s sin órdenes tras una acción, y 1 s sin la dirección contraria tras deslizar o cambiar el volumen |
| `handConfidence` | Solo cuentan las manos con `handedness.score ≥ 0,8` |
| `exclusion` | Si encajan dos gestos a la vez, no cuenta ninguno |
| `stillness` | Los gestos estáticos solo cuentan con la muñeca quieta |

También hay **retroalimentación anticipada**: el nombre del gesto que se está reconociendo y una barra que se llena antes de actuar.

## Calibración

Despliega **Medidas (calibración)** en la página: muestra las medidas de cada mano (extensión de los dedos, pinza, yemas, orientación de la palma, desplazamiento…) y qué valor mirar en cada postura. Los umbrales están en `configs.js`.

Para calibrar con datos, graba una sesión de intentos (cada gesto varias veces, con su tecla) y otra de actividad normal a la distancia real, y ejecuta:

```
node tools/calibrar.mjs grabacion-…-intencionados-….json grabacion-…-actividad-….json
```

Saca una tabla con la distribución (p10 · mediana · p90) de cada medida en cada gesto y en la actividad, los umbrales actuales y los aciertos e involuntarias al repetir las grabaciones.

## Evaluación (protocolo)

Con al menos 3 personas que no hayan programado el sistema, a ≥ 1,5 m (anota la distancia):

1. Elige la versión (`Sin defensas` y después `Final`, o al revés con la mitad de las personas para compensar el aprendizaje).
2. **Intentos intencionados**: sesión «Intentos intencionados» → **Grabar**. Antes de cada intento, pulsa la tecla del gesto que vas a pedir (es la marca de inicio del intento): `0` activar · `1` avanzar · `2` retroceder · `3` cerrar · `4` subir volumen · `5` bajar volumen · `6` pausar · `7` silenciar. 10 intentos por gesto (por ejemplo, 5 de avanzar y 5 de retroceder). **Parar y descargar**.
3. **Actividad normal**: sesión «Actividad normal (3 min)» → **Grabar**. Durante 3 minutos la persona habla gesticulando, bebe, mira el móvil… La grabación se para y se descarga sola.
4. Repite 2 y 3 con la otra versión.
5. Abre `replay.html`, carga todas las grabaciones y pulsa **Ejecutar**. Obtienes:
   - la tabla del enunciado, con cada versión evaluada con sus propias grabaciones (equivale a los datos en vivo), con aciertos, involuntarias y reacción en ms y en la escala del enunciado;
   - la ablación de las defensas, con la **misma entrada** para todas las configuraciones: los intentos grabados con la versión final (en la sin defensas nadie hace el OK) y todas las sesiones de actividad;
   - la comprobación de reproducibilidad y un CSV.

El registro de acciones de la plantilla (CSV) sigue funcionando igual y sirve para contrastar.

Para sacar en CSV todas las tablas de la memoria (tabla del enunciado, diagnóstico sin activación, ablación, por participante y reproducibilidad), evaluando todas las configuraciones con las mismas grabaciones:

```
node tools/resultados.mjs docs/resultados-evaluacion.csv grabacion-P1-….json grabacion-P2-….json …
```

`docs/resultados-evaluacion.csv` contiene los resultados de la evaluación con P1–P3.

Las grabaciones solo contienen los puntos de las manos, no imágenes. Para probar `replay.html` sin cámara: `node tools/demo-recording.mjs` genera grabaciones **sintéticas** (las dos sesiones con cada versión) en `grabaciones/`. No son datos de la evaluación.

## Pruebas

```
npm test
```

Ejecuta las pruebas de la lógica con el ejecutor de pruebas de Node (`node:test`, Node 22 o superior), sin cámara ni navegador. Usan manos sintéticas.

## Ficheros

| Fichero | Contenido |
| --- | --- |
| `index.html`, `index.js`, `style.css` | Página de la plantilla. `recognizeGestures()` (sección 6) conecta con los módulos; la sección 8 es la interfaz de evaluación |
| `gestures.js` | Medidas de la mano relativas a su tamaño (sin DOM) |
| `configs.js` | Umbrales, tiempos y defensas de cada versión |
| `controller.js` | Activación, gestos estáticos y dinámicos y defensas → acciones (sin DOM, determinista) |
| `recording.js` | Grabación, repetición y métricas |
| `replay.html`, `replay.js` | Página de repetición |
| `tests/` | Pruebas (`npm test`) y manos sintéticas |
| `tools/demo-recording.mjs` | Genera grabaciones sintéticas de demostración |
| `docs/memoria.md` | Borrador de la memoria |
| `docs/guion-video.md` | Guion del vídeo de 2 minutos |

## Tecnologías

Solo las de la práctica: MediaPipe Tasks Vision 1.2.2 (Hand Landmarker) desde la CDN fijada en la plantilla, HTML, CSS y JavaScript del navegador. Para las pruebas se usa el ejecutor de pruebas que trae Node (`node:test`), sin dependencias.
