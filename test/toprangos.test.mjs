import { test, before } from "node:test";
import assert from "node:assert/strict";
import { prepararBase, ultimoEnviado } from "./helpers.mjs";
import { numeroReciclado, filaVieja, soloPorNumero, owner, botEnGrupo } from "./identidad-escenarios.mjs";
import { conexion } from "../lib/conexion.js";

// .toprangos (lib/rangos.js, plugins/rango-top.js): the group's highest ranks, with each one's days and messages. Each
// test in a group of its own: the top goes over everyone the group lists with a row that has it.
let F, R, Top;
const DIA = 24 * 60 * 60 * 1000;
const AHORA = Date.now();
before(async () => {
  ({ F } = await prepararBase("toprangos"));
  R = await import("../lib/rangos.js");
  Top = (await import("../plugins/rango-top.js")).default;
});

// A row's data in a group, written straight to that row (by its own id, a LID or a number), and nothing else there.
const enGrupo = (chat, fila, datos) => db.prepare("UPDATE users SET inGroup = ? WHERE lid = ?").run(JSON.stringify({ [chat]: datos }), fila);
// Someone with their row, n being theirs: `mensajes` counted in the group and, with `dias`, that many days in it; without
// them, no "desde", as a row from before the ranks.
function persona(chat, n, { mensajes, dias = null, nombre = `Persona ${n}`, apodo = "", genero = "" }) {
  const lid = `${n}@lid`;
  F.initDataDB({ chat, sender: lid, senderJid: `59898${String(n).padStart(6, "0")}@s.whatsapp.net`, pushName: nombre });
  F.updateUser(lid, { apodo, genero });
  enGrupo(chat, lid, { messageCount: mensajes, ...(dias == null ? {} : { desde: AHORA - dias * DIA }) });
  return lid;
}
const participantes = (...ids) => ids.map((id) => ({ id, admin: null }));
const CABEZA = "🎖️ *TOP DE RANGOS*\n_Por rango; con el mismo rango, primero el que mandó más mensajes._\n\n";

test("toprangos: por rango; con el mismo, por mensajes y después por días; solo los del grupo con mensajes, sin el bot ni el owner", (t) => {
  const C = "orden@g.us";
  const leyenda = persona(C, 101, { mensajes: 12000, dias: 400 });
  const veterana = persona(C, 102, { mensajes: 2500, dias: 100, genero: "mujer" });
  const habitue = persona(C, 103, { mensajes: 450, dias: 10 });
  const habitueDeAntes = persona(C, 104, { mensajes: 150, dias: 200 }); // more days, fewer messages
  const charlatan = persona(C, 105, { mensajes: 5000, dias: 3 }); // more messages than most, and still Nuevo
  const cinco = persona(C, 106, { mensajes: 20, dias: 5 });
  const seis = persona(C, 107, { mensajes: 20, dias: 6 });
  const recien = persona(C, 108, { mensajes: 1, dias: 1 });
  const callado = persona(C, 109, { mensajes: 0, dias: 50 });
  persona(C, 110, { mensajes: 30000, dias: 900 }); // left: their row stays, and their days kept running
  const { LID: dueno, X } = owner(t, 111);
  enGrupo(C, dueno, { messageCount: 20000, desde: AHORA - 500 * DIA });
  const bot = conexion.client.user;
  F.initDataDB({ chat: C, sender: bot.lid, senderJid: bot.jid, pushName: "Claudia" });
  enGrupo(C, bot.lid, { messageCount: 9000, desde: AHORA - 300 * DIA });

  const grupo = [...participantes(recien, cinco, callado, habitueDeAntes, leyenda, charlatan, seis, habitue, veterana), { id: dueno, phoneNumber: X, admin: "admin" }, botEnGrupo().porLid];
  assert.deepEqual(
    R.topRangos(C, grupo, { ahora: AHORA }).map((e) => e.usuario),
    [leyenda, veterana, habitue, habitueDeAntes, charlatan, seis, cinco, recien],
  );
  const lineas = [
    "1. Persona 101 — 👑 Leyenda · 400 días · 12000 mensajes",
    "2. Persona 102 — 🎖️ Veterana · 100 días · 2500 mensajes",
    "3. Persona 103 — 🧉 Habitué · 10 días · 450 mensajes",
    "4. Persona 104 — 🧉 Habitué · 200 días · 150 mensajes",
    "5. Persona 105 — 🌱 Nuevo · 3 días · 5000 mensajes",
    "6. Persona 107 — 🌱 Nuevo · 6 días · 20 mensajes",
    "7. Persona 106 — 🌱 Nuevo · 5 días · 20 mensajes",
    "8. Persona 108 — 🌱 Nuevo · 1 día · 1 mensaje",
  ];
  assert.equal(R.textoTopRangos(C, grupo, leyenda, { ahora: AHORA }), CABEZA + lineas.join("\n"));
  assert.equal(R.textoTopRangos("vacio@g.us", grupo, leyenda, { ahora: AHORA }), "🎖️ Todavía no hay mensajes contados de nadie que esté en el grupo.");
});

