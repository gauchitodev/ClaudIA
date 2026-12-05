// The hive's doorbell: a connection the bot keeps open to each hive whose operator its owner lets ask something
// (.colmena debug), for the server to say down it, as soon as it happens, that something was asked (GET
// /v1/nodes/events, as server-sent events). It brings nothing else: on a ring the bot sends a heartbeat at once
// (latirYa, lib/colmena.js), and what was asked comes in its answer, as it always did, checked against what the owner
// allows. Nothing goes the other way, and the server still calls no one: the bot opens it, and keeps it open.
//
// With it closed everything works as before: what was asked waits for the next heartbeat on the clock. So it's open
// only where there's something to ring for, and one that can't be opened is tried again, later each time, with a line
// in the log when it stops working or works again, not one for each try.
import { COLMENA, DEBUG, abrirTimbre, enElLog, latirYa, nivelDeDebug, servidoresVigentes } from "./colmena.js";

export const TIMBRE = {
  // How often it looks whether each doorbell should be open, and is. A closed one opens at the next look: the server
  // ends each one every 15 minutes, and what was asked while it was closed rings as soon as it opens again.
  REVISAR_MS: 5 * 1000,
  // The server says something every 15 seconds, if only a comment: after this long with nothing, the connection is
  // taken for dead (a network that dropped it without a word).
  SILENCIO_MS: 45 * 1000,
  // How long it waits after one that failed before trying again: doubling, from the first to the last.
  ESPERA_MIN_MS: 5 * 1000,
  ESPERA_MAX_MS: 5 * 60 * 1000,
  // One that was open this long and ended was ended by the server, as it does every so often: that's no failure.
  BIEN_MS: 60 * 1000,
  // A server that has none (404 or 405): it's asked again after this long, in case it was brought up to date.
  SIN_TIMBRE_MS: 60 * 60 * 1000,
  // The longest line it reads: the server's are a few dozen bytes.
  LINEA_MAX: 64 * 1024,
};

// The clock: a monotonic one, so a device whose clock is set while it runs (at boot, say) neither keeps a dead
// doorbell open nor waits longer than it should to open one. Here so the tests can set it.
export const _dep = { ahora: () => performance.now() };

// Of each hive with something to ring for, by its address:
// - control: the AbortController of the one open or being opened, or null;
// - abierto: whether the server answered and it's being listened to; desde: since when; ultimo: when bytes last came;
// - fallas: how many failed in a row; proximo: not tried again before this; motivo: why the last one failed, or null;
//   avisado: the reason the log was given, or null;
// - sigue: whether the bot still has the credentials it was opened with (abrirTimbre);
// - cierre: why the bot closed the one open: null on purpose (nothing to ring for, or other credentials), or what
//   failed (silence);
// - fin: settled when the one open or being opened is done; abrio: whether one ever opened, for the log.
const timbres = new Map();

// The events in a body of server-sent events, as they come: { tipo, datos } for each one with data (tipo "message"
// when it names none), as a browser's EventSource would dispatch them. Comments, id and retry are skipped: the doorbell
// uses none of them. alLlegar is called with each piece that arrives, comments too: that's what keeps a doorbell from
// being taken for dead.
export async function* leerEventos(cuerpo, alLlegar = () => {}) {
  // It also takes off a BOM at the start, as the format says.
  const texto = new TextDecoder();
  let resto = "";
  let tipo = "";
  let datos = null;
  for await (const trozo of cuerpo) {
    alLlegar();
    resto += texto.decode(trozo, { stream: true });
    for (let fin = /\r\n|\r|\n/.exec(resto); fin; fin = /\r\n|\r|\n/.exec(resto)) {
      // A \r at the very end may be the first half of a \r\n: what comes next says.
      if (fin[0] === "\r" && fin.index === resto.length - 1) break;
      const linea = resto.slice(0, fin.index);
      resto = resto.slice(fin.index + fin[0].length);
      if (linea === "") {
        if (datos !== null) yield { tipo: tipo || "message", datos };
        tipo = "";
        datos = null;
        continue;
      }
      if (linea.startsWith(":")) continue;
      const dos = linea.indexOf(":");
      const campo = dos < 0 ? linea : linea.slice(0, dos);
      const valor = dos < 0 ? "" : linea.slice(linea[dos + 1] === " " ? dos + 2 : dos + 1);
      if (campo === "event") tipo = valor;
      else if (campo === "data") datos = datos === null ? valor : `${datos}\n${valor}`;
    }
    if (resto.length > TIMBRE.LINEA_MAX) throw Object.assign(new Error(`mandó una línea de más de ${TIMBRE.LINEA_MAX / 1024} KB`), { delTimbre: true });
  }
}

