// The bot's outgoing pace: avoids bursts and gives it human timing.
//
// Why: WhatsApp bans accounts that behave like machines. A bot that answers in 300 ms and fires ten messages in a
// second is the clearest signature there is. Two things happen here:
//   1) a per-chat queue, so a minimum amount of time always passes between two of the bot's messages;
//   2) a variable delay before replying, with "typing..." showing.
// Messages are never lost and never skip their turn: a long queue goes out late, but spaced. Reactions have a queue
// of their own (see lib/envios.js, which is what applies all this to every send) and are dropped when their turn is
// too far off: a reaction that arrives late says nothing, and a burst of them in the messages' queue held up the
// bot's replies. Unless whoever sends one asks otherwise: the trivia's ✅ goes in the messages' turn, with its
// announcement (turnoDeReaccion, lib/envios.js).

export const RITMO = {
  MIN_ENTRE_MENSAJES_MS: 1500, // minimum between two bot messages in the same chat, however long the queue gets
  REACCION_ESPERA_MAX_MS: 5000, // a reaction that would have to wait longer than this isn't sent
  TIPEO_MIN_MS: 1800, // "human" delay before a conversational reply
  TIPEO_MAX_MS: 5500,
  TIPEO_POR_LETRA_MS: 18, // the longer the message, the longer it takes to "type" it
  DIFUSION_MIN_MS: 15000, // what the bot says on its own to several groups: between one group and the next, at least
  DIFUSION_MAX_MS: 40000, // and at most this, at random in between (esperarTurnoDifusion)
};

// Each queue keeps, per chat, when the bot last sent on it and until when it's reserved. Messages and reactions each
// have their own, so a burst of reactions (a busy trivia) can't push back the bot's replies.
const filas = new Map(); // fila -> { ultimoEnvio: chat -> ms, colaHasta: chat -> ms }
function filaDe(nombre) {
  if (!filas.has(nombre)) filas.set(nombre, { ultimoEnvio: new Map(), colaHasta: new Map() });
  return filas.get(nombre);
}

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

// Waits for this chat's turn in a queue. Returns the ms it waited, or null when "descartarSiPasa" is given and the
// turn is further off than that: then nothing is reserved, and the caller doesn't send. There's no ceiling: the wait
// used to stop at 25 s, and everything further off went out at that moment, all at once. A long queue came out as a
// burst, the very thing this is here to avoid, just when the bot had the most to send.
export async function esperarTurno(chat, { fila = "mensajes", descartarSiPasa = null } = {}) {
  if (!chat) return 0;
  const { ultimoEnvio, colaHasta } = filaDe(fila);
  const ahora = Date.now();
  const libre = Math.max(ahora, colaHasta.get(chat) || 0, (ultimoEnvio.get(chat) || 0) + RITMO.MIN_ENTRE_MENSAJES_MS);
  if (descartarSiPasa != null && libre - ahora > descartarSiPasa) return null;
  const espera = libre - ahora;
  colaHasta.set(chat, libre + RITMO.MIN_ENTRE_MENSAJES_MS);
  if (espera > 0) await dormir(espera);
  ultimoEnvio.set(chat, Date.now());
  return Math.max(0, espera);
}

// ---------- between groups, for what the bot says on its own ----------

// A queue across groups for the broadcasts (lib/difusion.js): from one group to another, a random stretch between
// DIFUSION_MIN_MS and DIFUSION_MAX_MS since the last one that took its turn, so ten groups don't get the same thing in
// the same second, nor at a clockwork interval. The same group again doesn't wait any longer: a card and its notice go
// out together, at the pace of that chat's own queue; it only waits for the turn already taken, so they keep their
// order. The turn is taken before waiting, as in esperarTurno, so two broadcasts at once don't go out together. Not
// for reactions nor deletions (lib/envios.js). "_azar" can be swapped from the tests.
export const _azar = { intervalo: () => RITMO.DIFUSION_MIN_MS + Math.floor(Math.random() * (RITMO.DIFUSION_MAX_MS - RITMO.DIFUSION_MIN_MS)) };
const difusion = { ultimoChat: null, turno: 0 };

export async function esperarTurnoDifusion(chat) {
  if (!chat) return 0;
  const ahora = Date.now();
  const libre = chat === difusion.ultimoChat ? Math.max(ahora, difusion.turno) : Math.max(ahora, difusion.turno + _azar.intervalo());
  difusion.ultimoChat = chat;
  difusion.turno = libre;
  const espera = libre - ahora;
  if (espera > 0) await dormir(espera);
  return espera;
}

// For the tests: the queue as on a fresh start.
export function reiniciarDifusion() {
  difusion.ultimoChat = null;
  difusion.turno = 0;
}

// Typing delay before a conversational reply, proportional to the text's length.
export function demoraTipeo(texto = "") {
  const base = RITMO.TIPEO_MIN_MS + Math.floor(Math.random() * (RITMO.TIPEO_MAX_MS - RITMO.TIPEO_MIN_MS));
  const porLargo = Math.min(4000, String(texto).length * RITMO.TIPEO_POR_LETRA_MS);
  return base + porLargo;
}

// Waits as if typing, keeping "typing..." alive (WhatsApp drops it on its own after ~10 s). grabar does the same with
// "recording...", for an answer that goes as a voice note (lib/voz.js).
async function presencia(client, chat, texto, estado) {
  const total = demoraTipeo(texto);
  let restante = total;
  while (restante > 0) {
    await client.sendPresenceUpdate(estado, chat).catch(() => {});
    const tramo = Math.min(restante, 8000);
    await dormir(tramo);
    restante -= tramo;
  }
  await client.sendPresenceUpdate("paused", chat).catch(() => {});
  return total;
}
export const tipear = (client, chat, texto = "") => presencia(client, chat, texto, "composing");
export const grabar = (client, chat, texto = "") => presencia(client, chat, texto, "recording");
