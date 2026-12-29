// General anti-links: it deletes messages with any link the group doesn't allow, where .antilink is on, and with one
// it forbids, on or off (lib/antilink.js). What counts as a link, and "no.se" or "si.no" don't, is in lib/enlaces.js.
import { revisar } from "../lib/antilink.js";
import { enlacesDe } from "../lib/enlaces.js";
import txt from "../lib/strings.js";

const plugin = (m) => m;
plugin.moderacion = true; // runs before the other hooks (hooksEnOrden, load-functions.js)

plugin.before = async (m, { client, isMod, isBotAdmin, isOwner, participants, chat, user }) => {
  // Not what another of the moderation's hooks already deleted, with its notice.
  if (!m.isGroup || !isBotAdmin || isMod || isOwner || m.moderado) return;
  if (!chat.allAntiLinks && !chat.linksReglas) return;
  const { texto, prohibido } = revisar(m, chat, user);
  const link = prohibido || (chat.allAntiLinks && enlacesDe(texto).find((l) => l.seguro));
  if (!link) return;

  if (chat.antiDelete) {
    const groupAdmins = participants.filter((p) => p.admin);
    return client.sendText(m.chat, txt.allAntiLinksDelete, m, { mentions: [m.sender, ...groupAdmins.map((v) => v.id)] });
  }
  // Delete first: deletions go out at once (lib/envios.js), but behind an awaited warning waiting its turn, the link
  // stayed on screen. The warning quotes nothing, so it doesn't need the message to still be there. Marked as
  // moderated, Claudia leaves it alone (plugins/_auto-ia.js).
  m.moderado = true;
  await m.delete();
  const aviso = prohibido ? txt.allAntiLinksProhibido : txt.allAntiLinks;
  client.sendText(m.chat, aviso(m.sender, link.nombre), null, { mentions: [m.sender] }).catch(console.error);
};

export default plugin;
