import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { ESLint } from "eslint";

// What each part of the core may import (eslint.config.mjs): nothing of the bot's, wherever this folder is.
const eslint = new ESLint({ cwd: path.join(import.meta.dirname, "..") });
async function reglas(codigo, archivo) {
  const [{ messages }] = await eslint.lintText(codigo, { filePath: archivo });
  assert.equal(messages.find((m) => m.fatal), undefined, codigo);
  return [...new Set(messages.map((m) => m.ruleId).filter((regla) => regla?.startsWith("no-restricted")))];
}
const importa = (de) => `import { x } from "${de}";\nx();\n`;
async function revisar(archivo, { si, no }) {
  for (const de of si) assert.deepEqual(await reglas(importa(de), archivo), [], `${archivo}: ${de}`);
  for (const de of no) assert.deepEqual(await reglas(importa(de), archivo), ["no-restricted-imports"], `${archivo}: ${de}`);
}
const DEL_BOT = ["../lib/menu.js", "../../lib/menu.js", "../database-functions.js", "#core", "#core/whatsapp", "claudia-core", "cheerio", "fs"];

test("el motor no importa nada de afuera: ni del bot, ni un paquete, ni la mitad de WhatsApp", async () => {
  await revisar("despachador.js", { si: ["./comandos.js", "node:fs"], no: [...DEL_BOT, "./whatsapp/identidad.js", "@whiskeysockets/baileys", "./sub/x.js"] });
});

test("la mitad de WhatsApp importa sus paquetes y lo suyo: ni del bot ni del motor", async () => {
  await revisar("whatsapp/identidad.js", {
    si: ["./libreta.js", "../conocidos.js", "node:fs", "@whiskeysockets/baileys", "pino", "node:timers/promises"],
    no: [...DEL_BOT, "../index.js", "../despachador.js", "pino-pretty", "jimpito"],
  });
});

test("las pruebas del core usan el core, y ningún módulo guarda nada en globalThis", async () => {
  await revisar("test/x.test.mjs", { si: ["../index.js", "../whatsapp/index.js", "./helpers.mjs", "@whiskeysockets/baileys", "node:test"], no: ["../../test/helpers.mjs", "../../lib/menu.js", "#core"] });
  for (const archivo of ["registro.js", "whatsapp/conexion.js"]) assert.deepEqual(await reglas("globalThis.x = 1;\nglobal.x = 2;\n", archivo), ["no-restricted-globals"], archivo);
});
