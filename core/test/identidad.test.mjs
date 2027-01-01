import { test } from "node:test";
import assert from "node:assert/strict";
import { crearConexion } from "../whatsapp/conexion.js";
import { crearIdentidad, expulsar, IDENTIDAD, lidSegunWhatsApp } from "../whatsapp/identidad.js";
import { crearLibreta } from "../whatsapp/libreta.js";
import { crearOwners } from "../whatsapp/owners.js";

// Who is who, and who the owners are, with the core's own book of people (libreta.js) and nothing else: what a bot that
// starts on the core alone has.
const [ANA, BETO, CARO] = ["300000000000001@lid", "300000000000002@lid", "300000000000003@lid"];
const [DE_ANA, DE_BETO] = ["59899000001@s.whatsapp.net", "59899000002@s.whatsapp.net"];
const GRUPO = [{ id: ANA, phoneNumber: DE_ANA, admin: "admin" }, { id: BETO }];

// A bot's own: its connection, with a WhatsApp that says who has each number (segun), and its people.
function bot({ owners = [], segun = {} } = {}) {
  const { conexion, idsDelBot } = crearConexion();
  const libreta = crearLibreta({ owners });
  const preguntas = [];
  conexion.client = {
    user: { jid: "59800000001@s.whatsapp.net", lid: "200000000000001@lid" },
    executeUSyncQuery: async (consulta) => {
      const numero = consulta.users[0].id;
      preguntas.push(numero);
      return { list: segun[numero] ? [{ id: numero, lid: segun[numero] }] : [] };
    },
  };
  return { conexion, libreta, preguntas, segun, client: conexion.client, I: crearIdentidad({ conexion, idsDelBot, libreta }), O: crearOwners({ conexion, libreta }) };
}

test("identidad: los dos ids de alguien salen de lo que escribió y de lo que dice el grupo", () => {
  const { I, libreta } = bot();
  libreta.anotar({ sender: BETO, senderJid: DE_BETO });
  const { lid, jid, participante } = I.identidadesDe([BETO], GRUPO);
  assert.deepEqual([lid, jid, participante], [BETO, DE_BETO, GRUPO[1]]);
  const ana = I.identidadesDe([DE_ANA], GRUPO);
  assert.deepEqual([ana.lid, ana.participante?.admin], [ANA, "admin"], "de ella solo sabe el grupo");
  assert.equal(I.esElBot("200000000000001@lid"), true);
  assert.equal(I.esElBot(ANA), false);
});

test("identidad: a quién nombra un mensaje: la mención, el número escrito a mano o el autor del que contesta", async () => {
  const { I, client, preguntas } = bot({ segun: { [DE_BETO]: BETO } });
  const nombra = (mas, text = "") => I.lidMencionadoActual(client, { chat: "g@g.us", sender: CARO, mentionedJid: [], ...mas }, text, GRUPO);
  assert.equal(await nombra({ mentionedJid: [ANA], quoted: { sender: BETO } }), ANA, "la mención antes que el citado");
  assert.equal(await nombra({ quoted: { sender: BETO } }), BETO);
  assert.equal(await nombra({}, "@59899000001 hola"), ANA, "el grupo dice de quién es el número");
  assert.deepEqual(preguntas, [], "y no hizo falta preguntar");
  assert.equal(await nombra({}, "@59899000002 hola"), BETO, "el grupo no lo dice, WhatsApp sí");
  assert.deepEqual(preguntas, [DE_BETO]);
  assert.ok(!(await nombra({}, "a nadie")));
});

// Without a row in the book, whoever a command points at is still someone to remove from the group.
test("identidad: el destinatario de un comando, con fila en la libreta o sin ella", async () => {
  const { I, client, libreta } = bot();
  const m = { chat: "g@g.us", sender: CARO, mentionedJid: [ANA] };
  const sinFila = await I.destinatarioActual(client, m, "", GRUPO);
  assert.deepEqual([sinFila.quien, sinFila.lid, sinFila.jid, sinFila.participante], [null, ANA, DE_ANA, GRUPO[0]]);
  libreta.anotar({ sender: ANA, senderJid: DE_ANA });
  const conFila = await I.destinatarioActual(client, m, "", GRUPO);
  assert.deepEqual([conFila.quien, conFila.filas], [ANA, [ANA]]);
});

// The number may be someone else's by now: WhatsApp is who knows.
test("identidad: de quién es un número se lo pregunta a WhatsApp, con un tope", async (t) => {
  const { client, preguntas } = bot({ segun: { [DE_ANA]: "300000000000001:12@lid" } });
  assert.equal(await lidSegunWhatsApp(client, DE_ANA), ANA, "sin el dispositivo");
  assert.equal(await lidSegunWhatsApp(client, DE_BETO), null);
  assert.equal(await lidSegunWhatsApp(client, ANA), null, "una LID no es un número");
  assert.deepEqual(preguntas, [DE_ANA, DE_BETO]);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  assert.equal(await lidSegunWhatsApp({ executeUSyncQuery: () => new Promise(() => {}) }, DE_ANA, 1), null, "si no contesta");
  assert.equal(IDENTIDAD.CONSULTA_MS, 3000);
});

test("identidad: sacar a alguien dice si WhatsApp lo hizo", async () => {
  const client = { groupParticipantsUpdate: async (chat, [id]) => [{ status: id === ANA ? "200" : "403" }] };
  assert.deepEqual(await expulsar(client, "g@g.us", ANA), { ok: true, status: "200" });
  assert.deepEqual(await expulsar(client, "g@g.us", BETO), { ok: false, status: "403" });
  assert.deepEqual(await expulsar({ groupParticipantsUpdate: async () => { throw new Error("sin red"); } }, "g@g.us", ANA), { ok: false, status: "sin red" });
});

// By the number alone, whoever had it before had the owner's powers until the owner wrote again.
test("owners: por su número, o por la LID que WhatsApp dice que lo tiene, y nadie más", async () => {
  const { O, segun, libreta } = bot({ owners: ["59899000001"], segun: { [DE_ANA]: ANA } });
  assert.equal(O.esOwnerConfirmado([ANA]), false, "todavía no preguntó");
  assert.equal(O.esOwnerConfirmado([ANA, DE_ANA]), true, "el mensaje trae su número");
  await O.confirmarOwners();
  assert.equal(O.esOwnerConfirmado([ANA]), true);
  assert.equal(O.esOwnerConfirmado([BETO]), false);
  libreta.anotar({ sender: BETO, senderJid: DE_ANA });
  assert.equal(O.esOwnerConfirmado([BETO]), false, "escribió con el número, pero WhatsApp dice que es de otra");
  segun[DE_ANA] = CARO;
  await O.confirmarOwners();
  assert.deepEqual([ANA, CARO].map((id) => O.esOwnerConfirmado([id])), [false, true]);
});
