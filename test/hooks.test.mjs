import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { prepararBase, clienteFalso } from "./helpers.mjs";
import { estadoDe } from "../lib/estado-de-plugins.js";
import { configuracion } from "../lib/configuracion.js";
import { cargados } from "../lib/plugins-cargados.js";

// what the plugins keep through a reload of their file, the same objects (lib/estado-de-plugins.js)
const ritmoDeClaudia = estadoDe("ia-ultima-respuesta", () => new Map()); // Claudia's pace in each chat

// The hooks (plugin.before) run one after another on every message, in the order hooksEnOrden gives
// (load-functions.js): the moderation first, then Claudia's short-term memory, her chat last. It used to be the plugins
// folder's alphabetical order alone, with Claudia's chat in the middle: a trivia answer that named her waited for her
// to think and type while a later one took the prize, a blacklisted person got her answer before being removed, and
// #vendo published a post the anti-link had just deleted.

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const G = "hooks@g.us";
const BOT = "200000000000001@lid";
let F, L, Tr, hooks, contextoChat;
let consultasIA = 0; // how many times Claudia asked the AI
const fetchReal = globalThis.fetch;
const logReal = console.log;

before(async () => {
  ({ F } = await prepararBase("hooks"));
  configuracion.geminiApiKey = "clave";
  const { RITMO } = await import("../lib/ritmo.js");
  Object.assign(RITMO, { TIPEO_MIN_MS: 0, TIPEO_MAX_MS: 1, TIPEO_POR_LETRA_MS: 0 }); // no "typing..." wait
  console.log = () => {}; // the AI modules narrate which model answered
  globalThis.fetch = async () => {
    consultasIA++;
    return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ comando: "ninguno", respuesta: "jaja" }) }] } }] }) };
  };
  L = await import("../load-functions.js");
  Tr = await import("../lib/trivia.js");
  ({ contextoChat } = await import("../lib/contexto-chat.js"));
  // The hooks these tests are about, inserted in the folder's order, as loadPlugins does.
  hooks = {};
  for (const nombre of ["_all-anti-links", "_anti-link-plus", "_auto-ia", "_chatbot-events", "_compraventa", "_hashtags", "_manejador-lista-negra", "_memoria-corta", "_trivia"]) {
    hooks[nombre] = (await import(`../plugins/${nombre}.js`)).default;
  }
  cargados.plugins = hooks;
});
after(() => {
  globalThis.fetch = fetchReal;
  console.log = logReal;
});
beforeEach(() => {
  ritmoDeClaudia.clear();
  Tr.cerrarRonda(G);
});

// What handle-message.js does with a message, as far as the hooks go.
async function correrHooks(m, { client = cliente(), participants = [], chat = {}, rango = {} } = {}) {
  for (const plugin of L.hooksEnOrden(hooks)) {
    if (m.moderado && !plugin.moderacion && !plugin.trasModeracion) continue;
    await plugin.before(m, { client, participants, isAdmin: false, isMod: false, isRAdmin: false, isWaAdmin: false, isBotAdmin: true, isOwner: false, user: {}, chat: { mentions: 1, ...chat }, ...rango });
  }
  return client;
}

function cliente() {
  const client = { ...clienteFalso(), sendPresenceUpdate: async () => {}, groupParticipantsUpdate: async (chat, quienes, accion) => (client.acciones.push(`${accion} ${quienes}`), [{ status: "200" }]) };
  client.user = { ...client.user, lid: BOT };
  client.acciones = [];
  return client;
}

const mensaje = (sender, text, extra = {}) => {
  const m = { chat: G, isGroup: true, sender, senderJid: "", pushName: sender, text, message: { conversation: text }, mentionedJid: [], quoted: null, key: { id: `${sender}-${text}`, participant: sender }, ...extra };
  m.delete = async () => (m.borrado = true);
  m.react = async (emoji) => (m.reaccion = emoji);
  return m;
};

