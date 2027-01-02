// What a message brings, read off its content as Baileys hands it over (message.message): its text, what's attached to
// it, the message it edits or deletes, and the one it's a piece of. A message that came in has it at hand (m.text,
// m.adjunto, m.edicion, m.borrado, m.pieza: wa-socket.js); this is for a content on its own, as a kept one or a quoted
// one is. Nothing but plain functions, and no imports.
//
// They follow the { message } wrappers (a disappearing message, a view-once, a document with a caption), and never go
// into a contextInfo: a text that answers a photo isn't one. Only own properties count: a decoded protobuf has every
// field on its prototype, as an enumerable null.

// The text of a content: the conversation's, or the text or the caption of whatever it is.
export const textoDeContenido = (contenido) => contenido?.conversation || Object.values(contenido || {}).map((v) => v?.text ?? v?.caption).find((t) => typeof t === "string") || "";

// ---------- what it does to another message ----------

// An edit and a deletion aren't the message again but a note about it (a protocolMessage, which may come wrapped in
// editedMessage), with its key. By their type: a number as Baileys decodes it, its name once it has been through JSON.
const EDICION = new Set([14, "MESSAGE_EDIT"]);
const BORRADO = new Set([0, "REVOKE"]);
const notaDe = (contenido) => contenido?.protocolMessage || contenido?.editedMessage?.message?.protocolMessage;

// The edit a content is, or null: the id of the message it rewrites, its new content and what it says now.
export function edicionDe(contenido) {
  const nota = notaDe(contenido);
  if (!EDICION.has(nota?.type) || !nota.key?.id) return null;
  return { id: nota.key.id, contenido: nota.editedMessage, texto: textoDeContenido(nota.editedMessage) };
}

// The deletion it is, or null: the id of the message it takes back.
export function borradoDe(contenido) {
  const nota = notaDe(contenido);
  return BORRADO.has(nota?.type) && nota.key?.id ? { id: nota.key.id } : null;
}

// ---------- what's attached ----------

const POR_CLAVE = {
  imageMessage: "foto",
  videoMessage: "video",
  ptvMessage: "video",
  audioMessage: "audio",
  stickerMessage: "sticker",
  documentMessage: "archivo",
  locationMessage: "ubicacion",
  liveLocationMessage: "ubicacion",
  contactMessage: "contacto",
  contactsArrayMessage: "contacto",
  pollCreationMessage: "encuesta",
  pollCreationMessageV2: "encuesta",
  pollCreationMessageV3: "encuesta",
  pollCreationMessageV5: "encuesta",
  pollCreationMessageV6: "encuesta",
};

// The attachment in a content, or null for text and for what isn't said by anyone (a deletion, a vote in a poll, a
// reaction):
//   tipo             foto, video, gif, audio, sticker, archivo, ubicacion, contacto or encuesta.
//   contenido        its own part of the message, for the rest of what WhatsApp says of it (mimetype, fileName…).
//   unaVez           whether it's to be seen once.
//   bytes, segundos  how much it weighs and how long it is, as whoever sent it says; null when they don't.
export function adjuntoEn(contenido, nivel = 0) {
  if (!contenido || typeof contenido !== "object" || nivel > 5) return null;
  for (const [clave, valor] of Object.entries(contenido)) {
    if (!valor || typeof valor !== "object") continue;
    if (POR_CLAVE[clave]) {
      const tipo = clave === "videoMessage" && valor.gifPlayback ? "gif" : POR_CLAVE[clave];
      return { tipo, contenido: valor, unaVez: valor.viewOnce === true, bytes: Number(valor.fileLength) || null, segundos: Number(valor.seconds) || null };
    }
    const dentro = adjuntoEn(valor.message, nivel + 1);
    if (dentro) return /^viewOnce/.test(clave) ? { ...dentro, unaVez: true } : dentro;
  }
  return null;
}

// ---------- what it's a piece of ----------

// MEDIA_ALBUM (WAProto, MessageAssociation.AssociationType), by its number or its name, as the types above.
const ALBUM = new Set([1, "MEDIA_ALBUM"]);

// What a message is a piece of: { de, album }, the id of the message it belongs to and whether that's an album, or null
// for a message of its own. An album is its cover (albumMessage) and then each photo or video as a message that points
// at it; the HD copy of a photo points at the photo. Both in messageContextInfo.messageAssociation, the message's own or
// the one inside what wraps it (ephemeralMessage, associatedChildMessage and the like).
export function piezaDe(contenido, nivel = 0) {
  if (!contenido || typeof contenido !== "object" || nivel > 5) return null;
  const asociacion = contenido.messageContextInfo?.messageAssociation;
  const de = asociacion?.parentMessageKey?.id;
  if (de) return { de, album: ALBUM.has(asociacion.associationType) };
  for (const valor of Object.values(contenido)) {
    const dentro = valor && typeof valor === "object" ? piezaDe(valor.message, nivel + 1) : null;
    if (dentro) return dentro;
  }
  return null;
}
