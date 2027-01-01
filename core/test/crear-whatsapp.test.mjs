import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { crearLibreta, crearWhatsApp } from "../whatsapp/index.js";
import { REENVIOS } from "../whatsapp/reenvios.js";
import { RITMO } from "../whatsapp/ritmo.js";
import { cerrarSesion } from "../whatsapp/sesion.js";
import { _dep as VERSION } from "../whatsapp/version-wa.js";
import { _dep as SOCKET } from "../whatsapp/wa-socket.js";
import { BOT, G } from "./helpers.mjs";

// The whole of WhatsApp's half from one call (whatsapp/index.js): that each thing the bot hands over gets to the piece it's
// for. How each piece goes is in its own test, and all of them together, in bot-entero.test.mjs.
RITMO.MIN_ENTRE_MENSAJES_MS = 1;

// One that connects, in a folder of its own, by a socket that never does. opciones: crearWhatsApp's.
async function conectado(t, opciones = {}, al) {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), "core-crear-"));
  const [carpeta, carpetaTmp] = [path.join(raiz, "sesion"), path.join(raiz, "tmp")];
  t.mock.method(console, "log", () => {});
  t.mock.method(VERSION, "deWhatsApp", async () => ({ version: [2, 3000, 1], isLatest: true }));
  const salidas = [];
  let pedido;
  const codigos = [];
  t.mock.method(SOCKET, "crearSocket", (deBaileys) => {
    pedido = deBaileys;
    return { user: { ...BOT }, ev: new EventEmitter(), authState: { creds: deBaileys.auth.creds }, requestPairingCode: async (n) => (codigos.push(n), "ABCD1234"), sendMessage: async (jid, contenido) => (salidas.push([jid, contenido]), { key: { id: `MSG${salidas.length}` } }) };
  });
  const whatsapp = crearWhatsApp({ carpeta, carpetaTmp, ...opciones });
  const client = await whatsapp.conectar(al);
  t.after(() => {
    cerrarSesion(carpeta);
    fs.rmSync(raiz, { recursive: true, force: true });
  });
  return { whatsapp, client, salidas, codigos, pedido, carpetaTmp };
}

test("crearWhatsApp: lo que el bot hace con cada cosa que manda le llega a sus envíos", async (t) => {
  const { client, salidas } = await conectado(t, {
    callado: (jid) => (jid === "apagado@g.us" ? "apagado" : null),
    envolver: ({ contenido }, mandar) => mandar({ ...contenido, text: `✦ ${contenido.text}` }),
  });
  await client.sendMessage("apagado@g.us", { text: "no" });
  await client.sendMessage(G, { text: "hola" });
  assert.deepEqual(salidas, [[G, { text: "✦ hola" }]]);
});

test("crearWhatsApp: el pie de los archivos, que van por su carpeta, y la copia de cada grupo", async (t) => {
  const copias = [];
  const { whatsapp, client, salidas, carpetaTmp } = await conectado(t, { pieDeArchivo: ({ caption }) => `${caption} · el link`, alGuardarGrupo: (chat, { subject }) => copias.push([chat, subject]) });
  await client.sendFile(G, Buffer.from("%PDF-1.4 algo"), "nota.pdf", "una nota");
  assert.equal(salidas[0][1].caption, "una nota · el link");
  assert.equal(fs.readdirSync(carpetaTmp).length, 1);
  whatsapp.grupos.guardar(client, G, { id: G, subject: "Familia", participants: [] });
  assert.deepEqual(copias, [[G, "Familia"]]);
});

test("crearWhatsApp: lo que no pudo mandar de nuevo, sabiendo si había salido", async (t) => {
  const faltaron = [];
  const { client, pedido } = await conectado(t, { alFaltarReenvio: ({ causa }) => void faltaron.push(causa) });
  const { key } = await client.sendMessage(G, { text: "hola" });
  const pide = (id) => pedido.getMessage({ remoteJid: G, fromMe: true, id, participant: "300@lid" });
  assert.deepEqual([pide(key.id), pide("DE_ANTES")], [undefined, undefined]);
  assert.deepEqual(faltaron, ["reciente", "antes_de_arrancar"]);
  assert.equal(pedido.recentMessageCache.ttlMs, REENVIOS.EN_BAILEYS_MS);
});

test("crearWhatsApp: el número para vincular, lo de Baileys, y quién atiende lo que llega", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const llegaron = [];
  const { client, codigos, pedido } = await conectado(t, { numero: "59800000001", baileys: { markOnlineOnConnect: false } }, { mensaje: (_, m) => void llegaron.push(m.key.id) });
  t.mock.timers.tick(3000);
  assert.deepEqual([codigos, pedido.markOnlineOnConnect], [["59800000001"], false]);
  client.ev.emit("messages.upsert", { type: "notify", messages: [{ key: { id: "M1", remoteJid: G }, message: { conversation: "hola" } }] });
  await new Promise(setImmediate);
  assert.deepEqual(llegaron, ["M1"]);
});

// A bot with a database writes people down itself: the core only asks.
test("crearWhatsApp: con una libreta propia le pregunta a ella, y sin una se acuerda de quien escribe", () => {
  const ANA = { sender: "300000000000001@lid", senderJid: "59899000001@s.whatsapp.net" };
  const llega = (whatsapp) => {
    const { conexion, transporte } = whatsapp;
    conexion.client = { user: BOT, chats: {}, decodeJid: (id) => id };
    return transporte.normalizar(conexion.client, { key: { remoteJid: G, fromMe: false, id: "M1", participant: ANA.sender, participantAlt: ANA.senderJid }, message: { conversation: "hola" } });
  };
  const propia = { ...crearLibreta(), jidDeLid: (lid) => (lid === ANA.sender ? "59899000009@s.whatsapp.net" : null), esOwner: (id) => id === ANA.sender, getUser: (id) => (id === ANA.sender ? { lid: id, jid: "59899000009@s.whatsapp.net" } : null) };
  const conBase = crearWhatsApp({ libreta: propia });
  llega(conBase);
  assert.equal(conBase.libreta, propia);
  assert.equal(conBase.identidad.identidadesDe([ANA.sender], []).jid, "59899000009@s.whatsapp.net");
  assert.equal(conBase.owners.esOwnerDe([ANA.sender]), true);
  const enMemoria = crearWhatsApp({ owners: ["59899000001"] });
  assert.equal(enMemoria.libreta.jidDeLid(ANA.sender), null);
  llega(enMemoria);
  assert.equal(enMemoria.libreta.jidDeLid(ANA.sender), ANA.senderJid);
  assert.equal(enMemoria.owners.esOwnerDe([ANA.sender]), true);
});

test("crearWhatsApp: no arranca con dos respuestas a quiénes son los dueños, con un nombre mal escrito ni con media libreta", () => {
  assert.throws(() => crearWhatsApp({ owners: ["598"], libreta: crearLibreta() }), /recibe «owners» o «libreta», no las dos/);
  assert.throws(() => crearWhatsApp({ owner: ["598"] }), /crearWhatsApp no conoce «owner» en sus opciones/);
  assert.throws(() => crearWhatsApp({ libreta: { getUser: () => null } }), /A la libreta le falta «lidDeNumero»/);
});
