import { test, before } from "node:test";
import assert from "node:assert/strict";
import { prepararBase, clienteFalso, ultimoEnviado, esperar } from "./helpers.mjs";
import { numeroReciclado, conDosFilas, soloPorNumero, unNumero } from "./identidad-escenarios.mjs";
import { conexion } from "../lib/conexion.js";

// .toptrivia (lib/top-trivia.js, plugins/fun-trivia-top.js): what each answer counts (responderTrivia, lib/trivia.js),
// and the group's top of the month or of all time. Each test in a group of its own.
let F, Tr, T, A, Top, Trivia;
before(async () => {
  ({ F } = await prepararBase("top-trivia"));
  Tr = await import("../lib/trivia.js");
  T = await import("../lib/top-trivia.js");
  A = await import("../lib/actividad.js");
  Top = (await import("../plugins/fun-trivia-top.js")).default;
  Trivia = (await import("../plugins/fun-trivia.js")).default;
});

const PREGUNTA = { pregunta: "¿Cuál es la capital de Japón?", opciones: ["Osaka", "Kioto", "Tokio", "Hiroshima"], correcta: "c" };
const ENERO = new Date(2027, 0, 20, 15).getTime(); // the 20th of January 2027, 15:00
const abrir = (chat, segundos = 30) => Tr.abrirRonda(chat, { tipo: "trivia", pregunta: PREGUNTA, mensajeId: `T-${chat}`, segundos, client: clienteFalso() });
const responder = (chat, sender, text, quoted) => Tr.responderTrivia({ chat, sender, text, quoted })?.reaccion ?? null;
// What each one has in the group, { persona: [answers, right ones] }.
const cuentas = (chat, mes) => Object.fromEntries(F.respuestasTrivia(chat, mes).map((r) => [r.usuario, [r.respuestas, r.aciertos]]));
const participantes = (...ids) => ids.map((id) => ({ id, admin: null }));

// Someone in the group, by their name, with `bien` right and `mal` wrong answers on that day.
function persona(chat, n, { nombre = `Persona ${n}`, apodo = "", bien = 0, mal = 0, dia = "2027-01-10" } = {}) {
  const lid = `${n}@lid`;
  F.initDataDB({ chat, sender: lid, senderJid: `59898${String(n).padStart(6, "0")}@s.whatsapp.net`, pushName: nombre });
  if (apodo) F.updateUser(lid, { apodo });
  sumar(chat, lid, dia, bien, mal);
  return lid;
}
function sumar(chat, id, dia, bien, mal) {
  for (let i = 0; i < bien; i++) F.anotarRespuestaTrivia(chat, id, dia, true);
  for (let i = 0; i < mal; i++) F.anotarRespuestaTrivia(chat, id, dia, false);
}

test("cada respuesta cuenta una vez por ronda, bien o mal: ni el segundo intento, ni lo que no es respuesta, ni lo que llega con la ronda cerrada", async () => {
  const C = "cuenta@g.us";
  abrir(C);
  assert.equal(responder(C, "ana@lid", "hola a todos"), null);
  assert.equal(responder(C, "ana@lid", "c", { id: "OTRO" }), null, "citando otra cosa");
  assert.deepEqual(cuentas(C), {}, "nada de eso es una respuesta");
  assert.equal(responder(C, "ana@lid", "a"), "❌");
  assert.equal(responder(C, "ana@lid", "c"), "🙅");
  assert.equal(responder(C, "beto@lid", "Tokio"), "✅");
  assert.equal(responder(C, "caro@lid", "c"), null, "llegó tarde");
  assert.deepEqual(cuentas(C), { "ana@lid": [1, 0], "beto@lid": [1, 1] });

  // The next round, in which nobody gets it right; and another group's, apart.
  abrir(C, 0.03);
  assert.equal(responder(C, "ana@lid", "b"), "❌");
  assert.equal(responder(C, "beto@lid", "d"), "❌");
  await esperar(80);
  assert.match(ultimoEnviado().msg.text, /^⏳ Nadie acertó/);
  abrir("cuenta2@g.us");
  assert.equal(responder("cuenta2@g.us", "ana@lid", "c"), "✅");
  assert.deepEqual(cuentas(C), { "ana@lid": [2, 0], "beto@lid": [2, 1] });
  assert.deepEqual(cuentas("cuenta2@g.us"), { "ana@lid": [1, 1] });
  // Under today, so it's this month's.
  assert.deepEqual(F.db.prepare(`SELECT DISTINCT fecha FROM trivia_diaria WHERE chat = ?`).all(C), [{ fecha: A.claveDia() }]);
  assert.deepEqual(cuentas(C, A.claveDia().slice(0, 7)), cuentas(C));
});

