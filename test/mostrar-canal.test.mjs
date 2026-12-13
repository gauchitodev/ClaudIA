import { test, before, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { prepararBase, clienteFalso } from "./helpers.mjs";
import { conexion } from "../lib/conexion.js";
import { configuracion } from "../lib/configuracion.js";

// .mostrarcanal (plugins/owner-mostrar-canal.js, lib/canal.js): the bot's channel, as "forwarded from the channel", on
// what the bot sends in a group where the owner switched it on: what answers a command, and the files. Never on what
// Claudia says as herself, so that she still reads as one of the group. SawBot put its author's channel on nearly
// every message.

let F, C, E, R, plugin;
const GRUPO = "120363000000000701@g.us";
const OTRO = "120363000000000702@g.us";
const PRIVADO = "59899000701@s.whatsapp.net";
const OWNER = "300000000000799@lid";
const CANAL = { jid: "120363000000000799@newsletter", nombre: "Novedades de Claudia" };
const ENLACE = "https://whatsapp.com/channel/0029VaCLAUDIA";
const DE_CONFIG = { jid: "120363000000000798@newsletter", nombre: "El de config.toml" };
const QUE_LLEVA = "lo que contesto a un comando y los archivos que mando salen como reenviados desde él. Lo que charlo, no";
const ritmoReal = {};
const canalConfigReal = configuracion.canalConfig;

before(async () => {
  ({ F } = await prepararBase("mostrar-canal"));
  C = await import("../lib/canal.js");
  E = await import("../lib/envios.js");
  R = await import("../lib/ritmo.js");
  plugin = (await import("../plugins/owner-mostrar-canal.js")).default;
  ritmoReal.MIN_ENTRE_MENSAJES_MS = R.RITMO.MIN_ENTRE_MENSAJES_MS;
  R.RITMO.MIN_ENTRE_MENSAJES_MS = 20;
  for (const chat of [GRUPO, OTRO, PRIVADO]) F.initDataDB({ chat, sender: "300000000000701@lid", senderJid: "", pushName: "Ana" });
});
after(() => {
  R.RITMO.MIN_ENTRE_MENSAJES_MS = ritmoReal.MIN_ENTRE_MENSAJES_MS;
  configuracion.canalConfig = canalConfigReal;
  conexion.canal = null;
});
// Each test starts with no channel, from anywhere, and with it off in every chat.
beforeEach(() => {
  F.db.prepare(`DELETE FROM canal_bot`).run();
  conexion.canal = null;
  configuracion.canalConfig = { enlace: "", nombre: "" };
  for (const chat of [GRUPO, OTRO, PRIVADO]) F.updateChat(chat, { mostrarCanal: 0 });
});

// The channel a sent message says it was forwarded from, by its id, or null.
const marca = (contenido) => contenido?.contextInfo?.forwardedNewsletterMessageInfo?.newsletterJid ?? null;

test("codigoDeCanal: el link de un canal, con o sin https y con lo que venga después; el de un grupo u otra cosa, no", () => {
  for (const [enlace, codigo] of [
    ["https://whatsapp.com/channel/0029VaCLAUDIA", "0029VaCLAUDIA"],
    ["whatsapp.com/channel/0029VaCLAUDIA", "0029VaCLAUDIA"],
    ["https://www.whatsapp.com/channel/0029VaCLAUDIA/123", "0029VaCLAUDIA"],
    ["  HTTPS://WhatsApp.com/channel/0029VaCLAUDIA?utm=x ", "0029VaCLAUDIA"],
    ["https://chat.whatsapp.com/ABCDEF123", null],
    ["https://whatsapp.com/channel/", null],
    ["https://otro.com/channel/0029VaCLAUDIA", null],
    ["https://whatsapp.com.ar/channel/0029VaCLAUDIA", null],
    ["on", null],
    [undefined, null],
  ]) {
    assert.equal(C.codigoDeCanal(enlace), codigo, String(enlace));
  }
  assert.equal(C.enlaceDeCodigo("0029VaCLAUDIA"), ENLACE);
});

test("un grupo nuevo arranca sin el canal del bot", () => {
  F.initDataDB({ chat: "120363000000000703@g.us", sender: "300000000000701@lid", senderJid: "", pushName: "Ana" });
  assert.equal(F.getChat("120363000000000703@g.us").mostrarCanal, 0);
});

test("el canal del bot: el que dio el owner manda sobre el de config.toml, que vale cuando WhatsApp lo encontró", () => {
  assert.equal(C.canalDelBot(), null, "sin ninguno, nada");
  assert.equal(C.enlaceDelCanal(), "");
  configuracion.canalConfig = { enlace: "https://whatsapp.com/channel/DELCONFIG", nombre: "" };
  assert.equal(C.canalDelBot(), null, "el de config.toml, mientras WhatsApp no lo encontró, todavía no");
  assert.equal(C.enlaceDelCanal(), "https://whatsapp.com/channel/DELCONFIG", "pero .redes ya tiene su link");
  conexion.canal = DE_CONFIG;
  assert.deepEqual(C.canalDelBot(), { enlace: "https://whatsapp.com/channel/DELCONFIG", ...DE_CONFIG });
  C.guardarCanal({ enlace: ENLACE, ...CANAL }, 1000);
  assert.deepEqual(C.canalDelBot(), { enlace: ENLACE, ...CANAL }, "el del owner, sobre el de config.toml");
  assert.equal(C.enlaceDelCanal(), ENLACE);
  assert.deepEqual(C.canalGuardado(), { enlace: ENLACE, ...CANAL, desde: 1000 });
  C.guardarCanal({ enlace: "https://whatsapp.com/channel/OTRO", jid: "120363000000000797@newsletter", nombre: "" }, 2000);
  assert.deepEqual(C.canalGuardado(), { enlace: "https://whatsapp.com/channel/OTRO", jid: "120363000000000797@newsletter", nombre: "", desde: 2000 }, "uno solo: el nuevo reemplaza al anterior");
});

test("conCanal: en un grupo prendido, lo que contesta a un comando y los archivos; nunca lo suyo, ni un sticker, un reenvío, una edición, una reacción, un borrado o una encuesta", () => {
  C.guardarCanal({ enlace: ENLACE, ...CANAL });
  F.updateChat(GRUPO, { mostrarCanal: 1 });
  const texto = { text: "Tenés 20 UruCoins", contextInfo: { mentionedJid: ["300000000000701@lid"] } };
  assert.deepEqual(
    C.conCanal(GRUPO, texto, { deComando: true }),
    {
      text: "Tenés 20 UruCoins",
      contextInfo: {
        mentionedJid: ["300000000000701@lid"],
        isForwarded: true,
        forwardingScore: 1,
        forwardedNewsletterMessageInfo: { newsletterJid: CANAL.jid, newsletterName: CANAL.nombre, serverMessageId: "" },
      },
    },
    "una respuesta a un comando, con sus menciones",
  );
  assert.deepEqual(texto, { text: "Tenés 20 UruCoins", contextInfo: { mentionedJid: ["300000000000701@lid"] } }, "sin tocar el contenido que le dieron");
  assert.equal(marca(C.conCanal(GRUPO, { text: "⚡ Trivia relámpago" })), null, "un texto que no contesta a un comando, no");
  for (const archivo of [{ image: { url: "tapa.png" }, caption: "El Eco" }, { video: Buffer.from("v") }, { audio: { url: "a.mp3" }, ptt: true }, { document: Buffer.from("d"), fileName: "a.pdf" }]) {
    assert.equal(marca(C.conCanal(GRUPO, archivo)), CANAL.jid, `un archivo, aunque no conteste a un comando: ${Object.keys(archivo)[0]}`);
  }
  const conTarjeta = C.conCanal(GRUPO, { image: { url: "x.png" }, contextInfo: { externalAdReply: { title: "ClaudIA :)" } } });
  assert.deepEqual([marca(conTarjeta), conTarjeta.contextInfo.externalAdReply.title], [CANAL.jid, "ClaudIA :)"], "con la tarjeta del grupo");
  for (const [nombre, contenido] of [
    ["un sticker", { sticker: Buffer.from("s") }],
    ["un reenvío", { forward: { key: { id: "X" }, message: { conversation: "lo de otro" } } }],
    ["una edición", { edit: { id: "X" }, text: "corregido" }],
    ["una reacción", { react: { text: "🔥", key: { id: "X" } } }],
    ["un borrado", { delete: { id: "X" } }],
    ["una encuesta", { poll: { name: "¿Asado?", values: ["sí", "no"] } }],
  ]) {
    assert.equal(marca(C.conCanal(GRUPO, contenido, { deComando: true })), null, nombre);
  }
  assert.equal(marca(C.conCanal(GRUPO, { text: "jaja sí" }, { deComando: true, propio: true })), null, "lo que dice como ella (sinRecordar), nunca");
  assert.equal(marca(C.conCanal(GRUPO, { audio: { url: "voz.mp3" }, ptt: true }, { propio: true })), null, "ni sus notas de voz");
  assert.equal(marca(C.conCanal(OTRO, { text: "hola" }, { deComando: true })), null, "en un grupo donde no lo prendió, no");
  F.updateChat(PRIVADO, { mostrarCanal: 1 });
  assert.equal(F.getChat(PRIVADO).mostrarCanal, 1);
  assert.equal(marca(C.conCanal(PRIVADO, { text: "hola" }, { deComando: true })), null, "por privado, nunca: va grupo por grupo");
  assert.deepEqual(C.gruposConCanal(), [GRUPO], "y no cuenta entre los grupos donde se ve");
  for (const vacio of [null, undefined, "texto"]) assert.equal(C.conCanal(GRUPO, vacio, { deComando: true }), vacio);
  F.db.prepare(`DELETE FROM canal_bot`).run();
  assert.equal(marca(C.conCanal(GRUPO, { text: "hola" }, { deComando: true })), null, "sin canal, nada");
  conexion.canal = DE_CONFIG;
  assert.equal(marca(C.conCanal(GRUPO, { text: "hola" }, { deComando: true })), DE_CONFIG.jid, "el de config.toml, si el owner no dio otro");
});

// Through lib/envios.js's wrapper, as every send of the bot goes: a client like the one in test/envios.test.mjs.
function clienteEnvuelto() {
  const salidas = [];
  const client = {
    sendMessage: async (jid, contenido, opciones) => {
      salidas.push({ jid, contenido, opciones });
      return { key: { id: `CANAL${salidas.length}` } };
    },
  };
  E.envolverEnvios(client);
  return { client, salidas };
}

test("lib/envios.js: lleva el canal lo que contesta a un comando, también desde un timer suyo, y cualquier archivo; lo que Claudia dice como ella, no", async () => {
  C.guardarCanal({ enlace: ENLACE, ...CANAL });
  F.updateChat(GRUPO, { mostrarCanal: 1 });
  const { client, salidas } = clienteEnvuelto();
  await E.comoRespuestaAComando(() => client.sendMessage(GRUPO, { text: "Tenés 20 UruCoins" }));
  await client.sendMessage(GRUPO, { text: "⚡ Trivia relámpago" });
  await client.sendMessage(GRUPO, { image: { url: "tapa.png" }, caption: "El Eco" });
  await E.sinRecordar(() => client.sendMessage(GRUPO, { text: "jaja sí" }));
  await E.sinRecordar(() => E.comoRespuestaAComando(() => client.sendMessage(GRUPO, { audio: { url: "voz.mp3" }, ptt: true })));
  await E.comoRespuestaAComando(() => client.sendMessage(OTRO, { text: "en el otro" }));
  // A game's timer, left by the command that started it, still answers it.
  let llego;
  const luego = new Promise((r) => (llego = r));
  await E.comoRespuestaAComando(async () => {
    setTimeout(() => client.sendMessage(GRUPO, { text: "⏰ Se acabó el tiempo" }).then(llego), 5);
  });
  await luego;
  assert.deepEqual(
    salidas.map((s) => [s.jid === GRUPO ? "grupo" : "otro", s.contenido.text ?? s.contenido.caption ?? "audio", marca(s.contenido)]),
    [
      ["grupo", "Tenés 20 UruCoins", CANAL.jid],
      ["grupo", "⚡ Trivia relámpago", null],
      ["grupo", "El Eco", CANAL.jid],
      ["grupo", "jaja sí", null],
      ["grupo", "audio", null],
      ["otro", "en el otro", null],
      ["grupo", "⏰ Se acabó el tiempo", CANAL.jid],
    ],
  );
});

// .mostrarcanal as the dispatcher runs it for the owner: what it answered, by text.
const pedidos = [];
function clienteDelOwner() {
  const client = clienteFalso();
  client.chats = { [GRUPO]: { subject: "Ventas del barrio" }, [OTRO]: { subject: "Los de siempre" } };
  client.newsletterMetadata = async (tipo, codigo) => {
    pedidos.push([tipo, codigo]);
    if (codigo === "0029VaCLAUDIA") return { id: CANAL.jid, name: CANAL.nombre };
    if (codigo === "0029VaSINNOMBRE") return { id: "120363000000000796@newsletter", thread_metadata: {} };
    throw new Error("not-found");
  };
  return client;
}
async function mostrarcanal(client, chat, texto = "") {
  const args = texto.split(/\s+/).filter(Boolean);
  await plugin.run({ chat, sender: OWNER, isGroup: chat.endsWith("@g.us") }, { client, args, text: args.join(" "), chat: F.getChat(chat) || {}, usedPrefix: "." });
  return globalThis.enviados.at(-1).msg.text;
}

test(".mostrarcanal: solo del owner; sin canal, pide el link y no prende nada", async () => {
  assert.deepEqual([plugin.cmd, plugin.onlyOwner, plugin.onlyGroup], [["mostrarcanal"], true, undefined]);
  const client = clienteDelOwner();
  assert.equal(await mostrarcanal(client, GRUPO), "📣 Todavía no tengo canal: pasame su link con .mostrarcanal https://whatsapp.com/channel/…, y lo prendo acá.");
  assert.equal(await mostrarcanal(client, GRUPO, "on"), "❌ Todavía no sé cuál es el canal del bot: pasame su link con .mostrarcanal https://whatsapp.com/channel/…, y lo prendo acá.");
  assert.equal(F.getChat(GRUPO).mostrarCanal, 0);
  assert.equal(await mostrarcanal(client, PRIVADO), "📣 Todavía no tengo canal: pasame su link con .mostrarcanal https://whatsapp.com/channel/…; después se prende en cada grupo con .mostrarcanal on.");
  const uso = "Usá .mostrarcanal on o .mostrarcanal off en un grupo, o .mostrarcanal <link del canal> para elegirlo. Sin nada, te digo cómo está.";
  assert.equal(await mostrarcanal(client, GRUPO, "https://chat.whatsapp.com/ABCDEF123"), uso, "el link de un grupo no es un canal");
  assert.equal(await mostrarcanal(client, GRUPO, "prendelo"), uso);
  pedidos.length = 0;
  assert.equal(await mostrarcanal(client, GRUPO, "https://whatsapp.com/channel/0029VaNOESTA"), "❌ WhatsApp no me dio ese canal. Fijate que el link sea el de un canal (https://whatsapp.com/channel/…) y probá de nuevo.");
  assert.deepEqual(pedidos, [["invite", "0029VaNOESTA"]]);
  assert.deepEqual([C.canalGuardado(), F.getChat(GRUPO).mostrarCanal], [null, 0], "si WhatsApp no lo da, nada cambia");
});

test(".mostrarcanal <link> en un grupo: elige el canal y lo prende ahí; on, off y cómo está", async () => {
  const client = clienteDelOwner();
  pedidos.length = 0;
  assert.equal(await mostrarcanal(client, GRUPO, "https://www.whatsapp.com/channel/0029VaCLAUDIA/45"), `📣 Listo: el canal del bot es *Novedades de Claudia*. En este grupo, ${QUE_LLEVA}. En otro grupo se prende con .mostrarcanal on.`);
  assert.deepEqual(pedidos, [["invite", "0029VaCLAUDIA"]]);
  assert.deepEqual(C.canalGuardado(), { enlace: ENLACE, ...CANAL, desde: C.canalGuardado().desde }, "el link, limpio");
  assert.deepEqual([F.getChat(GRUPO).mostrarCanal, F.getChat(OTRO).mostrarCanal], [1, 0]);
  assert.equal(await mostrarcanal(client, GRUPO), `📣 En este grupo muestro el canal *Novedades de Claudia* (${ENLACE}): ${QUE_LLEVA}. .mostrarcanal off lo saca.`);
  assert.equal(await mostrarcanal(client, GRUPO, "on"), "📣 Ya estaba así: en este grupo muestro el canal *Novedades de Claudia*.");
  assert.equal(await mostrarcanal(client, GRUPO, "off"), "📣 Listo: en este grupo ya no muestro el canal.");
  assert.equal(F.getChat(GRUPO).mostrarCanal, 0);
  assert.equal(await mostrarcanal(client, GRUPO, "off"), "📣 Ya estaba así: en este grupo no muestro el canal.");
  assert.equal(await mostrarcanal(client, GRUPO), `📣 En este grupo no muestro el canal *Novedades de Claudia* (${ENLACE}). .mostrarcanal on lo prende.`);
  assert.equal(await mostrarcanal(client, OTRO, "Sí!"), `📣 Listo: en este grupo muestro el canal *Novedades de Claudia*: ${QUE_LLEVA}. .mostrarcanal off lo saca.`);
  assert.equal(F.getChat(OTRO).mostrarCanal, 1);
  // The link counts wherever it comes: ".mostrarcanal on <link>" is what one writes too.
  await mostrarcanal(client, GRUPO, "off");
  F.db.prepare(`DELETE FROM canal_bot`).run();
  assert.equal(await mostrarcanal(client, GRUPO, `on ${ENLACE}`), `📣 Listo: el canal del bot es *Novedades de Claudia*. En este grupo, ${QUE_LLEVA}. En otro grupo se prende con .mostrarcanal on.`);
  assert.deepEqual([C.canalGuardado()?.jid, F.getChat(GRUPO).mostrarCanal], [CANAL.jid, 1]);
});

test(".mostrarcanal por privado: dice el canal y en qué grupos se ve; on y off van en cada grupo", async () => {
  const client = clienteDelOwner();
  assert.equal(await mostrarcanal(client, PRIVADO, "https://whatsapp.com/channel/0029VaCLAUDIA"), "📣 Listo: el canal del bot es *Novedades de Claudia*. Se prende en cada grupo con .mostrarcanal on.");
  assert.equal(F.getChat(PRIVADO).mostrarCanal, 0, "por privado no prende nada");
  assert.equal(await mostrarcanal(client, PRIVADO), `📣 El canal del bot es *Novedades de Claudia* (${ENLACE}). No lo muestro en ningún grupo: se prende en cada uno con .mostrarcanal on.`);
  assert.equal(await mostrarcanal(client, PRIVADO, "on"), "📣 Se prende grupo por grupo: mandá .mostrarcanal on en el grupo.");
  assert.equal(await mostrarcanal(client, PRIVADO, "off"), "📣 Se prende grupo por grupo: mandá .mostrarcanal off en el grupo.");
  await mostrarcanal(client, OTRO, "on");
  assert.equal(await mostrarcanal(client, PRIVADO), `📣 El canal del bot es *Novedades de Claudia* (${ENLACE}). Lo muestro en *Los de siempre*.`);
  await mostrarcanal(client, GRUPO, "on");
  assert.equal(await mostrarcanal(client, PRIVADO), `📣 El canal del bot es *Novedades de Claudia* (${ENLACE}). Lo muestro en *Ventas del barrio*, *Los de siempre*.`);
  assert.equal(await mostrarcanal(client, PRIVADO, "https://whatsapp.com/channel/0029VaSINNOMBRE"), "📣 Listo: el canal del bot es https://whatsapp.com/channel/0029VaSINNOMBRE. Ya lo muestro en 2 grupos, y en otro se prende con .mostrarcanal on.", "sin nombre, por su link");
  assert.equal(await mostrarcanal(client, GRUPO), `📣 En este grupo muestro el canal https://whatsapp.com/channel/0029VaSINNOMBRE: ${QUE_LLEVA}. .mostrarcanal off lo saca.`);
  await mostrarcanal(client, GRUPO, "off");
  assert.equal(await mostrarcanal(client, PRIVADO, "https://whatsapp.com/channel/0029VaCLAUDIA"), "📣 Listo: el canal del bot es *Novedades de Claudia*. Ya lo muestro en un grupo, y en otro se prende con .mostrarcanal on.");
});

test("el canal de config.toml sirve sin que el owner dé uno, y .mostrarcanal lo dice", async () => {
  configuracion.canalConfig = { enlace: "https://whatsapp.com/channel/DELCONFIG", nombre: "" };
  conexion.canal = DE_CONFIG;
  const client = clienteDelOwner();
  assert.equal(await mostrarcanal(client, GRUPO, "on"), `📣 Listo: en este grupo muestro el canal *El de config.toml*: ${QUE_LLEVA}. .mostrarcanal off lo saca.`);
  assert.equal(await mostrarcanal(client, GRUPO), `📣 En este grupo muestro el canal *El de config.toml* (https://whatsapp.com/channel/DELCONFIG): ${QUE_LLEVA}. .mostrarcanal off lo saca.`);
});
