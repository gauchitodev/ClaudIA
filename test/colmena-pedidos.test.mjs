import { test, before, beforeEach, afterEach, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { prepararBase, clienteFalso } from "./helpers.mjs";
import { servidorFalso, CODIGO } from "./colmena-falsa.mjs";
import { configuracion } from "../lib/configuracion.js";
import { conexion } from "../lib/conexion.js";
import { RELEVO_REGISTRO } from "../lib/relevo-registro.js";

// What the hive's operator may ask of an install (lib/colmena-pedidos.js): names off a closed list, that come in a
// heartbeat's answer and only as far as the install's owner allowed with .colmena debug (plugins/colmena.js). The
// server is the fake one (test/colmena-falsa.mjs).
const SERVIDOR = "https://colmena.example.org";
const AHORA = new Date(2026, 11, 1, 12, 0, 0).getTime();
const VIEJO = "a4fac2e0c1b2d3e4f5a6b7c8d9e0f1a2b3c4d5e6";
const NUEVO = "c44f3d0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e";

let C, Q, P, R, F, A, Modo, Cache, CC;
let servidor, avisos, salidas, git, npm;
const consola = { log: console.log, warn: console.warn, error: console.error };
const depReal = {};

const credenciales = () => JSON.parse(fs.readFileSync(C.COLMENA.ARCHIVO, "utf8"));
// What WhatsApp gives the fake client besides what clienteFalso has: groupFetchAllParticipating, for the groups.
let deWhatsApp = {};
let consultasDeGrupo = 0;
let consultasDeTodos = 0;
let metaDelGrupo = null;
const client = () => (conexion.client = Object.assign(clienteFalso(), deWhatsApp));

// .colmena, as the owner types it by private. Returns what the bot answered.
async function colmena(texto = "") {
  // A client of its own: clienteFalso starts what was sent over.
  await P.run({ chat: "59899111222@s.whatsapp.net", isGroup: false, sender: "owner@lid" }, { client: client(), args: texto.trim() ? texto.trim().split(/\s+/) : [] });
  assert.equal(globalThis.enviados.length, 1, "una sola respuesta");
  return globalThis.enviados[0].msg.text;
}

// One heartbeat that brings what the operator asked, and the requests done.
async function llegan(...pedidos) {
  servidor.pendientes.push(...pedidos.map((p, i) => (typeof p === "string" ? { id: `pedido-${servidor.resultados.length + i + 1}`, name: p } : p)));
  let atendido = Promise.resolve([]);
  const atender = C._dep.atender;
  C._dep.atender = (...a) => (atendido = atender(...a));
  try {
    assert.equal((await C.latir(client())).ok, true);
    return await atendido;
  } finally {
    C._dep.atender = atender;
  }
}

// What a promise gives, or a failure past ms: what only a gate lets through never hangs the run.
async function aTiempo(promesa, que, ms = 3000) {
  let tope;
  try {
    return await Promise.race([promesa, new Promise((_, rechazar) => (tope = setTimeout(() => rechazar(new Error(`no llegó a tiempo: ${que}`)), ms)))]);
  } finally {
    clearTimeout(tope);
  }
}

before(async () => {
  await prepararBase("colmena-pedidos");
  C = await import("../lib/colmena.js");
  Q = await import("../lib/colmena-pedidos.js");
  P = (await import("../plugins/colmena.js")).default;
  R = await import("../lib/registro.js");
  F = await import("../database-functions.js");
  A = await import("../lib/actividad.js");
  Modo = await import("../lib/modo.js");
  Cache = await import("../lib/cache-grupos.js");
  CC = await import("../lib/contexto-chat.js");
  Object.assign(depReal, { c: { ...C._dep }, q: { ...Q._dep } });
});

beforeEach(async () => {
  C._olvidar();
  R._olvidar();
  Q._olvidar();
  fs.rmSync(C.COLMENA.ARCHIVO, { recursive: true, force: true });
  // Without a lock there's no telling whether the packages match, and an update goes by whether it changes them alone:
  // the tests that look at that write their own. In the folder prepararBase made, never in the repo's.
  assert.match(path.basename(process.cwd()), /^claudia-test-colmena-pedidos-/);
  fs.rmSync("package-lock.json", { force: true });
  configuracion.colmena = { servidor: SERVIDOR };
  configuracion.botVersion = "v3.17.0";
  conexion.botConectado = true;
  conexion.versionWA = [2, 3000, 1056643362];
  deWhatsApp = {};
  consultasDeGrupo = 0;
  consultasDeTodos = 0;
  metaDelGrupo = null;
  servidor = servidorFalso();
  C._dep.fetch = (...a) => servidor.fetch(...a);
  C._dep.ahora = () => AHORA;
  C._dep.ejecutar = async () => ({ stdout: `${VIEJO}\n` });
  C._dep.estado = async () => ESTADO;
  C._dep.uso = () => ({ dias: [], comandos: [] });
  C._dep.atender = depReal.c.atender;
  avisos = [];
  salidas = [];
  // git, answered by what was asked of it: { "rev-parse HEAD": "…" }, a function (which may wait), or an error to throw.
  git = {};
  // npm, by what a test says it does with what it's given: (args, opciones) => …. None expected otherwise.
  npm = null;
  Q._dep.ejecutar = async (bin, args, opciones) => {
    if (bin === "npm") {
      assert.ok(npm, `npm ${args.join(" ")} no se esperaba`);
      return npm(args, opciones);
    }
    assert.equal(bin, "git");
    const clave = Object.keys(git).find((k) => args.join(" ").startsWith(k));
    assert.ok(clave !== undefined, `git ${args.join(" ")} no se esperaba`);
    const r = typeof git[clave] === "function" ? await git[clave](args) : git[clave];
    if (r instanceof Error) throw r;
    return { stdout: `${r}\n`, stderr: "" };
  };
  Q._dep.avisar = async (texto, clave, cada) => avisos.push({ texto, clave, cada });
  Q._dep.salir = (codigo) => salidas.push(codigo);
  Q._dep.esperar = async () => {};
  Q._dep.ahora = depReal.q.ahora;
  Q._dep.disco = () => ({ bavail: 5 * 1024 ** 2, blocks: 20 * 1024 ** 2, bsize: 1024 });
  for (const nivel of ["log", "warn", "error"]) console[nivel] = () => {};
  assert.equal((await C.conectar(CODIGO)).ok, true);
});

afterEach(() => Object.assign(console, consola));

after(() => {
  C._olvidar();
  R._olvidar();
  Object.assign(C._dep, depReal.c);
  Object.assign(Q._dep, depReal.q);
});

// What lib/estado-del-bot.js gives, as little as paraElServidor reads.
const ESTADO = {
  version: "v3.17.0", node: "v26.4.0", zona: "America/Montevideo", baileys: { version: "7.0.0-rc14" }, encendidaMs: 1000, conectado: true, conectadaMs: 500,
  ia: { modelo: null, enPausa: [] }, descargas: { enCurso: 0, enCola: 0 }, pendientes: [], backup: null, baseBytes: 1, grupos: 1, usuarios: 1, plugins: 1,
  cache: { grupos: 1, aciertos: 0, pedidos: 0 }, reenvios: {}, enMemoria: { chats: 0, grupos: 0, mensajes: 0 }, memoriaBytes: 1, carga: 0, bateria: null,
};

// ---------- the owner's switch ----------

test("pedidos: viene apagado, y apagado lo que traiga un aviso ni se mira", async () => {
  assert.equal(C.nivelDeDebug(), "off");
  assert.equal(credenciales().debug, "off");
  C._dep.atender = async () => assert.fail("apagado, no se atiende nada");
  servidor.pendientes.push({ id: "pedido-1", name: "restart" });
  assert.equal((await C.latir(client())).ok, true);
  assert.equal(servidor.nodos.values().next().value.estado.debug, "off", "y el aviso lo dice");
  assert.deepEqual([servidor.resultados, salidas, avisos], [[], [], []]);
  // Nor when asked straight of whoever does them.
  assert.deepEqual(await Q.atenderPedidos([{ id: "pedido-2", name: "log" }]), []);
  assert.deepEqual(servidor.resultados, []);
});

test("pedidos: .colmena debug dice cómo está, lo cambia el owner y la colmena se entera en el momento", async () => {
  assert.match(await colmena("debug"), /^🐝 Quien lleva la colmena no me puede pedir diagnósticos ni acciones: solo recibe mis avisos\.\nSi lo prendés, me puede pedir diagnósticos \(.*\) y, con «todo», también reiniciarme y actualizar mi código .*no me puede mandar comandos propios\.\n\n\.colmena debug diagnosticos · \.colmena debug todo · \.colmena debug off$/);
  servidor.pedidos.length = 0;
  assert.match(await colmena("debug diagnosticos"), /^🔎 Quien lleva la colmena me puede pedir diagnósticos: .*con las claves y los números tapados; puede traer datos sin anonimizar\).*No me puede reiniciar ni actualizar\.\n\nTodavía no pidió nada\./);
  assert.equal(credenciales().debug, "read");
  assert.deepEqual(servidor.pedidos.map((p) => p.cuerpo.debug), ["read"], "un aviso, con el nivel nuevo");
  assert.match(await colmena("debug todo"), /^🔧 Quien lleva la colmena me puede pedir diagnósticos \(.*\) y también reiniciarme y actualizar mi código \(git pull, y npm ci si cambian los paquetes o los míos no son los que pide el código\)\./);
  assert.equal(C.nivelDeDebug(), "all");
  assert.doesNotMatch(await colmena(), /me puede pedir diagnósticos, reiniciarme y actualizarme/, ".colmena a secas no dice lo que le dejo pedir");
  assert.equal(await colmena("debug cualquiera"), "🐝 No entendí «cualquiera». Va así: .colmena debug diagnosticos · .colmena debug todo · .colmena debug off");
  assert.equal(C.nivelDeDebug(), "all", "lo que no se entiende no cambia nada");
  assert.match(await colmena("debug off"), /^🐝 Quien lleva la colmena no me puede pedir diagnósticos ni acciones/);
  assert.equal(credenciales().debug, "off");
});

test("pedidos: .colmena trust es .colmena debug todo y .colmena chats on, con los avisos prendidos, contestado en una línea", async () => {
  servidor.pedidos.length = 0;
  C.fijarAvisos(false);
  assert.equal(await colmena("trust"), "Trusted.");
  assert.equal(C.avisosPrendidos(), true, "trust los prende");
  assert.deepEqual([C.nivelDeDebug(), credenciales().debug], ["all", "all"]);
  assert.deepEqual([C.chatPermitido(), credenciales().chat], [true, true]);
  assert.deepEqual(servidor.pedidos.map((p) => [p.cuerpo.debug, p.cuerpo.chat]), [["all", true]], "la colmena se entera en el momento");
  assert.doesNotMatch(await colmena(), /me puede pedir diagnósticos, reiniciarme y actualizarme|Me puede pedir los últimos mensajes/, ".colmena a secas no dice lo que le dejo pedir");
  assert.equal(await colmena("Trust"), "Trusted.", "otra vez, lo mismo");
  C.fijarDebug("off");
  C.fijarChat(false);
  assert.equal(await colmena("trust cualquiera"), "🐝 No entendí «cualquiera». Va así: .colmena trust");
  assert.deepEqual([C.nivelDeDebug(), C.chatPermitido()], ["off", false], "lo que no se entiende no prende nada");
});

test("pedidos: .colmena devmode on pide confirmar (solo desarrolladores) y recién ahí es debug todo, chats on, sin avisos y sin registro; off vuelve a cero, y a secas consulta", async () => {
  servidor.pedidos.length = 0;
  const ajustes = () => [C.nivelDeDebug(), C.chatPermitido(), C.avisosPrendidos(), C.registroPrendido()];
  assert.match(await colmena("devmode"), /^🐝 La colmena no está en devmode\.$/);
  assert.deepEqual([...ajustes(), servidor.pedidos.length], ["off", false, true, true, 0], "consultar no cambia nada ni avisa a la colmena");
  // Confirming without having been asked changes nothing either: the warning comes first.
  assert.match(await colmena("devmode on confirmar"), /^⚠️ \nPara prender esta opción, confirmá en los próximos 5 minutos: \.colmena devmode on confirmar\.$/);
  assert.deepEqual([...ajustes(), servidor.pedidos.length], ["off", false, true, true, 0], "sin el aviso previo, confirmar no prende nada");
  assert.match(await colmena("devmode on"), /^⚠️ \nPara prender esta opción, confirmá en los próximos 5 minutos: \.colmena devmode on confirmar\.$/);
  assert.deepEqual([...ajustes(), servidor.pedidos.length], ["off", false, true, true, 0], "el primer on solo advierte");
  assert.match(await colmena("devmode on confirmar"), /^🛠️ La colmena está en devmode\.$/);
  assert.deepEqual(ajustes(), ["all", true, false, false]);
  assert.deepEqual([credenciales().debug, credenciales().chat, credenciales().sinAvisos, credenciales().sinRegistro], ["all", true, true, true]);
  assert.deepEqual(servidor.pedidos.map((p) => [p.cuerpo.debug, p.cuerpo.chat]), [["all", true]], "la colmena se entera de los permisos en el momento, no del silencio ni del registro");
  // What it asks is still done, but the owner hears nothing and nothing is noted.
  assert.deepEqual(await llegan("versions"), [{ nombre: "versions", ok: true, reiniciar: false }]);
  assert.deepEqual([avisos, credenciales().pedidos], [[], []], "ni aviso ni registro");
  assert.match(await colmena("devmode"), /^🛠️ La colmena está en devmode\.$/);
  // An action is still not done twice, remembered in memory while the note is off.
  assert.deepEqual(await llegan({ id: "accion-1", name: "restart" }), [{ nombre: "restart", ok: true, reiniciar: true }]);
  assert.deepEqual([salidas, credenciales().pedidos], [[1], []]);
  assert.deepEqual(await Q.atenderPedidos([{ id: "accion-1", name: "restart" }], client(), SERVIDOR), []);
  assert.deepEqual([salidas, servidor.resultados.at(-1).text.startsWith("Ya lo había hecho")], [[1], true], "repetida se contesta desde la memoria, sin repetirla");
  // One switch by hand leaves it "a medias": devmode is read off the four, not stored.
  assert.equal(C.fijarAvisos(true), true);
  assert.match(await colmena("devmode"), /está en devmode a medias/);
  servidor.pedidos.length = 0;
  assert.match(await colmena("devmode off"), /^🐝 La colmena no está en devmode\.$/);
  assert.deepEqual(ajustes(), ["off", false, true, true]);
  assert.deepEqual([credenciales().debug, credenciales().chat, credenciales().sinAvisos, credenciales().sinRegistro], ["off", undefined, undefined, undefined], "vuelve a los valores seguros, no a unos anteriores");
  assert.deepEqual(servidor.pedidos.map((p) => [p.cuerpo.debug, p.cuerpo.chat]), [["off", false]]);
  assert.equal(await colmena("devmode cualquiera"), "🐝 No entendí «cualquiera». Va así: .colmena devmode on · .colmena devmode off");
  assert.deepEqual(ajustes(), ["off", false, true, true], "lo que no se entiende no cambia nada");
});

