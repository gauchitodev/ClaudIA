import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import { fileURLToPath, pathToFileURL } from "url";
import { prepararBase, clienteFalso, nodosQue } from "./helpers.mjs";
import { conexion } from "../lib/conexion.js";
import { cargados } from "../lib/plugins-cargados.js";

// A command by all its names (lib/comandos.js): what's kept per command, the blocks of .blon + .bladd, is asked by any
// of them. The lock compared the name as written: with .kick blocked .rifle ran it, .sortear3 drew with .sortear
// blocked, .bladd +descargas left .playya open, and .setgenero, an alias that came after, worked wherever .genero was
// blocked.

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const GRUPO = "120363000000000091@g.us";
const BOT = "200000000000001@lid";
const ANA = "300000000000002@lid"; // an admin of the group
const BETO = "300000000000003@lid"; // no role
let F, C, M, handleMessage, plugins;

before(async () => {
  ({ F } = await prepararBase("mismo-comando"));
  // The real plugins, as the bot loads them: what's checked is how each one splits its names.
  plugins = {};
  for (const archivo of fs.readdirSync(path.join(RAIZ, "plugins")).filter((f) => f.endsWith(".js"))) {
    const mod = await import(pathToFileURL(path.join(RAIZ, "plugins", archivo)).href);
    plugins[archivo.replace(".js", "")] = mod.default || mod;
  }
  cargados.plugins = plugins;
  C = await import("../lib/comandos.js");
  M = await import("../lib/menu.js");
  (await import("../lib/wa-socket.js")).serialize(); // what turns Baileys' message into the bot's m
  ({ handleMessage } = await import("../handle-message.js"));
  for (const [quien, nombre] of [[ANA, "Ana"], [BETO, "Beto"]]) F.initDataDB({ chat: GRUPO, sender: quien, senderJid: "", pushName: nombre });
});

beforeEach(() => {
  F.removeManyFromChatBlacklist(GRUPO, F.getChatBlacklist(GRUPO));
  F.updateChat(GRUPO, { blacklistMode: 1, juegosApagados: "[]" });
});

// A connected socket, as far as handle-message goes: Ana is an admin of the group, Beto isn't.
function cliente() {
  const base = clienteFalso();
  const client = {
    ...base,
    sendText: async (chat, text) => base.sendMessage(chat, { text }),
    user: { id: "59800000001:5@s.whatsapp.net", lid: BOT, jid: "59800000001@s.whatsapp.net", name: "Claudia" },
    decodeJid: (j) => (typeof j === "string" ? j.replace(/:\d+@/, "@") : j),
    pushMessage: async () => {},
    readMessages: async () => {},
    ev: { emit() {}, on() {} },
    groupMetadata: async (id) => ({ id, subject: "Los del barrio", participants: [{ id: ANA, admin: "admin" }, { id: BETO, admin: null }, { id: BOT, admin: "admin" }] }),
    sendPresenceUpdate: async () => {},
  };
  conexion.client = client;
  return client;
}

// A message as Baileys hands it over, through the whole of handle-message: what the bot answered, a reaction by its
// emoji.
let numero = 0;
async function llega(texto, de = BETO) {
  const client = cliente();
  const id = `MISMO${String(++numero).padStart(8, "0")}`;
  const key = { remoteJid: GRUPO, fromMe: false, id, participant: de };
  await handleMessage.call(client, { key, message: { conversation: texto }, messageTimestamp: Math.floor(Date.now() / 1000), pushName: de === ANA ? "Ana" : "Beto", _upsertType: "notify", _llegada: Date.now() });
  return globalThis.enviados.map((e) => e.msg?.react?.text ?? e.msg?.text ?? "otro");
}

