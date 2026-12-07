import { test, before, afterEach } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import fs from "fs";
import os from "os";
import path from "path";
import { spawnSync } from "child_process";
import { pathToFileURL } from "url";
import { copiarSupervisor } from "./helpers.mjs";

// The log outlives a restart of main.js (lib/relevo-registro.js): main.js sends start-process.js each line as it keeps
// it (lib/registro.js), and the one that starts next gets the earlier ones back, with a line of the supervisor's about
// how the one before ended. Here the channel between the two is a fake that serializes what goes through it, as the
// real one does; the last tests fork for real.

const RAIZ = path.join(import.meta.dirname, "..");
const DIA = new Date(2026, 11, 7, 14, 2, 13);
const errorReal = console.error;
let R, RR, bytesReal, esperaReal;

before(async () => {
  R = await import("../lib/registro.js");
  RR = await import("../lib/relevo-registro.js");
  bytesReal = RR.RELEVO_REGISTRO.BYTES;
  esperaReal = RR.RELEVO_REGISTRO.ESPERA_MS;
});
afterEach(() => {
  R._olvidar();
  RR.RELEVO_REGISTRO.BYTES = bytesReal;
  RR.RELEVO_REGISTRO.ESPERA_MS = esperaReal;
  console.error = errorReal;
});

// main.js's end of the channel, with the supervisor's (trabajador) at the other end, or nobody.
function canal(trabajador) {
  const oyentes = new Set();
  const enviados = [];
  return {
    enviados,
    oyentes,
    enviar: (mensaje) => {
      const viaje = JSON.parse(JSON.stringify(mensaje));
      enviados.push(viaje);
      trabajador?.atender(viaje, (respuesta) => setImmediate(() => oyentes.forEach((f) => f(JSON.parse(JSON.stringify(respuesta))))));
    },
    escuchar: (f) => oyentes.add(f),
    dejar: (f) => oyentes.delete(f),
  };
}

const consolaFalsa = () => ({ log: () => {}, warn: () => {}, error: () => {} });
// A main.js that starts: its console kept, talking to that end of the channel.
function arranca(trabajador) {
  const consola = consolaFalsa();
  const c = canal(trabajador);
  const proceso = new EventEmitter();
  const recuperadas = R.instalarRegistro(consola, { canal: c, proceso });
  return { consola, canal: c, proceso, recuperadas };
}
// What a line says, without when.
const dice = (linea) => linea.slice(15);

test("registro: una línea pesa lo que pesa en el JSON que va a la colmena, y las de un registro suman lo que pesa entero", () => {
  const lineas = ["07/12 14:02:13   simple", 'con "comillas" y \\ barra', "ñandú, ü y 🐝", "con\ttab", `y un ${String.fromCharCode(1)} de control`];
  assert.equal(RR.pesoDeLinea("simple"), 8);
  assert.equal(RR.pesoDeLinea("ñ"), 4, "dos bytes, y las comillas");
  assert.equal(RR.pesoDeLinea("🐝"), 6);
  assert.equal(RR.pesoDeLinea('"'), 4, "escapada");
  const suma = lineas.reduce((n, l) => n + RR.pesoDeLinea(l), 0);
  assert.equal(suma, Buffer.byteLength(JSON.stringify({ text: lineas.join("\n") })) - Buffer.byteLength('{"text":}'));
});