test("si la respuesta no se puede anotar, el juego sigue: la correcta cierra la ronda igual", (t) => {
  const C = "sinbase@g.us";
  t.mock.method(console, "error", () => {});
  F.db.exec(`CREATE TRIGGER sin_lugar BEFORE INSERT ON trivia_diaria BEGIN SELECT RAISE(ABORT, 'no hay lugar'); END`);
  t.after(() => F.db.exec(`DROP TRIGGER sin_lugar`));
  abrir(C);
  assert.equal(responder(C, "ana@lid", "a"), "❌");
  assert.equal(responder(C, "beto@lid", "c"), "✅");
  assert.equal(Tr.rondaDe(C), null);
  assert.deepEqual(console.error.mock.calls.map((c) => c.arguments), Array(2).fill(["[trivia] no se pudo contar una respuesta:", "no hay lugar"]));
  assert.deepEqual(cuentas(C), {});
});

test("cuentan .trivia y la relámpago, con premio o sin él", async () => {
  const C = "tipos@g.us";
  const client = clienteFalso();
  F.initDataDB({ chat: C, sender: "ana@lid", senderJid: "", pushName: "Ana" });
  F.updateChat(C, { games: 1, monedas: 0, triviaRelampago: 1 }); // with the economy off, neither pays
  const acertar = () => responder(C, "ana@lid", Tr.rondaDe(C).pregunta.correcta);
  await Trivia.run({ chat: C, sender: "ana@lid", isGroup: true }, { client });
  assert.equal(acertar(), "✅");
  const mediodia = new Date();
  mediodia.setHours(12, 0, 0, 0);
  await (await import("../lib/trivia-relampago.js")).lanzarTriviaRelampago(client, C, mediodia);
  assert.equal(acertar(), "✅");
  assert.equal(F.getSaldoCoins(C, "ana@lid"), 0);
  assert.deepEqual(cuentas(C), { "ana@lid": [2, 2] });
});

test("el top: por aciertos y, con los mismos, quien respondió menos; solo los que siguen en el grupo y acertaron alguna", () => {
  const C = "orden@g.us";
  const ana = persona(C, 101, { nombre: "Ana", bien: 7, mal: 5 });
  const beto = persona(C, 102, { nombre: "Beto", bien: 4, mal: 5 });
  const caro = persona(C, 103, { nombre: "Caro", bien: 4 }); // as many as Beto, with fewer answers
  const dani = persona(C, 104, { nombre: "Dani", bien: 2, mal: 1 });
  const eva = persona(C, 105, { nombre: "Eva", mal: 3 });
  persona(C, 106, { nombre: "Se fue", bien: 30 });
  sumar("otro@g.us", dani, "2027-01-10", 50, 0);
  const grupo = participantes(eva, dani, caro, beto, ana);
  const ver = (quien, opciones) => T.textoTopTrivia(C, grupo, quien, { ahora: ENERO, ...opciones });
  const lista = "🧠 *TOP DE TRIVIA* — enero\n\n1. Ana — 7 aciertos de 12 (58 %)\n2. Caro — 4 de 4 (100 %)\n3. Beto — 4 de 9 (44 %)\n4. Dani — 2 de 3 (67 %)";
  assert.equal(ver(ana), `${lista}\n\n🎯 Mejor puntería (10 respuestas o más): Ana, 58 %`, "entre los diez, no hace falta decirle su puesto");
  assert.match(ver(eva), /Ana, 58 %\nVos: ningún acierto todavía, en 3 respuestas\.$/);
  assert.match(T.textoTopTrivia(C, participantes(persona(C, 107, { bien: 1 })), "107@lid", { ahora: ENERO }), /\n1\. Persona 107 — 1 acierto de 1 \(100 %\)$/, "de a uno, y sin puntería con tan pocas");
});