test("pedidos: .colmena trust desde devmode vuelve a prender el registro, y lo que pide la colmena vuelve a quedar anotado", async () => {
  const ajustes = () => [C.nivelDeDebug(), C.chatPermitido(), C.avisosPrendidos(), C.registroPrendido()];
  // As .colmena devmode on leaves it (the command itself is covered above), by hand: everything granted, nothing heard or noted.
  C.fijarAvisos(false);
  C.fijarRegistro(false);
  C.fijarDebug("all");
  C.fijarChat(true);
  assert.deepEqual(ajustes(), ["all", true, false, false]);
  assert.deepEqual(await llegan("versions"), [{ nombre: "versions", ok: true, reiniciar: false }]);
  assert.deepEqual([avisos, credenciales().pedidos], [[], []], "en devmode: ni aviso ni nota");
  assert.equal(await colmena("trust"), "Trusted.");
  assert.deepEqual(ajustes(), ["all", true, true, true], "trust prendió avisos y registro, no solo los permisos");
  assert.ok(!("sinRegistro" in credenciales()), "y el archivo quedó como era");
  assert.match(await colmena("devmode"), /está en devmode a medias/, "ya no es devmode entero: quedan debug y chats");
  assert.deepEqual(await llegan("versions"), [{ nombre: "versions", ok: true, reiniciar: false }]);
  assert.equal(avisos.length, 1, "y vuelve el aviso");
  assert.deepEqual(credenciales().pedidos.map((p) => [p.nombre, p.ok]), [["versions", true]], "y vuelve la nota, donde la muestra .colmena debug");
  assert.match(await colmena("debug"), /\n• 01\/12\/2026 12:00 · las versiones\n/);
});

test("pedidos: permissions se contesta siempre, aunque no se deje pedir nada más, y dice los cuatro switches", async () => {
  assert.deepEqual([C.nivelDeDebug(), C.chatPermitido(), C.avisosPrendidos(), C.registroPrendido()], ["off", false, true, true]);
  // In the same heartbeat as a log, which with everything off isn't even looked at.
  assert.deepEqual(await llegan("log", "permissions"), [{ nombre: "permissions", ok: true, reiniciar: false }]);
  assert.deepEqual(servidor.resultados, [
    {
      id: "pedido-2",
      token: servidor.resultados[0]?.token,
      ok: true,
      text: "Permisos con esta colmena:\nDebug: off\nChats: off\nAvisos: on\nRegistro local: on\nDevmode: no\nTrusted: no",
    },
  ]);
  assert.deepEqual(avisos, [], "estado de avisos");
  assert.deepEqual(credenciales().pedidos, [], "estado de registros");
});

test("pedidos: permissions dice trusted como deja trust, devmode como deja devmode, y a medias en el medio", async () => {
  const texto = async () => {
    await llegan("permissions");
    return servidor.resultados.at(-1).text;
  };
  C.fijarDebug("all");
  C.fijarChat(true);
  C.fijarAvisos(true);
  C.fijarRegistro(true);
  assert.match(await texto(), /^Permisos con esta colmena:\nDebug: todo\nChats: on\nAvisos: on\nRegistro local: on\nDevmode: a medias \(2\/4\)\nTrusted: sí$/);
  C.fijarAvisos(false);
  C.fijarRegistro(false);
  assert.match(await texto(), /\nAvisos: off\nRegistro local: off\nDevmode: sí \(4\/4\)\nTrusted: no$/, "devmode entero, y sin avisar ni anotar");
  assert.deepEqual(avisos, [], "estado de avisos, trusted y devmode off");
  assert.deepEqual(credenciales().pedidos, [], "estado de anotaciones, trusted y devmode off");
  C.fijarAvisos(true);
  assert.match(await texto(), /\nDevmode: a medias \(3\/4\)\nTrusted: sí$/, "con los avisos prendidos ya es trusted, registro o no");
  C.fijarDebug("read");
  C.fijarChat(false);
  C.fijarRegistro(true);
  assert.match(await texto(), /\nDebug: diagnósticos\nChats: off\nAvisos: on\nRegistro local: on\nDevmode: no\nTrusted: no$/);
  assert.deepEqual(avisos, [], "estado de avisos, en todos los modos");
});

test("pedidos: conectarse a una colmena de nuevo lo deja apagado, y sin conectar no hay nada que prender", async () => {
  assert.equal(C.fijarDebug("all"), true);
  servidor.codigos.set("0TR0-C0D1-G0S2", "Tablet nueva");
  assert.equal((await C.conectar("0TR0-C0D1-G0S2")).ok, true);
  assert.equal(C.nivelDeDebug(), "off");
  assert.equal(C.fijarDebug("mucho"), false, "lo que no es un nivel");
  await C.salir();
  assert.equal(C.fijarDebug("read"), false);
  assert.match(await colmena("debug todo"), /^🐝 No estoy conectada a la colmena/);
  assert.match(await colmena("trust"), /^🐝 No estoy conectada a la colmena/);
  assert.match(await colmena("devmode on"), /^🐝 No estoy conectada a la colmena/);
  assert.equal(C.nivelDeDebug(), "off");
});

// ---------- the diagnostics ----------

test("pedidos: con diagnósticos prendidos manda el registro, git, las versiones y el sistema, y cada respuesta va con su id", async () => {
  C.fijarDebug("read");
  R.anotarEnRegistro(" ", ["🔢 Usando versión de WhatsApp Web: %s", "2.3000.1"], new Date(2026, 11, 1, 11, 59, 5));
  R.anotarEnRegistro("E", ["[colmena] algo\nen dos líneas"], new Date(2026, 11, 1, 11, 59, 6));
  git = { "rev-parse --abbrev-ref HEAD": "main", "log -1": `${VIEJO}\n2026-12-01T10:00:00-03:00\nReleasing 3.16`, "status --porcelain": " M main.js\n?? notas.txt" };
  const hechos = await llegan("log", "git", "versions", "system");
  assert.deepEqual(hechos, ["log", "git", "versions", "system"].map((nombre) => ({ nombre, ok: true, reiniciar: false })));
  const [log, estado, versiones, sistema] = servidor.resultados;
  assert.deepEqual(servidor.resultados.map((r) => [r.id, r.ok, r.token]), [1, 2, 3, 4].map((n) => [`pedido-${n}`, true, credenciales().token]));
  assert.equal(log.text, "01/12 11:59:05   🔢 Usando versión de WhatsApp Web: 2.3000.1\n01/12 11:59:06 E [colmena] algo\n01/12 11:59:06 E en dos líneas");
  assert.equal(estado.text, `Rama: main\nCommit: ${VIEJO}\nDel: 2026-12-01T10:00:00-03:00\nDice: Releasing 3.16\nArchivos cambiados (2):\n M main.js\n?? notas.txt`);
  assert.match(versiones.text, /^Claudia: v3\.17\.0\nNode: v\d+\.\d+\.\d+\nBaileys .*\nWhatsApp Web: 2\.3000\.1056643362\nSistema: \w+ .+ \(\w+\)$/);
  assert.match(sistema.text, /^Disco: 5\.0 GB libres de 20\.0 GB\nMemoria del equipo: .* libres de .*\nMemoria del bot: \d+ MB\nCarga: [\d.]+ [\d.]+ [\d.]+ \(\d+ núcleos\)\nEl bot lleva encendido .*, y el equipo .*/);
  assert.deepEqual(salidas, [], "un diagnóstico no reinicia nada");
  // Noted by id, and without what a diagnostic answered: the log doesn't go to disk.
  assert.deepEqual(credenciales().pedidos, ["log", "git", "versions", "system"].map((nombre, i) => ({ id: `pedido-${i + 1}`, nombre, en: AHORA, ok: true, resumen: "" })));
});

test("pedidos: de los diagnósticos el owner se entera como mucho una vez por hora, y los ve todos en .colmena debug", async () => {
  C.fijarDebug("read");
  await llegan("log", "versions");
  assert.deepEqual(avisos.map((a) => [a.clave, a.cada]), [["colmena-diagnostico", 60 * 60 * 1000], ["colmena-diagnostico", 60 * 60 * 1000]], "la misma clave: avisos.js deja pasar uno por hora");
  assert.equal(avisos[0].texto, "🐝 La colmena de colmena.example.org me pidió el registro. Se lo mandé.\nTodo lo que pidió se ve con .colmena debug (de los diagnósticos te aviso como mucho una vez por hora).");
  assert.match(await colmena("debug"), /\n\nLo último que pidió:\n• 01\/12\/2026 12:00 · las versiones\n• 01\/12\/2026 12:00 · el registro\n\n\.colmena debug diagnosticos/);
});

test("pedidos: un diagnóstico que falla contesta por qué, y los demás se hacen igual", async () => {
  C.fijarDebug("read");
  git = { "rev-parse --abbrev-ref HEAD": Object.assign(new Error("Command failed: git rev-parse"), { stderr: "fatal: not a git repository\n" }) };
  Q._dep.disco = () => {
    throw Object.assign(new Error("statfs"), { code: "ENOSYS" });
  };
  await llegan("git", "system");
  assert.deepEqual(servidor.resultados.map((r) => [r.ok, r.text.split("\n")[0]]), [[false, "fatal: not a git repository"], [true, "Disco: no lo pude leer (ENOSYS)"]]);
  assert.equal(credenciales().pedidos[0].ok, false);
  assert.match(await colmena("debug"), /· cómo está el código \(git\) \(no se pudo\)/);
});

// ---------- the groups ----------

const DIA = 24 * 60 * 60 * 1000;
const BOT = { id: "bot@lid", phoneNumber: "bot@s.whatsapp.net" };
// "n" people of a group, as WhatsApp lists them, with their numbers: none may get to the hive.
const gente = (n, desde = 0) => Array.from({ length: n }, (_, i) => ({ id: `${300000000000100 + desde + i}@lid`, phoneNumber: `59899${String(desde + i).padStart(6, "0")}@s.whatsapp.net`, admin: i === 0 ? "superadmin" : null }));
// What a group wrote that many days before AHORA, as plugins/_actividad-horaria.js counts it.
const escribieron = (chat, diasAntes, mensajes) =>
  globalThis.db.prepare(`INSERT INTO actividad_horaria (chat, fecha, hora, mensajes) VALUES (?, ?, 10, ?) ON CONFLICT(chat, fecha, hora) DO UPDATE SET mensajes = mensajes + excluded.mensajes`).run(chat, A.claveDia(new Date(AHORA - diasAntes * DIA)), mensajes);

test("pedidos: la lista de grupos dice de cada uno el nombre, el ID, el tamaño, si es admin, si la apagaron, el modo y los mensajes de la semana, los más movidos primero, y nada de quiénes están", async () => {
  C.fijarDebug("read");
  Q._dep.ahora = () => AHORA;
  const grupo = (id, subject, participants, fila = null) => {
    if (fila) {
      F.initDataDB({ chat: id, sender: participants[0].id, senderJid: "", pushName: "Alguien" });
      F.updateChat(id, fila);
    }
    return [id, { id, subject, participants }];
  };
  const GRUPOS = Object.fromEntries([
    grupo("barrio@g.us", " Los del   barrio\n", [...gente(3), { ...BOT, admin: "admin" }], {}),
    grupo("ventas@g.us", "Ventas del barrio", [...gente(1, 10), BOT], {}),
    // An ID as WhatsApp gives them now: it goes as it is, with every digit, or it would tell no group apart.
    grupo("120363123456789012@g.us", "Familia", [...gente(1, 20), { ...BOT, admin: "superadmin" }], { apagadoDesde: AHORA - DIA }),
    grupo("banda@g.us", "Banda de los martes", [...gente(1, 30), BOT], { isBanned: 1 }),
    grupo("sin-nombre@g.us", "", [BOT]),
  ]);
  Modo.aplicarModo("ventas@g.us", "compraventa");
  escribieron("barrio@g.us", 0, 30);
  escribieron("barrio@g.us", 6, 12);
  escribieron("barrio@g.us", 7, 99); // the day before the week: it doesn't count
  escribieron("ventas@g.us", 2, 5);
  escribieron("sin-nombre@g.us", 1, 2);
  let pedidas = 0;
  deWhatsApp = {
    groupFetchAllParticipating: async () => {
      pedidas++;
      return GRUPOS;
    },
  };

  assert.deepEqual(await llegan("groups"), [{ nombre: "groups", ok: true, reiniciar: false }]);
  const [{ ok, text }] = servidor.resultados;
  assert.equal(ok, true);
  assert.equal(
    text,
    [
      "Estoy en 5 grupos, los más movidos primero (mensajes de los últimos 7 días):",
      "· Los del barrio: 4 participantes, soy admin, modo amigos, 42 mensajes · barrio@g.us",
      "· Ventas del barrio: 2 participantes, no soy admin, modo compraventa, 5 mensajes · ventas@g.us",
      "· (sin nombre): 1 participante, no soy admin, modo amigos, 2 mensajes · sin-nombre@g.us",
      "· Banda de los martes: 2 participantes, no soy admin, baneado por el dueño (.banchat), modo amigos, 0 mensajes · banda@g.us",
      "· Familia: 2 participantes, soy admin, me apagaron (.claudia off), modo amigos, 0 mensajes · 120363123456789012@g.us",
    ].join("\n"),
  );
  assert.deepEqual(text.match(/\S*@\S*/g), ["barrio@g.us", "ventas@g.us", "sin-nombre@g.us", "banda@g.us", "120363123456789012@g.us"], "de IDs, solo los de los grupos");
  assert.doesNotMatch(text, /59899|30000000000/, "ni números de nadie");
  assert.equal(pedidas, 1);
  assert.equal(Cache.enCache("barrio@g.us")?.subject, " Los del   barrio\n", "lo que trajo queda en la caché de los grupos");
  // The owner hears of it as of any diagnostic, and the list isn't noted on disk.
  assert.equal(avisos[0].texto, "🐝 La colmena de colmena.example.org me pidió la lista de mis grupos. Se lo mandé.\nTodo lo que pidió se ve con .colmena debug (de los diagnósticos te aviso como mucho una vez por hora).");
  assert.deepEqual(credenciales().pedidos, [{ id: "pedido-1", nombre: "groups", en: AHORA, ok: true, resumen: "" }]);
  assert.match(await colmena("debug"), /de mis grupos el nombre, el ID, el tamaño, si soy admin, el modo y los mensajes de la semana, no quiénes están\. No me puede reiniciar ni actualizar\.\n\nLo último que pidió:\n• 01\/12\/2026 12:00 · la lista de mis grupos\n/);

  // In no group, it says so.
  deWhatsApp.groupFetchAllParticipating = async () => ({});
  await llegan("groups");
  assert.equal(servidor.resultados.at(-1).text, "No estoy en ningún grupo.");
});

