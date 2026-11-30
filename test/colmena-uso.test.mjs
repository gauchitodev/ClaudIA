import { test, before, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { prepararBase } from "./helpers.mjs";
import { servidorFalso, CODIGO } from "./colmena-falsa.mjs";
import { configuracion } from "../lib/configuracion.js";

// How much an install is used, as the hive is told (lib/colmena-uso.js): the last seven days' totals of what the bot
// already counts for .actividad, .enviados and .usos, every chat together. Counts alone.
const SERVIDOR = "https://colmena.example.org";
const AHORA = new Date(2026, 10, 30, 12, 0, 0);
const GRUPO = "120363000000000077@g.us";
const OTRO = "120363000000000088@g.us";
// The day so many days before AHORA, as the bot keys one.
const dia = (atras) => {
  const d = new Date(2026, 10, 30 - atras, 12);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const SIN_ENVIOS = { texto: 0, multimedia: 0, reaccion: 0, borrado: 0, otro: 0 };

let F, U, C, db;
const antes = {};

before(async () => {
  ({ F } = await prepararBase("colmena-uso"));
  ({ db } = await import("../database-functions.js"));
  U = await import("../lib/colmena-uso.js");
  C = await import("../lib/colmena.js");
  Object.assign(antes, C._dep);
});

beforeEach(() => {
  for (const tabla of ["actividad_horaria", "envios_bot", "usos_comandos"]) db.prepare(`DELETE FROM ${tabla}`).run();
});

after(() => {
  C._olvidar();
  Object.assign(C._dep, antes);
});

// So many of something, counted one by one as the bot counts them.
const veces = (n, contar) => {
  for (let i = 0; i < n; i++) contar();
};

test("uso: sin nada contado, la semana va entera y en cero, del día más viejo a hoy", () => {
  const uso = U.usoDeLaSemana(AHORA);
  assert.deepEqual(uso.dias.map((d) => d.fecha), ["2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29", "2026-11-30"]);
  for (const d of uso.dias) assert.deepEqual(d, { fecha: d.fecha, mensajes: 0, envios: SIN_ENVIOS, comandos: 0 });
  assert.deepEqual(uso.comandos, []);
  assert.equal(U.USO.DIAS, 7);
});

test("uso: cada día lleva los mensajes de todos los grupos juntos", () => {
  veces(5, () => F.sumarMensajeHora(GRUPO, dia(0), 10));
  veces(3, () => F.sumarMensajeHora(GRUPO, dia(0), 23));
  veces(4, () => F.sumarMensajeHora(OTRO, dia(0), 10));
  veces(2, () => F.sumarMensajeHora(OTRO, dia(6), 0));
  // A week and a day ago, and tomorrow by a clock that's ahead: neither is one of these seven days.
  veces(9, () => F.sumarMensajeHora(GRUPO, dia(7), 12));
  veces(9, () => F.sumarMensajeHora(GRUPO, dia(-1), 12));
  const uso = U.usoDeLaSemana(AHORA);
  assert.deepEqual(uso.dias.map((d) => d.mensajes), [2, 0, 0, 0, 0, 0, 12]);
});

test("uso: lo que mandó el bot va por tipo, de los grupos y de los privados juntos", () => {
  veces(6, () => F.sumarEnvioBot(GRUPO, dia(0), 9, "texto"));
  veces(2, () => F.sumarEnvioBot(OTRO, dia(0), 9, "texto"));
  veces(3, () => F.sumarEnvioBot("privado", dia(0), 15, "texto"));
  veces(4, () => F.sumarEnvioBot(GRUPO, dia(0), 9, "multimedia"));
  veces(7, () => F.sumarEnvioBot(GRUPO, dia(0), 9, "reaccion"));
  veces(1, () => F.sumarEnvioBot(GRUPO, dia(0), 9, "borrado"));
  veces(2, () => F.sumarEnvioBot(GRUPO, dia(0), 9, "otro"));
  // A kind a later version might count: it's in the day's total, as "otro".
  veces(5, () => F.sumarEnvioBot(GRUPO, dia(0), 9, "encuesta"));
  veces(1, () => F.sumarEnvioBot(GRUPO, dia(3), 9, "multimedia"));
  veces(8, () => F.sumarEnvioBot(GRUPO, dia(7), 9, "texto"));
  const uso = U.usoDeLaSemana(AHORA);
  assert.deepEqual(uso.dias.at(-1).envios, { texto: 11, multimedia: 4, reaccion: 7, borrado: 1, otro: 7 });
  assert.deepEqual(uso.dias[3].envios, { ...SIN_ENVIOS, multimedia: 1 });
  assert.deepEqual(uso.dias[0].envios, SIN_ENVIOS);
  // Each day has a count of its own to add to.
  assert.notEqual(uso.dias[0].envios, uso.dias[1].envios);
});

test("uso: los comandos van por día, y los más usados de la semana con su nombre", () => {
  veces(4, () => F.sumarUsoComando(GRUPO, dia(0), "menu"));
  veces(2, () => F.sumarUsoComando(OTRO, dia(0), "menu"));
  veces(3, () => F.sumarUsoComando("privado", dia(0), "play"));
  veces(5, () => F.sumarUsoComando(GRUPO, dia(2), "play"));
  veces(1, () => F.sumarUsoComando(GRUPO, dia(2), "4enlinea"));
  veces(9, () => F.sumarUsoComando(GRUPO, dia(7), "menu"));
  const uso = U.usoDeLaSemana(AHORA);
  assert.deepEqual(uso.dias.map((d) => d.comandos), [0, 0, 0, 0, 6, 0, 9]);
  assert.deepEqual(uso.comandos, [{ comando: "play", usos: 8 }, { comando: "menu", usos: 6 }, { comando: "4enlinea", usos: 1 }]);
});

test("uso: se nombran los diez más usados, y no lo que no es el nombre de un comando", () => {
  for (let i = 0; i < 14; i++) veces(20 - i, () => F.sumarUsoComando(GRUPO, dia(1), `cmd${String.fromCharCode(97 + i)}`));
  // The bot's own number, counted as a command from when mentioning her was one (lib/usos.js): the most used of all.
  veces(50, () => F.sumarUsoComando(GRUPO, dia(1), "200000000000001"));
  veces(40, () => F.sumarUsoComando(GRUPO, dia(1), "con espacio"));
  veces(40, () => F.sumarUsoComando(GRUPO, dia(1), "x".repeat(33)));
  veces(40, () => F.sumarUsoComando(GRUPO, dia(1), "ñandú"));
  const uso = U.usoDeLaSemana(AHORA);
  assert.deepEqual(uso.comandos.map((c) => c.comando), ["cmda", "cmdb", "cmdc", "cmdd", "cmde", "cmdf", "cmdg", "cmdh", "cmdi", "cmdj"]);
  assert.deepEqual(uso.comandos.map((c) => c.usos), [20, 19, 18, 17, 16, 15, 14, 13, 12, 11]);
  assert.equal(U.USO.COMANDOS, 10);
  // What isn't named is counted all the same.
  assert.equal(uso.dias.at(-2).comandos, 50 + 40 * 3 + (20 + 7) * 7);
  // Two as used as each other, by name.
  db.prepare("DELETE FROM usos_comandos").run();
  for (const nombre of ["zeta", "alfa", "medio"]) veces(3, () => F.sumarUsoComando(GRUPO, dia(0), nombre));
  assert.deepEqual(U.usoDeLaSemana(AHORA).comandos.map((c) => c.comando), ["alfa", "medio", "zeta"]);
});

test("uso: la semana es la del momento en que se pregunta", () => {
  veces(3, () => F.sumarMensajeHora(GRUPO, dia(0), 10));
  veces(2, () => F.sumarMensajeHora(GRUPO, dia(6), 10));
  const manana = new Date(2026, 11, 1, 0, 5);
  const uso = U.usoDeLaSemana(manana);
  assert.deepEqual(uso.dias.map((d) => d.fecha), ["2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01"]);
  assert.deepEqual(uso.dias.map((d) => d.mensajes), [0, 0, 0, 0, 0, 3, 0], "el de hace una semana ya salió, y hoy todavía no tiene nada");
  // Across a year's end.
  assert.deepEqual(U.usoDeLaSemana(new Date(2027, 0, 2, 9)).dias.map((d) => d.fecha), ["2026-12-27", "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
});

test("uso: el aviso a la colmena lo lleva con los nombres del protocolo, y sin nada de dónde ni de quién", async () => {
  C._olvidar();
  fs.rmSync(C.COLMENA.ARCHIVO, { recursive: true, force: true });
  configuracion.colmena = { servidor: SERVIDOR };
  const servidor = servidorFalso();
  C._dep.fetch = (...a) => servidor.fetch(...a);
  C._dep.ahora = () => AHORA.getTime();
  C._dep.ejecutar = async () => ({ stdout: "" });
  C._dep.estado = async () => ({
    version: "v3.14.0", node: "v26.4.0", zona: "America/Montevideo", baileys: { version: "7", parche: "puesto" }, encendidaMs: 1000, conectado: true, conectadaMs: 1000,
    ia: { modelo: null, enPausa: [] }, descargas: { enCurso: 0, enCola: 0 }, pendientes: [], backup: null, baseBytes: 1, grupos: 2, usuarios: 2, plugins: 2,
    cache: { grupos: 2, aciertos: 0, pedidos: 0 }, reenvios: { hoy: 0, semana: 0, desde: null }, enMemoria: { chats: 0, grupos: 0, mensajes: 0 }, memoriaBytes: 1, carga: 0, bateria: null,
  }); // prettier-ignore
  assert.equal((await C.conectar(CODIGO)).ok, true);

  veces(12, () => F.sumarMensajeHora(GRUPO, dia(0), 10));
  veces(5, () => F.sumarMensajeHora(OTRO, dia(1), 10));
  veces(6, () => F.sumarEnvioBot(GRUPO, dia(0), 9, "texto"));
  veces(2, () => F.sumarEnvioBot("privado", dia(0), 9, "multimedia"));
  veces(3, () => F.sumarEnvioBot(OTRO, dia(0), 9, "reaccion"));
  veces(1, () => F.sumarEnvioBot(OTRO, dia(0), 9, "borrado"));
  veces(5, () => F.sumarEnvioBot(OTRO, dia(0), 9, "otro"));
  veces(4, () => F.sumarUsoComando(GRUPO, dia(0), "menu"));
  veces(1, () => F.sumarUsoComando("privado", dia(1), "play"));

  servidor.pedidos.length = 0;
  assert.equal((await C.latir()).ok, true);
  const { usage } = servidor.pedidos[0].cuerpo;
  assert.deepEqual(Object.keys(usage), ["days", "top_commands"]);
  assert.equal(usage.days.length, 7);
  assert.deepEqual(usage.days.at(-1), { date: "2026-11-30", messages: 12, sent: { text: 6, media: 2, reactions: 3, deleted: 1, other: 5 }, commands: 4 });
  assert.deepEqual(usage.days.at(-2), { date: "2026-11-29", messages: 5, sent: { text: 0, media: 0, reactions: 0, deleted: 0, other: 0 }, commands: 1 });
  assert.deepEqual(usage.days[0], { date: "2026-11-24", messages: 0, sent: { text: 0, media: 0, reactions: 0, deleted: 0, other: 0 }, commands: 0 });
  assert.deepEqual(usage.top_commands, [{ name: "menu", uses: 4 }, { name: "play", uses: 1 }]);
  const cable = JSON.stringify(servidor.pedidos[0].cuerpo);
  for (const dato of [GRUPO, OTRO, GRUPO.split("@")[0], OTRO.split("@")[0], "@g.us", "privado"]) assert.ok(!cable.includes(dato), `el aviso lleva «${dato}»`);

  // With nothing to add, what the state alone gives: no days, no commands.
  assert.deepEqual(C.paraElServidor(await C._dep.estado(), null, AHORA.getTime()).usage, { days: [], top_commands: [] });
});

test("uso: si los totales no se pueden leer, el aviso no sale y queda anotado", async () => {
  const real = C._dep.uso;
  const pedidas = [];
  C._dep.uso = (ahora) => {
    pedidas.push(ahora);
    throw new Error("la base está cerrada");
  };
  try {
    assert.deepEqual(await C.latir(), { en: AHORA.getTime(), ok: false, motivo: "no pude leer mi estado: la base está cerrada", esperaMs: 5 * 60 * 1000 });
    // Asked for the week of the moment the heartbeat is stamped with.
    assert.deepEqual(pedidas, [AHORA]);
  } finally {
    C._dep.uso = real;
  }
  assert.equal((await C.latir()).ok, true);
});