test("registro: guarda lo más nuevo que entra en BYTES, por lo que pesa y no por cuántas líneas son", () => {
  RR.RELEVO_REGISTRO.BYTES = 1000;
  for (let i = 1; i <= 20; i++) R.anotarEnRegistro(" ", [`línea ${String(i).padStart(2, "0")} ${"x".repeat(40)}`], DIA);
  const pesa = (lineas) => lineas.reduce((n, l) => n + RR.pesoDeLinea(l), 0);
  const quedan = R.ultimasLineas();
  assert.ok(pesa(quedan) <= 1000, `${pesa(quedan)} bytes`);
  assert.ok(pesa(quedan) + RR.pesoDeLinea(`07/12 14:02:13   línea 00 ${"x".repeat(40)}`) > 1000, "no deja lugar sin usar");
  assert.equal(dice(quedan.at(-1)), `  línea 20 ${"x".repeat(40)}`);
  assert.equal(dice(quedan[0]), `  línea ${String(21 - quedan.length).padStart(2, "0")} ${"x".repeat(40)}`);
  // An emoji weighs more than a letter: fewer such lines fit.
  R._olvidar();
  for (let i = 1; i <= 20; i++) R.anotarEnRegistro(" ", [`línea ${String(i).padStart(2, "0")} ${"🐝".repeat(20)}`], DIA);
  assert.ok(R.ultimasLineas().length < quedan.length);
  assert.ok(pesa(R.ultimasLineas()) <= 1000);
  assert.deepEqual(R.ultimasLineas(2), R.ultimasLineas().slice(-2));
  // What weighs just what fits, stays.
  R._olvidar();
  const una = `07/12 14:02:13   ${"z".repeat(30)}`;
  RR.RELEVO_REGISTRO.BYTES = 3 * RR.pesoDeLinea(una);
  for (let i = 0; i < 4; i++) R.anotarEnRegistro(" ", ["z".repeat(30)], DIA);
  assert.deepEqual(R.ultimasLineas(), [una, una, una]);
});

test("registro: una línea larga se corta en LARGO sin dejar medio emoji, y de un error va la traza entera", () => {
  const larga = `${"x".repeat(R.REGISTRO.LARGO - 1)}🐝${"y".repeat(10)}`;
  R.anotarEnRegistro(" ", [larga], DIA);
  const [cortada] = R.ultimasLineas();
  assert.ok(cortada.isWellFormed(), "sin la mitad del emoji");
  assert.equal(dice(cortada), `  ${"x".repeat(R.REGISTRO.LARGO - 1)}${String.fromCharCode(0xfffd)}…`);
  R.anotarEnRegistro(" ", [`${"z".repeat(R.REGISTRO.LARGO)}`], DIA);
  assert.equal(dice(R.ultimasLineas(1)[0]), `  ${"z".repeat(R.REGISTRO.LARGO)}`, "la que entra justa no se corta");

  R._olvidar();
  const hondo = new Error("hondo");
  hondo.stack = ["Error: hondo", ...Array.from({ length: 20 }, (_, i) => `    at paso${i} (lib/algo.js:${i + 1}:5)`)].join("\n");
  R.anotarEnRegistro("E", ["falló:", hondo], DIA);
  const lineas = R.ultimasLineas().map(dice);
  assert.equal(lineas.length, 21);
  assert.equal(lineas[0], "E falló: Error: hondo");
  assert.equal(lineas.at(-1), "E     at paso19 (lib/algo.js:20:5)");
});

test("registro: el error que tira el proceso queda, con su traza, y va al supervisor", () => {
  const main = arranca(null);
  const error = new Error("se cayó");
  error.stack = "Error: se cayó\n    at algo (lib/algo.js:1:1)";
  main.proceso.emit("uncaughtExceptionMonitor", error, "uncaughtException");
  main.proceso.emit("uncaughtExceptionMonitor", "una cadena", "unhandledRejection");
  assert.deepEqual(R.ultimasLineas().map((l) => l.slice(15)), [
    "E Un error que nadie atrapó tira el proceso: Error: se cayó",
    "E     at algo (lib/algo.js:1:1)",
    "E Una promesa rechazada que nadie atrapó tira el proceso: una cadena",
  ]);
  const mandadas = main.canal.enviados.filter((m) => m.tipo === "registro:lineas").flatMap((m) => m.lineas);
  assert.deepEqual(mandadas, R.ultimasLineas());
  R._olvidar();
  assert.equal(main.proceso.listenerCount("uncaughtExceptionMonitor"), 0);
  // Started over, it tells that supervisor nothing more.
  const antes = main.canal.enviados.length;
  R.anotarEnRegistro(" ", ["después"], DIA);
  assert.equal(main.canal.enviados.length, antes);
});

