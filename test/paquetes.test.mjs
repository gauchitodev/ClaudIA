import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";
import { nodosQue } from "./helpers.mjs";
import { paquetesDesparejos, cualesNoCoinciden, avisoDePaquetes, revisarAlArrancar } from "../lib/paquetes.js";

// lib/paquetes.js: whether the installed packages are the ones package-lock.json asks for. Each test has a checkout of
// its own in a folder: a lock with the packages it asks for, and node_modules with the ones installed.

const BAILEYS = "node_modules/@whiskeysockets/baileys";

// A checkout in a folder of its own: what the lock asks for ({ place: { version, dev, optional, … } }), which of those
// are the bot's own dependencies, and what's installed ({ place: version }).
function checkout(t, { pide = {}, propios = [], instalados = {} } = {}) {
  const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), "claudia-test-paquetes-"));
  t.after(() => fs.rmSync(carpeta, { recursive: true, force: true }));
  const raiz = { name: "claudia-bot", version: "3.25.0", dependencies: Object.fromEntries(propios.map((nombre) => [nombre, "*"])) };
  fs.writeFileSync(path.join(carpeta, "package-lock.json"), JSON.stringify({ name: "claudia-bot", version: "3.25.0", lockfileVersion: 3, requires: true, packages: { "": raiz, ...pide } }, null, 2));
  for (const [lugar, version] of Object.entries(instalados)) {
    fs.mkdirSync(path.join(carpeta, lugar), { recursive: true });
    fs.writeFileSync(path.join(carpeta, lugar, "package.json"), JSON.stringify({ name: lugar.split("node_modules/").at(-1), version }));
  }
  return carpeta;
}

test("paquetes: con los instalados como los pide el lock, no hay ninguno desparejo", async (t) => {
  const carpeta = checkout(t, {
    pide: { [BAILEYS]: { version: "7.0.1" }, "node_modules/pino": { version: "10.3.1" } },
    propios: ["@whiskeysockets/baileys", "pino"],
    instalados: { [BAILEYS]: "7.0.1", "node_modules/pino": "10.3.1" },
  });
  assert.deepEqual(await paquetesDesparejos(carpeta), []);
});

// What happened on 2026-12-10: code from after 3.21, with the Baileys of before.
test("paquetes: el que tiene otra versión y el que falta, con lo que hay y lo que pide, los del bot primero", async (t) => {
  const carpeta = checkout(t, {
    pide: {
      "node_modules/zod": { version: "3.25.76" },
      [BAILEYS]: { version: "7.0.1" },
      "node_modules/cheerio": { version: "1.1.2" },
      "node_modules/abort-controller": { version: "3.0.0" },
      "node_modules/pino": { version: "10.3.1" },
    },
    propios: ["@whiskeysockets/baileys", "cheerio", "pino"],
    instalados: { [BAILEYS]: "7.0.0-rc14", "node_modules/pino": "10.3.1", "node_modules/abort-controller": "2.0.0" },
  });
  assert.deepEqual(await paquetesDesparejos(carpeta), [
    { nombre: "@whiskeysockets/baileys", instalado: "7.0.0-rc14", pide: "7.0.1" },
    { nombre: "cheerio", instalado: null, pide: "1.1.2" },
    { nombre: "abort-controller", instalado: "2.0.0", pide: "3.0.0" },
    { nombre: "zod", instalado: null, pide: "3.25.76" },
  ]);
});

test("paquetes: los de desarrollo no cuentan, ni un opcional o un peer que no está; si está con otra versión, sí", async (t) => {
  const carpeta = checkout(t, {
    pide: {
      "node_modules/eslint": { version: "10.0.0", dev: true },
      "node_modules/globals": { version: "17.0.0", dev: true },
      "node_modules/@img/sharp-darwin-arm64": { version: "0.34.5", optional: true, peer: true },
      "node_modules/@img/sharp-linux-x64": { version: "0.34.5", optional: true, peer: true },
      "node_modules/sharp": { version: "0.34.5", peer: true },
      "node_modules/@img/colour": { version: "1.0.0", peer: true },
      "node_modules/@esbuild/darwin-arm64": { version: "0.25.0", optional: true },
      "node_modules/fsevents": { version: "2.3.3", devOptional: true },
      "node_modules/local": { resolved: "../local", link: true },
    },
    instalados: { "node_modules/eslint": "9.0.0", "node_modules/@img/sharp-linux-x64": "0.33.0", "node_modules/@img/colour": "0.9.0" },
  });
  assert.deepEqual(await paquetesDesparejos(carpeta), [
    { nombre: "@img/colour", instalado: "0.9.0", pide: "1.0.0" },
    { nombre: "@img/sharp-linux-x64", instalado: "0.33.0", pide: "0.34.5" },
  ]);
});

test("paquetes: también los que van dentro de otro paquete, por su nombre, y el que se llama como uno del bot no es el del bot", async (t) => {
  const carpeta = checkout(t, {
    pide: {
      "node_modules/jimp": { version: "1.6.0" },
      "node_modules/jimp/node_modules/@jimp/core": { version: "1.6.0" },
      "node_modules/pino": { version: "10.3.1" },
      "node_modules/thread-stream/node_modules/pino": { version: "9.0.0" },
    },
    propios: ["jimp", "pino"],
    instalados: { "node_modules/jimp": "1.6.0", "node_modules/jimp/node_modules/@jimp/core": "1.5.0", "node_modules/pino": "10.3.1", "node_modules/thread-stream/node_modules/pino": "8.0.0" },
  });
  assert.deepEqual(await paquetesDesparejos(carpeta), [
    { nombre: "@jimp/core", instalado: "1.5.0", pide: "1.6.0" },
    { nombre: "pino", instalado: "8.0.0", pide: "9.0.0" },
  ]);
});

