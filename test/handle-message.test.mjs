import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { WAMessageStubType } from "@whiskeysockets/baileys";
import { prepararBase, clienteFalso, esperar, fijarSaldo } from "./helpers.mjs";
import txt from "../lib/strings.js";
import { configuracion } from "../lib/configuracion.js";
import { conexion } from "../lib/conexion.js";
import { cargados } from "../lib/plugins-cargados.js";

// The whole of handle-message, from the message as Baileys hands it over: the hooks in their order (hooksEnOrden,
// load-functions.js) and then the command. The plugins of each test are the real ones (or a spy standing in for a
// command), loaded from the folder.

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const GRUPO = "120363000000000001@g.us";
const BOT = "200000000000001@lid";
const ANA = "300000000000002@lid";
const BETO = "300000000000003@lid";
let F, handleMessage, RITMO, esperarTurno, contextoChat;
const carpeta = {}; // file name -> plugin, every plugin in the folder
const prompts = []; // what Claudia asked the AI
const fetchReal = globalThis.fetch;
const logReal = console.log;
const ritmoReal = {};

before(async () => {
  ({ F } = await prepararBase("handle-message"));
  configuracion.geminiApiKey = "clave";
  ({ RITMO, esperarTurno } = await import("../lib/ritmo.js"));
  for (const k of ["TIPEO_MIN_MS", "TIPEO_MAX_MS", "TIPEO_POR_LETRA_MS", "MIN_ENTRE_MENSAJES_MS"]) ritmoReal[k] = RITMO[k];
  Object.assign(RITMO, { TIPEO_MIN_MS: 0, TIPEO_MAX_MS: 1, TIPEO_POR_LETRA_MS: 0, MIN_ENTRE_MENSAJES_MS: 600 });
  console.log = () => {}; // the AI modules narrate which model answered
  globalThis.fetch = async (url, opciones) => {
    prompts.push(JSON.parse(opciones.body).contents[0].parts.at(-1).text);
    return { ok: true, status: 200, json: async () => ({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({ comando: "ninguno", respuesta: "Ni idea, preguntale a quien la publicó" }) }] } }] }) };
  };
  (await import("../lib/wa-socket.js")).serialize(); // what turns Baileys' message into the bot's m
  ({ handleMessage } = await import("../handle-message.js"));
  ({ contextoChat } = await import("../lib/contexto-chat.js"));
  for (const archivo of fs.readdirSync(path.join(RAIZ, "plugins")).filter((f) => f.endsWith(".js")).sort()) {
    carpeta[archivo] = (await import(`../plugins/${archivo}`)).default;
  }
  for (const [quien, nombre] of [[ANA, "Ana"], [BETO, "Beto"]]) F.initDataDB({ chat: GRUPO, sender: quien, senderJid: "", pushName: nombre });
});
after(() => {
  globalThis.fetch = fetchReal;
  console.log = logReal;
  Object.assign(RITMO, ritmoReal);
});

// A connected socket, as far as handle-message goes. With turnos, every send waits its turn, as lib/envios.js makes the
// real ones do.
function cliente({ turnos = false } = {}) {
  const base = clienteFalso();
  const client = {
    ...base,
    user: { id: "59800000001:5@s.whatsapp.net", lid: BOT, jid: "59800000001@s.whatsapp.net", name: "Claudia" },
    decodeJid: (j) => (typeof j === "string" ? j.replace(/:\d+@/, "@") : j),
    pushMessage: async () => {},
    readMessages: async () => {},
    ev: { emit() {}, on() {} },
    groupMetadata: async (id) => ({ id, subject: "Grupo", participants: [ANA, BETO].map((p) => ({ id: p, admin: null })).concat({ id: BOT, admin: "admin" }) }),
    sendPresenceUpdate: async () => {},
  };
  if (turnos) for (const f of ["sendMessage", "sendText"]) client[f] = async (chat, ...resto) => (await esperarTurno(chat), base[f](chat, ...resto));
  conexion.client = client; // handle-message reads the bot's own ids from it
  return client;
}

let numero = 0;
// What Baileys hands over for a text message from someone in the group, just arrived.
function llega(client, sender, texto) {
  const id = `ABCDEF${String(++numero).padStart(6, "0")}`;
  const hecho = handleMessage.call(client, { key: { remoteJid: GRUPO, fromMe: false, id, participant: sender }, message: { conversation: texto }, messageTimestamp: Math.floor(Date.now() / 1000), pushName: sender === ANA ? "Ana" : "Beto", _upsertType: "notify", _llegada: Date.now() });
  return { id, hecho };
}

// A view-once comes with no content, marked on its key (lib/vista-unica.js), and main.js lets it through for the
// moderation alone. From someone silenced it's deleted like anything else of theirs, whatever the group's switch says;
// from anyone else, only with .antivistaunica on. And no hook after the moderation ever sees it.
test("un ver una vez: al silenciado se le borra siempre, a los demás con .antivistaunica, y no llega a los otros hooks", async () => {
  const vieron = [];
  cargados.plugins = { "_chatbot-events.js": carpeta["_chatbot-events.js"], "espia.js": { before: async (m) => vieron.push(m.key.id) } };
  const client = cliente();
  const mandar = async (sender) => {
    globalThis.enviados = [];
    const id = `VISTAUNICA${String(++numero).padStart(4, "0")}`;
    await handleMessage.call(client, { key: { remoteJid: GRUPO, fromMe: false, id, participant: sender, isViewOnce: true }, messageTimestamp: Math.floor(Date.now() / 1000), pushName: sender === ANA ? "Ana" : "Beto", _upsertType: "notify", _llegada: Date.now() });
    return globalThis.enviados.some((e) => e.msg?.delete?.id === id);
  };
  assert.equal(await mandar(ANA), false, "apagada y sin silenciar, queda");
  F.updateUserInGroup(BETO, GRUPO, { mute: true });
  try {
    assert.equal(await mandar(BETO), true, "al silenciado se le borra con la opción apagada");
    assert.deepEqual(globalThis.enviados.filter((e) => e.msg?.text), [], "y sin aviso, como todo lo suyo");
  } finally {
    F.updateUserInGroup(BETO, GRUPO, { mute: false });
  }
  F.updateChat(GRUPO, { antiViewOnce: 1 });
  try {
    assert.equal(await mandar(ANA), true, "prendida, se borra");
    assert.match(globalThis.enviados.map((e) => e.msg?.text || "").join("\n"), /no se mandan mensajes de ver una vez/);
  } finally {
    F.updateChat(GRUPO, { antiViewOnce: 0 });
  }
  assert.deepEqual(vieron, [], "ningún hook fuera de la moderación lo ve");
});

// A sticker with sound comes from WhatsApp in a wrapper of its own ({ audioStickerMessage }). With .antistickersonido
// on it's deleted by its key, and that's the end of it: it isn't downloaded, kept for the group nor shown to the AI. A
// mute one goes on as ever, and is kept.
test(".antistickersonido: el sticker con sonido se borra como llega, y no se baja, ni se guarda, ni lo ve la IA", async () => {
  cargados.plugins = { "_chatbot-events.js": carpeta["_chatbot-events.js"], "_stickers-grupo.js": carpeta["_stickers-grupo.js"] };
  const S = await import("../lib/stickers-grupo.js");
  const pedidosIA = [];
  const preguntarReal = S._dep.preguntar;
  S._dep.preguntar = async (...a) => (pedidosIA.push(a), { ok: true, texto: "{}" });
  const client = cliente();
  const bajados = [];
  const webp = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBP"), Buffer.from("filtro")]);
  client.downloadM = async (contenido, tipo) => (bajados.push(tipo), tipo === "audio" ? Buffer.concat([Buffer.from("OggS"), Buffer.alloc(24), Buffer.from("OpusHead filtro")]) : webp);
  const guardados = () => F.db.prepare(`SELECT COUNT(*) FROM stickers_grupo WHERE chat = ?`).pluck().get(GRUPO);
  const antes = guardados();
  const mandar = async (message) => {
    globalThis.enviados = [];
    bajados.length = 0;
    const id = `STICKERSONIDO${String(++numero).padStart(4, "0")}`;
    await handleMessage.call(client, { key: { remoteJid: GRUPO, fromMe: false, id, participant: ANA }, message, messageTimestamp: Math.floor(Date.now() / 1000), pushName: "Ana", _upsertType: "notify", _llegada: Date.now() });
    await carpeta["_stickers-grupo.js"].enCurso;
    return { borrado: globalThis.enviados.some((e) => e.msg?.delete?.id === id), bajados: [...bajados], guardados: guardados() - antes };
  };
  const mudo = { mimetype: "image/webp", fileLength: 100, url: "https://127.0.0.1:9/s", mediaKey: Buffer.alloc(32), fileSha256: Buffer.alloc(32, 5) };
  const conSonido = () => ({ audioStickerMessage: { message: { stickerMessage: { ...mudo, audioMessage: { mimetype: "audio/ogg; codecs=opus", seconds: 2, fileLength: 100, fileSha256: Buffer.alloc(32, 6) } } } } });
  F.updateChat(GRUPO, { antiStickerSonido: 1 });
  try {
    assert.deepEqual(await mandar(conSonido()), { borrado: true, bajados: [], guardados: 0 });
    assert.deepEqual(globalThis.enviados.map((e) => e.msg?.text).filter(Boolean), [`🔇 @${ANA.split("@")[0]}, en este grupo no se mandan stickers con sonido: lo borré. Los mudos, sí.`]);
    assert.deepEqual(pedidosIA, []);
    assert.deepEqual(await mandar({ stickerMessage: mudo }), { borrado: false, bajados: ["sticker"], guardados: 1 }, "el mudo sigue como siempre");
    F.updateChat(GRUPO, { antiStickerSonido: 0 });
    assert.deepEqual(await mandar(conSonido()), { borrado: false, bajados: ["sticker", "audio"], guardados: 1 }, "y apagado, el que suena también");
    await S.describirPendientes();
  } finally {
    F.updateChat(GRUPO, { antiStickerSonido: 0 });
    S._dep.preguntar = preguntarReal;
    F.db.prepare(`DELETE FROM stickers_grupo WHERE chat = ?`).run(GRUPO);
  }
});

// The moderation deletes the message and marks it (m.moderado), and the hooks after it leave it alone: the dispatcher
// has to as well. ".tt <link>" with TikTok links banned had the link deleted and warned about, and then .tt downloaded
// the video and posted it.
test("lo que borra la moderación no corre como comando", async () => {
  const corrieron = [];
  const espia = (cmd) => ({ cmd: [cmd], run: async (m, { text }) => corrieron.push(`.${cmd} ${text}`) });
  cargados.plugins = { "_all-anti-links.js": carpeta["_all-anti-links.js"], "_anti-link-plus.js": carpeta["_anti-link-plus.js"], "dl-tiktok.js": espia("tt"), "tools-screenshot-web.js": espia("ss") };
  const client = cliente();
  const mandar = async (texto) => {
    globalThis.enviados = [];
    corrieron.length = 0;
    const { id, hecho } = llega(client, ANA, texto);
    await hecho;
    return { borrado: globalThis.enviados.some((e) => e.msg?.delete?.id === id), corrieron: [...corrieron] };
  };
  F.updateChat(GRUPO, { antiTiktok: 1 });
  assert.deepEqual(await mandar(".tt https://www.tiktok.com/@ana/video/7300000000000000000"), { borrado: true, corrieron: [] });
  F.updateChat(GRUPO, { antiTiktok: 0, allAntiLinks: 1 });
  assert.deepEqual(await mandar(".ss https://sitio-prohibido.com"), { borrado: true, corrieron: [] });
  F.updateChat(GRUPO, { allAntiLinks: 0 });
  assert.deepEqual(await mandar(".ss https://sitio-permitido.com"), { borrado: false, corrieron: [".ss https://sitio-permitido.com"] }, "sin anti-link, el comando corre");
});

// Nor does it reach the hooks after the moderation: a trivia answer with a banned link took the prize, and the message
// counters counted it. Only Claudia's short-term memory still gets what the moderation marks: a deletion from someone
// on the blacklist (whom the blacklist removes as soon as they do anything) has to apply there all the same.
test("lo que borra la moderación no llega a los juegos ni a los contadores, y un borrado igual sale de la memoria", async () => {
  const Tr = await import("../lib/trivia.js");
  const oyeron = [];
  cargados.plugins = {
    "_all-anti-links.js": carpeta["_all-anti-links.js"],
    "_manejador-lista-negra.js": carpeta["_manejador-lista-negra.js"],
    "_memoria-corta.js": carpeta["_memoria-corta.js"],
    "_trivia.js": carpeta["_trivia.js"],
    "_messsage-count.js": carpeta["_messsage-count.js"],
    "zz-espia.js": { before: async (m) => oyeron.push(m.text) },
  };
  const client = cliente();
  const errorReal = console.error;
  console.error = () => {};
  const cuenta = () => F.getUser(ANA).inGroup?.[GRUPO]?.messageCount || 0;
  const acerto = () => globalThis.enviados.some((e) => /¡Acertó/.test(e.msg?.text || ""));
  try {
    Tr.abrirRonda(GRUPO, { tipo: "trivia", pregunta: { pregunta: "¿Capital de Japón?", opciones: ["Osaka", "Kioto", "Tokio", "Nara"], correcta: "c" }, mensajeId: "TRIVIA-MOD", segundos: 30, client });
    F.updateChat(GRUPO, { allAntiLinks: 1 });
    const antes = cuenta();
    globalThis.enviados = [];
    const conLink = llega(client, ANA, "c https://sitio-prohibido.com");
    await conLink.hecho;
    assert.ok(globalThis.enviados.some((e) => e.msg?.delete?.id === conLink.id), "lo borró");
    assert.deepEqual([acerto(), cuenta() - antes, oyeron], [false, 0, []], "ni ganó, ni contó, ni lo oyó otro hook");

    F.updateChat(GRUPO, { allAntiLinks: 0 });
    await llega(client, ANA, "c").hecho;
    assert.deepEqual([acerto(), cuenta() - antes, oyeron], [true, 1, ["c"]], "sin el link, sí");

    // Beto said something; then he's put on the blacklist, and he deletes it.
    contextoChat.delete(GRUPO);
    const dicho = llega(client, BETO, "algo que después borro");
    await dicho.hecho;
    assert.deepEqual(contextoChat.get(GRUPO)?.map((e) => e.texto), ["algo que después borro"]);
    F.addToBlacklist("59899000033@s.whatsapp.net", "estafa", "owner", GRUPO, BETO);
    globalThis.enviados = [];
    const borrado = `ABCDEF${String(++numero).padStart(6, "0")}`;
    await handleMessage.call(client, { key: { remoteJid: GRUPO, fromMe: false, id: borrado, participant: BETO }, message: { protocolMessage: { type: 0, key: { remoteJid: GRUPO, fromMe: false, id: dicho.id, participant: BETO } } }, messageTimestamp: Math.floor(Date.now() / 1000), pushName: "Beto", _upsertType: "notify", _llegada: Date.now() });
    assert.ok(globalThis.enviados.some((e) => e.msg?.delete?.id === borrado), "la lista negra lo tomó como suyo");
    assert.deepEqual(contextoChat.get(GRUPO)?.map((e) => e.texto), [], "y lo que borró ya no está en la memoria");
  } finally {
    console.error = errorReal;
    Tr.cerrarRonda(GRUPO);
    F.updateChat(GRUPO, { allAntiLinks: 0 });
  }
});

// The greeting and the two jokes come after the moderation: ahead of it, a spam with a link got a greeting quoting it,
// with the deleted link in sight, and whoever the blacklist was about to remove got greeted, or the "dame admin" joke.
test("el saludo y los chistes no le contestan a lo que borra la moderación", async () => {
  cargados.plugins = {
    "_anti-Link-grupos-canales.js": carpeta["_anti-Link-grupos-canales.js"],
    "_manejador-lista-negra.js": carpeta["_manejador-lista-negra.js"],
    "_chatbot-events.js": carpeta["_chatbot-events.js"],
    "_chistes.js": carpeta["_chistes.js"],
  };
  const SALUDO = /^(¡Buenas! ¿Todo en orden por acá\?|Holaaa, ¿cómo andamos\?|¡Buenas buenas! ¿Qué se cuenta\?|¡Hola grupo!)$/;
  const CHISTE = /^(No\.|Jajaja no\.|Acá no se reparte admin, dejá\.|Pedir admin no suma puntos, eh\.|No va a pasar, pero me gusta el entusiasmo\.|Seguí participando 😌)$/;
  const client = cliente();
  client.groupInviteCode = async () => "CodigoDeEsteGrupo"; // the anti-link lets this group's own link through
  client.groupParticipantsUpdate = async (chat, ids) => ids.map((jid) => ({ status: "200", jid }));
  F.initDataDB({ chat: "120363000000000011@g.us", sender: ANA, senderJid: "", pushName: "Ana" });
  F.updateChat("120363000000000011@g.us", { antiGroups: 1 });
  // Each case in a group of its own: the greeting goes at most every 30 minutes per group.
  const manda = async (grupo, quien, texto) => {
    globalThis.enviados = [];
    const id = `ABCDEF${String(++numero).padStart(6, "0")}`;
    await handleMessage.call(client, { key: { remoteJid: grupo, fromMe: false, id, participant: quien }, message: { conversation: texto }, messageTimestamp: Math.floor(Date.now() / 1000), pushName: quien === ANA ? "Ana" : "Beto", _upsertType: "notify", _llegada: Date.now() });
    const textos = globalThis.enviados.map((e) => e.msg?.text).filter(Boolean);
    return { borrado: globalThis.enviados.some((e) => e.msg?.delete?.id === id), saludo: textos.some((x) => SALUDO.test(x)), chiste: textos.some((x) => CHISTE.test(x)) };
  };
  const errorReal = console.error;
  console.error = () => {};
  try {
    assert.deepEqual(await manda("120363000000000011@g.us", ANA, "Hola! sumate a mi grupo de ofertas https://chat.whatsapp.com/AbCdEfGh1234"), { borrado: true, saludo: false, chiste: false }, "al spam no lo saluda");
    assert.deepEqual(await manda("120363000000000012@g.us", ANA, "hola gente"), { borrado: false, saludo: true, chiste: false }, "a un saludo común, sí");
    assert.deepEqual(await manda("120363000000000013@g.us", ANA, "dame admin"), { borrado: false, saludo: false, chiste: true }, "y el chiste, también");
    // The jokes are the fun's (.diversion, .modo compraventa turns it off).
    F.initDataDB({ chat: "120363000000000016@g.us", sender: ANA, senderJid: "", pushName: "Ana" });
    F.updateChat("120363000000000016@g.us", { diversion: 0 });
    assert.deepEqual(await manda("120363000000000016@g.us", ANA, "dame admin"), { borrado: false, saludo: false, chiste: false }, "con la diversión apagada, ni el chiste");
    F.addToBlacklist("59899000034@s.whatsapp.net", "estafa", "owner", "*", BETO);
    assert.deepEqual(await manda("120363000000000014@g.us", BETO, "holaa, ¿qué tal?"), { borrado: true, saludo: false, chiste: false }, "a quien saca la lista negra, ni el saludo");
    assert.deepEqual(await manda("120363000000000015@g.us", BETO, "dame admin"), { borrado: true, saludo: false, chiste: false }, "ni el chiste");
  } finally {
    console.error = errorReal;
    F.removeFromBlacklist("59899000034@s.whatsapp.net", "*");
  }
});

