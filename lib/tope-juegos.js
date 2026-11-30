// A cap on the quick rounds each person starts (plugin.ronda: trivia, flags, riddles, hangman, the percentages, the
// tops, the canvas). Someone can fire off a trivia after another, and every round is three or four messages of
// Claudia's (the question, the hints, who got it): a few people playing for a while made a good part of what she sent
// in a group. Past TOPE.RONDAS rounds started within TOPE.VENTANA_MS, that person rests: told once, and their next
// tries in that stretch are let go without a word, so the cap itself doesn't add messages. Everyone else plays on.
// The rounds and the notices are kept in the database (tope_rondas and tope_avisos): in memory, a restart forgave
// everyone, and on a day the bot restarted twice the flags trivia went on as if there were no cap.
import { rondasDesde, anotarRonda, avisoTopeHasta, anotarAvisoTope, podarTopeRondas, olvidarTopeRondas } from "../database-functions.js";

export const TOPE = {
  RONDAS: 10, // rounds one person may start...
  VENTANA_MS: 30 * 60 * 1000, // ...within this long
};

// Whether this person may start a round now. { ok: true } (and it's counted) or { ok: false, avisar, minutos }:
// avisar only the first time in the stretch, minutos until their oldest round leaves the window.
let llamadas = 0;
export function puedeJugar(chat, persona, ahora = Date.now()) {
  // On the first call after a start too: what the bot left there before restarting goes then.
  if (llamadas++ % 500 === 0) podarTope(ahora);
  const rondas = rondasDesde(chat, persona, ahora - TOPE.VENTANA_MS);
  if (rondas.length >= TOPE.RONDAS) {
    const libre = rondas[0] + TOPE.VENTANA_MS;
    const avisar = avisoTopeHasta(chat, persona) <= ahora;
    if (avisar) anotarAvisoTope(chat, persona, libre);
    return { ok: false, avisar, minutos: Math.max(1, Math.ceil((libre - ahora) / 60000)) };
  }
  anotarRonda(chat, persona, ahora);
  return { ok: true };
}

export const textoTope = (minutos) => `🎮 Ya jugaste ${TOPE.RONDAS} rondas al hilo. Descansá un toque y dejá jugar a los demás: en ${minutos} ${minutos === 1 ? "minuto" : "minutos"} podés volver.`;

// Old rows out, now and then (a person who played once a month ago needn't be kept): the rounds already out of the
// window and the notices already over. Returns how many rows went.
export function podarTope(ahora = Date.now()) {
  return podarTopeRondas(ahora - TOPE.VENTANA_MS, ahora);
}

export function _reiniciarTope() {
  olvidarTopeRondas();
}
