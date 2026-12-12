import { test, before, beforeEach, afterEach, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { prepararBase, clienteFalso, nodosQue } from "./helpers.mjs";
import { servidorFalso, sinRespuesta, CODIGO } from "./colmena-falsa.mjs";
import { configuracion } from "../lib/configuracion.js";
import { conexion } from "../lib/conexion.js";

// The hive (lib/colmena.js, plugins/colmena.js): an install its owner connected tells a server how it's doing every few
// minutes. The server here is a fake that speaks the protocol of the real one (test/colmena-falsa.mjs).
const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const SERVIDOR = "https://colmena.example.org";
const COMMIT = "a4fac2e0c1b2d3e4f5a6b7c8d9e0f1a2b3c4d5e6";
const AHORA = new Date(2026, 10, 30, 12, 0, 0).getTime();
const MIN = 60 * 1000;
const SIN_DEBUG = "Quien lleva la colmena no me puede pedir diagnósticos ni acciones (.colmena debug).";
const NINGUNA = "🐝 No estoy en ninguna colmena. Para conectarme, mandame por privado su dirección y el código que te pase quien la lleva: .colmena conectar <dirección> CÓDIGO";
const QUE_MANDA = "lo que muestra .estado, en qué versión del código estoy y cuánto se usa por día, en totales; nada de lo que se dice, ni de quién, ni en qué grupo";

let C, P, B;
let servidor, reloj, logs;
const consola = { log: console.log, warn: console.warn, error: console.error };
const depReal = {};

// .colmena, as the owner types it: in private unless told otherwise. Returns what the bot answered.
async function colmena(texto = "", { grupo = false } = {}) {
  const client = clienteFalso();
  conexion.client = client;
  const chat = grupo ? "grupo@g.us" : "59899111222@s.whatsapp.net";
  await P.run({ chat, isGroup: grupo, sender: "owner@lid" }, { client, args: texto.trim() ? texto.trim().split(/\s+/) : [] });
  assert.equal(globalThis.enviados.length, 1, "una sola respuesta");
  assert.equal(globalThis.enviados[0].chat, chat);
  return globalThis.enviados[0].msg.text;
}

const credenciales = () => (fs.existsSync(C.COLMENA.ARCHIVO) ? JSON.parse(fs.readFileSync(C.COLMENA.ARCHIVO, "utf8")) : null);
const rutas = () => servidor.pedidos.map((p) => `${p.metodo} ${p.url.slice(SERVIDOR.length)}`);

before(async () => {
  await prepararBase("colmena");
  C = await import("../lib/colmena.js");
  P = (await import("../plugins/colmena.js")).default;
  B = await import("../lib/bateria.js");
  Object.assign(depReal, C._dep, { bateria: { ...B._dep } });
});

beforeEach(() => {
  C._olvidar();
  fs.rmSync(C.COLMENA.ARCHIVO, { recursive: true, force: true });
  configuracion.colmena = { servidor: SERVIDOR };
  configuracion.botVersion = "v3.14.0";
  conexion.client = clienteFalso();
  conexion.botConectado = true;
  conexion.horaConexion = AHORA - 65 * MIN;
  servidor = servidorFalso();
  reloj = { ahora: AHORA };
  C._dep.fetch = (...a) => servidor.fetch(...a);
  C._dep.ahora = () => reloj.ahora;
  C._dep.ejecutar = async () => ({ stdout: `${COMMIT}\n` });
  C._dep.estado = depReal.estado;
  // No battery to read, and at once: the real command waits for Termux:API.
  B._dep.ejecutar = async () => {
    throw Object.assign(new Error("spawn termux-battery-status ENOENT"), { code: "ENOENT" });
  };
  B._dep.leer = async () => {
    throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
  };
  logs = [];
  for (const nivel of ["log", "warn", "error"]) console[nivel] = (...a) => logs.push(`${nivel}: ${a.join(" ")}`);
});

afterEach(() => Object.assign(console, consola));

after(() => {
  C._olvidar();
  Object.assign(C._dep, { fetch: depReal.fetch, ahora: depReal.ahora, ejecutar: depReal.ejecutar, estado: depReal.estado });
  Object.assign(B._dep, depReal.bateria);
});

// ---------- whose command it is ----------

// Connecting sends the bot's state to a server someone else keeps: the owner's call, and nobody else's. The dispatcher
// turns the others away by this flag (handle-message.js). And it doesn't run with the bot switched off in a group.
test("colmena: .colmena es solo de un owner", () => {
  assert.deepEqual(P.cmd, ["colmena"]);
  assert.equal(P.onlyOwner, true);
  assert.equal(P.conElBotApagado, undefined);
});

// ---------- off until someone turns it on ----------

test("colmena: sin servidor en config.toml no sale nada, y .colmena dice cómo se prende", async () => {
  for (const vacio of ["", "   ", undefined]) {
    configuracion.colmena = { servidor: vacio };
    assert.equal(await C.latir(), null);
    assert.equal(await colmena(), NINGUNA);
    assert.equal(await colmena(`conectar ${CODIGO}`), await colmena(), "sin dirección no hay a quién darle el código");
    assert.equal(await colmena("conectar"), "🐝 Falta el código: .colmena conectar <dirección> CÓDIGO (te lo pasa quien lleva la colmena).");
    assert.equal(await colmena("salir"), "🐝 No estoy en ninguna colmena.");
  }
  delete configuracion.colmena;
  assert.equal(await C.latir(), null, "una configuración sin la sección tampoco manda nada");
  assert.deepEqual(servidor.pedidos, []);
  assert.equal(credenciales(), null);
});

test("colmena: una dirección que no es web no se usa, y .colmena lo dice", async () => {
  for (const mala of ["colmena.example.org", "ftp://colmena.example.org", "https://", "https://usuario:clave@colmena.example.org", "https://colmena.example.org/?a=1", "https://colmena.example.org/#x"]) {
    configuracion.colmena = { servidor: mala };
    assert.equal(C.servidorDe(mala), null, mala);
    assert.equal(await colmena(), "🐝 La dirección de la colmena que está en config.toml ([colmena] servidor) no es una dirección web: tiene que empezar con https://");
    assert.equal(await colmena(`conectar ${CODIGO}`), await colmena());
    assert.equal(await C.latir(), null);
  }
  assert.deepEqual(servidor.pedidos, []);
});

test("colmena: la dirección se usa sin la barra del final, con su ruta si la tiene", () => {
  assert.equal(C.servidorDe("https://colmena.example.org"), "https://colmena.example.org");
  assert.equal(C.servidorDe("  https://Colmena.Example.org/  "), "https://colmena.example.org");
  assert.equal(C.servidorDe("https://example.org/colmena///"), "https://example.org/colmena");
  assert.equal(C.servidorDe("http://10.0.0.5:31950"), "http://10.0.0.5:31950");
  assert.equal(C.servidorDe("HTTPS://example.org:8443/a/b"), "https://example.org:8443/a/b");
  assert.equal(C.nombreDelServidor("https://example.org:8443/a/b"), "example.org:8443/a/b");
  assert.equal(C.nombreDelServidor("https://colmena.example.org"), "colmena.example.org");
});

test("colmena: con la dirección puesta y sin conectar, tampoco sale nada", async () => {
  assert.equal(await C.latir(), null);
  assert.equal(await colmena(), "🐝 No estoy conectada a la colmena de *colmena.example.org*. Pedile un código a quien la lleva y mandámelo por privado: .colmena conectar CÓDIGO");
  assert.equal(await colmena("cualquier cosa"), await colmena(), "una palabra que no conoce muestra cómo está");
  assert.deepEqual(servidor.pedidos, []);
});

// ---------- connecting ----------

test("colmena: .colmena conectar CÓDIGO por privado la conecta, guarda sus credenciales y manda el primer aviso", async () => {
  const texto = await colmena("conectar buen c0d1 g0s1");
  assert.equal(
    texto,
    `🐝 Listo: quedé conectada a la colmena de *colmena.example.org* como «Tablet de Gabriel».\nCada 5 min le mando ${QUE_MANDA}. El primero ya llegó.\n.colmena muestra cómo va, y .colmena salir me saca.\nQuien la lleva todavía no me puede pedir diagnósticos ni acciones: eso se prende con .colmena trust`,
  );
  assert.deepEqual(rutas(), ["POST /v1/nodes/enroll", "POST /v1/nodes/heartbeat"]);
  const [alta, latido] = servidor.pedidos;
  // The code as it was typed, to the address of config.toml, with no token: there is none yet.
  assert.deepEqual({ ...alta, url: undefined }, { url: undefined, metodo: "POST", token: null, cuerpo: { code: "buen c0d1 g0s1" }, tipo: "application/json", redirect: "error", conTope: true });
  const token = "token-1-de-cuarenta-y-tres-caracteres-o-mas";
  assert.deepEqual(credenciales(), { servidor: SERVIDOR, nodo: "nodo-1", nombre: "Tablet de Gabriel", token, desde: AHORA, debug: "off", pedidos: [] });
  assert.equal(latido.token, token);
  assert.equal(latido.redirect, "error", "el token no sigue una redirección");
  assert.equal(servidor.nodos.get(token).estado.version, "v3.14.0");
  assert.deepEqual([...servidor.codigos], [], "el código se gastó");
});

test("colmena: si el primer aviso no llega, queda conectada igual y lo dice, con el ritmo que le dieron al conectarla", async () => {
  servidor.latidoSegundos = 120;
  servidor.falla = (ruta) => (ruta.endsWith("/heartbeat") ? sinRespuesta("ECONNRESET") : null);
  assert.equal(
    await colmena(`conectar ${CODIGO}`),
    `🐝 Listo: quedé conectada a la colmena de *colmena.example.org* como «Tablet de Gabriel».\nCada 2 min le mando ${QUE_MANDA}. El primero no llegó (se cortó la conexión): vuelvo a probar en unos minutos.\n.colmena muestra cómo va, y .colmena salir me saca.\nQuien la lleva todavía no me puede pedir diagnósticos ni acciones: eso se prende con .colmena trust`,
  );
  assert.equal(credenciales().nodo, "nodo-1");
  assert.deepEqual(C.estadoDeLaColmena().ultimo, { en: AHORA, ok: false, motivo: "se cortó la conexión", esperaMs: 2 * MIN });
  servidor.falla = null;
  assert.deepEqual(await C.latir(), { en: AHORA, ok: true, esperaMs: 2 * MIN });
});

test("colmena: las credenciales quedan en un archivo aparte de la base, solo para el dueño del proceso", { skip: process.platform === "win32" }, async () => {
  await colmena(`conectar ${CODIGO}`);
  assert.equal(C.COLMENA.ARCHIVO, "./database/colmena.json");
  assert.equal(fs.statSync(C.COLMENA.ARCHIVO).mode & 0o777, 0o600);
  assert.deepEqual(fs.readdirSync("./database").filter((f) => f.startsWith("colmena")), ["colmena.json"], "sin restos del archivo a medio escribir");
  // Not in the database, whose copies travel (lib/backup.js).
  const { db } = await import("../database-functions.js");
  const tablas = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((t) => t.name);
  for (const tabla of tablas) {
    const filas = JSON.stringify(db.prepare(`SELECT * FROM "${tabla}"`).all());
    assert.ok(!filas.includes("token-1-de-cuarenta"), `el token está en la tabla ${tabla}`);
  }
});

test("colmena: conectar en un grupo no gasta el código ni le habla al servidor", async () => {
  assert.equal(await colmena(`conectar ${CODIGO}`, { grupo: true }), "🐝 Eso va por privado. Y pedí otro código: ese ya quedó a la vista del grupo.");
  assert.deepEqual(servidor.pedidos, []);
  assert.equal(credenciales(), null);
});

test("colmena: conectar sin código lo pide", async () => {
  for (const orden of ["conectar", "CONECTAR  ", "Conectar!"]) assert.equal(await colmena(orden), "🐝 Falta el código: .colmena conectar CÓDIGO (te lo pasa quien lleva la colmena).");
  assert.deepEqual(servidor.pedidos, []);
});

test("colmena: un código que no sirve no conecta, y lo dice", async () => {
  assert.equal(await colmena("conectar MALO-MALO-MALO"), "🐝 Ese código no sirve: está mal escrito, ya se usó o venció. Pedí otro.");
  await colmena(`conectar ${CODIGO}`);
  assert.ok(credenciales());
  C._olvidar();
  fs.rmSync(C.COLMENA.ARCHIVO);
  assert.equal(await colmena(`conectar ${CODIGO}`), "🐝 Ese código no sirve: está mal escrito, ya se usó o venció. Pedí otro.", "ya usado");
  // And one the server turns away for its shape (a 422).
  servidor.responde = [422, { detail: "invalid_request" }];
  assert.equal(await colmena(`conectar ${"X".repeat(200)}`), "🐝 Ese código no sirve: está mal escrito, ya se usó o venció. Pedí otro.");
  assert.equal(credenciales(), null);
});

test("colmena: si el servidor no contesta, conectar dice por qué y no guarda nada", async () => {
  const casos = [
    [sinRespuesta("ECONNREFUSED"), "no hay nadie atendiendo en esa dirección"],
    [sinRespuesta("ENOTFOUND"), "esa dirección no existe"],
    [sinRespuesta("EAI_AGAIN"), "no pude averiguar dónde queda esa dirección (¿hay internet?)"],
    [sinRespuesta("CERT_HAS_EXPIRED"), "su certificado no es válido (CERT_HAS_EXPIRED)"],
    [sinRespuesta("DEPTH_ZERO_SELF_SIGNED_CERT"), "su certificado no es válido (DEPTH_ZERO_SELF_SIGNED_CERT)"],
    [Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" }), "no contestó en 15 s"],
    [sinRespuesta("EALGORARO"), "EALGORARO"],
    [new TypeError("fetch failed"), "fetch failed"],
  ];
  for (const [falla, motivo] of casos) {
    servidor.falla = falla;
    assert.equal(await colmena(`conectar ${CODIGO}`), `🐝 No pude hablar con la colmena de *colmena.example.org*: ${motivo}. Probá de nuevo en un rato; si el código deja de servir, pedí otro.`);
  }
  assert.equal(credenciales(), null);
  assert.deepEqual([...servidor.codigos.keys()], [CODIGO]);
});

test("colmena: una dirección que redirige no se sigue: el código no viaja a otro lado, y lo dice", async () => {
  // What fetch throws with redirect: "error", as Node's says it.
  servidor.falla = Object.assign(new TypeError("fetch failed"), { cause: new Error("unexpected redirect") });
  assert.equal(await colmena(`conectar ${CODIGO}`), "🐝 La dirección que está en config.toml ([colmena] servidor) redirige a otra, y yo no la sigo: mis credenciales van solo a la dirección que está escrita. Poné la definitiva (si empieza con http://, probá con https://) y reiniciame. El código no se gastó.");
  assert.ok(servidor.pedidos.every((p) => p.redirect === "error"));
  assert.equal(credenciales(), null);
  // Connected, a heartbeat to an address that started redirecting fails like any other, and goes on trying.
  servidor.falla = null;
  await colmena(`conectar ${CODIGO}`);
  servidor.falla = Object.assign(new TypeError("fetch failed"), { cause: new Error("unexpected redirect") });
  assert.deepEqual(await C.latir(), { en: AHORA, ok: false, motivo: "esa dirección redirige a otra", esperaMs: 5 * MIN });
});

test("colmena: si lo que contesta no es una colmena, conectar lo dice y no guarda nada", async () => {
  const noEs = (detalle) => `🐝 En esa dirección no me contestó una colmena (${detalle}). Fijate que la de config.toml ([colmena] servidor) esté bien: ahora dice colmena.example.org.`;
  for (const [responde, detalle] of [
    [[500, { detail: "Internal Server Error" }], "respondió 500"],
    [[404, undefined], "respondió 404"],
    [[200, undefined], "respondió 200"],
    [[200, { ok: true }], "respondió 200"],
    [[200, { node_id: "n", token: "corto", name: "x" }], "respondió 200"],
    [[200, { node_id: 7, token: "x".repeat(43), name: "x" }], "respondió 200"],
    [[200, { node_id: "", token: "x".repeat(43), name: "x" }], "respondió 200"],
    [[201, { node_id: "n", token: "x".repeat(43), name: "x" }], "respondió 201"],
  ]) {
    servidor.responde = responde;
    assert.equal(await colmena(`conectar ${CODIGO}`), noEs(detalle));
  }
  assert.equal(credenciales(), null);
});

test("colmena: si no puede guardar sus credenciales, se da de baja con el token que le dieron y lo dice", async () => {
  // Something in the way where the file goes.
  fs.mkdirSync(path.join(C.COLMENA.ARCHIVO, "ocupado"), { recursive: true });
  const texto = await colmena(`conectar ${CODIGO}`);
  assert.match(texto, /^🐝 Me aceptó la colmena de \*colmena\.example\.org\*, pero no pude guardar mis credenciales \(.+\), así que me di de baja ahí\. El código ya se gastó: cuando eso esté resuelto, pedí otro\.$/);
  assert.deepEqual(rutas(), ["POST /v1/nodes/enroll", "DELETE /v1/nodes/me"]);
  assert.equal(servidor.pedidos[1].token, "token-1-de-cuarenta-y-tres-caracteres-o-mas");
  assert.equal(servidor.nodos.size, 0, "no queda listada con un token que nadie tiene");
  assert.deepEqual(fs.readdirSync("./database").filter((f) => f.startsWith("colmena")), ["colmena.json"], "ni el archivo a medio escribir");
  assert.equal(await C.latir(), null);
});

test("colmena: conectada, otro código la conecta de nuevo y da de baja la conexión que tenía", async () => {
  await colmena(`conectar ${CODIGO}`);
  servidor.codigos.set("0TR0-C0D1-G0S2", "Tablet nueva");
  servidor.pedidos.length = 0;
  reloj.ahora += 10 * MIN;
  const texto = await colmena("conectar 0TR0-C0D1-G0S2");
  assert.equal(texto.split("\n")[0], "🐝 Listo: quedé conectada a la colmena de *colmena.example.org* como «Tablet nueva». Di de baja la conexión que tenía, como «Tablet de Gabriel».");
  assert.deepEqual(rutas(), ["POST /v1/nodes/enroll", "DELETE /v1/nodes/me", "POST /v1/nodes/heartbeat"]);
  assert.deepEqual(servidor.pedidos.map((p) => p.token), [null, "token-1-de-cuarenta-y-tres-caracteres-o-mas", "token-2-de-cuarenta-y-tres-caracteres-o-mas"]);
  assert.deepEqual([...servidor.nodos.values()].map((n) => n.nombre), ["Tablet nueva"], "no figura dos veces");
  assert.deepEqual(credenciales(), { servidor: SERVIDOR, nodo: "nodo-2", nombre: "Tablet nueva", token: "token-2-de-cuarenta-y-tres-caracteres-o-mas", desde: reloj.ahora, debug: "off", pedidos: [] });
  // With a code that's no good, the connection it had stays.
  assert.equal(await colmena("conectar MALO-MALO-MALO"), "🐝 Ese código no sirve: está mal escrito, ya se usó o venció. Pedí otro.");
  assert.equal(credenciales().nodo, "nodo-2");
  assert.equal(servidor.nodos.size, 1);
});

// The clock's heartbeat is on its way with the credentials the bot had, and the owner connects again or leaves: what
// the server answers to the old ones is no news about the new ones.
test("colmena: un aviso que estaba en viaje cuando la reconectaron, o cuando salió, no cuenta", async () => {
  await colmena(`conectar ${CODIGO}`);
  const viejo = credenciales().token;
  let soltar;
  const compuerta = new Promise((resolver) => (soltar = resolver));
  servidor.espera = (ruta, token) => (ruta.endsWith("/heartbeat") && token === viejo ? compuerta : null);
  const enViaje = C.latir();
  try {
    servidor.codigos.set("0TR0-C0D1-G0S2", "Tablet nueva");
    await colmena("conectar 0TR0-C0D1-G0S2");
    assert.deepEqual(C.estadoDeLaColmena().ultimo, { en: AHORA, ok: true, esperaMs: 5 * MIN }, "el primero de la conexión nueva llegó");
  } finally {
    soltar();
  }
  // Let go, the old one finds its install taken out: a 401 that isn't about this connection.
  assert.equal(await enViaje, null);
  assert.deepEqual(C.estadoDeLaColmena().ultimo, { en: AHORA, ok: true, esperaMs: 5 * MIN });
  assert.ok(!logs.some((l) => l.includes("no me reconoce")), logs.join("\n"));

  // And one on its way when the bot leaves.
  const nuevo = credenciales().token;
  let soltarOtro;
  const otra = new Promise((resolver) => (soltarOtro = resolver));
  servidor.espera = (ruta, token) => (ruta.endsWith("/heartbeat") && token === nuevo ? otra : null);
  const alSalir = C.latir();
  try {
    await colmena("salir");
  } finally {
    soltarOtro();
  }
  assert.equal(await alSalir, null);
  assert.equal(C.estadoDeLaColmena().ultimo, null);
});

test("colmena: con una dirección http, conectar y .colmena avisan que viaja sin cifrar", async () => {
  configuracion.colmena = { servidor: "http://10.0.0.5:31950/" };
  const aviso = "\n⚠️ Esa dirección es http: lo que le mando viaja sin cifrar.";
  const texto = await colmena(`conectar ${CODIGO}`);
  assert.ok(texto.startsWith("🐝 Listo: quedé conectada a la colmena de *10.0.0.5:31950* como «Tablet de Gabriel»."));
  assert.ok(texto.endsWith(aviso));
  assert.equal(servidor.pedidos[0].url, "http://10.0.0.5:31950/v1/nodes/enroll");
  assert.ok((await colmena()).endsWith(aviso));
  configuracion.colmena = { servidor: SERVIDOR };
  assert.ok(!(await colmena()).includes("sin cifrar"));
});

// ---------- connecting by its address, with no config.toml ----------

const LISTO = `🐝 Listo: quedé conectada a la colmena de *colmena.example.org* como «Tablet de Gabriel».\nCada 5 min le mando ${QUE_MANDA}. El primero ya llegó.\n.colmena muestra cómo va, y .colmena salir me saca.\nQuien la lleva todavía no me puede pedir diagnósticos ni acciones: eso se prende con .colmena trust`;

test("colmena: con su dirección, .colmena conectar la conecta sin tocar config.toml, y sigue conectada al reiniciar", async () => {
  configuracion.colmena = { servidor: "" };
  assert.equal(await colmena(`conectar colmena.example.org ${CODIGO}`), LISTO);
  // To the address typed, with https: what's written without it.
  assert.deepEqual(rutas(), ["POST /v1/nodes/enroll", "POST /v1/nodes/heartbeat"]);
  assert.ok(servidor.pedidos.every((p) => p.url.startsWith(`${SERVIDOR}/`)));
  const token = "token-1-de-cuarenta-y-tres-caracteres-o-mas";
  assert.deepEqual(credenciales(), { servidor: SERVIDOR, nodo: "nodo-1", nombre: "Tablet de Gabriel", token, desde: AHORA, debug: "off", pedidos: [], agregada: true });
  // As after restarting: what there is of that hive is the file, and config.toml still names none.
  C._olvidar();
  assert.deepEqual(C.servidoresVigentes(), [SERVIDOR]);
  assert.deepEqual(C.colmenasConocidas().colmenas, [{ nombre: "colmena.example.org", escrito: SERVIDOR, servidor: SERVIDOR, agregada: true }]);
  assert.match(await colmena(), /^🐝 Conectada a la colmena de \*colmena\.example\.org\* como «Tablet de Gabriel», desde el /);
  servidor.pedidos.length = 0;
  assert.equal((await C.latir()).ok, true);
  assert.deepEqual(servidor.pedidos.map((p) => [p.url, p.token]), [[`${SERVIDOR}/v1/nodes/heartbeat`, token]]);
  assert.equal(await colmena("trust"), "Trusted.");
  assert.equal(credenciales().debug, "all");
  // Leaving takes it whole: there's no config.toml to keep it by.
  assert.equal(await colmena("salir"), "🐝 Listo: salí de la colmena de *colmena.example.org* y borré mis credenciales. No le mando nada más.");
  assert.equal(credenciales(), null);
  assert.deepEqual(C.servidoresVigentes(), []);
  assert.equal(await colmena(), NINGUNA);
});

test("colmena: la dirección se escribe con https:// o sin él, con mayúsculas, su ruta o la barra del final, y http:// avisa", async () => {
  configuracion.colmena = { servidor: "" };
  const de_nuevo = () => {
    C._olvidar();
    fs.rmSync(C.COLMENA.ARCHIVO, { force: true });
    servidor = servidorFalso();
  };
  for (const escrita of ["colmena.example.org", "https://colmena.example.org/", "HTTPS://Colmena.Example.ORG", "colmena.example.org//"]) {
    de_nuevo();
    assert.equal(await colmena(`conectar ${escrita} ${CODIGO}`), LISTO, escrita);
    assert.equal(servidor.pedidos[0].url, `${SERVIDOR}/v1/nodes/enroll`, escrita);
    assert.equal(credenciales().servidor, SERVIDOR, escrita);
  }
  de_nuevo();
  assert.match(await colmena(`conectar example.org/colmena/ ${CODIGO}`), /^🐝 Listo: quedé conectada a la colmena de \*example\.org\/colmena\* como /);
  assert.equal(servidor.pedidos[0].url, "https://example.org/colmena/v1/nodes/enroll");
  // http only when it's written: then it says so, as with one in config.toml.
  de_nuevo();
  const texto = await colmena(`conectar http://10.0.0.5:31950 ${CODIGO}`);
  assert.ok(texto.startsWith("🐝 Listo: quedé conectada a la colmena de *10.0.0.5:31950* como «Tablet de Gabriel»."));
  assert.ok(texto.endsWith("\n⚠️ Esa dirección es http: lo que le mando viaja sin cifrar."));
  assert.equal(servidor.pedidos[0].url, "http://10.0.0.5:31950/v1/nodes/enroll");
  assert.ok((await colmena()).endsWith("viaja sin cifrar."));
});

test("colmena: una dirección que no sirve no gasta el código, y sin código lo pide con esa dirección", async () => {
  configuracion.colmena = { servidor: "" };
  for (const mala of ["ftp://colmena.example.org", "colmena.example.org:puerto", "https://usuario:clave@colmena.example.org", "colmena.example.org/?a=1"]) {
    assert.equal(await colmena(`conectar ${mala} ${CODIGO}`), `🐝 «${mala}» no es una dirección que pueda usar: va como colmena.example.org, o con su https:// adelante. El código no se gastó.`);
  }
  assert.equal(await colmena("conectar colmena.example.org"), "🐝 Falta el código: .colmena conectar colmena.example.org CÓDIGO (te lo pasa quien lleva la colmena).");
  // A code alone is never taken for an address: it has no dot, colon or slash.
  assert.equal(C.pareceDireccion(CODIGO), false);
  assert.equal(C.pareceDireccion("principal"), false);
  assert.deepEqual(servidor.pedidos, []);
  assert.equal(credenciales(), null);
});

test("colmena: escribir la dirección de la colmena de config.toml es conectarse a esa", async () => {
  assert.equal(await colmena(`conectar https://Colmena.example.org/ ${CODIGO}`), LISTO);
  assert.equal(credenciales().agregada, undefined, "es la de config.toml: no se guarda aparte");
  assert.deepEqual(C.colmenasConocidas().colmenas.map((k) => k.nombre), ["principal"]);
  // And so is reconnecting by it: the same hive, with the new credentials.
  servidor.codigos.set("0TR0-C0D1-G0S2", "De nuevo");
  assert.match(await colmena("conectar colmena.example.org 0TR0-C0D1-G0S2"), /^🐝 Listo: quedé conectada a la colmena de \*colmena\.example\.org\* como «De nuevo»\. Di de baja la conexión que tenía, como «Tablet de Gabriel»\./);
  assert.equal(credenciales().agregada, undefined);
});

test("colmena: con una dirección escrita, lo que falla se dice sin mandar a config.toml, y no se guarda nada", async () => {
  configuracion.colmena = { servidor: "" };
  const OTRA = "otra.example.net";
  servidor.falla = sinRespuesta("ENOTFOUND");
  assert.equal(await colmena(`conectar ${OTRA} ${CODIGO}`), `🐝 No pude hablar con la colmena de *${OTRA}*: esa dirección no existe. Probá de nuevo en un rato; si el código deja de servir, pedí otro.`);
  servidor.falla = Object.assign(new TypeError("fetch failed"), { cause: new Error("unexpected redirect") });
  assert.equal(await colmena(`conectar ${OTRA} ${CODIGO}`), `🐝 *${OTRA}* redirige a otra dirección, y yo no la sigo: mis credenciales van solo a la que me dan. Pedile la definitiva a quien lleva la colmena (si escribiste http://, probá con https://). El código no se gastó.`);
  servidor.falla = null;
  servidor.responde = [404, undefined];
  assert.equal(await colmena(`conectar ${OTRA} ${CODIGO}`), `🐝 En *${OTRA}* no me contestó una colmena (respondió 404). Fijate que la dirección esté bien.`);
  servidor.responde = null;
  assert.equal(await colmena(`conectar ${OTRA} MALO-MALO-MALO`), "🐝 Ese código no sirve: está mal escrito, ya se usó o venció. Pedí otro.");
  assert.ok(servidor.pedidos.every((p) => p.url === `https://${OTRA}/v1/nodes/enroll` && p.redirect === "error"));
  assert.equal(credenciales(), null);
  assert.deepEqual(C.colmenasConocidas().colmenas, [], "una que no se pudo conectar no queda");
  assert.equal(await colmena(), NINGUNA);
});

// ---------- the heartbeat ----------

// What lib/estado-del-bot.js gives, with a value of its own in each place.
const ESTADO = {
  ahora: AHORA,
  version: "v3.14.0",
  node: "v26.4.0",
  zona: "America/Montevideo",
  baileys: { version: "7.0.0-rc14", parche: "puesto" },
  encendidaMs: 79_200_400,
  conectado: true,
  conectadaMs: 3_900_499,
  ia: { modelo: "gemini-3-flash", enPausa: [{ modelo: "gemini-3-pro", faltaMs: 90_000 }] },
  descargas: { enCurso: 0, enCola: 2 },
  pendientes: [
    { tipo: "recordatorio", total: 3 },
    { tipo: "anular_mercado", total: 5 },
  ],
  backup: { fecha: 1_764_480_000_123, bytes: 164_521_984 },
  baseBytes: 164_526_080,
  grupos: 6,
  usuarios: 1806,
  plugins: 240,
  cache: { grupos: 6, aciertos: 412, pedidos: 9 },
  reenvios: { hoy: 2, semana: 15, desde: null, antesDeArrancar: 5, tarde: 2, reciente: 4, sinClasificar: 4, deTelefono: 3, deVinculado: 1, dePropio: 5, telefonos: 2, vinculados: 1, propios: 3, sinQuien: 6 },
  enMemoria: { chats: 51, grupos: 6, mensajes: 734 },
  memoriaBytes: 164_521_984,
  carga: 1.3671875,
  bateria: { porcentaje: 87, estado: "Charging", temperatura: 30.1 },
};

// The same, as protocol 1 says it: what the server's tests call STATE (tests/conftest.py there).
const EN_EL_CABLE = {
  protocol: 1,
  sent_at: Math.round(AHORA / 1000),
  version: "v3.14.0",
  commit: COMMIT,
  node: "v26.4.0",
  timezone: "America/Montevideo",
  baileys: { version: "7.0.0-rc14", patch: "applied" },
  uptime_seconds: 79_200,
  whatsapp: { connected: true, connected_seconds: 3_900 },
  ai: { model: "gemini-3-flash", paused: [{ model: "gemini-3-pro", seconds_left: 90 }] },
  downloads: { running: 0, queued: 2 },
  pending: { recordatorio: 3, anular_mercado: 5 },
  backup: { at: 1_764_480_000, bytes: 164_521_984 },
  database_bytes: 164_526_080,
  groups: 6,
  users: 1806,
  plugins: 240,
  groups_cache: { groups: 6, hits: 412, requests: 9 },
  failed_resends: { today: 2, week: 15, since: null, before_start: 5, late: 2, recent: 4, unclassified: 4, from_phones: 3, from_linked: 1, from_own: 5, phones: 2, linked: 1, own: 3, unknown_requester: 6 },
  // No app of the hive approved here: test/colmena-apps.test.mjs has the ones that are.
  apps: {},
  // Nor anything the hive's operator may ask, nor read: test/colmena-pedidos.test.mjs has what the owner can allow.
  debug: "off",
  chat: false,
  // Nor anything counted: test/colmena-uso.test.mjs has what is.
  usage: { days: [], top_commands: [] },
  memory: { chats: 51, groups: 6, messages: 734, rss_bytes: 164_521_984 },
  load: 1.37,
  battery: { percent: 87, status: "CHARGING", temperature: 30.1 },
};

test("colmena: el aviso lleva el estado del bot con los nombres del protocolo, en segundos, y el commit", async () => {
  await colmena(`conectar ${CODIGO}`);
  servidor.pedidos.length = 0;
  const pedidos = [];
  C._dep.estado = async (...a) => {
    pedidos.push(a);
    return structuredClone(ESTADO);
  };
  assert.deepEqual(await C.latir(), { en: AHORA, ok: true, esperaMs: 5 * MIN });
  assert.equal(servidor.pedidos.length, 1);
  // The week up to the day of the heartbeat, with nothing counted on any of its days.
  const dia = (atras) => {
    const d = new Date(2026, 10, 30 - atras, 12);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  const semana = [6, 5, 4, 3, 2, 1, 0].map((atras) => ({ date: dia(atras), messages: 0, sent: { text: 0, media: 0, reactions: 0, deleted: 0, other: 0 }, commands: 0 }));
  assert.deepEqual(semana.map((d) => d.date), ["2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29", "2026-11-30"]);
  const cuerpo = { ...EN_EL_CABLE, usage: { days: semana, top_commands: [] } };
  assert.deepEqual(servidor.pedidos[0], { url: `${SERVIDOR}/v1/nodes/heartbeat`, metodo: "POST", token: "token-1-de-cuarenta-y-tres-caracteres-o-mas", cuerpo, tipo: "application/json", redirect: "error", conTope: true });
  // The reading that asks nobody: no WhatsApp query, no waiting for Termux:API.
  assert.deepEqual(pedidos, [[conexion.client, { liviano: true }]]);
  assert.deepEqual(C.paraElServidor(ESTADO, COMMIT, AHORA), EN_EL_CABLE);
});

test("colmena: lo que el bot no sabe va como null, no como un número inventado", () => {
  const sinDatos = { ...structuredClone(ESTADO), version: "", conectado: false, conectadaMs: null, grupos: null, baseBytes: null, backup: null, bateria: null, pendientes: [] };
  sinDatos.baileys = { version: null, parche: "otro" };
  sinDatos.ia = { modelo: null, enPausa: [] };
  const cable = C.paraElServidor(sinDatos, null, AHORA);
  assert.deepEqual(
    { version: cable.version, commit: cable.commit, baileys: cable.baileys, whatsapp: cable.whatsapp, ai: cable.ai, pending: cable.pending, backup: cable.backup, database_bytes: cable.database_bytes, groups: cable.groups, battery: cable.battery },
    { version: null, commit: null, baileys: { version: null, patch: "other" }, whatsapp: { connected: false, connected_seconds: null }, ai: { model: null, paused: [] }, pending: {}, backup: null, database_bytes: null, groups: null, battery: null },
  );
  // WhatsApp down: since when it was last connected isn't how long it has been connected.
  assert.deepEqual(C.paraElServidor({ ...ESTADO, conectado: false }, COMMIT, AHORA).whatsapp, { connected: false, connected_seconds: null });
  // The fix, and a battery as each source names it.
  for (const [parche, patch] of [["puesto", "applied"], ["falta", "missing"], ["otro", "other"], ["raro", "other"]]) assert.equal(C.paraElServidor({ ...ESTADO, baileys: { version: "7", parche } }, COMMIT, AHORA).baileys.patch, patch);
  for (const [estado, status] of [["Not charging", "NOT_CHARGING"], ["DISCHARGING", "DISCHARGING"], ["full", "FULL"], ["", null], [undefined, null]]) {
    assert.deepEqual(C.paraElServidor({ ...ESTADO, bateria: { porcentaje: 40, estado } }, COMMIT, AHORA).battery, { percent: 40, status, temperature: null });
  }
});

test("colmena: con el estado de verdad, el aviso trae cada clave del protocolo y nada de los grupos ni de la gente", async () => {
  const { guardarVarios } = await import("../lib/cache-grupos.js");
  const F = await import("../database-functions.js");
  await colmena(`conectar ${CODIGO}`);
  const client = clienteFalso();
  conexion.client = client;
  // A group with its people, a private chat, someone in the database: what the bot knows and must not tell.
  const grupo = "120363000000000001@g.us";
  const persona = "200000000000042@lid";
  guardarVarios(client, { [grupo]: { id: grupo, subject: "Ventas del barrio secreto", participants: [{ id: persona, admin: "admin" }] } });
  client.chats[grupo].messages = { A: { key: { id: "A" }, message: { conversation: "un mensaje del grupo" } } };
  client.chats["59899000042@s.whatsapp.net"] = { id: "59899000042@s.whatsapp.net", name: "Ana Privada", messages: { B: {} } };
  F.initDataDB({ sender: persona, chat: grupo, isGroup: true, pushName: "Ana Privada" });
  // WhatsApp isn't asked for the groups: the number is the last whole load's.
  client.groupFetchAllParticipating = async () => assert.fail("el aviso le preguntó los grupos a WhatsApp");
  servidor.pedidos.length = 0;

  assert.equal((await C.latir(client)).ok, true);
  const cable = servidor.pedidos[0].cuerpo;
  const claves = (objeto, base = "") => Object.entries(objeto).flatMap(([k, v]) => (v && typeof v === "object" && !Array.isArray(v) && k !== "pending" && k !== "apps" ? claves(v, `${base}${k}.`) : [`${base}${k}`]));
  // "battery" is null on a machine without one, and "backup" before the first: the fixture has them whole.
  const esperadas = claves(EN_EL_CABLE).filter((k) => !k.startsWith("battery.") && !k.startsWith("backup."));
  assert.deepEqual(claves(cable).filter((k) => !k.startsWith("battery") && !k.startsWith("backup")).sort(), esperadas.sort());
  assert.equal(cable.groups, 1);
  assert.deepEqual(cable.memory.chats, 2);
  assert.equal(cable.memory.groups, 1);
  assert.equal(cable.memory.messages, 2);
  assert.equal(cable.commit, COMMIT);
  assert.equal(cable.sent_at, Math.round(AHORA / 1000));
  assert.match(cable.node, /^v\d+\./);
  assert.ok(cable.users >= 1);
  assert.equal(typeof cable.database_bytes, "number");
  const texto = JSON.stringify(cable);
  for (const secreto of [grupo, persona, "@g.us", "@lid", "@s.whatsapp.net", "59899", "Ventas del barrio", "Ana Privada", "un mensaje del grupo", "token-1"]) assert.ok(!texto.includes(secreto), `el aviso lleva «${secreto}»`);
});

test("colmena: el aviso sale con WhatsApp desconectado, y dice que lo está", async () => {
  await colmena(`conectar ${CODIGO}`);
  servidor.pedidos.length = 0;
  conexion.botConectado = false;
  try {
    assert.equal((await C.latir()).ok, true);
    assert.deepEqual(servidor.pedidos[0].cuerpo.whatsapp, { connected: false, connected_seconds: null });
  } finally {
    conexion.botConectado = true;
  }
});

test("colmena: main.js arranca el reloj de la colmena al iniciar, no al conectarse a WhatsApp", async () => {
  const main = fs.readFileSync(path.join(RAIZ, "main.js"), "utf8");
  assert.equal((await nodosQue('Program > ExpressionStatement > CallExpression[callee.name="iniciarColmena"]', main)).length, 1);
  assert.equal((await nodosQue('CallExpression[callee.name="iniciarColmena"]', main)).length, 1, "y en ningún otro lado");
  // Nor from the scheduled tasks, which stop while WhatsApp is disconnected.
  const tareas = fs.readFileSync(path.join(RAIZ, "lib", "tareas-programadas.js"), "utf8");
  assert.ok(!/colmena/i.test(tareas));
});

test("colmena: el servidor dice cada cuánto avisar, dentro de un rango", async () => {
  assert.deepEqual([30, 60, 61.4, 300, 3600, 7200, 0, -5].map(C.esperaDe), [MIN, MIN, 61_400, 5 * MIN, 60 * MIN, 60 * MIN, MIN, MIN]);
  for (const raro of [undefined, null, "300", NaN, Infinity, {}, true]) assert.equal(C.esperaDe(raro), 5 * MIN, String(raro));

  servidor.latidoSegundos = 120;
  const texto = await colmena(`conectar ${CODIGO}`);
  assert.ok(texto.includes("\nCada 2 min le mando "));
  servidor.latidoSegundos = 5;
  assert.equal((await C.latir()).esperaMs, MIN, "nunca más seguido que una vez por minuto");
  servidor.latidoSegundos = 86_400;
  assert.equal((await C.latir()).esperaMs, 60 * MIN, "ni más espaciado que una vez por hora");
  servidor.latidoSegundos = "pronto";
  assert.equal((await C.latir()).esperaMs, 5 * MIN);
});

test("colmena: un aviso que no llega se anota con su motivo, y el bot sigue al mismo ritmo", async () => {
  servidor.latidoSegundos = 120;
  await colmena(`conectar ${CODIGO}`);
  for (const [preparar, motivo] of [
    [() => (servidor.falla = sinRespuesta("ECONNREFUSED")), "no hay nadie atendiendo en esa dirección"],
    [() => (servidor.responde = [502, undefined]), "el servidor respondió 502"],
    [() => (servidor.responde = [200, { detail: "otra cosa" }]), "el servidor respondió 200"],
    [() => (servidor.responde = [200, undefined]), "el servidor respondió 200"],
  ]) {
    servidor.falla = servidor.responde = null;
    preparar();
    reloj.ahora += 2 * MIN;
    assert.deepEqual(await C.latir(), { en: reloj.ahora, ok: false, motivo, esperaMs: 2 * MIN });
  }
  reloj.ahora += 3 * MIN;
  assert.equal(await colmena(), `🐝 Conectada a la colmena de *colmena.example.org* como «Tablet de Gabriel», desde el 30/11.\n⚠️ Último aviso: hace 3 min, no llegó (el servidor respondió 200). Vuelvo a probar cada 2 min.\nLe mando ${QUE_MANDA}.\n${SIN_DEBUG}\nSus apps: .colmena apps\nPara salir: .colmena salir`);
  assert.ok(credenciales(), "sigue conectada");
});

test("colmena: si el estado no se puede leer, el aviso no sale y queda anotado", async () => {
  await colmena(`conectar ${CODIGO}`);
  servidor.pedidos.length = 0;
  C._dep.estado = async () => {
    throw new Error("la base está cerrada");
  };
  assert.deepEqual(await C.latir(), { en: AHORA, ok: false, motivo: "no pude leer mi estado: la base está cerrada", esperaMs: 5 * MIN });
  assert.deepEqual(servidor.pedidos, []);
});

test("colmena: si el servidor ya no la reconoce, sigue probando una vez por hora, y vuelve cuando la reconoce", async () => {
  await colmena(`conectar ${CODIGO}`);
  const token = credenciales().token;
  const nodo = servidor.nodos.get(token);
  servidor.nodos.delete(token); // `colmena revocar`, there
  reloj.ahora += 5 * MIN;
  assert.deepEqual(await C.latir(), { en: reloj.ahora, ok: false, desconocida: true, motivo: "el servidor no me reconoce", esperaMs: 60 * MIN });
  assert.ok(credenciales(), "no tira sus credenciales por un 401: puede ser un proxy");
  reloj.ahora += 7 * MIN;
  assert.equal(
    await colmena(),
    `🐝 Conectada a la colmena de *colmena.example.org* como «Tablet de Gabriel», desde el 30/11.\n⚠️ Último aviso: hace 7 min, y el servidor ya no me reconoce: me dieron de baja ahí, o lo armaron de nuevo. Sigo probando cada 1 h 0 min. Con otro código me volvés a conectar (.colmena conectar CÓDIGO), y con .colmena salir dejo de probar.\nLe mando ${QUE_MANDA}.\n${SIN_DEBUG}\nSus apps: .colmena apps\nPara salir: .colmena salir`,
  );
  servidor.nodos.set(token, nodo);
  assert.deepEqual(await C.latir(), { en: reloj.ahora, ok: true, esperaMs: 5 * MIN });
});

test("colmena: .colmena muestra a qué está conectada y cómo le fue al último aviso", async () => {
  await colmena(`conectar ${CODIGO}`);
  reloj.ahora += 4 * MIN;
  const conectada = "🐝 Conectada a la colmena de *colmena.example.org* como «Tablet de Gabriel», desde el 30/11.";
  assert.equal(await colmena(), `${conectada}\nÚltimo aviso: hace 4 min, llegó bien. Mando uno cada 5 min.\nLe mando ${QUE_MANDA}.\n${SIN_DEBUG}\nSus apps: .colmena apps\nPara salir: .colmena salir`);
  assert.equal(await colmena("", { grupo: true }), await colmena(), "en un grupo también");
  // After a restart, until the first one goes out.
  C._olvidar();
  assert.equal(await colmena(), `${conectada}\nTodavía no le mandé ningún aviso desde que arranqué: el primero sale al minuto.\nLe mando ${QUE_MANDA}.\n${SIN_DEBUG}\nSus apps: .colmena apps\nPara salir: .colmena salir`);
});

test("colmena: lo que pasa con los avisos va al log cuando cambia, no cada cinco minutos", async () => {
  await colmena(`conectar ${CODIGO}`);
  logs.length = 0;
  for (let i = 0; i < 3; i++) await C.latir();
  assert.deepEqual(logs, [], "mientras llega, nada");
  servidor.falla = sinRespuesta("ECONNREFUSED");
  for (let i = 0; i < 3; i++) await C.latir();
  servidor.falla = null;
  servidor.responde = [502, undefined];
  for (let i = 0; i < 2; i++) await C.latir();
  servidor.responde = null;
  for (let i = 0; i < 2; i++) await C.latir();
  assert.deepEqual(logs, ["warn: ⚠️ Colmena: no llegó el aviso (no hay nadie atendiendo en esa dirección).", "warn: ⚠️ Colmena: no llegó el aviso (el servidor respondió 502).", "log: 🐝 Colmena: el aviso volvió a llegar."]);
});

// ---------- leaving ----------

test("colmena: .colmena salir le avisa al servidor, borra las credenciales y no manda nada más", async () => {
  await colmena(`conectar ${CODIGO}`);
  const token = credenciales().token;
  servidor.pedidos.length = 0;
  assert.equal(await colmena("salir"), "🐝 Listo: salí de la colmena de *colmena.example.org* y borré mis credenciales. No le mando nada más.");
  assert.deepEqual(rutas(), ["DELETE /v1/nodes/me"]);
  assert.deepEqual({ token: servidor.pedidos[0].token, cuerpo: servidor.pedidos[0].cuerpo, tipo: servidor.pedidos[0].tipo, redirect: servidor.pedidos[0].redirect }, { token, cuerpo: undefined, tipo: undefined, redirect: "error" });
  assert.equal(servidor.nodos.size, 0);
  assert.equal(credenciales(), null);
  assert.equal(await C.latir(), null);
  assert.equal(await colmena("salir"), "🐝 No estoy en ninguna colmena.");
  assert.equal(await colmena(), "🐝 No estoy conectada a la colmena de *colmena.example.org*. Pedile un código a quien la lleva y mandámelo por privado: .colmena conectar CÓDIGO");
  assert.deepEqual(rutas(), ["DELETE /v1/nodes/me"], "ni un pedido más");
});

test("colmena: sale aunque el servidor no conteste, y dice que allá va a figurar sin señal", async () => {
  for (const [preparar, motivo] of [
    [() => (servidor.falla = sinRespuesta("ECONNREFUSED")), "no hay nadie atendiendo en esa dirección"],
    [() => (servidor.responde = [500, undefined]), "respondió 500"],
  ]) {
    servidor = servidorFalso();
    await colmena(`conectar ${CODIGO}`);
    preparar();
    assert.equal(await colmena("salir"), `🐝 Listo: salí de la colmena de *colmena.example.org* y borré mis credenciales. No le mando nada más. No le pude avisar al servidor (${motivo}): ahí voy a figurar sin señal hasta que me den de baja.`);
    assert.equal(credenciales(), null);
    servidor.falla = servidor.responde = null;
    assert.equal(await C.latir(), null);
  }
  // One the server no longer knew: there's nothing left there to give up.
  servidor = servidorFalso();
  await colmena(`conectar ${CODIGO}`);
  servidor.nodos.clear();
  assert.equal(await colmena("salir"), "🐝 Listo: salí de la colmena de *colmena.example.org* y borré mis credenciales. No le mando nada más.");
});

// ---------- a token goes only to the server that gave it ----------

test("colmena: si config.toml pasa a nombrar otro servidor, el token no va al nuevo ni al viejo", async () => {
  await colmena(`conectar ${CODIGO}`);
  const token = credenciales().token;
  servidor.pedidos.length = 0;
  configuracion.colmena = { servidor: "https://otra.example.net" };
  assert.equal(await C.latir(), null);
  assert.deepEqual(servidor.pedidos, []);
  assert.equal(await colmena(), "🐝 Estaba conectada a la colmena de *colmena.example.org*, pero config.toml ahora nombra la colmena de *otra.example.net*: no le mando nada a ninguna. Con .colmena salir me doy de baja de la vieja, y con .colmena conectar CÓDIGO me conecto a la nueva.");
  configuracion.colmena = { servidor: "" };
  assert.equal(await C.latir(), null);
  assert.equal(await colmena(), "🐝 Estaba conectada a la colmena de *colmena.example.org*, pero config.toml ya no nombra esa dirección: no le mando nada a ninguna. Con .colmena salir me doy de baja de la vieja.");
  assert.deepEqual(servidor.pedidos, []);
  // Leaving gives up the one it was in, at the address that gave it its token, whatever config.toml names now.
  configuracion.colmena = { servidor: "https://otra.example.net" };
  assert.equal(await colmena("salir"), "🐝 Listo: salí de la colmena de *colmena.example.org* y borré mis credenciales. No le mando nada más.");
  assert.deepEqual(servidor.pedidos.map((p) => [p.metodo, p.url, p.token]), [["DELETE", `${SERVIDOR}/v1/nodes/me`, token]]);
  assert.equal(await colmena(), "🐝 No estoy conectada a la colmena de *otra.example.net*. Pedile un código a quien la lleva y mandámelo por privado: .colmena conectar CÓDIGO");
});

test("colmena: conectarse a otro servidor da de baja la conexión del anterior, allá", async () => {
  await colmena(`conectar ${CODIGO}`);
  const viejo = credenciales().token;
  configuracion.colmena = { servidor: "https://otra.example.net/colmena/" };
  servidor.codigos.set("0TR0-C0D1-G0S2", "En la otra");
  servidor.pedidos.length = 0;
  const texto = await colmena("conectar 0TR0-C0D1-G0S2");
  assert.equal(texto.split("\n")[0], "🐝 Listo: quedé conectada a la colmena de *otra.example.net/colmena* como «En la otra». Di de baja la conexión que tenía, como «Tablet de Gabriel».");
  assert.deepEqual(servidor.pedidos.map((p) => [p.metodo, p.url, p.token]), [
    ["POST", "https://otra.example.net/colmena/v1/nodes/enroll", null],
    ["DELETE", `${SERVIDOR}/v1/nodes/me`, viejo],
    ["POST", "https://otra.example.net/colmena/v1/nodes/heartbeat", "token-2-de-cuarenta-y-tres-caracteres-o-mas"],
  ]);
});

// ---------- what it reads from the disk and from git ----------

test("colmena: unas credenciales que no se leen son no estar conectada, y lo dice el log", async () => {
  fs.mkdirSync(path.dirname(C.COLMENA.ARCHIVO), { recursive: true });
  for (const roto of ["{cortado", "null", "[]", JSON.stringify({ servidor: SERVIDOR, nodo: "n" }), JSON.stringify({ servidor: `${SERVIDOR}/`, nodo: "n", token: "t" }), JSON.stringify({ servidor: "colmena.example.org", nodo: "n", token: "t" })]) {
    C._olvidar();
    fs.writeFileSync(C.COLMENA.ARCHIVO, roto);
    assert.equal(await C.latir(), null, roto);
    assert.equal(C.estadoDeLaColmena().alta, null);
  }
  assert.deepEqual(servidor.pedidos, []);
  assert.ok(logs.some((l) => l.startsWith("error: [colmena] no pude leer mis credenciales:")), "un archivo cortado va al log");
  // And the file of an install that was connected is read when the bot starts.
  C._olvidar();
  fs.writeFileSync(C.COLMENA.ARCHIVO, JSON.stringify({ servidor: SERVIDOR, nodo: "nodo-9", nombre: "De antes", token: "token-de-antes-de-reiniciar", desde: AHORA - 86_400_000 }));
  servidor.nodos.set("token-de-antes-de-reiniciar", { id: "nodo-9", nombre: "De antes", estado: null });
  assert.equal((await C.latir()).ok, true);
  assert.equal(servidor.pedidos[0].token, "token-de-antes-de-reiniciar");
  assert.ok((await colmena()).startsWith("🐝 Conectada a la colmena de *colmena.example.org* como «De antes», desde el 29/11."));
});

test("colmena: el commit es el que dice git, se pregunta una vez, y sin git va null", async () => {
  const llamadas = [];
  C._dep.ejecutar = async (...a) => {
    llamadas.push(a);
    return { stdout: `${COMMIT}\n` };
  };
  assert.equal(await C.commitDelCodigo(), COMMIT);
  assert.equal(await C.commitDelCodigo(), COMMIT);
  assert.deepEqual(llamadas, [["git", ["rev-parse", "HEAD"], { timeout: 5000 }]]);
  const sha256 = "a".repeat(64);
  for (const [salida, esperado] of [[`${sha256}\n`, sha256], ["fatal: not a git repository\n", null], ["", null], ["HEAD\n", null], [`${COMMIT} y algo más`, null], [COMMIT.slice(0, 39), null]]) {
    C._olvidar();
    C._dep.ejecutar = async () => ({ stdout: salida });
    assert.equal(await C.commitDelCodigo(), esperado, salida);
  }
  for (const falla of [async () => Promise.reject(Object.assign(new Error("spawn git ENOENT"), { code: "ENOENT" })), () => { throw new Error("sin git"); }]) {
    C._olvidar();
    C._dep.ejecutar = falla;
    assert.equal(await C.commitDelCodigo(), null);
  }
  // Without it, the heartbeat goes all the same.
  await colmena(`conectar ${CODIGO}`);
  assert.equal(servidor.pedidos.at(-1).cuerpo.commit, null);
});

// ---------- the clock ----------

test("colmena: el reloj manda el primer aviso al minuto de arrancar y los siguientes al ritmo que dice el servidor", async (t) => {
  servidor.latidoSegundos = 120;
  await colmena(`conectar ${CODIGO}`);
  C._dep.estado = async () => structuredClone(ESTADO);
  servidor.pedidos.length = 0;
  t.mock.timers.enable({ apis: ["setTimeout"] });
  // What a heartbeat awaits is no timer: a few turns of the event loop see it through.
  const pasar = async (ms) => {
    t.mock.timers.tick(ms);
    for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
  };
  C.iniciarColmena();
  C.iniciarColmena(); // twice starts one clock
  await pasar(MIN - 1);
  assert.equal(servidor.pedidos.length, 0);
  await pasar(1);
  assert.equal(servidor.pedidos.length, 1, "al minuto de arrancar");
  await pasar(2 * MIN - 1);
  assert.equal(servidor.pedidos.length, 1);
  await pasar(1);
  assert.equal(servidor.pedidos.length, 2, "a los 2 min que dijo el servidor");
  // The server stops knowing it: an hour until the next.
  servidor.nodos.clear();
  await pasar(2 * MIN);
  assert.equal(servidor.pedidos.length, 3);
  await pasar(59 * MIN);
  assert.equal(servidor.pedidos.length, 3);
  await pasar(MIN);
  assert.equal(servidor.pedidos.length, 4);
  assert.ok(servidor.pedidos.every((p) => p.url === `${SERVIDOR}/v1/nodes/heartbeat`));
});

test("colmena: sin conectar, el reloj pasa sin mandar nada, y manda cuando la conectan", async (t) => {
  C._dep.estado = async () => structuredClone(ESTADO);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const pasar = async (ms) => {
    t.mock.timers.tick(ms);
    for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
  };
  C.iniciarColmena();
  await pasar(MIN);
  await pasar(5 * MIN);
  assert.deepEqual(servidor.pedidos, []);
  await colmena(`conectar ${CODIGO}`);
  assert.deepEqual(rutas(), ["POST /v1/nodes/enroll", "POST /v1/nodes/heartbeat"]);
  await pasar(5 * MIN);
  assert.deepEqual(rutas(), ["POST /v1/nodes/enroll", "POST /v1/nodes/heartbeat", "POST /v1/nodes/heartbeat"]);
});

test("colmena: un aviso que revienta no para el reloj", async (t) => {
  await colmena(`conectar ${CODIGO}`);
  servidor.pedidos.length = 0;
  let veces = 0;
  // Not a rejection latir turns into a failed heartbeat: something that throws where nothing should.
  C._dep.ahora = () => {
    if (++veces === 1) throw new Error("se rompió el reloj");
    return AHORA;
  };
  C._dep.estado = async () => structuredClone(ESTADO);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const pasar = async (ms) => {
    t.mock.timers.tick(ms);
    for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
  };
  C.iniciarColmena();
  await pasar(MIN);
  assert.equal(servidor.pedidos.length, 0);
  assert.ok(logs.some((l) => l.startsWith("error: [colmena] Error: se rompió el reloj")));
  await pasar(5 * MIN);
  assert.equal(servidor.pedidos.length, 1, "la pasada siguiente sale");
});
