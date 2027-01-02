import { test, before } from "node:test";
import assert from "node:assert/strict";
import { prepararBase, ultimoEnviado } from "./helpers.mjs";
import { numeroReciclado, conDosFilas, soloPorNumero, owner, botEnGrupo, digitos } from "./identidad-escenarios.mjs";
import { conexion } from "../lib/conexion.js";

// .conteo (lib/conteo.js, plugins/grupo-message-count.js): the ten who talk most in a group and, apart, the ones who
// left. Each test in a group of its own: the count goes over every row with messages counted there.
let F, C, Conteo;
before(async () => {
  ({ F } = await prepararBase("conteo"));
  C = await import("../lib/conteo.js");
  Conteo = (await import("../plugins/grupo-message-count.js")).default;
});

// A row's data in a group, written straight to that row (by its own id, a LID or a number), and nothing else there.
const enGrupo = (chat, fila, datos) => db.prepare("UPDATE users SET inGroup = ? WHERE lid = ?").run(JSON.stringify({ [chat]: datos }), fila);
// Someone with their row, n being theirs, and `mensajes` counted in the group.
function persona(chat, n, mensajes, { nombre = `Persona ${n}`, apodo = "" } = {}) {
  const lid = `${n}@lid`;
  F.initDataDB({ chat, sender: lid, senderJid: `59898${String(n).padStart(6, "0")}@s.whatsapp.net`, pushName: nombre });
  if (apodo) F.updateUser(lid, { apodo });
  enGrupo(chat, lid, { messageCount: mensajes });
  return lid;
}
const participantes = (...ids) => ids.map((id) => ({ id, admin: null }));
const CABEZA = "🏆 *LOS 10 QUE MÁS HABLAN EN ESTE GRUPO* 🏆\n\n";
const IDOS = "\n\n🚪 *Ya no están en el grupo*\n";
const filas = (lista) => lista.map((e) => [e.usuario, e.mensajes]);

test("conteo: los que están, por mensajes, y abajo, aparte, los que se fueron; nunca el bot, y el owner sí", (t) => {
  const G = "orden@g.us";
  const ana = persona(G, 101, 300);
  const beto = persona(G, 102, 1200);
  const cami = persona(G, 103, 1);
  const callado = persona(G, 104, 0);
  const ido = persona(G, 105, 5000); // left: their row keeps the count
  const ida = persona(G, 106, 2);
  const { LID: dueno, X } = owner(t, 107);
  enGrupo(G, dueno, { messageCount: 40 });
  const bot = conexion.client.user;
  F.initDataDB({ chat: G, sender: bot.lid, senderJid: bot.jid, pushName: "Claudia" });
  enGrupo(G, bot.lid, { messageCount: 9000 });
  // What someone has in another group is that group's, and a count that isn't a number is none.
  db.prepare("UPDATE users SET inGroup = ? WHERE lid = ?").run(JSON.stringify({ [G]: { messageCount: 300 }, "otro@g.us": { messageCount: 7777 } }), ana);
  db.prepare("UPDATE users SET inGroup = ? WHERE lid = ?").run(JSON.stringify({ [G]: { messageCount: "80" } }), callado);

  const grupo = [...participantes(cami, ana, callado, beto), { id: dueno, phoneNumber: X, admin: "admin" }, botEnGrupo().porLid];
  const { estan, idos } = C.conteoDelGrupo(G, grupo);
  assert.deepEqual(filas(estan), [[beto, 1200], [ana, 300], [dueno, 40], [cami, 1]]);
  assert.deepEqual(filas(idos), [[ido, 5000], [ida, 2]]);
  assert.deepEqual(C.textoConteo(G, grupo), {
    texto: `${CABEZA}1. Persona 102 — *1200* mensajes\n2. Persona 101 — *300* mensajes\n3. Owner — *40* mensajes\n4. Persona 103 — *1* mensaje${IDOS}1. Persona 105 — *5000* mensajes\n2. Persona 106 — *2* mensajes`,
    mentions: [],
  });
  assert.deepEqual(filas(C.conteoDelGrupo("otro@g.us", grupo).estan), [[ana, 7777]], "el otro grupo, con lo suyo");
});

