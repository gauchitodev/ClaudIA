import { test, before, beforeEach, afterEach, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { prepararBase, clienteFalso } from "./helpers.mjs";
import { servidorFalso, appFalsa } from "./colmena-falsa.mjs";
import { configuracion } from "../lib/configuracion.js";
import { conexion } from "../lib/conexion.js";

// An install in more than one hive (lib/colmena.js, lib/colmena-pedidos.js, lib/colmena-apps.js, plugins/colmena.js):
// config.toml names each in a section of its own, and each has its own of everything: its token, what its operator may
// ask, what they asked, and its apps. The hives here are two fakes that speak the real one's protocol
// (test/colmena-falsa.mjs), each at its address. What an install with one hive does is in the other files' tests.
const UNA = "https://colmena.example.org";
const OTRA = "https://otra.example.net";
const AHORA = new Date(2026, 11, 1, 12, 0, 0).getTime();
const MIN = 60 * 1000;
const TOKEN = { principal: "token-a1-de-cuarenta-y-tres-caracteres-o-mas", trabajo: "token-b1-de-cuarenta-y-tres-caracteres-o-mas" };
const QUE_MANDA = "lo que muestra .estado, en qué versión del código estoy y cuánto se usa por día, en totales; nada de lo que se dice, ni de quién, ni en qué grupo";

let C, Q, A, P, F;
// The two hives, by the name config.toml gives them, and every request either got, in order.
let colmenas, pedidos, reloj, avisos, salidas, uso;
const consola = { log: console.log, warn: console.warn, error: console.error };
const depReal = {};

const ESTADO = {
  version: "v3.17.0", node: "v26.4.0", zona: "America/Montevideo", baileys: { version: "7.0.0-rc14", parche: "puesto" }, encendidaMs: 1000, conectado: true, conectadaMs: 500,
  ia: { modelo: null, enPausa: [] }, descargas: { enCurso: 0, enCola: 0 }, pendientes: [], backup: null, baseBytes: 1, grupos: 1, usuarios: 1, plugins: 1,
  cache: { grupos: 1, aciertos: 0, pedidos: 0 }, reenvios: {}, enMemoria: { chats: 0, grupos: 0, mensajes: 0 }, memoriaBytes: 1, carga: 0, bateria: null,
};

const client = () => (conexion.client = clienteFalso());

// .colmena, as the owner types it by private. Returns what the bot answered.
async function colmena(texto = "") {
  await P.run({ chat: "59899111222@s.whatsapp.net", isGroup: false, sender: "owner@lid" }, { client: client(), args: texto.trim() ? texto.trim().split(/\s+/) : [] });
  assert.equal(globalThis.enviados.length, 1, "una sola respuesta");
  return globalThis.enviados[0].msg.text;
}

const archivo = () => (fs.existsSync(C.COLMENA.ARCHIVO) ? JSON.parse(fs.readFileSync(C.COLMENA.ARCHIVO, "utf8")) : null);
// Where each request went, and with which token: "POST https://… token".
const viajes = () => pedidos.map((p) => `${p.metodo} ${p.url}${p.token ? ` ${p.token.slice(0, 8)}` : ""}`);
const estadoEn = (nombre) => colmenas[nombre].nodos.get(TOKEN[nombre]).estado;

// Connected to both, as two .colmena conectar leave it.
async function enLasDos() {
  assert.equal((await C.conectar("C0D1-G0DE-UNA1", "principal")).ok, true);
  assert.equal((await C.conectar("C0D1-G0DE-0TRA", "trabajo")).ok, true);
  pedidos.length = 0;
}

// One heartbeat to one hive that brings what its operator asked, and the requests done.
async function llegan(nombre, ...lista) {
  return lleganA(nombre === "principal" ? UNA : OTRA, colmenas[nombre], ...lista);
}

// One more hive, to connect by its address: its fake answers there, and what goes to it is in pedidos too.
function sumar(direccion, sello, codigos) {
  const falso = servidorFalso(sello);
  falso.codigos = new Map(codigos);
  const antes = C._dep.fetch;
  C._dep.fetch = async (url, opciones) => {
    if (!url.startsWith(`${direccion}/`)) return antes(url, opciones);
    const r = await falso.fetch(url, opciones);
    pedidos.push(falso.pedidos.at(-1));
    return r;
  };
  return falso;
}

async function lleganA(direccion, servidor, ...lista) {
  servidor.pendientes.push(...lista.map((p, i) => (typeof p === "string" ? { id: `pedido-${servidor.resultados.length + i + 1}`, name: p } : p)));
  let atendido = Promise.resolve([]);
  const atender = C._dep.atender;
  C._dep.atender = (...a) => (atendido = atender(...a));
  try {
    assert.equal((await C.latir(client(), direccion)).ok, true);
    return await atendido;
  } finally {
    C._dep.atender = atender;
  }
}

before(async () => {
  ({ F } = await prepararBase("colmena-varias"));
  C = await import("../lib/colmena.js");
  Q = await import("../lib/colmena-pedidos.js");
  A = await import("../lib/colmena-apps.js");
  P = (await import("../plugins/colmena.js")).default;
  Object.assign(depReal, { c: { ...C._dep }, q: { ...Q._dep }, a: { ...A._dep } });
});

beforeEach(async () => {
  C._olvidar();
  Q._olvidar();
  A._olvidar();
  fs.rmSync(C.COLMENA.ARCHIVO, { recursive: true, force: true });
  const { db } = await import("../database-functions.js");
  for (const tabla of ["colmena_apps", "colmena_apps_grupos"]) db.prepare(`DELETE FROM ${tabla}`).run();
  configuracion.colmena = { servidor: UNA };
  configuracion.colmenas = { trabajo: { servidor: OTRA } };
  configuracion.botVersion = "v3.17.0";
  conexion.botConectado = true;
  colmenas = { principal: servidorFalso("a"), trabajo: servidorFalso("b") };
  colmenas.principal.codigos = new Map([["C0D1-G0DE-UNA1", "Tablet en la principal"]]);
  colmenas.trabajo.codigos = new Map([["C0D1-G0DE-0TRA", "Tablet en el trabajo"]]);
  pedidos = [];
  reloj = { ahora: AHORA };
  uso = { dias: [], comandos: [] };
  C._dep.fetch = async (url, opciones) => {
    const servidor = url.startsWith(`${UNA}/`) ? colmenas.principal : url.startsWith(`${OTRA}/`) ? colmenas.trabajo : null;
    assert.ok(servidor, `un pedido a ${url}, que no es de ninguna colmena`);
    const r = await servidor.fetch(url, opciones);
    pedidos.push(servidor.pedidos.at(-1));
    return r;
  };
  C._dep.ahora = () => reloj.ahora;
  C._dep.ejecutar = async () => ({ stdout: "" });
  C._dep.estado = async () => structuredClone(ESTADO);
  C._dep.uso = () => uso;
  C._dep.atender = depReal.c.atender;
  A._dep.ahora = () => reloj.ahora;
  avisos = [];
  salidas = [];
  Q._dep.ejecutar = async () => assert.fail("acá nadie le pregunta nada a git");
  Q._dep.avisar = async (texto, clave) => avisos.push({ texto, clave });
  Q._dep.salir = (codigo) => salidas.push(codigo);
  Q._dep.esperar = async () => {};
  for (const nivel of ["log", "warn", "error"]) console[nivel] = () => {};
});

afterEach(() => Object.assign(console, consola));

after(() => {
  C._olvidar();
  Q._olvidar();
  A._olvidar();
  configuracion.colmenas = {};
  Object.assign(C._dep, depReal.c);
  Object.assign(Q._dep, depReal.q);
  Object.assign(A._dep, depReal.a);
});

// ---------- which hives there are ----------

test("varias: [colmena] es «principal» y cada [colmenas.<nombre>] es una más, en el orden de config.toml", () => {
  assert.deepEqual(C.colmenasConfiguradas(), {
    colmenas: [
      { nombre: "principal", escrito: UNA, servidor: UNA },
      { nombre: "trabajo", escrito: OTRA, servidor: OTRA },
    ],
    ignoradas: [],
  });
  assert.equal(C.hayVarias(), true);
  assert.equal(C.nombreDeLaColmena(OTRA), "trabajo");
  assert.equal(C.nombreDeLaColmena("https://ninguna.example.com"), null);
  // The name as config.toml has it, whatever its case, and the address as it's used.
  configuracion.colmena = { servidor: "" };
  configuracion.colmenas = { Trabajo: { servidor: ` ${OTRA}/ ` }, vacia: { servidor: "  " }, mala: { servidor: "otra.example.net" } };
  assert.deepEqual(C.colmenasConfiguradas(), {
    colmenas: [
      { nombre: "trabajo", escrito: `${OTRA}/`, servidor: OTRA },
      { nombre: "mala", escrito: "otra.example.net", servidor: null },
    ],
    ignoradas: [],
  });
  delete configuracion.colmenas;
  assert.deepEqual(C.colmenasConfiguradas(), { colmenas: [], ignoradas: [] });
});

test("varias: una sección con un nombre que no se puede escribir, o repetida no se usa, y .colmena lo dice", async () => {
  configuracion.colmenas = {
    "con espacio": { servidor: "https://uno.example.com" },
    todo: { servidor: "https://dos.example.com" },
    principal: { servidor: "https://tres.example.com" },
    gemela: { servidor: `${UNA}/` },
    b: { servidor: "https://b.example.com" },
    c: { servidor: "https://c.example.com" },
    d: { servidor: "https://d.example.com" },
    e: { servidor: "https://e.example.com" },
    f: { servidor: "https://f.example.com" },
  };
  const { colmenas: usadas, ignoradas } = C.colmenasConfiguradas();
  // As many as config.toml names: there's no limit to them.
  assert.deepEqual(usadas.map((k) => k.nombre), ["principal", "b", "c", "d", "e", "f"]);
  assert.deepEqual(ignoradas, [
    { nombre: "con espacio", motivo: "nombre" },
    { nombre: "todo", motivo: "nombre" },
    { nombre: "principal", motivo: "repetida" },
    { nombre: "gemela", motivo: "repetida" },
  ]);
  const texto = await colmena();
  assert.ok(texto.includes("\n⚠️ En config.toml, [colmenas.todo] no la uso: el nombre tiene que ser de letras minúsculas, números y guiones, y no una palabra que ya uso en .colmena (off, todo, apps…)."), texto);
  assert.ok(texto.endsWith("\n⚠️ En config.toml, [colmenas.gemela] no la uso: ese nombre o esa dirección ya es de otra."));
});

test("varias: con una sola, aunque esté en [colmenas.<nombre>], todo se escribe sin nombre", async () => {
  configuracion.colmena = { servidor: "" };
  assert.equal(await colmena(), "🐝 No estoy conectada a la colmena de *otra.example.net*. Pedile un código a quien la lleva y mandámelo por privado: .colmena conectar CÓDIGO");
  assert.equal(await colmena("conectar C0D1-G0DE-0TRA"), `🐝 Listo: quedé conectada a la colmena de *otra.example.net* como «Tablet en el trabajo».\nCada 5 min le mando ${QUE_MANDA}. El primero ya llegó.\n.colmena muestra cómo va, y .colmena salir me saca.\nQuien la lleva todavía no me puede pedir nada: eso se prende con .colmena trust`);
  // The file, as an install with one hive always had it.
  assert.deepEqual(archivo(), { servidor: OTRA, nodo: "nodo-b1", nombre: "Tablet en el trabajo", token: TOKEN.trabajo, desde: AHORA, debug: "off", pedidos: [] });
  assert.match(await colmena("debug todo"), /^🔧 Quien lleva la colmena me puede pedir diagnósticos/);
  assert.equal(await colmena("salir"), "🐝 Listo: salí de la colmena de *otra.example.net* y borré mis credenciales. No le mando nada más.");
  // And with its name, the same.
  colmenas.trabajo.codigos.set("0TR0-C0D1-G0S2", "De nuevo");
  assert.match(await colmena("conectar trabajo 0TR0-C0D1-G0S2"), /^🐝 Listo: quedé conectada a la colmena de \*otra\.example\.net\* como «De nuevo»\./);
  configuracion.colmenas.trabajo.servidor = "otra.example.net";
  assert.equal(await colmena(), "🐝 Estaba conectada a la colmena de *otra.example.net*, pero config.toml ya no nombra esa dirección: no le mando nada a ninguna. Con .colmena salir me doy de baja de la vieja.");
  await colmena("salir");
  assert.equal(await colmena(), "🐝 La dirección de la colmena que está en config.toml ([colmenas.trabajo] servidor) no es una dirección web: tiene que empezar con https://");
});

// ---------- connecting ----------

test("varias: conectar pide el nombre de la colmena, y sin él no gasta el código en ninguna", async () => {
  assert.equal(await colmena("conectar C0D1-G0DE-0TRA"), "🐝 ¿Cuál? Son principal y trabajo. Va así: .colmena conectar <colmena> CÓDIGO\nEl código no se gastó.");
  assert.equal(await colmena("conectar trabajo"), "🐝 Falta el código: .colmena conectar <colmena> CÓDIGO (te lo pasa quien lleva la colmena).");
  assert.deepEqual(pedidos, []);
  assert.equal(archivo(), null);
  assert.equal(await colmena("conectar TRABAJO c0d1 g0de 0tra"), `🐝 Listo: quedé conectada a la colmena «trabajo» (*otra.example.net*) como «Tablet en el trabajo».\nCada 5 min le mando ${QUE_MANDA}. El primero ya llegó.\n.colmena muestra cómo va, y .colmena salir trabajo me saca.\nQuien la lleva todavía no me puede pedir nada: eso se prende con .colmena trust trabajo`);
  assert.deepEqual(viajes(), [`POST ${OTRA}/v1/nodes/enroll`, `POST ${OTRA}/v1/nodes/heartbeat token-b1`], "nada a la otra");
  assert.equal(pedidos[0].cuerpo.code, "c0d1 g0de 0tra", "el código, sin el nombre de la colmena");
  // A code of one hive is no good at the other, and says where.
  assert.equal(await colmena("conectar principal C0D1-G0DE-0TRA"), "🐝 Ese código no sirve en la colmena «principal»: está mal escrito, ya se usó o venció. Pedí otro.");
  // After a name, what follows is the code, even if it looks like an address.
  assert.match(await colmena("conectar principal C0D1.G0DE.UNA1"), /^🐝 Listo: quedé conectada a la colmena «principal» \(\*colmena\.example\.org\*\) como «Tablet en la principal»\./);
});

const TERCERA = "https://tercera.example.com";

test("varias: una colmena conectada por su dirección es una más, que se nombra por esa dirección y no toca a las otras", async () => {
  const tercera = sumar(TERCERA, "c", [
    ["C0D1-G0DE-TRES", "Tablet en la tercera"],
    ["0TR0-C0D1-TRES", "De nuevo en la tercera"],
  ]);
  await enLasDos();
  // A code it doesn't take is said of it by its address.
  assert.equal(await colmena("conectar https://tercera.example.com/ MAL0-C0D1-G000"), "🐝 Ese código no sirve en la colmena «tercera.example.com»: está mal escrito, ya se usó o venció. Pedí otro.");
  assert.equal(archivo().conexiones.length, 2);
  pedidos.length = 0;
  const texto = await colmena("conectar tercera.example.com C0D1-G0DE-TRES");
  assert.equal(
    texto,
    `🐝 Listo: quedé conectada a la colmena de *tercera.example.com* como «Tablet en la tercera».\nCada 5 min le mando ${QUE_MANDA}. El primero ya llegó.\n.colmena muestra cómo va, y .colmena salir tercera.example.com me saca.\nQuien la lleva todavía no me puede pedir nada: eso se prende con .colmena trust tercera.example.com`,
  );
  // Connecting to a third gave up neither of the other two.
  assert.deepEqual(viajes(), [`POST ${TERCERA}/v1/nodes/enroll`, `POST ${TERCERA}/v1/nodes/heartbeat token-c1`]);
  assert.deepEqual(C.servidoresVigentes(), [UNA, OTRA, TERCERA]);
  assert.deepEqual(C.colmenasConocidas().colmenas.map((k) => k.nombre), ["principal", "trabajo", "tercera.example.com"]);
  assert.deepEqual(archivo().conexiones.map((c) => [c.servidor, c.agregada]), [[UNA, undefined], [OTRA, undefined], [TERCERA, true]]);
  // In .colmena it's one more, said by its address once.
  assert.match(await colmena(), /\n\n\*tercera\.example\.com\*\nConectada como «Tablet en la tercera», desde el /);
  // Named by its address, as any other by its name.
  assert.equal(await colmena("trust"), "🐝 ¿Cuál? Son principal, trabajo y tercera.example.com. Va así: .colmena trust <colmena>");
  assert.equal(await colmena("trust Tercera.Example.com"), "Trusted.");
  assert.deepEqual([UNA, OTRA, TERCERA].map((s) => C.nivelDeDebug(s)), ["off", "off", "all"]);
  // What it asks is told to the owner by its address once, and seen with its name.
  await lleganA(TERCERA, tercera, "versions");
  assert.deepEqual(tercera.resultados.map((r) => [r.id, r.token.slice(0, 8), r.ok]), [["pedido-1", "token-c1", true]]);
  assert.deepEqual(avisos.map((a) => a.clave), ["colmena-diagnostico-tercera.example.com"]);
  assert.equal(avisos[0].texto, "🐝 La colmena de tercera.example.com me pidió las versiones. Se lo mandé.\nTodo lo que pidió se ve con .colmena debug tercera.example.com (de los diagnósticos te aviso como mucho una vez por hora).");
  assert.match(await colmena("debug tercera.example.com"), /Lo último que pidió:\n• .* · las versiones\n/);
  // Connected again by its address, it keeps being the one connected by it.
  assert.match(await colmena("conectar tercera.example.com 0TR0-C0D1-TRES"), /^🐝 Listo: quedé conectada a la colmena de \*tercera\.example\.com\* como «De nuevo en la tercera»\. Di de baja la conexión que tenía, como «Tablet en la tercera»\./);
  assert.equal(archivo().conexiones.find((c) => c.servidor === TERCERA).agregada, true);
  // Leaving it takes it out of the list, and the other two stay.
  pedidos.length = 0;
  assert.equal(await colmena("salir tercera.example.com"), "🐝 Listo: salí de la colmena de *tercera.example.com* y borré mis credenciales de ahí. No le mando nada más.");
  assert.deepEqual(viajes(), [`DELETE ${TERCERA}/v1/nodes/me token-c2`]);
  assert.deepEqual(C.colmenasConocidas().colmenas.map((k) => k.nombre), ["principal", "trabajo"]);
  assert.deepEqual(C.servidoresVigentes(), [UNA, OTRA]);
});

test("varias: una conectada por su dirección se nombra por ella en minúsculas, o entera si otra ya se llama así", () => {
  fs.mkdirSync("./database", { recursive: true });
  const sumada = (servidor, nodo) => ({ servidor, nodo, nombre: "", token: `token-${nodo}`, desde: AHORA, debug: "off", pedidos: [], agregada: true });
  const conexiones = [
    sumada("https://trabajo", "t1"),
    sumada("http://tercera.example.com/Colmena", "t2"),
    sumada("https://tercera.example.com/Colmena", "t3"),
    sumada(OTRA, "t4"),
  ];
  fs.writeFileSync(C.COLMENA.ARCHIVO, JSON.stringify({ conexiones }));
  C._olvidar();
  // The last one is config.toml's «trabajo», connected by its address: that one is «trabajo», once.
  assert.deepEqual(
    C.colmenasConocidas().colmenas.map((k) => [k.nombre, k.servidor, k.agregada]),
    [
      ["principal", UNA, undefined],
      ["trabajo", OTRA, undefined],
      ["https://trabajo", "https://trabajo", true],
      ["tercera.example.com/colmena", "http://tercera.example.com/Colmena", true],
      ["https://tercera.example.com/colmena", "https://tercera.example.com/Colmena", true],
    ],
  );
  assert.deepEqual(C.servidoresVigentes(), [OTRA, "https://trabajo", "http://tercera.example.com/Colmena", "https://tercera.example.com/Colmena"]);
  // Each is found by its name however it's typed.
  assert.equal(C.colmenaPorNombre("Tercera.Example.com/COLMENA").colmena.servidor, "http://tercera.example.com/Colmena");
  assert.equal(C.colmenaPorNombre("HTTPS://tercera.example.com/colmena").colmena.servidor, "https://tercera.example.com/Colmena");
  // Gone from config.toml, it is still one connected by its address, and not one to leave.
  configuracion.colmenas.trabajo.servidor = "https://otra-mas.example.net";
  assert.deepEqual(C.colmenasConocidas().colmenas.map((k) => k.nombre), ["principal", "trabajo", "https://trabajo", "tercera.example.com/colmena", "https://tercera.example.com/colmena", "otra.example.net"]);
  assert.deepEqual(C.estadoDeLasColmenas().huerfanas, []);
});

test("varias: una conectada por su dirección que se llamaría como otra lo dice desde el código", async () => {
  sumar("https://trabajo", "d", [["C0D1-G0DE-DDDD", "Tablet en la de nombre corto"]]);
  assert.equal(await colmena("conectar https://trabajo MAL0-C0D1-G000"), "🐝 Ese código no sirve en la colmena «https://trabajo»: está mal escrito, ya se usó o venció. Pedí otro.");
  const texto = await colmena("conectar https://trabajo C0D1-G0DE-DDDD");
  assert.match(texto, /^🐝 Listo: quedé conectada a la colmena «https:\/\/trabajo» \(\*trabajo\*\) como «Tablet en la de nombre corto»\.\n.*\.colmena salir https:\/\/trabajo me saca\./s);
  assert.equal(await colmena("salir https://trabajo"), "🐝 Listo: salí de la colmena «https://trabajo» (*trabajo*) y borré mis credenciales de ahí. No le mando nada más.");
  assert.deepEqual(C.colmenasConocidas().colmenas.map((k) => k.nombre), ["principal", "trabajo"]);
});

test("varias: conectarse de nuevo a una conectada por su dirección la deja donde estaba, con su nombre", async () => {
  configuracion.colmenas = {};
  sumar("http://x.example.com", "x", [["C0D1-G0DE-X001", "Por http"], ["C0D1-G0DE-X002", "Por http, de nuevo"]]);
  sumar("https://x.example.com", "y", [["C0D1-G0DE-Y001", "Por https"]]);
  await colmena("conectar http://x.example.com C0D1-G0DE-X001");
  await colmena("conectar https://x.example.com C0D1-G0DE-Y001");
  const lista = () => C.colmenasConocidas().colmenas.map((k) => [k.nombre, k.servidor]);
  const antes = [["principal", UNA], ["x.example.com", "http://x.example.com"], ["https://x.example.com", "https://x.example.com"]];
  assert.deepEqual(lista(), antes);
  const texto = await colmena("conectar x.example.com C0D1-G0DE-X002");
  assert.match(texto, /^🐝 Listo: quedé conectada a la colmena de \*x\.example\.com\* como «Por http, de nuevo»\. Di de baja la conexión que tenía, como «Por http»\./);
  assert.deepEqual(lista(), antes);
});

test("varias: con una en config.toml, otra conectada por su dirección ya las hace varias", async () => {
  configuracion.colmenas = {};
  sumar(TERCERA, "c", [["C0D1-G0DE-TRES", "Tablet en la tercera"]]);
  assert.match(await colmena("conectar C0D1-G0DE-UNA1"), /^🐝 Listo: quedé conectada a la colmena de \*colmena\.example\.org\* como «Tablet en la principal»\.\n/);
  assert.match(await colmena("conectar tercera.example.com C0D1-G0DE-TRES"), /^🐝 Listo: quedé conectada a la colmena de \*tercera\.example\.com\* como «Tablet en la tercera»\.\n.*\.colmena salir tercera\.example\.com me saca\./s);
  // Now a command says which: the one in config.toml by its name, the other by its address.
  assert.equal(await colmena("trust"), "🐝 ¿Cuál? Son principal y tercera.example.com. Va así: .colmena trust <colmena>");
  assert.equal(await colmena("trust principal"), "Trusted.");
  await llegan("principal", "versions");
  assert.equal(avisos[0].texto, "🐝 La colmena «principal» (colmena.example.org) me pidió las versiones. Se lo mandé.\nTodo lo que pidió se ve con .colmena debug principal (de los diagnósticos te aviso como mucho una vez por hora).");
  assert.equal(await colmena("apps tercera.example.com"), "🐝 Todavía no hay apps en la colmena de *tercera.example.com*.");
  // With it gone, the one left needs no name again.
  assert.match(await colmena("salir tercera.example.com"), /^🐝 Listo: salí de la colmena de \*tercera\.example\.com\* y borré mis credenciales/);
  assert.equal(await colmena("trust"), "Trusted.");
});

test("varias: cada conexión guarda lo suyo, y la que ya tenía una Claudia de una sola colmena sigue valiendo", async () => {
  // An install from before, with its file as it was, to which config.toml adds a hive.
  fs.mkdirSync("./database", { recursive: true });
  fs.writeFileSync(C.COLMENA.ARCHIVO, JSON.stringify({ servidor: UNA, nodo: "nodo-a1", nombre: "De antes", token: TOKEN.principal, desde: AHORA - 86_400_000, debug: "read", pedidos: [] }));
  colmenas.principal.nodos.set(TOKEN.principal, { id: "nodo-a1", nombre: "De antes", estado: null });
  C._olvidar();
  assert.deepEqual(C.servidoresVigentes(), [UNA]);
  const texto = await colmena("conectar trabajo C0D1-G0DE-0TRA");
  assert.ok(!texto.includes("Di de baja"), "la conexión con la otra colmena no se toca");
  assert.deepEqual(viajes(), [`POST ${OTRA}/v1/nodes/enroll`, `POST ${OTRA}/v1/nodes/heartbeat token-b1`]);
  assert.deepEqual(archivo(), {
    conexiones: [
      { servidor: UNA, nodo: "nodo-a1", nombre: "De antes", token: TOKEN.principal, desde: AHORA - 86_400_000, debug: "read", pedidos: [] },
      { servidor: OTRA, nodo: "nodo-b1", nombre: "Tablet en el trabajo", token: TOKEN.trabajo, desde: AHORA, debug: "off", pedidos: [] },
    ],
  });
  assert.equal(fs.statSync(C.COLMENA.ARCHIVO).mode & 0o777, process.platform === "win32" ? fs.statSync(C.COLMENA.ARCHIVO).mode & 0o777 : 0o600);
  // Read again as the process starts: both are there.
  C._olvidar();
  assert.deepEqual(C.servidoresVigentes(), [UNA, OTRA]);
  assert.deepEqual([C.nivelDeDebug(UNA), C.nivelDeDebug(OTRA)], ["read", "off"]);
});

test("varias: conectarse de nuevo a una da de baja la conexión que tenía con esa, y no la de la otra", async () => {
  await enLasDos();
  colmenas.trabajo.codigos.set("0TR0-C0D1-G0S2", "Tablet nueva");
  const texto = await colmena("conectar trabajo 0TR0-C0D1-G0S2");
  assert.equal(texto.split("\n")[0], "🐝 Listo: quedé conectada a la colmena «trabajo» (*otra.example.net*) como «Tablet nueva». Di de baja la conexión que tenía, como «Tablet en el trabajo».");
  assert.deepEqual(viajes(), [`POST ${OTRA}/v1/nodes/enroll`, `DELETE ${OTRA}/v1/nodes/me token-b1`, `POST ${OTRA}/v1/nodes/heartbeat token-b2`]);
  assert.deepEqual(archivo().conexiones.map((c) => [c.servidor, c.nodo]), [[UNA, "nodo-a1"], [OTRA, "nodo-b2"]]);
  assert.equal(colmenas.principal.nodos.size, 1, "en la otra sigue como estaba");
});

// ---------- the heartbeats ----------

test("varias: el aviso va a cada colmena con su token, y a ninguna le cuenta nada de la otra", async () => {
  await enLasDos();
  C.fijarDebug("all", OTRA);
  colmenas.trabajo.apps = [appFalsa("clima", { comandos: ["clima"] })];
  colmenas.principal.apps = [appFalsa("falta", { comandos: ["falta"] })];
  assert.equal((await A.aprobar("clima")).ok, true);
  assert.equal((await A.aprobar("falta")).ok, true);
  pedidos.length = 0;
  uso = { dias: [], comandos: [{ comando: "menu", usos: 9 }, { comando: "clima", usos: 5 }, { comando: "falta", usos: 2 }] };
  assert.equal((await C.latir(client(), UNA)).ok, true);
  assert.equal((await C.latir(client(), OTRA)).ok, true);
  assert.deepEqual(viajes(), [`POST ${UNA}/v1/nodes/heartbeat token-a1`, `POST ${OTRA}/v1/nodes/heartbeat token-b1`]);
  const [aUna, aOtra] = [estadoEn("principal"), estadoEn("trabajo")];
  assert.deepEqual([aUna.apps, aOtra.apps], [{ falta: { groups: 0 } }, { clima: { groups: 0 } }], "cada una, sus apps");
  assert.deepEqual([aUna.debug, aOtra.debug], ["off", "all"], "y lo que su owner le deja pedir a ella");
  // The commands of the other hive's apps aren't among the most used it's told: they'd say it's in another hive.
  assert.deepEqual(aUna.usage.top_commands, [{ name: "menu", uses: 9 }, { name: "falta", uses: 2 }]);
  assert.deepEqual(aOtra.usage.top_commands, [{ name: "menu", uses: 9 }, { name: "clima", uses: 5 }]);
  for (const cuerpo of [aUna, aOtra]) assert.ok(!/otra\.example|colmena\.example|principal|trabajo/.test(JSON.stringify(cuerpo)), "ni la dirección ni el nombre de ninguna");
  // Without an address, the first: what an install with one hive has.
  pedidos.length = 0;
  await C.latir(client());
  assert.deepEqual(viajes(), [`POST ${UNA}/v1/nodes/heartbeat token-a1`]);
});

test("varias: el reloj le avisa a cada colmena a su ritmo, y una que falla no frena a la otra", async (t) => {
  colmenas.trabajo.latidoSegundos = 120;
  await enLasDos();
  t.mock.timers.enable({ apis: ["setTimeout"] });
  // A minute at a time: a pass schedules the next one when its heartbeats are done, which is no timer.
  const pasar = async (ms) => {
    for (let pasado = 0; pasado < ms; pasado += MIN) {
      t.mock.timers.tick(MIN);
      for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r));
    }
  };
  const cuantos = () => [colmenas.principal.pedidos.length - 1, colmenas.trabajo.pedidos.length - 1];
  C.iniciarColmena();
  await pasar(MIN);
  assert.deepEqual(cuantos(), [1, 1], "al minuto de arrancar, a las dos");
  await pasar(2 * MIN);
  assert.deepEqual(cuantos(), [1, 2], "a los 2 min, la que pidió 2");
  await pasar(2 * MIN);
  assert.deepEqual(cuantos(), [1, 3]);
  await pasar(MIN);
  assert.deepEqual(cuantos(), [2, 3], "a los 5, la otra");
  // One stops knowing it: an hour until its next, and the other keeps its pace.
  colmenas.principal.nodos.clear();
  await pasar(5 * MIN);
  assert.deepEqual(cuantos(), [3, 6]);
  await pasar(10 * MIN);
  assert.deepEqual(cuantos(), [3, 11]);
  assert.equal(C.estadoDeLasColmenas().colmenas[0].ultimo.desconocida, true);
  assert.equal(C.estadoDeLasColmenas().colmenas[1].ultimo.ok, true);
});

