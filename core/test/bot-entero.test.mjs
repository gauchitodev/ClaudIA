import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

// The core on its own, with Baileys's own socket against a server on this machine (bot-entero.mjs): a bot of a few
// lines connects, answers each one by what they may do there, its menu too, comes back from a drop, keeps a second one
// out of its session, and stops when WhatsApp closes it. What it sends is encrypted for real.
test("un bot sobre el core solo: se conecta, contesta, vuelve de un corte y termina cuando WhatsApp cierra la sesión", async (t) => {
  const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), "core-entero-"));
  t.after(() => fs.rmSync(carpeta, { recursive: true, force: true }));
  // The script ends on its own, in a minute at the most (see sesiones-de-baileys.test.mjs).
  const guion = fileURLToPath(new URL("./bot-entero.mjs", import.meta.url));
  const { stdout } = await promisify(execFile)(process.execPath, [guion, carpeta], { encoding: "utf8", signal: t.signal });
  const r = JSON.parse(stdout.trim().split("\n").at(-1));
  const contexto = r.dichos.join("\n");

  assert.deepEqual(r.bot, { jid: "59800000001@s.whatsapp.net", lid: "100000000000001@lid" }, contexto);
  assert.equal(r.primera.hola, "hola, @200000000000003", contexto);
  assert.deepEqual(r.primera.cerrar, ["solo los admins", "cerrar, @200000000000002"], "quién es admin lo dice WhatsApp");
  assert.deepEqual(r.primera.respaldo, ["solo el dueño", "respaldo, @200000000000001"], "a la dueña la reconoce por la LID que WhatsApp dice que tiene su número");
  const menu = (...comandos) => `Mi bot\n\n*Comandos*\n${comandos.map((cmd) => `▸ .${cmd}`).join("\n")}`;
  assert.deepEqual(r.menu, [menu("hola"), menu("hola", "cerrar"), menu("hola", "cerrar", "respaldo")], "el menú, a cada uno con lo que puede usar");
  assert.equal(r.grupo, "Familia");
  assert.ok(r.consultasAlGrupo <= 2, `le preguntó por el grupo a WhatsApp ${r.consultasAlGrupo} veces: una por todos y una por ese alcanzan para los ocho mensajes`);
  const { escrito, perdido } = r.ediciones;
  assert.deepEqual(r.ediciones.leidos, [[escrito, "vendo bici"], [`${escrito} dice ahora`, "vendo bici a $ 3.500"], [perdido, "vendo radio a $ 300"], [`${escrito} dice ahora`, "vendo bici a $ 3.000"]], `lo que alguien edita, cifrado como lo manda su teléfono, también de antes del corte\n${contexto}`);
  assert.deepEqual(r.otro, { salio: [1], dijo: true }, "otro con la misma sesión no se conecta");
  assert.deepEqual(r.vuelta, { hola: "hola, @200000000000003", mismoSocket: false }, "contesta por el socket nuevo");
  assert.deepEqual(r.final, { salio: [0], faltaVincular: true }, "la sesión cerrada se borra, y termina para no volver solo");
  assert.deepEqual(r.eventos, [["abrir", true, true], ["cerrar", 428], ["abrir", false, true], ["cerrar", 401]]);
  assert.equal(r.mandados, 9, "los nueve mensajes llegaron al servidor");
});