test("toprangos: a una fila de antes de los rangos le cuenta los días desde su primera actividad, como .rango, sin guardarlos", () => {
  const C = "viejos@g.us";
  const viejo = persona(C, 201, { mensajes: 300 });
  F.sumarMensajeDiario(C, viejo, "2026-08-01");
  F.sumarMensajeDiario(C, viejo, "2026-09-10");
  const sinNada = persona(C, 202, { mensajes: 5 }); // no "desde" and no activity: today, as .rango takes it
  const grupo = participantes(viejo, sinNada);
  const top = R.topRangos(C, grupo, { ahora: AHORA });
  assert.equal(F.getUser(viejo).inGroup[C].desde, undefined, "el top no guarda nada");
  const r = R.rangoDe(C, viejo, F.getUser(viejo), AHORA); // .rango works them out and stores them
  assert.ok(F.getUser(viejo).inGroup[C].desde > 0);
  assert.ok(r.dias > 90);
  assert.deepEqual(top.map((e) => [e.usuario, e.dias, e.rango.clave]), [[viejo, r.dias, r.rango.clave], [sinNada, 0, "nuevo"]]);
  assert.deepEqual(R.topRangos(C, grupo, { ahora: AHORA }).map((e) => e.dias), [r.dias, 0], "y con los días ya guardados, lo mismo");
});

test("toprangos: los diez primeros y, si no entraste, tu puesto abajo; el owner no entra, y se le dice por qué", (t) => {
  const C = "pie@g.us";
  const gente = Array.from({ length: 12 }, (_, i) => persona(C, 301 + i, { mensajes: 100 - i, dias: 1 }));
  // the last one, listed with their number too
  const grupo = [...participantes(...gente.slice(0, 11)), { id: gente[11], phoneNumber: "59898000312@s.whatsapp.net", admin: null }];
  const texto = (quien, g = grupo) => R.textoTopRangos(C, g, quien, { ahora: AHORA });
  assert.equal(texto(gente[0]).split("\n").filter((l) => /^\d+\. /.test(l)).length, 10);
  assert.match(texto(gente[9]), /\n10\. Persona 310 — 🌱 Nuevo · 1 día · 91 mensajes$/, "el décimo ve su línea, y nada más");
  assert.match(texto(gente[10]), /\n10\. Persona 310 — .*\n\nVos: puesto 11 de 12 — 🌱 Nuevo · 1 día · 90 mensajes$/, "el undécimo, abajo");
  assert.match(texto(gente[11]), /\n10\. Persona 310 — .*\n\nVos: puesto 12 de 12 — 🌱 Nuevo · 1 día · 89 mensajes$/);
  assert.equal(texto("59898000312@s.whatsapp.net"), texto(gente[11]), "pidiéndolo con su número, lo mismo");
  assert.doesNotMatch(texto("nadie@lid"), /Vos/, "quien no está en el grupo no tiene puesto");
  const { LID: dueno, X } = owner(t, 313);
  enGrupo(C, dueno, { messageCount: 5000, desde: AHORA - 400 * DIA });
  const conElDueno = [...grupo, { id: dueno, phoneNumber: X, admin: "admin" }];
  assert.match(texto(dueno, conElDueno), /\n10\. Persona 310 — .*\n\n🗿 Vos no entrás: el rango de owner no se gana con días ni mensajes\.$/);
});