// Why a doorbell couldn't be opened, and how long until it's tried again (none: the doubling waits).
function porQueNo(r) {
  if (!r.status) return { motivo: r.motivo };
  if (r.status === 401) return { motivo: "el servidor no me reconoce", esperaMs: COLMENA.SIN_RECONOCER_MS };
  if (r.status === 404 || r.status === 405) return { motivo: "ese servidor todavía no lo tiene", esperaMs: TIMBRE.SIN_TIMBRE_MS };
  if (r.status !== 200) return { motivo: `el servidor respondió ${r.status}` };
  return { motivo: "lo que contestó no es un timbre" };
}

// One that failed: when it's tried again, and a line in the log when it keeps failing, for a new reason. A first
// failure isn't told: it's most often the server restarting, and the next try, a few seconds later, finds it back. One
// the server turns down for a while (it doesn't know this install, or has no doorbell) is told at once.
function fallo(servidor, t, motivo, esperaMs) {
  t.fallas += 1;
  t.proximo = _dep.ahora() + (esperaMs ?? Math.min(TIMBRE.ESPERA_MAX_MS, TIMBRE.ESPERA_MIN_MS * 2 ** (t.fallas - 1)));
  t.motivo = motivo;
  if ((t.fallas > 1 || esperaMs !== undefined) && motivo !== t.avisado) {
    console.warn(`⚠️ ${enElLog(servidor)}: el timbre no anda (${motivo}): lo que pida quien la lleva me llega con el próximo aviso.`);
    t.avisado = motivo;
  }
}

// One that stayed open a while: it works. Said in the log when it had said it didn't; one that opens and is closed at
// once, over and over, says nothing each time.
function anduvo(servidor, t) {
  if (t.avisado) console.log(`🔔 ${enElLog(servidor)}: el timbre volvió a andar.`);
  Object.assign(t, { motivo: null, avisado: null, fallas: 0 });
}

function cerrar(t, porQue) {
  t.cierre = porQue;
  t.control.abort();
}

// Opens one hive's doorbell and listens to it until it ends: a heartbeat for each ring. listo() once it's open, or not.
async function escuchar(servidor, t, control, listo) {
  // Until the server answers: from then on, what tells a dead one is its silence (revisarTimbres).
  const tope = setTimeout(() => control.abort(new DOMException("no contestó", "TimeoutError")), COLMENA.TIMEOUT_MS);
  let r;
  try {
    r = await abrirTimbre(servidor, control.signal);
  } finally {
    clearTimeout(tope);
  }
  // Nothing to ring for any more.
  if (!r) return;
  t.sigue = r.sigue;
  // Closed on purpose while it was being opened: whatever came is no news.
  if (t.cierre === null) {
    r.cuerpo?.cancel().catch(() => {});
    return;
  }
  if (r.status !== 200 || !/^text\/event-stream\b/i.test(r.tipo) || !r.cuerpo) {
    r.cuerpo?.cancel().catch(() => {});
    const { motivo, esperaMs } = porQueNo(r);
    return fallo(servidor, t, motivo, esperaMs);
  }
  const desde = _dep.ahora();
  Object.assign(t, { abierto: true, desde, ultimo: desde });
  listo();
  if (!t.abrio && !t.avisado) console.log(`🔔 ${enElLog(servidor)}: abrí el timbre: lo que pida quien la lleva me llega al instante.`);
  t.abrio = true;
  let corte = null;
  try {
    for await (const evento of leerEventos(r.cuerpo, () => (t.ultimo = _dep.ahora()))) {
      if (evento.tipo === "requests") latirYa(servidor);
    }
  } catch (e) {
    corte = e;
  }
  if (t.cierre === null) return;
  if (t.cierre) return fallo(servidor, t, t.cierre);
  if (corte) return fallo(servidor, t, corte.delTimbre ? corte.message : "se cortó la conexión");
  // The server ended it: as it does every so often, or right after it opened (it's stopping, say).
  if (_dep.ahora() - desde < TIMBRE.BIEN_MS) return fallo(servidor, t, "el servidor lo cerró enseguida");
  anduvo(servidor, t);
}

