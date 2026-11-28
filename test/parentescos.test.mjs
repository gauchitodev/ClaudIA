import { test, before } from "node:test";
import assert from "node:assert/strict";
import { prepararBase, G, ultimoEnviado } from "./helpers.mjs";
import { conexion } from "../lib/conexion.js";

// .parentesco, the relatives .familia lists and .listaparejas (lib/familia.js, lib/parejas.js). Families and couples
// are the same in every group; the lists only show the group's own people.
//
//   20 💍 21                1 💍 2
//      └ 7 💍 3 ────────────┘  └ 4 💍 9
//           └ 8 💍 16              └ 10 💍 23
//                └ 17                   └ 22
//   11 💞 12 (not married) · 13 and 14 broke up · 5 is nobody's relative

let F, Fa, P, Parentesco, ListaParejas;
const DIA = 24 * 60 * 60 * 1000;
const T0 = Date.UTC(2031, 0, 15, 12);
const L = (n) => `${n}@lid`;
const casar = (a, b, desde = T0 - 300 * DIA, casados = T0 - 200 * DIA) => {
  P.fijarPareja(L(a), L(b), desde);
  P.fijarCasamiento(L(a), L(b), casados);
};
const hijo = (h, a, b) => F.crearAdopcion(L(h), L(a), L(b), T0 - DIA);

before(async () => {
  ({ F } = await prepararBase("parentescos"));
  Fa = await import("../lib/familia.js");
  P = await import("../lib/parejas.js");
  Parentesco = (await import("../plugins/familia-parentesco.js")).default;
  ListaParejas = (await import("../plugins/lista-parejas.js")).default;
  for (const n of [1, 2, 3, 4, 5, 7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 20, 21, 22, 23]) F.initDataDB({ chat: G, sender: L(n), senderJid: "", pushName: `Persona ${n}` });
  casar(20, 21, T0 - 400 * DIA, T0 - 390 * DIA);
  casar(1, 2);
  hijo(3, 1, 2);
  hijo(4, 1, 2);
  hijo(7, 20, 21);
  casar(3, 7, T0 - 100 * DIA, T0 - 50 * DIA);
  hijo(8, 3, 7);
  casar(4, 9, T0 - 90 * DIA, T0 - 40 * DIA);
  hijo(10, 4, 9);
  casar(8, 16, T0 - 30 * DIA, T0 - 20 * DIA);
  hijo(17, 8, 16);
  casar(10, 23, T0 - 30 * DIA, T0 - 10 * DIA);
  hijo(22, 10, 23);
  P.fijarPareja(L(11), L(12), T0 - 5 * DIA);
  P.fijarPareja(L(13), L(14), T0 - 60 * DIA);
  P.terminarPareja(L(13));
});

test("parentesco: sangre, políticos, la pareja, los ex y los lejanos", () => {
  const es = (a, b) => Fa.parentescoEntre(L(a), L(b)); // what b is to a
  assert.equal(es(8, 10), "primo/a");
  assert.equal(es(8, 1), "abuelo/a");
  assert.equal(es(17, 1), "bisabuelo/a");
  assert.equal(es(1, 17), "bisnieto/a");
  assert.equal(es(7, 1), "suegro/a");
  assert.equal(es(1, 7), "yerno o nuera");
  assert.equal(es(7, 4), "cuñado/a");
  assert.equal(es(1, 20), "consuegro/a");
  assert.equal(es(3, 7), "esposo/a");
  assert.equal(es(11, 12), "pareja", "novios sin casar");
  assert.equal(es(13, 14), "ex pareja");
  assert.equal(es(17, 22), "pariente lejano/a", "primos segundos: comparten bisabuelos");
  assert.equal(es(5, 1), null);
  // The incest checks still look at blood only: in-laws can date.
  assert.equal(Fa.parentescoDe(L(7), L(4)), null);
  assert.equal(Fa.parentescoDe(L(8), L(10)), "tu primo/a");
});

