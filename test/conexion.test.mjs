import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { prepararBase, clienteFalso, G, nodosQue, fijarSaldo } from "./helpers.mjs";
import { conexion, idsDelBot, lidDelBot, nombreDelBot } from "../lib/conexion.js";
import { configuracion } from "../lib/configuracion.js";

// The WhatsApp connection is in lib/conexion.js, and not on globalThis: the socket main.js makes (a new one on each
// reconnect, so whoever needs it asks each time), how the connection is doing, and who the bot is by it.
let F, I, WS;
const ANTES = {};
before(async () => {
  ({ F } = await prepararBase("conexion"));
  I = await import("../lib/identidad.js");
  WS = await import("../lib/wa-socket.js");
  Object.assign(ANTES, conexion);
});
afterEach(() => Object.assign(conexion, ANTES));

// A socket of the bot, as far as who it is goes.
const socketDe = (lid, numero, name = "Claudia") => ({ ...clienteFalso(), user: { lid, jid: `${numero}@s.whatsapp.net`, id: `${numero}:7@s.whatsapp.net`, name } });

test("quién es el bot sale del socket de ahora: después de una reconexión, del nuevo", () => {
  conexion.client = socketDe("200000000000101@lid", "59800000101");
  assert.deepEqual(idsDelBot(), ["200000000000101@lid", "59800000101@s.whatsapp.net"]);
  assert.deepEqual([lidDelBot(), nombreDelBot(), I.esElBot("200000000000101@lid")], ["200000000000101@lid", "Claudia", true]);
  // main.js makes a new socket on reconnect: this one with other ids and name, so that which one is read shows.
  conexion.client = socketDe("200000000000102@lid", "59800000102", "Claudia ✨");
  assert.deepEqual([I.esElBot("200000000000101@lid"), I.esElBot("200000000000102@lid"), I.esElBot("59800000102@s.whatsapp.net")], [false, true, true]);
  assert.equal(nombreDelBot(), "Claudia ✨");
  // Before the first connection there's none: nobody is the bot.
  conexion.client = null;
  assert.deepEqual([idsDelBot(), lidDelBot(), nombreDelBot(), I.esElBot("200000000000102@lid")], [[], undefined, undefined, false]);
});

test("la base le pregunta a lib/conexion.js quién es el bot: su nombre, su fila de ajustes, y la deja fuera del top", () => {
  const BOT = "200000000000111@lid";
  const ANA = "300000000000111@lid";
  conexion.client = socketDe(BOT, "59800000111");
  // A message of her own comes without a pushName: her row takes the connection's name.
  const suyo = { chat: G, sender: BOT, senderJid: "59800000111@s.whatsapp.net", pushName: "", fromMe: true };
  F.initDataDB(suyo);
  F.syncUserInfo(suyo);
  assert.equal(F.getUser(BOT).pushName, "Claudia");
  assert.ok(F.getBotSettings(BOT), "la fila de sus ajustes, por su LID");
  F.initDataDB({ chat: G, sender: ANA, senderJid: "59899000111@s.whatsapp.net", pushName: "Ana" });
  fijarSaldo(F, G, BOT, 900);
  fijarSaldo(F, G, ANA, 100);
  assert.deepEqual(F.topCoins(G).map((f) => f.usuario), [ANA]);
});

