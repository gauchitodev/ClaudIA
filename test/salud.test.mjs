import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { prepararBase, ultimoEnviado } from "./helpers.mjs";

// .salud (lib/salud.js): the steadiness comes out of the stretches connected, and the risk out of what the bot sends.
let F, S;
const MIN = 60 * 1000;
const HORA = 60 * MIN;
const DIA = 24 * HORA;
const AHORA = new Date(2026, 11, 13, 12, 0).getTime();
before(async () => {
  ({ F } = await prepararBase("salud"));
  S = await import("../lib/salud.js");
});
beforeEach(() => {
  S.anotarCorte(428, AHORA); // whatever stretch a test left open
  for (const t of ["conexion_tramos", "conexion_rechazos", "envios_bot", "actividad_horaria"]) F.db.prepare(`DELETE FROM ${t}`).run();
});
// Stretches already ended: [start, end, how], in ms before AHORA.
const tramos = (...lista) => lista.forEach(([desde, hasta, fin = ""]) => F.db.prepare(`INSERT INTO conexion_tramos (desde, hasta, fin) VALUES (?, ?, ?)`).run(AHORA - desde, AHORA - hasta, fin));
// Connected from `hace` ms ago until now, beating.
function conectada(hace) {
  S.anotarConexion(AHORA - hace);
  F.db.prepare(`UPDATE conexion_tramos SET hasta = ? WHERE id = (SELECT MAX(id) FROM conexion_tramos)`).run(AHORA);
}

test("estabilidad: sin nada medido no hay número, y con menos de una hora tampoco", () => {
  assert.equal(S.estabilidad(AHORA), null);
  conectada(20 * MIN);
  assert.equal(S.estabilidad(AHORA).puntaje, null);
  assert.match(S.textoSalud(AHORA), /recién empiezo a medir \(hace 20 min\)/);
});

test("estabilidad: la semana entera conectada es 100, y con un reinicio a propósito de segundos también", () => {
  conectada(10 * DIA);
  assert.deepEqual([S.estabilidad(AHORA).puntaje, S.estabilidad(AHORA).medidoMs], [100, 7 * DIA], "lo de antes de la ventana no cuenta");
  S.anotarCorte(428, AHORA);
  F.db.prepare(`DELETE FROM conexion_tramos`).run();
  tramos([10 * DIA, DIA, "reinicio"]);
  conectada(DIA - 10 * 1000);
  const e = S.estabilidad(AHORA);
  assert.deepEqual([e.puntaje, e.cortes.length, e.reinicios], [100, 0, 1]);
});

test("estabilidad: un solo corte, por corto que sea, ya no es 100", () => {
  tramos([10 * DIA, DIA, "428"]);
  conectada(DIA - 5000);
  const e = S.estabilidad(AHORA);
  assert.deepEqual([e.puntaje, e.cortes], [99, [{ cuando: AHORA - DIA, duro: 5000 }]]);
});

test("estabilidad: si se muere de golpe, estuvo caída desde el último latido hasta que volvió", () => {
  tramos([8 * DIA, 2 * DIA]); // no end noted: killed, or without power
  conectada(2 * DIA - 12 * HORA);
  const e = S.estabilidad(AHORA);
  assert.equal(e.cortes[0].duro, 12 * HORA);
  assert.equal(Math.round((100 * e.arribaMs) / e.medidoMs), 93);
  assert.ok(e.puntaje > 60 && e.puntaje < 80, `${e.puntaje}`);
});

test("estabilidad: cayéndose a cada rato es 0, y caída un cuarto del tiempo también", () => {
  tramos(...Array.from({ length: 24 }, (_, i) => [DIA - i * HORA, DIA - (i + 1) * HORA + 5000, "408"]));
  conectada(1000);
  assert.equal(S.estabilidad(AHORA).puntaje, 0);
  S.anotarCorte(428, AHORA);
  F.db.prepare(`DELETE FROM conexion_tramos`).run();
  tramos([4 * DIA, 2 * DIA]);
  conectada(DIA);
  assert.equal(S.estabilidad(AHORA).puntaje, 0);
});

test("estabilidad: caída toda la semana es 0, no «sin medir»", () => {
  tramos([20 * DIA, 9 * DIA]);
  assert.equal(S.estabilidad(AHORA).puntaje, 0);
});

test("un latido que llega muy tarde es el equipo dormido: ese rato no cuenta como conectada", () => {
  S.anotarConexion(AHORA - 3 * HORA);
  S.latirConexion(AHORA - 3 * HORA + MIN);
  S.latirConexion(AHORA);
  const filas = F.db.prepare(`SELECT desde, hasta, fin FROM conexion_tramos ORDER BY id`).all();
  assert.deepEqual(filas, [
    { desde: AHORA - 3 * HORA, hasta: AHORA - 3 * HORA + MIN, fin: "dormida" },
    { desde: AHORA, hasta: AHORA, fin: "" },
  ]);
});

