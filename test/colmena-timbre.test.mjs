import { test, before, beforeEach, afterEach, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { prepararBase, clienteFalso } from "./helpers.mjs";
import { servidorFalso, sinRespuesta, CODIGO } from "./colmena-falsa.mjs";
import { configuracion } from "../lib/configuracion.js";
import { conexion } from "../lib/conexion.js";

// The hive's doorbell (lib/colmena-timbre.js): a connection the bot keeps open to a hive whose operator its owner lets
// ask something, down which the server says that something was asked. Then the bot sends its heartbeat at once, and
// what was asked comes in the answer. The server is the fake one (test/colmena-falsa.mjs), which opens a doorbell as
// the real one does: a body that stays open, with a comment first.
const SERVIDOR = "https://colmena.example.org";
const AHORA = new Date(2026, 11, 5, 12, 0, 0).getTime();
const SEG = 1000;
const MIN = 60 * SEG;
// A ring, as the server sends it.
const SUENA = 'event: requests\ndata: {"waiting": 1}\n\n';

let C, T, P;
let servidor, reloj, logs;
const consola = { log: console.log, warn: console.warn, error: console.error };
const depReal = {};

// What lib/estado-del-bot.js gives, as little as paraElServidor reads.
const ESTADO = {
  version: "v3.23.0", node: "v26.4.0", zona: "America/Montevideo", baileys: { version: "7.0.0-rc14", parche: "puesto" }, encendidaMs: 1000, conectado: true, conectadaMs: 500,
  ia: { modelo: null, enPausa: [] }, descargas: { enCurso: 0, enCola: 0 }, pendientes: [], backup: null, baseBytes: 1, grupos: 1, usuarios: 1, plugins: 1,
  cache: { grupos: 1, aciertos: 0, pedidos: 0 }, reenvios: {}, enMemoria: { chats: 0, grupos: 0, mensajes: 0 }, memoriaBytes: 1, carga: 0, bateria: null,
};

const rutas = () => servidor.pedidos.map((p) => `${p.metodo} ${p.url.slice(SERVIDOR.length)}`);
const abiertos = () => servidor.timbres.filter((t) => !t.cerrado);
const token = () => JSON.parse(fs.readFileSync(C.COLMENA.ARCHIVO, "utf8")).token;

// What the bot does on its own (a ring's heartbeat, a doorbell's end), waited for a few seconds at most: past that the
// test fails, instead of hanging.
async function aTiempo(promesa, que, ms = 3000) {
  let tope;
  try {
    return await Promise.race([promesa, new Promise((_, rechazar) => (tope = setTimeout(() => rechazar(new Error(`no llegó a tiempo: ${que}`)), ms)))]);
  } finally {
    clearTimeout(tope);
  }
}

// Settled when the server gets a request to that path.
function llegaA(ruta) {
  return new Promise((resolver) => {
    const antes = servidor.espera;
    servidor.espera = (camino, quien) => {
      if (camino.endsWith(ruta)) {
        servidor.espera = antes;
        resolver(quien);
      }
      return antes?.(camino, quien);
    };
  });
}

// A sign of life down the open doorbell, as the real server's comments every 15 seconds, which the fake doesn't send:
// a ring, whose heartbeat says it was read.
async function vive() {
  const salio = llegaA("/heartbeat");
  abiertos()[0].decir(SUENA);
  await aTiempo(salio, "el aviso del timbre");
}

// Settled with the next requests that reach whoever does them, and the hive they came from.
const atendidos = () => new Promise((resolver) => (C._dep.atender = async (lista, _client, deDonde) => resolver({ lista, deDonde })));

// .colmena, as the owner types it by private. Returns what the bot answered.
async function colmena(texto = "") {
  const client = (conexion.client = clienteFalso());
  await P.run({ chat: "59899111222@s.whatsapp.net", isGroup: false, sender: "owner@lid" }, { client, args: texto.trim() ? texto.trim().split(/\s+/) : [] });
  assert.equal(globalThis.enviados.length, 1, "una sola respuesta");
  return globalThis.enviados[0].msg.text;
}

before(async () => {
  await prepararBase("colmena-timbre");
  C = await import("../lib/colmena.js");
  T = await import("../lib/colmena-timbre.js");
  P = (await import("../plugins/colmena.js")).default;
  Object.assign(depReal, { c: { ...C._dep }, t: { ...T._dep } });
});

beforeEach(async () => {
  C._olvidar();
  T._olvidar();
  fs.rmSync(C.COLMENA.ARCHIVO, { recursive: true, force: true });
  configuracion.colmena = { servidor: SERVIDOR };
  configuracion.colmenas = undefined;
  configuracion.botVersion = "v3.23.0";
  conexion.client = clienteFalso();
  conexion.botConectado = true;
  servidor = servidorFalso();
  reloj = { ahora: AHORA };
  C._dep.fetch = (...a) => servidor.fetch(...a);
  C._dep.ahora = () => reloj.ahora;
  T._dep.ahora = () => reloj.ahora;
  C._dep.ejecutar = async () => ({ stdout: "a4fac2e0c1b2d3e4f5a6b7c8d9e0f1a2b3c4d5e6\n" });
  C._dep.estado = async () => structuredClone(ESTADO);
  C._dep.uso = () => ({ dias: [], comandos: [] });
  C._dep.atender = async () => [];
  logs = [];
  for (const nivel of ["log", "warn", "error"]) console[nivel] = (...a) => logs.push(`${nivel}: ${a.join(" ")}`);
  assert.equal((await C.conectar(CODIGO)).ok, true);
  servidor.pedidos.length = 0;
  logs.length = 0;
});

afterEach(() => {
  T._olvidar();
  Object.assign(console, consola);
});

after(() => {
  C._olvidar();
  T._olvidar();
  Object.assign(C._dep, depReal.c);
  Object.assign(T._dep, depReal.t);
});

// ---------- when it's open ----------

test("timbre: se abre solo hacia la colmena que deja pedirle algo, con su token y sin seguir redirecciones", async () => {
  await T.revisarTimbres();
  assert.deepEqual(rutas(), [], "con debug apagado no hay nada por qué sonar");
  assert.equal(T.estadoDelTimbre(SERVIDOR), null);
  // Nor does the token go out for it.
  assert.equal(await C.abrirTimbre(SERVIDOR), null);
  assert.deepEqual(rutas(), []);
  assert.equal(C.fijarDebug("read"), true);
  await T.revisarTimbres();
  assert.deepEqual(rutas(), ["GET /v1/nodes/events"]);
  const [pedido] = servidor.pedidos;
  assert.deepEqual(
    { token: pedido.token, acepta: pedido.acepta, redirect: pedido.redirect, cuerpo: pedido.cuerpo, tope: pedido.conTope },
    { token: token(), acepta: "text/event-stream", redirect: "error", cuerpo: undefined, tope: true },
  );
  assert.deepEqual(T.estadoDelTimbre(SERVIDOR), { abierto: true });
  assert.deepEqual(logs, ["log: 🔔 Colmena: abrí el timbre: lo que pida quien la lleva me llega al instante."]);
  // Open, another look leaves it as it is.
  await T.revisarTimbres();
  assert.equal(servidor.timbres.length, 1);
});

test("timbre: cuando suena manda el aviso en ese momento, y lo que pidió el operador llega en la respuesta", async () => {
  C.fijarDebug("read");
  await T.revisarTimbres();
  servidor.pendientes.push({ id: "pedido-1", name: "log" });
  const llegan = atendidos();
  abiertos()[0].decir(SUENA);
  assert.deepEqual(await aTiempo(llegan, "lo que pidió"), { lista: [{ id: "pedido-1", name: "log" }], deDonde: SERVIDOR });
  assert.deepEqual(rutas(), ["GET /v1/nodes/events", "POST /v1/nodes/heartbeat"]);
  assert.equal(servidor.pedidos[1].token, token());
});

test("timbre: lo que suena con un aviso en viaje manda uno más cuando vuelve, y uno solo", async () => {
  let soltar;
  const compuerta = new Promise((resolver) => (soltar = resolver));
  servidor.espera = (ruta) => (ruta.endsWith("/heartbeat") ? compuerta : null);
  const salio = llegaA("/heartbeat");
  const primero = C.latirYa(SERVIDOR);
  await aTiempo(salio, "el primer aviso");
  const segundo = C.latirYa(SERVIDOR);
  assert.equal(C.latirYa(SERVIDOR), segundo, "los que suenan mientras tanto esperan el mismo");
  assert.deepEqual(rutas(), ["POST /v1/nodes/heartbeat"], "ninguno sale con otro en viaje");
  soltar();
  assert.equal((await aTiempo(primero, "el primero")).ok, true);
  assert.equal((await aTiempo(segundo, "el que sigue")).ok, true);
  assert.deepEqual(rutas(), ["POST /v1/nodes/heartbeat", "POST /v1/nodes/heartbeat"]);
});

test("timbre: lo que suena con el aviso del reloj en viaje sale cuando vuelve, no los dos juntos", async () => {
  let soltar;
  const compuerta = new Promise((resolver) => (soltar = resolver));
  servidor.espera = (ruta) => (ruta.endsWith("/heartbeat") ? compuerta : null);
  const salio = llegaA("/heartbeat");
  const primero = C.COLMENA.PRIMERO_MS;
  C.COLMENA.PRIMERO_MS = 0;
  try {
    C.iniciarColmena();
    await aTiempo(salio, "el aviso del reloj");
    const otro = C.latirYa(SERVIDOR);
    await aTiempo(new Promise((r) => setImmediate(r)), "una vuelta");
    assert.deepEqual(rutas(), ["POST /v1/nodes/heartbeat"], "no sale otro con el del reloj en viaje");
    soltar();
    assert.equal((await aTiempo(otro, "el que sigue")).ok, true);
    assert.deepEqual(rutas(), ["POST /v1/nodes/heartbeat", "POST /v1/nodes/heartbeat"]);
  } finally {
    C.COLMENA.PRIMERO_MS = primero;
    C._olvidar();
  }
});

test("timbre: arranca con el reloj de la colmena, y mira por primera vez con su primer aviso", async (t) => {
  C.fijarDebug("read");
  t.mock.timers.enable({ apis: ["setTimeout"] });
  // Loading the doorbell's file and what a heartbeat awaits are no timers: a few turns of the event loop see them through.
  const pasar = async (ms) => {
    t.mock.timers.tick(ms);
    for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
  };
  C.iniciarColmena();
  await pasar(0);
  await pasar(MIN - 1);
  assert.deepEqual(rutas(), []);
  await pasar(1);
  assert.deepEqual(rutas().sort(), ["GET /v1/nodes/events", "POST /v1/nodes/heartbeat"]);
  await pasar(T.TIMBRE.REVISAR_MS);
  assert.equal(servidor.timbres.length, 1, "abierto, no abre otro");
  // The server ends it, as it does every so often: it's opened again at the next look.
  reloj.ahora += 15 * MIN;
  abiertos()[0].cerrar();
  await aTiempo(T._fin(SERVIDOR), "que termine");
  await pasar(T.TIMBRE.REVISAR_MS);
  assert.equal(abiertos().length, 1);
  assert.equal(servidor.timbres.length, 2);
  C._olvidar();
  assert.deepEqual(abiertos(), [], "y se cierra con el reloj");
});

// ---------- when it closes ----------

test("timbre: con los chats prendidos se abre aunque debug esté apagado, y se cierra al apagarlos", async () => {
  assert.equal(C.fijarChat(true), true);
  await T.revisarTimbres();
  assert.deepEqual(rutas(), ["GET /v1/nodes/events"]);
  assert.deepEqual(T.estadoDelTimbre(SERVIDOR), { abierto: true });
  C.fijarChat(false);
  await T.revisarTimbres();
  await aTiempo(T._fin(SERVIDOR), "que se cierre");
  assert.deepEqual(abiertos(), []);
  assert.equal(await C.abrirTimbre(SERVIDOR), null, "ni sale el token");
  assert.deepEqual(rutas(), ["GET /v1/nodes/events"]);
});

test("timbre: se cierra cuando el owner ya no deja pedirle nada, y no se vuelve a abrir", async () => {
  C.fijarDebug("all");
  await T.revisarTimbres();
  assert.equal(abiertos().length, 1);
  C.fijarDebug("off");
  await T.revisarTimbres();
  await aTiempo(T._fin(SERVIDOR), "que se cierre");
  assert.deepEqual(abiertos(), []);
  await T.revisarTimbres();
  assert.deepEqual(rutas(), ["GET /v1/nodes/events"]);
  assert.equal(T.estadoDelTimbre(SERVIDOR), null);
  assert.ok(!logs.some((l) => l.startsWith("warn")), "cerrarlo no es una falla");
});

test("timbre: se cierra al conectarse de nuevo y al salir, y el nuevo va con las credenciales nuevas", async () => {
  C.fijarDebug("read");
  await T.revisarTimbres();
  const viejo = token();
  servidor.codigos.set("0TR0-C0D1-G0S2", "Tablet nueva");
  assert.equal((await C.conectar("0TR0-C0D1-G0S2")).ok, true);
  await T.revisarTimbres();
  await aTiempo(T._fin(SERVIDOR), "que se cierre");
  assert.deepEqual(abiertos(), []);
  // A new connection starts with debug off: nothing to ring for until the owner says so.
  await T.revisarTimbres();
  assert.equal(servidor.timbres.length, 1);
  C.fijarDebug("read");
  await T.revisarTimbres();
  assert.equal(abiertos().length, 1);
  assert.deepEqual([servidor.timbres[0].token, abiertos()[0].token], [viejo, token()]);
  await C.salir();
  await T.revisarTimbres();
  await aTiempo(T._fin(SERVIDOR), "que se cierre");
  assert.deepEqual(abiertos(), []);
  await T.revisarTimbres();
  assert.equal(servidor.timbres.length, 2);
  assert.ok(!logs.some((l) => l.startsWith("warn")), logs.join("\n"));
});

test("timbre: con credenciales nuevas no espera lo que esperaba con las viejas, y el abierto con las viejas se cierra", async () => {
  // The server doesn't know it: an hour until it's tried again with these credentials.
  servidor.nodos.clear();
  C.fijarDebug("read");
  await T.revisarTimbres();
  assert.deepEqual(T.estadoDelTimbre(SERVIDOR), { abierto: false, motivo: "el servidor no me reconoce" });
  // Connected again and turned on before the next look: tried at once, with the new ones.
  servidor.codigos.set("0TR0-C0D1-G0S2", "Tablet nueva");
  assert.equal((await C.conectar("0TR0-C0D1-G0S2")).ok, true);
  C.fijarDebug("read");
  await T.revisarTimbres();
  assert.equal(abiertos().length, 1);
  assert.equal(abiertos()[0].token, token());
  // The same with one open: it's closed, and the next look opens it with the newest.
  servidor.codigos.set("0TR0-C0D1-G0S3", "Tablet más nueva");
  assert.equal((await C.conectar("0TR0-C0D1-G0S3")).ok, true);
  C.fijarDebug("read");
  await T.revisarTimbres();
  await aTiempo(T._fin(SERVIDOR), "que se cierre");
  assert.deepEqual(abiertos(), []);
  await T.revisarTimbres();
  assert.equal(abiertos().length, 1);
  assert.equal(abiertos()[0].token, token());
  assert.equal(servidor.timbres.length, 2);
});

test("timbre: cerrado mientras se abría, no queda abierto ni se anota nada", async () => {
  let soltar;
  const compuerta = new Promise((resolver) => (soltar = resolver));
  servidor.espera = (ruta) => (ruta.endsWith("/events") ? compuerta : null);
  C.fijarDebug("read");
  const abriendo = T.revisarTimbres();
  await aTiempo(new Promise((r) => setImmediate(r)), "una vuelta");
  assert.deepEqual(rutas(), ["GET /v1/nodes/events"]);
  C.fijarDebug("off");
  await T.revisarTimbres();
  await aTiempo(abriendo, "que se termine de abrir");
  await aTiempo(T._fin(SERVIDOR), "que se cierre");
  soltar();
  assert.deepEqual(abiertos(), []);
  assert.equal(T.estadoDelTimbre(SERVIDOR), null);
  assert.deepEqual(logs, []);
  await T.revisarTimbres();
  assert.deepEqual(rutas(), ["GET /v1/nodes/events"]);
});

test("timbre: uno que se queda callado 45 s se da por cortado, y se vuelve a abrir", async () => {
  C.fijarDebug("read");
  await T.revisarTimbres();
  reloj.ahora += 40 * SEG;
  // Whatever comes is a sign of life: a ring, as here, or the server's comments.
  const salio = llegaA("/heartbeat");
  abiertos()[0].decir(SUENA);
  await aTiempo(salio, "el aviso del timbre");
  reloj.ahora += 44 * SEG;
  await T.revisarTimbres();
  assert.equal(abiertos().length, 1);
  reloj.ahora += SEG;
  await T.revisarTimbres();
  await aTiempo(T._fin(SERVIDOR), "que se cierre");
  assert.deepEqual(abiertos(), []);
  assert.deepEqual(T.estadoDelTimbre(SERVIDOR), { abierto: false, motivo: "no dijo nada en 45 s" });
  // Once isn't told: it's most often the server restarting, and the next try finds it back.
  assert.deepEqual(logs, ["log: 🔔 Colmena: abrí el timbre: lo que pida quien la lleva me llega al instante."]);
  reloj.ahora += 5 * SEG;
  await T.revisarTimbres();
  assert.equal(abiertos().length, 1);
  // Twice in a row, it is.
  reloj.ahora += 45 * SEG;
  await T.revisarTimbres();
  await aTiempo(T._fin(SERVIDOR), "que se cierre");
  assert.deepEqual(logs.slice(1), ["warn: ⚠️ Colmena: el timbre no anda (no dijo nada en 45 s): lo que pida quien la lleva me llega con el próximo aviso."]);
});

// ---------- when it doesn't work ----------

test("timbre: si el servidor lo corta enseguida, prueba de nuevo cada vez más espaciado, y si duró lo abre otra vez al toque", async () => {
  C.fijarDebug("read");
  await T.revisarTimbres();
  // How long it took to open again each time the server ended it as soon as it opened it.
  const esperas = [];
  for (let vez = 0; vez < 8; vez++) {
    abiertos()[0].cerrar();
    await aTiempo(T._fin(SERVIDOR), "que termine");
    const desde = reloj.ahora;
    for (let s = 0; s < 400 && !abiertos().length; s++) {
      reloj.ahora += SEG;
      await T.revisarTimbres();
    }
    esperas.push((reloj.ahora - desde) / SEG);
  }
  assert.deepEqual(esperas, [5, 10, 20, 40, 80, 160, 300, 300]);
  assert.deepEqual(logs.slice(1), ["warn: ⚠️ Colmena: el timbre no anda (el servidor lo cerró enseguida): lo que pida quien la lleva me llega con el próximo aviso."], "una vez, no en cada vuelta");
  // Open a minute, it works again: said once.
  reloj.ahora += 40 * SEG;
  await vive();
  reloj.ahora += 20 * SEG;
  await T.revisarTimbres();
  assert.equal(logs.at(-1), "log: 🔔 Colmena: el timbre volvió a andar.");
  // One the server ends after it was open a while ended as they do: open again at the next look.
  reloj.ahora += 14 * MIN;
  abiertos()[0].cerrar();
  await aTiempo(T._fin(SERVIDOR), "que termine");
  await T.revisarTimbres();
  assert.equal(abiertos().length, 1);
  // And the waits start over, and one failure alone isn't told.
  abiertos()[0].cerrar();
  await aTiempo(T._fin(SERVIDOR), "que termine");
  reloj.ahora += 4 * SEG;
  await T.revisarTimbres();
  assert.deepEqual(abiertos(), []);
  reloj.ahora += SEG;
  await T.revisarTimbres();
  assert.equal(abiertos().length, 1);
  // Open a minute: it said nothing, so it has nothing to take back.
  const dichas = logs.length;
  reloj.ahora += 40 * SEG;
  await vive();
  reloj.ahora += 20 * SEG;
  await T.revisarTimbres();
  assert.equal(logs.length, dichas, logs.slice(dichas).join("\n"));
  assert.equal(logs.filter((l) => l.startsWith("warn")).length, 1);
});

test("timbre: un servidor que todavía no lo tiene se vuelve a probar en una hora, y el log lo dice una vez", async () => {
  servidor.sinTimbre = true;
  C.fijarDebug("read");
  await T.revisarTimbres();
  assert.deepEqual(T.estadoDelTimbre(SERVIDOR), { abierto: false, motivo: "ese servidor todavía no lo tiene" });
  // Told at once: it's an hour until it's tried again.
  assert.equal(logs.length, 1);
  reloj.ahora += 59 * MIN;
  await T.revisarTimbres();
  assert.equal(rutas().length, 1);
  reloj.ahora += MIN;
  await T.revisarTimbres();
  assert.equal(rutas().length, 2);
  servidor.sinTimbre = false;
  reloj.ahora += 60 * MIN;
  await T.revisarTimbres();
  assert.deepEqual(T.estadoDelTimbre(SERVIDOR), { abierto: true });
  // It works again once it has been open a minute: not before.
  reloj.ahora += 5 * SEG;
  await T.revisarTimbres();
  assert.equal(logs.length, 1);
  reloj.ahora += 35 * SEG;
  await vive();
  reloj.ahora += 20 * SEG;
  await T.revisarTimbres();
  assert.deepEqual(logs, [
    "warn: ⚠️ Colmena: el timbre no anda (ese servidor todavía no lo tiene): lo que pida quien la lleva me llega con el próximo aviso.",
    "log: 🔔 Colmena: el timbre volvió a andar.",
  ]);
});

test("timbre: dice por qué no anda: nadie contesta, un error, algo que no es un timbre, o el servidor no la reconoce", async () => {
  C.fijarDebug("read");
  const motivos = [];
  const probar = async (preparar) => {
    preparar();
    reloj.ahora += 61 * MIN;
    await T.revisarTimbres();
    motivos.push(T.estadoDelTimbre(SERVIDOR).motivo);
  };
  await probar(() => (servidor.falla = sinRespuesta("ECONNREFUSED")));
  await probar(() => Object.assign(servidor, { falla: null, responde: [502, undefined] }));
  // What a proxy would answer for it: a page.
  await probar(() => (servidor.responde = [200, { ok: true }]));
  // A server whose path is there for another method.
  await probar(() => (servidor.responde = [405, { detail: "Method Not Allowed" }]));
  await probar(() => {
    servidor.responde = null;
    servidor.nodos.clear();
  });
  assert.deepEqual(motivos, [
    "no hay nadie atendiendo en esa dirección",
    "el servidor respondió 502",
    "lo que contestó no es un timbre",
    "ese servidor todavía no lo tiene",
    "el servidor no me reconoce",
  ]);
  // Not known, it asks again in an hour, as the heartbeat does.
  const veces = rutas().length;
  reloj.ahora += 59 * MIN;
  await T.revisarTimbres();
  assert.equal(rutas().length, veces);
  reloj.ahora += MIN;
  await T.revisarTimbres();
  assert.equal(rutas().length, veces + 1);
  // Turned off, it's forgotten; on again, it's tried at once.
  C.fijarDebug("off");
  await T.revisarTimbres();
  assert.equal(T.estadoDelTimbre(SERVIDOR), null);
  C.fijarDebug("read");
  await T.revisarTimbres();
  assert.equal(rutas().length, veces + 2);
});

// ---------- what the owner sees ----------

test("timbre: .colmena debug dice si lo que pide le llega al instante", async () => {
  C.fijarDebug("read");
  assert.ok(!(await colmena("debug")).includes("timbre"), "mientras no se sabe, nada");
  await T.revisarTimbres();
  const [nivel, timbre] = (await colmena("debug")).split("\n");
  assert.ok(nivel.startsWith("🔎 Quien lleva la colmena me puede pedir diagnósticos"), nivel);
  assert.equal(timbre, "🔔 Lo que pide me llega al instante: tengo abierto el timbre.");
  C.fijarDebug("off");
  await T.revisarTimbres();
  await aTiempo(T._fin(SERVIDOR), "que se cierre");
  servidor.sinTimbre = true;
  C.fijarDebug("read");
  await T.revisarTimbres();
  assert.ok((await colmena("debug")).includes("\n⚠️ El timbre no anda (ese servidor todavía no lo tiene): lo que pide me llega con el próximo aviso.\n"));
  C.fijarDebug("off");
  assert.ok(!(await colmena("debug")).includes("timbre"), "apagado, no hay timbre que contar");
});

// ---------- how it reads what comes ----------

test("timbre: lee los eventos como un navegador, aunque lleguen partidos", async () => {
  const leer = async (...trozos) => {
    const cuerpo = new ReadableStream({
      start(c) {
        for (const trozo of trozos) c.enqueue(typeof trozo === "string" ? new TextEncoder().encode(trozo) : trozo);
        c.close();
      },
    });
    const eventos = [];
    for await (const evento of T.leerEventos(cuerpo)) eventos.push(evento);
    return eventos;
  };
  assert.deepEqual(await leer(": abierto\n\n", ": ping\n\n", SUENA), [{ tipo: "requests", datos: '{"waiting": 1}' }]);
  // Cut anywhere, ending its lines in \r\n, \r or \n, a BOM first, data in two lines, no space after a colon.
  const bom = String.fromCharCode(0xfeff);
  assert.deepEqual(await leer(`${bom}ev`, "ent: requests\r", "\ndata:uno\r\ndata: dos\r\r", "data: sin tipo\n", "\nid: 7\nretry: 10\nevent: otra\ndata\n\n"), [
    { tipo: "requests", datos: "uno\ndos" },
    { tipo: "message", datos: "sin tipo" },
    { tipo: "otra", datos: "" },
  ]);
  // An event without data is none, and neither is one the body ends in the middle of.
  assert.deepEqual(await leer("event: requests\n\n", "data: a medias"), []);
  // A letter of two bytes, one in each piece.
  const bytes = new TextEncoder().encode("data: ñandú\n\n");
  assert.deepEqual(await leer(bytes.slice(0, 7), bytes.slice(7)), [{ tipo: "message", datos: "ñandú" }]);
  // A line that never ends is not kept for good.
  await assert.rejects(leer(`data: ${"x".repeat(T.TIMBRE.LINEA_MAX)}`), /una línea de más de 64 KB/);
  // Each piece is a sign of life, comments too.
  let piezas = 0;
  const cuerpo = new ReadableStream({
    start(c) {
      for (const trozo of [": ping\n\n", ": ping\n\n", "da", "ta: x\n\n"]) c.enqueue(new TextEncoder().encode(trozo));
      c.close();
    },
  });
  const vistos = [];
  for await (const evento of T.leerEventos(cuerpo, () => piezas++)) vistos.push(evento);
  assert.deepEqual([piezas, vistos], [4, [{ tipo: "message", datos: "x" }]]);
});
