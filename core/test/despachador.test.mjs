import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { crearDespachador, crearRegistro, CORTAR } from "../index.js";

// The dispatcher, with a bot made here: a client that keeps what it's told to send, and nothing else.

function bot({ plugins = {}, ...piezas } = {}) {
  const registro = Object.assign(crearRegistro(), { plugins });
  const dicho = [];
  const client = { sendText: async (chat, texto) => void dicho.push(texto) };
  const atender = crearDespachador({ registro, textos: { onlyOwner: "solo el dueño", onlyGroup: "solo en grupos", botAdmin: "no soy admin", onlyAdmin: "solo admins", onlyMod: "solo mods" }, al: { noExiste: ({ command }) => void dicho.push(`no existe ${command}`) }, ...piezas });
  const decir = async (text, extra = {}) => {
    dicho.length = 0;
    await atender(client, { chat: "sala", sender: "ana", isGroup: true, text, ...extra });
    return [...dicho];
  };
  return { decir, registro, dicho };
}
const eco = { cmd: ["eco"], run: async (m, { client, text, args, command }) => client.sendText(m.chat, `${command}:${text}:${args.length}`) };

test("core: un comando corre con su texto, también con acento, mayúsculas, signos pegados y otro prefijo", async () => {
  const { decir } = bot({ plugins: { eco } });
  for (const escrito of [".eco hola  che", "/ECO hola che", ".éco! hola che", ". eco hola che"]) assert.deepEqual(await decir(escrito), ["eco:hola che:2"], escrito);
  assert.deepEqual(await decir("eco hola"), [], "sin prefijo es charla");
  assert.deepEqual(await decir(".nada"), ["no existe nada"]);
  assert.deepEqual(await decir("@ana vení"), [], "una mención no es un comando");
});

test("core: la moderación va primero, y lo que borra no llega a otro hook ni corre; un hook que falla no frena a los demás", async () => {
  const vistos = [];
  const hook = (nombre, extra = {}, hacer = () => {}) => ({ before: async (m) => (vistos.push(nombre), hacer(m)), ...extra });
  const { decir } = bot({
    plugins: { eco, charla: hook("charla", { alFinal: true }), comun: hook("comun"), memoria: hook("memoria", { trasModeracion: true }), links: hook("links", { moderacion: true }, (m) => (m.moderado = m.text.includes("http"))), roto: hook("roto", { moderacion: true }, () => { throw new Error("a propósito"); }) },
  });
  const error = console.error;
  console.error = () => {};
  try {
    assert.deepEqual(await decir(".eco hola"), ["eco:hola:1"]);
    assert.deepEqual(vistos.splice(0), ["links", "roto", "memoria", "comun", "charla"]);
    assert.deepEqual(await decir(".eco http://x"), []);
    assert.deepEqual(vistos.splice(0), ["links", "roto", "memoria"]);
  } finally {
    console.error = error;
  }
});

test("core: a quién le falta un permiso se le dice una vez, y solo si ningún otro plugin del comando corrió", async () => {
  const quien = {};
  const corrio = [];
  const p = (nombre, extra) => ({ cmd: ["x"], run: async () => void corrio.push(nombre), ...extra });
  const { decir, registro } = bot({ quienEs: () => quien, plugins: { a: p("a", { onlyAdmin: true }), b: p("b", { onlyOwner: true }) } });
  assert.deepEqual(await decir(".x"), ["solo admins"]);
  quien.isOwner = true;
  assert.deepEqual(await decir(".x"), []);
  assert.deepEqual(corrio, ["b"]);
  registro.plugins = { c: p("c", { botAdmin: true }), d: p("d", { onlyGroup: true }) };
  assert.deepEqual(await decir(".x", { isGroup: false }), ["no soy admin"]);
});

test("core: antes de decir que el bot no es admin, le pregunta a la red, y la respuesta vale para el plugin que sigue", async () => {
  let preguntas = 0;
  const corrio = [];
  const { decir } = bot({ transporte: { botEsAdmin: async () => (preguntas++, true) }, plugins: Object.fromEntries(["a", "b"].map((n) => [n, { cmd: ["x"], botAdmin: true, run: async () => void corrio.push(n) }])) });
  assert.deepEqual(await decir(".x"), []);
  assert.deepEqual([corrio, preguntas], [["a", "b"], 1]);
});