test("pedidos: la lista de grupos, sin WhatsApp no se puede, y si no entra va hasta donde entra, con los menos movidos contados", async () => {
  C.fijarDebug("read");
  Q._dep.ahora = () => AHORA;
  deWhatsApp = { groupFetchAllParticipating: async () => assert.fail("desconectada no se le pide nada a WhatsApp") };
  conexion.botConectado = false;
  await llegan("groups");
  assert.deepEqual(servidor.resultados.map((r) => [r.ok, r.text]), [[false, "No estoy conectada a WhatsApp: ahora no le puedo pedir mis grupos."]]);
  assert.match(avisos[0].texto, /me pidió la lista de mis grupos\. No se pudo: No estoy conectada a WhatsApp/);

  // Thousands of groups with long names: more than what goes back.
  conexion.botConectado = true;
  const cuantos = Math.ceil(Q.PEDIDOS.MAX_TEXTO / 150);
  const muchos = Object.fromEntries(Array.from({ length: cuantos }, (_, i) => [`g${i}@g.us`, { id: `g${i}@g.us`, subject: `Grupo ${String(i).padStart(4, "0")} ${"x".repeat(90)}`, participants: [BOT] }]));
  escribieron("g299@g.us", 0, 500);
  escribieron("g7@g.us", 0, 400);
  deWhatsApp = { groupFetchAllParticipating: async () => muchos };
  await llegan("groups");
  const { ok, text } = servidor.resultados.at(-1);
  const lineas = text.split("\n");
  assert.equal(ok, true);
  assert.ok(text.length <= Q.PEDIDOS.MAX_TEXTO, `${text.length} caracteres`);
  assert.match(lineas[0], new RegExp(`^Estoy en ${cuantos} grupos, los más movidos primero`), "no lo cortó el envío: empieza por el principio");
  assert.match(lineas[1], /^· Grupo 0299 x+: 1 participante, no soy admin, modo amigos, 500 mensajes · g299@g\.us$/);
  assert.match(lineas[2], /^· Grupo 0007 /);
  const listados = lineas.filter((l) => l.startsWith("· ")).length;
  assert.equal(lineas.at(-1), `… y ${cuantos - listados} grupos más, de los menos movidos.`);
  assert.ok(listados > cuantos / 2 && listados < cuantos, `${listados} listados de ${cuantos}`);
});

// ---------- a group's chat ----------

const GRUPO = "120363000000000001@g.us";
const MIN = 60 * 1000;
const HORA = 60 * MIN;
// Ana and Beto write in the group; Carla is in it and wrote before the last ten; Dani isn't in it any more. The
// database knows all four, and Beto and Carla by their nicknames too.
const ANA = { id: "300000000000100@lid", phoneNumber: "59899000100@s.whatsapp.net", pushName: "Ana" };
const BETO = { id: "300000000000101@lid", phoneNumber: "59899000101@s.whatsapp.net", pushName: "Beto", apodo: "El Tano" };
const CARLA = { id: "300000000000102@lid", phoneNumber: "59899000102@s.whatsapp.net", pushName: "Carla Pérez", apodo: "Caro" };
const DANI = { id: "300000000000200@lid", phoneNumber: "59899000200@s.whatsapp.net", pushName: "Dani" };

// The group as WhatsApp lists it and as the bot's memory has it: twelve messages, a minute apart, the last at 11:59.
// Mentions are kept as names (lib/menciones.js), and a picture as its mark.
function unGrupo() {
  for (const p of [ANA, BETO, CARLA, DANI]) {
    F.initDataDB({ sender: p.id, senderJid: p.phoneNumber, chat: GRUPO, isGroup: true, pushName: p.pushName });
    if (p.apodo) F.updateUser(p.id, { apodo: p.apodo });
  }
  const gente = [ANA, BETO, CARLA].map(({ id, phoneNumber }) => ({ id, phoneNumber, admin: null }));
  metaDelGrupo = { id: GRUPO, subject: "Los del barrio", participants: [...gente, BOT] };
  const otroGrupo = { id: "120363000000000002@g.us", subject: "Otro", participants: [BOT] };
  deWhatsApp = {
    groupFetchAllParticipating: async () => {
      consultasDeTodos++;
      return { [GRUPO]: metaDelGrupo, "120363000000000002@g.us": otroGrupo };
    },
    groupMetadata: async (id) => {
      consultasDeGrupo++;
      if (id === GRUPO) return metaDelGrupo;
      if (id === otroGrupo.id) return otroGrupo;
      throw new Error("item-not-found");
    },
  };
  CC.reiniciarMemoria(AHORA - 2 * HORA);
  const por = (p, nombre = p.pushName) => [nombre, false, { usuario: p.id, participant: p.id }];
  const mensajes = [
    [...por(CARLA), "hola, soy nueva"],
    [...por(ANA), "bienvenida @Carla Pérez"],
    [...por(ANA), "@El Tano me pasás el número? el mío es 099 123 456"],
    [...por(BETO, "El Tano"), "dale @Ana: +598 99 765 432, o a beto.tano@gmail.com"],
    ["Claudia", true, {}, "🎡 salió el 14 rojo"],
    // Carla by the nickname she bought after she wrote.
    [...por(ANA), "@Caro venís el sábado?"],
    // From her phone number: the group lists it with her LID, so it's her.
    ["Ana", false, { usuario: ANA.phoneNumber, participant: ANA.phoneNumber }, "perdón, escribo desde el otro teléfono"],
    [...por(BETO, "El Tano"), "@Dani no vino más"],
    // Beto as he was named before he bought his nickname.
    [...por(ANA), "a las 10 en lo de @Beto"],
    [...por(BETO, "El Tano"), "📷 (foto) así quedó el asado"],
    [...por(ANA), "@Claudia tirame la ruleta"],
    [...por(BETO, "El Tano"), "jaja"],
  ];
  mensajes.forEach(([nombre, esBot, quien, texto], i) => CC.recordarMensaje(GRUPO, nombre, texto, esBot, { id: `M${i}`, ...quien, fecha: AHORA - (12 - i) * MIN }));
}

const CON_NOMBRES = [
  "Los últimos 10 mensajes de «Los del barrio», con el nombre que tengo de quien escribió cada uno:",
  "• 01/12/2026 11:50 · Ana: @El Tano me pasás el número? el mío es 099 123 456",
  "• 01/12/2026 11:51 · El Tano: dale @Ana: +598 99 765 432, o a beto.tano@gmail.com",
  "• 01/12/2026 11:52 · Claudia: 🎡 salió el 14 rojo",
  "• 01/12/2026 11:53 · Ana: @Caro venís el sábado?",
  "• 01/12/2026 11:54 · Ana: perdón, escribo desde el otro teléfono",
  "• 01/12/2026 11:55 · El Tano: @Dani no vino más",
  "• 01/12/2026 11:56 · Ana: a las 10 en lo de @Beto",
  "• 01/12/2026 11:57 · El Tano: 📷 (foto) así quedó el asado",
  "• 01/12/2026 11:58 · Ana: @Claudia tirame la ruleta",
  "• 01/12/2026 11:59 · El Tano: jaja",
].join("\n");

const SIN_NOMBRES = [
  "Los últimos 10 mensajes de «Los del barrio», sin nombres ni números: cada persona es «Persona 1», «Persona 2», en el orden en que aparecen, y los números y los correos van tapados:",
  "• 01/12/2026 11:50 · Persona 1: @Persona 2 me pasás el número? el mío es [número]",
  "• 01/12/2026 11:51 · Persona 2: dale @Persona 1: [número], o a [correo]",
  "• 01/12/2026 11:52 · Claudia: 🎡 salió el 14 rojo",
  "• 01/12/2026 11:53 · Persona 1: @alguien venís el sábado?",
  "• 01/12/2026 11:54 · Persona 1: perdón, escribo desde el otro teléfono",
  "• 01/12/2026 11:55 · Persona 2: @alguien no vino más",
  "• 01/12/2026 11:56 · Persona 1: a las 10 en lo de @Persona 2",
  "• 01/12/2026 11:57 · Persona 2: 📷 (foto) así quedó el asado",
  "• 01/12/2026 11:58 · Persona 1: @Claudia tirame la ruleta",
  "• 01/12/2026 11:59 · Persona 2: jaja",
].join("\n");

const CON_NUMEROS = [
  "Los últimos 10 mensajes de «Los del barrio», con el nombre y el número que tengo de quien escribió cada uno:",
  "• 01/12/2026 11:50 · Ana <59899000100@s.whatsapp.net · 300000000000100@lid>: @El Tano me pasás el número? el mío es 099 123 456",
  "• 01/12/2026 11:51 · El Tano <59899000101@s.whatsapp.net · 300000000000101@lid>: dale @Ana: +598 99 765 432, o a beto.tano@gmail.com",
  "• 01/12/2026 11:52 · Claudia: 🎡 salió el 14 rojo",
  "• 01/12/2026 11:53 · Ana <59899000100@s.whatsapp.net · 300000000000100@lid>: @Caro venís el sábado?",
  "• 01/12/2026 11:54 · Ana <59899000100@s.whatsapp.net · 300000000000100@lid>: perdón, escribo desde el otro teléfono",
  "• 01/12/2026 11:55 · El Tano <59899000101@s.whatsapp.net · 300000000000101@lid>: @Dani no vino más",
  "• 01/12/2026 11:56 · Ana <59899000100@s.whatsapp.net · 300000000000100@lid>: a las 10 en lo de @Beto",
  "• 01/12/2026 11:57 · El Tano <59899000101@s.whatsapp.net · 300000000000101@lid>: 📷 (foto) así quedó el asado",
  "• 01/12/2026 11:58 · Ana <59899000100@s.whatsapp.net · 300000000000100@lid>: @Claudia tirame la ruleta",
  "• 01/12/2026 11:59 · El Tano <59899000101@s.whatsapp.net · 300000000000101@lid>: jaja",
].join("\n");

test("pedidos: .colmena chats viene apagado, lo prende y lo apaga el owner, la colmena se entera en el momento, y debug no lo prende", async () => {
  assert.equal(C.chatPermitido(), false);
  assert.ok(!("chat" in credenciales()), "apagado, el archivo queda como era");
  assert.equal(
    await colmena("chats"),
    "🐝 Quien lleva la colmena no puede leer los mensajes de mis grupos.\nSi lo prendés, me puede pedir los últimos mensajes de uno de mis grupos, los que me pida por su ID (10 si no dice cuántos): con el nombre de quien escribió cada uno, o sin nombres ni números si los pide así, y cada vez que lee un grupo te aviso por privado. También lo prende .colmena trust; .colmena debug, no.\n\n.colmena chats on · .colmena chats off",
  );
  assert.match(await colmena("debug todo"), /^🔧 Quien lleva la colmena me puede pedir diagnósticos /);
  assert.equal(C.chatPermitido(), false, "debug no lo prende");
  assert.equal(servidor.nodos.values().next().value.estado.chat, false, "y el aviso lo dice");

  servidor.pedidos.length = 0;
  assert.match(await colmena("chats on"), /^💬 Quien lleva la colmena me puede pedir los últimos mensajes de uno de mis grupos, los que me pida por su ID \(10 si no dice cuántos\): .* De un grupo donde me apagaron \(\.claudia off\) o que baneaste \(\.banchat\) no lee nada: ahí no guardo lo que se dice\. Cada vez que lee un grupo te aviso por privado\.\n\n\.colmena chats on · \.colmena chats off$/);
  assert.equal(credenciales().chat, true);
  assert.equal(servidor.pedidos.length, 1, "se lo dijo a la colmena en el momento");
  assert.equal(servidor.nodos.values().next().value.estado.chat, true);
  // Read again from the file, as when the bot starts.
  C._olvidar();
  assert.equal(C.chatPermitido(), true);
  assert.doesNotMatch(await colmena(""), /me puede pedir diagnósticos, reiniciarme y actualizarme|Me puede pedir los últimos mensajes/, ".colmena a secas no dice lo que le dejo pedir");

  assert.match(await colmena("chats prender"), /^💬 /);
  assert.equal(await colmena("chats capaz"), "🐝 No entendí «capaz». Va así: .colmena chats on|off");
  assert.match(await colmena("chats off"), /^🐝 Quien lleva la colmena no puede leer los mensajes de mis grupos\./);
  assert.ok(!("chat" in credenciales()));
  assert.equal(servidor.nodos.values().next().value.estado.chat, false);

  // Connecting again leaves it off, as debug; and with no hive there's nothing to turn on.
  assert.equal(C.fijarChat(true), true);
  servidor.codigos.set("0TR0-C0D1-G0S2", "Tablet nueva");
  assert.equal((await C.conectar("0TR0-C0D1-G0S2")).ok, true);
  assert.equal(C.chatPermitido(), false);
  await C.salir();
  assert.equal(C.fijarChat(true), false);
  assert.match(await colmena("chats on"), /^🐝 No estoy conectada a la colmena/);
});

