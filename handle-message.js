import { smsg, desenvolverStickerConSonido } from "./lib/wa-socket.js";
import { elegirAlAzar } from "./lib/azar.js";
import { initDataDB, getUser, getChat, getBotSettings, updateUser, syncUserInfo, isCommandBlacklisted } from "./database-functions.js";
import { juegosAbiertos, enHorarioDeJuegos, mensajeJuegosCerrados, correspondeAvisar } from "./lib/horario-juegos.js";
import { juegoApagadoPara, correspondeAvisarApagado, textoJuegoApagado } from "./lib/juegos-apagados.js";
import { CASINO_APAGADO } from "./lib/casino.js";
import { DIVERSION_APAGADA, CONVERTIDORES_APAGADOS, COMPRAVENTA_APAGADA } from "./lib/modo.js";
import { parsearComando, pareceComando, esComando } from "./lib/comandos.js";
import { permisosDe } from "./lib/roles.js";
import { metadataDe } from "./lib/cache-grupos.js";
import { atrasoDeLlegada } from "./lib/tiempo.js";
import { registrarUso } from "./lib/usos.js";
import { descontarComando } from "./lib/canal.js";
import { hooksEnOrden } from "./load-functions.js";
import { buscarEnGrupo, identidadesDe, esOwnerConfirmado } from "./lib/identidad.js";
import { anotarPresencia, anotarCierreDe } from "./lib/inactivos.js";
import { guardarAtrasado, aplicarAMemoria } from "./lib/memoria-corta.js";
import txt from "./lib/strings.js";
import { cargados } from "./lib/plugins-cargados.js";
import { piezaDe } from "./lib/antiflood.js";
import { comandosParecidos, bloqueadosEn, MENU } from "./lib/menu.js";
import { fueraDelGrupo, silenciosaEn } from "./lib/apagado.js";
import { conPermisoDeEnvio, comoRespuestaAComando } from "./lib/envios.js";
import { tocaSaludar, RESPUESTAS_SALUDO } from "./lib/saludos.js";
import { puedeJugar, textoTope } from "./lib/tope-juegos.js";
import { puedeEmpezarPregunta, textoPausaCharla } from "./lib/charla-grupo.js";
import { pluginDeLaColmena, correEn } from "./lib/colmena-apps.js";
import { manejaAlgunGrupo } from "./lib/backup-grupo.js";

// The greeting back to a hello that breaks a silence, with its rules in lib/saludos.js. Turned off per group with
// .saludos (or .modo compraventa).
function saludar(client, m, text, chat) {
  if (!m.isGroup || chat.saludos === 0) return;
  if (!tocaSaludar(m.chat, text)) return;
  // Quoting whoever said hello. Not awaited: it waits its turn (lib/envios.js), and the hooks after it shouldn't wait
  // for a greeting.
  client.sendMessage(m.chat, { text: elegirAlAzar(RESPUESTAS_SALUDO) }, { quoted: m }).catch(console.error);
}

// A command stays outside .modoadmin when every plugin that answers to it says so: one that shares the command and
// doesn't say so isn't let through along with it.
function fueraDelModoAdmin(command) {
  const suyos = Object.values(cargados.plugins).filter((plugin) => plugin.cmd && plugin.cmd.includes(command));
  return suyos.length > 0 && suyos.every((plugin) => plugin.fueraDelModoAdmin);
}

// With the bot switched off in the group (.claudia off), the commands that still work: one live (not from while the
// bot was offline), that every plugin answering to it lets through (plugin.conElBotApagado: .claudia, .estado and
// .enviados).
function andaConElBotApagado(m) {
  const pedido = parsearComando(m.text);
  if (!pedido || atrasoDeLlegada(m) > 60 || m._upsertType === "append") return false;
  const suyos = Object.values(cargados.plugins).filter((plugin) => plugin.cmd && plugin.cmd.includes(pedido.comando));
  return suyos.length > 0 && suyos.every((plugin) => plugin.conElBotApagado);
}

