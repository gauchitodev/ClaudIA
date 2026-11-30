import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { prepararBase, G } from "./helpers.mjs";

let T;
before(async () => {
  await prepararBase("tope-juegos");
  T = await import("../lib/tope-juegos.js");
});
beforeEach(() => T._reiniciarTope());

// What lib/tope-juegos.js wrote to the database for a person.
const filas = (tabla, persona) => db.prepare(`SELECT COUNT(*) AS n FROM ${tabla} WHERE persona = ?`).get(persona).n;
// lib/tope-juegos.js loaded again, as main.js loads it after a restart: with nothing of its own in memory.
const reiniciado = () => import(`../lib/tope-juegos.js?reinicio=${Date.now()}-${Math.random()}`);

test("a la ronda número 11 en media hora descansa: avisa una vez y después calla", () => {
  const { puedeJugar, TOPE, textoTope } = T;
  let t = 50_000_000;
  for (let i = 0; i < TOPE.RONDAS; i++) assert.equal(puedeJugar(G, "ana", (t += 60_000)).ok, true);
  const primero = puedeJugar(G, "ana", (t += 1000));
  assert.equal(primero.ok, false);
  assert.equal(primero.avisar, true);
  assert.ok(primero.minutos >= 1 && primero.minutos <= 30);
  assert.equal(puedeJugar(G, "ana", (t += 1000)).avisar, false, "el aviso va una sola vez");
  assert.equal(puedeJugar(G, "beto", t).ok, true, "los demás siguen jugando");
  assert.equal(puedeJugar("otro@g.us", "ana", t).ok, true, "en otro grupo es aparte");
  t += TOPE.VENTANA_MS;
  assert.equal(puedeJugar(G, "ana", t).ok, true, "pasada la ventana vuelve a jugar");
  assert.match(textoTope(1), /1 minuto\b/);
});

// The 30/11 case: the bot restarted twice in a day and the flags trivia went on, since the count was in memory. Now
// it's in the database: the rounds and the notice are still there for a lib/tope-juegos.js loaded again.
test("la cuenta y el aviso sobreviven a un reinicio", async () => {
  const { TOPE } = T;
  let t = 80_000_000;
  for (let i = 0; i < TOPE.RONDAS - 1; i++) assert.equal(T.puedeJugar(G, "ana", (t += 60_000)).ok, true);

  const despues = await reiniciado();
  assert.equal(despues.puedeJugar(G, "ana", (t += 60_000)).ok, true, "la décima todavía entra");
  const tope = despues.puedeJugar(G, "ana", (t += 60_000));
  assert.deepEqual(tope, { ok: false, avisar: true, minutos: 20 }, "la undécima no, con las nueve de antes del reinicio contadas");

  const otraVez = await reiniciado();
  assert.deepEqual(otraVez.puedeJugar(G, "ana", (t += 60_000)), { ok: false, avisar: false, minutos: 19 }, "y el aviso ya dado no se repite");
  assert.equal(otraVez.puedeJugar(G, "beto", t).ok, true, "los demás siguen jugando");
  // The oldest of ana's rounds leaves the window: one comes free, and only one.
  t = 80_000_000 + 60_000 + TOPE.VENTANA_MS;
  assert.equal(otraVez.puedeJugar(G, "ana", t).ok, true, "pasada su primera ronda se le libera una");
  assert.equal(otraVez.puedeJugar(G, "ana", t + 1000).ok, false, "y nada más que una");
});

test("la poda saca de la base las rondas que salieron de la ventana y los avisos vencidos, y nada más", () => {
  const { TOPE } = T;
  let t = 120_000_000;
  for (let i = 0; i <= TOPE.RONDAS; i++) T.puedeJugar(G, "ana", (t += 1000));
  T.puedeJugar(G, "beto", t);
  assert.equal(filas("tope_rondas", "ana"), TOPE.RONDAS, "la que no entró no se anota");
  assert.equal(filas("tope_avisos", "ana"), 1);

  assert.equal(T.podarTope(t), 0, "con todo adentro de la ventana no se va nada");
  T.puedeJugar(G, "beto", t + TOPE.VENTANA_MS - 1000);
  const podadas = T.podarTope(t + TOPE.VENTANA_MS);
  assert.equal(podadas, TOPE.RONDAS + 1 + 1, "las diez de ana, la primera de beto y el aviso vencido");
  assert.equal(filas("tope_rondas", "ana"), 0);
  assert.equal(filas("tope_avisos", "ana"), 0);
  assert.equal(filas("tope_rondas", "beto"), 1, "la de beto de hace un rato queda");
  assert.equal(T.puedeJugar(G, "ana", t + TOPE.VENTANA_MS).ok, true);
});

// Pruned on the first round after a start, not only every 500: the bot restarts more often than that on some days,
// and what it left in the table would stay there.
test("el primer pedido después de arrancar poda lo que quedó de antes", async () => {
  let t = 160_000_000;
  for (let i = 0; i < 3; i++) T.puedeJugar(G, "ana", (t += 1000));
  assert.equal(filas("tope_rondas", "ana"), 3);
  const despues = await reiniciado();
  despues.puedeJugar(G, "beto", t + T.TOPE.VENTANA_MS + 5000);
  assert.equal(filas("tope_rondas", "ana"), 0, "las de ana ya habían salido de la ventana");
  assert.equal(filas("tope_rondas", "beto"), 1);
});
