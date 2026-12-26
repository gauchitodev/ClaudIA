import { test, before, beforeEach, afterEach, after } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import { EventEmitter } from "events";
import webp from "node-webpmux";
import { generateWAMessage } from "@whiskeysockets/baileys";
import { prepararBase, clienteFalso, G } from "./helpers.mjs";

// .s, a sticker out of a photo or a video, with the video's sound when it has any; and .toimg, an image out of a sticker.
// No ffmpeg here (the CI has none): it's swapped for one that answers what the real one does, seen with its versions 8
// and 9. What .s sends does go through Baileys' own generator: it takes the sound as an option of its own ("sound"), and
// one it didn't know would leave every sticker mute without a word.

const ANA = "200000000000201@lid";
const BOT = "59800000201@s.whatsapp.net";
const VIDEO = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypmp42"), Buffer.alloc(4), Buffer.from("mp42isom")]);
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
// Two frames of 16×16, a red one and a blue one, and a fifth of a second of a tone in Ogg Opus.
const ANIMADO = Buffer.from("UklGRoQAAABXRUJQVlA4WAoAAAACAAAADwAADwAAQU5JTQYAAAD/////AABBTk1GKAAAAAAAAAAAAA8AAA8AAPQBAAJWUDhMDwAAAC8PwAMABxD1j/4HIqL/AQBBTk1GKAAAAAAAAAAAAA8AAA8AAPQBAABWUDhMDwAAAC8PwAMABxDR//4HIqL/AQA=", "base64");
const OGG = Buffer.from(
  "T2dnUwACAAAAAAAAAAAuZ5AcAAAAAOOvOAABE09wdXNIZWFkAQE4AYC7AAAAAABPZ2dTAAAAAAAAAAAAAC5nkBwBAAAAhbF2dQEuT3B1c1RhZ3MGAAAAZmZtcGVnAQAAABQAAABlbmNvZGVyPUxhdmMgbGlib3B1c09nZ1MABLgmAAAAAAAALmeQHAIAAABZ4mIgCxcXERAQEhIVFBERCILiNEVFWJq34IlDZEoIMOMjIBAJTs4Io0DoAzw0okKT6rqAzMA1nPQJTLS9GQideF2NEPXgrwIzPOR4zS9PCJ1fsHcyqlc+C+aGvf+8pAidX7B3MqpcT5PA04U3k8gInV+wdzKqXwfldwdmLQWDDKAInV+wdzKqXDNU+Sxqg3H4HpgInQBM8gnFfzE0JfSRy9AyT7l2yoAInJAr405aeByiBHtxi3LwbqlhpgickCvjTlp+HpDt63iF5kSACAYm6sI3rwSqW5knVqIYTxw=",
  "base64",
);

let S, plugin, client, crearReal, WS;
let pedidos; // ffmpeg's arguments, one list per run
let sonido; // what it answers when asked for the sound: { codigo, dice, ogg }
let fallaElSticker;
const salidos = []; // each message as Baileys made it
const dejados = []; // what .s and sendFile leave in the bot's tmp/ (main.js clears it by age, lib/limpieza-tmp.js)

function ffmpegFalso(programa, args = []) {
  const proceso = Object.assign(new EventEmitter(), { stderr: new EventEmitter(), kill() {} });
  let { codigo = 0, dice = "" } = {};
  const salida = String(args.at(-1));
  if (args.includes("-i")) {
    pedidos.push(args);
    if (args.includes("libopus")) {
      ({ codigo = 0, dice = "" } = sonido);
      if (sonido.ogg) fs.writeFileSync(salida, sonido.ogg);
    } else if (fallaElSticker) codigo = 1;
    else {
      fs.writeFileSync(salida, ANIMADO);
      dejados.push(salida);
    }
  }
  setImmediate(() => {
    proceso.stderr.emit("data", Buffer.from(dice));
    proceso.emit("close", codigo);
  });
  return proceso;
}

