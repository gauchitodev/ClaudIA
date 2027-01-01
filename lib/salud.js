// .salud: how steady the setup under the bot is (the tablet, the network, the process), and how exposed its number is
// to being banned, each from 0 to 100. .estado tells how it is right now and .enviados what it sent; this one, how it
// has been holding.
//
// Steadiness is measured, not guessed: each stretch connected to WhatsApp is a row (conexion_tramos), stretched every
// minute while it lasts. A tablet that dies runs no code on the way out, so the row just stops there, and the gap until
// the next one is the time it was down. It counts from the first stretch this version wrote: nothing is known of before.
//
// The risk is an estimate. WhatsApp doesn't publish what gets a number banned: the points below are this bot's own, from
// what it can count (how much it sends, how much of the talk is its own, private chats, the times WhatsApp turned it
// down), and .salud says so.
import { abrirTramo, anotarRechazo, cerrarTramo, enviosBotPorChat, enviosBotPorDiaYTipo, estirarTramo, mayorHoraDeEnvios, mensajesDeGruposPorDia, podarConexion, primerDiaEnviosBot, rechazosDesde, tramosDesde, ultimoTramo } from "../database-functions.js";
import { ultimosDias } from "./actividad.js";
import { REEMPLAZADA } from "#core/whatsapp/reconexion";
import { DIA_MS, duracion, textoFecha } from "./tiempo.js";

const MINUTO = 60 * 1000;
const HORA = 60 * MINUTO;
export const SALUD = {
  LATIDO_MS: MINUTO,
  // A beat this late means the process was frozen (Android suspended the device): that time nobody was served.
  DORMIDA_MS: 5 * MINUTO,
  DIAS: 7, // the days both figures look at
  MINIMO_MS: HORA, // with less measured than this there's no score yet
  RECHAZOS_DIAS: 30,
  GUARDAR_DIAS: 90,
  // Steadiness: 100 is never down. Being down a quarter of the time is 0, and so is a cut an hour.
  CAIDA_QUE_ES_CERO: 0.25,
  CORTES_POR_DIA_QUE_ES_CERO: 24,
};

// ---------- the connection, as it goes ----------

let tramo = null; // the open stretch's id; null while there's no connection
let reloj = null;
let error = false; // whether the process is going out by an uncaught error

// How a stretch ended, when it wasn't WhatsApp's code: "reinicio", on purpose (an update, Ctrl+C); "error", an uncaught
// one; "dormida", frozen; "" when nothing ran at the end: killed, or without power.
const REINICIO = "reinicio";

export function anotarConexion(ahora = Date.now()) {
  if (tramo !== null) cerrarTramo(tramo, ahora, "otra");
  tramo = abrirTramo(ahora);
}

export function latirConexion(ahora = Date.now()) {
  if (tramo === null) return;
  const { hasta } = ultimoTramo();
  if (ahora - hasta > SALUD.DORMIDA_MS) {
    cerrarTramo(tramo, hasta, "dormida");
    tramo = abrirTramo(ahora);
  } else estirarTramo(tramo, ahora);
}

// The connection closed, with WhatsApp's code. Baileys closes once more on each try that fails: those have no stretch
// open, and only count if they are WhatsApp turning the bot down.
export function anotarCorte(codigo, ahora = Date.now()) {
  if ([401, 403, 405, REEMPLAZADA].includes(codigo)) anotarRechazo(ahora, codigo);
  terminar(String(codigo ?? "desconocido"), ahora);
}

function terminar(fin, ahora) {
  if (tramo === null) return;
  const { hasta } = ultimoTramo();
  cerrarTramo(tramo, ahora - hasta > SALUD.DORMIDA_MS ? hasta : ahora, fin);
  tramo = null;
}

// Nothing here may take the connection down with it: main.js calls these from its events.
export const sinRomper = (hacer, ...args) => {
  try {
    hacer(...args);
  } catch (e) {
    console.error("[salud]", e?.message || e);
  }
};

export function iniciarSalud(proceso = process) {
  if (reloj) return;
  sinRomper(() => podarConexion(Date.now() - SALUD.GUARDAR_DIAS * DIA_MS));
  reloj = setInterval(() => sinRomper(latirConexion), SALUD.LATIDO_MS);
  reloj.unref?.();
  proceso.on("uncaughtExceptionMonitor", () => (error = true));
  proceso.on("exit", () => sinRomper(() => terminar(error ? "error" : REINICIO, Date.now())));
}

// ---------- steadiness ----------

