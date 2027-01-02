import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { conectar } from "../whatsapp/conectar.js";
import { crearConexion } from "../whatsapp/conexion.js";
import { enDifusion, esDifusion } from "../whatsapp/difusion.js";
import { _dep as RED, RECONEXION } from "../whatsapp/reconexion.js";
import { abrirSesion, cerrarSesion } from "../whatsapp/sesion.js";
import { _dep as VERSION } from "../whatsapp/version-wa.js";

// The connection, run with sockets that never connect: each test says what WhatsApp does, and looks at what the bot did
// about it. Time passes when the test says so (pasa).

const WEB = [2, 3000, 1];
const CERRADA = (codigo, mas = {}) => ({ connection: "close", lastDisconnect: { error: { output: { statusCode: codigo }, message: "Stream Errored", ...mas } } });
// Long enough for whatever was waiting on a promise: none of these waits on anything else.
const quieto = async () => {
  for (let i = 0; i < 20; i++) await new Promise(setImmediate);
};

// What libsignal (under Baileys) writes goes straight to the console, which the first connection wraps: in place from
// before it.
const informado = [];
console.info = (...partes) => void informado.push(partes[0]);

// A bot with its connection, in a folder of its own: its sockets as they were made, what was said on the console, and
// what each of its pieces was asked. noAbre: which tries at making a socket fail.
async function bot(t, { al = {}, numero, baileys, conSesion = null, noAbre = [] } = {}) {
  const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), "core-conectar-"));
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const dichos = [];
  for (const nivel of ["log", "error"]) t.mock.method(console, nivel, (...partes) => void dichos.push(partes.map(String).join(" ")));
  t.mock.method(VERSION, "deWhatsApp", async () => ({ version: WEB, isLatest: true }));
  t.mock.method(RED, "lookup", async () => "1.2.3.4");
  t.after(() => {
    cerrarSesion(carpeta);
    fs.rmSync(carpeta, { recursive: true, force: true });
  });
  if (conSesion) {
    const { state, saveCreds } = abrirSesion(carpeta);
    Object.assign(state.creds, conSesion);
    await saveCreds();
  }

  const { conexion } = crearConexion();
  const sockets = [];
  let intentos = 0;
  const pedidos = [];
  const salidas = [];
  const anotar = (que) => (...datos) => void pedidos.push([que, ...datos]);
  const primero = await conectar({
    conexion,
    makeWASocket: (opciones) => {
      if (noAbre.includes(++intentos)) throw new Error("SQLITE_IOERR");
      const socket = {
        n: sockets.length + 1,
        opciones,
        enDifusion: esDifusion(),
        ev: new EventEmitter(),
        authState: { creds: opciones.auth.creds },
        requestPairingCode: async (n) => (anotar("código")(n), "ABCD1234"),
      };
      sockets.push(socket);
      return socket;
    },
    grupos: { metadataDe: async (client, chat) => ({ id: chat, de: client.n }), aplicarCambioDeGrupo: anotar("grupo"), aplicarCambioDeChat: anotar("chat"), vaciar: anotar("vaciar") },
    owners: { confirmarOwnersCadaTanto: anotar("owners") },
    reenvios: { mensajeParaReenviar: () => undefined },
    carpeta,
    numero,
    baileys,
    al,
    salir: (codigo) => void salidas.push(codigo),
  });
  const que = (nombre) => pedidos.filter(([cual]) => cual === nombre).map(([, ...datos]) => datos);
  const pasa = async (ms) => {
    await quieto(); // hayRed
    t.mock.timers.tick(ms);
    await quieto();
  };
  return { conexion, sockets, primero, pedidos, que, salidas, dichos, carpeta, pasa, avisar: (evento, dato) => conexion.client.ev.emit(evento, dato) };
}

