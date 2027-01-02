import uploadImage from "../lib/upload-image.js";
import { puedeRecuperarCitado } from "../lib/vista-unica.js";
import { excedeTope, TOPES_MEDIA } from "../lib/tamano-media.js";
import txt from "../lib/strings.js";

const plugin = {};
plugin.cmd = ["tourl", "upload"];
plugin.convertidores = true;
plugin.botAdmin = true;
plugin.menu = { tema: "convertidores", uso: ".tourl", emoji: "🔗", hace: "Sube la imagen o el video que respondés a tmpfiles.org y devuelve el link (lo abre cualquiera que lo tenga)." };

plugin.run = async (m, { client, isAdmin, isOwner }) => {
  // Someone else's view-once would end up behind a public link (see lib/vista-unica.js).
  if (!puedeRecuperarCitado(m, { isAdmin, isOwner })) return client.sendText(m.chat, txt.recoveryOnceRestrict, m);
  const q = m.quoted ? m.quoted : m;
  const mime = (q.msg || q).mimetype || "";
  if (!mime) return client.sendText(m.chat, `[❗] 𝚁𝙴𝚂𝙿𝙾𝙽𝙳𝙰 𝙰 𝚄𝙽𝙰 𝙸𝙼𝙰𝙶𝙴𝙽 𝙾 𝚅𝙸𝙳𝙴𝙾.`, m);
  const tope = excedeTope(q, TOPES_MEDIA.subir);
  if (tope) return client.sendText(m.chat, tope, m);
  const media = await q.download();
  const link = await uploadImage(media);
  const caption = `👉𝙀𝙉𝙇𝘼𝘾𝙀:\n${link}`;
  client.sendText(m.chat, caption, m);
};

export default plugin;
