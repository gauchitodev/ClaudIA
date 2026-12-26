// What the bot itself sends. Every send goes through here once: it waits its turn (lib/ritmo.js), gets counted in
// envios_bot, by chat, day, hour and kind, and is left in Claudia's short-term memory (lib/contexto-chat.js), so she
// knows what she, as the bot, just answered to a command.
//
// Why a wrapper around client.sendMessage, and not the bot's own messages echoing back (Baileys re-emits them with
// emitOwnEvents): the echo would also count whatever someone types from Claudia's phone. And why the pace lives here:
// it used to be applied only in sendText, so the roulette, the reactions and every direct sendMessage went out without
// waiting — the kind of volume WhatsApp blocked the number for.
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { esperarTurno, esperarTurnoDifusion, RITMO } from "./ritmo.js";
import { esDifusion } from "./difusion.js";
import { claveDia, ACTIVIDAD, ultimosDias, lineasDeDias, lineasHorasPico } from "./actividad.js";
import { silenciosaEn } from "./apagado.js";
import { nombreDeGrupo } from "./cache-grupos.js";
import { DIA_MS } from "./tiempo.js";
import { olvidarMensaje, recordarMensaje } from "./contexto-chat.js";
import { marcaDeEnvio } from "./adjuntos.js";
import { conNombres } from "./menciones.js";
import { anotarEnviado } from "./reenvios.js";
import { insigniaDe } from "./tienda.js";
import { conCanal } from "./canal.js";
import { sumarEnvioBot, enviosBotPorDia, enviosBotPorHora, enviosBotPorTipo, enviosBotPorChat, primerDiaEnviosBot, podarEnviosBot, getChat } from "../database-functions.js";

const MULTIMEDIA = ["image", "video", "audio", "document", "sticker"];
const MULTIMEDIA_REENVIADA = ["imageMessage", "videoMessage", "audioMessage", "documentMessage", "stickerMessage"];

