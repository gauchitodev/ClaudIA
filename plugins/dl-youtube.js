// Tested on Linux, Windows and Termux Android. It uses cookies.txt (a real YouTube account) to get around the
// anti-bot blocks. If YouTube fails on every candidate, it falls back to SoundCloud as a second source before
// giving up. If it still fails, the person can ask for a retry with .reintentar (or by asking Claudia), and the bot
// tries again on its own later.
import { execFile } from "child_process";
import { promisify } from "util";
import path from "path";
import { existsSync, promises } from "fs";
import { getChat, updateUser } from "../database-functions.js";
import { encolarDescarga } from "../lib/cola-descargas.js";
import { gastarCoins, getSaldoCoins, ganarCoins, movimientosHoy } from "../database-functions.js";
import { COINS, monedasActivas } from "../lib/urucoins.js";
import { factorEspera } from "../lib/tienda.js";
import { registrarFalloDescarga } from "../lib/pendientes.js";
import { RUTA_YT_DLP } from "../load-functions.js";
import { recordarAudioEnviado } from "../lib/audios.js";
import txt from "../lib/strings.js";
import { conexion } from "../lib/conexion.js";
import { temaAlAzar } from "../lib/temas-al-azar.js";

const execFileAsync = promisify(execFile);
// Swappable in the tests, like lib/ytdlp.js: a fake yt-dlp instead of the real one.
export const _dep = { ejecutar: execFileAsync };
// The longest a song or a video of .play and .video can be, and the most it can weigh: ".play lluvia 10 horas" downloaded
// hundreds of MB, converted them on the tablet's disk and read them whole into memory to send them. yt-dlp leaves out
// what goes past them (--match-filters, --max-filesize; a live has no duration, and is left out too).
export const DESCARGA_YT = { MAX_SEGUNDOS: 15 * 60, MAX_MB: 50 };
const ytDlpPath = path.resolve(RUTA_YT_DLP);
const cookiesPath = path.resolve("cookies.txt");
const cookiesArgs = existsSync(cookiesPath) ? ["--cookies", cookiesPath] : [];

// The socket of the moment (lib/conexion.js): main.js makes a new one on each reconnect, and the one the command
// came with is closed by then. The connection drops on its own about every 50 minutes, and the songs waiting in the
// queue kept the old one: they all failed with "Connection Closed" and only the ones asked after the drop came out.
const socketActual = (client) => conexion.client || client;
const esConexionCerrada = (e) => /connection closed/i.test(e?.message || "") || e?.output?.statusCode === 428;
// Waits for the connection to be back, up to `ms`. True if it came back.
export async function esperarConexion(ms = 60 * 1000, paso = 1000) {
  const hasta = Date.now() + ms;
  while (!conexion.botConectado && Date.now() < hasta) await new Promise((r) => setTimeout(r, paso));
  return conexion.botConectado;
}
// Sends with the socket of the moment; if the connection closed right then, waits for it to come back and tries once more.
async function enviarSeguro(client, enviar) {
  try {
    return await enviar(socketActual(client));
  } catch (e) {
    if (!esConexionCerrada(e)) throw e;
    if (!(await esperarConexion())) throw e;
    return await enviar(socketActual(client));
  }
}

