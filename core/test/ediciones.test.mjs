import { test } from "node:test";
import assert from "node:assert/strict";
import { comoQuedo, crearEdiciones } from "../whatsapp/ediciones.js";

// The edits that don't come as a note. How Baileys hands over an encrypted one is in bot-entero.test.mjs, with its own
// socket: here, what's made of it.

const GRUPO = "120363000000000001@g.us";
const ANA = "200000000000001@lid";
const BETO = "200000000000002@lid";
const cifrada = (id, de, mas = {}) => ({
  key: { remoteJid: GRUPO, fromMe: false, id: `EDITA-${id}`, participant: ANA },
  message: { secretEncryptedMessage: { targetMessageKey: { remoteJid: GRUPO, id: de }, secretEncType: 2 } },
  pushName: "Ana",
  ...mas,
});
const cambio = (id, texto, participant = ANA) => ({ key: { remoteJid: GRUPO, fromMe: false, id, participant, addressingMode: "lid" }, update: { message: { editedMessage: { message: { conversation: texto } } } } });
const notify = (...messages) => ({ type: "notify", messages });

test("ediciones: la cifrada no sigue con la tanda, y cuando Baileys la abre es el mismo mensaje con la nota adentro", () => {
  const { apartar, abrir } = crearEdiciones();
  const hola = { key: { remoteJid: GRUPO, id: "1", participant: ANA }, message: { conversation: "hola" } };
  const edicion = cifrada("2", "AVISO");
  assert.deepEqual(apartar(notify(hola, edicion)), notify(hola));
  const tanda = abrir(cambio("AVISO", "vendo bici a $ 3.500"));
  assert.equal(tanda.type, "notify", "llegó en vivo, como su tanda");
  assert.equal(tanda.messages.length, 1);
  assert.equal(tanda.messages[0], edicion, "con su id, su autor y su hora");
  assert.deepEqual(edicion.message, { protocolMessage: { key: { remoteJid: GRUPO, fromMe: false, id: "AVISO", participant: ANA }, type: 14, editedMessage: { conversation: "vendo bici a $ 3.500" } } });
  assert.equal(abrir(cambio("AVISO", "de nuevo")), null, "una sola vez");
});

// Baileys tells of every edit the same way, and the unencrypted one already went by as a message.
test("ediciones: lo que cambia en otro mensaje no abre nada, ni la misma edición de otra persona o en otro chat", () => {
  const { apartar, abrir } = crearEdiciones();
  const sinCifrar = { key: { remoteJid: GRUPO, id: "3", participant: ANA }, message: { protocolMessage: { key: { id: "AVISO" }, type: 14, editedMessage: { conversation: "x" } } } };
  assert.deepEqual(apartar(notify(sinCifrar)), notify(sinCifrar));
  assert.equal(abrir(cambio("AVISO", "x")), null);
  apartar(notify(cifrada("4", "AVISO")));
  assert.equal(abrir(cambio("AVISO", "x", BETO)), null);
  const enOtroChat = cambio("AVISO", "x");
  enOtroChat.key.remoteJid = "120363000000000002@g.us";
  assert.equal(abrir(enOtroChat), null);
  assert.equal(abrir(cambio("OTRO", "x")), null);
  for (const update of [{ status: 4 }, { message: null, messageStubType: 1 }, { message: { conversation: "x" } }, undefined]) assert.equal(abrir({ key: cambio("AVISO").key, update }), null);
  assert.equal(abrir(cambio("AVISO", "x")).messages[0].key.id, "EDITA-4", "la suya sí");
});

test("ediciones: las de un evento o una encuesta son ediciones, y un mensaje programado no", () => {
  const { apartar } = crearEdiciones();
  const deTipo = (secretEncType) => ({ key: { remoteJid: GRUPO, id: `T${secretEncType}`, participant: ANA }, message: { secretEncryptedMessage: { targetMessageKey: { id: "X" }, secretEncType } } });
  assert.deepEqual(apartar(notify(...[1, 2, 3, 4, 5].map(deTipo))).messages.map((m) => m.key.id), ["T3"]);
});

// A chat with disappearing messages wraps them all.
test("ediciones: la cifrada se reconoce también envuelta, y una tanda con nada adentro pasa como vino", () => {
  const { apartar, abrir } = crearEdiciones();
  const envuelta = cifrada("5", "AVISO");
  envuelta.message = { ephemeralMessage: { message: envuelta.message } };
  const aviso = { key: { remoteJid: GRUPO, id: "6" }, messageStubType: 27 };
  assert.deepEqual(apartar({ type: "append", messages: [envuelta, aviso, null] }), { type: "append", messages: [aviso, null] });
  assert.equal(abrir(cambio("AVISO", "x")).type, "append");
  assert.deepEqual(apartar({ type: "notify" }), { type: "notify", messages: [] });
});

// The bot doesn't keep the secrets from before it started: an edit of one of those messages is never opened.
test("ediciones: la que nadie abre se olvida al minuto", () => {
  const { apartar, abrir } = crearEdiciones();
  apartar(notify(cifrada("7", "VIEJO")), 1000);
  apartar(notify(cifrada("8", "RECIENTE")), 61_000);
  apartar(notify(), 61_001);
  assert.equal(abrir(cambio("VIEJO", "x")), null);
  assert.equal(abrir(cambio("RECIENTE", "x")).messages[0].key.id, "EDITA-8");
});

test("comoQuedo: un mensaje que vino ya editado queda con lo que dice ahora, y la nota de una edición sigue siéndolo", () => {
  const foto = { imageMessage: { caption: "vendo placard a $ 900" } };
  assert.equal(comoQuedo({ editedMessage: { message: foto } }), foto);
  const nota = { editedMessage: { message: { protocolMessage: { type: 14, key: { id: "AVISO" } } } } };
  assert.equal(comoQuedo(nota), nota);
  for (const otro of [{ conversation: "hola" }, { editedMessage: {} }, null, undefined]) assert.equal(comoQuedo(otro), otro);
});