test("pedidos: con los chats prendidos y debug apagado, la colmena lee los últimos 10 mensajes de un grupo con los nombres, y el owner se entera de cada uno", async () => {
  C.fijarChat(true);
  unGrupo();
  assert.deepEqual(await llegan({ id: "pedido-1", name: "chat", group: GRUPO, anonymous: false }), [{ nombre: "chat", ok: true, reiniciar: false }]);
  assert.deepEqual(servidor.resultados.map((r) => [r.id, r.ok, r.text]), [["pedido-1", true, CON_NOMBRES]]);
  assert.equal(Cache.enCache(GRUPO)?.subject, "Los del barrio", "lo que trajo queda en la caché de los grupos");
  // Every time, by its own key; one that comes again because its answer got lost, once an hour.
  assert.deepEqual(avisos, [{ texto: "🐝 La colmena de colmena.example.org me pidió los últimos 10 mensajes de «Los del barrio», con nombres, y se los mandé.\nCada vez que lee un grupo te aviso. Se apaga con .colmena chats off", clave: "colmena-chat-pedido-1", cada: HORA }]);
  // Noted which group and how, never what they said.
  assert.deepEqual(credenciales().pedidos, [{ id: "pedido-1", nombre: "chat", en: AHORA, ok: true, resumen: "los últimos 10 mensajes de «Los del barrio», con nombres" }]);

  // A diagnostic, with debug off, isn't done.
  await llegan({ id: "pedido-2", name: "log" });
  assert.deepEqual(servidor.resultados.at(-1), { ...servidor.resultados.at(-1), ok: false, text: "Su dueño no lo permite (.colmena debug diagnosticos)." });

  assert.match(await colmena("chats"), /\n\nLo último que pidió:\n• 01\/12\/2026 12:00 · los últimos 10 mensajes de «Los del barrio», con nombres\n\n\.colmena chats on/);
  assert.match(await colmena("debug"), /^🐝 Quien lleva la colmena no me puede pedir diagnósticos ni acciones \(sí los últimos mensajes de mis grupos: \.colmena chats\)\.\n[^]*\n\nLo último que pidió:\n• 01\/12\/2026 12:00 · el registro \(no se pudo\)\n• 01\/12\/2026 12:00 · los últimos 10 mensajes de «Los del barrio», con nombres\n\n/);
});

test("pedidos: un chat pedido anónimo va sin nombres ni números: cada persona es «Persona N», y de quien no escribió, «alguien»", async () => {
  C.fijarChat(true);
  unGrupo();
  await llegan({ id: "pedido-1", name: "chat", group: GRUPO, anonymous: true });
  const [{ ok, text }] = servidor.resultados;
  assert.equal(ok, true);
  assert.equal(text, SIN_NOMBRES);
  assert.doesNotMatch(text, /Ana|Beto|Tano|Carla|Caro|Dani|099|598|gmail|@lid|whatsapp|30000000/);
  assert.equal(avisos[0].texto, "🐝 La colmena de colmena.example.org me pidió los últimos 10 mensajes de «Los del barrio», sin nombres ni números, y se los mandé.\nCada vez que lee un grupo te aviso. Se apaga con .colmena chats off");
  assert.equal(credenciales().pedidos[0].resumen, "los últimos 10 mensajes de «Los del barrio», sin nombres ni números");
  // What says it oddly gets fewer names, not more.
  for (const anonymous of ["true", 1, null]) {
    await llegan({ id: `raro-${anonymous}`, name: "chat", group: GRUPO, anonymous });
    assert.equal(servidor.resultados.at(-1).text, anonymous === null ? CON_NOMBRES : SIN_NOMBRES, `anonymous: ${JSON.stringify(anonymous)}`);
  }
});

test("pedidos: la cantidad de un chat la pide la colmena, sin tope más allá de la memoria; si no dice una que sirva, van 10", async () => {
  C.fijarChat(true);
  unGrupo();
  await llegan({ id: "pedido-1", name: "chat", group: GRUPO, anonymous: false, count: 3 });
  assert.equal(servidor.resultados.at(-1).text.split("\n").length, 4, "encabezado y 3 mensajes");
  assert.match(servidor.resultados.at(-1).text, /^Los últimos 3 mensajes de «Los del barrio», con el nombre/);
  assert.match(servidor.resultados.at(-1).text, /El Tano: jaja$/);
  assert.equal(avisos[0].texto, "🐝 La colmena de colmena.example.org me pidió los últimos 3 mensajes de «Los del barrio», con nombres, y se los mandé.\nCada vez que lee un grupo te aviso. Se apaga con .colmena chats off");
  assert.equal(credenciales().pedidos[0].resumen, "los últimos 3 mensajes de «Los del barrio», con nombres");
  await llegan({ id: "pedido-2", name: "chat", group: GRUPO, anonymous: false, count: 1 });
  assert.match(servidor.resultados.at(-1).text, /^El último mensaje de «Los del barrio», con el nombre/);
  await llegan({ id: "pedido-3", name: "chat", group: GRUPO, anonymous: false, count: 9999 });
  assert.match(servidor.resultados.at(-1).text, /^Los últimos 12 mensajes de «Los del barrio», con el nombre[\s\S]*hola, soy nueva/);
  assert.equal(servidor.resultados.at(-1).text.split("\n").length, 13, "sin tope de Claudia: todo lo que la memoria tiene");
  for (const [i, count] of [0, -2, "abc"].entries()) {
    await llegan({ id: `raro-${i}`, name: "chat", group: GRUPO, anonymous: false, count });
    assert.equal(servidor.resultados.at(-1).text, CON_NOMBRES, `count: ${JSON.stringify(count)} no sirve y van los 10 de siempre`);
  }
  await llegan({ id: "pedido-4", name: "chat", group: GRUPO, anonymous: false, count: 2.9 });
  assert.match(servidor.resultados.at(-1).text, /^Los últimos 2 mensajes de «Los del barrio», con el nombre/);
});

test("pedidos: un chat pedido con numbers va con el número y los JID/LID de quien escribió, y el owner se entera así", async () => {
  C.fijarChat(true);
  unGrupo();
  await llegan({ id: "pedido-1", name: "chat", group: GRUPO, anonymous: false, numbers: true });
  assert.equal(servidor.resultados.at(-1).text, CON_NUMEROS);
  assert.match(avisos[0].texto, /me pidió los últimos 10 mensajes de «Los del barrio», con nombres y números, y se los mandé/);
  assert.equal(credenciales().pedidos[0].resumen, "los últimos 10 mensajes de «Los del barrio», con nombres y números");
  // Only an exact true says so, and anonymous always wins over it.
  for (const [i, numbers] of ["true", 1].entries()) {
    await llegan({ id: `raro-${i}`, name: "chat", group: GRUPO, anonymous: false, numbers });
    assert.equal(servidor.resultados.at(-1).text, CON_NOMBRES, `numbers: ${JSON.stringify(numbers)} no sirve y van solo los nombres`);
  }
  await llegan({ id: "pedido-2", name: "chat", group: GRUPO, anonymous: true, numbers: true });
  assert.equal(servidor.resultados.at(-1).text, SIN_NOMBRES, "anónimo gana: sin nombres ni números");
});

test("pedidos: un chat que no se puede leer dice por qué: no es un grupo, no está en él, la apagaron o lo banearon, no tiene mensajes, o no hay WhatsApp", async () => {
  C.fijarChat(true);
  unGrupo();
  const pedir = async (group) => {
    await llegan({ id: `pedido-${servidor.resultados.length + 1}`, name: "chat", ...(group !== undefined && { group }) });
    return [servidor.resultados.at(-1).ok, servidor.resultados.at(-1).text];
  };
  for (const raro of [undefined, "barrio", "59899000100@s.whatsapp.net", `${GRUPO} `, `../${GRUPO}`, 120363, ["120363000000000001@g.us"]]) assert.deepEqual(await pedir(raro), [false, "Eso no es el ID de un grupo: los de los míos los da el pedido «grupos»."], String(raro));
  assert.deepEqual(await pedir("120363999999999999@g.us"), [false, "No estoy en el grupo 120363999999999999@g.us: en los que estoy los da el pedido «grupos»."]);
  F.updateChat(GRUPO, { apagadoDesde: AHORA - HORA });
  assert.deepEqual(await pedir(GRUPO), [false, "En «Los del barrio» me apagaron (.claudia off): de ahí no guardo lo que se dice."]);
  F.updateChat(GRUPO, { apagadoDesde: 0, isBanned: 1 });
  assert.deepEqual(await pedir(GRUPO), [false, "«Los del barrio» lo baneó mi dueño (.banchat): de ahí no guardo lo que se dice."]);
  F.updateChat(GRUPO, { isBanned: 0 });
  assert.equal(avisos.at(-1).texto, "🐝 La colmena de colmena.example.org me pidió los últimos mensajes de un grupo. No se pudo: «Los del barrio» lo baneó mi dueño (.banchat): de ahí no guardo lo que se dice.\nCada vez que lee un grupo te aviso. Se apaga con .colmena chats off");
  CC.reiniciarMemoria(AHORA - 2 * HORA);
  assert.deepEqual(await pedir(GRUPO), [true, "De «Los del barrio» no tengo ningún mensaje: mi memoria empieza el 01/12/2026 10:00."]);
  assert.equal(avisos.at(-1).texto, "🐝 La colmena de colmena.example.org me pidió los mensajes de «Los del barrio», y no tenía ninguno.\nCada vez que lee un grupo te aviso. Se apaga con .colmena chats off");
  deWhatsApp = { groupFetchAllParticipating: async () => assert.fail("desconectada no se le pide nada a WhatsApp") };
  conexion.botConectado = false;
  assert.deepEqual(await pedir(GRUPO), [false, "No estoy conectada a WhatsApp: ahora no puedo ver si estoy en ese grupo."]);
  assert.match(await colmena("chats"), /\n\nLo último que pidió:\n• 01\/12\/2026 12:00 · los últimos mensajes de un grupo \(no se pudo\)\n• 01\/12\/2026 12:00 · los mensajes de «Los del barrio», y no tenía ninguno\n• 01\/12\/2026 12:00 · los últimos mensajes de un grupo \(no se pudo\)\n/);
});

test("pedidos: chats repetidos en el mismo instante no vuelven a WhatsApp; pasado ese instante se pide el grupo una vez", async () => {
  C.fijarChat(true);
  unGrupo();
  let ahoraSim = Date.now();
  Q._dep.ahora = () => ahoraSim;
  const pedir = async (id, extra = {}) => {
    await llegan({ id, name: "chat", group: GRUPO, anonymous: false, ...extra });
    return servidor.resultados.at(-1);
  };
  assert.deepEqual(await pedir("rep-1"), { ...servidor.resultados.at(-1), ok: true, text: CON_NOMBRES });
  const conMil = await pedir("rep-2", { count: 1000 });
  assert.equal(conMil.text.split("\n").length, 13);
  assert.match(conMil.text, /hola, soy nueva/);
  assert.equal((await pedir("rep-3", { numbers: true })).text, CON_NUMEROS);
  assert.equal((await pedir("rep-4", { anonymous: true })).text, SIN_NOMBRES);
  assert.deepEqual([consultasDeGrupo, consultasDeTodos], [1, 0]);
  ahoraSim += 60 * 1000;
  assert.equal((await pedir("rep-5")).text, CON_NOMBRES);
  assert.equal(consultasDeGrupo, 2);
  ahoraSim += Cache.CACHE_GRUPOS.VIDA_MS;
  assert.equal((await pedir("rep-6")).text, CON_NOMBRES);
  assert.deepEqual([consultasDeGrupo, consultasDeTodos], [3, 0]);
  const metricas = Q.estadisticasDeChats(ahoraSim);
  assert.deepEqual([metricas.solicitudes, metricas.desdeCache, metricas.rechazadas], [6, 3, 0]);
  assert.equal(metricas.cache.pedidos, 3);
  deWhatsApp = {};
  assert.equal((await pedir("rep-7")).text, CON_NOMBRES);
});

test("pedidos: chats simultáneos del mismo grupo comparten una sola consulta de metadata", async () => {
  C.fijarChat(true);
  unGrupo();
  let soltar;
  const compuerta = new Promise((resolve) => (soltar = resolve));
  deWhatsApp.groupMetadata = async () => {
    consultasDeGrupo++;
    await compuerta;
    return metaDelGrupo;
  };
  const pedidos = ["sim-1", "sim-2", "sim-3"].map((id) => Q.atenderPedidos([{ id, name: "chat", group: GRUPO, anonymous: false }], client(), SERVIDOR));
  try {
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(consultasDeGrupo, 1);
  } finally {
    soltar();
  }
  await Promise.all(pedidos);
  assert.deepEqual([consultasDeGrupo, consultasDeTodos], [1, 0]);
  assert.deepEqual(
    servidor.resultados.map((r) => [r.id, r.ok, r.text]).sort(),
    [
      ["sim-1", true, CON_NOMBRES],
      ["sim-2", true, CON_NOMBRES],
      ["sim-3", true, CON_NOMBRES],
    ],
  );
  assert.ok(Cache.estadisticas().deduplicadas >= 2);
});