test("paquetes: sin node_modules, falta cada uno", async (t) => {
  const carpeta = checkout(t, { pide: { [BAILEYS]: { version: "7.0.1" }, "node_modules/eslint": { version: "10.0.0", dev: true } }, propios: ["@whiskeysockets/baileys"] });
  assert.deepEqual(await paquetesDesparejos(carpeta), [{ nombre: "@whiskeysockets/baileys", instalado: null, pide: "7.0.1" }]);
});

test("paquetes: sin package-lock.json, con uno que no se puede leer o sin lista de paquetes, no se sabe", async (t) => {
  const carpeta = checkout(t, { pide: { [BAILEYS]: { version: "7.0.1" } } });
  const lock = path.join(carpeta, "package-lock.json");
  fs.rmSync(lock);
  assert.equal(await paquetesDesparejos(carpeta), null);
  fs.writeFileSync(lock, "{");
  assert.equal(await paquetesDesparejos(carpeta), null);
  fs.writeFileSync(lock, JSON.stringify({ name: "claudia-bot", lockfileVersion: 1, dependencies: { pino: { version: "10.3.1" } } }));
  assert.equal(await paquetesDesparejos(carpeta), null);
});

test("paquetes: cómo se dicen: cada uno con lo que hay y lo que pide, y de más de tres, cuántos más", () => {
  const baileys = { nombre: "@whiskeysockets/baileys", instalado: "7.0.0-rc14", pide: "7.0.1" };
  const cheerio = { nombre: "cheerio", instalado: null, pide: "1.1.2" };
  const pino = { nombre: "pino", instalado: "9.0.0", pide: "10.3.1" };
  const zod = { nombre: "zod", instalado: null, pide: "3.25.76" };
  assert.equal(cualesNoCoinciden([baileys]), "@whiskeysockets/baileys 7.0.0-rc14 en vez de 7.0.1");
  assert.equal(cualesNoCoinciden([baileys, cheerio]), "@whiskeysockets/baileys 7.0.0-rc14 en vez de 7.0.1 y cheerio 1.1.2 sin instalar");
  assert.equal(cualesNoCoinciden([baileys, cheerio, pino]), "@whiskeysockets/baileys 7.0.0-rc14 en vez de 7.0.1, cheerio 1.1.2 sin instalar y pino 9.0.0 en vez de 10.3.1");
  assert.equal(cualesNoCoinciden([baileys, cheerio, pino, zod]), "@whiskeysockets/baileys 7.0.0-rc14 en vez de 7.0.1, cheerio 1.1.2 sin instalar, pino 9.0.0 en vez de 10.3.1 y 1 más");
  assert.equal(
    avisoDePaquetes([baileys]),
    "Mis paquetes no son los que pide package-lock.json: @whiskeysockets/baileys 7.0.0-rc14 en vez de 7.0.1. Pasa cuando el código se actualiza sin npm ci: con .actualizar los instalo, y a mano es npm ci (README, «Actualizar»).",
  );
});

test("paquetes: al arrancar, lo dice en el registro solo cuando no coinciden", async (t) => {
  const avisos = [];
  const avisar = console.warn;
  console.warn = (...a) => avisos.push(a.join(" "));
  t.after(() => (console.warn = avisar));
  const carpeta = checkout(t, { pide: { [BAILEYS]: { version: "7.0.1" } }, propios: ["@whiskeysockets/baileys"], instalados: { [BAILEYS]: "7.0.0-rc14" } });
  assert.deepEqual(await revisarAlArrancar(carpeta), [{ nombre: "@whiskeysockets/baileys", instalado: "7.0.0-rc14", pide: "7.0.1" }]);
  assert.deepEqual(avisos, ["⚠️ Mis paquetes no son los que pide package-lock.json: @whiskeysockets/baileys 7.0.0-rc14 en vez de 7.0.1. Pasa cuando el código se actualiza sin npm ci: con .actualizar los instalo, y a mano es npm ci (README, «Actualizar»)."]);
  fs.writeFileSync(path.join(carpeta, BAILEYS, "package.json"), JSON.stringify({ name: "@whiskeysockets/baileys", version: "7.0.1" }));
  assert.deepEqual(await revisarAlArrancar(carpeta), []);
  fs.rmSync(path.join(carpeta, "package-lock.json"));
  assert.equal(await revisarAlArrancar(carpeta), null);
  assert.equal(avisos.length, 1, "ni con los del lock ni sin lock dice nada");
});

test("paquetes: main.js los revisa al arrancar, una vez, antes de conectarse", async () => {
  const main = fs.readFileSync(fileURLToPath(new URL("../main.js", import.meta.url)), "utf8");
  assert.equal((await nodosQue('Program > ExpressionStatement > CallExpression[callee.name="revisarAlArrancar"]', main)).length, 1);
  assert.equal((await nodosQue('CallExpression[callee.name="revisarAlArrancar"]', main)).length, 1);
});
