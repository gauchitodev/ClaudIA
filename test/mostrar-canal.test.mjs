import { test, before, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { prepararBase, clienteFalso } from "./helpers.mjs";
import { conexion } from "../lib/conexion.js";
import { configuracion } from "../lib/configuracion.js";

// .mostrarcanal (plugins/owner-mostrar-canal.js, lib/canal.js): the bot's channel, as a card that opens it, on
// what the bot sends in a group where the owner switched it on: what answers a command, and the files. Never on what
// Claudia says as herself, so that she still reads as one of the group. SawBot put its author's channel on nearly
// every message. The channel: .setcanal <link> chooses it and .rmcanal takes it away (plugins/owner-set-canal.js,
// plugins/owner-rm-canal.js), and without one chosen it's config.toml's [canal].

let F, C, E, R, plugin, Set, Rm;
const GRUPO = "120363000000000701@g.us";
const OTRO = "120363000000000702@g.us";
const PRIVADO = "59899000701@s.whatsapp.net";
const OWNER = "300000000000799@lid";
const CANAL = { jid: "120363000000000799@newsletter", nombre: "Novedades de Claudia" };
const ENLACE = "https://whatsapp.com/channel/0029VaCLAUDIA";
const DE_CONFIG = { jid: "120363000000000798@newsletter", nombre: "El de config.toml" };
const CONFIG_ENLACE = "https://whatsapp.com/channel/0029VaDELCONFIG";
const QUE_LLEVA = "lo que contesto a un comando y los archivos que mando llevan una tarjeta que lo abre. Lo que charlo, no";
const ritmoReal = {};
const canalConfigReal = configuracion.canalConfig;

before(async () => {
  ({ F } = await prepararBase("mostrar-canal"));
  C = await import("../lib/canal.js");
  E = await import("../lib/envios.js");
  R = await import("../lib/ritmo.js");
  plugin = (await import("../plugins/owner-mostrar-canal.js")).default;
  Set = (await import("../plugins/owner-set-canal.js")).default;
  Rm = (await import("../plugins/owner-rm-canal.js")).default;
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

// The channel a sent message's card opens, by its link, or null.
const marca = (contenido) => contenido?.contextInfo?.externalAdReply?.sourceUrl ?? null;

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

test("el canal del bot: el que eligió el owner manda sobre el de config.toml, que vale cuando WhatsApp lo encontró", () => {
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
        externalAdReply: { title: CANAL.nombre, body: "Canal de WhatsApp", sourceUrl: ENLACE, mediaType: 1, renderLargerThumbnail: false, showAdAttribution: false },
      },
    },
    "una respuesta a un comando, con sus menciones y la tarjeta del canal; sin la marca de reenviado, que WhatsApp muestra como «Forwarded»",
  );
  assert.deepEqual(
    C.tarjetaDeCanal({ enlace: ENLACE, jid: CANAL.jid, nombre: "" }),
    { title: "Canal de WhatsApp", body: "", sourceUrl: ENLACE, mediaType: 1, renderLargerThumbnail: false, showAdAttribution: false },
    "sin nombre, la tarjeta dice qué es",
  );
  assert.deepEqual(texto, { text: "Tenés 20 UruCoins", contextInfo: { mentionedJid: ["300000000000701@lid"] } }, "sin tocar el contenido que le dieron");
  assert.equal(marca(C.conCanal(GRUPO, { text: "⚡ Trivia relámpago" })), null, "un texto que no contesta a un comando, no");
  for (const archivo of [{ image: { url: "tapa.png" }, caption: "El Eco" }, { video: Buffer.from("v") }, { audio: { url: "a.mp3" }, ptt: true }, { document: Buffer.from("d"), fileName: "a.pdf" }]) {
    assert.equal(marca(C.conCanal(GRUPO, archivo)), ENLACE, `un archivo, aunque no conteste a un comando: ${Object.keys(archivo)[0]}`);
  }
  const conLaDelGrupo = { image: { url: "x.png" }, contextInfo: { externalAdReply: { title: "ClaudIA :)", sourceUrl: "https://chat.whatsapp.com/GRUPO" } } };
  assert.deepEqual(C.conCanal(GRUPO, conLaDelGrupo).contextInfo.externalAdReply, { title: CANAL.nombre, body: "Canal de WhatsApp", sourceUrl: ENLACE, mediaType: 1, renderLargerThumbnail: false, showAdAttribution: false }, "la del canal va en lugar de la del grupo: un mensaje lleva una");
  assert.equal(C.conCanal(OTRO, conLaDelGrupo), conLaDelGrupo, "donde no lo prendió, la del grupo queda");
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
  assert.equal(marca(C.conCanal(GRUPO, { text: "hola" }, { deComando: true })), null, "sin el link del canal, ninguna tarjeta: no tendría qué abrir");
  configuracion.canalConfig = { enlace: CONFIG_ENLACE, nombre: "" };
  assert.equal(marca(C.conCanal(GRUPO, { text: "hola" }, { deComando: true })), CONFIG_ENLACE, "el de config.toml, si el owner no dio otro");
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
      ["grupo", "Tenés 20 UruCoins", ENLACE],
      ["grupo", "⚡ Trivia relámpago", null],
      ["grupo", "El Eco", ENLACE],
      ["grupo", "jaja sí", null],
      ["grupo", "audio", null],
      ["otro", "en el otro", null],
      ["grupo", "⏰ Se acabó el tiempo", ENLACE],
    ],
  );
});

