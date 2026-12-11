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

// "n" messages of chat between Beto and Caro, up to "hasta": a conversation of two.
function conversan(n, opciones = {}) {
  charlan(BETO, Math.ceil(n / 2), opciones);
  charlan(CARO, Math.floor(n / 2), opciones);
}
// "escribe(chat)(en)": Beto writes in that chat at "en", noted then; whether it counted as chat.
const escribe = (chat) => (en) => C.anotarCharla(mensaje(BETO, "uh, ni idea", { chat, cuando: en }), en);
// The group's history as plugins/_actividad-horaria.js keeps it: "mensajes" in each of "horas" on each of "dias"
// (0 is the day of "ahora", 1 the day before).
function historia(chat, { dias, horas, mensajes, ahora = T }) {
  const fila = globalThis.db.prepare(`INSERT INTO actividad_horaria (chat, fecha, hora, mensajes) VALUES (?, ?, ?, ?) ON CONFLICT(chat, fecha, hora) DO UPDATE SET mensajes = excluded.mensajes`);
  for (const d of dias) for (const h of horas) fila.run(chat, A.claveDia(new Date(ahora - d * 24 * 60 * MIN)), h, mensajes);
}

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
  const { mensajes, personas, nivel } = C.nivelDeCharla(G, { ahora: T });
  assert.deepEqual({ mensajes, personas, nivel }, { mensajes: 2, personas: 1, nivel: "tranquilo" });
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

test("niveles: sin historia, charlando desde 15 mensajes y muy activo desde 30, de dos personas al menos", () => {
  const nivel = (sin = null) => C.nivelDeCharla(G, { sin, ahora: T }).nivel;
  assert.deepEqual(C.umbralesDe(G, T), { charlando: 15, muyActivo: 30 });
  charlan(BETO, 40);
  assert.equal(nivel(), "tranquilo", "uno solo no es una charla, aunque escriba 40");
  C._reiniciarCharla();
  charlan(BETO, 8);
  charlan(CARO, 6);
  assert.equal(nivel(), "tranquilo", "14");
  charlan(CARO, 1);
  assert.equal(nivel(), "charlando", "15, de dos");
  charlan(DANI, 14);
  assert.equal(nivel(), "charlando", "29");
  charlan(DANI, 1);
  assert.equal(nivel(), "muy_activo", "30");
  assert.equal(nivel(DANI), "charlando", "lo de quien pregunta no cuenta");
  assert.equal(C.nivelDeCharla("otro@g.us", { ahora: T }).nivel, "tranquilo", "cada grupo es aparte");
});

test("niveles: con historia, cuenta contra lo que el grupo escribe en sus horas pico: una vez y media charlan, el triple es muy activo", () => {
  const grande = "grande@g.us";
  // Its three busiest hours, 240 messages each every day of the week (40 every 10 minutes); the quieter ones don't count.
  historia(grande, { dias: [0, 1, 2, 3, 4, 5, 6], horas: [20, 21, 22], mensajes: 240 });
  historia(grande, { dias: [0, 1, 2, 3, 4, 5, 6], horas: [9, 10, 11, 12], mensajes: 30 });
  historia(grande, { dias: [7, 8], horas: [20], mensajes: 5000 }); // more than a week ago
  assert.equal(C.ritmoPico(grande, T), 40);
  assert.deepEqual(C.umbralesDe(grande, T), { charlando: 60, muyActivo: 120 });
  const nivel = () => C.nivelDeCharla(grande, { ahora: T }).nivel;
  conversan(59, { chat: grande });
  assert.equal(nivel(), "tranquilo", "59 mensajes en 10 minutos son lo de siempre ahí");
  conversan(1, { chat: grande });
  assert.equal(nivel(), "charlando");
  conversan(59, { chat: grande });
  assert.equal(nivel(), "charlando");
  conversan(1, { chat: grande });
  assert.equal(nivel(), "muy_activo");
  // A group the bot joined yesterday: its pace is over the two days counted, not seven (245 messages at its peak
  // hour, 20.4 every 10 minutes), and the thresholds go up to the whole message.
  historia("nuevo@g.us", { dias: [0], horas: [21], mensajes: 125 });
  historia("nuevo@g.us", { dias: [1], horas: [21], mensajes: 120 });
  assert.deepEqual(C.umbralesDe("nuevo@g.us", T), { charlando: 31, muyActivo: 62 });
  // A small one keeps the minimums.
  historia("chico@g.us", { dias: [1, 2, 3], horas: [21], mensajes: 30 });
  assert.deepEqual(C.umbralesDe("chico@g.us", T), { charlando: 15, muyActivo: 30 });
});

