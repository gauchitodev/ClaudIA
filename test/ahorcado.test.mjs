import { test, before } from "node:test";
import assert from "node:assert/strict";
import { prepararBase, G, clienteFalso } from "./helpers.mjs";
import txt from "../lib/strings.js";

// The hangman is played alone and, with its word list at hand (it's in the code), won almost every time: at 10 coins a
// game it was an open tap. It pays PREMIOS_POR_DIA games a day and then goes on without a prize, and so does every
// other game, with a cap of its own (lib/urucoins.js).

let F, U, Ahorcado, Resolver, AHORCADO, PALABRAS, partidaDe, Ordenar;
before(async () => {
  ({ F } = await prepararBase("ahorcado"));
  U = await import("../lib/urucoins.js");
  ({ default: Ahorcado } = await import("../plugins/fun-ahorcado.js"));
  ({ default: Resolver } = await import("../plugins/fun-ahorcado-resolver.js"));
  ({ AHORCADO, PALABRAS, partidaDe } = await import("../lib/ahorcado.js"));
  Ordenar = (await import("../plugins/fun-ordenar-palabra.js")).default;
});

test("ahorcado: paga hasta 5 partidas por día, y después se juega sin premio", async () => {
  const client = clienteFalso();
  const m = (text) => ({ chat: G, sender: "a@lid", text, isGroup: true, react: async () => {} });
  const randomReal = Math.random;
  Math.random = () => 0; // always the list's first word: "sólido"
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
  const nombres = new Set();
  // The hangman pays from lib/ahorcado.js, the rest from their plugins.
  for (const carpeta of ["../plugins/", "../lib/"].map((c) => new URL(c, import.meta.url))) {
    for (const archivo of fs.readdirSync(carpeta).filter((a) => a.endsWith(".js"))) {
      const fuente = fs.readFileSync(new URL(archivo, carpeta), "utf8");
      for (const [, nombre] of fuente.matchAll(/juegoTerminado\([^)]*nombre:\s*"([^"]+)"/g)) nombres.add(nombre);
    }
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
// A game of "palabra" played with "letras", each one let through before the next.
async function partida(client, letras, { palabra = "sólido", ...opciones } = {}) {
  const i = PALABRAS.indexOf(palabra);
  assert.ok(i >= 0, `«${palabra}» no está en la lista`);
  const randomReal = Math.random;
  Math.random = () => (i + 0.5) / PALABRAS.length;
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

test("ahorcado: una partida es su tablero y su final; cada letra edita el tablero y lleva su reacción, la última también", async () => {
  const client = clienteFalso();
  const jugadas = await partida(client, ["s", "x", "s", "o", "l", "i", "d"]);
  const mensajes = nuevos();
  assert.equal(mensajes.length, 2, "el tablero y el final, nada más");
  assert.equal(mensajes[0].msg.text, "*[🪢] AHORCADO:*\n\n_ _ _ _ _ _\n\nIntentos restantes: *8*\nEscribí una letra para adivinar, o la palabra entera con .ahorcador <palabra>.");
  assert.match(mensajes[1].msg.text, /RESPUESTA CORRECTA/);
  const editadas = ediciones();
  // The repeated "s" changes nothing: six edits, all of the first board (MSG1). The letter that ends the game is on it
  // too, before the ending goes out.
  assert.equal(editadas.length, 6);
  assert.ok(editadas.every((e) => e.chat === DE_JUEGO && e.msg.edit.id === "MSG1"));
  assert.equal(editadas[0].msg.text, "*[🪢] AHORCADO:*\n\ns _ _ _ _ _\n\nIntentos restantes: *8*\nLetras usadas: s");
  assert.equal(editadas[1].msg.text, "*[🪢] AHORCADO:*\n\ns _ _ _ _ _\n\nIntentos restantes: *7*\nLetras usadas: s, x");
  assert.equal(editadas.at(-1).msg.text, "*[🪢] AHORCADO:*\n\ns ó l i d o\n\nIntentos restantes: *7*\nLetras usadas: s, x, o, l, i, d");
  assert.deepEqual(globalThis.enviados.slice(-2), [editadas.at(-1), mensajes[1]], "el tablero completo, y después el final");
  assert.deepEqual(jugadas.map((m) => m.reacciones.join("")), ["✅", "❌", "❗", "✅", "✅", "✅", "✅"]);
});

test("ahorcado: perder también son dos mensajes, y la letra que la pierde queda en el tablero", async () => {
  const client = clienteFalso();
  await partida(client, [..."abcefghj"]);
  assert.equal(nuevos().length, 2);
  assert.match(nuevos().at(-1).msg.text, /PERDISTE[\s\S]*sólido/);
  assert.equal(ediciones().length, 8, "una por letra, la octava también");
  assert.equal(ediciones().at(-1).msg.text, "*[🪢] AHORCADO:*\n\n_ _ _ _ _ _\n\nIntentos restantes: *0*\nLetras usadas: a, b, c, e, f, g, h, j");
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
  assert.deepEqual(nuevos(desde).map((e) => e.msg.text), ["*[🪢] AHORCADO:*\n\ns ó l _ _ o\n\nIntentos restantes: *8*\nLetras usadas: s, o, l"]);
  assert.deepEqual(ediciones(desde), []);
  const otroTablero = `MSG${globalThis.enviados.length}`;
  const { juegoDelMensaje } = await import("../lib/mensajes-de-juego.js");
  assert.equal(juegoDelMensaje(otroTablero), "ahorcado", "es un mensaje del ahorcado");

  await Ahorcado.before(jugada("i"), { client });
  await tanda();
  assert.equal(ediciones(desde).at(-1).msg.edit.id, otroTablero, "lo que sigue edita el nuevo");
  desde = globalThis.enviados.length;
  await Ahorcado.before(jugada("d"), { client });
  await tanda();
  assert.deepEqual(ediciones(desde).map((e) => [e.msg.edit.id, e.msg.text.split("\n")[2]]), [[otroTablero, "s ó l i d o"]]);
  assert.deepEqual(nuevos(desde).map((e) => e.msg.text.split("\n")[0]), ["*[🎉] RESPUESTA CORRECTA!*"]);
});

test("ahorcado: la letra que termina la partida edita el tablero donde quedó, aunque la charla lo haya dejado arriba", async () => {
  const client = clienteFalso();
  await partida(client, [..."soli"]);
  await Promise.all(Array.from({ length: AHORCADO.TAPADO_TRAS }, (_, i) => Ahorcado.before(jugada(`charla ${i}`, { sender: `otro${i}@lid` }), { client })));
  const desde = globalThis.enviados.length;
  await Ahorcado.before(jugada("d"), { client });
  await tanda();
  assert.deepEqual(ediciones(desde).map((e) => [e.msg.edit.id, e.msg.text.split("\n")[2]]), [["MSG1", "s ó l i d o"]]);
  assert.deepEqual(nuevos(desde).map((e) => e.msg.text.split("\n")[0]), ["*[🎉] RESPUESTA CORRECTA!*"], "el final, y ningún tablero nuevo");
});

test("ahorcado: las letras que llegan mientras sale el tablero van juntas en la edición siguiente, la que termina la partida también", async () => {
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
  assert.match(nuevos().at(-1).msg.text, /RESPUESTA CORRECTA/, "el final no espera a las ediciones");
  await soltar();
  assert.equal(ediciones().length, 4, "la «x» y la «d», juntas en una");
  assert.equal(ediciones().at(-1).msg.text, "*[🪢] AHORCADO:*\n\ns ó l i d o\n\nIntentos restantes: *7*\nLetras usadas: s, o, l, i, x, d");
  assert.equal(nuevos().length, 2, "y ningún tablero nuevo después del final");
});

test("ahorcado: si se acaba el tiempo con una letra esperando su edición, se edita el tablero donde quedó, y no sale uno nuevo", async () => {
  const client = clienteFalso();
  const esperando = [];
  const real = client.sendMessage;
  client.sendMessage = (chat, msg) => new Promise((resolve) => esperando.push(() => resolve(real(chat, msg))));
  const soltar = async () => {
    while (esperando.length) {
      esperando.shift()();
      await tanda();
    }
  };
  const tiempoReal = AHORCADO.TIEMPO_MS;
  AHORCADO.TIEMPO_MS = 40;
  try {
    await partida(client, ["s"]); // its edit waits...
    await Promise.all(Array.from({ length: AHORCADO.TAPADO_TRAS }, (_, i) => Ahorcado.before(jugada(`charla ${i}`, { sender: `otro${i}@lid` }), { client })));
    await Ahorcado.before(jugada("o"), { client }); // ...and the «o» with it, the board left far up meanwhile
    await new Promise((resolve) => setTimeout(resolve, 100)); // a timer set later and longer: it goes after the game's
    assert.match(nuevos().at(-1).msg.text, /Tiempo agotado/);
  } finally {
    AHORCADO.TIEMPO_MS = tiempoReal;
    // Whatever happened: what waits behind it would keep its loop waiting.
    await soltar();
  }
  assert.deepEqual(ediciones().map((e) => [e.msg.edit.id, e.msg.text.split("\n")[2]]), [["MSG1", "s _ _ _ _ _"], ["MSG1", "s ó _ _ _ o"]]);
  assert.equal(nuevos().length, 2, "el tablero y el aviso, nada más");
  const tarde = jugada("l");
  await Ahorcado.before(tarde, { client });
  await tanda();
  assert.deepEqual([tarde.reacciones, esperando], [[], []], "la partida ya no está: ni reacción ni edición");
});

test("ahorcado: si WhatsApp no toma la última edición, no sale un tablero nuevo después del final", async () => {
  const client = clienteFalso();
  const real = client.sendMessage;
  client.sendMessage = async (chat, msg) => {
    if (msg.edit && msg.text.includes("s ó l i d o")) throw new Error("no se pudo");
    return real(chat, msg);
  };
  const errores = [];
  const errorReal = console.error;
  console.error = (...partes) => errores.push(partes.join(" "));
  try {
    await partida(client, [..."solid"]);
  } finally {
    console.error = errorReal;
  }
  assert.deepEqual(nuevos().map((e) => e.msg.text.split("\n")[0]), ["*[🪢] AHORCADO:*", "*[🎉] RESPUESTA CORRECTA!*"]);
  assert.deepEqual(errores, ["[ahorcado] no se pudo editar el tablero: no se pudo"]);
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
  assert.deepEqual(nuevos().map((e) => e.msg.text.split("\n").at(-1)), ["Escribí una letra para adivinar, o la palabra entera con .ahorcador <palabra>.", "Letras usadas: s"]);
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

// ---------- the words, the letters, and where each game is played ----------

test("ahorcado: las palabras están bien escritas y no se repiten", () => {
  for (const palabra of PALABRAS) assert.match(palabra, /^[a-zñáéíóúü]{3,}$/, palabra);
  assert.equal(new Set(PALABRAS).size, PALABRAS.length);
  // Twelve went without their accent, and one was in English.
  for (const mal of ["solido", "arboles", "orbita", "satelite", "avion", "camion", "lapiz", "leccion", "titulo", "musica", "melodia", "armonia", "dawn"]) assert.ok(!PALABRAS.includes(mal), mal);
});

test("ahorcado: la letra vale con tilde o sin ella, y el tablero la muestra como va en la palabra", async () => {
  const client = clienteFalso();
  const jugadas = await partida(client, ["Á", "a", "à", "r", "b", "o", "l", "é", "s"], { palabra: "árboles" });
  assert.deepEqual(jugadas.map((m) => m.reacciones.join("")), ["✅", "❗", "❗", "✅", "✅", "✅", "✅", "✅", "✅"]);
  assert.equal(ediciones().at(-1).msg.text, "*[🪢] AHORCADO:*\n\ná r b o l e s\n\nIntentos restantes: *8*\nLetras usadas: a, r, b, o, l, e, s");
  assert.match(nuevos().at(-1).msg.text, /RESPUESTA CORRECTA/);
});

test("ahorcado: la ñ es otra letra que la n, venga como venga, y lo que no es una letra sola es charla", async () => {
  const client = clienteFalso();
  // Some keyboards send the ñ in two pieces. And a heart is two characters, its second one a mark like an accent.
  const jugadas = await partida(client, ["n", "ñ".normalize("NFD"), "Ñ", "❤️", "ok", "a", "o"], { palabra: "año" });
  assert.deepEqual(jugadas.map((m) => m.reacciones.join("")), ["❌", "✅", "❗", "", "", "✅", "✅"]);
  assert.equal(ediciones().at(-1).msg.text, "*[🪢] AHORCADO:*\n\na ñ o\n\nIntentos restantes: *7*\nLetras usadas: n, ñ, a, o");
  assert.equal(nuevos().length, 2, "el tablero y el final: a la charla no le contesta nada");
});

test("ahorcado: una reacción, una edición, un borrado o un voto no tapan el tablero", async () => {
  const client = clienteFalso();
  await partida(client, ["s"]);
  for (const mtype of ["reactionMessage", "protocolMessage", "editedMessage", "secretEncryptedMessage", "pollUpdateMessage"]) {
    for (let i = 0; i < AHORCADO.TAPADO_TRAS; i++) await Ahorcado.before({ ...jugada("", { sender: `otro${i}@lid` }), mtype }, { client });
  }
  const desde = globalThis.enviados.length;
  for (const letra of "olid") {
    await Ahorcado.before(jugada(letra), { client });
    await tanda();
  }
  assert.ok(ediciones(desde).every((e) => e.msg.edit.id === "MSG1"), "siempre el mismo tablero");
  assert.deepEqual(nuevos(desde).map((e) => e.msg.text.split("\n")[0]), ["*[🎉] RESPUESTA CORRECTA!*"], "y ninguno nuevo");
});

test("ahorcado: una partida por chat: la misma persona juega en dos grupos a la vez, y cada letra va a la de su grupo", async () => {
  const client = clienteFalso();
  const [uno, dos] = ["uno@g.us", "dos@g.us"];
  const tableroDe = (chat) => ediciones().filter((e) => e.chat === chat).at(-1)?.msg.text.split("\n").slice(2).join(" ");
  await partida(client, ["s"], { chat: uno, palabra: "sol" });
  await partida(client, ["l"], { chat: dos, palabra: "luz" });
  assert.deepEqual([tableroDe(uno), tableroDe(dos)], ["s _ _  Intentos restantes: *8* Letras usadas: s", "l _ _  Intentos restantes: *8* Letras usadas: l"]);
  // Where there is one, there's one; and it may have been .ahorcador they meant.
  await Ahorcado.run(jugada(".ahorcado luz", { chat: dos }), { client, chat: {} });
  assert.deepEqual(globalThis.enviados.at(-1), { chat: dos, msg: { text: `${txt.gameAlready} Para decir la palabra entera: .ahorcador <palabra>` } });
  for (const [chat, letra] of [[uno, "u"], [dos, "u"], [uno, "o"], [uno, "l"], [dos, "z"]]) {
    await Ahorcado.before(jugada(letra, { chat }), { client });
    await tanda();
  }
  assert.deepEqual([tableroDe(uno), tableroDe(dos)], ["s o l  Intentos restantes: *7* Letras usadas: s, u, o, l", "l u z  Intentos restantes: *8* Letras usadas: l, u, z"]);
  assert.deepEqual([F.getSaldoCoins(uno, "j@lid"), F.getSaldoCoins(dos, "j@lid")], [10, 10], "cada una paga en su grupo");
});

test("ahorcado: ni la letra repetida ni el aviso de la letra frenan a los mensajes de atrás", async () => {
  const client = clienteFalso();
  await partida(client, ["s"]);
  // Both are left waiting their turn for ever.
  const nunca = new Promise(() => {});
  const real = client.sendText;
  client.sendText = (chat, texto, ...resto) => (texto === txt.ahorcadoLetra ? nunca : real(chat, texto, ...resto));
  const repetida = jugada("s");
  repetida.react = () => nunca;
  let atendidos = 0;
  for (const m of [repetida, jugada("?")]) Ahorcado.before(m, { client }).then(() => atendidos++);
  await tanda();
  assert.equal(atendidos, 2);
  for (const letra of "olid") await Ahorcado.before(jugada(letra), { client });
  await tanda();
});

test("ahorcado: si el final no sale, queda en el log y nada más: la partida terminó igual", async (t) => {
  const errores = [];
  t.mock.method(console, "error", (...a) => errores.push(a.map((x) => x?.message || x).join(" ")));
  const client = clienteFalso();
  const real = client.sendText;
  client.sendText = async (chat, texto, ...resto) => {
    if (/CORRECTA|PERDISTE/.test(texto)) throw new Error("Connection Closed");
    return real(chat, texto, ...resto);
  };
  // Nobody awaits them: without a catch of their own, each would be an unhandled rejection, and this test fails.
  await partida(client, [..."sol"], { palabra: "sol", chat: "final@g.us" });
  await partida(client, [..."abcdefgh"], { palabra: "oro", chat: "final@g.us" });
  assert.deepEqual(errores, ["Connection Closed", "Connection Closed"]);
  assert.match(ediciones().at(-1).msg.text, /Intentos restantes: \*0\*/);
  await partida(client, ["s"], { palabra: "sol", chat: "final@g.us" });
  assert.match(ediciones().at(-1).msg.text, /s _ _/, "y puede empezar otra");
  for (const letra of "ol") await Ahorcado.before(jugada(letra, { chat: "final@g.us" }), { client });
  await tanda();
});

// ---------- .ahorcador: the whole word ----------

// The word said with the command: the message goes by the hook first, as every one does.
async function decir(client, text, opciones = {}) {
  const m = jugada(`.ahorcador ${text}`, opciones);
  await Ahorcado.before(m, { client });
  await Resolver.run(m, { client, text });
  await tanda();
  return m;
}
const tablero = (ocultas, ...lineas) => `*[🪢] AHORCADO:*\n\n${ocultas}\n\n${lineas.join("\n")}`;

test(".ahorcador: la palabra entera gana la partida, con sus tildes o sin ellas, y paga como siempre", async () => {
  const client = clienteFalso();
  for (const [palabra, dicha, letras] of [
    ["árboles", "arboles", ["r", "x"]],
    ["camión", "CAMIÓN", []],
    ["montaña", "*Montaña*!", ["n"]],
    ["mañana", "manana", ["a"]],
    ["lápiz", "lápiz".normalize("NFD"), []],
  ]) {
    const chat = `resolver-${palabra}@g.us`;
    await partida(client, letras, { palabra, chat });
    const m = await decir(client, dicha, { chat });
    assert.deepEqual(m.reacciones, ["✅"], dicha);
    // Won without a letter, its board doesn't ask for one.
    const usadas = letras.length ? [`Letras usadas: ${letras.join(", ")}`] : [];
    assert.equal(ediciones().at(-1).msg.text, tablero([...palabra].join(" "), `Intentos restantes: *${letras.includes("x") ? 7 : 8}*`, ...usadas));
    assert.match(nuevos().at(-1).msg.text, /RESPUESTA CORRECTA[\s\S]*\+10 UruCoins/);
    assert.equal(partidaDe(chat, "j@lid"), null, "y terminó");
    assert.equal(F.getSaldoCoins(chat, "j@lid"), 10);
  }
});

test(".ahorcador: errarla cuesta un intento y queda en el tablero; repetida no cuesta; a la octava se pierde", async () => {
  const client = clienteFalso();
  const chat = "errar@g.us";
  await partida(client, [], { palabra: "rana", chat });
  assert.deepEqual((await decir(client, "Sapo", { chat })).reacciones, ["❌"]);
  assert.equal(ediciones().at(-1).msg.text, tablero("_ _ _ _", "Intentos restantes: *7*", "Palabras probadas: sapo"));
  const antes = globalThis.enviados.length;
  assert.deepEqual((await decir(client, "sapo", { chat })).reacciones, ["❗"]);
  assert.equal(globalThis.enviados.length, antes, "ni el tablero cambia ni sale un aviso");
  await Ahorcado.before(jugada("r", { chat }), { client });
  await tanda();
  // On the board as they wrote it, and said again without its ñ it's the same word.
  assert.deepEqual((await decir(client, "caña", { chat })).reacciones, ["❌"]);
  assert.deepEqual((await decir(client, "cana", { chat })).reacciones, ["❗"]);
  assert.equal(ediciones().at(-1).msg.text, tablero("r _ _ _", "Intentos restantes: *6*", "Letras usadas: r", "Palabras probadas: sapo, caña"));
  for (const palabra of ["roca", "faro", "nave", "remo", "olas"]) await decir(client, palabra, { chat });
  assert.ok(partidaDe(chat, "j@lid"), "le queda uno");
  assert.deepEqual((await decir(client, "humo", { chat })).reacciones, ["❌"]);
  assert.match(nuevos().at(-1).msg.text, /PERDISTE[\s\S]*\*rana\*/);
  assert.equal(ediciones().at(-1).msg.text, tablero("r _ _ _", "Intentos restantes: *0*", "Letras usadas: r", "Palabras probadas: sapo, caña, roca, faro, nave, remo, olas, humo"));
  assert.equal(partidaDe(chat, "j@lid"), null);
  assert.equal(F.getSaldoCoins(chat, "j@lid"), 0);
});

test(".ahorcador: lo que no puede ser la palabra se avisa y no cuesta nada", async () => {
  const client = clienteFalso();
  const chat = "avisos@g.us";
  await partida(client, [], { palabra: "rana", chat });
  const juego = partidaDe(chat, "j@lid");
  const UNA = "*[❗]* Poné una sola palabra: .ahorcador <palabra>. Si no es, perdés un intento.";
  for (const [dicha, aviso] of [
    ["", UNA],
    [undefined, UNA],
    ["la rana", UNA],
    ["r4na", UNA],
    ["❤️", UNA],
    ["sapito", "*[❗]* La palabra tiene 4 letras y esa tiene 6: no perdés el intento."],
    ["r", "*[❗]* La palabra tiene 4 letras y esa tiene 1: no perdés el intento."],
  ]) {
    const m = await decir(client, dicha, { chat });
    assert.deepEqual(globalThis.enviados.at(-1), { chat, msg: { text: aviso } }, String(dicha));
    assert.deepEqual([m.reacciones, juego.intentos, juego.palabrasProbadas], [[], 8, []], String(dicha));
  }
  await decir(client, "rana", { chat });
  assert.equal(partidaDe(chat, "j@lid"), null);
});

test(".ahorcador: es de quien juega y en su chat; la palabra suelta sigue siendo charla", async () => {
  const client = clienteFalso();
  const chat = "suelta@g.us";
  const NADA = "*[❗]* No tenés una partida de ahorcado en este chat. Para empezar una: .ahorcado";
  await partida(client, [], { palabra: "sol", chat });
  for (const opciones of [{ chat, sender: "otra@lid" }, { chat: "otro-chat@g.us" }]) {
    const m = await decir(client, "sol", opciones);
    assert.deepEqual([globalThis.enviados.at(-1), m.reacciones], [{ chat: opciones.chat, msg: { text: NADA } }, []]);
  }
  const antes = globalThis.enviados.length;
  const suelta = jugada("sol", { chat });
  await Ahorcado.before(suelta, { client });
  await tanda();
  assert.deepEqual([suelta.reacciones, suelta.respuestaDeJuego, globalThis.enviados.length], [[], undefined, antes], "dicha sin el comando, nada");
  assert.ok(partidaDe(chat, "j@lid"), "y la partida sigue");
  await decir(client, "sol", { chat });
  assert.match(nuevos().at(-1).msg.text, /RESPUESTA CORRECTA/);
});

test(".ahorcador: es una jugada, no una ronda: no cuenta para el tope por persona, y anda con el ahorcado apagado en plena partida", async () => {
  const { juegoApagadoPara } = await import("../lib/juegos-apagados.js");
  assert.ok(Ahorcado.ronda && !Resolver.ronda);
  const apagado = { juegosApagados: '["ahorcado"]' };
  assert.equal(juegoApagadoPara(apagado, "ahorcado", [])?.clave, "ahorcado");
  assert.equal(juegoApagadoPara(apagado, "ahorcador", ["sol"]), null);
});

test(".ahorcador: pegado al .ahorcado, antes de que salga el tablero: sale, se edita con la palabra y termina", async () => {
  const client = clienteFalso();
  const chat = "pegado@g.us";
  const desde = globalThis.enviados.length;
  const randomReal = Math.random;
  Math.random = () => (PALABRAS.indexOf("sol") + 0.5) / PALABRAS.length;
  try {
    Ahorcado.run(jugada(".ahorcado", { chat }), { client, chat: {} });
  } finally {
    Math.random = randomReal;
  }
  await decir(client, "sol", { chat });
  await tanda();
  assert.deepEqual(nuevos(desde).map((e) => e.msg.text.split("\n")[0]), ["*[🪢] AHORCADO:*", "*[🎉] RESPUESTA CORRECTA!*"]);
  assert.deepEqual(ediciones(desde).map((e) => e.msg.text), [tablero("s o l", "Intentos restantes: *8*")]);
});