test("core: una política frena un plugin y dice por qué; un paso corta el mensaje; el uso se cuenta una vez y antes de correr", async () => {
  const usos = [];
  const { decir } = bot({
    plugins: { juego: { cmd: ["jugar"], juego: true, run: async () => void usos.push("corrió") }, otro: { cmd: ["jugar"], run: async () => void usos.push("corrió el otro") }, solo: { cmd: ["solo"], juego: true, run: async () => {} } },
    politicas: [(plugin, { client, m }) => (plugin.juego ? () => client.sendText(m.chat, "juegos apagados") : null)],
    pasos: { alLlegar: [({ m }) => (m.sender === "callado" ? CORTAR : undefined)], conComando: [async ({ command }) => (command === "solo" && usos.includes("bloqueado") ? CORTAR : undefined)] },
    al: { correr: ({ command }) => usos.push(`uso de ${command}`) },
  });
  assert.deepEqual(await decir(".jugar"), []);
  assert.deepEqual(usos.splice(0), ["uso de jugar", "corrió el otro"]);
  assert.deepEqual(await decir(".solo"), ["juegos apagados"]);
  assert.deepEqual(await decir(".jugar", { sender: "callado" }), []);
  usos.push("bloqueado");
  assert.deepEqual(await decir(".solo"), []);
});

test("core: lo que llega tarde, o un comando de cuando el bot estaba apagado, no corre", async () => {
  const descartados = [];
  const { decir } = bot({ plugins: { eco }, transporte: { atraso: (m) => m.hace || 0, deAntes: (m) => Boolean(m.viejo) }, al: { descartar: ({ m }) => void descartados.push(m.text) } });
  assert.deepEqual(await decir(".eco a", { hace: 61 }), []);
  assert.deepEqual(await decir(".eco b", { viejo: true }), []);
  assert.deepEqual(await decir(".eco c", { hace: 60 }), ["eco:c:1"]);
  assert.deepEqual(descartados, [".eco a", ".eco b"]);
});

// A bot with every option in use, where each says what it did; one of them (cual) can be changed for another.
const tarde = (hacer) => async (...a) => (await new Promise((r) => setTimeout(r, 2)), hacer(...a));
function botCompleto(cual, cambiar) {
  const dice = (texto) => async (m, c) => c.client.sendText(m.chat, texto(c));
  const piezas = {
    recibir: () => {},
    descartar: ({ client, m }) => client.sendText(m.chat, "llegó tarde"),
    datosDe: () => ({ saldo: 5 }),
    quienEs: () => ({ isAdmin: true }),
    hooksDe: (c, hooks) => hooks.filter((p) => !p.ajeno),
    buscarAfuera: ({ command }) => (command === "afuera" ? { run: dice(() => "el de afuera") } : null),
    pluginsPara: (c, candidatos) => candidatos.filter((p) => !p.apagado),
    correr: ({ client, m, command }) => client.sendText(m.chat, `uso de ${command}`),
    noExiste: ({ client, m, command }) => client.sendText(m.chat, `no existe ${command}`),
  };
  if (cual) piezas[cual] = cambiar(piezas[cual]);
  const { recibir, descartar, correr, noExiste, ...resto } = piezas;
  return bot({
    plugins: {
      saldo: { cmd: ["saldo"], onlyAdmin: true, run: dice((c) => `saldo ${c.saldo}`) },
      otro: { cmd: ["saldo"], run: dice(() => "el otro") },
      apagado: { cmd: ["saldo"], apagado: true, run: dice(() => "el apagado") },
      hook: { before: dice((c) => `hook de ${c.saldo}`) },
      ajeno: { ajeno: true, before: dice(() => "el ajeno") },
    },
    transporte: { recibir, atraso: (m) => m.hace || 0, deAntes: (m) => Boolean(m.viejo) },
    al: { descartar, correr, noExiste },
    ...resto,
  });
}

// A promise taken for what it brings was lost without a word: no data, no hooks, every command said not to exist.
test("core: lo que contesta con una promesa vale igual que al momento", async () => {
  const alMomento = [
    [".saldo", ["hook de 5", "uso de saldo", "saldo 5", "el otro"]],
    [".afuera", ["hook de 5", "uso de afuera", "el de afuera"]],
    [".nada", ["hook de 5", "no existe nada"]],
    [".saldo", ["llegó tarde"], { hace: 99 }],
    [".saldo", ["llegó tarde"], { viejo: true }],
  ];
  for (const cual of [null, "descartar", "datosDe", "quienEs", "hooksDe", "buscarAfuera", "pluginsPara", "correr", "noExiste"]) {
    const { decir } = botCompleto(cual, tarde);
    for (const [escrito, esperado, extra] of alMomento) assert.deepEqual(await decir(escrito, extra), esperado, `${cual}: ${escrito}`);
  }
});

