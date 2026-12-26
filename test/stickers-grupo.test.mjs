import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import { prepararBase, clienteFalso } from "./helpers.mjs";
import { estadoDe } from "../lib/estado-de-plugins.js";
import { configuracion } from "../lib/configuracion.js";

// what the plugins keep through a reload of their file, the same objects (lib/estado-de-plugins.js)
const ritmoDeClaudia = estadoDe("ia-ultima-respuesta", () => new Map()); // Claudia's pace in each chat

// The group's stickers (lib/stickers-grupo.js): kept as people send them, sent back at random by .stickerazar, when
// someone answers Claudia with one (plugins/_stickers-grupo.js) and on her own in a glance (lib/vistazos.js). Gemini
// is swapped for canned decisions, like in iniciativa.test.mjs.

let F, S, V, C, RITMO, Hook, Azar, Sacar, Info;
const decisiones = [];
const cuerpos = [];
const fetchReal = globalThis.fetch;
const logReal = console.log;

before(async () => {
  ({ F } = await prepararBase("stickers"));
  configuracion.geminiApiKey = "clave";
  ritmoDeClaudia.clear();
  ({ RITMO } = await import("../lib/ritmo.js"));
  Object.assign(RITMO, { TIPEO_MIN_MS: 0, TIPEO_MAX_MS: 1, TIPEO_POR_LETRA_MS: 0 });
  console.log = () => {};
  globalThis.fetch = async (url, opciones) => {
    cuerpos.push(JSON.parse(opciones.body));
    const d = decisiones.shift() ?? { motivo: "nada", accion: "nada" };
    return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(d) }] } }] }) };
  };
  S = await import("../lib/stickers-grupo.js");
  V = await import("../lib/vistazos.js");
  C = await import("../lib/contexto-chat.js");
  Hook = (await import("../plugins/_stickers-grupo.js")).default;
  Azar = (await import("../plugins/sticker-azar.js")).default;
  Sacar = (await import("../plugins/sticker-sacar.js")).default;
  Info = (await import("../plugins/sticker-info.js")).default;
  V._dep.esperar = async () => {};
  V._dep.random = () => 0.5;
});
after(() => {
  globalThis.fetch = fetchReal;
  console.log = logReal;
});
// What "the AI" answers when looking at a sticker (respuestasIA) or choosing one (elecciones): by default it can't (no
// quota).
let respuestasIA = [];
let elecciones = [];
const pedidosIA = [];
beforeEach(() => {
  S._dep.random = () => 0.5;
  S._dep.esperar = async () => {};
  respuestasIA = [];
  elecciones = [];
  S._dep.preguntar = async (texto, opciones) => {
    pedidosIA.push({ texto, opciones });
    const r = opciones?.schema?.properties?.numero ? elecciones.shift() : respuestasIA.shift();
    if (r?.ok === false) return r;
    return r === undefined ? { ok: false, sinCuota: true } : { ok: true, texto: JSON.stringify(r) };
  };
  Object.assign(S.STICKERS, { MAX_POR_GRUPO: 200, RESPUESTA_PROBABILIDAD: 0.6, DESCRIPCIONES_DIA: 40 });
});
const describir = (buffer, descripcion) => F.db.prepare(`INSERT INTO stickers_descripcion (sha, descripcion, intentos, ultimo_intento) VALUES (?, ?, 1, 0) ON CONFLICT(sha) DO UPDATE SET descripcion = excluded.descripcion`).run(S.shaDe(buffer), descripcion);

// A minimal webp: "RIFF", the size, "WEBP" and something that tells them apart.
const webp = (cual) => {
  const cuerpo = Buffer.from(`VP8 ${cual}`);
  const tam = Buffer.alloc(4);
  tam.writeUInt32LE(cuerpo.length + 4);
  return Buffer.concat([Buffer.from("RIFF"), tam, Buffer.from("WEBP"), cuerpo]);
};
const archivo = (buffer) => path.join("database", "stickers", `${S.shaDe(buffer)}.webp`);
// And a minimal sound for one, as WhatsApp sends it: Opus in Ogg, or M4A.
const ogg = (cual) => Buffer.concat([Buffer.from("OggS"), Buffer.alloc(24), Buffer.from(`OpusHead ${cual}`)]);
const m4a = (cual) => Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from(`ftypM4A ${cual}`)]);
const archivoDelSonido = (buffer) => path.join("database", "stickers", `${S.shaDe(buffer)}.sonido`);
const sonidoEn = (chat, buffer) => F.db.prepare(`SELECT sonido FROM stickers_grupo WHERE chat = ? AND sha = ?`).pluck().get(chat, S.shaDe(buffer));
// Nothing left over from another test: no run going on, no sticker kept and none tried today.
const sinStickers = async () => {
  await S.describirPendientes();
  F.db.exec(`DELETE FROM stickers_grupo; DELETE FROM stickers_descripcion; DELETE FROM stickers_sonido`);
  pedidosIA.length = 0;
};
// A turn of the event loop: what the hook left going in the background, with nothing real to wait for, is done.
const vuelta = () => new Promise((r) => setImmediate(r));
// What each request to the AI carried: "image" or "audio".
const llevaban = () => pedidosIA.map((p) => p.opciones.adjuntos.map((a) => a.mimeType.split("/")[0]).join("+"));
// The AI failing for something other than its quota, as it does with an answer Gemini stops.
const SE_NIEGA = { ok: false, sinCuota: false };
let grupos = 0;
const nuevoGrupo = () => `stickers${++grupos}@g.us`;
const stickerDe = (chat, buffer, extra = {}) => ({ isGroup: true, chat, sender: "ana@lid", mtype: "stickerMessage", msg: { fileLength: buffer.length }, download: async () => buffer, ...extra });

test("guarda los stickers que llegan: una vez el archivo, y cuenta cuántas veces vino", () => {
  const chat = nuevoGrupo();
  assert.equal(S.guardarSticker(chat, "ana@lid", webp("a")), "nuevo");
  assert.ok(fs.existsSync(archivo(webp("a"))));
  assert.equal(S.guardarSticker(chat, "beto@lid", webp("a")), "repetido");
  assert.equal(S.cuantosStickers(chat), 1);
  assert.equal(S.guardarSticker(chat, "ana@lid", Buffer.from("<html>error</html>")), "invalido", "lo que no es webp no se guarda");
  assert.equal(S.guardarSticker(chat, "ana@lid", Buffer.alloc(0)), "invalido");
});

test("pasado el tope se van los que vinieron menos veces, y el archivo si nadie más lo tiene", () => {
  S.STICKERS.MAX_POR_GRUPO = 2;
  const chat = nuevoGrupo();
  const otro = nuevoGrupo();
  S.guardarSticker(chat, "x", webp("p1"), 1000);
  S.guardarSticker(chat, "x", webp("p1"), 2000);
  S.guardarSticker(chat, "x", webp("p2"), 1500);
  S.guardarSticker(otro, "x", webp("p2"), 1500);
  S.guardarSticker(chat, "x", webp("p3"), 3000);
  assert.equal(S.cuantosStickers(chat), 2);
  assert.ok(fs.existsSync(archivo(webp("p1"))), "el que vino dos veces se queda");
  assert.ok(fs.existsSync(archivo(webp("p2"))), "el otro grupo lo sigue teniendo");
  S.guardarSticker(chat, "x", webp("p4"), 4000);
  assert.ok(!fs.existsSync(archivo(webp("p3"))), "el que nadie más tiene se borra");
});

test(".sacarsticker: no lo manda más y no lo vuelve a guardar", async () => {
  const chat = nuevoGrupo();
  S.guardarSticker(chat, "x", webp("feo"));
  const client = clienteFalso();
  const m = { chat, isGroup: true, quoted: { mediaType: "stickerMessage", download: async () => webp("feo") } };
  await Sacar.run(m, { client, usedPrefix: ".", command: "sacarsticker" });
  assert.match(globalThis.enviados.at(-1).msg.text, /no lo mando más/);
  assert.equal(S.cuantosStickers(chat), 0);
  assert.ok(!fs.existsSync(archivo(webp("feo"))));
  assert.equal(S.guardarSticker(chat, "x", webp("feo")), "sacado");
  assert.equal(S.cuantosStickers(chat), 0);

  await Sacar.run({ chat, isGroup: true, quoted: null }, { client, usedPrefix: ".", command: "sacarsticker" });
  assert.match(globalThis.enviados.at(-1).msg.text, /Respondé al sticker/);
});

test(".stickerazar manda uno del grupo, y no repite los últimos mientras haya otros", async () => {
  const chat = nuevoGrupo();
  const client = clienteFalso();
  await Azar.run({ chat, isGroup: true }, { client });
  assert.match(globalThis.enviados.at(-1).msg.text, /Todavía no tengo stickers/);

  for (const c of ["s1", "s2", "s3"]) S.guardarSticker(chat, "x", webp(c));
  const salieron = new Set();
  for (let i = 0; i < 3; i++) {
    await Azar.run({ chat, isGroup: true }, { client });
    salieron.add(S.shaDe(globalThis.enviados.at(-1).msg.sticker));
  }
  assert.equal(salieron.size, 3, "con el dado fijo, igual sale uno distinto cada vez");
  // A command's sticker isn't hers to keep: what the bot sends, lib/envios.js leaves in her memory as its machinery.
  assert.equal(C.contextoChat.get(chat), undefined);
  const E = await import("../lib/envios.js");
  const envuelto = clienteFalso();
  E.envolverEnvios(envuelto);
  await Azar.run({ chat, isGroup: true }, { client: envuelto });
  assert.deepEqual(
    C.contextoChat.get(chat).map((e) => [e.texto, e.esBot, e.comando, e.sha]),
    [["💟 (sticker)", true, true, S.shaDe(globalThis.enviados.at(-1).msg.sticker)]],
  );
});

