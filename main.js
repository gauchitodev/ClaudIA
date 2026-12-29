import "./arranque.js";
import { DisconnectReason, makeCacheableSignalKeyStore } from "@whiskeysockets/baileys";
import { versionDeWhatsApp, VERSION_WA } from "./lib/version-wa.js";
import { configuracion } from "./lib/configuracion.js";
import { mkdirSync } from "fs";
import { join } from "path";
import { tomarCandado } from "./lib/instancia.js";
import { makeWASocket, serialize } from "./lib/wa-socket.js";
import pino from "pino";
import { installYtDlp, loadPlugins, watchPlugins } from "./load-functions.js";
import { loadDatabase } from "./database-functions.js";
import { iniciarEmojimix } from "./lib/emojimix.js";
import { contarReaccion } from "./lib/reacciones.js";
import { iniciarPendientes } from "./lib/pendientes.js";
import { iniciarTareasProgramadas } from "./lib/tareas-programadas.js";
import { iniciarColmena } from "./lib/colmena.js";
import { avisarOwner } from "./lib/avisos.js";
import { avisarAlArrancar } from "./lib/actualizar.js";
import { limpiarTmp } from "./lib/limpieza-tmp.js";
import { instalarDevolucionAlCerrar } from "./lib/cierre.js";
import { metadataDe, aplicarCambioDeGrupo, aplicarCambioDeChat, vaciar } from "./lib/cache-grupos.js";
import { procesarTanda } from "./lib/tandas.js";
import { confirmarOwnersCadaTanto } from "./lib/identidad.js";
import { alCambiarParticipantes } from "./lib/participantes.js";
import { recuperarMemoria } from "./lib/relevo-memoria.js";
import { mensajeParaReenviar, REENVIOS } from "./lib/reenvios.js";
import { abrirSesion, borrarSesion, faltaVincular } from "./lib/sesion.js";
import qrcode from "qrcode-terminal";
import txt from "./lib/strings.js";
import { conexion } from "./lib/conexion.js";
import { resolverCanalDeConfig } from "./lib/canal.js";
import { fueraDeDifusion } from "./lib/difusion.js";
import { lineaDeBaileys } from "./lib/version-baileys.js";
import { revisarAlArrancar } from "./lib/paquetes.js";
import { esperaTrasCierre, REEMPLAZADA, seRinde, contarRechazo, frenaPorRechazo, hayRed, horaCorta, callarRuidoSignal, RECONEXION } from "./lib/reconexion.js";
import { anotarConexion, anotarCorte, iniciarSalud, sinRomper } from "./lib/salud.js";

callarRuidoSignal();

// One bot per folder (lib/instancia.js): with another one running here on the same session, they'd take it from each
// other for ever (440). This one doesn't connect, and start-process.js tries again later (exit 1), so it takes over by
// itself once the other one is gone. In database/, which the bot can always write to: in Docker its own folder is
// root's. It's made here because loadDatabase, which makes it on a first start, comes later.
const carpetaDelCandado = join(import.meta.dirname, "database");
mkdirSync(carpetaDelCandado, { recursive: true });
const candado = await tomarCandado(join(carpetaDelCandado, ".instancia.sock"));
if (!candado.ok) {
  console.error(`🔒 Ya hay otra Claudia corriendo en esta carpeta${candado.pid ? ` (pid ${candado.pid})` : ""}: no me conecto, porque dos con la misma sesión se echan entre sí. Pruebo de nuevo en un rato.`);
  process.exit(1);
}
if (candado.sinCandado) console.error(`⚠️ No pude tomar el candado de una sola instancia (${candado.sinCandado.code || candado.sinCandado.message}): arranco igual.`);

// Which Baileys this process runs with, in the log at every start: a restart or an update leaves written there what
// the bot came back with (lib/version-baileys.js). Once the folder is this process's, so one that only waits for
// another to go doesn't say it on every try.
console.log(lineaDeBaileys());