// By private, the commands that are a group's own people's (plugin.deQuienManejaUnGrupo: .backupgrupo and
// .restaurargrupo, what the bot keeps of their group) aren't the bot's owner's to close for whoever runs one: not with
// the privates closed (.antiprivado), not for someone banned from the bot (.banuser), not in a private chat banned
// (.banchat). Whether this message is one of those, from someone who may take the backup of some group the bot is in
// (manejaAlgunGrupo, lib/backup-grupo.js): for anyone else, and for any other command, each switch stands as it is.
async function esDeQuienManejaUnGrupo(client, m) {
  if (m.isGroup) return false;
  const pedido = parsearComando(m.text);
  if (!pedido) return false;
  const suyos = Object.values(cargados.plugins).filter((plugin) => plugin.cmd && plugin.cmd.includes(pedido.comando));
  if (!suyos.length || !suyos.every((plugin) => plugin.deQuienManejaUnGrupo)) return false;
  return manejaAlgunGrupo(client, { lid: m.sender, jid: m.senderJid || null });
}

// Handles an incoming message from msgQueue in main.js
export async function handleMessage(nMsg) {
  if (!nMsg) return;
  desenvolverStickerConSonido(nMsg.message); // a sticker with sound, a sticker like any other from here on
  // What the message is a piece of (a photo of an album, the HD copy of a photo) is in its messageContextInfo, which
  // pushMessage takes off the message right below, before any hook gets to see it (lib/wa-socket.js): read first, for
  // the anti-flood, which counts an album as one message (lib/antiflood.js).
  const pieza = piezaDe(nMsg.message);
  if (pieza) nMsg._pieza = pieza;
  this.pushMessage(nMsg).catch(console.error);
  let m = nMsg;
  if (!m) return;

  try {
    m = smsg(this, m) || m;

    // The bot out of the group (lib/apagado.js), ahead of anything that reads or keeps the message. Switched off by
    // its admins (.claudia off), only .claudia, .estado and .enviados go on, and as commands alone: no moderation, no
    // hook, no greeting, nothing counted. Banned by an owner (.banchat), an owner's messages go on as always, and
    // nobody else's: the moderation and the greeting used to, ahead of the ban's check further down.
    const fuera = fueraDelGrupo(m.chat);
    if (fuera === "apagado") {
      if (!andaConElBotApagado(m)) return;
      m._apagado = true;
    } else if (fuera === "baneado" && !(m.fromMe || esOwnerConfirmado([m.senderJid, m.sender]))) return;
    // Silent in the group (.claudia mensajes off): everything is still read and kept, but nothing runs but the
    // memory and .claudia's own command below — no moderation, no game, no chat, no greeting.
    const silenciosa = !m._apagado && silenciosaEn(m.chat);
    if (silenciosa) m._silenciosa = true;

    // A group closed or opened: .inactivos doesn't count the time it was closed. Ahead of the cut below, with the time
    // it happened: a notice from while the bot was offline arrives late.
    anotarCierreDe(m);

    // ==========================================
    // 0. HANGOVER FILTER (ignore stale messages)
    // ==========================================
    // A message that reached the bot more than 60 seconds after it was sent is dropped (the bot was offline, or the
    // connection stalled). Measured at arrival, not now: waiting behind the rest of its batch doesn't make it stale.
    // It's still a sign of life for .inactivos (anotarPresencia), like the two cuts below, and part of what was said:
    // it goes into Claudia's memory where it was said, for .resumen, unless the moderation would have deleted it
    // (guardarAtrasado, lib/memoria-corta.js).
    if (atrasoDeLlegada(m) > 60) {
      guardarAtrasado(m);
      return anotarPresencia(m, { antesDelNumero: true });
    }

    // Keeps the bot from answering command messages from while it was offline. Into the memory, as the command it was.
    // A command as the dispatcher tells it below (lib/comandos.js): "@Juan, ¿venís?" from back then is chat.
    if (m._upsertType === "append" && esComando(m.text)) {
      guardarAtrasado(m);
      return anotarPresencia(m, { antesDelNumero: true });
    }

    // Someone who's neither a LID nor a number (Meta AI writes as …@bot) has no row to keep it under: by "" getUser
    // found someone else's, one without a number, and every answer of Meta AI went to their message count. A group
    // notice goes on without one, and without a row for anybody: Baileys keys it by whoever acted
    // (Socket/messages-recv.js), which a notice may not name (a join request names the one asking inside it), and cut
    // here, plugins/_detect-events.js didn't turn away whoever on the blacklist asked to join.
    if (!m.sender && !m.messageStubType) return;

    // initialize data if it doesn't exist yet
    initDataDB(m);
    syncUserInfo(m);

    // Fetch the user's data, the chat's, and the bot settings.
    const user = getUser(m.sender, m.chat) || { inGroup: {} };
    const chat = getChat(m.chat);
    const botSettings = getBotSettings(this.user.lid);

    // autoRead msg
    if (botSettings.autoRead && m.message) await this.readMessages([m.key]);
    // Muted user. What they take back still leaves Claudia's memory: muted after writing, their deletion never got
    // there, since no hook sees their messages.
    // A view-once of theirs goes too, though it comes with no content (lib/vista-unica.js), and whether or not the group
    // has .antivistaunica on.
    if (!m._apagado && !silenciosa && user.inGroup[m.chat]?.mute && (m.message || m.key?.isViewOnce)) {
      anotarPresencia(m);
      try {
        aplicarAMemoria(m, { guardar: false });
      } catch (e) {
        console.error("[memoria corta] ERROR:", e); // the deletion below goes out all the same
      }
      return m.delete();
    }

    // Current permissions
    const groupMetadata = (m.isGroup ? await metadataDe(this, m.chat) : {}) || {};
    const participants = (m.isGroup ? groupMetadata.participants : []) || [];
    // Whoever wrote, and the bot, by either identity (lib/identidad.js): a group that lists people by number names them
    // by it, and the message may bring their LID.
    const userSender = (m.isGroup ? identidadesDe([m.sender, m.senderJid], participants).participante : {}) || {};
    const bot = (m.isGroup ? buscarEnGrupo(participants, { lid: this.user.lid, jid: this.user.jid }) : {}) || {};
    // By the number the message brings, or by the LID WhatsApp says has an owner's number (lib/identidad.js), so the
    // owner is recognized when the message only carries their LID, and nobody else is for having the number on a row.
    const isOwner = m.fromMe || esOwnerConfirmado([m.senderJid, m.sender]);
    const isRAdmin = userSender?.admin === "superadmin" || false;
    const isWaAdmin = isRAdmin || userSender?.admin === "admin" || false;
    // Per-group bot roles (.adminbot / .moderador): the bot admin counts as admin and the moderator only as mod.
    // WhatsApp admins and the owner get both without needing a role.
    const { rol: rolBot, isAdmin, isMod } = permisosDe(m.chat, m.sender, { esOwner: isOwner, esAdminWhatsApp: isWaAdmin, participants });
    let isBotAdmin = !m.isGroup || bot?.admin || false;

    // Bail out on baileys messages to avoid clashing with the bot's own.
    if (m.isBaileys) return;

    // Whether the message gets past what the bot's owner closed because it's from whoever runs a group, about their
    // group (esDeQuienManejaUnGrupo): asked only where a switch would stop it, and once.
    let porSuGrupo;
    const pasaPorSuGrupo = async () => (porSuGrupo ??= await esDeQuienManejaUnGrupo(this, m));

    // antiPrivate. What gets past it goes on as a command alone: no hook sees it, as none saw anything of theirs.
    if (botSettings.antiPrivate && !m.isGroup && !isOwner && m.senderJid !== "18002428478@s.whatsapp.net") {
      if (!(await pasaPorSuGrupo())) return;
      m._soloComando = true;
    }

    // Pull out the text and its arguments.
    let text, args;
    text = m.text || "";
    args = text.trim().split(/\s+/);

    // Run the 'before' plugins: the moderation first and Claudia's chat last (hooksEnOrden, load-functions.js). A hook
    // that throws takes only itself down: with the moderation first, a deletion that failed there would otherwise leave
    // the message without its count, its place in Claudia's memory and its command.
    const hooks = m._apagado || m._soloComando ? [] : silenciosa ? hooksEnOrden(cargados.plugins).filter((p) => p.trasModeracion) : hooksEnOrden(cargados.plugins);
    const correrHook = async (plugin) => {
      try {
        await plugin.before(m, { client: this, text, args, participants, isRAdmin, isWaAdmin, isAdmin, isMod, rolBot, isBotAdmin, isOwner, user, chat, botSettings });
      } catch (e) {
        console.error("[hooks] ERROR:", e);
      }
    };
    for (const plugin of hooks.filter((p) => p.moderacion)) await correrHook(plugin);
    // Whoever wrote, wrote: what the moderation deleted (a banned link, too many mentions) is a sign of life for
    // .inactivos all the same, though no counter counts it (anotarPresencia). Someone warned who answered "acá estoy"
    // with a link stayed warned, and could be removed.
    if (m.moderado) anotarPresencia(m);
    // A view-once the bot got without its content (lib/vista-unica.js) came this far for the moderation alone: there's
    // nothing in it to greet, count, remember or run.
    if (!m.message && !m.messageStubType) return;
    // The greeting, once the moderation has had its say, and still ahead of the other hooks (Claudia's chat among
    // them). Ahead of the moderation, a spam with a link got a greeting quoting it, with the deleted link in sight, and
    // so did whoever the blacklist was about to remove.
    if (!m.moderado && !m._apagado && !silenciosa) saludar(this, m, text, chat);
    for (const plugin of hooks.filter((p) => !p.moderacion)) {
      // What the moderation deleted (m.moderado) reaches no other hook: no game takes it as an answer, no counter
      // counts it, nothing reacts to it. Checked here once for all of them, the ones still to come included. Only
      // Claudia's short-term memory still gets it: a deletion or an edit from someone on the blacklist applies there
      // all the same.
      if (m.moderado && !plugin.trasModeracion) continue;
      await correrHook(plugin);
    }

    // What the moderation deleted (m.moderado: an anti-link, the blacklist, the mass mentions) doesn't run as a command
    // either. ".tt <link>" with TikTok links banned had the link deleted and warned about, and then .tt downloaded the
    // video and posted it.
    if (m.moderado) return;

    // check banchat
    if (chat.isBanned && !isOwner && !(await pasaPorSuGrupo())) return;

    // The command, read the same way as everywhere else (lib/comandos.js): a prefix with the name right against it.
    // What isn't one stops here, before admin mode and the banned notice: ". hola" and "...pero bueno" are someone
    // talking, and they got "that command doesn't exist" (a banned person, the banned notice). "@59899… vení" is a
    // mention unless a plugin declares the word, and a name that doesn't look like a command (".5 kilos") isn't one.
    const pedido = parsearComando(m.text);
    if (!pedido) return;
    const usedPrefix = pedido.prefijo;
    const command = pedido.comando;
    args = pedido.args;
    text = pedido.texto;
    // The text after the command as it was typed, line breaks included, for the ones that send or keep free text.
    const { textoCompleto } = pedido;
    let matchPlugins = Object.values(cargados.plugins).filter((plugin) => plugin.cmd && plugin.cmd.includes(command));
    // A name no plugin declares may be a command of an app of the hive that this install's owner approved
    // (lib/colmena-apps.js): it runs on the hive's server, and goes through the checks below as a plugin's would. The
    // bot's own commands go first, so this is asked only when there's none. Not after "@": that's a mention unless a
    // plugin declares the word.
    if (matchPlugins.length === 0 && usedPrefix !== "@") {
      const deLaColmena = pluginDeLaColmena(command);
      if (deLaColmena) matchPlugins = [deLaColmena];
    }
    // Silent in the group: no command runs there but .claudia's own (above all, `mensajes on` to come back).
    if (silenciosa) matchPlugins = matchPlugins.filter((plugin) => plugin.cmd?.includes("claudia"));
    if (matchPlugins.length === 0 && (usedPrefix === "@" || !pareceComando(command))) return;

    // Admin mode: the bot is for the owner, the admins and the mods, but for the commands that stay outside it
    // (fueraDelModoAdmin). .notagall and .sitagall are a preference about oneself: with the mode on, nobody else could
    // get out of the calls to everyone, nor back in.
    if (chat.adminMode && !isOwner && !isMod && m.isGroup && !fueraDelModoAdmin(command)) return;

    // user banned from the bot
    if (user.banned && !(await pasaPorSuGrupo())) {
      if (Date.now() - user.lastmining < 3600000) return;
      this.sendMessage(m.chat, { text: "🚫ESTÁS BANEADO(A)🚫", mentions: [m.sender] }, { quoted: m });
      updateUser(m.sender, { lastmining: Date.now() });
      return;
    }

    // Group blacklist mode (.blon + .bladd): blocked commands run for nobody except the owner.
    // Not with the bot switched off: .bladd claudia would leave nobody able to switch it back on.
    if (chat.blacklistMode && !isOwner && !m._apagado && isCommandBlacklisted(m.chat, command)) return m.react("🔒");

    // A name that looks like a command, after "." or "/", that no plugin declares: with the commands most like it that
    // whoever wrote can use there (lib/menu.js). A search that fails takes only itself down: the answer goes as before.
    if (matchPlugins.length === 0) {
      let parecidos = [];
      try {
        const bloqueados = bloqueadosEn(m.chat, { isGroup: m.isGroup, datosChat: chat });
        parecidos = comandosParecidos(command, { usedPrefix, isGroup: m.isGroup, datosChat: chat, isBotAdmin, isOwner, isAdmin, isMod, bloqueados, cuantos: MENU.PARECIDOS_SI_NO_EXISTE });
      } catch (e) {
        console.error("[comandos parecidos] ERROR:", e);
      }
      return this.sendText(m.chat, txt.noCommandMatch(command, parecidos), m);
    }

    // Run every matching plugin.
    // A missing permission stops ONLY the plugin that asks for it, not the others sharing the command: hence the
    // "continue" instead of "return". The first rejection notice is stored and sent once, at the end, and only if
    // no plugin got to run; that way two plugins with the same cmd neither mask each other nor send two messages.
    // With the bot switched off, what the command and its notices send goes out with the permit (lib/envios.js). And
    // all of it answers the command: where the owner switched it on, it carries the bot's channel (lib/canal.js).
    const conPermiso = (hacer) => comoRespuestaAComando(() => (m._apagado || m._silenciosa ? conPermisoDeEnvio(m.chat, hacer) : hacer()));
    let corrioAlguno = false;
    let avisarRechazo = null;
    let rondaPermitida = null; // the quick rounds' cap (lib/tope-juegos.js), asked once per message
    const rechazar = (aviso) => {
      if (!avisarRechazo) avisarRechazo = aviso;
    };

    for (const plugin of matchPlugins) {
      if (!plugin.run) continue;

      // Check whether the command requires being the OWNER
      if (plugin.onlyOwner && !isOwner) {
        rechazar(() => this.sendText(m.chat, txt.onlyOwner, m));
        continue;
      }

      // Check whether the command requires a group
      if (plugin.onlyGroup && !m.isGroup) {
        rechazar(() => this.sendText(m.chat, txt.onlyGroup, m));
        continue;
      }

      // Check whether the command requires the bot to be admin
      if (plugin.botAdmin && !isBotAdmin) {
        // The stored metadata may be stale. Before rejecting, ask WhatsApp; the cache keeps the answer, so the
        // next command doesn't ask again.
        const metadataFresca = await metadataDe(this, m.chat, { fresca: true });
        const botFresco = buscarEnGrupo(metadataFresca?.participants, { lid: this.user.lid, jid: this.user.jid });
        if (!botFresco?.admin) {
          rechazar(() => this.sendText(m.chat, txt.botAdmin, m));
          continue;
        }
        isBotAdmin = true;
      }

      // Check whether the command requires the user to be admin
      if (plugin.onlyAdmin && !isAdmin) {
        rechazar(() => this.sendText(m.chat, txt.onlyAdmin, m));
        continue;
      }

      // Check whether the command requires being a bot moderator (admins pass too)
      if (plugin.onlyMod && !isMod) {
        rechazar(() => this.sendText(m.chat, txt.onlyMod, m));
        continue;
      }

      // Games (plugin.juego): turned off with .juegos. Each game plugin used to check chat.games on its own; here it's
      // stopped once for all of them.
      if (plugin.juego && !chat.games) {
        rechazar(() => this.sendText(m.chat, txt.disabledGames, m));
        continue;
      }

      // Casino (plugin.casino): its own switch, separate from .juegos. Lets you turn off just the betting —roulette,
      // slots, blackjack, poker, duels, races, lottery, markets and the 4 en línea's bets— leaving the rest running.
      if (plugin.casino && m.isGroup && chat.casino === 0) {
        rechazar(() => this.sendText(m.chat, CASINO_APAGADO, m));
        continue;
      }

      // One game switched off here (.juego mines off, lib/juegos-apagados.js): only what starts it, by the command
      // typed, so a game going on is played out through its moves and exits, which are other commands. After the
      // group-wide switches, which say more, and before the hours, whose notice promises an opening time. The notice
      // goes out once every 10 minutes per group and game; it's decided inside the deferred rejection, as the hours'.
      if ((plugin.juego || plugin.casino) && m.isGroup) {
        const apagado = juegoApagadoPara(chat, command, args);
        if (apagado) {
          rechazar(() => (correspondeAvisarApagado(m.chat, apagado.clave) ? this.sendText(m.chat, textoJuegoApagado(apagado, usedPrefix), m) : m.react("⛔")));
          continue;
        }
      }

      // A question game (plugin.pregunta: trivia, flags, riddles, words) waits after the last one as long as the group's
      // chat asks: with people talking, minutes (lib/charla-grupo.js). Told once per pause, then a ⏳ and nothing more.
      // Before the per-person cap, so a round held back isn't counted there. Owners don't wait, nor does anyone in the
      // group's game hours (.horariojuegos), the time it set apart for playing.
      if (plugin.pregunta && m.isGroup && !isOwner && !enHorarioDeJuegos(chat)) {
        const pausa = puedeEmpezarPregunta(m.chat, m.sender);
        if (!pausa.ok) {
          rechazar(() => (pausa.avisar ? this.sendText(m.chat, textoPausaCharla(pausa.minutos), m) : m.react("⏳")));
          continue;
        }
      }

      // One person starting round after round (plugin.ronda: trivia, flags, hangman…) rests a while: told once, then
      // let go quietly, so the cap adds no messages of its own (lib/tope-juegos.js). Owners aren't capped.
      if (plugin.ronda && m.isGroup && !isOwner) {
        rondaPermitida ??= puedeJugar(m.chat, m.sender);
        if (!rondaPermitida.ok) {
          const { avisar, minutos } = rondaPermitida;
          rechazar(() => (avisar ? this.sendText(m.chat, textoTope(minutos), m) : undefined));
          continue;
        }
      }

      // The .horariojuegos schedule stops the casino (plugin.casino) and the board games (plugin.conHorario: the
      // tic-tac-toe and the 4 en línea). It stops starting one: their moves are plain messages that their hooks take,
      // so a game already going is played out, and cancelling and giving up live in plugins of their own. The rest of
      // the games —trivia, hangman, flags, canvas, raffles— run at any hour. Plugins that are a casino only sometimes
      // (a .4enlinea with a bet) check the same switches with frenoDelCasino (lib/casino.js). The markets
      // (plugin.aCualquierHora) don't wait for it: a bet on a match closes when the match starts, and the hours left
      // only their own stretch of the time before it (with 20:00-23:00, a Saturday 16:00 match was bet on from 20 to
      // 23 on Friday, and that was all); looking at them, and opening and resolving them, stopped too. Unless the group
      // put them in its hours (.horariojuegos mercados on, chats.mercadosEnHorario). What the bot says of them on its
      // own does wait for the hours (abrirMercadosSolos, lib/partidos.js).
      // correspondeAvisar() marks the group as already notified, so it goes inside the notice and not here: if the
      // command ends up running through another plugin, the 10-minute notice isn't spent.
      if ((plugin.casino || plugin.conHorario) && (!plugin.aCualquierHora || chat.mercadosEnHorario) && m.isGroup && !juegosAbiertos(chat)) {
        rechazar(() => (correspondeAvisar(m.chat) ? this.sendText(m.chat, mensajeJuegosCerrados(chat), m) : m.react("🕒")));
        continue;
      }

      // An app of the hive (plugin.colmena): in a group it runs where an admin switched it on (.apps). In private, they
      // all do.
      if (plugin.colmena && !correEn(m.chat, plugin.colmena)) {
        rechazar(() => this.sendText(m.chat, plugin.apagadaAca, m));
        continue;
      }

      // Economy (plugin.economia): with .monedas off (marketplace mode) the UruCoins commands don't run.
      if (plugin.economia && m.isGroup && chat.monedas === 0) {
        rechazar(() => this.sendText(m.chat, txt.disabledEconomy, m));
        continue;
      }

      // Fun (plugin.diversion): couples and families, quotes and jokes, the horoscope, the verses, the weekly hashtags'
      // lists… With .diversion off (.modo compraventa turns it off) they don't run in the group; in private they do.
      if (plugin.diversion && m.isGroup && chat.diversion === 0) {
        rechazar(() => this.sendText(m.chat, DIVERSION_APAGADA, m));
        continue;
      }

      // Stickers and converters (plugin.convertidores): .s, .ttp, .tts, .vn, .qr, the audio effects… The same, with
      // .convertidores.
      if (plugin.convertidores && m.isGroup && chat.convertidores === 0) {
        rechazar(() => this.sendText(m.chat, CONVERTIDORES_APAGADOS, m));
        continue;
      }

      // The marketplace (plugin.compraventa): .vendo, .catalogo, .avisame, .calificar, .menuventas… The same, with
      // .compraventa, which .modo amigos turns off (#vendo and the loose sales stop in plugins/_compraventa.js).
      if (plugin.compraventa && m.isGroup && chat.compraventa === 0) {
        rechazar(() => this.sendText(m.chat, COMPRAVENTA_APAGADA, m));
        continue;
      }

      // Run the command plugin if the command matched one. The use is counted here, once (lib/usos.js): before running,
      // because a command that then fails was still used, and two plugins sharing it are a single use. The bot's
      // channel goes by the same ones, where it shows once every so many (.mostrarcanal cada 3, lib/canal.js).
      if (!corrioAlguno && !m._apagado) {
        registrarUso(m.chat, command);
        descontarComando(m.chat);
      }
      corrioAlguno = true;
      await conPermiso(() => plugin.run(m, { client: this, text, textoCompleto, args, command, usedPrefix, groupMetadata, participants, isWaAdmin, isAdmin, isMod, rolBot, isBotAdmin, isOwner, user, chat, botSettings }));
    }

    // If no plugin for the command could run, now we say why.
    if (!corrioAlguno && avisarRechazo) await conPermiso(avisarRechazo);
  } catch (e) {
    console.error(e);
  }
}
