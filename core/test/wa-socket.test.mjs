import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { initAuthCreds, proto } from "@whiskeysockets/baileys";
import { crearSocket, desenvolverStickerConSonido, mensajeGuardado, motivoSinArchivo, serialize, smsg } from "../whatsapp/wa-socket.js";
import { BOT, clienteDelCore, G } from "./helpers.mjs";

// The client and the messages as the bot and its plugins use them (wa-socket.js).
serialize();

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const deBaileys = (o) => proto.WebMessageInfo.decode(proto.WebMessageInfo.encode(o).finish());
// A client that writes down what it sends, in a temp folder of its own.
function bot(t, mas = {}) {
  const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), "core-socket-"));
  t.after(() => fs.rmSync(carpeta, { recursive: true, force: true }));
  const enviados = [];
  const client = clienteDelCore({
    carpeta,
    socket: {
      sendMessage: async (jid, contenido, opciones) => {
        enviados.push({ jid, contenido, opciones });
        return { key: { id: `MSG${enviados.length}` } };
      },
    },
    ...mas,
  });
  return { client, enviados, carpeta };
}

test("crearSocket: lo que manda el bot pasa por sus envíos, y un nombre mal escrito no arranca", (t) => {
  const envueltos = [];
  const { client } = bot(t, { envolverEnvios: (cual) => envueltos.push(cual) });
  assert.equal(envueltos.length, 1);
  assert.equal(envueltos[0], client);
  assert.throws(() => crearSocket({ envolverEnvios: () => {}, grupos: {}, carpeta: "x", pieDeArchivos: () => {} }), /crearSocket no conoce «pieDeArchivos» en sus opciones/);
});

// Who the bot is, without the device either id comes with; and never written back to the credentials, which are
// Baileys's own.
test("crearSocket: client.user es quien dicen las credenciales ahora, sin el dispositivo, y no se las cambia", () => {
  const creds = initAuthCreds();
  const client = clienteDelCore({ socket: { authState: { creds } } });
  assert.equal(client.user, undefined, "todavía sin vincular");
  creds.me = { id: BOT.id, lid: "200000000000001:5@lid", name: "Bot" };
  assert.deepEqual([client.user.jid, client.user.lid, client.user.name], ["59800000001@s.whatsapp.net", "200000000000001@lid", "Bot"]);
  assert.deepEqual(creds.me, { id: BOT.id, lid: "200000000000001:5@lid", name: "Bot" });
});

test("sendFile: manda cada archivo como lo que es, por su carpeta, con las menciones del pie y las que le pasan", async (t) => {
  const { client, enviados, carpeta } = bot(t);
  await client.sendFile(G, PNG, "foto.png", "mirá @59899000001", undefined, false, { mentions: ["300@lid"] });
  const [{ jid, contenido }] = enviados;
  assert.equal(jid, G);
  assert.deepEqual([contenido.caption, contenido.fileName, contenido.mimetype], ["mirá @59899000001", "foto.png", "image/png"]);
  assert.equal(path.dirname(contenido.image.url), carpeta, "por la carpeta que le dio el bot");
  assert.deepEqual(fs.readFileSync(contenido.image.url), PNG);
  assert.ok(contenido.contextInfo.mentionedJid.includes("300@lid"));
  await client.sendFile(G, PNG, "foto.png", "", undefined, false, { asDocument: true });
  assert.ok(enviados[1].contenido.document, "como documento, si se lo piden");
});

test("sendFile: el pie de cada archivo lo termina el bot, que sabe a dónde va y qué es", async (t) => {
  const vistos = [];
  const { client, enviados } = bot(t, { pieDeArchivo: ({ jid, tipo, caption }) => (vistos.push([jid, tipo]), `${caption} · el link`) });
  await client.sendFile(G, PNG, "foto.png", "una foto");
  assert.deepEqual([vistos, enviados[0].contenido.caption], [[[G, "image"]], "una foto · el link"]);
});

test("sendFile: si por la ruta no sale, manda el contenido", async (t) => {
  const intentos = [];
  const { client } = bot(t, {
    socket: {
      sendMessage: async (jid, contenido) => {
        intentos.push(Buffer.isBuffer(contenido.image) ? "contenido" : "ruta");
        if (intentos.length === 1) throw new Error("sin permiso para leerlo");
        return { key: { id: "X" } };
      },
    },
  });
  t.mock.method(console, "error", () => {});
  assert.equal((await client.sendFile(G, PNG, "foto.png")).key.id, "X");
  assert.deepEqual(intentos, ["ruta", "contenido"]);
});

