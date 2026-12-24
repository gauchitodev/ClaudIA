import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import { prepararBase, G, clienteFalso, ultimoEnviado, fijarSaldo, esperar } from "./helpers.mjs";
import { conexion } from "../lib/conexion.js";

// .play / .video (plugins/dl-youtube.js) with a fake yt-dlp. .playya and .videoya charge for skipping the wait and
// didn't give it back when nothing came out; and when the "here you go" after a song failed, the next candidate was
// downloaded, sent and paid for again.

let F, D, COINS, colaDescargas;
const YO = "yo@lid";
let resultados = []; // what the YouTube search finds: [{ title, id, thumbnail? }]
let bajadaFalla = false;
let bajadaLarga = false; // what's found lasts hours
const descargas = []; // the arguments of each download
const logReal = console.log;
const errorReal = console.error;

before(async () => {
  ({ F } = await prepararBase("descargas-youtube"));
  console.log = () => {};
  console.error = () => {};
  fs.mkdirSync("tmp", { recursive: true });
  F.initDataDB({ chat: G, sender: YO, senderJid: "", pushName: "Yo" });
  D = await import("../plugins/dl-youtube.js");
  ({ COINS } = await import("../lib/urucoins.js"));
  ({ colaDescargas } = await import("../lib/cola-descargas.js"));
  // Searches answer a JSON line per result (nothing on SoundCloud); a download creates the file it was asked for
  // with -o, or fails the way YouTube does.
  D._dep.ejecutar = async (bin, args) => {
    if (args[0].startsWith("scsearch")) return { stdout: "", stderr: "" };
    if (args[0].startsWith("ytsearch")) {
      const lineas = resultados.map((r) => JSON.stringify({ title: r.title, webpage_url: `https://www.youtube.com/watch?v=${r.id}`, thumbnail: r.thumbnail ?? null, id: r.id }));
      return { stdout: lineas.join("\n"), stderr: "" };
    }
    descargas.push(args);
    if (bajadaFalla) return { stdout: "", stderr: "ERROR: Sign in to confirm you're not a bot" };
    // Like yt-dlp with --match-filters: what doesn't pass it is left out, said on stdout, and nothing is downloaded.
    if (bajadaLarga) return { stdout: `[download] ${args.at(-1)} does not pass filter (duration < 900), skipping ..`, stderr: "" };
    fs.writeFileSync(args[args.indexOf("-o") + 1].replace("%(ext)s", "m4a"), "audio");
    return { stdout: "", stderr: "" };
  };
});
after(() => {
  console.log = logReal;
  console.error = errorReal;
});
beforeEach(() => {
  resultados = [];
  bajadaFalla = false;
  bajadaLarga = false;
});

// The download runs in the global queue, after the command answers.
async function terminarCola() {
  for (let i = 0; i < 200 && (colaDescargas.procesando || colaDescargas.tareas.length); i++) await esperar(5);
}
async function pedir(command, { enEspera = true, ...datos } = {}) {
  const m = { chat: G, sender: YO, isGroup: true, react: () => {} };
  const user = { lastmining: enEspera ? Date.now() : 0, commandAttempts: 0, ...datos };
  await D.default.run(m, { client: conexion.client, args: ["tema"], text: "tema", isOwner: false, command, user, groupMetadata: { participants: [] } });
  await terminarCola();
  return ultimoEnviado().msg.text;
}

test(".playya: si no encuentra nada, devuelve lo que cobró por saltar la espera", async () => {
  fijarSaldo(F, G, YO, 20);
  assert.equal(await pedir("playya"), `❌ No encontré resultados para eso en YouTube. Probá con otro título.\n🪙 Te devolví los ${COINS.SALTAR_COOLDOWN} UruCoins de saltar la espera.`);
  assert.equal(F.getSaldoCoins(G, YO), 20);
});