test("varias: .colmena las muestra todas, cada una con cómo le va", async () => {
  assert.equal(
    await colmena(),
    "🐝 Las colmenas de esta Claudia:\n\n*principal* · colmena.example.org\nSin conectar. Pedile un código a quien la lleva y mandámelo por privado: .colmena conectar principal CÓDIGO\n\n*trabajo* · otra.example.net\nSin conectar. Pedile un código a quien la lleva y mandámelo por privado: .colmena conectar trabajo CÓDIGO",
  );
  await enLasDos();
  await C.latir(client(), OTRA);
  C.fijarDebug("read", OTRA);
  reloj.ahora += 2 * MIN;
  assert.equal(
    await colmena(),
    [
      "🐝 Las colmenas de esta Claudia:",
      "",
      "*principal* · colmena.example.org",
      "Conectada como «Tablet en la principal», desde el 1/12.",
      "Todavía no le mandé ningún aviso desde que arranqué: el primero sale al minuto.",
      "Quien lleva la colmena no me puede pedir nada (.colmena debug principal).",
      "",
      "*trabajo* · otra.example.net",
      "Conectada como «Tablet en el trabajo», desde el 1/12.",
      "Último aviso: hace 2 min, llegó bien. Mando uno cada 5 min.",
      "🔎 Quien lleva la colmena me puede pedir diagnósticos (.colmena debug trabajo).",
      "",
      `A cada una le mando ${QUE_MANDA}. A ninguna le cuento nada de las otras.`,
      "Sus apps: .colmena apps · Para salir de una: .colmena salir <colmena>",
    ].join("\n"),
  );
  // One config.toml no longer names: nothing goes to it, and it's said how to leave it.
  configuracion.colmenas = { nueva: { servidor: "https://nueva.example.com" } };
  const texto = await colmena();
  assert.ok(texto.includes("\n\n*nueva* · nueva.example.com\nSin conectar."), texto);
  assert.ok(texto.includes("\n\n*otra.example.net*\n⚠️ Estaba conectada como «Tablet en el trabajo», pero config.toml ya no nombra esa dirección: no le mando nada. Con .colmena salir otra.example.net me doy de baja de ahí."), texto);
  pedidos.length = 0;
  assert.equal(await C.latir(client(), OTRA), null);
  assert.deepEqual(pedidos, []);
});

