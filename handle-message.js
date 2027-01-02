import { crearDespachador, todosLlevan, CORTAR, cortarTras } from "#core";
import { crearTransporte } from "#core/whatsapp/transporte";
import { elegirAlAzar } from "./lib/azar.js";
import { initDataDB, getUser, getChat, getBotSettings, updateUser, syncUserInfo, isCommandBlacklisted } from "./database-functions.js";
import { POLITICAS } from "./lib/politicas.js";
import { parsearComando } from "./lib/comandos.js";
import { permisosDe } from "./lib/roles.js";
import { metadataDe } from "./lib/cache-grupos.js";
import { atrasoDeLlegada } from "./lib/tiempo.js";
import { registrarUso } from "./lib/usos.js";
import { descontarComando } from "./lib/canal.js";
import { identidadesDe, esOwnerConfirmado } from "./lib/identidad.js";
import { anotarPresencia, anotarCierreDe } from "./lib/inactivos.js";
import { guardarAtrasado, aplicarAMemoria } from "./lib/memoria-corta.js";
import txt from "./lib/strings.js";
import { cargados } from "./lib/plugins-cargados.js";
import { piezaDe } from "./lib/antiflood.js";
import { comandosParecidos, bloqueadosEn, MENU } from "./lib/menu.js";
import { fueraDelGrupo, silenciosaEn } from "./lib/apagado.js";
import { conPermisoDeEnvio, comoRespuestaAComando } from "./lib/envios.js";
import { tocaSaludar, RESPUESTAS_SALUDO } from "./lib/saludos.js";
import { pluginDeLaColmena } from "./lib/colmena-apps.js";
import { manejaAlgunGrupo } from "./lib/backup-grupo.js";

// ClaudIA, built on the engine (crearDespachador, core/despachador.js): what each message goes through here, between the
// engine's stages, in the order written at the end of this file. A step that returns CORTAR stops the message there.

// ---------- the messages, as WhatsApp brings them ----------

// The core's (core/whatsapp/transporte.js), with ClaudIA's groups and ClaudIA's people.
const whatsapp = crearTransporte({ grupos: { metadataDe }, identidad: { identidadesDe }, owners: { esOwnerConfirmado } });

const transporte = {
  ...whatsapp.transporte,
  recibir(client, crudo) {
    // What the message is a piece of (a photo of an album, the HD copy of a photo) is in its messageContextInfo, which
    // is taken off the message right below, before any hook gets to see it (pushMessage, core/whatsapp/wa-socket.js):
    // read first, for the anti-flood, which counts an album as one message (lib/antiflood.js).
    const pieza = piezaDe(crudo.message);
    if (pieza) crudo._pieza = pieza;
    whatsapp.transporte.recibir(client, crudo);
  },
};

// The user's data, the chat's, and the bot settings, made if they don't exist yet.
function datosDe({ client, m }) {
  initDataDB(m);
  syncUserInfo(m);
  return { user: getUser(m.sender, m.chat) || { inGroup: {} }, chat: getChat(m.chat), botSettings: getBotSettings(client.user.lid) };
}

async function quienEs(c) {
  const quien = await whatsapp.quienEs(c);
  const { isOwner, isWaAdmin, participants } = quien;
  // Per-group bot roles (.adminbot / .moderador): the bot admin counts as admin and the moderator only as mod. WhatsApp
  // admins and the owner get both without needing a role.
  const { rol: rolBot, isAdmin, isMod } = permisosDe(c.m.chat, c.m.sender, { esOwner: isOwner, esAdminWhatsApp: isWaAdmin, participants });
  return { ...quien, rolBot, isAdmin, isMod };
}

// ---------- the bot switched off, banned or silent in the group ----------

// With the bot switched off in the group (.claudia off), the commands that still work: one live (not from while the
// bot was offline), that every plugin answering to it lets through (plugin.conElBotApagado: .claudia, .estado and
// .enviados).
function andaConElBotApagado(m) {
  const pedido = parsearComando(m.text);
  if (!pedido || atrasoDeLlegada(m) > 60 || m._upsertType === "append") return false;
  return todosLlevan("conElBotApagado", pedido.comando, cargados.plugins);
}

// The bot out of the group (lib/apagado.js), ahead of anything that reads or keeps the message. Switched off by its
// admins (.claudia off), only .claudia, .estado and .enviados go on, and as commands alone: no moderation, no hook, no
// greeting, nothing counted. Banned by an owner (.banchat), an owner's messages go on as always, and nobody else's: the
// moderation and the greeting used to, ahead of the ban's check further down.
// Silent in the group (.claudia mensajes off): everything is still read and kept, but nothing runs but the memory and
// .claudia's own command below — no moderation, no game, no chat, no greeting.
function siEstaEnElGrupo({ m }) {
  const fuera = fueraDelGrupo(m.chat);
  if (fuera === "apagado") {
    if (!andaConElBotApagado(m)) return CORTAR;
    m._apagado = true;
  } else if (fuera === "baneado" && !(m.fromMe || esOwnerConfirmado([m.senderJid, m.sender]))) return CORTAR;
  if (!m._apagado && silenciosaEn(m.chat)) m._silenciosa = true;
}

