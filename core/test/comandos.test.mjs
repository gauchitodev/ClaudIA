import { test } from "node:test";
import assert from "node:assert/strict";
import { parsearComando, esComando, pareceComando, comandosDelPlugin, nombresDelComando, agruparPor, leerEntero, leerInterruptor, limpiarPalabra, normalizarComando } from "../index.js";

// The reader of commands: a text and the plugins, and nothing else.

const plugins = { menu: { cmd: ["menu", "ayuda"] }, genero: { cmd: ["genero", "setgenero", "generos"], comandos: [["genero", "setgenero"], ["generos"]] } };
const leer = (texto) => parsearComando(texto, { plugins });

test("comandos: el nombre, las palabras y el texto como se escribió", () => {
  assert.deepEqual(leer(".Menú!  uno   dos\ntres "), { prefijo: ".", comando: "menu", args: ["uno", "dos", "tres"], texto: "uno dos tres", textoCompleto: "uno   dos\ntres" });
  assert.equal(leer("/menu").prefijo, "/");
  for (const charla of ["hola", "...pero bueno", ".\nhola", " .menu", ". hola", "", null]) assert.equal(leer(charla), null, JSON.stringify(charla));
  assert.equal(leer(". menu").comando, "menu", "separado del punto, solo si algún plugin lo tiene");
  assert.equal(parsearComando("!menu", { prefijos: ["!"] }).comando, "menu", "con los prefijos del bot");
});

test("comandos: qué es un comando y qué es charla", () => {
  const es = (texto) => esComando(texto, { plugins });
  for (const texto of [".menu", ".loquesea", "@menu"]) assert.equal(es(texto), true, texto);
  for (const texto of ["@ana vení", ".5 kilos", ".jaja😂", "menu"]) assert.equal(es(texto), false, texto);
  assert.deepEqual(["menu", "18", "foo_bar"].map(pareceComando), [true, false, false]);
});

test("comandos: los nombres que son un mismo comando", () => {
  assert.deepEqual(comandosDelPlugin(plugins.menu), [["menu", "ayuda"]]);
  assert.deepEqual(nombresDelComando("setgenero", plugins), ["genero", "setgenero"]);
  assert.deepEqual(nombresDelComando("generos", plugins), ["generos"]);
  assert.deepEqual(nombresDelComando("nadie", plugins), ["nadie"]);
  assert.deepEqual(agruparPor(["on", "prender", "off"], (n) => (n === "off" ? 0 : 1)), [["on", "prender"], ["off"]]);
});

test("comandos: los números, los interruptores y las palabras como los escribe la gente", () => {
  assert.deepEqual(["1000", "1.000", "10.000.000", "20."].map((t) => leerEntero(t)), [1000, 1000, 10000000, 20]);
  for (const t of ["1,000", "2.5", "1k", "1.0000", "-5", ""]) assert.equal(leerEntero(t), null, t);
  assert.equal(leerEntero("-5", { negativos: true }), -5);
  assert.deepEqual(["on", "Sí!", "OFF.", "no", "capaz"].map(leerInterruptor), [true, true, false, false, null]);
  assert.equal(limpiarPalabra(" Rojó! "), "rojo");
  assert.deepEqual([".Menú", "menu!", "/menu"].map((t) => normalizarComando(t)), ["menu", "menu", "menu"]);
});
