// What the bot itself sends. Every send goes through here once, whichever way it's made: it waits its turn (ritmo.js),
// doesn't go out where the bot is to be quiet (callado), and whatever the bot does with each one (add something to it,
// count it, remember it) has a single place to do it in (envolver).
//
// Why a wrapper around client.sendMessage, and not the bot's own messages echoing back (Baileys re-emits them with
// emitOwnEvents): the echo would also bring whatever someone types from the bot's phone. And why the pace lives here:
// it used to be applied only in sendText, so the games, the reactions and every direct sendMessage went out without
// waiting — the kind of volume WhatsApp blocked the number for.
import { soloConocidos } from "../conocidos.js";
import { esperarTurno, esperarTurnoDifusion, RITMO } from "./ritmo.js";
import { esDifusion } from "./difusion.js";

const MULTIMEDIA = ["image", "video", "audio", "document", "sticker"];
const MULTIMEDIA_REENVIADA = ["imageMessage", "videoMessage", "audioMessage", "documentMessage", "stickerMessage"];

// The kind of send, from the content handed to sendMessage. Never throws: it runs before the send.
export function tipoDeEnvio(contenido) {
  if (contenido?.react) return "reaccion";
  if (contenido?.delete) return "borrado";
  if (contenido?.edit) return "otro"; // an edit wraps any content, so it's checked before the text
  // A forward (an anti-delete, a hidetag) is whatever it forwards.
  const reenviado = contenido?.forward?.message;
  if (reenviado) {
    if (MULTIMEDIA_REENVIADA.some((clave) => reenviado[clave])) return "multimedia";
    if (reenviado.conversation != null || reenviado.extendedTextMessage) return "texto";
    return "otro";
  }
  if (MULTIMEDIA.some((clave) => contenido?.[clave])) return "multimedia";
  if (contenido?.text != null) return "texto"; // "" too: a hidetag with no text is still a message
  return "otro"; // polls and the like
}

// A reaction's turn: the ms it waited, or null if it doesn't go out. By default in the reactions' queue, and dropped
// when its turn is more than REACCION_ESPERA_MAX_MS away. Whoever sends it may ask otherwise (opciones.turno):
//   - fila "mensajes": the messages' turn, where nothing is dropped, for one that goes with a message: a trivia's ✅,
//     right after its announcement. Behind the ❌ of a busy round it came seconds after the announcement, or not at all;
//   - descartarSiPasa: how long it may wait, for one worth less than the rest: a trivia's 🙅 (a second try), 0, so
//     it goes only with the queue free and never takes the turn of someone else's answer;
//   - vigente: asked once its turn comes, and if it says no, it doesn't go out: a trivia's ❌ still waiting when the
//     round closed came after the announcement, saying nothing.
async function turnoDeReaccion(jid, turno) {
  const { fila, descartarSiPasa, vigente } = turno || {};
  const espera = fila === "mensajes" ? await esperarTurno(jid) : await esperarTurno(jid, { fila: "reacciones", descartarSiPasa: descartarSiPasa ?? RITMO.REACCION_ESPERA_MAX_MS });
  if (espera === null || (vigente && !vigente())) return null;
  return espera;
}

const MAX_REACCIONADOS = 1000;