// Whether the installed packages are the ones the code asks for, said in the log before WhatsApp: with others it may
// not even connect (lib/paquetes.js). The owner hears it once it does (avisarAlArrancar).
revisarAlArrancar();

const handler = await import("./handle-message.js");

serialize();

let intentosReconexion = 0;
let rechazosSeguidos = 0; // closes in a row that were WhatsApp turning us down (lib/reconexion.js)
let reconectando = false;
let yaConectoAlgunaVez = false;
let versionWA = null;
// Once per process, however many times a reconnect runs startBot again: the owner's startup notice, and the plugins'
// watcher. They were globals: main.js runs once per process (start-process.js forks it), so its own variables last
// as long.
let avisoArranqueEnviado = false;
let watchPluginsIniciado = false;
let horaConexion = 0;

async function startBot() {
  // WhatsApp's session, so that the bot doesn't pair again on each start: lib/sesion.js keeps it, and every change
  // Baileys makes to it goes there (saveCreds below, and keys on its own).
  const { state, saveCreds } = abrirSesion();

  // Asked once per process: on every reconnect it was one more request to the network that had just failed.
  if (!versionWA) {
    const { version, de } = await versionDeWhatsApp();
    versionWA = version;
    // Where the rest of the bot can read it (the hive's "versiones", lib/colmena-pedidos.js).
    conexion.versionWA = version;
    console.log(`🔢 Usando versión de WhatsApp Web: ${version.join(".")}${de === "whatsapp" ? " (la que dice WhatsApp)" : " (la de Baileys: no pude preguntarle a WhatsApp)"}`);
  }
  const version = versionWA;

  const connectionOptions = {
    logger: pino({ level: "silent" }),
    version,
    browser: ["Ubuntu", "Chrome", "20.0.04"],
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore(state.keys, pino({ level: "silent" })),
    },
    markOnlineOnConnect: true,
    // No link previews, so no generateHighQualityLinkPreview either: Baileys builds them with link-preview-js, left out
    // on purpose, since with it the tablet would fetch every link the bot sends, outside lib/descarga-segura.js.
    syncFullHistory: false,
    shouldSyncHistoryMessage: () => false,
    // What Baileys asks for when it has to send a message again and no longer has it: the bot keeps none, and counts
    // how many times it's asked (lib/reenvios.js).
    getMessage: mensajeParaReenviar,
    // What Baileys keeps of what the bot sends, to send it again: the last 512, for five minutes, as up to 7.0. Since
    // 7.2 it's 256 with no time limit. Before 7.3 one asked for by someone's phone went again to the whole group, so a
    // longer window was a risk; now it goes to that phone alone, and .estado's count says whether one is worth having.
    recentMessageCache: { maxMessages: REENVIOS.EN_BAILEYS_MENSAJES, ttlMs: REENVIOS.EN_BAILEYS_MS },
    // Without this, Baileys asks WhatsApp for the group's participant list on EVERY message the bot sends there,
    // which is how accounts get rate-limited. See lib/cache-grupos.js. It runs on the send path, so it never
    // throws: if the cache can't answer, Baileys asks on its own, exactly like it did before.
    cachedGroupMetadata: (jid) => metadataDe(conexion.client, jid),
  };

  conexion.client = makeWASocket(connectionOptions);

  conexion.client.ev.on("creds.update", saveCreds);

  // Only for a session that isn't paired: asking for a code writes over who the bot is in the credentials (creds.me),
  // and WhatsApp closes a paired session that comes back with that. Looked at again when the time comes, since the
  // pairing may have gone through in between.
  if (configuracion.numberBot && faltaVincular(conexion.client.authState.creds)) {
    setTimeout(async () => {
      if (!faltaVincular(conexion.client.authState.creds)) return;
      try {
        let pairingCode = await conexion.client.requestPairingCode(configuracion.numberBot);
        pairingCode = pairingCode?.match(/.{1,4}/g)?.join("-");
        console.log(`\n🔑 CÓDIGO DE VINCULACIÓN: ${pairingCode}\n`);
      } catch (e) {
        console.log("⚠️ No se pudo generar el código (error de conexión o reintento necesario).", e?.message || e);
      }
    }, 3000);
  }

  conexion.client.ev.on("connection.update", (update) => {
    const { connection, lastDisconnect, qr } = update;
    if (connection === "close") {
      conexion.botConectado = false;
      if (!conexion.horaCaida) conexion.horaCaida = Date.now();
      sinRomper(anotarCorte, lastDisconnect?.error?.output?.statusCode);
    }

    if (!configuracion.numberBot && qr) {
      qrcode.generate(qr, { small: true });
      console.log("📌 Escaneá este QR antes de que cambie: el primero dura un minuto y los siguientes, 20 segundos.");
    }

    if (connection === "close" && lastDisconnect?.error?.output?.statusCode === DisconnectReason.loggedOut) {
      console.log('❌ La sesión fue cerrada desde WhatsApp. Se borrarán las credenciales.');
      // Whatever happens to the files, the process ends: one that stayed up here would never connect again.
      try {
        borrarSesion();
      } catch (e) {
        console.error("⚠️ No pude borrar la sesión cerrada: si al volver no pide vincular, hay que vaciar botSession/ a mano.", e?.message || e);
      }
      setTimeout(() => process.exit(0), 2000);
      return;
    }

    if (connection === "close" && lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut) {
      if (reconectando) return;
      reconectando = true;
      intentosReconexion++;
      const codigoCierre = lastDisconnect?.error?.output?.statusCode;
      rechazosSeguidos = contarRechazo(rechazosSeguidos, codigoCierre);
      if (frenaPorRechazo(rechazosSeguidos)) {
        console.log(`🛑 ${horaCorta()} WhatsApp rechazó la conexión ${rechazosSeguidos} veces seguidas (código ${codigoCierre}). Me freno para no insistir: hay que arrancarme a mano cuando esté resuelto.`);
        setTimeout(() => process.exit(0), 2000);
        return;
      }
      if (seRinde(intentosReconexion)) {
        console.log(`❌ ${horaCorta()} No pude reconectar en ${RECONEXION.MAX_INTENTOS} intentos. Reinicio el proceso.`);
        setTimeout(() => process.exit(1), 2000);
        return;
      }
      const codigo = lastDisconnect?.error?.output?.statusCode || "desconocido";
      // What WhatsApp said, e.g. "Stream Errored (ack)" and the node it came with: Baileys' logger is silent, and this
      // is how the 50-minute closes of 01/12 (the <status> stanza nobody acked) were found.
      const datoCierre = lastDisconnect?.error?.data;
      const motivo = [lastDisconnect?.error?.message, datoCierre?.tag, datoCierre?.attrs && JSON.stringify(datoCierre.attrs)].filter(Boolean).join(" · ");
      // Turned away for its version (lib/version-wa.js): asked again on the way back, not kept for the whole process.
      if (codigo === VERSION_WA.RECHAZADA) versionWA = null;
      const espera = esperaTrasCierre(intentosReconexion, codigo);
      const duro = intentosReconexion === 1 && horaConexion ? `Aguantó ${Math.round((Date.now() - horaConexion) / 1000)}s conectado. ` : "";
      const intento = intentosReconexion;
      hayRed().then((red) => {
        const reemplazada = codigo === REEMPLAZADA ? "Otra conexión con mi sesión me reemplazó: ¿hay otra copia del bot corriendo con estas credenciales? " : "";
        console.log(`⚠️ ${horaCorta()} Conexión cerrada (código ${codigo}, red: ${red}${motivo ? `, motivo: ${motivo}` : ""}). ${duro}${reemplazada}Reconectando en ${espera / 1000}s (intento ${intento}/${RECONEXION.MAX_INTENTOS})...`);
      });
      // Never inside a broadcast (lib/difusion.js): a send of one that fails may be what closes the connection, and a
      // socket opened in its context would hand every message that comes in after it the broadcast's wait.
      setTimeout(() => { reconectando = false; fueraDeDifusion(startBot); }, espera);
    } else if (connection === "open") {
      horaConexion = Date.now();
      conexion.botConectado = true;
      console.log(`🟢 ${horaCorta()} Conexión exitosa a WhatsApp`);
      sinRomper(anotarConexion);
      intentosReconexion = 0;
      rechazosSeguidos = 0;
      reconectando = false;
      resolverCanalDeConfig();
      // Who the owners are by LID, as WhatsApp says (lib/identidad.js), and again every so often.
      confirmarOwnersCadaTanto();
      conexion.horaConexion = horaConexion;
      // Coming back from a disconnection, the cached group metadata is dropped: promotes, joins and leaves that
      // happened while the bot was down never arrived as events, so the admin lists can't be trusted any more. The
      // last copy of each group stays, for who is who alone (ultimaCopia, lib/cache-grupos.js). On the first
      // connection there is nothing to drop.
      if (yaConectoAlgunaVez) vaciar();
      yaConectoAlgunaVez = true;
      // Notify the owner: on process start, and when coming back from a long outage. After .actualizar, the start's is
      // «Volví» in the chat it was typed in (lib/actualizar.js).
      if (!avisoArranqueEnviado) {
        avisoArranqueEnviado = true;
        avisarAlArrancar().catch((e) => console.error("[actualizar] no pude avisar que arranqué:", e.message));
      } else if (conexion.horaCaida && Date.now() - conexion.horaCaida > 5 * 60 * 1000) {
        avisarOwner(`Volví después de ${Math.round((Date.now() - conexion.horaCaida) / 60000)} min sin conexión.`, "reconexion");
      }
      conexion.horaCaida = 0;
      // The watcher is registered once: it used to re-register on every reconnect,
      // so each plugin change reloaded several times.
      if (!watchPluginsIniciado) {
        watchPlugins();
        watchPluginsIniciado = true;
      }
    }
  });

  // People's messages are answered outside any broadcast (lib/difusion.js), whatever context Baileys emits them in: a
  // broadcast's send can be what flushes the events Baileys was holding, and its replies would wait their turn
  // between groups.
  const manejar = handler.handleMessage.bind(conexion.client);
  conexion.client.handler = (m, chatUpdate) => fueraDeDifusion(() => manejar(m, chatUpdate));

  // ALL messages in the batch are processed (Baileys may deliver several at once), not just the last one: in order
  // within each chat, so replies there don't get interleaved, and the chats side by side (lib/tandas.js).
  conexion.client.ev.on("messages.upsert", async (chatUpdate) => {
    if (!conexion.client.handler) return;
    // When the batch arrived: handle-message measures each message's age against this, not against the moment it
    // gets to it, which in a busy batch can be much later (see atrasoDeLlegada in lib/tiempo.js).
    const llegada = Date.now();
    await procesarTanda(chatUpdate.messages, async (m) => {
      // Group notices (someone joined, was promoted, requested to join, etc.) arrive without "message" but with
      // messageStubType, and _detect-events, the blacklist and the group metadata refresh all need them.
      // A view-once arrives with neither: WhatsApp doesn't hand its content to a linked device, and Baileys marks the
      // key (lib/vista-unica.js). It goes on for the moderation alone (.antivistaunica); handle-message stops it there.
      if (!m?.message && !m?.messageStubType && !m?.key?.isViewOnce) return;
      if (m.message && Object.keys(m.message)[0] === "ephemeralMessage") m.message = m.message.ephemeralMessage.message;
      if (m.key && m.key.remoteJid === "status@broadcast") return;
      // "notify" = arrived live; "append" = came from history. handle-message uses it to ignore stale commands.
      m._upsertType = chatUpdate.type;
      m._llegada = llegada;
      await conexion.client.handler(m, chatUpdate);
    });
  });

  // Someone came into a group, left it, or was promoted or demoted: the group's metadata is asked for again, and what
  // changes for the bot (roles, posts, .inactivos, the blacklist, the rules) is in lib/participantes.js.
  conexion.client.ev.on("group-participants.update", (evento) => alCambiarParticipantes(conexion.client, evento));

  // Reaction points: "received" for whoever wrote the message, "given" for whoever reacted (lib/reacciones.js).
  conexion.client.ev.on("messages.reaction", (reactions) => {
    for (const r of reactions) {
      try {
        contarReaccion(conexion.client, r);
      } catch (e) {
        console.error("[ranking] error procesando reacción:", e);
      }
    }
  });

  // Whole metadata is kept, a settings change invalidates: see aplicarCambioDeGrupo in lib/cache-grupos.js.
  // Participant changes are refreshed by lib/participantes.js.
  conexion.client.ev.on("groups.update", (cambios) => {
    for (const cambio of cambios || []) aplicarCambioDeGrupo(conexion.client, cambio);
  });

  // Disappearing messages turned on or off in a group arrive here, not as a group event: see aplicarCambioDeChat.
  conexion.client.ev.on("chats.update", (cambios) => {
    for (const cambio of cambios || []) aplicarCambioDeChat(conexion.client, cambio);
  });

  return conexion.client;
}

