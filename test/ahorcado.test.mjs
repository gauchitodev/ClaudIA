import { test, before } from "node:test";
import assert from "node:assert/strict";
import { prepararBase, G, clienteFalso } from "./helpers.mjs";

// The hangman is played alone and, with its word list at hand (it's in the code), won almost every time: at 10 coins a
// game it was an open tap. It pays PREMIOS_POR_DIA games a day and then goes on without a prize, and so does every
// other game, with a cap of its own (lib/urucoins.js).

let F, U, Ahorcado, AHORCADO, Ordenar;
before(async () => {
  ({ F } = await prepararBase("ahorcado"));
  U = await import("../lib/urucoins.js");
  ({ default: Ahorcado, AHORCADO } = await import("../plugins/fun-ahorcado.js"));
  Ordenar = (await import("../plugins/fun-ordenar-palabra.js")).default;
});

test("ahorcado: paga hasta 5 partidas por día, y después se juega sin premio", async () => {
  const client = clienteFalso();
  const m = (text) => ({ chat: G, sender: "a@lid", text, isGroup: true, react: async () => {} });
  const randomReal = Math.random;
  Math.random = () => 0; // always the list's first word: "solido"
  const finales = [];
  try {
    for (let partida = 0; partida < 6; partida++) {
      await Ahorcado.run(m(".ahorcado"), { client, chat: {} });
      for (const letra of "solid") await Ahorcado.before(m(letra), { client });
      finales.push(globalThis.enviados.at(-1).msg.text);
    }
  } finally {
    Math.random = randomReal;
  }
  assert.match(finales[4], /\+10 UruCoins por ganar/);
  assert.match(finales[5], /Ya cobraste los 5 premios de ahorcado de hoy: esta va sin premio/);
  assert.equal(F.getSaldoCoins(G, "a@lid"), 50);
});

test("premios de juegos: cada juego tiene su tope por persona (20, el ahorcado 5), y cuenta el día de hoy", () => {
  const C = "premios@g.us";
  // Yesterday's prizes don't count.
  const ayer = Date.now() - 24 * 3600e3;
  for (let i = 0; i < 5; i++) globalThis.db.prepare(`INSERT INTO urucoins_log (chat, usuario, cantidad, motivo, fecha) VALUES (?, ?, ?, ?, ?)`).run(C, "b@lid", 10, "juego_ganado_ahorcado", ayer);
  for (let i = 0; i < 5; i++) assert.match(U.juegoTerminado(C, "b@lid", { nombre: "ahorcado" }), /\+10 UruCoins/, `partida ${i + 1} de hoy`);
  assert.match(U.juegoTerminado(C, "b@lid", { nombre: "ahorcado" }), /sin premio/);
  // The group games had no cap, and whoever opens one can answer it with no wait between rounds.
  for (const juego of ["trivia", "banderas", "acertijo", "ordenar"]) assert.equal(U.PREMIOS_POR_DIA[juego].partidas, 20, juego);
  for (let i = 0; i < 20; i++) assert.match(U.juegoTerminado(C, "b@lid", { nombre: "acertijo" }), /\+10 UruCoins/, `acertijo ${i + 1}`);
  assert.equal(U.juegoTerminado(C, "b@lid", { nombre: "acertijo" }), "\n\n🪙 Ya cobraste los 20 premios de acertijos de hoy: esta va sin premio. Mañana, de nuevo.");
  assert.match(U.juegoTerminado(C, "b@lid", { nombre: "trivia" }), /\+10 UruCoins/, "el tope es de cada juego");
  assert.match(U.juegoTerminado(C, "d@lid", { nombre: "acertijo" }), /\+10 UruCoins/, "y de cada persona");
  assert.equal(F.getSaldoCoins(C, "b@lid"), 10 * (5 + 20 + 1));
  // The way it was called before games had names still pays, uncapped.
  assert.match(U.juegoTerminado(C, "c@lid", "c@lid"), /\+10 UruCoins/);
});

test("premios de juegos: .ordenar jugado a solas cobra 20 veces y sigue sin premio", async () => {
  const C = "solo@g.us";
  const client = clienteFalso();
  const m = (text, quoted = null) => ({ chat: C, sender: "e@lid", text, isGroup: true, quoted, react: async () => {} });
  const randomReal = Math.random;
  Math.random = () => 0; // always the list's first word: "sol"
  const finales = [];
  try {
    for (let ronda = 0; ronda < 22; ronda++) {
      await Ordenar.run(m(".ordenar"), { client });
      const pregunta = `MSG${globalThis.enviados.length}`; // clienteFalso's id for what it just sent
      await Ordenar.before(m("sol", { id: pregunta }), { client });
      finales.push(globalThis.enviados.at(-1).msg.text);
    }
  } finally {
    Math.random = randomReal;
  }
  assert.match(finales[19], /RESPUESTA CORRECTA![\s\S]*\+10 UruCoins por ganar/);
  assert.match(finales[20], /RESPUESTA CORRECTA![\s\S]*Ya cobraste los 20 premios de ordenar palabras de hoy: esta va sin premio/);
  assert.match(finales[21], /sin premio/);
  assert.equal(F.getSaldoCoins(C, "e@lid"), 200);
});

