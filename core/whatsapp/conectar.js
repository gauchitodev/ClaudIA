// A bot's connection to WhatsApp: it opens it, pairs the number the first time, opens it again each time it closes, and
// hands over what comes in by it. One per process: when it gives up, or when WhatsApp closes the session, the process
// ends (salir), and whoever started it starts it again or not by how it ended.
import { DisconnectReason, makeCacheableSignalKeyStore } from "@whiskeysockets/baileys";
import pino from "pino";
import qrcode from "qrcode-terminal";
import { soloConocidos } from "../conocidos.js";
import { fueraDeDifusion } from "./difusion.js";
import { comoQuedo, crearEdiciones } from "./ediciones.js";
import { callarRuidoSignal, contarRechazo, esperaTrasCierre, frenaPorRechazo, hayRed, horaCorta, RECONEXION, REEMPLAZADA, seRinde } from "./reconexion.js";
import { REENVIOS } from "./reenvios.js";
import { abrirSesion, borrarSesion, faltaVincular, SESION } from "./sesion.js";
import { procesarTanda } from "./tandas.js";
import { VERSION_WA, versionDeWhatsApp } from "./version-wa.js";
import { serialize } from "./wa-socket.js";

const OPCIONES = ["conexion", "makeWASocket", "grupos", "owners", "reenvios", "carpeta", "numero", "baileys", "al", "salir"];
const AL = ["mensaje", "participantes", "reaccion", "abrir", "cerrar"];