test("toprangos: cada uno con su fila, la de su LID primero, como lo liste el grupo", () => {
  const C = "ids@g.us";
  const r = numeroReciclado(401); // X was VIEJO's, and is NUEVO's now
  enGrupo(C, r.VIEJO, { messageCount: 999, desde: AHORA - 300 * DIA });
  enGrupo(C, r.NUEVO, { messageCount: 5, desde: AHORA - 2 * DIA });
  const v = filaVieja(402); // their LID's row, and the one keyed by their number from before LIDs
  enGrupo(C, v.LID, { messageCount: 40, desde: AHORA - 8 * DIA });
  enGrupo(C, v.X, { messageCount: 7000, desde: AHORA - 800 * DIA });
  const s = soloPorNumero(403); // known by their number alone
  enGrupo(C, s.X, { messageCount: 30, desde: AHORA - 4 * DIA });
  for (const [como, nuevo] of [["NUEVO por LID", r.porLid], ["NUEVO por número", r.porNumero]]) {
    const grupo = [...nuevo, { id: v.X, lid: v.LID, admin: null }, ...s.porNumeroSinLid];
    assert.deepEqual(
      R.topRangos(C, grupo, { ahora: AHORA }).map((e) => [e.usuario, e.mensajes, e.dias]),
      [[v.LID, 40, 8], [s.X, 30, 4], [r.NUEVO, 5, 2]],
      como,
    );
    assert.equal(
      R.textoTopRangos(C, grupo, r.NUEVO, { ahora: AHORA }),
      `${CABEZA}1. Persona — 🌱 Nuevo · 8 días · 40 mensajes\n2. Por número — 🌱 Nuevo · 4 días · 30 mensajes\n3. Nuevo — 🌱 Nuevo · 2 días · 5 mensajes`,
      como,
    );
  }
  // Whoever has the number now and never wrote in the group doesn't get the messages of whoever had it before.
  const otro = numeroReciclado(404);
  enGrupo("ids2@g.us", otro.VIEJO, { messageCount: 999, desde: AHORA - 300 * DIA });
  for (const [como, nuevo] of [["por LID", otro.porLid], ["por número", otro.porNumero]]) assert.deepEqual(R.topRangos("ids2@g.us", nuevo, { ahora: AHORA }), [], como);
});

test(".toprangos: por nombre y sin arrobar a nadie; con nombres o numeros al final, como las otras listas", async () => {
  const C = "plugin@g.us";
  const tito = persona(C, 501, { mensajes: 600, dias: 40, nombre: "Carlos", apodo: "Tito" });
  const ana = persona(C, 502, { mensajes: 120, dias: 9, nombre: "Ana" });
  const participants = participantes(ana, tito);
  const pedir = async (text) => {
    await Top.run({ chat: C, sender: ana, isGroup: true }, { client: conexion.client, command: "toprangos", text, participants });
    return ultimoEnviado().msg;
  };
  assert.deepEqual(await pedir(""), { text: `${CABEZA}1. Tito — 🪑 De la casa · 40 días · 600 mensajes\n2. Ana — 🧉 Habitué · 9 días · 120 mensajes` });
  assert.match((await pedir("nombres")).text, /\n1\. Carlos \(Tito\) — 🪑 De la casa · 40 días · 600 mensajes\n2\. Ana — /);
  assert.match((await pedir("numeros")).text, /\n1\. \+59898000501 \(Tito\) — 🪑 .*\n2\. \+59898000502 \(Ana\) — 🧉 /);
  assert.match(R.textoRangos(), /\.rango @alguien · los más altos del grupo: \.toprangos$/, ".rangos lo nombra");
});
