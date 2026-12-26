// The stickers each group sends, and Claudia sending them back: .stickerazar (at random, or one that fits a word),
// when someone answers one of her messages with a sticker (plugins/_stickers-grupo.js), and on her own in a glance
// (lib/vistazos.js). Every sticker people send in a group is kept for that group: the file once in
// database/stickers/<sha>.webp, the row in stickers_grupo (database-schema.js). A group keeps at most
// STICKERS.MAX_POR_GRUPO; past that, the ones sent the fewest times and longest ago go. An admin takes one out with
// .sacarsticker, and it isn't kept again.
//
// One that comes with sound keeps it, in database/stickers/<sha of the sound>.sonido, and goes out with it. The sound
// is the group's own, by its row: the same image may have come mute to another group, or saying something else. In a
// group that wants no stickers with sound (.antistickersonido), hers go out mute.
//
// To pick with some sense, the AI looks at each sticker once, hearing its sound if it has one, and writes down what it
// shows and what it's for (stickers_descripcion) and what's heard (stickers_sonido), a few a day, in the background.
// Answering a sticker and glancing, she chooses from those descriptions; .respuestastickers off stops both in a group.
// .infosticker shows an admin what's written of one, looking at it on the spot if it hasn't been.
import fs from "fs";
import path from "path";
import { createHash } from "crypto";
import { db, getChat } from "../database-functions.js";
import { audioParaIA } from "./audios.js";
import { toPTT } from "./ffmpeg.js";
import { preguntarGemini } from "./gemini.js";
import { normalizar } from "./iniciativa.js";
import { configuracion } from "./configuracion.js";
import { sinRecordar } from "./envios.js";
import { recordarMensaje } from "./contexto-chat.js";
import { marcaDeEnvio } from "./adjuntos.js";

const MIN = 60 * 1000;

// Mutable, like INICIATIVA, so the tests can move them.
export const STICKERS = {
  MAX_POR_GRUPO: 200,
  MAX_BYTES: 1024 * 1024, // WhatsApp's own cap for an animated sticker is 1 MB; anything bigger isn't a sticker
  SONIDO_BYTES: 1000 * 1000, // and for its sound, the one Baileys sends it by (its Utils/sticker-sound.js)
  MIN_PARA_MANDAR: 3, // with fewer than this she doesn't pick one on her own: it would always be the same
  NO_REPETIR: 10, // the latest ones she sent in the group are left out of the draw, while there are others
  RESPUESTA_PROBABILIDAD: 0.6, // answered with a sticker, she answers with one this often
  RESPUESTA_PAUSA_MS: 2 * 60 * 1000, // and not again in the same group for this long
  DESCRIPCIONES_DIA: 40, // stickers the AI looks at a day, all groups together: Gemini's quota is shared with the chat
  REINTENTO_MS: 6 * 60 * MIN, // a sticker it couldn't look at is tried again after this
  MAX_INTENTOS: 3, // and after this many, left without a description (it still goes out at random)
  MAX_INTENTOS_SONIDO: 2, // a sound, one less: refused, each try costs a request for every model
  MENU_MAX: 25, // described stickers offered to the AI to choose from
  MAX_LARGO_DESCRIPCION: 160,
};

// Randomness, the folder, the AI, ffmpeg (an M4A sound, for the AI) and the pause between descriptions, swappable by
// the tests.
export const _dep = { random: Math.random, carpeta: () => path.join("database", "stickers"), preguntar: (...a) => preguntarGemini(...a), convertir: (...a) => toPTT(...a), esperar: (ms) => new Promise((r) => setTimeout(r, ms)) };

export const shaDe = (buffer) => createHash("sha256").update(buffer).digest("hex");
export const archivoDe = (sha) => path.join(_dep.carpeta(), `${sha}.webp`);
export const archivoDelSonido = (sha) => path.join(_dep.carpeta(), `${sha}.sonido`);

// A webp starts with "RIFF", four bytes of size, "WEBP". Anything else (a download that came back as an error page, an
// empty buffer) isn't kept.
export function esWebp(buffer) {
  return Buffer.isBuffer(buffer) && buffer.length > 12 && buffer.length <= STICKERS.MAX_BYTES && buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP";
}