// A promise that fails with nobody to catch it takes the process down.
test("core: falle lo que falle, al momento o después, el mensaje se frena ahí, queda anotado y atender termina bien", async (t) => {
  const errores = t.mock.method(console, "error", () => {}).mock;
  const falla = () => () => { throw new Error("se cayó la base"); };
  const fallaTarde = () => tarde(falla());
  const casos = [
    // What fails, what was written, and what had been done by then.
    ["recibir", ".saldo", [], {}, [falla]],
    ["descartar", ".saldo", [], { hace: 99 }],
    ["descartar", ".saldo", [], { viejo: true }],
    ["datosDe", ".saldo", []],
    ["quienEs", ".saldo", []],
    ["hooksDe", ".saldo", []],
    ["buscarAfuera", ".afuera", ["hook de 5"]],
    ["pluginsPara", ".saldo", ["hook de 5"]],
    ["correr", ".saldo", ["hook de 5"]],
    ["noExiste", ".nada", ["hook de 5"]],
  ];
  for (const [cual, escrito, hecho, extra, maneras = [falla, fallaTarde]] of casos) {
    for (const cambiar of maneras) {
      errores.resetCalls();
      assert.deepEqual(await botCompleto(cual, cambiar).decir(escrito, extra), hecho, cual);
      await new Promise((r) => setTimeout(r, 5)); // one that nobody waits for fails later, and the test with it
      assert.deepEqual(errores.calls.map((x) => x.arguments[0].message), ["se cayó la base"], cual);
    }
  }
});

test("core: sin nada que esperar, los pasos de un mensaje van de corrido, sin el de otro chat en el medio", async () => {
  const visto = [];
  const anota = (que, dicho) => (c) => (visto.push(`${c.m.chat} ${que}`), dicho);
  const pasos = Object.fromEntries(["alLlegar", "conDatos", "conPermisos", "trasModeracion", "antesDelComando", "conComando"].map((etapa) => [etapa, [anota(etapa)]]));
  const { decir } = bot({
    pasos,
    plugins: { eco: { cmd: ["eco"], run: async (m) => void visto.push(`${m.chat} run`) } },
    datosDe: anota("datosDe", {}),
    hooksDe: anota("hooksDe", []),
    buscarAfuera: anota("buscarAfuera", null),
    pluginsPara: (c, plugins) => anota("pluginsPara", plugins)(c),
    al: { correr: anota("correr"), noExiste: anota("noExiste") },
  });
  // What goes in one go, between one wait and the next: for who they are there, and for who may run the plugin.
  const deCorrido = async (escrito, ...tandas) => {
    await Promise.all(["uno", "dos"].map((chat) => decir(escrito, { chat })));
    assert.deepEqual(visto.splice(0), tandas.flatMap((tanda) => ["uno", "dos"].flatMap((chat) => tanda.map((que) => `${chat} ${que}`))), escrito);
  };
  const llega = ["alLlegar", "datosDe", "conDatos"];
  const sigue = ["conPermisos", "hooksDe", "trasModeracion", "antesDelComando"];
  await deCorrido(".nada", llega, [...sigue, "buscarAfuera", "pluginsPara", "conComando", "noExiste"]);
  await deCorrido(".eco", llega, [...sigue, "pluginsPara", "conComando"], ["correr", "run"]);
});

// plugin.estado: what it keeps between one message and the next, its hook's and its command's the same.
test("core: un plugin recibe con cada mensaje lo que guarda, lo suyo y nada más, y el que no guarda nada no recibe nada", async () => {
  const recibido = [];
  const guarda = (nombre) => ({
    cmd: [nombre],
    estado: () => ({ de: nombre, vistos: 0 }),
    before: async (m, { estado }) => void estado.vistos++,
    run: async (m, { estado }) => void recibido.push({ ...estado }),
  });
  const { decir, registro } = bot({ plugins: { a: guarda("a"), b: guarda("b"), nada: { cmd: ["nada"], run: async (m, c) => void recibido.push("estado" in c) } } });
  for (const texto of [".a", "hola", ".b", ".nada"]) await decir(texto);
  assert.deepEqual(recibido, [{ de: "a", vistos: 1 }, { de: "b", vistos: 3 }, false]);
  assert.equal(registro.estadoDe("a", () => "otro").vistos, 4, "está en el registro, con el nombre del plugin");
});