// Asking again while waiting is a warning, up to MAX_INTENTOS; the next one leaves the person without music for
// SIN_MUSICA_MS (users.sinMusicaHasta): these commands alone, the rest of the bot as always. It used to ban them from
// the whole bot, in every group and for good, until an owner lifted it.
export const MAX_INTENTOS = 4;
export const SIN_MUSICA_MS = 60 * 60 * 1000;
const horaDe = (ms) => {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

// .playcorto on: the group's .play and .video answer with one message at most, how many downloads go first, and then the
// song. No preview, and a ✅ on the request in place of the "here you go". What fails is told as always.
const respuestaCorta = (chat) => getChat(chat)?.playCorto === 1;

const plugin = {};
plugin.cmd = ["play", "audio", "video", "playya", "videoya", "playrdm", "playrdmya"];
// .playya and .videoya are .play and .video paying to skip the queue: the same commands (lib/comandos.js). .playrdm is
// .play with a song the bot picks (lib/temas-al-azar.js), so whoever blocks .play in a group blocks it too.
plugin.comandos = [["play", "audio", "playya", "playrdm", "playrdmya"], ["video", "videoya"]];
plugin.botAdmin = true;
plugin.menu = [
  { tema: "descargas", uso: ".audio <artista y título>", alias: ["play", "playya"], emoji: "🎵", hace: "Reproduce música de YouTube." },
  { tema: "descargas", uso: ".playrdm", alias: ["playrdmya"], emoji: "🎲", hace: "Reproduce una canción al azar, sin repetir hasta que salieron todas." },
  { tema: "descargas", uso: ".video <nombre>", alias: ["videoya"], emoji: "🎥", hace: "Busca un video de YouTube." },
];

plugin.run = async (m, { client, args, text, isOwner, command, user }) => {
  // .playya / .videoya: same as .play / .video, but if there's a queue it skips it by paying UruCoins.
  const saltarCooldown = /ya$/i.test(command);
  const cmdBase = command.toLowerCase().replace(/ya$/, "");

  const alAzar = cmdBase === "playrdm";

  // With no title there is nothing to download: checked before charging UruCoins or counting the attempt as spam.
  if (!text && !alAzar) return client.sendText(m.chat, txt.ingresarTitulo, m);

  // Without music for a while: not even paying skips it, and nothing is counted meanwhile.
  if (!isOwner && user.sinMusicaHasta > Date.now()) {
    return client.sendText(m.chat, `🔇 Estás sin música hasta las ${horaDe(user.sinMusicaHasta)}, por pedirla tantas veces seguidas. Lo demás lo podés usar igual.`, m);
  }

  // Half of it with a fast pass bought in the group (lib/tienda.js).
  const waitTime = (m.isGroup ? 60000 : 210000) * (m.isGroup ? factorEspera(m.chat, m.sender) : 1);
  const time = user.lastmining + waitTime;
  const remainingTime = Math.ceil((time - new Date()) / 1000);
  const minutes = Math.floor(remainingTime / 60);
  const seconds = remainingTime % 60;
  const formattedTime = minutes > 0 ? `${minutes} min ${seconds} segundos` : `${seconds} segundos`;

  let pagoPorSaltar = 0;
  if (Date.now() - user.lastmining < waitTime && !isOwner) {
    if (saltarCooldown) {
      if (!gastarCoins(m.chat, m.sender, COINS.SALTAR_COOLDOWN, "saltar_cooldown")) {
        return client.sendText(m.chat, `Saltar la espera cuesta *${COINS.SALTAR_COOLDOWN} UruCoins* y tenés ${getSaldoCoins(m.chat, m.sender)}. Esperá ${formattedTime} o juntá más.`, m);
      }
      // they paid: carry on as if there were no queue (descargarMultimedia gives it back if nothing comes of it)
      pagoPorSaltar = COINS.SALTAR_COOLDOWN;
    } else {
      const newAttempts = user.commandAttempts + 1;
      if (newAttempts > MAX_INTENTOS) {
        const hasta = Date.now() + SIN_MUSICA_MS;
        updateUser(m.sender, { sinMusicaHasta: hasta, commandAttempts: 0 });
        return client.sendText(m.chat, `🔇 Pediste música demasiadas veces seguidas: te quedás una hora sin música, hasta las ${horaDe(hasta)}. Lo demás lo podés seguir usando.`, m);
      }
      updateUser(m.sender, { commandAttempts: newAttempts });
      const ultima = newAttempts === MAX_INTENTOS ? "\n\nUna más y te quedás una hora sin música." : "";
      return client.sendText(m.chat, `${txt.advSpam(formattedTime, newAttempts, MAX_INTENTOS)}${ultima}\n\n🪙 O saltá la espera por ${COINS.SALTAR_COOLDOWN} UruCoins con .${cmdBase}ya`, m);
    }
  }

  updateUser(m.sender, { lastmining: Date.now(), commandAttempts: 0 });
  m.react("🕐");

  const tipoPedido = cmdBase === "video" ? "video" : "audio";
  // Picked once the wait is over, so a request turned down doesn't use up a song.
  const texto = alAzar ? temaAlAzar(m.chat) : args.join(" ");
  const adelante = encolarDescarga(() =>
    descargarMultimedia({
      client,
      chat: m.chat,
      usuario: m.sender,
      texto,
      tipo: tipoPedido,
      alAzar,
      quoted: m,
      isOwner,
      esReintento: false,
      pagoPorSaltar,
    }),
  );

  // Whoever asked hears how many go first, and nobody else is named: whoever is tagged gets a notification for
  // something they didn't ask for.
  // With the short answer there's no preview to say which song came out, so .playrdm's one message does.
  if (alAzar && respuestaCorta(m.chat)) {
    await client.sendText(m.chat, `🎲 Te tocó *${texto}*.${adelante > 0 ? ` Hay ${adelante} antes que la tuya.` : ""}`, m);
  } else if (adelante > 0) {
    const aviso = respuestaCorta(m.chat) ? `Hay ${adelante} antes que la tuya.` : `Tu descarga está en espera. Hay ${adelante} antes que la tuya, ya te la mando bo.`;
    await client.sendText(m.chat, `⏳ ${aviso}`, m);
  }
};

export default plugin;

// The download itself, split off from the command so the retries can call it too.
// quoted: the original message (to reply and react to) or null when it's an automatic retry.
// pagoPorSaltar: what .playya / .videoya charged to skip the queue, given back when nothing comes out.
// alAzar: the song was picked by .playrdm, and the preview says so.
export async function descargarMultimedia({ client, chat, usuario, texto, tipo, quoted = null, isOwner = false, esReintento = false, pagoPorSaltar = 0, alAzar = false }) {
  const isAudio = tipo === "audio";
  const corta = respuestaCorta(chat);
  const prohibido = ["anuel"];
  const reaccionar = (emoji) => quoted?.react?.(emoji);
  const opcionesEnvio = quoted ? { quoted } : {};

  // Once only: a failure notice that can't be sent falls into the outer catch, which fails again.
  let devuelto = false;
  const devolverPago = () => {
    if (!pagoPorSaltar || devuelto) return "";
    devuelto = true;
    ganarCoins(chat, usuario, pagoPorSaltar, "saltar_cooldown_devolucion");
    return `\n🪙 Te devolví los ${pagoPorSaltar} UruCoins de saltar la espera.`;
  };

  // How many candidates were tried, and how many of them yt-dlp left out for being too long or too heavy.
  let intentos = 0;
  let largos = 0;
  const intentarCandidato = async (candidato) => {
    try {
      const format = isAudio ? "bestaudio/18/best" : "worst/18";
      const postProcess = isAudio ? ["--extract-audio", "--audio-format", "m4a"] : [];
      const messageType = isAudio ? "audio" : "video";
      const mimeType = isAudio ? "audio/mp4" : undefined;
      const randomFileName = Math.random().toString(36).substring(2, 15);
      const outputTemplate = path.join("./tmp", `${randomFileName}.%(ext)s`);

      // Arguments handed straight to yt-dlp, with no shell in between, like the searches below: the URL comes from a
      // search result and is safe today, but a command string would read it as shell syntax, $(...) included.
      const argumentos = ["-f", format, "--match-filters", `duration < ${DESCARGA_YT.MAX_SEGUNDOS}`, "--max-filesize", `${DESCARGA_YT.MAX_MB}M`, ...postProcess, ...cookiesArgs, "--no-warnings", "-o", outputTemplate, candidato.url];
      // With a timeout: a hung download used to block the whole queue until the bot was restarted.
      intentos++;
      const { stdout, stderr } = await _dep.ejecutar(ytDlpPath, argumentos, { timeout: 10 * 60 * 1000, maxBuffer: 10 * 1024 * 1024 }).catch((error) => ({
        stdout: error.stdout || "",
        stderr: error.stderr || error.message || "",
      }));

      const lower = stderr.toLowerCase();
      const esWarning = lower.includes("warning:") || lower.includes("sabr streaming") || lower.includes("some_web_safaris");
      if (!esWarning && stderr) {
        console.error(`[dl-youtube] falló "${candidato.title}" (${candidato.fuente}): ${stderr}`);
        return false;
      }

      const tmpFiles = await promises.readdir("./tmp");
      const foundFile = tmpFiles.find((f) => f.startsWith(randomFileName));

      if (!foundFile) {
        // Too long or too heavy: yt-dlp says so and downloads nothing.
        if (/does not pass filter|max-filesize/i.test(`${stdout}\n${stderr}`)) {
          largos++;
          console.error(`[dl-youtube] "${candidato.title}" (${candidato.fuente}) dura más de ${DESCARGA_YT.MAX_SEGUNDOS / 60} min o pesa más de ${DESCARGA_YT.MAX_MB} MB: no la bajo.`);
          return false;
        }
        console.error(`[dl-youtube] archivo de "${candidato.title}" (${candidato.fuente}) no se encontró tras descargar.`);
        return false;
      }

      const finalPath = path.join("./tmp", foundFile);

      const mediaBuffer = await promises.readFile(finalPath);
      const enviado = await enviarSeguro(client, (c) => c.sendMessage(chat, { [messageType]: mediaBuffer, mimetype: mimeType }, opcionesEnvio));
      // So that "claudia, ¿de dónde es esta banda?" quoting it already knows which song it is (lib/audios.js).
      recordarAudioEnviado(enviado?.key?.id, candidato.title);
      await promises.unlink(finalPath).catch(() => {});
      // The song is out: from here on it's a success. The "here you go" used to count as part of the download, so when
      // it failed the next candidate was downloaded, sent and paid for again.
      const pago = isAudio ? pagarMusica(chat, usuario) : "";
      if (corta) reaccionar("✅");
      else await enviarSeguro(client, (c) => c.sendText(chat, `✅ Ahí tenés, bo. *${candidato.title}*${pago}`, quoted)).catch((e) => console.error(`[dl-youtube] no salió el aviso de "${candidato.title}": ${e.message}`));
      return true;
    } catch (error) {
      console.error(`[dl-youtube] excepción con "${candidato.title}" (${candidato.fuente}): ${error.message}`);
      return false;
    }
  };

  const probarLista = async (candidatos, miniaturaEnviadaRef) => {
    for (const candidato of candidatos) {
      if (typeof candidato.title !== "string") continue;
      if (prohibido.some((palabra) => candidato.title.toLowerCase().includes(palabra.toLowerCase())) && !isOwner) {
        reaccionar("🟠");
        continue;
      }

      if (!corta && !miniaturaEnviadaRef.enviada) {
        // The "sending" notice quotes the request (it used to quote a fake contact that showed up as
        // "WhatsApp · Status"). On automatic retries there is no request to quote, so it goes without one.
        const aviso = alAzar ? txt.previewAlAzar(candidato.title) : txt.sendPreview(isAudio, candidato.title);
        // Only a link: sendFile reads any local file that exists (see parsearResultados).
        if (esHttps(candidato.thumbnail)) {
          await enviarSeguro(client, (c) => c.sendFile(chat, candidato.thumbnail, null, aviso, quoted)).catch(() => enviarSeguro(client, (c) => c.sendText(chat, aviso, quoted)));
        } else {
          await enviarSeguro(client, (c) => c.sendText(chat, aviso, quoted));
        }
        miniaturaEnviadaRef.enviada = true;
      }

      const exito = await intentarCandidato(candidato);
      if (exito) return true;
    }
    return false;
  };

  // On failure: it stores the failure so it can be retried and says how to ask for it (the first time only).
  const fallar = async (mensaje) => {
    reaccionar("❌");
    const devolucion = devolverPago();
    if (esReintento) {
      await enviarSeguro(client, (c) => c.sendText(chat, `${mensaje}${devolucion}\n\nEse fue el reintento; si querés, más tarde pedila de nuevo con .${isAudio ? "play" : "video"}.`, quoted));
      return;
    }
    registrarFalloDescarga(chat, usuario, texto, tipo);
    await enviarSeguro(client, (c) => c.sendText(chat, `${mensaje}${devolucion}\n\n🔁 Si querés, mandá .reintentar y la vuelvo a probar sola en media hora.`, quoted));
  };

  try {
    const candidatosYoutube = await buscarYoutube(texto);
    if (!candidatosYoutube || candidatosYoutube.length === 0) {
      await enviarSeguro(client, (c) => c.sendText(chat, `❌ No encontré resultados para eso en YouTube. Probá con otro título.${devolverPago()}`, quoted));
      reaccionar("❌");
      return false;
    }

    const referencia = candidatosYoutube[0];
    const UMBRAL_SIMILITUD = 0.45;
    const filtrados = candidatosYoutube.filter((c, i) => i === 0 || (typeof c.title === "string" && similitudTitulos(referencia.title, c.title) >= UMBRAL_SIMILITUD));

    const miniaturaRef = { enviada: false };

    if (await probarLista(filtrados, miniaturaRef)) return true;

    const candidatosSoundcloud = await buscarSoundcloud(texto);
    const filtradosSC = candidatosSoundcloud.filter((c) => typeof c.title === "string" && similitudTitulos(referencia.title, c.title) >= UMBRAL_SIMILITUD);

    if (filtradosSC.length > 0 && (await probarLista(filtradosSC, miniaturaRef))) return true;

    if (largos && largos === intentos) await fallar(`❌ Lo que encontré dura más de ${DESCARGA_YT.MAX_SEGUNDOS / 60} minutos o pesa más de ${DESCARGA_YT.MAX_MB} MB, y no lo bajo. Probá con otro título.`);
    else await fallar("❌ Probé varias opciones en YouTube y SoundCloud y ninguna se pudo descargar. Probá con otro título o de nuevo más tarde.");
    return false;
  } catch (error) {
    console.log(`Error en plugin de youtube:`, error.message);
    await fallar("❌ Ocurrió un error interno al procesar el pedido. Probá de nuevo más tarde.");
    return false;
  }
}

// Pays for putting music on in a group (nothing in private or with the economy off) and returns the line to add
// to the "here you go" message ("" when there is nothing to say).
export function pagarMusica(chat, usuario) {
  if (!chat.endsWith("@g.us") || !usuario || !monedasActivas(chat)) return "";
  if (movimientosHoy(chat, usuario, "musica") >= COINS.MUSICA_POR_DIA) return "";
  ganarCoins(chat, usuario, COINS.MUSICA, "musica");
  const quedan = COINS.MUSICA_POR_DIA - movimientosHoy(chat, usuario, "musica");
  return `\n🪙 +${COINS.MUSICA} UruCoins por poner música${quedan > 0 ? ` (te quedan ${quedan} hoy)` : " (fue la última paga de hoy)"}.`;
}

async function buscarYoutube(query) {
  try {
    const { stdout } = await _dep.ejecutar(ytDlpPath, [`ytsearch3:${query}`, ...cookiesArgs, "--print", CAMPOS_RESULTADO, "--skip-download", "--no-warnings", "--ignore-errors"], { timeout: 180 * 1000 });
    return parsearResultados(stdout, "youtube");
  } catch (error) {
    console.error(`[dl-youtube] búsqueda en YouTube falló: ${error.message}`);
    return [];
  }
}

async function buscarSoundcloud(query) {
  try {
    const { stdout } = await _dep.ejecutar(ytDlpPath, [`scsearch5:${query}`, "--print", CAMPOS_RESULTADO, "--skip-download", "--no-warnings", "--ignore-errors"], { timeout: 180 * 1000 });
    return parsearResultados(stdout, "soundcloud");
  } catch (error) {
    console.error(`[dl-youtube] búsqueda en SoundCloud falló: ${error.message}`);
    return [];
  }
}

// Each result as one line of JSON with only these fields (yt-dlp's output template: %(.{...})j). It used to be four
// lines per result read by position, so a title with a line break in it moved the next fields up: whatever landed
// where the thumbnail goes was handed to sendFile, which reads any local file that exists, config.toml included.
const CAMPOS_RESULTADO = "%(.{title,webpage_url,thumbnail,id})j";
const esHttps = (v) => typeof v === "string" && /^https:\/\//i.test(v);

export function parsearResultados(stdout, fuente) {
  const resultados = [];
  for (const linea of String(stdout).split("\n")) {
    let r;
    try {
      r = JSON.parse(linea);
    } catch {
      continue;
    }
    const title = typeof r?.title === "string" ? r.title.replace(/\s+/g, " ").trim() : "";
    const url = esHttps(r?.webpage_url) ? r.webpage_url : "";
    let thumbnail = esHttps(r?.thumbnail) ? r.thumbnail : "";
    const id = typeof r?.id === "string" ? r.id : "";
    // YouTube usually returns the thumbnail as .webp, and sendFile sends any .webp as a sticker (losing the caption).
    // The .jpg version of the thumbnail always exists, derived from the video ID.
    if (fuente === "youtube" && /^[\w-]{11}$/.test(id)) thumbnail = `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
    else if (/\.webp(\?|$)/i.test(thumbnail)) thumbnail = "";
    if (title && url) resultados.push({ title, url, thumbnail, fuente });
  }
  return resultados;
}

function normalizarTitulo(titulo) {
  return titulo
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]/g, " ")
    .replace(/official( music)? video|official audio|lyrics?|letra|video oficial|audio oficial|hd|4k|ft\.?|feat\.?/gi, " ")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);
}

function similitudTitulos(tituloA, tituloB) {
  const palabrasA = new Set(normalizarTitulo(tituloA));
  const palabrasB = new Set(normalizarTitulo(tituloB));
  if (palabrasA.size === 0 || palabrasB.size === 0) return 0;
  const interseccion = [...palabrasA].filter((p) => palabrasB.has(p)).length;
  const union = new Set([...palabrasA, ...palabrasB]).size;
  return interseccion / union;
}