test("registro: main.js le manda cada línea al supervisor y al volver tiene las de antes, con cómo terminó, antes que las suyas", async () => {
  const copia = RR.crearCopiaDelRegistro();
  const t1 = copia.trabajadorNuevo();
  const primero = arranca(t1);
  primero.consola.log("uno");
  primero.consola.warn("dos");
  assert.equal(await primero.recuperadas, 0, "el primero no tiene nada de antes");
  t1.termino({ codigo: 1, senal: null, esperaMs: 0 }, DIA);

  // The next main.js writes before the copy is back: what it wrote goes after it.
  R._olvidar();
  const t2 = copia.trabajadorNuevo();
  const segundo = arranca(t2);
  segundo.consola.log("tres");
  assert.equal(await segundo.recuperadas, 3);
  assert.deepEqual(R.ultimasLineas().map(dice), ["  uno", "W dos", "W [start-process] main.js terminó con el código 1: lo relanzo.", "  tres"]);
  assert.equal(R.ultimasLineas()[2].slice(0, 14), "07/12 14:02:13");
  assert.equal(segundo.canal.oyentes.size, 0, "nadie queda escuchando");
  // The copy has it all, in order, and the one after gets the two before it, each with how it ended.
  t2.termino({ codigo: null, senal: "SIGKILL", esperaMs: 4000 }, DIA);
  assert.deepEqual(copia.lineas().map(dice), ["  uno", "W dos", "W [start-process] main.js terminó con el código 1: lo relanzo.", "  tres", "W [start-process] main.js terminó por SIGKILL: lo relanzo en 4 s."]);
  R._olvidar();
  const tercero = arranca(copia.trabajadorNuevo());
  assert.equal(await tercero.recuperadas, 5);
});

test("registro: si el supervisor no contesta, main.js sigue sin esperarlo y no queda nadie escuchando", async () => {
  RR.RELEVO_REGISTRO.ESPERA_MS = 30;
  const main = arranca(null);
  main.consola.log("mientras tanto");
  assert.deepEqual(main.canal.enviados.map((m) => m.tipo), ["registro:pido", "registro:lineas"]);
  assert.equal(await main.recuperadas, 0);
  assert.equal(main.canal.oyentes.size, 0);
  assert.deepEqual(R.ultimasLineas().map(dice), ["  mientras tanto"]);
});

test("registro: una copia que llega rota no entra, ni una que llega después de empezar de nuevo", async () => {
  const roto = { atender: (m, responder) => m.tipo === "registro:pido" && responder({ tipo: "registro:copia", lineas: "no es una lista" }) };
  assert.equal(await arranca(roto).recuperadas, 0);
  assert.deepEqual(R.ultimasLineas(), []);
  R._olvidar();
  const mezclado = { atender: (m, responder) => m.tipo === "registro:pido" && responder({ tipo: "registro:copia", lineas: [7, "07/12 14:02:13   vale", null] }) };
  assert.equal(await arranca(mezclado).recuperadas, 1);
  assert.deepEqual(R.ultimasLineas(), ["07/12 14:02:13   vale"]);
  // Forgotten before the copy came (the tests do it): it doesn't land in the log that started over.
  R._olvidar();
  const tarde = arranca({ atender: (m, responder) => m.tipo === "registro:pido" && responder({ tipo: "registro:copia", lineas: ["07/12 14:02:13   de antes"] }) });
  R._olvidar();
  assert.equal(await tarde.recuperadas, 0);
  assert.deepEqual(R.ultimasLineas(), []);
});