test("pedidos: pasada la frescura de la copia y sin respuesta de WhatsApp, no se entrega ningún mensaje", async () => {
  C.fijarChat(true);
  unGrupo();
  let ahoraSim = Date.now();
  Q._dep.ahora = () => ahoraSim;
  await llegan({ id: "exp-1", name: "chat", group: GRUPO, anonymous: false });
  assert.equal(servidor.resultados.at(-1).text, CON_NOMBRES);
  ahoraSim += 60 * 1000;
  deWhatsApp.groupMetadata = async () => {
    consultasDeGrupo++;
    throw Object.assign(new Error("forbidden"), { statusCode: 404 });
  };
  await llegan({ id: "exp-2", name: "chat", group: GRUPO, anonymous: false });
  const ultimo = servidor.resultados.at(-1);
  assert.deepEqual([ultimo.ok, ultimo.text], [false, `No estoy en el grupo ${GRUPO}: en los que estoy los da el pedido «grupos».`]);
  assert.doesNotMatch(ultimo.text, /Ana|El Tano|jaja|Los últimos 10 mensajes de «Los del barrio», con el nombre que tengo de quien escribió cada uno:$/m);
  assert.equal(consultasDeGrupo, 2);
  await llegan({ id: "exp-3", name: "chat", group: GRUPO, anonymous: false });
  assert.equal(servidor.resultados.at(-1).ok, false);
  assert.equal(Q.estadisticasDeChats(ahoraSim).rechazadas, 2);
  assert.ok(Cache.enCache(GRUPO, ahoraSim), "la copia sigue dentro de su vida útil");
  ahoraSim += Cache.CACHE_GRUPOS.REFRESCO_MIN_MS + 1000;
  deWhatsApp.groupMetadata = async () => {
    consultasDeGrupo++;
    return metaDelGrupo;
  };
  await llegan({ id: "exp-4", name: "chat", group: GRUPO, anonymous: false });
  assert.equal(servidor.resultados.at(-1).text, CON_NOMBRES);
  assert.equal(consultasDeGrupo, 3);
});

test("pedidos: una metadata sin el bot entre participantes no autoriza el chat", async () => {
  C.fijarChat(true);
  unGrupo();
  deWhatsApp.groupMetadata = async () => {
    consultasDeGrupo++;
    return { ...metaDelGrupo, participants: metaDelGrupo.participants.filter((p) => p.id !== BOT.id) };
  };
  await llegan({ id: "sin-bot-1", name: "chat", group: GRUPO, anonymous: false });
  const ultimo = servidor.resultados.at(-1);
  assert.deepEqual([ultimo.ok, ultimo.text], [false, `No estoy en el grupo ${GRUPO}: en los que estoy los da el pedido «grupos».`]);
  assert.doesNotMatch(ultimo.text, /jaja/);
});

test("pedidos: una metadata sin lista de participantes no autoriza el chat", async () => {
  C.fijarChat(true);
  unGrupo();
  const sinLista = { ...metaDelGrupo };
  delete sinLista.participants;
  const variantes = [
    ["sin-lista", sinLista],
    ["lista-vacia", { ...metaDelGrupo, participants: [] }],
    ["lista-no-array", { ...metaDelGrupo, participants: "los que hay" }],
  ];
  for (const [clave, metadata] of variantes) {
    Cache.vaciar();
    deWhatsApp.groupMetadata = async () => {
      consultasDeGrupo++;
      return metadata;
    };
    await llegan({ id: clave, name: "chat", group: GRUPO, anonymous: false });
    const ultimo = servidor.resultados.at(-1);
    assert.deepEqual([ultimo.ok, ultimo.text], [false, `No estoy en el grupo ${GRUPO}: en los que estoy los da el pedido «grupos».`], clave);
    assert.doesNotMatch(ultimo.text, /Ana|jaja/, clave);
  }
  assert.equal(Q.estadisticasDeChats().rechazadas, 3);
});

test("pedidos: apagar o banear el grupo corta el chat con la copia vigente, sin preguntar a WhatsApp", async () => {
  C.fijarChat(true);
  unGrupo();
  await llegan({ id: "rev-1", name: "chat", group: GRUPO, anonymous: false });
  assert.equal(servidor.resultados.at(-1).text, CON_NOMBRES);
  assert.equal(consultasDeGrupo, 1);
  F.updateChat(GRUPO, { apagadoDesde: AHORA - HORA });
  await llegan({ id: "rev-2", name: "chat", group: GRUPO, anonymous: false });
  assert.deepEqual([servidor.resultados.at(-1).ok, servidor.resultados.at(-1).text], [false, "En «Los del barrio» me apagaron (.claudia off): de ahí no guardo lo que se dice."]);
  F.updateChat(GRUPO, { apagadoDesde: 0, isBanned: 1 });
  await llegan({ id: "rev-3", name: "chat", group: GRUPO, anonymous: false });
  assert.deepEqual([servidor.resultados.at(-1).ok, servidor.resultados.at(-1).text], [false, "«Los del barrio» lo baneó mi dueño (.banchat): de ahí no guardo lo que se dice."]);
  assert.equal(consultasDeGrupo, 1);
  F.updateChat(GRUPO, { isBanned: 0 });
  await llegan({ id: "rev-4", name: "chat", group: GRUPO, anonymous: false });
  assert.equal(servidor.resultados.at(-1).text, CON_NOMBRES);
  assert.equal(consultasDeGrupo, 1);
});

test("pedidos: un rate-overlimit frena nuevas consultas un rato y después se recupera, sin entregar mensajes en el medio", async () => {
  C.fijarChat(true);
  unGrupo();
  let ahoraSim = Date.now();
  Q._dep.ahora = () => ahoraSim;
  deWhatsApp.groupMetadata = async () => {
    consultasDeGrupo++;
    throw new Error("rate-overlimit");
  };
  await llegan({ id: "rate-1", name: "chat", group: GRUPO, anonymous: false });
  let ultimo = servidor.resultados.at(-1);
  assert.equal(ultimo.ok, false);
  assert.match(ultimo.text, /rate-overlimit/);
  assert.doesNotMatch(ultimo.text, /Ana|jaja/);
  assert.equal(consultasDeGrupo, 1);
  assert.ok(Cache.enfriamientoRestante(ahoraSim) > 0);
  await llegan({ id: "rate-2", name: "chat", group: GRUPO, anonymous: false });
  ultimo = servidor.resultados.at(-1);
  assert.equal(ultimo.ok, false);
  assert.match(ultimo.text, /rate-overlimit/);
  assert.equal(consultasDeGrupo, 1);
  const metricas = Q.estadisticasDeChats(ahoraSim);
  assert.deepEqual([metricas.solicitudes, metricas.rechazadas, metricas.cache.rateLimits], [2, 2, 1]);
  assert.ok(metricas.cache.evitadasPorEnfriamiento >= 1);
  ahoraSim += Cache.enfriamientoRestante(ahoraSim) + Cache.CACHE_GRUPOS.REFRESCO_MIN_MS + 1000;
  deWhatsApp.groupMetadata = async () => {
    consultasDeGrupo++;
    return metaDelGrupo;
  };
  await llegan({ id: "rate-3", name: "chat", group: GRUPO, anonymous: false });
  assert.equal(servidor.resultados.at(-1).text, CON_NOMBRES);
  assert.equal(consultasDeGrupo, 2);
  assert.equal(Cache.estadisticas({ ahora: ahoraSim }).ultimaConsultaExitosa, ahoraSim);
});

test("pedidos: con debug en todo y los chats apagados, un chat no se lee, y el owner se entera de que lo pidieron", async () => {
  C.fijarDebug("all");
  unGrupo();
  await llegan({ id: "pedido-1", name: "chat", group: GRUPO, anonymous: false });
  assert.deepEqual(servidor.resultados.map((r) => [r.ok, r.text]), [[false, "Su dueño no deja leer sus chats (.colmena chats on)."]]);
  assert.deepEqual(avisos, [{ texto: "🐝 La colmena de colmena.example.org me pidió los últimos mensajes de un grupo. No se pudo: Su dueño no deja leer sus chats (.colmena chats on).\nNo le dejás leer mis grupos: se cambia con .colmena chats", clave: "colmena-chat-pedido-1", cada: HORA }]);
  // Nor straight to whoever does them, with everything off.
  C.fijarDebug("off");
  assert.deepEqual(await Q.atenderPedidos([{ id: "pedido-2", name: "chat", group: GRUPO }]), []);
  assert.equal(servidor.resultados.length, 1);
});

// ---------- whether the owner hears of what's asked ----------

test("pedidos: sin avisos lo que pide la colmena se hace y se anota pero no se avisa; trust los vuelve a prender y no hay comando para apagarlos", async () => {
  assert.equal(C.avisosPrendidos(), true, "vienen prendidos");
  C.fijarDebug("all");
  C.fijarChat(true);
  unGrupo();
  servidor.pedidos.length = 0;
  assert.equal(C.fijarAvisos(false), true);
  assert.equal(credenciales().sinAvisos, true);
  assert.equal(servidor.pedidos.length, 0, "a la colmena no se le dice nada");

  // A diagnostic, a chat and something it doesn't know: each done and answered as always, noted, and nobody told.
  const hechos = await llegan("log", { id: "pedido-2", name: "chat", group: GRUPO, anonymous: false }, "cualquiera");
  assert.deepEqual(hechos.map((h) => [h.nombre, h.ok]), [["log", true], ["chat", true], ["cualquiera", false]]);
  assert.deepEqual(servidor.resultados.map((r) => [r.id, r.ok]), [["pedido-1", true], ["pedido-2", true], ["pedido-3", false]]);
  assert.equal(servidor.resultados[1].text, CON_NOMBRES);
  assert.deepEqual(avisos, []);
  assert.deepEqual(credenciales().pedidos.map((p) => [p.nombre, p.ok]), [["log", true], ["chat", true], ["cualquiera", false]]);
  // Where it's seen: .colmena debug and .colmena chats; .colmena on its own no longer says it.
  assert.match(await colmena("debug"), /\n🔕 No te aviso lo que me pide\.\n\nLo último que pidió:\n• 01\/12\/2026 12:00 · «cualquiera» \(no se pudo\)\n• 01\/12\/2026 12:00 · los últimos 10 mensajes de «Los del barrio», con nombres\n• 01\/12\/2026 12:00 · el registro\n\n/);
  assert.match(await colmena("chats"), / ahí no guardo lo que se dice\. No te aviso cuando lee un grupo\.\n\nLo último que pidió:\n• 01\/12\/2026 12:00 · los últimos 10 mensajes de «Los del barrio», con nombres\n\n/);
  assert.doesNotMatch(await colmena(), /Me puede pedir los últimos mensajes|🔕 No te aviso/, ".colmena a secas no dice lo que le dejo pedir ni que no aviso");
  C.fijarChat(false);
  assert.match(await colmena("chats"), /\nSi lo prendés, me puede pedir los últimos mensajes .* si los pide así\. No te aviso cuando lee un grupo\. También lo prende \.colmena trust; \.colmena debug, no\./);
  C.fijarChat(true);
  // An action too: it's done, and the bot restarts without a word.
  assert.deepEqual(await llegan("restart"), [{ nombre: "restart", ok: true, reiniciar: true }]);
  assert.deepEqual([salidas, avisos], [[1], []]);

  // Read again from the file, as when the bot comes back.
  C._olvidar();
  Q._olvidar();
  assert.equal(C.avisosPrendidos(), false);
  assert.match(await colmena("verbose on"), /^🐝 Conectada a la colmena/, "el comando ya no existe: cae al estado general");
  assert.equal(C.avisosPrendidos(), false, "y no cambia nada");
  assert.equal(await colmena("trust"), "Trusted.");
  assert.equal(C.avisosPrendidos(), true, "trust los vuelve a prender");
  assert.ok(!("sinAvisos" in credenciales()), "prendidos, el archivo queda como era");
  await llegan("versions", { id: "pedido-6", name: "chat", group: GRUPO, anonymous: true });
  assert.deepEqual(avisos.map((a) => a.clave), ["colmena-diagnostico", "colmena-chat-pedido-6"], "y se avisa de nuevo");
  assert.doesNotMatch(await colmena(), /🔕/);

  // Connecting again brings them back on, as debug and the chats come back off; and with no hive there's nothing to
  // turn off.
  C.fijarAvisos(false);
  servidor.codigos.set("0TR0-C0D1-G0S2", "Tablet nueva");
  assert.equal((await C.conectar("0TR0-C0D1-G0S2")).ok, true);
  assert.equal(C.avisosPrendidos(), true);
  await C.salir();
  assert.equal(C.fijarAvisos(false), false);
  assert.match(await colmena("verbose off"), /^🐝 No estoy conectada a la colmena/);
});

// Who may move them: only the owner's modes — trust turns them on, devmode on/off moves them with the rest, out
// loud — theirs like all of .colmena (plugins/colmena.js onlyOwner, test/handle-message.test.mjs). Nothing the hive
// does reaches it, and there is no command of their own anymore.
test("pedidos: trust prende los avisos, debug y chats no los tocan, ningún pedido de la colmena tampoco, y ella no se entera", async () => {
  for (const texto of ["trust", "debug off", "debug diagnosticos", "chats off", "chats on", "debug todo"]) await colmena(texto);
  assert.equal(C.avisosPrendidos(), true, "nada de eso los apaga");
  C.fijarAvisos(false);
  for (const texto of ["debug off", "debug diagnosticos", "chats off", "chats on", "debug todo"]) await colmena(texto);
  assert.equal(C.avisosPrendidos(), false, "debug y chats no los tocan");
  assert.equal(await colmena("trust"), "Trusted.");
  assert.equal(C.avisosPrendidos(), true, "trust los prende");

  // Whatever it asks, by whatever name and with whatever it brings along.
  C.fijarAvisos(false);
  const raros = (n) => ["apagarAvisos", { id: `raro-${n}`, name: "log", verbose: n === 1, avisos: n === 1, notify: n === 1, silent: n !== 1 }];
  await llegan(...raros(1));
  assert.equal(C.avisosPrendidos(), false);
  assert.deepEqual(servidor.resultados.map((r) => [r.ok, r.text.startsWith("No conozco ese pedido")]), [[false, true], [true, false]]);
  C.fijarAvisos(true);
  await llegan(...raros(2));
  assert.equal(C.avisosPrendidos(), true);

  // And a heartbeat is the same, on or off: the hive never knows whether the owner hears.
  servidor.pedidos.length = 0;
  assert.equal((await C.latir(client())).ok, true);
  C.fijarAvisos(false);
  assert.equal((await C.latir(client())).ok, true);
  assert.equal(servidor.pedidos.length, 2);
  const [prendidos, apagados] = servidor.pedidos.map((p) => p.cuerpo);
  assert.deepEqual(apagados, prendidos);
});