test("los intentos fallidos no suman cortes, y los rechazos de WhatsApp quedan anotados", () => {
  conectada(2 * DIA);
  S.anotarCorte(428, AHORA - 1000);
  for (const codigo of [408, 408, 405, undefined]) S.anotarCorte(codigo, AHORA);
  assert.equal(S.estabilidad(AHORA).cortes.length, 1);
  assert.deepEqual(F.rechazosDesde(0), [{ cuando: AHORA, codigo: 405 }]);
});

test("al salir, un reinicio y un error quedan distintos", (t) => {
  const proceso = new EventEmitter();
  S.iniciarSalud(proceso);
  S.iniciarSalud(proceso);
  assert.equal(proceso.listenerCount("exit"), 1, "una sola vez por proceso");
  const fin = () => F.ultimoTramo().fin;
  S.anotarConexion();
  proceso.emit("exit", 143);
  assert.equal(fin(), "reinicio");
  S.anotarConexion();
  t.mock.method(console, "error", () => {});
  proceso.emit("uncaughtExceptionMonitor", new Error("x"));
  proceso.emit("exit", 1);
  assert.equal(fin(), "error");
});

const envios = (fecha, hora, tipo, n, chat = "g@g.us") => F.db.prepare(`INSERT INTO envios_bot (chat, fecha, hora, tipo, mensajes) VALUES (?, ?, ?, ?, ?)`).run(chat, fecha, hora, tipo, n);
const gente = (fecha, n) => F.db.prepare(`INSERT INTO actividad_horaria (chat, fecha, hora, mensajes) VALUES ('g@g.us', ?, 10, ?)`).run(fecha, n);

test("riesgo: poco es bajo, y ni las reacciones ni el día de hoy, a medias, pesan", () => {
  assert.equal(S.riesgo(AHORA), null);
  envios("2026-12-11", 10, "texto", 40);
  envios("2026-12-12", 10, "texto", 20);
  envios("2026-12-12", 10, "reaccion", 900);
  envios("2026-12-13", 10, "texto", 5000);
  gente("2026-12-11", 300);
  gente("2026-12-12", 300);
  const r = S.riesgo(AHORA);
  assert.deepEqual([r.puntaje, r.nivel, r.porDia, r.pico, r.proporcion], [0, "bajo", 30, 40, 0.1]);
});

test("riesgo: mandar mucho, hablar más que la gente y por privado lo suben; un 403 solo ya es alto", () => {
  envios("2026-12-12", 10, "texto", 2500);
  envios("2026-12-12", 11, "texto", 500, "privado");
  gente("2026-12-12", 1000);
  const r = S.riesgo(AHORA);
  assert.deepEqual([r.puntaje, r.nivel], [95, "alto"]);
  F.db.prepare(`DELETE FROM envios_bot`).run();
  F.anotarRechazo(AHORA - 5 * DIA, 403);
  assert.deepEqual([S.riesgo(AHORA).puntaje, S.riesgo(AHORA).nivel], [60, "alto"]);
  F.db.prepare(`UPDATE conexion_rechazos SET cuando = ?`).run(AHORA - 40 * DIA);
  assert.equal(S.riesgo(AHORA), null, "pasado el mes se olvida");
});

test(".salud: las dos cosas, en un mensaje, para los moderadores", async () => {
  const P = (await import("../plugins/salud.js")).default;
  assert.equal(P.onlyMod, true);
  tramos([10 * DIA, DIA, "428"]);
  conectada(DIA - 4 * MIN);
  envios("2026-12-12", 10, "texto", 400);
  gente("2026-12-12", 1000);
  assert.equal(
    S.textoSalud(AHORA),
    [
      "🩺 *SALUD*",
      "",
      "📶 *Estabilidad: 99/100* · una roca",
      "Conectada el 99,9 % de los últimos 7 días",
      "1 corte, de 4 min",
      "Último corte: el 12/12 12:00",
      "",
      "🎲 *Riesgo de bloqueo: 30/100* · 🟡 medio",
      "Mando 400 mensajes por día; en la hora más cargada, 400",
      "Por cada 100 mensajes de la gente, 40 míos",
      "Por privado, 0 por día",
      "WhatsApp no me rechazó ninguna vez en 30 días, que yo haya anotado",
      "",
      "_La estabilidad la mido. El riesgo es una estimación mía: WhatsApp no dice cuándo bloquea._",
    ].join("\n"),
  );
  await P.run({ chat: "x@g.us" }, { client: (await import("../lib/conexion.js")).conexion.client });
  assert.match(ultimoEnviado().msg.text, /^🩺 \*SALUD\*/);
});