// A link that didn't answer with the file went out as a ".bin" with the error page inside, and a failed sticker as an
// empty ".bin".
test("sendFile: un 404, un archivo vacío o el error de un sticker no salen como .bin", async (t) => {
  assert.equal(motivoSinArchivo({ res: { ok: false, status: 404 }, data: Buffer.from("<html>404</html>") }), "no se pudo bajar el archivo (HTTP 404)");
  assert.equal(motivoSinArchivo({ data: Buffer.alloc(0) }), "no hay archivo para mandar");
  assert.equal(motivoSinArchivo({ res: { ok: true, status: 200 }, data: Buffer.from([0xff, 0xd8, 0xff]) }), null);

  const servidor = http.createServer((pedido, respuesta) => {
    respuesta.statusCode = pedido.url === "/foto.png" ? 200 : 404;
    respuesta.end(pedido.url === "/foto.png" ? PNG : "<html>404</html>");
  });
  await new Promise((listo) => servidor.listen(0, "127.0.0.1", listo));
  t.after(() => servidor.close());
  const url = `http://127.0.0.1:${servidor.address().port}`;
  const { client, enviados, carpeta } = bot(t);
  await client.sendFile(G, `${url}/foto.png`, "foto.png");
  assert.equal(enviados[0].contenido.mimetype, "image/png");
  const delSticker = new Error("FFmpeg no está instalado");
  await assert.rejects(client.sendFile(G, delSticker, "s.webp"), delSticker);
  await assert.rejects(client.sendFile(G, `${url}/otra.png`, "otra.png"), /no se pudo bajar el archivo \(HTTP 404\)/);
  await assert.rejects(client.sendFile(G, Buffer.alloc(0), "nada"), /no hay archivo para mandar/);
  assert.equal(enviados.length, 1);
  // Taken out without holding up whoever is told of the error.
  for (let i = 0; i < 100 && fs.readdirSync(carpeta).length > 1; i++) await new Promise((sigue) => setTimeout(sigue, 10));
  assert.equal(fs.readdirSync(carpeta).length, 1, "lo que no salió no queda en la carpeta");
});

test("m: quién escribió, dónde y qué, y contesta citándolo", async (t) => {
  const { client, enviados } = bot(t);
  const m = smsg(client, deBaileys({ key: { remoteJid: G, fromMe: false, id: "M1", participant: "300@lid", participantAlt: "59899000001@s.whatsapp.net" }, message: { conversation: "hola" }, pushName: "Ana" }));
  assert.deepEqual([m.chat, m.sender, m.isGroup, m.fromMe, m.text, m.mtype], [G, "300@lid", true, false, "hola", "conversation"]);
  await client.sendText(m.chat, "¡Hola, @300!", m, { mentions: ["300@lid"] });
  assert.deepEqual([enviados[0].jid, enviados[0].contenido.text, enviados[0].opciones.quoted], [G, "¡Hola, @300!", m]);
});

// Baileys hands them over wrapped, and to every hook it was no sticker.
test("un sticker con sonido llega como un sticker, con su sonido adentro", () => {
  const message = { audioStickerMessage: { message: { stickerMessage: { url: "x", audioMessage: { seconds: 2 } } } } };
  desenvolverStickerConSonido(message);
  assert.deepEqual(message, { stickerMessage: { url: "x", audioMessage: { seconds: 2 } } });
  const comun = { conversation: "hola" };
  desenvolverStickerConSonido(comun);
  desenvolverStickerConSonido(undefined);
  assert.deepEqual(comun, { conversation: "hola" });
});

// A forged deletion in one group could bring out a message from another.
test("mensajeGuardado: con un chat, solo los de ese chat", () => {
  const chats = { "a@g.us": { messages: { M1: { key: { id: "M1" }, de: "a" } } }, "b@g.us": { messages: { M2: { key: { id: "M2" }, de: "b" } } } };
  assert.equal(mensajeGuardado(chats, "M1", "a@g.us").de, "a");
  assert.equal(mensajeGuardado(chats, "M1", "b@g.us"), undefined);
  assert.equal(mensajeGuardado(chats, "M2").de, "b");
  assert.equal(mensajeGuardado(undefined, "M1"), undefined);
});
