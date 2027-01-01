// The bot's WhatsApp channel (conCanal) on what the bot sends in the groups where an admin or the owner switched it on
// (.mostrarcanal, plugins/grupo-mostrar-canal.js): what answers a command, and the files. A few times a day, or once
// every so many commands (tocaMostrar), shown as its link at their foot or, where an admin chose it (.canalreenviado,
// plugins/grupo-canal-reenviado.js), as forwarded from the channel, under the owner's text if they wrote one
// (.setcanaltag). Never on what goes out under lib/envios.js's sinRecordar: her chat, her glances and her stickers,
// which are Claudia talking and should still read as one of the group, and the anti-delete's copy of someone else's
// message. Nor on a sticker, a forward, an edit, a reaction, a deletion or a poll. SawBot put its author's channel on
// nearly every message; this one is the owner's, and off until a group switches it on.
//
// The channel is the one the owner chose with .setcanal <link> (canal_bot, plugins/owner-set-canal.js), or else
// config.toml's [canal], which the bot asks WhatsApp about on connect (resolverCanalDeConfig, lib/conexion.js); .rmcanal
// takes the chosen one away and config.toml's is back at once. The same one is .redes' channel where a group loaded
// none of its own (lib/redes.js).
import { db, getChat, updateChat, periodoCerrado, marcarPeriodoCerrado } from "../database-functions.js";
import { claveDia } from "./actividad.js";
import { conexion } from "./conexion.js";
import { configuracion } from "./configuracion.js";