// The owner's commands as the dispatcher runs them: what they answered, by text.
const pedidos = [];
function clienteDelOwner() {
  const client = clienteFalso();
  client.chats = { [GRUPO]: { subject: "Ventas del barrio" }, [OTRO]: { subject: "Los de siempre" } };
  client.newsletterMetadata = async (tipo, codigo) => {
    pedidos.push([tipo, codigo]);
    if (codigo === "0029VaCLAUDIA") return { id: CANAL.jid, name: CANAL.nombre };
    if (codigo === "0029VaSINNOMBRE") return { id: "120363000000000796@newsletter", thread_metadata: {} };
    if (codigo === "0029VaDELCONFIG") return { id: DE_CONFIG.jid, thread_metadata: { name: { text: "Novedades (el real)" } } };
    throw new Error("not-found");
  };
  return client;
}
async function correr(p, client, chat, texto = "") {
  const args = texto.split(/\s+/).filter(Boolean);
  await p.run({ chat, sender: OWNER, isGroup: chat.endsWith("@g.us") }, { client, args, text: args.join(" "), chat: F.getChat(chat) || {}, usedPrefix: "." });
  return globalThis.enviados.at(-1).msg.text;
}
const mostrarcanal = (client, chat, texto) => correr(plugin, client, chat, texto);
const setcanal = (client, chat, texto) => correr(Set, client, chat, texto);
const rmcanal = (client, chat, texto) => correr(Rm, client, chat, texto);
const ELEGIR = "elegilo con .setcanal <link del canal>";
const SIN_NOMBRE = "https://whatsapp.com/channel/0029VaSINNOMBRE";

