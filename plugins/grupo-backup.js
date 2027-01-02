import { tamano } from "../lib/backup.js";
import { enviarBackup, quienPuede } from "../lib/backup-grupo.js";
import { guardarVarios, metadataAlDia, nombreDeGrupo } from "../lib/cache-grupos.js";
import { leerInterruptor, limpiarNombre } from "../lib/comandos.js";
import { dejarSemanal, pedirSemanal, proximoSemanal, semanalesDe } from "../lib/copias-grupo.js";
import { sinMenciones } from "../lib/menciones.js";
import { elDia } from "../lib/tiempo.js";

// .backupgrupo: a file with everything the bot keeps of a group and nothing of any other (lib/backup-grupo.js), by
// private to whoever asked.
//   In a group: that group's.
//   By private: one for each group the bot is in that they may ask it of.
//   .backupgrupo semanal on|off: the same, once a week without asking again (lib/copias-grupo.js): in a group, that
//     group's; by private, each of theirs. Alone, it says which ones they get.
// It's the group's creator's, by what WhatsApp says of the group, and with the creator gone (or the group made by the
// bot's own account), any of its admins' (quienPuede). No flag of the dispatcher's (onlyAdmin, onlyOwner) asks that:
// the bot's owner and the bot's own admins (.adminbot) pass those, and neither is who runs the group. So the owner of
// the bot gets the same answer as anyone else: theirs is .backup, the whole database's.
const plugin = {};
plugin.cmd = ["backupgrupo"];
// By private it isn't the bot's owner's to close for whoever runs a group (handle-message.js): not with the privates
// closed (.antiprivado), nor for someone banned from the bot.
plugin.deQuienManejaUnGrupo = true;
plugin.menu = { tema: "admins", uso: ".backupgrupo", emoji: "🗄️", hace: "Solo quien creó el grupo (si ya no está, cualquiera de sus admins): te manda por privado un archivo con todo lo que el bot guarda de este grupo, y nada de ningún otro. Por privado, uno por cada grupo tuyo. Con .backupgrupo semanal on te lo manda solo todas las semanas, y con off deja de hacerlo." };

const SOLO_CREADOR = "🗄️ El backup de este grupo lo pide quien lo creó.";
const SOLO_ADMINS = "🗄️ El backup de este grupo lo pide cualquiera de sus admins de WhatsApp.";
const SIN_LISTA = "❌ No pude preguntarle a WhatsApp quién creó este grupo. Probá de nuevo en un rato.";
const SIN_GRUPOS = "❌ No pude pedirle a WhatsApp los grupos en los que estoy. Probá de nuevo en un rato.";
const NINGUNO = "🗄️ No estoy en ningún grupo que hayas creado. El backup de un grupo lo pide quien lo creó o, si ya no está en el grupo, cualquiera de sus admins de WhatsApp.";

// What's being made and sent right now, by where it was asked: a big group's file takes a while to go up, and asked
// again meanwhile it was made and sent twice.
const enCurso = new Set();

// The bot's own brake, the same for whoever asks: how many times one person has backups made by asking, or the weekly
// one set up, in how long. Nothing else holds it back: being banned from the bot doesn't stop this command
// (handle-message.js).
export const BACKUP_GRUPO_PEDIDOS = { VECES: 6, EN_MS: 60 * 60 * 1000 };
const pedidos = new Map(); // who -> when each of theirs was
const avisados = new Set(); // who was told they're over it: said once, not with every ask
// The clock, swappable by the tests.
export const _dep = { ahora: () => Date.now() };
// For the tests: as when the process starts.
export function _olvidar() {
  enCurso.clear();
  pedidos.clear();
  avisados.clear();
}