test("registro: lo que manda un main.js que ya terminó va con lo suyo, antes de cómo terminó y antes del siguiente", () => {
  const copia = RR.crearCopiaDelRegistro();
  const t1 = copia.trabajadorNuevo();
  t1.atender({ tipo: "registro:lineas", lineas: ["a"] }, () => {});
  t1.termino({ codigo: 1, esperaMs: 0 }, DIA);
  const t2 = copia.trabajadorNuevo();
  t2.atender({ tipo: "registro:lineas", lineas: ["c"] }, () => {});
  // The error that took it down, come after the exit.
  t1.atender({ tipo: "registro:lineas", lineas: ["b"] }, () => {});
  assert.deepEqual(copia.lineas().map((l) => (l.length > 15 ? dice(l) : l)), ["a", "b", "W [start-process] main.js terminó con el código 1: lo relanzo.", "c"]);
  let copiaDe2;
  t2.atender({ tipo: "registro:pido" }, (r) => (copiaDe2 = r));
  assert.equal(copiaDe2.tipo, "registro:copia");
  assert.deepEqual(copiaDe2.lineas.slice(0, 2), ["a", "b"], "lo de antes que él, sin lo suyo");
  assert.equal(copiaDe2.lineas.length, 3);
});

test("registro: la copia guarda lo más nuevo que entra en BYTES, de todos los main.js, y uno que ya no está no agrega", () => {
  // 42 bytes each: two fit in 100.
  RR.RELEVO_REGISTRO.BYTES = 100;
  const linea = (n) => String(n).repeat(40);
  const copia = RR.crearCopiaDelRegistro();
  const t1 = copia.trabajadorNuevo();
  t1.atender({ tipo: "registro:lineas", lineas: [linea(1), linea(2)] }, () => {});
  const t2 = copia.trabajadorNuevo();
  t2.atender({ tipo: "registro:lineas", lineas: [linea(3)] }, () => {});
  assert.deepEqual(copia.lineas(), [linea(2), linea(3)], "la más vieja se va primero");
  t2.atender({ tipo: "registro:lineas", lineas: [linea(4)] }, () => {});
  assert.deepEqual(copia.lineas(), [linea(3), linea(4)]);
  // Empty, the first one is still in its place: what it sends late goes there, before the second's.
  t1.atender({ tipo: "registro:lineas", lineas: ["tarde"] }, () => {});
  assert.deepEqual(copia.lineas(), ["tarde", linea(3), linea(4)]);
  t2.atender({ tipo: "registro:lineas", lineas: [linea(5)] }, () => {});
  assert.deepEqual(copia.lineas(), [linea(4), linea(5)]);
  // Gone now: what it says, or how it ended, goes nowhere and weighs nothing. 84 bytes: 16 more fit, and no more.
  t1.atender({ tipo: "registro:lineas", lineas: ["más tarde"] }, () => {});
  t1.termino({ codigo: 1 }, DIA);
  t2.atender({ tipo: "registro:lineas", lineas: ["x".repeat(14)] }, () => {});
  assert.deepEqual(copia.lineas(), [linea(4), linea(5), "x".repeat(14)]);
  assert.equal(copia.lineas().reduce((n, l) => n + RR.pesoDeLinea(l), 0), 100);
  // And a request for the copy that comes late from it gets nothing: what came before it went first, and what came
  // after isn't its.
  copia.trabajadorNuevo();
  let respuesta = null;
  t1.atender({ tipo: "registro:pido" }, (m) => (respuesta = m));
  assert.deepEqual(respuesta, { tipo: "registro:copia", lineas: [] });
});

test("registro: de un main.js que terminó, cuando no quedan sus líneas se va cómo terminó, y después él", () => {
  const cierre = "07/12 14:02:13 W [start-process] main.js terminó con el código 1: lo relanzo.";
  const linea = (n) => String(n).repeat(40);
  // Its line, how it ended and one more fit, and no more.
  RR.RELEVO_REGISTRO.BYTES = 2 * RR.pesoDeLinea(linea(1)) + RR.pesoDeLinea(cierre);
  const copia = RR.crearCopiaDelRegistro();
  const t1 = copia.trabajadorNuevo();
  t1.atender({ tipo: "registro:lineas", lineas: [linea(1)] }, () => {});
  t1.termino({ codigo: 1 }, DIA);
  const t2 = copia.trabajadorNuevo();
  t2.atender({ tipo: "registro:lineas", lineas: [linea(2)] }, () => {});
  assert.deepEqual(copia.lineas(), [linea(1), cierre, linea(2)]);
  t2.atender({ tipo: "registro:lineas", lineas: [linea(3)] }, () => {});
  assert.deepEqual(copia.lineas(), [cierre, linea(2), linea(3)]);
  t2.atender({ tipo: "registro:lineas", lineas: [linea(4)] }, () => {});
  assert.deepEqual(copia.lineas(), [linea(2), linea(3), linea(4)]);
  // The supervisor's line weighs like any other.
  t2.termino({ codigo: 1 }, DIA);
  assert.deepEqual(copia.lineas(), [linea(3), linea(4), cierre]);
});

