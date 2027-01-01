import { test } from "node:test";
import assert from "node:assert/strict";
import { proto } from "@whiskeysockets/baileys";
import { esVistaUnica, esVistaUnicaRecibida, puedeRecuperarCitado } from "../whatsapp/vista-unica.js";

// "View once" (vista-unica.js), as decoded protobufs, the way Baileys delivers the messages: a decoded protobuf has
// every field on its prototype as an enumerable null, which is what a hand-rolled check can trip on.

const MEDIA = { url: "https://127.0.0.1:9/media", mediaKey: "bWVkaWFrZXk=" };
const foto = (extra = {}) => ({ imageMessage: { mimetype: "image/jpeg", ...MEDIA, ...extra } });
const video = (extra = {}) => ({ videoMessage: { mimetype: "video/mp4", ...MEDIA, ...extra } });
const nota = (extra = {}) => ({ audioMessage: { mimetype: "audio/ogg; codecs=opus", ptt: true, ...MEDIA, ...extra } });

// Every shape a view-once can arrive in. The V1 wrapper (the one Baileys sends them in)
// has no flag on the media inside.
const FORMATOS = {
  "foto con viewOnce": foto({ viewOnce: true }),
  "video con viewOnce": video({ viewOnce: true }),
  "nota de voz con viewOnce": nota({ viewOnce: true }),
  V1: { viewOnceMessage: { message: foto() } },
  V2: { viewOnceMessageV2: { message: foto({ viewOnce: true }) } },
  V2Extension: { viewOnceMessageV2Extension: { message: nota({ viewOnce: true }) } },
  "efímero con V1 adentro": { ephemeralMessage: { message: { viewOnceMessage: { message: foto() } } } },
};

// Like the messages Baileys hands over: a protobuf decoded from bytes.
const decodificado = (o) => proto.Message.decode(proto.Message.encode(o).finish());

test("esVistaUnica: reconoce todos los formatos, también decodificados, y nada más", () => {
  for (const [nombre, citado] of Object.entries(FORMATOS)) {
    assert.equal(esVistaUnica(citado), true, `${nombre} (objeto plano)`);
    assert.equal(esVistaUnica(decodificado(citado)), true, `${nombre} (decodificado)`);
  }
  // A decoded photo carries viewOnceMessage on its prototype, as null: only its own fields may count.
  const fotoNormal = decodificado(foto());
  assert.ok("viewOnceMessage" in fotoNormal, "el prototipo del protobuf ya no trae todos los campos: esta prueba dejó de cubrir esa trampa");
  assert.equal(esVistaUnica(fotoNormal), false, "foto normal (decodificada)");
  assert.equal(esVistaUnica(foto()), false, "foto normal");
  assert.equal(esVistaUnica({ conversation: "hola" }), false);
  assert.equal(esVistaUnica(decodificado({ extendedTextMessage: { text: "hola" } })), false);
  assert.equal(esVistaUnica(null), false);
  assert.equal(esVistaUnica(undefined), false);
  // A photo that replied to a view-once isn't one: contextInfo is never searched.
  const respondeAUno = { imageMessage: { ...foto().imageMessage, contextInfo: { quotedMessage: FORMATOS.V1 } } };
  assert.equal(esVistaUnica(respondeAUno), false);
  assert.equal(esVistaUnica(decodificado(respondeAUno)), false);
});

// To a linked device one comes with nothing inside, marked on its key.
test("esVistaUnicaRecibida: por la marca de su clave, o por lo que trae si alguna vez viene con contenido", () => {
  assert.equal(esVistaUnicaRecibida({ key: { isViewOnce: true } }), true);
  assert.equal(esVistaUnicaRecibida({ key: {}, message: FORMATOS.V1 }), true);
  assert.equal(esVistaUnicaRecibida({ key: {}, message: foto() }), false);
  assert.equal(esVistaUnicaRecibida(null), false);
});

test("puedeRecuperarCitado: el ver una vez, su autor por cualquiera de sus ids, los admins y el owner; lo demás, cualquiera", () => {
  const responde = (citado, mas = {}) => ({ sender: "caro@lid", senderJid: "59899000003@s.whatsapp.net", msg: { contextInfo: { quotedMessage: citado } }, quoted: { sender: "beto@lid" }, ...mas });
  assert.equal(puedeRecuperarCitado(responde(foto())), true, "una foto común");
  assert.equal(puedeRecuperarCitado({ msg: {} }), true, "no responde a nada");
  assert.equal(puedeRecuperarCitado(responde(FORMATOS.V2)), false);
  assert.equal(puedeRecuperarCitado(responde(FORMATOS.V2), { isAdmin: true }), true);
  assert.equal(puedeRecuperarCitado(responde(FORMATOS.V2), { isOwner: true }), true);
  assert.equal(puedeRecuperarCitado(responde(FORMATOS.V2, { quoted: { sender: "caro@lid" } })), true);
  assert.equal(puedeRecuperarCitado(responde(FORMATOS.V2, { quoted: { sender: "59899000003@s.whatsapp.net" } })), true);
  assert.equal(puedeRecuperarCitado(responde(FORMATOS.V2, { quoted: {} })), false, "no se sabe de quién es");
});