// The kind of send, from the content handed to sendMessage. Never throws: it runs before the send.
export function tipoDeEnvio(contenido) {
  if (contenido?.react) return "reaccion";
  if (contenido?.delete) return "borrado";
  if (contenido?.edit) return "otro"; // an edit wraps any content, so it's checked before the text
  // A forward (the anti-delete, the hidetags) is whatever it forwards.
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

// Reactions the queue didn't send because their turn was too far off, or because by then they meant nothing
// (turnoDeReaccion). In memory, since the bot started: it's how .enviados shows that the reactions' queue is doing its
// job. And what didn't go to a group with the bot switched off, or silent in (.claudia mensajes).
const descartadas = { reacciones: 0, apagado: 0, silencioso: 0 };
export const reaccionesDescartadas = () => descartadas.reacciones;
export const enviosAGruposApagados = () => descartadas.apagado;
export const enviosSilenciososDescartados = () => descartadas.silencioso;

// ---------- a group with the bot switched off ----------

// With the bot switched off in a group (.claudia off, lib/apagado.js), nothing goes out to it but the answers to the
// commands that work there, which the dispatcher runs with this permit (handle-message.js), and .claudia off's own
// notice: whatever else would speak there, a scheduled task or the timer of a game left going, is dropped here, the
// last door. A dropped send returns undefined, as a reaction whose turn was too far off does.
const permiso = new AsyncLocalStorage();
export const conPermisoDeEnvio = (chat, mandar) => permiso.run(chat, mandar);
// A database that can't be read doesn't stop a send, as it doesn't make one look failed (envolverEnvios).
function apagadoAhi(jid) {
  if (!String(jid).endsWith("@g.us") || permiso.getStore() === jid) return false;
  try {
    return Number(getChat(jid)?.apagadoDesde) > 0;
  } catch (e) {
    console.error("[envios] no pude ver si el bot está apagado en el grupo:", e?.message || e);
    return false;
  }
}

// Silent in the group (.claudia mensajes off): nothing goes out to it — no text, media, reaction, deletion or
// poll — but for what runs under the permit above (.claudia mensajes on's own reply, and off's last notice).
// A database that can't be read doesn't stop a send, as with apagadoAhi.
function silenciosoAhi(jid) {
  if (!String(jid).endsWith("@g.us") || permiso.getStore() === jid) return false;
  try {
    return silenciosaEn(jid);
  } catch (e) {
    console.error("[envios] no pude ver si el bot está en modo silencioso en el grupo:", e?.message || e);
    return false;
  }
}

// The messages the bot has reacted to (🔥 streaks, 🪙 today's question, ✅ trivia, the random reactions…). WhatsApp keeps
// one reaction per person and message, so a reaction from Claudia's initiative there would replace the system's one:
// lib/vistazos.js checks here first. In memory, capped.
const reaccionadosPorElBot = new Map();
const MAX_REACCIONADOS = 1000;
function recordarReaccionDelBot(id) {
  if (!id) return;
  reaccionadosPorElBot.set(id, Date.now());
  if (reaccionadosPorElBot.size > MAX_REACCIONADOS) reaccionadosPorElBot.delete(reaccionadosPorElBot.keys().next().value);
}
export const yaReaccionoElBot = (id) => Boolean(id) && reaccionadosPorElBot.has(id);

// ---------- what goes into Claudia's memory ----------

// What the bot sent used to leave no trace there, but for what she said chatting: she saw Juan's ".ruleta 100 rojo" and
// not what came of it, and asked "¿me robaste en la ruleta?" she knew of no roulette. Now each thing sent to a chat
// stays, as hers and as the bot's machinery (comando: .resumen and her glances leave it out, as they do the commands,
// and her chat gets the last few, lib/hilo.js): a text as it went, with its mentions as names, and anything else by its
// mark (lib/adjuntos.js). Not a forward, which is somebody else's message, and not what goes to a status or a channel;
// a reaction or a deletion says nothing, so nothing of it stays.
const fueraDeLaMemoria = new AsyncLocalStorage();

// Runs "mandar" with what it sends kept out of that memory: for whoever stores it on their own, with more than the
// send says (her chat and her glances: what she said aloud in a voice note, that it's her chat and not the machinery),
// and for the anti-delete, which shows again what someone deleted, and what's deleted is forgotten.
export const sinRecordar = (mandar) => fueraDeLaMemoria.run(true, mandar);

// ---------- what answers a command ----------

// The dispatcher runs each command with this (handle-message.js): what it sends then, or later from a timer it left
// (a game's rounds), answers it, and in a group where the owner switched it on carries the bot's channel
// (lib/canal.js). What the bot says on its own doesn't, but for its files.
const respuesta = new AsyncLocalStorage();
export const comoRespuestaAComando = (mandar) => respuesta.run(true, mandar);

const ES_UN_CHAT = /@(g\.us|s\.whatsapp\.net|lid)$/;

function recordarEnvio(jid, contenido, opciones, enviado) {
  if (fueraDeLaMemoria.getStore() || contenido?.forward || contenido?.edit || !ES_UN_CHAT.test(String(jid))) return;
  const dicho = conNombres(typeof contenido?.text === "string" ? contenido.text : contenido?.caption, contenido?.mentions || contenido?.contextInfo?.mentionedJid);
  const texto = [marcaDeEnvio(contenido), dicho].filter(Boolean).join(" ");
  if (!texto) return;
  // A sticker by its file, and its sound by its own, as lib/stickers-grupo.js names them: what the AI saw and heard in
  // it is hers to read (lib/hilo.js).
  const shaDe = (bytes) => (Buffer.isBuffer(bytes) ? createHash("sha256").update(bytes).digest("hex") : null);
  recordarMensaje(jid, "Claudia", texto, true, { id: enviado.key?.id || null, comando: true, citaId: opciones?.quoted?.key?.id || null, sha: shaDe(contenido.sticker), sonido: shaDe(contenido.sound) });
}

// Groups by their id; every other chat into a single "privado" row: how much the bot talks in private matters, to
// whom doesn't.
export function registrarEnvio(chat, tipo, ahora = new Date()) {
  const donde = String(chat || "").endsWith("@g.us") ? chat : "privado";
  sumarEnvioBot(donde, claveDia(ahora), ahora.getHours(), tipo);
}

// A reaction's turn: the ms it waited, or null if it doesn't go out. By default in the reactions' queue, and dropped
// when its turn is more than REACCION_ESPERA_MAX_MS away. Whoever sends it may ask otherwise (opciones.turno):
//   - fila "mensajes": the messages' turn, where nothing is dropped, for one that goes with a message: the trivia's ✅,
//     right after its announcement. Behind the ❌ of a busy round it came seconds after the announcement, or not at all;
//   - descartarSiPasa: how long it may wait, for one worth less than the rest: the trivia's 🙅 (a second try), 0, so
//     it goes only with the queue free and never takes the turn of someone else's answer;
//   - vigente: asked once its turn comes, and if it says no, it doesn't go out: a trivia's ❌ still waiting when the
//     round closed came after the announcement, saying nothing.
async function turnoDeReaccion(jid, turno) {
  const { fila, descartarSiPasa, vigente } = turno || {};
  const espera = fila === "mensajes" ? await esperarTurno(jid) : await esperarTurno(jid, { fila: "reacciones", descartarSiPasa: descartarSiPasa ?? RITMO.REACCION_ESPERA_MAX_MS });
  if (espera === null || (vigente && !vigente())) return null;
  return espera;
}

// Swaps client.sendMessage for one that waits its turn and counts what went out. Deletions don't wait: they're
// moderation (spam, a muted person), and late they're worse. Reactions wait in a queue of their own and are dropped
// when their turn is more than REACCION_ESPERA_MAX_MS away: a busy trivia reacts to every answer, and in the messages'
// queue that burst held up the bot's replies for up to 25 s. A dropped reaction returns undefined; whoever reacts
// already ignores the result. A reaction may ask for another turn (turnoDeReaccion).
export function envolverEnvios(client) {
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
    // Silent in this group (.claudia mensajes off): dropped here, before any wait or presence, whatever it is.
    if (silenciosoAhi(jid)) {
      descartadas.silencioso++;
      return undefined;
    }
    // What the bot says on its own to several groups (lib/difusion.js) first waits its turn among them, so it doesn't
    // reach them all in the same second; then the chat's own turn, as always. Before the check of a group switched
    // off: the wait may be long, and the group may be switched off by then.
    if (esDifusion() && tipo !== "reaccion" && tipo !== "borrado" && String(jid).endsWith("@g.us")) await esperarTurnoDifusion(jid);
    if (apagadoAhi(jid)) {
      descartadas.apagado++;
      return undefined;
    }
    if (tipo === "reaccion") {
      const espera = await turnoDeReaccion(jid, turno);
      if (espera === null) {
        descartadas.reacciones++;
        return undefined;
      }
    } else if (tipo !== "borrado") {
      await esperarTurno(jid);
    }
    // A reply to someone with a badge bought in that chat opens with it (lib/tienda.js). Never breaks a send.
    if (tipo === "texto" && contenido.text) {
      try {
        const marca = insigniaDe(jid, resto[0]?.quoted?.sender);
        if (marca && !contenido.text.startsWith(marca)) contenido = { ...contenido, text: `${marca} ${contenido.text}` };
      } catch (e) {
        console.error("[envios] no se pudo leer una insignia:", e?.message || e);
      }
    }
    // The bot's channel, where the group switched it on (.mostrarcanal): on what answers a command and on the files,
    // never on what goes out under sinRecordar (lib/canal.js). It doesn't break a send either.
    const sinCanal = contenido; // what stays in her memory: the link at its foot isn't something she said
    try {
      contenido = conCanal(jid, contenido, { deComando: respuesta.getStore() === true, propio: fueraDeLaMemoria.getStore() === true });
    } catch (e) {
      console.error("[envios] no pude ver si va el canal:", e?.message || e);
    }
    const enviado = await enviar(jid, contenido, ...resto);
    // Only what went out counts: Baileys returns nothing when it sends nothing (a disappearing-messages setting, for
    // instance). And counting never breaks a send: by now the message is out, and a database hiccup shouldn't make it
    // look failed.
    if (enviado) {
      // When it went out, by its id: if someone asks for it again and Baileys no longer has it, lib/reenvios.js tells
      // why from this.
      anotarEnviado(enviado.key?.id);
      if (tipo === "reaccion") recordarReaccionDelBot(contenido.react?.key?.id);
      // What the bot deletes (anti-links, .del, the blacklist…) leaves Claudia's short memory too. Its own deletions
      // don't come back through the hooks, which is where the ones made by people get forgotten
      // (plugins/_memoria-corta.js).
      if (tipo === "borrado") olvidarMensaje(jid, contenido.delete?.id);
      try {
        registrarEnvio(jid, tipo);
      } catch (e) {
        console.error("[envios] no se pudo contar un envío:", e?.message || e);
      }
      // Nor does her memory: the names of whoever it mentions come from the database.
      try {
        recordarEnvio(jid, sinCanal, resto[0], enviado);
      } catch (e) {
        console.error("[envios] no se pudo dejar un envío en la memoria de Claudia:", e?.message || e);
      }
    }
    return enviado;
  };
  envuelto.envuelto = true;
  client.sendMessage = envuelto;
  return client;
}