test(".mostrarcanal: el interruptor del owner, grupo por grupo y apagado de entrada; prende aunque no haya canal, y un link va con .setcanal", async () => {
  assert.deepEqual([plugin.cmd, plugin.onlyOwner, plugin.onlyGroup], [["mostrarcanal"], true, undefined]);
  const client = clienteDelOwner();
  assert.equal(await mostrarcanal(client, GRUPO), `📣 En este grupo está apagado, pero todavía no hay canal: ${ELEGIR}.`);
  assert.equal(await mostrarcanal(client, GRUPO, "on"), `📣 Listo, prendido en este grupo, pero todavía no hay canal: ${ELEGIR} y empieza a salir.`);
  assert.equal(F.getChat(GRUPO).mostrarCanal, 1);
  assert.equal(await mostrarcanal(client, GRUPO, "on"), `📣 Ya estaba prendido en este grupo, pero todavía no hay canal: ${ELEGIR} y empieza a salir.`);
  assert.equal(await mostrarcanal(client, GRUPO), `📣 En este grupo está prendido, pero todavía no hay canal: ${ELEGIR}.`);
  // A link here only points to .setcanal: nothing is asked of WhatsApp, kept or switched on.
  pedidos.length = 0;
  const alSetcanal = "📣 El canal se elige con .setcanal <link del canal>; .mostrarcanal on u off lo muestra o no en cada grupo.";
  assert.equal(await mostrarcanal(client, OTRO, ENLACE), alSetcanal);
  assert.equal(await mostrarcanal(client, OTRO, `on ${ENLACE}`), alSetcanal);
  assert.deepEqual([pedidos, C.canalGuardado(), F.getChat(OTRO).mostrarCanal], [[], null, 0]);
  const uso = "Usá .mostrarcanal on o .mostrarcanal off en un grupo; sin nada, te digo cómo está. El canal se elige con .setcanal <link del canal>.";
  assert.equal(await mostrarcanal(client, GRUPO, "prendelo"), uso);
  assert.equal(await mostrarcanal(client, GRUPO, "https://chat.whatsapp.com/ABCDEF123"), uso, "el link de un grupo no es un canal");
  assert.equal(await mostrarcanal(client, GRUPO, "off"), "📣 Listo: en este grupo ya no muestro el canal.");
  assert.equal(F.getChat(GRUPO).mostrarCanal, 0);
  assert.equal(await mostrarcanal(client, GRUPO, "off"), "📣 Ya estaba así: en este grupo no muestro el canal.");
  assert.equal(F.getChat(GRUPO).mostrarCanal, 0);
});

test(".mostrarcanal con canal: on, off y cómo está; por privado, el canal y en qué grupos se ve", async () => {
  const client = clienteDelOwner();
  assert.equal(await mostrarcanal(client, PRIVADO), `📣 Todavía no hay canal: ${ELEGIR}. Después se prende en cada grupo con .mostrarcanal on.`);
  await mostrarcanal(client, OTRO, "on");
  assert.equal(await mostrarcanal(client, PRIVADO), `📣 Todavía no hay canal: ${ELEGIR}. Está prendido en *Los de siempre*, y ahí sale apenas haya uno.`);
  await mostrarcanal(client, OTRO, "off");
  C.guardarCanal({ enlace: ENLACE, ...CANAL });
  assert.equal(await mostrarcanal(client, GRUPO), `📣 En este grupo no muestro el canal *Novedades de Claudia* (${ENLACE}). .mostrarcanal on lo prende.`);
  assert.equal(await mostrarcanal(client, GRUPO, "on"), `📣 Listo: en este grupo muestro el canal *Novedades de Claudia*: ${QUE_LLEVA}. .mostrarcanal off lo saca.`);
  assert.equal(F.getChat(GRUPO).mostrarCanal, 1);
  assert.equal(await mostrarcanal(client, GRUPO, "on"), "📣 Ya estaba así: en este grupo muestro el canal *Novedades de Claudia*.");
  assert.equal(await mostrarcanal(client, GRUPO), `📣 En este grupo muestro el canal *Novedades de Claudia* (${ENLACE}): ${QUE_LLEVA}. .mostrarcanal off lo saca.`);
  assert.equal(await mostrarcanal(client, PRIVADO), `📣 El canal del bot es *Novedades de Claudia* (${ENLACE}). Lo muestro en *Ventas del barrio*.`);
  assert.equal(await mostrarcanal(client, OTRO, "Sí!"), `📣 Listo: en este grupo muestro el canal *Novedades de Claudia*: ${QUE_LLEVA}. .mostrarcanal off lo saca.`);
  assert.equal(await mostrarcanal(client, PRIVADO), `📣 El canal del bot es *Novedades de Claudia* (${ENLACE}). Lo muestro en *Ventas del barrio*, *Los de siempre*.`);
  assert.equal(await mostrarcanal(client, PRIVADO, "on"), "📣 Se prende grupo por grupo: mandá .mostrarcanal on en el grupo.");
  assert.equal(await mostrarcanal(client, PRIVADO, "off"), "📣 Se prende grupo por grupo: mandá .mostrarcanal off en el grupo.");
  assert.equal(F.getChat(PRIVADO).mostrarCanal, 0, "por privado no prende nada");
  await mostrarcanal(client, GRUPO, "off");
  await mostrarcanal(client, OTRO, "off");
  assert.equal(await mostrarcanal(client, PRIVADO), `📣 El canal del bot es *Novedades de Claudia* (${ENLACE}). No lo muestro en ningún grupo: se prende en cada uno con .mostrarcanal on.`);
  // One WhatsApp gave no name, by its link.
  C.guardarCanal({ enlace: SIN_NOMBRE, jid: "120363000000000796@newsletter", nombre: "" });
  assert.equal(await mostrarcanal(client, GRUPO, "on"), `📣 Listo: en este grupo muestro el canal ${SIN_NOMBRE}: ${QUE_LLEVA}. .mostrarcanal off lo saca.`);
  assert.equal(await mostrarcanal(client, GRUPO), `📣 En este grupo muestro el canal ${SIN_NOMBRE}: ${QUE_LLEVA}. .mostrarcanal off lo saca.`);
});

