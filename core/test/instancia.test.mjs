import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { tomarCandado } from "../whatsapp/instancia.js";

// One bot per folder (instancia.js): two processes with the same session took it from each other for ever (440).
// The lock is a unix socket the system lets go of however the process ends, kill -9 included.

const carpeta = () => fs.mkdtempSync(path.join(os.tmpdir(), "claudia-instancia-"));

test("una sola Claudia por carpeta: la segunda ve a la primera, y suelto se toma de nuevo", async () => {
  const ruta = path.join(carpeta(), ".instancia.sock");
  const primera = await tomarCandado(ruta);
  assert.equal(primera.ok, true);
  assert.equal(primera.sinCandado, undefined);
  assert.deepEqual(await tomarCandado(ruta), { ok: false, pid: process.pid });
  await primera.soltar();
  const otra = await tomarCandado(ruta);
  assert.equal(otra.ok, true);
  await otra.soltar();

  // A file left there that nobody answers on is taken; where a socket can't be, it starts all the same.
  fs.writeFileSync(ruta, "");
  const sobreUnResto = await tomarCandado(ruta);
  assert.equal(sobreUnResto.ok, true);
  assert.equal(sobreUnResto.sinCandado, undefined);
  await sobreUnResto.soltar();
  const sinLugar = await tomarCandado(path.join(carpeta(), "no-existe", ".instancia.sock"));
  assert.equal(sinLugar.ok, true);
  assert.ok(sinLugar.sinCandado);
});

test("el candado de un proceso vivo se respeta, y el de uno matado con kill -9 se toma", async () => {
  const ruta = path.join(carpeta(), ".instancia.sock");
  const modulo = new URL("../whatsapp/instancia.js", import.meta.url).href;
  const hijo = spawn(process.execPath, ["--input-type=module", "-e", `const { tomarCandado } = await import(${JSON.stringify(modulo)}); const r = await tomarCandado(${JSON.stringify(ruta)}); console.log(r.ok ? "tomado" : "no"); setInterval(() => {}, 1000);`], { stdio: ["ignore", "pipe", "inherit"] });
  try {
    await new Promise((listo, fallo) => {
      hijo.stdout.on("data", (d) => (String(d).includes("tomado") ? listo() : fallo(new Error(String(d)))));
      hijo.once("exit", () => fallo(new Error("el proceso hijo terminó antes de tomar el candado")));
    });
    assert.deepEqual(await tomarCandado(ruta), { ok: false, pid: hijo.pid });
  } finally {
    hijo.kill("SIGKILL");
  }
  await new Promise((listo) => (hijo.exitCode !== null || hijo.signalCode ? listo() : hijo.once("exit", listo)));
  const despues = await tomarCandado(ruta);
  assert.equal(despues.ok, true);
  assert.equal(despues.sinCandado, undefined);
  await despues.soltar();
});