test("premios de juegos: cada juego que paga tiene su tope, y su motivo está clasificado", async () => {
  const fs = await import("node:fs");
  const { esMotivoConocido } = await import("../lib/timba.js");
  const carpeta = new URL("../plugins/", import.meta.url);
  const nombres = new Set();
  for (const archivo of fs.readdirSync(carpeta)) {
    const fuente = fs.readFileSync(new URL(archivo, carpeta), "utf8");
    for (const [, nombre] of fuente.matchAll(/juegoTerminado\([^)]*nombre:\s*"([^"]+)"/g)) nombres.add(nombre);
  }
  assert.ok(nombres.size >= 5, `se encontraron muy pocos juegos (${[...nombres].join(", ")}): el escaneo no está andando`);
  for (const nombre of nombres) assert.ok(U.PREMIOS_POR_DIA[nombre], `${nombre} paga sin tope`);
  for (const { motivo } of Object.values(U.PREMIOS_POR_DIA)) assert.ok(esMotivoConocido(motivo), `${motivo} no está en lib/timba.js`);
});

// ---------- one board, edited ----------

const DE_JUEGO = "edicion@g.us";
// The rest of what the fake client got after "desde": new messages by their text, edits as "edit <key>: text",
// reactions apart (the messages' react, below).
const nuevos = (desde = 0) => globalThis.enviados.slice(desde).filter((e) => !e.msg?.edit);
const ediciones = (desde = 0) => globalThis.enviados.slice(desde).filter((e) => e.msg?.edit);
const tanda = () => new Promise((resolve) => setImmediate(resolve));
function jugada(text, { sender = "j@lid", chat = DE_JUEGO } = {}) {
  const m = { chat, sender, text, isGroup: true, reacciones: [] };
  m.react = async (emoji) => m.reacciones.push(emoji);
  return m;
}
// A game of "solido" (Math.random 0), played with "letras", each one let through before the next.
async function partida(client, letras, opciones = {}) {
  const randomReal = Math.random;
  Math.random = () => 0;
  try {
    await Ahorcado.run(jugada(".ahorcado", opciones), { client, chat: {} });
  } finally {
    Math.random = randomReal;
  }
  const jugadas = [];
  for (const letra of letras) {
    const m = jugada(letra, opciones);
    await Ahorcado.before(m, { client });
    await tanda();
    jugadas.push(m);
  }
  return jugadas;
}

test("ahorcado: una partida es su tablero y su final; cada letra edita el tablero y lleva su reacción", async () => {
  const client = clienteFalso();
  const jugadas = await partida(client, ["s", "x", "s", "o", "l", "i", "d"]);
  const mensajes = nuevos();
  assert.equal(mensajes.length, 2, "el tablero y el final, nada más");
  assert.equal(mensajes[0].msg.text, "*[🪢] AHORCADO:*\n\n_ _ _ _ _ _\n\nIntentos restantes: *8*\nEscribí una letra para adivinar.");
  assert.match(mensajes[1].msg.text, /RESPUESTA CORRECTA/);
  const editadas = ediciones();
  // The repeated "s" changes nothing, and the last letter ends the game: five edits, all of the first board (MSG1).
  assert.equal(editadas.length, 5);
  assert.ok(editadas.every((e) => e.chat === DE_JUEGO && e.msg.edit.id === "MSG1"));
  assert.equal(editadas[0].msg.text, "*[🪢] AHORCADO:*\n\ns _ _ _ _ _\n\nIntentos restantes: *8*\nLetras usadas: s");
  assert.equal(editadas[1].msg.text, "*[🪢] AHORCADO:*\n\ns _ _ _ _ _\n\nIntentos restantes: *7*\nLetras usadas: s, x");
  assert.equal(editadas.at(-1).msg.text, "*[🪢] AHORCADO:*\n\ns o l i _ o\n\nIntentos restantes: *7*\nLetras usadas: s, x, o, l, i");
  assert.deepEqual(jugadas.map((m) => m.reacciones.join("")), ["✅", "❌", "❗", "✅", "✅", "✅", "✅"]);
});

test("ahorcado: perder también son dos mensajes", async () => {
  const client = clienteFalso();
  await partida(client, [..."abcefghj"]);
  assert.equal(nuevos().length, 2);
  assert.match(nuevos().at(-1).msg.text, /PERDISTE[\s\S]*solido/);
  assert.equal(ediciones().length, 7, "la octava letra termina la partida");
});