// Claudia's short-term memory gets each message as it comes, whatever the hooks before her chat send. A "#vendo" waits
// for its confirmation to go out (one bot message every so often in each chat, lib/ritmo.js), and the question about it
// that came right after was answered without it, and stored before it. The hooks are the real ones that write that
// memory or answer from it, found by their marks, and the marketplace's.
test("memoria corta: cada mensaje entra cuando llega, aunque los hooks de antes manden algo", async () => {
  cargados.plugins = Object.fromEntries(Object.entries(carpeta).filter(([archivo, p]) => typeof p?.before === "function" && (p.trasModeracion || p.alFinal || archivo === "_compraventa.js")));
  contextoChat.delete(GRUPO);
  const client = cliente({ turnos: true });
  await client.sendText(GRUPO, "(algo que Claudia acaba de mandar)"); // so the next send in this chat waits its turn
  const venta = llega(client, ANA, "#vendo bici rodado 26, $ 4.000, Pocitos");
  await esperar(50);
  const pregunta = llega(client, BETO, "claudia, ¿la bici que publicaron recién tiene cambios?");
  await Promise.all([venta.hecho, pregunta.hecho]);
  const contexto = prompts.at(-1).match(/Últimos mensajes del grupo[^\n]*\n([\s\S]*?)\n\n/)?.[1];
  assert.equal(contexto, "- Ana (recién): #vendo bici rodado 26, $ 4.000, Pocitos", "Claudia contesta sabiendo de la venta, y la pregunta va aparte");
  assert.deepEqual(
    contextoChat.get(GRUPO).map((x) => [x.nombre, x.id]),
    [["Ana", venta.id], ["Beto", pregunta.id], ["Claudia", contextoChat.get(GRUPO).at(-1).id]],
    "en el orden en que llegaron",
  );
});

// What isn't text gets to her memory too, by its mark (lib/adjuntos.js), with whom it answers: off the message as
// Baileys hands it over, through the serializer (m.quoted, the caption as m.text). A photo used to leave nothing unless
// it had a caption, which stayed as loose text; a sticker or somebody's voice note, nothing at all.
test("memoria corta: una foto que responde a alguien, un sticker y un audio llegan a su hilo por su marca", async () => {
  cargados.plugins = Object.fromEntries(Object.entries(carpeta).filter(([, p]) => typeof p?.before === "function" && (p.trasModeracion || p.alFinal)));
  // A group of its own: she answers once every 20 s in each, and what she says here mustn't hold up another test's.
  const grupo = "120363000000000031@g.us";
  const client = cliente();
  const entra = async (sender, message) => {
    const id = `ABCDEF${String(++numero).padStart(6, "0")}`;
    // Stamped a second ahead, which the memory takes as now: WhatsApp's stamp is in whole seconds.
    await handleMessage.call(client, { key: { remoteJid: grupo, fromMe: false, id, participant: sender }, message, messageTimestamp: Math.floor(Date.now() / 1000) + 1, pushName: sender === ANA ? "Ana" : "Beto", _upsertType: "notify", _llegada: Date.now() });
    return id;
  };
  const pregunta = await entra(ANA, { conversation: "¿alguien tiene una foto del asado?" });
  await entra(BETO, { imageMessage: { caption: "acá va", contextInfo: { stanzaId: pregunta, participant: ANA, quotedMessage: { conversation: "¿alguien tiene una foto del asado?" } } } });
  await entra(BETO, { imageMessage: { mimetype: "image/jpeg" } });
  await entra(ANA, { stickerMessage: { fileSha256: Buffer.alloc(32, 9), fileLength: 1000 } });
  // A sticker with sound comes wrapped (Baileys 7.2.1 on), and whom it answers is inside: a sticker all the same.
  const conSonido = { fileSha256: Buffer.alloc(32, 8), fileLength: 1000, audioMessage: { seconds: 5, fileSha256: Buffer.alloc(32, 7) } };
  await entra(BETO, { audioStickerMessage: { message: { stickerMessage: { ...conSonido, contextInfo: { stanzaId: pregunta, participant: ANA, quotedMessage: { conversation: "¿alguien tiene una foto del asado?" } } } } } });
  await entra(ANA, { audioMessage: { seconds: 72, ptt: true } });
  await entra(BETO, { documentWithCaptionMessage: { message: { documentMessage: { fileName: "lista.pdf", caption: "lo que falta comprar" } } } });
  await carpeta["_stickers-grupo.js"].enCurso; // the sticker's own hook, which downloads it, is done
  assert.deepEqual(
    contextoChat.get(grupo).map((x) => [x.nombre, x.texto, x.citaId, x.citaA]),
    [
      ["Ana", "¿alguien tiene una foto del asado?", undefined, undefined],
      ["Beto", "📷 (foto) acá va", pregunta, "Ana"],
      ["Beto", "📷 (foto)", undefined, undefined],
      ["Ana", "💟 (sticker)", undefined, undefined],
      ["Beto", "💟 (sticker con sonido)", pregunta, "Ana"],
      ["Ana", "🎤 (audio de 1:12)", undefined, undefined],
      ["Beto", "📎 (archivo: lista.pdf) lo que falta comprar", undefined, undefined],
    ],
  );
  assert.equal(contextoChat.get(grupo)[3].sha, "09".repeat(32));
  assert.equal(contextoChat.get(grupo)[4].sha, "08".repeat(32), "el del sticker, no el de su sonido");
  assert.deepEqual([3, 4].map((i) => contextoChat.get(grupo)[i].sonido), [undefined, "07".repeat(32)], "que va aparte");

  prompts.length = 0;
  await entra(ANA, { conversation: "claudia, ¿viste todo lo que mandaron?" });
  const hilo = prompts.at(-1).match(/Últimos mensajes del grupo[^\n]*\n([\s\S]*?)\n\n/)?.[1];
  assert.deepEqual(hilo?.split("\n"), [
    "- Ana (recién): ¿alguien tiene una foto del asado?",
    "- Beto (recién, respondiendo a Ana): 📷 (foto) acá va",
    "- Beto (recién): 📷 (foto)",
    "- Ana (recién): 💟 (sticker)",
    "- Beto (recién, respondiendo a Ana: «¿alguien tiene una foto del asado?»): 💟 (sticker con sonido)",
    "- Ana (recién): 🎤 (audio de 1:12)",
    "- Beto (recién): 📎 (archivo: lista.pdf) lo que falta comprar",
  ]);
  assert.match(prompts.at(-1), /Lo que empieza con un emoji y un paréntesis, como «📷 \(foto\)», es algo que mandaron y no es texto/);
  assert.match(prompts.at(-1), /\n\nAhora es [a-záé]+ \d+ de [a-z]+ de \d{4}, \d\d:\d\d\.\n\n/);
});

// .id (plugins/owner-get-user-data.js) is for every admin: the group's WhatsApp admins, the bot's (.adminbot) and the
// owner. A moderator, or anyone else, gets the admins-only notice. A group of its own, where Ana is admin: GRUPO's
// participant list is already cached.
test(".id: lo usan los admins de WhatsApp y del bot y el owner; un moderador y el resto, no", async () => {
  const OTRO = "120363000000000002@g.us";
  const [CARLA, DANI, DUENO] = ["300000000000004@lid", "300000000000005@lid", "300000000000006@lid"];
  const nombres = { [ANA]: "Ana", [BETO]: "Beto", [CARLA]: "Carla", [DANI]: "Dani", [DUENO]: "Dueño" };
  cargados.plugins = { "owner-get-user-data.js": carpeta["owner-get-user-data.js"] };
  const client = cliente();
  client.groupMetadata = async (id) => ({ id, subject: "Otro", participants: [{ id: ANA, admin: "admin" }, ...[BETO, CARLA, DANI, DUENO].map((p) => ({ id: p, admin: null })), { id: BOT, admin: "admin" }] });
  F.setRolGrupo(OTRO, CARLA, "admin");
  F.setRolGrupo(OTRO, DANI, "mod");
  // The owner's message carries their number too (participantAlt): that's how handle-message recognizes the owner.
  const pide = async (sender, alt = null) => {
    globalThis.enviados = [];
    const key = { remoteJid: OTRO, fromMe: false, id: `ABCDEF${String(++numero).padStart(6, "0")}`, participant: sender, ...(alt && { participantAlt: alt }) };
    await handleMessage.call(client, { key, message: { conversation: ".id @300000000000003" }, messageTimestamp: Math.floor(Date.now() / 1000), pushName: nombres[sender], _upsertType: "notify", _llegada: Date.now() });
    return globalThis.enviados.map((e) => e.msg?.text).join("\n");
  };
  const datosDeBeto = /Nombre actual: Beto[\s\S]*Lid: 300000000000003@lid[\s\S]*Chat actual: 120363000000000002@g\.us/;
  assert.match(await pide(ANA), datosDeBeto, "un admin de WhatsApp");
  assert.match(await pide(CARLA), datosDeBeto, "un admin del bot");
  assert.match(await pide(DUENO, "59899111222@s.whatsapp.net"), datosDeBeto, "el owner");
  assert.equal(await pide(DANI), txt.onlyAdmin, "un moderador, no");
  assert.equal(await pide(BETO), txt.onlyAdmin, "ni alguien sin rol");
});

// .enlace and .link (plugins/grupo-link.js) give the group's invite link to anyone in the group: .redes already showed
// it to whoever asked, so asking for an admin here kept it from nobody. The bot still has to be an admin there, as it
// has to for .redes to show it. Groups of their own: GRUPO's participant list is already cached.
test(".enlace: el link de invitación es para cualquiera del grupo, y el bot tiene que ser admin para darlo", async () => {
  const [CON_EL_BOT_ADMIN, SIN_EL_BOT_ADMIN] = ["120363000000000081@g.us", "120363000000000083@g.us"];
  cargados.plugins = { "grupo-link.js": carpeta["grupo-link.js"] };
  const client = cliente();
  client.groupMetadata = async (id) => ({ id, subject: "Otro", participants: [{ id: ANA, admin: "admin" }, { id: BETO, admin: null }, { id: BOT, admin: id === CON_EL_BOT_ADMIN ? "admin" : null }] });
  const pedidos = [];
  client.groupInviteCode = async (chat) => (pedidos.push(chat), "CodigoDelGrupo");
  const pide = async (sender, texto, chat = CON_EL_BOT_ADMIN) => {
    globalThis.enviados = [];
    const key = { remoteJid: chat, fromMe: false, id: `ABCDEF${String(++numero).padStart(6, "0")}`, participant: sender };
    await handleMessage.call(client, { key, message: { conversation: texto }, messageTimestamp: Math.floor(Date.now() / 1000), pushName: sender === ANA ? "Ana" : "Beto", _upsertType: "notify", _llegada: Date.now() });
    return globalThis.enviados.map((e) => `${e.chat}: ${e.msg?.text}`).join("\n");
  };
  const elLink = `${CON_EL_BOT_ADMIN}: https://chat.whatsapp.com/CodigoDelGrupo`;
  assert.equal(await pide(BETO, ".enlace"), elLink, "alguien sin rol");
  assert.equal(await pide(BETO, ".link"), elLink, "con sus dos nombres");
  assert.equal(await pide(ANA, ".enlace"), elLink, "y un admin, como siempre");
  assert.deepEqual(pedidos, [CON_EL_BOT_ADMIN, CON_EL_BOT_ADMIN, CON_EL_BOT_ADMIN]);
  // Where the bot isn't an admin it says so, to an admin of the group too, and doesn't ask WhatsApp for the link.
  for (const quien of [BETO, ANA]) assert.equal(await pide(quien, ".enlace", SIN_EL_BOT_ADMIN), `${SIN_EL_BOT_ADMIN}: ${txt.botAdmin}`);
  assert.equal(pedidos.length, 3);
  // By private it's nobody's: there's no group to give the link of.
  globalThis.enviados = [];
  await handleMessage.call(client, { key: { remoteJid: BETO, fromMe: false, id: `ABCDEF${String(++numero).padStart(6, "0")}` }, message: { conversation: ".enlace" }, messageTimestamp: Math.floor(Date.now() / 1000), pushName: "Beto", _upsertType: "notify", _llegada: Date.now() });
  assert.equal(pedidos.length, 3);
  assert.deepEqual(globalThis.enviados.map((e) => e.msg?.text), [txt.onlyGroup]);
});

// All of .colmena is the owner's alone (plugins/colmena.js onlyOwner), even typed with a suborder that no longer
// exists (.colmena verbose off): the group's WhatsApp admin, one of the bot's, or anyone else gets the owner-only
// notice, and the plugin doesn't even run.
test(".colmena: solo el owner; ni un admin de WhatsApp, ni uno del bot, ni nadie más", async () => {
  // Ids no other test uses: what the bot sends in a group is counted by it (.enviados).
  const OTRO = "120363000000000101@g.us";
  const [CARLA, DUENO] = ["300000000000101@lid", "300000000000102@lid"];
  const nombres = { [ANA]: "Ana", [BETO]: "Beto", [CARLA]: "Carla", [DUENO]: "Dueño" };
  cargados.plugins = { "colmena.js": carpeta["colmena.js"] };
  const client = cliente();
  client.groupMetadata = async (id) => ({ id, subject: "Otro", participants: [{ id: ANA, admin: "superadmin" }, ...[BETO, CARLA, DUENO].map((p) => ({ id: p, admin: null })), { id: BOT, admin: "admin" }] });
  F.setRolGrupo(OTRO, CARLA, "admin");
  // The owner's message carries their number too (participantAlt), as in .id's.
  const pide = async (sender, alt = null) => {
    globalThis.enviados = [];
    const key = { remoteJid: OTRO, fromMe: false, id: `ABCDEF${String(++numero).padStart(6, "0")}`, participant: sender, ...(alt && { participantAlt: alt }) };
    await handleMessage.call(client, { key, message: { conversation: ".colmena verbose off" }, messageTimestamp: Math.floor(Date.now() / 1000), pushName: nombres[sender], _upsertType: "notify", _llegada: Date.now() });
    return globalThis.enviados.map((e) => e.msg?.text).join("\n");
  };
  assert.equal(await pide(ANA), txt.onlyOwner, "un admin de WhatsApp, no");
  assert.equal(await pide(CARLA), txt.onlyOwner, "un admin del bot, no");
  assert.equal(await pide(BETO), txt.onlyOwner, "ni alguien sin rol");
  assert.match(await pide(DUENO, "59899111222@s.whatsapp.net"), /^🐝 /, "el owner sí llega");
});

// Someone else's birthday (.cumple @persona, or .setcumple) is for every admin too, as .id: the group's WhatsApp
// admins, the bot's and the owner. A moderator, or anyone else, is told so, and the one noted stays; their own they
// note by either name. A group of its own.
test(".cumple @persona: lo anotan los admins de WhatsApp y del bot y el owner; un moderador y el resto, solo el suyo", async () => {
  const CUMPLES = "120363000000000061@g.us";
  const [CARLA, DANI, DUENO] = ["300000000000004@lid", "300000000000005@lid", "300000000000006@lid"];
  const nombres = { [ANA]: "Ana", [BETO]: "Beto", [CARLA]: "Carla", [DANI]: "Dani", [DUENO]: "Dueño" };
  cargados.plugins = { "cumple.js": carpeta["cumple.js"] };
  const client = cliente();
  client.groupMetadata = async (id) => ({ id, subject: "Cumples", participants: [{ id: ANA, admin: "admin" }, ...[BETO, CARLA, DANI, DUENO].map((p) => ({ id: p, admin: null })), { id: BOT, admin: "admin" }] });
  F.setRolGrupo(CUMPLES, CARLA, "admin");
  F.setRolGrupo(CUMPLES, DANI, "mod");
  // Beto's, as each one notes it. The owner's message carries their number too (participantAlt), as in .id's.
  const anota = async (sender, fecha, { alt = null, comando = ".setcumple" } = {}) => {
    globalThis.enviados = [];
    const key = { remoteJid: CUMPLES, fromMe: false, id: `ABCDEF${String(++numero).padStart(6, "0")}`, participant: sender, ...(alt && { participantAlt: alt }) };
    await handleMessage.call(client, { key, message: { conversation: `${comando} @300000000000003 ${fecha}` }, messageTimestamp: Math.floor(Date.now() / 1000), pushName: nombres[sender], _upsertType: "notify", _llegada: Date.now() });
    return globalThis.enviados.map((e) => e.msg?.text).join("\n");
  };
  const [deBeto, suyo] = ["🎂 Cambiado: @300000000000003 tenía anotado el ", "🎂 Cambiado: tenías anotado el "];
  assert.match(await anota(ANA, "14/03/1990"), /^🎂 Anotado: el cumple de @300000000000003 es el 14 de marzo de 1990\. /, "un admin de WhatsApp");
  assert.ok((await anota(CARLA, "15/04/1991")).startsWith(`${deBeto}14 de marzo de 1990 y ahora su cumple es el 15 de abril de 1991. `), "un admin del bot");
  assert.ok((await anota(DUENO, "16/05/1992", { alt: "59899111222@s.whatsapp.net", comando: ".cumple" })).startsWith(`${deBeto}15 de abril de 1991 y ahora su cumple es el 16 de mayo de 1992. `), "el owner");
  assert.deepEqual(F.getCumple(CUMPLES, BETO), { dia: 16, mes: 5, anio: 1992 });
  for (const comando of [".setcumple", ".cumple"]) assert.match(await anota(DANI, "17/06/1993", { comando }), /^❌ El cumple de otra persona lo anota o lo borra un admin\. /, `un moderador, no: ${comando}`);
  assert.deepEqual(F.getCumple(CUMPLES, BETO), { dia: 16, mes: 5, anio: 1992 }, "queda el que había");
  assert.ok((await anota(BETO, "18/07/1994")).startsWith(`${suyo}16 de mayo de 1992 y ahora tu cumple es el 18 de julio de 1994. `), "alguien sin rol, el suyo");
  assert.deepEqual(F.getCumple(CUMPLES, BETO), { dia: 18, mes: 7, anio: 1994 });
});