test("si le contestan a ella con un sticker, guarda ese y a veces contesta con otro", async () => {
  const chat = nuevoGrupo();
  for (const c of ["r1", "r2", "r3"]) S.guardarSticker(chat, "x", webp(c));
  const client = clienteFalso();
  const permisos = { client, chat: {}, user: {}, isMod: false, isOwner: false };

  globalThis.enviados = [];
  await Hook.before(stickerDe(chat, webp("suelto")), permisos);
  await Hook.enCurso;
  assert.equal(globalThis.enviados.length, 0, "un sticker suelto se guarda y nada más");
  assert.equal(S.cuantosStickers(chat), 4);

  await Hook.before(stickerDe(chat, webp("a-ella"), { quoted: { fromMe: true, id: "BOT1" } }), { ...permisos, chat: { charla: 0 } });
  await Hook.enCurso;
  assert.equal(globalThis.enviados.length, 0, "con la charla apagada no contesta");

  S._dep.random = () => 0.1;
  await Hook.before(stickerDe(chat, webp("a-ella"), { quoted: { fromMe: true, id: "BOT1" } }), permisos);
  await Hook.enCurso;
  assert.equal(globalThis.enviados.length, 1);
  assert.ok(Buffer.isBuffer(globalThis.enviados[0].msg.sticker));
  // It stays in her short-term memory as something she did, by its file.
  assert.deepEqual(
    C.contextoChat.get(chat).map((e) => [e.nombre, e.texto, e.esBot, e.comando, e.sha, e.id]),
    [["Claudia", "💟 (sticker)", true, false, S.shaDe(globalThis.enviados[0].msg.sticker), "MSG1"]],
  );

  await Hook.before(stickerDe(chat, webp("a-ella"), { quoted: { fromMe: true, id: "BOT2" } }), permisos);
  await Hook.enCurso;
  assert.equal(globalThis.enviados.length, 1, "y no de nuevo enseguida");
});

// Her sticker goes out through the same sendMessage as everything, which keeps what the bot sends as its machinery
// (lib/envios.js): it stays in her memory once, as hers.
test("el sticker con que contesta queda en su memoria una sola vez, como suyo, también por el envío de verdad", async () => {
  const E = await import("../lib/envios.js");
  const chat = nuevoGrupo();
  for (const c of ["e1", "e2", "e3"]) S.guardarSticker(chat, "x", webp(c));
  const client = clienteFalso();
  E.envolverEnvios(client);
  S._dep.random = () => 0.1;
  await Hook.before(stickerDe(chat, webp("a-ella"), { quoted: { fromMe: true, id: "BOT1" }, key: { id: "EL-QUE-LLEGA" } }), { client, chat: {}, user: {}, isMod: false, isOwner: false });
  await Hook.enCurso;
  assert.equal(globalThis.enviados.length, 1);
  assert.deepEqual(
    C.contextoChat.get(chat).map((e) => [e.texto, e.esBot, e.comando, e.sha, e.citaId]),
    [["💟 (sticker)", true, false, S.shaDe(globalThis.enviados[0].msg.sticker), "EL-QUE-LLEGA"]],
  );
});

test("nunca contesta con el mismo sticker que le mandaron; si no tiene otro, no contesta", async () => {
  const client = clienteFalso();
  const permisos = { client, chat: {}, user: {}, isMod: false, isOwner: false };
  S._dep.random = () => 0.1;
  ritmoDeClaudia.clear();

  const solo = nuevoGrupo();
  globalThis.enviados = [];
  await Hook.before(stickerDe(solo, webp("unico"), { quoted: { fromMe: true, id: "BOT1" } }), permisos);
  await Hook.enCurso;
  assert.equal(globalThis.enviados.length, 0, "el único que tiene es el que le mandaron");

  const chat = nuevoGrupo();
  S.guardarSticker(chat, "x", webp("otro"));
  for (const dado of [0, 0.1, 0.99]) {
    S._dep.random = () => dado;
    globalThis.enviados = [];
    await Hook.before(stickerDe(`${chat}`, webp("mio"), { quoted: { fromMe: true, id: "BOT1" } }), permisos);
    await Hook.enCurso;
    if (globalThis.enviados.length) assert.equal(S.shaDe(globalThis.enviados[0].msg.sticker), S.shaDe(webp("otro")));
  }
});

// ---------- in a glance ----------

const MIN = 60 * 1000;
const AHORA = new Date(2026, 8, 24, 15, 0).getTime();
function grupoCharlando() {
  const chat = nuevoGrupo();
  F.initDataDB({ chat, sender: "111@lid", senderJid: "111@s.whatsapp.net", pushName: "Ana" });
  V.activarIniciativa(chat, AHORA);
  const charla = [
    ["Ana", "jajaja no puedo más", 20, "B1"],
    ["Beto", "qué desastre el asado", 18, "B2"],
    ["Carla", "se quemó todo jaja", 15, "B3"],
    ["Ana", "jaja típico de Beto", 10, "B4"],
    ["Beto", "la próxima lo hacés vos", 2, "B5"],
  ];
  for (const [quien, texto, haceMin, id] of charla) C.recordarMensaje(chat, quien, texto, false, { id, usuario: `${quien}@lid`, participant: `${quien}@lid`, fecha: AHORA - haceMin * MIN });
  return chat;
}
function cliente(chat) {
  const salidas = [];
  return {
    salidas,
    user: { lid: "bot@lid", id: "bot@s.whatsapp.net" },
    chats: { [chat]: { subject: "Prueba" } },
    sendPresenceUpdate: async () => {},
    sendMessage: async (jid, contenido) => {
      salidas.push({ jid, contenido });
      return { key: { id: `BOT${salidas.length}` } };
    },
    sendText: async (jid, text) => {
      salidas.push({ jid, contenido: { text } });
      return { key: { id: `BOT${salidas.length}` } };
    },
  };
}

test("vistazo: sin stickers descriptos ni se le ofrece; con ellos, elige uno de la lista", async () => {
  const chat = grupoCharlando();
  for (const c of ["n1", "n2", "n3"]) S.guardarSticker(chat, "x", webp(c)); // kept, but not looked at yet
  decisiones.push({ motivo: "nada", accion: "nada", mensaje: 0, texto: "" });
  await V.hacerVistazo(cliente(chat), chat, { ahora: AHORA });
  assert.equal(cuerpos.at(-1).generationConfig.responseSchema.properties.sticker, undefined);

  const otro = grupoCharlando();
  const lista = { v1: "perro riéndose a carcajadas, para algo muy gracioso", v2: "gato triste llorando", v3: "señor aplaudiendo, aprobación" };
  for (const [c, d] of Object.entries(lista)) {
    S.guardarSticker(otro, "x", webp(c));
    describir(webp(c), d);
  }
  decisiones.push({ motivo: "están en joda con el asado", reacciones: [], sticker: 1, accion: "nada", mensaje: 0, texto: "" });
  const client = cliente(otro);
  const informe = await V.hacerVistazo(client, otro, { ahora: AHORA });
  const prompt = cuerpos.at(-1).contents[0].parts[0].text;
  assert.deepEqual(cuerpos.at(-1).generationConfig.responseSchema.properties.sticker, { type: "integer" });
  assert.match(prompt, /Stickers del grupo que podés mandar/);
  assert.match(prompt, /\d\. perro riéndose a carcajadas/);
  const primero = prompt.match(/1\. (.+)/)[1];
  const elegido = Object.keys(lista).find((c) => lista[c] === primero);
  assert.equal(client.salidas.length, 1);
  assert.equal(S.shaDe(client.salidas[0].contenido.sticker), S.shaDe(webp(elegido)), "manda el que eligió, no uno al azar");
  assert.deepEqual(
    F.intervencionesDesde(otro, 0).map((f) => [f.tipo, f.mensajeId, f.texto]),
    [["sticker", "BOT1", primero]],
  );
  assert.match(informe.resumen, /un sticker/);
  // In her memory it's hers, and she reads it by what the AI saw in it (lib/hilo.js).
  const suyos = C.mensajesRecientes(otro, 0).filter((e) => e.esBot);
  assert.deepEqual(suyos.map((e) => [e.texto, e.comando, e.sha, e.id]), [["💟 (sticker)", false, S.shaDe(webp(elegido)), "BOT1"]]);
  assert.equal((await import("../lib/hilo.js")).textoDe(suyos[0]), `💟 (sticker: ${primero})`);

  // A number that isn't on the list sends nothing.
  const tercero = grupoCharlando();
  for (const [c, d] of Object.entries(lista)) {
    S.guardarSticker(tercero, "x", webp(c));
    describir(webp(c), d);
  }
  decisiones.push({ motivo: "x", reacciones: [], sticker: 9, accion: "nada", mensaje: 0, texto: "" });
  const c3 = cliente(tercero);
  await V.hacerVistazo(c3, tercero, { ahora: AHORA });
  assert.equal(c3.salidas.length, 0);
});

