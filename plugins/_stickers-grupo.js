import { guardarSticker, mandarStickerAlAzar, mandarSticker, elegirRespuesta, describirPendientes, leerSonido, shaDe, STICKERS, _dep } from "../lib/stickers-grupo.js";
import { shaDelArchivo } from "../lib/adjuntos.js";
import { cuotaLlena } from "../lib/cuota.js";
import { esMensajeDeJuego } from "../lib/mensajes-de-juego.js";
import { pausa } from "../lib/pausas.js";
import { estadoDe } from "../lib/estado-de-plugins.js";

// Claudia's pace in each chat, shared with plugins/_auto-ia.js and lib/vistazos.js: she doesn't answer a sticker right
// after saying something.
const ritmoDeClaudia = estadoDe("ia-ultima-respuesta", () => new Map());

// Every sticker people send in a group is kept for it, with its sound (lib/stickers-grupo.js), and one that answers one
// of Claudia's messages sometimes gets one back: the one the AI picks for what she had said and what she got, or none
// if nothing fits; at random only when the AI can't choose. .respuestastickers off stops the answers (they're still
// kept). A sticker the moderation deleted (a muted person, the blacklist) never gets here (handle-message.js). The
// hooks run one after the other, so the download, the pause and the send go on their own: waited here, they held up
// every hook behind this one, and the command, for seconds.
// When she last answered a sticker with one, in each chat: in lib/estado-de-plugins.js, so that a reload of this file
// doesn't let her answer the next one right away.
const ultimaRespuesta = estadoDe("_stickers-grupo", () => new Map());

// Whether a sticker answering her gets one back: her chat on, nothing closing the door (the same ones as
// plugins/_auto-ia.js), not too soon, and not always.
// Swappable by the tests.
export const _cuota = { llena: (chat) => cuotaLlena(chat) };

export function contestaConSticker(m, { user, chat, isMod, isOwner }, ahora = Date.now()) {
  if (!m.quoted?.fromMe || esMensajeDeJuego(m.quoted.id)) return false;
  if (chat?.charla === 0 || chat?.stickersAuto === 0) return false;
  if (!isOwner && (chat?.isBanned || user?.banned || (chat?.adminMode && !isMod))) return false;
  if (ahora - (ultimaRespuesta.get(m.chat) || 0) < STICKERS.RESPUESTA_PAUSA_MS) return false;
  if (ahora - (ritmoDeClaudia.get(m.chat) || 0) < 20 * 1000) return false; // she just said something
  if (_cuota.llena(m.chat)) return false; // her share of the group's day is full (lib/cuota.js)
  return _dep.random() < STICKERS.RESPUESTA_PROBABILIDAD;
}

// The sound a sticker came with, or null: it came mute, or its sound couldn't be brought down, and then the sticker is
// kept without it until the next time it comes. One the bot already has isn't downloaded again.
async function sonidoDe(m, client) {
  const sonido = m.msg?.audioMessage;
  if (!sonido || Number(sonido.fileLength || 0) > STICKERS.SONIDO_BYTES) return null;
  try {
    return leerSonido(shaDelArchivo(sonido)) || (await client.downloadM(sonido, "audio"));
  } catch (e) {
    console.error("[stickers del grupo] no se pudo bajar el sonido de un sticker:", e?.message || e);
    return null;
  }
}

async function atender(m, client, contestar) {
  const buffer = await m.download?.().catch(() => null);
  const sonido = buffer ? await sonidoDe(m, client) : null;
  if (buffer && ["nuevo", "con sonido"].includes(guardarSticker(m.chat, m.sender, buffer, Date.now(), sonido))) describirPendientes();
  // Never the same one she got: without knowing which it was (the download failed), she doesn't answer.
  if (!contestar || !buffer) return;
  const excluir = [shaDe(buffer)];
  const eleccion = await elegirRespuesta(m.chat, { suTexto: m.quoted.text || "", recibido: buffer, sonido, excluir });
  if (eleccion && !eleccion.sha) return; // nothing she has fits: better nothing than any old one
  await pausa(1000 + Math.floor(_dep.random() * 2000)); // nobody answers a sticker in the same second
  const enviado = eleccion ? await mandarSticker(client, m.chat, eleccion.sha, m, { suyo: true }) : await mandarStickerAlAzar(client, m.chat, m, { excluir, suyo: true });
  if (enviado) ritmoDeClaudia.set(m.chat, Date.now());
}

const plugin = (m) => m;
plugin.before = async (m, permisos) => {
  if (!m.isGroup || m.fromMe || m.isBaileys || m.mtype !== "stickerMessage") return;
  if (Number(m.msg?.fileLength || 0) > STICKERS.MAX_BYTES) return;
  const contestar = contestaConSticker(m, permisos);
  if (contestar) ultimaRespuesta.set(m.chat, Date.now());
  plugin.enCurso = atender(m, permisos.client, contestar).catch((e) => console.error("[stickers del grupo] ERROR:", e));
};

export default plugin;
