import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { prepararBase, clienteFalso } from "./helpers.mjs";
import { conexion } from "../lib/conexion.js";

// The pause between question games while the group is chatting (lib/charla-grupo.js): what counts as chat, how lively
// it is, how long the next round waits, and the lightning trivia put off in a lively conversation.

let F, C, R, Tr, P, A, marcarMensajeDeJuego;
before(async () => {
  ({ F } = await prepararBase("charla-grupo"));
  A = await import("../lib/actividad.js");
  C = await import("../lib/charla-grupo.js");
  R = await import("../lib/trivia-relampago.js");
  Tr = await import("../lib/trivia.js");
  P = await import("../lib/pendientes.js");
  ({ marcarMensajeDeJuego } = await import("../lib/mensajes-de-juego.js"));
});
beforeEach(() => C._reiniciarCharla());

const G = "charla@g.us";
const T = 1_800_000_000_000; // a moment, in ms, on a whole second
const S = 1000;
const MIN = 60 * S;
const [ANA, BETO, CARO, DANI] = ["ana@lid", "beto@lid", "caro@lid", "dani@lid"];

let ids = 0;
// A message as the hooks get it, sent at "cuando" (WhatsApp stamps the whole second).
function mensaje(quien, texto = "che, ¿y eso?", { chat = G, cuando = T, ...extra } = {}) {
  return { chat, sender: quien, isGroup: chat.endsWith("@g.us"), key: { id: `C${++ids}` }, message: { conversation: texto }, mtype: "conversation", text: texto, messageTimestamp: Math.floor(cuando / 1000), ...extra };
}
// "n" messages of chat from "quien", one a second up to "hasta", noted at that moment.
function charlan(quien, n, { chat = G, hasta = T } = {}) {
  for (let i = n - 1; i >= 0; i--) assert.equal(C.anotarCharla(mensaje(quien, `mensaje ${i}`, { chat, cuando: hasta - i * S }), hasta - i * S), true);
}

// "escribe(chat)(en)": Beto writes in that chat at "en", noted then; whether it counted as chat.
const escribe = (chat) => (en) => C.anotarCharla(mensaje(BETO, "uh, ni idea", { chat, cuando: en }), en);

// ---------- what counts as chat ----------

test("charla: cuenta lo que se ve como mensaje de alguien, y no los comandos, las jugadas, las respuestas a un juego, lo que no es un mensaje ni lo del bot", () => {
  const cuenta = (m) => C.anotarCharla(m, T);
  assert.equal(cuenta(mensaje(ANA)), true);
  assert.equal(cuenta(mensaje(ANA, "", { message: { stickerMessage: {} }, mtype: "stickerMessage", text: "" })), true, "un sticker también es charla");
  marcarMensajeDeJuego("PREGUNTA-1", G, { juego: "trivia" });
  for (const [m, por] of [
    [mensaje(ANA, ".trivia"), "un comando"],
    [mensaje(ANA, "a", { respuestaDeJuego: true }), "la letra del ahorcado, la jugada del ta-te-ti"],
    [mensaje(ANA, "tokio, creo", { quoted: { id: "PREGUNTA-1" } }), "la respuesta citando la pregunta"],
    [mensaje(ANA, "", { message: { reactionMessage: {} }, mtype: "reactionMessage" }), "una reacción"],
    [mensaje(ANA, "", { message: { protocolMessage: {} }, mtype: "protocolMessage" }), "un borrado o una edición"],
    [mensaje(ANA, "", { message: { pollUpdateMessage: {} }, mtype: "pollUpdateMessage" }), "un voto"],
    [mensaje(ANA, "", { message: { senderKeyDistributionMessage: {} }, mtype: "senderKeyDistributionMessage" }), "lo que no trae nada"],
    [mensaje(ANA, "hola", { message: null }), "un aviso del grupo"],
    [mensaje(ANA, "hola", { fromMe: true }), "lo del bot"],
    [mensaje(ANA, "hola", { isBaileys: true }), "lo del bot"],
    [mensaje(ANA, "mirá esto https://…", { moderado: true }), "lo que borró la moderación"],
    [mensaje(ANA, "hola", { chat: "ana@s.whatsapp.net" }), "un privado"],
  ]) {
    assert.equal(cuenta(m), false, por);
  }
  assert.deepEqual(C.nivelDeCharla(G, { ahora: T }), { mensajes: 2, personas: 1, nivel: "tranquilo" });
});