// The group's link is sendFile's; the channel's, lib/envios.js's (lib/canal.js), which every send of this socket goes
// through: on a file, where the owner switched it on in the group (.mostrarcanal), in place of the group's, and the
// channel of config.toml's [canal] is the bot's when the owner gave none. It used to be on every file of every group, as
// soon as config.toml had a channel. Or, where the group's admins chose it (.canalreenviado), the file goes as forwarded
// from the channel, with no link. Any of them, once in each stretch of the day in each chat, all on one count.
test("los archivos llevan el link del grupo de lib/configuracion.js, y el del canal en su lugar donde el owner lo prendió; uno por franja del día en cada chat", async (t) => {
  const crearReal = WS._dep.crearSocket;
  WS._dep.crearSocket = () => ({ ...socketDe("200000000000121@lid", "59800000121"), ev: { emit() {}, on() {} } });
  let client;
  try {
    client = WS.makeWASocket({});
  } finally {
    WS._dep.crearSocket = crearReal;
  }
  const tarjetaAntes = configuracion.tarjetaGrupo;
  const canalAntes = configuracion.canalConfig;
  t.after(() => {
    configuracion.tarjetaGrupo = tarjetaAntes;
    configuracion.canalConfig = canalAntes;
  });
  // A 1×1 PNG. sendFile keeps a copy in the bot's tmp/ to send it by path, taken away after each one: the folder is
  // made as main.js makes it on starting up, since a fresh checkout (the CI's) doesn't bring it (.gitignore).
  fs.mkdirSync(new URL("../tmp/", import.meta.url), { recursive: true });
  const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
  const enviar = async (jid = G) => {
    await client.sendFile(jid, PNG, "foto.png", "una foto");
    const { msg } = globalThis.enviados.at(-1);
    fs.rmSync(msg.image.url, { force: true });
    assert.equal(msg.contextInfo.externalAdReply, undefined, "nunca con la tarjeta de los anuncios: WhatsApp no entrega ese mensaje");
    return msg;
  };
  const contexto = async (jid = G) => {
    const msg = await enviar(jid);
    const { isForwarded, forwardedNewsletterMessageInfo } = msg.contextInfo;
    assert.equal(isForwarded ?? forwardedNewsletterMessageInfo ?? null, null, "con su link, no como reenviado");
    return msg.caption;
  };
  const { olvidarMostrado, _dep: reloj } = await import("../lib/canal.js");
  const ahoraReal = reloj.ahora;
  t.after(() => (reloj.ahora = ahoraReal));
  reloj.ahora = () => new Date(2026, 11, 13, 15).getTime();
  assert.equal(await contexto(), "una foto", "sin canal ni enlace, nada");
  configuracion.canalConfig = { enlace: "https://whatsapp.com/channel/0029VaCANAL121", nombre: "" };
  conexion.canal = { jid: "120363000000000121@newsletter", nombre: "Canal de Claudia" };
  configuracion.tarjetaGrupo = { titulo: "ClaudIA :)", cuerpo: "Unite al grupo", enlace: "https://chat.whatsapp.com/GRUPO" };
  const DEL_GRUPO = "una foto\n\nUnite al grupo: https://chat.whatsapp.com/GRUPO";
  assert.equal(await contexto(), DEL_GRUPO, "con un canal, pero apagado en el grupo: el link del grupo");
  assert.equal(await contexto(), "una foto", "y en ese chat, no otra vez hasta la franja siguiente");
  const PRIVADO = "59899000121@s.whatsapp.net";
  assert.deepEqual([await contexto(PRIVADO), await contexto(PRIVADO)], [DEL_GRUPO, "una foto"], "cada chat con su cuenta: por privado, también una vez");
  F.initDataDB({ chat: G, sender: "300000000000121@lid", senderJid: "", pushName: "Ana" });
  F.updateChat(G, { mostrarCanal: 1 });
  t.after(() => F.updateChat(G, { mostrarCanal: 0, canalReenviado: 0 }));
  olvidarMostrado(); // every chat's count back to zero: .mostrarcanal on does it for its group
  assert.equal(await contexto(), "una foto\n\n📣 https://whatsapp.com/channel/0029VaCANAL121", "prendido en el grupo: el del canal, en lugar del del grupo");
  F.updateChat(G, { mostrarCanal: 0 });
  assert.equal(await contexto(), "una foto", "el del canal y el del grupo, en una misma cuenta: apagado enseguida, el del grupo espera");
  F.updateChat(G, { mostrarCanal: 1, canalReenviado: 1 });
  assert.equal((await enviar()).contextInfo.isForwarded ?? null, null, "con .canalreenviado on, la misma cuenta");
  olvidarMostrado(G);
  const reenviada = await enviar();
  assert.deepEqual(
    [reenviada.caption, reenviada.contextInfo.isForwarded, reenviada.contextInfo.forwardedNewsletterMessageInfo?.newsletterJid],
    ["una foto", true, "120363000000000121@newsletter"],
    "con .canalreenviado on: como reenviado desde el canal, sin link al pie",
  );
});