test(".parentesco: con una mención, con dos, respondiendo a alguien, y sin nadie", async () => {
  const client = conexion.client;
  const correr = (sender, mencionados = [], quoted = null) => Parentesco.run({ chat: G, sender, isGroup: true, mentionedJid: mencionados, quoted }, { client, text: "", usedPrefix: "." });
  await correr(L(8), [L(1)]);
  assert.equal(ultimoEnviado().msg.text, "🧬 Persona 1 es tu abuelo/a.");
  await correr(L(8), [L(17), L(1)]);
  assert.equal(ultimoEnviado().msg.text, "🧬 Persona 17 es bisnieto/a de Persona 1.");
  await correr(L(1), [], { sender: L(7) });
  assert.equal(ultimoEnviado().msg.text, "🧬 Persona 7 es tu yerno o nuera.");
  await correr(L(5), [L(1)]);
  assert.equal(ultimoEnviado().msg.text, "🧬 Persona 1 no es pariente tuyo.");
  await correr(L(8), [L(5), L(1)]);
  assert.equal(ultimoEnviado().msg.text, "🧬 Persona 5 y Persona 1 no son parientes.");
  await correr(L(8), [L(8)]);
  assert.equal(ultimoEnviado().msg.text, "🪞 Sos vos.");
  await correr(L(8), ["999@lid"]);
  assert.equal(ultimoEnviado().msg.text, "No conozco a esa persona todavía.");
  await correr(L(8));
  assert.match(ultimoEnviado().msg.text, /^¿De quién\? \.parentesco @persona te dice qué es tuyo/);
  assert.equal(ultimoEnviado().msg.mentions, undefined, "no arroba a nadie");
});

test(".familia: bisabuelos, bisnietos, yernos y nueras, y consuegros", () => {
  const de1 = Fa.textoFamilia(L(1), true);
  assert.match(de1, /\n👣 Bisnietos: Persona 17 y Persona 22(\n|$)/);
  assert.match(de1, /\n💒 Yernos y nueras: Persona 7 y Persona 9(\n|$)/);
  assert.match(de1, /\n🫂 Consuegros: Persona 20 y Persona 21(\n|$)/);
  assert.match(Fa.textoFamilia(L(17)), /\n👴 Bisabuelos: Persona 1, Persona 2, Persona 20 y Persona 21(\n|$)/);
});

test(".listaparejas: las del grupo, por nombre y sin arrobar, las casadas primero", async () => {
  const client = conexion.client;
  const participantes = [1, 2, 3, 11, 12].map((n) => ({ id: L(n), admin: null }));
  assert.equal(
    P.textoParejas((lid) => participantes.some((p) => p.id === lid), T0),
    [
      "💞 *Parejas del grupo* (3)",
      "",
      "💍 Persona 1 y Persona 2 — juntos hace 10 meses, casados hace 6 meses",
      "💍 Persona 3 y Persona 7 — juntos hace 3 meses, casados hace 1 mes",
      "💞 Persona 11 y Persona 12 — juntos hace 5 días",
    ].join("\n"),
  );
  await ListaParejas.run({ chat: G, isGroup: true }, { client, participants: participantes });
  assert.match(ultimoEnviado().msg.text, /^💞 \*Parejas del grupo\* \(3\)\n\n💍 Persona 1 y Persona 2 — juntos hace /);
  assert.doesNotMatch(ultimoEnviado().msg.text, /@/, "antes mencionaba a todas las parejas de todos los grupos");
  // In private, every couple the bot knows, but only for the owner: anyone writing to her used to get the couples of
  // every group.
  await ListaParejas.run({ chat: L(1), isGroup: false }, { client, participants: [], isOwner: true });
  assert.match(ultimoEnviado().msg.text, /^💞 \*Parejas\* \(7\)\n/);
  await ListaParejas.run({ chat: L(9), isGroup: false }, { client, participants: [], isOwner: false });
  assert.equal(ultimoEnviado().msg.text, "La lista de parejas se pide en el grupo: escribí .listaparejas allá.");
  await ListaParejas.run({ chat: G, isGroup: true }, { client, participants: [{ id: L(5), admin: null }] });
  assert.match(ultimoEnviado().msg.text, /No hay ninguna todavía\. Se pide con \.pareja @persona\./);
});