test(".videoya: si ninguna opción baja, devuelve lo cobrado y ofrece reintentar", async () => {
  resultados = [{ title: "Gol de Suárez", id: "ccccccccccc" }];
  bajadaFalla = true;
  fijarSaldo(F, G, YO, 20);
  assert.match(await pedir("videoya"), new RegExp(`ninguna se pudo descargar\\. Probá con otro título o de nuevo más tarde\\.\\n🪙 Te devolví los ${COINS.SALTAR_COOLDOWN} UruCoins de saltar la espera\\.\\n\\n🔁 Si querés, mandá \\.reintentar`));
  assert.equal(F.getSaldoCoins(G, YO), 20);
});

test("sin pagar no hay nada que devolver, y si el aviso de la falla no sale, devuelve una sola vez", async () => {
  fijarSaldo(F, G, YO, 20);
  assert.doesNotMatch(await pedir("play", { enEspera: false }), /Te devolví/);
  assert.equal(F.getSaldoCoins(G, YO), 20);

  // The failure notice can't be sent: the outer catch fails a second time.
  resultados = [{ title: "Gol de Suárez", id: "ccccccccccc" }];
  bajadaFalla = true;
  const client = { ...clienteFalso(), sendText: async () => { throw new Error("se cortó"); } };
  await D.descargarMultimedia({ client, chat: G, usuario: YO, texto: "gol", tipo: "video", pagoPorSaltar: COINS.SALTAR_COOLDOWN }).catch(() => {});
  assert.equal(F.getSaldoCoins(G, YO), 20 + COINS.SALTAR_COOLDOWN);
});

test("si el ✅ no sale, el tema ya se mandó: no baja otro ni paga dos veces", async () => {
  resultados = [
    { title: "Cielito lindo - Los Panchos", id: "aaaaaaaaaaa" },
    { title: "Cielito lindo - Los Panchos (en vivo)", id: "bbbbbbbbbbb" },
  ];
  fijarSaldo(F, G, YO, 0);
  const client = {
    ...clienteFalso(),
    sendText: async (chat, text) => {
      if (text.startsWith("✅")) throw new Error("se cortó");
      globalThis.enviados.push({ chat, msg: { text } });
      return { key: { id: "X" } };
    },
  };
  assert.equal(await D.descargarMultimedia({ client, chat: G, usuario: YO, texto: "cielito lindo", tipo: "audio" }), true);
  assert.equal(globalThis.enviados.filter((e) => e.msg?.audio).length, 1, "un solo audio");
  assert.equal(F.getSaldoCoins(G, YO), COINS.MUSICA, "una sola paga por la música");
});

// When a download has to wait, whoever asked hears how many go first, and nobody else in the group is named: whoever
// is tagged gets a notification for something they didn't ask for.
test(".play y .video en la cola dicen cuántas hay antes, sin nombrar ni arrobar a nadie del grupo", async () => {
  const { encolarDescarga } = await import("../lib/cola-descargas.js");
  let soltar;
  encolarDescarga(() => new Promise((resolve) => (soltar = resolve)));
  const bot = conexion.client.user;
  // The bot, whoever asks, and two more: one listed by LID with the number apart, one by LID alone.
  const participants = [
    { id: bot.jid, lid: bot.lid, admin: "admin" },
    { id: "59899000071@s.whatsapp.net", lid: YO, admin: null },
    { id: "300000000000072@lid", phoneNumber: "59899000072@s.whatsapp.net", admin: null },
    { id: "300000000000073@lid", admin: null },
  ];
  const m = { chat: G, sender: YO, senderJid: "59899000071@s.whatsapp.net", isGroup: true, react: () => {} };
  for (const [command, adelante] of [
    ["play", 1],
    ["video", 2],
  ]) {
    const antes = globalThis.enviados.length;
    await D.default.run(m, { client: conexion.client, args: ["tema"], text: "tema", isOwner: false, command, user: { lastmining: 0, commandAttempts: 0 }, groupMetadata: { participants } });
    assert.deepEqual(
      globalThis.enviados.slice(antes).map((e) => e.msg),
      [{ text: `⏳ Tu descarga está en espera. Hay ${adelante} antes que la tuya, ya te la mando bo.` }],
      command,
    );
  }
  soltar();
  await terminarCola();
});