// Whether some code reads the name it was called by, beyond writing it: a use of `command` that isn't where it's
// received, nor in a text (a template, maybe with its case changed, or a txt.… helper). Read off the syntax tree, as
// test/helpers.mjs reads main.js: as text, a comment matched, and "comando: command" looked like "command".
async function leeElNombre(codigo) {
  return (await nodosQue('Identifier[name="command"]', codigo)).filter((n) => !seRecibe(n) && !esTexto(n));
}
function seRecibe(n) {
  const p = n.parent;
  if (p.type === "AssignmentPattern" && p.left === n) return seRecibe(p);
  if (p.type === "Property" && p.parent.type === "ObjectPattern") return true; // ({ command }) =>
  if (p.type === "Property" && p.key === n && p.value !== n && !p.computed) return true; // { command: … }, a key
  if (p.type === "MemberExpression" && p.property === n && !p.computed) return true; // algo.command
  return p.type.includes("Function") && p.params.includes(n);
}
function esTexto(n) {
  let e = n;
  while (e.parent.type === "MemberExpression" && e.parent.object === e && ["toLowerCase", "toUpperCase"].includes(e.parent.property.name) && e.parent.parent.callee === e.parent) e = e.parent.parent;
  if (e.parent.type === "TemplateLiteral") return true;
  return e.parent.type === "CallExpression" && e.parent.arguments.includes(e) && e.parent.callee.object?.name === "txt";
}

test("nombresDelComando: los nombres de un plugin son un comando, salvo que declare cómo se reparten; el que nadie declara es él solo", () => {
  const P = {
    kick: { cmd: ["kick", "k", "rifle"] },
    blackjack: { cmd: ["blackjack", "bj", "pedir", "plantarse", "plantarme"], comandos: [["blackjack", "bj"], ["pedir"], ["plantarse", "plantarme"]] },
    patear: { cmd: ["patear", "k"] },
    raro: { cmd: "kick" },
    vacio: {},
  };
  assert.deepEqual(C.nombresDelComando("rifle", P), ["kick", "k", "rifle"]);
  assert.deepEqual(C.nombresDelComando("bj", P), ["blackjack", "bj"]);
  assert.deepEqual(C.nombresDelComando("pedir", P), ["pedir"]);
  assert.deepEqual(C.nombresDelComando("plantarme", P), ["plantarse", "plantarme"]);
  assert.deepEqual(C.nombresDelComando("k", P), ["kick", "k", "rifle", "patear"], "uno que responden dos plugins trae los nombres de cada uno");
  assert.deepEqual(C.nombresDelComando("falta", P), ["falta"], "una app de la colmena, un nombre que ya no está");
  assert.deepEqual(C.comandosDelPlugin(P.kick), [["kick", "k", "rifle"]]);
  assert.deepEqual(C.comandosDelPlugin(P.raro), []);
  assert.deepEqual(C.agruparPor(["antilink2", "welcome", "allantilink"], (n) => (n.includes("antilink") ? "enlaces" : n)), [["antilink2", "allantilink"], ["welcome"]]);
});

test("el reparto de cada plugin: cada nombre suyo en un solo comando, y ninguno de más", () => {
  const mal = [];
  for (const [archivo, p] of Object.entries(plugins)) {
    if (p.comandos === undefined) continue;
    const grupos = Array.isArray(p.comandos) ? p.comandos : [];
    const planos = grupos.flat();
    const bien = grupos.length > 0 && grupos.every((g) => Array.isArray(g) && g.length && g.every((n) => typeof n === "string")) && planos.length === p.cmd.length && new Set(planos).size === planos.length && planos.every((n) => p.cmd.includes(n));
    if (!bien) mal.push(archivo);
  }
  assert.deepEqual(mal, [], "plugin.comandos reparte plugin.cmd: cada nombre en un comando");
  assert.ok(Object.values(plugins).filter((p) => p.comandos).length > 50, "los plugins reales, cargados");
});

test("el plugin con varios nombres que distingue con cuál lo llamaron declara cómo se reparten", async () => {
  const sinDeclarar = [];
  for (const [archivo, p] of Object.entries(plugins)) {
    if (!Array.isArray(p.cmd) || p.cmd.length < 2 || p.comandos) continue;
    const usos = await leeElNombre(fs.readFileSync(path.join(RAIZ, "plugins", `${archivo}.js`), "utf8"));
    if (usos.length) sinDeclarar.push(`${archivo}.js:${usos[0].loc.start.line}`);
  }
  assert.deepEqual(sinDeclarar, [], "decidí qué nombres son el mismo comando (plugin.comandos, lib/comandos.js)");
  // and the check sees what it has to
  const usos = async (codigo) => (await leeElNombre(codigo)).length;
  assert.equal(await usos('plugin.run = async (m, { command, usedPrefix = "." }) => txt.defaultWho(usedPrefix, command) + `.${command.toLowerCase()}`;'), 0, "en un texto");
  assert.equal(await usos('plugin.run = async (m, { command }) => (command === "b" ? 1 : 2);'), 1);
  assert.equal(await usos("plugin.run = async (m, { command }) => leer(command);"), 1, "pasado a otra función");
  assert.equal(await usos("plugin.run = async (m, { command }) => `${command === 'b' ? 1 : 2}`;"), 1, "comparado dentro de un texto");
  assert.equal(await usos("plugin.run = async (m, { command }) => ({ comando: command });"), 1);
  assert.equal(await usos("// if (command === 'b')\nplugin.run = async () => m.command;"), 0, "un comentario, o lo de otro");
});