// Connects, and stays at it. Resolves to the first socket (conexion.client, where every later one goes too), which
// isn't open yet: al.abrir says when.
//   conexion      how the connection is, for the rest of the bot (crearConexion, conexion.js). This keeps it up to date.
//   makeWASocket  what makes each socket (crearSocket, wa-socket.js).
//   grupos        its groups (crearCacheDeGrupos, cache-grupos.js).
//   owners        its owners (crearOwners, owners.js).
//   reenvios      what it's asked to send again (crearReenvios, reenvios.js).
//   carpeta       the session's folder (sesion.js).
//   numero        the bot's number, to pair it with a code typed in on the phone. Without one, with a QR.
//   baileys       more of Baileys's options, or others in place of the ones here.
//   al            told of what happens. Nothing that one of them throws gets to the connection:
//     mensaje(client, m)           each message, the group's notices among them: a dispatcher, as it is.
//     participantes(client, e)     someone came into a group, left it, or was promoted or demoted.
//     reaccion(client, r)          each reaction to a message.
//     abrir({ primera, caidaMs })  it opened, with everything already up to date: the first time in this process, and
//                                  how long it had been down.
//     cerrar(codigo)               it closed, or a try at opening it failed, with WhatsApp's code.
//   salir(codigo) ends the process: 0, not to be started again until someone sees to it (WhatsApp closed the session, or
//                 turned the bot down time after time); 1, to be started again.
export function conectar(opciones) {
  const { conexion, makeWASocket, grupos, owners, reenvios, carpeta = SESION.CARPETA, numero, baileys = {}, al = {}, salir = (codigo) => process.exit(codigo) } = opciones;
  soloConocidos("conectar", "sus opciones", opciones, OPCIONES);
  soloConocidos("conectar", "al", al, AL);

  let intentosReconexion = 0;
  let rechazosSeguidos = 0; // closes in a row that were WhatsApp turning us down (reconexion.js)
  let reconectando = false;
  let yaConectoAlgunaVez = false;
  let versionWA = null;

  // These run from the connection's events: what fails in one stays there.
  const avisar = (nombre, ...datos) => {
    const fallo = (e) => console.error(`[conexion] error en lo que hace el bot con «${nombre}»:`, e);
    try {
      Promise.resolve(al[nombre]?.(...datos)).catch(fallo);
    } catch (e) {
      fallo(e);
    }
  };

  // Whatever it was about, two seconds later: what's under way, a message being decrypted, gets to be saved.
  const irse = (codigo) => void setTimeout(() => salir(codigo), 2000);

  async function abrir() {
    // WhatsApp's session, so that the bot doesn't pair again on each start: sesion.js keeps it, and every change
    // Baileys makes to it goes there (saveCreds below, and keys on its own).
    const { state, saveCreds } = abrirSesion(carpeta);

    // Asked once per process: on every reconnect it was one more request to the network that had just failed.
    if (!versionWA) {
      const { version, de } = await versionDeWhatsApp();
      versionWA = version;
      conexion.versionWA = version;
      console.log(`🔢 Usando versión de WhatsApp Web: ${version.join(".")}${de === "whatsapp" ? " (la que dice WhatsApp)" : " (la de Baileys: no pude preguntarle a WhatsApp)"}`);
    }

    conexion.client = makeWASocket({
      logger: pino({ level: "silent" }),
      version: versionWA,
      browser: ["Ubuntu", "Chrome", "20.0.04"],
      auth: {
        creds: state.creds,
        keys: makeCacheableSignalKeyStore(state.keys, pino({ level: "silent" })),
      },
      markOnlineOnConnect: true,
      // No link previews, so no generateHighQualityLinkPreview either: Baileys builds them with link-preview-js, left
      // out on purpose, since with it the bot would fetch every link it sends, from its own network.
      syncFullHistory: false,
      shouldSyncHistoryMessage: () => false,
      // What Baileys asks for when it has to send a message again and no longer has it: the bot keeps none, and tells
      // how many times it's asked (reenvios.js).
      getMessage: reenvios.mensajeParaReenviar,
      // What Baileys keeps of what the bot sends, to send it again: the last 512, for five minutes, as up to 7.0. Since
      // 7.2 it's 256 with no time limit. Before 7.3 one asked for by someone's phone went again to the whole group, so
      // a longer window was a risk; now it goes to that phone alone, and the count of what wasn't there to send again
      // says whether one is worth having.
      recentMessageCache: { maxMessages: REENVIOS.EN_BAILEYS_MENSAJES, ttlMs: REENVIOS.EN_BAILEYS_MS },
      // Without this, Baileys asks WhatsApp for the group's participant list on EVERY message the bot sends there,
      // which is how accounts get rate-limited. See cache-grupos.js. It runs on the send path, so it never throws: if
      // the cache can't answer, Baileys asks on its own, exactly like it did before.
      cachedGroupMetadata: (jid) => grupos.metadataDe(conexion.client, jid),
      ...baileys,
    });
    const { ev } = conexion.client;

    ev.on("creds.update", saveCreds);

    // Only for a session that isn't paired: asking for a code writes over who the bot is in the credentials (creds.me),
    // and WhatsApp closes a paired session that comes back with that. Looked at again when the time comes, since the
    // pairing may have gone through in between.
    if (numero && faltaVincular(conexion.client.authState.creds)) {
      setTimeout(async () => {
        if (!faltaVincular(conexion.client.authState.creds)) return;
        try {
          let pairingCode = await conexion.client.requestPairingCode(numero);
          pairingCode = pairingCode?.match(/.{1,4}/g)?.join("-");
          console.log(`\n🔑 CÓDIGO DE VINCULACIÓN: ${pairingCode}\n`);
        } catch (e) {
          console.log("⚠️ No se pudo generar el código (error de conexión o reintento necesario).", e?.message || e);
        }
      }, 3000);
    }

    ev.on("connection.update", ({ connection, lastDisconnect, qr }) => {
      if (!numero && qr) {
        qrcode.generate(qr, { small: true });
        console.log("📌 Escaneá este QR antes de que cambie: el primero dura un minuto y los siguientes, 20 segundos.");
      }
      if (connection === "close") alCerrarse(lastDisconnect?.error);
      else if (connection === "open") alAbrirse();
    });

    // ALL messages in the batch are processed (Baileys may deliver several at once), not just the last one: in order
    // within each chat, so replies there don't get interleaved, and the chats side by side (tandas.js).
    const recibir = async (tanda) => {
      // When the batch arrived: each message's age is measured against this, not against the moment it gets its turn,
      // which in a busy batch can be much later (atrasoDeLlegada, tandas.js).
      const llegada = Date.now();
      await procesarTanda(tanda.messages, async (m) => {
        // Group notices (someone joined, was promoted, requested to join, etc.) arrive without "message" but with
        // messageStubType, and the moderation and the group metadata refresh need them.
        // A view-once arrives with neither: WhatsApp doesn't hand its content to a linked device, and Baileys marks the
        // key (vista-unica.js). It goes on, for a bot that moderates them.
        if (!m?.message && !m?.messageStubType && !m?.key?.isViewOnce) return;
        if (m.message && Object.keys(m.message)[0] === "ephemeralMessage") m.message = m.message.ephemeralMessage.message;
        if (m.message?.editedMessage) m.message = comoQuedo(m.message);
        if (m.key && m.key.remoteJid === "status@broadcast") return;
        // "notify" = arrived live; "append" = came from history. A command from there is stale (transporte.js).
        m._upsertType = tanda.type;
        m._llegada = llegada;
        // By the socket there is now, which may be newer than the one the batch came in by. And outside any broadcast
        // (difusion.js), whatever context Baileys emits this in: a broadcast's send can be what flushes the events
        // Baileys was holding, and the replies would wait their turn between groups.
        await fueraDeDifusion(() => al.mensaje?.(conexion.client, m));
      });
    };
    // An edit that comes encrypted waits for Baileys to open it, which it tells of as a change (ediciones.js).
    const ediciones = crearEdiciones();
    ev.on("messages.upsert", (tanda) => recibir(ediciones.apartar(tanda)));
    ev.on("messages.update", (cambios) => {
      for (const cambio of cambios || []) {
        const edicion = ediciones.abrir(cambio);
        if (edicion) recibir(edicion);
      }
    });

    ev.on("group-participants.update", (evento) => avisar("participantes", conexion.client, evento));
    ev.on("messages.reaction", (reacciones) => {
      for (const reaccion of reacciones) avisar("reaccion", conexion.client, reaccion);
    });

    // Whole metadata is kept, a settings change invalidates: see aplicarCambioDeGrupo in cache-grupos.js. Who's in the
    // group and who's an admin there are asked for again with its notice (processMessageStubType, wa-socket.js).
    ev.on("groups.update", (cambios) => {
      for (const cambio of cambios || []) grupos.aplicarCambioDeGrupo(conexion.client, cambio);
    });
    // Disappearing messages turned on or off in a group arrive here, not as a group event: see aplicarCambioDeChat.
    ev.on("chats.update", (cambios) => {
      for (const cambio of cambios || []) grupos.aplicarCambioDeChat(conexion.client, cambio);
    });

    return conexion.client;
  }

  function alAbrirse() {
    const ahora = Date.now();
    const primera = !yaConectoAlgunaVez;
    const caidaMs = conexion.horaCaida ? ahora - conexion.horaCaida : 0;
    conexion.botConectado = true;
    conexion.horaConexion = ahora;
    conexion.horaCaida = 0;
    console.log(`🟢 ${horaCorta()} Conexión exitosa a WhatsApp`);
    intentosReconexion = 0;
    rechazosSeguidos = 0;
    reconectando = false;
    yaConectoAlgunaVez = true;
    // Coming back from a disconnection, the cached group metadata is dropped: promotes, joins and leaves that happened
    // while the bot was down never arrived as events, so the admin lists can't be trusted any more. The last copy of
    // each group stays, for who is who alone (ultimaCopia, cache-grupos.js). On the first connection there is nothing
    // to drop.
    if (!primera) grupos.vaciar();
    // Who the owners are by LID, as WhatsApp says (owners.js), and again every so often.
    owners.confirmarOwnersCadaTanto();
    avisar("abrir", { primera, caidaMs });
  }

  function alCerrarse(error) {
    const codigoCierre = error?.output?.statusCode;
    conexion.botConectado = false;
    if (!conexion.horaCaida) conexion.horaCaida = Date.now();
    avisar("cerrar", codigoCierre);

    if (codigoCierre === DisconnectReason.loggedOut) {
      console.log("❌ La sesión fue cerrada desde WhatsApp. Se borrarán las credenciales.");
      // Whatever happens to the files, the process ends: one that stayed up here would never connect again.
      try {
        borrarSesion(carpeta);
      } catch (e) {
        console.error(`⚠️ No pude borrar la sesión cerrada: si al volver no pide vincular, hay que vaciar ${carpeta}/ a mano.`, e?.message || e);
      }
      return irse(0);
    }

    if (reconectando) return;
    reconectando = true;
    intentosReconexion++;
    rechazosSeguidos = contarRechazo(rechazosSeguidos, codigoCierre);
    if (frenaPorRechazo(rechazosSeguidos)) {
      console.log(`🛑 ${horaCorta()} WhatsApp rechazó la conexión ${rechazosSeguidos} veces seguidas (código ${codigoCierre}). Me freno para no insistir: hay que arrancarme a mano cuando esté resuelto.`);
      return irse(0);
    }
    if (seRinde(intentosReconexion)) {
      console.log(`❌ ${horaCorta()} No pude reconectar en ${RECONEXION.MAX_INTENTOS} intentos. Reinicio el proceso.`);
      return irse(1);
    }
    const codigo = codigoCierre || "desconocido";
    // What WhatsApp said, e.g. "Stream Errored (ack)" and the node it came with: Baileys' logger is silent, and this is
    // how the 50-minute closes of 01/12 (the <status> stanza nobody acked) were found.
    const datoCierre = error?.data;
    const motivo = [error?.message, datoCierre?.tag, datoCierre?.attrs && JSON.stringify(datoCierre.attrs)].filter(Boolean).join(" · ");
    // Turned away for its version (version-wa.js): asked again on the way back, not kept for the whole process.
    if (codigo === VERSION_WA.RECHAZADA) versionWA = null;
    const espera = esperaTrasCierre(intentosReconexion, codigo);
    const duro = intentosReconexion === 1 && conexion.horaConexion ? `Aguantó ${Math.round((Date.now() - conexion.horaConexion) / 1000)}s conectado. ` : "";
    const intento = intentosReconexion;
    hayRed().then((red) => {
      const reemplazada = codigo === REEMPLAZADA ? "Otra conexión con mi sesión me reemplazó: ¿hay otra copia del bot corriendo con estas credenciales? " : "";
      console.log(`⚠️ ${horaCorta()} Conexión cerrada (código ${codigo}, red: ${red}${motivo ? `, motivo: ${motivo}` : ""}). ${duro}${reemplazada}Reconectando en ${espera / 1000}s (intento ${intento}/${RECONEXION.MAX_INTENTOS})...`);
    });
    // Never inside a broadcast (difusion.js): a send of one that fails may be what closes the connection, and a socket
    // opened in its context would hand every message that comes in after it the broadcast's wait. One that can't even be
    // made (the session couldn't be read, say) is a try that failed, like any other.
    setTimeout(() => { reconectando = false; fueraDeDifusion(abrir).catch(alCerrarse); }, espera);
  }

  callarRuidoSignal();
  serialize();
  return abrir();
}