test("conectar: cada conexión hace un socket nuevo, y el bot lo encuentra siempre en conexion.client", async (t) => {
  const b = await bot(t);
  assert.equal(b.sockets.length, 1);
  assert.equal(b.conexion.client, b.sockets[0]);
  assert.equal(b.primero, b.sockets[0]);
  assert.equal(b.conexion.botConectado, false, "todavía no abrió");
  b.avisar("connection.update", { connection: "open" });
  assert.equal(b.conexion.botConectado, true);
  assert.ok(Math.abs(b.conexion.horaConexion - Date.now()) < 5000);
  b.avisar("connection.update", CERRADA(428));
  assert.equal(b.conexion.botConectado, false);
  assert.ok(b.conexion.horaCaida > 0);
  await b.pasa(4999);
  assert.equal(b.sockets.length, 1, "todavía espera");
  await b.pasa(1);
  assert.equal(b.sockets.length, 2);
  assert.equal(b.conexion.client, b.sockets[1]);
  b.avisar("connection.update", { connection: "open" });
  assert.deepEqual([b.conexion.botConectado, b.conexion.horaCaida], [true, 0]);
});

test("conectar: le da a Baileys la sesión guardada, guarda cada cambio, y le pide que guarde lo que manda por un rato", async (t) => {
  const b = await bot(t, { conSesion: { advSecretKey: "la-de-antes" } });
  const { opciones } = b.sockets[0];
  assert.equal(opciones.auth.creds.advSecretKey, "la-de-antes");
  await opciones.auth.keys.set({ session: { "ana.0": Buffer.from("clave") } });
  assert.deepEqual(await abrirSesion(b.carpeta).state.keys.get("session", ["ana.0"]), { "ana.0": Buffer.from("clave") });
  opciones.auth.creds.advSecretKey = "otra";
  b.avisar("creds.update", {});
  assert.equal(abrirSesion(b.carpeta).state.creds.advSecretKey, "otra");
  assert.deepEqual(opciones.recentMessageCache, { maxMessages: 512, ttlMs: 5 * 60 * 1000 });
  assert.equal(opciones.getMessage({ id: "X" }), undefined);
  assert.equal(opciones.shouldSyncHistoryMessage(), false);
  assert.deepEqual(opciones.version, WEB);
  assert.deepEqual(b.conexion.versionWA, WEB);
});

// Without it Baileys asks WhatsApp who's in the group on every message the bot sends there: the shortest way to being
// rate-limited.
test("conectar: Baileys saca la gente de cada grupo de la copia del bot, con el socket que haya", async (t) => {
  const b = await bot(t);
  const [{ opciones }] = b.sockets;
  assert.deepEqual(await opciones.cachedGroupMetadata("a@g.us"), { id: "a@g.us", de: 1 });
  b.avisar("connection.update", CERRADA(428));
  await b.pasa(5000);
  assert.deepEqual(await opciones.cachedGroupMetadata("a@g.us"), { id: "a@g.us", de: 2 });
});

// With one, Baileys builds a preview of every link the bot sends, fetching it from the bot's own network.
test("conectar: no pide vistas previas de los links, y lo de «baileys» va encima de lo del core", async (t) => {
  const b = await bot(t, { baileys: { waWebSocketUrl: "ws://127.0.0.1:1", markOnlineOnConnect: false } });
  const { opciones } = b.sockets[0];
  assert.equal("generateHighQualityLinkPreview" in opciones, false);
  assert.deepEqual([opciones.waWebSocketUrl, opciones.markOnlineOnConnect, opciones.syncFullHistory], ["ws://127.0.0.1:1", false, false]);
});

test("conectar: sin número muestra el QR, y con número pide el código a los 3 segundos", async (t) => {
  const conQR = await bot(t);
  conQR.avisar("connection.update", { qr: "2@algo" });
  assert.ok(conQR.dichos.some((d) => d.includes("Escaneá este QR")));
  assert.deepEqual(conQR.que("código"), []);
  t.mock.reset();

  const conNumero = await bot(t, { numero: "59899111222" });
  conNumero.avisar("connection.update", { qr: "2@algo" });
  assert.equal(conNumero.dichos.some((d) => d.includes("Escaneá este QR")), false);
  await conNumero.pasa(2999);
  assert.deepEqual(conNumero.que("código"), []);
  await conNumero.pasa(1);
  assert.deepEqual(conNumero.que("código"), [["59899111222"]]);
  assert.ok(conNumero.dichos.some((d) => d.includes("CÓDIGO DE VINCULACIÓN: ABCD-1234")));
});