// { puntaje, desde, medidoMs, arribaMs, cortes: [{ cuando, duro }], reinicios } over the last SALUD.DIAS days, or since
// it's measured; puntaje null with too little measured, and null altogether with nothing. A restart on purpose isn't a
// cut, but the time it took is time down.
export function estabilidad(ahora = Date.now()) {
  const limite = ahora - SALUD.DIAS * DIA_MS;
  const filas = tramosDesde(limite);
  if (!filas.length) {
    // Down for the whole window, or never measured.
    const ultimo = ultimoTramo();
    return ultimo ? { puntaje: 0, desde: limite, medidoMs: ahora - limite, arribaMs: 0, cortes: [{ cuando: ultimo.hasta, duro: ahora - ultimo.hasta }], reinicios: 0 } : null;
  }
  const desde = Math.max(limite, filas[0].primero);
  const medidoMs = Math.max(0, ahora - desde);
  let arribaMs = 0;
  let reinicios = 0;
  const cortes = [];
  filas.forEach((f, i) => {
    const abierto = f.id === tramo;
    // The open one goes to its last beat, or to now if that was just a moment ago.
    const hasta = abierto && ahora - f.hasta <= SALUD.DORMIDA_MS ? ahora : f.hasta;
    arribaMs += Math.max(0, Math.min(hasta, ahora) - Math.max(f.desde, desde));
    if (abierto) return;
    if (f.fin === REINICIO) reinicios++;
    else cortes.push({ cuando: f.hasta, duro: (filas[i + 1]?.desde ?? ahora) - f.hasta });
  });
  if (medidoMs < SALUD.MINIMO_MS) return { puntaje: null, desde, medidoMs, arribaMs, cortes, reinicios };
  const abajo = 1 - arribaMs / medidoMs;
  // Per day, and over a whole one at least: a cut in the first hour isn't 24 a day.
  const porDia = cortes.length / Math.max(1, medidoMs / DIA_MS);
  const crudo = 100 * Math.max(0, 1 - abajo / SALUD.CAIDA_QUE_ES_CERO) * Math.max(0, 1 - porDia / SALUD.CORTES_POR_DIA_QUE_ES_CERO);
  // 100 is for the one that never fell: any cut leaves it at 99 at most.
  const puntaje = cortes.length ? Math.min(99, Math.round(crudo)) : Math.round(crudo);
  return { puntaje, desde, medidoMs, arribaMs, cortes, reinicios };
}

// ---------- the risk of a ban ----------

// The points a figure gives: those of the highest step it reaches.
const escalon = (valor, escalones) => escalones.reduce((puntos, [desde, p]) => (valor >= desde ? p : puntos), 0);
const POR_DIA = [[300, 10], [800, 20], [2000, 35]]; // messages a day
const POR_HORA = [[60, 5], [150, 12], [300, 20]]; // the busiest hour
const PROPORCION = [[0.5, 5], [1, 12], [2, 20]]; // the bot's messages for each one of the people's
const PRIVADOS = [[50, 5], [150, 12], [400, 20]]; // sends by private a day
const RECHAZO = { 403: 60, 401: 30, 440: 10, 405: 5 }; // the worst one seen, once

// { puntaje, nivel, porDia, pico, proporcion, privados, rechazos }, or null with no sends counted. Averages over whole
// days, today aside (unless today is all there is).
export function riesgo(ahora = Date.now()) {
  const hoy = new Date(ahora);
  const primero = primerDiaEnviosBot();
  const rechazos = rechazosDesde(ahora - SALUD.RECHAZOS_DIAS * DIA_MS);
  if (!primero && !rechazos.length) return null;
  const todos = ultimosDias(hoy, SALUD.DIAS + 1);
  const enteros = todos.slice(1).filter((d) => primero && d >= primero);
  const dias = enteros.length ? enteros : todos.slice(0, 1);
  // A reaction or a deletion isn't a message: they don't weigh.
  const mensajes = enviosBotPorDiaYTipo(dias)
    .filter((r) => r.tipo !== "reaccion" && r.tipo !== "borrado")
    .reduce((t, r) => t + r.total, 0);
  const gente = mensajesDeGruposPorDia(dias).reduce((t, r) => t + r.total, 0);
  const porDia = mensajes / dias.length;
  const pico = mayorHoraDeEnvios(dias);
  const proporcion = gente ? mensajes / gente : null;
  const privados = (enviosBotPorChat(dias).find((r) => r.chat === "privado")?.total || 0) / dias.length;
  // With few messages the share says nothing: a quiet group and one command are already a half.
  const puntos = escalon(porDia, POR_DIA) + escalon(pico, POR_HORA) + (proporcion !== null && porDia >= 50 ? escalon(proporcion, PROPORCION) : 0) + escalon(privados, PRIVADOS) + Math.max(0, ...rechazos.map((r) => RECHAZO[r.codigo] || 0));
  const puntaje = Math.min(100, puntos);
  return { puntaje, nivel: puntaje < 25 ? "bajo" : puntaje < 50 ? "medio" : "alto", porDia, pico, proporcion, privados, rechazos };
}

