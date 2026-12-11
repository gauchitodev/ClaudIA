import { test, before, beforeEach, afterEach, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { prepararBase, clienteFalso, nodosQue } from "./helpers.mjs";
import { configuracion } from "../lib/configuracion.js";

// .actualizar and .reiniciar (plugins/owner-actualizar.js, plugins/owner-reiniciar.js, lib/actualizar.js): an owner
// updates the bot from WhatsApp with the hive's update (lib/colmena-pedidos.js, whose tests go through the update
// itself), or restarts it, and the bot says so in that chat when it comes back. git, npm and the way out are the
// tests'.
const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const VIEJO = "a4fac2e0c1b2d3e4f5a6b7c8d9e0f1a2b3c4d5e6";
const NUEVO = "c44f3d0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e";
const AHORA = new Date(2026, 11, 9, 18, 0, 0).getTime();
const OWNER = "59899111222@s.whatsapp.net";
const OTRO_OWNER = "59899333444@s.whatsapp.net";
const GRUPO = "120363000000000001@g.us";
const NPM = "📦 La actualización trae paquetes nuevos: los instalo primero (npm ci), y eso puede tardar unos minutos.";

let Q, A, P, R;
let git, npm, corridos, salidas, avisos, reacciones, reloj;
const depReal = {};
const consola = { log: console.log, warn: console.warn, error: console.error };

before(async () => {
  await prepararBase("actualizar");
  Q = await import("../lib/colmena-pedidos.js");
  A = await import("../lib/actualizar.js");
  P = (await import("../plugins/owner-actualizar.js")).default;
  R = (await import("../plugins/owner-reiniciar.js")).default;
  Object.assign(depReal, { q: { ...Q._dep }, a: { ...A._dep } });
});

beforeEach(() => {
  Q._olvidar();
  fs.rmSync(A.ACTUALIZAR.ARCHIVO, { recursive: true, force: true });
  // Without a lock there's no telling whether the packages match (lib/paquetes.js): the tests that look at that write
  // their own. In the folder prepararBase made, never in the repo's.
  assert.match(path.basename(process.cwd()), /^claudia-test-actualizar-/);
  fs.rmSync("package-lock.json", { force: true });
  configuracion.owners = ["59899111222"];
  configuracion.botVersion = "v3.24.0";
  // git, answered by what was asked of it: { "rev-parse HEAD": "…" }, a function (which may wait), or an error to throw.
  git = {};
  // npm, by what a test says it does with what it's given. None expected otherwise.
  npm = null;
  corridos = [];
  salidas = [];
  avisos = [];
  reacciones = [];
  reloj = AHORA;
  Q._dep.ejecutar = async (bin, args, opciones) => {
    if (bin === "npm") {
      assert.ok(npm, `npm ${args.join(" ")} no se esperaba`);
      return npm(args, opciones);
    }
    assert.equal(bin, "git");
    corridos.push(args.join(" "));
    const clave = Object.keys(git).find((k) => args.join(" ").startsWith(k));
    assert.ok(clave !== undefined, `git ${args.join(" ")} no se esperaba`);
    const r = typeof git[clave] === "function" ? await git[clave](args) : git[clave];
    if (r instanceof Error) throw r;
    return { stdout: `${r}\n`, stderr: "" };
  };
  Q._dep.esperar = async (ms) => salidas.push(`espera ${ms}`);
  Q._dep.salir = (codigo) => salidas.push(`sale ${codigo}`);
  Q._dep.ahora = () => reloj;
  A._dep.ahora = () => reloj;
  A._dep.avisar = async (texto, clave) => avisos.push({ texto, clave }) > 0;
  A._dep.commit = async () => NUEVO;
  for (const nivel of ["log", "warn", "error"]) console[nivel] = () => {};
});

afterEach(() => Object.assign(console, consola));

after(() => {
  Q._olvidar();
  Object.assign(Q._dep, depReal.q);
  Object.assign(A._dep, depReal.a);
});

// git for an update that brings new code and the same packages.
const conCodigoNuevo = (otro = {}) => ({
  "rev-parse HEAD": VIEJO,
  "status --porcelain --untracked-files=no": "",
  "fetch --quiet": "",
  "rev-parse @{u}": NUEVO,
  "diff --name-only": "main.js\nlib/version-wa.js",
  "merge --ff-only": "",
  ...otro,
});

const mensaje = (chat = OWNER, otro = {}) => ({ chat, isGroup: chat.endsWith("@g.us"), sender: OWNER, react: async (emoji) => reacciones.push(emoji), ...otro });

// .actualizar or .reiniciar, typed by an owner in a chat (by private, unless it's another). Returns what the bot sent
// there.
async function escribe(plugin, chat) {
  const client = clienteFalso();
  await plugin.run(mensaje(chat), { client });
  assert.ok(globalThis.enviados.every((e) => e.chat === chat), "contesta en el chat donde se lo pidieron");
  return globalThis.enviados.map((e) => e.msg.text);
}
const actualizar = (chat = OWNER) => escribe(P, chat);
const reiniciar = (chat = OWNER) => escribe(R, chat);

const nota = () => JSON.parse(fs.readFileSync(A.ACTUALIZAR.ARCHIVO, "utf8"));
const ARRANQUE = () => ({ texto: `Arranqué (${configuracion.botVersion}, Node ${process.version}). Si no me reiniciaste vos, me reinicié sola.`, clave: "arranque" });

async function aTiempo(promesa, que, ms = 3000) {
  let tope;
  try {
    return await Promise.race([promesa, new Promise((_, rechazar) => (tope = setTimeout(() => rechazar(new Error(`no llegó a tiempo: ${que}`)), ms)))]);
  } finally {
    clearTimeout(tope);
  }
}

// ---------- .actualizar ----------

test("actualizar: .actualizar y .reiniciar son solo del owner", () => {
  assert.deepEqual([P.cmd, R.cmd], [["actualizar"], ["reiniciar"]]);
  assert.deepEqual([P.onlyOwner, R.onlyOwner], [true, true]);
});

test("actualizar: trae el código nuevo, lo dice en el chat, anota la vuelta y recién después sale con un código que la relanza", async () => {
  git = conCodigoNuevo();
  Q._dep.esperar = async (ms) => salidas.push(`espera ${ms}, con ${globalThis.enviados.length} respuesta y la vuelta ${fs.existsSync(A.ACTUALIZAR.ARCHIVO) ? "anotada" : "sin anotar"}`);
  assert.deepEqual(await actualizar(), ["🔄 Actualicé de a4fac2e a c44f3d0 (2 archivos). Me reinicio ahora y te aviso acá cuando vuelva."]);
  assert.deepEqual(reacciones, ["⏳"], "mientras, el reloj de arena");
  assert.ok(corridos.includes(`merge --ff-only --quiet ${NUEVO}`));
  assert.deepEqual(salidas, [`espera ${Q.PEDIDOS.ANTES_DE_REINICIAR_MS}, con 1 respuesta y la vuelta anotada`, "sale 1"]);
  assert.deepEqual(nota(), { por: "actualizar", chat: OWNER, avisos: true, antes: VIEJO, nuevo: NUEVO, momento: AHORA });
});

test("actualizar: al día, con archivos cambiados a mano o con git fallando, dice por qué, y ni reinicia ni anota nada", async () => {
  git = conCodigoNuevo({ "rev-parse @{u}": VIEJO, "merge --ff-only": () => assert.fail("no había nada que traer") });
  assert.deepEqual(await actualizar(), ["✅ Ya estaba al día (a4fac2e). No reinicié."]);
  git = conCodigoNuevo({ "status --porcelain --untracked-files=no": " M main.js", "fetch --quiet": () => assert.fail("ni pregunta") });
  assert.deepEqual(await actualizar(), ["❌ No pude actualizarme:\nHay archivos del código cambiados a mano (git status dice cuáles): no actualizo encima de eso."]);
  git = conCodigoNuevo({ "fetch --quiet": Object.assign(new Error("Command failed"), { stderr: "fatal: unable to access 'https://github.com/…': Could not resolve host\n" }) });
  assert.deepEqual(await actualizar(), ["❌ No pude actualizarme:\nfatal: unable to access 'https://github.com/…': Could not resolve host"]);
  git = conCodigoNuevo({ "rev-parse HEAD": Object.assign(new Error("Command failed"), { stderr: "fatal: not a git repository (or any of the parent directories): .git\n" }) });
  assert.deepEqual(await actualizar(), ["❌ No pude actualizarme:\nfatal: not a git repository (or any of the parent directories): .git"]);
  assert.deepEqual(salidas, [], "ninguna reinicia");
  assert.equal(fs.existsSync(A.ACTUALIZAR.ARCHIVO), false);
});

test("actualizar: tiene el tope largo de la actualización de la colmena, no el de los demás pedidos", async () => {
  const topes = { ...Q.PEDIDOS };
  try {
    Q.PEDIDOS.TIMEOUT_MS = 20;
    git = conCodigoNuevo({ "fetch --quiet": () => new Promise((r) => setTimeout(() => r(""), 60)) });
    assert.deepEqual(await actualizar(), ["🔄 Actualicé de a4fac2e a c44f3d0 (2 archivos). Me reinicio ahora y te aviso acá cuando vuelva."]);
    Q._olvidar();
    Q.PEDIDOS.TIMEOUT_MS = topes.TIMEOUT_MS;
    Q.PEDIDOS.ACTUALIZAR_MS = 20;
    // A fetch that never ends: nothing goes on behind the answer.
    git = conCodigoNuevo({ "fetch --quiet": () => new Promise(() => {}) });
    assert.deepEqual(await actualizar(), ["❌ No pude actualizarme:\nNo terminó en 0.02 s."]);
  } finally {
    Object.assign(Q.PEDIDOS, topes);
  }
});

// ---------- an update that brings other packages ----------

const lock = (version, paquetes = {}) =>
  JSON.stringify({ name: "claudia-bot", version, lockfileVersion: 3, requires: true, packages: { "": { name: "claudia-bot", version }, "node_modules/pino": { version: "10.3.1" }, ...paquetes } });

test("actualizar: si cambian los paquetes, avisa que los instala antes de que npm empiece, y después cuánto tardó", async () => {
  // In the folder prepararBase made, never in the repo's: the update moves node_modules around.
  assert.match(path.basename(process.cwd()), /^claudia-test-actualizar-/);
  fs.rmSync("node_modules", { recursive: true, force: true });
  fs.mkdirSync("node_modules/de-antes", { recursive: true });
  git = conCodigoNuevo({
    "diff --name-only": "package.json\npackage-lock.json",
    [`show ${VIEJO}:package-lock.json`]: lock("3.23.0"),
    [`show ${NUEVO}:package-lock.json`]: lock("3.24.0", { "node_modules/@whiskeysockets/baileys": { version: "7.0.1" } }),
    [`show ${NUEVO}:package.json`]: JSON.stringify({ name: "claudia-bot", version: "3.24.0" }),
    "merge-base --is-ancestor": "",
  });
  let alEmpezar = null;
  npm = () => {
    alEmpezar = globalThis.enviados.map((e) => e.msg.text);
    reloj += 4 * 60 * 1000;
    fs.mkdirSync(path.join(Q.PEDIDOS.CARPETA_PAQUETES, "node_modules", "nuevos"), { recursive: true });
    return { stdout: "", stderr: "" };
  };
  const dichos = await actualizar();
  assert.deepEqual(alEmpezar, [NPM], "cuando npm empieza, ya lo dijo");
  assert.deepEqual(dichos, [NPM, "🔄 Actualicé de a4fac2e a c44f3d0 (2 archivos) e instalé sus paquetes (npm ci, 4 min). Me reinicio ahora y te aviso acá cuando vuelva."]);
  assert.deepEqual(fs.readdirSync("node_modules"), ["nuevos"]);
  assert.deepEqual(salidas.at(-1), "sale 1");
});

test("actualizar: si npm no termina bien, después del aviso de los paquetes dice por qué, y sigue como estaba", async () => {
  fs.rmSync("node_modules", { recursive: true, force: true });
  fs.mkdirSync("node_modules/de-antes", { recursive: true });
  git = conCodigoNuevo({
    "diff --name-only": "package-lock.json",
    [`show ${VIEJO}:package-lock.json`]: lock("3.23.0"),
    [`show ${NUEVO}:package-lock.json`]: lock("3.24.0", { "node_modules/@whiskeysockets/baileys": { version: "7.0.1" } }),
    [`show ${NUEVO}:package.json`]: JSON.stringify({ name: "claudia-bot", version: "3.24.0" }),
    "merge-base --is-ancestor": "",
    "merge --ff-only": () => assert.fail("no trae el código"),
  });
  npm = () => {
    throw Object.assign(new Error("Command failed: npm ci"), { code: 1, stderr: "npm error gyp ERR! stack Error: not found: make\n" });
  };
  const [aviso, dicho] = await actualizar();
  assert.equal(aviso, NPM);
  assert.match(dicho, /^❌ No pude actualizarme:\nLa actualización \(a4fac2e → c44f3d0\) cambia los paquetes y npm ci falló: no cambié nada, sigo con el código y los paquetes de antes\.\nnpm error gyp ERR! stack Error: not found: make$/);
  assert.deepEqual(fs.readdirSync("node_modules"), ["de-antes"]);
  assert.deepEqual(salidas, []);
});

// ---------- packages that aren't the ones the lock asks for ----------

// The checkout's package-lock.json, with 3.21's Baileys, and node_modules with the Baileys of before: code brought
// without npm ci (lib/paquetes.js).
function conPaquetesDesparejos(baileys = "7.0.0-rc14") {
  fs.rmSync("node_modules", { recursive: true, force: true });
  fs.writeFileSync("package-lock.json", lock("3.24.0", { "node_modules/@whiskeysockets/baileys": { version: "7.0.1" } }));
  for (const [nombre, version] of [["pino", "10.3.1"], ["@whiskeysockets/baileys", baileys]]) {
    fs.mkdirSync(path.join("node_modules", nombre), { recursive: true });
    fs.writeFileSync(path.join("node_modules", nombre, "package.json"), JSON.stringify({ name: nombre, version }));
  }
}
const DESPAREJOS = "@whiskeysockets/baileys 7.0.0-rc14 en vez de 7.0.1";

test("actualizar: al día, pero con paquetes que no son los del lock, dice cuáles instala antes de que npm empiece, y se reinicia", async () => {
  conPaquetesDesparejos();
  git = {
    "rev-parse HEAD": VIEJO,
    "status --porcelain --untracked-files=no": "",
    "fetch --quiet": "",
    "rev-parse @{u}": VIEJO,
    [`show ${VIEJO}:package.json`]: JSON.stringify({ name: "claudia-bot", version: "3.24.0" }),
    [`show ${VIEJO}:package-lock.json`]: lock("3.24.0", { "node_modules/@whiskeysockets/baileys": { version: "7.0.1" } }),
  };
  const aviso = `📦 Mis paquetes no son los que pide package-lock.json (${DESPAREJOS}): los instalo (npm ci), y eso puede tardar unos minutos.`;
  let alEmpezar = null;
  npm = () => {
    alEmpezar = globalThis.enviados.map((e) => e.msg.text);
    reloj += 4 * 60 * 1000;
    fs.mkdirSync(path.join(Q.PEDIDOS.CARPETA_PAQUETES, "node_modules", "nuevos"), { recursive: true });
    return { stdout: "", stderr: "" };
  };
  const registro = [];
  console.log = (...a) => registro.push(a.join(" "));
  const dichos = await actualizar();
  assert.deepEqual(alEmpezar, [aviso], "cuando npm empieza, ya lo dijo");
  assert.deepEqual(dichos, [aviso, `🔄 Ya estaba al día (a4fac2e), pero mis paquetes no eran los que pide package-lock.json (${DESPAREJOS}): los instalé (npm ci, 4 min). Me reinicio ahora y te aviso acá cuando vuelva.`]);
  assert.deepEqual(registro, ["🔄 Me reinicio: instalé mis paquetes con .actualizar (a4fac2e)."]);
  assert.deepEqual(fs.readdirSync("node_modules"), ["nuevos"]);
  assert.deepEqual(nota(), { por: "actualizar", antes: VIEJO, nuevo: VIEJO, chat: OWNER, avisos: true, momento: AHORA + 4 * 60 * 1000 });
  assert.deepEqual(salidas.at(-1), "sale 1");
});

test("actualizar: si npm no termina bien instalando los que no coinciden, dice cuáles eran, y sigue como estaba", async () => {
  conPaquetesDesparejos();
  git = conCodigoNuevo({
    [`show ${NUEVO}:package.json`]: JSON.stringify({ name: "claudia-bot", version: "3.24.0" }),
    [`show ${NUEVO}:package-lock.json`]: lock("3.24.0", { "node_modules/@whiskeysockets/baileys": { version: "7.0.1" } }),
    "merge-base --is-ancestor": "",
    "merge --ff-only": () => assert.fail("no trae el código"),
  });
  npm = () => {
    throw Object.assign(new Error("Command failed: npm ci"), { code: 1, stderr: "npm error gyp ERR! stack Error: not found: make\n" });
  };
  const [, dicho] = await actualizar();
  assert.equal(dicho, `❌ No pude actualizarme:\nMis paquetes no son los que pide package-lock.json (${DESPAREJOS}) y npm ci falló: no cambié nada, sigo con el código y los paquetes de antes.\nnpm error gyp ERR! stack Error: not found: make`);
  assert.deepEqual(fs.readdirSync("node_modules").sort(), ["@whiskeysockets", "pino"]);
  assert.deepEqual(salidas, []);
});

test("al arrancar: con paquetes que no son los del lock, después del aviso de arranque el owner se entera de cuáles, cada vez que arranca", async () => {
  conPaquetesDesparejos();
  const PAQUETES = { texto: `⚠️ Mis paquetes no son los que pide package-lock.json: ${DESPAREJOS}. Pasa cuando el código se actualiza sin npm ci: con .actualizar los instalo, y a mano es npm ci (README, «Actualizar»).`, clave: "paquetes" };
  await A.avisarAlArrancar(clienteFalso());
  await A.avisarAlArrancar(clienteFalso());
  assert.deepEqual(avisos, [ARRANQUE(), PAQUETES, ARRANQUE(), PAQUETES]);
  avisos = [];
  conPaquetesDesparejos("7.0.1");
  await A.avisarAlArrancar(clienteFalso());
  assert.deepEqual(avisos, [ARRANQUE()], "con los del lock, el de siempre");
});

test("al arrancar después de un .actualizar que solo instaló los paquetes: el owner se entera de eso", async () => {
  fs.mkdirSync(path.dirname(A.ACTUALIZAR.ARCHIVO), { recursive: true });
  fs.writeFileSync(A.ACTUALIZAR.ARCHIVO, JSON.stringify({ por: "actualizar", chat: GRUPO, avisos: false, antes: VIEJO, nuevo: VIEJO, momento: AHORA }));
  await A.avisarAlArrancar(clienteFalso());
  assert.deepEqual(globalThis.enviados, [{ chat: GRUPO, msg: { text: "✅ Volví: estoy en v3.24.0 (c44f3d0)." } }]);
  assert.deepEqual(avisos, [{ texto: `Arranqué (v3.24.0, Node ${process.version}), después de instalar mis paquetes con .actualizar.`, clave: "arranque" }]);
});

// ---------- one at a time ----------

test("actualizar: dos a la vez van de a uno, y el segundo no se hace: el primero ya reinicia", async () => {
  let soltar;
  const compuerta = new Promise((resolver) => (soltar = resolver));
  git = conCodigoNuevo({ "fetch --quiet": () => compuerta.then(() => "") });
  configuracion.owners = ["59899111222", "59899333444"];
  const client = clienteFalso();
  const primero = P.run(mensaje(OWNER), { client });
  const segundo = P.run(mensaje(OTRO_OWNER, { sender: OTRO_OWNER }), { client });
  try {
    await aTiempo(new Promise((r) => setImmediate(r)), "una vuelta");
    assert.deepEqual(corridos, ["rev-parse HEAD", "status --porcelain --untracked-files=no", "fetch --quiet"], "el segundo espera: git corre una vez");
  } finally {
    // Open whatever happened: what waits behind it would keep its 25-minute limit running, and the file with it.
    soltar();
  }
  await aTiempo(Promise.all([primero, segundo]), "los dos");
  assert.equal(corridos.filter((c) => c === "rev-parse HEAD").length, 1, "el segundo no corrió git");
  const dichos = Object.fromEntries(globalThis.enviados.map((e) => [e.chat, e.msg.text]));
  assert.deepEqual(dichos, {
    [OWNER]: "🔄 Actualicé de a4fac2e a c44f3d0 (2 archivos). Me reinicio ahora y te aviso acá cuando vuelva.",
    [OTRO_OWNER]: "❌ No pude actualizarme:\nMe estoy reiniciando por otro pedido: cuando vuelva, si hace falta, pedímelo de nuevo.",
  });
  assert.equal(nota().chat, OWNER);
  assert.deepEqual(salidas.filter((s) => s.startsWith("sale")), ["sale 1"]);
});

// ---------- .reiniciar ----------

test("reiniciar: lo dice en el chat, anota la vuelta y recién después sale con un código que la relanza, sin tocar el código", async () => {
  Q._dep.esperar = async (ms) => salidas.push(`espera ${ms}, con ${globalThis.enviados.length} respuesta y la vuelta ${fs.existsSync(A.ACTUALIZAR.ARCHIVO) ? "anotada" : "sin anotar"}`);
  assert.deepEqual(await reiniciar(), ["🔄 Me reinicio ahora y te aviso acá cuando vuelva."]);
  assert.deepEqual(reacciones, ["⏳"]);
  assert.deepEqual(salidas, [`espera ${Q.PEDIDOS.ANTES_DE_REINICIAR_MS}, con 1 respuesta y la vuelta anotada`, "sale 1"]);
  assert.deepEqual(nota(), { por: "reiniciar", chat: OWNER, avisos: true, momento: AHORA });
  assert.deepEqual(corridos, [], "ni git");
});

test("reiniciar: dos a la vez reinician una sola vez", async () => {
  configuracion.owners = ["59899111222", "59899333444"];
  const client = clienteFalso();
  await aTiempo(Promise.all([R.run(mensaje(OWNER), { client }), R.run(mensaje(OTRO_OWNER, { sender: OTRO_OWNER }), { client })]), "los dos");
  assert.deepEqual(Object.fromEntries(globalThis.enviados.map((e) => [e.chat, e.msg.text])), {
    [OWNER]: "🔄 Me reinicio ahora y te aviso acá cuando vuelva.",
    [OTRO_OWNER]: "🔄 Ya me estaba reiniciando, por otro pedido.",
  });
  assert.deepEqual(salidas.filter((s) => s.startsWith("sale")), ["sale 1"]);
  assert.equal(nota().chat, OWNER);
});

// .actualizar, held at git fetch until the test opens it, and .reiniciar typed meanwhile in another chat. Returns what
// each said there, and how many times the bot went.
async function reiniciarMientrasActualiza(deGit) {
  let soltar;
  const compuerta = new Promise((resolver) => (soltar = resolver));
  git = { ...deGit, "fetch --quiet": () => compuerta.then(() => "") };
  configuracion.owners = ["59899111222", "59899333444"];
  const client = clienteFalso();
  const actualiza = P.run(mensaje(OWNER), { client });
  const reinicia = R.run(mensaje(OTRO_OWNER, { sender: OTRO_OWNER }), { client });
  try {
    await aTiempo(new Promise((r) => setImmediate(r)), "una vuelta");
    assert.deepEqual([globalThis.enviados, salidas], [[], []], ".reiniciar espera a que termine la actualización");
  } finally {
    // Open whatever happened: what waits behind it would keep its 25-minute limit running, and the file with it.
    soltar();
  }
  await aTiempo(Promise.all([actualiza, reinicia]), "los dos");
  return { dichos: Object.fromEntries(globalThis.enviados.map((e) => [e.chat, e.msg.text])), salidas: salidas.filter((s) => s.startsWith("sale")).length };
}

test("reiniciar: espera a que termine la actualización en curso, y si esa trajo código, no se reinicia de nuevo", async () => {
  assert.deepEqual(await reiniciarMientrasActualiza(conCodigoNuevo()), {
    dichos: {
      [OWNER]: "🔄 Actualicé de a4fac2e a c44f3d0 (2 archivos). Me reinicio ahora y te aviso acá cuando vuelva.",
      [OTRO_OWNER]: "🔄 Ya me estaba reiniciando, por otro pedido.",
    },
    salidas: 1,
  });
  assert.equal(nota().por, "actualizar");
});

test("reiniciar: con una actualización en curso que no trae nada, cuando termina se reinicia", async () => {
  assert.deepEqual(await reiniciarMientrasActualiza(conCodigoNuevo({ "rev-parse @{u}": VIEJO, "merge --ff-only": () => assert.fail("no había nada que traer") })), {
    dichos: {
      [OWNER]: "✅ Ya estaba al día (a4fac2e). No reinicié.",
      [OTRO_OWNER]: "🔄 Me reinicio ahora y te aviso acá cuando vuelva.",
    },
    salidas: 1,
  });
  assert.deepEqual(nota(), { por: "reiniciar", chat: OTRO_OWNER, avisos: false, momento: AHORA });
});

// ---------- the way back ----------

test("actualizar: la vuelta se anota con el chat, y con si ahí le llegan al owner sus avisos", async () => {
  configuracion.owners = ["59899111222", "59899333444"];
  const anotada = async (chat) => {
    Q._olvidar();
    git = conCodigoNuevo();
    await actualizar(chat);
    return { chat: nota().chat, avisos: nota().avisos };
  };
  assert.deepEqual(await anotada(OWNER), { chat: OWNER, avisos: true });
  assert.deepEqual(await anotada(GRUPO), { chat: GRUPO, avisos: false });
  assert.deepEqual(await anotada(OTRO_OWNER), { chat: OTRO_OWNER, avisos: false }, "los avisos van al primero");
  // The same private chat, under the LID the database knows for the owner's number.
  globalThis.db.prepare("INSERT INTO users (lid, jid, pushName, timestamp) VALUES (?, ?, ?, ?)").run("111222333@lid", OWNER, "Owner", 1);
  assert.deepEqual(await anotada("111222333@lid"), { chat: "111222333@lid", avisos: true });
  assert.deepEqual(await anotada("444555666@lid"), { chat: "444555666@lid", avisos: false });
});

test("actualizar: si la vuelta no se puede anotar, no promete avisar, y se reinicia igual", async () => {
  git = conCodigoNuevo();
  // A folder where the note goes: it can't be written.
  fs.mkdirSync(A.ACTUALIZAR.ARCHIVO, { recursive: true });
  assert.deepEqual(await actualizar(), ["🔄 Actualicé de a4fac2e a c44f3d0 (2 archivos). Me reinicio ahora."]);
  assert.deepEqual(salidas.at(-1), "sale 1");
});

test("al arrancar: sin nada anotado, le avisa al owner que arrancó, como siempre", async () => {
  const client = clienteFalso();
  await A.avisarAlArrancar(client);
  assert.deepEqual(avisos, [ARRANQUE()]);
  assert.deepEqual(globalThis.enviados, []);
});

test("al arrancar después de .actualizar por privado con el owner: «Volví» ahí es el aviso, y una sola vez", async () => {
  git = conCodigoNuevo();
  await actualizar();
  // The process that comes back, forty seconds later and with the new version.
  configuracion.botVersion = "v3.25.0";
  reloj += 40 * 1000;
  const client = clienteFalso();
  await A.avisarAlArrancar(client);
  assert.deepEqual(globalThis.enviados, [{ chat: OWNER, msg: { text: "✅ Volví: estoy en v3.25.0 (c44f3d0)." } }]);
  assert.deepEqual(avisos, [], "sin «Arranqué» también: diría lo mismo");
  assert.equal(fs.existsSync(A.ACTUALIZAR.ARCHIVO), false);
  await A.avisarAlArrancar(client);
  assert.deepEqual(avisos, [ARRANQUE()], "el arranque siguiente es uno cualquiera");
  assert.equal(globalThis.enviados.length, 1);
});

test("al arrancar después de .actualizar en un grupo: «Volví» en el grupo, y al owner que arrancó y por qué", async () => {
  git = conCodigoNuevo();
  await actualizar(GRUPO);
  const client = clienteFalso();
  await A.avisarAlArrancar(client);
  assert.deepEqual(globalThis.enviados, [{ chat: GRUPO, msg: { text: "✅ Volví: estoy en v3.24.0 (c44f3d0)." } }]);
  assert.deepEqual(avisos, [{ texto: `Arranqué (v3.24.0, Node ${process.version}), después de actualizarme de a4fac2e a c44f3d0 con .actualizar.`, clave: "arranque" }]);
});

test("al arrancar después de .reiniciar: «Volví» donde se pidió; por privado con el owner es el aviso, y en otro lado el owner se entera de por qué", async () => {
  await reiniciar();
  const client = clienteFalso();
  await A.avisarAlArrancar(client);
  assert.deepEqual(globalThis.enviados, [{ chat: OWNER, msg: { text: "✅ Volví: estoy en v3.24.0 (c44f3d0)." } }]);
  assert.deepEqual(avisos, []);

  Q._olvidar();
  await reiniciar(GRUPO);
  const otro = clienteFalso();
  await A.avisarAlArrancar(otro);
  assert.deepEqual(globalThis.enviados, [{ chat: GRUPO, msg: { text: "✅ Volví: estoy en v3.24.0 (c44f3d0)." } }]);
  assert.deepEqual(avisos, [{ texto: `Arranqué (v3.24.0, Node ${process.version}), después de reiniciarme con .reiniciar.`, clave: "arranque" }]);
});

test("al arrancar: lo que anotó un .actualizar de antes de .reiniciar, sin decir por qué, es de .actualizar", async () => {
  fs.mkdirSync(path.dirname(A.ACTUALIZAR.ARCHIVO), { recursive: true });
  fs.writeFileSync(A.ACTUALIZAR.ARCHIVO, JSON.stringify({ chat: GRUPO, avisos: false, antes: VIEJO, nuevo: NUEVO, momento: AHORA }));
  await A.avisarAlArrancar(clienteFalso());
  assert.deepEqual(avisos, [{ texto: `Arranqué (v3.24.0, Node ${process.version}), después de actualizarme de a4fac2e a c44f3d0 con .actualizar.`, clave: "arranque" }]);
});

test("al arrancar: si «Volví» no sale, el owner se entera igual; y sin saber el commit, «Volví» dice la versión", async () => {
  git = conCodigoNuevo();
  await actualizar();
  const client = clienteFalso();
  client.sendMessage = async () => {
    throw new Error("Connection Closed");
  };
  await A.avisarAlArrancar(client);
  assert.deepEqual(avisos, [{ texto: `Arranqué (v3.24.0, Node ${process.version}), después de actualizarme de a4fac2e a c44f3d0 con .actualizar.`, clave: "arranque" }]);

  Q._olvidar();
  avisos = [];
  await actualizar();
  A._dep.commit = async () => null;
  const otro = clienteFalso();
  await A.avisarAlArrancar(otro);
  assert.deepEqual(globalThis.enviados, [{ chat: OWNER, msg: { text: "✅ Volví: estoy en v3.24.0." } }]);
  assert.deepEqual(avisos, []);
});

test("al arrancar: lo anotado hace más de un día, o que no se puede leer, no se cuenta, y se borra", async () => {
  const anotar = (texto) => {
    fs.mkdirSync(path.dirname(A.ACTUALIZAR.ARCHIVO), { recursive: true });
    fs.writeFileSync(A.ACTUALIZAR.ARCHIVO, texto);
  };
  const client = clienteFalso();
  for (const texto of [
    JSON.stringify({ chat: OWNER, avisos: true, antes: VIEJO, nuevo: NUEVO, momento: AHORA - A.ACTUALIZAR.VIGENCIA_MS }),
    JSON.stringify({ chat: OWNER, avisos: true, antes: VIEJO, nuevo: NUEVO }),
    JSON.stringify({ avisos: true, momento: AHORA }),
    '{"chat": "59899111222@s.whatsapp.net", "mom',
  ]) {
    avisos = [];
    anotar(texto);
    await A.avisarAlArrancar(client);
    assert.deepEqual(avisos, [ARRANQUE()], texto);
    assert.equal(fs.existsSync(A.ACTUALIZAR.ARCHIVO), false, texto);
  }
  assert.deepEqual(globalThis.enviados, []);
  // Just under a day, it's told.
  anotar(JSON.stringify({ chat: OWNER, avisos: true, antes: VIEJO, nuevo: NUEVO, momento: AHORA - A.ACTUALIZAR.VIGENCIA_MS + 1 }));
  await A.avisarAlArrancar(client);
  assert.deepEqual(globalThis.enviados, [{ chat: OWNER, msg: { text: "✅ Volví: estoy en v3.24.0 (c44f3d0)." } }]);
});

// That main.js does it once per process is test/conexion.test.mjs's.
test("al arrancar: main.js avisa a través de lib/actualizar.js, que tiene el texto del arranque", async () => {
  const main = fs.readFileSync(path.join(RAIZ, "main.js"), "utf8");
  assert.equal((await nodosQue('CallExpression[callee.name="avisarAlArrancar"]', main)).length, 1);
  assert.doesNotMatch(main, /Arranqué/, "el texto del arranque está en un solo lugar");
});