// What's about oneself, sent answering a message, as WhatsApp brings it (extendedTextMessage, with the message it
// answers). .genero and .misredes took Claudia for the person when it was hers they answered ("Esa soy yo"), and from
// someone who isn't an admin, whoever wrote it, and turned it down. Only an admin's .setcumple, .genero and .misredes
// borrar are for whoever wrote the message, .misredes alone shows theirs to anyone, and .cumple is always one's own.
test("respondiendo un mensaje, .cumple, .genero y .misredes son lo propio; un admin, con .setcumple y .genero, lo de quien lo escribió", async () => {
  const CHARLA = "120363000000000063@g.us";
  const [EMA, FEDE, GABI] = ["300000000000111@lid", "300000000000112@lid", "300000000000113@lid"];
  const nombres = { [EMA]: "Ema", [FEDE]: "Fede", [GABI]: "Gabi" };
  cargados.plugins = Object.fromEntries(["cumple.js", "genero.js", "misredes.js"].map((archivo) => [archivo, carpeta[archivo]]));
  const client = cliente();
  client.groupMetadata = async (id) => ({ id, subject: "Charla", participants: [{ id: EMA, admin: "admin" }, { id: FEDE, admin: null }, { id: GABI, admin: null }, { id: BOT, admin: "admin" }] });
  for (const quien of [EMA, FEDE, GABI]) F.initDataDB({ chat: CHARLA, sender: quien, senderJid: "", pushName: nombres[quien] });
  const { redesPersonaDe } = await import("../lib/redes-persona.js");
  const responde = async (sender, texto, citado) => {
    globalThis.enviados = [];
    const message = { extendedTextMessage: { text: texto, contextInfo: { stanzaId: "CITADO", participant: citado, quotedMessage: { conversation: "anoten lo suyo" } } } };
    await handleMessage.call(client, { key: { remoteJid: CHARLA, fromMe: false, id: `ABCDEF${String(++numero).padStart(6, "0")}`, participant: sender }, message, messageTimestamp: Math.floor(Date.now() / 1000), pushName: nombres[sender], _upsertType: "notify", _llegada: Date.now() });
    return globalThis.enviados.map((e) => e.msg?.text).join("\n");
  };
  const deQuien = (tiene) => [EMA, FEDE, GABI].filter(tiene).map((quien) => nombres[quien]);
  // [who writes, what, whose message it answers, whose it ends up being]
  const casos = [
    [EMA, ".cumple 20/05/1992", BOT, "Ema"],
    [EMA, ".cumple 20/05/1992", GABI, "Ema"],
    [EMA, ".setcumple 20/05/1992", GABI, "Gabi"],
    [FEDE, ".cumple 20/05/1992", GABI, "Fede"],
    [FEDE, ".setcumple 20/05/1992", BOT, "Fede"],
    [EMA, ".genero mujer", BOT, "Ema"],
    [EMA, ".genero mujer", GABI, "Gabi"],
    [FEDE, ".genero hombre", BOT, "Fede"],
    [FEDE, ".setgenero hombre", GABI, "Fede"],
    [EMA, ".misredes instagram @xuru", BOT, "Ema"],
    [EMA, ".misredes instagram @xuru", GABI, "Ema"],
    [FEDE, ".misredes instagram @xuru", GABI, "Fede"],
  ];
  for (const [quien, texto, citado, esperado] of casos) {
    const caso = `${nombres[quien]}, ${texto}, respondiendo a ${nombres[citado] || "Claudia"}`;
    const contesta = await responde(quien, texto, citado);
    const anotados = [deQuien((lid) => F.getCumple(CHARLA, lid)), deQuien((lid) => F.getUser(lid).genero), deQuien((lid) => redesPersonaDe(lid, CHARLA).instagram)].flat();
    assert.deepEqual(anotados, [esperado], `${caso}: ${contesta}`);
    for (const lid of [EMA, FEDE, GABI]) {
      F.borrarCumple(CHARLA, lid);
      F.updateUser(lid, { genero: "" });
      F.updateUserInGroup(lid, CHARLA, { redes: {} });
    }
  }
});

// .delcumple (plugins/cumple-del.js) is for the admins, as .setcumple: a moderator, or anyone else, gets the
// admins-only notice, and the birthday stays. A group of its own.
test(".delcumple: lo usan los admins de WhatsApp y del bot y el owner; un moderador y el resto, no", async () => {
  const CUMPLES = "120363000000000062@g.us";
  const [CARLA, DANI, DUENO] = ["300000000000004@lid", "300000000000005@lid", "300000000000006@lid"];
  const nombres = { [ANA]: "Ana", [BETO]: "Beto", [CARLA]: "Carla", [DANI]: "Dani", [DUENO]: "Dueño" };
  cargados.plugins = { "cumple-del.js": carpeta["cumple-del.js"] };
  const client = cliente();
  client.groupMetadata = async (id) => ({ id, subject: "Cumples", participants: [{ id: ANA, admin: "admin" }, ...[BETO, CARLA, DANI, DUENO].map((p) => ({ id: p, admin: null })), { id: BOT, admin: "admin" }] });
  F.setRolGrupo(CUMPLES, CARLA, "admin");
  F.setRolGrupo(CUMPLES, DANI, "mod");
  // Beto's, as each one deletes it. The owner's message carries their number too (participantAlt), as in .setcumple's.
  const borra = async (sender, alt = null) => {
    globalThis.enviados = [];
    const key = { remoteJid: CUMPLES, fromMe: false, id: `ABCDEF${String(++numero).padStart(6, "0")}`, participant: sender, ...(alt && { participantAlt: alt }) };
    await handleMessage.call(client, { key, message: { conversation: ".delcumple @300000000000003" }, messageTimestamp: Math.floor(Date.now() / 1000), pushName: nombres[sender], _upsertType: "notify", _llegada: Date.now() });
    return globalThis.enviados.map((e) => e.msg?.text).join("\n");
  };
  for (const [quien, alt, cual] of [[ANA, null, "un admin de WhatsApp"], [CARLA, null, "un admin del bot"], [DUENO, "59899111222@s.whatsapp.net", "el owner"]]) {
    F.setCumple(CUMPLES, BETO, 14, 3, 1990);
    assert.equal(await borra(quien, alt), "🗑️ Listo, borré el cumple de @300000000000003 (14 de marzo).", cual);
    assert.equal(F.getCumple(CUMPLES, BETO), null, cual);
  }
  F.setCumple(CUMPLES, BETO, 14, 3, 1990);
  assert.equal(await borra(DANI), txt.onlyAdmin, "un moderador, no");
  assert.equal(await borra(BETO), txt.onlyAdmin, "ni alguien sin rol, aunque sea el suyo");
  assert.deepEqual(F.getCumple(CUMPLES, BETO), { dia: 14, mes: 3, anio: 1990 }, "queda el que había");
});

// .modoadmin leaves the bot to the owner, the admins and the mods, but for .notagall and .sitagall (fueraDelModoAdmin):
// a preference about oneself, and with the mode on nobody else could get out of the calls to everyone, nor back in.
// Any other command from someone with no rank still gets nothing, and so does theirs if a plugin that doesn't stay
// outside shares it. A group of its own, with its row: updateChat writes only on a row that's there.
test(".modoadmin: .notagall y .sitagall le andan a cualquiera; el resto, solo a los admins y moderadores", async () => {
  const MODO = "120363000000000051@g.us";
  const HUGO = "300000000000071@lid";
  const corrieron = [];
  const espia = (cmd) => ({ cmd: [cmd], run: async () => corrieron.push(`.${cmd}`) });
  const client = cliente();
  client.groupMetadata = async (id) => ({ id, subject: "Modo admin", participants: [{ id: ANA, admin: "admin" }, ...[BETO, HUGO].map((p) => ({ id: p, admin: null })), { id: BOT, admin: "admin" }] });
  const nombres = { [ANA]: "Ana", [BETO]: "Beto", [HUGO]: "Hugo" };
  for (const [quien, nombre] of Object.entries(nombres)) F.initDataDB({ chat: MODO, sender: quien, senderJid: "", pushName: nombre });
  F.updateChat(MODO, { adminMode: 1 });
  F.setRolGrupo(MODO, HUGO, "mod");
  const { noRecibeLlamados } = await import("../lib/menciones-generales.js");
  // What the command ran and what the bot sent. Each one writes under their own name: the message renames whoever sends
  // it, everywhere, and with another name Ana wasn't Ana anymore for the test of .id that comes later.
  const pide = async (sender, texto) => {
    [globalThis.enviados, corrieron.length] = [[], 0];
    const key = { remoteJid: MODO, fromMe: false, id: `ABCDEF${String(++numero).padStart(6, "0")}`, participant: sender };
    await handleMessage.call(client, { key, message: { conversation: texto }, messageTimestamp: Math.floor(Date.now() / 1000), pushName: nombres[sender], _upsertType: "notify", _llegada: Date.now() });
    return [...corrieron, ...globalThis.enviados.map((e) => e.msg?.text)];
  };
  cargados.plugins = { "grupo-notagall.js": carpeta["grupo-notagall.js"], "espia.js": espia("probar") };
  assert.match((await pide(BETO, ".notagall")).join("\n"), /^🔕 Listo/, "alguien sin rol se sale");
  assert.equal(noRecibeLlamados(MODO, [BETO]), true);
  assert.match((await pide(BETO, ".sitagall")).join("\n"), /^🔔 Listo/, "y vuelve");
  assert.equal(noRecibeLlamados(MODO, [BETO]), false);
  assert.deepEqual(await pide(BETO, ".probar"), [], "otro comando, nada");
  assert.deepEqual(await pide(BETO, ".noexiste"), [], "ni el aviso de que no existe");
  assert.deepEqual(await pide(ANA, ".probar"), [".probar"], "un admin de WhatsApp, sí");
  assert.deepEqual(await pide(HUGO, ".probar"), [".probar"], "un moderador del bot, también");
  cargados.plugins["otro-notagall.js"] = espia("notagall");
  assert.deepEqual(await pide(BETO, ".notagall"), [], "con otro plugin del mismo comando que no se queda afuera, ninguno");
});

// A group that lists people by number (addressingMode "pn"): Baileys lists its participants by number (id), with the
// LID apart (lid), and a message brings the number in key.participant and, when the server sends it, the LID in
// participantAlt. Looking at the id alone, the bot didn't see itself as admin there (commands that need it refused, and
// the anti-link didn't act), nor a WhatsApp admin whose message brought their LID; and a bot moderator whose message
// brought only the number lost the role.
test("en un grupo que lista a la gente por número, el bot se ve admin y reconoce a los admins y a los roles", async () => {
  const PN = "120363000000000006@g.us";
  const gente = {
    admin: { jid: "59899000061@s.whatsapp.net", lid: "300000000000061@lid", nombre: "Admin" },
    mod: { jid: "59899000062@s.whatsapp.net", lid: "300000000000062@lid", nombre: "Mod" },
    miembro: { jid: "59899000063@s.whatsapp.net", lid: "300000000000063@lid", nombre: "Miembro" },
  };
  for (const p of Object.values(gente)) F.initDataDB({ chat: PN, sender: p.lid, senderJid: p.jid, pushName: p.nombre });
  F.setRolGrupo(PN, gente.mod.lid, "mod");
  const corrieron = [];
  cargados.plugins = {
    "owner-get-user-data.js": carpeta["owner-get-user-data.js"],
    "_all-anti-links.js": carpeta["_all-anti-links.js"],
    "espia-bot-admin.js": { cmd: ["necesitoadmin"], botAdmin: true, run: async () => corrieron.push(".necesitoadmin") },
    "espia-mod.js": { cmd: ["solomods"], onlyMod: true, run: async () => corrieron.push(".solomods") },
  };
  const client = cliente();
  client.groupMetadata = async (id) => ({
    id,
    subject: "Por número",
    addressingMode: "pn",
    participants: [
      { id: gente.admin.jid, lid: gente.admin.lid, admin: "superadmin" },
      { id: gente.mod.jid, lid: gente.mod.lid, admin: null },
      { id: gente.miembro.jid, lid: gente.miembro.lid, admin: null },
      { id: client.user.jid, lid: BOT, admin: "admin" },
    ],
  });
  const manda = async (quien, texto, { conLid = true } = {}) => {
    globalThis.enviados = [];
    corrieron.length = 0;
    const id = `ABCDEF${String(++numero).padStart(6, "0")}`;
    const key = { remoteJid: PN, fromMe: false, id, participant: quien.jid, ...(conLid && { participantAlt: quien.lid }), addressingMode: "pn" };
    await handleMessage.call(client, { key, message: { conversation: texto }, messageTimestamp: Math.floor(Date.now() / 1000), pushName: quien.nombre, _upsertType: "notify", _llegada: Date.now() });
    return { id, corrieron: [...corrieron], textos: globalThis.enviados.map((e) => e.msg?.text).filter(Boolean), borrados: globalThis.enviados.filter((e) => e.msg?.delete).map((e) => e.msg.delete.id) };
  };
  const errorReal = console.error;
  console.error = () => {};
  try {
    assert.match((await manda(gente.admin, ".id @59899000063")).textos.join("\n"), /Usuario: \+59899000063[\s\S]*Lid: 300000000000063@lid/, "el admin de WhatsApp, con su LID en el mensaje");
    assert.deepEqual((await manda(gente.miembro, ".necesitoadmin")).corrieron, [".necesitoadmin"], "Claudia se ve admin");
    F.updateChat(PN, { allAntiLinks: 1 });
    const link = await manda(gente.miembro, "miren https://sitio-prohibido.com");
    assert.deepEqual(link.borrados, [link.id], "y el anti-link actúa");
    F.updateChat(PN, { allAntiLinks: 0 });
    assert.deepEqual((await manda(gente.mod, ".solomods", { conLid: false })).corrieron, [".solomods"], "el moderador, con un mensaje que trae solo el número");
    assert.deepEqual((await manda(gente.mod, ".solomods")).corrieron, [".solomods"], "y con uno que trae la LID");
    assert.deepEqual((await manda(gente.miembro, ".solomods")).textos, [txt.onlyMod], "alguien sin rol, no");
  } finally {
    console.error = errorReal;
    F.updateChat(PN, { allAntiLinks: 0 });
  }
});

// An admin asks .id about the people in that group; only the owner, about anyone the bot knows. In a group of their own
// with the bot, an admin got the number behind a LID from any other group, or whose a number was.
test(".id: un admin, de la gente de su grupo; el owner, de cualquiera", async () => {
  const PROPIO = "120363000000000003@g.us"; // a group Eva made and added the bot to
  const SIN_LISTA = "120363000000000004@g.us"; // one whose member list didn't come
  const [EVA, FEDE, DUENO] = ["300000000000007@lid", "300000000000008@lid", "300000000000006@lid"];
  F.initDataDB({ chat: "120363000000000005@g.us", sender: FEDE, senderJid: "59899000008@s.whatsapp.net", pushName: "Fede" }); // in another group only
  cargados.plugins = { "owner-get-user-data.js": carpeta["owner-get-user-data.js"] };
  const client = cliente();
  client.groupMetadata = async (id) => {
    if (id === SIN_LISTA) throw new Error("rate-overlimit");
    return { id, subject: "Propio", participants: [{ id: EVA, admin: "superadmin" }, { id: ANA, admin: null }, { id: DUENO, admin: null }, { id: BOT, admin: "admin" }] };
  };
  F.setRolGrupo(SIN_LISTA, EVA, "admin");
  const pide = async (sender, texto, { chat = PROPIO, alt = null } = {}) => {
    globalThis.enviados = [];
    const key = { remoteJid: chat, fromMe: false, id: `ABCDEF${String(++numero).padStart(6, "0")}`, participant: sender, ...(alt && { participantAlt: alt }) };
    await handleMessage.call(client, { key, message: { conversation: texto }, messageTimestamp: Math.floor(Date.now() / 1000), pushName: sender === EVA ? "Eva" : "Dueño", _upsertType: "notify", _llegada: Date.now() });
    return globalThis.enviados.map((e) => e.msg?.text).join("\n");
  };
  const NO = "🆔 Solo puedo mostrarte el id de alguien de este grupo.";
  assert.equal(await pide(EVA, ".id @300000000000008"), NO, "la LID de alguien de otro grupo");
  assert.equal(await pide(EVA, ".id +598 99 000 008"), NO, "ni de quién es un número");
  assert.equal(await pide(EVA, ".id +598 99 000 077"), NO, "y lo mismo con un número que el bot no conoce: no dice cuál conoce");
  assert.match(await pide(EVA, ".id @300000000000002"), /Nombre actual: Ana[\s\S]*Lid: 300000000000002@lid/, "alguien de su grupo, sí");
  const errorReal = console.error;
  console.error = () => {};
  try {
    assert.equal(await pide(EVA, ".id @300000000000002", { chat: SIN_LISTA }), "No pude ver la lista de miembros del grupo; probá de nuevo en un rato.", "sin la lista del grupo, no adivina");
  } finally {
    console.error = errorReal;
  }
  const delDueno = { alt: "59899111222@s.whatsapp.net" };
  assert.match(await pide(DUENO, ".id @300000000000008", delDueno), /Usuario: \+59899000008[\s\S]*Nombre actual: Fede/, "el owner, de cualquiera");
  assert.match(await pide(DUENO, ".id +598 99 000 008", delDueno), /Nombre actual: Fede[\s\S]*Lid: 300000000000008@lid/);
});

