import { test } from "node:test";
import assert from "node:assert/strict";
import { proto } from "@whiskeysockets/baileys";
import { adjuntoEn, borradoDe, edicionDe, piezaDe, textoDeContenido } from "../whatsapp/contenido.js";
import { serialize, smsg } from "../whatsapp/wa-socket.js";
import { clienteDelCore, G } from "./helpers.mjs";

// What a message brings (contenido.js), read off the protos as Baileys decodes them: a field that didn't come is on the
// prototype, as a null, and a file's size comes as a Long. And off a copy that went through JSON, as a kept one is.
serialize();
const decodificado = (contenido) => proto.Message.decode(proto.Message.encode(proto.Message.create(contenido)).finish());
const deLasDosFormas = (contenido) => {
  const tal = decodificado(contenido);
  return [tal, JSON.parse(JSON.stringify(tal))];
};
const nota = (type, editedMessage) => ({ protocolMessage: { key: { remoteJid: G, fromMe: false, id: "AVISO" }, type, ...(editedMessage && { editedMessage }) } });

test("contenido: una edición trae de qué mensaje es y qué dice ahora, y un borrado, cuál", () => {
  for (const contenido of deLasDosFormas(nota(14, { extendedTextMessage: { text: "vendo bici a $ 3.500" } }))) {
    const edicion = edicionDe(contenido);
    assert.deepEqual([edicion.id, edicion.texto, edicion.contenido], ["AVISO", "vendo bici a $ 3.500", contenido.protocolMessage.editedMessage]);
    assert.equal(borradoDe(contenido), null);
  }
  for (const contenido of deLasDosFormas(nota(0))) assert.deepEqual([borradoDe(contenido), edicionDe(contenido)], [{ id: "AVISO" }, null]);
  assert.equal(edicionDe({ editedMessage: { message: nota(14, { conversation: "hola" }) } }).texto, "hola", "también envuelta");
  assert.equal(edicionDe(nota(14, { imageMessage: {} })).texto, "", "una foto que se quedó sin pie");
  // A note about something else (disappearing messages turned on), one that doesn't say its type nor which message, and
  // what isn't a note.
  for (const otro of [decodificado(nota(3)), decodificado(nota()), nota(14).protocolMessage, { protocolMessage: { type: 14 } }, { protocolMessage: { type: 0, key: {} } }, { conversation: "hola" }, {}, null, undefined]) {
    assert.deepEqual([edicionDe(otro), borradoDe(otro)], [null, null], JSON.stringify(otro));
  }
});

test("contenido: el adjunto dice qué es, cuánto pesa y cuánto dura, por adentro de lo que lo envuelva", () => {
  const que = (contenido) => deLasDosFormas(contenido).map((c) => adjuntoEn(c)).map((a) => a && [a.tipo, a.bytes, a.segundos, a.unaVez]);
  const es = (contenido, ...esperado) => assert.deepEqual(que(contenido), [esperado, esperado], JSON.stringify(contenido));
  es({ imageMessage: { mimetype: "image/jpeg", fileLength: 123456 } }, "foto", 123456, null, false);
  es({ videoMessage: { fileLength: 9_000_000, seconds: 35 } }, "video", 9_000_000, 35, false);
  es({ videoMessage: { gifPlayback: true, seconds: 3 } }, "gif", null, 3, false);
  es({ audioMessage: { ptt: true, fileLength: 8000, seconds: 4 } }, "audio", 8000, 4, false);
  es({ stickerMessage: { fileLength: 100 } }, "sticker", 100, null, false);
  es({ documentWithCaptionMessage: { message: { documentMessage: { fileName: "a.pdf", fileLength: 3_000_000_000 } } } }, "archivo", 3_000_000_000, null, false);
  es({ locationMessage: { degreesLatitude: -34.9 } }, "ubicacion", null, null, false);
  es({ contactMessage: { displayName: "El plomero" } }, "contacto", null, null, false);
  es({ pollCreationMessageV3: { name: "¿Asado?" } }, "encuesta", null, null, false);
  es({ messageContextInfo: { messageSecret: Buffer.alloc(32) }, ephemeralMessage: { message: { imageMessage: {} } } }, "foto", null, null, false);
  // To be seen once: by what wraps it, or by its own mark.
  es({ viewOnceMessageV2: { message: { imageMessage: { fileLength: 10 } } } }, "foto", 10, null, true);
  es({ audioMessage: { viewOnce: true, seconds: 5 } }, "audio", null, 5, true);
  assert.equal(adjuntoEn(decodificado({ documentMessage: { fileName: "a.pdf", mimetype: "application/pdf" } })).contenido.fileName, "a.pdf", "lo demás que dice WhatsApp de él");

  const respondeAUna = { extendedTextMessage: { text: "qué linda", contextInfo: { quotedMessage: { imageMessage: {} } } } };
  for (const nada of [respondeAUna, { conversation: "hola" }, nota(0), nota(14, { imageMessage: { caption: "x" } }), { reactionMessage: { text: "👍" } }, { albumMessage: { expectedImageCount: 3 } }]) assert.deepEqual(que(nada), [null, null], JSON.stringify(nada));
  for (const nada of [null, undefined, "hola", {}]) assert.equal(adjuntoEn(nada), null);
});