// Whether someone is over the brake. Whatever is older than it counts is forgotten, of everyone.
function pasado(quien, ahora) {
  for (const [de, cuando] of pedidos) {
    const quedan = cuando.filter((t) => ahora - t < BACKUP_GRUPO_PEDIDOS.EN_MS);
    if (quedan.length) pedidos.set(de, quedan);
    else pedidos.delete(de);
    if (quedan.length < BACKUP_GRUPO_PEDIDOS.VECES) avisados.delete(de);
  }
  return (pedidos.get(quien)?.length || 0) >= BACKUP_GRUPO_PEDIDOS.VECES;
}
// One more of theirs: counted when it's about to be done, not when the ask is turned away.
const contar = (quien) => pedidos.set(quien, [...(pedidos.get(quien) || []), _dep.ahora()]);

async function deEsteGrupo(m, client, quien, responder) {
  // Asked of WhatsApp now, and not the list handle-message had: who created the group, or who's an admin of it, is
  // all that stands between someone and everything of the group.
  const metadata = await metadataAlDia(client, m.chat);
  // WhatsApp didn't answer: that isn't a group without its creator, and the list the bot had at hand may be from
  // before whoever asks stopped being who they were there.
  if (!metadata?.participants?.length) return responder(SIN_LISTA);
  const { puede, hayCreador } = quienPuede(metadata.participants, quien, client);
  if (!puede) return responder(hayCreador ? SOLO_CREADOR : SOLO_ADMINS);
  contar(m.sender);
  try {
    const copia = await enviarBackup(client, m.senderJid || m.sender, m.chat, { nombre: metadata.subject || "", pidio: m.sender });
    return responder(`🗄️ Listo: te mandé por privado el backup de este grupo (${tamano(copia.bytes)}).`);
  } catch (e) {
    console.error("[backupgrupo] no pude mandar el backup de", m.chat, e);
    return responder("❌ No pude mandarte el backup por privado. Probá de nuevo en un rato.");
  }
}