test("conteo: diez de cada parte", () => {
  const G = "tope@g.us";
  const estan = Array.from({ length: 12 }, (_, i) => persona(G, 201 + i, 100 - i));
  Array.from({ length: 12 }, (_, i) => persona(G, 301 + i, 50 - i));
  const [arriba, abajo] = C.textoConteo(G, participantes(...estan)).texto.split(IDOS);
  assert.equal(arriba.split("\n").filter((l) => /^\d+\. /.test(l)).length, 10);
  assert.match(arriba, /\n10\. Persona 210 — \*91\* mensajes$/);
  assert.equal(abajo.split("\n").length, 10);
  assert.match(abajo, /^1\. Persona 301 — \*50\* mensajes\n/);
  assert.match(abajo, /\n10\. Persona 310 — \*41\* mensajes$/);
});

test("conteo: cada uno como lo muestra el grupo; el que tenía el número que ahora es de otro se fue, y sus mensajes con él", () => {
  const G = "ids@g.us";
  const r = numeroReciclado(401); // X was VIEJO's, and is NUEVO's now
  enGrupo(G, r.VIEJO, { messageCount: 999 });
  enGrupo(G, r.NUEVO, { messageCount: 5 });
  const d = conDosFilas(402); // two rows, the number's and the LID's, the group shows are one person's
  enGrupo(G, d.X, { messageCount: 30 });
  enGrupo(G, d.L, { messageCount: 12 });
  const s = soloPorNumero(403); // known by their number alone
  enGrupo(G, s.X, { messageCount: 7 });
  for (const [como, nuevo, dos] of [
    ["por LID", r.porLid, d.porLid],
    ["por número", r.porNumero, d.porNumero],
  ]) {
    const grupo = [...nuevo, ...dos, ...s.porNumeroSinLid];
    const { estan, idos } = C.conteoDelGrupo(G, grupo);
    assert.deepEqual(filas(estan), [[d.L, 42], [s.X, 7], [r.NUEVO, 5]], como);
    assert.deepEqual(filas(idos), [[r.VIEJO, 999]], como);
    assert.equal(C.textoConteo(G, grupo).texto, `${CABEZA}1. Por LID — *42* mensajes\n2. Por número — *7* mensajes\n3. Nuevo — *5* mensajes${IDOS}1. Viejo — *999* mensajes`, como);
  }
});

test("conteo: sin la lista del grupo, todos juntos y sin arrobar a nadie; sin mensajes, lo dice", () => {
  const G = "sinlista@g.us";
  persona(G, 501, 10);
  persona(G, 502, 20);
  for (const sinLista of [undefined, null, []]) {
    assert.deepEqual(C.textoConteo(G, sinLista, { etiquetar: true }), { texto: `${CABEZA}1. Persona 502 — *20* mensajes\n2. Persona 501 — *10* mensajes`, mentions: [] });
  }
  assert.equal(C.textoConteo("vacio@g.us", participantes("1@lid")).texto, `${CABEZA}Aún nadie ha enviado mensajes (o el contador está vacío).`);
  const H = "soloidos@g.us";
  const presente = persona(H, 503, 0);
  persona(H, 504, 8);
  assert.equal(C.textoConteo(H, participantes(presente)).texto, `${CABEZA}Nadie de los que están tiene mensajes contados todavía.${IDOS}1. Persona 504 — *8* mensajes`);
});