// A bot's sends.
//   callado        (jid) => why the bot says nothing there, or nothing if it may: switched off in the group, say. What's
//                  dropped for it is counted under that word (descartados). Asked before any wait, and again after the
//                  broadcasts', which may be long: the bot may have been switched off there by then. One that throws
//                  doesn't stop a send.
//   envolver       ({ jid, contenido, opciones, tipo }, mandar) around each one, with its turn already come:
//                  mandar(contenido) sends it, as it was or with something added, and gives what Baileys gives: nothing
//                  when it sent nothing.
//   anotarEnviado  told of the id of each message that went out (crearReenvios, reenvios.js).
export function crearEnvios(opciones = {}) {
  const { callado = () => null, envolver = (envio, mandar) => mandar(envio.contenido), anotarEnviado = () => {} } = opciones;
  soloConocidos("crearEnvios", "sus opciones", opciones, ["callado", "envolver", "anotarEnviado"]);

  // How many didn't go out since the bot started, by why: "reacciones", the ones whose turn was too far off, or that by
  // then meant nothing (turnoDeReaccion), which shows the reactions' queue doing its job; and the ones for where the
  // bot is quiet, under each reason callado gave. In memory.
  const sinMandar = new Map();
  const descartar = (motivo) => void sinMandar.set(motivo, descartados(motivo) + 1);
  const descartados = (motivo) => sinMandar.get(motivo) || 0;

  const porQueCalla = (jid) => {
    try {
      return callado(jid) || null;
    } catch (e) {
      console.error("[envios] no pude ver si el bot puede hablar ahí:", e?.message || e);
      return null;
    }
  };

  // The messages the bot has reacted to. WhatsApp keeps one reaction per person and message, so another one there would
  // replace the first: whatever reacts on its own initiative checks here before. In memory, capped.
  const reaccionadosPorElBot = new Map();
  function recordarReaccionDelBot(id) {
    if (!id) return;
    reaccionadosPorElBot.set(id, Date.now());
    if (reaccionadosPorElBot.size > MAX_REACCIONADOS) reaccionadosPorElBot.delete(reaccionadosPorElBot.keys().next().value);
  }
  const yaReaccionoElBot = (id) => Boolean(id) && reaccionadosPorElBot.has(id);

  // Swaps client.sendMessage for one that waits its turn. Deletions don't wait: they're moderation (spam, a muted
  // person), and late they're worse. Reactions wait in a queue of their own and are dropped when their turn is more
  // than REACCION_ESPERA_MAX_MS away: a busy trivia reacts to every answer, and in the messages' queue that burst held
  // up the bot's replies for up to 25 s. A dropped send returns undefined; whoever reacts already ignores the result. A
  // reaction may ask for another turn (turnoDeReaccion).
  function envolverEnvios(client) {
    const enviar = client.sendMessage;
    if (typeof enviar !== "function" || enviar.envuelto) return client; // wrapping twice would wait twice
    const envuelto = async (jid, contenido, ...resto) => {
      // The turn asked for is this wrapper's alone: Baileys gets the options without it.
      const turno = resto[0]?.turno;
      if (turno) {
        resto[0] = { ...resto[0] };
        delete resto[0].turno;
      }
      const tipo = tipoDeEnvio(contenido);
      let motivo = porQueCalla(jid);
      // What the bot says on its own to several groups (difusion.js) first waits its turn among them, so it doesn't
      // reach them all in the same second; then the chat's own turn, as always.
      if (!motivo && esDifusion() && tipo !== "reaccion" && tipo !== "borrado" && String(jid).endsWith("@g.us")) {
        await esperarTurnoDifusion(jid);
        motivo = porQueCalla(jid);
      }
      if (motivo) return descartar(motivo);
      if (tipo === "reaccion") {
        if ((await turnoDeReaccion(jid, turno)) === null) return descartar("reacciones");
      } else if (tipo !== "borrado") {
        await esperarTurno(jid);
      }
      return envolver({ jid, contenido, opciones: resto[0], tipo }, async (loQueSale) => {
        const enviado = await enviar(jid, loQueSale, ...resto);
        // Only what went out counts: Baileys returns nothing when it sends nothing (a disappearing-messages setting,
        // for instance).
        if (enviado) {
          anotarEnviado(enviado.key?.id);
          if (tipo === "reaccion") recordarReaccionDelBot(loQueSale.react?.key?.id);
        }
        return enviado;
      });
    };
    envuelto.envuelto = true;
    client.sendMessage = envuelto;
    return client;
  }

  return { envolverEnvios, yaReaccionoElBot, descartados };
}
