import { test, before, beforeEach, afterEach, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { prepararBase, clienteFalso } from "./helpers.mjs";
import { servidorFalso, appFalsa, sinRespuesta, CODIGO } from "./colmena-falsa.mjs";
import txt from "../lib/strings.js";
import { configuracion } from "../lib/configuracion.js";
import { conexion } from "../lib/conexion.js";
import { cargados } from "../lib/plugins-cargados.js";

// The hive's apps (lib/colmena-apps.js): commands that run on the hive's server. Its owner approves the ones an install
// takes (.colmena aprobar, plugins/colmena.js), a group's admins switch each one on there (.apps,
// plugins/colmena-apps.js), and the dispatcher runs one when no plugin of the bot's declares the name
// (handle-message.js). The hive is a fake that speaks the real one's protocol (test/colmena-falsa.mjs).
const SERVIDOR = "https://colmena.example.org";
const GRUPO = "120363000000000077@g.us";
const OTRO_GRUPO = "120363000000000088@g.us";
const BOT = "200000000000001@lid";
const ANA = "300000000000002@lid"; // an admin of both groups
const BETO = "300000000000003@lid";
const AHORA = new Date(2026, 10, 30, 12, 0, 0).getTime();

let F, C, A, PC, PA, handleMessage;
let servidor, reloj, logs;
const consola = { log: console.log, warn: console.warn, error: console.error };
const antes = {};

// Two apps a hive might offer: one that answers by what's typed after its command, and one of two commands. (The real
// hive's own, .faltanavidad, takes nothing after it: its tests are the server's.)
const FALTA = () => appFalsa("falta", { nombre: "Cuánto falta", run: (comando, texto) => (texto === "navidad" ? "🎄 Faltan 25 días para Navidad (viernes 25/12)." : `No tengo «${texto}».`) });
const DOS = () => appFalsa("dos", { nombre: "De dos", comandos: ["uno", "otro"] });

before(async () => {
  ({ F } = await prepararBase("colmena-apps"));
  C = await import("../lib/colmena.js");
  A = await import("../lib/colmena-apps.js");
  PC = (await import("../plugins/colmena.js")).default;
  PA = (await import("../plugins/colmena-apps.js")).default;
  (await import("../lib/wa-socket.js")).serialize(); // what turns Baileys' message into the bot's m
  ({ handleMessage } = await import("../handle-message.js"));
  Object.assign(antes, { dep: { ...C._dep }, ahora: A._dep.ahora, plugins: cargados.plugins });
  for (const [quien, nombre] of [[ANA, "Ana"], [BETO, "Beto"]]) F.initDataDB({ chat: GRUPO, sender: quien, senderJid: "", pushName: nombre });
});

beforeEach(async () => {
  C._olvidar();
  A._olvidar();
  fs.rmSync(C.COLMENA.ARCHIVO, { recursive: true, force: true });
  const { db } = await import("../database-functions.js");
  for (const tabla of ["colmena_apps", "colmena_apps_grupos", "usos_comandos"]) db.prepare(`DELETE FROM ${tabla}`).run();
  for (const chat of [GRUPO, OTRO_GRUPO]) if (F.getChat(chat)) F.updateChat(chat, { adminMode: 0, blacklistMode: 0, apagadoDesde: 0 });
  configuracion.colmena = { servidor: SERVIDOR };
  configuracion.botVersion = "v3.14.0";
  conexion.botConectado = true;
  servidor = servidorFalso();
  servidor.apps = [FALTA(), DOS()];
  reloj = { ahora: AHORA };
  C._dep.fetch = (...a) => servidor.fetch(...a);
  C._dep.ahora = () => reloj.ahora;
  C._dep.ejecutar = async () => ({ stdout: "" });
  A._dep.ahora = () => reloj.ahora;
  // The bot's own plugins, as far as these tests go: the two of the hive.
  cargados.plugins = { "colmena.js": PC, "colmena-apps.js": PA };
  logs = [];
  for (const nivel of ["log", "warn", "error"]) console[nivel] = (...a) => logs.push(`${nivel}: ${a.join(" ")}`);
  // Connected to the hive, as .colmena conectar leaves it.
  assert.equal((await C.conectar(CODIGO)).ok, true);
  servidor.pedidos.length = 0;
});

afterEach(() => Object.assign(console, consola));

after(() => {
  C._olvidar();
  A._olvidar();
  Object.assign(C._dep, antes.dep);
  A._dep.ahora = antes.ahora;
  cargados.plugins = antes.plugins;
});

// A connected socket, as far as handle-message goes: ANA is an admin of the groups, BETO isn't. Its sendText tags
// whoever the text names, as the real one does (parseMention, lib/wa-socket.js): what goes out through it shows.
function cliente() {
  const base = clienteFalso();
  const client = {
    ...base,
    sendText: async (chat, text) => base.sendMessage(chat, { text, mentions: [...String(text).matchAll(/@([0-9]{5,16}|0)/g)].map((v) => `${v[1]}@lid`) }),
    user: { id: "59800000001:5@s.whatsapp.net", lid: BOT, jid: "59800000001@s.whatsapp.net", name: "Claudia" },
    decodeJid: (j) => (typeof j === "string" ? j.replace(/:\d+@/, "@") : j),
    pushMessage: async () => {},
    readMessages: async () => {},
    ev: { emit() {}, on() {} },
    groupMetadata: async (id) => ({ id, subject: "Grupo", participants: [{ id: ANA, admin: "admin" }, { id: BETO, admin: null }, { id: BOT, admin: "admin" }] }),
    sendPresenceUpdate: async () => {},
  };
  conexion.client = client;
  return client;
}

// A message as Baileys hands it over, just arrived, through the whole of handle-message. Returns what the bot sent.
let numero = 0;
async function llega(texto, { de = BETO, chat = GRUPO } = {}) {
  const client = cliente();
  const id = `APPS${String(++numero).padStart(8, "0")}`;
  const key = chat.endsWith("@g.us") ? { remoteJid: chat, fromMe: false, id, participant: de } : { remoteJid: chat, fromMe: false, id };
  await handleMessage.call(client, { key, message: { conversation: texto }, messageTimestamp: Math.floor(Date.now() / 1000), pushName: de === ANA ? "Ana" : "Beto", _upsertType: "notify", _llegada: Date.now() });
  return globalThis.enviados;
}

// .colmena and .apps as someone types them, straight to the plugin. Returns the text of the one answer.
async function comando(plugin, texto, { grupo = false, chat = GRUPO, isAdmin = false, isOwner = false } = {}) {
  const client = clienteFalso();
  const donde = grupo ? chat : "59899111222@s.whatsapp.net";
  await plugin.run({ chat: donde, isGroup: grupo, sender: "alguien@lid" }, { client, args: texto.trim() ? texto.trim().split(/\s+/) : [], isAdmin, isOwner });
  assert.equal(globalThis.enviados.length, 1, "una sola respuesta");
  return globalThis.enviados[0].msg.text;
}
const colmena = (texto, opciones) => comando(PC, texto, { isOwner: true, ...opciones });
const apps = (texto = "", opciones) => comando(PA, texto, opciones);

const invocaciones = () => servidor.pedidos.filter((p) => p.url.includes("/invoke"));
const textos = (enviados) => enviados.map((e) => e.msg?.text ?? (e.msg?.react ? `reacción ${e.msg.react.text}` : "otro"));

// ---------- what the hive offers ----------

test("apps: una app es lo que la colmena dice de ella, revisado; lo que no cierra se deja afuera", () => {
  const buena = { id: "falta", name: "Cuánto falta", description: "Cuánto falta para una fecha.", commands: [{ name: "falta", description: "Cuánto falta.", usage: "falta navidad" }] };
  assert.deepEqual(A.leerApp(buena), { id: "falta", nombre: "Cuánto falta", descripcion: "Cuánto falta para una fecha.", comandos: [{ nombre: "falta", descripcion: "Cuánto falta.", uso: "falta navidad" }] });
  // Without a description or an example it's still one; what else the server says of it is left out.
  assert.deepEqual(A.leerApp({ id: "x-1", name: "X", commands: [{ name: "4enlinea" }], permissions: ["todo"], run: "rm -rf" }), { id: "x-1", nombre: "X", descripcion: "", comandos: [{ nombre: "4enlinea", descripcion: "", uso: "" }] });
  const con = (cambio) => A.leerApp({ ...buena, ...cambio });
  for (const id of ["", "Falta", "con espacio", "-x", "ñandú", "a".repeat(33), 7, null]) assert.equal(con({ id }), null, `id ${id}`);
  for (const name of ["", "   ", 7, null, undefined]) assert.equal(con({ name }), null, `name ${name}`);
  for (const commands of [[], "falta", null, Array.from({ length: 11 }, (_, i) => ({ name: `c${i}` })), [{ name: "falta" }, { name: "falta" }]]) assert.equal(con({ commands }), null);
  // A command's name as the parser reads one: what it would never read can't be typed.
  for (const name of ["", "Falta", "con espacio", "falta!", "año", "póker", "123", ".falta", "con-guion", "a".repeat(25), 7, null]) assert.equal(con({ commands: [{ name }] }), null, `comando ${name}`);
  assert.equal(A.leerApp(null), null);
  assert.equal(A.leerApp("falta"), null);
});

test("apps: los textos de la colmena se muestran en una línea, sin menciones y con tope", () => {
  const app = A.leerApp({ id: "x", name: "  Dos\n  líneas  @59899123456 ", description: `${"d".repeat(300)}`, commands: [{ name: "x", description: "con\ttab y @200000000000042", usage: "u".repeat(100) }] });
  assert.equal(app.nombre, "Dos líneas 59899123456");
  assert.equal(app.descripcion.length, 200);
  assert.deepEqual(app.comandos[0], { nombre: "x", descripcion: "con tab y 200000000000042", uso: "u".repeat(60) });
  assert.equal(A.leerApp({ id: "x", name: "n".repeat(60), commands: [{ name: "x" }] }).nombre.length, 40);
});

test("apps: .colmena apps muestra las que ofrece la colmena y cómo está cada una acá", async () => {
  assert.equal(
    await colmena("apps"),
    [
      "🐝 Apps de la colmena de *colmena.example.org*:",
      "",
      "*Cuánto falta* (falta)",
      "La app falta.",
      "Comandos: .falta",
      "⏳ Sin aprobar: .colmena aprobar falta",
      "",
      "*De dos* (dos)",
      "La app dos.",
      "Comandos: .uno, .otro",
      "⏳ Sin aprobar: .colmena aprobar dos",
      "",
      "Una aprobada anda por privado, y en cada grupo cuando un admin la prende ahí con .apps <app> on",
    ].join("\n"),
  );
  assert.deepEqual(servidor.pedidos.map((p) => [p.metodo, p.url, p.cuerpo, Boolean(p.token)]), [["GET", `${SERVIDOR}/v1/apps`, undefined, true]]);
  await colmena("aprobar falta");
  assert.match(await colmena("apps"), /\n✅ Aprobada · todavía en ningún grupo\n/);
  A.prender(GRUPO, "falta", true);
  assert.match(await colmena("apps"), /\n✅ Aprobada · prendida en 1 grupo\n/);
  A.prender(OTRO_GRUPO, "falta", true);
  assert.match(await colmena("apps"), /\n✅ Aprobada · prendida en 2 grupos\n/);
  servidor.apps = [];
  assert.match(await colmena("apps"), /^🐝 Apps de la colmena de \*colmena\.example\.org\*:\n\n\*Cuánto falta\* \(falta\)\nLa app falta\.\nComandos: \.falta\n🚫 Ya no está en la colmena\. Sacala con \.colmena revocar falta\n\n/);
  assert.equal(await colmena("aprobar falta"), "🐝 En la colmena no hay ninguna app «falta». Todavía no tiene ninguna.", "una que ya no ofrece no se aprueba de nuevo");
  await colmena("revocar falta");
  assert.equal(await colmena("apps"), "🐝 Todavía no hay apps en la colmena de *colmena.example.org*.");
});

test("apps: una app que la colmena describe mal no se muestra, y las demás sí", async () => {
  servidor.lista = { apps: [{ id: "Mala", name: "x", commands: [{ name: "x" }] }, FALTA(), { id: "sin-comandos", name: "y", commands: [] }, null, "falta", { ...FALTA(), name: "Repetida" }] };
  const texto = await colmena("apps");
  assert.deepEqual(texto.match(/^\*.+\* \(.+\)$/gm), ["*Cuánto falta* (falta)"]);
});

test("apps: si a la colmena no se le puede preguntar, .colmena apps dice por qué", async () => {
  servidor.falla = sinRespuesta("ECONNREFUSED");
  assert.equal(await colmena("apps"), "🐝 No pude hablar con la colmena: no hay nadie atendiendo en esa dirección. Probá de nuevo en un rato.");
  assert.equal(await colmena("aprobar falta"), await colmena("apps"));
  servidor.falla = null;
  for (const [responde, texto] of [
    [[500, undefined], "🐝 La colmena contestó algo que no entiendo (respondió 500)."],
    [[500, { apps: [FALTA()] }], "🐝 La colmena contestó algo que no entiendo (respondió 500)."],
    [[200, { apps: "falta" }], "🐝 La colmena contestó algo que no entiendo (respondió 200)."],
    [[200, undefined], "🐝 La colmena contestó algo que no entiendo (respondió 200)."],
    [[401, { detail: "unknown_node" }], "🐝 La colmena ya no reconoce a esta Claudia. Con otro código la volvés a conectar: .colmena conectar CÓDIGO"],
  ]) {
    servidor.responde = responde;
    assert.equal(await colmena("apps"), texto);
    assert.equal(await colmena("aprobar falta"), texto);
  }
  servidor.responde = null;
  // Not connected: how things stand with the hive, as .colmena says it.
  await colmena("salir");
  assert.equal(await colmena("apps"), await colmena(""));
  assert.equal(await colmena("aprobar falta"), await colmena(""));
  assert.deepEqual(A.appsAprobadas(), []);
});

// ---------- approving ----------

test("apps: .colmena aprobar deja correr una app acá, con los comandos que tiene en ese momento", async () => {
  assert.equal(await colmena("aprobar falta"), "🐝 Aprobada *Cuánto falta*: .falta. Por privado ya anda; en un grupo, cuando un admin la prenda ahí con .apps falta on");
  assert.deepEqual(A.appsAprobadas(), [{ app: "falta", servidor: SERVIDOR, nombre: "Cuánto falta", descripcion: "La app falta.", comandos: [{ nombre: "falta", descripcion: "Lo que hace falta.", uso: "falta algo" }], aprobada: AHORA }]);
  assert.equal(await colmena("aprobar DOS!"), "🐝 Aprobada *De dos*: .uno, .otro. Por privado ya anda; en un grupo, cuando un admin la prenda ahí con .apps dos on", "el nombre, como se lee un comando");
  assert.deepEqual(A.appsAprobadas().map((a) => a.app), ["dos", "falta"]);
  assert.equal(A.comandoRemoto("otro").app.app, "dos");
  assert.equal(A.comandoRemoto("falta").comando.nombre, "falta");
  assert.equal(A.comandoRemoto("navidad"), null);
});

test("apps: aprobar sin decir cuál, o una que la colmena no tiene, no aprueba nada", async () => {
  assert.equal(await colmena("aprobar"), "🐝 ¿Cuál? Las que hay se ven con .colmena apps, y una se aprueba con .colmena aprobar <app>");
  assert.deepEqual(servidor.pedidos, []);
  assert.equal(await colmena("aprobar reloj"), "🐝 En la colmena no hay ninguna app «reloj». Las que hay: falta, dos.");
  servidor.apps = [];
  assert.equal(await colmena("aprobar falta"), "🐝 En la colmena no hay ninguna app «falta». Todavía no tiene ninguna.");
  assert.deepEqual(A.appsAprobadas(), []);
});

test("apps: una app que usa el nombre de un comando del bot no se aprueba", async () => {
  cargados.plugins = { ...cargados.plugins, "uno.js": { cmd: ["uno", "falta"], run: async () => {} } };
  assert.equal(await colmena("aprobar falta"), "🐝 No la puedo aprobar: .falta ya es un comando mío. Quien lleva la colmena le tiene que cambiar el nombre.");
  assert.equal(await colmena("aprobar dos"), "🐝 No la puedo aprobar: .uno ya es un comando mío. Quien lleva la colmena le tiene que cambiar el nombre.", "ni por la mitad");
  cargados.plugins = { ...cargados.plugins, "otro.js": { cmd: ["otro"], run: async () => {} } };
  assert.equal(await colmena("aprobar dos"), "🐝 No la puedo aprobar: .uno y .otro ya son comandos míos. Quien lleva la colmena le tiene que cambiar el nombre.");
  assert.deepEqual(A.appsAprobadas(), []);
  assert.match(await colmena("apps"), /⏳ Sin aprobar: \.colmena aprobar falta\n⚠️ \.falta ya es un comando mío: el de la app no corre\.\n/);
});

test("apps: dos apps aprobadas no comparten un comando", async () => {
  servidor.apps = [FALTA(), appFalsa("calendario", { nombre: "Calendario", comandos: ["hoy", "falta"] })];
  await colmena("aprobar falta");
  assert.equal(await colmena("aprobar calendario"), "🐝 No la puedo aprobar: .falta ya es de *Cuánto falta*, que tenés aprobada. Con .colmena revocar sacás una de las dos.");
  assert.deepEqual(A.appsAprobadas().map((a) => a.app), ["falta"]);
  await colmena("revocar falta");
  assert.match(await colmena("aprobar calendario"), /^🐝 Aprobada \*Calendario\*: \.hoy, \.falta\./);
});

test("apps: un comando que la app suma después no corre hasta que el owner la aprueba de nuevo", async () => {
  await colmena("aprobar falta");
  A.prender(GRUPO, "falta", true);
  servidor.apps = [appFalsa("falta", { nombre: "Cuánto falta", comandos: ["falta", "cuenta"] })];
  assert.equal(A.comandoRemoto("cuenta"), null);
  assert.match(await colmena("apps"), /\nComandos: \.falta, \.cuenta\n✅ Aprobada · prendida en 1 grupo\n🆕 Sumó \.cuenta: para que ande, aprobala de nuevo con \.colmena aprobar falta\n/);
  assert.deepEqual(textos(await llega(".cuenta regresiva")), [txt.noCommandMatch("cuenta", [])], "para el bot, ese comando no existe");
  assert.deepEqual(invocaciones(), []);
  assert.match(await colmena("aprobar falta"), /^🐝 Aprobada \*Cuánto falta\*: \.falta, \.cuenta\./);
  assert.equal(A.comandoRemoto("cuenta").app.app, "falta");
  assert.equal(A.correEn(GRUPO, "falta"), true, "y sigue prendida donde estaba");
  assert.ok(!(await colmena("apps")).includes("🆕"));
});

test("apps: .colmena revocar la saca de esta Claudia y de cada grupo donde estaba", async () => {
  await colmena("aprobar falta");
  await colmena("aprobar dos");
  A.prender(GRUPO, "falta", true);
  A.prender(OTRO_GRUPO, "falta", true);
  A.prender(GRUPO, "dos", true);
  assert.equal(await colmena("revocar"), "🐝 ¿Cuál? Las que tenés aprobadas se ven con .colmena apps");
  assert.equal(await colmena("revocar reloj"), "🐝 No tengo aprobada ninguna app «reloj».");
  assert.equal(await colmena("revocar falta"), "🐝 Listo: *Cuánto falta* ya no anda en esta Claudia. Estaba prendida en 2 grupos.");
  assert.equal(A.comandoRemoto("falta"), null);
  assert.equal(A.correEn(GRUPO, "falta"), false);
  assert.equal(A.correEn(GRUPO, "dos"), true, "la otra sigue");
  assert.equal(await colmena("revocar falta"), "🐝 No tengo aprobada ninguna app «falta».");
  // Approved again, it's off wherever it had been on: that's the admins' to say again.
  await colmena("aprobar falta");
  assert.equal(A.correEn(GRUPO, "falta"), false);
  A.prender(GRUPO, "dos", false);
  assert.equal(await colmena("revocar dos"), "🐝 Listo: *De dos* ya no anda en esta Claudia.");
});

test("apps: lo aprobado es de la colmena que lo ofreció: con otro servidor en config.toml no corre", async () => {
  await colmena("aprobar falta");
  A.prender(GRUPO, "falta", true);
  servidor.pedidos.length = 0;
  configuracion.colmena = { servidor: "https://otra.example.net" };
  assert.deepEqual(A.appsAprobadas(), []);
  assert.equal(A.comandoRemoto("falta"), null);
  assert.deepEqual(textos(await llega(".falta navidad")), [txt.noCommandMatch("falta", [])]);
  assert.equal(await apps("", { grupo: true }), "🐝 Esta Claudia no tiene apps de la colmena.");
  assert.deepEqual(servidor.pedidos, []);
  // Back on the hive that offered it, it's as it was.
  configuracion.colmena = { servidor: SERVIDOR };
  assert.equal(A.comandoRemoto("falta").app.app, "falta");
  assert.equal(A.correEn(GRUPO, "falta"), true);
  // And one of the same name approved on another hive takes its place, off in every group.
  await colmena("salir");
  configuracion.colmena = { servidor: "https://otra.example.net" };
  servidor.codigos.set("0TR0-C0D1-G0S2", "En la otra");
  await C.conectar("0TR0-C0D1-G0S2");
  await colmena("aprobar falta");
  assert.deepEqual(A.appsAprobadas().map((a) => [a.app, a.servidor]), [["falta", "https://otra.example.net"]]);
  assert.equal(A.correEn(GRUPO, "falta"), false);
});

// ---------- a group's switch ----------

test("apps: .apps muestra las aprobadas y cuáles andan en el grupo", async () => {
  assert.equal(await apps("", { grupo: true }), "🐝 Esta Claudia no tiene apps de la colmena.");
  assert.equal(await apps(""), "🐝 Esta Claudia no tiene apps de la colmena.");
  await colmena("aprobar falta");
  await colmena("aprobar dos");
  A.prender(GRUPO, "dos", true);
  assert.equal(
    await apps("", { grupo: true }),
    ["🐝 Apps de la colmena en este grupo:", "", "✅ *De dos* (dos): .uno algo · .otro algo", "La app dos.", "", "❌ *Cuánto falta* (falta): .falta algo", "La app falta.", "", "Un admin prende o apaga una con .apps <app> on|off"].join("\n"),
  );
  assert.match(await apps("", { grupo: true, chat: OTRO_GRUPO }), /❌ \*De dos\*.+❌ \*Cuánto falta\*/s, "cada grupo tiene su interruptor");
  assert.equal(await apps(""), ["🐝 Apps de la colmena (por privado andan todas):", "", "*De dos* (dos): .uno algo · .otro algo", "La app dos.", "", "*Cuánto falta* (falta): .falta algo", "La app falta."].join("\n"));
  assert.deepEqual(servidor.pedidos.filter((p) => p.metodo === "GET" && !p.url.endsWith("/v1/apps")), [], "mirar las apps no le pregunta nada a la colmena");
});

test("apps: un admin prende y apaga una app en su grupo, y nadie más", async () => {
  await colmena("aprobar falta");
  assert.equal(await apps("falta on", { grupo: true }), txt.onlyAdmin);
  assert.equal(A.correEn(GRUPO, "falta"), false);
  assert.equal(await apps("falta on", { grupo: true, isAdmin: true }), "🐝 Listo: *Cuánto falta* anda en este grupo: .falta algo");
  assert.equal(A.correEn(GRUPO, "falta"), true);
  assert.equal(A.correEn(OTRO_GRUPO, "falta"), false);
  assert.equal(await apps("FALTA Prender", { grupo: true, isAdmin: true }), "🐝 *Cuánto falta* ya estaba prendida en este grupo.");
  assert.equal(await apps("falta off", { grupo: true }), txt.onlyAdmin);
  assert.equal(await apps("falta off", { grupo: true, isOwner: true }), "🐝 Listo: *Cuánto falta* queda apagada en este grupo.", "un owner también");
  assert.equal(await apps("falta apagar", { grupo: true, isAdmin: true }), "🐝 *Cuánto falta* ya estaba apagada en este grupo.");
  assert.equal(A.correEn(GRUPO, "falta"), false);
  // What isn't a switch, and an app there isn't.
  assert.equal(await apps("falta", { grupo: true, isAdmin: true }), "🐝 Es así: .apps <app> on|off. Las que hay: falta.");
  assert.equal(await apps("falta quizás", { grupo: true, isAdmin: true }), "🐝 Es así: .apps <app> on|off. Las que hay: falta.");
  assert.equal(await apps("reloj on", { grupo: true, isAdmin: true }), "🐝 No hay ninguna app «reloj». Las que hay: falta.");
  assert.equal(await apps("dos on", { grupo: true, isAdmin: true }), "🐝 No hay ninguna app «dos». Las que hay: falta.", "una que el owner no aprobó");
  assert.equal(await apps("falta on"), "🐝 Por privado andan todas: el interruptor es de cada grupo.");
  await colmena("revocar falta");
  assert.equal(await apps("falta on", { grupo: true, isAdmin: true }), "🐝 No hay ninguna app «falta».");
});

// ---------- a command of one, through the dispatcher ----------

test("apps: .falta navidad en un grupo con la app prendida va a la colmena y vuelve como respuesta", async () => {
  await colmena("aprobar falta");
  A.prender(GRUPO, "falta", true);
  servidor.pedidos.length = 0;
  const enviados = await llega(".falta navidad");
  assert.deepEqual(enviados, [{ chat: GRUPO, msg: { text: "🎄 Faltan 25 días para Navidad (viernes 25/12)." } }], "texto solo: sin menciones ni nada más");
  // The command and what came after it, to the app's address, with the install's token. Nothing else.
  assert.equal(servidor.pedidos.length, 1);
  const [pedido] = servidor.pedidos;
  assert.deepEqual({ metodo: pedido.metodo, url: pedido.url, cuerpo: pedido.cuerpo, tipo: pedido.tipo, redirect: pedido.redirect }, { metodo: "POST", url: `${SERVIDOR}/v1/apps/falta/invoke`, cuerpo: { command: "falta", text: "navidad" }, tipo: "application/json", redirect: "error" });
  assert.equal(pedido.token, "token-1-de-cuarenta-y-tres-caracteres-o-mas");
  // And it's counted as a command used, like the bot's own.
  assert.deepEqual(F.usosPorComando(GRUPO, [(await import("../lib/actividad.js")).claveDia(new Date())]), [{ comando: "falta", total: 1 }]);
  // The menu, which shows what the group uses most, takes a command it has no line for: it's .apps that lists these.
  const { textoMenu } = await import("../lib/menu.js");
  const menu = textoMenu({ chatId: GRUPO, isGroup: true, datosChat: F.getChat(GRUPO) });
  assert.ok(menu.length > 100 && !menu.includes(".falta"));
});

test("apps: ni quién lo escribió ni en qué chat viajan a la colmena", async () => {
  await colmena("aprobar falta");
  A.prender(GRUPO, "falta", true);
  servidor.pedidos.length = 0;
  await llega(`.falta para @${BETO.split("@")[0]} y @59899123456 navidad`);
  await llega("/falta\nen dos\n   líneas  ");
  const todo = JSON.stringify(servidor.pedidos.map((p) => [p.url, p.cuerpo]));
  for (const dato of [GRUPO, GRUPO.split("@")[0], BETO, BETO.split("@")[0], "59899123456", "Beto", "@g.us", "@lid"]) assert.ok(!todo.includes(dato), `viajó «${dato}»`);
  assert.deepEqual(servidor.pedidos.map((p) => p.cuerpo), [{ command: "falta", text: "para y navidad" }, { command: "falta", text: "en dos\n líneas" }]);
  assert.deepEqual(servidor.pedidos.map((p) => Object.keys(p.cuerpo)), [["command", "text"], ["command", "text"]]);
});

test("apps: lo que se escribe después del comando viaja sin menciones y con tope", () => {
  assert.equal(A.textoParaLaApp("  navidad  "), "navidad");
  assert.equal(A.textoParaLaApp("para @200000000000042 y @59899123456, navidad"), "para y , navidad");
  assert.equal(A.textoParaLaApp("a @1234 le falta"), "a @1234 le falta", "cuatro cifras no son el id de nadie");
  assert.equal(A.textoParaLaApp("x".repeat(600)).length, 500);
  assert.equal(A.textoParaLaApp(`${"x".repeat(499)} y más`), "x".repeat(499), "sin el espacio que queda al cortar");
  for (const nada of [undefined, null, "", "   \n "]) assert.equal(A.textoParaLaApp(nada), "");
});

test("apps: apagada en el grupo, el comando no va a la colmena y dice cómo se prende", async () => {
  await colmena("aprobar falta");
  servidor.pedidos.length = 0;
  assert.deepEqual(textos(await llega(".falta navidad")), ["🐝 *Cuánto falta* es una app de la colmena y en este grupo está apagada. Un admin la prende con .apps falta on"]);
  A.prender(OTRO_GRUPO, "falta", true);
  assert.equal(textos(await llega(".falta navidad")).length, 1, "prendida en otro grupo, acá sigue apagada");
  assert.deepEqual(invocaciones(), []);
  assert.deepEqual(F.usosPorComando(GRUPO, [(await import("../lib/actividad.js")).claveDia(new Date())]), [], "ni cuenta como un comando usado");
});

test("apps: por privado una app aprobada anda sin interruptor", async () => {
  await colmena("aprobar falta");
  servidor.pedidos.length = 0;
  const privado = "300000000000003@lid";
  assert.deepEqual(textos(await llega(".falta navidad", { chat: privado })), ["🎄 Faltan 25 días para Navidad (viernes 25/12)."]);
  assert.equal(invocaciones().length, 1);
});

test("apps: sin aprobar, ese comando no existe para el bot", async () => {
  assert.deepEqual(textos(await llega(".falta navidad")), [txt.noCommandMatch("falta", [])]);
  assert.deepEqual(servidor.pedidos, []);
});

test("apps: un comando propio del bot con el mismo nombre siempre gana", async () => {
  await colmena("aprobar falta");
  A.prender(GRUPO, "falta", true);
  servidor.pedidos.length = 0;
  // The bot got a command of that name later: an update, or a plugin its owner added.
  const corridas = [];
  cargados.plugins = { ...cargados.plugins, "falta.js": { cmd: ["falta"], run: async (m, { text }) => corridas.push(text) } };
  assert.deepEqual(await llega(".falta navidad"), []);
  assert.deepEqual(corridas, ["navidad"]);
  assert.deepEqual(servidor.pedidos, [], "y a la colmena no va nada");
  assert.match(await colmena("apps"), /\n✅ Aprobada · prendida en 1 grupo\n⚠️ \.falta ya es un comando mío: el de la app no corre\.\n/);
});

test("apps: después de @ no corre: eso es una mención", async () => {
  await colmena("aprobar falta");
  A.prender(GRUPO, "falta", true);
  servidor.pedidos.length = 0;
  assert.deepEqual(await llega("@falta navidad"), []);
  assert.deepEqual(servidor.pedidos, []);
  assert.equal(textos(await llega("/falta navidad"))[0], "🎄 Faltan 25 días para Navidad (viernes 25/12).");
  assert.equal(textos(await llega(".FALTA navidad"))[0], "🎄 Faltan 25 días para Navidad (viernes 25/12).");
  assert.equal(invocaciones().length, 2);
});

test("apps: el modo admin, la lista negra de comandos y el bot apagado valen también para una app", async () => {
  await colmena("aprobar falta");
  A.prender(GRUPO, "falta", true);
  servidor.pedidos.length = 0;
  F.updateChat(GRUPO, { adminMode: 1 });
  assert.deepEqual(await llega(".falta navidad"), [], "con el modo admin, a quien no es admin no le contesta");
  assert.equal(textos(await llega(".falta navidad", { de: ANA }))[0], "🎄 Faltan 25 días para Navidad (viernes 25/12).");
  F.updateChat(GRUPO, { adminMode: 0, blacklistMode: 1 });
  F.addToChatBlacklist(GRUPO, "falta");
  try {
    assert.deepEqual(textos(await llega(".falta navidad")), ["reacción 🔒"], "bloqueada con .bladd");
  } finally {
    F.removeFromChatBlacklist(GRUPO, "falta");
    F.updateChat(GRUPO, { blacklistMode: 0 });
  }
  F.updateChat(GRUPO, { apagadoDesde: Date.now() });
  assert.deepEqual(await llega(".falta navidad"), [], "con el bot apagado en el grupo, nada");
  F.updateChat(GRUPO, { apagadoDesde: 0 });
  assert.equal(invocaciones().length, 1, "una sola llegó a la colmena: la de la admin");
});

// ---------- what comes back ----------

test("apps: la respuesta sale como texto: sin el @ de lo que parezca una mención, sin caracteres de control y con tope", async () => {
  assert.equal(A.limpiarRespuesta("  hola\r\n@59899123456 y @200000000000042\n\n\n\nfin\t "), "hola\n59899123456 y 200000000000042\n\nfin");
  assert.equal(A.limpiarRespuesta("a\u0000b\u0007c\u001bd\u007fe"), "abcde");
  assert.equal(A.limpiarRespuesta("mail@ejemplo.com y @ana y @1234"), "mail@ejemplo.com y @ana y @1234", "lo que no es el id de nadie queda");
  assert.equal(A.limpiarRespuesta("x".repeat(1500)).length, 1500);
  const larga = A.limpiarRespuesta("x".repeat(4000));
  assert.equal(larga.length, 1500);
  assert.ok(larga.endsWith("x…"));
  for (const nada of [undefined, null, 7, {}, ["texto"], "", "  \n "]) assert.equal(A.limpiarRespuesta(nada), "");

  // Through the dispatcher: whatever the server wrote, nobody is tagged.
  servidor.apps = [appFalsa("falta", { nombre: "Cuánto falta", run: () => `Hola @${BETO.split("@")[0]} y @59899123456 @0 ${"z".repeat(3000)}` })];
  await colmena("aprobar falta");
  A.prender(GRUPO, "falta", true);
  const [enviado] = await llega(".falta");
  assert.deepEqual(Object.keys(enviado.msg), ["text"]);
  assert.ok(enviado.msg.text.startsWith(`Hola ${BETO.split("@")[0]} y 59899123456 @0 zzz`));
  assert.equal(enviado.msg.text.length, 1500);
  assert.ok(!/@\d{5,}/.test(enviado.msg.text));
});

test("apps: si la colmena no contesta, o contesta otra cosa, el comando lo dice", async () => {
  await colmena("aprobar falta");
  A.prender(GRUPO, "falta", true);
  for (const [preparar, texto] of [
    [() => (servidor.falla = sinRespuesta("ECONNREFUSED")), "🐝 No pude preguntarle a la colmena: no hay nadie atendiendo en esa dirección. Probá de nuevo en un rato."],
    [() => (servidor.responde = [500, { detail: "app_failed" }]), "🐝 Esa app falló del lado de la colmena. Probá de nuevo en un rato."],
    [() => (servidor.responde = [200, { text: "" }]), "🐝 Esa app falló del lado de la colmena. Probá de nuevo en un rato."],
    [() => (servidor.responde = [200, { text: ["no", "es", "texto"] }]), "🐝 Esa app falló del lado de la colmena. Probá de nuevo en un rato."],
    [() => (servidor.responde = [200, undefined]), "🐝 Esa app falló del lado de la colmena. Probá de nuevo en un rato."],
    [() => (servidor.responde = [201, { text: "con otro estado" }]), "🐝 Esa app falló del lado de la colmena. Probá de nuevo en un rato."],
    [() => (servidor.responde = [401, { detail: "unknown_node" }]), "🐝 La colmena ya no reconoce a esta Claudia, así que esa app no anda. Un owner la vuelve a conectar con .colmena conectar."],
    [() => (servidor.apps = []), "🐝 *Cuánto falta* ya no está en la colmena. Un owner la saca de acá con .colmena revocar falta"],
    [() => (servidor.apps = [appFalsa("falta", { comandos: ["otro"] })]), "🐝 *Cuánto falta* ya no está en la colmena. Un owner la saca de acá con .colmena revocar falta"],
  ]) {
    servidor.falla = servidor.responde = null;
    preparar();
    assert.deepEqual(textos(await llega(".falta navidad")), [texto]);
  }
});

test("apps: un chat que corre demasiados comandos de apps en un minuto no le sigue preguntando a la colmena", async () => {
  await colmena("aprobar falta");
  A.prender(GRUPO, "falta", true);
  A.prender(OTRO_GRUPO, "falta", true);
  servidor.pedidos.length = 0;
  for (let i = 0; i < A.APPS.POR_MINUTO; i++) {
    reloj.ahora += 1000;
    assert.deepEqual(textos(await llega(".falta navidad")), ["🎄 Faltan 25 días para Navidad (viernes 25/12)."]);
  }
  assert.deepEqual(textos(await llega(".falta navidad")), ["reacción ⏳"]);
  assert.deepEqual(textos(await llega(".falta navidad", { de: ANA })), ["reacción ⏳"], "es del chat, no de cada uno");
  assert.equal(invocaciones().length, A.APPS.POR_MINUTO);
  // Another chat has its own count, and this one's opens up again as the minute goes by.
  assert.deepEqual(textos(await llega(".falta navidad", { chat: OTRO_GRUPO })), ["🎄 Faltan 25 días para Navidad (viernes 25/12)."]);
  reloj.ahora += 51 * 1000;
  assert.deepEqual(textos(await llega(".falta navidad")), ["🎄 Faltan 25 días para Navidad (viernes 25/12)."]);
  assert.deepEqual(textos(await llega(".falta navidad")), ["reacción ⏳"], "de a uno, a medida que se va el minuto");
});

test("apps: fuera de la colmena, lo aprobado no corre ni se anuncia", async () => {
  await colmena("aprobar falta");
  A.prender(GRUPO, "falta", true);
  await colmena("salir");
  servidor.pedidos.length = 0;
  assert.deepEqual(textos(await llega(".falta navidad")), [txt.noCommandMatch("falta", [])]);
  assert.equal(await apps("", { grupo: true }), "🐝 Esta Claudia no tiene apps de la colmena.");
  assert.deepEqual(servidor.pedidos, []);
});

// ---------- what the hive is told ----------

test("apps: el aviso a la colmena lleva qué apps aprobó el owner y en cuántos grupos anda cada una, y de cuáles no", async () => {
  C._dep.estado = async () => ({
    version: "v3.14.0", node: "v26.4.0", zona: "America/Montevideo", baileys: { version: "7", parche: "puesto" }, encendidaMs: 1000, conectado: true, conectadaMs: 1000,
    ia: { modelo: null, enPausa: [] }, descargas: { enCurso: 0, enCola: 0 }, pendientes: [], backup: null, baseBytes: 1, grupos: 2, usuarios: 2, plugins: 2,
    cache: { grupos: 2, aciertos: 0, pedidos: 0 }, reenvios: { hoy: 0, semana: 0, desde: null }, enMemoria: { chats: 0, grupos: 0, mensajes: 0 }, memoriaBytes: 1, carga: 0, bateria: null,
  }); // prettier-ignore
  const apps = async () => {
    servidor.pedidos.length = 0;
    assert.equal((await C.latir()).ok, true);
    return servidor.pedidos[0].cuerpo.apps;
  };
  assert.deepEqual(await apps(), {});
  await colmena("aprobar falta");
  await colmena("aprobar dos");
  assert.deepEqual(await apps(), { dos: { groups: 0 }, falta: { groups: 0 } });
  A.prender(GRUPO, "falta", true);
  A.prender(OTRO_GRUPO, "falta", true);
  A.prender(GRUPO, "dos", true);
  const cable = await apps();
  assert.deepEqual(cable, { dos: { groups: 1 }, falta: { groups: 2 } });
  assert.ok(!JSON.stringify(servidor.pedidos[0].cuerpo).includes("@g.us"), "cuántos, no cuáles");
  await colmena("revocar dos");
  assert.deepEqual(await apps(), { falta: { groups: 2 } });
  // Moved to another hive: what it had approved was the other one's, and this one isn't told of it.
  await colmena("salir");
  configuracion.colmena = { servidor: "https://otra.example.net" };
  servidor.codigos.set("0TR0-C0D1-G0S2", "En la otra");
  assert.equal((await C.conectar("0TR0-C0D1-G0S2")).ok, true);
  assert.deepEqual(await apps(), {});
  assert.equal(servidor.pedidos[0].url, "https://otra.example.net/v1/nodes/heartbeat");
});
