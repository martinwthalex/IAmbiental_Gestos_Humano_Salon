// Página de repetición: carga grabaciones, las pasa por cada configuración y muestra las tablas.
// Toda la lógica está en recording.js (probada con npm test); aquí solo está la interfaz.
import { CONFIG_NAMES, DEFENSES, PARAMS, makeConfig } from "./configs.js";
import { parseRecording, evaluate, toCSV, liveSet, ablationSet } from "./recording.js";

const DEFENSE_NAMES = {
  activation: "gesto de activación",
  hold: "tiempo mínimo",
  hysteresis: "histéresis",
  cooldown: "tiempo de espera y antirrebote",
  handConfidence: "confianza de la mano",
  exclusion: "exclusión entre gestos",
  stillness: "quietud",
};
const SWEEP_FACTORS = [0, 0.25, 0.5, 0.75, 1, 1.5];

const configLabel = (name) =>
  name === "sin-defensas"
    ? "Sin defensas"
    : name === "final"
      ? "Final"
      : name.startsWith("final-sin-")
        ? `Final sin ${DEFENSE_NAMES[name.slice(10)]}`
        : name;

const statusEl = document.querySelector("#status");
const btnRun = document.querySelector("#btnRun");
const btnCSV = document.querySelector("#btnCSV");
let recordings = [];
let csvRows = [];

// Casillas de configuraciones (todas marcadas)
for (const name of CONFIG_NAMES) {
  const label = document.createElement("label");
  label.innerHTML = `<input type="checkbox" value="${name}" checked /> ${configLabel(name)}`;
  document.querySelector("#configs").append(label);
}

document.querySelector("#files").addEventListener("change", async (event) => {
  recordings = [];
  const list = document.querySelector("#fileList");
  list.replaceChildren();
  const errors = [];
  for (const file of event.target.files) {
    const li = document.createElement("li");
    try {
      const rec = parseRecording(JSON.parse(await file.text()));
      rec.fileName = file.name;
      recordings.push(rec);
      const m = rec.meta;
      li.textContent = `${file.name}: ${m.participante ?? "?"} · ${m.sesion ?? "?"} · grabada con «${m.version ?? "?"}» · ${rec.frames.length} fotogramas · ${rec.marks.length} marcas`;
    } catch (error) {
      const message = error instanceof SyntaxError ? "no es un JSON válido" : error.message;
      errors.push(`${file.name}: ${message}`);
      li.textContent = `✘ ${file.name}: ${message}`;
    }
    list.append(li);
  }
  btnRun.disabled = recordings.length === 0;
  statusEl.textContent = errors.length
    ? `No se han podido leer ${errors.length} fichero(s). ${errors.join(" · ")}`
    : `${recordings.length} grabación(es) cargada(s). Pulsa «Ejecutar».`;
});

const ms = (v) => (v === null || v === undefined ? "–" : `${Math.round(v)} ms`);
const pct = (hits, attempts) => (attempts ? `${hits}/${attempts} (${Math.round((100 * hits) / attempts)} %)` : "–");

function fillTable(table, header, rows) {
  table.replaceChildren();
  const thead = table.createTHead().insertRow();
  for (const h of header) thead.append(Object.assign(document.createElement("th"), { textContent: h }));
  const body = table.createTBody();
  for (const row of rows) {
    const tr = body.insertRow();
    for (const cell of row) tr.insertCell().textContent = cell;
  }
}