test(".setcanal <link>: elige el canal del bot, desde un grupo o por privado, sin prenderlo en ningún grupo; sin link, dice cuál es", async (t) => {
  const errores = [];
  t.mock.method(console, "error", (...a) => errores.push(a.join(" ")));
  assert.deepEqual([Set.cmd, Set.onlyOwner, Set.onlyGroup], [["setcanal"], true, undefined]);
  const client = clienteDelOwner();
  assert.equal(await setcanal(client, PRIVADO), "📣 Todavía no hay canal: .setcanal https://whatsapp.com/channel/… lo elige.");
  pedidos.length = 0;
  assert.equal(await setcanal(client, GRUPO, "https://www.whatsapp.com/channel/0029VaCLAUDIA/45"), "📣 Listo: el canal del bot es *Novedades de Claudia*. En este grupo se prende con .mostrarcanal on.");
  assert.deepEqual(pedidos, [["invite", "0029VaCLAUDIA"]]);
  assert.deepEqual(C.canalGuardado(), { enlace: ENLACE, ...CANAL, desde: C.canalGuardado().desde }, "el link, limpio");
  assert.equal(F.getChat(GRUPO).mostrarCanal, 0, "no prende nada");
  assert.equal(await setcanal(client, GRUPO), `📣 El canal del bot es *Novedades de Claudia* (${ENLACE}), elegido con .setcanal. .setcanal <link del canal> lo cambia y .rmcanal lo saca.`);
  F.updateChat(GRUPO, { mostrarCanal: 1 });
  assert.equal(await setcanal(client, GRUPO, `el nuestro: ${ENLACE}`), "📣 Listo: el canal del bot es *Novedades de Claudia*. En este grupo ya lo muestro.");
  assert.equal(await setcanal(client, PRIVADO, ENLACE), "📣 Listo: el canal del bot es *Novedades de Claudia*. Lo muestro en un grupo.");
  F.updateChat(OTRO, { mostrarCanal: 1 });
  assert.equal(await setcanal(client, PRIVADO, SIN_NOMBRE), `📣 Listo: el canal del bot es ${SIN_NOMBRE}. Lo muestro en 2 grupos.`, "sin nombre, por su link");
  assert.equal(C.canalGuardado().jid, "120363000000000796@newsletter", "uno solo: el nuevo reemplaza al anterior");
  assert.equal(F.getChat(PRIVADO).mostrarCanal, 0);
  // What isn't a channel's link, or one WhatsApp doesn't give, changes nothing.
  pedidos.length = 0;
  assert.equal(await setcanal(client, PRIVADO, "https://chat.whatsapp.com/ABCDEF123"), "Pasame el link del canal: .setcanal https://whatsapp.com/channel/…");
  assert.equal(await setcanal(client, PRIVADO, "https://whatsapp.com/channel/0029VaNOESTA"), "❌ WhatsApp no me dio ese canal. Fijate que el link sea el de un canal (https://whatsapp.com/channel/…) y probá de nuevo.");
  assert.deepEqual(pedidos, [["invite", "0029VaNOESTA"]]);
  assert.equal(C.canalGuardado().jid, "120363000000000796@newsletter", "queda el que estaba");
  assert.deepEqual(errores, ["[setcanal] WhatsApp no dio el canal: not-found"]);
  F.updateChat(GRUPO, { mostrarCanal: 0 });
  F.updateChat(OTRO, { mostrarCanal: 0 });
  assert.equal(await setcanal(client, PRIVADO, ENLACE), "📣 Listo: el canal del bot es *Novedades de Claudia*. Todavía no lo muestro en ningún grupo: se prende en cada uno con .mostrarcanal on.");
});