test(".respuestastickers off: no los manda sola, ni contestando ni en el vistazo; .stickerazar sigue", async () => {
  const chat = grupoCharlando();
  for (const c of ["o1", "o2", "o3"]) {
    S.guardarSticker(chat, "x", webp(c));
    describir(webp(c), `sticker ${c}`);
  }
  F.updateChat(chat, { stickersAuto: false });
  decisiones.push({ motivo: "nada", accion: "nada", mensaje: 0, texto: "" });
  await V.hacerVistazo(cliente(chat), chat, { ahora: AHORA });
  assert.equal(cuerpos.at(-1).generationConfig.responseSchema.properties.sticker, undefined);

  const client = clienteFalso();
  S._dep.random = () => 0.1;
  ritmoDeClaudia.clear();
  globalThis.enviados = [];
  await Hook.before(stickerDe(chat, webp("off"), { quoted: { fromMe: true, id: "BOT1" } }), { client, chat: F.getChat(chat), user: {}, isMod: false, isOwner: false });
  await Hook.enCurso;
  assert.equal(globalThis.enviados.length, 0);
  assert.equal(S.cuantosStickers(chat), 4, "igual lo guarda");

  await Azar.run({ chat, isGroup: true }, { client });
  assert.ok(Buffer.isBuffer(globalThis.enviados.at(-1).msg.sticker));
});

// ---------- choosing with some sense ----------

test("describe los stickers de a uno, con la imagen, con tope por día, y para al primer fallo", async () => {
  await S.describirPendientes(); // whatever an earlier test left running
  F.db.exec(`DELETE FROM stickers_grupo; DELETE FROM stickers_descripcion`); // only these three, and none tried today
  const chat = nuevoGrupo();
  for (const c of ["d1", "d2", "d3"]) S.guardarSticker(chat, "x", webp(c));
  pedidosIA.length = 0;
  respuestasIA = [{ descripcion: "  \"un perro riendo\"  " }];
  await S.describirPendientes();
  assert.equal(pedidosIA.length, 2, "el segundo falló (sin cuota) y no siguió con el tercero");
  assert.deepEqual(pedidosIA[0].opciones.adjuntos.map((a) => a.mimeType), ["image/webp"]);
  const descriptos = ["d1", "d2", "d3"].map((c) => S.descripcionDe(S.shaDe(webp(c)))).filter(Boolean);
  assert.deepEqual(descriptos, ["un perro riendo"]);

  // The one that failed waits for its retry; the third goes now, and the day's cap stops the rest.
  S.STICKERS.DESCRIPCIONES_DIA = 3;
  respuestasIA = [{ descripcion: "gato" }, { descripcion: "loro" }];
  pedidosIA.length = 0;
  await S.describirPendientes();
  assert.equal(pedidosIA.length, 1, "dos intentos hoy ya, uno más y llegó al tope");
});

// A run with nothing to do never awaited anything, ended before its mark was set, and the mark stayed on: no sticker
// was described again until a restart. In the group: the day's cap reached, a new sticker comes in, and from then on
// nothing, that day or any other.
test("una corrida sin nada que hacer no traba las siguientes: pasado el tope del día, se vuelve a describir", async () => {
  await S.describirPendientes(); // whatever an earlier test left
  F.db.exec(`DELETE FROM stickers_grupo; DELETE FROM stickers_descripcion`);
  const chat = nuevoGrupo();
  S.STICKERS.DESCRIPCIONES_DIA = 0; // the day's cap, reached
  S.guardarSticker(chat, "x", webp("trabado"));
  pedidosIA.length = 0;
  await S.describirPendientes();
  assert.equal(pedidosIA.length, 0, "con el tope alcanzado, ninguno");
  // the cap leaves room again, as the next day does
  S.STICKERS.DESCRIPCIONES_DIA = 40;
  respuestasIA = [{ descripcion: "un loro" }];
  await S.describirPendientes();
  assert.equal(pedidosIA.length, 1, "la corrida vacía no dejó la marca puesta");
  assert.equal(S.descripcionDe(S.shaDe(webp("trabado"))), "un loro");
});

test("el tope del día vale también dentro de una corrida: con lugar para dos, de tres mira dos", async () => {
  await sinStickers();
  const chat = nuevoGrupo();
  for (const c of ["t1", "t2", "t3"]) S.guardarSticker(chat, "x", webp(c));
  S.STICKERS.DESCRIPCIONES_DIA = 2;
  respuestasIA = [{ descripcion: "uno" }, { descripcion: "dos" }, { descripcion: "tres" }];
  await S.describirPendientes();
  assert.equal(pedidosIA.length, 2);
});

// .backup copies the database without the stickers' files. One of those was taken as a failure of the AI, and every run
// stopped at it: with the most sent one missing, no other sticker was looked at again.
test("uno cuyo archivo falta no frena a los demás ni gasta nada, y cuando vuelve se mira", async () => {
  await sinStickers();
  const chat = nuevoGrupo();
  for (let i = 0; i < 3; i++) S.guardarSticker(chat, "x", webp("perdido"), 1000 + i);
  S.guardarSticker(chat, "x", webp("presente"), 1000);
  fs.rmSync(archivo(webp("perdido")));
  S.STICKERS.DESCRIPCIONES_DIA = 1;
  respuestasIA = [{ descripcion: "un sapo" }, { descripcion: "un loro" }];
  await S.describirPendientes();
  assert.equal(S.descripcionDe(S.shaDe(webp("presente"))), "un sapo", "el único lugar del día es para el que está");
  assert.equal(pedidosIA.length, 1);
  S.guardarSticker(chat, "x", webp("perdido"), 2000);
  S.STICKERS.DESCRIPCIONES_DIA = 2;
  await S.describirPendientes();
  assert.equal(S.descripcionDe(S.shaDe(webp("perdido"))), "un loro", "hoy mismo: no se le había gastado ningún intento");
});

test("contestando un sticker, la IA elige cuál según lo que dijo ella; 0 es ninguno, y sin IA va al azar", async () => {
  const chat = nuevoGrupo();
  const lista = { e1: "perro riéndose", e2: "gato enojado", e3: "señor aplaudiendo" };
  for (const [c, d] of Object.entries(lista)) {
    S.guardarSticker(chat, "x", webp(c));
    describir(webp(c), d);
  }
  const client = clienteFalso();
  const permisos = { client, chat: {}, user: {}, isMod: false, isOwner: false };
  S._dep.random = () => 0.1;
  const contestar = async (id) => {
    ritmoDeClaudia.clear();
    globalThis.enviados = [];
    await Hook.before(stickerDe(chat, webp("recibido"), { quoted: { fromMe: true, id, text: "hoy no hay asado, se suspende" } }), permisos);
    await Hook.enCurso;
  };

  pedidosIA.length = 0;
  elecciones = [{ numero: 2 }];
  await contestar("BOT1");
  const pedido = pedidosIA.find((p) => p.opciones.schema?.properties?.numero);
  assert.match(pedido.texto, /hoy no hay asado/);
  assert.equal(pedido.opciones.adjuntos.length, 1, "ve el sticker que le mandaron");
  const segundo = pedido.texto.match(/2\. (.+)/)[1];
  const esperado = Object.keys(lista).find((c) => lista[c] === segundo);
  assert.equal(S.shaDe(globalThis.enviados[0].msg.sticker), S.shaDe(webp(esperado)));
  // The one she chose stays in her memory as hers, like one drawn at random.
  assert.deepEqual(C.contextoChat.get(chat).map((e) => [e.texto, e.esBot, e.comando, e.sha]), [["💟 (sticker)", true, false, S.shaDe(webp(esperado))]]);

  // "recibido" got kept as new and its description was attempted: the pause between answers is per group, so a fresh
  // group each time.
  const otro = nuevoGrupo();
  for (const [c, d] of Object.entries(lista)) {
    S.guardarSticker(otro, "x", webp(c));
    describir(webp(c), d);
  }
  elecciones = [{ numero: 0 }];
  ritmoDeClaudia.clear();
  globalThis.enviados = [];
  await Hook.before(stickerDe(otro, webp("recibido"), { quoted: { fromMe: true, id: "BOT2", text: "hola" } }), permisos);
  await Hook.enCurso;
  assert.equal(globalThis.enviados.length, 0, "ninguno pegaba: no manda nada");

  const tercero = nuevoGrupo();
  for (const [c, d] of Object.entries(lista)) {
    S.guardarSticker(tercero, "x", webp(c));
    describir(webp(c), d);
  }
  elecciones = []; // no AI
  globalThis.enviados = [];
  await Hook.before(stickerDe(tercero, webp("recibido"), { quoted: { fromMe: true, id: "BOT3", text: "hola" } }), permisos);
  await Hook.enCurso;
  assert.equal(globalThis.enviados.length, 1, "sin IA, al azar");
  assert.notEqual(S.shaDe(globalThis.enviados[0].msg.sticker), S.shaDe(webp("recibido")));
});