// Claudia's short-term memory, back from start-process.js's copy when this is a restart (lib/relevo-memoria.js). Before
// anything that writes to it: the database, the timers, the plugins and the connection.
const memoria = await recuperarMemoria();
if (memoria.restaurada) console.log(`🧠 Memoria de los chats recuperada: ${memoria.mensajes} mensajes.`);

// database-functions.js keeps the connection, and whatever else needs it imports it from there.
loadDatabase();

// WhatsApp's session, opened here before startBot asks for it: the first start with lib/sesion.js brings in the files
// the session was kept in, and if that fails the bot has to stop, as when the database doesn't open (start-process.js
// tries again), not go on without a connection. startBot isn't awaited, so what fails in it is only logged.
abrirSesion();

// Temp folder for downloads, stickers and canvas (it's in .gitignore, so a fresh clone won't have it).
mkdirSync("./tmp", { recursive: true });

// Safety net: an unhandled promise rejection (say, a send that fails with the connection down inside a
// setTimeout) must not take the whole process down.
process.on("unhandledRejection", (error) => {
  console.error("[unhandledRejection]", error);
});

// On the way out (a restart to update, Ctrl+C, a crash), whatever is at stake in the casino's games goes back to its
// owners: those games live in memory, and a restart used to swallow the coins. See lib/cierre.js.
instalarDevolucionAlCerrar();
// How long each connection lasts and how it ends, for .salud (lib/salud.js).
iniciarSalud();

// Pending items (download retries): checks every minute whether there's anything to run.
iniciarPendientes();
iniciarTareasProgramadas();
// The hive, for an install its owner connected to one (lib/colmena.js): its state every few minutes, on a clock of its
// own, since the scheduled tasks stop while WhatsApp is disconnected and that's when it matters most.
iniciarColmena();

// Emoji Kitchen's index (.emojimix): downloaded in the background if there's none on disk, or it's old. Not awaited:
// it must not hold up the connection, and it never rejects.
iniciarEmojimix();

await installYtDlp();

setInterval(() => {
  if (!conexion.client || !conexion.client.user) return;
  const borrados = limpiarTmp();
  if (borrados > 0) console.log(txt?.clearTmp || "🧹 Carpeta tmp limpia.");
}, 1000 * 60 * 30);

// Plugins are loaded once, before connecting. Loading them when the connection opened left a window with no plugins
// loaded yet, and a command arriving right then matched none; on top of that they were re-imported on every reconnect.
// Hot changes are still picked up by watchPlugins().
await loadPlugins();

startBot();
