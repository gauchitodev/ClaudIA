// The edits of what's already in the chat, as they get to the bot: always as the note WhatsApp writes, the new content
// with the id of the message it rewrites (protocolMessage, type 14). Two come some other way, and went unread:
// - Encrypted (secretEncryptedMessage), with a secret that came inside the message it rewrites. Baileys opens it and
//   hands the new content over apart (messages.update): what comes as a message (messages.upsert) is still closed.
// - Together with their message, when both were sent while the bot was away: Baileys puts the new content in the
//   message, wrapped as an edit. That's no note, but the message as it reads now.
import { normalizeMessageContent, proto } from "@whiskeysockets/baileys";

// What an encrypted one changes (SECRET_ENC_TYPE, Baileys's Utils/message-addon.js): an event, a message, a poll, or a
// poll's options. The one missing, 3, is a message scheduled for later: one of its own.
const CAMBIA_OTRO = new Set([1, 2, 4, 5]);
// Baileys opens one right after it comes, or never: the secret of a message from before the bot started isn't kept
// (sesion.js).
const ESPERA_MS = 60 * 1000;

// Which edit it is: where, by whom and of which message. What Baileys tells of a change has the edit's own key, with
// the id of the message it rewrites.
const clave = (key, id) => [key?.remoteJid, key?.participant, id].join(" ");

// For one socket: it's given each batch that comes in, and each change Baileys tells of.
export function crearEdiciones() {
  const cerradas = new Map(); // the ones still closed
  return {
    // The batch without its encrypted edits: there's nothing in one for the bot until it's opened.
    apartar(tanda, ahora = Date.now()) {
      for (const [cual, { desde }] of cerradas) if (ahora - desde > ESPERA_MS) cerradas.delete(cual);
      const messages = (tanda.messages || []).filter((m) => {
        const nota = normalizeMessageContent(m?.message)?.secretEncryptedMessage;
        if (!nota || !CAMBIA_OTRO.has(Number(nota.secretEncType))) return true;
        cerradas.set(clave(m.key, nota.targetMessageKey?.id), { m, type: tanda.type, desde: ahora });
        return false;
      });
      return { ...tanda, messages };
    },
    // The edit a change opens, as the batch it came in: the same message, with the note in it. null for any other
    // change, and for an edit that came unencrypted, which brings its change too and got to the bot already.
    abrir({ key, update }) {
      const contenido = update?.message?.editedMessage?.message;
      const cual = clave(key, key?.id);
      const cerrada = contenido && cerradas.get(cual);
      if (!cerrada) return null;
      cerradas.delete(cual);
      const { remoteJid, fromMe, id, participant } = key;
      cerrada.m.message = { protocolMessage: { key: { remoteJid, fromMe, id, participant }, type: proto.Message.ProtocolMessage.Type.MESSAGE_EDIT, editedMessage: contenido } };
      return { messages: [cerrada.m], type: cerrada.type };
    },
  };
}

// A message's content as it reads now: out of the wrapper, when its edit came along with it.
export function comoQuedo(mensaje) {
  const nuevo = mensaje?.editedMessage?.message;
  return nuevo && !nuevo.protocolMessage ? nuevo : mensaje;
}