test("ahorcado: con el tablero tapado por la charla, sale de nuevo citando la letra, y se edita ese", async () => {
  const client = clienteFalso();
  await partida(client, ["s"]); // the letter is the first message after the board
  const charla = (n) => Promise.all(Array.from({ length: n }, (_, i) => Ahorcado.before(jugada(`charla ${i}`, { sender: `otro${i}@lid` }), { client })));
  await charla(AHORCADO.TAPADO_TRAS - 3);
  // Another group's chat doesn't cover it.
  for (let i = 0; i < 20; i++) await Ahorcado.before(jugada("hola", { chat: "otro@g.us", sender: "x@lid" }), { client });
  let desde = globalThis.enviados.length;
  await Ahorcado.before(jugada("o"), { client }); // one short of the cap, counting itself: still the same board
  await tanda();
  assert.equal(nuevos(desde).length, 0);
  assert.equal(ediciones(desde).at(-1).msg.edit.id, "MSG1");

  await charla(1);
  desde = globalThis.enviados.length;
  const letra = jugada("l");
  await Ahorcado.before(letra, { client });
  await tanda();
  assert.deepEqual(nuevos(desde).map((e) => e.msg.text), ["*[🪢] AHORCADO:*\n\ns o l _ _ o\n\nIntentos restantes: *8*\nLetras usadas: s, o, l"]);
  assert.deepEqual(ediciones(desde), []);
  const otroTablero = `MSG${globalThis.enviados.length}`;
  const { juegoDelMensaje } = await import("../lib/mensajes-de-juego.js");
  assert.equal(juegoDelMensaje(otroTablero), "ahorcado", "es un mensaje del ahorcado");

  await Ahorcado.before(jugada("i"), { client });
  await tanda();
  assert.equal(ediciones(desde).at(-1).msg.edit.id, otroTablero, "lo que sigue edita el nuevo");
  await Ahorcado.before(jugada("d"), { client });
  await tanda();
  assert.match(nuevos().at(-1).msg.text, /RESPUESTA CORRECTA/);
});

test("ahorcado: las letras que llegan mientras sale el tablero van juntas en la edición siguiente, y nada sale después del final", async () => {
  const client = clienteFalso();
  // Every send waits until the test lets it go.
  const esperando = [];
  const real = client.sendMessage;
  client.sendMessage = (chat, msg) => new Promise((resolve) => esperando.push(() => resolve(real(chat, msg))));
  const soltar = async () => {
    while (esperando.length) {
      esperando.shift()();
      await tanda();
    }
  };
  await partida(client, []);
  for (const l of "sol") await Ahorcado.before(jugada(l), { client });
  await tanda();
  assert.equal(esperando.length, 1, "una edición a la vez");
  await soltar();
  const editadas = ediciones();
  assert.equal(editadas.length, 2, "la «s» sola, y la «o» y la «l» juntas");
  assert.match(editadas.at(-1).msg.text, /Letras usadas: s, o, l$/);

  await Ahorcado.before(jugada("i"), { client });
  await tanda();
  assert.equal(esperando.length, 1);
  await Ahorcado.before(jugada("x"), { client }); // waits for the edit of the «i»...
  await Ahorcado.before(jugada("d"), { client }); // ...and the «d» wins meanwhile
  await soltar();
  assert.equal(ediciones().length, 3, "la de la «x» ya no sale: la partida terminó");
  assert.match(nuevos().at(-1).msg.text, /RESPUESTA CORRECTA/);
});

test("ahorcado: si WhatsApp no toma la edición, el tablero sale de nuevo y la partida sigue ahí", async () => {
  const client = clienteFalso();
  const real = client.sendMessage;
  let fallar = true;
  client.sendMessage = async (chat, msg) => {
    if (msg.edit && fallar) {
      fallar = false;
      throw new Error("no se pudo");
    }
    return real(chat, msg);
  };
  const errorReal = console.error;
  console.error = () => {};
  try {
    await partida(client, ["s"]);
  } finally {
    console.error = errorReal;
  }
  assert.deepEqual(nuevos().map((e) => e.msg.text.split("\n").at(-1)), ["Escribí una letra para adivinar.", "Letras usadas: s"]);
  const desde = globalThis.enviados.length;
  await Ahorcado.before(jugada("o"), { client });
  await tanda();
  assert.equal(ediciones(desde).at(-1).msg.edit.id, `MSG${desde}`, "edita el que salió de nuevo");
  for (const l of "lid") await Ahorcado.before(jugada(l), { client });
  await tanda();
});

test("ahorcado: su tablero es un mensaje de juego", async () => {
  const { esMensajeDeJuego } = await import("../lib/mensajes-de-juego.js");
  const client = clienteFalso();
  await partida(client, ["s"], { chat: "tablero@g.us", sender: "t@lid" });
  assert.ok(esMensajeDeJuego("MSG1"));
  for (const l of "olid") await Ahorcado.before(jugada(l, { chat: "tablero@g.us", sender: "t@lid" }), { client });
  await tanda();
});