// ---------- the pause ----------

test("pausa: sin ronda antes no espera nadie; con el grupo tranquilo tampoco", () => {
  conversan(30);
  assert.deepEqual(C.puedeEmpezarPregunta(G, ANA, T), { ok: true }, "la primera ronda sale aunque estén charlando");
  C._reiniciarCharla();
  C.anotarPregunta(G, { ahora: T });
  charlan(BETO, 5, { hasta: T - MIN });
  assert.deepEqual(C.puedeEmpezarPregunta(G, ANA, T + S), { ok: true });
});

test("pausa: charlando, 3 minutos desde la ronda anterior; se avisa una vez, y otra si la charla la alarga", () => {
  conversan(15, { hasta: T - MIN });
  C.anotarPregunta(G, { ahora: T });
  assert.deepEqual(C.puedeEmpezarPregunta(G, ANA, T + 30 * S), { ok: false, avisar: true, minutos: 3 });
  assert.deepEqual(C.puedeEmpezarPregunta(G, ANA, T + 100 * S), { ok: false, avisar: false, minutos: 2 }, "el aviso va una vez, y el minuto empezado cuenta");
  assert.deepEqual(C.puedeEmpezarPregunta(G, DANI, T + 2 * MIN), { ok: false, avisar: false, minutos: 1 }, "y no de nuevo a otro");
  // The talk got livelier: the pause grew to 10 minutes, and that is told.
  conversan(15, { hasta: T + 2 * MIN });
  assert.deepEqual(C.puedeEmpezarPregunta(G, ANA, T + 2 * MIN), { ok: false, avisar: true, minutos: 8 });
  assert.deepEqual(C.puedeEmpezarPregunta(G, ANA, T + 3 * MIN), { ok: false, avisar: false, minutos: 7 });
  assert.deepEqual(C.puedeEmpezarPregunta(G, ANA, T + 10 * MIN), { ok: true });
  // A new round, a new pause, told again.
  C.anotarPregunta(G, { ahora: T + 10 * MIN });
  assert.equal(C.puedeEmpezarPregunta(G, ANA, T + 10 * MIN + S).avisar, true);
});

test("pausa: lo que charla quien pide la ronda no lo frena a él, sí a los demás", () => {
  charlan(ANA, 8, { hasta: T - MIN });
  charlan(CARO, 7, { hasta: T - MIN });
  C.anotarPregunta(G, { ahora: T });
  assert.deepEqual(C.puedeEmpezarPregunta(G, ANA, T + S), { ok: true }, "sin lo suyo, Caro sola no es una charla");
  assert.equal(C.puedeEmpezarPregunta(G, BETO, T + S).ok, false);
});

test("pausa: es una sola por grupo, y otro grupo no la comparte", () => {
  conversan(15, { hasta: T - MIN });
  C.anotarPregunta(G, { ahora: T });
  assert.equal(C.puedeEmpezarPregunta(G, ANA, T + S).ok, false);
  conversan(15, { chat: "otro@g.us", hasta: T - MIN });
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
  conversan(30, { hasta: T + 29 * MIN });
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
    conversan(15, { chat, hasta: Date.now() - 2 * S });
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
  conversan(30, { chat, hasta: ahora.getTime() });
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
  conversan(16, { chat, hasta: ahora.getTime() });
  await R.lanzarTriviaRelampago(client, chat, ahora, { corridas: 1 });
  assert.match(globalThis.enviados.at(-1).msg.text, /^⚡ \*TRIVIA RELÁMPAGO\*/);
  const salio = Date.now();
  Tr.cerrarRonda(chat);
  // Its two minutes, and 15 seconds after, are playing.
  const segundos = A.ACTIVIDAD.RELAMPAGO_SEGUNDOS;
  assert.equal(escribe(chat)(salio + (segundos + 14) * S), false);
  assert.equal(escribe(chat)(salio + (segundos + 16) * S), true);
  // It counts as a round: with the group chatting now, the next one waits.
  conversan(15, { chat, hasta: Date.now() - 2 * S });
  assert.equal(C.puedeEmpezarPregunta(chat, ANA).ok, false);
});