test("charla: lo que se escribe mientras la pregunta está abierta, y hasta 15 segundos después, es jugar, desde el segundo en que salió", () => {
  C.anotarPregunta(G, { abiertaMs: 30 * S, ahora: T + 400 }); // a .trivia of 30 seconds, out at T and 400 ms
  const a = (segundos) => C.anotarCharla(mensaje(BETO, "chile", { cuando: T + segundos * S }), T + segundos * S);
  assert.equal(a(0), false, "en el mismo segundo que la pregunta, ya es después: WhatsApp estampa por segundo");
  assert.equal(a(45), false, "cerró a los 30,4 segundos: hasta los 45,4 es jugar");
  assert.equal(a(46), true);
  // Sent before the question, and read after it (a reconnection): chat.
  assert.equal(C.anotarCharla(mensaje(BETO, "che", { cuando: T - 2 * S }), T + 10 * S), true);
  // The lightning trivia is open two minutes.
  C.anotarPregunta(G, { abiertaMs: 120 * S, ahora: T + 10 * MIN });
  const b = (segundos) => C.anotarCharla(mensaje(BETO, "uh, ni idea", { cuando: T + 10 * MIN + segundos * S }), T + 10 * MIN + segundos * S);
  assert.equal(b(134), false);
  assert.equal(b(135), true);
});

test("charla: cuenta los últimos 10 minutos, por cuándo se mandó cada mensaje, y lo que llega tarde de antes no cuenta", () => {
  const ahora = T + 30 * MIN;
  assert.equal(C.anotarCharla(mensaje(BETO, "de hace rato", { cuando: ahora - 10 * MIN }), ahora), false);
  assert.equal(C.anotarCharla(mensaje(BETO, "de recién", { cuando: ahora - 10 * MIN + S }), ahora), true);
  assert.equal(C.anotarCharla(mensaje(BETO, "sin estampa", { messageTimestamp: undefined }), ahora), true, "sin estampa, por cuándo llegó");
  assert.equal(C.anotarCharla(mensaje(BETO, "del futuro", { cuando: ahora + 5 * MIN }), ahora), true, "un reloj adelantado no lo deja para después");
  assert.equal(C.nivelDeCharla(G, { ahora }).mensajes, 3);
  assert.equal(C.nivelDeCharla(G, { ahora: ahora + S }).mensajes, 2, "el primero ya salió de la ventana");
  assert.equal(C.nivelDeCharla(G, { ahora: ahora + 10 * MIN }).mensajes, 0, "el del reloj adelantado, desde que llegó");
});

// ---------- how lively ----------

test("niveles: tranquilo, charlando desde 6 mensajes de otros, y muy activo con 20 o con 3 personas", () => {
  const nivel = (sin = null) => C.nivelDeCharla(G, { sin, ahora: T }).nivel;
  charlan(BETO, 5);
  assert.equal(nivel(), "tranquilo");
  charlan(BETO, 1);
  assert.equal(nivel(), "charlando", "6 mensajes, aunque sea de uno");
  charlan(CARO, 1);
  assert.equal(nivel(), "charlando", "dos personas no alcanzan");
  charlan(DANI, 1);
  assert.equal(nivel(), "muy_activo", "tres personas hablando");
  assert.equal(nivel(DANI), "charlando", "lo de quien pregunta no cuenta");
  C._reiniciarCharla();
  charlan(BETO, 10);
  charlan(CARO, 9);
  assert.equal(nivel(), "charlando");
  charlan(CARO, 1);
  assert.equal(nivel(), "muy_activo", "20 mensajes, aunque sean de dos");
  assert.equal(C.nivelDeCharla("otro@g.us", { ahora: T }).nivel, "tranquilo", "cada grupo es aparte");
  C._reiniciarCharla();
  charlan(BETO, 3);
  charlan(CARO, 1);
  charlan(DANI, 1);
  assert.equal(nivel(), "tranquilo", "tres personas con 5 mensajes: todavía no charlan");
});

// ---------- the pause ----------

test("pausa: sin ronda antes no espera nadie; con el grupo tranquilo tampoco", () => {
  charlan(BETO, 30);
  assert.deepEqual(C.puedeEmpezarPregunta(G, ANA, T), { ok: true }, "la primera ronda sale aunque estén charlando");
  C._reiniciarCharla();
  C.anotarPregunta(G, { ahora: T });
  charlan(BETO, 5, { hasta: T - MIN });
  assert.deepEqual(C.puedeEmpezarPregunta(G, ANA, T + S), { ok: true });
});