// .playcorto on, a group's switch: one message at most, how many go first, and then the song. The preview and the "here
// you go" made it three messages and the song, for each one asked for.
test("con .playcorto, .play y .video mandan un solo aviso y el tema; sin él, y en los otros grupos, como siempre", async (t) => {
  const { encolarDescarga } = await import("../lib/cola-descargas.js");
  const CORTO = "corto@g.us";
  const QUIEN = "quien@lid";
  for (const chat of [CORTO, G]) F.initDataDB({ chat, sender: QUIEN, senderJid: "", pushName: "Quien" });
  F.updateChat(CORTO, { playCorto: 1 });
  t.after(() => F.updateChat(CORTO, { playCorto: 0 }));
  resultados = [{ title: "Aléjate de mí", id: "ddddddddddd" }];
  let reacciones;
  // What the chat gets for a request, in order: each text's first line, or what kind of file. conOtra: with another
  // download ahead of it.
  const loQueLlega = async (chat, command, { conOtra = false } = {}) => {
    let soltar = () => {};
    if (conOtra) encolarDescarga(() => new Promise((resolve) => (soltar = resolve)));
    reacciones = [];
    const antes = globalThis.enviados.length;
    const m = { chat, sender: QUIEN, isGroup: true, react: (emoji) => reacciones.push(emoji) };
    await D.default.run(m, { client: conexion.client, args: ["tema"], text: "tema", isOwner: false, command, user: { lastmining: 0, commandAttempts: 0 }, groupMetadata: { participants: [] } });
    soltar();
    await terminarCola();
    return globalThis.enviados.slice(antes).map((e) => (e.archivo ? "vista previa" : (e.msg.text?.split("\n")[0] ?? Object.keys(e.msg)[0])));
  };

  assert.deepEqual(await loQueLlega(CORTO, "play", { conOtra: true }), ["⏳ Hay 1 antes que la tuya.", "audio"]);
  assert.deepEqual(reacciones, ["🕐", "✅"], "en lugar del «Ahí tenés», una reacción");
  assert.equal(F.getSaldoCoins(CORTO, QUIEN), COINS.MUSICA, "la música se paga igual");
  assert.deepEqual(await loQueLlega(CORTO, "video", { conOtra: true }), ["⏳ Hay 1 antes que la tuya.", "video"]);
  assert.deepEqual(await loQueLlega(CORTO, "play"), ["audio"], "sin nadie antes, directo el tema");
  // The bot's own retry has no request to react to.
  const antes = globalThis.enviados.length;
  assert.equal(await D.descargarMultimedia({ client: conexion.client, chat: CORTO, usuario: QUIEN, texto: "tema", tipo: "audio", esReintento: true }), true);
  assert.deepEqual(globalThis.enviados.slice(antes).map((e) => Object.keys(e.msg ?? e)[0]), ["audio"]);
  // What fails is told all the same.
  bajadaFalla = true;
  assert.deepEqual(await loQueLlega(CORTO, "play"), ["❌ Probé varias opciones en YouTube y SoundCloud y ninguna se pudo descargar. Probá con otro título o de nuevo más tarde."]);
  assert.deepEqual(reacciones, ["🕐", "❌"]);
  bajadaFalla = false;

  const COMPLETA = ["⏳ Tu descarga está en espera. Hay 1 antes que la tuya, ya te la mando bo.", "vista previa", "audio", "✅ Ahí tenés, bo. *Aléjate de mí*"];
  assert.deepEqual(await loQueLlega(G, "play", { conOtra: true }), COMPLETA, "otro grupo");
  F.updateChat(CORTO, { playCorto: 0 });
  assert.deepEqual(await loQueLlega(CORTO, "play", { conOtra: true }), COMPLETA, "apagado");
  assert.deepEqual(reacciones, ["🕐"]);
});