before(async () => {
  await prepararBase("sticker");
  fs.mkdirSync("tmp", { recursive: true });
  fs.mkdirSync(new URL("../tmp/", import.meta.url), { recursive: true }); // a fresh checkout doesn't bring it (.gitignore)
  const { RITMO } = await import("../lib/ritmo.js");
  Object.assign(RITMO, { MIN_ENTRE_MENSAJES_MS: 0, TIPEO_MIN_MS: 0, TIPEO_MAX_MS: 1, TIPEO_POR_LETRA_MS: 0 });
  S = await import("../lib/sticker.js");
  S._dep.spawn = ffmpegFalso;
  plugin = (await import("../plugins/sticker.js")).default;
  WS = await import("../lib/wa-socket.js");
  crearReal = WS._dep.crearSocket;
  const logger = { level: "silent", trace() {}, debug() {}, info() {}, warn() {}, error() {}, child: () => logger };
  WS._dep.crearSocket = () => ({
    ...clienteFalso(),
    user: { lid: "200000000000202@lid", jid: BOT, id: BOT, name: "Claudia" },
    ev: { emit() {}, on() {} },
    sendMessage: async (chat, contenido, opciones) => {
      if (contenido.sticker?.url) dejados.push(contenido.sticker.url);
      const mensaje = await generateWAMessage(chat, contenido, { ...opciones, userJid: BOT, logger, upload: async () => ({ mediaUrl: "https://mmg.whatsapp.net/v/x", directPath: "/v/x" }) });
      salidos.push(mensaje.message);
      return mensaje;
    },
  });
  client = WS.makeWASocket({});
});
beforeEach(() => {
  pedidos = [];
  sonido = {};
  fallaElSticker = false;
  salidos.length = 0;
});
afterEach(() => {
  for (const archivo of dejados.splice(0)) fs.rmSync(archivo, { force: true });
});
after(() => (WS._dep.crearSocket = crearReal));

// .s answering a message with that file; returns what the log said.
async function pedirS(archivo, mimetype, conCliente = client, chat = {}) {
  const m = { chat: G, sender: ANA, key: { remoteJid: G, id: "PIDE", fromMe: false, participant: ANA }, message: { conversation: ".s" }, quoted: { mimetype, download: async () => archivo } };
  const dicho = [];
  const errorReal = console.error;
  console.error = (...a) => dicho.push(a.join(" "));
  try {
    await plugin.run(m, { client: conCliente, isAdmin: true, isOwner: false, chat });
  } finally {
    console.error = errorReal;
  }
  return dicho.join("\n");
}
const pedidoDelSonido = () => pedidos.find((args) => args.includes("libopus"));

test(".s de un video con sonido: el sticker sale con el sonido, por el mismo comando", async () => {
  sonido = { ogg: OGG, dice: "[Parsed_volumedetect_2 @ 0x7f3638013d40] mean_volume: -25.3 dB\n[Parsed_volumedetect_2 @ 0x7f3638013d40] max_volume: -20.7 dB\n" };
  assert.equal(await pedirS(VIDEO, "video/mp4"), "");
  assert.equal(salidos.length, 1);
  assert.equal(salidos[0].stickerMessage ?? null, null, "va envuelto, como lo manda WhatsApp");
  const sticker = salidos[0].audioStickerMessage?.message?.stickerMessage;
  assert.equal(sticker?.audioMessage?.mimetype, "audio/ogg; codecs=opus");
  assert.equal(sticker.audioMessage.seconds, 1);
  assert.equal(sticker.isAnimated, true);
  assert.equal(sticker.contextInfo?.stanzaId, "PIDE", "respondiéndole a quien lo pidió");
  // The video and the sound, gone from tmp/ as soon as they're read.
  const args = pedidoDelSonido();
  assert.deepEqual([args[args.indexOf("-i") + 1], args.at(-1)].filter((archivo) => fs.existsSync(archivo)), []);
});

// The image's seconds and no more, however late the sound comes in: the input's -t counts from the sound's own start, so
// one that started at second 9 of a 12-second video came out 13 seconds long.
test("el sonido se saca de los mismos segundos que muestra el sticker, sin los datos del video", async () => {
  await pedirS(VIDEO, "video/mp4");
  const args = pedidoDelSonido();
  assert.equal(args[args.indexOf("-t") + 1], "7");
  assert.ok(args.indexOf("-t") < args.indexOf("-i"), "-t va antes de -i, para la entrada");
  assert.equal(args[args.indexOf("-af") + 1], "aresample=async=1:first_pts=0,atrim=end=7,volumedetect", "primero el silencio del principio, después el corte, y se mide lo que queda");
  assert.equal(args[args.indexOf("-map") + 1], "0:a:0");
  assert.equal(args[args.indexOf("-map_metadata") + 1], "-1", "dónde se filmó no viaja con el sticker");
});