// ---------- leaving ----------

test("varias: salir pide el nombre, saca de esa sola y deja la otra como estaba", async () => {
  await enLasDos();
  assert.equal(await colmena("salir"), "🐝 ¿Cuál? Son principal y trabajo. Va así: .colmena salir <colmena>");
  assert.equal(await colmena("salir ninguna"), "🐝 ¿Cuál? Son principal y trabajo. Va así: .colmena salir <colmena>");
  assert.deepEqual(pedidos, []);
  assert.equal(await colmena("salir trabajo"), "🐝 Listo: salí de la colmena «trabajo» (*otra.example.net*) y borré mis credenciales de ahí. No le mando nada más.");
  assert.deepEqual(viajes(), [`DELETE ${OTRA}/v1/nodes/me token-b1`]);
  // One left: the file is one connection's again, and it's left without a name.
  assert.equal(archivo().token, TOKEN.principal);
  assert.equal(await C.latir(client(), OTRA), null);
  assert.equal((await C.latir(client(), UNA)).ok, true);
  assert.match(await colmena("salir"), /^🐝 Listo: salí de la colmena «principal»/);
  assert.equal(archivo(), null);
  assert.equal(await colmena("salir"), "🐝 No estoy en ninguna colmena.");
});

test("varias: de una colmena que config.toml ya no nombra se sale por su dirección", async () => {
  await enLasDos();
  configuracion.colmenas = {};
  assert.equal(await colmena("salir"), "🐝 ¿Cuál? Son principal y otra.example.net. Va así: .colmena salir <colmena>");
  assert.equal(await colmena("salir otra.example.net"), "🐝 Listo: salí de la colmena de *otra.example.net* y borré mis credenciales. No le mando nada más.");
  assert.deepEqual(viajes(), [`DELETE ${OTRA}/v1/nodes/me token-b1`], "se da de baja donde le dieron ese token");
});

