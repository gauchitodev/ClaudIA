// The copies of a group's backup that go out with nobody asking for them right then (lib/backup-grupo.js makes and
// sends the file):
// - The weekly one (.backupgrupo semanal, plugins/grupo-backup.js). Whoever may take a group's backup asks once, and
//   gets it by private every week for as long as they still may: asked of WhatsApp each time, as the command does.
// - The parting one. When the bot goes from a group, on its owner's word (.leave) or taken out of it, whoever could
//   take its backup is left with it, by private. From then on there's nobody to ask it of: what the bot kept of the
//   group stays in the database of whoever hosts it, and the group's own people have no way to it.
// Neither waits on what the bot's owner switched in the group (silent, banned, the command blocked there), nor on the
// bot being switched off in it: they say nothing in the group, and what the bot keeps of a group is its own people's
// to take.
import { db } from "../database-functions.js";
import { enviarBackup, hayAlgoDe, quienPuede, quienesPueden } from "./backup-grupo.js";
import { copiaDeEstaConexion, metadataAlDia, ultimaCopia } from "./cache-grupos.js";
import { conexion } from "./conexion.js";
import { buscarEnGrupo, identidadDelGrupo } from "./identidad.js";
import { sinMenciones } from "./menciones.js";
import { DIA_MS } from "./tiempo.js";

export const COPIAS_GRUPO = {
  CADA_MS: 7 * DIA_MS, // from a weekly copy to the next
  REINTENTO_MS: DIA_MS, // after one that didn't go out: WhatsApp didn't say who's who in the group, or the send failed
  FALLOS: 7, // that many in a row and it's given up: a week of tries
  POR_PASADA: 3, // weekly copies in one pass of the scheduled tasks; the rest wait for the next one, 5 minutes later
  DESPEDIDA_MS: DIA_MS, // one parting copy per group in this long
};

const SEMANAL = (grupo, peso) =>
  `🗄️ Backup de *${grupo}* (${peso}), el de esta semana.\n\nEs todo lo que guardo de ese grupo, y nada de ningún otro. Cuidalo: tiene datos de toda la gente del grupo.\n\nPara volver el grupo a como está ahora, respondé a este archivo con *.restaurargrupo*. Te lo mando una vez por semana: con *.backupgrupo semanal off* dejo de hacerlo.`;
const DESPEDIDA = (grupo, peso) =>
  `🗄️ Ya no estoy en *${grupo}*, y te dejo su backup (${peso}): todo lo que guardo de ese grupo, y nada de ningún otro. Cuidalo: tiene datos de toda la gente del grupo.\n\nSi vuelvo a ese grupo, respondé a este archivo con *.restaurargrupo* y lo dejo como está ahora. Y sin volver, con eso mismo te digo en qué otro grupo tuyo lo podés cargar.`;

// ---------- the weekly one ----------

// quien is { lid, jid } as a message brings them (m.sender, m.senderJid): a LID, with or without their number, or the
// number alone, as both. A row is theirs under the id it was asked with, under their number if that's all it was asked
// with, and, for whoever comes with the number alone, the one that has it.
const SUYA = `(usuario IN (@lid, @jid) OR (@jid <> '' AND @lid = @jid AND jid = @jid))`;
const ids = (quien) => ({ lid: quien?.lid || quien?.jid || "", jid: quien?.jid || "" });

// From now on, the group's backup to whoever asks, once a week. Asked again by whoever already gets it, nothing
// changes: the next one is due when it was. Returns when that is.
export function pedirSemanal(chat, quien, ahora = Date.now()) {
  const suyo = { chat, ...ids(quien) };
  if (!suyo.lid) throw new Error("no sé quién lo pide");
  return db.transaction(() => {
    const antes = db.prepare(`SELECT MIN(desde) AS desde, MIN(proximo) AS proximo FROM backups_semanales WHERE chat = @chat AND ${SUYA}`).get(suyo);
    db.prepare(`DELETE FROM backups_semanales WHERE chat = @chat AND ${SUYA}`).run(suyo);
    const proximo = antes?.proximo ?? ahora + COPIAS_GRUPO.CADA_MS;
    db.prepare(`INSERT INTO backups_semanales (chat, usuario, jid, desde, proximo) VALUES (?, ?, ?, ?, ?)`).run(chat, suyo.lid, suyo.jid, antes?.desde ?? ahora, proximo);
    return proximo;
  })();
}

