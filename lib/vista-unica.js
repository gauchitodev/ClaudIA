// "View once" photos, videos and voice notes: what is one, the core tells (core/whatsapp/vista-unica.js), and here, who
// may take it. .r, .s and every command that downloads or forwards a quoted file go through puedeRecuperarCitado; they
// each used to carry their own copy of the check, or none at all.
import { esVistaUnica, esVistaUnicaRecibida } from "#core/whatsapp/vista-unica";

export { esVistaUnica, esVistaUnicaRecibida };

// Whether whoever sent m may take what m quotes. Anything that isn't a view-once: anyone. A view-once: its author, the
// admins (isAdmin: WhatsApp admins, .adminbot and the owner; moderators don't) and the owner. The quote is read from
// m.msg.contextInfo, where m.quoted comes from, whatever the type of m: the old check only looked inside
// extendedTextMessage, so a command sent as the caption of a photo got past it.
export function puedeRecuperarCitado(m, { isAdmin = false, isOwner = false } = {}) {
  if (!esVistaUnica(m.msg?.contextInfo?.quotedMessage)) return true;
  if (isAdmin || isOwner) return true;
  // m.quoted.sender usually arrives as @lid, so it's compared against both of the sender's formats.
  const autor = m.quoted?.sender;
  return Boolean(autor) && [m.sender, m.senderJid].includes(autor);
}