test(".rmcanal (o .delcanal): saca el elegido y vuelve el de config.toml en el momento; sin otro no muestra ninguno, y los grupos quedan prendidos", async (t) => {
  const dichos = [];
  t.mock.method(console, "log", (...a) => dichos.push(a.join(" ")));
  t.mock.method(console, "error", (...a) => dichos.push(a.join(" ")));
  assert.deepEqual([Rm.cmd, Rm.onlyOwner, Rm.onlyGroup], [["rmcanal", "delcanal"], true, undefined]);
  const client = clienteDelOwner();
  assert.equal(await rmcanal(client, PRIVADO), "📣 No hay canal para sacar.");
  configuracion.canalConfig = { enlace: CONFIG_ENLACE, nombre: "" };
  assert.equal(await rmcanal(client, PRIVADO), `📣 No hay un canal elegido con .setcanal. El de config.toml (${CONFIG_ENLACE}) se saca de ahí.`);
  // config.toml's, found on connect, is back at once, and the group stays as it was.
  conexion.canal = DE_CONFIG;
  C.guardarCanal({ enlace: ENLACE, ...CANAL });
  F.updateChat(GRUPO, { mostrarCanal: 1 });
  pedidos.length = 0;
  assert.equal(await rmcanal(client, GRUPO), "📣 Listo: saqué *Novedades de Claudia*. Ahora uso el de config.toml, *El de config.toml*.");
  assert.deepEqual([C.canalGuardado(), pedidos, F.getChat(GRUPO).mostrarCanal], [null, [], 1]);
  assert.equal(marca(C.conCanal(GRUPO, { text: "hola" }, { deComando: true })), CONFIG_ENLACE);
  // If WhatsApp didn't give it on connect, .rmcanal asks again.
  conexion.canal = null;
  C.guardarCanal({ enlace: ENLACE, ...CANAL });
  assert.equal(await rmcanal(client, PRIVADO), "📣 Listo: saqué *Novedades de Claudia*. Ahora uso el de config.toml, *Novedades (el real)*.");
  assert.deepEqual(pedidos, [["invite", "0029VaDELCONFIG"]]);
  // Without another one, none; where it's on, it stays on and shows again with the next one.
  conexion.canal = null;
  configuracion.canalConfig = { enlace: "https://whatsapp.com/channel/0029VaROTO", nombre: "" };
  C.guardarCanal({ enlace: SIN_NOMBRE, jid: "120363000000000796@newsletter", nombre: "" });
  assert.equal(await rmcanal(client, PRIVADO), `📣 Listo: saqué ${SIN_NOMBRE}. No me queda otro canal, así que no muestro ninguno. En un grupo sigue prendido .mostrarcanal: ahí vuelve a salir cuando elijas otro con .setcanal <link del canal>.`);
  assert.equal(dichos.at(-1), "[canal] no se pudo resolver el link del canal de config.toml: not-found");
  assert.equal(marca(C.conCanal(GRUPO, { text: "hola" }, { deComando: true })), null);
  configuracion.canalConfig = { enlace: "", nombre: "" };
  F.updateChat(OTRO, { mostrarCanal: 1 });
  C.guardarCanal({ enlace: ENLACE, ...CANAL });
  assert.equal(await rmcanal(client, OTRO), "📣 Listo: saqué *Novedades de Claudia*. No me queda otro canal, así que no muestro ninguno. En 2 grupos sigue prendido .mostrarcanal: ahí vuelve a salir cuando elijas otro con .setcanal <link del canal>.");
  await setcanal(client, PRIVADO, ENLACE);
  assert.equal(marca(C.conCanal(GRUPO, { text: "hola" }, { deComando: true })), ENLACE);
  F.updateChat(GRUPO, { mostrarCanal: 0 });
  F.updateChat(OTRO, { mostrarCanal: 0 });
  assert.equal(await rmcanal(client, PRIVADO), "📣 Listo: saqué *Novedades de Claudia*. No me queda otro canal, así que no muestro ninguno.");
  assert.equal(C.canalGuardado(), null);
});