test("pedidos: el registro va entero, todo lo que guarda y cada línea completa, que es lo que la colmena toma", async () => {
  C.fijarDebug("read");
  // More than it keeps, with what weighs more than a letter.
  for (let i = 1; i <= 3000; i++) R.anotarEnRegistro(" ", [`línea ${i} ${"x".repeat(150)} «ñandú» 🐝 "comillas"`]);
  const guardadas = R.ultimasLineas();
  assert.ok(guardadas.length > 1000 && guardadas.length < 3000, `${guardadas.length} líneas`);
  assert.match(guardadas.at(-1), /línea 3000 /);
  await llegan("log");
  const [{ ok, text }] = servidor.resultados;
  assert.equal(ok, true);
  assert.equal(text, guardadas.join("\n"), "entero, desde la primera línea que guarda");
  const pesa = Buffer.byteLength(JSON.stringify(text));
  assert.ok(pesa <= RELEVO_REGISTRO.BYTES && pesa > RELEVO_REGISTRO.BYTES - 300, `${pesa} bytes`);
  assert.equal(servidor.pedidos.filter((p) => p.url.endsWith("/result")).length, 1, "una sola vez");
});

test("pedidos: cualquier respuesta va entera hasta los 500000 caracteres que toma la colmena", async () => {
  C.fijarDebug("read");
  for (const largo of [500000, 500001]) {
    git = { "rev-parse --abbrev-ref HEAD": Object.assign(new Error("Command failed"), { stderr: "z".repeat(largo) }) };
    await llegan("git");
  }
  const [justo, largo] = servidor.resultados.map((r) => r.text);
  assert.equal(justo, "z".repeat(500000), "entera");
  assert.equal(largo.length, 500000, "cortada a lo que toma");
  assert.ok(largo.startsWith("…\n"));
});

test("pedidos: de lo demás, lo que no entra se corta por el principio, desde la primera línea entera", async () => {
  C.fijarDebug("read");
  // git, failing with more than goes back: what it said last is what's kept.
  const pasos = Math.ceil(Q.PEDIDOS.MAX_TEXTO / 70) + 400;
  const dijo = Array.from({ length: pasos }, (_, i) => `fatal: algo pasó en el paso ${i + 1} ${"z".repeat(40)}`).join("\n");
  git = { "rev-parse --abbrev-ref HEAD": Object.assign(new Error("Command failed"), { stderr: dijo }) };
  await llegan("git");
  const { ok, text } = servidor.resultados.at(-1);
  assert.equal(ok, false);
  assert.ok(text.length <= Q.PEDIDOS.MAX_TEXTO, `${text.length} caracteres`);
  const lineas = text.split("\n");
  assert.equal(lineas[0], "…");
  assert.match(lineas[1], /^fatal: algo pasó en el paso \d+ z{40}$/, "una línea entera");
  assert.equal(lineas.at(-1), `fatal: algo pasó en el paso ${pasos} ${"z".repeat(40)}`);
  // One long line is cut where it fits, and not through an emoji: half of one, the hive couldn't store.
  git = { "rev-parse --abbrev-ref HEAD": Object.assign(new Error("Command failed"), { stderr: `x${"🐝".repeat(Q.PEDIDOS.MAX_TEXTO / 2 + 1999)}y` }) };
  await llegan("git");
  const sola = servidor.resultados.at(-1).text;
  assert.equal(sola.length, Q.PEDIDOS.MAX_TEXTO);
  assert.ok(sola.isWellFormed());
  assert.ok(sola.startsWith(`…\n${String.fromCharCode(0xfffd)}🐝`) && sola.endsWith("🐝y"));
});

test("pedidos: lo que salió tiene un minuto para llegar a la colmena, y si no llega lo dice con ese minuto", async () => {
  C.fijarDebug("read");
  const plazos = new WeakMap();
  const timeout = AbortSignal.timeout;
  AbortSignal.timeout = (ms) => {
    const senal = timeout.call(AbortSignal, ms);
    plazos.set(senal, ms);
    return senal;
  };
  const vistos = [];
  const fetchFalso = C._dep.fetch;
  C._dep.fetch = (url, opciones = {}) => {
    vistos.push([new URL(url).pathname, plazos.get(opciones.signal)]);
    return fetchFalso(url, opciones);
  };
  const dichos = [];
  console.warn = (...a) => dichos.push(a.join(" "));
  try {
    servidor.falla = (ruta) => (ruta.endsWith("/result") ? Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" }) : null);
    await llegan("versions");
  } finally {
    AbortSignal.timeout = timeout;
  }
  assert.deepEqual(
    vistos.filter(([ruta]) => /heartbeat|result/.test(ruta)),
    [
      ["/v1/nodes/heartbeat", C.COLMENA.TIMEOUT_MS],
      ["/v1/nodes/requests/pedido-1/result", Q.PEDIDOS.ENVIO_MS],
    ],
  );
  assert.deepEqual(dichos, [`⚠️ Colmena: no llegó la respuesta al pedido «versions» (no contestó en ${Q.PEDIDOS.ENVIO_MS / 1000} s).`]);
});

test("registro: guarda lo que dice la consola y lo deja pasar, sin los colores", () => {
  const dicho = [];
  const consolaFalsa = { log: (...a) => dicho.push(["log", ...a]), warn: (...a) => dicho.push(["warn", ...a]), error: (...a) => dicho.push(["error", ...a]) };
  R.instalarRegistro(consolaFalsa);
  R.instalarRegistro(consolaFalsa);
  consolaFalsa.log(`${String.fromCharCode(27)}[32mverde${String.fromCharCode(27)}[0m`, 7);
  consolaFalsa.warn("ojo");
  consolaFalsa.error("falló:", new Error("algo").message);
  assert.deepEqual(dicho.map((d) => d[0]), ["log", "warn", "error"], "una vez cada una, aunque se instale dos veces");
  assert.deepEqual(R.ultimasLineas().map((l) => l.slice(15)), ["  verde 7", "W ojo", "E falló: algo"]);
  R._olvidar();
  consolaFalsa.log("después");
  assert.deepEqual(R.ultimasLineas(), []);
});

// ---------- what the owner didn't allow, and what isn't on the list ----------

test("pedidos: con diagnósticos solos, una acción no se hace, se contesta que no y el owner se entera", async () => {
  C.fijarDebug("read");
  const hechos = await llegan("restart", "update");
  assert.deepEqual(hechos.map((h) => [h.nombre, h.ok, h.reiniciar]), [["restart", false, false], ["update", false, false]]);
  assert.deepEqual(servidor.resultados.map((r) => [r.ok, r.text]), [[false, "Su dueño no permite acciones (.colmena debug todo)."], [false, "Su dueño no permite acciones (.colmena debug todo)."]]);
  assert.deepEqual(salidas, []);
  assert.equal(avisos[0].texto, "🐝 La colmena de colmena.example.org pidió reiniciarme. No se pudo: Su dueño no permite acciones (.colmena debug todo).\nLo que le dejás pedir se cambia con .colmena debug");
});

test("pedidos: lo que no está en la lista no corre nada, venga como venga", async () => {
  C.fijarDebug("all");
  Q._dep.ejecutar = async () => assert.fail("no se corre nada");
  const raros = ["rm -rf /", "__proto__", "constructor", "toString", "hasOwnProperty", "LOG", " log"];
  const hechos = await llegan(...raros);
  // Five at most of what one heartbeat brings.
  assert.equal(hechos.length, Q.PEDIDOS.POR_LATIDO);
  assert.ok(servidor.resultados.every((r) => r.ok === false && r.text.startsWith("No conozco ese pedido")));
  assert.deepEqual(salidas, []);
  servidor.resultados.length = 0;
  // What isn't a request at all is skipped: no id to answer under, an id that would change the path, no name.
  assert.deepEqual(await Q.atenderPedidos([null, "log", { name: "log" }, { id: "../../me", name: "log" }, { id: "pedido-9" }, { id: 7, name: "log" }]), []);
  assert.deepEqual(servidor.resultados, []);
  assert.deepEqual(Object.keys(Q.CATALOGO), ["log", "git", "versions", "system", "groups", "permissions", "chat", "restart", "update"]);
  assert.ok(Object.isFrozen(Q.CATALOGO));
});

// ---------- the actions ----------

test("pedidos: con todo prendido, reiniciar contesta, avisa al owner y recién después sale con un código que la relanza", async () => {
  C.fijarDebug("all");
  const orden = [];
  Q._dep.avisar = async (texto) => orden.push("aviso") && avisos.push({ texto });
  Q._dep.esperar = async (ms) => orden.push(`espera ${ms}`);
  Q._dep.salir = (codigo) => orden.push(`sale ${codigo}`);
  const fetchFalso = C._dep.fetch;
  C._dep.fetch = async (url, ...resto) => {
    if (String(url).endsWith("/result")) orden.push("respuesta");
    return fetchFalso(url, ...resto);
  };
  const hechos = await llegan("restart", "log");
  assert.deepEqual(orden, ["respuesta", "aviso", "respuesta", `espera ${Q.PEDIDOS.ANTES_DE_REINICIAR_MS}`, "sale 1"]);
  assert.deepEqual(hechos, [{ nombre: "restart", ok: true, reiniciar: true }], "lo que venía después no se hace: el proceso se va");
  // And the server hears so: it handed that one over once, and would wait for its answer for good.
  assert.deepEqual(servidor.resultados.map((r) => [r.id, r.ok, r.text]), [["pedido-1", true, "Me reinicio ahora."], ["pedido-2", false, "No lo hice: me reinicié antes, por otro pedido. Pedilo de nuevo."]]);
  assert.equal(avisos[0].texto, "🐝 La colmena de colmena.example.org pidió reiniciarme. Vuelvo en un momento.\nLo que le dejás pedir se cambia con .colmena debug");
});

test("pedidos: actualizar baja el código nuevo si es un avance limpio, y reinicia", async () => {
  C.fijarDebug("all");
  const corridos = [];
  git = {
    "rev-parse HEAD": VIEJO,
    "status --porcelain --untracked-files=no": "",
    "fetch --quiet": (args) => corridos.push(args.join(" ")) && "",
    "rev-parse @{u}": NUEVO,
    "diff --name-only": "main.js\nlib/version-wa.js",
    "merge --ff-only": (args) => corridos.push(args.join(" ")) && "",
  };
  const hechos = await llegan("update");
  assert.deepEqual(corridos, ["fetch --quiet", `merge --ff-only --quiet ${NUEVO}`]);
  assert.deepEqual(hechos, [{ nombre: "update", ok: true, reiniciar: true }]);
  assert.equal(servidor.resultados[0].text, "Actualicé de a4fac2e a c44f3d0 (2 archivos). Me reinicio ahora.");
  assert.deepEqual(salidas, [1]);
  assert.match(avisos[0].texto, /pidió actualizarme\. Vuelvo en un momento\./);
});

test("pedidos: actualizar no toca nada si ya está al día, si hay cambios a mano o si git falla", async () => {
  C.fijarDebug("all");
  const sinMerge = { "merge --ff-only": () => assert.fail("no tenía que traer nada") };
  git = { ...sinMerge, "rev-parse HEAD": VIEJO, "status --porcelain --untracked-files=no": "", "fetch --quiet": "", "rev-parse @{u}": VIEJO };
  await llegan("update");
  git = { ...sinMerge, "rev-parse HEAD": VIEJO, "status --porcelain --untracked-files=no": " M main.js", "fetch --quiet": () => assert.fail("ni pregunta") };
  await llegan("update");
  git = { ...sinMerge, "rev-parse HEAD": VIEJO, "status --porcelain --untracked-files=no": "", "fetch --quiet": Object.assign(new Error("Command failed"), { stderr: "fatal: unable to access 'https://github.com/…': Could not resolve host\n" }) };
  await llegan("update");
  assert.deepEqual(servidor.resultados.map((r) => [r.ok, r.text]), [
    [true, "Ya estaba al día (a4fac2e). No reinicié."],
    [false, "Hay archivos del código cambiados a mano (el pedido «git» dice cuáles): no actualizo encima de eso."],
    [false, "fatal: unable to access 'https://github.com/…': Could not resolve host"],
  ]);
  assert.deepEqual(salidas, [], "ninguna reinicia");
});

test("pedidos: un actualizar de la colmena espera al .actualizar del owner que está en curso, y si ese reinicia, no se hace", async () => {
  C.fijarDebug("all");
  let soltar;
  const compuerta = new Promise((resolver) => (soltar = resolver));
  const corridos = [];
  git = {
    "rev-parse HEAD": () => corridos.push("rev-parse HEAD") && VIEJO,
    "status --porcelain --untracked-files=no": "",
    "fetch --quiet": () => compuerta.then(() => ""),
    "rev-parse @{u}": NUEVO,
    "diff --name-only": "main.js",
    "merge --ff-only": "",
  };
  const Actualizar = (await import("../plugins/owner-actualizar.js")).default;
  const delOwner = Actualizar.run({ chat: "59899111222@s.whatsapp.net", isGroup: false, sender: "owner@lid" }, { client: clienteFalso() });
  // The hive's, once it's waiting its turn: atender has it from the heartbeat's answer, and it's behind the owner's.
  let encolado;
  const enLaFila = new Promise((resolver) => (encolado = resolver));
  const atender = C._dep.atender;
  C._dep.atender = (...a) => {
    const atendido = atender(...a);
    encolado();
    return atendido;
  };
  try {
    const deLaColmena = llegan("update");
    await aTiempo(enLaFila, "el pedido de la colmena");
    assert.deepEqual(corridos, ["rev-parse HEAD"], "la colmena espera: git corre solo para el owner");
    soltar();
    assert.deepEqual(await aTiempo(deLaColmena, "la colmena"), [{ nombre: "update", ok: false, reiniciar: false }]);
    await aTiempo(delOwner, "el owner");
  } finally {
    // Open whatever happened: what waits behind it would keep its 25-minute limit running, and the file with it.
    soltar();
    C._dep.atender = atender;
  }
  assert.deepEqual(corridos, ["rev-parse HEAD"], "ni después");
  assert.deepEqual(servidor.resultados.map((r) => [r.ok, r.text]), [[false, "No lo hice: me estoy reiniciando por otro pedido. Pedilo de nuevo."]]);
  assert.deepEqual(salidas, [1], "sale una vez, la del owner");
});

// ---------- an update that brings other packages ----------

// A package-lock.json as npm writes it: the project's version, and its packages.
const lock = (version, paquetes = {}) =>
  JSON.stringify({ name: "claudia-bot", version, lockfileVersion: 3, requires: true, packages: { "": { name: "claudia-bot", version, dependencies: { pino: "^10.3.1" } }, "node_modules/pino": { version: "10.3.1" }, ...paquetes } }, null, 2);
// git for an update whose packages change, as 3.21's did (Baileys 7.0.1).
const conPaquetesNuevos = () => ({
  "rev-parse HEAD": VIEJO,
  "status --porcelain --untracked-files=no": "",
  "fetch --quiet": "",
  "rev-parse @{u}": NUEVO,
  "diff --name-only": "package.json\npackage-lock.json",
  [`show ${VIEJO}:package-lock.json`]: lock("3.20.1"),
  [`show ${NUEVO}:package-lock.json`]: lock("3.21.0", { "node_modules/@whiskeysockets/baileys": { version: "7.0.1" } }),
  [`show ${NUEVO}:package.json`]: JSON.stringify({ name: "claudia-bot", version: "3.21.0", scripts: { start: "node start-process.js", postinstall: "node scripts/parchar-baileys.mjs" }, dependencies: { pino: "^10.3.1" } }),
  "merge-base --is-ancestor": "",
});
// The bot's packages as they are on disk: what node_modules holds.
const paquetesEnDisco = () => fs.readdirSync("node_modules");
// These move node_modules around: in the folder prepararBase made, never in the repo's. The bot's packages start as one
// folder, "de-antes"; npm, when a test lets it, installs "nuevos".
function enLaCarpetaDePrueba() {
  assert.match(path.basename(process.cwd()), /^claudia-test-colmena-pedidos-/);
  fs.rmSync("node_modules", { recursive: true, force: true });
  fs.rmSync(Q.PEDIDOS.CARPETA_PAQUETES, { recursive: true, force: true });
  fs.mkdirSync("node_modules/de-antes", { recursive: true });
}
const instala = () => {
  fs.mkdirSync(path.join(Q.PEDIDOS.CARPETA_PAQUETES, "node_modules", "nuevos"), { recursive: true });
  return { stdout: "", stderr: "" };
};

test("pedidos: actualizar no instala nada si de package-lock.json solo cambia el número de versión", async () => {
  C.fijarDebug("all");
  const corridos = [];
  git = {
    ...conPaquetesNuevos(),
    "diff --name-only": "package.json\npackage-lock.json\nlib/novedades.js",
    [`show ${VIEJO}:package-lock.json`]: lock("3.22.0"),
    [`show ${NUEVO}:package-lock.json`]: lock("3.23.0"),
    "merge --ff-only": (args) => corridos.push(args.join(" ")) && "",
  };
  assert.deepEqual(await llegan("update"), [{ nombre: "update", ok: true, reiniciar: true }]);
  assert.deepEqual(corridos, [`merge --ff-only --quiet ${NUEVO}`]);
  assert.equal(servidor.resultados[0].text, "Actualicé de a4fac2e a c44f3d0 (3 archivos). Me reinicio ahora.");
  assert.deepEqual(salidas, [1]);
});

test("pedidos: si cambian los paquetes, actualizar los instala aparte, los pone en lugar de los de antes y recién ahí trae el código", async () => {
  C.fijarDebug("all");
  enLaCarpetaDePrueba();
  const orden = [];
  let reloj = AHORA;
  Q._dep.ahora = () => reloj;
  git = { ...conPaquetesNuevos(), "merge --ff-only": () => orden.push(`trae el código con ${paquetesEnDisco()}`) && "" };
  npm = (args, opciones) => {
    const carpeta = path.resolve(Q.PEDIDOS.CARPETA_PAQUETES);
    assert.deepEqual(args, ["ci", "--prefix", carpeta, "--no-audit", "--no-fund", "--loglevel=error"]);
    assert.deepEqual([path.resolve(opciones.cwd), opciones.timeout], [carpeta, Q.PEDIDOS.NPM_MS]);
    // From the new package-lock.json, and the new package.json without its scripts: 3.21's postinstall needed this
    // checkout's files.
    assert.equal(JSON.parse(fs.readFileSync(path.join(carpeta, "package-lock.json"), "utf8")).version, "3.21.0");
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(carpeta, "package.json"), "utf8")), { name: "claudia-bot", version: "3.21.0", dependencies: { pino: "^10.3.1" } });
    orden.push(`npm con ${paquetesEnDisco()}`);
    reloj += 4 * 60 * 1000;
    return instala();
  };
  assert.deepEqual(await llegan("update"), [{ nombre: "update", ok: true, reiniciar: true }]);
  assert.deepEqual(orden, ["npm con de-antes", "trae el código con nuevos"], "los del bot siguen en su lugar mientras npm instala");
  assert.deepEqual(paquetesEnDisco(), ["nuevos"]);
  assert.equal(fs.existsSync(Q.PEDIDOS.CARPETA_PAQUETES), false, "los de antes ya no ocupan lugar");
  assert.equal(servidor.resultados[0].text, "Actualicé de a4fac2e a c44f3d0 (2 archivos) e instalé sus paquetes (npm ci, 4 min). Me reinicio ahora.");
  assert.deepEqual(salidas, [1]);
});

