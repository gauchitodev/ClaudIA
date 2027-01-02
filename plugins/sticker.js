import { sticker, sonidoDe } from "../lib/sticker.js";
import { puedeRecuperarCitado } from "../lib/vista-unica.js";
import { excedeTope, TOPES_MEDIA } from "../lib/tamano-media.js";
import txt from "../lib/strings.js";

// .s, on a photo, a GIF or a video: its sticker, with the video's sound when it has any (sonidoDe, lib/sticker.js). One
// command for both, on purpose: WhatsApp plays the sound when someone taps the sticker, never on its own. In a group
// with .antistickersonido on, the sticker goes out mute, as every one the bot sends there does.
const plugin = {};
plugin.cmd = ["s", "sticker", "stiker"];
plugin.convertidores = true;
plugin.botAdmin = true;
plugin.menu = { tema: "convertidores", uso: ".s", emoji: "🃏", hace: "Convierte una imagen o un video en sticker; si el video tiene sonido, el sticker también." };

plugin.run = async (m, { client, isAdmin, isOwner, chat }) => {
  // The same rule as .r: a sticker of someone else's view-once would get around it.
  if (!puedeRecuperarCitado(m, { isAdmin, isOwner })) return client.sendText(m.chat, txt.recoveryOnceRestrict, m);
  const q = m.quoted ? m.quoted : m;
  const mime = (q.msg || q).mimetype || q.mediaType || "";
  if (!/webp|image|video/.test(mime)) return client.sendText(m.chat, txt.sticker1, m);
  if (q.seconds > 7) return await client.sendText(m.chat, txt.sticker2, m);
  const tope = excedeTope(q, TOPES_MEDIA.sticker);
  if (tope) return client.sendText(m.chat, tope, m);
  // If the download comes back empty it stops here. The error used to be handed to sendFile, which blew up inside,
  // and the only trace was a getFile stack that mentioned neither .s nor the download.
  const img = await q.download?.();
  if (!img?.length) {
    console.error(`[sticker] ❌ .s: la descarga del archivo vino vacía (mediaType: ${q.mediaType || "ninguno"}, mime: ${mime || "ninguno"}, download: ${typeof q.download}).`);
    console.error("[sticker] ➜ CAUSA: no se pudo bajar el archivo de WhatsApp. NO es problema de ffmpeg.");
    return;
  }
  // sticker() returns the webp; or the original file if ffmpeg failed (on purpose, so the photo goes out instead of
  // nothing); or an error if it couldn't manage either. Only the first two can be sent.
  const stiker = await sticker(img, false);
  if (!Buffer.isBuffer(stiker) || !stiker.length) {
    console.error("[sticker] ❌ .s: no se pudo generar el sticker, no se manda nada. La causa está en las líneas [sticker] de arriba.");
    return;
  }
  // The original file (img itself) goes out as the video it is, with its own sound.
  const sound = stiker === img || chat?.antiStickerSonido ? null : await sonidoDe(img);
  try {
    await client.sendFile(m.chat, stiker, null, null, m, false, sound ? { sound } : {});
  } catch (e) {
    console.error("[sticker] ❌ .s: el sticker se generó bien pero WhatsApp rechazó el envío:", e?.message || e);
  }
};

export default plugin;