test("registro: nada de lo que mande un main.js tira al supervisor", () => {
  const dichos = [];
  console.error = (...a) => dichos.push(a.join(" "));
  const copia = RR.crearCopiaDelRegistro();
  const t = copia.trabajadorNuevo();
  for (const roto of [null, "basura", 7, { tipo: "registro:lineas" }, { tipo: "registro:lineas", lineas: "no" }, { tipo: "registro:lineas", lineas: [1, null, {}, "vale"] }]) t.atender(roto, () => assert.fail("no se contesta"));
  assert.deepEqual(copia.lineas(), ["vale"]);
  const falla = () => {
    throw new Error("canal cerrado");
  };
  t.atender({ tipo: "registro:pido" }, falla);
  t.atender({ tipo: "registro:pido" }, falla);
  assert.deepEqual(dichos, ["[registro] el supervisor no pudo atender a main.js: canal cerrado"], "una vez");
});

test("registro: start-process.js tiene el mismo reloj que main.js, para que su línea vaya entre las otras", () => {
  const zona = (archivo) => /process\.env\.TZ \|\|= "([^"]+)";/.exec(fs.readFileSync(path.join(RAIZ, archivo), "utf8"))?.[1];
  assert.ok(zona("arranque.js"));
  assert.equal(zona("start-process.js"), zona("arranque.js"));
});

test("registro: con start-process.js de verdad, el que arranca después tiene el error que tiró al anterior y cómo terminó", () => {
  // A copy of the supervisor in a temp folder, with a main.js that the first time writes a line and dies of an error
  // nobody caught, and the second time writes down what it got back. lib/registro.js is the repo's.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "claudia-test-registro-"));
  try {
    copiarSupervisor(dir);
    fs.writeFileSync(
      path.join(dir, "main.js"),
      `import fs from "fs";
import { instalarRegistro, ultimasLineas } from ${JSON.stringify(pathToFileURL(path.join(RAIZ, "lib/registro.js")).href)};
const marca = new URL("./ya-arranco", import.meta.url);
const recuperadas = await instalarRegistro();
if (!fs.existsSync(marca)) {
  fs.writeFileSync(marca, "");
  console.log("la primera vez");
  setTimeout(() => {
    throw new Error("me caigo a propósito");
  }, 100);
} else {
  console.log("la segunda vez");
  fs.writeFileSync(new URL("./resultado.json", import.meta.url), JSON.stringify({ recuperadas, lineas: ultimasLineas() }));
  process.exit(0);
}
`,
    );
    const { TZ: _, ...sinTZ } = process.env;
    spawnSync(process.execPath, ["start-process.js"], { cwd: dir, env: sinTZ, timeout: 15_000 });
    const { recuperadas, lineas } = JSON.parse(fs.readFileSync(path.join(dir, "resultado.json"), "utf8"));
    const dichas = lineas.map(dice);
    assert.equal(dichas[0], "  la primera vez");
    assert.equal(dichas[1], "E Un error que nadie atrapó tira el proceso: Error: me caigo a propósito");
    assert.match(dichas[2], /^E {5}at /, "con su traza");
    const cierre = dichas.findIndex((l) => l.startsWith("W [start-process]"));
    assert.equal(dichas[cierre], "W [start-process] main.js terminó con el código 1: lo relanzo en 1 s.");
    assert.equal(cierre, recuperadas - 1, "lo último de lo que volvió");
    assert.deepEqual(dichas.slice(cierre + 1), ["  la segunda vez"]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
