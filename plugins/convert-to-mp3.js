import { toAudio } from "../lib/ffmpeg.js";
import { puedeRecuperarCitado } from "../lib/vista-unica.js";
import { excedeTope, TOPES_MEDIA } from "../lib/tamano-media.js";
import txt from "../lib/strings.js";

const plugin = {};
plugin.cmd = ["tomp3", "toaudio", "mp3"];
plugin.convertidores = true;
plugin.botAdmin = true;
plugin.menu = { tema: "convertidores", uso: ".tomp3", emoji: "🔖", hace: "Convierte un video o nota de voz a audio MP3." };

plugin.run = async (m, { client, isAdmin, isOwner }) => {
  // Converting someone else's view-once would hand it back to the group (see lib/vista-unica.js).
  if (!puedeRecuperarCitado(m, { isAdmin, isOwner })) return client.sendText(m.chat, txt.recoveryOnceRestrict, m);
  const q = m.quoted ? m.quoted : m;
  const mime = (m.quoted ? m.quoted : m.msg).mimetype || "";
  if (!/video|audio/.test(mime)) return client.sendText(m.chat, txt.convertToMp3Null);
  const tope = excedeTope(q, TOPES_MEDIA.audio);
  if (tope) return client.sendText(m.chat, tope, m);
  await client.sendPresenceUpdate("recording", m.chat);
  const media = await q.download?.();
  const audio = await toAudio(media, "mp4");
  client.sendFile(m.chat, audio.data, "error.mp3", "", m, null, { mimetype: "audio/mp4" });
};

export default plugin;