// .enviados (plugins/owner-enviados.js) is for every admin, as .id: what the bot sent in their group, to WhatsApp's
// admins, the bot's and the owner, and the admins-only notice to a moderator or anyone else. What it sent everywhere
// names the other groups: with "todo" only the owner gets it, and from a private chat, where nobody else is an admin.
test(".enviados: lo de su grupo, a los admins de WhatsApp y del bot y al owner; lo de todos los grupos, solo al owner", async () => {
  const { claveDia } = await import("../lib/actividad.js");
  const [SUYO, AJENO] = ["120363000000000071@g.us", "120363000000000072@g.us"];
  const [CARLA, DANI, DUENO] = ["300000000000004@lid", "300000000000005@lid", "300000000000006@lid"];
  const nombres = { [ANA]: "Ana", [BETO]: "Beto", [CARLA]: "Carla", [DANI]: "Dani", [DUENO]: "Dueño" };
  const grupos = { [SUYO]: "El grupo de Ana", [AJENO]: "El grupo de al lado" };
  cargados.plugins = { "owner-enviados.js": carpeta["owner-enviados.js"] };
  const client = cliente();
  client.groupMetadata = async (id) => ({ id, subject: grupos[id], participants: [{ id: ANA, admin: "admin" }, ...[BETO, CARLA, DANI, DUENO].map((p) => ({ id: p, admin: null })), { id: BOT, admin: "admin" }] });
  F.setRolGrupo(SUYO, CARLA, "admin");
  F.setRolGrupo(SUYO, DANI, "mod");
  for (let i = 0; i < 3; i++) F.sumarEnvioBot(SUYO, claveDia(), 21, "texto");
  F.sumarEnvioBot(AJENO, claveDia(), 22, "texto");
  // In the group, or from a private chat (chat null): there the chat is the person. The owner's message carries their
  // number too, which is how handle-message recognizes the owner.
  const pide = async (sender, texto, { chat = SUYO, alt = null } = {}) => {
    globalThis.enviados = [];
    const id = `ABCDEF${String(++numero).padStart(6, "0")}`;
    const key = chat ? { remoteJid: chat, fromMe: false, id, participant: sender, ...(alt && { participantAlt: alt }) } : { remoteJid: sender, fromMe: false, id, ...(alt && { remoteJidAlt: alt }) };
    await handleMessage.call(client, { key, message: { conversation: texto }, messageTimestamp: Math.floor(Date.now() / 1000), pushName: nombres[sender], _upsertType: "notify", _llegada: Date.now() });
    return globalThis.enviados.map((e) => e.msg?.text).join("\n");
  };
  const delDueno = { alt: "59899111222@s.whatsapp.net" };
  const deSuGrupo = /^🤖 \*LO QUE MANDÉ EN ESTE GRUPO\*\n\nHoy: \*3\* mensajes/;
  const deTodos = /^🤖 \*LO QUE MANDÉ\*\n\nHoy: \*4\* mensajes[\s\S]*\n\*Dónde\*\nEl grupo de Ana: 3 · 75%\nEl grupo de al lado: 1 · 25%/;
  const SOLO_OWNER = "🤖 Lo de todos los grupos juntos es solo para el owner. Lo que mandé en un grupo lo ven sus admins ahí, con .enviados.";

  for (const [quien, cual, opciones] of [[ANA, "un admin de WhatsApp"], [CARLA, "un admin del bot"], [DUENO, "el owner", delDueno]]) {
    const texto = await pide(quien, ".enviados", opciones);
    assert.match(texto, deSuGrupo, cual);
    assert.doesNotMatch(texto, /al lado|Dónde/, `${cual}: de los otros grupos, nada`);
  }
  assert.equal(await pide(DANI, ".enviados"), txt.onlyAdmin, "un moderador, no");
  assert.equal(await pide(BETO, ".enviados"), txt.onlyAdmin, "ni alguien sin rol");

  assert.match(await pide(DUENO, ".enviados todo", delDueno), deTodos, "el owner, con todo");
  assert.match(await pide(DUENO, ".enviados", { chat: null, ...delDueno }), deTodos, "y por privado");
  assert.equal(await pide(ANA, ".enviados todo"), SOLO_OWNER, "un admin de WhatsApp, no");
  assert.equal(await pide(CARLA, ".enviados general"), SOLO_OWNER, "ni un admin del bot");
  assert.equal(await pide(DANI, ".enviados todo"), txt.onlyAdmin, "un moderador, lo de siempre");
  assert.equal(await pide(ANA, ".enviados", { chat: null }), txt.onlyAdmin, "y por privado nadie es admin");
});

// ---------- The anti-flood (.antiflood, plugins/_antiflood.js), from the message as Baileys hands it over ----------

const AVISO_FLOOD = (quien) => `🌊 @${quien.split("@")[0]}, aflojá un poco: mandaste 8 mensajes en 10 segundos y así no se puede seguir la charla. No borro nada, pero si seguís así lo próximo es una advertencia.`;

// A group of the test's own with the anti-flood on (its count is by group and person), and what sends a message there:
// "segundo" is when it was sent, counted from a moment 20 s back, in whole seconds as WhatsApp stamps them.
// Everyone by the name the rest of this file knows them by: a message brings its sender's name, and the bot keeps the
// last one it saw (syncUserInfo), which other tests read back (.id).
const NOMBRES_FLOOD = { [ANA]: "Ana", [BETO]: "Beto", [BOT]: "Claudia", "300000000000004@lid": "Carla", "300000000000006@lid": "Dueño" };
async function conAntiflood(grupo, { plugins = {}, gente = [ANA, BETO], admins = [] } = {}) {
  (await import("../lib/antiflood.js")).reiniciarAntiflood();
  carpeta["_antiflood.js"].enCurso = undefined; // not another test's step, should one have failed halfway
  cargados.plugins = { "_antiflood.js": carpeta["_antiflood.js"], ...plugins };
  const client = cliente();
  client.groupMetadata = async (id) => ({ id, subject: "Grupo", participants: [...gente.map((p) => ({ id: p, admin: admins.includes(p) ? "admin" : null })), { id: BOT, admin: "admin" }] });
  for (const quien of gente) F.initDataDB({ chat: grupo, sender: quien, senderJid: "", pushName: NOMBRES_FLOOD[quien] });
  F.updateChat(grupo, { antiFlood: 1 });
  const base = Math.floor(Date.now() / 1000) - 20;
  // Not a "hola": handle-message greets back the first one of a group, and that's a text of the bot's too.
  const manda = async (sender, { contenido = { conversation: "dale" }, segundo = 0, key = {} } = {}) => {
    const id = `FLOOD${String(++numero).padStart(6, "0")}`;
    await handleMessage.call(client, { key: { remoteJid: grupo, fromMe: false, id, participant: sender, ...key }, message: contenido, messageTimestamp: base + segundo, pushName: NOMBRES_FLOOD[sender], _upsertType: "notify", _llegada: Date.now() });
    await carpeta["_antiflood.js"].enCurso;
    return id;
  };
  const avisos = () => globalThis.enviados.map((e) => e.msg?.text).filter(Boolean);
  return { client, manda, avisos };
}

// An album is its cover and then each photo as a message of its own, pointing at the cover from its messageContextInfo.
// pushMessage takes that off the message, in place and before handle-message goes on (lib/wa-socket.js), so no hook
// ever saw it: handle-message reads it first. Without that, twelve photos were twelve messages, and sharing an album
// was a flood.
test("anti-flood: un álbum cuenta como un mensaje aunque pushMessage le saque la marca, y la copia HD de una foto no cuenta", async () => {
  const G = "120363000000000091@g.us";
  const { client, manda, avisos } = await conAntiflood(G);
  client.pushMessage = async (msg) => {
    if (msg.message) delete msg.message.messageContextInfo;
  };
  const asociado = (tipo, id) => ({ messageContextInfo: { messageAssociation: { associationType: tipo, parentMessageKey: { remoteJid: G, fromMe: false, id } } } });
  const tapa = await manda(ANA, { contenido: { albumMessage: { expectedImageCount: 12 } } });
  let unaFoto;
  for (let i = 0; i < 12; i++) unaFoto = await manda(ANA, { contenido: { imageMessage: { caption: "la playa" }, ...asociado(1, tapa) }, segundo: 1 });
  // The HD copy of a photo comes as a message too, wrapped, a piece of the photo (HD_IMAGE_DUAL_UPLOAD).
  for (let i = 0; i < 10; i++) await manda(ANA, { contenido: { associatedChildMessage: { message: { imageMessage: { caption: "la playa" }, ...asociado(10, unaFoto) } } }, segundo: 1 });
  assert.deepEqual(avisos(), [], "un álbum de doce fotos y diez copias en HD: un mensaje");
  for (let i = 0; i < 6; i++) await manda(ANA, { segundo: 2 });
  assert.deepEqual(avisos(), [], "el álbum y seis mensajes son siete");
  await manda(ANA, { segundo: 3 });
  assert.deepEqual(avisos(), [AVISO_FLOOD(ANA)]);
  assert.deepEqual(globalThis.enviados.at(-1), { chat: G, msg: { text: AVISO_FLOOD(ANA), mentions: [ANA] } });
});

// Nothing is deleted or marked: the eighth message is told about and goes on like any other, to the counters and to
// its command. And handle-message isn't held behind the notice.
test("anti-flood: el octavo mensaje avisa y sigue su camino: se cuenta y su comando corre", async () => {
  const G = "120363000000000092@g.us";
  const corridos = [];
  const vieron = [];
  const { manda, avisos } = await conAntiflood(G, {
    plugins: { "_messsage-count.js": carpeta["_messsage-count.js"], "mira.js": { before: async (m) => vieron.push(m.key.id) }, "espia.js": { cmd: ["espia"], run: async (m) => corridos.push(m.key.id) } },
  });
  const mandados = [];
  for (let i = 0; i < 7; i++) mandados.push(await manda(ANA, { segundo: i }));
  assert.deepEqual(avisos(), []);
  mandados.push(await manda(ANA, { contenido: { conversation: ".espia" }, segundo: 7 }));
  assert.deepEqual(avisos(), [AVISO_FLOOD(ANA)]);
  assert.deepEqual(corridos, [mandados[7]], "su comando corre");
  assert.deepEqual(vieron, mandados, "los otros hooks ven los ocho");
  assert.equal(F.getUser(ANA, G).inGroup[G].messageCount, 8, "y cuentan como mensajes");
  assert.deepEqual(globalThis.enviados.filter((e) => e.msg?.delete), [], "nada borrado");
  // Someone else's messages in the same group are their own count.
  for (let i = 0; i < 7; i++) await manda(BETO, { segundo: i });
  assert.deepEqual(avisos(), [AVISO_FLOOD(ANA)]);
});

// Who it leaves alone, by the roles handle-message works out: WhatsApp's admins, the bot's moderators, the owner by
// their number, and what the owner types from the bot's own phone (fromMe).
test("anti-flood: ni a un admin de WhatsApp, ni a un moderador del bot, ni al owner, ni a lo que sale del teléfono del bot; a los demás, aviso y advertencia", async () => {
  const G = "120363000000000093@g.us";
  const [CARLA, DUENO] = ["300000000000004@lid", "300000000000006@lid"];
  const { manda, avisos } = await conAntiflood(G, { gente: [ANA, BETO, CARLA, DUENO], admins: [ANA] });
  F.setRolGrupo(G, CARLA, "mod");
  const dieciseis = async (sender, key) => {
    for (let i = 0; i < 16; i++) await manda(sender, { segundo: i % 8, key });
  };
  await dieciseis(ANA);
  assert.deepEqual(avisos(), [], "un admin de WhatsApp");
  await dieciseis(CARLA);
  assert.deepEqual(avisos(), [], "un moderador del bot");
  await dieciseis(DUENO, { participantAlt: "59899111222@s.whatsapp.net" });
  assert.deepEqual(avisos(), [], "el owner");
  await dieciseis(BOT, { fromMe: true });
  assert.deepEqual(avisos(), [], "el owner, desde el teléfono del bot");
  // Whoever has no role: the notice at the eighth, and at the next eight, sent once it was out, the warning.
  for (let i = 0; i < 8; i++) await manda(BETO, { segundo: i });
  assert.deepEqual(avisos(), [AVISO_FLOOD(BETO)], "y a quien no tiene ningún rol, sí");
  assert.equal(F.advertenciasDe(BETO, G), 0);
  for (let i = 0; i < 8; i++) await manda(BETO, { segundo: 8 + i });
  assert.deepEqual(avisos(), [AVISO_FLOOD(BETO), txt.advertirSuccess(BETO, "flood: 8 mensajes en 10 segundos, después del aviso", 1, 3)], "y si sigue, la advertencia");
  assert.equal(F.advertenciasDe(BETO, G), 1);
  assert.deepEqual(globalThis.enviados.at(-1).msg.mentions, [BETO]);
});

// After a reconnection what was said meanwhile arrives all at once: counted by when it arrived, any busy minute was a
// flood. It goes by when each message was sent, and what's over a minute old never gets to a hook.
test("anti-flood: una tanda atrasada se mide por la hora de cada mensaje, y lo de más de un minuto no cuenta", async () => {
  const G = "120363000000000094@g.us";
  const { manda, avisos } = await conAntiflood(G);
  // Eight messages sent over 35 s, between 50 and 15 s ago, handled one after another right now.
  for (let i = 0; i < 8; i++) await manda(ANA, { segundo: -30 + i * 5 });
  assert.deepEqual(avisos(), [], "ocho mensajes en 35 segundos no son un flood, lleguen como lleguen");
  // Eight from 70 s ago: too old for the hooks (handle-message.js), so they aren't part of anything.
  for (let i = 0; i < 8; i++) await manda(BETO, { segundo: -50 });
  for (let i = 0; i < 7; i++) await manda(BETO, { segundo: 10 });
  assert.deepEqual(avisos(), []);
  await manda(BETO, { segundo: 11 });
  assert.deepEqual(avisos(), [AVISO_FLOOD(BETO)]);
});

// The greeting goes out right after the moderation, before the other hooks: Claudia's answer to the same "hola claudia"
// comes after it.
test("el saludo sale antes que la respuesta de Claudia al mismo mensaje", async () => {
  const client = cliente();
  cargados.plugins = Object.fromEntries(Object.entries(carpeta).filter(([, p]) => typeof p?.before === "function" && (p.trasModeracion || p.alFinal)));
  const grupo = "120363000000000916@g.us"; // a group of its own, never heard before: the greeting only answers a hello that breaks a silence
  F.initDataDB({ chat: grupo, sender: ANA, senderJid: "", pushName: "Ana" });
  globalThis.enviados = [];
  await handleMessage.call(client, { key: { remoteJid: grupo, fromMe: false, id: "ABCDEF999016", participant: ANA }, message: { conversation: "hola claudia, ¿cómo andás?" }, messageTimestamp: Math.floor(Date.now() / 1000), pushName: "Ana", _upsertType: "notify", _llegada: Date.now() });
  await esperar(50);
  const textos = globalThis.enviados.map((e) => e.msg?.text).filter(Boolean);
  const saludo = textos.findIndex((t) => /^(¡Buenas! ¿Todo en orden por acá\?|Holaaa, ¿cómo andamos\?|¡Buenas buenas! ¿Qué se cuenta\?|¡Hola grupo!)$/.test(t));
  const claudia = textos.indexOf("Ni idea, preguntale a quien la publicó");
  assert.ok(saludo >= 0 && claudia > saludo, JSON.stringify(textos));
});

// A message that doesn't get to the hooks is a sign of life for .inactivos all the same: one that came late (the bot
// was offline, or reconnecting), and one from someone silenced, deleted on arrival. Whoever was warned and wrote within
// the 3 days stayed warned, and .k inactivos could remove them.
test("un mensaje atrasado, de alguien silenciado o un comando de cuando el bot estaba apagado le levanta el aviso de .inactivos", async () => {
  const client = cliente();
  cargados.plugins = { "_messsage-count.js": carpeta["_messsage-count.js"] };
  const [CARLA, DANI, FEDE] = ["300000000000004@lid", "300000000000005@lid", "300000000000006@lid"];
  for (const [quien, nombre] of [[CARLA, "Carla"], [DANI, "Dani"], [FEDE, "Fede"]]) F.initDataDB({ chat: GRUPO, sender: quien, senderJid: "", pushName: nombre });
  for (const quien of [CARLA, DANI, FEDE]) F.marcarAvisoInactivo(GRUPO, [quien], Date.now() - 24 * 60 * 60 * 1000);
  F.getUser(CARLA, GRUPO);
  F.updateUserInGroup(CARLA, GRUPO, { mute: true });
  const enviado = Math.floor(Date.now() / 1000) - 90; // sent while the bot was offline
  const comando = Math.floor(Date.now() / 1000) - 30;
  try {
    await llega(client, CARLA, "perdón, acá estoy").hecho;
    await handleMessage.call(client, { key: { remoteJid: GRUPO, fromMe: false, id: "ABCDEF999001", participant: DANI }, message: { conversation: "acá estoy" }, messageTimestamp: enviado, pushName: "Dani", _upsertType: "notify", _llegada: Date.now() });
    // A command from while it was offline comes as "append", and the bot doesn't answer it.
    await handleMessage.call(client, { key: { remoteJid: GRUPO, fromMe: false, id: "ABCDEF999002", participant: FEDE }, message: { conversation: ".perfil" }, messageTimestamp: comando, pushName: "Fede", _upsertType: "append", _llegada: Date.now() });
  } finally {
    F.updateUserInGroup(CARLA, GRUPO, { mute: false });
  }
  const filas = new Map(F.presenciaDelGrupo(GRUPO).map((r) => [r.usuario, r]));
  assert.deepEqual([CARLA, DANI, FEDE].filter((quien) => filas.get(quien)?.avisado), []);
  assert.deepEqual([filas.get(DANI).ultimo_mensaje, filas.get(FEDE).ultimo_mensaje], [enviado * 1000, comando * 1000], "con la hora en que lo mandaron");
  assert.ok(globalThis.enviados.some((e) => e.msg?.delete), "a Carla le borró el mensaje igual");
});

// What the moderation deletes reaches no counter, but whoever sent it wrote: someone warned who answered "acá estoy"
// with a banned link stayed warned, and could be removed. Without the "Volvió": that would quote what was deleted.
test("lo que borra la moderación le levanta el aviso de .inactivos, sin sumar mensajes", async () => {
  const client = cliente();
  cargados.plugins = { "_all-anti-links.js": carpeta["_all-anti-links.js"], "_messsage-count.js": carpeta["_messsage-count.js"] };
  const grupo = "120363000000000026@g.us";
  const GABI = "300000000000010@lid";
  F.initDataDB({ chat: grupo, sender: GABI, senderJid: "", pushName: "Gabi" });
  F.marcarAvisoInactivo(grupo, [GABI], Date.now() - 24 * 60 * 60 * 1000);
  F.updateChat(grupo, { allAntiLinks: 1 });
  globalThis.enviados = [];
  const id = "ABCDEF999448";
  await handleMessage.call(client, { key: { remoteJid: grupo, fromMe: false, id, participant: GABI }, message: { conversation: "acá estoy! miren esto www.ejemplo.com.uy" }, messageTimestamp: Math.floor(Date.now() / 1000), pushName: "Gabi", _upsertType: "notify", _llegada: Date.now() });
  await esperar(20);
  assert.ok(globalThis.enviados.some((e) => e.msg?.delete?.id === id), "lo borró");
  assert.deepEqual(F.presenciaDelGrupo(grupo).filter((r) => r.avisado).map((r) => r.usuario), []);
  assert.equal(F.getUser(GABI).inGroup?.[grupo]?.messageCount || 0, 0, "no cuenta como mensaje");
  assert.ok(!globalThis.enviados.some((e) => /Volvió/.test(e.msg?.text || "")), "sin «Volvió»");
});

// A number may have an old row keyed by itself besides the one with the LID. getUser by number found the old one, and
// updateUser by number wrote to both: a message that came with only the number (in a group listed by number, without
// the LID alongside, or in private) copied the old row over the one with the LID, and the person lost their warnings,
// their silence and their .afk in every group. The muted one's message wasn't deleted either.
test("un mensaje que llega solo con el número no le pisa a nadie lo que tiene en sus grupos", async () => {
  const client = cliente();
  cargados.plugins = { "_messsage-count.js": carpeta["_messsage-count.js"] };
  const [grupo, otro] = ["120363000000000021@g.us", "120363000000000022@g.us"];
  const [PN, LID] = ["59899000444@s.whatsapp.net", "300000000000444@lid"];
  client.groupMetadata = async (id) => ({ id, subject: "Grupo", addressingMode: "pn", participants: [{ id: PN, admin: null }, { id: "59800000001@s.whatsapp.net", lid: BOT, admin: "admin" }] });
  const enGrupos = { [grupo]: { afk: Date.now() - 1000, afkReason: "de viaje", mute: true, warn: 2, messageCount: 80, desde: 1 }, [otro]: { afk: -1, mute: false, warn: 1, messageCount: 30, desde: 1 } };
  db.prepare("INSERT INTO users (lid, jid, pushName, timestamp) VALUES (?, ?, ?, ?)").run(PN, PN, "Dani", 1); // the old row, keyed by the number
  db.prepare("INSERT INTO users (lid, jid, pushName, timestamp, inGroup) VALUES (?, ?, ?, ?, ?)").run(LID, PN, "Dani", 2, JSON.stringify(enGrupos));
  globalThis.enviados = [];
  const llegaDe = (remoteJid, participant, id) => handleMessage.call(client, { key: { remoteJid, fromMe: false, id, participant }, message: { conversation: "hola, perdón la demora" }, messageTimestamp: Math.floor(Date.now() / 1000), pushName: "Dani", _upsertType: "notify", _llegada: Date.now() });
  await llegaDe(grupo, PN, "ABCDEF999444");
  await llegaDe(PN, undefined, "ABCDEF999445");
  const { inGroup } = F.getUser(LID);
  assert.deepEqual([inGroup[grupo], inGroup[otro]], [enGrupos[grupo], enGrupos[otro]]);
  assert.ok(globalThis.enviados.some((e) => e.msg?.delete), "y al silenciado le borró el mensaje");
});

