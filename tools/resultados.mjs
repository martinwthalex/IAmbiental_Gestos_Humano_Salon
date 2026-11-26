// Resultados de la evaluación en CSV, con las mismas funciones que replay.html y la memoria.
//
//   node tools/resultados.mjs <salida.csv> <grabacion1.json> <grabacion2.json> ...
//
// Todas las configuraciones se evalúan con la MISMA entrada: las grabaciones que se pasen. Así la
// versión sin defensas se obtiene repitiendo las grabaciones de la final, como en la memoria (§5).
import { readFileSync, writeFileSync } from "node:fs";
import { CONFIG_NAMES } from "../configs.js";
import { parseRecording, evaluate, toCSV } from "../recording.js";

const [out, ...files] = process.argv.slice(2);
if (!out || !files.length) {
  console.error("Uso: node tools/resultados.mjs <salida.csv> <grabacion1.json> [grabacion2.json …]");
  process.exit(1);
}
const recordings = files.map((file) => parseRecording(JSON.parse(readFileSync(file, "utf8"))));
const ms = (v) => (v === null ? "" : String(Math.round(v)));
const minutes = (recs) => evaluate(recs, ["final"]).totals[0].activityMinutes.toFixed(1);
const rows = [];

rows.push(["# Tabla del enunciado (misma entrada para las dos versiones)"]);
rows.push(["version", "gesto", "aciertos", "intentos", "involuntarias", "minutos_actividad", "reaccion_mediana_ms", "escala"]);
for (const r of evaluate(recordings, ["sin-defensas", "final"]).table) {
  rows.push([r.config, r.label, r.hits, r.attempts, r.involuntary, minutes(recordings), ms(r.reactionMedianMs), r.bucket]);
}

rows.push([], ["# Diagnóstico: versión final sin el gesto de activación"]);
rows.push(["gesto", "aciertos", "intentos", "involuntarias", "reaccion_mediana_ms"]);
for (const r of evaluate(recordings, ["final-sin-activation"]).table) {
  rows.push([r.label, r.hits, r.attempts, r.involuntary, ms(r.reactionMedianMs)]);
}

rows.push([], ["# Ablación: la versión final quitando una defensa cada vez"]);
rows.push(["configuracion", "aciertos", "intentos", "acciones_involuntarias", "activaciones_del_mando_involuntarias", "reaccion_mediana_ms"]);
for (const t of evaluate(recordings, CONFIG_NAMES).totals) {
  rows.push([t.config, t.hits, t.attempts, t.involuntary, t.activations, ms(t.reactionMedianMs)]);
}

rows.push([], ["# Por participante"]);
rows.push(["participante", "configuracion", "aciertos", "intentos", "involuntarias", "minutos_actividad"]);
const people = [...new Set(recordings.map((r) => r.meta.participante ?? "?"))];
for (const person of people) {
  const mine = recordings.filter((r) => (r.meta.participante ?? "?") === person);
  for (const t of evaluate(mine, ["sin-defensas", "final"]).totals) {
    rows.push([person, t.config, t.hits, t.attempts, t.involuntary, t.activityMinutes.toFixed(1)]);
  }
}

rows.push([], ["# Reproducibilidad: la repetición con su versión da las mismas acciones que en vivo"]);
rows.push(["grabacion", "version", "coincide"]);
for (const r of evaluate(recordings, []).reproducibility) rows.push([r.name, r.version, r.ok ? "sí" : "no"]);

// La marca UTF-8 (BOM) hace que Excel en Windows muestre bien los acentos y los emojis
writeFileSync(out, "﻿" + toCSV(rows) + "\n");
console.log(`${out}: ${rows.length} filas a partir de ${recordings.length} grabaciones`);