// ---------- what each hive's operator may ask ----------

test("varias: .colmena trust se le dice a una por su nombre, y sin nombre solo si hay una conectada", async () => {
  assert.equal((await C.conectar("C0D1-G0DE-UNA1", "principal")).ok, true);
  pedidos.length = 0;
  assert.equal(await colmena("trust trabajo"), "🐝 No estoy conectada a la colmena «trabajo».");
  assert.equal(await colmena("trust"), "Trusted.", "la única conectada");
  assert.deepEqual(viajes(), [`POST ${UNA}/v1/nodes/heartbeat token-a1`]);
  assert.equal((await C.conectar("C0D1-G0DE-0TRA", "trabajo")).ok, true);
  pedidos.length = 0;
  for (const texto of ["trust", "trust otra"]) assert.equal(await colmena(texto), "🐝 ¿Cuál? Son principal y trabajo. Va así: .colmena trust <colmena>");
  assert.deepEqual([C.nivelDeDebug(UNA), C.nivelDeDebug(OTRA), pedidos.length], ["all", "off", 0], "a todas a la vez no se prende");
  assert.equal(C.chatPermitido(OTRA), false);
  assert.equal(await colmena("trust TRABAJO"), "Trusted.");
  assert.deepEqual([C.nivelDeDebug(UNA), C.nivelDeDebug(OTRA)], ["all", "all"]);
  assert.deepEqual([C.chatPermitido(UNA), C.chatPermitido(OTRA)], [true, true], "y sus chats, cada una");
  assert.deepEqual(viajes(), [`POST ${OTRA}/v1/nodes/heartbeat token-b1`], "y se entera esa sola");
  C.fijarDebug("off", OTRA);
  assert.equal(await colmena("trust trabajo ya"), "🐝 No entendí «ya». Va así: .colmena trust trabajo");
  assert.equal(C.nivelDeDebug(OTRA), "off", "lo que no se entiende no prende nada");
});

