// What the AI costs: every answer comes with the tokens it took (Gemini's usageMetadata, the backup provider's usage),
// added up in consumo_ia by day, provider and model, and .consumo turns them into dollars. It started counting with
// 3.18: nothing before that was kept anywhere, so the first days are all there is.
//
// The price is the paid API's, per million tokens: on the free tier the tokens cost nothing, but it's what the same
// use would cost on a paid key, which is what's worth knowing before moving to one. Thinking is billed as output.
// A model with no price here is counted in tokens and said to have none.
import { sumarConsumoIA, consumoIADesde, primerDiaConsumoIA } from "../database-functions.js";
import { DIA_MS } from "./tiempo.js";

export const PRECIOS = {
  "gemini-3.6-flash": { entrada: 0.75, salida: 3.75, cacheada: 0.075 },
  "gemini-3.5-flash-lite": { entrada: 0.3, salida: 2.5, cacheada: 0.03 },
  "gemini-3-flash-preview": { entrada: 0.5, salida: 3.0, cacheada: 0.05 },
  "gemini-3.8-flash": { entrada: 0.75, salida: 3.75, cacheada: 0.075 },
};

export const _dep = { sumar: sumarConsumoIA, filas: consumoIADesde, primerDia: primerDiaConsumoIA, ahora: () => Date.now() };

const n = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.round(Number(v)) : 0);

// "AAAA-MM-DD" in the bot's time zone (arranque.js sets it).
export function diaDe(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// The tokens of one answer, whichever shape they come in. Never throws: counting can't break an answer.
export function anotarUso(proveedor, modelo, uso) {
  try {
    if (!uso || typeof uso !== "object") return;
    const gemini = "promptTokenCount" in uso || "candidatesTokenCount" in uso;
    const fila = gemini
      ? { entrada: n(uso.promptTokenCount), salida: n(uso.candidatesTokenCount), pensado: n(uso.thoughtsTokenCount), cacheada: n(uso.cachedContentTokenCount) }
      : { entrada: n(uso.prompt_tokens), salida: n(uso.completion_tokens), pensado: n(uso.completion_tokens_details?.reasoning_tokens), cacheada: n(uso.prompt_tokens_details?.cached_tokens) };
    // OpenAI-style usage already counts the reasoning inside completion_tokens; Gemini's doesn't.
    if (!gemini) fila.salida = Math.max(0, fila.salida - fila.pensado);
    _dep.sumar(diaDe(_dep.ahora()), proveedor, modelo, { llamadas: 1, ...fila });
  } catch (e) {
    console.error("[consumo-ia]", e?.message || e);
  }
}

export function anotarSinCuota(proveedor, modelo) {
  try {
    _dep.sumar(diaDe(_dep.ahora()), proveedor, modelo, { sinCuota: 1 });
  } catch (e) {
    console.error("[consumo-ia]", e?.message || e);
  }
}

// Dollars for a row { modelo, entrada, salida, pensado, cacheada }, or null with no price for the model.
export function costo({ modelo, entrada = 0, salida = 0, pensado = 0, cacheada = 0 }) {
  const p = PRECIOS[modelo];
  if (!p) return null;
  const c = Math.min(cacheada, entrada);
  return ((entrada - c) * p.entrada + c * p.cacheada + (salida + pensado) * p.salida) / 1e6;
}

const dolares = (x) => (x > 0 && x < 0.01 ? "menos de US$ 0,01" : `US$ ${x.toFixed(2).replace(".", ",")}`);
const miles = (x) => Number(x || 0).toLocaleString("es-UY");

// The text of .consumo over the last `dias` days (today included).
export function textoConsumo(dias = 30) {
  const ahora = _dep.ahora();
  const primero = _dep.primerDia();
  if (!primero) return "🧮 Todavía no tengo ninguna consulta a la IA anotada.\n\n_Empecé a contar con la versión 3.18: lo de antes no quedó guardado en ningún lado._";
  const desde = diaDe(ahora - (dias - 1) * DIA_MS);
  const filas = _dep.filas(desde);
  const porModelo = new Map();
  let total = 0, llamadas = 0, tokens = 0, sinCuota = 0, sinPrecio = false;
  for (const f of filas) {
    const clave = `${f.modelo}${f.proveedor === "gemini" ? "" : ` (${f.proveedor})`}`;
    const a = porModelo.get(clave) || { llamadas: 0, tokens: 0, costo: 0, sinPrecio: false, sinCuota: 0 };
    const c = costo(f);
    a.llamadas += f.llamadas;
    a.tokens += f.entrada + f.salida + f.pensado;
    a.sinCuota += f.sinCuota;
    if (c == null) { if (f.llamadas) a.sinPrecio = sinPrecio = true; } else a.costo += c;
    porModelo.set(clave, a);
    total += c || 0;
    llamadas += f.llamadas;
    tokens += f.entrada + f.salida + f.pensado;
    sinCuota += f.sinCuota;
  }
  // Days actually measured in the period: from the later of its start and the first day counted, to today.
  const inicio = primero > desde ? primero : desde;
  const medidos = Math.max(1, Math.round((new Date(`${diaDe(ahora)}T12:00`) - new Date(`${inicio}T12:00`)) / DIA_MS) + 1);
  const lineas = [...porModelo.entries()]
    .filter(([, a]) => a.llamadas || a.sinCuota)
    .sort((x, y) => y[1].costo - x[1].costo || y[1].llamadas - x[1].llamadas)
    .map(([modelo, a]) => `• *${modelo}*: ${miles(a.llamadas)} consulta(s), ${miles(a.tokens)} tokens, ${a.sinPrecio ? "sin precio cargado" : dolares(a.costo)}${a.sinCuota ? ` · ${a.sinCuota} vez/veces sin cuota` : ""}`);
  const partes = [
    `🧮 *Consumo de IA* — ${medidos === 1 ? "hoy" : `últimos ${medidos} días`}`,
    "",
    lineas.length ? lineas.join("\n") : "Ninguna consulta en este período.",
    "",
    `Total: *${dolares(total)}*${sinPrecio ? " (sin contar los modelos sin precio)" : ""} en ${miles(llamadas)} consultas y ${miles(tokens)} tokens.`,
  ];
  if (llamadas) partes.push(`Al mes, a este ritmo: unos *${dolares((total / medidos) * 30)}*${medidos < 7 ? " (con tan pocos días medidos es apenas una idea)" : ""}.`);
  if (sinCuota) partes.push(`Se quedó sin cuota ${sinCuota} vez/veces y pasó al modelo siguiente.`);
  partes.push("", `_Precio de la API paga de Google. Cuento desde el ${primero.split("-").reverse().join("/")}: lo de antes no quedó guardado._`);
  return partes.join("\n");
}