// A sticker's sound, as WhatsApp plays it and Baileys takes it: Opus in Ogg, or M4A. With anything else Baileys wouldn't
// send the sticker.
export function esSonido(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length <= 12 || buffer.length > STICKERS.SONIDO_BYTES) return false;
  return (buffer.toString("latin1", 0, 4) === "OggS" && buffer.subarray(0, 512).includes("OpusHead")) || buffer.toString("latin1", 4, 8) === "ftyp";
}

function leer(archivo) {
  try {
    return fs.readFileSync(archivo);
  } catch {
    return null;
  }
}

// A sound the bot has, by its name, or null.
export const leerSonido = (sha) => (sha ? leer(archivoDelSonido(sha)) : null);

// Whether the group has .antistickersonido on, which deletes people's stickers with sound (plugins/_chatbot-events.js).
// Hers go out mute there, whatever they're kept with, and she picks them by what they show alone; with it off again,
// they have their sound back.
const sinSonidoEn = (chat) => getChat(chat)?.antiStickerSonido === 1;

function escribir(archivo, buffer) {
  if (fs.existsSync(archivo)) return;
  fs.mkdirSync(_dep.carpeta(), { recursive: true });
  fs.writeFileSync(archivo, buffer);
}

// Keeps a sticker someone sent in a group, with its sound if it came with one. Returns "nuevo", "repetido" (it was
// there: one more time it came), "con sonido" (it was there mute, and now it has its sound), "sacado" (an admin took it
// out) or "invalido".
export function guardarSticker(chat, autor, buffer, ahora = Date.now(), sonido = null) {
  if (!chat || !esWebp(buffer)) return "invalido";
  const sha = shaDe(buffer);
  const fila = db.prepare(`SELECT sacado, sonido FROM stickers_grupo WHERE chat = ? AND sha = ?`).get(chat, sha);
  if (fila?.sacado) return "sacado";
  escribir(archivoDe(sha), buffer);
  // The first sound it comes with is the one it keeps, unless its file is gone.
  const loTiene = Boolean(fila?.sonido) && fs.existsSync(archivoDelSonido(fila.sonido));
  const nuevo = !loTiene && esSonido(sonido) ? shaDe(sonido) : null;
  if (nuevo) escribir(archivoDelSonido(nuevo), sonido);
  if (fila) {
    db.prepare(`UPDATE stickers_grupo SET veces = veces + 1, ultimo = ?, sonido = COALESCE(?, sonido) WHERE chat = ? AND sha = ?`).run(ahora, nuevo, chat, sha);
    return nuevo ? "con sonido" : "repetido";
  }
  db.prepare(`INSERT INTO stickers_grupo (chat, sha, autor, veces, primero, ultimo, sonido) VALUES (?, ?, ?, 1, ?, ?, ?)`).run(chat, sha, autor || null, ahora, ahora, nuevo);
  podar(chat);
  return "nuevo";
}

// Over the cap, the ones sent the fewest times go first, and among those the ones not seen for longest.
function podar(chat) {
  const sobran = cuantosStickers(chat) - STICKERS.MAX_POR_GRUPO;
  if (sobran <= 0) return;
  const fuera = db.prepare(`SELECT sha, sonido FROM stickers_grupo WHERE chat = ? AND sacado = 0 ORDER BY veces ASC, ultimo ASC LIMIT ?`).all(chat, sobran);
  for (const { sha, sonido } of fuera) {
    db.prepare(`DELETE FROM stickers_grupo WHERE chat = ? AND sha = ?`).run(chat, sha);
    borrarSiNadieLosTiene([sha, sonido]);
  }
}

// What a file here is called: 64 hexadecimal digits. A row may say something else (a backup's, written by hand).
export const esNombre = (nombre) => /^[0-9a-f]{64}$/.test(String(nombre));

// A sticker's file goes once no group keeps it (a taken-out row keeps only its sha, to recognize it), and so does a
// sound's: each name given may be either's.
export function borrarSiNadieLosTiene(nombres) {
  for (const nombre of nombres.filter(esNombre)) {
    for (const [columna, archivo] of [["sha", archivoDe(nombre)], ["sonido", archivoDelSonido(nombre)]]) {
      if (db.prepare(`SELECT 1 FROM stickers_grupo WHERE ${columna} = ? AND sacado = 0`).get(nombre)) continue;
      try {
        fs.unlinkSync(archivo);
      } catch {}
    }
  }
}

export function cuantosStickers(chat) {
  return db.prepare(`SELECT COUNT(*) AS n FROM stickers_grupo WHERE chat = ? AND sacado = 0`).get(chat).n;
}