// What the bot couldn't decrypt comes from Baileys as a CIPHERTEXT stub: who sent it and when, but no message (a
// broken session with that person, or the group's keys missing after relinking). To .inactivos they stayed silent, and
// could be removed having written.
test("un mensaje que el bot no pudo descifrar le levanta el aviso de .inactivos, llegue en vivo o atrasado", async () => {
  const client = cliente();
  cargados.plugins = { "_messsage-count.js": carpeta["_messsage-count.js"] };
  const grupo = "120363000000000023@g.us";
  const [EVA, GABI] = ["300000000000009@lid", "300000000000010@lid"];
  for (const [quien, nombre] of [[EVA, "Eva"], [GABI, "Gabi"]]) F.initDataDB({ chat: grupo, sender: quien, senderJid: "", pushName: nombre });
  for (const quien of [EVA, GABI]) F.marcarAvisoInactivo(grupo, [quien], Date.now() - 24 * 60 * 60 * 1000);
  const indescifrable = (quien, id, enviado) => handleMessage.call(client, { key: { remoteJid: grupo, fromMe: false, id, participant: quien }, messageStubType: 2, messageStubParameters: ["Bad MAC"], messageTimestamp: enviado, _upsertType: "notify", _llegada: Date.now() });
  globalThis.enviados = [];
  await indescifrable(EVA, "ABCDEF999446", Math.floor(Date.now() / 1000));
  await indescifrable(GABI, "ABCDEF999447", Math.floor(Date.now() / 1000) - 90); // sent while the bot was offline
  assert.deepEqual(F.presenciaDelGrupo(grupo).filter((r) => r.avisado).map((r) => r.usuario), []);
  assert.deepEqual(globalThis.enviados, [], "sin «Volvió» ni monedas: por lo que se sabe, pudo ser una reacción");
});

// The group's notice that it was closed or opened (GROUP_CHANGE_ANNOUNCE) is noted with the time it happened, even when
// it arrives late: .inactivos doesn't count the time it was closed, since only the admins could write then. Three weeks
// closed looked like three weeks of silence: everyone was tagged the day it opened, and whoever had been warned right
// before it closed could be removed without having been able to write.
test("el aviso de que el grupo se cerró o se abrió cuenta para .inactivos, aunque llegue atrasado", async () => {
  const client = cliente();
  cargados.plugins = {};
  const I = await import("../lib/inactivos.js");
  const DIA = 24 * 60 * 60 * 1000;
  const ahora = Date.now();
  const [EVA, GABI] = ["300000000000009@lid", "300000000000010@lid"];
  const participants = [{ id: EVA, admin: null }, { id: GABI, admin: null }, { id: BOT, admin: "admin" }];
  const aviso = (grupo, cerrado, cuando) => handleMessage.call(client, { key: { remoteJid: grupo, fromMe: false, id: `ABCDEF${cuando}`, participant: ANA }, messageStubType: 26, messageStubParameters: [cerrado ? "on" : "off"], messageTimestamp: Math.floor(cuando / 1000), _upsertType: "append", _llegada: Date.now() });

  // Eva was warned and the group was closed right after; Gabi wrote just before. It opened a minute ago, and both
  // notices arrive now, with the bot back from being offline.
  const grupo = "120363000000000024@g.us";
  F.registrarMensajeGrupo(grupo, [ANA], ahora - 60 * DIA); // the bot keeps track of the group since 60 days ago
  F.registrarMensajeGrupo(grupo, [EVA], ahora - 30 * DIA);
  F.registrarMensajeGrupo(grupo, [GABI], ahora - 21 * DIA);
  F.marcarAvisoInactivo(grupo, [EVA], ahora - 21 * DIA);
  await aviso(grupo, true, ahora - 20.5 * DIA);
  await aviso(grupo, false, ahora - 60 * 1000);
  const { listos, enPlazo } = I.paraSacar(grupo, participants, client, ahora);
  assert.deepEqual([listos, enPlazo.map((e) => e.participante.id)], [[], [EVA]], "a Eva le queda casi todo el plazo");
  assert.deepEqual(I.inactivosDe(grupo, participants, client, { ahora }), [], "nadie estuvo callado 15 días con el grupo abierto");

  // A group it keeps track of since 16 days ago, closed for 5 of them: it doesn't know yet, and says so.
  const nuevo = "120363000000000025@g.us";
  F.registrarMensajeGrupo(nuevo, [ANA], ahora - 16 * DIA);
  await aviso(nuevo, true, ahora - 10 * DIA);
  await aviso(nuevo, false, ahora - 5 * DIA);
  globalThis.enviados = [];
  await I.avisarInactivos(client, { chat: nuevo, sender: ANA, isGroup: true }, participants, { ahora });
  assert.equal(globalThis.enviados.at(-1).msg.text, "Todavía no sé quién no escribe hace 15 días: empecé a anotar quién escribe en este grupo hace 16 días, y el tiempo que estuvo cerrado no cuenta. Probá en 4 días.");
});

// A recycled number: N was A's, A moved to N2, and N is B's now. The number a message brings along with the LID is the
// one in use, and it stops being anyone else's: A's row kept N, so "the row of N" was A's whenever A wrote last, and a
// message from B that came with only the number was deleted for A's silence, and gave A B's name.
test("con un número reciclado, lo de cada uno queda con cada uno", async () => {
  const client = cliente();
  cargados.plugins = { "_messsage-count.js": carpeta["_messsage-count.js"] };
  const grupo = "120363000000000027@g.us";
  const [A, B] = ["300000000000031@lid", "300000000000032@lid"];
  const [N, N2] = ["59899000731@s.whatsapp.net", "59899000732@s.whatsapp.net"];
  client.groupMetadata = async (id) => ({ id, subject: "Grupo", participants: [{ id: A, admin: null }, { id: B, admin: null }, { id: BOT, admin: "admin" }] });
  let n = 0;
  const llegaDe = async (participant, participantAlt, pushName) => {
    await handleMessage.call(client, { key: { remoteJid: grupo, fromMe: false, id: `ABCDEF9997${++n}`, participant, ...(participantAlt ? { participantAlt } : {}) }, message: { conversation: "hola" }, messageTimestamp: Math.floor(Date.now() / 1000), pushName, _upsertType: "notify", _llegada: Date.now() });
    await esperar(5); // each one stamped apart (FILA_DEL_NUMERO goes by the last one)
  };
  await llegaDe(A, N, "Ana");
  await llegaDe(B, N, "Beto"); // N is B's now
  await llegaDe(A, N2, "Ana"); // A, from the new number
  assert.deepEqual([F.jidDeLid(A), F.jidDeLid(B), F.lidDeNumero(N), F.lidDeNumero(N2)], [N2, N, B, A]);
  F.getUser(A, grupo);
  F.updateUserInGroup(A, grupo, { mute: true });
  globalThis.enviados = [];
  await llegaDe(N, null, "Beto"); // B, a message that came with only the number
  assert.ok(!globalThis.enviados.some((e) => e.msg?.delete), "el silencio de A no le borra el mensaje a B");
  assert.deepEqual([F.getUser(A).pushName, F.getUser(N).lid], ["Ana", B]);
});

// The two halves of that, each on its own: the number a message brings goes on the row (A, moving to N2 before B takes
// N, kept N), and it comes off the others' (A, writing last with only the LID, was "the row of N" again).
test("con un número reciclado, en otro orden, o con un mensaje que no trae el número", async () => {
  const client = cliente();
  cargados.plugins = {};
  const grupo = "120363000000000032@g.us";
  const [A, B, C, D] = ["300000000000033@lid", "300000000000034@lid", "300000000000035@lid", "300000000000036@lid"];
  const [N, N2, M] = ["59899000733@s.whatsapp.net", "59899000734@s.whatsapp.net", "59899000735@s.whatsapp.net"];
  let n = 0;
  const llegaDe = async (participant, participantAlt) => {
    await handleMessage.call(client, { key: { remoteJid: grupo, fromMe: false, id: `ABCDEF9998${++n}`, participant, ...(participantAlt ? { participantAlt } : {}) }, message: { conversation: "hola" }, messageTimestamp: Math.floor(Date.now() / 1000), pushName: "x", _upsertType: "notify", _llegada: Date.now() });
    await esperar(5); // each one stamped apart (FILA_DEL_NUMERO goes by the last one)
  };
  await llegaDe(A, N);
  await llegaDe(A, N2); // A moved to N2
  await llegaDe(B, N); // and N is B's now
  assert.deepEqual([F.jidDeLid(A), F.jidDeLid(B), F.lidDeNumero(N), F.lidDeNumero(N2)], [N2, N, B, A]);
  await llegaDe(C, M);
  await llegaDe(D, M); // M is D's now
  await llegaDe(C); // C writes last, with only the LID
  assert.deepEqual([F.jidDeLid(C), F.lidDeNumero(M)], [null, D]);
});

// Under the number too only what gets here before syncUserInfo notes it: a late message, or a command from while the
// bot was offline (lib/inactivos.js, delMensaje). The rest, the LID is enough: stamped on the number as well, a muted
// person's message or one the bot couldn't decrypt made the next owner of that number look active.
test("la presencia va bajo el número solo para lo que llega antes de anotarlo", async () => {
  const client = cliente();
  cargados.plugins = { "_messsage-count.js": carpeta["_messsage-count.js"] };
  const grupo = "120363000000000033@g.us";
  const gente = [1, 2, 3, 4, 5].map((i) => [`30000000000004${i}@lid`, `5989900074${i}@s.whatsapp.net`]);
  client.groupMetadata = async (id) => ({ id, subject: "Grupo", participants: [...gente.map(([lid]) => ({ id: lid, admin: null })), { id: BOT, admin: "admin" }] });
  let n = 0;
  const llegaDe = ([lid, numero], { atras = 0, texto = "hola", ...extra } = {}) =>
    handleMessage.call(client, { key: { remoteJid: grupo, fromMe: false, id: `ABCDEF9997${++n}${lid.slice(-3)}`, participant: lid, participantAlt: numero }, message: { conversation: texto }, messageTimestamp: Math.floor(Date.now() / 1000) - atras, pushName: "x", _upsertType: "notify", _llegada: Date.now(), ...extra });
  for (const persona of gente) await llegaDe(persona); // everyone's number noted
  db.prepare("DELETE FROM presencia_grupo WHERE chat = ?").run(grupo);
  const sellados = ([lid, numero]) => db.prepare("SELECT usuario FROM presencia_grupo WHERE chat = ? AND usuario IN (?, ?) AND ultimo_mensaje IS NOT NULL ORDER BY usuario").all(grupo, lid, numero).map((r) => r.usuario.split("@")[1]);
  await llegaDe(gente[0]);
  await llegaDe(gente[1], { atras: 120 }); // late
  await llegaDe(gente[2], { texto: ".menu", _upsertType: "append" }); // a command from while the bot was offline
  F.getUser(gente[3][0], grupo);
  F.updateUserInGroup(gente[3][0], grupo, { mute: true });
  await llegaDe(gente[3]); // muted
  await llegaDe(gente[4], { message: undefined, messageStubType: WAMessageStubType.CIPHERTEXT, messageStubParameters: ["No session"] }); // undecryptable
  assert.deepEqual(gente.map(sellados), [["lid"], ["lid", "s.whatsapp.net"], ["lid", "s.whatsapp.net"], ["lid"], ["lid"]]);
});

// Meta AI writes in a group as …@bot, neither a LID nor a number: m.sender comes out empty, and by "" getUser found
// someone with no number on record. Every answer went to that person's message count.
test("un mensaje de Meta AI no se le cuenta a nadie", async () => {
  const client = cliente();
  cargados.plugins = { "_messsage-count.js": carpeta["_messsage-count.js"] };
  const grupo = "120363000000000028@g.us";
  for (const id of ["ABCDEF999751", "ABCDEF999752"]) await handleMessage.call(client, { key: { remoteJid: grupo, fromMe: false, id, participant: "867051314767696@bot" }, message: { conversation: "Soy Meta AI, ¿en qué te ayudo?" }, messageTimestamp: Math.floor(Date.now() / 1000), pushName: "Meta AI", _upsertType: "notify", _llegada: Date.now() });
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM users WHERE inGroup LIKE ?").get(`%${grupo}%`).n, 0, "nadie tiene mensajes en el grupo");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM users WHERE lid = ''").get().n, 0, "ni una fila de nadie");
  assert.equal(F.getUser(""), null);
});

// A notice is keyed by whoever acted (Socket/messages-recv.js in Baileys: the notice's participant), and a join request
// may not name them: the one asking comes inside it. Without a sender handle-message cut it ahead of the hooks, and
// whoever was on the blacklist wasn't turned away (plugins/_detect-events.js). It leaves no row for anybody.
test("un pedido para entrar que llega sin autor pasa igual por los hooks, y la lista negra lo rechaza", async () => {
  const client = cliente();
  cargados.plugins = { "_detect-events.js": carpeta["_detect-events.js"] };
  const grupo = "120363000000000030@g.us";
  const [PIDE, PN] = ["300000000000051@lid", "59899000751@s.whatsapp.net"];
  F.addToBlacklist(PN, "estafa", "admin", grupo, PIDE);
  const rechazados = [];
  client.groupRequestParticipantsList = async () => [{ jid: PIDE, phone_number: PN }];
  client.groupRequestParticipantsUpdate = async (chat, ids, accion) => rechazados.push([chat, ids, accion]);
  const filas = db.prepare("SELECT COUNT(*) AS n FROM users").get().n;
  const errores = [];
  const errorReal = console.error;
  console.error = (...a) => errores.push(a);
  try {
    await handleMessage.call(client, { key: { remoteJid: grupo, fromMe: false, id: "ABCDEF999901" }, messageStubType: 172, messageStubParameters: [JSON.stringify({ lid: PIDE, pn: PN }), "created", "invite_link"], messageTimestamp: Math.floor(Date.now() / 1000), _upsertType: "append", _llegada: Date.now() });
  } finally {
    console.error = errorReal;
  }
  assert.deepEqual(rechazados, [[grupo, [PIDE], "reject"]]);
  assert.deepEqual(errores, [], "y nada se rompe por no tener autor");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM users").get().n, filas, "sin fila para nadie");
});

// A group notice keyed with the device ("…:12@lid"): Baileys takes it out of a message's key (Utils/process-message.js,
// cleanMessage) but not out of a notice's. With it the person was someone else, with a row of their own that took the
// number away from the real one: the owner, whose number it was, stopped being the owner.
test("un aviso del grupo con el dispositivo en la LID es de la misma persona", async () => {
  const client = cliente();
  cargados.plugins = {};
  const grupo = "120363000000000031@g.us";
  const OWNER = `${configuracion.owners[0]}@s.whatsapp.net`;
  const DUENO = "300000000000061@lid";
  const ahora = () => ({ messageTimestamp: Math.floor(Date.now() / 1000), _llegada: Date.now() });
  await handleMessage.call(client, { key: { remoteJid: grupo, fromMe: false, id: "ABCDEF999911", participant: DUENO, participantAlt: OWNER }, message: { conversation: "hola" }, pushName: "Dueño", _upsertType: "notify", ...ahora() });
  await handleMessage.call(client, { key: { remoteJid: grupo, fromMe: false, id: "ABCDEF999912", participant: "300000000000061:12@lid", participantAlt: "59899111222:12@s.whatsapp.net" }, messageStubType: 21, messageStubParameters: ["Nuevo nombre"], _upsertType: "append", ...ahora() });
  assert.deepEqual(db.prepare("SELECT lid, jid FROM users WHERE lid LIKE '300000000000061%'").all(), [{ lid: DUENO, jid: OWNER }]);
  assert.equal(F.esOwner(DUENO), true);
});

// An owner's powers by their LID alone go by what WhatsApp says has the owner's number: a row with the number isn't
// enough, since it may have kept it from before.
test("un mensaje con solo la LID del owner tiene sus poderes una vez que WhatsApp lo confirma", async (t) => {
  const client = cliente();
  const vistos = [];
  cargados.plugins = { "quien.js": { cmd: ["quiensoy"], run: async (m, { isOwner }) => vistos.push(isOwner) } };
  const OWNER = `${configuracion.owners[0]}@s.whatsapp.net`;
  const DUENO = "300000000000063@lid";
  F.initDataDB({ chat: GRUPO, sender: DUENO, senderJid: OWNER, pushName: "Dueño" });
  const I = await import("../lib/identidad.js");
  t.after(() => I.ownersConfirmados.clear());
  await llega(client, DUENO, ".quiensoy").hecho;
  client.executeUSyncQuery = async (consulta) => ({ list: consulta.users.map((u) => ({ id: u.id, lid: u.id === OWNER ? DUENO : undefined })) });
  await I.confirmarOwners(client);
  await llega(client, DUENO, ".quiensoy").hecho;
  assert.deepEqual(vistos, [false, true]);
});

// Whoever writes from a number that moved on doesn't get the role of whoever had it before: with the message bringing
// only the number, and the database still having it on them, whom the group lists with another number by now, the one
// who has the number now was a moderator.
test("quien escribe desde un número que cambió de dueño no tiene el rol del que lo tenía", async () => {
  const PN = "120363000000000041@g.us";
  const [X, Y, VIEJO] = ["59899000081@s.whatsapp.net", "59899000082@s.whatsapp.net", "300000000000081@lid"];
  db.prepare("INSERT INTO users (lid, jid, pushName, timestamp) VALUES (?, ?, ?, ?)").run(VIEJO, X, "Viejo", 1);
  F.setRolGrupo(PN, VIEJO, "mod");
  const corrieron = [];
  cargados.plugins = { "espia-mod.js": { cmd: ["solomods"], onlyMod: true, run: async () => corrieron.push(".solomods") } };
  const client = cliente();
  client.groupMetadata = async (id) => ({ id, subject: "Por número", addressingMode: "pn", participants: [{ id: Y, lid: VIEJO, admin: null }, { id: X, admin: null }, { id: client.user.jid, lid: BOT, admin: "admin" }] });
  globalThis.enviados = [];
  const key = { remoteJid: PN, fromMe: false, id: `ABCDEF${String(++numero).padStart(6, "0")}`, participant: X, addressingMode: "pn" };
  await handleMessage.call(client, { key, message: { conversation: ".solomods" }, messageTimestamp: Math.floor(Date.now() / 1000), pushName: "Nuevo", _upsertType: "notify", _llegada: Date.now() });
  assert.deepEqual(corrieron, []);
  assert.deepEqual(globalThis.enviados.map((e) => e.msg?.text).filter(Boolean), [txt.onlyMod]);
});