test(".s de un video sin nada que escuchar: el sticker mudo de siempre, y nada en el log", async () => {
  const casos = {
    "sin pista de sonido": { codigo: 234, dice: "Stream map '' matches no streams.\nTo ignore this, add a trailing '?' to the map.\n" },
    "con la pista muda": { ogg: OGG, dice: "[Parsed_volumedetect_2 @ 0x7f] mean_volume: -91.0 dB\n[Parsed_volumedetect_2 @ 0x7f] max_volume: -91.0 dB\n" },
    "con la pista vacía": { ogg: OGG, dice: "[Parsed_volumedetect_2 @ 0x7f] n_samples: 0\n" },
  };
  for (const [caso, respuesta] of Object.entries(casos)) {
    salidos.length = 0;
    sonido = respuesta;
    assert.equal(await pedirS(VIDEO, "video/mp4"), "", caso);
    assert.equal(salidos.length, 1, caso);
    assert.ok(salidos[0].stickerMessage && !salidos[0].stickerMessage.audioMessage, caso);
    assert.equal(salidos[0].audioStickerMessage ?? null, null, caso);
  }
});

test(".s: si no se puede sacar el sonido, el sticker sale igual, mudo, y el log dice por qué", async () => {
  sonido = { codigo: 1, dice: "Unknown encoder 'libopus'\n" };
  const log = await pedirS(VIDEO, "video/mp4");
  assert.match(log, /no se pudo sacar el sonido del video \(video\/mp4\), el sticker sale mudo: ffmpeg salió con código 1\. ffmpeg dijo: Unknown encoder 'libopus'/);
  assert.equal(salidos.length, 1);
  assert.ok(salidos[0].stickerMessage && !salidos[0].stickerMessage.audioMessage);
});

// Where people's stickers with sound are deleted, the bot's don't sound either, whoever asks for them.
test(".s en un grupo con .antistickersonido: del video con sonido sale el sticker mudo, sin buscarle el sonido", async () => {
  sonido = { ogg: OGG, dice: "max_volume: -20.7 dB" };
  assert.equal(await pedirS(VIDEO, "video/mp4", client, { antiStickerSonido: 1 }), "");
  assert.equal(pedidoDelSonido(), undefined);
  assert.equal(salidos.length, 1);
  assert.ok(salidos[0].stickerMessage && !salidos[0].stickerMessage.audioMessage);
});

test(".s de una foto ni busca el sonido; y si el sticker no se pudo armar sale el video como vino, con el suyo", async () => {
  sonido = { ogg: OGG, dice: "max_volume: -20.7 dB" };
  assert.equal(await pedirS(PNG, "image/png"), "");
  assert.equal(pedidoDelSonido(), undefined);
  assert.ok(salidos[0].stickerMessage);

  fallaElSticker = true;
  const archivos = [];
  await pedirS(VIDEO, "video/mp4", { sendFile: async (...a) => archivos.push(a) });
  assert.equal(archivos.length, 1);
  assert.equal(archivos[0][1], VIDEO);
  assert.deepEqual(archivos[0][6], {});
  assert.equal(pedidoDelSonido(), undefined);
});

// ffmpeg reads no animated sticker before its version 9, and from then on it gives every frame, which don't fit in one
// .jpg: with both, .toimg answered that it couldn't convert it.
test(".toimg: de un sticker animado, su primer cuadro; uno quieto, como vino", async () => {
  const T = await import("../plugins/convert-sticker-to-img.js");
  const [quieto] = await (async (img) => (await img.load(ANIMADO), img.demux({ buffers: true, frame: 1 })))(new webp.Image());
  const recibidos = [];
  const convertirReal = T._dep.convertir;
  T._dep.convertir = async (entrada, salida) => {
    recibidos.push(fs.readFileSync(entrada));
    fs.writeFileSync(salida, "la imagen");
  };
  const mandados = [];
  const falso = { sendText: async (chat, texto) => mandados.push(texto), sendFile: async (chat, archivo, nombre) => mandados.push(`${nombre}: ${archivo}`) };
  try {
    for (const sticker of [ANIMADO, quieto]) await T.default.run({ chat: G, quoted: { mediaType: "stickerMessage", download: async () => sticker } }, { client: falso });
  } finally {
    T._dep.convertir = convertirReal;
  }
  assert.deepEqual(mandados, ["sticker.jpg: la imagen", "sticker.jpg: la imagen"]);
  await webp.Image.initLib();
  const cuadro = new webp.Image();
  await cuadro.load(recibidos[0]);
  assert.equal(cuadro.hasAnim, false);
  assert.deepEqual([...(await cuadro.getImageData()).subarray(0, 4)], [254, 0, 0, 255], "el rojo, que es el primero");
  assert.ok(recibidos[1].equals(quieto));
  assert.deepEqual(fs.readdirSync("tmp"), [], "no queda nada en tmp/");
});
