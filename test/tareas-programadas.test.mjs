import { test, before } from "node:test";
import assert from "node:assert/strict";
import { prepararBase } from "./helpers.mjs";

// The tasks of every 5 minutes (lib/tareas-programadas.js). A pass with announcements for some ten groups takes longer
// than its 5 minutes, and the next one used to start on top of it: the elections counted twice. A check still going
// sits the next pass out, and starts right away when it runs, as it always did.
let T;
before(async () => {
  await prepararBase("tareas-programadas");
  T = await import("../lib/tareas-programadas.js");
});

test("una tarea que sigue corriendo no arranca de nuevo; cuando termina, sí", async () => {
  let soltar;
  let veces = 0;
  const lenta = () => {
    veces++;
    return new Promise((r) => (soltar = r));
  };
  const primera = T.unaALaVez("lenta", lenta);
  assert.equal(veces, 1, "arranca enseguida, no en la vuelta siguiente");
  assert.equal(await T.unaALaVez("lenta", lenta), false, "la pasada siguiente la saltea");
  assert.equal(veces, 1);
  assert.equal(await T.unaALaVez("otra", async () => "hecho"), "hecho", "las demás corren igual");
  soltar("listo");
  assert.equal(await primera, "listo");
  T.unaALaVez("lenta", lenta);
  assert.equal(veces, 2, "terminada, corre de nuevo");
  soltar();

  // One that throws, at once or later, lets go of its name all the same.
  await assert.rejects(
    T.unaALaVez("rota", () => {
      throw new Error("se rompió");
    }),
    /se rompió/,
  );
  await assert.rejects(T.unaALaVez("rota", async () => Promise.reject(new Error("otra vez"))), /otra vez/);
  assert.equal(await T.unaALaVez("rota", () => "anda"), "anda");
});