// ---------- .salud ----------

const COMO_VIENE = [[99, "una roca"], [90, "muy firme"], [75, "bastante firme"], [50, "a los tumbos"], [25, "floja"], [0, "se cae a cada rato"]];
const LUZ = { bajo: "🟢", medio: "🟡", alto: "🔴" };
const QUE_RECHAZO = { 401: "me cerró la sesión", 403: "me rechazó el número", 405: "me rechazó la versión", 440: "otra conexión me sacó la sesión" };
const coma = (n, decimales) => n.toLocaleString("es-UY", { maximumFractionDigits: decimales, useGrouping: false }).replace(".", ",");
const veces = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
// Rounded down, so that 99.97 % with a cut doesn't read as 100 %.
const porciento = (parte) => coma(Math.floor(parte * 1000) / 10, 1);

function lineasEstabilidad(e, ahora) {
  if (!e) return ["📶 *Estabilidad:* todavía no tengo nada medido."];
  if (e.puntaje === null) return [`📶 *Estabilidad:* recién empiezo a medir (hace ${duracion(e.medidoMs)}); con una hora ya te digo.`];
  const lineas = [`📶 *Estabilidad: ${e.puntaje}/100* · ${COMO_VIENE.find(([desde]) => e.puntaje >= desde)[1]}`];
  const periodo = e.medidoMs >= SALUD.DIAS * DIA_MS ? `los últimos ${SALUD.DIAS} días` : `lo que llevo midiendo (${duracion(e.medidoMs)})`;
  lineas.push(`Conectada el ${porciento(e.arribaMs / e.medidoMs)} % de ${periodo}`);
  const reinicios = e.reinicios ? ` · ${veces(e.reinicios, "reinicio", "reinicios")} a propósito` : "";
  if (!e.cortes.length) lineas.push(`Sin cortes${reinicios}`);
  else {
    const largo = Math.max(...e.cortes.map((c) => c.duro));
    const ultimo = e.cortes.at(-1);
    lineas.push(`${veces(e.cortes.length, "corte", "cortes")}, ${e.cortes.length === 1 ? "de" : "el más largo de"} ${duracion(largo)}${reinicios}`);
    lineas.push(`Último corte: ${textoFecha(ultimo.cuando, ahora)}`);
  }
  return lineas;
}

function lineasRiesgo(r, ahora) {
  if (!r) return ["🎲 *Riesgo de bloqueo:* todavía no tengo envíos contados."];
  const lineas = [`🎲 *Riesgo de bloqueo: ${r.puntaje}/100* · ${LUZ[r.nivel]} ${r.nivel}`];
  lineas.push(`Mando ${veces(Math.round(r.porDia), "mensaje", "mensajes")} por día; en la hora más cargada, ${r.pico}`);
  if (r.proporcion !== null) lineas.push(`Por cada 100 mensajes de la gente, ${Math.round(r.proporcion * 100)} míos`);
  lineas.push(`Por privado, ${Math.round(r.privados)} por día`);
  if (r.rechazos.length) {
    const ultimo = r.rechazos.at(-1);
    lineas.push(`⚠️ WhatsApp me frenó ${veces(r.rechazos.length, "vez", "veces")} en ${SALUD.RECHAZOS_DIAS} días; la última, ${textoFecha(ultimo.cuando, ahora)}: ${QUE_RECHAZO[ultimo.codigo]}`);
  } else lineas.push(`WhatsApp no me rechazó ninguna vez en ${SALUD.RECHAZOS_DIAS} días, que yo haya anotado`);
  return lineas;
}

export function textoSalud(ahora = Date.now()) {
  sinRomper(latirConexion, ahora);
  return ["🩺 *SALUD*", "", ...lineasEstabilidad(estabilidad(ahora), ahora), "", ...lineasRiesgo(riesgo(ahora), ahora), "", "_La estabilidad la mido. El riesgo es una estimación mía: WhatsApp no dice cuándo bloquea._"].join("\n");
}
