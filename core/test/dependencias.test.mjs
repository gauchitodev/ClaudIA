import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const CORE = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"));

// Baileys imports jimp dynamically (import("jimp")) for the thumbnails of the images the bot sends: without it, it
// throws "No image processing library available". Since no file in the repo imports it, a grep won't find it; this
// test keeps it from being dropped from package.json again for "not being used".
test("jimp 1.x está instalado para las miniaturas de Baileys", async () => {
  const jimp = await import("jimp");
  assert.equal(typeof jimp.Jimp, "function");
  assert.ok(jimp.ResizeStrategy?.BILINEAR, "Baileys usa ResizeStrategy.BILINEAR");
  assert.ok(CORE.dependencies.jimp, "jimp tiene que estar entre las dependencias del core");
});

test("el logger silencioso de pino sirve para Baileys", async () => {
  const { default: pino } = await import("pino");
  const { makeCacheableSignalKeyStore } = await import("@whiskeysockets/baileys");
  const logger = pino({ level: "silent" });
  assert.equal(logger.level, "silent");
  assert.doesNotThrow(() => logger.child({ modulo: "test" }).info("nada"));
  const store = makeCacheableSignalKeyStore({ get: async () => ({}), set: async () => {} }, logger);
  assert.equal(typeof store.get, "function");
});

// A package asked for and not declared works in the repo of a bot that has it for something else of its own, and fails
// in one that doesn't. And one declared that nothing asks for is a download for every tablet.
test("el core declara los paquetes que usa, y ninguno más", () => {
  const usados = new Set(["jimp"]); // asked for by Baileys (above)
  for (const carpeta of ["../", "../whatsapp/"]) {
    for (const archivo of fs.readdirSync(new URL(carpeta, import.meta.url)).filter((a) => a.endsWith(".js"))) {
      const codigo = fs.readFileSync(new URL(carpeta + archivo, import.meta.url), "utf8");
      for (const [, de] of codigo.matchAll(/(?:from|import)\s*\(?\s*"([^"]+)"/g)) if (!/^(?:\.|node:)/.test(de)) usados.add(de.split("/").slice(0, de.startsWith("@") ? 2 : 1).join("/"));
    }
  }
  assert.deepEqual([...usados].sort(), Object.keys(CORE.dependencies).sort());
});