test("piezaDe: de qué álbum es una foto, también envuelta; no de lo que cita", () => {
  const { MEDIA_ALBUM, HD_IMAGE_DUAL_UPLOAD } = proto.MessageAssociation.AssociationType;
  const asociado = (tipo, id) => ({ messageContextInfo: { messageAssociation: { associationType: tipo, parentMessageKey: { remoteJid: G, fromMe: false, id } } } });
  const foto = { imageMessage: { caption: "la playa" } };
  const es = (contenido, esperado) => assert.deepEqual(deLasDosFormas(contenido).map((c) => piezaDe(c)), [esperado, esperado], JSON.stringify(contenido));

  es({ ...foto, ...asociado(MEDIA_ALBUM, "TAPA") }, { de: "TAPA", album: true });
  es({ ephemeralMessage: { message: { ...foto, ...asociado(MEDIA_ALBUM, "TAPA") } } }, { de: "TAPA", album: true }); // in a group with disappearing messages
  // The HD copy of a photo: a piece of the photo, not of an album.
  es({ associatedChildMessage: { message: { ...foto, ...asociado(HD_IMAGE_DUAL_UPLOAD, "FOTO") } } }, { de: "FOTO", album: false });

  // A message of its own: a photo, an album's cover, a text that quotes a photo of an album.
  es(foto, null);
  es({ albumMessage: { expectedImageCount: 3 } }, null);
  const cita = decodificado({ extendedTextMessage: { text: "qué linda", contextInfo: { stanzaId: "UNA", participant: "1@lid", quotedMessage: { ...foto, ...asociado(MEDIA_ALBUM, "TAPA") } } } });
  assert.equal(cita.extendedTextMessage.contextInfo.quotedMessage.messageContextInfo.messageAssociation.parentMessageKey.id, "TAPA", "la cita trae la marca");
  assert.equal(piezaDe(cita), null, "y no es la del mensaje");
  for (const nada of [null, undefined, "texto", {}, { conversation: "hola" }]) assert.equal(piezaDe(nada), null);
});

test("textoDeContenido: lo que dice, esté donde esté", () => {
  for (const [contenido, texto] of [[{ conversation: "hola" }, "hola"], [{ extendedTextMessage: { text: "con formato" } }, "con formato"], [{ imageMessage: { caption: "el pie" } }, "el pie"], [{ stickerMessage: {} }, ""], [{}, ""], [null, ""]]) {
    assert.equal(textoDeContenido(contenido), texto);
    if (contenido) assert.equal(textoDeContenido(decodificado(contenido)), texto);
  }
});

// What a plugin reads it by.
test("m: trae a mano su adjunto, su edición, su borrado y de qué es parte, y lo que cita, el suyo", () => {
  const client = clienteDelCore();
  const de = (message) => smsg(client, proto.WebMessageInfo.create({ key: { remoteJid: G, fromMe: false, id: "M1", participant: "300@lid" }, message: decodificado(message) }));
  const que = (m) => [m.adjunto?.tipo ?? null, m.edicion?.texto ?? null, m.borrado, m.pieza];
  assert.deepEqual(que(de({ conversation: "hola" })), [null, null, null, null]);
  assert.deepEqual(que(de(nota(14, { conversation: "chau" }))), [null, "chau", null, null]);
  assert.deepEqual(que(de(nota(0))), [null, null, { id: "AVISO" }, null]);
  const deAlbum = { imageMessage: { caption: "la playa" }, messageContextInfo: { messageAssociation: { associationType: 1, parentMessageKey: { id: "TAPA" } } } };
  assert.deepEqual(que(de(deAlbum)), ["foto", null, null, { de: "TAPA", album: true }]);
  assert.deepEqual(que(smsg(client, proto.WebMessageInfo.create({ key: { remoteJid: G, id: "M2", isViewOnce: true } }))), [null, null, null, null], "uno que llegó sin contenido");

  const responde = de({ extendedTextMessage: { text: ".r", contextInfo: { stanzaId: "FOTO", participant: "301@lid", quotedMessage: { viewOnceMessageV2: { message: { imageMessage: { fileLength: 5000 } } } } } } });
  const { tipo, unaVez, bytes } = responde.quoted.adjunto;
  assert.deepEqual([responde.adjunto, tipo, unaVez, bytes], [null, "foto", true, 5000]);
  assert.equal(de({ extendedTextMessage: { text: "sí", contextInfo: { stanzaId: "T", participant: "301@lid", quotedMessage: { conversation: "¿venís?" } } } }).quoted.adjunto, null);
});
