// The bot's WhatsApp channel, shown as "forwarded from the channel" on what the bot sends in the groups where the owner
// switched it on (.mostrarcanal, plugins/owner-mostrar-canal.js): what answers a command, and the photos, videos,
// audios and documents. Never on what goes out under lib/envios.js's sinRecordar: her chat, her glances and her
// stickers, which are Claudia talking and should still read as one of the group, and the anti-delete's copy of someone
// else's message. Nor on a sticker, a forward, an edit, a reaction, a deletion or a poll. SawBot put its author's
// channel on nearly every message; this one is the owner's, and off until they switch it on, group by group.
//
// The channel is the one the owner gave with .mostrarcanal <link> (canal_bot), or else config.toml's [canal], which
// main.js asks WhatsApp about on connect (lib/conexion.js). The same one is .redes' channel where a group loaded none
// of its own (lib/redes.js).
import { db, getChat } from "../database-functions.js";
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

// The channel the owner gave with .mostrarcanal <link>: { enlace, jid, nombre, desde }, or null.
export const canalGuardado = () => db.prepare(`SELECT enlace, jid, nombre, desde FROM canal_bot WHERE id = 1`).get() || null;

export function guardarCanal({ enlace, jid, nombre }, ahora = Date.now()) {
  db.prepare(
    `INSERT INTO canal_bot (id, enlace, jid, nombre, desde) VALUES (1, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET enlace = excluded.enlace, jid = excluded.jid, nombre = excluded.nombre, desde = excluded.desde`,
  ).run(enlace, jid, nombre || "", ahora);
}

// The bot's channel: the one given with .mostrarcanal, or else config.toml's as WhatsApp gave it on connect. { enlace,
// jid, nombre }, or null: none given, and config.toml has none or WhatsApp didn't find it.
export function canalDelBot() {
  const guardado = canalGuardado();
  if (guardado) return { enlace: guardado.enlace, jid: guardado.jid, nombre: guardado.nombre };
  if (conexion.canal?.jid) return { enlace: configuracion.canalConfig?.enlace || "", jid: conexion.canal.jid, nombre: conexion.canal.nombre || "" };
  return null;
}

// The bot's channel's link, for .redes: config.toml's even while WhatsApp hasn't answered for it.
export const enlaceDelCanal = () => canalGuardado()?.enlace || configuracion.canalConfig?.enlace || "";

// Whether the owner switched it on in the group (.mostrarcanal on). Groups only: a private chat never gets it.
export const muestraCanalEn = (chat) => String(chat ?? "").endsWith("@g.us") && getChat(chat)?.mostrarCanal === 1;

// The groups where it's on, for .mostrarcanal by private.
export const gruposConCanal = () =>
  db
    .prepare(`SELECT remoteJid FROM chats WHERE mostrarCanal = 1 AND remoteJid LIKE '%@g.us' ORDER BY remoteJid`)
    .all()
    .map((r) => r.remoteJid);

const ARCHIVOS = ["image", "video", "audio", "document"];

// What the bot is about to send (lib/envios.js), with the channel's tag if it goes there, or as it was. deComando: it
// answers a command (comoRespuestaAComando); propio: it goes out under sinRecordar, which never carries it. A text
// carries it only when it answers a command, and a photo, video, audio or document whenever: a sticker, a forward, a
// reaction, a deletion or a poll is none of those, and an edit keeps what it edits. The tag joins whatever context
// the message had (its mentions, the group's card), and Baileys adds the quote to it.
export function conCanal(jid, contenido, { deComando = false, propio = false } = {}) {
  if (propio || !contenido || typeof contenido !== "object" || contenido.edit) return contenido;
  const archivo = ARCHIVOS.some((k) => contenido[k]);
  if (!archivo && !(deComando && typeof contenido.text === "string")) return contenido;
  if (!muestraCanalEn(jid)) return contenido;
  const canal = canalDelBot();
  if (!canal) return contenido;
  return {
    ...contenido,
    contextInfo: {
      ...(contenido.contextInfo || {}),
      isForwarded: true,
      forwardingScore: 1,
      forwardedNewsletterMessageInfo: { newsletterJid: canal.jid, newsletterName: canal.nombre, serverMessageId: "" },
    },
  };
}