// ---------- what came while the bot was down ----------
// A message that arrives more than 60 seconds late isn't answered, run or seen by any hook, but in a group it's part of
// what was said: it goes into Claudia's memory where it was said (lib/memoria-corta.js), unless the moderation, which
// never sees it, would have deleted it. Deletions and edits from back then apply all the same.
const TARDE = "120363000000000082@g.us";
const NOMBRES = { [ANA]: "Ana", [BETO]: "Beto" };
const ahoraS = () => Math.floor(Date.now() / 1000);
function tarde(client, sender, message, { hace = 300, chat = TARDE, upsert = "notify", messageTimestamp = ahoraS() - hace } = {}) {
  const id = `TARDE${String(++numero).padStart(6, "0")}`;
  const key = { remoteJid: chat, fromMe: false, id, ...(chat.endsWith("@g.us") && { participant: sender }) };
  return { id, hecho: handleMessage.call(client, { key, message, messageTimestamp, pushName: NOMBRES[sender] || "Alguien", _upsertType: upsert, _llegada: Date.now() }) };
}
const enLaMemoria = (chat = TARDE) => (contextoChat.get(chat) || []).map((e) => e.texto);

test("lo atrasado entra en la memoria con la hora en que se mandó, sin pasar por los hooks, sin contestarse ni correr", async () => {
  const oyeron = [];
  const corrieron = [];
  cargados.plugins = {
    "_memoria-corta.js": carpeta["_memoria-corta.js"],
    "zz-espia.js": { before: async (m) => oyeron.push(m.text) },
    "zz-perfil.js": { cmd: ["perfil"], run: async () => corrieron.push("perfil") },
  };
  const client = cliente();
  contextoChat.delete(TARDE);
  globalThis.enviados = [];
  await tarde(client, ANA, { conversation: "ya volviste?" }, { hace: 0 }).hecho;
  const enviado = ahoraS() - 300; // read once: a second ticking over before the check would move it
  const atrasado = tarde(client, BETO, { conversation: "lo que dije mientras no estabas" }, { messageTimestamp: enviado });
  await atrasado.hecho;
  // A command from while it was off comes as "append": into the memory as the command it was, and not run.
  await tarde(client, BETO, { conversation: ".perfil" }, { hace: 20, upsert: "append" }).hecho;
  assert.deepEqual(enLaMemoria(), ["lo que dije mientras no estabas", ".perfil", "ya volviste?"], "cada uno donde se dijo");
  const entrada = contextoChat.get(TARDE).find((e) => e.id === atrasado.id);
  assert.equal(entrada.fecha, enviado * 1000);
  assert.equal(entrada.nombre, "Beto");
  const { fueComando } = await import("../lib/comandos.js");
  assert.deepEqual(contextoChat.get(TARDE).map(fueComando), [false, true, false]);
  assert.deepEqual([oyeron, corrieron, globalThis.enviados.length], [["ya volviste?"], [], 0], "ningún hook lo vio, nada corrió, nada se mandó");
});

test("un borrado o una edición atrasados se aplican en la memoria; la edición de otro no", async () => {
  cargados.plugins = { "_memoria-corta.js": carpeta["_memoria-corta.js"] };
  const client = cliente();
  contextoChat.delete(TARDE);
  const borrar = tarde(client, ANA, { conversation: "esto lo voy a borrar" }, { hace: 0 });
  const editar = tarde(client, ANA, { conversation: "esto lo edito" }, { hace: 0 });
  await borrar.hecho;
  await editar.hecho;
  await tarde(client, ANA, { protocolMessage: { type: 0, key: { remoteJid: TARDE, fromMe: false, id: borrar.id, participant: ANA } } }).hecho;
  await tarde(client, BETO, { protocolMessage: { type: 14, key: { remoteJid: TARDE, fromMe: false, id: editar.id, participant: ANA }, editedMessage: { conversation: "lo que Beto quisiera" } } }).hecho;
  assert.deepEqual(enLaMemoria(), ["esto lo edito"], "lo borrado se fue, y la edición de otro no cuenta");
  await tarde(client, ANA, { protocolMessage: { type: 14, key: { remoteJid: TARDE, fromMe: false, id: editar.id, participant: ANA }, editedMessage: { conversation: "así queda" } } }).hecho;
  assert.deepEqual(enLaMemoria(), ["así queda"]);
});

test("lo atrasado que la moderación habría borrado no entra en la memoria, y tampoco se borra", async () => {
  cargados.plugins = { "_memoria-corta.js": carpeta["_memoria-corta.js"] };
  const client = cliente();
  contextoChat.delete(TARDE);
  const [CARLA, DANI] = ["300000000000084@lid", "300000000000085@lid"];
  for (const [quien, nombre] of [[CARLA, "Carla"], [DANI, "Dani"]]) F.initDataDB({ chat: TARDE, sender: quien, senderJid: "", pushName: nombre });
  F.getUser(CARLA, TARDE);
  F.updateUserInGroup(CARLA, TARDE, { mute: true });
  F.addToBlacklist("59899000085@s.whatsapp.net", "estafa", "owner", TARDE, DANI);
  globalThis.enviados = [];
  try {
    const diez = Array.from({ length: 10 }, (_, i) => `30000000000009${i}@lid`);
    for (const mensaje of [{ conversation: "miren esto https://sitio-prohibido.com/x" }, { conversation: "entren: chat.whatsapp.com/ABCDEFGH12" }, { conversation: "mi canal t.me/micanal" }, { conversation: "vean sitio.uy" }, { extendedTextMessage: { text: "vengan todos", contextInfo: { mentionedJid: diez } } }]) {
      await tarde(client, ANA, mensaje).hecho;
    }
    await tarde(client, CARLA, { conversation: "estoy silenciada" }).hecho;
    await tarde(client, DANI, { conversation: "estoy en la lista negra" }).hecho;
    await tarde(client, BETO, { conversation: "no.se si.no, hablemos de tiktok" }).hecho;
    assert.deepEqual(enLaMemoria(), ["no.se si.no, hablemos de tiktok"], "solo lo que ninguna moderación habría tocado");
    assert.equal(globalThis.enviados.length, 0, "no borró ni avisó nada: eso, para lo que llega a tiempo");
  } finally {
    F.updateUserInGroup(CARLA, TARDE, { mute: false });
    F.removeFromBlacklist("59899000085@s.whatsapp.net", TARDE);
  }
});

test("lo atrasado de un privado no se guarda, pero un borrado atrasado sí se aplica", async () => {
  cargados.plugins = { "_memoria-corta.js": carpeta["_memoria-corta.js"] };
  const client = cliente();
  const privado = ANA;
  contextoChat.delete(privado);
  const dicho = tarde(client, ANA, { conversation: "hola Claudia" }, { chat: privado, hace: 0 });
  await dicho.hecho;
  await tarde(client, ANA, { conversation: "¿estás?" }, { chat: privado }).hecho;
  assert.deepEqual(enLaMemoria(privado), ["hola Claudia"]);
  await tarde(client, ANA, { protocolMessage: { type: 0, key: { remoteJid: privado, fromMe: false, id: dicho.id } } }, { chat: privado }).hecho;
  assert.deepEqual(enLaMemoria(privado), []);
});

test("lo que borra alguien silenciado igual sale de la memoria", async () => {
  cargados.plugins = { "_memoria-corta.js": carpeta["_memoria-corta.js"] };
  const client = cliente();
  contextoChat.delete(TARDE);
  const EMA = "300000000000086@lid";
  F.initDataDB({ chat: TARDE, sender: EMA, senderJid: "", pushName: "Ema" });
  const dicho = tarde(client, EMA, { conversation: "algo que después borro" }, { hace: 0 });
  await dicho.hecho;
  assert.deepEqual(enLaMemoria(), ["algo que después borro"]);
  F.getUser(EMA, TARDE);
  F.updateUserInGroup(EMA, TARDE, { mute: true });
  try {
    await tarde(client, EMA, { protocolMessage: { type: 0, key: { remoteJid: TARDE, fromMe: false, id: dicho.id, participant: EMA } } }, { hace: 0 }).hecho;
    assert.deepEqual(enLaMemoria(), [], "silenciada después de escribir: su borrado no pasaba por ningún hook");
  } finally {
    F.updateUserInGroup(EMA, TARDE, { mute: false });
  }
});

test("lo atrasado con la hora como Long de protobuf entra con la hora correcta", async () => {
  cargados.plugins = { "_memoria-corta.js": carpeta["_memoria-corta.js"] };
  const client = cliente();
  contextoChat.delete(TARDE);
  const enviado = ahoraS() - 600;
  const { id, hecho } = tarde(client, ANA, { conversation: "con Long" }, { messageTimestamp: { low: enviado, high: 0, unsigned: true, toNumber: () => enviado } });
  await hecho;
  assert.equal(contextoChat.get(TARDE).find((e) => e.id === id)?.fecha, enviado * 1000);
});

test("un mensaje con la hora adelantada entra en la memoria como de ahora", async () => {
  cargados.plugins = { "_memoria-corta.js": carpeta["_memoria-corta.js"] };
  const client = cliente();
  contextoChat.delete(TARDE);
  const { id, hecho } = tarde(client, ANA, { conversation: "del futuro" }, { messageTimestamp: ahoraS() + 3600 });
  await hecho;
  const fecha = contextoChat.get(TARDE).find((e) => e.id === id)?.fecha;
  assert.ok(fecha <= Date.now() && fecha > Date.now() - 60 * 1000, "el reloj del servidor puede ir adelantado al de la tablet");
});

// .horariojuegos stops the casino and starting a tic-tac-toe or a 4 en línea (plugin.conHorario). Not their moves,
// which their hooks take: a game that started before closing time is played out. Nor giving up or cancelling, which
// live in plugins of their own: a table left open at closing time can always be cleared.
test("el horario de juegos frena empezar un ta-te-ti o un 4 en línea, no las jugadas, ni rendirse ni cancelar", async (t) => {
  const C4 = await import("../lib/cuatro-en-linea.js");
  const archivos = ["fun-4enlinea.js", "fun-4enlinea-del.js", "fun-rendirse.js", "fun-ttt.js", "fun-ttt-del.js", "_fun-ttt.js"];
  cargados.plugins = Object.fromEntries(archivos.map((archivo) => [archivo, carpeta[archivo]]));
  const client = cliente();
  // An hour that starts two hours from now never includes now.
  const desde = (new Date().getHours() + 2) % 24;
  const cerrado = `${String(desde).padStart(2, "0")}:00-${String((desde + 1) % 24).padStart(2, "0")}:00`;
  t.after(() => {
    F.updateChat(GRUPO, { horarioJuegos: "" });
    C4.salas.clear();
  });
  const mandar = async (quien, texto) => {
    globalThis.enviados = [];
    await llega(client, quien, texto).hecho;
    return globalThis.enviados.map((e) => e.msg?.react?.text ?? e.msg?.text).join("\n");
  };

  await mandar(ANA, ".4enlinea");
  await mandar(BETO, ".4enlinea");
  F.updateChat(GRUPO, { horarioJuegos: cerrado });
  assert.match(await mandar(ANA, ".ttt"), /^🕒 Acá los juegos van de /);
  for (const texto of [".ttt", ".4enlinea", ".4enlinea 100"]) assert.equal(await mandar(BETO, texto), "🕒", texto);
  assert.match(await mandar(ANA, "4"), /Turno de @300000000000003 🟡/, "la partida empezada sigue");
  assert.match(await mandar(BETO, ".rendirse"), /^🏳️ @300000000000003 se rindió/);
  assert.equal(await mandar(ANA, ".delttt"), txt.tttDelNull("."));

  F.updateChat(GRUPO, { horarioJuegos: "" });
  await mandar(ANA, ".4enlinea");
  F.updateChat(GRUPO, { horarioJuegos: cerrado });
  assert.equal(await mandar(ANA, ".del4enlinea"), "Partida de 4 en línea cancelada.");
});