// Every group the bot is in, as WhatsApp gives them now, or null if it doesn't.
async function todosLosGrupos(client) {
  try {
    const pedida = Date.now();
    const todos = await client.groupFetchAllParticipating();
    guardarVarios(client, todos, pedida);
    return todos || null;
  } catch (e) {
    console.error("[backupgrupo] no pude pedir los grupos:", e?.message || e);
    return null;
  }
}
// Of those, the ones whoever asks may take the backup of, by name.
const susGrupos = (todos, quien, client) =>
  Object.entries(todos)
    .filter(([, grupo]) => quienPuede(grupo?.participants, quien, client).puede)
    .map(([chat, grupo]) => ({ chat, nombre: grupo?.subject || "" }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es") || a.chat.localeCompare(b.chat));

async function deSusGrupos(m, client, quien, responder) {
  const todos = await todosLosGrupos(client);
  if (!todos) return responder(SIN_GRUPOS);
  const suyos = susGrupos(todos, quien, client);
  if (!suyos.length) return responder(NINGUNO);
  contar(m.sender);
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

// ---------- once a week ----------

const SEMANAL_COMO = "🗄️ Va así: *.backupgrupo semanal on* para que te lo mande por privado una vez por semana, y *.backupgrupo semanal off* para que deje de hacerlo.";
// One that's due, or was while the bot couldn't send it, goes out with the next pass (lib/tareas-programadas.js).
const elProximo = (cuando) => `el próximo, ${cuando <= _dep.ahora() ? "en un rato" : elDia(cuando, _dep.ahora())}`;

async function semanalDeEsteGrupo(m, client, quien, responder, prender) {
  if (prender === false) return responder(dejarSemanal(quien, m.chat) ? "🗄️ Listo: ya no te mando el backup de este grupo todas las semanas." : "🗄️ No te estaba mandando el backup semanal de este grupo.");
  if (prender === undefined) {
    const proximo = proximoSemanal(m.chat, quien);
    return responder(proximo ? `🗄️ Te mando por privado el backup de este grupo una vez por semana: ${elProximo(proximo)}. Con *.backupgrupo semanal off* dejo de hacerlo.` : `🗄️ No te estoy mandando el backup semanal de este grupo. ${SEMANAL_COMO}`);
  }
  // Asked of WhatsApp now, as the backup itself is (deEsteGrupo).
  const metadata = await metadataAlDia(client, m.chat);
  if (!metadata?.participants?.length) return responder(SIN_LISTA);
  const { puede, hayCreador } = quienPuede(metadata.participants, quien, client);
  if (!puede) return responder(hayCreador ? SOLO_CREADOR : SOLO_ADMINS);
  contar(m.sender);
  const proximo = pedirSemanal(m.chat, quien, _dep.ahora());
  return responder(`🗄️ Listo: una vez por semana te mando por privado el backup de este grupo, mientras lo puedas pedir: ${elProximo(proximo)}. Con *.backupgrupo semanal off* dejo de hacerlo.`);
}

async function semanalDeSusGrupos(m, client, quien, responder, prender) {
  if (prender === false) return responder(dejarSemanal(quien) ? "🗄️ Listo: ya no te mando el backup de ningún grupo todas las semanas." : "🗄️ No te estaba mandando el backup semanal de ningún grupo.");
  const lineas = (grupos) => grupos.map(({ nombre, chat, proximo }) => `• *${sinMenciones(nombre) || chat}*: ${elProximo(proximo)}`);
  if (prender === undefined) {
    const suyos = [];
    for (const { chat, proximo } of semanalesDe(quien)) suyos.push({ chat, proximo, nombre: await nombreDeGrupo(client, chat) });
    if (!suyos.length) return responder(`🗄️ No te estoy mandando el backup semanal de ningún grupo. ${SEMANAL_COMO}`);
    return responder(["🗄️ Una vez por semana te mando por acá el backup de:", ...lineas(suyos), "", "Con *.backupgrupo semanal off* dejo de hacerlo."].join("\n"));
  }
  const todos = await todosLosGrupos(client);
  if (!todos) return responder(SIN_GRUPOS);
  const suyos = susGrupos(todos, quien, client);
  if (!suyos.length) return responder(NINGUNO);
  contar(m.sender);
  for (const grupo of suyos) grupo.proximo = pedirSemanal(grupo.chat, quien, _dep.ahora());
  return responder(["🗄️ Listo: una vez por semana te mando por acá el backup de cada grupo tuyo, mientras lo puedas pedir:", ...lineas(suyos), "", "Con *.backupgrupo semanal off* dejo de hacerlo."].join("\n"));
}

plugin.run = async (m, { client, args = [] }) => {
  const responder = (texto) => client.sendText(m.chat, texto, m);
  // As the message brings them (quienPuede).
  const quien = { lid: m.sender, jid: m.senderJid || null };
  const semanal = limpiarNombre(args[0] || "") === "semanal" ? (m.isGroup ? semanalDeEsteGrupo : semanalDeSusGrupos) : null;
  // on, off (as every switch reads them, lib/comandos.js) or nothing, which asks how it is.
  const prender = semanal && args[1] ? leerInterruptor(args[1]) : undefined;
  if (prender === null) return responder(SEMANAL_COMO);
  // How the weekly one is, and no more of it, ask nothing of WhatsApp and make nothing: they aren't held back.
  if (semanal && !prender) return semanal(m, client, quien, responder, prender);
  const clave = m.isGroup ? m.chat : `privado de ${m.sender}`;
  if (!semanal && enCurso.has(clave)) return responder("🗄️ Ya lo estoy mandando: esperá a que llegue.");
  if (pasado(m.sender, _dep.ahora())) {
    if (avisados.has(m.sender)) return null;
    avisados.add(m.sender);
    return responder("🗄️ Ya me pediste esto varias veces en la última hora. Probá de nuevo más tarde.");
  }
  if (semanal) return semanal(m, client, quien, responder, true);
  enCurso.add(clave);
  try {
    return await (m.isGroup ? deEsteGrupo(m, client, quien, responder) : deSusGrupos(m, client, quien, responder));
  } finally {
    enCurso.delete(clave);
  }
};

export default plugin;