// .sacarsticker: out of the group's stickers for good. Returns whether she had it.
export function sacarSticker(chat, buffer, ahora = Date.now()) {
  if (!chat || !Buffer.isBuffer(buffer) || !buffer.length) return false;
  const sha = shaDe(buffer);
  const tenia = db.prepare(`SELECT sonido FROM stickers_grupo WHERE chat = ? AND sha = ? AND sacado = 0`).get(chat, sha);
  db.prepare(`INSERT INTO stickers_grupo (chat, sha, veces, primero, ultimo, sacado) VALUES (?, ?, 0, ?, ?, 1) ON CONFLICT(chat, sha) DO UPDATE SET sacado = 1, sonido = NULL`).run(chat, sha, ahora, ahora);
  borrarSiNadieLosTiene([sha, tenia?.sonido]);
  return Boolean(tenia);
}

// One of the group's stickers at random, the ones sent more often a little likelier, leaving out the latest she sent.
// excluir: shas that never come out (the sticker she's answering: with few kept, she sent back the very one she got).
// { sha, buffer }, or null when the group has none.
export function stickerAlAzar(chat, { excluir = [] } = {}) {
  const fuera = new Set(excluir);
  for (let intento = 0; intento < 3; intento++) {
    const filas = db.prepare(`SELECT sha, veces, usado, sonido FROM stickers_grupo WHERE chat = ? AND sacado = 0`).all(chat).filter((f) => !fuera.has(f.sha));
    if (!filas.length) return null;
    const recientes = new Set(
      filas
        .filter((f) => f.usado)
        .sort((a, b) => b.usado - a.usado)
        .slice(0, STICKERS.NO_REPETIR)
        .map((f) => f.sha),
    );
    const candidatas = filas.length > recientes.size ? filas.filter((f) => !recientes.has(f.sha)) : filas;
    const peso = (f) => 1 + Math.min(f.veces, 5);
    let tiro = _dep.random() * candidatas.reduce((s, f) => s + peso(f), 0);
    const elegida = candidatas.find((f) => (tiro -= peso(f)) < 0) || candidatas.at(-1);
    try {
      return { sha: elegida.sha, buffer: fs.readFileSync(archivoDe(elegida.sha)) };
    } catch {
      // The file is gone (the folder was cleaned by hand): the row goes too, and another one is drawn.
      db.prepare(`DELETE FROM stickers_grupo WHERE chat = ? AND sha = ?`).run(chat, elegida.sha);
      borrarSiNadieLosTiene([elegida.sonido]);
    }
  }
  return null;
}

// A sticker out, with the sound the group got it with, unless the group wants none (sinSonidoEn), and when. suyo: it's
// hers to send, answering one or in a glance, not a command's (.stickerazar): then it stays in her short-term memory as
// something she did, by her own hand here. Any other, lib/envios.js leaves there as the bot's machinery, like
// everything a command sends. Either way by its files, so she reads what the AI saw and heard in it (lib/hilo.js).
async function enviar(client, chat, { sha, buffer }, quoted, { ahora, suyo }) {
  const sonido = sinSonidoEn(chat) ? null : db.prepare(`SELECT sonido FROM stickers_grupo WHERE chat = ? AND sha = ?`).pluck().get(chat, sha);
  const sound = leerSonido(sonido);
  let contenido = sound ? { sticker: buffer, sound } : { sticker: buffer };
  const mandar = async () => {
    const opciones = quoted ? { quoted } : {};
    try {
      return await client.sendMessage(chat, contenido, opciones);
    } catch (e) {
      // A sound WhatsApp took and Baileys doesn't (it can't tell how long it is, or it's over 30 s). It says so before
      // anything goes out: mute, then, as they all used to go.
      if (!contenido.sound || e?.output?.statusCode !== 400) throw e;
      contenido = { sticker: buffer };
      return client.sendMessage(chat, contenido, opciones);
    }
  };
  const enviado = await (suyo ? sinRecordar(mandar) : mandar());
  if (!enviado) return null;
  if (suyo) recordarMensaje(chat, "Claudia", marcaDeEnvio(contenido), true, { id: enviado.key?.id || null, comando: false, sha, sonido: contenido.sound ? sonido : null, fecha: ahora, citaId: quoted?.key?.id || null });
  db.prepare(`UPDATE stickers_grupo SET usado = ? WHERE chat = ? AND sha = ?`).run(ahora, chat, sha);
  return enviado;
}