// .horariojuegos doesn't stop the markets (plugin.aCualquierHora): a bet on a match closes when the match starts, and
// the hours left only their own stretch of the time before it. Looking at them, and opening and resolving them, run
// at any hour too; the roulette still waits for the hours, and .casino off still stops the markets. In a group of its
// own: the hours' notice goes out once every 10 minutes per group, and the tic-tac-toe test above expects GRUPO's.
test("el horario de juegos no frena los mercados: se miran, se apuesta, un admin los abre y los resuelve; la ruleta espera", async () => {
  const { CASINO_APAGADO } = await import("../lib/casino.js");
  const MERCADOS = "120363000000000134@g.us";
  const archivos = ["coins-mercado.js", "coins-mercado-admin.js", "coins-ruleta.js"];
  cargados.plugins = Object.fromEntries(archivos.map((archivo) => [archivo, carpeta[archivo]]));
  const client = cliente();
  let n = 0;
  const mandar = async (quien, texto, citado = null) => {
    globalThis.enviados = [];
    const key = { remoteJid: MERCADOS, fromMe: false, id: `MERCADOS${++n}`, participant: quien };
    const message = citado ? { extendedTextMessage: { text: texto, contextInfo: { stanzaId: citado.id, participant: BOT, remoteJid: MERCADOS, quotedMessage: { conversation: citado.texto } } } } : { conversation: texto };
    await handleMessage.call(client, { key, message, messageTimestamp: Math.floor(Date.now() / 1000), pushName: quien === ANA ? "Ana" : "Beto", _upsertType: "notify", _llegada: Date.now() });
    return globalThis.enviados.map((e) => e.msg?.react?.text ?? e.msg?.text).join("\n");
  };
  for (const [quien, nombre] of [[ANA, "Ana"], [BETO, "Beto"]]) F.initDataDB({ chat: MERCADOS, sender: quien, senderJid: "", pushName: nombre });
  // An hour that starts two hours from now never includes now.
  const desde = (new Date().getHours() + 2) % 24;
  F.updateChat(MERCADOS, { horarioJuegos: `${String(desde).padStart(2, "0")}:00-${String((desde + 1) % 24).padStart(2, "0")}:00`, casino: 1, games: 1, monedas: 1 });
  F.setRolGrupo(MERCADOS, ANA, "admin");
  fijarSaldo(F, MERCADOS, BETO, 500);

  const abierto = await mandar(ANA, ".evento ¿Llueve mañana? | Sí | No | en 2h");
  const [, id] = abierto.match(/Apuesta #(\d+)/) || [];
  assert.ok(id, `un admin lo abre: ${abierto}`);
  const citado = { id: "MSG1", texto: abierto };
  assert.match(await mandar(BETO, ".apostar Sí 5", citado), /^✅ Apostaste \*5 UruCoins\* a \*Sí\*/);
  assert.match(await mandar(BETO, `.jugar ${id} Sí 20`), /^✅ Apostaste \*20 UruCoins\* a \*Sí\*/);
  assert.match(await mandar(BETO, `.apostar ${id} Sí 10`), /llevás 35/);
  assert.match(await mandar(BETO, ".apuestas"), new RegExp(`#${id}`));
  assert.match(await mandar(BETO, ".mercados"), new RegExp(`#${id}`));
  assert.match(await mandar(BETO, `.mercado ${id}`), /¿Llueve mañana\?/);
  assert.doesNotMatch(await mandar(BETO, ".partidos"), /🕒/);
  F.updateChat(MERCADOS, { juegosApagados: '["mercados"]' });
  const saldo = F.getSaldoCoins(MERCADOS, BETO);
  assert.match(await mandar(BETO, ".apostar Sí 5", citado), /\.juego mercados on/);
  assert.equal(F.getSaldoCoins(MERCADOS, BETO), saldo);
  F.updateChat(MERCADOS, { juegosApagados: "[]" });
  assert.match(await mandar(ANA, `.resolver ${id} anulado`), new RegExp(`Mercado #${id} anulado`));
  assert.match(await mandar(BETO, ".ruleta 20 rojo"), /^🕒 Acá los juegos van de /, "la ruleta espera al horario");
  // A group that puts the markets in its hours (.horariojuegos mercados on) has them wait as before: the notice was
  // just given, so a 🕒 reaction.
  F.updateChat(MERCADOS, { mercadosEnHorario: 1 });
  for (const [quien, texto] of [[BETO, ".apuestas"], [BETO, `.apostar ${id} No 20`], [BETO, ".mercados"], [BETO, `.jugar ${id} No 20`], [BETO, ".partidos"], [ANA, ".evento Otra | Sí | No | en 2h"], [ANA, `.resolver ${id} No`]]) {
    assert.equal(await mandar(quien, texto), "🕒", texto);
  }
  F.updateChat(MERCADOS, { mercadosEnHorario: 0, casino: 0 });
  assert.equal(await mandar(BETO, ".mercados"), CASINO_APAGADO, ".casino off sí los frena");
  assert.equal(await mandar(BETO, ".apuestas"), CASINO_APAGADO);
  assert.equal(await mandar(BETO, ".apostar Sí 5", citado), CASINO_APAGADO);
});

// .juego 4enlinea off (lib/juegos-apagados.js) stops starting that one game: the moves, giving up and clearing the
// table go on, the other games too, the group-wide switch says more, and only an admin turns it back on.
test("un juego apagado con .juego no se empieza, pero sus jugadas y salidas siguen, y lo prende un admin", async (t) => {
  const C4 = await import("../lib/cuatro-en-linea.js");
  const JA = await import("../lib/juegos-apagados.js");
  const archivos = ["fun-4enlinea.js", "fun-4enlinea-del.js", "fun-rendirse.js", "fun-ttt.js", "fun-ttt-del.js", "_fun-ttt.js", "juego.js"];
  cargados.plugins = Object.fromEntries(archivos.map((archivo) => [archivo, carpeta[archivo]]));
  const client = cliente();
  t.after(() => {
    F.updateChat(GRUPO, { juegosApagados: "[]", games: 1 });
    F.quitarRolGrupo(GRUPO, ANA);
    C4.salas.clear();
  });
  const mandar = async (quien, texto) => {
    globalThis.enviados = [];
    await llega(client, quien, texto).hecho;
    return globalThis.enviados.map((e) => e.msg?.react?.text ?? e.msg?.text).join("\n");
  };

  await mandar(ANA, ".4enlinea");
  await mandar(BETO, ".4enlinea");
  JA.apagar(GRUPO, "4enlinea");
  assert.equal(await mandar(ANA, ".4enlinea"), "⛔ Acá un admin apagó el 4 en línea. Se prende con .juego 4enlinea on.");
  for (const texto of [".4enlinea", ".4enlínea", ".4enlinea 100"]) assert.equal(await mandar(BETO, texto), "⛔", texto);
  assert.match(await mandar(ANA, "4"), /Turno de @300000000000003 🟡/, "la partida empezada sigue");
  assert.match(await mandar(BETO, ".rendirse"), /^🏳️ @300000000000003 se rindió/);
  assert.doesNotMatch(await mandar(ANA, ".ttt"), /⛔/, "otro juego arranca igual");
  assert.match(await mandar(ANA, ".delttt"), /Sala eliminada/);
  // a table opened before the switch can always be cleared
  JA.prender(GRUPO, "4enlinea");
  await mandar(ANA, ".4enlinea");
  JA.apagar(GRUPO, "4enlinea");
  assert.equal(await mandar(ANA, ".del4enlinea"), "Partida de 4 en línea cancelada.");
  // the group-wide switch says more
  F.updateChat(GRUPO, { games: 0 });
  assert.equal(await mandar(ANA, ".4enlinea"), txt.disabledGames);
  F.updateChat(GRUPO, { games: 1 });
  // outside the game hours too, the game being off is what's said: the hours' notice promises an opening time
  const desde = (new Date().getHours() + 2) % 24;
  F.updateChat(GRUPO, { horarioJuegos: `${String(desde).padStart(2, "0")}:00-${String((desde + 1) % 24).padStart(2, "0")}:00` });
  assert.equal(await mandar(ANA, ".4enlinea"), "⛔");
  F.updateChat(GRUPO, { horarioJuegos: "" });
  // who turns it back on
  assert.equal(await mandar(BETO, ".juego 4enlinea on"), txt.onlyAdmin);
  assert.equal(F.getChat(GRUPO).juegosApagados, '["4enlinea"]');
  F.setRolGrupo(GRUPO, ANA, "admin");
  assert.equal(await mandar(ANA, ".juego 4enlinea on"), "✅ Listo: prendí el 4 en línea de nuevo en este grupo.");
  assert.equal(F.getChat(GRUPO).juegosApagados, "[]");
  assert.match(await mandar(ANA, ".4enlinea"), /espera rival/);
});

// .diversion off (.modo compraventa turns it off): the fun commands don't run in the group, and say who turns them back
// on; the weekly hashtags aren't taken either. In private they run, whatever that chat's row says. .besar, .siono and
// .cartas went with the games instead: in a group with the games off, .cartas pointed to a private chat for a poker
// nobody could play there.
test("con la diversión apagada no andan .orsi, .pareja ni las temáticas, y por privado sí; .besar, .siono y .cartas van con los juegos", async (t) => {
  const { DIVERSION_APAGADA } = await import("../lib/modo.js");
  const { FRASES } = await import("../plugins/fun-orsi.js");
  const archivos = ["fun-orsi.js", "pareja-elegir.js", "queja-del-lunes.js", "_hashtags.js", "fun-besar.js", "fun-si-o-no.js", "coins-poker-cartas.js"];
  cargados.plugins = Object.fromEntries(archivos.map((archivo) => [archivo, carpeta[archivo]]));
  const client = cliente();
  F.initDataDB({ chat: ANA, sender: ANA, senderJid: "", pushName: "Ana" }); // Ana's private chat, with its row
  t.after(() => {
    F.updateChat(GRUPO, { diversion: 1, games: 1 });
    F.updateChat(ANA, { diversion: 1 });
  });
  const dicho = () => globalThis.enviados.map((e) => e.msg?.react?.text ?? e.msg?.text).join("\n");
  const mandar = async (quien, texto) => {
    globalThis.enviados = [];
    await llega(client, quien, texto).hecho;
    return dicho();
  };
  // A private chat is the person's own: its key has no participant.
  const porPrivado = async (texto) => {
    globalThis.enviados = [];
    const id = `ABCDEF${String(++numero).padStart(6, "0")}`;
    await handleMessage.call(client, { key: { remoteJid: ANA, fromMe: false, id }, message: { conversation: texto }, messageTimestamp: Math.floor(Date.now() / 1000), pushName: "Ana", _upsertType: "notify", _llegada: Date.now() });
    return dicho();
  };

  F.updateChat(GRUPO, { diversion: 0 });
  for (const texto of [".orsi", ".pareja", ".quejas"]) assert.equal(await mandar(ANA, texto), DIVERSION_APAGADA, texto);
  assert.equal(await mandar(BETO, "#recomendado una campera de cuero, 1500"), "", "la temática no se anota ni se contesta");
  F.updateChat(ANA, { diversion: 0 });
  assert.ok(FRASES.includes(await porPrivado(".orsi")), "por privado no hay interruptores");

  F.updateChat(GRUPO, { diversion: 1 });
  assert.ok(FRASES.includes(await mandar(ANA, ".orsi")));
  assert.match(await mandar(BETO, "#recomendado una campera de cuero, 1500"), /^⭐ \*Recomendación #\d+\* registrada\./);

  F.updateChat(GRUPO, { games: 0 });
  for (const texto of [".besar", ".kiss", ".siono ¿llueve?", ".cartas"]) assert.equal(await mandar(ANA, texto), txt.disabledGames, texto);
  F.updateChat(GRUPO, { games: 1 });
  assert.equal(await mandar(ANA, ".cartas"), "Las cartas te las digo por privado: escribime .cartas a mí, no acá.");
  assert.match(await porPrivado(".cartas"), /^No estás sentado en ninguna mesa de póker/, "por privado el póker sigue: ahí los juegos no se apagan");
});

// .convertidores off (.modo compraventa turns it off too): the stickers, the converters, .tts and the audio effects
// don't run in the group, and say who turns them back on; the admins' tools that were listed with them do. In private
// they run.
test("con los convertidores apagados no andan .s, .tts, .qr, .morse ni los efectos de audio, y por privado sí", async (t) => {
  const { CONVERTIDORES_APAGADOS } = await import("../lib/modo.js");
  const { aMorse } = await import("../plugins/tools-morse.js");
  const archivos = ["sticker.js", "convert-text-to-ptt.js", "tools-qr.js", "tools-morse.js", "audio-effects.js", "recuperar-vista-unica.js"];
  cargados.plugins = Object.fromEntries(archivos.map((archivo) => [archivo, carpeta[archivo]]));
  const client = cliente();
  F.initDataDB({ chat: ANA, sender: ANA, senderJid: "", pushName: "Ana" });
  t.after(() => {
    F.updateChat(GRUPO, { convertidores: 1 });
    F.updateChat(ANA, { convertidores: 1 });
  });
  const dicho = () => globalThis.enviados.map((e) => e.msg?.react?.text ?? e.msg?.text).join("\n");
  const mandar = async (texto) => {
    globalThis.enviados = [];
    await llega(client, ANA, texto).hecho;
    return dicho();
  };
  const porPrivado = async (texto) => {
    globalThis.enviados = [];
    const id = `ABCDEF${String(++numero).padStart(6, "0")}`;
    await handleMessage.call(client, { key: { remoteJid: ANA, fromMe: false, id }, message: { conversation: texto }, messageTimestamp: Math.floor(Date.now() / 1000), pushName: "Ana", _upsertType: "notify", _llegada: Date.now() });
    return dicho();
  };
  const hola = aMorse("hola").morse;

  F.updateChat(GRUPO, { convertidores: 0 });
  for (const texto of [".s", ".tts hola", ".qr hola", ".morse hola", ".bass", ".robot"]) assert.equal(await mandar(texto), CONVERTIDORES_APAGADOS, texto);
  assert.equal(await mandar(".r"), txt.recoveryOnceNull, ".r no es un convertidor: corre, y pide a qué responder");
  F.updateChat(ANA, { convertidores: 0 });
  assert.ok((await porPrivado(".morse hola")).includes(hola), "por privado no hay interruptores");

  F.updateChat(GRUPO, { convertidores: 1 });
  assert.ok((await mandar(".morse hola")).includes(hola));
});

// .compraventa off (.modo amigos turns it off): the marketplace's commands, the ratings and the sales menu don't run in
// the group, and say who turns them back on; a #vendo there is talk (plugins/_compraventa.js). They were on with .modo
// amigos, since the marketplace had no switch.
test("con la compraventa apagada no andan .vendo, .bajar, .catalogo, .calificar ni .menuventas, ni publica un #vendo", async (t) => {
  const { COMPRAVENTA_APAGADA } = await import("../lib/modo.js");
  cargados.plugins = Object.fromEntries(["_compraventa.js", "compraventa.js", "calificar.js", "menu-ventas.js"].map((archivo) => [archivo, carpeta[archivo]]));
  const client = cliente();
  t.after(() => F.updateChat(GRUPO, { compraventa: 1 }));
  const mandar = async (texto) => {
    globalThis.enviados = [];
    await llega(client, ANA, texto).hecho;
    return globalThis.enviados.map((e) => e.msg?.react?.text ?? e.msg?.text).join("\n");
  };
  const publicadas = () => F.publicacionesActivas(GRUPO).length;
  const antes = publicadas();

  F.updateChat(GRUPO, { compraventa: 0 });
  // An ad no other test here posts: the same one again would renew it, not post it.
  for (const texto of [".vendo ventilador de pie $ 1.900", ".vender", ".catalogo", ".bajar 1", ".avisame ventilador", ".calificar", ".reputacion", ".menuventas", ".ventas"]) assert.equal(await mandar(texto), COMPRAVENTA_APAGADA, texto);
  assert.equal(await mandar("#vendo ventilador de pie $ 1.900"), "", "el hashtag tampoco");
  assert.equal(publicadas(), antes);

  F.updateChat(GRUPO, { compraventa: 1 });
  assert.match(await mandar("#vendo ventilador de pie $ 1.900"), /^🏷️ \*Vendo #\d+\* registrada\. Precio: \$ 1\.900\./);
  assert.equal(publicadas(), antes + 1);
  assert.match(await mandar(".catalogo"), /ventilador de pie/);
});

// ---------- what a command is (lib/comandos.js) ----------
// The prefix with the name against it, or after a space for a command that exists: "...pero bueno" was the command
// "..pero", and the bot answered that it doesn't exist, and so did ". hola", ".5 kilos" and a mention of someone.
test("el despachador: a lo que no es un comando no le contesta, y a lo que parece uno y no existe, sí", async () => {
  const corrieron = [];
  cargados.plugins = { "probar.js": { cmd: ["probar"], run: async (m, { text, textoCompleto, command }) => corrieron.push({ command, text, textoCompleto }) } };
  const client = cliente();
  const mandar = async (texto) => {
    globalThis.enviados = [];
    corrieron.length = 0;
    await llega(client, ANA, texto).hecho;
    return globalThis.enviados.map((e) => e.msg?.text ?? e.msg?.react?.text);
  };
  for (const texto of ["...pero bueno", ". hola", ".\nhola", ".5 kilos más", "@59899000001 hola", "@noexiste", ".foo_bar", "...", "."]) {
    assert.deepEqual(await mandar(texto), [], JSON.stringify(texto));
  }
  assert.deepEqual(await mandar(".noexiste"), [txt.noCommandMatch("noexiste")]);
  assert.deepEqual(await mandar("/noexiste"), [txt.noCommandMatch("noexiste")]);
  // The name cleaned, the words as always, and the text as it was typed for the commands that keep it.
  await mandar(".PROBAR? uno   dos\ntres");
  assert.deepEqual(corrieron, [{ command: "probar", text: "uno dos tres", textoCompleto: "uno   dos\ntres" }]);
  // With or without its accents, the same command (lib/comandos.js).
  await mandar(".PRÓBAR uno");
  assert.deepEqual(corrieron, [{ command: "probar", text: "uno", textoCompleto: "uno" }]);
  // With a space after the prefix, a command that exists runs the same; one that doesn't is talking, unanswered.
  assert.deepEqual(await mandar(". PROBAR? uno   dos\ntres"), []);
  assert.deepEqual(corrieron, [{ command: "probar", text: "uno dos tres", textoCompleto: "uno   dos\ntres" }]);
  assert.deepEqual(await mandar(". noexiste"), []);
  assert.deepEqual(corrieron, []);
});

// Marking what arrives as read is on unless the owner turns it off (.autoread). When WhatsApp didn't answer, the message
// went unheard: a link that had to be deleted stayed, and a command got no answer.
test("el despachador: un mensaje que no se pudo marcar como leído se atiende igual, y sin esperar", async () => {
  const hecho = [];
  cargados.plugins = {
    "moderacion.js": { moderacion: true, before: async (m) => hecho.push(`modera ${m.text}`) },
    "probar.js": { cmd: ["probar"], run: async () => hecho.push("corre") },
  };
  const client = cliente();
  const { error } = console;
  const dicho = [];
  console.error = (...partes) => void dicho.push(partes.join(" "));
  const mandar = async (leer) => {
    hecho.length = 0;
    client.readMessages = (keys) => (hecho.push(`lee ${keys.length}`), leer());
    let plazo;
    const tarde = new Promise((r) => (plazo = setTimeout(r, 3000, "sigue esperando")));
    const fin = await Promise.race([llega(client, ANA, ".probar").hecho, tarde]);
    clearTimeout(plazo);
    return [...hecho, ...(fin ? [fin] : [])];
  };
  const falla = async () => {
    throw new Error("Timed Out");
  };
  try {
    assert.deepEqual(await mandar(falla), ["lee 1", "modera .probar", "corre"]);
    assert.deepEqual(dicho, ["[leído] no se pudo marcar como leído: Timed Out"]);
    assert.deepEqual(await mandar(() => new Promise(() => {})), ["lee 1", "modera .probar", "corre"], "sin contestar nunca");
    F.updateSettings(BOT, { autoRead: 0 });
    assert.deepEqual(await mandar(falla), ["modera .probar", "corre"], "con .autoread off no lo marca");
  } finally {
    F.updateSettings(BOT, { autoRead: 1 });
    console.error = error;
  }
});

// A command that doesn't exist gets the menu lines most like it that whoever wrote can use there (comandosParecidos,
// lib/menu.js): Ana is a member, so not .kick, which is the admins'.
test("el despachador: a un comando que no existe le sugiere los parecidos que se pueden usar ahí", async () => {
  const enElMenu = { s: { tema: "convertidores", uso: ".s", emoji: "🃏", hace: "Convierte una imagen en sticker." }, kick: { tema: "admins", uso: ".kick @persona", hace: "Lo saca del grupo." } };
  cargados.plugins = { "sticker.js": { cmd: ["s", "sticker", "stiker"], menu: enElMenu.s, run: async () => {} }, "kick.js": { cmd: ["kick"], onlyAdmin: true, botAdmin: true, menu: enElMenu.kick, run: async () => {} } };
  const client = cliente();
  const mandar = async (texto) => {
    globalThis.enviados = [];
    await llega(client, ANA, texto).hecho;
    return globalThis.enviados.map((e) => e.msg?.text ?? e.msg?.react?.text);
  };
  const { entradasDelMenu } = await import("../lib/menu.js");
  const deS = entradasDelMenu(".").find((e) => e.cmd === "s").linea;
  assert.deepEqual(await mandar(".stikcer"), [txt.noCommandMatch("stikcer", [deS])]);
  assert.equal(txt.noCommandMatch("stikcer", [deS]), `*[❌]* El comando "stikcer" no existe. Lo más parecido:\n${deS}\n\nPuede ver el menú con .menu`);
  assert.deepEqual(await mandar(".kik"), [txt.noCommandMatch("kik")], "a un miembro no le sugiere lo de los admins");
  // Nor what's blocked in the group (blacklist mode, .bladd).
  F.updateChat(GRUPO, { blacklistMode: 1 });
  F.addToChatBlacklist(GRUPO, "s");
  try {
    assert.deepEqual(await mandar(".stikcer"), [txt.noCommandMatch("stikcer")]);
  } finally {
    F.removeFromChatBlacklist(GRUPO, "s");
    F.updateChat(GRUPO, { blacklistMode: 0 });
  }
  // With the real plugins, flags and all, three at most. Not the ones with a hook, which would run too.
  cargados.plugins = Object.fromEntries(Object.entries(carpeta).filter(([, p]) => !p.before));
  const [respuesta] = await mandar(".sticke");
  assert.equal(respuesta.split("\n").filter((l) => l.startsWith("▸")).length, 3, respuesta);
});

// The bot switched off in the group (.claudia off, lib/apagado.js): nothing runs but .claudia, .estado and .enviados,
// each with its own permissions, and as commands alone: no hook, the moderation included, no greeting. Not one from
// while the bot was offline. Banned by an owner (.banchat), nobody's message but an owner's: the moderation and the
// greeting used to go on there, ahead of the ban's check.
test("el despachador: con el bot apagado solo andan .claudia, .estado y .enviados, y ningún hook", async () => {
  const Cache = await import("../lib/cache-grupos.js");
  const corrieron = [];
  const vieron = [];
  cargados.plugins = {
    "claudia.js": carpeta["claudia.js"],
    "probar.js": { cmd: ["probar"], run: async () => corrieron.push("probar") },
    "estado.js": { cmd: ["estado"], conElBotApagado: true, onlyMod: true, run: async () => corrieron.push("estado") },
    "moderacion.js": { moderacion: true, before: async (m) => vieron.push(m.text) },
    "otro.js": { before: async (m) => vieron.push(m.text) },
  };
  assert.ok(carpeta["estado.js"].conElBotApagado && carpeta["owner-enviados.js"].conElBotApagado, ".estado y .enviados, marcados");
  // Every send through the real queue (lib/envios.js), as lib/wa-socket.js has it: in a group switched off, only what
  // the dispatcher sends with the permit goes out.
  const client = cliente();
  client.sendText = (chat, text, quoted, opciones = {}) => client.sendMessage(chat, { text, ...(opciones.mentions ? { mentions: opciones.mentions } : {}) }, { quoted });
  (await import("../lib/envios.js")).envolverEnvios(client);
  const pausa = RITMO.MIN_ENTRE_MENSAJES_MS;
  RITMO.MIN_ENTRE_MENSAJES_MS = 1;
  client.groupMetadata = async (id) => ({ id, subject: "Grupo", participants: [{ id: ANA, admin: "admin" }, { id: BETO, admin: null }, { id: BOT, admin: "admin" }] });
  Cache.vaciar();
  const mandar = async (quien, texto, upsert = "notify") => {
    globalThis.enviados = [];
    corrieron.length = 0;
    vieron.length = 0;
    const id = `APAGADO${String(++numero).padStart(5, "0")}`;
    await handleMessage.call(client, { key: { remoteJid: GRUPO, fromMe: false, id, participant: quien }, message: { conversation: texto }, messageTimestamp: Math.floor(Date.now() / 1000), pushName: quien === ANA ? "Ana" : "Beto", _upsertType: upsert, _llegada: Date.now() });
    return globalThis.enviados.map((e) => e.msg?.text ?? e.msg?.react?.text);
  };
  try {
    const [aviso] = await mandar(ANA, ".claudia off");
    assert.match(aviso, /^💤 Me apago en este grupo/);
    assert.ok(F.getChat(GRUPO).apagadoDesde > 0);
    assert.deepEqual([await mandar(BETO, ".probar"), corrieron], [[], []], "otro comando, nada");
    assert.match((await mandar(BETO, ".claudia"))[0], /^💤 Estoy apagada en este grupo/, ".claudia contesta, con el permiso");
    assert.deepEqual([await mandar(BETO, "hola"), vieron], [[], []], "ni el saludo, ni la moderación, ni otro hook");
    // .estado goes through the door, and its own permission still applies.
    assert.deepEqual([await mandar(BETO, ".estado"), corrieron], [[txt.onlyMod], []]);
    await mandar(ANA, ".estado");
    assert.deepEqual([corrieron, vieron], [["estado"], []], "y sin pasar por los hooks");
    // Not even into Claudia's memory: from history, the dispatcher would keep it there further down.
    const { contextoChat } = await import("../lib/contexto-chat.js");
    const enMemoria = () => (contextoChat.get(GRUPO) || []).filter((x) => /claudia on/.test(x.texto || "")).length;
    const antes = enMemoria();
    assert.deepEqual(await mandar(ANA, ".claudia on", "append"), [], "uno de cuando el bot no estaba, no");
    assert.equal(enMemoria(), antes, "ni a la memoria de Claudia");
    // Someone muted isn't deleted (there's no moderation), and .bladd claudia doesn't leave the bot switched off for good.
    F.updateUserInGroup(BETO, GRUPO, { mute: true });
    F.updateChat(GRUPO, { blacklistMode: 1 });
    F.addToChatBlacklist(GRUPO, "claudia");
    try {
      assert.match((await mandar(BETO, ".claudia"))[0], /^💤 Estoy apagada/, "al silenciado no se le borra");
      assert.match((await mandar(ANA, ".claudia on"))[0], /^✅ Prendida de nuevo en este grupo/, "bloqueado con .bladd, igual");
    } finally {
      F.updateUserInGroup(BETO, GRUPO, { mute: false });
      F.removeFromChatBlacklist(GRUPO, "claudia");
      F.updateChat(GRUPO, { blacklistMode: 0 });
    }
    await mandar(ANA, ".claudia off");
    assert.ok(F.getChat(GRUPO).apagadoDesde > 0);
    assert.match((await mandar(ANA, ".claudia on"))[0], /^✅ Prendida de nuevo en este grupo/);
    await mandar(BETO, ".probar");
    assert.deepEqual(corrieron, ["probar"]);
    assert.ok(vieron.length > 0, "prendido, los hooks de nuevo");
    F.updateChat(GRUPO, { isBanned: 1 });
    assert.deepEqual([await mandar(BETO, "hola che"), vieron], [[], []], "baneado, nada de nadie más que un dueño");
  } finally {
    F.updateChat(GRUPO, { apagadoDesde: 0, apagadoPor: "", isBanned: 0 });
    Cache.vaciar();
    RITMO.MIN_ENTRE_MENSAJES_MS = pausa;
  }
});

// Silent in the group (.claudia mensajes off): everything arrives and is kept — the memory hook runs — but
// nothing else takes part: no moderation hook, no other hook, no greeting, and no command but .claudia's own,
// whose answers go out with the permit (lib/envios.js). A private chat is untouched.
test("el despachador: en modo silencioso solo corre la memoria y .claudia, y nada sale al grupo", async () => {
  const Cache = await import("../lib/cache-grupos.js");
  const corrieron = [];
  const vieron = [];
  cargados.plugins = {
    "claudia.js": carpeta["claudia.js"],
    "probar.js": { cmd: ["probar"], run: async () => corrieron.push("probar") },
    "moderacion.js": { moderacion: true, before: async (m) => vieron.push(`moderacion:${m.text}`) },
    "memoria.js": {
      trasModeracion: true,
      before: async (m) => {
        vieron.push(`memoria:${m.text}`);
        contextoChat.get(GRUPO)?.push?.({ texto: m.text });
      },
    },
    "otro.js": { before: async (m) => vieron.push(`otro:${m.text}`) },
  };
  const client = cliente();
  client.sendText = (chat, text, quoted, opciones = {}) => client.sendMessage(chat, { text, ...(opciones.mentions ? { mentions: opciones.mentions } : {}) }, { quoted });
  (await import("../lib/envios.js")).envolverEnvios(client);
  const pausa = RITMO.MIN_ENTRE_MENSAJES_MS;
  RITMO.MIN_ENTRE_MENSAJES_MS = 1;
  const DUENO = "300000000000099@lid";
  const DUENO_JID = "59899111222@s.whatsapp.net";
  client.groupMetadata = async (id) => ({ id, subject: "Grupo", participants: [{ id: ANA, admin: "admin" }, { id: BETO, admin: null }, { id: DUENO, admin: null }, { id: BOT, admin: "admin" }] });
  Cache.vaciar();
  const mandar = async (quien, texto, alt = null) => {
    globalThis.enviados = [];
    corrieron.length = 0;
    vieron.length = 0;
    const id = `SILENCIOSO${String(++numero).padStart(4, "0")}`;
    await handleMessage.call(client, {
      key: { remoteJid: GRUPO, fromMe: false, id, participant: quien, ...(alt ? { participantAlt: alt } : {}) },
      message: { conversation: texto },
      messageTimestamp: Math.floor(Date.now() / 1000),
      pushName: quien === ANA ? "Ana" : quien === DUENO ? "Dueño" : "Beto",
      _upsertType: "notify",
      _llegada: Date.now(),
    });
    return globalThis.enviados.map((e) => e.msg?.text ?? e.msg?.react?.text);
  };
  try {
    assert.equal((await mandar(ANA, ".claudia mensajes off"))[0], "Prender y apagar mis mensajes en un grupo es solo del dueño del bot.", "un admin de WhatsApp no la silencia");
    assert.equal(F.getChat(GRUPO).mensajesDesde, 0);
    const [avisoOff] = await mandar(DUENO, ".claudia mensajes off", DUENO_JID);
    assert.match(avisoOff, /^🔇 Me silencio en este grupo desde ahora/);
    assert.ok(F.getChat(GRUPO).mensajesDesde > 0);
    assert.deepEqual([await mandar(BETO, "hola grupo"), vieron, corrieron], [[], ["memoria:hola grupo"], []], "lee y guarda, pero ni saluda ni corre nada");
    assert.deepEqual([await mandar(BETO, ".probar"), corrieron], [[], []], "un comando ajeno no corre ni contesta");
    assert.match((await mandar(BETO, ".claudia"))[0], /🔇 Estoy en modo silencioso en este grupo/, ".claudia contesta, con el permiso");
    assert.match((await mandar(DUENO, ".claudia mensajes on", DUENO_JID))[0], /^✅ Mensajes reactivados en este grupo\./);
    assert.equal(F.getChat(GRUPO).mensajesDesde, 0);
    assert.ok(F.getChat(GRUPO).mensajesOnDesde > 0, "y queda su decisión explícita de prenderla acá");
    await mandar(BETO, ".probar");
    assert.deepEqual(corrieron, ["probar"], "reactivada, los comandos vuelven");
    assert.ok(vieron.some((v) => v.startsWith("moderacion:")), "y también la moderación");
  } finally {
    F.updateChat(GRUPO, { mensajesDesde: 0, mensajesPor: "", mensajesOnDesde: 0 });
    Cache.vaciar();
    RITMO.MIN_ENTRE_MENSAJES_MS = pausa;
  }
});

// Before admin mode and the banned notice: a banned person who wrote "..." or mentioned someone got "ESTÁS BANEADO".
test("el despachador: a un baneado que escribe «...» o menciona a alguien no le llega el aviso de baneado", async () => {
  cargados.plugins = { "probar.js": { cmd: ["probar"], run: async () => {} } };
  const client = cliente();
  F.updateUser(BETO, { banned: true, lastmining: 0 });
  try {
    for (const texto of ["...", "...pero bueno", `@${ANA.split("@")[0]} hola`]) {
      globalThis.enviados = [];
      await llega(client, BETO, texto).hecho;
      assert.deepEqual(globalThis.enviados, [], texto);
    }
    globalThis.enviados = [];
    await llega(client, BETO, ".probar").hecho;
    assert.match(globalThis.enviados.map((e) => e.msg?.text).join(), /ESTÁS BANEADO/, "a un comando, sí");
  } finally {
    F.updateUser(BETO, { banned: false, lastmining: 0 });
  }
});

// Through the dispatcher, the rules keep their lines: they were joined into one, though the plugin kept what it got.
test("el despachador: un .reglas set en varias líneas se guarda con sus saltos de línea", async () => {
  cargados.plugins = { "grupo-reglas.js": carpeta["grupo-reglas.js"] };
  const client = cliente();
  F.setRolGrupo(GRUPO, ANA, "admin");
  try {
    await llega(client, ANA, ".reglas set 1. Sin spam\n2. Respeto ante todo").hecho;
    assert.equal(F.getChat(GRUPO).reglas, "1. Sin spam\n2. Respeto ante todo");
  } finally {
    F.quitarRolGrupo(GRUPO, ANA);
    F.updateChat(GRUPO, { reglas: "" });
  }
});

// A message is answered through the socket it came in on (this), not through lib/conexion.js's: in the middle of a
// reconnection they're two, and handle-message answered some things through one and some through the other (it read
// the global client).
test("handle-message contesta por el socket por el que llegó el mensaje, aunque lib/conexion.js ya tenga otro", async () => {
  const client = cliente();
  const porElOtro = [];
  conexion.client = { ...client, sendMessage: async (...a) => (porElOtro.push(a), {}), sendText: async (...a) => (porElOtro.push(a), {}) };
  try {
    const antes = globalThis.enviados.length;
    await llega(client, ANA, ".comandoquenoexiste").hecho;
    const texto = txt.noCommandMatch("comandoquenoexiste");
    assert.ok(globalThis.enviados.slice(antes).some((e) => e.msg?.text === texto), "por el socket del mensaje");
    assert.ok(!porElOtro.some(([, contenido]) => contenido === texto || contenido?.text === texto), "y no por el otro");
  } finally {
    conexion.client = client;
  }
});

// Someone chats in GRUPO: stamped 30 seconds ago, as WhatsApp stamps the whole second.
const CARLA = "300000000000004@lid";
function charlaEnGrupo(client, quien, texto) {
  const id = `CHARLA${String(++numero).padStart(6, "0")}`;
  return handleMessage.call(client, { key: { remoteJid: GRUPO, fromMe: false, id, participant: quien }, message: { conversation: texto }, messageTimestamp: Math.floor(Date.now() / 1000) - 30, pushName: quien === BETO ? "Beto" : "Carla", _upsertType: "notify", _llegada: Date.now() });
}
// The dispatcher with the chat's hook and a question game of its own, which notes its round; who it ran for.
async function conPreguntita(probar) {
  const C = await import("../lib/charla-grupo.js");
  C._reiniciarCharla();
  const corrieron = [];
  cargados.plugins = {
    "_charla-grupo.js": carpeta["_charla-grupo.js"],
    "preguntas.js": { cmd: ["preguntita"], pregunta: true, run: async (m) => (corrieron.push(m.sender), C.anotarPregunta(m.chat)) },
  };
  // The group's history, which the tests before these filled, out: its thresholds are the minimums.
  globalThis.db.prepare(`DELETE FROM actividad_horaria WHERE chat = ?`).run(GRUPO);
  assert.equal(C.umbralesDe(GRUPO).charlando, C.CHARLA.CHARLANDO_MINIMO);
  try {
    await probar({ C, client: cliente(), corrieron });
  } finally {
    F.updateChat(GRUPO, { horarioJuegos: "" });
    C._reiniciarCharla();
  }
}

// The question games (plugin.pregunta) wait between rounds while the group is chatting (lib/charla-grupo.js): the
// dispatcher holds the next one back, says so once and then only reacts, and the chat it goes by is what the hook
// noted, leaving out whoever asks.
test("el despachador: con el grupo charlando, el juego de preguntas que sigue espera; se avisa una vez y después va un ⏳", async () => {
  await conPreguntita(async ({ C, client, corrieron }) => {
    // Beto and Carla chat a while before.
    for (let i = 0; i < C.CHARLA.CHARLANDO_MINIMO; i++) await charlaEnGrupo(client, i % 2 ? CARLA : BETO, `che, ¿vieron lo de ayer? (${i})`);
    globalThis.enviados = [];
    for (let i = 0; i < 3; i++) await llega(client, ANA, ".preguntita").hecho;
    assert.deepEqual(corrieron, [ANA], "la primera sale; las otras esperan");
    assert.deepEqual(globalThis.enviados.filter((e) => e.msg?.text).map((e) => e.msg.text), [C.textoPausaCharla(3)], "el aviso va una vez");
    assert.deepEqual(globalThis.enviados.filter((e) => e.msg?.react).map((e) => e.msg.react.text), ["⏳"], "y después, una reacción");
    // What Beto chatted doesn't hold him back: without it, Carla alone isn't a conversation.
    await llega(client, BETO, ".preguntita").hecho;
    assert.deepEqual(corrieron, [ANA, BETO]);
    // Nor does the pause hold back the bot's owner (their message carries their number, as in .id's test).
    const DUENO = "300000000000007@lid";
    const key = { remoteJid: GRUPO, fromMe: false, id: `ABCDEF${String(++numero).padStart(6, "0")}`, participant: DUENO, participantAlt: "59899111222@s.whatsapp.net" };
    await handleMessage.call(client, { key, message: { conversation: ".preguntita" }, messageTimestamp: Math.floor(Date.now() / 1000), pushName: "Dueño", _upsertType: "notify", _llegada: Date.now() });
    assert.deepEqual(corrieron, [ANA, BETO, DUENO]);
    await llega(client, ANA, ".preguntita").hecho;
    assert.deepEqual(corrieron, [ANA, BETO, DUENO], "los demás, sí");
  });
});

// The group's game hours (.horariojuegos) are the time it set apart for playing: in them the question games don't wait
// for the chat. Out of them, as in a group without hours.
test("el despachador: en el horario de juegos del grupo no hay pausa, aunque charlen; fuera de él, sí", async () => {
  await conPreguntita(async ({ C, client, corrieron }) => {
    const hora = new Date().getHours();
    const franja = (desde, hasta) => [desde, hasta].map((h) => `${String((h + 24) % 24).padStart(2, "0")}:00`).join("-");
    for (let i = 0; i < C.CHARLA.CHARLANDO_MINIMO; i++) await charlaEnGrupo(client, i % 2 ? CARLA : BETO, `che, ¿vieron lo de ayer? (${i})`);
    F.updateChat(GRUPO, { horarioJuegos: franja(hora - 1, hora + 1) });
    for (let i = 0; i < 3; i++) await llega(client, ANA, ".preguntita").hecho;
    assert.deepEqual(corrieron, [ANA, ANA, ANA], "en el horario, una tras otra");
    F.updateChat(GRUPO, { horarioJuegos: franja(hora + 2, hora + 3) });
    await llega(client, ANA, ".preguntita").hecho;
    assert.deepEqual(corrieron, [ANA, ANA, ANA], "fuera del horario, espera");
  });
});

// What answers a command carries the bot's channel where the owner switched it on (.mostrarcanal, lib/canal.js): the
// dispatcher runs each command as one (lib/envios.js's comoRespuestaAComando), and the wrapper of the sends puts it on.
// Last in the file: the wrapper leaves what it sent in Claudia's memory of the group.
test("el despachador: lo que contesta a un comando lleva el canal del bot donde el owner lo prendió", async (t) => {
  const { envolverEnvios } = await import("../lib/envios.js");
  const { guardarCanal, olvidarMostrado, _dep: reloj } = await import("../lib/canal.js");
  // Three in the afternoon: before seven in the morning the channel doesn't go out, and the CI runs at any hour.
  const ahoraReal = reloj.ahora;
  reloj.ahora = () => new Date(2026, 11, 13, 15).getTime();
  cargados.plugins = { "eco-canal.js": { cmd: ["ecocanal"], run: async (m, { client }) => client.sendMessage(m.chat, { text: "eco" }, { quoted: m }) } };
  const client = cliente();
  envolverEnvios(client);
  guardarCanal({ enlace: "https://whatsapp.com/channel/0029VaCLAUDIA", jid: "120363000000000799@newsletter", nombre: "Novedades de Claudia" });
  F.updateChat(GRUPO, { mostrarCanal: 1 });
  t.after(() => {
    reloj.ahora = ahoraReal;
    F.updateChat(GRUPO, { mostrarCanal: 0 });
    F.db.prepare(`DELETE FROM canal_bot`).run();
  });
  const canalDe = (e) => e?.msg?.linkPreview?.title ?? null;
  globalThis.enviados = [];
  await llega(client, ANA, ".ecocanal").hecho;
  assert.deepEqual(globalThis.enviados.map((e) => [e.msg?.text, canalDe(e)]), [["eco\n\n📣 https://whatsapp.com/channel/0029VaCLAUDIA", "Novedades de Claudia"]]);
  olvidarMostrado(); // so it isn't the day's count that keeps it off
  await client.sendMessage(GRUPO, { text: "por mi cuenta" });
  assert.equal(canalDe(globalThis.enviados.at(-1)), null, "un texto fuera de un comando, no");
  F.updateChat(GRUPO, { mostrarCanal: 0 });
  await llega(client, ANA, ".ecocanal").hecho;
  assert.deepEqual([globalThis.enviados.at(-1).msg.text, canalDe(globalThis.enviados.at(-1))], ["eco", null], "apagado en el grupo, nada");

  // .mostrarcanal cada 3: with one command of every three, of the ones .usos counts. A message that isn't one, a
  // command the dispatcher stops and a second plugin under the same name take none off.
  cargados.plugins["eco-canal-otro.js"] = { cmd: ["ecocanal"], run: async () => {} };
  cargados.plugins["solo-owner.js"] = { cmd: ["soloowner"], onlyOwner: true, run: async () => {} };
  F.updateChat(GRUPO, { mostrarCanal: 1, canalCada: 3 });
  t.after(() => F.updateChat(GRUPO, { canalCada: 0, canalFaltan: 0 }));
  olvidarMostrado();
  const responde = async (texto) => {
    globalThis.enviados = [];
    await llega(client, ANA, texto).hecho;
    return globalThis.enviados.filter((e) => e.msg?.text).map(canalDe);
  };
  const SI = ["Novedades de Claudia"];
  assert.deepEqual([await responde(".ecocanal"), await responde(".ecocanal")], [SI, [null]]);
  assert.deepEqual([await responde("che, ¿vieron?"), await responde(".soloowner")], [[], [null]], "ni un mensaje ni un comando rechazado cuentan");
  assert.equal(F.getChat(GRUPO).canalFaltan, 2);
  assert.deepEqual([await responde(".ecocanal"), await responde(".ecocanal"), await responde(".ecocanal")], [[null], SI, [null]]);
});