// The searches used to print four lines per result, read by position: a title with a line break moved the fields up,
// and whatever landed in the thumbnail's place went to sendFile, which reads any local file that exists.
test("búsquedas: un resultado por línea JSON, y el link y la miniatura solo valen si son https", () => {
  const salida = [
    "WARNING: [soundcloud] algo",
    JSON.stringify({ title: "Tema\nfalso", webpage_url: "https://soundcloud.com/a/b", thumbnail: "config.toml", id: "1" }),
    JSON.stringify({ title: "Otro", webpage_url: "config.toml", thumbnail: "https://i1.sndcdn.com/x.jpg", id: "2" }),
    JSON.stringify({ title: "Bien", webpage_url: "https://soundcloud.com/c/d", thumbnail: "https://i1.sndcdn.com/y.jpg", id: "3" }),
    "{roto",
  ].join("\n");
  assert.deepEqual(D.parsearResultados(salida, "soundcloud"), [
    { title: "Tema falso", url: "https://soundcloud.com/a/b", thumbnail: "", fuente: "soundcloud" },
    { title: "Bien", url: "https://soundcloud.com/c/d", thumbnail: "https://i1.sndcdn.com/y.jpg", fuente: "soundcloud" },
  ]);
  const deYoutube = JSON.stringify({ title: "T", webpage_url: "https://www.youtube.com/watch?v=aaaaaaaaaaa", thumbnail: "config.toml", id: "aaaaaaaaaaa" });
  assert.equal(D.parsearResultados(deYoutube, "youtube")[0].thumbnail, "https://i.ytimg.com/vi/aaaaaaaaaaa/hqdefault.jpg", "YouTube: la .jpg sacada del id");
});

test("el aviso de envío no le pasa a sendFile nada que no sea un link", async () => {
  fs.writeFileSync("config.toml", 'geminiApiKey = "secreta"'); // in the test's temp folder, not the repo's
  resultados = [{ title: "Tema raro", id: "corto", thumbnail: "config.toml" }]; // not an 11-character id: the field is used
  const antes = globalThis.enviados.length;
  await D.descargarMultimedia({ client: conexion.client, chat: G, usuario: YO, texto: "tema raro", tipo: "audio" });
  const nuevos = globalThis.enviados.slice(antes);
  assert.ok(!nuevos.some((e) => "archivo" in e), "sendFile no se usó");
  assert.match(nuevos[0].msg.text, /^Tema raro\n/, "el aviso salió como texto");
});

// Asking again while waiting is a warning, and the one after the fourth leaves the person without music for an hour:
// the music alone. It used to ban them from the whole bot, in every group, until an owner lifted it.
test("pedir música en la espera: avisa hasta 4/4 y después deja una hora sin música, no baneado del bot", async () => {
  F.updateUser(YO, { banned: false, sinMusicaHasta: 0, commandAttempts: 0 });
  assert.match(await pedir("play", { commandAttempts: 0 }), /Advertencias: 1\/4\n\n🪙 O saltá la espera/);
  assert.equal(F.getUser(YO).commandAttempts, 1);
  assert.match(await pedir("play", { commandAttempts: 3 }), /Advertencias: 4\/4\n\nUna más y te quedás una hora sin música\./);

  const antes = Date.now();
  assert.match(await pedir("play", { commandAttempts: 4 }), /^🔇 Pediste música demasiadas veces seguidas: te quedás una hora sin música, hasta las \d\d:\d\d\. Lo demás lo podés seguir usando\.$/);
  const fila = F.getUser(YO);
  assert.equal(fila.banned, 0, "no queda baneado del bot");
  assert.equal(fila.commandAttempts, 0);
  assert.ok(fila.sinMusicaHasta >= antes + D.SIN_MUSICA_MS && fila.sinMusicaHasta <= Date.now() + D.SIN_MUSICA_MS, "una hora");
});