function abrir(servidor) {
  const t = timbres.get(servidor) || { fallas: 0, proximo: 0, motivo: null, avisado: null, abrio: false };
  timbres.set(servidor, t);
  const control = new AbortController();
  Object.assign(t, { control, abierto: false, sigue: null, cierre: undefined });
  let listo;
  const respondido = new Promise((resolver) => (listo = resolver));
  t.fin = escuchar(servidor, t, control, listo)
    .catch((e) => console.error("[colmena] el timbre falló:", e?.message || e))
    .finally(() => {
      if (t.control === control) Object.assign(t, { control: null, abierto: false });
      listo();
    });
  return respondido;
}

// One look: closes the doorbells there's nothing to ring for any more (the owner turned the operator off, left the hive
// or connected again) and those silent too long, and opens the ones there's something to ring for, unless they wait
// after a failure. What it returns settles once the ones it opened have been answered, or failed.
export function revisarTimbres() {
  const ahora = _dep.ahora();
  const conPedidos = new Set(servidoresVigentes().filter((s) => nivelDeDebug(s) !== DEBUG.NO));
  for (const [servidor, t] of timbres) {
    if (t.control && (!conPedidos.has(servidor) || t.sigue?.() === false)) cerrar(t, null);
    else if (t.abierto && ahora - t.ultimo >= TIMBRE.SILENCIO_MS) cerrar(t, `no dijo nada en ${TIMBRE.SILENCIO_MS / 1000} s`);
    else if (t.abierto && t.motivo && ahora - t.desde >= TIMBRE.BIEN_MS) anduvo(servidor, t);
    if (!conPedidos.has(servidor) && !t.control) timbres.delete(servidor);
  }
  const abriendo = [];
  for (const servidor of conPedidos) {
    const t = timbres.get(servidor);
    if (t?.control) continue;
    // A wait is for the credentials it failed with: new ones are tried at once.
    if (t && ahora < t.proximo && t.sigue?.() !== false) continue;
    abriendo.push(abrir(servidor));
  }
  return Promise.all(abriendo);
}

// How one hive's doorbell is, for .colmena debug: { abierto: true } while it's open, { abierto: false, motivo }
// when the last one failed, or null when there's nothing to say (not started, being opened, nothing to ring for).
export function estadoDelTimbre(servidor) {
  const t = timbres.get(servidor);
  if (t?.abierto) return { abierto: true };
  if (t?.motivo) return { abierto: false, motivo: t.motivo };
  return null;
}

// The looks, from lib/colmena.js's clock: the first with its first heartbeat, when WhatsApp has usually connected (what
// was asked may be told to the owner in private), and then one every few seconds.
let revisando = null;
export function iniciarTimbres() {
  if (revisando) return;
  const vuelta = () => {
    try {
      revisarTimbres();
    } catch (e) {
      console.error("[colmena] no pude revisar los timbres:", e?.message || e);
    }
    revisando = setTimeout(vuelta, TIMBRE.REVISAR_MS);
  };
  revisando = setTimeout(vuelta, COLMENA.PRIMERO_MS);
}

// For the tests: the end of the doorbell open or being opened to that hive, and how things were when the process started.
export const _fin = (servidor) => timbres.get(servidor)?.fin || Promise.resolve();
export function _olvidar() {
  clearTimeout(revisando);
  revisando = null;
  for (const t of timbres.values()) if (t.control) cerrar(t, null);
  timbres.clear();
}