// Sends one at random, quoting a message if given. Returns what sendMessage returned, or null if there was nothing to
// send or it didn't go out.
export async function mandarStickerAlAzar(client, chat, quoted = null, { excluir = [], ahora = Date.now(), suyo = false } = {}) {
  const elegido = stickerAlAzar(chat, { excluir });
  return elegido ? enviar(client, chat, elegido, quoted, { ahora, suyo }) : null;
}

// ---------- what each sticker is ----------

// What the AI saw in a sticker with what it heard in its sound, as one text.
const loQueEs = (muestra, suena) => (suena ? `${muestra.replace(/[.…\s]+$/, "")}. Se escucha: ${suena}` : muestra);

// Each of the two, by its file's name, or null when the AI hasn't said it yet.
const anotado = (tabla, nombre) => db.prepare(`SELECT descripcion FROM ${tabla} WHERE sha = ?`).pluck().get(nombre) || null;

// That text for a sticker, by its file and its sound's, if it came with one: null when it hasn't been looked at.
export function descripcionDe(sha, sonido = null) {
  const muestra = anotado("stickers_descripcion", sha);
  return muestra && loQueEs(muestra, sonido && anotado("stickers_sonido", sonido));
}

const inicioDelDia = (ahora) => new Date(ahora).setHours(0, 0, 0, 0);

// The ones still to look at, the ones sent most often first: what the groups use the most is what's worth knowing.
// [{ sha, sonido }], sonido being its sound when it's still to be heard: one looked at mute, before it came with its
// sound or before the bot kept them, is looked at again with it.
function pendientes(ahora) {
  const falta = (tabla, intentos) => `${tabla}.descripcion IS NULL AND COALESCE(${tabla}.intentos, 0) < ${intentos} AND COALESCE(${tabla}.ultimo_intento, 0) <= @hasta`;
  const sinOir = `g.sonido IS NOT NULL AND ${falta("s", "@intentosSonido")}`;
  return db
    .prepare(
      `SELECT g.sha, MAX(CASE WHEN ${sinOir} THEN g.sonido END) AS sonido, SUM(g.veces) AS veces
       FROM stickers_grupo g LEFT JOIN stickers_descripcion d ON d.sha = g.sha LEFT JOIN stickers_sonido s ON s.sha = g.sonido
       WHERE g.sacado = 0 AND ((${falta("d", "@intentos")}) OR (${sinOir}))
       GROUP BY g.sha ORDER BY veces DESC`,
    )
    .all({ intentos: STICKERS.MAX_INTENTOS, intentosSonido: STICKERS.MAX_INTENTOS_SONIDO, hasta: ahora - STICKERS.REINTENTO_MS });
}

const PARA_QUE = "para qué se usa en una charla (risa, burla, sorpresa, aprobación, tristeza, enojo, ternura, saludo, no entendí, etc.)";
const TEXTO = { type: "string" };
const ESQUEMA_DESCRIPCION = { type: "object", properties: { descripcion: TEXTO }, required: ["descripcion"] };
const PROMPT_DESCRIPCION = `Es un sticker de WhatsApp. En una sola línea de hasta 20 palabras, en español: qué muestra, el texto que tenga escrito (si tiene) y ${PARA_QUE}. Sin introducción.`;
const ESQUEMA_CON_SONIDO = { type: "object", properties: { descripcion: TEXTO, sonido: TEXTO }, required: ["descripcion", "sonido"] };
// The image apart from the sound: what it shows is read by every group that has it, and the sound is only of the ones
// it came to.
const PROMPT_CON_SONIDO = [
  "Es un sticker de WhatsApp con sonido: van la imagen y el audio que se escucha cuando alguien lo toca. En español y sin introducción:",
  `- "descripcion": de la imagen sola, en una línea de hasta 20 palabras: qué muestra, el texto que tenga escrito (si tiene) y ${PARA_QUE}. Lo que se escucha no va acá.`,
  '- "sonido": en hasta 15 palabras, qué se escucha. Si hablan, lo que dicen; si es una canción, cuál es o cómo suena, sin copiar la letra; si no, qué ruido o qué música es. Si no se entiende, decí eso.',
].join("\n");

