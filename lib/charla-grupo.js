// How much a group is chatting right now, and how long the question games wait between rounds because of it. The
// question games (plugin.pregunta: .trivia, .banderas, .acertijo, .ordenar) are a question and its answer each, and
// someone can start one after another: in the middle of a conversation, each one cut in. With the group quiet they
// run as before; with people talking, a round waits a while after the last one, longer the livelier the talk. The four
// share one pause per group: held back from one, nobody moves on to the next. What Claudia drops on her own, the
// lightning trivia (lib/trivia-relampago.js) and the urgent errands (lib/encargos.js), is put off instead.
//
// How much talk is a lot depends on the group: it's measured against what the group writes at its peak hours (the
// ones .actividad shows), so a big group that always talks a lot doesn't live paused, and a small one isn't held back
// by a handful of messages. Fixed numbers (6 messages chatting, 20 or three people lively) had the busy groups paused
// all day: there, 20 messages in 10 minutes is the usual pace.
//
// Chat is what people write that shows in the group as a message: not a reaction, an edit, a vote (NO_SON_MENSAJES),
// a command, a game's answer or move (m.respuestaDeJuego), a reply to a game's message, or what's written while a
// question is open and in the seconds after it closed (the flags, the riddles and the words mark only the right
// answer: the guesses that came out wrong are no hook's, and they aren't chat either). Whoever asks for the round
// doesn't count: their own talk doesn't hold them back. In memory: a restart forgets ten minutes of chat, and the
// first round after it doesn't wait.
import { mensajesPorHora, primerDiaActividadHoraria } from "../database-functions.js";
import { esComando } from "./comandos.js";
import { juegoDelMensaje } from "./mensajes-de-juego.js";
import { NO_SON_MENSAJES } from "./inactivos.js";
import { enviadoEn } from "./tiempo.js";
import { ultimosDias } from "./actividad.js";

export const CHARLA = {
  VENTANA_MS: 10 * 60 * 1000, // the chat counted
  // The group's pace: what it writes in VENTANA_MS at its PICO_HORAS busiest hours of the last PICO_DIAS days.
  PICO_DIAS: 7,
  PICO_HORAS: 3,
  CHARLANDO_VECES: 1.5, // the group is chatting with this many times its pace in the window, others' chat...
  CHARLANDO_MINIMO: 15, // ...and this many messages at least (a small group, or one the bot just joined)
  MUY_ACTIVO_VECES: 3, // and lively with this many times...
  MUY_ACTIVO_MINIMO: 30, // ...and this many at least
  PERSONAS: 2, // either way with this many people talking, whoever asks left out: one alone isn't a conversation
  PAUSA_MS: { tranquilo: 0, charlando: 3 * 60 * 1000, muy_activo: 10 * 60 * 1000 }, // from one round to the next
  TRAS_CIERRE_MS: 15 * 1000, // what's written while a question is open, and this long after it closed, is playing
  // What Claudia drops on her own (the lightning trivia, an urgent errand), with the group lively, goes CORRER_MS
  // later, at most CORRIDAS times, and then not that day.
  CORRER_MS: 15 * 60 * 1000,
  CORRIDAS: 3,
};

// What a message with nothing to show has for a type (lib/wa-socket.js, mtype), as plugins/_antiflood.js reads it.
const SIN_CONTENIDO = new Set(["senderKeyDistributionMessage", "messageContextInfo"]);
const HORA_MS = 60 * 60 * 1000;

const charla = new Map(); // chat -> [{ quien, cuando }]: the chat of the last VENTANA_MS
const ultimaRonda = new Map(); // chat -> { cuando, hasta }: when the last question went out, and until when it's open
const avisos = new Map(); // chat -> { ronda, libre }: the pause already told, and until when

// Takes what a message says of the group's chat; returns whether it counted. Called by plugins/_charla-grupo.js,
// after every other hook but Claudia's chat has had it, so the games have marked what was theirs. By when it was
// sent: after a reconnection, what came late from before the window doesn't count.
export function anotarCharla(m, ahora = Date.now()) {
  if (!m?.isGroup || !m.chat || !m.sender || m.fromMe || m.isBaileys || m.moderado) return false;
  if (!m.message || !m.mtype || NO_SON_MENSAJES.has(m.mtype) || SIN_CONTENIDO.has(m.mtype)) return false;
  if (m.respuestaDeJuego || juegoDelMensaje(m.quoted?.id) || (m.text && esComando(m.text))) return false;
  const cuando = Math.min(enviadoEn(m) || ahora, ahora);
  if (cuando <= ahora - CHARLA.VENTANA_MS) return false;
  // While a question is open, and TRAS_CIERRE_MS after, what's written is playing. WhatsApp stamps a message by the
  // whole second: one sent in the second the question went out is after it.
  const ronda = ultimaRonda.get(m.chat);
  if (ronda && cuando >= Math.floor(ronda.cuando / 1000) * 1000 && cuando < ronda.hasta + CHARLA.TRAS_CIERRE_MS) return false;
  const lista = (charla.get(m.chat) || []).filter((e) => e.cuando > ahora - CHARLA.VENTANA_MS);
  lista.push({ quien: m.sender, cuando });
  charla.set(m.chat, lista);
  return true;
}

