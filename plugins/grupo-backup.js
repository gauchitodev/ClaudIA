import { tamano } from "../lib/backup.js";
import { enviarBackup, quienPuede } from "../lib/backup-grupo.js";
import { guardarVarios, metadataAlDia } from "../lib/cache-grupos.js";
import { sinMenciones } from "../lib/menciones.js";

// .backupgrupo: a file with everything the bot keeps of a group and nothing of any other (lib/backup-grupo.js), by
// private to whoever asked.
//   In a group: that group's.
//   By private: one for each group the bot is in that they may ask it of.
// It's the group's creator's, by what WhatsApp says of the group, and with the creator gone (or the group made by the
// bot's own account), any of its admins' (quienPuede). No flag of the dispatcher's (onlyAdmin, onlyOwner) asks that: the bot's owner and the bot's own admins
// (.adminbot) pass those, and neither is who runs the group. So the owner of the bot gets the same answer as anyone
// else: theirs is .backup, the whole database's.
const plugin = {};
plugin.cmd = ["backupgrupo"];

const SOLO_CREADOR = "🗄️ El backup de este grupo lo pide quien lo creó.";
const SOLO_ADMINS = "🗄️ El backup de este grupo lo pide cualquiera de sus admins de WhatsApp.";
const SIN_LISTA = "❌ No pude preguntarle a WhatsApp quién creó este grupo. Probá de nuevo en un rato.";
const NINGUNO = "🗄️ No estoy en ningún grupo que hayas creado. El backup de un grupo lo pide quien lo creó o, si ya no está en el grupo, cualquiera de sus admins de WhatsApp.";

// What's being made and sent right now, by where it was asked: a big group's file takes a while to go up, and asked
// again meanwhile it was made and sent twice.
const enCurso = new Set();

async function deEsteGrupo(m, client, quien, responder) {
  // Asked of WhatsApp now, and not the list handle-message had: who created the group, or who's an admin of it, is
  // all that stands between someone and everything of the group.
  const metadata = await metadataAlDia(client, m.chat);
  // WhatsApp didn't answer: that isn't a group without its creator, and the list the bot had at hand may be from
  // before whoever asks stopped being who they were there.
  if (!metadata?.participants?.length) return responder(SIN_LISTA);
  const { puede, hayCreador } = quienPuede(metadata.participants, quien, client);
  if (!puede) return responder(hayCreador ? SOLO_CREADOR : SOLO_ADMINS);
  try {
    const copia = await enviarBackup(client, m.senderJid || m.sender, m.chat, { nombre: metadata.subject || "", pidio: m.sender });
    return responder(`🗄️ Listo: te mandé por privado el backup de este grupo (${tamano(copia.bytes)}).`);
  } catch (e) {
    console.error("[backupgrupo] no pude mandar el backup de", m.chat, e);
    return responder("❌ No pude mandarte el backup por privado. Probá de nuevo en un rato.");
  }
}

async function deSusGrupos(m, client, quien, responder) {
  let todos = null;
  try {
    const pedida = Date.now();
    todos = await client.groupFetchAllParticipating();
    guardarVarios(client, todos, pedida);
  } catch (e) {
    console.error("[backupgrupo] no pude pedir los grupos:", e?.message || e);
  }
  if (!todos) return responder("❌ No pude pedirle a WhatsApp los grupos en los que estoy. Probá de nuevo en un rato.");
  const suyos = Object.entries(todos)
    .filter(([, grupo]) => quienPuede(grupo?.participants, quien, client).puede)
    .map(([chat, grupo]) => ({ chat, nombre: grupo?.subject || "" }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es") || a.chat.localeCompare(b.chat));
  if (!suyos.length) return responder(NINGUNO);
  const fallaron = [];
  for (const { chat, nombre } of suyos) {
    try {
      await enviarBackup(client, m.chat, chat, { nombre, pidio: m.sender });
    } catch (e) {
      console.error("[backupgrupo] no pude mandar el backup de", chat, e);
      fallaron.push(`*${sinMenciones(nombre) || chat}*`);
    }
  }
  if (!fallaron.length) return null;
  return responder(`❌ No pude mandarte el backup de ${fallaron.join(", ")}. Probá de nuevo en un rato.`);
}

plugin.run = async (m, { client }) => {
  const responder = (texto) => client.sendText(m.chat, texto, m);
  // As the message brings them (quienPuede).
  const quien = { lid: m.sender, jid: m.senderJid || null };
  const clave = m.isGroup ? m.chat : `privado de ${m.sender}`;
  if (enCurso.has(clave)) return responder("🗄️ Ya lo estoy mandando: esperá a que llegue.");
  enCurso.add(clave);
  try {
    return await (m.isGroup ? deEsteGrupo(m, client, quien, responder) : deSusGrupos(m, client, quien, responder));
  } finally {
    enCurso.delete(clave);
  }
};

export default plugin;