// Asking for a code writes over who the bot is, and WhatsApp closes a paired session that comes back with that.
test("conectar: con la sesión vinculada no pide ningún código, ni si se vinculó mientras esperaba", async (t) => {
  const vinculado = await bot(t, { numero: "59899111222", conSesion: { account: { details: "x" } } });
  await vinculado.pasa(3000);
  assert.deepEqual(vinculado.que("código"), []);
  t.mock.reset();

  const justo = await bot(t, { numero: "59899111222" });
  justo.sockets[0].authState.creds.account = { details: "x" };
  await justo.pasa(3000);
  assert.deepEqual(justo.que("código"), []);
});

test("conectar: al abrirse avisa si es la primera vez y cuánto estuvo caído, con todo ya al día", async (t) => {
  const abiertas = [];
  const b = await bot(t, { al: { abrir: (como) => void abiertas.push([como, b.conexion.botConectado, b.conexion.horaCaida, b.que("vaciar").length]) } });
  b.avisar("connection.update", { connection: "open" });
  assert.deepEqual(abiertas, [[{ primera: true, caidaMs: 0 }, true, 0, 0]], "la primera: nada que vaciar");
  b.avisar("connection.update", CERRADA(408));
  b.conexion.horaCaida -= 7 * 60 * 1000;
  await b.pasa(5000);
  b.avisar("connection.update", { connection: "open" });
  const [{ primera, caidaMs }, conectado, horaCaida, vaciadas] = abiertas[1];
  assert.deepEqual([primera, conectado, horaCaida, vaciadas], [false, true, 0, 1], "lo que pasó mientras tanto no llegó: las copias de los grupos se van");
  assert.ok(caidaMs >= 7 * 60 * 1000 && caidaMs < 8 * 60 * 1000, `${caidaMs}`);
  assert.equal(b.que("owners").length, 2, "quiénes son los owners, cada vez que se abre");
});

test("conectar: cada vez que cierra avisa con el código, también un intento que falla, y espera un poco más", async (t) => {
  const cierres = [];
  const b = await bot(t, { al: { cerrar: (codigo) => void cierres.push(codigo) } });
  b.avisar("connection.update", { connection: "open" });
  b.avisar("connection.update", CERRADA(428, { data: { tag: "ack", attrs: { id: "1" } } }));
  const caida = b.conexion.horaCaida;
  await b.pasa(5000);
  b.avisar("connection.update", CERRADA(undefined));
  assert.equal(b.conexion.horaCaida, caida, "sigue contando desde la primera");
  await b.pasa(5000);
  assert.equal(b.sockets.length, 2, "el segundo intento espera 10");
  await b.pasa(5000);
  assert.equal(b.sockets.length, 3);
  assert.deepEqual(cierres, [428, undefined]);
  const avisos = b.dichos.filter((d) => d.includes("Conexión cerrada"));
  assert.match(avisos[0], /código 428, red: sí, motivo: Stream Errored · ack · \{"id":"1"\}\)\. Aguantó 0s conectado\. Reconectando en 5s \(intento 1\/20\)/);
  assert.match(avisos[1], /código desconocido, .*Reconectando en 10s \(intento 2\/20\)/);
  b.avisar("connection.update", { connection: "open" });
  b.avisar("connection.update", CERRADA(428));
  await b.pasa(5000);
  assert.equal(b.sockets.length, 4, "conectado, vuelve a contar desde 5");
});

