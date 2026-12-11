// Anti-links de grupos y canales de WhatsApp.
// It only fires on a real link (chat.whatsapp.com/CODE, lib/enlaces.js); writing "grupo de whatsapp" doesn't count.
import { expulsar, idDelAutor } from "../lib/identidad.js";
import { LINK_GRUPO, LINK_CANAL, codigosDeGrupo } from "../lib/enlaces.js";
import { generoDe, concordar } from "../lib/genero.js";
import txt from "../lib/strings.js";

const plugin = (m) => m;
plugin.moderacion = true; // runs before the other hooks (hooksEnOrden, load-functions.js)
plugin.before = async (m, { client, participants, isMod, isBotAdmin, isOwner, chat }) => {
  if (isMod || isOwner) return;
  if (!m.isGroup || !m.text) return;
  const groupAdmins = participants.filter((p) => p.admin);
  const isGroupLink = LINK_GRUPO.test(m.text);
  const isChannelLink = LINK_CANAL.test(m.text);

  if (chat.antiGroups && isGroupLink) {
    if (!isBotAdmin) return client.sendText(m.chat, txt.antiGroups, null, { mentions: [m.sender, ...groupAdmins.map((v) => v.id)] });

    // This group's own link isn't punished, but it doesn't cover the rest of the message: it used to be enough for the
    // code to be anywhere in it, and another group's link next to it went through, the channel check below unread.
    const thisGroup = await client.groupInviteCode(m.chat).catch(() => null);
    if (codigosDeGrupo(m.text).every((codigo) => codigo === thisGroup)) {
      if (!(chat.antiChannels && isChannelLink)) return client.sendText(m.chat, "El link es de este mismo grupo 😄", m);
    } else {
      if (chat.antiDelete) return client.sendText(m.chat, txt.antiGroupsDelete, null, { mentions: [m.sender, ...groupAdmins.map((v) => v.id)] });

      client.sendMessage(m.chat, { text: concordar(txt.antiGroupsSuccess(m.sender), generoDe(m.sender)), mentions: [m.sender, ...groupAdmins.map((v) => v.id)] }, { quoted: null });
      m.moderado = true; // Claudia leaves it alone (plugins/_auto-ia.js)
      await m.delete();
      const { ok, status } = await expulsar(client, m.chat, idDelAutor(m, participants));
      if (!ok) await client.sendText(m.chat, `No pude sacarlo (error ${status}).`, null);
    }
  }

  if (chat.antiChannels && isChannelLink) {
    if (!isBotAdmin) return client.sendText(m.chat, txt.antiChannel, null, { mentions: [m.sender, ...groupAdmins.map((v) => v.id)] });
    if (chat.antiDelete) return client.sendText(m.chat, txt.antiChannelDelete, null, { mentions: [m.sender, ...groupAdmins.map((v) => v.id)] });

    client.sendMessage(m.chat, { text: txt.antiChannelSuccess(m.sender), mentions: [m.sender, ...groupAdmins.map((v) => v.id)] }, { quoted: null });
    m.moderado = true;
    await m.delete();
  }

  return;
};

export default plugin;