test(".stickerazar <tema> busca en lo que la IA vio de cada uno", async () => {
  const chat = nuevoGrupo();
  S.guardarSticker(chat, "x", webp("t1"));
  describir(webp("t1"), "Perro riéndose a carcajadas, para algo gracioso");
  S.guardarSticker(chat, "x", webp("t2"));
  describir(webp("t2"), "gato enojado");
  const client = clienteFalso();
  await Azar.run({ chat, isGroup: true }, { client, text: "perro" });
  assert.equal(S.shaDe(globalThis.enviados.at(-1).msg.sticker), S.shaDe(webp("t1")));
  await Azar.run({ chat, isGroup: true }, { client, text: "ENOJADO" });
  assert.equal(S.shaDe(globalThis.enviados.at(-1).msg.sticker), S.shaDe(webp("t2")));
  await Azar.run({ chat, isGroup: true }, { client, text: "dinosaurio" });
  assert.match(globalThis.enviados.at(-1).msg.text, /No tengo ninguno de "dinosaurio"/);
});

// Her pace is shared with the chat (plugins/_auto-ia.js leaves it in lib/estado-de-plugins.js when she answers): right
// after she says something, a sticker for her gets no sticker back.
test("si recién dijo algo en la charla, no contesta un sticker; pasados los 20 s, sí", async () => {
  const chat = nuevoGrupo();
  // stickers of its own: another test checks that a file goes when no other group has it
  for (const c of ["ritmo-1", "ritmo-2", "ritmo-3"]) S.guardarSticker(chat, "x", webp(c));
  const permisos = { client: clienteFalso(), chat: {}, user: {}, isMod: false, isOwner: false };
  S._dep.random = () => 0.1;
  ritmoDeClaudia.set(chat, Date.now()); // as plugins/_auto-ia.js leaves it when she answers
  globalThis.enviados = [];
  await Hook.before(stickerDe(chat, webp("a-ella-ritmo"), { quoted: { fromMe: true, id: "BOT-RITMO-1" } }), permisos);
  await Hook.enCurso;
  assert.equal(globalThis.enviados.length, 0, "recién habló: no contesta con un sticker");
  ritmoDeClaudia.set(chat, Date.now() - 21 * 1000);
  await Hook.before(stickerDe(chat, webp("a-ella-ritmo"), { quoted: { fromMe: true, id: "BOT-RITMO-2" } }), permisos);
  await Hook.enCurso;
  assert.equal(globalThis.enviados.length, 1, "pasados los 20 s, sí");
});

// The pause between two answers is in lib/estado-de-plugins.js: a reload of the plugin's file (load-functions.js
// imports it as a new module) used to forget it, and the next sticker for her got one back right away.
test("la pausa entre dos stickers de respuesta sobrevive a una recarga del plugin", async () => {
  const chat = nuevoGrupo();
  for (const c of ["recarga-1", "recarga-2", "recarga-3"]) S.guardarSticker(chat, "x", webp(c));
  const permisos = { client: clienteFalso(), chat: {}, user: {}, isMod: false, isOwner: false };
  S._dep.random = () => 0.1;
  ritmoDeClaudia.delete(chat);
  globalThis.enviados = [];
  await Hook.before(stickerDe(chat, webp("a-ella-recarga"), { quoted: { fromMe: true, id: "BOT-RECARGA-1" } }), permisos);
  await Hook.enCurso;
  assert.equal(globalThis.enviados.length, 1, "contesta el primero");
  // Her pace after that sticker would stop the next one too: out of the way, the pause is what's left.
  ritmoDeClaudia.delete(chat);
  const Recargado = (await import(`../plugins/_stickers-grupo.js?recarga=${Date.now()}`)).default;
  await Recargado.before(stickerDe(chat, webp("a-ella-recarga"), { quoted: { fromMe: true, id: "BOT-RECARGA-2" } }), permisos);
  await Recargado.enCurso;
  assert.equal(globalThis.enviados.length, 1, "recargado, no contesta el siguiente enseguida");
});

// The real serializer (lib/wa-socket.js) puts m's properties on Baileys' own prototype: once per run, since a second
// time throws.
let serializado = false;
async function elSerializador() {
  const W = await import("../lib/wa-socket.js");
  if (!serializado) W.serialize();
  serializado = true;
  return W;
}

// A sticker as Baileys hands it over, through the real serializer (lib/wa-socket.js). The first message someone sends
// in a group after their key changes comes with the key ahead of what it carries ({ senderKeyDistributionMessage,
// stickerMessage, messageContextInfo }), and its media went unseen: m.download() gave a bare null instead of a promise,
// and the hook broke on it with "Cannot read properties of null (reading 'catch')" (seen in production).
test("un sticker que llega con la clave del que lo manda se guarda igual, sin romper el gancho", async () => {
  const { proto } = await import("@whiskeysockets/baileys");
  const { smsg } = await elSerializador();
  const decodificado = (o) => proto.Message.decode(proto.Message.encode(o).finish());
  const chat = nuevoGrupo();
  const buffer = webp("con-clave");
  const client = { ...clienteFalso(), downloadM: async (media) => (media?.url ? buffer : Buffer.alloc(0)) };
  // The way Baileys joins the two pieces of a group message (Utils/decode-wa-message.js): the key's, then the content's.
  const message = decodificado({ senderKeyDistributionMessage: { groupId: chat, axolotlSenderKeyDistributionMessage: Buffer.from("clave") } });
  Object.assign(message, decodificado({ stickerMessage: { url: "https://127.0.0.1:9/sticker", mediaKey: Buffer.from("k"), mimetype: "image/webp", fileLength: buffer.length }, messageContextInfo: { deviceListMetadataVersion: 2 } }));
  const m = smsg(client, { key: { remoteJid: chat, fromMe: false, id: "CLAVE1", participant: "ana@lid" }, message });
  assert.equal(m.mtype, "stickerMessage");
  assert.equal(m.mediaType, "stickerMessage");

  const errores = [];
  const original = console.error;
  console.error = (...a) => errores.push(a.map(String).join(" "));
  try {
    await Hook.before(m, { client, chat: {}, user: {}, isMod: false, isOwner: false });
    await Hook.enCurso;
  } finally {
    console.error = original;
  }
  assert.deepEqual(errores, []);
  assert.equal(S.cuantosStickers(chat), 1, "y queda guardado");

  // With nothing to download, download() is a promise all the same, with null: the message's and the quoted one's.
  const texto = smsg(client, { key: { remoteJid: chat, fromMe: false, id: "TEXTO1", participant: "ana@lid" }, message: decodificado({ extendedTextMessage: { text: "hola", contextInfo: { stanzaId: "X", participant: "beto@lid", quotedMessage: { conversation: "chau" } } } }) });
  for (const descarga of [texto.download(), texto.quoted.download()]) {
    assert.ok(descarga instanceof Promise);
    assert.equal(await descarga, null);
  }
});

// A sticker with sound comes wrapped (Baileys 7.2.1 on): { messageContextInfo, audioStickerMessage: { message: {
// stickerMessage } } }, its sound being the sticker's audioMessage. Its type was the wrapper's, so this hook let every
// one go by, and m.quoted was null: none was kept, described or answered. handle-message.js takes it out first.
test("un sticker con sonido es un sticker más: se guarda el webp, y aparte el sonido, y se sabe a quién le contesta", async () => {
  const { proto } = await import("@whiskeysockets/baileys");
  const { smsg, desenvolverStickerConSonido } = await elSerializador();
  const { contestaConSticker } = await import("../plugins/_stickers-grupo.js");
  await sinStickers();
  const chat = nuevoGrupo();
  const buffer = webp("con-sonido");
  const sonido = ogg("con-sonido");
  const bajados = [];
  const client = { ...clienteFalso(), downloadM: async (media, tipo) => (bajados.push([media?.url, tipo]), media?.url?.endsWith("/sticker") ? buffer : sonido) };
  const audioMessage = { url: "https://127.0.0.1:9/sonido", mediaKey: Buffer.from("s"), mimetype: "audio/ogg; codecs=opus", seconds: 5, fileSha256: Buffer.from(S.shaDe(sonido), "hex"), fileLength: sonido.length };
  const contextInfo = { stanzaId: "BOT-SONIDO", participant: "bot@lid", quotedMessage: { conversation: "¿y eso?" } };
  const stickerMessage = { url: "https://127.0.0.1:9/sticker", mediaKey: Buffer.from("k"), mimetype: "image/webp", fileLength: buffer.length, contextInfo, audioMessage };
  const message = proto.Message.decode(proto.Message.encode({ messageContextInfo: { deviceListMetadataVersion: 2 }, audioStickerMessage: { message: { stickerMessage } } }).finish());
  desenvolverStickerConSonido(message);
  const m = smsg(client, { key: { remoteJid: chat, fromMe: false, id: "SONIDO1", participant: "ana@lid" }, message });
  assert.equal(m.mtype, "stickerMessage");
  assert.equal(m.msg.audioMessage?.seconds, 5, "con su sonido adentro");
  assert.equal(m.quoted?.id, "BOT-SONIDO", "y la cita a la vista");
  assert.equal(contestaConSticker(m, { chat: {}, user: {}, isMod: false, isOwner: false }), true, "a ella le puede contestar");

  // With .respuestastickers off, so that it's only kept.
  const callada = { client, chat: { stickersAuto: 0 }, user: {}, isMod: false, isOwner: false };
  respuestasIA = [{ descripcion: "un gato" }, { descripcion: "un maullido" }];
  await Hook.before(m, callada);
  await Hook.enCurso;
  await vuelta();
  assert.deepEqual(llevaban(), ["image", "audio"], "la IA lo mira y lo escucha enseguida");
  assert.deepEqual(bajados, [["https://127.0.0.1:9/sticker", "sticker"], ["https://127.0.0.1:9/sonido", "audio"]]);
  assert.equal(S.cuantosStickers(chat), 1);
  assert.deepEqual(fs.readFileSync(archivo(buffer)), buffer);
  assert.deepEqual(fs.readFileSync(archivoDelSonido(sonido)), sonido);
  assert.equal(sonidoEn(chat, buffer), S.shaDe(sonido));
  assert.equal(S.descripcionDe(S.shaDe(buffer), S.shaDe(sonido)), "un gato. Se escucha: un maullido");

  // Sent again, there or in another group, the sound the bot already has isn't downloaded again.
  bajados.length = 0;
  const otro = nuevoGrupo();
  await Hook.before(smsg(client, { key: { remoteJid: otro, fromMe: false, id: "SONIDO2", participant: "ana@lid" }, message }), callada);
  await Hook.enCurso;
  assert.deepEqual(bajados, [["https://127.0.0.1:9/sticker", "sticker"]]);
  assert.equal(sonidoEn(otro, buffer), S.shaDe(sonido));
  assert.equal(pedidosIA.length, 2, "ni se le pregunta de nuevo a la IA");
});