// The session couldn't be read right then, say. With nothing trying again, the bot stayed up and disconnected until
// someone started it again.
test("conectar: si no puede ni abrir la conexión nueva, es un intento que falló, y vuelve a probar", async (t) => {
  const cierres = [];
  const b = await bot(t, { noAbre: [2], al: { cerrar: (codigo) => void cierres.push(codigo) } });
  b.avisar("connection.update", { connection: "open" });
  b.avisar("connection.update", CERRADA(428));
  await b.pasa(5000);
  assert.deepEqual([b.sockets.length, cierres], [1, [428, undefined]]);
  assert.ok(b.dichos.some((d) => /código desconocido, red: sí, motivo: SQLITE_IOERR\)\. Reconectando en 10s \(intento 2\/20\)/.test(d)), b.dichos.join("\n"));
  await b.pasa(10_000);
  assert.equal(b.sockets.length, 2);
  assert.equal(b.conexion.client, b.sockets[1]);
});

// Another connection took the session: back at once, the two would take it from each other for ever.
test("conectar: si otra conexión lo reemplaza (440) espera cinco minutos", async (t) => {
  const b = await bot(t);
  b.avisar("connection.update", CERRADA(440));
  await b.pasa(5 * 60 * 1000 - 1);
  assert.equal(b.sockets.length, 1);
  assert.ok(b.dichos.some((d) => d.includes("¿hay otra copia del bot corriendo con estas credenciales?")));
  await b.pasa(1);
  assert.equal(b.sockets.length, 2);
});

test("conectar: dos cierres de un mismo socket son una sola reconexión", async (t) => {
  const b = await bot(t);
  b.avisar("connection.update", CERRADA(428));
  b.avisar("connection.update", CERRADA(428));
  await b.pasa(60_000);
  assert.equal(b.sockets.length, 2);
});

test("conectar: la versión de WhatsApp Web se pregunta una vez, y de nuevo si la rechazan (405)", async (t) => {
  const b = await bot(t);
  const veces = () => VERSION.deWhatsApp.mock.callCount();
  b.avisar("connection.update", CERRADA(428));
  await b.pasa(5000);
  assert.deepEqual([b.sockets.length, veces()], [2, 1]);
  b.avisar("connection.update", CERRADA(405));
  await b.pasa(10_000);
  assert.deepEqual([b.sockets.length, veces()], [3, 2]);
});

test("conectar: tras cinco rechazos seguidos termina para que no lo relancen (0), y uno de la red no cuenta", async (t) => {
  const b = await bot(t);
  const cerrar = async (codigo) => {
    b.avisar("connection.update", CERRADA(codigo));
    await b.pasa(60_000);
  };
  for (const codigo of [403, 403, 403, 403, 408, 403, 403, 403, 403]) await cerrar(codigo);
  b.avisar("connection.update", { connection: "open" });
  for (const codigo of [403, 403, 403, 403]) await cerrar(codigo);
  assert.deepEqual(b.salidas, [], "ni los de antes de haber podido conectarse");
  const sockets = b.sockets.length;
  await cerrar(403);
  assert.deepEqual(b.salidas, [0]);
  assert.equal(b.sockets.length, sockets, "y no vuelve a probar");
});

test("conectar: si no puede volver en todos los intentos, termina para que lo relancen (1)", async (t) => {
  const b = await bot(t);
  for (let i = 0; i < RECONEXION.MAX_INTENTOS; i++) {
    b.avisar("connection.update", CERRADA(408));
    await b.pasa(60_000);
  }
  assert.deepEqual([b.salidas, b.sockets.length], [[], RECONEXION.MAX_INTENTOS + 1]);
  b.avisar("connection.update", CERRADA(408));
  await b.pasa(1999);
  assert.deepEqual(b.salidas, []);
  await b.pasa(1);
  assert.deepEqual(b.salidas, [1]);
});

test("conectar: si WhatsApp cierra la sesión, la borra y termina (0), aunque no la pueda borrar", async (t) => {
  const b = await bot(t, { conSesion: { advSecretKey: "x" } });
  assert.ok(fs.readdirSync(b.carpeta).length > 0);
  b.avisar("connection.update", CERRADA(401));
  assert.deepEqual(fs.readdirSync(b.carpeta), []);
  await b.pasa(2000);
  assert.deepEqual([b.salidas, b.sockets.length], [[0], 1]);
  t.mock.reset();

  const trabado = await bot(t, { conSesion: { advSecretKey: "x" } });
  t.mock.method(fs, "readdirSync", () => {
    throw new Error("EBUSY");
  });
  trabado.avisar("connection.update", CERRADA(401));
  await trabado.pasa(2000);
  assert.deepEqual(trabado.salidas, [0]);
  assert.ok(trabado.dichos.some((d) => d.includes(`hay que vaciar ${trabado.carpeta}/ a mano`)));
});