test("las secciones de .bladd nombran comandos que existen", async () => {
  const { secciones } = await import("../lib/secciones.js");
  const muertos = Object.entries(secciones).flatMap(([s, lista]) => lista.filter((n) => !C.comandoDeclarado(n)).map((n) => `+${s}: ${n}`));
  assert.deepEqual(muertos, []);
});

test("lo que es el mismo comando y lo que no", () => {
  const mismo = (a, b) => C.nombresDelComando(a).includes(b);
  // aliases, plurals, both genders, an option written into the name
  const iguales = [["genero", "setgenero"], ["cumple", "setcumple"], ["cumples", "cumpleanos"], ["kick", "rifle"], ["sortear", "sortear3"], ["play", "playya"], ["play", "audio"], ["play", "playrdm"], ["video", "videoya"], ["salmo", "biblia"], ["redes", "discord"], ["antilink2", "allantilink"], ["x", "twitter"], ["puto", "puta"], ["blackjack", "bj"], ["levantarme", "pleave"], ["satinf", "ssatinf"], ["duelo", "pelea"], ["bldel", "blrm"], ["bldel", "blremove"]];
  // one that does the other's job with some words after it
  const hacenLoDelOtro = [["pin", "unpin"], ["nota", "notas"], ["morse", "tmorse"], ["loteria", "boleto"], ["laburo", "laburos"], ["importartodo", "importstats"]];
  // another move of the game, undoing it, another switch, effect, network or top
  const distintos = [["blackjack", "pedir"], ["silenciar", "desilenciar"], ["notagall", "sitagall"], ["welcome", "antitiktok"], ["bass", "earrape"], ["x", "github"], ["play", "video"], ["topgays", "toplindos"], ["vendo", "compro"], ["recordame", "olvidar"], ["satinf", "satvis"], ["rango", "rangos"], ["bladd", "bldel"], ["cumple", "cumples"], ["setcumple", "delcumple"]];
  for (const [a, b] of [...iguales, ...hacenLoDelOtro]) assert.ok(mismo(a, b) && mismo(b, a), `${a} y ${b}`);
  for (const [a, b] of distintos) assert.ok(!mismo(a, b) && !mismo(b, a), `${a} y ${b}`);
});

test("el despachador: un comando bloqueado por cualquiera de sus nombres no anda por ninguno; otro del mismo plugin, sí", async () => {
  for (const [guardado, escrito] of [["genero", ".setgenero mujer"], ["rifle", ".kick"], ["kick", ".rifle"], ["sortear", ".sortear3 una birra"], ["sticker", ".s"], ["play", ".playya un tema"]]) {
    F.addToChatBlacklist(GRUPO, guardado);
    try {
      assert.deepEqual(await llega(escrito), ["🔒"], `${guardado} → ${escrito}`);
    } finally {
      F.removeFromChatBlacklist(GRUPO, guardado);
    }
  }
  assert.equal(F.getUser(BETO).genero, "", "y nada de lo que hacen");
  // undoing a mute is another command: what it says is its own (it's for the mods)
  F.addToChatBlacklist(GRUPO, "silenciar");
  assert.deepEqual(await llega(".mute"), ["🔒"]);
  assert.notDeepEqual(await llega(".desilenciar"), ["🔒"]);
  // and out of blacklist mode, nothing is
  F.updateChat(GRUPO, { blacklistMode: 0 });
  assert.notDeepEqual(await llega(".mute"), ["🔒"]);
});