// ---------- .enviados ----------

const NOMBRE_TIPO = { texto: "textos", multimedia: "multimedia", reaccion: "reacciones", borrado: "borrados", otro: "otros" };
const MAX_EN_RANKING = 5;

// What the bot sent in a group (chat) or everywhere (chat null), over the last week. Async because the general one
// names the groups. Returns { texto, mentions }.
export async function textoEnviados(client, { chat = null, ahora = new Date() } = {}) {
  const titulo = chat ? "🤖 *LO QUE MANDÉ EN ESTE GRUPO*" : "🤖 *LO QUE MANDÉ*";
  const dias = ultimosDias(ahora);
  const porDia = new Map(enviosBotPorDia(chat, dias).map((r) => [r.fecha, r.total]));
  const total = dias.reduce((t, d) => t + (porDia.get(d) || 0), 0);
  if (total === 0) return { texto: `${titulo}\n\nNo tengo envíos contados de los últimos 7 días${chat ? " en este grupo" : ""}.`, mentions: [] };

  const porHora = Array(24).fill(0);
  for (const r of enviosBotPorHora(chat, dias)) porHora[r.hora] = r.total;
  const lineas = [...lineasDeDias({ dias, porDia, desde: primerDiaEnviosBot(chat) }), "", ...lineasHorasPico(porHora)];

  const tipos = enviosBotPorTipo(chat, dias).map((r) => `${r.total} ${NOMBRE_TIPO[r.tipo] || r.tipo}`);
  lineas.push("", `*Por tipo:* ${tipos.join(" · ")}`);

  if (!chat) {
    const donde = enviosBotPorChat(dias).slice(0, MAX_EN_RANKING);
    lineas.push("", "*Dónde*");
    for (const r of donde) {
      const nombre = r.chat === "privado" ? "privados" : await nombreDeGrupo(client, r.chat);
      lineas.push(`${nombre}: ${r.total} · ${Math.round((r.total / total) * 100)}%`);
    }
  }

  const sinMandar = reaccionesDescartadas();
  if (sinMandar > 0) lineas.push("", `Reacciones que la cola no mandó desde que arranqué: ${sinMandar}`);
  const silenciosos = enviosSilenciososDescartados();
  if (silenciosos > 0) lineas.push(`Envíos que no mandé por estar en modo silencioso en el grupo desde que arranqué: ${silenciosos}`);

  return { texto: `${titulo}\n\n${lineas.join("\n")}`, mentions: [] };
}

// Drops what's older than the same 90 days .podar keeps of the group activity. Returns how many rows went.
export function podarEnvios(ahora = Date.now()) {
  return podarEnviosBot(claveDia(new Date(ahora - ACTIVIDAD.HORARIA_DIAS * DIA_MS)));
}