test("varias: .colmena devmode se consulta y se cambia por colmena, nunca todas a la vez", async () => {
  await enLasDos();
  const comoEstan = (trabajo) => `🐝 Cómo está el devmode de cada colmena:\n• *principal*: devmode apagado\n• *trabajo*: ${trabajo}\n\nPara ver uno o cambiarlo: .colmena devmode <colmena> on|off`;
  const enPrincipal = () => [C.nivelDeDebug(UNA), C.chatPermitido(UNA), C.avisosPrendidos(UNA), C.registroPrendido(UNA)];
  const enTrabajo = () => [C.nivelDeDebug(OTRA), C.chatPermitido(OTRA), C.avisosPrendidos(OTRA), C.registroPrendido(OTRA)];
  assert.equal(await colmena("devmode"), comoEstan("devmode apagado"));
  assert.equal(await colmena("devmode on"), "🐝 ¿Cuál? Son principal y trabajo. Va así: .colmena devmode <colmena> on|off");
  assert.deepEqual([enPrincipal(), enTrabajo(), pedidos.length], [["off", false, true, true], ["off", false, true, true], 0], "consultar y preguntar cuál no cambian nada");
  assert.match(await colmena("devmode trabajo on"), /^⚠️ \nPara prender esta opción, confirmá en los próximos 5 minutos: \.colmena devmode trabajo on confirmar\.$/);
  assert.deepEqual([enPrincipal(), enTrabajo(), pedidos.length], [["off", false, true, true], ["off", false, true, true], 0], "el primer on solo advierte, en esa colmena");
  assert.match(await colmena("devmode trabajo on confirmar"), /^🛠️ Quien lleva la colmena «trabajo» está en devmode\.$/);
  assert.deepEqual(enPrincipal(), ["off", false, true, true], "la otra no se toca");
  assert.deepEqual(enTrabajo(), ["all", true, false, false]);
  assert.deepEqual(viajes(), [`POST ${OTRA}/v1/nodes/heartbeat token-b1`], "y se entera esa sola");
  assert.equal(await colmena("devmode"), comoEstan("🛠️ devmode"));
  assert.match(await colmena("devmode trabajo"), /^🛠️ Quien lleva la colmena «trabajo» está en devmode\.$/);
  assert.equal(await colmena("devmode trabajo cualquiera"), "🐝 No entendí «cualquiera». Va así: .colmena devmode trabajo on · .colmena devmode trabajo off");
  assert.deepEqual(enTrabajo(), ["all", true, false, false], "lo que no se entiende no cambia nada");
  pedidos.length = 0;
  assert.match(await colmena("devmode trabajo off"), /^🐝 Quien lleva la colmena «trabajo» no está en devmode\.$/);
  assert.deepEqual(enTrabajo(), ["off", false, true, true]);
  assert.deepEqual(enPrincipal(), ["off", false, true, true]);
  assert.deepEqual(viajes(), [`POST ${OTRA}/v1/nodes/heartbeat token-b1`]);
});