// One line, without the quotes the AI sometimes puts around all of it: the ones inside are the sticker's own words.
export function limpiarDescripcion(texto) {
  const t = String(texto || "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^["“”']([^"“”']*)["“”']$/, "$1")
    .trim();
  return t.length > STICKERS.MAX_LARGO_DESCRIPCION ? `${t.slice(0, STICKERS.MAX_LARGO_DESCRIPCION - 1).trim()}…` : t;
}

// A sticker's sound as the AI hears it, or null when there's none it can. M4A goes through ffmpeg first (lib/audios.js).
async function sonidoParaIA(buffer) {
  if (!esSonido(buffer)) return null;
  const mimetype = buffer.toString("latin1", 0, 4) === "OggS" ? "audio/ogg" : "audio/mp4";
  const r = await audioParaIA({ mimetype, download: async () => buffer }, { convertir: _dep.convertir });
  return r.ok ? r.adjunto : null;
}

// Why the AI didn't say, in words, for whoever asked (.infosticker).
function porQueFallo(r) {
  if (r?.ok) return "la IA no dijo nada";
  if (r?.porHoy) return "se me acabó la cuota de la IA por hoy";
  if (r?.sinCuota) return "la IA se quedó sin cupo, probá en un rato";
  return `la IA falló${r?.motivo ? `: ${r.motivo}` : ""}`;
}

// What the AI says of a sticker: { descripcion, sonido, sinCuota, falla }, each text "" when it didn't say, and falla,
// why it wouldn't have.
async function mirar(imagen, audio = null) {
  const r = await _dep.preguntar(audio ? PROMPT_CON_SONIDO : PROMPT_DESCRIPCION, { schema: audio ? ESQUEMA_CON_SONIDO : ESQUEMA_DESCRIPCION, adjuntos: audio ? [imagen, audio] : [imagen] });
  let dicho = null;
  try {
    dicho = r?.ok ? JSON.parse(r.texto) : null;
  } catch {}
  return { descripcion: limpiarDescripcion(dicho?.descripcion), sonido: limpiarDescripcion(dicho?.sonido), sinCuota: Boolean(r?.sinCuota), falla: porQueFallo(r) };
}

// The AI looks at one sticker and, given a sound it hasn't heard yet (by its name), hears it in the same request.
// aPedido: someone asked for it (.infosticker), and failing then uses up none of its tries.
// Returns { fallo, ver, oir }: whether the AI failed, and why it isn't known what the sticker shows or what's heard in
// it, null for what is.
async function mirarSticker(sha, imagen, { sonido, aPedido }) {
  const faltaVer = !anotado("stickers_descripcion", sha);
  const r = { fallo: false, ver: null, oir: null };
  if (!faltaVer && !sonido) return r;
  const intento = { uno: aPedido ? 0 : 1, ahora: Date.now() };
  const intentar = (tabla, nombre) => db.prepare(`INSERT INTO ${tabla} (sha, intentos, ultimo_intento) VALUES (@nombre, @uno, @ahora) ON CONFLICT(sha) DO UPDATE SET intentos = intentos + @uno, ultimo_intento = @ahora`).run({ nombre, ...intento });
  const anotar = (tabla, nombre, descripcion) => db.prepare(`UPDATE ${tabla} SET descripcion = ? WHERE sha = ?`).run(descripcion, nombre);
  intentar("stickers_descripcion", sha);
  if (sonido) intentar("stickers_sonido", sonido);
  const foto = { mimeType: "image/webp", datos: imagen.toString("base64") };
  const audio = sonido ? await sonidoParaIA(leerSonido(sonido)) : null;
  const juntos = audio ? await mirar(foto, audio) : null;
  if (juntos?.sonido) anotar("stickers_sonido", sonido, juntos.sonido);
  else if (sonido) r.oir = juntos ? juntos.falla : "no pude preparar el sonido para la IA";
  if (!faltaVer) return { ...r, fallo: Boolean(juntos && !juntos.sonido) };
  // The sound may be what the AI won't take (many are a piece of a song, and Gemini stops an answer that recites one):
  // then the image alone, as a mute one's.
  const visto = juntos?.descripcion || juntos?.sinCuota ? juntos : await mirar(foto);
  if (visto.descripcion) anotar("stickers_descripcion", sha, visto.descripcion);
  else r.ver = visto.falla;
  return { ...r, fallo: !visto.descripcion };
}