test("orden: la moderación primero, después la memoria corta, la charla de Claudia al final y el resto como se cargó", () => {
  const hook = (nombre, extra = {}) => ({ nombre, before: async () => {}, ...extra });
  const plugins = {
    a: hook("a"),
    charla: hook("charla", { alFinal: true }),
    antiLink: hook("antiLink", { moderacion: true }),
    comando: { cmd: ["x"], run: async () => {} },
    b: hook("b"),
    memoria: hook("memoria", { trasModeracion: true }),
    listaNegra: hook("listaNegra", { moderacion: true }),
  };
  assert.deepEqual(
    L.hooksEnOrden(plugins).map((p) => p.nombre),
    ["antiLink", "listaNegra", "memoria", "a", "b", "charla"],
  );
  assert.deepEqual(L.hooksEnOrden(undefined), []);
});

test("orden: los hooks reales tienen su marca, y handle-message corre cada uno por su cuenta en ese orden", async () => {
  const marcados = { moderacion: [], trasModeracion: [], jugadas: [], alFinal: [] };
  for (const archivo of fs.readdirSync(path.join(RAIZ, "plugins")).filter((f) => f.endsWith(".js"))) {
    const p = (await import(`../plugins/${archivo}`)).default;
    if (p?.moderacion) marcados.moderacion.push(archivo);
    if (p?.trasModeracion) marcados.trasModeracion.push(archivo);
    if (p?.jugadas) marcados.jugadas.push(archivo);
    if (p?.alFinal) marcados.alFinal.push(archivo);
  }
  assert.deepEqual(marcados.moderacion.sort(), ["_all-anti-links.js", "_anti-Link-grupos-canales.js", "_anti-link-plus.js", "_antiflood.js", "_chatbot-events.js", "_manejador-lista-negra.js"]);
  assert.deepEqual(marcados.trasModeracion, ["_memoria-corta.js"]);
  // The games played with plain messages take their moves before the rest: one message, one game.
  assert.deepEqual(marcados.jugadas.sort(), ["_fun-ttt.js", "fun-4enlinea.js", "fun-ahorcado.js"]);
  // Last, once the games marked their answers: Claudia's chat, and what counts the group's chat (lib/charla-grupo.js).
  assert.deepEqual(marcados.alFinal.sort(), ["_auto-ia.js", "_charla-grupo.js"]);
  // A hook that throws takes only itself down; the greeting goes once the moderation has run, and only if it deleted
  // nothing; and what it deleted reaches no other hook but the short-term memory.
  const fuente = fs.readFileSync(path.join(RAIZ, "handle-message.js"), "utf8");
  // With the bot switched off in the group (.claudia off, lib/apagado.js), none of them, nor the greeting.
  // Silent (.claudia mensajes off), only the memory's own hook (trasModeracion) of them, nor the greeting.
  // And none of them either for what gets past the closed privates as a command alone (m._soloComando: the backup of
  // their group, for whoever runs one; test/quien-maneja-un-grupo.test.mjs).
  assert.match(fuente, /const hooks = m\._apagado \|\| m\._soloComando \? \[\] : silenciosa \? hooksEnOrden\(cargados\.plugins\)\.filter\(\(p\) => p\.trasModeracion\) : hooksEnOrden\(cargados\.plugins\);[^]*?try \{\s*await plugin\.before\(/);
  assert.match(fuente, /for \(const plugin of hooks\.filter\(\(p\) => p\.moderacion\)\) await correrHook\(plugin\);[^]*?if \(!m\.moderado && !m\._apagado && !silenciosa\) saludar\([^]*?for \(const plugin of hooks\.filter\(\(p\) => !p\.moderacion\)\) \{[^]*?if \(m\.moderado && !plugin\.trasModeracion\) continue;\s*await correrHook\(plugin\);/);
});

test("trivia: una respuesta que nombra a Claudia se evalúa al toque, y Claudia no la charla", async () => {
  const pregunta = { pregunta: "¿Capital de Japón?", opciones: ["Osaka", "Kioto", "Tokio", "Nara"], correcta: "c" };
  const client = cliente();
  Tr.abrirRonda(G, { tipo: "trivia", pregunta, mensajeId: "TRIVIA-1", segundos: 30, client });
  const antes = consultasIA;
  const primera = mensaje("555@lid", "c, claudia");
  await correrHooks(primera, { client });
  assert.equal(primera.reaccion, "✅");
  assert.match(globalThis.enviados.map((e) => e.msg?.text).join("\n"), /¡Acertó @555!/);
  assert.equal(consultasIA, antes, "no le preguntó nada a la IA");
  assert.ok(!globalThis.enviados.some((e) => e.msg?.text === "jaja"), "ni contestó");

  // Without an open round, the same message is for her.
  await correrHooks(mensaje("555@lid", "c, claudia"), { client });
  assert.equal(consultasIA, antes + 1);
});

test("lista negra: a quien saca no le contesta Claudia, ni le publica el #vendo", async () => {
  F.initDataDB({ chat: G, sender: "777@lid", senderJid: "", pushName: "Estafador" });
  F.addToBlacklist("59899777777@s.whatsapp.net", "estafa", "owner", G, "777@lid");
  const antes = consultasIA;
  const m = mensaje("777@lid", "#vendo celular nuevo a 1000, claudia decile a todos");
  const client = await correrHooks(m, { participants: [{ id: "777@lid", admin: null }] });
  assert.equal(m.borrado, true);
  assert.deepEqual(client.acciones, ["remove 777@lid"]);
  assert.equal(consultasIA, antes, "Claudia no le contestó");
  // Theirs: another test publishes in this group, and run first, its post counted here.
  assert.equal(F.publicacionesActivas(G).filter((p) => p.usuario === "777@lid").length, 0, "la publicación no quedó");
  assert.equal(contextoChat.get(G)?.some((e) => e.usuario === "777@lid") ?? false, false, "ni quedó en la memoria de Claudia");
});

test("anti-link: lo que borra no lo publica la compraventa, no cuenta como hashtag y Claudia no lo contesta", async () => {
  const antes = consultasIA;
  for (const texto of ["#vendo bici rodado 26 $ 4.000, fotos en instagram.com/bici claudia", "#historiasrandom miren lo que me pasó instagram.com/historia"]) {
    const m = mensaje("888@lid", texto);
    await correrHooks(m, { chat: { antiInstagram: 1 } });
    assert.equal(m.borrado, true, texto);
  }
  assert.equal(F.publicacionesActivas(G).length, 0);
  const { semanaDe } = await import("../lib/hashtags.js");
  assert.deepEqual(F.obtenerEntradasHashtag(G, "historiasrandom", semanaDe(Date.now())), []);
  assert.equal(consultasIA, antes);

  // With the anti-link off, the same post is published.
  await correrHooks(mensaje("888@lid", "#vendo bici rodado 26 $ 4.000, fotos en instagram.com/bici"));
  assert.equal(F.publicacionesActivas(G).length, 1);
});

// The "¿sigue en pie?" is one of the bot's messages, and a reply to one of those is for Claudia: once the sales hook
// reads "Sigue 3" as the answer it is, she'd chat back to it on top of the bot's own answer.
test("compraventa: una respuesta sin el punto al «¿sigue en pie?» no la charla Claudia", async () => {
  const V = "hooks-ventas@g.us"; // a group of its own: other tests count G's posts
  F.initDataDB({ chat: V, sender: "555@lid", senderJid: "", pushName: "Vende" });
  const { publicar } = await import("../lib/compraventa.js");
  const { numero } = publicar(V, "555@lid", "vendo", "bici rodado 26 $ 4.000");
  F.actualizarPublicacion(V, numero, { aviso: 5, mensajeAviso: "PREGUNTA" });
  const alBot = { id: "PREGUNTA", sender: BOT, fromMe: true, text: "❓ ¿sigue en pie?" };
  const antes = consultasIA;
  const respuesta = mensaje("555@lid", `Sigue ${numero}`, { chat: V, quoted: alBot });
  await correrHooks(respuesta);
  assert.equal(F.getPublicacion(V, numero).aviso, 0, "la tomó la compraventa");
  assert.match(globalThis.enviados.at(-1).msg.text, /sigue activa/);
  assert.equal(consultasIA, antes, "y Claudia no la charló");

  // Anything else said in reply to the bot is still for her.
  await correrHooks(mensaje("555@lid", "gracias che", { chat: V, quoted: alBot }));
  assert.equal(consultasIA, antes + 1);
});

test("menciones masivas: el mensaje que se borra no lo contesta Claudia", async () => {
  const antes = consultasIA;
  const muchos = Array.from({ length: 10 }, (_, i) => `${100 + i}@lid`);
  const m = mensaje("999@lid", "claudia mirá a todos estos", { mentionedJid: muchos });
  await correrHooks(m);
  assert.equal(m.borrado, true);
  assert.equal(consultasIA, antes);
});

// A live location used to be deleted in every group, without a word, from anyone but the admins: it came with the bot's
// original code, and no group could turn it off. Now only with .antiubicacion on, saying why, once every so often for
// each person; never from a mod or someone above, nor with the bot not an admin, which deleting takes; with the
// anti-delete on, it says so instead, as the anti-links do. A fixed location is never touched.
test("ubicación en tiempo real: se borra solo con .antiubicacion, y dice por qué", async () => {
  const ubicacion = (sender, tipo = "liveLocationMessage") => mensaje(sender, "", { mtype: tipo, message: { [tipo]: { degreesLatitude: -34.9, degreesLongitude: -56.16 } } });
  const avisos = () => globalThis.enviados.map((e) => e.msg?.text || "");
  let m = ubicacion("701@lid");
  await correrHooks(m);
  assert.deepEqual([m.borrado, avisos()], [undefined, []], "apagada, como viene");

  const prendida = { chat: { antiLiveLocation: 1 } };
  m = ubicacion("701@lid");
  await correrHooks(m, prendida);
  assert.deepEqual([m.borrado, m.moderado, avisos()], [true, true, ["📍 @701, en este grupo no se comparte la ubicación en tiempo real: la borré."]]);
  assert.deepEqual(globalThis.enviados[0].msg.mentions, ["701@lid"]);
  m = ubicacion("701@lid");
  await correrHooks(m, prendida);
  assert.deepEqual([m.borrado, avisos()], [true, []], "otra enseguida: se borra igual, sin repetir el aviso");

  for (const rango of [{ isMod: true }, { isOwner: true }, { isBotAdmin: false }]) {
    m = ubicacion("702@lid");
    await correrHooks(m, { ...prendida, rango });
    assert.deepEqual([m.borrado, avisos()], [undefined, []], JSON.stringify(rango));
  }
  m = ubicacion("703@lid");
  await correrHooks(m, { chat: { antiLiveLocation: 1, antiDelete: 1 } });
  assert.equal(m.borrado, undefined);
  assert.deepEqual(avisos(), ["📍 Se compartió una ubicación en tiempo real, pero está el anti-eliminar prendido y no la borro (.antieliminar off para que la borre)."]);
  m = ubicacion("704@lid", "locationMessage");
  await correrHooks(m, prendida);
  assert.deepEqual([m.borrado, avisos()], [undefined, []], "la ubicación fija queda");
});

// A view-once reaches the bot with no content, marked on its key (lib/vista-unica.js). With .antivistaunica on it's
// deleted, saying why once every so often for each person; never from a mod or someone above, nor with the bot not an
// admin. The anti-delete doesn't hold it back: it never re-posts a view-once. And a plain photo answering one stays.
test("ver una vez: se borra solo con .antivistaunica, y dice por qué", async () => {
  let n = 0;
  const vistaUnica = (sender, extra = {}) => mensaje(sender, "", { mtype: "", message: null, key: { id: `vu-${n++}`, participant: sender, isViewOnce: true }, ...extra });
  const avisos = () => globalThis.enviados.map((e) => e.msg?.text || "");
  let m = vistaUnica("711@lid");
  await correrHooks(m);
  assert.deepEqual([m.borrado, m.moderado, avisos()], [undefined, undefined, []], "apagada, como viene");

  const prendida = { chat: { antiViewOnce: 1 } };
  m = vistaUnica("711@lid");
  await correrHooks(m, prendida);
  assert.deepEqual([m.borrado, m.moderado, avisos()], [true, true, ["👁️ @711, en este grupo no se mandan mensajes de ver una vez: lo borré."]]);
  assert.deepEqual(globalThis.enviados[0].msg.mentions, ["711@lid"]);
  m = vistaUnica("711@lid");
  await correrHooks(m, prendida);
  assert.deepEqual([m.borrado, avisos()], [true, []], "otra enseguida: se borra igual, sin repetir el aviso");

  for (const rango of [{ isMod: true }, { isOwner: true }, { isBotAdmin: false }]) {
    m = vistaUnica("712@lid");
    await correrHooks(m, { ...prendida, rango });
    assert.deepEqual([m.borrado, avisos()], [undefined, []], JSON.stringify(rango));
  }
  m = vistaUnica("713@lid");
  await correrHooks(m, { chat: { antiViewOnce: 1, antiDelete: 1 } });
  assert.equal(m.borrado, true, "con el anti-eliminar prendido también");
  // with its content, in any of the wrappers
  m = mensaje("714@lid", "", { mtype: "viewOnceMessageV2", message: { viewOnceMessageV2: { message: { imageMessage: { mimetype: "image/jpeg" } } } } });
  await correrHooks(m, prendida);
  assert.equal(m.borrado, true);
  // a plain photo, and one that answers a view-once
  m = mensaje("715@lid", "", { mtype: "imageMessage", message: { imageMessage: { mimetype: "image/jpeg", contextInfo: { quotedMessage: { viewOnceMessageV2: { message: { imageMessage: {} } } } } } } });
  await correrHooks(m, prendida);
  assert.deepEqual([m.borrado, avisos()], [undefined, []], "la foto común queda");
  // the live location's notice and this one don't hide each other
  m = mensaje("711@lid", "", { mtype: "liveLocationMessage", message: { liveLocationMessage: {} } });
  await correrHooks(m, { chat: { antiLiveLocation: 1 } });
  assert.equal(avisos().length, 1);
});

// A sticker with sound is a sticker with its audioMessage inside, out of its wrapper by the time the hooks see it
// (lib/wa-socket.js). With .antistickersonido on it's deleted, the anti-delete on or not, saying why once every so
// often for each person; never from a mod or someone above, nor with the bot not an admin. What the moderation deletes
// doesn't reach Claudia's memory. A mute sticker stays, and so does whatever answers one with sound.
test("stickers con sonido: se borran solo con .antistickersonido, y dice por qué", async () => {
  const suena = { audioMessage: { mimetype: "audio/ogg; codecs=opus", seconds: 2 } };
  const sticker = (sender, dentro = suena) => mensaje(sender, "", { mtype: "stickerMessage", message: { stickerMessage: { mimetype: "image/webp", ...dentro } } });
  const avisos = () => globalThis.enviados.map((e) => e.msg?.text || "");
  const enMemoria = (quien) => (contextoChat.get(G) || []).filter((e) => e.usuario === quien).map((e) => e.texto);
  let m = sticker("721@lid");
  await correrHooks(m);
  assert.deepEqual([m.borrado, m.moderado, avisos()], [undefined, undefined, []], "apagado, como viene");
  assert.deepEqual(enMemoria("721@lid"), ["💟 (sticker con sonido)"]);

  const prendido = { chat: { antiStickerSonido: 1 } };
  m = sticker("722@lid");
  await correrHooks(m, prendido);
  assert.deepEqual([m.borrado, m.moderado, avisos()], [true, true, ["🔇 @722, en este grupo no se mandan stickers con sonido: lo borré. Los mudos, sí."]]);
  assert.deepEqual(globalThis.enviados[0].msg.mentions, ["722@lid"]);
  m = sticker("722@lid");
  await correrHooks(m, prendido);
  assert.deepEqual([m.borrado, avisos()], [true, []], "otro enseguida: se borra igual, sin repetir el aviso");
  assert.deepEqual(enMemoria("722@lid"), [], "y Claudia no lo guarda");

  for (const rango of [{ isMod: true }, { isOwner: true }, { isBotAdmin: false }]) {
    m = sticker("723@lid");
    await correrHooks(m, { ...prendido, rango });
    assert.deepEqual([m.borrado, m.moderado, avisos()], [undefined, undefined, []], JSON.stringify(rango));
  }
  m = sticker("724@lid");
  await correrHooks(m, { chat: { antiStickerSonido: 1, antiDelete: 1 } });
  assert.deepEqual([m.borrado, avisos().length], [true, 1], "con el anti-eliminar prendido también");
  // still in its wrappers, as in a group with disappearing messages
  m = mensaje("725@lid", "", { mtype: "ephemeralMessage", message: { ephemeralMessage: { message: { audioStickerMessage: { message: { stickerMessage: suena } } } } } });
  await correrHooks(m, prendido);
  assert.equal(m.borrado, true);

  const queQuedan = {
    "uno mudo": sticker("726@lid", {}),
    "uno mudo, con los campos vacíos que trae un protobuf": sticker("726@lid", { audioMessage: null }),
    "un texto que contesta uno con sonido": mensaje("726@lid", "jaja", { mtype: "extendedTextMessage", message: { extendedTextMessage: { text: "jaja", contextInfo: { quotedMessage: { stickerMessage: suena } } } } }),
    "uno mudo que contesta uno con sonido": sticker("726@lid", { contextInfo: { quotedMessage: { stickerMessage: suena } } }),
    "una nota de voz": mensaje("726@lid", "", { mtype: "audioMessage", message: suena }),
  };
  for (const [cual, queda] of Object.entries(queQuedan)) {
    await correrHooks(queda, prendido);
    assert.deepEqual([queda.borrado, queda.moderado, avisos()], [undefined, undefined, []], cual);
  }
  // the view-once's notice and this one don't hide each other
  m = mensaje("722@lid", "", { mtype: "", message: null, key: { id: "vu-sonido", participant: "722@lid", isViewOnce: true } });
  await correrHooks(m, { chat: { antiViewOnce: 1 } });
  assert.equal(avisos().length, 1);
});

// A hashtag repeated in a message counts once, and the message gets one answer for all its hashtags: "#recomendado"
// written a thousand times was a thousand entries and a thousand answers, hours of the bot's messages in the group.
test("hashtags: uno repetido cuenta una vez, y el mensaje tiene una sola respuesta", async () => {
  const H = "hooks-hashtags@g.us"; // a group of its own: other tests count G's entries
  const { semanaDe } = await import("../lib/hashtags.js");
  const client = cliente();
  const texto = `${"#recomendado ".repeat(40)}la parrilla de la esquina #QuejaDeLunes #nolaconozco`;
  await hooks._hashtags.before({ ...mensaje("777@lid", texto), chat: H }, { client, chat: {} });
  const semana = semanaDe(Date.now());
  assert.equal(F.obtenerEntradasHashtag(H, "recomendado", semana).length, 1);
  assert.equal(F.obtenerEntradasHashtag(H, "quejadelunes", semana).length, 1);
  assert.equal(globalThis.enviados.length, 1, "una sola respuesta");
  assert.match(globalThis.enviados[0].msg.text, /^⭐ \*Recomendación #1\* registrada\..*\n😤 \*Queja de Lunes #1\* registrada\./);
});

// The group's own link forgave the whole message once its code was anywhere in it: another group's link next to it
// went through, and so did a channel's, its check never reached.
test("anti-link de grupos: el link del propio grupo no perdona otro que venga al lado", async () => {
  const antiGrupos = (await import("../plugins/_anti-Link-grupos-canales.js")).default;
  const correr = async (texto, chat = {}) => {
    const client = cliente();
    client.groupInviteCode = async () => "PROPIO123456";
    const m = mensaje("777@lid", texto);
    await antiGrupos.before(m, { client, participants: [{ id: "777@lid" }], isMod: false, isOwner: false, isBotAdmin: true, chat: { antiGroups: 1, ...chat } });
    return { borrado: m.borrado === true, sacados: client.acciones, dijo: globalThis.enviados.map((e) => e.msg?.text) };
  };
  const propio = await correr("vengan a chat.whatsapp.com/PROPIO123456");
  assert.deepEqual(propio, { borrado: false, sacados: [], dijo: ["El link es de este mismo grupo 😄"] });
  assert.equal((await correr("chat.whatsapp.com/invite/PROPIO123456")).borrado, false, "el formato viejo, con /invite/");

  const conOtro = await correr("chat.whatsapp.com/PROPIO123456 y chat.whatsapp.com/SPAM98765432");
  assert.deepEqual([conOtro.borrado, conOtro.sacados], [true, ["remove 777@lid"]]);

  const conCanal = await correr("chat.whatsapp.com/PROPIO123456 whatsapp.com/channel/SPAM98765432", { antiChannels: 1 });
  assert.equal(conCanal.borrado, true, "el de canal se chequea igual");
  assert.deepEqual(conCanal.sacados, [], "por un canal se borra, no se saca");
  assert.ok(!conCanal.dijo.includes("El link es de este mismo grupo 😄"));
});