test("resolverCanalDeConfig: el canal de config.toml, aunque haya uno elegido; una vez, y con el nombre de config.toml si tiene", async (t) => {
  const dichos = [];
  t.mock.method(console, "log", (...a) => dichos.push(a.join(" ")));
  t.mock.method(console, "error", (...a) => dichos.push(a.join(" ")));
  const client = clienteDelOwner();
  pedidos.length = 0;
  assert.equal(await C.resolverCanalDeConfig(client), null, "sin link en config.toml, nada");
  assert.deepEqual(pedidos, []);
  configuracion.canalConfig = { enlace: "https://whatsapp.com/channel/0029VaROTO", nombre: "" };
  assert.equal(await C.resolverCanalDeConfig(client), null, "si WhatsApp no lo da, nada");
  assert.deepEqual(dichos, ["[canal] no se pudo resolver el link del canal de config.toml: not-found"]);
  C.guardarCanal({ enlace: ENLACE, ...CANAL });
  configuracion.canalConfig = { enlace: CONFIG_ENLACE, nombre: "" };
  assert.deepEqual(await C.resolverCanalDeConfig(client), { jid: DE_CONFIG.jid, nombre: "Novedades (el real)" }, "aunque haya uno elegido");
  assert.equal(dichos.at(-1), `📣 Canal de config.toml: Novedades (el real) (${DE_CONFIG.jid})`);
  assert.deepEqual(C.canalDelBot(), { enlace: ENLACE, ...CANAL }, "y el elegido sigue mandando");
  pedidos.length = 0;
  assert.deepEqual(await C.resolverCanalDeConfig(client), { jid: DE_CONFIG.jid, nombre: "Novedades (el real)" });
  assert.deepEqual(pedidos, [], "una vez que lo dio, no se lo pregunta más");
  conexion.canal = null;
  configuracion.canalConfig = { enlace: CONFIG_ENLACE, nombre: "Como en config.toml" };
  assert.deepEqual(await C.resolverCanalDeConfig(client), { jid: DE_CONFIG.jid, nombre: "Como en config.toml" }, "el nombre de config.toml, sobre el de WhatsApp");
});

test("el canal de config.toml sirve sin que el owner elija uno, y .mostrarcanal y .setcanal lo dicen", async () => {
  configuracion.canalConfig = { enlace: "https://whatsapp.com/channel/DELCONFIG", nombre: "" };
  const client = clienteDelOwner();
  assert.equal(await setcanal(client, PRIVADO), "📣 Todavía no hay canal: WhatsApp no me dio el de config.toml (https://whatsapp.com/channel/DELCONFIG). .setcanal <link del canal> elige uno.");
  conexion.canal = DE_CONFIG;
  assert.equal(await mostrarcanal(client, GRUPO, "on"), `📣 Listo: en este grupo muestro el canal *El de config.toml*: ${QUE_LLEVA}. .mostrarcanal off lo saca.`);
  assert.equal(await mostrarcanal(client, GRUPO), `📣 En este grupo muestro el canal *El de config.toml* (https://whatsapp.com/channel/DELCONFIG): ${QUE_LLEVA}. .mostrarcanal off lo saca.`);
  assert.equal(await setcanal(client, PRIVADO), "📣 El canal del bot es *El de config.toml* (https://whatsapp.com/channel/DELCONFIG), el de config.toml. .setcanal <link del canal> elige otro.");
});