// ---------- the sound a sticker comes with ----------

test("el sonido queda con el sticker en ese grupo: el primero que trajo, y el que vino mudo lo gana cuando viene con uno", () => {
  const [uno, otro] = [nuevoGrupo(), nuevoGrupo()];
  const gato = webp("gato-sonoro");
  assert.equal(S.guardarSticker(uno, "x", gato), "nuevo");
  assert.equal(sonidoEn(uno, gato), null, "mudo");
  assert.equal(S.guardarSticker(uno, "x", gato, 2000, ogg("miau")), "con sonido");
  assert.equal(sonidoEn(uno, gato), S.shaDe(ogg("miau")));
  assert.equal(S.guardarSticker(uno, "x", gato, 3000), "repetido");
  assert.equal(S.guardarSticker(uno, "x", gato, 4000, ogg("guau")), "repetido");
  assert.equal(sonidoEn(uno, gato), S.shaDe(ogg("miau")), "ni uno mudo ni uno con otro sonido se lo cambian");
  assert.ok(!fs.existsSync(archivoDelSonido(ogg("guau"))));
  assert.equal(F.db.prepare(`SELECT veces FROM stickers_grupo WHERE chat = ?`).pluck().get(uno), 4);

  // The other group's is its own: the same image, mute there, or with something else to say.
  assert.equal(S.guardarSticker(otro, "x", gato), "nuevo");
  assert.equal(sonidoEn(otro, gato), null, "lo que suena en un grupo no pasa a otro");
  assert.equal(S.guardarSticker(otro, "x", gato, 2000, m4a("guau")), "con sonido", "M4A también");
  assert.deepEqual([sonidoEn(uno, gato), sonidoEn(otro, gato)], [ogg("miau"), m4a("guau")].map(S.shaDe));

  // Its file gone by hand, the next one that comes is the one it keeps.
  fs.rmSync(archivoDelSonido(m4a("guau")));
  assert.equal(S.guardarSticker(otro, "x", gato, 3000, ogg("otra vez")), "con sonido");
  assert.equal(sonidoEn(otro, gato), S.shaDe(ogg("otra vez")));

  // What isn't a sound Baileys would send stays out, and the sticker is kept all the same.
  const enorme = Buffer.concat([ogg("largo"), Buffer.alloc(S.STICKERS.SONIDO_BYTES)]);
  for (const [i, malo] of [Buffer.from("<html>error</html>"), Buffer.from("OggS y nada de Opus"), Buffer.alloc(0), enorme, null].entries()) {
    assert.equal(S.guardarSticker(uno, "x", webp(`mal-sonido-${i}`), 5000, malo), "nuevo");
    assert.equal(sonidoEn(uno, webp(`mal-sonido-${i}`)), null, `caso ${i}`);
  }
});

test("sacado el sticker, o pasado el tope, se va también su sonido, si ningún otro grupo lo tiene", () => {
  const [uno, otro] = [nuevoGrupo(), nuevoGrupo()];
  for (const chat of [uno, otro]) S.guardarSticker(chat, "x", webp("ruidoso"), 1000, ogg("ruido"));
  assert.equal(S.sacarSticker(uno, webp("ruidoso")), true);
  assert.ok(fs.existsSync(archivoDelSonido(ogg("ruido"))), "el otro grupo lo sigue teniendo");
  assert.equal(S.sacarSticker(otro, webp("ruidoso")), true);
  assert.ok(!fs.existsSync(archivoDelSonido(ogg("ruido"))));
  assert.equal(sonidoEn(otro, webp("ruidoso")), null);
  assert.equal(S.guardarSticker(otro, "x", webp("ruidoso"), 2000, ogg("ruido")), "sacado");
  assert.ok(!fs.existsSync(archivoDelSonido(ogg("ruido"))), "y no vuelve");

  S.STICKERS.MAX_POR_GRUPO = 1;
  const lleno = nuevoGrupo();
  S.guardarSticker(lleno, "x", webp("viejo"), 1000, ogg("viejo"));
  S.guardarSticker(lleno, "x", webp("nuevo"), 2000, ogg("nuevo"));
  assert.ok(!fs.existsSync(archivoDelSonido(ogg("viejo"))));
  assert.ok(fs.existsSync(archivoDelSonido(ogg("nuevo"))));
});

test("la IA mira la imagen y escucha el sonido cada uno por su lado, y de lo que suena solo se entera el grupo que lo tiene", async () => {
  await sinStickers();
  const [uno, mudo] = [nuevoGrupo(), nuevoGrupo()];
  S.guardarSticker(uno, "x", webp("perro"), 1000, ogg("ladrido"));
  S.guardarSticker(mudo, "x", webp("perro"), 1000);
  respuestasIA = [{ descripcion: "Un perro con lentes, para hacerse el canchero." }, { descripcion: 'una voz que dice "qué hacés, fiera"' }];
  await S.describirPendientes();
  assert.deepEqual(pedidosIA.map((p) => p.opciones.adjuntos), [
    [{ mimeType: "image/webp", datos: webp("perro").toString("base64") }],
    [{ mimeType: "audio/ogg", datos: ogg("ladrido").toString("base64") }],
  ]);
  // What a voice does without words has its place in the sound's question, and each thing goes by its name: moans had
  // come back as a scared man's screams, and as music.
  const [imagen, sonido] = pedidosIA.map((p) => p.texto);
  assert.match(sonido, /una voz sin palabras, qué hace: [^\n]*\bgime\b/);
  assert.match(sonido, /por su nombre, también si es sexual o grosera/);
  assert.match(sonido, /sin copiar la letra/);
  assert.doesNotMatch(imagen, /sonido|escucha/);

  // What it shows is one text for every group; what it says, only where it's said.
  const conSonido = 'Un perro con lentes, para hacerse el canchero. Se escucha: una voz que dice "qué hacés, fiera"';
  assert.deepEqual(S.menuDeStickers(uno), [{ sha: S.shaDe(webp("perro")), descripcion: conSonido }]);
  assert.deepEqual(S.menuDeStickers(mudo), [{ sha: S.shaDe(webp("perro")), descripcion: "Un perro con lentes, para hacerse el canchero." }]);
  assert.equal(S.descripcionDe(S.shaDe(webp("perro")), S.shaDe(ogg("ladrido"))), conSonido);
  assert.equal(S.descripcionDe(S.shaDe(webp("perro"))), "Un perro con lentes, para hacerse el canchero.");
  assert.equal(S.descripcionDe(S.shaDe(webp("otro")), S.shaDe(ogg("ladrido"))), null, "sin haberlo mirado, nada");

  // And .stickerazar finds it by what's heard, too.
  assert.equal(S.buscarSticker(uno, "FIERA"), S.shaDe(webp("perro")));
  assert.equal(S.buscarSticker(mudo, "fiera"), null);
  assert.equal(S.buscarSticker(mudo, "perro"), S.shaDe(webp("perro")));
});

test("si la IA no quiere saber nada con el sonido, lo que muestra se sabe igual, y al sonido le da una vuelta más", async () => {
  await sinStickers();
  const chat = nuevoGrupo();
  const [imagen, cancion] = [webp("cantante"), ogg("un tema conocido")];
  S.guardarSticker(chat, "x", imagen, 1000, cancion);
  const pidio = () => {
    const que = llevaban();
    pedidosIA.length = 0;
    return que;
  };
  const horasDespues = () => {
    F.db.prepare(`UPDATE stickers_sonido SET ultimo_intento = ultimo_intento - ?`).run(S.STICKERS.REINTENTO_MS);
    return S.describirPendientes();
  };
  respuestasIA = [{ descripcion: "una cantante" }, SE_NIEGA];
  await S.describirPendientes();
  assert.deepEqual(pidio(), ["image", "audio"]);
  assert.equal(S.descripcionDe(S.shaDe(imagen), S.shaDe(cancion)), "una cantante");

  await S.describirPendientes();
  assert.deepEqual(pidio(), [], "recién probado: espera");
  // Hours later, the sound once more. The image is known: it isn't asked about again on its own.
  respuestasIA = [SE_NIEGA];
  await horasDespues();
  assert.deepEqual(pidio(), ["audio"]);
  await horasDespues();
  assert.deepEqual(pidio(), [], "y ya no insiste");
  assert.equal(S.descripcionDe(S.shaDe(imagen), S.shaDe(cancion)), "una cantante", "sigue sirviendo por lo que muestra");

  // With nothing told of one, the run stops there: there'd be no quota for the next one either.
  await sinStickers();
  for (const c of ["sin-cuota", "sin-cuota-2"]) S.guardarSticker(chat, "x", webp(c), 1000, ogg(c));
  respuestasIA = [];
  await S.describirPendientes();
  assert.deepEqual(pidio(), ["image", "audio"]);
  assert.equal(S.descripcionDe(S.shaDe(webp("sin-cuota"))), null);
});