// What the group writes in CHARLA.VENTANA_MS at its peak hours: the average of its PICO_HORAS busiest hours of the day
// over the last PICO_DIAS days, today's so far among them, as .actividad shows them (actividad_horaria counts every
// message people send). 0 with nothing counted.
export function ritmoPico(chat, ahora = Date.now()) {
  const dias = ultimosDias(new Date(ahora), CHARLA.PICO_DIAS);
  const pico = mensajesPorHora(chat, dias)
    .map((r) => r.total)
    .sort((a, b) => b - a)
    .slice(0, CHARLA.PICO_HORAS);
  if (!pico.length) return 0;
  // Over the days counted, as lib/actividad.js does: a group the bot joined two days ago isn't divided by seven. With
  // something counted in these days, the first day counted is one of them or before, so there's one at least.
  const desde = primerDiaActividadHoraria(chat);
  const contados = dias.filter((d) => d >= desde).length;
  return pico.reduce((t, n) => t + n, 0) / pico.length / contados / (HORA_MS / CHARLA.VENTANA_MS);
}

// How many messages of chat in CHARLA.VENTANA_MS make the group "charlando" and "muy_activo".
export function umbralesDe(chat, ahora = Date.now()) {
  const pico = ritmoPico(chat, ahora);
  return {
    charlando: Math.max(CHARLA.CHARLANDO_MINIMO, Math.ceil(pico * CHARLA.CHARLANDO_VECES)),
    muyActivo: Math.max(CHARLA.MUY_ACTIVO_MINIMO, Math.ceil(pico * CHARLA.MUY_ACTIVO_VECES)),
  };
}

// { mensajes, personas, nivel, umbrales }: the chat of the last CHARLA.VENTANA_MS, leaving out whoever "sin" is,
// against the group's own thresholds. nivel is "tranquilo", "charlando" or "muy_activo".
export function nivelDeCharla(chat, { sin = null, ahora = Date.now() } = {}) {
  const recientes = (charla.get(chat) || []).filter((e) => e.cuando > ahora - CHARLA.VENTANA_MS && e.quien !== sin);
  const mensajes = recientes.length;
  const personas = new Set(recientes.map((e) => e.quien)).size;
  const umbrales = umbralesDe(chat, ahora);
  let nivel = "tranquilo";
  if (personas >= CHARLA.PERSONAS && mensajes >= umbrales.muyActivo) nivel = "muy_activo";
  else if (personas >= CHARLA.PERSONAS && mensajes >= umbrales.charlando) nivel = "charlando";
  return { mensajes, personas, nivel, umbrales };
}

// Whether "quien" may start a question round now. { ok: true }, or { ok: false, avisar, minutos }: minutos until
// the pause is over, and avisar the first time in it, and again if it grew since (the chat got livelier): the rest of
// the tries get no message. It doesn't count the round: anotarPregunta does, once the question is out.
export function puedeEmpezarPregunta(chat, quien, ahora = Date.now()) {
  const ronda = ultimaRonda.get(chat);
  if (!ronda) return { ok: true };
  const libre = ronda.cuando + CHARLA.PAUSA_MS[nivelDeCharla(chat, { sin: quien, ahora }).nivel];
  if (ahora >= libre) return { ok: true };
  const dicho = avisos.get(chat);
  const avisar = dicho?.ronda !== ronda.cuando || libre > dicho.libre;
  if (avisar) avisos.set(chat, { ronda: ronda.cuando, libre });
  return { ok: false, avisar, minutos: Math.ceil((libre - ahora) / 60000) };
}

// A question went out in the chat, open for abiertaMs (until someone gets it right, at most): the next round's pause
// counts from here, and what's written while it's open is playing.
export function anotarPregunta(chat, { abiertaMs = 0, ahora = Date.now() } = {}) {
  if (chat) ultimaRonda.set(chat, { cuando: ahora, hasta: ahora + abiertaMs });
}

export const textoPausaCharla = (minutos) => `💬 Están en plena charla: el próximo juego de preguntas, en ${minutos} ${minutos === 1 ? "minuto" : "minutos"}.`;

// What's old goes, now and then (lib/tareas-programadas.js): a group that went quiet keeps nothing, and a round
// older than the longest pause, and closed, holds nothing back.
export function podarCharla(ahora = Date.now()) {
  for (const [chat, lista] of charla) {
    const quedan = lista.filter((e) => e.cuando > ahora - CHARLA.VENTANA_MS);
    if (quedan.length) charla.set(chat, quedan);
    else charla.delete(chat);
  }
  const largo = Math.max(...Object.values(CHARLA.PAUSA_MS));
  for (const [chat, ronda] of ultimaRonda) {
    if (Math.max(ronda.cuando + largo, ronda.hasta + CHARLA.TRAS_CIERRE_MS) <= ahora) {
      ultimaRonda.delete(chat);
      avisos.delete(chat);
    }
  }
}

export function _reiniciarCharla() {
  charla.clear();
  ultimaRonda.clear();
  avisos.clear();
}
