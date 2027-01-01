import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

// Up to 7.2.4 Baileys opened a new session with someone's phone when it asked for their devices again, which on a send
// is every five minutes at most, though the one it had was fine (upstream #2901, #3219). They piled up until they
// broke: "Esperando el mensaje" on that phone, Bad MAC here. The bot carried a fix of its own for it until 7.3.0
// brought one, so this is what tells whether a later Baileys does it again. In 7.2.4 the group below asked for each
// phone's keys with every message, 9 of them, and left 4, 3 and 3 sessions on the phones.
test("Baileys no le abre otra sesión al teléfono de alguien cada vez que vuelve a pedir sus dispositivos", async (t) => {
  // The script ends on its own, in a minute and a half at the most. Where the runner cuts a test that ran out of time
  // (Node 24 and 26), it's cut with it; on Node 22 the file is, and the script is left to end by itself.
  const guion = fileURLToPath(new URL("./sesiones-de-baileys.mjs", import.meta.url));
  const { stdout } = await promisify(execFile)(process.execPath, [guion], { encoding: "utf8", signal: t.signal });
  const { porNumero, grupo } = JSON.parse(stdout.trim().split("\n").at(-1));

  // By number, as in a private chat: asked three times, and the session made the first time is the one it keeps.
  assert.equal(porNumero.consultas, 3, "pidió los dispositivos las tres veces");
  assert.deepEqual(porNumero.sesiones, [1, 1, 1]);
  assert.equal(porNumero.claves, 1, "pidió las claves una sola vez");

  // In a group, by LID: one session with each phone and with each linked device, and no keys asked for again. The
  // first person's phone already had its session, from above.
  assert.equal(grupo.consultas, 3);
  assert.equal(grupo.mensajes, 3, "los tres mensajes salieron");
  assert.deepEqual(grupo.telefonos, [1, 1, 1]);
  assert.deepEqual(grupo.vinculados, [1, 1, 1]);
  assert.deepEqual([grupo.claves, grupo.forzadas], [5, 0], "las de los dos teléfonos y los tres vinculados que le faltaban");
});