// The looks going on, by the image and the sound to hear: .infosticker on a sticker that just came in waits for the one
// the hook set off (plugins/_stickers-grupo.js), instead of asking the AI twice.
const mirando = new Map();
function describirSticker(sha, imagen, { sonido = null, aPedido = false } = {}) {
  const porOir = sonido && !anotado("stickers_sonido", sonido) ? sonido : null;
  const clave = `${sha} ${porOir}`;
  if (!mirando.has(clave)) mirando.set(clave, mirarSticker(sha, imagen, { sonido: porOir, aPedido }).finally(() => mirando.delete(clave)));
  return mirando.get(clave);
}

// Looks at the ones still pending, one after the other and never two runs at once, within the day's cap. Fired when a
// new sticker arrives; it returns at once and works in the background. Stops at the first failure: with no quota, the
// rest would fail too.
//
// The mark of a run going on is cleared once the run is over, in a .finally of its own, which always comes after the
// mark is set. Cleared inside the run, a run with nothing to do (none pending, or the day's cap reached by the sticker
// that fired it) never awaited anything and ended before the mark was set: the mark then stayed on, and no sticker was
// described again until a restart.
let describiendo = null;
export function describirPendientes(ahora = Date.now()) {
  if (describiendo || !configuracion.geminiApiKey) return describiendo;
  describiendo = (async () => {
    try {
      let quedan = STICKERS.DESCRIPCIONES_DIA - db.prepare(`SELECT COUNT(*) AS n FROM stickers_descripcion WHERE ultimo_intento >= ?`).get(inicioDelDia(ahora)).n;
      for (const { sha, sonido } of pendientes(ahora)) {
        if (quedan <= 0) break;
        // One whose file is gone (.backup copies the database without them) waits for the day it's sent again. It was
        // taken as a failure of the AI, and every run stopped at it: no other sticker was looked at.
        const imagen = leer(archivoDe(sha));
        if (!imagen) continue;
        quedan--;
        if ((await describirSticker(sha, imagen, { sonido })).fallo) break;
        await _dep.esperar(5000);
      }
    } catch (e) {
      console.error("[stickers] no se pudo describir:", e?.message || e);
    }
  })().finally(() => {
    describiendo = null;
  });
  return describiendo;
}

// What's written of a sticker someone quoted, for .infosticker, looking at it on the spot if it hasn't been: neither
// the day's cap nor its tries hold back what someone asks for. sha: its name, off the quote, or null; bajar: brings it
// down, for one whose file isn't here; alMirar: called before asking the AI, which takes a while.
// Returns { estado, veces, muestra, conSonido, suena, ver, oir, recien }: estado is "guardado", "sacado" (an admin took
// it out) or "ajeno" (this group doesn't keep it); ver and oir, as mirarSticker's; recien, whether something was
// written just now. null when it can't be told which sticker it is.
export async function examinarSticker(chat, { sha = null, bajar, alMirar = () => {} }) {
  let imagen = sha ? null : await bajar();
  if (!sha && !imagen?.length) return null;
  sha ??= shaDe(imagen);
  const fila = db.prepare(`SELECT veces, sacado, sonido FROM stickers_grupo WHERE chat = ? AND sha = ?`).get(chat, sha);
  const sonido = fila?.sonido || null;
  const loAnotado = () => ({ muestra: anotado("stickers_descripcion", sha), suena: sonido && anotado("stickers_sonido", sonido) });
  const antes = loAnotado();
  let falta = { ver: null, oir: null };
  if (!antes.muestra || (sonido && !antes.suena)) {
    alMirar();
    imagen ??= leer(archivoDe(sha)) || (await bajar());
    // A quote is written by whoever sends it: what comes down has to be the sticker it names, since what the AI says is
    // kept under that name, for every group.
    const impide = !imagen?.length || shaDe(imagen) !== sha ? "no lo pude bajar" : !esWebp(imagen) ? "no es de un formato que la IA pueda mirar" : null;
    falta = impide ? { ver: impide, oir: impide } : await describirSticker(sha, imagen, { sonido, aPedido: true });
  }
  const ahora = loAnotado();
  return {
    estado: !fila ? "ajeno" : fila.sacado ? "sacado" : "guardado",
    veces: fila?.veces || 0,
    conSonido: Boolean(sonido),
    ...ahora,
    ver: falta.ver,
    oir: falta.oir,
    recien: ahora.muestra !== antes.muestra || ahora.suena !== antes.suena,
  };
}

