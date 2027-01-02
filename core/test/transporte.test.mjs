import { test } from "node:test";
import assert from "node:assert/strict";
import { proto, WAMessageStubType } from "@whiskeysockets/baileys";
import { crearDespachador, crearRegistro } from "../index.js";
import { crearWhatsApp } from "../whatsapp/index.js";
import { serialize } from "../whatsapp/wa-socket.js";
import { clienteDelCore, G } from "./helpers.mjs";

// WhatsApp's messages through the dispatcher (transporte.js): who may run what, by what WhatsApp says of the group.
serialize();
const [DUENIA, ADMIN, CUALQUIERA] = ["300000000000001@lid", "300000000000002@lid", "300000000000003@lid"];
const NUMERO = "59899000001@s.whatsapp.net";

function bot({ participants = [{ id: ADMIN, admin: "admin" }, { id: CUALQUIERA }, { id: "200000000000001@lid", admin: null }] } = {}) {
  const whatsapp = crearWhatsApp({ owners: ["59899000001"] });
  const registro = crearRegistro();
  const corridos = [];
  for (const [nombre, bandera] of [["todos", null], ["dueno", "onlyOwner"], ["admin", "onlyAdmin"], ["grupo", "onlyGroup"], ["fijar", "botAdmin"]]) {
    registro.plugins[nombre] = { cmd: [nombre], ...(bandera && { [bandera]: true }), run: async (m, c) => void corridos.push([nombre, m.sender, c.isOwner, c.isAdmin, c.isRAdmin]) };
  }
  const textos = { onlyOwner: "solo el dueño", onlyAdmin: "solo los admins", onlyGroup: "solo en grupos", botAdmin: "haceme admin" };
  const respuestas = [];
  const estado = { participants, pedidos: 0 };
  const client = clienteDelCore({
    grupos: whatsapp.grupos,
    socket: {
      sendMessage: async (jid, { text }) => (respuestas.push(text), { key: { id: "R" } }),
      groupMetadata: async (id) => (estado.pedidos++, { id, subject: "Familia", participants: estado.participants }),
      groupFetchAllParticipating: async () => ({}),
    },
  });
  whatsapp.conexion.client = client;
  const atender = crearDespachador({ registro, transporte: whatsapp.transporte, quienEs: whatsapp.quienEs, textos });
  const dice = (text, { de = CUALQUIERA, chat = G, numero, fromMe = false, mas = {} } = {}) =>
    atender(client, Object.assign(proto.WebMessageInfo.create({ key: { remoteJid: chat, fromMe, id: `M${Math.random()}`, participant: de, participantAlt: numero }, messageTimestamp: Math.floor(Date.now() / 1000), message: { conversation: text } }), { _upsertType: "notify", _llegada: Date.now(), ...mas }));
  return { whatsapp, registro, client, corridos, respuestas, estado, dice };
}

test("transporte: cada uno puede lo suyo: cualquiera, un admin de WhatsApp y el dueño del bot", async () => {
  const b = bot();
  await b.dice(".todos");
  await b.dice(".admin");
  await b.dice(".admin", { de: ADMIN });
  await b.dice(".dueno", { de: ADMIN });
  await b.dice(".dueno", { de: DUENIA, numero: NUMERO });
  await b.dice(".admin", { de: DUENIA, numero: NUMERO });
  assert.deepEqual(b.corridos, [["todos", CUALQUIERA, false, false, false], ["admin", ADMIN, false, true, false], ["dueno", DUENIA, true, true, false], ["admin", DUENIA, true, true, false]]);
  assert.deepEqual(b.respuestas, ["solo los admins", "solo el dueño"]);
  assert.deepEqual(b.whatsapp.libreta.getUser(DUENIA), { lid: DUENIA, jid: NUMERO }, "y quedó anotado quién es quién");
});

// The group's creator, and whoever holds the bot's own phone.
test("transporte: quien creó el grupo es admin, y quien escribe desde el número del bot, el dueño", async () => {
  const BOT = "200000000000001@lid";
  const b = bot({ participants: [{ id: ADMIN, admin: "superadmin" }, { id: BOT, admin: null }] });
  await b.dice(".admin", { de: ADMIN });
  await b.dice(".dueno", { de: BOT, fromMe: true });
  assert.deepEqual(b.corridos, [["admin", ADMIN, false, true, true], ["dueno", BOT, true, true, false]]);
});