test("varias: lo que le dejo pedir a una colmena no se lo dejo a la otra", async () => {
  await enLasDos();
  assert.equal(await colmena("debug"), "🐝 Lo que le dejo pedirme a quien lleva cada colmena:\n• *principal*: nada\n• *trabajo*: nada\n\nPara ver una o cambiarla: .colmena debug <colmena> diagnosticos|todo|off");
  assert.equal(await colmena("debug todo"), "🐝 ¿Cuál? Son principal y trabajo. Va así: .colmena debug <colmena> diagnosticos|todo|off");
  assert.deepEqual([C.nivelDeDebug(UNA), C.nivelDeDebug(OTRA), pedidos.length], ["off", "off", 0], "a todas a la vez no se prende");
  assert.match(await colmena("debug trabajo todo"), /^🔧 Quien lleva la colmena «trabajo» me puede pedir diagnósticos \(.*\) y también reiniciarme .*\n\nTodavía no pidió nada\.\n\n\.colmena debug trabajo diagnosticos · \.colmena debug trabajo todo · \.colmena debug trabajo off$/s);
  assert.deepEqual([C.nivelDeDebug(UNA), C.nivelDeDebug(OTRA)], ["off", "all"]);
  assert.deepEqual(viajes(), [`POST ${OTRA}/v1/nodes/heartbeat token-b1`], "y se entera esa sola");
  assert.equal(await colmena("debug"), "🐝 Lo que le dejo pedirme a quien lleva cada colmena:\n• *principal*: nada\n• *trabajo*: 🔧 diagnósticos, reiniciarme y actualizarme\n\nPara ver una o cambiarla: .colmena debug <colmena> diagnosticos|todo|off");
  assert.match(await colmena("debug principal"), /^🐝 Quien lleva la colmena «principal» no me puede pedir nada/);
  assert.equal(await colmena("debug trabajo cualquiera"), "🐝 No entendí «cualquiera». Va así: .colmena debug trabajo diagnosticos · .colmena debug trabajo todo · .colmena debug trabajo off");
  // Connecting to one again turns its own off, and not the other's.
  C.fijarDebug("read", UNA);
  colmenas.trabajo.codigos.set("0TR0-C0D1-G0S2", "Tablet nueva");
  await colmena("conectar trabajo 0TR0-C0D1-G0S2");
  assert.deepEqual([C.nivelDeDebug(UNA), C.nivelDeDebug(OTRA)], ["read", "off"]);
  await colmena("salir trabajo");
  assert.equal(await colmena("debug trabajo todo"), "🐝 No estoy conectada a la colmena «trabajo».");
});

test("varias: leer los chats se le deja a una por su nombre, y la otra no los lee", async () => {
  await enLasDos();
  assert.equal(await colmena("chats"), "🐝 Quién puede leer los mensajes de mis grupos:\n• *principal*: no\n• *trabajo*: no\n\nPara ver una o cambiarla: .colmena chats <colmena> on|off");
  assert.equal(await colmena("chats on"), "🐝 ¿Cuál? Son principal y trabajo. Va así: .colmena chats <colmena> on|off");
  assert.deepEqual([C.chatPermitido(UNA), C.chatPermitido(OTRA), pedidos.length], [false, false, 0], "a todas a la vez no se prende");
  assert.match(await colmena("chats trabajo on"), /^💬 Quien lleva la colmena «trabajo» me puede pedir los últimos 10 mensajes .*\n\n\.colmena chats trabajo on · \.colmena chats trabajo off$/s);
  assert.deepEqual([C.chatPermitido(UNA), C.chatPermitido(OTRA)], [false, true]);
  assert.deepEqual(viajes(), [`POST ${OTRA}/v1/nodes/heartbeat token-b1`], "y se entera esa sola");
  assert.equal(colmenas.trabajo.nodos.values().next().value.estado.chat, true);
  assert.equal(await colmena("chats"), "🐝 Quién puede leer los mensajes de mis grupos:\n• *principal*: no\n• *trabajo*: 💬 sí\n\nPara ver una o cambiarla: .colmena chats <colmena> on|off");
  assert.match(await colmena(), /\nQuien lleva la colmena no me puede pedir nada \(\.colmena debug principal\)\.\n\n\*trabajo\*[^]*\nQuien lleva la colmena no me puede pedir diagnósticos ni acciones \(\.colmena debug trabajo\)\.\n💬 Me puede pedir los últimos mensajes de mis grupos \(\.colmena chats trabajo\)\.\n/);
  // The one that may not asks: what it brings isn't even looked at. The other's is checked, and its owner told.
  const chat = { id: "pedido-1", name: "chat", group: "120363000000000001@g.us" };
  assert.deepEqual(await llegan("principal", chat), []);
  assert.deepEqual(await llegan("trabajo", chat), [{ nombre: "chat", ok: false, reiniciar: false }]);
  assert.deepEqual([colmenas.principal.resultados.length, colmenas.trabajo.resultados.map((r) => r.text)], [0, ["No estoy conectada a WhatsApp: ahora no puedo ver si estoy en ese grupo."]]);
  assert.deepEqual(avisos, [{ texto: "🐝 La colmena «trabajo» (otra.example.net) me pidió los últimos mensajes de un grupo. No se pudo: No estoy conectada a WhatsApp: ahora no puedo ver si estoy en ese grupo.\nCada vez que lee un grupo te aviso. Se apaga con .colmena chats trabajo off", clave: "colmena-chat-pedido-1" }]);
  // Connecting to it again turns its own off.
  colmenas.trabajo.codigos.set("0TR0-C0D1-G0S2", "Tablet nueva");
  await colmena("conectar trabajo 0TR0-C0D1-G0S2");
  assert.equal(C.chatPermitido(OTRA), false);
});

test("varias: los avisos de una colmena se callan por su nombre, y los de la otra siguen", async () => {
  await enLasDos();
  C.fijarDebug("read", UNA);
  C.fijarDebug("read", OTRA);
  const comoEstan = (trabajo) => `🐝 De qué colmenas te aviso lo que me piden:\n• *principal*: sí\n• *trabajo*: ${trabajo}\n\nPara ver una o cambiarla: .colmena verbose <colmena> on|off`;
  assert.equal(await colmena("verbose"), comoEstan("sí"));
  assert.equal(await colmena("verbose off"), "🐝 ¿Cuál? Son principal y trabajo. Va así: .colmena verbose <colmena> on|off");
  assert.deepEqual([C.avisosPrendidos(UNA), C.avisosPrendidos(OTRA)], [true, true], "a todas a la vez no se apagan");
  assert.equal(await colmena("verbose trabajo off"), "🔕 No te aviso lo que me pide quien lleva la colmena «trabajo». Lo que le dejás pedir lo sigo haciendo, y lo anoto: lo ves con .colmena debug trabajo y .colmena chats trabajo.\n\n.colmena verbose trabajo on · .colmena verbose trabajo off");
  assert.deepEqual([C.avisosPrendidos(UNA), C.avisosPrendidos(OTRA)], [true, false]);
  assert.deepEqual(pedidos, [], "y a ninguna se le dice nada");
  assert.equal(await colmena("verbose"), comoEstan("🔕 no"));
  assert.match(await colmena(), /\n🔎 Quien lleva la colmena me puede pedir diagnósticos \(\.colmena debug principal\)\.\n\n\*trabajo\*[^]*\n🔎 Quien lleva la colmena me puede pedir diagnósticos \(\.colmena debug trabajo\)\.\n🔕 No te aviso lo que me pide \(\.colmena verbose trabajo\)\.\n/);
  // Both ask: each is done, and only the one with its notices on is told.
  await llegan("principal", "log");
  await llegan("trabajo", "log");
  assert.deepEqual([colmenas.principal.resultados.length, colmenas.trabajo.resultados.length], [1, 1]);
  assert.deepEqual(avisos.map((a) => a.clave), ["colmena-diagnostico-principal"]);
  assert.match(await colmena("verbose trabajo on"), /^🐝 Cuando quien lleva la colmena «trabajo» me pide algo, te aviso por privado: /);
  assert.deepEqual([C.avisosPrendidos(UNA), C.avisosPrendidos(OTRA)], [true, true]);
});