// The group's stickers the AI has looked at, the most sent first, each with what's heard in it (suena) if it has sound,
// the AI has heard it and it would go out with it.
function descriptosDe(chat) {
  const filas = db
    .prepare(
      `SELECT g.sha, g.usado, d.descripcion, s.descripcion AS suena
       FROM stickers_grupo g JOIN stickers_descripcion d ON d.sha = g.sha LEFT JOIN stickers_sonido s ON s.sha = g.sonido
       WHERE g.chat = ? AND g.sacado = 0 AND d.descripcion IS NOT NULL ORDER BY g.veces DESC, g.ultimo DESC`,
    )
    .all(chat);
  return sinSonidoEn(chat) ? filas.map((f) => ({ ...f, suena: null })) : filas;
}

// The ones the AI can choose from: [{ sha, descripcion }], the most sent first, without the latest she sent nor the
// ones in excluir.
export function menuDeStickers(chat, { excluir = [], max = STICKERS.MENU_MAX } = {}) {
  const fuera = new Set(excluir);
  const filas = descriptosDe(chat).filter((f) => !fuera.has(f.sha));
  const recientes = new Set(
    filas
      .filter((f) => f.usado)
      .sort((a, b) => b.usado - a.usado)
      .slice(0, STICKERS.NO_REPETIR)
      .map((f) => f.sha),
  );
  const frescas = filas.filter((f) => !recientes.has(f.sha));
  return (frescas.length >= 2 ? frescas : filas).slice(0, max).map(({ sha, descripcion, suena }) => ({ sha, descripcion: loQueEs(descripcion, suena) }));
}

export const lineasDelMenu = (menu) => menu.map((f, i) => `${i + 1}. ${f.descripcion}`).join("\n");

// Answered with a sticker: the AI sees her message, the sticker she got, with its sound if it has one, and the menu, and
// picks one or none. { sha } (null: none fits), or undefined when it couldn't choose (no menu, no AI): then it's up to
// chance.
export async function elegirRespuesta(chat, { suTexto = "", recibido = null, sonido = null, excluir = [] } = {}) {
  const menu = menuDeStickers(chat, { excluir });
  if (menu.length < 2) return undefined;
  const audio = recibido ? await sonidoParaIA(sonido) : null;
  const partes = [
    `Sos Claudia, una más del grupo de WhatsApp. Alguien te contestó con el sticker de la imagen${audio ? ", que tiene sonido: es el audio" : ""}.`,
    suTexto ? `Lo que vos habías dicho: "${String(suTexto).slice(0, 300)}"` : "Te contestó a un mensaje tuyo.",
    `Elegí de esta lista el sticker con el que contestarías, el que mejor le responda (por el tono y lo que dice), o 0 si ninguno pega:\n${lineasDelMenu(menu)}`,
  ];
  const adjuntos = recibido ? [{ mimeType: "image/webp", datos: recibido.toString("base64") }, ...(audio ? [audio] : [])] : [];
  const r = await _dep.preguntar(partes.join("\n\n"), { schema: { type: "object", properties: { numero: { type: "integer" } }, required: ["numero"] }, adjuntos });
  if (!r?.ok) return undefined;
  let n;
  try {
    n = Number(JSON.parse(r.texto).numero);
  } catch {
    return undefined;
  }
  if (n === 0) return { sha: null };
  return menu[n - 1] ? { sha: menu[n - 1].sha } : undefined;
}

// .stickerazar <words>: one whose description, or what's heard in it, has any of them (accents and case aside), at
// random among those.
export function buscarSticker(chat, texto) {
  const palabras = normalizar(texto)
    .split(/\s+/)
    .filter((p) => p.length >= 3);
  if (!palabras.length) return null;
  const coinciden = descriptosDe(chat).filter((f) => {
    const d = normalizar(`${f.descripcion} ${f.suena || ""}`);
    return palabras.some((p) => d.includes(p));
  });
  if (!coinciden.length) return null;
  return coinciden[Math.floor(_dep.random() * coinciden.length)].sha;
}

// Sends that one, quoting a message if given. Same return as mandarStickerAlAzar.
export async function mandarSticker(client, chat, sha, quoted = null, { ahora = Date.now(), suyo = false } = {}) {
  let buffer;
  try {
    buffer = fs.readFileSync(archivoDe(sha));
  } catch {
    return null;
  }
  return enviar(client, chat, { sha, buffer }, quoted, { ahora, suyo });
}