test("conectar: cada mensaje de la tanda va al bot en orden dentro de su chat, con cuándo llegó y cómo", async (t) => {
  const vistos = [];
  const b = await bot(t, { al: { mensaje: async (client, m) => void vistos.push([client.n, m.key.id, m._upsertType, Math.abs(m._llegada - Date.now()) < 5000]) } });
  const de = (chat, id, mas = { message: { conversation: "hola" } }) => ({ key: { remoteJid: chat, id }, ...mas });
  b.avisar("messages.upsert", {
    type: "notify",
    messages: [
      de("a@g.us", "1"),
      de("b@g.us", "2"),
      de("a@g.us", "3", { messageStubType: 27 }), // a notice of the group's
      de("a@g.us", "4", {}), // nothing in it
      { key: { remoteJid: "a@g.us", id: "5", isViewOnce: true } }, // a view-once: WhatsApp keeps what's in it
      de("status@broadcast", "6"),
      null,
    ],
  });
  await quieto();
  assert.deepEqual(vistos.filter(([, id]) => id !== "2"), [[1, "1", "notify", true], [1, "3", "notify", true], [1, "5", "notify", true]]);
  assert.equal(vistos.length, 4);
});

// Encrypted, an edit says nothing as it comes, and went unseen: Baileys opens it, and tells of it as a change.
test("conectar: una edición cifrada le llega al bot una vez, abierta; la común, también una; y la que no se abre, ninguna", async (t) => {
  const vistos = [];
  const b = await bot(t, { al: { mensaje: async (client, m) => void vistos.push([m.key.id, m.message.protocolMessage?.key.id, m.message.protocolMessage?.editedMessage.conversation, m._upsertType, m._llegada > 0]) } });
  const key = (id) => ({ remoteJid: "a@g.us", fromMe: false, id, participant: "ana@lid" });
  const cifrada = (id, de) => ({ key: key(id), message: { secretEncryptedMessage: { targetMessageKey: key(de), secretEncType: 2 } } });
  const cambio = (id, texto) => ({ key: key(id), update: { message: { editedMessage: { message: { conversation: texto } } } } });
  b.avisar("messages.upsert", { type: "notify", messages: [cifrada("2", "1")] });
  b.avisar("messages.upsert", { type: "notify", messages: [cifrada("3", "no lo vio")] });
  b.avisar("messages.update", [cambio("1", "vendo bici a $ 3.500"), { key: key("1"), update: { status: 4 } }]);
  b.avisar("messages.upsert", { type: "append", messages: [{ key: key("5"), message: { protocolMessage: { key: key("4"), type: 14, editedMessage: { conversation: "vendo silla" } } } }] });
  b.avisar("messages.update", [cambio("4", "vendo silla")]);
  await quieto();
  assert.deepEqual(vistos, [["2", "1", "vendo bici a $ 3.500", "notify", true], ["5", "4", "vendo silla", "append", true]]);
});

// Baileys puts together what came while the bot was away: the new text in its message, wrapped, and it read as empty.
test("conectar: un mensaje que se editó mientras el bot no estaba llega como quedó", async (t) => {
  const vistos = [];
  const b = await bot(t, { al: { mensaje: async (client, m) => void vistos.push([m.key.id, m.message]) } });
  const de = (id, message) => ({ key: { remoteJid: "a@g.us", id }, message });
  const nota = { protocolMessage: { key: { id: "1" }, type: 14, editedMessage: { conversation: "vendo radio a $ 300" } } };
  b.avisar("messages.upsert", { type: "append", messages: [de("1", { editedMessage: { message: { conversation: "vendo radio a $ 300" } } }), de("2", nota), de("3", { editedMessage: { message: nota } })] });
  await quieto();
  assert.deepEqual(vistos, [["1", { conversation: "vendo radio a $ 300" }], ["2", nota], ["3", { editedMessage: { message: nota } }]]);
});

