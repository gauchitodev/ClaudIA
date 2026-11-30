// A cap on the quick rounds each person starts (plugin.ronda: trivia, flags, riddles, hangman, the percentages, the
// tops, the canvas). Someone can fire off a trivia after another, and every round is three or four messages of
// Claudia's (the question, the hints, who got it): a few people playing for a while made a good part of what she sent
// in a group. Past TOPE.RONDAS rounds started within TOPE.VENTANA_MS, that person rests: told once, and their next
// tries in that stretch are let go without a word, so the cap itself doesn't add messages. Everyone else plays on.
// In memory only: a restart forgives everyone, which is fine.

export const TOPE = {
  RONDAS: 10, // rounds one person may start...
  VENTANA_MS: 30 * 60 * 1000, // ...within this long
};

const jugadas = new Map(); // "chat|persona" -> times they started a round, oldest first
const avisados = new Map(); // "chat|persona" -> until when they've been told

// Whether this person may start a round now. { ok: true } (and it's counted) or { ok: false, avisar, minutos }:
// avisar only the first time in the stretch, minutos until their oldest round leaves the window.
let llamadas = 0;
export function puedeJugar(chat, persona, ahora = Date.now()) {
  if (++llamadas % 500 === 0) podarTope(ahora);
  const clave = `${chat}|${persona}`;
  const lista = (jugadas.get(clave) || []).filter((t) => ahora - t < TOPE.VENTANA_MS);
  if (lista.length >= TOPE.RONDAS) {
    jugadas.set(clave, lista);
    const libre = lista[0] + TOPE.VENTANA_MS;
    const avisar = (avisados.get(clave) || 0) <= ahora;
    if (avisar) avisados.set(clave, libre);
    return { ok: false, avisar, minutos: Math.max(1, Math.ceil((libre - ahora) / 60000)) };
  }
  lista.push(ahora);
  jugadas.set(clave, lista);
  return { ok: true };
}

export const textoTope = (minutos) => `🎮 Ya jugaste ${TOPE.RONDAS} rondas al hilo. Descansá un toque y dejá jugar a los demás: en ${minutos} ${minutos === 1 ? "minuto" : "minutos"} podés volver.`;

// Old entries out, now and then (a person who played once a month ago needn't be kept).
export function podarTope(ahora = Date.now()) {
  for (const [clave, lista] of jugadas) if (!lista.some((t) => ahora - t < TOPE.VENTANA_MS)) jugadas.delete(clave);
  for (const [clave, hasta] of avisados) if (hasta <= ahora) avisados.delete(clave);
}

export function _reiniciarTope() {
  jugadas.clear();
  avisados.clear();
}