test("el top: la mejor puntería, desde 10 respuestas, esté entre los diez o no; con la misma, quien respondió más", () => {
  const C = "punteria@g.us";
  const gente = Array.from({ length: 10 }, (_, i) => persona(C, 201 + i, { bien: 20 - i, mal: 20 }));
  const justa = persona(C, 221, { nombre: "Justa", bien: 9 }); // everything right, and one answer short
  const ver = (...mas) => T.textoTopTrivia(C, participantes(...gente, justa, ...mas), gente[0], { ahora: ENERO });
  assert.match(ver(), /\n\n🎯 Mejor puntería \(10 respuestas o más\): Persona 201, 50 %$/);
  const once = persona(C, 222, { nombre: "Once", bien: 8, mal: 2 });
  assert.match(ver(once), /\n10\. Persona 210 — 11 de 31 \(35 %\)\n\n🎯 Mejor puntería \(10 respuestas o más\): Once, 80 %$/, "la duodécima");
  const igual = persona(C, 223, { nombre: "Igual", bien: 9, mal: 2 });
  sumar(C, once, "2027-01-11", 8, 2); // 16 of 20, still 80 %
  sumar(C, igual, "2027-01-11", 0, 1); // 9 of 12, 75 %
  assert.match(ver(igual, once), /: Once, 80 %$/);
  sumar(C, igual, "2027-01-12", 3, 0); // 12 of 15, 80 %: as good, with fewer answers
  assert.match(ver(igual, once), /: Once, 80 %$/);
  sumar(C, igual, "2027-01-13", 8, 2); // 20 of 25, 80 %, with more
  assert.match(ver(igual, once), /: Igual, 80 %$/);
});

test("el top: los diez primeros y, a quien no entró, cómo viene", () => {
  const C = "pie@g.us";
  const gente = Array.from({ length: 12 }, (_, i) => persona(C, 301 + i, { bien: 14 - i, mal: 1 }));
  const nueva = persona(C, 320);
  const texto = (quien, opciones) => T.textoTopTrivia(C, participantes(...gente, nueva), quien, { ahora: ENERO, ...opciones });
  assert.equal(texto(gente[0]).split("\n").filter((l) => /^\d+\. /.test(l)).length, 10);
  assert.doesNotMatch(texto(gente[9]), /Vos/, "el décimo ve su línea");
  assert.match(texto(gente[10]), /\nVos: puesto 11 de 12 — 4 de 5 \(80 %\)$/);
  assert.match(texto(gente[11]), /\nVos: puesto 12 de 12 — 3 de 4 \(75 %\)$/);
  assert.match(texto(nueva), /\nVos: todavía no respondiste ninguna a tiempo este mes\.$/);
  assert.match(texto(nueva, { total: true }), /\nVos: todavía no respondiste ninguna a tiempo\.$/);
  assert.doesNotMatch(texto("recien@lid"), /Vos/, "de quien el grupo todavía no lista, no se sabe");
  sumar(C, nueva, "2027-01-10", 0, 1);
  assert.match(texto(nueva), /\nVos: ningún acierto todavía, en 1 respuesta\.$/);
});

test("el top es del mes; con total, de todo lo que se contó y desde qué día; un mes sin aciertos lo dice", () => {
  const C = "meses@g.us";
  const ana = persona(C, 401, { nombre: "Ana" });
  const beto = persona(C, 402, { nombre: "Beto" });
  const ver = (opciones) => T.textoTopTrivia(C, participantes(ana, beto), ana, { ahora: ENERO, ...opciones });
  assert.equal(ver(), "🧠 En enero nadie del grupo acertó una trivia todavía. Se juega con .trivia.");
  assert.equal(ver({ total: true }), "🧠 Nadie del grupo acertó una trivia todavía. Se juega con .trivia.");
  sumar(C, ana, "2027-01-02", 0, 1);
  assert.equal(ver(), "🧠 En enero nadie del grupo acertó una trivia todavía. Se juega con .trivia.", "lo que hay es de este mes");
  sumar(C, ana, "2026-12-30", 3, 1);
  assert.equal(ver(), "🧠 En enero nadie del grupo acertó una trivia todavía. Se juega con .trivia. Lo de los meses de antes, en .toptrivia total.");
  // Beto wins the month, from its first day to its last, and Ana what was counted altogether: another January isn't
  // this one, nor is what comes after.
  for (const [quien, dia, bien] of [[beto, "2027-01-01", 1], [beto, "2027-01-31", 1], [ana, "2026-01-15", 1], [ana, "2027-02-01", 1]]) sumar(C, quien, dia, bien, 0);
  assert.equal(ver(), "🧠 *TOP DE TRIVIA* — enero\n\n1. Beto — 2 aciertos de 2 (100 %)\n\nVos: ningún acierto todavía, en 1 respuesta.");
  assert.equal(ver({ total: true }), "🧠 *TOP DE TRIVIA* — desde el jueves 15 de enero de 2026\n\n1. Ana — 5 aciertos de 7 (71 %)\n2. Beto — 2 de 2 (100 %)");
});