test("sin cupo para escuchar uno que ya miró, la corrida para ahí: tampoco lo hay para el siguiente", async () => {
  await sinStickers();
  const chat = nuevoGrupo();
  for (const c of ["s1", "s2"]) {
    S.guardarSticker(chat, "x", webp(c), 1000, ogg(c));
    describir(webp(c), `el ${c}`);
  }
  await S.describirPendientes();
  assert.equal(pedidosIA.length, 1);
});

test("uno que la IA ya había mirado mudo, cuando trae sonido lo escucha, y lo que muestra queda como estaba", async () => {
  await sinStickers();
  const chat = nuevoGrupo();
  S.guardarSticker(chat, "x", webp("ya-visto"));
  describir(webp("ya-visto"), "un pato de goma");
  await S.describirPendientes();
  assert.equal(pedidosIA.length, 0, "no queda nada por mirar");
  // M4A goes through ffmpeg first, which here is a fake one: Gemini takes Ogg.
  const convertidos = [];
  const real = S._dep.convertir;
  S._dep.convertir = async (buffer, ext) => (convertidos.push([buffer, ext]), { data: ogg("convertido") });
  try {
    respuestasIA = [{ descripcion: "un cuac" }];
    const msg = { fileLength: 100, audioMessage: { url: "https://127.0.0.1:9/cuac", fileLength: 100 } };
    await Hook.before(stickerDe(chat, webp("ya-visto"), { msg }), { client: { ...clienteFalso(), downloadM: async () => m4a("cuac") }, chat: {}, user: {}, isMod: false, isOwner: false });
    await Hook.enCurso;
    await vuelta();
    assert.equal(pedidosIA.length, 1, "enseguida, sin esperar a que llegue otro sticker");
  } finally {
    S._dep.convertir = real;
  }
  assert.deepEqual(convertidos, [[m4a("cuac"), "m4a"]]);
  assert.deepEqual(pedidosIA[0].opciones.adjuntos, [{ mimeType: "audio/ogg", datos: ogg("convertido").toString("base64") }]);
  assert.equal(S.descripcionDe(S.shaDe(webp("ya-visto")), S.shaDe(m4a("cuac"))), "un pato de goma. Se escucha: un cuac");

  // A sound with no file, or one ffmpeg can't read, costs no request when the image is known, nor holds back the rest.
  pedidosIA.length = 0;
  for (const cuando of [3000, 4000]) S.guardarSticker(chat, "x", webp("roto"), cuando, ogg("roto"));
  describir(webp("roto"), "un reloj");
  fs.rmSync(archivoDelSonido(ogg("roto")));
  S.guardarSticker(chat, "x", webp("el-que-sigue"), 3000);
  respuestasIA = [{ descripcion: "un tero" }];
  await S.describirPendientes();
  assert.deepEqual(llevaban(), ["image"]);
  assert.equal(S.descripcionDe(S.shaDe(webp("el-que-sigue"))), "un tero");
});

// A sticker as a message quotes it (lib/wa-socket.js), its sha256 with it, and what .infosticker answers, line by line.
const citado = (buffer, extra = {}) => ({ mediaType: "stickerMessage", mediaMessage: { stickerMessage: { fileSha256: Buffer.from(S.shaDe(buffer), "hex") } }, download: async () => buffer, ...extra });
const SIN_BAJAR = { download: async () => assert.fail("no tenía que bajarlo") };
const escribiendo = [];
async function infoDe(chat, quoted) {
  const client = { ...clienteFalso(), sendPresenceUpdate: async (que, donde) => escribiendo.push([que, donde]) };
  escribiendo.length = 0;
  await Info.run({ chat, isGroup: true, quoted }, { client, usedPrefix: ".", command: "infosticker" });
  assert.equal(globalThis.enviados.length, 1);
  return globalThis.enviados[0].msg.text.split("\n");
}
const oido = (buffer, descripcion) => F.db.prepare(`INSERT INTO stickers_sonido (sha, descripcion, intentos, ultimo_intento) VALUES (?, ?, 1, 0)`).run(S.shaDe(buffer), descripcion);
const UNA_VEZ = "📦 Lo mandaron 1 vez en este grupo.";

test(".infosticker: de uno que ya miró dice qué vio, qué escuchó y cuántas veces lo mandaron, sin pedirle nada a la IA", async () => {
  await sinStickers();
  const [chat, mudo] = [nuevoGrupo(), nuevoGrupo()];
  for (let i = 0; i < 4; i++) S.guardarSticker(chat, "x", webp("perrito"), 1000 + i, ogg("gruñido"));
  S.guardarSticker(mudo, "x", webp("perrito"), 1000);
  describir(webp("perrito"), "un perrito con cara de pocos amigos, para mostrar enojo");
  oido(ogg("gruñido"), "un gruñido corto");
  assert.deepEqual(await infoDe(chat, citado(webp("perrito"), SIN_BAJAR)), [
    "👁️ *Vi:* un perrito con cara de pocos amigos, para mostrar enojo",
    "👂 *Escuché:* un gruñido corto",
    "📦 Lo mandaron 4 veces en este grupo.",
  ]);
  // In a group that keeps it mute, nothing of the sound another one has it with.
  assert.deepEqual(await infoDe(mudo, citado(webp("perrito"), SIN_BAJAR)), [
    "👁️ *Vi:* un perrito con cara de pocos amigos, para mostrar enojo",
    "🔇 Lo guardé sin sonido: si al tocarlo suena, mandalo de nuevo.",
    UNA_VEZ,
  ]);
  assert.equal(pedidosIA.length, 0);
  assert.deepEqual(escribiendo, []);

  assert.deepEqual([Info.onlyGroup, Info.onlyAdmin], [true, true], "como .sacarsticker");
  for (const otraCosa of [null, { mediaType: "imageMessage", mtype: "imageMessage" }]) assert.match((await infoDe(chat, otraCosa))[0], /^Respondé a un sticker con \.infosticker /);
});

test(".infosticker: un «@» con un número, escrito en el sticker, no etiqueta a nadie", async () => {
  await sinStickers();
  const chat = nuevoGrupo();
  S.guardarSticker(chat, "x", webp("cartel"), 1000, ogg("cartel"));
  describir(webp("cartel"), 'un cartel que dice "hablale a @59800000001"');
  oido(ogg("cartel"), "una voz que lee @59800000001");
  assert.deepEqual((await infoDe(chat, citado(webp("cartel")))).slice(0, 2), ['👁️ *Vi:* un cartel que dice "hablale a 59800000001"', "👂 *Escuché:* una voz que lee 59800000001"]);
});

test(".infosticker: uno que no miró lo mira en el momento, con el día completo o los intentos gastados, y queda anotado", async () => {
  await sinStickers();
  const chat = nuevoGrupo();
  S.guardarSticker(chat, "x", webp("nuevo"), 1000, ogg("nuevo"));
  S.STICKERS.DESCRIPCIONES_DIA = 0;
  F.db.prepare(`INSERT INTO stickers_descripcion (sha, intentos, ultimo_intento) VALUES (?, ?, ?)`).run(S.shaDe(webp("nuevo")), S.STICKERS.MAX_INTENTOS, Date.now());
  respuestasIA = [{ descripcion: "un gato" }, { descripcion: "un maullido" }];
  const visto = ["👁️ *Vi:* un gato", "👂 *Escuché:* un maullido", UNA_VEZ];
  assert.deepEqual(await infoDe(chat, citado(webp("nuevo"), SIN_BAJAR)), [...visto, "🆕 Lo miré recién."]);
  assert.deepEqual(escribiendo, [["composing", chat]]);
  assert.deepEqual(await infoDe(chat, citado(webp("nuevo"), SIN_BAJAR)), visto);
  assert.deepEqual(llevaban(), ["image", "audio"], "una vez sola");
  assert.equal(S.buscarSticker(chat, "maullido"), S.shaDe(webp("nuevo")), "y desde ahí lo elige por eso");
});

test(".infosticker: de lo que ya sabe no vuelve a preguntar: mira lo que falta mirar y escucha lo que falta escuchar", async () => {
  await sinStickers();
  const chat = nuevoGrupo();
  S.guardarSticker(chat, "x", webp("visto"), 1000, ogg("sin oír"));
  describir(webp("visto"), "un pato de goma");
  respuestasIA = [{ descripcion: "un cuac" }];
  assert.deepEqual(await infoDe(chat, citado(webp("visto"))), ["👁️ *Vi:* un pato de goma", "👂 *Escuché:* un cuac", UNA_VEZ, "🆕 Lo miré recién."]);
  // The same sound on another image: that one alone.
  S.guardarSticker(chat, "x", webp("otra imagen"), 1000, ogg("sin oír"));
  respuestasIA = [{ descripcion: "una patineta" }];
  assert.deepEqual(await infoDe(chat, citado(webp("otra imagen"))), ["👁️ *Vi:* una patineta", "👂 *Escuché:* un cuac", UNA_VEZ, "🆕 Lo miré recién."]);
  assert.deepEqual(llevaban(), ["audio", "image"]);
});