// When someone's next weekly copy of a group is due, or null if they don't get one.
export const proximoSemanal = (chat, quien) => db.prepare(`SELECT MIN(proximo) AS proximo FROM backups_semanales WHERE chat = @chat AND ${SUYA}`).get({ chat, ...ids(quien) })?.proximo ?? null;

// The groups someone gets a weekly copy of: [{ chat, proximo }], the next one due first.
export const semanalesDe = (quien) => db.prepare(`SELECT chat, MIN(proximo) AS proximo FROM backups_semanales WHERE ${SUYA} GROUP BY chat ORDER BY proximo, chat`).all(ids(quien));

// No more weekly copies of a group for someone, or of any group without one. Returns how many groups that was.
export function dejarSemanal(quien, chat = null) {
  const suyo = ids(quien);
  if (chat) return db.prepare(`DELETE FROM backups_semanales WHERE chat = @chat AND ${SUYA}`).run({ chat, ...suyo }).changes > 0 ? 1 : 0;
  const cuantos = semanalesDe(quien).length;
  db.prepare(`DELETE FROM backups_semanales WHERE ${SUYA}`).run(suyo);
  return cuantos;
}

// Nobody gets a group's weekly copy any more: the bot is out of it (lib/participantes.js). Not when it's about to go
// (.leave): if it then doesn't, they go on.
export const olvidarSemanales = (chat) => db.prepare(`DELETE FROM backups_semanales WHERE chat = ?`).run(chat).changes;

const borrar = (fila) => db.prepare(`DELETE FROM backups_semanales WHERE chat = ? AND usuario = ?`).run(fila.chat, fila.usuario);
// The group's name for a notice with no list of it at hand: the last one the bot had, or nothing.
const nombreConocido = (chat) => sinMenciones(ultimaCopia(chat)?.subject || conexion.client?.chats?.[chat]?.subject || "");

// The private chat of whoever a row is of: the one of who the group lists them as today (their number as WhatsApp
// says it is now, or their LID) and, for whoever it no longer lists, their LID. Never a number on the row's word: by
// now it may be someone else's, and what goes there is a group's backup, or its name.
function chatDe(fila, participants = null) {
  const { lid, jid } = identidadDelGrupo(buscarEnGrupo(participants, { lid: fila.usuario, jid: fila.jid || null }) || {});
  return jid || lid || (fila.usuario.endsWith("@lid") ? fila.usuario : null);
}
// A notice to whoever was getting the copies: one that doesn't go out changes nothing.
async function avisar(client, chat, texto) {
  if (!chat) return;
  try {
    await client.sendText(chat, texto);
  } catch (e) {
    console.error("[backup semanal] no pude avisarle a", chat, e?.message || e);
  }
}

// One that didn't go out waits a day, and after a week of those it's given up: the bot may be out of the group, with
// no notice of it having reached it.
async function fallo(client, fila, ahora) {
  if (fila.fallos + 1 < COPIAS_GRUPO.FALLOS) {
    db.prepare(`UPDATE backups_semanales SET fallos = fallos + 1, proximo = ? WHERE chat = ? AND usuario = ?`).run(ahora + COPIAS_GRUPO.REINTENTO_MS, fila.chat, fila.usuario);
    return;
  }
  borrar(fila);
  const grupo = nombreConocido(fila.chat);
  await avisar(client, chatDe(fila), `🗄️ Dejé de mandarte el backup semanal de ${grupo ? `*${grupo}*` : "un grupo"}: hace una semana que no puedo. Puede que ya no esté en ese grupo.`);
}