test("varias: un pedido se revisa contra lo que permite la colmena que lo pide, y se le contesta a ella sola", async () => {
  await enLasDos();
  C.fijarDebug("all", OTRA);
  // The one with nothing allowed asks: what it brings isn't even looked at.
  assert.deepEqual(await llegan("principal", "restart"), []);
  assert.deepEqual([colmenas.principal.resultados, salidas, avisos], [[], [], []]);
  // With diagnostics alone, its action is turned down, by its own level and not the other's.
  C.fijarDebug("read", UNA);
  assert.deepEqual(await llegan("principal", "restart"), [{ nombre: "restart", ok: false, reiniciar: false }]);
  assert.deepEqual(colmenas.principal.resultados.map((r) => [r.id, r.token, r.ok, r.text]), [["pedido-1", TOKEN.principal, false, "Su dueño no permite acciones (.colmena debug todo)."]]);
  assert.deepEqual(salidas, []);
  assert.equal(avisos[0].texto, "🐝 La colmena «principal» (colmena.example.org) pidió reiniciarme. No se pudo: Su dueño no permite acciones (.colmena debug todo).\nLo que le dejás pedir se cambia con .colmena debug principal");
  // The other, allowed everything, asks the same and gets it.
  pedidos.length = 0;
  assert.deepEqual(await llegan("trabajo", "restart"), [{ nombre: "restart", ok: true, reiniciar: true }]);
  assert.deepEqual(colmenas.trabajo.resultados.map((r) => [r.id, r.token, r.ok, r.text]), [["pedido-1", TOKEN.trabajo, true, "Me reinicio ahora."]]);
  assert.deepEqual(viajes(), [`POST ${OTRA}/v1/nodes/heartbeat token-b1`, `POST ${OTRA}/v1/nodes/requests/pedido-1/result token-b1`], "nada de esto va a la otra");
  assert.deepEqual(salidas, [1]);
  assert.equal(colmenas.principal.resultados.length, 1);
  // Each one's requests are noted under it: the same id from two hives is two requests.
  const [deUna, deOtra] = archivo().conexiones;
  assert.deepEqual(deUna.pedidos.map((p) => [p.id, p.nombre, p.ok]), [["pedido-1", "restart", false]]);
  assert.deepEqual(deOtra.pedidos.map((p) => [p.id, p.nombre, p.ok, p.resumen]), [["pedido-1", "restart", true, "Me reinicio ahora."]]);
  assert.match(await colmena("debug trabajo"), /Lo último que pidió:\n• .* · reiniciarme\n/);
  assert.match(await colmena("debug principal"), /Lo último que pidió:\n• .* · reiniciarme \(no se pudo\)\n/);
});

test("varias: de los diagnósticos de cada colmena se avisa por separado", async () => {
  await enLasDos();
  C.fijarDebug("read", UNA);
  C.fijarDebug("read", OTRA);
  await llegan("principal", "versions");
  await llegan("trabajo", "versions");
  assert.deepEqual(avisos.map((a) => a.clave), ["colmena-diagnostico-principal", "colmena-diagnostico-trabajo"]);
  assert.equal(avisos[1].texto, "🐝 La colmena «trabajo» (otra.example.net) me pidió las versiones. Se lo mandé.\nTodo lo que pidió se ve con .colmena debug trabajo (de los diagnósticos te aviso como mucho una vez por hora).");
});

test("varias: si dos colmenas piden reiniciar a la vez, se reinicia una vez y a la segunda se le dice que ya estaba", async () => {
  await enLasDos();
  C.fijarDebug("all", UNA);
  C.fijarDebug("all", OTRA);
  // The first one's way out is held, as the real one waits a moment for its answer to leave.
  let soltar;
  Q._dep.esperar = () => new Promise((resolve) => (soltar = resolve));
  const primera = Q.atenderPedidos([{ id: "r-1", name: "restart" }], null, UNA);
  for (let i = 0; i < 30 && !soltar; i++) await new Promise((r) => setImmediate(r));
  assert.ok(soltar, "la primera ya contestó y espera para salir");
  const segunda = await Q.atenderPedidos([{ id: "r-1", name: "restart" }, { id: "u-1", name: "update" }, { id: "v-1", name: "versions" }], null, OTRA);
  assert.deepEqual(segunda, [
    { nombre: "restart", ok: true, reiniciar: false },
    { nombre: "update", ok: false, reiniciar: false },
    { nombre: "versions", ok: false, reiniciar: false },
  ]);
  assert.deepEqual(colmenas.trabajo.resultados.map((r) => [r.id, r.ok, r.text]), [
    ["r-1", true, "Ya me estaba reiniciando, por otro pedido."],
    ["u-1", false, "No lo hice: me estoy reiniciando por otro pedido. Pedilo de nuevo."],
    ["v-1", false, "No lo hice: me estoy reiniciando por otro pedido. Pedilo de nuevo."],
  ]);
  assert.deepEqual(salidas, [], "todavía no salió");
  soltar();
  assert.deepEqual(await primera, [{ nombre: "restart", ok: true, reiniciar: true }]);
  assert.deepEqual(salidas, [1], "una sola salida");
  // Come again after the restart, with its answer lost: answered from its note, and not done.
  Q._olvidar();
  colmenas.trabajo.resultados.length = 0;
  assert.deepEqual(await Q.atenderPedidos([{ id: "r-1", name: "restart" }], null, OTRA), []);
  assert.deepEqual(colmenas.trabajo.resultados.map((r) => [r.ok, r.text]), [[true, "Ya lo había hecho (la primera respuesta no llegó): Ya me estaba reiniciando, por otro pedido."]]);
  assert.deepEqual(salidas, [1]);
});

test("varias: dos acciones de dos colmenas no corren a la vez", async () => {
  await enLasDos();
  C.fijarDebug("all", UNA);
  C.fijarDebug("all", OTRA);
  // Two updates that find nothing new: each asks git three things, and the second starts when the first is done.
  const orden = [];
  let soltar;
  const compuerta = new Promise((resolve) => (soltar = resolve));
  let llamadas = 0;
  Q._dep.ejecutar = async (bin, args) => {
    const esta = ++llamadas;
    orden.push(`${esta <= 4 ? "primera" : "segunda"}: ${args[0]}`);
    if (esta === 1) await compuerta;
    return { stdout: args[0] === "status" ? "\n" : "abc1234\n", stderr: "" };
  };
  const primera = Q.atenderPedidos([{ id: "u-1", name: "update" }], null, UNA);
  const segunda = Q.atenderPedidos([{ id: "u-2", name: "update" }], null, OTRA);
  for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r));
  assert.deepEqual(orden, ["primera: rev-parse"], "la segunda espera su turno");
  soltar();
  assert.deepEqual([(await primera)[0].ok, (await segunda)[0].ok], [true, true]);
  assert.deepEqual(orden, ["primera: rev-parse", "primera: status", "primera: fetch", "primera: rev-parse", "segunda: rev-parse", "segunda: status", "segunda: fetch", "segunda: rev-parse"]);
  assert.deepEqual(salidas, []);
});

// ---------- the doorbell of each ----------