test("pausa: charlando, 3 minutos desde la ronda anterior; se avisa una vez, y otra si la charla la alarga", () => {
  charlan(BETO, 6, { hasta: T - MIN });
  C.anotarPregunta(G, { ahora: T });
  assert.deepEqual(C.puedeEmpezarPregunta(G, ANA, T + 30 * S), { ok: false, avisar: true, minutos: 3 });
  assert.deepEqual(C.puedeEmpezarPregunta(G, ANA, T + 100 * S), { ok: false, avisar: false, minutos: 2 }, "el aviso va una vez, y el minuto empezado cuenta");
  assert.deepEqual(C.puedeEmpezarPregunta(G, CARO, T + 2 * MIN), { ok: false, avisar: false, minutos: 1 }, "y no de nuevo a otro");
  // The talk got livelier: the pause grew to 10 minutes, and that is told.
  charlan(CARO, 1, { hasta: T + 2 * MIN });
  charlan(DANI, 1, { hasta: T + 2 * MIN });
  assert.deepEqual(C.puedeEmpezarPregunta(G, ANA, T + 2 * MIN), { ok: false, avisar: true, minutos: 8 });
  assert.deepEqual(C.puedeEmpezarPregunta(G, ANA, T + 3 * MIN), { ok: false, avisar: false, minutos: 7 });
  assert.deepEqual(C.puedeEmpezarPregunta(G, ANA, T + 10 * MIN), { ok: true });
  // A new round, a new pause, told again.
  C.anotarPregunta(G, { ahora: T + 10 * MIN });
  charlan(BETO, 6, { hasta: T + 10 * MIN - S });
  assert.equal(C.puedeEmpezarPregunta(G, ANA, T + 10 * MIN + S).avisar, true);
});

test("pausa: lo que charla quien pide la ronda no lo frena a él, sí a los demás", () => {
  charlan(ANA, 12, { hasta: T - MIN });
  C.anotarPregunta(G, { ahora: T });
  assert.deepEqual(C.puedeEmpezarPregunta(G, ANA, T + S), { ok: true });
  assert.equal(C.puedeEmpezarPregunta(G, BETO, T + S).ok, false);
});

test("pausa: es una sola por grupo, y otro grupo no la comparte", () => {
  charlan(BETO, 6, { hasta: T - MIN });
  C.anotarPregunta(G, { ahora: T });
  assert.equal(C.puedeEmpezarPregunta(G, ANA, T + S).ok, false);
  charlan(BETO, 6, { chat: "otro@g.us", hasta: T - MIN });
  assert.deepEqual(C.puedeEmpezarPregunta("otro@g.us", ANA, T + S), { ok: true }, "allá no hubo ronda");
});

test("pausa: el aviso dice los minutos, en singular el último", () => {
  assert.equal(C.textoPausaCharla(1), "💬 Están en plena charla: el próximo juego de preguntas, en 1 minuto.");
  assert.equal(C.textoPausaCharla(8), "💬 Están en plena charla: el próximo juego de preguntas, en 8 minutos.");
});

test("podar: un grupo que se calló no guarda nada, y una ronda sigue frenando mientras dura la pausa más larga", () => {
  charlan(BETO, 6);
  C.anotarPregunta(G, { ahora: T });
  C.podarCharla(T + 10 * MIN - S);
  assert.equal(C.nivelDeCharla(G, { ahora: T + 10 * MIN - S }).mensajes, 1, "queda el último");
  C.podarCharla(T + 10 * MIN + S);
  assert.equal(C.nivelDeCharla(G, { ahora: T }).mensajes, 0, "se fue todo, también para quien mire más atrás");
  // A round in a lively group: pruned while its pause lasts, it still holds the next one back.
  C.anotarPregunta(G, { ahora: T + 20 * MIN });
  charlan(BETO, 10, { hasta: T + 29 * MIN });
  charlan(CARO, 10, { hasta: T + 29 * MIN });
  C.podarCharla(T + 30 * MIN - S);
  assert.equal(C.puedeEmpezarPregunta(G, ANA, T + 30 * MIN - S).ok, false);
  assert.equal(C.puedeEmpezarPregunta(G, ANA, T + 30 * MIN).ok, true);
  // A question open longer than the longest pause: pruned while it's open, what's written is still playing.
  C.anotarPregunta(G, { abiertaMs: 15 * MIN, ahora: T + 40 * MIN });
  C.podarCharla(T + 52 * MIN);
  assert.equal(escribe(G)(T + 52 * MIN), false);
});

