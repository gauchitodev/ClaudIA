import { test } from "node:test";
import assert from "node:assert/strict";
import { esperaReconexion, seRinde, contarRechazo, frenaPorRechazo, hayRed, esRuidoSignal, callarRuidoSignal, RECONEXION, _dep } from "../lib/reconexion.js";
import * as R from "../lib/reconexion.js";

test("la espera crece de a 5 s y no pasa del minuto", () => {
  assert.equal(esperaReconexion(1), 5000);
  assert.equal(esperaReconexion(5), 25000);
  assert.equal(esperaReconexion(12), 60000);
  assert.equal(esperaReconexion(30), 60000);
});

test("se rinde recién pasados los intentos, no a los 5", () => {
  assert.equal(seRinde(6), false);
  assert.equal(seRinde(RECONEXION.MAX_INTENTOS), false);
  assert.equal(seRinde(RECONEXION.MAX_INTENTOS + 1), true);
  let total = 0;
  for (let i = 1; i <= RECONEXION.MAX_INTENTOS; i++) total += esperaReconexion(i);
  assert.ok(total >= 10 * 60 * 1000, "aguanta por lo menos diez minutos sin red");
});

test("hayRed dice sí, no con el código, o que tardó, sin tirar", async () => {
  const antes = _dep.lookup;
  try {
    _dep.lookup = async () => ({ address: "1.2.3.4" });
    assert.equal(await hayRed(), "sí");
    _dep.lookup = async () => { throw Object.assign(new Error("x"), { code: "ENOTFOUND" }); };
    assert.equal(await hayRed(), "no (ENOTFOUND)");
    const ms = RECONEXION.DNS_MS;
    RECONEXION.DNS_MS = 20;
    _dep.lookup = () => new Promise(() => {});
    assert.equal(await hayRed(), "no (tardó)");
    RECONEXION.DNS_MS = ms;
  } finally {
    _dep.lookup = antes;
  }
});

test("calla los volcados de sesión de libsignal y deja pasar lo demás", () => {
  assert.equal(esRuidoSignal("Closing session:"), true);
  assert.equal(esRuidoSignal("Decrypted message with closed session."), true);
  assert.equal(esRuidoSignal("⚠️ Baileys: algo"), false);
  assert.equal(esRuidoSignal({ a: 1 }), false);
  const salida = [];
  const consola = { info: (...a) => salida.push(a[0]), warn: (...a) => salida.push(a[0]) };
  callarRuidoSignal(consola);
  callarRuidoSignal(consola);
  consola.info("Opening session:", {});
  consola.warn("Decrypted message with closed session.");
  consola.warn("aviso de verdad");
  consola.info("info de verdad");
  assert.deepEqual(salida, ["aviso de verdad", "info de verdad"]);
});

test("se frena tras cinco rechazos seguidos de WhatsApp, y un corte de red vuelve a contar de cero", () => {
  let n = 0;
  for (let i = 0; i < 4; i++) n = contarRechazo(n, 405);
  assert.equal(frenaPorRechazo(n), false);
  assert.equal(contarRechazo(n, 408), 0);
  n = contarRechazo(n, 403);
  assert.equal(frenaPorRechazo(n), true);
  assert.equal(contarRechazo(0, undefined), 0);
  assert.equal(contarRechazo(0, 503), 0);
});

// 440: WhatsApp gave the session to another connection with the same credentials. Coming back in 5 s took it back,
// the other did the same, for ever: after a 440 it waits five minutes; any other close, as always.
test("tras un 440 (otra conexión con la misma sesión) espera cinco minutos; tras otro cierre, lo de siempre", async () => {
  const { DisconnectReason } = await import("@whiskeysockets/baileys");
  assert.equal(R.REEMPLAZADA, DisconnectReason.connectionReplaced);
  assert.equal(R.esperaTrasCierre(1, 440), 5 * 60 * 1000);
  assert.equal(R.esperaTrasCierre(30, 440), 5 * 60 * 1000);
  assert.equal(R.esperaTrasCierre(1, 428), R.esperaReconexion(1));
  assert.equal(R.esperaTrasCierre(3, "desconocido"), R.esperaReconexion(3));
  const main = (await import("fs")).readFileSync(new URL("../main.js", import.meta.url), "utf8");
  assert.match(main, /const espera = esperaTrasCierre\(intentosReconexion, codigo\);/, "main.js la usa");
});