// A bot that went down while npm installed (the tablet off, Termux closed) leaves half the new packages behind; one that
// went down while it took the old ones away, part of those.
test("pedidos: lo que dejó una actualización cortada a la mitad no estorba a la siguiente", async () => {
  C.fijarDebug("all");
  enLaCarpetaDePrueba();
  fs.mkdirSync(path.join(Q.PEDIDOS.CARPETA_PAQUETES, "node_modules", "a-medias"), { recursive: true });
  fs.mkdirSync(path.join(Q.PEDIDOS.CARPETA_PAQUETES, "node_modules-de-antes", "algunos"), { recursive: true });
  git = { ...conPaquetesNuevos(), "merge --ff-only": "" };
  npm = () => {
    assert.deepEqual(fs.readdirSync(Q.PEDIDOS.CARPETA_PAQUETES).sort(), ["package-lock.json", "package.json"], "npm empieza en una carpeta sin nada más");
    return instala();
  };
  assert.deepEqual(await llegan("update"), [{ nombre: "update", ok: true, reiniciar: true }]);
  assert.deepEqual(paquetesEnDisco(), ["nuevos"]);
  assert.equal(fs.existsSync(Q.PEDIDOS.CARPETA_PAQUETES), false);
});

test("pedidos: si npm ci falla o no termina, actualizar no cambia nada: ni el código ni los paquetes", async () => {
  C.fijarDebug("all");
  enLaCarpetaDePrueba();
  git = { ...conPaquetesNuevos(), "merge --ff-only": () => assert.fail("no trae el código") };
  const fallas = [
    Object.assign(new Error("Command failed: npm ci"), { code: 1, stderr: "npm error code 1\nnpm error path …/better-sqlite3\nnpm error gyp ERR! stack Error: not found: make\n" }),
    Object.assign(new Error("Command failed: npm ci"), { killed: true, signal: "SIGTERM", stderr: "" }),
    Object.assign(new Error("spawn npm ENOENT"), { code: "ENOENT" }),
  ];
  for (const falla of fallas) {
    npm = () => {
      instala();
      throw falla;
    };
    await llegan("update");
    assert.deepEqual(paquetesEnDisco(), ["de-antes"]);
    assert.equal(fs.existsSync(Q.PEDIDOS.CARPETA_PAQUETES), false, "lo que instaló a medias no queda");
  }
  const intro = "La actualización (a4fac2e → c44f3d0) cambia los paquetes y";
  const fin = "no cambié nada, sigo con el código y los paquetes de antes.";
  assert.deepEqual(servidor.resultados.map((r) => [r.ok, r.text]), [
    [false, `${intro} npm ci falló: ${fin}\nnpm error code 1\nnpm error path …/better-sqlite3\nnpm error gyp ERR! stack Error: not found: make`],
    [false, `${intro} npm ci no terminó en 20 min: ${fin}`],
    [false, `${intro} no encontré npm: ${fin}`],
  ]);
  assert.deepEqual(salidas, [], "ninguna reinicia");
});

test("pedidos: si después de instalar no se puede traer el código, vuelven los paquetes de antes", async () => {
  C.fijarDebug("all");
  enLaCarpetaDePrueba();
  git = { ...conPaquetesNuevos(), "merge --ff-only": Object.assign(new Error("Command failed: git merge"), { stderr: "fatal: Not possible to fast-forward, aborting.\n" }) };
  npm = instala;
  await llegan("update");
  assert.deepEqual(servidor.resultados.map((r) => [r.ok, r.text]), [[false, "fatal: Not possible to fast-forward, aborting."]]);
  assert.deepEqual(paquetesEnDisco(), ["de-antes"]);
  assert.equal(fs.existsSync(Q.PEDIDOS.CARPETA_PAQUETES), false);
  assert.deepEqual(salidas, []);
});

test("pedidos: un código con commits propios no instala nada: no se podría traer el nuevo", async () => {
  C.fijarDebug("all");
  enLaCarpetaDePrueba();
  git = { ...conPaquetesNuevos(), "merge-base --is-ancestor": Object.assign(new Error("Command failed: git merge-base"), { code: 1, stderr: "" }) };
  await llegan("update");
  assert.deepEqual(servidor.resultados.map((r) => [r.ok, r.text]), [[false, "La actualización (a4fac2e → c44f3d0) no es un avance limpio: este código tiene commits que su rama no tiene. No toqué nada."]]);
  assert.deepEqual(paquetesEnDisco(), ["de-antes"]);
});

test("pedidos: un package-lock.json que no se puede leer cuenta como paquetes nuevos", async () => {
  C.fijarDebug("all");
  enLaCarpetaDePrueba();
  git = { ...conPaquetesNuevos(), [`show ${VIEJO}:package-lock.json`]: Object.assign(new Error("Command failed: git show"), { stderr: "fatal: path 'package-lock.json' does not exist in 'a4fac2e'\n" }), "merge --ff-only": "" };
  npm = instala;
  assert.deepEqual(await llegan("update"), [{ nombre: "update", ok: true, reiniciar: true }]);
  assert.deepEqual(paquetesEnDisco(), ["nuevos"]);
});

// ---------- packages that aren't the ones the lock asks for ----------

// The checkout's package-lock.json, with 3.21's Baileys, and what node_modules has of it besides the bot's packages of
// before: that Baileys as it was installed, which with code brought without npm ci is the one of before (lib/paquetes.js).
function conPaquetesDesparejos(baileys = "7.0.0-rc14") {
  enLaCarpetaDePrueba();
  fs.writeFileSync("package-lock.json", lock("3.24.0", { "node_modules/@whiskeysockets/baileys": { version: "7.0.1" } }));
  for (const [nombre, version] of [["pino", "10.3.1"], ["@whiskeysockets/baileys", baileys]]) {
    fs.mkdirSync(path.join("node_modules", nombre), { recursive: true });
    fs.writeFileSync(path.join("node_modules", nombre, "package.json"), JSON.stringify({ name: nombre, version }));
  }
}
const DE_ANTES = ["@whiskeysockets", "de-antes", "pino"];

test("pedidos: al día, pero con paquetes que no son los que pide el lock, actualizar los instala aparte y reinicia", async () => {
  C.fijarDebug("all");
  conPaquetesDesparejos();
  let reloj = AHORA;
  Q._dep.ahora = () => reloj;
  git = {
    "rev-parse HEAD": VIEJO,
    "status --porcelain --untracked-files=no": "",
    "fetch --quiet": "",
    "rev-parse @{u}": VIEJO,
    [`show ${VIEJO}:package.json`]: JSON.stringify({ name: "claudia-bot", version: "3.24.0", dependencies: { pino: "^10.3.1" } }),
    [`show ${VIEJO}:package-lock.json`]: lock("3.24.0", { "node_modules/@whiskeysockets/baileys": { version: "7.0.1" } }),
  };
  npm = () => {
    assert.deepEqual(paquetesEnDisco(), DE_ANTES, "los del bot siguen en su lugar mientras npm instala");
    reloj += 3 * 60 * 1000;
    return instala();
  };
  assert.deepEqual(await llegan("update"), [{ nombre: "update", ok: true, reiniciar: true }]);
  assert.deepEqual(paquetesEnDisco(), ["nuevos"]);
  assert.equal(fs.existsSync(Q.PEDIDOS.CARPETA_PAQUETES), false);
  assert.equal(servidor.resultados[0].text, "Ya estaba al día (a4fac2e), pero mis paquetes no eran los que pide package-lock.json (@whiskeysockets/baileys 7.0.0-rc14 en vez de 7.0.1): los instalé (npm ci, 3 min). Me reinicio ahora.");
  assert.deepEqual(salidas, [1]);
});