test(".bladd, .bldel y .bllist: por comando, con todos sus nombres", async () => {
  const Bl = plugins["owner-blacklist-grupo"];
  const correr = async (command, text) => {
    const client = { ...clienteFalso(), chats: { [GRUPO]: { subject: "Los del barrio" } } };
    await Bl.run({ chat: GRUPO, sender: ANA, senderJid: "", isGroup: true }, { client, text, chat: F.getChat(GRUPO), usedPrefix: ".", command });
    return globalThis.enviados.at(-1)?.msg?.text;
  };
  assert.equal(await correr("bladd", "rifle"), "🚫 Bloqueado en *Los del barrio*: .rifle (también se escribe .k, .kick, .andate, .morite y .chau).");
  // one row per command: by another of its names it's already there
  await correr("bladd", ".kick");
  assert.deepEqual(F.getChatBlacklist(GRUPO), ["rifle"]);
  assert.equal(await correr("bladd", "genero setgenero sortear2"), "🚫 Bloqueado en *Los del barrio* (2 comandos en total, cada uno con todos sus nombres).");
  assert.deepEqual(F.getChatBlacklist(GRUPO), ["genero", "rifle", "sortear2"]);
  assert.equal(
    await correr("bllist", ""),
    "*Grupo:* Los del barrio\n*Modo blacklist:* 🟢 Activado\n\n*Comandos bloqueados (3):*\n1. genero (también setgenero)\n2. rifle (también k, kick, andate, morite, chau)\n3. sortear2 (también sortear, sortear1, sortear3, sortear4, sortear5, sortear6, sortear7, sortear8, sortear9, sortear10)",
  );
  // unblocked by any name (.blrm and .blremove are .bldel), and by a section that names another
  assert.equal(await correr("bldel", "setgenero"), "✅ Desbloqueado en *Los del barrio*.");
  await correr("blrm", "+extras");
  assert.deepEqual(F.getChatBlacklist(GRUPO), ["rifle"]);
  await correr("blremove", "k");
  assert.deepEqual(F.getChatBlacklist(GRUPO), []);
  // a section: a row per command, by the first of its names it lists; the names it leaves out are blocked with it
  await correr("bladd", "+descargas");
  assert.ok(F.getChatBlacklist(GRUPO).includes("play") && !F.getChatBlacklist(GRUPO).includes("audio"));
  assert.deepEqual(await llega(".videoya un tema"), ["🔒"]);
  // rows kept before, several of one command: listed once
  F.removeManyFromChatBlacklist(GRUPO, F.getChatBlacklist(GRUPO));
  F.addManyToChatBlacklist(GRUPO, ["s", "sticker", "stiker"]);
  assert.match(await correr("bllist", ""), /\*Comandos bloqueados \(1\):\*\n1\. s \(también sticker, stiker\)$/);
});

test("el menú: el 🔒 va en la línea de un comando bloqueado por otro de sus nombres", () => {
  F.addToChatBlacklist(GRUPO, "rifle");
  const bloqueados = M.bloqueadosEn(GRUPO, { isGroup: true, datosChat: F.getChat(GRUPO) });
  assert.ok(["k", "kick", "rifle", "chau"].every((n) => bloqueados.has(n)));
  assert.equal(M.marcarBloqueados("▸ .kick @persona – `Lo saca del grupo.`", ".", bloqueados), "▸ .kick @persona – `Lo saca del grupo.` 🔒");
  assert.equal(M.bloqueadosEn(GRUPO, { isGroup: true, datosChat: { blacklistMode: 0 } }).size, 0);
});

test(".juegos mines off hace lo de .juego: con .juego bloqueado, tampoco sale por ahí", async () => {
  const { apagadosDe } = await import("../lib/juegos-apagados.js");
  F.addToChatBlacklist(GRUPO, "juego");
  assert.deepEqual(await llega(".juego mines off", ANA), ["🔒"]);
  assert.deepEqual(await llega(".juegos mines off", ANA), ["🔒"]);
  assert.deepEqual(apagadosDe(F.getChat(GRUPO)), []);
  F.removeFromChatBlacklist(GRUPO, "juego");
  await llega(".juegos mines off", ANA);
  assert.deepEqual(apagadosDe(F.getChat(GRUPO)), ["mines"]);
});
