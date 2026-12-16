import { test, before } from "node:test";
import assert from "node:assert/strict";
import { prepararBase, clienteFalso } from "./helpers.mjs";
import { claveDia } from "../lib/actividad.js";

// The tasks of every 5 minutes (lib/tareas-programadas.js). A pass with announcements for some ten groups takes longer
// than its 5 minutes, and the next one used to start on top of it: the elections counted twice. A check still going
// sits the next pass out, and starts right away when it runs, as it always did.
let F, T, Pueblo;
before(async () => {
  ({ F } = await prepararBase("tareas-programadas"));
  T = await import("../lib/tareas-programadas.js");
  Pueblo = await import("../lib/pueblo.js");
  dosPueblos();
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

// ---------- a pass over all the groups ----------
// Each check goes over all the groups, one after the other. Whatever one group's part failed on ended the pass there,
// and the same on the next one: the groups after it were left without theirs for as long as that one kept failing. Two
// towns here, and the first one's part fails: a trigger refuses what the check writes for it, as a row its code trips
// on would, or its messages don't go.
const UNO = "120363000000000001@g.us";
const OTRO = "120363000000000002@g.us";
const QUINCE = new Date(2026, 10, 25, 15, 0, 0);
const HOY = claveDia(QUINCE);

// Both alive and talking, with everything that's scheduled by the day switched on.
function dosPueblos() {
  for (const chat of [UNO, OTRO]) {
    F.initDataDB({ chat, sender: "300000000000061@lid", senderJid: "", pushName: "Ana" });
    Pueblo.nacer(chat);
    F.updateChat(chat, { pueblo: 1, triviaRelampago: 1, changas: 1, espias: 1, encargos: 1 });
    for (let i = 0; i < 10; i++) F.sumarMensajeHora(chat, HOY, QUINCE.getHours());
  }
}

// Runs it and returns what it logged, as [where, the group]: a line for each group that failed.
async function anotando(fn) {
  const real = console.error;
  const errores = [];
  console.error = (donde, chat) => errores.push([donde, chat]);
  try {
    await fn();
  } finally {
    console.error = real;
  }
  return errores;
}
async function conUnoRoto(tabla, evento, fn) {
  db.exec(`CREATE TEMP TRIGGER roto BEFORE ${evento} ON ${tabla} WHEN NEW.chat = '${UNO}' BEGIN SELECT RAISE(ABORT, 'se rompió'); END`);
  try {
    return await anotando(fn);
  } finally {
    db.exec(`DROP TRIGGER roto`);
  }
}

test("los pueblos: el día de uno que falla no deja sin el suyo a los que siguen", async () => {
  db.prepare(`UPDATE pueblos SET dia = '2026-11-20'`).run();
  const errores = await conUnoRoto("pueblos", "UPDATE", () => Pueblo.chequearPueblos(QUINCE));
  assert.deepEqual(errores, [["[pueblo]", UNO]]);
  const dia = (chat) => db.prepare(`SELECT dia FROM pueblos WHERE chat = ?`).get(chat).dia;
  assert.deepEqual([dia(UNO), dia(OTRO)], ["2026-11-20", HOY]);
});

test("el banco: la ronda de un pueblo que falla no deja sin la suya a los que siguen", async () => {
  const Banco = await import("../lib/banco.js");
  const dia = (chat) => Banco.estadoBanco(chat).dia;
  const antes = dia(UNO);
  assert.notEqual(antes, HOY);
  const errores = await conUnoRoto("banco", "UPDATE", () => Banco.chequearBanco(clienteFalso(), QUINCE));
  assert.deepEqual(errores, [["[banco]", UNO]]);
  assert.deepEqual([dia(UNO), dia(OTRO)], [antes, HOY]);
});

test("lo que se agenda cada día (trivias, changas, sobres, encargos, el robo de un auto): un grupo que falla no deja sin lo suyo a los que siguen", async () => {
  const pasadas = [
    ["trivia relámpago", "trivia_relampago_prog", (await import("../lib/trivia-relampago.js")).programarTriviasDelDia],
    ["changas", "changas_prog", (await import("../lib/changas.js")).programarChangasDelDia],
    ["espias", "espias_prog", (await import("../lib/espias.js")).programarSobresDelDia],
    ["encargos", "encargos_prog", (await import("../lib/encargos.js")).programarEncargosDelDia],
    ["tienda", "robo_auto", (await import("../lib/tienda.js")).chequearRobosDeAutos],
  ];
  for (const [donde, tipo, pasada] of pasadas) {
    const errores = await conUnoRoto("periodos_cerrados", "INSERT", () => pasada(QUINCE));
    assert.deepEqual(errores, [[`[${donde}]`, UNO]]);
    assert.deepEqual([F.periodoCerrado(UNO, tipo, HOY), F.periodoCerrado(OTRO, tipo, HOY)], [false, true], donde);
  }
});

test("las novedades: un pueblo al que no le llegan no deja sin ellas a los que siguen", async () => {
  const Novedades = await import("../lib/novedades.js");
  const faltan = (chat) => Novedades.novedadesPendientes(chat).length;
  const todas = faltan(OTRO);
  assert.ok(todas > 0 && faltan(UNO) === todas);
  const client = clienteFalso();
  const enviar = client.sendMessage;
  client.sendMessage = async (chat, ...resto) => {
    if (chat === UNO) throw new Error("no salió");
    return enviar(chat, ...resto);
  };
  let enviadas;
  const errores = await anotando(async () => (enviadas = await Novedades.chequearNovedades(client, QUINCE)));
  assert.deepEqual(errores, [["[novedades]", UNO]]);
  assert.equal(enviadas, 1);
  assert.deepEqual([faltan(UNO), faltan(OTRO)], [todas, todas - 1]);
  assert.ok(globalThis.enviados.length > 0 && globalThis.enviados.every((e) => e.chat === OTRO));
});
