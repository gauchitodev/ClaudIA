// .aceptar and .rechazar (plugins/pareja-aceptar.js, pareja-rechazar.js) are the couples' alone, and people try them on
// anything Claudia asks them: a job offer, a duel. Replying to her with them used to answer "write .aceptar @her, but
// without replying to her messages", and doing that, the same again. Now they say what waits on whoever writes them,
// with the commands that answer it (lib/por-contestar.js), and replying to a couple request answers that request.
import { test, before, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import { prepararBase, clienteFalso, fijarSaldo } from "./helpers.mjs";
import { conDosFilas, usyncFalso, mensaje, digitos } from "./identidad-escenarios.mjs";
import { conexion } from "../lib/conexion.js";
import { cargados } from "../lib/plugins-cargados.js";
import txt from "../lib/strings.js";

const GRUPO = "120363000000000071@g.us";
const OTRO_GRUPO = "120363000000000072@g.us";
const BOT = { id: "59800000001:5@s.whatsapp.net", lid: "200000000000001@lid", jid: "59800000001@s.whatsapp.net", name: "Claudia" };
const ANA = "300000000000071@lid"; // has a company
const BETO = "300000000000072@lid"; // the one with things to answer
const CARO = "300000000000073@lid";
const DANI = "300000000000074@lid";
const DIA = 24 * 60 * 60 * 1000;
const PLUGINS = path.join(import.meta.dirname, "..", "plugins");

let F, Par, Fam, E, L, B, P, S, D, A, porContestar, handleMessage, client;
before(async () => {
  ({ F } = await prepararBase("por-contestar"));
  (await import("../lib/wa-socket.js")).serialize(); // what turns Baileys' message into the bot's m, quote included
  ({ handleMessage } = await import("../handle-message.js"));
  Par = await import("../lib/parejas.js");
  Fam = await import("../lib/familia.js");
  E = await import("../lib/empresas.js");
  L = await import("../lib/laburos.js");
  B = await import("../lib/banco.js");
  P = await import("../lib/pueblo.js");
  S = await import("../lib/servicios.js");
  D = await import("../lib/duelos.js");
  A = await import("../lib/aura.js");
  ({ porContestar } = await import("../lib/por-contestar.js"));
  cargados.plugins = {};
  for (const archivo of ["pareja-elegir.js", "pareja-aceptar.js", "pareja-rechazar.js", "coins-empleados.js", "coins-duelo.js"]) cargados.plugins[archivo] = (await import(`../plugins/${archivo}`)).default;
});

const limpiarRetos = () => {
  for (const d of [...D.duelos.values(), ...A.desafios.values()]) clearTimeout(d.timeout);
  D.duelos.clear();
  A.desafios.clear();
  A.olvidarDuelosDeAura();
};
// Each test starts with nobody owing an answer, and with Ana owning a company that hires footballers.
beforeEach(() => {
  limpiarRetos();
  for (const tabla of ["users", "chats", "parejas", "exparejas", "solicitudes_pareja", "solicitudes_adopcion", "familia_hijos", "empresas", "empresas_ofertas", "empresas_empleados", "laburos", "servicios", "banco_prestamos", "pueblos"]) db.exec(`DELETE FROM ${tabla}`);
  for (const [quien, nombre] of [[ANA, "Ana"], [BETO, "Beto"], [CARO, "Caro"], [DANI, "Dani"]]) {
    F.initDataDB({ chat: GRUPO, sender: quien, senderJid: "", pushName: nombre });
    fijarSaldo(F, GRUPO, quien, 5000);
  }
  assert.ok(L.tomarLaburo(GRUPO, ANA, "futbolista").ok);
  db.prepare(`UPDATE laburos SET cobros = ? WHERE usuario = ?`).run(L.cobrosParaNivel(L.LABURO.NIVEL_MAX), ANA);
  assert.ok(E.fundar(GRUPO, ANA, "La Canchita").ok);
  client = {
    ...clienteFalso(),
    user: BOT,
    decodeJid: (j) => (typeof j === "string" ? j.replace(/:\d+@/, "@") : j),
    pushMessage: async () => {},
    readMessages: async () => {},
    ev: { emit() {}, on() {} },
    groupMetadata: async (id) => ({ id, subject: "Grupo", participants: [...[ANA, BETO, CARO, DANI].map((p) => ({ id: p, admin: null })), { id: BOT.lid, admin: "admin" }] }),
    sendPresenceUpdate: async () => {},
  };
  conexion.client = client;
});
after(limpiarRetos);

const arroba = (lid) => `@${digitos(lid)}`;
let numero = 0;
// Someone writes in the group, as Baileys hands it over; cita is the text of the message they reply to, Claudia's
// unless citaDe says whose. Returns what she answered.
async function dice(quien, text, { nombra = [], cita = null, citaDe = BOT.lid } = {}) {
  globalThis.enviados = [];
  const contextInfo = { mentionedJid: nombra, ...(cita && { stanzaId: `3EB0CLAUDIA${numero}`, participant: citaDe, quotedMessage: { extendedTextMessage: { text: cita } } }) };
  await handleMessage.call(client, {
    key: { remoteJid: GRUPO, fromMe: false, id: `PORCONT${String(++numero).padStart(8, "0")}`, participant: quien },
    message: { extendedTextMessage: { text, contextInfo } },
    messageTimestamp: Math.floor(Date.now() / 1000),
    pushName: "",
    _upsertType: "notify",
    _llegada: Date.now(),
  });
  return globalThis.enviados.map((e) => e.msg?.text).filter(Boolean).join(" | ");
}
const contratar = () => dice(ANA, `.contratar ${arroba(BETO)} futbolista 30`, { nombra: [BETO] });
const pedirle = (de, a) => dice(de, `.pareja ${arroba(a)}`, { nombra: [a] });
const soloParejas = (comando, ...lineas) => `*.${comando}* es solo para los pedidos de pareja. Lo tuyo se contesta así:\n${lineas.join("\n")}`;
const SIN_NADA = (comando) => `*.${comando}* es solo para los pedidos de pareja, y acá no tenés ninguno.`;
const VARIAS = (...lineas) => `Tenés varias cosas para contestar. Escribí el comando de la que quieras:\n${lineas.join("\n")}`;
const OFERTA = "▸ La oferta de laburo: .firmar o .rechazaroferta";
const pedidoDe = (quien) => `▸ El pedido de pareja de ${arroba(quien)}: .aceptar ${arroba(quien)} o .rechazar ${arroba(quien)}`;

test("a una oferta de laburo, .aceptar dice que se firma con .firmar: respondiéndole a Claudia, nombrándola, suelto o nombrando al patrón", async () => {
  const oferta = await contratar();
  assert.match(oferta, /\.firmar acepta/);
  assert.equal(await dice(BETO, ".aceptar", { cita: oferta }), soloParejas("aceptar", OFERTA));
  assert.equal(await dice(BETO, `.aceptar ${arroba(BOT.lid)}`, { nombra: [BOT.lid] }), soloParejas("aceptar", OFERTA), "lo que antes le mandaba a hacer");
  assert.equal(await dice(BETO, ".aceptar"), soloParejas("aceptar", OFERTA));
  assert.equal(await dice(BETO, `.aceptar ${arroba(ANA)}`, { nombra: [ANA] }), `${txt.parejaNoAccept(ANA)}\n\nTenés para contestar:\n${OFERTA}`);
  assert.equal(await dice(BETO, ".rechazar", { cita: oferta }), soloParejas("rechazar", OFERTA));
  assert.equal(await dice(BETO, `.rechazar ${arroba(ANA)}`, { nombra: [ANA] }), `${txt.parejaNoReject(ANA)}\n\nTenés para contestar:\n${OFERTA}`);
  assert.deepEqual([Par.parejaDe(BETO), E.ofertasPorFirmar(GRUPO, BETO).length], [null, 1], "la oferta sigue en pie, y nadie quedó de novio");

  // Someone else's, with nothing of their own to answer.
  assert.equal(await dice(CARO, ".aceptar", { cita: oferta }), SIN_NADA("aceptar"));
  assert.equal(await dice(CARO, ".rechazar"), SIN_NADA("rechazar"));
  // And what it says to write is what signs it.
  assert.match(await dice(BETO, ".firmar", { cita: oferta }), /✍️ Firmado/);
  assert.equal(await dice(BETO, ".aceptar", { cita: oferta }), SIN_NADA("aceptar"));
});

// The boss may be the partner or a relative as well: those answers came first, and said nothing of the job.
test("si el patrón es la pareja o un pariente, .aceptar nombrándolo también dice lo de la oferta", async () => {
  await contratar();
  Par.fijarPareja(ANA, BETO);
  const deParejas = `${txt.parejaAlready(ANA)}\n\nTenés para contestar:\n${OFERTA}`;
  assert.equal(await dice(BETO, `.aceptar ${arroba(ANA)}`, { nombra: [ANA] }), deParejas);
  assert.equal(await dice(BETO, `.rechazar ${arroba(ANA)}`, { nombra: [ANA] }), deParejas);
  Par.terminarPareja(ANA);
  F.crearAdopcion(BETO, ANA, CARO, Date.now());
  const pariente = await dice(BETO, `.aceptar ${arroba(ANA)}`, { nombra: [ANA] });
  assert.match(pariente, /^🤢 ¡Es .+! Pareja con un familiar no, respete\.\n\nTenés para contestar:\n/);
  assert.ok(pariente.endsWith(OFERTA), pariente);
  assert.deepEqual(globalThis.enviados.find((e) => e.msg?.text).msg.mentions, [], "no arroba a nadie");
});

test("respondiendo al pedido de pareja, .aceptar y .rechazar contestan ese pedido", async () => {
  const pedido = await pedirle(CARO, BETO);
  assert.match(pedido, new RegExp(`\\*\\.aceptar\\* ${arroba(CARO)}`));
  assert.equal(await dice(DANI, ".aceptar", { cita: pedido }), txt.parejaNoAccept(CARO), "el de otra persona no");
  assert.equal(await dice(CARO, ".aceptar", { cita: pedido }), txt.parejaWhoSender, "ni quien lo hizo");
  assert.equal(await dice(BETO, ".aceptar", { cita: pedido }), txt.parejaAccept(BETO, CARO));
  assert.equal(Par.parejaDe(BETO)?.pareja, CARO);
  Par.terminarPareja(BETO);

  const otro = await pedirle(DANI, BETO);
  assert.equal(await dice(BETO, ".rechazar", { cita: otro }), txt.parejaRechazar(BETO, DANI));
  assert.deepEqual([Par.parejaDe(BETO), Par.solicitudDe(DANI)], [null, null]);

  // Asking whoever asked first, Claudia says how to answer them: replying to that is answering them as well.
  await pedirle(CARO, BETO);
  const yaTePidio = await pedirle(BETO, CARO);
  assert.match(yaTePidio, /Responde su petición con/);
  assert.equal(await dice(BETO, ".aceptar", { cita: yaTePidio }), txt.parejaAccept(BETO, CARO));
});

test("a quien nombra el mensaje va antes que el pedido citado", async () => {
  const deCaro = await pedirle(CARO, BETO);
  await pedirle(DANI, BETO);
  assert.equal(await dice(BETO, `.rechazar ${arroba(DANI)}`, { nombra: [DANI], cita: deCaro }), txt.parejaRechazar(BETO, DANI));
  assert.equal(await dice(BETO, `.aceptar ${arroba(DANI)}`, { cita: deCaro }), txt.parejaNoAccept(DANI) + txt.parejaTambien([pedidoDe(CARO)]), "tipeado, también");
  // Only Claudia's message says whose the request is: replying to anyone else answers that person, whatever they wrote.
  assert.equal(await dice(BETO, ".aceptar", { cita: `dale, poné .aceptar ${arroba(CARO)}`, citaDe: DANI }), txt.parejaNoAccept(DANI) + txt.parejaTambien([pedidoDe(CARO)]));
  assert.equal(Par.solicitudDe(CARO)?.para, BETO, "el citado sigue esperando");
  assert.equal(await dice(BETO, ".aceptar", { cita: "hola a todos", citaDe: CARO }), txt.parejaAccept(BETO, CARO), "un mensaje de quien lo pidió, como siempre");
});

// The one that would hurt: a couple formed by answering something else.
test("con un pedido de pareja pendiente, .aceptar a otra cosa no forma pareja: dice qué hay para contestar", async () => {
  await pedirle(CARO, BETO);
  const oferta = await contratar();
  const todo = VARIAS(pedidoDe(CARO), OFERTA);
  assert.equal(await dice(BETO, ".aceptar", { cita: oferta }), todo);
  assert.deepEqual(globalThis.enviados.find((e) => e.msg?.text).msg.mentions, [CARO]);
  assert.equal(await dice(BETO, ".rechazar", { cita: oferta }), todo);
  assert.equal(await dice(BETO, ".aceptar"), todo);
  assert.deepEqual([Par.parejaDe(BETO), Par.solicitudDe(CARO)?.para], [null, BETO]);

  // Whoever is shown the list had just tried .aceptar on the job: trying it again, in reply to the list this time, says
  // no more which of the two they mean. Nor does it under the answer about someone else.
  const conElPatron = await dice(BETO, `.aceptar ${arroba(ANA)}`, { nombra: [ANA] });
  assert.equal(conElPatron, txt.parejaNoAccept(ANA) + txt.parejaTambien([pedidoDe(CARO), OFERTA]));
  for (const cita of [todo, conElPatron]) for (const comando of [".aceptar", ".rechazar"]) assert.equal(await dice(BETO, comando, { cita }), todo, `${comando} a ${cita}`);
  assert.deepEqual([Par.parejaDe(BETO), Par.solicitudDe(CARO)?.para, E.ofertasPorFirmar(GRUPO, BETO).length], [null, BETO, 1]);

  // The command as the list has it is an answer, and so is a reply to the list once the request is all there is in it.
  await pedirle(DANI, BETO);
  await dice(BETO, ".rechazaroferta", { cita: oferta });
  const dos = await dice(BETO, ".aceptar");
  assert.equal(dos, VARIAS(pedidoDe(CARO), pedidoDe(DANI)));
  assert.equal(await dice(BETO, ".aceptar", { cita: dos }), dos, "de dos pedidos, tampoco dice cuál");
  assert.equal(await dice(BETO, `.rechazar ${arroba(DANI)}`, { nombra: [DANI], cita: dos }), txt.parejaRechazar(BETO, DANI));
  const uno = await dice(BETO, ".aceptar");
  assert.equal(uno, `Tenés para contestar:\n${pedidoDe(CARO)}`);
  assert.equal(await dice(BETO, ".aceptar", { cita: uno }), txt.parejaAccept(BETO, CARO));
});

const lineas = async (quien, chat = GRUPO) => (await porContestar(client, mensaje({ chat, sender: quien }), [])).lineas;
const pueblo = () => {
  P.nacer(GRUPO);
  F.updateChat(GRUPO, { pueblo: 1 });
};
// The good that broke down, with Dani, who's a mechanic, picked to fix it: the price is Dani's to say, and then Beto's
// to take.
const conMecanico = () => {
  pueblo();
  assert.ok(L.tomarLaburo(GRUPO, DANI, "mecanico").ok);
  S.ofrecerServicio(GRUPO, BETO, "bien", { bien: 1, bienNombre: "El camión", empresaNombre: "Fletes", tipo: "camionero" });
  assert.ok(S.elegirServicio(GRUPO, BETO, 1).ok);
};
// [what it is, how it comes up, whom it waits on, its line]
const COSAS = [
  ["un pedido de pareja", () => Par.pedirPareja(CARO, BETO, GRUPO), BETO, pedidoDe(CARO)],
  ["una propuesta de casamiento", () => (Par.fijarPareja(BETO, CARO, Date.now() - 8 * DIA), Par.proponerCasamiento(CARO)), BETO, "▸ La propuesta de casamiento: .si o .no"],
  ["un pedido de adopción", () => (Par.fijarPareja(ANA, CARO), Par.fijarCasamiento(ANA, CARO), Fam.pedirAdopcion(GRUPO, CARO, BETO)), BETO, "▸ El pedido de adopción: .si o .no"],
  ["una batalla de aura", () => A.desafiarAura(GRUPO, { retador: CARO, retado: BETO, participants: [CARO, BETO].map((id) => ({ id, admin: null })) }), BETO, "▸ La batalla de aura: .aura si o .aura no"],
  ["una oferta de laburo", () => E.ofrecer(GRUPO, ANA, BETO, "futbolista", 30), BETO, OFERTA],
  ["una baja de sueldo", () => (E.ofrecer(GRUPO, ANA, BETO, "futbolista", 30), E.firmar(GRUPO, BETO), E.cambiarSueldo(GRUPO, ANA, { usuario: BETO }, 20)), BETO, "▸ El sueldo que te proponen: .firmar o .rechazaroferta"],
  ["una contraoferta", () => (E.ofrecer(GRUPO, ANA, BETO, "futbolista", 30), E.contraofertar(GRUPO, BETO, 38)), ANA, "▸ El sueldo que te piden: .firmar o .rechazaroferta"],
  ["un pedido de aumento", () => (E.ofrecer(GRUPO, ANA, BETO, "futbolista", 30), E.firmar(GRUPO, BETO), E.pedirAumento(GRUPO, BETO, 35)), ANA, "▸ El sueldo que te piden: .firmar o .rechazaroferta"],
  ["un préstamo", () => (pueblo(), B.ofrecerPrestamo(GRUPO, CARO, BETO, 200, 10, 14)), BETO, "▸ El préstamo: .firmarprestamo o .rechazarprestamo"],
  ["un trabajo que ponerle precio", () => (conMecanico(), { ok: true }), DANI, "▸ El trabajo que te encargan: .cobro <precio> o .cobro no"],
  ["el precio de un trabajo", () => (conMecanico(), S.ponerPrecio(GRUPO, DANI, 60)), BETO, "▸ El precio que te pasaron: .trato o .regateo <precio>"],
  ["un duelo", () => D.desafiar(GRUPO, CARO, BETO, 20, "dado"), BETO, "▸ El duelo: .acepto o .rechazo"],
];
for (const [que, pasa, quien, linea] of COSAS) {
  test(`${que}: le espera a quien le toca contestar, en ese grupo, y a nadie más`, async () => {
    for (const p of [ANA, BETO, CARO, DANI]) assert.deepEqual(await lineas(p), [], "nadie debe nada");
    const r = pasa();
    assert.ok(r.ok, JSON.stringify(r));
    for (const p of [ANA, BETO, CARO, DANI]) assert.deepEqual(await lineas(p), p === quien ? [linea] : [], `a ${F.getUser(p).pushName}`);
    // A proposal is between two people, wherever they are, and its .si works in any group.
    assert.deepEqual(await lineas(quien, OTRO_GRUPO), que.includes("casamiento") ? [linea] : [], "en otro grupo");
  });
}

test("cada comando que nombran las líneas existe, y no hay ninguna sin probar", async () => {
  const cmds = new Set();
  for (const archivo of fs.readdirSync(PLUGINS).filter((f) => f.endsWith(".js"))) for (const c of [(await import(`../plugins/${archivo}`)).default?.cmd || []].flat()) cmds.add(String(c));
  const nombrados = COSAS.flatMap(([, , , linea]) => [...linea.matchAll(/ \.([a-z]+)/g)].map(([, c]) => c));
  assert.deepEqual([...new Set(nombrados)].filter((c) => !cmds.has(c)), []);
  // Each line has two ways to answer, and the kinds in the code are all in COSAS.
  for (const [, , , linea] of COSAS) assert.match(linea, /: \.\S.* o \.\S/);
  const enElCodigo = fs.readFileSync(path.join(PLUGINS, "..", "lib", "por-contestar.js"), "utf8").match(/"(El|La) [^"]+"/g).map((s) => s.slice(1, -1));
  assert.deepEqual(enElCodigo.filter((s) => !COSAS.some(([, , , linea]) => linea.startsWith(`▸ ${s}:`))), []);
});

test("lo vencido no espera, ni la economía con .monedas off, ni el préstamo sin pueblo", async () => {
  Par.pedirPareja(CARO, BETO, GRUPO, Date.now() - 8 * DIA);
  F.guardarSolicitudAdopcion(BETO, ANA, CARO, GRUPO, 0, Date.now() - (Fam.FAMILIA.DIAS_SOLICITUD + 1) * DIA);
  assert.deepEqual(await lineas(BETO), []);

  pueblo();
  assert.ok(E.ofrecer(GRUPO, ANA, BETO, "futbolista", 30).ok);
  assert.ok(B.ofrecerPrestamo(GRUPO, CARO, BETO, 200, 10, 14).ok);
  assert.ok(D.desafiar(GRUPO, CARO, BETO, 20, "dado").ok);
  assert.equal((await lineas(BETO)).length, 3);
  F.updateChat(GRUPO, { pueblo: 0 });
  assert.deepEqual((await lineas(BETO)).filter((l) => l.includes("préstamo")), [], "su comando dice que no hay banco");
  F.updateChat(GRUPO, { monedas: 0 });
  assert.deepEqual(await lineas(BETO), [], "sus comandos no corren");
});

// Asked by their LID, someone who writes from their number alone in a group that lists people by number answers from it
// (comoLoEsperan): what waits on the LID is theirs.
test("a quien escribe desde su número le espera lo que le pidieron por su LID", async (t) => {
  const { X, L: LID, porNumeroSinLid } = conDosFilas(971);
  usyncFalso(t, { [X]: LID }, client);
  assert.ok(Par.pedirPareja(CARO, LID, GRUPO).ok);
  fijarSaldo(F, GRUPO, LID, 100);
  assert.ok(D.desafiar(GRUPO, CARO, LID, 20, "dado").ok);
  const r = await porContestar(client, mensaje({ chat: GRUPO, sender: X, senderJid: X }), porNumeroSinLid);
  assert.deepEqual(r, { lineas: [pedidoDe(CARO), "▸ El duelo: .acepto o .rechazo"], mentions: [CARO] });
});
