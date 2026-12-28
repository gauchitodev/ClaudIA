import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import toml from "@iarna/toml";
import { planDeConfig, planEn, escribirConfig } from "../lib/restaurar-config.js";

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const EJEMPLO = fs.readFileSync(path.join(RAIZ, "config.example.toml"), "utf8");
const POR_DEFECTO = toml.parse(EJEMPLO);
const SUYO = {
  numberBot: "59899000001",
  owners: ["59899000002", "+598 99 000 003"],
  geminiApiKey: 'con "comillas", \\ y $& $1',
  groqApiKey: "groq",
  openrouterApiKey: "openrouter",
  nvidiaApiKey: "nvidia",
  cerebrasApiKey: "cerebras",
};

// A folder with the example and these files, gone when the process ends.
function carpeta(archivos = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "claudia-restaurar-config-"));
  process.on("exit", () => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [nombre, texto] of Object.entries({ "config.example.toml": EJEMPLO, ...archivos })) fs.writeFileSync(path.join(dir, nombre), texto);
  return dir;
}

test("quedan el número, los owners y todas las claves; el resto vuelve al default, con sus comentarios", () => {
  const actual = toml.stringify({ ...POR_DEFECTO, ...SUYO, mensajes: "off", textofaggi: "hola", inventada: 1, voz: { ...POR_DEFECTO.voz, tono: "+9Hz" }, colmenas: { trabajo: { servidor: "https://b.example.org" } } });
  const plan = planDeConfig(EJEMPLO, actual);
  assert.deepEqual(toml.parse(plan.texto), { ...POR_DEFECTO, ...SUYO });
  assert.deepEqual([...plan.conservadas].sort(), Object.keys(SUYO).sort());
  assert.deepEqual([...plan.vuelven].sort(), ["colmenas.trabajo.servidor", "inventada", "mensajes", "textofaggi", "voz.tono"]);
  assert.deepEqual([plan.rota, plan.perdidas, plan.igual], [false, [], false]);
  const comentarios = (t) => t.split("\n").filter((l) => l.startsWith("#"));
  assert.deepEqual(comentarios(plan.texto), comentarios(EJEMPLO));
  // Done once, there's nothing left to do.
  assert.equal(planDeConfig(EJEMPLO, plan.texto).igual, true);
});

test("sin config.toml sale el ejemplo tal cual, y uno sin comillas en el número se conserva", () => {
  assert.equal(planDeConfig(EJEMPLO, null).texto, EJEMPLO);
  assert.equal(toml.parse(planDeConfig(EJEMPLO, "numberBot = 59899000001\n").texto).numberBot, 59899000001);
});

test("de un config.toml roto rescata lo que se lee, y dice lo que no", () => {
  const roto = ['numberBot = "59899000001"', "owners = [", '  "59899000002", # yo', '  "59899000003",', "]", 'geminiApiKey = ""', 'groqApiKey = "sin cerrar', 'nvidiaApiKey = ""', "[voz]", "tono = ", 'geminiApiKey = "la pegada al final"'].join("\r\n");
  const plan = planDeConfig(EJEMPLO, roto);
  assert.equal(plan.rota, true);
  assert.deepEqual(toml.parse(plan.texto), { ...POR_DEFECTO, numberBot: "59899000001", owners: ["59899000002", "59899000003"], geminiApiKey: "la pegada al final" });
  assert.deepEqual(plan.perdidas, ["groqApiKey"]);
});

test("escribe el nuevo y deja el anterior entero en una copia, con los mismos permisos", () => {
  const actual = 'numberBot = "59899000001"\nmensajes = "off"\n';
  const dir = carpeta({ "config.toml": actual });
  fs.chmodSync(path.join(dir, "config.toml"), 0o600);
  const { texto } = planEn(dir);
  const copia = escribirConfig(dir, texto, new Date(2026, 11, 27, 9, 5, 3));
  assert.equal(copia, "config.toml.anterior-2026-12-27-090503");
  assert.equal(fs.readFileSync(path.join(dir, copia), "utf8"), actual);
  assert.equal(fs.readFileSync(path.join(dir, "config.toml"), "utf8"), texto);
  for (const nombre of ["config.toml", copia]) assert.equal(fs.statSync(path.join(dir, nombre)).mode & 0o777, 0o600, nombre);
  assert.deepEqual(fs.readdirSync(dir).sort(), ["config.example.toml", "config.toml", copia]);
  // With none, there's nothing to copy.
  assert.equal(escribirConfig(carpeta(), texto), null);
});

test("git no ve las copias: tienen las claves", () => {
  const reglas = fs.readFileSync(path.join(RAIZ, ".gitignore"), "utf8").split(/\r?\n/);
  assert.ok(reglas.includes("config.toml.*"));
});

// The script as it's run, on a copy of what it needs: it works on the folder it's in, never on the one it's run from.
test("el comando: sin consola no toca nada, con --si restaura, y no muestra ningún valor", () => {
  const actual = 'geminiApiKey = "SECRETA"\nmensajes = "off"\n';
  const dir = carpeta({ "config.toml": actual, "package.json": '{"type":"module"}' });
  for (const archivo of ["scripts/restaurar-config.mjs", "lib/restaurar-config.js"]) {
    fs.mkdirSync(path.join(dir, path.dirname(archivo)), { recursive: true });
    fs.copyFileSync(path.join(RAIZ, archivo), path.join(dir, archivo));
  }
  fs.symlinkSync(path.join(RAIZ, "node_modules"), path.join(dir, "node_modules"));
  const correr = (...args) => {
    const r = spawnSync(process.execPath, [path.join(dir, "scripts/restaurar-config.mjs"), ...args], { cwd: os.tmpdir(), input: "s\n", encoding: "utf8", timeout: 30_000 });
    const salida = r.stdout + r.stderr;
    assert.doesNotMatch(salida, /SECRETA/);
    return { codigo: r.status, salida };
  };
  const leer = () => fs.readFileSync(path.join(dir, "config.toml"), "utf8");

  for (const args of [[], ["--sí"]]) {
    assert.equal(correr(...args).codigo, 1);
    assert.equal(leer(), actual);
  }
  const hecho = correr("--si");
  assert.equal(hecho.codigo, 0, hecho.salida);
  assert.match(hecho.salida, /Se conserva: geminiApiKey\n/);
  assert.match(hecho.salida, /Vuelve al default: mensajes\n/);
  assert.match(hecho.salida, /Claudia habla en los grupos/);
  assert.deepEqual(toml.parse(leer()), { ...POR_DEFECTO, geminiApiKey: "SECRETA" });
  assert.match(correr("--si").salida, /ya está por default/);
});