// ---------- the question games note theirs ----------

test("los juegos de preguntas anotan su pregunta cuando ya salió, y si no sale no la anotan", async () => {
  const { abrirJuego } = await import("../lib/juego-rapido.js");
  const trivia = (await import("../plugins/fun-trivia.js")).default;
  const chat = "preguntas-charla@g.us";
  F.initDataDB({ sender: ANA, senderJid: "", pushName: "Ana", chat });
  const client = clienteFalso();
  const roto = { ...client, sendText: async () => Promise.reject(new Error("se cayó WhatsApp")) };
  const juegos = {};
  for (const [nombre, falla, sale] of [
    [".trivia", () => trivia.run({ chat, sender: ANA, isGroup: true }, { client: roto }), () => trivia.run({ chat, sender: ANA, isGroup: true }, { client })],
    ["banderas, acertijo, ordenar", () => abrirJuego(juegos, chat, { juego: {}, enviar: () => roto.sendText(), alVencer: () => {} }), () => abrirJuego(juegos, chat, { juego: {}, enviar: async () => ({ key: { id: "Q1" } }), alVencer: () => {}, ms: 1 })],
  ]) {
    C._reiniciarCharla();
    charlan(BETO, 6, { chat, hasta: Date.now() - 2 * S });
    await assert.rejects(falla(), undefined, nombre);
    assert.equal(C.puedeEmpezarPregunta(chat, ANA).ok, true, `${nombre}: no salió, no hay pausa`);
    await sale();
    assert.equal(C.puedeEmpezarPregunta(chat, ANA).ok, false, `${nombre}: salió, la próxima espera`);
    Tr.cerrarRonda(chat);
  }
  await new Promise((r) => setTimeout(r, 5)); // the quick game's timer, so nothing is left behind
});

test("cada juego de preguntas dice cuánto queda abierta la suya: lo que se escribe mientras, y 15 segundos después, es jugar", async () => {
  const { abrirJuego } = await import("../lib/juego-rapido.js");
  const trivia = (await import("../plugins/fun-trivia.js")).default;
  const chat = "abierta-charla@g.us";
  F.initDataDB({ sender: ANA, senderJid: "", pushName: "Ana", chat });
  await trivia.run({ chat, sender: ANA, isGroup: true }, { client: clienteFalso() });
  let salio = Date.now();
  Tr.cerrarRonda(chat);
  assert.equal(escribe(chat)(salio + (Tr.TRIVIA.SEGUNDOS + 14) * S), false, ".trivia");
  assert.equal(escribe(chat)(salio + (Tr.TRIVIA.SEGUNDOS + 16) * S), true, ".trivia");
  const juego = {};
  await abrirJuego({}, chat, { juego, enviar: async () => ({ key: { id: "Q2" } }), alVencer: () => {}, ms: 20 * S });
  salio = Date.now();
  clearTimeout(juego.timeout);
  assert.equal(escribe(chat)(salio + 34 * S), false, "un juego rápido de 20 segundos");
  assert.equal(escribe(chat)(salio + 36 * S), true, "un juego rápido de 20 segundos");
});

// ---------- the lightning trivia ----------

const mediodia = () => {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  return d;
};
const pendientesDe = (chat) => globalThis.db.prepare(`SELECT datos, ejecutar_en FROM pendientes WHERE chat = ? AND tipo = 'trivia_relampago' AND estado = 'pendiente' ORDER BY id`).all(chat).map((p) => ({ ...JSON.parse(p.datos), en: p.ejecutar_en }));