// What's known of the group may be from before the bot was made an admin.
test("transporte: si el bot no es admin según lo que sabe, le pregunta a WhatsApp antes de decir que no", async () => {
  const b = bot();
  await b.dice(".todos");
  b.estado.participants = [{ id: CUALQUIERA }, { id: "200000000000001@lid", admin: "admin" }];
  await b.dice(".fijar");
  assert.deepEqual([b.corridos.map(([nombre]) => nombre), b.respuestas], [["todos", "fijar"], []]);
  const noEs = bot();
  await noEs.dice(".fijar");
  assert.deepEqual([noEs.corridos, noEs.respuestas], [[], ["haceme admin"]]);
});

test("transporte: no corre un comando viejo ni de mientras no estaba, y un privado no es un grupo", async () => {
  const b = bot();
  await b.dice(".todos", { mas: { _llegada: Date.now() + 61_000 } });
  await b.dice(".todos", { mas: { _upsertType: "append" } });
  assert.deepEqual(b.corridos, []);
  await b.dice(".grupo", { chat: "300000000000003@lid", de: undefined });
  assert.deepEqual([b.corridos, b.respuestas], [[], ["solo en grupos"]]);
});

test("transporte: un sticker con sonido es un sticker, y de cada chat se guarda lo último que llegó", async () => {
  const b = bot();
  const vistos = [];
  const registro = crearRegistro();
  registro.plugins.hook = { before: async (m) => void vistos.push([m.mtype, m.msg.mimetype]) };
  const atender = crearDespachador({ registro, transporte: b.whatsapp.transporte, quienEs: b.whatsapp.quienEs });
  const sticker = { mimetype: "image/webp", isAnimated: true };
  await atender(b.client, Object.assign(proto.WebMessageInfo.create({ key: { remoteJid: G, id: "S1", participant: CUALQUIERA }, messageTimestamp: Math.floor(Date.now() / 1000), message: { audioStickerMessage: { message: { stickerMessage: sticker } } } }), { _llegada: Date.now() }));
  assert.deepEqual(vistos, [["stickerMessage", "image/webp"]]);
  for (let i = 0; i < 20 && !b.client.chats[G]?.messages?.S1; i++) await new Promise(setImmediate);
  assert.deepEqual(Object.keys(b.client.chats[G].messages.S1.message), ["stickerMessage"]);
});

// Meta AI writes as …@bot. A notice of the group's goes on without anyone: who asks to join is inside it.
test("transporte: a quien no es nadie no se lo atiende, pero un aviso del grupo sigue", async () => {
  const b = bot();
  const vistos = [];
  const registro = crearRegistro();
  registro.plugins.hook = { before: async (m) => void vistos.push(m.messageStubType || m.text) };
  const atender = crearDespachador({ registro, transporte: b.whatsapp.transporte, quienEs: b.whatsapp.quienEs });
  const llega = (o) => atender(b.client, Object.assign(proto.WebMessageInfo.create({ messageTimestamp: Math.floor(Date.now() / 1000), ...o }), { _llegada: Date.now() }));
  await llega({ key: { remoteJid: G, id: "1", participant: "123@bot" }, message: { conversation: "soy una IA" } });
  await llega({ key: { remoteJid: G, id: "2" }, messageStubType: WAMessageStubType.GROUP_CHANGE_SUBJECT, messageStubParameters: ["Otro nombre"] });
  assert.deepEqual(vistos, [WAMessageStubType.GROUP_CHANGE_SUBJECT]);
});

// The client's memory takes that part off each message as it comes in, ahead of every hook.
test("transporte: un plugin sabe de qué álbum es una foto, aunque esa parte ya no esté en el mensaje", async () => {
  const b = bot();
  await b.dice("hola"); // the group's first message waits for what WhatsApp says of it, and keeps that part meanwhile
  const vistos = [];
  b.registro.plugins.mira = { before: async (m) => void vistos.push([m.adjunto.tipo, m.pieza, m.message.messageContextInfo ?? null]) };
  const foto = (mas) => proto.Message.decode(proto.Message.encode(proto.Message.create({ imageMessage: { caption: "la playa" }, ...mas })).finish());
  await b.dice("", { mas: { message: foto({ messageContextInfo: { messageAssociation: { associationType: 1, parentMessageKey: { id: "TAPA" } } } }) } });
  await b.dice("", { mas: { message: foto() } });
  assert.deepEqual(vistos, [["foto", { de: "TAPA", album: true }, null], ["foto", null, null]]);
});