// The invite code in a channel's link (whatsapp.com/channel/<code>, with or without https:// or www., and whatever
// comes after it, as a post's link has), or null: a group's invite (chat.whatsapp.com) isn't one.
export function codigoDeCanal(enlace) {
  const m = String(enlace ?? "")
    .trim()
    .match(/^(?:https?:\/\/)?(?:www\.)?whatsapp\.com\/channel\/([A-Za-z0-9_-]+)(?:[/?#]\S*)?$/i);
  return m ? m[1] : null;
}

// A channel's link as the bot keeps it and shows it: https://whatsapp.com/channel/<code>.
export const enlaceDeCodigo = (codigo) => `https://whatsapp.com/channel/${codigo}`;

// The channel behind a link, as WhatsApp has it: { jid, nombre }. Throws when the link isn't a channel's, or WhatsApp
// doesn't say which one it is.
export async function canalDeEnlace(enlace, client = conexion.client) {
  const codigo = codigoDeCanal(enlace);
  if (!codigo) throw new Error("no es el link de un canal (whatsapp.com/channel/...)");
  const meta = await client.newsletterMetadata("invite", codigo);
  if (!meta?.id) throw new Error("WhatsApp no devolvió el ID del canal");
  return { jid: meta.id, nombre: meta.name || meta.thread_metadata?.name?.text || "" };
}

// The channel the owner chose with .setcanal <link>: { enlace, jid, nombre, desde }, or null.
export const canalGuardado = () => db.prepare(`SELECT enlace, jid, nombre, desde FROM canal_bot WHERE id = 1`).get() || null;

export function guardarCanal({ enlace, jid, nombre }, ahora = Date.now()) {
  db.prepare(
    `INSERT INTO canal_bot (id, enlace, jid, nombre, desde) VALUES (1, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET enlace = excluded.enlace, jid = excluded.jid, nombre = excluded.nombre, desde = excluded.desde`,
  ).run(enlace, jid, nombre || "", ahora);
}

// .setcanaltag: what shows on top of what goes out as forwarded from the channel (.canalreenviado on) in place of its
// name (plugins/grupo-set-canal-tag.js). WhatsApp shows the name the message brings, as SawBot's «HOLAAAAAA» did, and
// tapping it still opens the channel. A group's, chosen there by its admins or the owner (chats.canalEtiqueta), or else
// the bot's, chosen by the owner by private for the groups that didn't choose one (canal_etiqueta), or else the
// channel's name. Neither is the channel's: they hold through .setcanal and .rmcanal, and go with config.toml's too.
export const ETIQUETA_MAX = 100;
// One line, as it shows: spaces and line breaks become one space.
export const limpiarEtiqueta = (texto) => String(texto ?? "").replace(/\s+/g, " ").trim();
// The bot's, for every group that didn't choose one; "" while there's none.
export const etiquetaDelCanal = () => db.prepare(`SELECT texto FROM canal_etiqueta WHERE id = 1`).get()?.texto || "";
// What shows in a group: its own, or else the bot's; "" for the channel's name.
export const etiquetaEn = (chat) => getChat(chat)?.canalEtiqueta || etiquetaDelCanal();
// How many groups chose their own, for what the owner is told by private.
export const gruposConEtiqueta = () => db.prepare(`SELECT COUNT(*) AS n FROM chats WHERE canalEtiqueta != ''`).get().n;
export function guardarEtiqueta(texto) {
  db.prepare(`INSERT INTO canal_etiqueta (id, texto) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET texto = excluded.texto`).run(texto);
}
// .setcanaltag alone by private: forgets the bot's, and says which one it was ("" if there was none).
export function borrarEtiqueta() {
  const habia = etiquetaDelCanal();
  if (habia) db.prepare(`DELETE FROM canal_etiqueta`).run();
  return habia;
}

// .rmcanal: forgets the chosen channel, and says which one it was (null if there was none).
export function borrarCanal() {
  const habia = canalGuardado();
  if (habia) db.prepare(`DELETE FROM canal_bot`).run();
  return habia;
}

// Asks WhatsApp, once, for the channel under config.toml's [canal], from its link, into conexion.canal: on every
// connect (main.js), even with a chosen one, so that .rmcanal falls back to it at once, and again from .rmcanal if
// it failed then. "nombre" in config.toml goes over the name WhatsApp gives. Returns it, or null.
export async function resolverCanalDeConfig(client = conexion.client) {
  const enlace = configuracion.canalConfig?.enlace;
  if (!enlace || conexion.canal) return conexion.canal || null;
  try {
    const { jid, nombre } = await canalDeEnlace(enlace, client);
    conexion.canal = { jid, nombre: configuracion.canalConfig.nombre || nombre };
    console.log(`📣 Canal de config.toml: ${conexion.canal.nombre} (${jid})`);
  } catch (e) {
    console.error("[canal] no se pudo resolver el link del canal de config.toml:", e?.message || e);
  }
  return conexion.canal || null;
}

// The bot's channel: the one chosen with .setcanal, or else config.toml's as WhatsApp gave it on connect. { enlace,
// jid, nombre }, or null: none chosen, and config.toml has none or WhatsApp didn't find it.
export function canalDelBot() {
  const guardado = canalGuardado();
  if (guardado) return { enlace: guardado.enlace, jid: guardado.jid, nombre: guardado.nombre };
  if (conexion.canal?.jid) return { enlace: configuracion.canalConfig?.enlace || "", jid: conexion.canal.jid, nombre: conexion.canal.nombre || "" };
  return null;
}

// The bot's channel's link, for .redes: config.toml's even while WhatsApp hasn't answered for it.
export const enlaceDelCanal = () => canalGuardado()?.enlace || configuracion.canalConfig?.enlace || "";

// Whether it's switched on in the group (.mostrarcanal on, an admin's or the owner's). Groups only: a private chat never
// gets it.
export const muestraCanalEn = (chat) => String(chat ?? "").endsWith("@g.us") && getChat(chat)?.mostrarCanal === 1;

// Whether the group shows it as forwarded from the channel (.canalreenviado on) and not as its link.
export const reenviadoEn = (chat) => String(chat ?? "").endsWith("@g.us") && getChat(chat)?.canalReenviado === 1;

// How often it shows in a group (tocaMostrar), as the commands tell it.
export function cuanto(chat) {
  const cada = cadaEn(chat);
  if (cada) return cada === 1 ? "una vez por comando" : `una vez cada ${cada} comandos`;
  const veces = vecesEn(chat);
  if (veces === MOSTRAR_CANAL.SIEMPRE) return "siempre, a cualquier hora";
  if (veces === MOSTRAR_CANAL.HORAS.length) return "a lo sumo cuatro veces por día (a la mañana, al mediodía, a la tarde y a la noche)";
  return veces === 1 ? "a lo sumo una vez por día" : `a lo sumo ${veces} veces por día, repartidas desde las ${MOSTRAR_CANAL.HORAS[0]} de la mañana`;
}
// What carries the channel in a group, by how it shows it there, as .mostrarcanal tells it. By commands, only what
// answers one: a file the bot sends on its own isn't one of them.
export function queLleva(chat) {
  if (cadaEn(chat)) return `lo que contesto a un comando ${reenviadoEn(chat) ? "sale como reenviado desde él, con «Forwarded»" : "lleva abajo el link que lo abre"}, ${cuanto(chat)}`;
  return reenviadoEn(chat)
    ? `lo que contesto a un comando y los archivos que mando salen como reenviados desde él, con «Forwarded», ${cuanto(chat)}`
    : `lo que contesto a un comando y las fotos, videos y documentos que mando llevan abajo el link que lo abre, ${cuanto(chat)}`;
}

// The groups where it's on, for .mostrarcanal by private, .setcanal and .rmcanal.
export const gruposConCanal = () =>
  db
    .prepare(`SELECT remoteJid FROM chats WHERE mostrarCanal = 1 AND remoteJid LIKE '%@g.us' ORDER BY remoteJid`)
    .all()
    .map((r) => r.remoteJid);

// A channel as the owner's commands name it: by its name, or by its link when WhatsApp gave it none; and with its link
// too, when it has both.
export const nombreDeCanal = (canal) => (canal.nombre ? `*${canal.nombre}*` : canal.enlace || "sin nombre");
export const canalConEnlace = (canal) => (canal.nombre && canal.enlace ? `${nombreDeCanal(canal)} (${canal.enlace})` : nombreDeCanal(canal));

// The files with a caption, where the link goes: an audio has none, and as forwarded from the channel it carries it too.
const CON_EPIGRAFE = ["image", "video", "document"];

// How often a chat sees the bot's channel, or the group's link ([tarjetaGrupo]) on a file: once in each stretch of the
// day, as many as the group chose (.mostrarcanal 6; chats.canalVeces), and none before the first. Four unless they
// chose: morning, midday, afternoon and night, at HORAS; any other number, the day from HORAS[0] to midnight in equal
// parts. As its link it was once every 10 minutes, and as forwarded on every message, which the owner found far too
// much (2026-12-13); and the same link over and over is what WhatsApp takes for spam. A group that still wants it on every
// message asks for it with .mostrarcanal siempre, kept as SIEMPRE in canalVeces; that goes for the channel alone, and the
// group's link on a file stays at four a day. siempre: for the tests, on every message in every chat.
//
// Or, in between, once every so many commands, at any hour: .mostrarcanal cada 3, up to CADA_MAX, kept in
// chats.canalCada (0: by the day, as above), for the channel alone too. The commands are the ones .usos counts, and
// chats.canalFaltan is how many are left until it goes out again: each one takes one off as it runs
// (descontarComando), and at 0 the next answer that can carry it does. So a command that answers with a sticker leaves
// its turn to the next one, and one that sends several messages shows it on one.
export const MOSTRAR_CANAL = { HORAS: [7, 12, 16, 20], MAX: 24, SIEMPRE: -1, CADA_MAX: 1000, siempre: false };
// The clock, here so the tests can set it.
export const _dep = { ahora: () => Date.now() };
const TIPO = "canal_mostrado";

export const vecesEn = (chat) => getChat(chat)?.canalVeces || MOSTRAR_CANAL.HORAS.length;
export const cadaEn = (chat) => getChat(chat)?.canalCada || 0;

// A command ran in the chat (handle-message.js): one less until the channel goes out again, where it goes by them. If
// more were left than the group waits for now, as when its settings came from another one (.importconfig), it counts
// down from these. It never throws, as registrarUso doesn't: counting mustn't stop a command.
export function descontarComando(chat) {
  try {
    db.prepare(`UPDATE chats SET canalFaltan = MIN(canalFaltan, canalCada) - 1 WHERE remoteJid = ? AND canalCada > 0 AND canalFaltan > 0`).run(chat);
  } catch (e) {
    console.error("[canal] no se pudo contar un comando:", e?.message || e);
  }
}

// The stretch of the day a moment falls in, with its date, or null before the first.
export function franjaDe(ahora, veces = MOSTRAR_CANAL.HORAS.length) {
  const { HORAS } = MOSTRAR_CANAL;
  const d = new Date(ahora);
  const hora = d.getHours() + d.getMinutes() / 60;
  if (hora < HORAS[0]) return null;
  const franja = veces === HORAS.length ? HORAS.findLastIndex((desde) => hora >= desde) : Math.floor(((hora - HORAS[0]) * veces) / (24 - HORAS[0]));
  return `${claveDia(d)} ${franja + 1}/${veces}`;
}

// Whether the channel (conCanal) or the group's link on a file (lib/wa-socket.js, sendFile) may go out in this chat
// now, the two on one count, chat by chat. When it may, it's marked as gone: in the database, so a restart doesn't show
// it again, and one row per chat, the last stretch it went out in (periodos_cerrados), or the commands left until the
// next time (chats.canalFaltan).
export function tocaMostrar(jid, ahora = _dep.ahora()) {
  if (MOSTRAR_CANAL.siempre) return true;
  const cada = muestraCanalEn(jid) ? cadaEn(jid) : 0;
  if (cada) {
    if (getChat(jid).canalFaltan > 0) return false;
    updateChat(jid, { canalFaltan: cada });
    return true;
  }
  const veces = vecesEn(jid);
  const siempre = veces === MOSTRAR_CANAL.SIEMPRE;
  if (siempre && muestraCanalEn(jid)) return true;
  const franja = franjaDe(ahora, siempre ? undefined : veces);
  if (!franja || periodoCerrado(jid, TIPO, franja)) return false;
  olvidarMostrado(jid);
  marcarPeriodoCerrado(jid, TIPO, franja);
  return true;
}

const alPie = (texto, enlace) => [texto, `📣 ${enlace}`].filter(Boolean).join("\n\n");

// The preview WhatsApp draws from a link in the text: the channel's name, and a tap opens it. Baileys writes it on the
// message as it would one it fetched itself.
export const vistaPrevia = (canal) => ({
  "canonical-url": canal.enlace,
  "matched-text": canal.enlace,
  title: canal.nombre || "Canal de WhatsApp",
  description: canal.nombre ? "Canal de WhatsApp" : "",
});

// What the bot is about to send (lib/envios.js), with the channel if it goes there, or as it was. deComando: it answers
// a command (comoRespuestaAComando), and isn't to be edited afterwards (paraEditar); propio: it goes out under
// sinRecordar, which never carries it. A text carries it only when it answers a command, and a file whenever, unless
// the group goes by commands (.mostrarcanal cada 3): a sticker, a forward, a reaction, a deletion or a poll is none of
// those, and an edit keeps what it edits.
//   - As its link (the default): at the foot of the text or of a photo's, a video's or a document's caption, with a
//     preview on a text, when it's time (tocaMostrar). Not on an audio, which has no caption,
//     nor on a text that brings a link of its own, whose preview it is.
//   - As forwarded from the channel (.canalreenviado on): on the same count, audios too. WhatsApp labels it «Forwarded» and
//     shows the channel on top.
//
// The link, and not only the forward, since WhatsApp shows no channel without the «Forwarded» label (tried in a group on
// 2026-12-13); and not the ads' card (externalAdReply), which keeps the message from arriving: it looks sent, and nobody
// gets it. Since May 2026, for every Baileys bot: github.com/WhiskeySockets/Baileys/issues/2544.
export function conCanal(jid, contenido, { deComando = false, propio = false, ahora = _dep.ahora() } = {}) {
  if (propio || !contenido || typeof contenido !== "object" || contenido.edit) return contenido;
  const conEpigrafe = CON_EPIGRAFE.some((k) => contenido[k]);
  if (!conEpigrafe && !contenido.audio && !(deComando && typeof contenido.text === "string")) return contenido;
  if (!muestraCanalEn(jid) || (!deComando && cadaEn(jid))) return contenido;
  const canal = canalDelBot();
  if (!canal) return contenido;
  if (reenviadoEn(jid)) return tocaMostrar(jid, ahora) ? reenviadoDesde(canal, contenido, jid) : contenido;
  if (contenido.audio && !conEpigrafe) return contenido;
  const texto = conEpigrafe ? contenido.caption : contenido.text;
  if (/https?:\/\//i.test(texto || "") || !canal.enlace || !tocaMostrar(jid, ahora)) return contenido;
  if (conEpigrafe) return { ...contenido, caption: alPie(texto, canal.enlace) };
  return { ...contenido, text: alPie(texto, canal.enlace), linkPreview: vistaPrevia(canal) };
}

// As forwarded from the channel: the context the message had (its mentions) stays, and Baileys adds the quote to it.
// On top, the group's text or the bot's (.setcanaltag), or else the channel's name.
const reenviadoDesde = (canal, contenido, jid) => ({
  ...contenido,
  contextInfo: {
    ...(contenido.contextInfo || {}),
    isForwarded: true,
    forwardingScore: 1,
    forwardedNewsletterMessageInfo: { newsletterJid: canal.jid, newsletterName: etiquetaEn(jid) || canal.nombre, serverMessageId: "" },
  },
});

// For the tests, and for .mostrarcanal, .canalreenviado and .setcanaltag: their own answer shows how it looks, though
// the chat saw it already in this stretch of the day, or a command ago.
export function olvidarMostrado(jid = null) {
  db.prepare(`DELETE FROM periodos_cerrados WHERE tipo = ? AND (? IS NULL OR chat = ?)`).run(TIPO, jid, jid);
  db.prepare(`UPDATE chats SET canalFaltan = 0 WHERE canalFaltan > 0 AND (? IS NULL OR remoteJid = ?)`).run(jid, jid);
}
