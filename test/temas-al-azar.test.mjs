import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import { prepararBase, G, fijarSaldo, esperar } from "./helpers.mjs";
import { conexion } from "../lib/conexion.js";

// .playrdm: a .play with a song from lib/temas-al-azar.js. With a fake yt-dlp, as in descargas-youtube.test.mjs.

let F, D, T, COINS, colaDescargas;
const YO = "yo@lid";
const buscados = [];
let bajadaFalla = false;
const logReal = console.log;
const errorReal = console.error;

before(async () => {
  ({ F } = await prepararBase("temas-al-azar"));
  console.log = () => {};
  console.error = () => {};
  fs.mkdirSync("tmp", { recursive: true });
  F.initDataDB({ chat: G, sender: YO, senderJid: "", pushName: "Yo" });
  T = await import("../lib/temas-al-azar.js");
  D = await import("../plugins/dl-youtube.js");
  ({ COINS } = await import("../lib/urucoins.js"));
  ({ colaDescargas } = await import("../lib/cola-descargas.js"));
  D._dep.ejecutar = async (bin, args) => {
    if (args[0].startsWith("scsearch")) return { stdout: "", stderr: "" };
    if (args[0].startsWith("ytsearch3:")) {
      const title = args[0].slice("ytsearch3:".length);
      buscados.push(title);
      return { stdout: JSON.stringify({ title, webpage_url: "https://www.youtube.com/watch?v=aaaaaaaaaaa", id: "aaaaaaaaaaa" }), stderr: "" };
    }
    if (bajadaFalla) return { stdout: "", stderr: "ERROR: Sign in to confirm you're not a bot" };
    fs.writeFileSync(args[args.indexOf("-o") + 1].replace("%(ext)s", "m4a"), "audio");
    return { stdout: "", stderr: "" };
  };
});
after(() => {
  console.log = logReal;
  console.error = errorReal;
});

// What the chat gets, in order: each text's first line, the preview's caption, or what kind of file.
async function pedir(command, datos = {}) {
  const antes = globalThis.enviados.length;
  const m = { chat: G, sender: YO, isGroup: true, react: () => {} };
  await D.default.run(m, { client: conexion.client, args: [], text: "", isOwner: false, command, user: { lastmining: 0, commandAttempts: 0, ...datos }, groupMetadata: { participants: [] } });
  for (let i = 0; i < 200 && (colaDescargas.procesando || colaDescargas.tareas.length); i++) await esperar(5);
  return globalThis.enviados.slice(antes);
}
const textos = (enviados) => enviados.map((e) => e.msg?.text?.split("\n")[0] ?? (e.archivo ? "vista previa" : Object.keys(e.msg)[0]));

test("la lista: «artista - título», sin repetidos ni nada que .play tenga prohibido", () => {
  assert.ok(T.TEMAS.length > 200);
  for (const tema of T.TEMAS) assert.match(tema, /^\S.* - .*\S$/);
  assert.equal(new Set(T.TEMAS.map((t) => t.toLowerCase())).size, T.TEMAS.length);
  assert.deepEqual(T.TEMAS.filter((t) => /anuel/i.test(t)), []);
});

test("cada chat escucha la lista entera antes de que se repita un tema", () => {
  const vuelta = (chat) => T.TEMAS.map(() => T.temaAlAzar(chat));
  const primera = vuelta("uno@g.us");
  assert.deepEqual([...primera].sort(), [...T.TEMAS].sort());
  assert.equal(new Set(vuelta("otro@g.us")).size, T.TEMAS.length, "otro chat lleva su propia vuelta");
  assert.ok(T.TEMAS.includes(T.temaAlAzar("uno@g.us")), "terminada, empieza de nuevo");
});

test(".playrdm sin título baja el audio de un tema de la lista y lo paga; .play sin título lo sigue pidiendo", async () => {
  fijarSaldo(F, G, YO, 0);
  buscados.length = 0;
  const enviados = await pedir("playrdm");
  assert.equal(buscados.length, 1);
  assert.ok(T.TEMAS.includes(buscados[0]), buscados[0]);
  assert.deepEqual(textos(enviados), ["vista previa", "audio", `✅ Ahí tenés, bo. *${buscados[0]}*`]);
  assert.equal(F.getSaldoCoins(G, YO), COINS.MUSICA);
  assert.match(textos(await pedir("play"))[0], /Ingrese un artista/);
});

test("con .playcorto, el único mensaje dice qué tema tocó", async (t) => {
  F.updateChat(G, { playCorto: 1 });
  t.after(() => F.updateChat(G, { playCorto: 0 }));
  const enviados = await pedir("playrdm");
  assert.deepEqual(textos(enviados), [`🎲 Te tocó *${buscados.at(-1)}*.`, "audio"]);
});

test("la espera es la de .play, y se salta pagando con .playrdmya, que devuelve si no baja", async (t) => {
  buscados.length = 0;
  assert.match((await pedir("playrdm", { lastmining: Date.now() }))[0].msg.text, /con \.playrdmya$/);
  assert.equal(buscados.length, 0);

  bajadaFalla = true;
  t.after(() => (bajadaFalla = false));
  fijarSaldo(F, G, YO, 20);
  assert.match((await pedir("playrdmya", { lastmining: Date.now() })).at(-1).msg.text, /Te devolví los \d+ UruCoins/);
  assert.equal(F.getSaldoCoins(G, YO), 20);
});