// A message dropped for its age: one that took more than a minute to get here, or a command from while the bot was
// offline. It's still a sign of life for .inactivos (anotarPresencia), like the cuts below, and part of what was said:
// it goes into Claudia's memory where it was said, for .resumen, unless the moderation would have deleted it
// (guardarAtrasado, lib/memoria-corta.js).
function descartar({ m }) {
  guardarAtrasado(m);
  return anotarPresencia(m, { antesDelNumero: true });
}

// ---------- who isn't listened to ----------

// Marked as read, unless the owner turned it off (.autoread). Not awaited: it's nothing the message needs, and WhatsApp
// may not answer. One that failed took the whole message with it, the moderation too, and one that took long (up to
// 60 s, Baileys's defaultQueryTimeoutMs) held up the chat's next ones.
function leer({ client, m, botSettings }) {
  if (!botSettings.autoRead || !m.message) return;
  client.readMessages([m.key]).catch((e) => console.error("[leído] no se pudo marcar como leído:", e?.message || e));
}

// Muted user. What they take back still leaves Claudia's memory: muted after writing, their deletion never got there,
// since no hook sees their messages.
// A view-once of theirs goes too, though it comes with no content (lib/vista-unica.js), and whether or not the group
// has .antivistaunica on.
function callarAlMuteado({ m, user }) {
  if (m._apagado || m._silenciosa || !user.inGroup[m.chat]?.mute || !(m.message || m.key?.isViewOnce)) return;
  anotarPresencia(m);
  try {
    aplicarAMemoria(m, { guardar: false });
  } catch (e) {
    console.error("[memoria corta] ERROR:", e); // the deletion below goes out all the same
  }
  return cortarTras(m.delete());
}

// By private, the commands that are a group's own people's (plugin.deQuienManejaUnGrupo: .backupgrupo and
// .restaurargrupo, what the bot keeps of their group) aren't the bot's owner's to close for whoever runs one: not with
// the privates closed (.antiprivado), not for someone banned from the bot (.banuser), not in a private chat banned
// (.banchat). Whether this message is one of those, from someone who may take the backup of some group the bot is in
// (manejaAlgunGrupo, lib/backup-grupo.js): for anyone else, and for any other command, each switch stands as it is.
// Asked only where a switch would stop it, and once.
async function pasaPorSuGrupo(c) {
  const { client, m } = c;
  c.porSuGrupo ??= (async () => {
    const pedido = m.isGroup ? null : parsearComando(m.text);
    return Boolean(pedido) && todosLlevan("deQuienManejaUnGrupo", pedido.comando, cargados.plugins) && manejaAlgunGrupo(client, { lid: m.sender, jid: m.senderJid || null });
  })();
  return c.porSuGrupo;
}
const salvoPorSuGrupo = (c, siNo = () => CORTAR) => pasaPorSuGrupo(c).then((pasa) => (pasa ? undefined : siNo()));

// Bail out on baileys messages to avoid clashing with the bot's own.
const losDeBaileys = ({ m }) => (m.isBaileys ? CORTAR : undefined);

// antiPrivate. What gets past it goes on as a command alone: no hook sees it, as none saw anything of theirs.
function privadosCerrados(c) {
  const { m, botSettings, isOwner } = c;
  if (!botSettings.antiPrivate || m.isGroup || isOwner || m.senderJid === "18002428478@s.whatsapp.net") return;
  return pasaPorSuGrupo(c).then((pasa) => {
    if (!pasa) return CORTAR;
    m._soloComando = true;
  });
}

// ---------- once the moderation has had its say ----------

// Whoever wrote, wrote: what the moderation deleted (a banned link, too many mentions) is a sign of life for .inactivos
// all the same, though no counter counts it (anotarPresencia). Someone warned who answered "acá estoy" with a link
// stayed warned, and could be removed.
function presenciaDeLoBorrado({ m }) {
  if (m.moderado) anotarPresencia(m);
}

// A view-once the bot got without its content (lib/vista-unica.js) came this far for the moderation alone: there's
// nothing in it to greet, count, remember or run.
const sinContenido = ({ m }) => (!m.message && !m.messageStubType ? CORTAR : undefined);

// The greeting back to a hello that breaks a silence, with its rules in lib/saludos.js. Turned off per group with
// .saludos (or .modo compraventa). Once the moderation has had its say, and still ahead of the other hooks (Claudia's
// chat among them): ahead of the moderation, a spam with a link got a greeting quoting it, with the deleted link in
// sight, and so did whoever the blacklist was about to remove.
function saludar({ client, m, text, chat }) {
  if (m.moderado || m._apagado || m._silenciosa) return;
  if (!m.isGroup || chat.saludos === 0) return;
  if (!tocaSaludar(m.chat, text)) return;
  // Quoting whoever said hello. Not awaited: it waits its turn (lib/envios.js), and the hooks after it shouldn't wait
  // for a greeting.
  client.sendMessage(m.chat, { text: elegirAlAzar(RESPUESTAS_SALUDO) }, { quoted: m }).catch(console.error);
}

