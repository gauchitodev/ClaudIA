import { estadoDe } from "../lib/estado-de-plugins.js";
import { esVistaUnicaRecibida } from "../lib/vista-unica.js";
import { esStickerConSonido } from "../lib/adjuntos.js";

const plugin = (m) => m;
plugin.moderacion = true; // runs before the other hooks (hooksEnOrden, load-functions.js)

// A live location shared in a group with .antiubicacion on: the whole group follows where the person goes for as long
// as they leave it on. Off unless the group turns it on. It came with the bot's original code on in every group, with
// no way to turn it off, and deleted without a word: whoever shared it saw it vanish and didn't know why. One notice
// per person every AVISO_UBICACION_MS, though each one is deleted: shared again and again, each time would bring the
// same notice. Who was told when is kept where a reload of this file doesn't start it over
// (lib/estado-de-plugins.js): in a variable of the plugin, saving the file (load-functions.js imports it as a new
// module) brought the notice again.
const AVISO_UBICACION_MS = 10 * 60 * 1000;
// `${chat} ${sender}` -> when they were last told about a live location; the notices below about a view-once and about
// a sticker with sound keep their own count, under the same with "vista-unica" and "sticker-sonido" after it
const avisadosUbicacion = estadoDe("_chatbot-events", () => new Map());
function hayQueAvisar(chat, sender, de = "", ahora = Date.now()) {
  const avisados = avisadosUbicacion;
  for (const [clave, cuando] of avisados) if (ahora - cuando >= AVISO_UBICACION_MS) avisados.delete(clave);
  const clave = `${chat} ${sender}${de && ` ${de}`}`;
  if (avisados.has(clave)) return false;
  avisados.set(clave, ahora);
  return true;
}

plugin.before = async (m, { client, isOwner, isMod, isBotAdmin, user, chat }) => {
  if (!m.isGroup) return;

  // What gets deleted here is marked, and no hook after this one touches it (Claudia, the marketplace, the hashtags).
  // As the anti-links do: only with the bot an admin, which deleting takes, and with the anti-delete on it says so
  // instead (plugins/_all-anti-links.js).
  if (m.mtype === "liveLocationMessage" && chat.antiLiveLocation && isBotAdmin && !isMod && !isOwner) {
    if (chat.antiDelete) {
      if (hayQueAvisar(m.chat, m.sender)) client.sendText(m.chat, "📍 Se compartió una ubicación en tiempo real, pero está el anti-eliminar prendido y no la borro (.antieliminar off para que la borre).", m).catch(console.error);
      return;
    }
    m.moderado = true;
    await m.delete();
    if (hayQueAvisar(m.chat, m.sender)) client.sendText(m.chat, `📍 @${m.sender.split("@")[0]}, en este grupo no se comparte la ubicación en tiempo real: la borré.`, null, { mentions: [m.sender] }).catch(console.error);
    return;
  }

  // A view-once photo, video or voice note in a group with .antivistaunica on: nobody can moderate what only shows
  // once, the bot least of all, which doesn't even get its content. Off unless the group turns it on; from a mod or
  // above it stays. The anti-delete is no reason to leave it: it never re-posts a view-once
  // (plugins/_anti-delete-messages.js). One notice per person every AVISO_UBICACION_MS, as above.
  if (chat.antiViewOnce && isBotAdmin && !isMod && !isOwner && esVistaUnicaRecibida(m)) {
    m.moderado = true;
    await m.delete();
    if (hayQueAvisar(m.chat, m.sender, "vista-unica")) client.sendText(m.chat, `👁️ @${m.sender.split("@")[0]}, en este grupo no se mandan mensajes de ver una vez: lo borré.`, null, { mentions: [m.sender] }).catch(console.error);
    return;
  }

  // A sticker with sound in a group with .antistickersonido on. Off unless the group turns it on; a mute one stays, and
  // so does any from a mod or above. Claudia's own go out mute there (lib/stickers-grupo.js, plugins/sticker.js). The
  // anti-delete is no reason to leave it: it doesn't re-post one there (plugins/_anti-delete-messages.js). One notice
  // per person every AVISO_UBICACION_MS, as above.
  if (chat.antiStickerSonido && isBotAdmin && !isMod && !isOwner && esStickerConSonido(m.message)) {
    m.moderado = true;
    await m.delete();
    if (hayQueAvisar(m.chat, m.sender, "sticker-sonido")) client.sendText(m.chat, `🔇 @${m.sender.split("@")[0]}, en este grupo no se mandan stickers con sonido: lo borré. Los mudos, sí.`, null, { mentions: [m.sender] }).catch(console.error);
    return;
  }

  if (m.mentionedJid && m.mentionedJid.length >= 10 && !isOwner && !isMod) {
    m.moderado = true;
    m.delete();
    client.sendText(m.chat, `Ponete a hacer algo productivo y dejate de joder @${m.sender.split("@")[0]} 🤨`, m, { mentions: [m.sender] });
  }

  if (user.banned) return;
  if (chat.isBanned) return;

  return;
};

export default plugin;