function run() {
  const selected = [...document.querySelectorAll("#configs input:checked")].map((input) => input.value);
  if (!selected.length) {
    statusEl.textContent = "Elige al menos una configuración.";
    return;
  }
  // Tabla del enunciado: cada versión con SUS grabaciones (equivale a los datos en vivo)
  const header = ["Versión", "Gesto", "Aciertos", "Activaciones involuntarias", "Tiempo de reacción (mediana)", "Escala"];
  const mainRows = [];
  for (const version of ["sin-defensas", "final"].filter((v) => selected.includes(v))) {
    const live = evaluate(liveSet(recordings, version), [version]);
    const minutes = live.totals[0].activityMinutes;
    for (const r of live.table) {
      mainRows.push([
        configLabel(r.config),
        r.label,
        pct(r.hits, r.attempts),
        minutes ? `${r.involuntary} en ${minutes.toFixed(1)} min` : "– (sin sesión de actividad)",
        ms(r.reactionMedianMs),
        r.bucket,
      ]);
    }
  }
  fillTable(document.querySelector("#tableMain"), header, mainRows);

  // Ablación y barrido: todas las configuraciones con la MISMA entrada (intentos de la final + actividad)
  const same = ablationSet(recordings);
  const { totals } = evaluate(same, selected);
  const { reproducibility } = evaluate(recordings, []);

  // Ablación: totales por configuración y diferencia con la final
  const final = totals.find((t) => t.config === "final");
  const delta = (value, base) => (base === undefined || value === null || base === null ? "" : ` (${value - base >= 0 ? "+" : ""}${Math.round(value - base)})`);
  const ablationHeader = ["Configuración", "Aciertos", "Acciones involuntarias", "Activaciones del mando", "Reacción (mediana)"];
  const ablationRows = totals.map((t) => [
    configLabel(t.config),
    pct(t.hits, t.attempts) + delta(t.hits, final?.hits),
    String(t.involuntary) + delta(t.involuntary, final?.involuntary),
    String(t.activations),
    ms(t.reactionMedianMs) + delta(t.reactionMedianMs, final?.reactionMedianMs),
  ]);
  fillTable(document.querySelector("#tableAblation"), ablationHeader, ablationRows);

  // Barrido del tiempo mínimo (opcional)
  const sweepOn = document.querySelector("#sweep").checked;
  const sweepRows = [];
  if (sweepOn) {
    const configs = SWEEP_FACTORS.map((factor) => {
      const holdMs = Object.fromEntries(Object.entries(PARAMS.holdMs).map(([k, v]) => [k, v * factor]));
      return { ...makeConfig("final", { holdMs }), name: `final ×${String(factor).replace(".", ",")}` };
    });
    for (const t of evaluate(same, configs).totals) {
      sweepRows.push([t.config, pct(t.hits, t.attempts), String(t.involuntary), String(t.activations), ms(t.reactionMedianMs)]);
    }
    fillTable(document.querySelector("#tableSweep"), ["Tiempos mínimos", ...ablationHeader.slice(1)], sweepRows);
  }
  document.querySelector("#tableSweep").hidden = !sweepOn;
  document.querySelector("#sweepTitle").hidden = !sweepOn;

  // Reproducibilidad
  const repro = document.querySelector("#repro");
  repro.replaceChildren(
    ...reproducibility.map((r) =>
      Object.assign(document.createElement("li"), {
        textContent: `${r.ok ? "✔" : "✘"} ${r.name}: ${r.ok ? "mismas acciones que en vivo" : "las acciones no coinciden con las de la grabación"}`,
      }),
    ),
  );

  csvRows = [
    header,
    ...mainRows,
    [],
    ablationHeader,
    ...ablationRows,
    ...(sweepOn ? [[], ["Tiempos mínimos", ...ablationHeader.slice(1)], ...sweepRows] : []),
  ];
  btnCSV.disabled = false;
  statusEl.textContent = `Repetidas ${recordings.length} grabación(es) con ${selected.length} configuración(es).`;
}

btnRun.addEventListener("click", () => {
  statusEl.textContent = "Calculando…";
  btnRun.disabled = true;
  // Deja pintar «Calculando…» antes del cálculo, que es síncrono
  setTimeout(() => {
    try {
      run();
    } catch (error) {
      console.error(error);
      statusEl.textContent = `Error: ${error.message}`;
    } finally {
      btnRun.disabled = false;
    }
  }, 30);
});

btnCSV.addEventListener("click", () => {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([toCSV(csvRows)], { type: "text/csv" }));
  link.download = "resultados-repeticion.csv";
  link.click();
  URL.revokeObjectURL(link.href);
});