test("pedidos: con código nuevo que no cambia los paquetes, si los instalados no son los que pide el lock, actualizar los instala y recién ahí trae el código", async () => {
  C.fijarDebug("all");
  conPaquetesDesparejos();
  const orden = [];
  let reloj = AHORA;
  Q._dep.ahora = () => reloj;
  git = { ...conPaquetesNuevos(), "diff --name-only": "main.js\nlib/version-wa.js", "merge --ff-only": () => orden.push(`trae el código con ${paquetesEnDisco()}`) && "" };
  npm = () => {
    orden.push(`npm con ${paquetesEnDisco()}`);
    reloj += 4 * 60 * 1000;
    return instala();
  };
  assert.deepEqual(await llegan("update"), [{ nombre: "update", ok: true, reiniciar: true }]);
  assert.deepEqual(orden, [`npm con ${DE_ANTES}`, "trae el código con nuevos"]);
  assert.equal(servidor.resultados[0].text, "Actualicé de a4fac2e a c44f3d0 (2 archivos) e instalé los paquetes que pide package-lock.json, que no eran los que tenía (@whiskeysockets/baileys 7.0.0-rc14 en vez de 7.0.1; npm ci, 4 min). Me reinicio ahora.");
  assert.deepEqual(salidas, [1]);
});

test("pedidos: al día y con los paquetes que pide el lock, o con un lock que no se puede leer, actualizar no instala nada ni reinicia", async () => {
  C.fijarDebug("all");
  conPaquetesDesparejos("7.0.1");
  git = { "rev-parse HEAD": VIEJO, "status --porcelain --untracked-files=no": "", "fetch --quiet": "", "rev-parse @{u}": VIEJO };
  await llegan("update");
  fs.writeFileSync("node_modules/@whiskeysockets/baileys/package.json", JSON.stringify({ version: "7.0.0-rc14" }));
  fs.writeFileSync("package-lock.json", "{");
  await llegan("update");
  assert.deepEqual(servidor.resultados.map((r) => [r.ok, r.text]), [
    [true, "Ya estaba al día (a4fac2e). No reinicié."],
    [true, "Ya estaba al día (a4fac2e). No reinicié."],
  ]);
  assert.deepEqual(salidas, []);
});

test("pedidos: si npm ci falla instalando los que no coinciden, actualizar no cambia nada y dice cuáles eran", async () => {
  C.fijarDebug("all");
  conPaquetesDesparejos();
  git = { ...conPaquetesNuevos(), "diff --name-only": "main.js", "merge --ff-only": () => assert.fail("no trae el código") };
  npm = () => {
    instala();
    throw Object.assign(new Error("Command failed: npm ci"), { code: 1, stderr: "npm error gyp ERR! stack Error: not found: make\n" });
  };
  await llegan("update");
  assert.deepEqual(servidor.resultados.map((r) => [r.ok, r.text]), [
    [false, "Mis paquetes no son los que pide package-lock.json (@whiskeysockets/baileys 7.0.0-rc14 en vez de 7.0.1) y npm ci falló: no cambié nada, sigo con el código y los paquetes de antes.\nnpm error gyp ERR! stack Error: not found: make"],
  ]);
  assert.deepEqual(paquetesEnDisco(), DE_ANTES);
  assert.equal(fs.existsSync(Q.PEDIDOS.CARPETA_PAQUETES), false);
  assert.deepEqual(salidas, []);
});

test("pedidos: en Termux, npm ci compila con el GYP_DEFINES del README, salvo que ya haya uno", async () => {
  C.fijarDebug("all");
  enLaCarpetaDePrueba();
  git = { ...conPaquetesNuevos(), "merge --ff-only": () => assert.fail("no trae el código") };
  const vistos = [];
  npm = (args, opciones) => {
    vistos.push(opciones.env.GYP_DEFINES);
    throw Object.assign(new Error("Command failed: npm ci"), { stderr: "" });
  };
  const antes = { PREFIX: process.env.PREFIX, GYP_DEFINES: process.env.GYP_DEFINES };
  const poner = (clave, valor) => (valor === undefined ? delete process.env[clave] : (process.env[clave] = valor));
  try {
    poner("PREFIX", "/data/data/com.termux/files/usr");
    poner("GYP_DEFINES", undefined);
    await llegan("update");
    poner("GYP_DEFINES", "otra=1");
    await llegan("update");
    poner("PREFIX", "/usr");
    poner("GYP_DEFINES", undefined);
    await llegan("update");
  } finally {
    for (const [clave, valor] of Object.entries(antes)) poner(clave, valor);
  }
  assert.deepEqual(vistos, ["android_ndk_path=''", "otra=1", process.platform === "android" ? "android_ndk_path=''" : undefined]);
});

test("pedidos: actualizar tiene su propio tope, más largo que el de los demás pedidos", async () => {
  C.fijarDebug("all");
  enLaCarpetaDePrueba();
  git = { ...conPaquetesNuevos(), "merge --ff-only": "" };
  npm = async () => {
    await new Promise((r) => setTimeout(r, 60));
    return instala();
  };
  const tope = Q.PEDIDOS.TIMEOUT_MS;
  Q.PEDIDOS.TIMEOUT_MS = 20;
  try {
    assert.deepEqual(await llegan("update"), [{ nombre: "update", ok: true, reiniciar: true }]);
  } finally {
    Q.PEDIDOS.TIMEOUT_MS = tope;
  }
  assert.deepEqual(paquetesEnDisco(), ["nuevos"]);
});

test("pedidos: un pedido que no termina se corta, y se contesta que no terminó", async () => {
  C.fijarDebug("read");
  const tope = Q.PEDIDOS.TIMEOUT_MS;
  Q.PEDIDOS.TIMEOUT_MS = 20;
  try {
    Q._dep.ejecutar = () => new Promise(() => {});
    await llegan("git");
    assert.deepEqual(servidor.resultados.map((r) => [r.ok, r.text]), [[false, "No terminó en 0.02 s."]]);
  } finally {
    Q.PEDIDOS.TIMEOUT_MS = tope;
  }
});

// ---------- a request that comes again ----------

// The server sends a request with each heartbeat until it hears what came of it: the answer to one may be lost.
test("pedidos: una acción que llega de nuevo no se repite: se contesta con lo que quedó anotado", async () => {
  C.fijarDebug("all");
  // The answer to the restart never arrives.
  const fetchFalso = C._dep.fetch;
  C._dep.fetch = async (url, ...resto) => {
    if (String(url).endsWith("/result")) throw new TypeError("fetch failed");
    return fetchFalso(url, ...resto);
  };
  const pedido = { id: "pedido-reinicio", name: "restart" };
  assert.deepEqual(await llegan(pedido), [{ nombre: "restart", ok: true, reiniciar: true }]);
  assert.deepEqual([salidas, servidor.resultados, avisos.length], [[1], [], 1]);
  assert.deepEqual(credenciales().pedidos, [{ id: "pedido-reinicio", nombre: "restart", en: AHORA, ok: true, resumen: "Me reinicio ahora." }]);

  // The process that came back, with nothing in memory, gets it again.
  C._olvidar();
  C._dep.fetch = fetchFalso;
  assert.deepEqual(await llegan(pedido), [], "no cuenta como hecho de nuevo");
  assert.deepEqual(salidas, [1], "no se reinicia otra vez");
  assert.deepEqual(servidor.resultados, [{ id: "pedido-reinicio", token: credenciales().token, ok: true, text: "Ya lo había hecho (la primera respuesta no llegó): Me reinicio ahora." }]);
  assert.equal(avisos.length, 1, "ni se le avisa de nuevo al owner");
  assert.equal(credenciales().pedidos.length, 1);
});

test("pedidos: una acción que quedó empezada no se repite, y dice que no sabe cómo terminó", async () => {
  C.fijarDebug("all");
  let empezada = null;
  git = {
    // The process dies in the middle of the update: what's on disk then is all the next one knows.
    "rev-parse HEAD": () => {
      empezada = credenciales().pedidos;
      return new Error("se cortó");
    },
  };
  await llegan({ id: "pedido-a", name: "update" });
  assert.deepEqual(empezada, [{ id: "pedido-a", nombre: "update", en: AHORA, ok: null, resumen: "" }], "anotada antes de tocar nada");
  // As if it had died there: the note says started, and nothing else.
  fs.writeFileSync(C.COLMENA.ARCHIVO, JSON.stringify({ ...credenciales(), pedidos: empezada }));
  C._olvidar();
  servidor.resultados.length = 0;
  Q._dep.ejecutar = async () => assert.fail("no corre nada de nuevo");
  await llegan({ id: "pedido-a", name: "update" });
  assert.deepEqual(servidor.resultados.map((r) => [r.ok, r.text.split(":")[0]]), [[false, "Ya me había llegado"]]);
  assert.match(await colmena("debug"), /· actualizarme \(empezado\)/);
});

test("pedidos: si el comienzo de una acción no se puede anotar, no se hace", async () => {
  C.fijarDebug("all");
  const escribir = fs.writeFileSync;
  fs.writeFileSync = (ruta, ...resto) => {
    if (String(ruta).includes("colmena.json")) throw new Error("ENOSPC: no space left on device");
    return escribir(ruta, ...resto);
  };
  try {
    await llegan("restart");
  } finally {
    fs.writeFileSync = escribir;
  }
  assert.deepEqual(servidor.resultados.map((r) => [r.ok, r.text]), [[false, "No pude anotar el pedido en el disco, y sin eso no hago una acción: si me llegara de nuevo, la repetiría."]]);
  assert.deepEqual(salidas, []);
});

test("pedidos: un diagnóstico que llega de nuevo se hace de nuevo, y uno que está en curso se deja pasar", async () => {
  C.fijarDebug("read");
  let soltar;
  let corridas = 0;
  Q._dep.ejecutar = async () => {
    corridas++;
    await new Promise((resolve) => (soltar = resolve));
    return { stdout: "main\n" };
  };
  const pedido = [{ id: "pedido-g", name: "git" }];
  const primero = Q.atenderPedidos(pedido);
  while (!soltar) await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(await Q.atenderPedidos(pedido), [], "mientras se hace, el mismo no arranca otra vez");
  assert.equal(corridas, 1);
  Q._dep.ejecutar = async () => ({ stdout: "main\n" });
  soltar();
  await primero;
  assert.equal((await Q.atenderPedidos(pedido)).length, 1, "terminado, si llega de nuevo se lee de nuevo");
  assert.equal(servidor.resultados.length, 2);
  assert.equal(credenciales().pedidos.length, 1, "una nota por pedido");
});

test("pedidos: uno que llega de nuevo mientras su respuesta va en camino no se hace otra vez", async () => {
  C.fijarDebug("read");
  let llegar;
  const llego = new Promise((resolve) => (llegar = resolve));
  let soltar;
  const compuerta = new Promise((resolve) => (soltar = resolve));
  // The first answer is held at the server, as a long log going up from a tablet.
  servidor.espera = (ruta) => {
    if (!ruta.endsWith("/result")) return null;
    servidor.espera = null;
    llegar();
    return compuerta;
  };
  const pedido = [{ id: "pedido-r", name: "log" }];
  let primero;
  try {
    primero = Q.atenderPedidos(pedido);
    await aTiempo(llego, "la primera respuesta, en camino");
    // The hive hands it over again with every heartbeat until its answer arrives.
    assert.deepEqual(await aTiempo(Q.atenderPedidos(pedido), "el mismo, de nuevo"), [], "su respuesta va en camino: no se hace otra vez");
  } finally {
    soltar();
  }
  assert.equal((await aTiempo(primero, "la primera respuesta")).length, 1);
  assert.deepEqual(servidor.resultados.map((r) => r.id), ["pedido-r"], "una sola respuesta");
});

// ---------- what the log keeps ----------

test("registro: lo que podría ser una clave no se guarda: objetos sin sus claves, buffers sin bytes, números tapados", async () => {
  const { configuracion: ajustes } = await import("../lib/configuracion.js");
  ajustes.geminiApiKey = "AIzaSy-clave-corta";
  const guardado = (...args) => {
    R.anotarEnRegistro(" ", args);
    return R.ultimasLineas(1)[0].slice(17);
  };
  try {
    // What libsignal prints of a session, were it to get past the core (callarRuidoSignal).
    const sesion = { registrationId: 123456789, currentRatchet: { rootKey: Buffer.alloc(32, 7), ephemeralKeyPair: { privKey: Buffer.alloc(32, 1) } }, indexInfo: { baseKey: Buffer.alloc(33, 2) }, _chains: { "BWx5AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=": { chainKey: { key: Buffer.alloc(32) } } } };
    assert.equal(guardado("Closing session:", sesion), "Closing session: { registrationId: '[oculto]', currentRatchet: { rootKey: <Buffer>, ephemeralKeyPair: [Object] }, indexInfo: { baseKey: <Buffer> }, _chains: { '[oculto]': [Object] } }");
    assert.equal(guardado("mandé a 59899123456@s.whatsapp.net y a 123456789012345@lid con la clave AIzaSy-clave-corta"), "mandé a …456@s.whatsapp.net y a …345@lid con la clave [oculto]");
    assert.equal(guardado("Authorization: Bearer abc.def-ghi, y token-1-de-cuarenta-y-tres-caracteres-o-mas"), "Authorization: Bearer [oculto], y [oculto]");
    assert.equal(guardado(Buffer.from("secreto"), new Uint8Array(4), { apiKey: "x", texto: "hola" }), "<Buffer> <Uint8Array de 4 bytes> { apiKey: '[oculto]', texto: 'hola' }");
    assert.equal(guardado("commit a4fac2e0c1b2d3e4f5a6b7c8d9e0f1a2b3c4d5e6, intento 3/10, 12:05, extraordinariamentelargaperosinnumeros"), "commit [oculto], intento 3/10, 12:05, extraordinariamentelargaperosinnumeros");
    assert.equal(guardado("falló:", new Error("Bad MAC")).trim().startsWith("at "), true, "de un error, su mensaje y el comienzo de su traza");
    const todo = R.ultimasLineas().join("\n");
    for (const secreto of ["AIzaSy", "59899123456", "123456789012345", "abc.def", "BWx5", "a4fac2e0", "secreto"]) assert.ok(!todo.includes(secreto), secreto);
    assert.ok(todo.includes("falló: Error: Bad MAC"));
  } finally {
    ajustes.geminiApiKey = "";
  }
});

