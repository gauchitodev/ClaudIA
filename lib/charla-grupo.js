// How much a group is chatting right now, and how long the question games wait between rounds because of it. The
// question games (plugin.pregunta: .trivia, .banderas, .acertijo, .ordenar) are a question and its answer each, and
// someone can start one after another: in the middle of a conversation, each one cut in. With the group quiet they
// run as before; with people talking, a round waits a while after the last one, longer the livelier the talk. The four
// share one pause per group: held back from one, nobody moves on to the next. The lightning trivia, which Claudia drops
// on her own, is put off instead (lib/trivia-relampago.js).
//
// Chat is what people write that shows in the group as a message: not a reaction, an edit, a vote (NO_SON_MENSAJES),
// a command, a game's answer or move (m.respuestaDeJuego), a reply to a game's message, or what's written while a
// question is open and in the seconds after it closed (the flags, the riddles and the words mark only the right
// answer: the guesses that came out wrong are no hook's, and they aren't chat either). Whoever asks for the round
// doesn't count: their own talk doesn't hold them back. In memory: a restart forgets ten minutes of chat, and the
// first round after it doesn't wait.
import { esComando } from "./comandos.js";
import { juegoDelMensaje } from "./mensajes-de-juego.js";
import { NO_SON_MENSAJES } from "./inactivos.js";
import { enviadoEn } from "./tiempo.js";

export const CHARLA = {
  VENTANA_MS: 10 * 60 * 1000, // the chat counted
  CHARLANDO: 6, // messages of chat in the window, others', from which the group is chatting
  MUY_ACTIVO: 20, // and lively, at this many...
  PERSONAS_MUY_ACTIVO: 3, // ...or with this many people talking (and CHARLANDO messages at least)
  PAUSA_MS: { tranquilo: 0, charlando: 3 * 60 * 1000, muy_activo: 10 * 60 * 1000 }, // from one round to the next
  TRAS_CIERRE_MS: 15 * 1000, // what's written while a question is open, and this long after it closed, is playing
  RELAMPAGO_CORRER_MS: 15 * 60 * 1000, // the lightning trivia, with the group lively, goes this much later...
  RELAMPAGO_CORRIDAS: 3, // ...at most this many times, and then not that day
};

// What a message with nothing to show has for a type (lib/wa-socket.js, mtype), as plugins/_antiflood.js reads it.
const SIN_CONTENIDO = new Set(["senderKeyDistributionMessage", "messageContextInfo"]);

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

// { mensajes, personas, nivel }: the chat of the last CHARLA.VENTANA_MS, leaving out whoever "sin" is. nivel is
// "tranquilo", "charlando" or "muy_activo".
export function nivelDeCharla(chat, { sin = null, ahora = Date.now() } = {}) {
  const recientes = (charla.get(chat) || []).filter((e) => e.cuando > ahora - CHARLA.VENTANA_MS && e.quien !== sin);
  const mensajes = recientes.length;
  const personas = new Set(recientes.map((e) => e.quien)).size;
  let nivel = "tranquilo";
  if (mensajes >= CHARLA.MUY_ACTIVO || (mensajes >= CHARLA.CHARLANDO && personas >= CHARLA.PERSONAS_MUY_ACTIVO)) nivel = "muy_activo";
  else if (mensajes >= CHARLA.CHARLANDO) nivel = "charlando";
  return { mensajes, personas, nivel };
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
