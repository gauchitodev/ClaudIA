import { test } from "node:test";
import assert from "node:assert/strict";
import { crearReenvios, REENVIOS, _dep } from "../whatsapp/reenvios.js";

// What the bot was asked to send again and couldn't (reenvios.js): told once for each device that asks.
const BOT = ["200000000000001@lid", "59800000001@s.whatsapp.net"];
const clave = (id, participant, mas = {}) => ({ remoteJid: "g@g.us", fromMe: true, id, participant, ...mas });

function contador(t, { alFaltar } = {}) {
  const dichos = [];
  let ahora = new Date(2027, 0, 5, 12).getTime();
  t.mock.method(_dep, "ahora", () => ahora);
  const r = crearReenvios({ idsDelBot: () => BOT, alFaltar: alFaltar || ((que) => void dichos.push(que)) });
  return { ...r, dichos, pasan: (ms) => (ahora += ms) };
}

test("reenvíos: dice cada uno que no se pudo hacer, una vez por dispositivo, y a Baileys no le da nada", (t) => {
  const r = contador(t);
  r.anotarEnviado("M1");
  assert.equal(r.mensajeParaReenviar(clave("M1", "300@lid")), undefined);
  r.mensajeParaReenviar(clave("M1", "300@lid"));
  assert.deepEqual(r.dichos, [{ dia: "2027-01-05", causa: "reciente", quien: "telefono", nuevo: true }]);
  r.mensajeParaReenviar(clave("M1", "300:7@lid"));
  r.mensajeParaReenviar(clave("M1", "200000000000001:3@lid"));
  assert.deepEqual(r.dichos.slice(1).map((d) => d.quien), ["vinculado", "propio"]);
});

test("reenvíos: dice por qué faltaba, y si ese dispositivo ya había pedido ese día", (t) => {
  const r = contador(t);
  r.anotarEnviado("M1");
  r.pasan(REENVIOS.EN_BAILEYS_MS + 1);
  r.mensajeParaReenviar(clave("M1", "300@lid"));
  r.mensajeParaReenviar(clave("DE_ANTES", "300@lid"));
  r.pasan(24 * 60 * 60 * 1000);
  r.mensajeParaReenviar(clave("DE_ANTES_2", "300@lid"));
  assert.deepEqual(r.dichos.map((d) => [d.dia, d.causa, d.nuevo]), [["2027-01-05", "tarde", true], ["2027-01-05", "antes_de_arrancar", false], ["2027-01-06", "antes_de_arrancar", true]]);
});

test("reenvíos: lo ajeno no cuenta, y si no se puede anotar se dice de nuevo cuando lo vuelven a pedir", (t) => {
  let falla = true;
  const dichos = [];
  const errores = t.mock.method(console, "error", () => {});
  const r = contador(t, { alFaltar: ({ nuevo }) => { if (falla) throw new Error("sin base"); dichos.push(nuevo); } });
  for (const raro of [undefined, null, {}, clave("M1", "300@lid", { fromMe: false })]) assert.equal(r.mensajeParaReenviar(raro), undefined);
  assert.equal(errores.mock.callCount(), 0);
  r.mensajeParaReenviar(clave("M1", "300@lid"));
  assert.equal(errores.mock.callCount(), 1);
  falla = false;
  r.mensajeParaReenviar(clave("M1", "300@lid"));
  assert.deepEqual(dichos, [true]);
  assert.throws(() => crearReenvios({ idsDelBot: () => [], alfaltar: () => {} }), /crearReenvios no conoce «alfaltar»/);
});
