// "View once" photos, videos and voice notes. WhatsApp doesn't hand them to linked devices like the bot (they arrive as
// <unavailable type="view_once">, with no content): the only copy the bot ever sees is the one inside a reply that
// quotes it. This tells what is one; who may take it, each bot decides.

// viewOnceMessage (V1, the wrapper Baileys itself sends them in), viewOnceMessageV2 and viewOnceMessageV2Extension.
// By prefix, so a future version is caught without touching this.
const ENVOLTORIO = /^viewOnce/;

// Whether a message (a quotedMessage, say) is a view-once: one of the wrappers, or media with viewOnce: true. It
// follows the { message } wrappers (an ephemeralMessage around a view-once...) as deep as Baileys'
// normalizeMessageContent, and never goes into a contextInfo: a plain photo that replied to a view-once isn't one. Only
// own properties count: a decoded protobuf has every field on its prototype as an enumerable null, so for...in would
// list viewOnceMessage on any message.
export function esVistaUnica(mensaje, nivel = 0) {
  if (!mensaje || typeof mensaje !== "object" || nivel > 5) return false;
  return Object.entries(mensaje).some(([clave, valor]) => {
    if (!valor || typeof valor !== "object") return false;
    return ENVOLTORIO.test(clave) || valor.viewOnce === true || esVistaUnica(valor.message, nivel + 1);
  });
}

// Whether a message that just arrived is a view-once. To a linked device like the bot it comes with no content at all
// (<unavailable type="view_once">), and Baileys says so on the key (Utils/decode-wa-message.js): that's the usual
// case. With its content, should WhatsApp ever send it, it's told by the wrappers above.
export function esVistaUnicaRecibida(m) {
  return Boolean(m?.key?.isViewOnce) || esVistaUnica(m?.message);
}