test("sin música: ni .play ni pagando con .playya, y sin cobrar ni contar; pasada la hora, anda", async () => {
  fijarSaldo(F, G, YO, 20);
  const hasta = Date.now() + 10 * 60 * 1000;
  for (const command of ["play", "video", "playya", "videoya"]) {
    assert.match(await pedir(command, { enEspera: false, sinMusicaHasta: hasta, commandAttempts: 2 }), /^🔇 Estás sin música hasta las \d\d:\d\d, por pedirla tantas veces seguidas\./, command);
  }
  assert.equal(F.getSaldoCoins(G, YO), 20, "no cobró");

  // The hour gone, it asks as always.
  assert.doesNotMatch(await pedir("play", { enEspera: false, sinMusicaHasta: Date.now() - 1 }), /🔇/);
});

test("la conexión se cae con temas en la cola: salen todos por la conexión nueva, y el que se estaba mandando se reintenta", async () => {
  resultados = [{ title: "Aléjate de mí", id: "ddddddddddd" }];
  const vieja = conexion.client;
  const cerrada = () => Promise.reject(Object.assign(new Error("Connection Closed"), { output: { statusCode: 428 } }));
  // The socket the requests came with: it answered the requests, and by the time the songs go out it's closed, like
  // after the reconnect every 50 minutes.
  const socketViejo = { ...clienteFalso(), sendMessage: cerrada, sendFile: cerrada };
  const nueva = clienteFalso();
  conexion.client = nueva;
  try {
    const m = { chat: G, sender: YO, isGroup: true, react: () => {} };
    for (let i = 0; i < 3; i++) {
      await D.default.run(m, { client: socketViejo, args: ["tema"], text: "tema", isOwner: true, command: "play", user: { lastmining: 0, commandAttempts: 0 }, groupMetadata: { participants: [] } });
    }
    await terminarCola();
    const audios = globalThis.enviados.filter((e) => e.msg?.audio);
    assert.equal(audios.length, 3);

    // Closed right while sending: waits for the connection to be back and sends it again, once.
    let fallas = 1;
    const otra = clienteFalso();
    const enviarReal = otra.sendMessage;
    otra.sendMessage = async (...a) => (fallas-- > 0 ? cerrada() : enviarReal(...a));
    conexion.client = otra;
    await D.default.run(m, { client: otra, args: ["tema"], text: "tema", isOwner: true, command: "play", user: { lastmining: 0, commandAttempts: 0 }, groupMetadata: { participants: [] } });
    await terminarCola();
    assert.equal(globalThis.enviados.filter((e) => e.msg?.audio).length, 1);
  } finally {
    conexion.client = vieja;
  }
});

// ".play lluvia 10 horas" downloaded hundreds of MB, converted them on the tablet's disk and read them whole into
// memory: yt-dlp is asked to leave out what lasts more than 15 minutes or weighs more than 50 MB, and when all it finds
// is like that, it's said.
test(".play y .video no bajan lo que dura más de 15 minutos o pesa más de 50 MB, y lo dicen", async () => {
  resultados = [{ title: "Lluvia 10 horas", id: "lllllllllll" }];
  descargas.length = 0;
  bajadaLarga = true;
  assert.match(await pedir("play", { enEspera: false }), /❌ Lo que encontré dura más de 15 minutos o pesa más de 50 MB, y no lo bajo\. Probá con otro título\./);
  const args = descargas.at(-1);
  assert.equal(args[args.indexOf("--match-filters") + 1], "duration < 900");
  assert.equal(args[args.indexOf("--max-filesize") + 1], "50M");

  // A song of a few minutes goes as always.
  bajadaLarga = false;
  assert.match(await pedir("play", { enEspera: false }), /✅ Ahí tenés, bo\. \*Lluvia 10 horas\*/);
});