test("relámpago: en el horario de juegos del grupo no se corre, aunque esté muy activo; fuera de él, sí", async () => {
  const chat = "relampago-horario@g.us";
  F.initDataDB({ sender: ANA, senderJid: "", pushName: "Ana", chat });
  F.updateChat(chat, { triviaRelampago: 1, horarioJuegos: "11:00-13:00" });
  const client = clienteFalso();
  const ahora = mediodia();
  conversan(30, { chat, hasta: ahora.getTime() });
  globalThis.enviados = [];
  await R.lanzarTriviaRelampago(client, chat, ahora);
  assert.match(globalThis.enviados.at(-1)?.msg?.text ?? "", /^⚡ \*TRIVIA RELÁMPAGO\*/, "salió en su horario");
  assert.deepEqual(pendientesDe(chat), []);
  Tr.cerrarRonda(chat);
  F.updateChat(chat, { horarioJuegos: "20:00-23:00" });
  await R.lanzarTriviaRelampago(client, chat, ahora);
  assert.deepEqual(pendientesDe(chat), [{ corridas: 1, en: ahora.getTime() + 15 * MIN }], "fuera de él, se corre");
});

test("relámpago: lo que se corrió sale de los pendientes con su cuenta", async (t) => {
  const chat = "relampago-pendiente@g.us";
  F.initDataDB({ sender: ANA, senderJid: "", pushName: "Ana", chat });
  F.updateChat(chat, { triviaRelampago: 1 });
  const ahora = mediodia();
  t.mock.timers.enable({ apis: ["Date"], now: ahora.getTime() });
  t.after(() => t.mock.timers.reset());
  conversan(30, { chat, hasta: ahora.getTime() });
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
  // What the manual says in words, for the values it has now: another value has no words here, and fails.
  const veces = { 1.5: "una vez y media", 2: "el doble", 3: "el triple", 4: "el cuádruple" };
  const horas = { 2: "dos", 3: "tres", 4: "cuatro" };
  for (const dicho of [
    `Se mira lo que se escribió en los últimos ${minutos(CHARLA.VENTANA_MS)} minutos (sin comandos ni respuestas a juegos, y sin contar a quien pide la ronda) contra lo que el grupo escribe en ${minutos(CHARLA.VENTANA_MS)} minutos en sus horas pico (las ${horas[CHARLA.PICO_HORAS]} horas más movidas de los últimos ${CHARLA.PICO_DIAS} días, las que muestra .actividad).`,
    `Si escribieron ${veces[CHARLA.CHARLANDO_VECES]} eso (${CHARLA.CHARLANDO_MINIMO} mensajes como mínimo, para los grupos chicos) y hablan al menos ${CHARLA.PERSONAS} personas, la siguiente ronda espera ${minutos(CHARLA.PAUSA_MS.charlando)} minutos desde la anterior; con ${veces[CHARLA.MUY_ACTIVO_VECES]} (${CHARLA.MUY_ACTIVO_MINIMO} como mínimo), espera ${minutos(CHARLA.PAUSA_MS.muy_activo)}.`,
    `se corre ${minutos(CHARLA.CORRER_MS)} minutos, hasta ${CHARLA.CORRIDAS} veces,`,
  ]) {
    assert.ok(MANUAL.includes(dicho), dicho);
  }
  assert.equal(CHARLA.PAUSA_MS.tranquilo, 0, "el manual dice que con el grupo tranquilo salen como siempre");
  for (const pregunta of ["claudia, ¿por qué no me sale la trivia?", "che, ¿por qué no anda el juego de las banderas?"]) assert.ok(conocimientoPara(pregunta).includes(MANUAL), pregunta);
});

// The whole manual (some 20.000 tokens) goes to the AI with a question about what she does or how something is used,
// not with a greeting: "qué hacés claudia", the commonest there is, brought it to every hello.
test("un saludo no le lleva el manual a la IA; una pregunta de cómo se usa, sí", async () => {
  const { MANUAL, conocimientoPara } = await import("../lib/manual-claudia.js");
  for (const saludo of ["qué hacés claudia?", "que haces claudia", "como te va claudia", "cómo te fue hoy, claudia?", "claudia cómo te sentís", "cómo te llamás?"]) assert.ok(!conocimientoPara(saludo).includes(MANUAL), saludo);
  for (const pregunta of ["claudia qué podés hacer?", "cómo te uso?", "cómo te pido una canción", "claudia ayuda", "qué sabés hacer"]) assert.ok(conocimientoPara(pregunta).includes(MANUAL), pregunta);
});