async function mandarSemanal(client, fila, ahora) {
  const metadata = await metadataAlDia(client, fila.chat);
  // WhatsApp didn't say who's who there: no reason to send it to whoever asked back then, nor to take it from them.
  if (!metadata?.participants?.length) return fallo(client, fila, ahora);
  const { puede, hayCreador } = quienPuede(metadata.participants, { lid: fila.usuario, jid: fila.jid || null }, client);
  const suChat = chatDe(fila, metadata.participants);
  const grupo = sinMenciones(metadata.subject || "") || fila.chat;
  if (!puede) {
    borrar(fila);
    return avisar(client, suChat, `🗄️ Dejé de mandarte el backup semanal de *${grupo}*: el backup de ese grupo lo pide ${hayCreador ? "quien lo creó" : "cualquiera de sus admins de WhatsApp"}.`);
  }
  try {
    await enviarBackup(client, suChat, fila.chat, { nombre: metadata.subject || "", pidio: fila.usuario, ahora, decir: SEMANAL });
  } catch (e) {
    console.error("[backup semanal] no pude mandar el de", fila.chat, e?.message || e);
    return fallo(client, fila, ahora);
  }
  db.prepare(`UPDATE backups_semanales SET proximo = ?, fallos = 0 WHERE chat = ? AND usuario = ?`).run(ahora + COPIAS_GRUPO.CADA_MS, fila.chat, fila.usuario);
}

// Runs every 5 minutes from tareas-programadas.js: the weekly copies that are due, the one that waited longest first.
// One that throws takes only itself down, and waits as one that didn't go out.
export async function chequearCopiasSemanales(client = conexion.client, ahora = Date.now()) {
  const tocan = db.prepare(`SELECT * FROM backups_semanales WHERE proximo <= ? ORDER BY proximo, chat, usuario LIMIT ?`).all(ahora, COPIAS_GRUPO.POR_PASADA);
  for (const fila of tocan) {
    try {
      await mandarSemanal(client, fila, ahora);
    } catch (e) {
      console.error("[backup semanal] ERROR con el de", fila.chat, e);
      await fallo(client, fila, ahora).catch(() => {});
    }
  }
  return tocan.length;
}

// ---------- the parting one ----------

// chat -> when its parting copy went out, or is being seen to: .leave leaves it before going, and the notice of the
// bot being out of the group comes right after; and whoever takes the bot out and puts it back in doesn't get to fill
// someone's chat with files.
const despedidas = new Map();
// For the tests.
export const olvidarDespedidas = () => despedidas.clear();

// The bot is out of the group, or about to be: each one who could take its backup gets it by private. metadata: the
// group as WhatsApp gave it right now, for whoever could still ask (.leave); with none, the group as of its last
// change (copiaDeEstaConexion), and without that one, nobody: who could take it back then may not be who can now.
// Nothing of a group nobody wrote in. Returns how many went out; it doesn't throw.
export async function despedirse(client, chat, { metadata = null, ahora = Date.now() } = {}) {
  for (const [otro, cuando] of despedidas) if (ahora - cuando >= COPIAS_GRUPO.DESPEDIDA_MS) despedidas.delete(otro);
  if (despedidas.has(chat)) return 0;
  // Its turn, taken before anything waits: told twice at once that the bot is out of the group, it's left once.
  despedidas.set(chat, ahora);
  let mandadas = 0;
  try {
    // Asked for before anything else waits, too: see copiaDeEstaConexion.
    const grupo = metadata?.participants?.length ? metadata : await copiaDeEstaConexion(chat);
    const quienes = hayAlgoDe(chat) ? quienesPueden(grupo?.participants, client) : [];
    for (const persona of quienes) {
      const { lid, jid } = identidadDelGrupo(persona);
      // Listed with no id of a person's (nothing WhatsApp sends, as far as it's been seen): no file is made for nobody.
      if (!jid && !lid) continue;
      try {
        await enviarBackup(client, jid || lid, chat, { nombre: grupo.subject || "", ahora, decir: DESPEDIDA });
        mandadas++;
      } catch (e) {
        console.error("[backup de despedida] no pude mandar el de", chat, e?.message || e);
      }
    }
  } catch (e) {
    console.error("[backup de despedida] ERROR con", chat, e);
  }
  // With none gone out, the next time the bot is out of the group it's tried again.
  if (!mandadas) despedidas.delete(chat);
  return mandadas;
}