// A hook that takes long, and the plugin after it saved meanwhile.
test("core: un plugin que se recarga a mitad de un mensaje sigue con lo que guardaba", async () => {
  const vistos = [];
  const version = (n) => ({ cmd: ["cuenta"], estado: () => ({ veces: 0 }), before: async (m, { estado }) => void vistos.push([`v${n}`, ++estado.veces]), run: async (m, { estado }) => void vistos.push([`comando v${n}`, ++estado.veces]) });
  const { decir, registro } = bot({ plugins: { lento: { before: async () => void (registro.plugins.cuenta = version(2)) }, cuenta: version(1) } });
  await decir("hola");
  await decir(".cuenta");
  assert.deepEqual(vistos, [["v1", 1], ["v2", 2], ["comando v2", 3]]);
});

test("core: si lo que guarda un plugin no se puede armar, los demás siguen; y uno de afuera no guarda nada", async () => {
  const errores = [];
  const error = console.error;
  console.error = (...partes) => errores.push(partes.map((p) => p?.message || p).join(" "));
  try {
    const corrio = [];
    const roto = { estado: () => { throw new Error("no pude"); }, before: async () => void corrio.push("roto") };
    const deAfuera = { estado: () => ({}), run: async (m, c) => void corrio.push(["afuera", "estado" in c]) };
    const { decir } = bot({ plugins: { roto, sano: { before: async () => void corrio.push("sano") }, eco }, buscarAfuera: ({ command }) => (command === "app" ? deAfuera : null) });
    assert.deepEqual(await decir(".eco hola"), ["eco:hola:1"]);
    await decir(".app");
    assert.deepEqual(corrio, ["sano", "sano", ["afuera", false]]);
    assert.deepEqual(errores, ["[hooks] ERROR: no pude", "[hooks] ERROR: no pude"]);
  } finally {
    console.error = error;
  }
});

// Left out without a word, the steps of a stage with a typo are the ones that keep the muted and the banned quiet.
test("core: un nombre que no conoce no deja armar el bot, y dice cuáles son", () => {
  const registro = crearRegistro();
  assert.throws(() => crearDespachador({ registro, pasos: { conPermiso: [] } }), /no conoce «conPermiso» en pasos\. Lo que recibe: alLlegar, conDatos, conPermisos,/);
  assert.throws(() => crearDespachador({ registro, politica: [] }), /no conoce «politica» en sus opciones/);
  assert.throws(() => crearDespachador({ registro, transporte: { atrasos() {} } }), /«atrasos» en transporte/);
  assert.throws(() => crearDespachador({ registro, al: { correrlo() {} } }), /«correrlo» en al/);
});

test("core: un permiso sin su texto frena igual, callado", async () => {
  let corrio = false;
  const { decir } = bot({ textos: {}, plugins: { x: { cmd: ["x"], onlyAdmin: true, run: async () => void (corrio = true) } } });
  assert.deepEqual([await decir(".x"), corrio], [[], false]);
});

// As another bot has it: under node_modules, by its name, with no other package there.
test("core: instalado como paquete, arma un bot, y adentro se entra solo por la puerta", (t) => {
  const raiz = path.join(import.meta.dirname, "..");
  const { name } = JSON.parse(fs.readFileSync(path.join(raiz, "package.json"), "utf8"));
  const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), "core-solo-"));
  t.after(() => fs.rmSync(carpeta, { recursive: true, force: true }));
  const instalado = path.join(carpeta, "node_modules", name);
  fs.mkdirSync(instalado, { recursive: true });
  for (const f of fs.readdirSync(raiz).filter((f) => f === "package.json" || f.endsWith(".js"))) fs.copyFileSync(path.join(raiz, f), path.join(instalado, f));
  fs.writeFileSync(path.join(carpeta, "bot.mjs"), `import { crearRegistro, crearDespachador } from "${name}";
const registro = crearRegistro(); registro.plugins.hola = { cmd: ["hola"], run: async (m, { client }) => client.sendText(m.chat, "¡Hola!") };
await crearDespachador({ registro })({ sendText: async (chat, t) => console.log(t) }, { chat: "x", sender: "ana", text: ".hola" });
await import("${name}/despachador.js").catch((e) => console.log(e.code));`);
  assert.equal(execFileSync(process.execPath, ["bot.mjs"], { cwd: carpeta, encoding: "utf8" }).trim(), "¡Hola!\nERR_PACKAGE_PATH_NOT_EXPORTED");
});