test(".infosticker: si no puede, dice por qué, y eso no le gasta los intentos", async () => {
  await sinStickers();
  const chat = nuevoGrupo();
  const [imagen, sonido] = [webp("difícil"), ogg("difícil")];
  S.guardarSticker(chat, "x", imagen, 1000, sonido);
  const con = (deLaImagen, delSonido = deLaImagen) => ((respuestasIA = [deLaImagen, delSonido]), infoDe(chat, citado(imagen)));
  const nada = (porque) => [`👁️ No lo pude mirar porque ${porque}.`, `👂 Tiene sonido, pero no lo pude escuchar porque ${porque}.`, UNA_VEZ];
  assert.deepEqual(await con({ ok: false, sinCuota: true, porHoy: true }), nada("se me acabó la cuota de la IA por hoy"));
  assert.deepEqual(await con({ ok: false, sinCuota: true, porHoy: false }), nada("la IA se quedó sin cupo, probá en un rato"));
  const bloqueado = { ok: false, sinCuota: false, motivo: "pedido bloqueado (SAFETY)" };
  assert.deepEqual(await con(bloqueado), nada("la IA falló: pedido bloqueado (SAFETY)"));
  assert.deepEqual(await con(SE_NIEGA), nada("la IA falló"));
  assert.deepEqual(await con({ descripcion: "" }), nada("la IA no dijo nada"));
  const intentos = (tabla, buffer) => F.db.prepare(`SELECT intentos FROM ${tabla} WHERE sha = ?`).pluck().get(S.shaDe(buffer));
  assert.deepEqual([intentos("stickers_descripcion", imagen), intentos("stickers_sonido", sonido)], [0, 0]);

  // What the AI won't take leaves the other alone, whichever it is.
  assert.deepEqual(await con(bloqueado, { descripcion: "un grito" }), ["👁️ No lo pude mirar porque la IA falló: pedido bloqueado (SAFETY).", "👂 *Escuché:* un grito", UNA_VEZ, "🆕 Lo miré recién."]);
  F.db.prepare(`DELETE FROM stickers_sonido`).run();
  assert.deepEqual(await con({ descripcion: "una cantante" }, { ok: false, sinCuota: false, motivo: "respuesta cortada o bloqueada (RECITATION)" }), [
    "👁️ *Vi:* una cantante",
    "👂 Tiene sonido, pero no lo pude escuchar porque la IA falló: respuesta cortada o bloqueada (RECITATION).",
    UNA_VEZ,
    "🆕 Lo miré recién.",
  ]);
  fs.rmSync(archivoDelSonido(sonido));
  pedidosIA.length = 0;
  assert.deepEqual(await con(), ["👁️ *Vi:* una cantante", "👂 Tiene sonido, pero no lo pude escuchar porque no pude preparar el sonido para la IA.", UNA_VEZ]);
  assert.equal(pedidosIA.length, 0);
});

test(".infosticker: de uno que el grupo no tiene, o que un admin sacó, dice qué se ve y que ahí no lo manda", async () => {
  await sinStickers();
  const [chat, otro] = [nuevoGrupo(), nuevoGrupo()];
  respuestasIA = [{ descripcion: "un loro" }];
  const ajeno = "📦 No lo tengo guardado en este grupo: acá no lo mando, ni sé si tiene sonido.";
  assert.deepEqual(await infoDe(chat, citado(webp("ajeno"))), ["👁️ *Vi:* un loro", ajeno, "🆕 Lo miré recién."]);
  assert.deepEqual([S.cuantosStickers(chat), fs.existsSync(archivo(webp("ajeno")))], [0, false], "y no lo guarda");
  // Another group has it, with its sound: that isn't told here.
  S.guardarSticker(otro, "x", webp("ajeno"), 1000, ogg("ajeno"));
  oido(ogg("ajeno"), "un silbido");
  assert.deepEqual(await infoDe(chat, citado(webp("ajeno"), SIN_BAJAR)), ["👁️ *Vi:* un loro", ajeno]);

  S.guardarSticker(chat, "x", webp("feo"), 1000, ogg("feo"));
  S.sacarSticker(chat, webp("feo"));
  respuestasIA = [{ descripcion: "un payaso" }];
  assert.deepEqual(await infoDe(chat, citado(webp("feo"))), ["👁️ *Vi:* un payaso", "🚫 Un admin lo sacó con .sacarsticker: acá no lo mando.", "🆕 Lo miré recién."]);
  assert.equal(S.cuantosStickers(chat), 0);
});

test(".infosticker: lo baja solo si no lo tiene, y tiene que ser el que se citó", async () => {
  await sinStickers();
  const chat = nuevoGrupo();
  S.guardarSticker(chat, "x", webp("sin sello"));
  describir(webp("sin sello"), "un sapo");
  const sinSello = (download) => ({ mediaType: "stickerMessage", mediaMessage: { stickerMessage: {} }, download });
  assert.deepEqual((await infoDe(chat, sinSello(async () => webp("sin sello")))).slice(0, 1), ["👁️ *Vi:* un sapo"], "si la cita no dice cuál es, lo dice el archivo");
  assert.deepEqual(await infoDe(chat, sinSello(async () => Promise.reject(new Error("410")))), ["No pude bajar ese sticker, probá de nuevo."]);
  assert.deepEqual(await infoDe(chat, sinSello(undefined)), ["No pude bajar ese sticker, probá de nuevo."]);

  const falla = async (download, porque) => assert.equal((await infoDe(chat, citado(webp("lejano"), { download })))[0], `👁️ No lo pude mirar porque ${porque}.`);
  await falla(async () => Promise.reject(new Error("410")), "no lo pude bajar");
  await falla(async () => webp("otro"), "no lo pude bajar");
  const animado = Buffer.from("PK\u0003\u0004 un sticker Lottie");
  assert.equal((await infoDe(chat, citado(animado)))[0], "👁️ No lo pude mirar porque no es de un formato que la IA pueda mirar.");
  assert.equal(pedidosIA.length, 0);
  assert.equal(S.descripcionDe(S.shaDe(webp("lejano"))), null);
});

test(".infosticker: uno que ya está mirando lo espera, en vez de pedírselo dos veces a la IA", async () => {
  await sinStickers();
  const chat = nuevoGrupo();
  S.guardarSticker(chat, "x", webp("recién llegado"), 1000, ogg("recién llegado"));
  let soltar;
  const compuerta = new Promise((r) => (soltar = r));
  let pedidos = 0;
  S._dep.preguntar = async (texto, { adjuntos }) => (pedidos++, await compuerta, { ok: true, texto: JSON.stringify({ descripcion: adjuntos[0].mimeType === "image/webp" ? "un pato" : "un cuac" }) });
  const corrida = S.describirPendientes();
  const respuesta = infoDe(chat, citado(webp("recién llegado")));
  await vuelta();
  const enCurso = pedidos;
  soltar();
  assert.deepEqual(await respuesta, ["👁️ *Vi:* un pato", "👂 *Escuché:* un cuac", UNA_VEZ, "🆕 Lo miré recién."]);
  await corrida;
  assert.deepEqual([enCurso, pedidos], [2, 2], "la imagen y el sonido, una vez cada uno");
});

test(".infosticker: si lo está mirando mudo, por otro grupo, acá lo escucha igual", async () => {
  await sinStickers();
  const [mudo, chat] = [nuevoGrupo(), nuevoGrupo()];
  S.guardarSticker(mudo, "x", webp("a medias"), 1000);
  let soltar;
  const compuerta = new Promise((r) => (soltar = r));
  const pedidos = [];
  S._dep.preguntar = async (texto, { adjuntos: [{ mimeType }] }) => (pedidos.push(mimeType), await compuerta, { ok: true, texto: JSON.stringify({ descripcion: mimeType === "image/webp" ? "un pato" : "un cuac" }) });
  const corrida = S.describirPendientes();
  S.guardarSticker(chat, "x", webp("a medias"), 1000, ogg("a medias"));
  const respuesta = infoDe(chat, citado(webp("a medias")));
  await vuelta();
  soltar();
  assert.deepEqual(await respuesta, ["👁️ *Vi:* un pato", "👂 *Escuché:* un cuac", UNA_VEZ, "🆕 Lo miré recién."]);
  await corrida;
  assert.deepEqual(pedidos, ["image/webp", "image/webp", "audio/ogg"]);
});