// main.js can't run here (it connects to WhatsApp): read as code (nodosQue). What the connection does with each of these is
// the core's, and is run there (core/test/conectar.test.mjs): the socket of each connection in conexion.client, how the
// connection is, who gets each message. That main.js hands it ClaudIA's own, each from its file, is this.
test("main.js le da a la conexión del core lo de Claudia: cada pieza, y quién atiende lo que llega", async () => {
  const main = fs.readFileSync(new URL("../main.js", import.meta.url), "utf8");
  const [conectar, ...otro] = await nodosQue('CallExpression[callee.name="conectar"]', main);
  assert.equal(otro.length, 0, "se conecta una sola vez");
  const de = {};
  for (const importado of await nodosQue("ImportDeclaration", main)) for (const { local } of importado.specifiers) de[local.name] = importado.source.value;
  assert.equal(de.conectar, "#core/whatsapp/conectar");
  const leido = (nodo) => {
    if (nodo.type === "ObjectExpression") return Object.fromEntries(nodo.properties.map((p) => [p.key.name, leido(p.value)]));
    return nodo.type === "Identifier" && de[nodo.name] ? `${nodo.name}, ${de[nodo.name]}` : main.slice(...nodo.range);
  };
  assert.deepEqual(leido(conectar.arguments[0]), {
    conexion: "conexion, ./lib/conexion.js",
    makeWASocket: "makeWASocket, ./lib/wa-socket.js",
    grupos: {
      metadataDe: "metadataDe, ./lib/cache-grupos.js",
      aplicarCambioDeGrupo: "aplicarCambioDeGrupo, ./lib/cache-grupos.js",
      aplicarCambioDeChat: "aplicarCambioDeChat, ./lib/cache-grupos.js",
      vaciar: "vaciar, ./lib/cache-grupos.js",
    },
    owners: { confirmarOwnersCadaTanto: "confirmarOwnersCadaTanto, ./lib/identidad.js" },
    reenvios: { mensajeParaReenviar: "mensajeParaReenviar, ./lib/reenvios.js" }, // with another, .estado's count stays at 0
    numero: "configuracion.numberBot",
    al: {
      mensaje: "(client, m) => handleMessage.call(client, m)",
      participantes: "alCambiarParticipantes, ./lib/participantes.js",
      reaccion: "contarReaccion, ./lib/reacciones.js",
      abrir: "alAbrirse",
      cerrar: "(codigo) => sinRomper(anotarCorte, codigo)",
    },
  });
});

// The startup notice (lib/actualizar.js, which after .actualizar makes it «Volví») and the plugins' watcher go once per
// process, the first time the connection opens: on each reconnect, the watcher was registered once more, and every
// change of a plugin reloaded it as many times.
test("main.js avisa que arrancó y prende el vigilante de los plugins una vez por proceso, no en cada reconexión", async () => {
  const main = fs.readFileSync(new URL("../main.js", import.meta.url), "utf8");
  for (const llamada of ["avisarAlArrancar", "watchPlugins"]) {
    assert.equal((await nodosQue(`CallExpression[callee.name="${llamada}"]`, main)).length, 1, `${llamada}, en un solo lugar`);
    assert.equal((await nodosQue(`FunctionDeclaration[id.name="alAbrirse"] IfStatement[test.name="primera"] > ExpressionStatement.consequent CallExpression[callee.name="${llamada}"]`, main)).length, 1, `${llamada}, solo la primera vez`);
  }
});

// The lock itself is the core's (core/test/instancia.test.mjs). It's taken before anything connects.
test("main.js toma el candado antes de conectarse, y sin él no arranca", () => {
  const main = fs.readFileSync(new URL("../main.js", import.meta.url), "utf8");
  const [candado, conexion] = [main.indexOf("await tomarCandado("), main.indexOf("\nconectar({")];
  assert.ok(candado > 0 && candado < conexion, "tomarCandado va antes que conectar()");
  assert.match(main.slice(candado, conexion), /if \(!candado\.ok\) \{[\s\S]*?process\.exit\(1\);/);
  // In database/, made before: in Docker the bot can't write to its own folder, and the lock was never taken.
  assert.match(main.slice(0, candado), /const carpetaDelCandado = join\(import\.meta\.dirname, "database"\);\s*mkdirSync\(carpetaDelCandado, \{ recursive: true \}\);/);
  assert.match(main.slice(candado), /^await tomarCandado\(join\(carpetaDelCandado, "\.instancia\.sock"\)\)/);
});