// With the bot switched off in the group, or for what gets past the closed privates, a command alone: no hook sees it.
// Silent, only the memory's own.
const hooksDe = ({ m }, hooks) => (m._apagado || m._soloComando ? [] : m._silenciosa ? hooks.filter((p) => p.trasModeracion) : hooks);

// ---------- the command ----------

const chatBaneado = (c) => (c.chat.isBanned && !c.isOwner ? salvoPorSuGrupo(c) : undefined);

// Silent in the group: no command runs there but .claudia's own (above all, `mensajes on` to come back).
const pluginsPara = ({ m }, plugins) => (m._silenciosa ? plugins.filter((plugin) => plugin.cmd?.includes("claudia")) : plugins);

// Admin mode: the bot is for the owner, the admins and the mods, but for the commands that stay outside it
// (plugin.fueraDelModoAdmin, when every plugin that answers says so). .notagall and .sitagall are a preference about
// oneself: with the mode on, nobody else could get out of the calls to everyone, nor back in.
const modoAdmin = ({ m, chat, isOwner, isMod, command }) => (chat.adminMode && !isOwner && !isMod && m.isGroup && !todosLlevan("fueraDelModoAdmin", command, cargados.plugins) ? CORTAR : undefined);

// user banned from the bot
function usuarioBaneado(c) {
  const { client, m, user } = c;
  if (!user.banned) return;
  return salvoPorSuGrupo(c, () => {
    if (Date.now() - user.lastmining >= 3600000) {
      client.sendMessage(m.chat, { text: "🚫ESTÁS BANEADO(A)🚫", mentions: [m.sender] }, { quoted: m });
      updateUser(m.sender, { lastmining: Date.now() });
    }
    return CORTAR;
  });
}

// Group blacklist mode (.blon + .bladd): blocked commands run for nobody except the owner.
// Not with the bot switched off: .bladd claudia would leave nobody able to switch it back on.
const comandoBloqueado = ({ m, chat, isOwner, command }) => (chat.blacklistMode && !isOwner && !m._apagado && isCommandBlacklisted(m.chat, command) ? cortarTras(m.react("🔒")) : undefined);

// A name that looks like a command, after "." or "/", that no plugin declares: with the commands most like it that
// whoever wrote can use there (lib/menu.js). A search that fails takes only itself down: the answer goes as before.
function noExiste({ client, m, chat, command, usedPrefix, isBotAdmin, isOwner, isAdmin, isMod }) {
  let parecidos = [];
  try {
    const bloqueados = bloqueadosEn(m.chat, { isGroup: m.isGroup, datosChat: chat });
    parecidos = comandosParecidos(command, { usedPrefix, isGroup: m.isGroup, datosChat: chat, isBotAdmin, isOwner, isAdmin, isMod, bloqueados, cuantos: MENU.PARECIDOS_SI_NO_EXISTE });
  } catch (e) {
    console.error("[comandos parecidos] ERROR:", e);
  }
  return client.sendText(m.chat, txt.noCommandMatch(command, parecidos), m);
}

// The use is counted here, once (lib/usos.js). The bot's channel goes by the same ones, where it shows once every so
// many (.mostrarcanal cada 3, lib/canal.js).
function contarUso({ m, command }) {
  if (m._apagado) return;
  registrarUso(m.chat, command);
  descontarComando(m.chat);
}

// With the bot switched off, what the command and its notices send goes out with the permit (lib/envios.js). And all of
// it answers the command: where the owner switched it on, it carries the bot's channel (lib/canal.js).
const envolver = ({ m }, hacer) => comoRespuestaAComando(() => (m._apagado || m._silenciosa ? conPermisoDeEnvio(m.chat, hacer) : hacer()));

// ---------- all together ----------

const atender = crearDespachador({
  registro: cargados,
  transporte,
  datosDe,
  quienEs,
  pasos: {
    // A group closed or opened: .inactivos doesn't count the time it was closed. Ahead of the cut for age, with the
    // time it happened: a notice from while the bot was offline arrives late.
    alLlegar: [siEstaEnElGrupo, ({ m }) => void anotarCierreDe(m)],
    conDatos: [leer, callarAlMuteado],
    conPermisos: [losDeBaileys, privadosCerrados],
    trasModeracion: [presenciaDeLoBorrado, sinContenido, saludar],
    antesDelComando: [chatBaneado],
    conComando: [modoAdmin, usuarioBaneado, comandoBloqueado],
  },
  hooksDe,
  // A command of an app of the hive that this install's owner approved (lib/colmena-apps.js): it runs on the hive's
  // server, and goes through the same checks as a plugin's would.
  buscarAfuera: ({ command }) => pluginDeLaColmena(command),
  pluginsPara,
  politicas: POLITICAS,
  textos: txt,
  al: { descartar, noExiste, correr: contarUso },
  envolver,
});

// Handles an incoming message, as main.js hands it over.
export async function handleMessage(nMsg) {
  return atender(this, nMsg);
}