// What the AI heard with an older question (PREGUNTA_DEL_SONIDO, database-schema.js) is heard again; what it saw stays.
test("lo que escuchó con una pregunta vieja lo escucha de nuevo después de arrancar, y lo de la pregunta de ahora queda", async () => {
  await sinStickers();
  const { ponerAlDia } = await import("../database-schema.js");
  const chat = nuevoGrupo();
  S.guardarSticker(chat, "x", webp("mal oído"), 1000, ogg("mal oído"));
  describir(webp("mal oído"), "un hombre asustado");
  oido(ogg("mal oído"), "gritos desesperados de un hombre asustado"); // the column's default, the first question
  const desde = () => [S.descripcionDe(S.shaDe(webp("mal oído")), S.shaDe(ogg("mal oído"))), llevaban()];
  await S.describirPendientes();
  assert.deepEqual(desde(), ["un hombre asustado. Se escucha: gritos desesperados de un hombre asustado", []]);
  ponerAlDia(F.db);
  respuestasIA = [{ descripcion: "gemidos exagerados" }];
  await S.describirPendientes();
  assert.deepEqual(desde(), ["un hombre asustado. Se escucha: gemidos exagerados", ["audio"]]);
  ponerAlDia(F.db); // the next start
  await S.describirPendientes();
  assert.deepEqual(desde(), ["un hombre asustado. Se escucha: gemidos exagerados", ["audio"]], "una vez sola");
});

test("lo que manda sale con el sonido con que vino al grupo, y en su memoria queda que lo tiene", async () => {
  const [chat, mudo] = [nuevoGrupo(), nuevoGrupo()];
  S.guardarSticker(chat, "x", webp("sonoro"), 1000, ogg("sonoro"));
  S.guardarSticker(mudo, "x", webp("sonoro"), 1000);
  const client = clienteFalso();
  globalThis.enviados = [];
  await S.mandarStickerAlAzar(client, chat, null, { suyo: true });
  await S.mandarSticker(client, chat, S.shaDe(webp("sonoro")), null, { suyo: true });
  await S.mandarSticker(client, mudo, S.shaDe(webp("sonoro")), null, { suyo: true });
  assert.deepEqual(globalThis.enviados.map((e) => e.msg), [{ sticker: webp("sonoro"), sound: ogg("sonoro") }, { sticker: webp("sonoro"), sound: ogg("sonoro") }, { sticker: webp("sonoro") }]);
  const enMemoria = (donde) => C.contextoChat.get(donde).map((e) => [e.texto, e.sha, e.sonido, e.comando]);
  assert.deepEqual(enMemoria(chat), Array(2).fill(["💟 (sticker con sonido)", S.shaDe(webp("sonoro")), S.shaDe(ogg("sonoro")), false]));
  assert.deepEqual(enMemoria(mudo), [["💟 (sticker)", S.shaDe(webp("sonoro")), undefined, false]]);
});

// In a group with .antistickersonido on, people's are deleted, and hers can't be the only ones that sound. She has to
// pick them by what they show, then: by a sound nobody will hear, it'd be an odd choice. What's kept stays as it was.
test("con .antistickersonido, los que manda salen mudos y los elige por lo que muestran; apagado, vuelven a sonar", async () => {
  const chat = nuevoGrupo();
  F.initDataDB({ chat, sender: "x@lid", senderJid: "", pushName: "X" });
  for (const cual of ["gato", "perro"]) {
    S.guardarSticker(chat, "x", webp(`filtro-${cual}`), 1000, ogg(`filtro-${cual}`));
    describir(webp(`filtro-${cual}`), `un ${cual}`);
    F.db.prepare(`INSERT INTO stickers_sonido (sha, descripcion, intentos, ultimo_intento) VALUES (?, ?, 1, 0)`).run(S.shaDe(ogg(`filtro-${cual}`)), `una bocina para el ${cual}`);
  }
  const client = clienteFalso();
  const gato = S.shaDe(webp("filtro-gato"));
  const loQuePasa = async () => {
    globalThis.enviados = [];
    C.contextoChat.delete(chat);
    await S.mandarSticker(client, chat, gato, null, { suyo: true });
    await S.mandarStickerAlAzar(client, chat);
    return {
      salen: globalThis.enviados.map((e) => Object.keys(e.msg).join(" ")),
      enMemoria: C.contextoChat.get(chat).map((e) => [e.texto, e.sonido]),
      menu: S.menuDeStickers(chat).map((s) => s.descripcion).sort(),
      buscados: [S.buscarSticker(chat, "gato"), Boolean(S.buscarSticker(chat, "bocina"))],
    };
  };
  const suenan = {
    salen: ["sticker sound", "sticker sound"],
    enMemoria: [["💟 (sticker con sonido)", S.shaDe(ogg("filtro-gato"))]],
    menu: ["un gato. Se escucha: una bocina para el gato", "un perro. Se escucha: una bocina para el perro"],
    buscados: [gato, true],
  };
  assert.deepEqual(await loQuePasa(), suenan);
  F.updateChat(chat, { antiStickerSonido: 1 });
  assert.deepEqual(await loQuePasa(), { salen: ["sticker", "sticker"], enMemoria: [["💟 (sticker)", undefined]], menu: ["un gato", "un perro"], buscados: [gato, false] });
  F.updateChat(chat, { antiStickerSonido: 0 });
  assert.deepEqual(await loQuePasa(), suenan);
});

test("si Baileys no puede con el sonido, el sticker sale igual, mudo; si falla por otra cosa, no se manda dos veces", async () => {
  const chat = nuevoGrupo();
  S.guardarSticker(chat, "x", webp("larguísimo"), 1000, ogg("de un minuto"));
  // An error as Baileys throws them, with its status inside.
  const deBaileys = (texto, statusCode) => Object.assign(new Error(texto), { output: { statusCode } });
  let falla = deBaileys("Sticker sound is too long", 400);
  const intentos = [];
  const client = {
    ...clienteFalso(),
    sendMessage: async (jid, msg) => {
      intentos.push(Object.keys(msg));
      if (msg.sound) throw falla;
      return { key: { id: "MUDO1" } };
    },
  };
  const enviado = await S.mandarStickerAlAzar(client, chat, null, { suyo: true });
  assert.equal(enviado.key.id, "MUDO1");
  assert.deepEqual(intentos, [["sticker", "sound"], ["sticker"]]);
  assert.deepEqual(C.contextoChat.get(chat).map((e) => [e.texto, e.sonido]), [["💟 (sticker)", undefined]], "como salió");

  intentos.length = 0;
  falla = deBaileys("Connection Closed", 428);
  await assert.rejects(S.mandarStickerAlAzar(client, chat, null, { suyo: true }), /Connection Closed/);
  assert.deepEqual(intentos, [["sticker", "sound"]]);
});

test("cuando le contestan con un sticker con sonido, elige con qué responder escuchándolo; si no se puede bajar, por la imagen", async () => {
  await sinStickers();
  const client = { ...clienteFalso(), downloadM: async () => ogg("jaja") };
  S._dep.random = () => 0.1;
  const errores = [];
  const real = console.error;
  console.error = (...a) => errores.push(a.map(String).join(" "));
  const eleccion = async (client, id) => {
    const chat = nuevoGrupo();
    for (const c of ["r1", "r2", "r3"]) {
      S.guardarSticker(chat, "x", webp(c));
      describir(webp(c), `sticker ${c}`);
    }
    elecciones = [{ numero: 1 }];
    globalThis.enviados = [];
    pedidosIA.length = 0;
    const recibido = webp(`risa-${id}`);
    const msg = { fileLength: recibido.length, audioMessage: { url: "https://127.0.0.1:9/risa", fileLength: 100 } };
    await Hook.before(stickerDe(chat, recibido, { msg, quoted: { fromMe: true, id, text: "se me cayó el café" } }), { client, chat: {}, user: {}, isMod: false, isOwner: false });
    await Hook.enCurso;
    assert.equal(globalThis.enviados.length, 1);
    return { chat, recibido, pedido: pedidosIA.find((p) => p.opciones.schema?.properties?.numero) };
  };
  try {
    const oido = await eleccion(client, "RISA1");
    assert.match(oido.pedido.texto, /que tiene sonido: es el audio/);
    assert.deepEqual(oido.pedido.opciones.adjuntos.map((a) => a.mimeType), ["image/webp", "audio/ogg"]);
    assert.equal(sonidoEn(oido.chat, oido.recibido), S.shaDe(ogg("jaja")));
    assert.deepEqual(errores, []);

    const sinBajar = await eleccion({ ...client, downloadM: async () => Promise.reject(new Error("se cortó")) }, "RISA2");
    assert.doesNotMatch(sinBajar.pedido.texto, /sonido/);
    assert.deepEqual(sinBajar.pedido.opciones.adjuntos.map((a) => a.mimeType), ["image/webp"]);
    assert.equal(S.cuantosStickers(sinBajar.chat), 4, "guardado, sin su sonido");
    assert.equal(sonidoEn(sinBajar.chat, sinBajar.recibido), null);
    assert.equal(errores.length, 1);
    assert.match(errores[0], /no se pudo bajar el sonido de un sticker: se cortó/);
  } finally {
    console.error = real;
  }
});

test("limpiarDescripcion saca las comillas que envuelven todo, no las de lo que dice el sticker", () => {
  assert.equal(S.limpiarDescripcion('  "un perro   riendo"  '), "un perro riendo");
  assert.equal(S.limpiarDescripcion("“un perro riendo”"), "un perro riendo");
  assert.equal(S.limpiarDescripcion('un perro que dice "chau"'), 'un perro que dice "chau"');
  assert.equal(S.limpiarDescripcion('"hola" y después "chau"'), '"hola" y después "chau"');
  assert.equal(S.limpiarDescripcion(undefined), "");
  assert.equal(S.limpiarDescripcion("x".repeat(500)).length, S.STICKERS.MAX_LARGO_DESCRIPCION);
});