test("cada uno con lo suyo, lo liste el grupo por su LID o por su número: lo que respondió con uno y con otro se suma, y nadie recibe lo de quien tuvo antes su número", () => {
  const C = "ids@g.us";
  const d = conDosFilas(501); // known by their number alone when they first answered, and by their LID later
  sumar(C, d.X, "2027-01-03", 2, 1);
  sumar(C, d.L, "2027-01-09", 3, 0);
  const s = soloPorNumero(502);
  sumar(C, s.X, "2027-01-09", 2, 0);
  const r = numeroReciclado(503); // X was VIEJO's, who left, and is NUEVO's now
  sumar(C, r.VIEJO, "2027-01-04", 9, 0);
  sumar(C, r.NUEVO, "2027-01-09", 1, 0);
  for (const [como, dos] of [["por LID", d.porLid], ["por número", d.porNumero]]) {
    for (const [comoNuevo, nuevo] of [["por LID", r.porLid], ["por número", r.porNumero], ["sin el par", r.sinParear]]) {
      const texto = T.textoTopTrivia(C, [...nuevo, ...s.porNumeroSinLid, ...dos], r.NUEVO, { ahora: ENERO });
      assert.equal(texto, "🧠 *TOP DE TRIVIA* — enero\n\n1. Por LID — 5 aciertos de 6 (83 %)\n2. Por número — 2 de 2 (100 %)\n3. Nuevo — 1 de 1 (100 %)", `${como}, y el nuevo ${comoNuevo}`);
    }
  }
  // By the name their LID has, whichever of the two is read first: here, their number.
  const [X, L] = [unNumero(504), "90000000000504@lid"];
  for (const [id, senderJid, pushName] of [[X, X, "El de antes"], [L, "", "El de ahora"]]) {
    F.initDataDB({ chat: "ids2@g.us", sender: id, senderJid, pushName });
    sumar("ids2@g.us", id, "2027-01-09", 1, 0);
  }
  assert.match(T.textoTopTrivia("ids2@g.us", [{ id: L, phoneNumber: X, admin: null }], L, { ahora: ENERO }), /\n1\. El de ahora — 2 aciertos de 2 \(100 %\)$/);
});

test(".toptrivia: por nombre y sin arrobar a nadie, del mes o el total, con nombres o numeros como las otras listas; es de los juegos y de los grupos", async () => {
  const C = "plugin@g.us";
  const hoy = A.claveDia();
  const tito = persona(C, 601, { nombre: "Carlos", apodo: "Tito", bien: 3, mal: 1, dia: hoy });
  const ana = persona(C, 602, { nombre: "Ana", bien: 1, dia: hoy });
  sumar(C, ana, "2026-01-15", 5, 0); // long before this month
  const participants = participantes(ana, tito);
  const pedir = async (text) => {
    await Top.run({ chat: C, sender: ana, isGroup: true }, { client: conexion.client, command: "toptrivia", text, participants });
    return ultimoEnviado().msg;
  };
  const delMes = await pedir("");
  assert.deepEqual(Object.keys(delMes), ["text"], "sin menciones");
  assert.match(delMes.text, /^🧠 \*TOP DE TRIVIA\* — [a-z]+\n\n1\. Tito — 3 aciertos de 4 \(75 %\)\n2\. Ana — 1 de 1 \(100 %\)$/);
  for (const text of ["del mes", undefined, "dale"]) assert.deepEqual(await pedir(text), delMes, String(text));
  for (const text of ["total", "Total!", "desde siempre", "histórico"]) assert.match((await pedir(text)).text, /^🧠 \*TOP DE TRIVIA\* — desde el jueves 15 de enero de 2026\n\n1\. Ana — 6 aciertos de 6 \(100 %\)\n2\. Tito — /, text);
  assert.match((await pedir("nombres")).text, /\n1\. Carlos \(Tito\) — 3 aciertos/);
  assert.match((await pedir("total numeros")).text, /\n1\. \+59898000602 \(Ana\) — 6 aciertos.*\n2\. \+59898000601 \(Tito\) — 3 de 4/);
  assert.deepEqual([Top.juego, Top.onlyGroup, Top.ronda, Top.pregunta], [true, true, undefined, undefined], "mirarlo no es jugar: ni tope ni pausa");
});
