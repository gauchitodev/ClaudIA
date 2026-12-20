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

let F, S, V, C, RITMO, Hook, Azar, Sacar;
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
test("un sticker con sonido es un sticker más: se guarda el webp, sin el sonido, y se sabe a quién le contesta", async () => {
  const { proto } = await import("@whiskeysockets/baileys");
  const { smsg, desenvolverStickerConSonido } = await elSerializador();
  const { contestaConSticker } = await import("../plugins/_stickers-grupo.js");
  const chat = nuevoGrupo();
  const buffer = webp("con-sonido");
  const bajados = [];
  // The sound is no webp: downloaded instead of the sticker, guardarSticker would turn it down.
  const client = { ...clienteFalso(), downloadM: async (media) => (bajados.push(media?.url), media?.url?.endsWith("/sticker") ? buffer : Buffer.from("OggS")) };
  const audioMessage = { url: "https://127.0.0.1:9/sonido", mediaKey: Buffer.from("s"), mimetype: "audio/ogg; codecs=opus", seconds: 5 };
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
  await Hook.before(m, { client, chat: { stickersAuto: 0 }, user: {}, isMod: false, isOwner: false });
  await Hook.enCurso;
  assert.deepEqual(bajados, ["https://127.0.0.1:9/sticker"], "se baja el sticker, no el sonido");
  assert.equal(S.cuantosStickers(chat), 1);
  assert.ok(fs.existsSync(archivo(buffer)));
});