// Every ex and the current partner got tagged each time someone looked: now only whoever it's about is.
// With people of its own, whose couple it ends after: the drawing above is the other tests', and .listaparejas, which
// counts every couple there is, found one more when this test ran first.
test(".ex: nombra a los ex y a la pareja actual sin arrobarlos; solo arroba a quien se consulta", async () => {
  const Ex = (await import("../plugins/pareja-exs.js")).default;
  for (const n of [40, 41, 42]) F.initDataDB({ chat: G, sender: L(n), senderJid: "", pushName: `Persona ${n}` });
  P.fijarPareja(L(40), L(41), T0 - 60 * DIA);
  P.terminarPareja(L(40));
  P.fijarPareja(L(40), L(42), T0 - DIA); // 40 broke up with 41, and now goes out with 42
  try {
    await Ex.run({ chat: G, sender: L(1), isGroup: true, mentionedJid: [L(40)], quoted: null }, { client: conexion.client, text: "@40", usedPrefix: ".", command: "ex" });
    const { text, mentions } = ultimoEnviado().msg;
    assert.equal(text, "*Historial de relaciones de @40:*\n\nPersona 41\n\n*Pareja actual:* Persona 42");
    assert.deepEqual(mentions, [L(40)]);
    // With "numeros" next to the mention (lib/menciones.js): the exes by their number, which these, known by their LID
    // alone, haven't got; whoever it's about is still the only one tagged.
    await Ex.run({ chat: G, sender: L(1), isGroup: true, mentionedJid: [L(40)], quoted: null }, { client: conexion.client, text: "@40 numeros", usedPrefix: ".", command: "ex" });
    assert.equal(ultimoEnviado().msg.text, "*Historial de relaciones de @40:*\n\nPersona 41 (sin número)\n\n*Pareja actual:* Persona 42 (sin número)");
    assert.deepEqual(ultimoEnviado().msg.mentions, [L(40)]);
  } finally {
    P.terminarPareja(L(40));
  }
});