test(".conteo: cualquiera lo pide y no arroba a nadie; el de un admin o moderador sin nada más arroba a los que están", async () => {
  const G = "plugin@g.us";
  const tito = persona(G, 701, 600, { nombre: "Carlos", apodo: "Tito" });
  const ana = persona(G, 702, 120, { nombre: "Ana" });
  persona(G, 703, 50, { nombre: "Juan", apodo: "Juancho" }); // left, with a number on their row
  const participants = [
    { id: tito, phoneNumber: "59898000701@s.whatsapp.net", admin: null },
    { id: ana, phoneNumber: "59898000702@s.whatsapp.net", admin: "admin" },
  ];
  const pedir = async (text, isMod = false) => {
    await Conteo.run({ chat: G, sender: ana, isGroup: true }, { client: conexion.client, command: "conteo", text, participants, isMod });
    return ultimoEnviado().msg;
  };
  const porApodo = { text: `${CABEZA}1. Tito — *600* mensajes\n2. Ana — *120* mensajes${IDOS}1. Juancho — *50* mensajes` };
  assert.deepEqual(await pedir(""), porApodo, "a un miembro, por apodo y sin arrobar");
  assert.deepEqual(await pedir("", true), { text: `${CABEZA}1. @701 — *600* mensajes\n2. @702 — *120* mensajes${IDOS}1. Juancho — *50* mensajes`, mentions: [tito, ana] }, "un admin arroba a los que están, y al que se fue no");
  for (const palabra of ["alias", "apodo", "--alias", "—alias"]) assert.deepEqual(await pedir(palabra, true), porApodo, `un admin, con ${palabra}`);
  const porNumero = { text: `${CABEZA}1. +59898000701 (Tito) — *600* mensajes\n2. +59898000702 (Ana) — *120* mensajes${IDOS}1. Juancho (sin número) — *50* mensajes` };
  assert.deepEqual(await pedir("numero"), porNumero, "el número con el que el grupo los muestra; al que se fue, ninguno, aunque su fila lo tenga");
  assert.deepEqual(await pedir("--numero", true), porNumero);
  assert.deepEqual(await pedir("nombres", true), { text: `${CABEZA}1. Carlos (Tito) — *600* mensajes\n2. Ana — *120* mensajes${IDOS}1. Juan (Juancho) — *50* mensajes` });
});

test(".conteo: en un grupo que muestra a la gente por número, el admin arroba con ese número; sin la lista, a nadie, ni con número", async () => {
  const G = "pornumero@g.us";
  const s = soloPorNumero(801);
  enGrupo(G, s.X, { messageCount: 9 });
  const r = numeroReciclado(802);
  enGrupo(G, r.NUEVO, { messageCount: 4 });
  const pedir = async (participants, text = "") => {
    await Conteo.run({ chat: G, sender: s.X, isGroup: true }, { client: conexion.client, command: "conteo", text, participants, isMod: true });
    return ultimoEnviado().msg;
  };
  assert.deepEqual(await pedir([...s.porNumeroSinLid, ...r.porNumero]), { text: `${CABEZA}1. @${digitos(s.X)} — *9* mensajes\n2. @${digitos(r.X)} — *4* mensajes`, mentions: [s.X, r.X] });
  assert.deepEqual(await pedir([]), { text: `${CABEZA}1. Por número — *9* mensajes\n2. Nuevo — *4* mensajes` });
  // The number a row keeps may be someone else's by now: without the group to say, none.
  assert.deepEqual(await pedir(undefined, "numero"), { text: `${CABEZA}1. Por número (sin número) — *9* mensajes\n2. Nuevo (sin número) — *4* mensajes` });
});

test(".conteo: lo puede pedir cualquiera, sin que el bot sea admin, y el menú lo muestra a todos", async () => {
  assert.equal(Conteo.onlyGroup, true);
  for (const permiso of ["onlyMod", "onlyAdmin", "onlyOwner", "botAdmin"]) assert.equal(Conteo[permiso], undefined, permiso);
  const { entradasDelMenu, seccionesDelMenu } = await import("../lib/menu.js");
  const linea = entradasDelMenu(".", seccionesDelMenu(".", { Conteo })).filter((e) => e.cmd === "conteo");
  assert.deepEqual(
    linea.map((e) => e.seccion.para),
    ["todos"],
  );
});
