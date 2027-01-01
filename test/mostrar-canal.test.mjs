import { test, before, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { prepararBase, clienteFalso } from "./helpers.mjs";
import { conexion } from "../lib/conexion.js";
import { configuracion } from "../lib/configuracion.js";

// .mostrarcanal (plugins/grupo-mostrar-canal.js, lib/canal.js): the bot's channel, as its link, at the foot of
// what the bot sends in a group where the owner switched it on: what answers a command, and the files. Never on what
// Claudia says as herself, so that she still reads as one of the group. SawBot put its author's channel on nearly
// every message. The channel: .setcanal <link> chooses it and .rmcanal takes it away (plugins/owner-set-canal.js,
// plugins/owner-rm-canal.js), and without one chosen it's config.toml's [canal]. Where a group's admins chose it
// (.canalreenviado, plugins/grupo-canal-reenviado.js), it goes out as forwarded from the channel instead, as it did
// before the link.

let F, C, E, R, plugin, Set, Rm, Reenviado, Tag;
const GRUPO = "120363000000000701@g.us";
const OTRO = "120363000000000702@g.us";
const PRIVADO = "59899000701@s.whatsapp.net";
const OWNER = "300000000000799@lid";
const CANAL = { jid: "120363000000000799@newsletter", nombre: "Novedades de Claudia" };
const ENLACE = "https://whatsapp.com/channel/0029VaCLAUDIA";
const DE_CONFIG = { jid: "120363000000000798@newsletter", nombre: "El de config.toml" };
const CONFIG_ENLACE = "https://whatsapp.com/channel/0029VaDELCONFIG";
// What .mostrarcanal says carries the channel, as its link (the default) or as forwarded (.canalreenviado on).
const CON_LINK = "lo que contesto a un comando y las fotos, videos y documentos que mando llevan abajo el link que lo abre, a lo sumo cuatro veces por día (a la mañana, al mediodía, a la tarde y a la noche). Lo que charlo, no. .mostrarcanal off lo saca, .mostrarcanal <número> elige cuántas veces por día, .mostrarcanal cada <número> elige cada cuántos comandos, .mostrarcanal siempre lo pone en todo, y .canalreenviado on lo muestra como reenviado";
const REENVIADO = "lo que contesto a un comando y los archivos que mando salen como reenviados desde él, con «Forwarded», a lo sumo cuatro veces por día (a la mañana, al mediodía, a la tarde y a la noche). Lo que charlo, no. .mostrarcanal off lo saca, .mostrarcanal <número> elige cuántas veces por día, .mostrarcanal cada <número> elige cada cuántos comandos, .mostrarcanal siempre lo pone en todo, y .canalreenviado off lo cambia por su link";
const ritmoReal = {};
const canalConfigReal = configuracion.canalConfig;

before(async () => {
  ({ F } = await prepararBase("mostrar-canal"));
  C = await import("../lib/canal.js");
  E = await import("../lib/envios.js");
  R = await import("../lib/ritmo.js");
  plugin = (await import("../plugins/grupo-mostrar-canal.js")).default;
  Reenviado = (await import("../plugins/grupo-canal-reenviado.js")).default;
  Set = (await import("../plugins/owner-set-canal.js")).default;
  Rm = (await import("../plugins/owner-rm-canal.js")).default;
  Tag = (await import("../plugins/grupo-set-canal-tag.js")).default;
  C._dep.ahora = () => new Date(2026, 11, 13, 15).getTime(); // three in the afternoon: the tests run at any hour
  ritmoReal.MIN_ENTRE_MENSAJES_MS = R.RITMO.MIN_ENTRE_MENSAJES_MS;
  R.RITMO.MIN_ENTRE_MENSAJES_MS = 20;
  for (const chat of [GRUPO, OTRO, PRIVADO]) F.initDataDB({ chat, sender: "300000000000701@lid", senderJid: "", pushName: "Ana" });
});
after(() => {
  R.RITMO.MIN_ENTRE_MENSAJES_MS = ritmoReal.MIN_ENTRE_MENSAJES_MS;
  configuracion.canalConfig = canalConfigReal;
  conexion.canal = null;
});
// Each test starts with no channel, from anywhere, and with it off in every chat, as its link when it's on, and with
// the channel's own name on top of what's forwarded, in every group.
beforeEach(() => {
  C.olvidarMostrado();
  C.MOSTRAR_CANAL.siempre = true; // on every message, but in the test of how often
  F.db.prepare(`DELETE FROM canal_bot`).run();
  F.db.prepare(`DELETE FROM canal_etiqueta`).run();
  conexion.canal = null;
  configuracion.canalConfig = { enlace: "", nombre: "" };
  for (const chat of [GRUPO, OTRO, PRIVADO]) F.updateChat(chat, { mostrarCanal: 0, canalVeces: 4, canalCada: 0, canalReenviado: 0, canalEtiqueta: "" });
});

// The channel a sent message goes out as forwarded from, by its id, or null.
const reenviado = (contenido) => contenido?.contextInfo?.forwardedNewsletterMessageInfo?.newsletterJid ?? null;
// The channel's link at the foot of a sent message, or null.
const marca = (contenido) => /\n?📣 (https:\/\/whatsapp\.com\/channel\/\S+)$/.exec(contenido?.text ?? contenido?.caption ?? "")?.[1] ?? null;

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
      text: `Tenés 20 UruCoins\n\n📣 ${ENLACE}`,
      contextInfo: { mentionedJid: ["300000000000701@lid"] },
      linkPreview: { "canonical-url": ENLACE, "matched-text": ENLACE, title: CANAL.nombre, description: "Canal de WhatsApp" },
    },
    "una respuesta a un comando, con sus menciones y el link del canal; ni la marca de reenviado, que WhatsApp muestra como «Forwarded», ni la tarjeta de los anuncios, que no llega",
  );
  assert.deepEqual(
    C.vistaPrevia({ enlace: ENLACE, jid: CANAL.jid, nombre: "" }),
    { "canonical-url": ENLACE, "matched-text": ENLACE, title: "Canal de WhatsApp", description: "" },
    "sin nombre, la vista previa dice qué es",
  );
  assert.deepEqual(texto, { text: "Tenés 20 UruCoins", contextInfo: { mentionedJid: ["300000000000701@lid"] } }, "sin tocar el contenido que le dieron");
  assert.equal(marca(C.conCanal(GRUPO, { text: "⚡ Trivia relámpago" })), null, "un texto que no contesta a un comando, no");
  for (const archivo of [{ image: { url: "tapa.png" }, caption: "El Eco" }, { video: Buffer.from("v") }, { document: Buffer.from("d"), fileName: "a.pdf" }]) {
    assert.equal(marca(C.conCanal(GRUPO, archivo)), ENLACE, `un archivo, aunque no conteste a un comando: ${Object.keys(archivo)[0]}`);
  }
  assert.equal(C.conCanal(GRUPO, { image: { url: "x.png" }, caption: "El Eco" }).caption, `El Eco\n\n📣 ${ENLACE}`);
  const conLink = { text: "Miralo en https://ejemplo.uy/x" };
  assert.equal(C.conCanal(GRUPO, conLink, { deComando: true }), conLink, "un texto que trae su propio link, no: la vista previa es la suya");
  for (const [nombre, contenido] of [
    ["un audio, que no tiene dónde", { audio: { url: "a.mp3" }, ptt: true }],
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

// The channel as its link or as forwarded, and the group's link on a file: one count, four a day unless the group chose.
test("el canal sale a lo sumo cuatro veces por día en cada chat: a la mañana, al mediodía, a la tarde y a la noche, como link o como reenviado, y un reinicio no lo repite", () => {
  C.MOSTRAR_CANAL.siempre = false;
  C.guardarCanal({ enlace: ENLACE, ...CANAL });
  const a = (hora, minutos = 0, dia = 13) => new Date(2026, 11, dia, hora, minutos).getTime();
  for (const modo of [0, 1]) {
    C.olvidarMostrado();
    for (const g of [GRUPO, OTRO]) F.updateChat(g, { mostrarCanal: 1, canalReenviado: modo });
    const sale = (chat, ahora) => {
      const contenido = C.conCanal(chat, { text: "hola" }, { deComando: true, ahora });
      return Boolean(modo ? reenviado(contenido) : marca(contenido));
    };
    const horas = [[6, 59], [7, 0], [8, 0], [11, 59], [12, 0], [12, 1], [15, 59], [16, 0], [19, 59], [20, 0], [23, 59]];
    assert.deepEqual(horas.filter(([h, m]) => sale(GRUPO, a(h, m))), [[7, 0], [12, 0], [16, 0], [20, 0]], `modo ${modo}`);
    assert.deepEqual([sale(GRUPO, a(0, 30, 14)), sale(GRUPO, a(9, 0, 14))], [false, true], "de madrugada no, y al otro día de nuevo");
    assert.equal(sale(OTRO, a(21)), true, "cada grupo con su cuenta");
    // The group's link on a file ([tarjetaGrupo], lib/wa-socket.js's sendFile) asks the same count, chat by chat.
    assert.deepEqual([C.tocaMostrar(OTRO, a(22)), C.tocaMostrar(PRIVADO, a(22)), C.tocaMostrar(PRIVADO, a(23))], [false, true, false]);
  }
  assert.equal(F.db.prepare(`SELECT COUNT(*) AS n FROM periodos_cerrados WHERE tipo = 'canal_mostrado' AND chat = ?`).get(GRUPO).n, 1, "en la base, una fila por chat");
});

// The hangman's board answers a command and is edited with every letter (lib/ahorcado.js). WhatsApp ignores the
// edits of a forwarded message, so with the channel shown that way the board would never change; and its link lasted on
// it until the first letter.
test("el tablero del ahorcado sale sin el canal, como link y como reenviado, y el canal va en lo que siga", async () => {
  C.MOSTRAR_CANAL.siempre = false;
  C.guardarCanal({ enlace: ENLACE, ...CANAL });
  const { default: Ahorcado } = await import("../plugins/fun-ahorcado.js");
  const { PALABRAS, partidaDe } = await import("../lib/ahorcado.js");
  const salidas = [];
  const client = { ...clienteFalso(), sendMessage: async (jid, contenido) => (salidas.push(contenido), { key: { id: `AHORCADO${salidas.length}`, remoteJid: jid } }) };
  client.sendText = (jid, text) => client.sendMessage(jid, { text, contextInfo: { mentionedJid: [] } });
  E.envolverEnvios(client);
  const m = (text) => ({ chat: GRUPO, sender: "300000000000701@lid", text, isGroup: true, react: async () => {} });
  const azarReal = Math.random;
  for (const modo of [0, 1]) {
    C.olvidarMostrado();
    F.updateChat(GRUPO, { mostrarCanal: 1, canalReenviado: modo });
    salidas.length = 0;
    Math.random = () => (PALABRAS.indexOf("sol") + 0.5) / PALABRAS.length;
    try {
      await E.comoRespuestaAComando(() => Ahorcado.run(m(".ahorcado"), { client, chat: {} }));
    } finally {
      Math.random = azarReal;
    }
    // Each letter once the send before it is over: one that comes while it's under way goes in the next edit.
    const juego = partidaDe(GRUPO, "300000000000701@lid");
    await juego.mandando;
    for (const letra of "sol") {
      await Ahorcado.before(m(letra), { client });
      await juego.mandando;
    }
    // The ending waits its turn behind the last edit.
    for (let i = 0; i < 200 && salidas.length < 5; i++) await new Promise((listo) => setTimeout(listo, 5));
    assert.deepEqual(salidas.map((c) => c.edit?.id ?? null), [null, "AHORCADO1", "AHORCADO1", "AHORCADO1", null], "el tablero, sus tres ediciones y el final");
    assert.deepEqual(salidas.map((c) => [marca(c), reenviado(c)]), Array(5).fill([null, null]), `modo ${modo}`);
    await E.comoRespuestaAComando(() => client.sendMessage(GRUPO, { text: "Tenés 20 UruCoins" }));
    assert.deepEqual([marca(salidas.at(-1)), reenviado(salidas.at(-1))], modo ? [null, CANAL.jid] : [ENLACE, null], "el canal no gastó su turno en el tablero");
  }
});

// .mostrarcanal 6: the group chooses how many, its admins and the owner.
test(".mostrarcanal <número>: cuántas veces por día, lo prende, y se reparten desde las 7 hasta la medianoche", async () => {
  C.MOSTRAR_CANAL.siempre = false;
  C.guardarCanal({ enlace: ENLACE, ...CANAL });
  const client = clienteDelOwner();
  const admin = (texto, chat = GRUPO) => correr(plugin, client, chat, texto, { isOwner: false });
  const porDia = () => {
    C.olvidarMostrado();
    let n = 0;
    for (let minuto = 0; minuto < 24 * 60; minuto++) if (C.tocaMostrar(GRUPO, new Date(2026, 11, 13, 0, minuto).getTime())) n++;
    return n;
  };
  assert.equal(porDia(), 4, "cuatro, si no eligieron");
  assert.match(await admin("6"), /^📣 Listo: en este grupo muestro el canal \*Novedades de Claudia\*: .*a lo sumo 6 veces por día, repartidas desde las 7 de la mañana\. Lo que charlo, no\./);
  assert.deepEqual([F.getChat(GRUPO).mostrarCanal, F.getChat(GRUPO).canalVeces, porDia()], [1, 6, 6], "apagado, también lo prende");
  assert.equal(await admin("1"), "📣 Listo: en este grupo muestro el canal a lo sumo una vez por día.", "un 1 es una vez, no «on»");
  assert.equal(porDia(), 1);
  assert.equal(await admin("1"), "📣 Ya estaba así: en este grupo muestro el canal *Novedades de Claudia*, a lo sumo una vez por día.");
  assert.equal(await admin("25"), "Es mucho: lo puedo mostrar hasta 24 veces por día.");
  assert.equal(await admin("24"), "📣 Listo: en este grupo muestro el canal a lo sumo 24 veces por día, repartidas desde las 7 de la mañana.");
  assert.equal(porDia(), 24);
  assert.equal(await admin("0"), "📣 Listo: en este grupo ya no muestro el canal.");
  assert.deepEqual([F.getChat(GRUPO).mostrarCanal, F.getChat(GRUPO).canalVeces], [0, 24], "apagado, se acuerda de la cantidad");
  assert.match(await admin("on"), /24 veces por día/);
  assert.equal(await correr(plugin, client, PRIVADO, "6"), "📣 Se prende grupo por grupo: mandá .mostrarcanal 6 en el grupo.");
});

// .mostrarcanal siempre: on everything, at any hour; the group's link on a file keeps its four a day.
test(".mostrarcanal siempre: en todo y a cualquier hora, como link o como reenviado, hasta que elijan otra cosa", async () => {
  C.MOSTRAR_CANAL.siempre = false;
  C.guardarCanal({ enlace: ENLACE, ...CANAL });
  const client = clienteDelOwner();
  const admin = (texto, chat = GRUPO) => correr(plugin, client, chat, texto, { isOwner: false });
  const a = (hora, minutos = 0) => new Date(2026, 11, 14, hora, minutos).getTime();
  const salen = (leer, contenido = { text: "hola" }) => [a(3), a(9), a(9), a(9, 1), a(23, 59)].filter((ahora) => leer(C.conCanal(GRUPO, contenido, { deComando: true, ahora }))).length;
  assert.equal(await correr(plugin, client, PRIVADO, "siempre"), "📣 Se prende grupo por grupo: mandá .mostrarcanal siempre en el grupo.");
  const alPrender = await admin("Siempre!");
  assert.match(alPrender, /^📣 Listo: en este grupo muestro el canal \*Novedades de Claudia\*: .*, siempre, a cualquier hora\. Lo que charlo, no\./);
  assert.doesNotMatch(alPrender, /mostrarcanal siempre/, "no ofrece lo que ya está");
  assert.deepEqual([F.getChat(GRUPO).mostrarCanal, F.getChat(GRUPO).canalVeces], [1, -1], "apagado, también lo prende");
  assert.equal(salen(marca), 5);
  assert.equal(marca(C.conCanal(GRUPO, { text: "jaja" }, { ahora: a(9) })), null, "lo que charla, no");
  F.updateChat(GRUPO, { canalReenviado: 1 });
  assert.equal(salen(reenviado), 5, "como reenviado, igual");
  assert.equal(salen(reenviado, { audio: { url: "a.mp3" } }), 5, "y en los audios");
  F.updateChat(GRUPO, { canalReenviado: 0 });
  assert.equal(await admin("siempre"), "📣 Ya estaba así: en este grupo muestro el canal *Novedades de Claudia*, siempre, a cualquier hora.");
  assert.equal(await admin("off"), "📣 Listo: en este grupo ya no muestro el canal.");
  assert.deepEqual([a(3), a(9), a(9, 1), a(13)].map((ahora) => C.tocaMostrar(GRUPO, ahora)), [false, true, false, true], "apagado, el link del grupo en los archivos sigue con las cuatro");
  assert.match(await admin("on"), /siempre, a cualquier hora/, "se acuerda");
  assert.match(await admin("4"), /^📣 Listo: en este grupo muestro el canal a lo sumo cuatro veces por día/);
  assert.equal(salen(marca), 2, "y vuelve a las cuatro");
});

// .mostrarcanal cada 3: once every so many commands, in between the four a day and everything.
test(".mostrarcanal cada <número>: cada cuántos comandos, también lo prende; es una sola elección con las veces por día y siempre, y apagado se acuerda", async () => {
  C.MOSTRAR_CANAL.siempre = false;
  C.guardarCanal({ enlace: ENLACE, ...CANAL });
  const client = clienteDelOwner();
  const admin = (texto, chat = GRUPO) => correr(plugin, client, chat, texto, { isOwner: false });
  const elegido = () => (({ mostrarCanal, canalCada, canalVeces }) => [mostrarCanal, canalCada, canalVeces])(F.getChat(GRUPO));
  const COMO_CAMBIA = "Lo que charlo, no. .mostrarcanal off lo saca, .mostrarcanal <número> elige cuántas veces por día, .mostrarcanal cada <número> elige cada cuántos comandos, .mostrarcanal siempre lo pone en todo, y .canalreenviado";
  assert.equal(await admin("cada 3"), `📣 Listo: en este grupo muestro el canal *${CANAL.nombre}*: lo que contesto a un comando lleva abajo el link que lo abre, una vez cada 3 comandos. ${COMO_CAMBIA} on lo muestra como reenviado.`);
  assert.deepEqual(elegido(), [1, 3, 4], "apagado, también lo prende");
  assert.equal(await admin("Cada 10 comandos."), "📣 Listo: en este grupo muestro el canal una vez cada 10 comandos.");
  assert.equal(await admin("cada 10"), `📣 Ya estaba así: en este grupo muestro el canal *${CANAL.nombre}*, una vez cada 10 comandos.`);
  assert.equal(await admin("cada 1000"), "📣 Listo: en este grupo muestro el canal una vez cada 1000 comandos.");
  assert.equal(await admin("cada 1"), "📣 Listo: en este grupo muestro el canal una vez por comando.");
  for (const mal of ["cada", "cada tres", "cada 0", "cada -3", "cada 1001"]) {
    assert.equal(await admin(mal), "Decime cada cuántos comandos, con un número del 1 al 1000: .mostrarcanal cada 3.", mal);
    assert.deepEqual(elegido(), [1, 1, 4], `${mal}: no cambia nada`);
  }
  assert.equal(await correr(plugin, client, PRIVADO, "cada 3"), "📣 Se prende grupo por grupo: mandá .mostrarcanal cada 3 en el grupo.");
  // A number alone is times a day, though it's the one there was before going by commands.
  assert.match(await admin("4"), /^📣 Listo: en este grupo muestro el canal a lo sumo cuatro veces por día/);
  assert.deepEqual(elegido(), [1, 0, 4]);
  await admin("cada 5");
  assert.equal(await admin("siempre"), "📣 Listo: en este grupo muestro el canal siempre, a cualquier hora.");
  assert.deepEqual(elegido(), [1, 0, -1]);
  await admin("cada 5");
  F.updateChat(GRUPO, { canalReenviado: 1 });
  assert.equal(
    await admin(),
    `📣 En este grupo muestro el canal *${CANAL.nombre}* (${ENLACE}): lo que contesto a un comando sale como reenviado desde él, con «Forwarded», una vez cada 5 comandos. ${COMO_CAMBIA} off lo cambia por su link.`,
    "siempre, que era lo de antes, se vuelve a ofrecer",
  );
  assert.equal(await admin("off"), "📣 Listo: en este grupo ya no muestro el canal.");
  assert.match(await admin("on"), /una vez cada 5 comandos/, "se acuerda");
  // How it looks, by commands: only what answers one.
  const como = (texto) => correr(Reenviado, client, GRUPO, texto, { isOwner: false });
  assert.equal(await como(), "📣 En este grupo el canal sale como reenviado desde él, con «Forwarded», en lo que contesto a un comando, una vez cada 5 comandos. .canalreenviado off lo cambia.");
  assert.equal(await como("off"), "📣 Listo: en este grupo el canal sale como su link, abajo de lo que contesto a un comando, una vez cada 5 comandos.");
});

// Each command as the dispatcher runs it (handle-message.js): counted first, and then what it answers.
test("con .mostrarcanal cada 3, el canal va con un comando de cada tres, a cualquier hora y en un solo mensaje; si el que le toca no lo puede llevar, con el siguiente", () => {
  C.MOSTRAR_CANAL.siempre = false;
  C.guardarCanal({ enlace: ENLACE, ...CANAL });
  const ahora = new Date(2026, 11, 14, 3).getTime(); // by the day, none before seven
  const texto = { text: "hola" };
  for (const modo of [0, 1]) {
    for (const g of [GRUPO, OTRO]) F.updateChat(g, { mostrarCanal: 1, canalReenviado: modo, canalCada: 3 });
    C.olvidarMostrado();
    const lleva = (contenido) => Boolean(modo ? reenviado(contenido) : marca(contenido));
    const manda = (chat, contenido, deComando = true) => lleva(C.conCanal(chat, contenido, { deComando, ahora }));
    const comando = (chat, ...respuestas) => {
      C.descontarComando(chat);
      return respuestas.map((r) => manda(chat, r));
    };
    const deA = (n, chat = GRUPO) => Array.from({ length: n }, () => comando(chat, texto)[0]);
    assert.deepEqual(deA(8), [true, false, false, true, false, false, true, false], `modo ${modo}: el primero, y después uno de cada tres`);
    assert.equal(F.getChat(GRUPO).canalFaltan, 2, "en la base: un reinicio no empieza de nuevo");
    assert.deepEqual(deA(2, OTRO), [true, false], "cada grupo con su cuenta");
    assert.equal(manda(GRUPO, { image: { url: "tapa.png" }, caption: "El Eco" }, false), false);
    assert.equal(comando(GRUPO, texto)[0], false);
    assert.deepEqual(comando(GRUPO, texto, { image: { url: "a.png" }, caption: "una foto" }, texto), [true, false, false], "un comando que manda varios mensajes lo lleva en uno");
    assert.deepEqual(deA(2), [false, false]);
    assert.deepEqual(comando(GRUPO, { sticker: Buffer.from("s") }), [false]);
    assert.equal(manda(GRUPO, { image: { url: "tapa.png" }, caption: "El Eco" }, false), false, "un archivo que el bot manda por su cuenta no lo lleva, aunque le toque");
    assert.deepEqual(comando(GRUPO, { image: { url: "a.png" }, caption: "una foto" }), [true], "y el turno del sticker queda para lo que contesta el comando siguiente");
    C.olvidarMostrado(GRUPO);
    assert.deepEqual([GRUPO, OTRO].map((g) => F.getChat(g).canalFaltan), [0, 2], "que un grupo lo vea de nuevo no toca la cuenta de otro");
  }
  // Settings that came from another group, with more left than what it waits for now.
  F.updateChat(GRUPO, { canalReenviado: 0, canalCada: 3, canalFaltan: 80 });
  const quedan = () => {
    C.descontarComando(GRUPO);
    return F.getChat(GRUPO).canalFaltan;
  };
  assert.deepEqual([quedan(), quedan(), quedan(), quedan()], [2, 1, 0, 0]);
  // By the day, the commands don't count; and where the channel is off, the group's link on a file goes by the day.
  F.updateChat(GRUPO, { canalCada: 0, canalFaltan: 2 });
  assert.equal(quedan(), 2);
  F.updateChat(GRUPO, { mostrarCanal: 0, canalCada: 3 });
  C.olvidarMostrado();
  const a = (hora) => new Date(2026, 11, 14, hora).getTime();
  assert.deepEqual([a(3), a(9), a(10), a(13)].map((cuando) => C.tocaMostrar(GRUPO, cuando)), [false, true, false, true]);
});

test("descontarComando no lanza si la base falla: el comando corre igual", (t) => {
  const errores = [];
  t.mock.method(console, "error", (...a) => errores.push(a.join(" ")));
  F.updateChat(GRUPO, { mostrarCanal: 1, canalCada: 3, canalFaltan: 2 });
  F.db.exec(`CREATE TEMP TRIGGER falla_canal BEFORE UPDATE ON chats BEGIN SELECT RAISE(ABORT, 'falla de prueba'); END`);
  try {
    C.descontarComando(GRUPO);
  } finally {
    F.db.exec(`DROP TRIGGER falla_canal`);
  }
  assert.deepEqual([errores, F.getChat(GRUPO).canalFaltan], [["[canal] no se pudo contar un comando: falla de prueba"], 2]);
});

// WhatsApp doesn't deliver a message with the ads' card, and says nothing: nothing the bot sends may carry one.
test("lo que arma Baileys con el link: un texto común con su vista previa, sin tarjeta de anuncio ni marca de reenviado", async () => {
  const { generateWAMessageContent } = await import("@whiskeysockets/baileys");
  C.guardarCanal({ enlace: ENLACE, ...CANAL });
  F.updateChat(GRUPO, { mostrarCanal: 1 });
  const { extendedTextMessage: t } = await generateWAMessageContent(C.conCanal(GRUPO, { text: "Pong", contextInfo: { mentionedJid: [] } }, { deComando: true }), {});
  assert.deepEqual([t.text, t.matchedText, t.title, t.description], [`Pong\n\n📣 ${ENLACE}`, ENLACE, CANAL.nombre, "Canal de WhatsApp"]);
  assert.ok(!t.contextInfo?.externalAdReply && !t.contextInfo?.isForwarded && !t.contextInfo?.forwardedNewsletterMessageInfo);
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
    salidas.map((s) => [s.jid === GRUPO ? "grupo" : "otro", (s.contenido.text ?? s.contenido.caption ?? "audio").split("\n")[0], marca(s.contenido)]),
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
  // Her memory keeps them without the link at their foot: it isn't something she said.
  const CC = await import("../lib/contexto-chat.js");
  const recordado = new Map((CC.contextoChat.get(GRUPO) || []).map((e) => [e.id, e.texto]));
  assert.deepEqual(
    salidas.flatMap((s, i) => (marca(s.contenido) ? [recordado.get(`CANAL${i + 1}`)] : [])),
    ["Tenés 20 UruCoins", "📷 (foto) El Eco", "⏰ Se acabó el tiempo"],
    "en su memoria, sin el link",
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
async function correr(p, client, chat, texto = "", { isOwner = true } = {}) {
  const args = texto.split(/\s+/).filter(Boolean);
  await p.run({ chat, sender: OWNER, isGroup: chat.endsWith("@g.us") }, { client, args, text: args.join(" "), chat: F.getChat(chat) || {}, usedPrefix: ".", isOwner });
  return globalThis.enviados.at(-1).msg.text;
}
const mostrarcanal = (client, chat, texto) => correr(plugin, client, chat, texto);
const setcanal = (client, chat, texto) => correr(Set, client, chat, texto);
const rmcanal = (client, chat, texto) => correr(Rm, client, chat, texto);
const ELEGIR = "elegilo con .setcanal <link del canal>";
const SIN_NOMBRE = "https://whatsapp.com/channel/0029VaSINNOMBRE";

test(".mostrarcanal: el interruptor de los admins y el owner, grupo por grupo y apagado de entrada; prende aunque no haya canal, y un link va con .setcanal", async () => {
  assert.deepEqual([plugin.cmd, plugin.onlyOwner, plugin.onlyAdmin, plugin.onlyGroup], [["mostrarcanal"], undefined, true, undefined]);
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
  const uso = "Usá .mostrarcanal on o .mostrarcanal off en un grupo, o .mostrarcanal <número> para elegir cuántas veces por día, o .mostrarcanal cada <número> para que salga una vez cada tantos comandos, o .mostrarcanal siempre para que salga en todo; sin nada, te digo cómo está. El canal se elige con .setcanal <link del canal>.";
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
  assert.equal(await mostrarcanal(client, GRUPO, "on"), `📣 Listo: en este grupo muestro el canal *Novedades de Claudia*: ${CON_LINK}.`);
  assert.equal(F.getChat(GRUPO).mostrarCanal, 1);
  assert.equal(await mostrarcanal(client, GRUPO, "on"), "📣 Ya estaba así: en este grupo muestro el canal *Novedades de Claudia*, a lo sumo cuatro veces por día (a la mañana, al mediodía, a la tarde y a la noche).");
  assert.equal(await mostrarcanal(client, GRUPO), `📣 En este grupo muestro el canal *Novedades de Claudia* (${ENLACE}): ${CON_LINK}.`);
  assert.equal(await mostrarcanal(client, PRIVADO), `📣 El canal del bot es *Novedades de Claudia* (${ENLACE}). Lo muestro en *Ventas del barrio*.`);
  assert.equal(await mostrarcanal(client, OTRO, "Sí!"), `📣 Listo: en este grupo muestro el canal *Novedades de Claudia*: ${CON_LINK}.`);
  assert.equal(await mostrarcanal(client, PRIVADO), `📣 El canal del bot es *Novedades de Claudia* (${ENLACE}). Lo muestro en *Ventas del barrio*, *Los de siempre*.`);
  assert.equal(await mostrarcanal(client, PRIVADO, "on"), "📣 Se prende grupo por grupo: mandá .mostrarcanal on en el grupo.");
  assert.equal(await mostrarcanal(client, PRIVADO, "off"), "📣 Se prende grupo por grupo: mandá .mostrarcanal off en el grupo.");
  assert.equal(F.getChat(PRIVADO).mostrarCanal, 0, "por privado no prende nada");
  await mostrarcanal(client, GRUPO, "off");
  await mostrarcanal(client, OTRO, "off");
  assert.equal(await mostrarcanal(client, PRIVADO), `📣 El canal del bot es *Novedades de Claudia* (${ENLACE}). No lo muestro en ningún grupo: se prende en cada uno con .mostrarcanal on.`);
  // One WhatsApp gave no name, by its link.
  C.guardarCanal({ enlace: SIN_NOMBRE, jid: "120363000000000796@newsletter", nombre: "" });
  assert.equal(await mostrarcanal(client, GRUPO, "on"), `📣 Listo: en este grupo muestro el canal ${SIN_NOMBRE}: ${CON_LINK}.`);
  assert.equal(await mostrarcanal(client, GRUPO), `📣 En este grupo muestro el canal ${SIN_NOMBRE}: ${CON_LINK}.`);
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
  assert.equal(await mostrarcanal(client, GRUPO, "on"), `📣 Listo: en este grupo muestro el canal *El de config.toml*: ${CON_LINK}.`);
  assert.equal(await mostrarcanal(client, GRUPO), `📣 En este grupo muestro el canal *El de config.toml* (https://whatsapp.com/channel/DELCONFIG): ${CON_LINK}.`);
  assert.equal(await setcanal(client, PRIVADO), "📣 El canal del bot es *El de config.toml* (https://whatsapp.com/channel/DELCONFIG), el de config.toml. .setcanal <link del canal> elige otro.");
});

// .mostrarcanal on sets the group's count back (lib/canal.js, olvidarMostrado): its own answer shows how the link looks,
// though the group saw it a moment ago. Its answers go as the dispatcher sends them: through lib/envios.js, as answers
// to a command.
test(".mostrarcanal on: su propia respuesta ya lleva el link, aunque el grupo lo haya visto recién", async () => {
  C.MOSTRAR_CANAL.siempre = false;
  C.guardarCanal({ enlace: ENLACE, ...CANAL });
  F.updateChat(GRUPO, { mostrarCanal: 1 });
  assert.equal(marca(C.conCanal(GRUPO, { text: "Tenés 20 UruCoins" }, { deComando: true })), ENLACE, "el grupo lo acaba de ver");
  const client = clienteDelOwner();
  client.sendText = (chat, text, quoted) => client.sendMessage(chat, { text }, { quoted });
  E.envolverEnvios(client);
  const responder = (texto) => E.comoRespuestaAComando(() => mostrarcanal(client, GRUPO, texto));
  assert.equal(await responder("off"), "📣 Listo: en este grupo ya no muestro el canal.");
  assert.equal(await responder("on"), `📣 Listo: en este grupo muestro el canal *${CANAL.nombre}*: ${CON_LINK}.\n\n📣 ${ENLACE}`);
  assert.equal(globalThis.enviados.at(-1).msg.linkPreview?.title, CANAL.nombre, "con su vista previa");
  assert.equal(await responder("on"), `📣 Ya estaba así: en este grupo muestro el canal *${CANAL.nombre}*, a lo sumo cuatro veces por día (a la mañana, al mediodía, a la tarde y a la noche).`, "ya prendido, la cuenta sigue: el link acaba de salir");
  assert.equal(await responder("cada 3"), `📣 Listo: en este grupo muestro el canal una vez cada 3 comandos.\n\n📣 ${ENLACE}`, "y al pasar a ir por comandos");
  assert.equal(await responder("cada 3"), `📣 Ya estaba así: en este grupo muestro el canal *${CANAL.nombre}*, una vez cada 3 comandos.`);
  assert.equal(await responder("cada 30"), `📣 Listo: en este grupo muestro el canal una vez cada 30 comandos.\n\n📣 ${ENLACE}`, "aunque le faltaran comandos");
});

// An admin who isn't the owner switches it as the owner does, and is told the channel is the owner's to choose.
test(".mostrarcanal, de un admin que no es el owner: lo prende y lo apaga, y el canal se lo deja al owner", async () => {
  const client = clienteDelOwner();
  const admin = (texto) => correr(plugin, client, GRUPO, texto, { isOwner: false });
  const ELIGE_EL_OWNER = "lo elige el owner del bot con .setcanal <link del canal>";
  assert.equal(await admin(), `📣 En este grupo está apagado, pero todavía no hay canal: ${ELIGE_EL_OWNER}.`);
  assert.equal(await admin("on"), `📣 Listo, prendido en este grupo, pero todavía no hay canal: ${ELIGE_EL_OWNER} y empieza a salir.`);
  assert.equal(F.getChat(GRUPO).mostrarCanal, 1);
  assert.equal(await admin(ENLACE), "📣 El canal lo elige el owner del bot con .setcanal <link del canal>; .mostrarcanal on u off lo muestra o no en cada grupo.");
  assert.equal(await admin("prendelo"), "Usá .mostrarcanal on o .mostrarcanal off en un grupo, o .mostrarcanal <número> para elegir cuántas veces por día, o .mostrarcanal cada <número> para que salga una vez cada tantos comandos, o .mostrarcanal siempre para que salga en todo; sin nada, te digo cómo está. El canal lo elige el owner del bot con .setcanal <link del canal>.");
  C.guardarCanal({ enlace: ENLACE, ...CANAL });
  assert.equal(await admin(), `📣 En este grupo muestro el canal *Novedades de Claudia* (${ENLACE}): ${CON_LINK}.`);
  F.updateChat(GRUPO, { canalReenviado: 1 });
  assert.equal(await admin(), `📣 En este grupo muestro el canal *Novedades de Claudia* (${ENLACE}): ${REENVIADO}.`, "y cómo se ve, según .canalreenviado");
  assert.equal(await admin("off"), "📣 Listo: en este grupo ya no muestro el canal.");
  assert.equal(F.getChat(GRUPO).mostrarCanal, 0);
});

// .canalreenviado on: as it went before the link, with WhatsApp's «Forwarded» label and the channel on top.
test("conCanal, con .canalreenviado on: como reenviado desde el canal en las respuestas y los archivos, audios incluidos", () => {
  C.guardarCanal({ enlace: ENLACE, ...CANAL });
  F.updateChat(GRUPO, { mostrarCanal: 1, canalReenviado: 1 });
  const REENVIO = { isForwarded: true, forwardingScore: 1, forwardedNewsletterMessageInfo: { newsletterJid: CANAL.jid, newsletterName: CANAL.nombre, serverMessageId: "" } };
  const texto = { text: "Tenés 20 UruCoins", contextInfo: { mentionedJid: ["300000000000701@lid"] } };
  assert.deepEqual(C.conCanal(GRUPO, texto, { deComando: true }), { text: "Tenés 20 UruCoins", contextInfo: { mentionedJid: ["300000000000701@lid"], ...REENVIO } }, "con sus menciones, sin link ni vista previa");
  assert.equal(reenviado(C.conCanal(GRUPO, { text: "Miralo en https://ejemplo.uy/x" }, { deComando: true })), CANAL.jid, "aunque traiga un link suyo");
  for (const archivo of [{ image: { url: "tapa.png" }, caption: "El Eco" }, { video: Buffer.from("v") }, { audio: { url: "a.mp3" }, ptt: true }, { document: Buffer.from("d"), fileName: "a.pdf" }]) {
    const sale = C.conCanal(GRUPO, archivo);
    assert.deepEqual([reenviado(sale), sale.contextInfo.isForwarded, sale.caption], [CANAL.jid, true, archivo.caption], `${Object.keys(archivo)[0]}: como reenviado, sin link al pie`);
  }
  for (const [nombre, contenido, opciones] of [
    ["un texto que no contesta a un comando", { text: "⚡ Trivia relámpago" }, {}],
    ["lo que dice como ella", { text: "jaja sí" }, { deComando: true, propio: true }],
    ["un sticker", { sticker: Buffer.from("s") }, { deComando: true }],
    ["una edición", { edit: { id: "X" }, text: "corregido" }, { deComando: true }],
    ["una encuesta", { poll: { name: "¿Asado?", values: ["sí", "no"] } }, { deComando: true }],
  ]) {
    assert.equal(reenviado(C.conCanal(GRUPO, contenido, opciones)), null, nombre);
  }
  F.updateChat(GRUPO, { mostrarCanal: 0 });
  assert.equal(reenviado(C.conCanal(GRUPO, { text: "hola" }, { deComando: true })), null, "con .mostrarcanal off, tampoco");
  F.updateChat(GRUPO, { mostrarCanal: 1, canalReenviado: 0 });
  const conLink = C.conCanal(GRUPO, { text: "hola" }, { deComando: true });
  assert.deepEqual([marca(conLink), reenviado(conLink)], [ENLACE, null]);
});

test("lo que arma Baileys como reenviado: un texto común con la marca del canal, sin link ni vista previa", async () => {
  const { generateWAMessageContent } = await import("@whiskeysockets/baileys");
  C.guardarCanal({ enlace: ENLACE, ...CANAL });
  F.updateChat(GRUPO, { mostrarCanal: 1, canalReenviado: 1 });
  const { extendedTextMessage: t } = await generateWAMessageContent(C.conCanal(GRUPO, { text: "Pong", contextInfo: { mentionedJid: [] } }, { deComando: true }), {});
  const { isForwarded, forwardingScore, forwardedNewsletterMessageInfo: canal, externalAdReply } = t.contextInfo;
  assert.deepEqual([t.text, t.matchedText ?? null, isForwarded, forwardingScore, canal.newsletterJid, canal.newsletterName, externalAdReply ?? null], ["Pong", null, true, 1, CANAL.jid, CANAL.nombre, null]);
});

// The admins' switch for how the channel looks. Its answers go as the dispatcher sends them, through lib/envios.js:
// switched on, the answer already goes as forwarded; back off, it already brings the link.
test(".canalreenviado: de los admins, grupo por grupo y apagado de entrada; cómo se ve el canal, y su respuesta ya lo muestra", async () => {
  assert.deepEqual([Reenviado.cmd, Reenviado.onlyOwner, Reenviado.onlyAdmin, Reenviado.onlyGroup], [["canalreenviado"], undefined, true, true]);
  const client = clienteDelOwner();
  client.sendText = (chat, text, quoted) => client.sendMessage(chat, { text }, { quoted });
  E.envolverEnvios(client);
  const reenviar = (texto, opciones) => E.comoRespuestaAComando(() => correr(Reenviado, client, GRUPO, texto, opciones));
  const COMO_LINK = "sale como su link, abajo de lo que contesto a un comando y de las fotos, videos y documentos, a lo sumo cuatro veces por día (a la mañana, al mediodía, a la tarde y a la noche)";
  const COMO_REENVIADO = "sale como reenviado desde él, con «Forwarded», en lo que contesto a un comando y en los archivos, a lo sumo cuatro veces por día (a la mañana, al mediodía, a la tarde y a la noche)";
  const APAGADO = " Por ahora no lo muestro en este grupo: .mostrarcanal on lo prende.";
  assert.equal(await reenviar(), `📣 En este grupo el canal ${COMO_LINK}. .canalreenviado on lo cambia.${APAGADO}`);
  assert.equal(await reenviar("on"), `📣 Listo: en este grupo el canal ${COMO_REENVIADO}.${APAGADO}`, "se guarda aunque el grupo no lo muestre");
  assert.equal(F.getChat(GRUPO).canalReenviado, 1);
  F.updateChat(GRUPO, { mostrarCanal: 1 });
  assert.equal(await reenviar(), `📣 En este grupo el canal ${COMO_REENVIADO}. .canalreenviado off lo cambia. Todavía no hay canal: elegilo con .setcanal <link del canal>.`);
  assert.equal(await reenviar("", { isOwner: false }), `📣 En este grupo el canal ${COMO_REENVIADO}. .canalreenviado off lo cambia. Todavía no hay canal: lo elige el owner del bot con .setcanal <link del canal>.`);
  C.guardarCanal({ enlace: ENLACE, ...CANAL });
  assert.equal(await reenviar("on"), `📣 Ya estaba así: en este grupo el canal ${COMO_REENVIADO}.`);
  assert.equal(reenviado(globalThis.enviados.at(-1).msg), CANAL.jid, "su respuesta ya sale como reenviada");
  // The group saw the link a moment ago: back off, the answer brings it all the same.
  C.MOSTRAR_CANAL.siempre = false;
  assert.equal(C.tocaMostrar(GRUPO), true);
  assert.equal(await reenviar("off"), `📣 Listo: en este grupo el canal ${COMO_LINK}.\n\n📣 ${ENLACE}`);
  assert.deepEqual([F.getChat(GRUPO).canalReenviado, reenviado(globalThis.enviados.at(-1).msg)], [0, null]);
  assert.equal(
    await reenviar("dale"),
    "Usá .canalreenviado on para que el canal salga como reenviado, con «Forwarded», o .canalreenviado off para su link abajo; sin nada, te digo cómo está.",
  );
});

// SawBot showed «HOLAAAAAA» on top of what it forwarded from its channel: WhatsApp shows the name the message brings.
// .setcanaltag puts another there, in place of the channel's; tapping it still opens the channel. By private, the
// owner's, for every group that didn't choose one.
test(".setcanaltag por privado: lo que sale arriba de lo reenviado, del owner, tal como lo escribió; solo, vuelve al nombre del canal", async () => {
  assert.deepEqual([Tag.cmd, Tag.onlyOwner, Tag.onlyAdmin, Tag.onlyGroup], [["setcanaltag"], undefined, true, undefined]);
  const client = clienteDelOwner();
  const tag = (texto) => correr(Tag, client, PRIVADO, texto);
  const SE_VE = "Se ve donde el canal sale reenviado (.canalreenviado on); .setcanaltag solo vuelve al nombre del canal.";
  const SIN_CANAL = " Todavía no hay canal: elegilo con .setcanal <link del canal>.";
  assert.equal(await tag(), `📣 Ya estaba así: arriba de lo reenviado desde el canal sale el nombre del canal. .setcanaltag <texto> pone otro.${SIN_CANAL}`);
  assert.equal(await tag("HOLAAAAAA"), `📣 Listo: arriba de lo reenviado desde el canal sale «HOLAAAAAA». ${SE_VE}${SIN_CANAL}`, "se guarda aunque todavía no haya canal");
  assert.equal(C.etiquetaDelCanal(), "HOLAAAAAA", "en mayúsculas, como lo escribió");
  C.guardarCanal({ enlace: ENLACE, ...CANAL });
  F.updateChat(GRUPO, { mostrarCanal: 1, canalReenviado: 1 });
  const arriba = () => C.conCanal(GRUPO, { text: "Pong" }, { deComando: true }).contextInfo.forwardedNewsletterMessageInfo;
  assert.deepEqual(arriba(), { newsletterJid: CANAL.jid, newsletterName: "HOLAAAAAA", serverMessageId: "" }, "cambia el nombre, no el canal que abre");
  assert.equal(await tag("HOLAAAAAA"), "📣 Ya estaba así: arriba de lo reenviado desde el canal sale «HOLAAAAAA».");
  assert.equal(await tag("Las novedades ✨"), `📣 Listo: arriba de lo reenviado desde el canal sale «Las novedades ✨» en vez de *${CANAL.nombre}*. ${SE_VE}`);
  assert.equal(C.limpiarEtiqueta("  Las\n\n novedades   ✨ "), "Las novedades ✨", "en una línea, como se ve");
  // Up to 100 characters, an emoji counting as one, though JavaScript's length counts 😀 as two.
  assert.equal(await tag("A".repeat(101)), "Es muy largo: el nombre de arriba de lo reenviado puede tener hasta 100 caracteres.");
  assert.equal(C.etiquetaDelCanal(), "Las novedades ✨", "y no cambia");
  const CIEN = "😀".repeat(100);
  assert.equal(CIEN.length, 200);
  assert.match(await tag(CIEN), /^📣 Listo: /);
  assert.equal(arriba().newsletterName, CIEN);
  // The link at the foot, the other way, keeps the channel's name in its preview.
  F.updateChat(GRUPO, { canalReenviado: 0 });
  assert.equal(C.conCanal(GRUPO, { text: "Pong" }, { deComando: true }).linkPreview.title, CANAL.nombre);
  // The bot's, not the channel's: config.toml's, after .rmcanal, carries it too.
  F.updateChat(GRUPO, { canalReenviado: 1 });
  await correr(Rm, client, PRIVADO);
  conexion.canal = { ...DE_CONFIG };
  assert.deepEqual(arriba(), { newsletterJid: DE_CONFIG.jid, newsletterName: CIEN, serverMessageId: "" });
  assert.equal(await tag(), `📣 Listo: saqué «${CIEN}». Arriba de lo reenviado desde el canal vuelve a salir el nombre del canal, *${DE_CONFIG.nombre}*.`);
  assert.deepEqual([C.etiquetaDelCanal(), arriba().newsletterName], ["", DE_CONFIG.nombre]);
});

test(".setcanal dice lo que sale arriba de lo reenviado, si el owner puso algo, y que sigue con el canal nuevo", async () => {
  const client = clienteDelOwner();
  C.guardarEtiqueta("HOLAAAAAA");
  const ARRIBA = " Arriba de lo reenviado desde él sale «HOLAAAAAA» (.setcanaltag).";
  conexion.canal = { ...DE_CONFIG };
  configuracion.canalConfig = { enlace: "https://whatsapp.com/channel/0029VaDELCONFIG", nombre: "" };
  assert.equal(await setcanal(client, PRIVADO), `📣 El canal del bot es *${DE_CONFIG.nombre}* (https://whatsapp.com/channel/0029VaDELCONFIG), el de config.toml. .setcanal <link del canal> elige otro.${ARRIBA}`);
  assert.equal(
    await setcanal(client, PRIVADO, ENLACE),
    `📣 Listo: el canal del bot es *${CANAL.nombre}*. Todavía no lo muestro en ningún grupo: se prende en cada uno con .mostrarcanal on. Arriba de lo reenviado desde él sigue saliendo «HOLAAAAAA»: .setcanaltag solo vuelve a su nombre.`,
  );
  assert.equal(
    await setcanal(client, GRUPO, ENLACE),
    `📣 Listo: el canal del bot es *${CANAL.nombre}*. En este grupo se prende con .mostrarcanal on. Arriba de lo reenviado desde él sigue saliendo «HOLAAAAAA»: .setcanaltag solo vuelve a su nombre.`,
  );
  assert.equal(await setcanal(client, PRIVADO), `📣 El canal del bot es *${CANAL.nombre}* (${ENLACE}), elegido con .setcanal. .setcanal <link del canal> lo cambia y .rmcanal lo saca.${ARRIBA}`);
  assert.equal(C.etiquetaDelCanal(), "HOLAAAAAA");
});

// In a group, its admins and the owner choose the group's own, over the bot's; the other groups don't change. Its
// answer goes as the dispatcher sends it: where the channel already goes as forwarded, it shows the new one.
test(".setcanaltag en un grupo: el de ese grupo, de sus admins y del owner, por encima del de todos; solo, vuelve al de todos o al nombre del canal", async () => {
  const client = clienteDelOwner();
  client.sendText = (chat, text, quoted) => client.sendMessage(chat, { text }, { quoted });
  E.envolverEnvios(client);
  const tag = (texto, { chat = GRUPO, isOwner = false } = {}) => E.comoRespuestaAComando(() => correr(Tag, client, chat, texto, { isOwner }));
  const arriba = (chat) => C.conCanal(chat, { text: "Pong" }, { deComando: true }).contextInfo.forwardedNewsletterMessageInfo.newsletterName;
  const ACA = "en este grupo, arriba de lo reenviado desde el canal";
  assert.equal(
    await tag("HOLAAAAAA"),
    `📣 Listo: ${ACA} sale «HOLAAAAAA». Se ve cuando acá el canal sale reenviado: .mostrarcanal on y .canalreenviado on. Todavía no hay canal: lo elige el owner del bot con .setcanal <link del canal>.`,
  );
  assert.deepEqual([F.getChat(GRUPO).canalEtiqueta, C.etiquetaDelCanal()], ["HOLAAAAAA", ""], "el del grupo, no el de todos");
  C.guardarCanal({ enlace: ENLACE, ...CANAL });
  F.updateChat(GRUPO, { mostrarCanal: 1 });
  assert.equal(await tag("HOLA"), `📣 Listo: ${ACA} sale «HOLA». Se ve cuando acá el canal sale reenviado: .canalreenviado on.\n\n📣 ${ENLACE}`, "como link, la respuesta lleva el link");
  for (const chat of [GRUPO, OTRO]) F.updateChat(chat, { mostrarCanal: 1, canalReenviado: 1 });
  assert.deepEqual([arriba(GRUPO), arriba(OTRO)], ["HOLA", CANAL.nombre], "el otro grupo, con el nombre del canal");
  C.guardarEtiqueta("Las novedades");
  assert.deepEqual([arriba(GRUPO), arriba(OTRO)], ["HOLA", "Las novedades"], "el del grupo, por encima del de todos");
  // Already shown as forwarded here: its own answer carries the new one.
  assert.equal(await tag("Chau", { isOwner: true }), `📣 Listo: ${ACA} sale «Chau».`);
  assert.equal(globalThis.enviados.at(-1).msg.contextInfo.forwardedNewsletterMessageInfo.newsletterName, "Chau");
  assert.equal(await tag("Chau"), `📣 Ya estaba así: ${ACA} sale «Chau».`);
  assert.equal(await tag("A".repeat(101)), "Es muy largo: el nombre de arriba de lo reenviado puede tener hasta 100 caracteres.");
  assert.equal(F.getChat(GRUPO).canalEtiqueta, "Chau");
  // By private, the owner is told how many groups chose their own.
  assert.equal(await correr(Tag, client, PRIVADO, "Las novedades"), "📣 Ya estaba así: arriba de lo reenviado desde el canal sale «Las novedades». En un grupo sale el que eligieron ahí.");
  F.updateChat(OTRO, { canalEtiqueta: "Otro" });
  assert.match(await correr(Tag, client, PRIVADO, "Nuevas"), / En 2 grupos sale el que eligieron ahí\.$/);
  assert.deepEqual([arriba(GRUPO), arriba(OTRO), C.etiquetaDelCanal()], ["Chau", "Otro", "Nuevas"]);
  // Alone, back to the bot's, and then to the channel's name.
  assert.equal(await tag(), `📣 Listo: saqué «Chau». En este grupo, arriba de lo reenviado desde el canal vuelve a salir «Nuevas», el de todos los grupos.`);
  assert.deepEqual([F.getChat(GRUPO).canalEtiqueta, arriba(GRUPO)], ["", "Nuevas"]);
  C.borrarEtiqueta();
  assert.equal(await tag(), `📣 Ya estaba así: ${ACA} sale el nombre del canal, *${CANAL.nombre}*. .setcanaltag <texto> pone otro.`);
  assert.deepEqual([arriba(GRUPO), arriba(OTRO)], [CANAL.nombre, "Otro"]);
});