test("conectar: un chat no espera a otro, y dentro de cada uno van de a uno", async (t) => {
  const pasos = [];
  let seguir;
  const b = await bot(t, {
    al: {
      mensaje: async (client, { key }) => {
        pasos.push(`entra ${key.id}`);
        if (key.id === "a1") await new Promise((r) => (seguir = r));
        pasos.push(`sale ${key.id}`);
      },
    },
  });
  const m = (id) => ({ key: { remoteJid: `${id[0]}@g.us`, id }, message: { conversation: "x" } });
  b.avisar("messages.upsert", { type: "notify", messages: ["a1", "a2", "b1"].map(m) });
  await quieto();
  assert.deepEqual(pasos, ["entra a1", "entra b1", "sale b1"]);
  seguir();
  await quieto();
  assert.deepEqual(pasos.slice(3), ["sale a1", "entra a2", "sale a2"]);
});

// A command counts as stale a minute after it came in (despachador.js): one that waited behind the rest of its batch
// came in when the others did.
test("conectar: cuándo llegó cada uno es cuándo llegó la tanda, no cuándo le tocó", async (t) => {
  let ahora = 1_800_000_000_000;
  const llegadas = [];
  const b = await bot(t, {
    al: {
      mensaje: async (client, m) => {
        llegadas.push(m._llegada);
        ahora += 90_000;
      },
    },
  });
  t.mock.method(Date, "now", () => ahora);
  const m = (id) => ({ key: { remoteJid: "a@g.us", id }, message: { conversation: "x" } });
  b.avisar("messages.upsert", { type: "notify", messages: [m("1"), m("2"), m("3")] });
  await quieto();
  assert.deepEqual(llegadas, [1_800_000_000_000, 1_800_000_000_000, 1_800_000_000_000]);
});

test("conectar: un mensaje temporal llega como cualquier otro, y uno que falla no frena a los que siguen", async (t) => {
  const vistos = [];
  const b = await bot(t, {
    al: {
      mensaje: async (client, m) => {
        vistos.push(Object.keys(m.message)[0]);
        if (vistos.length === 1) throw new Error("este falla");
      },
    },
  });
  const key = { remoteJid: "a@g.us" };
  b.avisar("messages.upsert", { type: "append", messages: [{ key, message: { ephemeralMessage: { message: { conversation: "x" } } } }, { key, message: { imageMessage: {} } }] });
  await quieto();
  assert.deepEqual(vistos, ["conversation", "imageMessage"]);
});

// A batch still going when the connection falls: what's left of it is answered by the socket that came after.
test("conectar: lo que queda de una tanda se contesta por el socket nuevo", async (t) => {
  const vistos = [];
  let seguir;
  const b = await bot(t, {
    al: {
      mensaje: async (client) => {
        vistos.push(client.n);
        if (vistos.length === 1) await new Promise((r) => (seguir = r));
      },
    },
  });
  const m = (id) => ({ key: { remoteJid: "a@g.us", id }, message: { conversation: "x" } });
  b.avisar("messages.upsert", { type: "notify", messages: [m("1"), m("2")] });
  b.avisar("connection.update", CERRADA(428));
  await b.pasa(5000);
  seguir();
  await quieto();
  assert.deepEqual(vistos, [1, 2]);
});

