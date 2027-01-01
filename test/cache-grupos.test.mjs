import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

// The groups' metadata has one owner and one way into Baileys: the core's cache (core/whatsapp/cache-grupos.js, tested
// there), which the bot takes from lib/cache-grupos.js. None of this shows when it breaks: the bot keeps working, it
// just goes back to asking WhatsApp on every message it sends. Scanned in the source, as test/motivos.test.mjs does.

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const MODULO = "lib/cache-grupos.js";
const DEL_CORE = fileURLToPath(import.meta.resolve("#core/whatsapp/cache-grupos"));
const rel = (archivo) => path.relative(RAIZ, archivo);
const archivosDe = (carpeta) =>
  fs
    .readdirSync(path.join(RAIZ, carpeta))
    .filter((f) => f.endsWith(".js"))
    .map((f) => path.join(RAIZ, carpeta, f));
const FUENTES = [...archivosDe("lib"), ...archivosDe("plugins"), path.join(RAIZ, "main.js"), path.join(RAIZ, "handle-message.js")];

// Every line of the repo that matches, as "file:line".
function lineasQueCoinciden(regex) {
  const encontradas = [];
  for (const archivo of FUENTES) {
    fs.readFileSync(archivo, "utf8")
      .split("\n")
      .forEach((linea, i) => {
        if (regex.test(linea)) encontradas.push(`${rel(archivo)}:${i + 1}`);
      });
  }
  return encontradas;
}

test("consistencia: la metadata de grupos tiene un solo dueño", () => {
  assert.ok(FUENTES.length > 100, `se encontraron muy pocos archivos (${FUENTES.length}): el escaneo no está andando`);

  // The core's cache is the one that asks and writes: what these look for is how it's written there.
  const [PIDE, ESCRIBE] = [/\.groupMetadata\(/, /\.metadata\s*=[^=]/];
  for (const regex of [PIDE, ESCRIBE]) assert.match(fs.readFileSync(DEL_CORE, "utf8"), regex, "el escaneo no está andando");

  const porSuCuenta = lineasQueCoinciden(PIDE);
  assert.deepEqual(porSuCuenta, [], `le piden la metadata a WhatsApp por su cuenta:\n${porSuCuenta.join("\n")}\n\nUsá metadataDe() de ${MODULO}.`);

  const escriben = lineasQueCoinciden(ESCRIBE);
  assert.deepEqual(escriben, [], `escriben el cache sin pasar por ${MODULO}:\n${escriben.join("\n")}\n\nUsá guardar() o metadataDe().`);
});

test("consistencia: nadie muta los participants, que ahora son los del cache y no una copia por mensaje", () => {
  // Every plugin gets the very object the cache holds. A participants.sort() would corrupt it for the whole group
  // until the copy expires. Today nobody does it; this is the alarm for the day somebody tries.
  const mutan = lineasQueCoinciden(/participants\.(sort|push|splice|reverse|shift|pop|unshift|fill)\(/);
  assert.deepEqual(mutan, [], `mutan la lista de participantes compartida:\n${mutan.join("\n")}\n\nCopiala antes: [...participants].`);
});