test("varias: el timbre se abre hacia cada colmena que deja pedirle algo, con su token, y lo que suena en una le avisa a esa sola", async () => {
  await enLasDos();
  const T = await import("../lib/colmena-timbre.js");
  const ahoraReal = T._dep.ahora;
  T._dep.ahora = () => reloj.ahora;
  T._olvidar();
  // A ring's heartbeat is the bot's own doing: waited for a few seconds at most, so a regression fails instead of hanging.
  let tope;
  const aTiempo = (promesa) => Promise.race([promesa, new Promise((_, rechazar) => (tope = setTimeout(() => rechazar(new Error("el aviso no salió")), 3000)))]);
  try {
    assert.equal(C.fijarDebug("read", OTRA), true);
    await T.revisarTimbres();
    assert.deepEqual(viajes(), [`GET ${OTRA}/v1/nodes/events token-b1`], "a la que deja pedir, y solo a esa");
    assert.deepEqual([T.estadoDelTimbre(UNA), T.estadoDelTimbre(OTRA)?.abierto], [null, true]);
    const antes = colmenas.principal.pedidos.length;
    let llego;
    const salio = new Promise((resolver) => (llego = resolver));
    colmenas.trabajo.espera = (ruta) => ruta.endsWith("/heartbeat") && llego();
    colmenas.trabajo.timbres[0].decir('event: requests\ndata: {"waiting": 1}\n\n');
    await aTiempo(salio);
    assert.equal(colmenas.trabajo.pedidos.at(-1).token, TOKEN.trabajo);
    assert.equal(colmenas.principal.pedidos.length, antes, "a la otra no le avisa");
    // The other one too, with its own token: each its own doorbell.
    assert.equal(C.fijarDebug("all", UNA), true);
    await T.revisarTimbres();
    assert.deepEqual([colmenas.principal.timbres.length, colmenas.trabajo.timbres.length], [1, 1]);
    assert.equal(colmenas.principal.timbres[0].token, TOKEN.principal);
    // Off in one, closed in that one alone.
    C.fijarDebug("off", OTRA);
    await T.revisarTimbres();
    await T._fin(OTRA);
    assert.deepEqual([colmenas.principal.timbres[0].cerrado, colmenas.trabajo.timbres[0].cerrado], [false, true]);
  } finally {
    clearTimeout(tope);
    T._olvidar();
    T._dep.ahora = ahoraReal;
  }
});

// ---------- the apps of each ----------

const FALTA = () => appFalsa("falta", { nombre: "Cuánto falta", run: (comando, texto) => `de la principal: ${texto}` });
const FALTA_DE_OTRA = () => appFalsa("falta", { nombre: "Falta (trabajo)", run: (comando, texto) => `del trabajo: ${texto}` });

test("varias: .colmena apps muestra las de cada colmena, y las de una sola con su nombre", async () => {
  await enLasDos();
  colmenas.principal.apps = [FALTA()];
  assert.equal(
    await colmena("apps"),
    "🐝 Apps de la colmena «principal» (*colmena.example.org*):\n\n*Cuánto falta* (falta)\nLa app falta.\nComandos: .falta\n⏳ Sin aprobar: .colmena aprobar falta\n\n🐝 Todavía no hay apps en la colmena «trabajo» (*otra.example.net*).\n\nUna aprobada anda por privado, y en cada grupo cuando un admin la prende ahí con .apps <app> on",
  );
  assert.deepEqual(viajes(), [`GET ${UNA}/v1/apps token-a1`, `GET ${OTRA}/v1/apps token-b1`]);
  assert.equal(await colmena("apps trabajo"), "🐝 Todavía no hay apps en la colmena «trabajo» (*otra.example.net*).");
  // One that doesn't answer isn't in the way of the other.
  colmenas.trabajo.falla = Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error("x"), { code: "ECONNREFUSED" }) });
  const texto = await colmena("apps");
  assert.ok(texto.startsWith("🐝 Apps de la colmena «principal»"), texto);
  assert.ok(texto.includes("\n\n🐝 No pude hablar con la colmena «trabajo»: no hay nadie atendiendo en esa dirección. Probá de nuevo en un rato.\n\n"), texto);
});

test("varias: una app se aprueba de la colmena que la ofrece, y si la ofrecen dos hay que decir de cuál", async () => {
  await enLasDos();
  colmenas.principal.apps = [FALTA()];
  colmenas.trabajo.apps = [appFalsa("clima", { nombre: "Clima", comandos: ["clima"] })];
  // Offered by one alone: no name needed.
  assert.equal(await colmena("aprobar clima"), "🐝 Aprobada *Clima*, de la colmena «trabajo»: .clima. Por privado ya anda; en un grupo, cuando un admin la prenda ahí con .apps clima on");
  assert.deepEqual(F.appsColmena(OTRA).map((a) => a.app), ["clima"]);
  assert.equal(await colmena("aprobar nada"), "🐝 En las colmenas no hay ninguna app «nada». Las que hay: falta, clima.");
  assert.equal(await colmena("aprobar principal clima"), "🐝 En la colmena «principal» no hay ninguna app «clima». Las que hay: falta.");
  // Offered by both: said whose.
  colmenas.trabajo.apps.push(FALTA_DE_OTRA());
  assert.equal(await colmena("aprobar falta"), "🐝 «falta» está en más de una colmena: principal y trabajo. Decime de cuál: .colmena aprobar <colmena> falta");
  assert.deepEqual(A.appsAprobadas().map((a) => a.app), ["clima"]);
  assert.equal(await colmena("aprobar trabajo falta"), "🐝 Aprobada *Falta (trabajo)*, de la colmena «trabajo»: .falta. Por privado ya anda; en un grupo, cuando un admin la prenda ahí con .apps falta on");
});

test("varias: de dos apps que se escribirían igual queda la que se aprobó primero, y lo dice", async () => {
  await enLasDos();
  colmenas.principal.apps = [FALTA(), appFalsa("tiempo", { nombre: "Tiempo", comandos: ["clima"] })];
  colmenas.trabajo.apps = [FALTA_DE_OTRA(), appFalsa("clima", { nombre: "Clima", comandos: ["clima"] })];
  await colmena("aprobar trabajo falta");
  await colmena("aprobar clima");
  // The same id from the other hive.
  assert.equal(await colmena("aprobar principal falta"), "🐝 No la puedo aprobar: ya tenés aprobada *Falta (trabajo)* (falta) de la colmena «trabajo», y las dos se escribirían igual. Si querés esta, primero sacá la otra: .colmena revocar falta");
  // Another id, with a command the other hive's app has.
  assert.equal(await colmena("aprobar tiempo"), "🐝 No la puedo aprobar: .clima ya es de *Clima*, de la colmena «trabajo», que tenés aprobada. Si querés esta, primero sacá la otra: .colmena revocar clima");
  assert.deepEqual(F.appsColmena(UNA), []);
  assert.deepEqual(F.appsColmena(OTRA).map((a) => a.app), ["clima", "falta"]);
  // Taken back, the other's can be approved.
  assert.equal(await colmena("revocar falta"), "🐝 Listo: *Falta (trabajo)* ya no anda en esta Claudia.");
  assert.equal(await colmena("aprobar principal falta"), "🐝 Aprobada *Cuánto falta*, de la colmena «principal»: .falta. Por privado ya anda; en un grupo, cuando un admin la prenda ahí con .apps falta on");
  assert.deepEqual(A.appsAprobadas().map((a) => [a.app, a.servidor]), [["falta", UNA], ["clima", OTRA]]);
});

test("varias: un comando va a la colmena de su app, con el token de esa, y a la otra no le llega", async () => {
  await enLasDos();
  colmenas.principal.apps = [FALTA()];
  colmenas.trabajo.apps = [appFalsa("clima", { nombre: "Clima", comandos: ["clima"], run: () => "🌤️ 24 grados" })];
  await colmena("aprobar falta");
  await colmena("aprobar clima");
  pedidos.length = 0;
  const correr = async (comando, texto) => {
    const plugin = A.pluginDeLaColmena(comando);
    await plugin.run({ chat: "59899111222@s.whatsapp.net" }, { client: client(), textoCompleto: texto });
    return globalThis.enviados.map((e) => e.msg.text);
  };
  assert.deepEqual(await correr("clima", ""), ["🌤️ 24 grados"]);
  assert.deepEqual(await correr("falta", "navidad"), ["de la principal: navidad"]);
  assert.deepEqual(viajes(), [`POST ${OTRA}/v1/apps/clima/invoke token-b1`, `POST ${UNA}/v1/apps/falta/invoke token-a1`]);
  // Out of one hive, its apps stop and the other's go on.
  await colmena("salir trabajo");
  assert.equal(A.pluginDeLaColmena("clima"), null);
  assert.deepEqual(A.appsEn("59899111222@s.whatsapp.net").map((a) => a.app), ["falta"]);
  assert.deepEqual(await correr("falta", "reyes"), ["de la principal: reyes"]);
});