// What people say is answered at once, though what the bot says to several groups waits its turn among them: Baileys
// may hand over a message from inside one of those sends, and a send of those may be what closes the connection.
test("conectar: los mensajes y la reconexión quedan fuera de cualquier difusión", async (t) => {
  const vistos = [];
  const b = await bot(t, { al: { mensaje: async () => void vistos.push(esDifusion()) } });
  enDifusion(() => b.avisar("messages.upsert", { type: "notify", messages: [{ key: { remoteJid: "a@g.us" }, message: { conversation: "x" } }] }));
  await quieto();
  assert.deepEqual(vistos, [false]);
  // With real timers: a mocked one runs what it was given in the context of whoever moves the time, not of whoever set
  // it.
  t.mock.timers.reset();
  const paso = RECONEXION.PASO_MS;
  t.after(() => (RECONEXION.PASO_MS = paso));
  RECONEXION.PASO_MS = 1;
  enDifusion(() => b.avisar("connection.update", CERRADA(428)));
  for (let i = 0; i < 200 && b.sockets.length < 2; i++) await new Promise((sigue) => setTimeout(sigue, 5));
  assert.deepEqual(b.sockets.map((s) => s.enDifusion), [false, false]);
});

// Keys and all, a few thousand times a day.
test("conectar: las sesiones que libsignal escribe enteras no llegan a la consola, y lo demás sí", async (t) => {
  await bot(t);
  console.info("Closing session:", { rootKey: "secreta" });
  console.info("otra cosa");
  assert.deepEqual(informado, ["otra cosa"]);
});

test("conectar: cada cambio de la gente, cada reacción y cada cambio de un grupo van con el socket", async (t) => {
  const vistos = [];
  const b = await bot(t, { al: { participantes: (client, e) => void vistos.push([client.n, e.action]), reaccion: (client, r) => void vistos.push([client.n, r.reaction.text]) } });
  b.avisar("group-participants.update", { id: "a@g.us", participants: [], action: "add" });
  b.avisar("messages.reaction", [{ reaction: { text: "🔥" } }, { reaction: { text: "❤️" } }]);
  assert.deepEqual(vistos, [[1, "add"], [1, "🔥"], [1, "❤️"]]);
  b.avisar("groups.update", [{ id: "a@g.us", announce: true }, { id: "b@g.us" }]);
  b.avisar("chats.update", [{ id: "a@g.us", ephemeralExpiration: 86400 }]);
  b.avisar("groups.update", undefined);
  assert.deepEqual(b.que("grupo").map(([client, cambio]) => [client.n, cambio.id]), [[1, "a@g.us"], [1, "b@g.us"]]);
  assert.deepEqual(b.que("chat").map(([client, cambio]) => [client.n, cambio.ephemeralExpiration]), [[1, 86400]]);
});

test("conectar: lo que falla en lo que hace el bot no llega a la conexión", async (t) => {
  const falla = () => {
    throw new Error("sin base");
  };
  const b = await bot(t, { al: { abrir: falla, cerrar: falla, participantes: async () => falla(), reaccion: falla } });
  b.avisar("connection.update", { connection: "open" });
  b.avisar("group-participants.update", { id: "a@g.us" });
  b.avisar("messages.reaction", [{}, {}]);
  b.avisar("connection.update", CERRADA(428));
  await b.pasa(5000);
  assert.equal(b.sockets.length, 2, "vuelve igual");
  const errores = b.dichos.filter((d) => d.includes("[conexion] error"));
  assert.deepEqual(errores.map((d) => d.match(/«(\w+)»/)[1]).sort(), ["abrir", "cerrar", "participantes", "reaccion", "reaccion"]);
});

test("conectar: un bot que no atiende nada anda igual, y uno con un nombre mal escrito no arranca", async (t) => {
  const b = await bot(t);
  b.avisar("connection.update", { connection: "open" });
  b.avisar("messages.upsert", { type: "notify", messages: [{ key: { remoteJid: "a@g.us" }, message: { conversation: "x" } }] });
  b.avisar("group-participants.update", { id: "a@g.us" });
  await quieto();
  assert.deepEqual(b.dichos.filter((d) => /error|undefined/i.test(d)), []);
  assert.throws(() => conectar({ al: { mensajes: () => {} } }), /conectar no conoce «mensajes» en al\. Lo que recibe: mensaje, participantes, reaccion, abrir, cerrar\./);
  assert.throws(() => conectar({ numeroDelBot: "1" }), /conectar no conoce «numeroDelBot»/);
});
