import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

// Baileys 7 leaves the protos with create(), encode() and decode(), and nothing else: fromObject(), toObject() and
// toJSON() go (docs/migration/to-v7.0.0.md). The installed release still has them. What the core does with the messages
// is tested without them (core/test/protos-v7.test.mjs); the bot doesn't use them either.
test("consistencia: el bot no usa lo que Baileys 7 les saca a los protos", () => {
  const archivos = (carpeta) =>
    fs
      .readdirSync(path.join(RAIZ, carpeta))
      .filter((f) => /\.m?js$/.test(f))
      .map((f) => path.join(RAIZ, carpeta, f));
  const usos = [];
  for (const archivo of [...archivos("."), ...archivos("lib"), ...archivos("plugins"), ...archivos("test")]) {
    fs.readFileSync(archivo, "utf8")
      .split("\n")
      .forEach((linea, i) => {
        if (!/^\s*\/\//.test(linea) && /\.(fromObject|toObject|toJSON)\(/.test(linea)) usos.push(`${path.relative(RAIZ, archivo)}:${i + 1}`);
      });
  }
  assert.deepEqual(usos, [], `usan lo que Baileys 7 les saca a los protos (create, encode y decode es lo que queda):\n${usos.join("\n")}`);
});