// A great-grandparent and a great-grandchild are blood, and so is anyone further up or down the same line: they were
// with the in-laws, and a great-grandfather could pair with his great-granddaughter, kiss her and marry her. A line of
// its own, in a group of its own, that no other test lists:
//   101 💍 102 → 103 💍 104 → 105 💍 106 → 107 💍 108 → 109 💍 110 → 111
test("incesto: bisabuelos, bisnietos y cualquiera más arriba o más abajo en la misma línea son sangre", async () => {
  const LINEA = "linea@g.us";
  for (let n = 101; n <= 111; n++) F.initDataDB({ chat: LINEA, sender: L(n), senderJid: "", pushName: `Persona ${n}` });
  for (const [a, b, h] of [
    [101, 102, 103],
    [103, 104, 105],
    [105, 106, 107],
    [107, 108, 109],
    [109, 110, 111],
  ]) {
    casar(a, b);
    hijo(h, a, b);
  }
  // Its couples end with it: .listaparejas in private, for the owner, counts every couple the bot knows.
  try {
    const de = (a, b) => Fa.parentescoDe(L(a), L(b)); // what b is to a, to block incest
    const es = (a, b) => Fa.parentescoEntre(L(a), L(b)); // and for .parentesco
    assert.deepEqual(
      [de(111, 107), de(111, 105), de(105, 111), de(111, 103), de(103, 111), de(111, 101), de(101, 111), de(111, 104)],
      ["tu abuelo/a", "tu bisabuelo/a", "tu bisnieto/a", "tu tatarabuelo/a", "tu tataranieto/a", "tu antepasado/a", "tu descendiente", "tu tatarabuelo/a"],
    );
    // A great-great-grandparent with no parents of their own came out as no relative at all.
    assert.deepEqual([es(111, 103), es(103, 111), es(111, 101), es(101, 111)], ["tatarabuelo/a", "tataranieto/a", "antepasado/a", "descendiente"]);
    const { concordar } = await import("../lib/genero.js");
    assert.deepEqual(
      ["tu tatarabuelo/a", "tu tataranieto/a", "tu antepasado/a", "tu descendiente"].map((t) => concordar(t, "mujer")),
      ["tu tatarabuela", "tu tataranieta", "tu antepasada", "tu descendiente"],
    );
    // In-laws still aren't blood, nor is someone of another family.
    assert.equal(de(104, 102), null, "su suegro/a");
    assert.equal(de(111, 8), null, "otra familia");

    // Asking and accepting.
    assert.deepEqual(P.pedirPareja(L(105), L(111), LINEA, T0), { ok: false, motivo: "parientes", parentesco: "tu bisnieto/a" });
    assert.deepEqual(P.pedirPareja(L(111), L(101), LINEA, T0), { ok: false, motivo: "parientes", parentesco: "tu antepasado/a" });
    F.guardarSolicitudPareja(L(103), L(111), LINEA, T0);
    assert.deepEqual(P.aceptarPareja(L(111), L(103), T0), { ok: false, motivo: "parientes", parentesco: "tu tatarabuelo/a" }, "un pedido de antes no se acepta");

    // A couple of relatives formed before (the owner's .setpareja does it outright) can't marry: .casarse says why, and
    // a yes to a proposal made before isn't one, and the proposal goes. A no is a no.
    const Casarse = (await import("../plugins/pareja-casamiento-elegir.js")).default;
    const Si = (await import("../plugins/pareja-casamiento-aceptar.js")).default;
    const client = conexion.client;
    P.fijarPareja(L(111), L(103), T0 - 30 * DIA);
    assert.deepEqual(P.proponerCasamiento(L(111), T0), { ok: false, motivo: "parientes", parentesco: "tu tatarabuelo/a" });
    // What each command says, and only that: both say the same.
    const dice = async (plugin, extra) => {
      const antes = globalThis.enviados.length;
      await plugin.run({ chat: LINEA, sender: L(111), isGroup: true }, { client, ...extra });
      return globalThis.enviados.slice(antes).map((e) => e.msg.text);
    };
    const NO_CON_FAMILIAR = "🤢 ¡Es tu tatarabuelo/a! Casamiento con un familiar no, respete.";
    assert.deepEqual(await dice(Casarse, { usedPrefix: "." }), [NO_CON_FAMILIAR]);
    const propuesta = () => F.actualizarPareja(P.parejaDe(L(111)).id, { propuso_casamiento: L(103) });
    propuesta();
    assert.deepEqual(await dice(Si, { participants: [] }), [NO_CON_FAMILIAR]);
    assert.deepEqual([P.parejaDe(L(111)).casadosDesde, P.parejaDe(L(111)).propusoCasamiento], [0, ""]);
    propuesta();
    assert.equal(P.responderCasamiento(L(111), false, T0).ok, true);
  } finally {
    for (const n of [101, 103, 105, 107, 109, 111]) if (P.parejaDe(L(n))) P.terminarPareja(L(n));
  }
});

// A great-uncle and a grandniece are as close as cousins (the fourth degree), who couldn't pair already, and they
// weren't worked out at all: they came out as distant relatives. In the tree above, 4 is the brother of 3, 17's
// grandfather; 9, his wife, isn't blood; 10, the cousin of 17's father, is a degree further, and still distant.
test("incesto: tíos abuelos y sobrinos nietos, como los primos; los tíos segundos no", async () => {
  const de = (a, b) => Fa.parentescoDe(L(a), L(b));
  const es = (a, b) => Fa.parentescoEntre(L(a), L(b));
  assert.deepEqual([de(17, 4), de(4, 17), es(17, 4), es(4, 17)], ["tu tío abuelo o tía abuela", "tu sobrino nieto o sobrina nieta", "tío abuelo o tía abuela", "sobrino nieto o sobrina nieta"]);
  assert.deepEqual([de(17, 9), de(17, 10), es(17, 10)], [null, null, "pariente lejano/a"]);
  const { concordar } = await import("../lib/genero.js");
  assert.deepEqual(
    ["tu tío abuelo o tía abuela", "tu sobrino nieto o sobrina nieta"].flatMap((t) => [concordar(t, "hombre"), concordar(t, "mujer")]),
    ["tu tío abuelo", "tu tía abuela", "tu sobrino nieto", "tu sobrina nieta"],
  );
  assert.deepEqual(P.pedirPareja(L(4), L(17), G, T0), { ok: false, motivo: "parientes", parentesco: "tu sobrino nieto o sobrina nieta" });
  assert.deepEqual(P.pedirPareja(L(17), L(4), G, T0), { ok: false, motivo: "parientes", parentesco: "tu tío abuelo o tía abuela" });
});