test("relámpago: con el grupo muy activo se corre 15 minutos, hasta 3 veces, y después ese día no sale", async () => {
  const chat = "relampago-charla@g.us";
  F.initDataDB({ sender: ANA, senderJid: "", pushName: "Ana", chat });
  F.updateChat(chat, { triviaRelampago: 1 });
  const client = clienteFalso();
  const ahora = mediodia();
  charlan(BETO, 10, { chat, hasta: ahora.getTime() });
  charlan(CARO, 10, { chat, hasta: ahora.getTime() });
  await R.lanzarTriviaRelampago(client, chat, ahora);
  assert.equal(globalThis.enviados.length, 0, "no cortó la charla");
  assert.deepEqual(pendientesDe(chat), [{ corridas: 1, en: ahora.getTime() + 15 * MIN }]);
  await R.lanzarTriviaRelampago(client, chat, ahora, { corridas: 2 });
  assert.deepEqual(pendientesDe(chat).at(-1), { corridas: 3, en: ahora.getTime() + 15 * MIN });
  await R.lanzarTriviaRelampago(client, chat, ahora, { corridas: 3 });
  assert.equal(pendientesDe(chat).length, 2, "la cuarta vez no se corre más");
  assert.equal(globalThis.enviados.length, 0);
  // Only chatting (not lively), it goes out.
  C._reiniciarCharla();
  charlan(BETO, 8, { chat, hasta: ahora.getTime() });
  await R.lanzarTriviaRelampago(client, chat, ahora, { corridas: 1 });
  assert.match(globalThis.enviados.at(-1).msg.text, /^⚡ \*TRIVIA RELÁMPAGO\*/);
  const salio = Date.now();
  Tr.cerrarRonda(chat);
  // Its two minutes, and 15 seconds after, are playing.
  const segundos = A.ACTIVIDAD.RELAMPAGO_SEGUNDOS;
  assert.equal(escribe(chat)(salio + (segundos + 14) * S), false);
  assert.equal(escribe(chat)(salio + (segundos + 16) * S), true);
  // It counts as a round: with the group chatting now, the next one waits.
  charlan(BETO, 6, { chat, hasta: Date.now() - 2 * S });
  assert.equal(C.puedeEmpezarPregunta(chat, ANA).ok, false);
});

test("relámpago: lo que se corrió sale de los pendientes con su cuenta", async (t) => {
  const chat = "relampago-pendiente@g.us";
  F.initDataDB({ sender: ANA, senderJid: "", pushName: "Ana", chat });
  F.updateChat(chat, { triviaRelampago: 1 });
  const ahora = mediodia();
  t.mock.timers.enable({ apis: ["Date"], now: ahora.getTime() });
  t.after(() => t.mock.timers.reset());
  charlan(BETO, 10, { chat, hasta: ahora.getTime() });
  charlan(CARO, 10, { chat, hasta: ahora.getTime() });
  F.crearPendiente(chat, "bot", "trivia_relampago", { corridas: 3 }, ahora.getTime() - S);
  globalThis.enviados = [];
  await P.procesarPendientes(conexion.client);
  assert.deepEqual(pendientesDe(chat), [], "era la tercera: no se corre más");
  F.crearPendiente(chat, "bot", "trivia_relampago", {}, ahora.getTime() - S);
  await P.procesarPendientes(conexion.client);
  assert.deepEqual(pendientesDe(chat), [{ corridas: 1, en: ahora.getTime() + 15 * MIN }], "la de la mañana, la primera vez");
  assert.equal(globalThis.enviados.length, 0);
});

// ---------- what tells about it ----------

test("consistencia: el manual de Claudia dice los números del código, y preguntar por la trivia se lo trae", async () => {
  const { MANUAL, conocimientoPara } = await import("../lib/manual-claudia.js");
  const { CHARLA } = C;
  const minutos = (ms) => ms / MIN;
  assert.ok(
    MANUAL.includes(
      `si en los últimos ${minutos(CHARLA.VENTANA_MS)} minutos otros escribieron ${CHARLA.CHARLANDO} mensajes o más (sin contar comandos ni respuestas a juegos), la siguiente ronda espera ${minutos(CHARLA.PAUSA_MS.charlando)} minutos desde la anterior, y con el grupo muy activo (${CHARLA.MUY_ACTIVO} mensajes, o ${CHARLA.PERSONAS_MUY_ACTIVO} personas hablando) espera ${minutos(CHARLA.PAUSA_MS.muy_activo)}.`,
    ),
  );
  assert.equal(CHARLA.PAUSA_MS.tranquilo, 0, "el manual dice que con el grupo tranquilo salen como siempre");
  assert.ok(MANUAL.includes(`se corre ${minutos(CHARLA.RELAMPAGO_CORRER_MS)} minutos, hasta ${CHARLA.RELAMPAGO_CORRIDAS} veces,`));
  for (const pregunta of ["claudia, ¿por qué no me sale la trivia?", "che, ¿por qué no anda el juego de las banderas?"]) assert.ok(conocimientoPara(pregunta).includes(MANUAL), pregunta);
});
