import "./arranque.js";
import { conectar } from "#core/whatsapp/conectar";
import { tomarCandado } from "#core/whatsapp/instancia";
import { abrirSesion } from "#core/whatsapp/sesion";
import { configuracion } from "./lib/configuracion.js";
import { mkdirSync } from "fs";
import { join } from "path";
import { makeWASocket } from "./lib/wa-socket.js";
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
import { confirmarOwnersCadaTanto } from "./lib/identidad.js";
import { alCambiarParticipantes } from "./lib/participantes.js";
import { recuperarMemoria } from "./lib/relevo-memoria.js";
import { mensajeParaReenviar } from "./lib/reenvios.js";
import txt from "./lib/strings.js";
import { conexion } from "./lib/conexion.js";
import { resolverCanalDeConfig } from "./lib/canal.js";
import { lineaDeBaileys } from "./lib/version-baileys.js";
import { revisarAlArrancar } from "./lib/paquetes.js";
import { anotarConexion, anotarCorte, iniciarSalud, sinRomper } from "./lib/salud.js";

// One bot per folder (core/whatsapp/instancia.js): with another one running here on the same session, they'd take it
// from each other for ever (440). This one doesn't connect, and start-process.js tries again later (exit 1), so it
// takes over by itself once the other one is gone. In database/, which the bot can always write to: in Docker its own
// folder is root's. It's made here because loadDatabase, which makes it on a first start, comes later.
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

const { handleMessage } = await import("./handle-message.js");

// Claudia's short-term memory, back from start-process.js's copy when this is a restart (lib/relevo-memoria.js). Before
// anything that writes to it: the database, the timers, the plugins and the connection.
const memoria = await recuperarMemoria();
if (memoria.restaurada) console.log(`🧠 Memoria de los chats recuperada: ${memoria.mensajes} mensajes.`);

// database-functions.js keeps the connection, and whatever else needs it imports it from there.
loadDatabase();

// WhatsApp's session, opened here before conectar asks for it: the first start with core/whatsapp/sesion.js brings in
// the files the session was kept in, and if that fails the bot has to stop, as when the database doesn't open
// (start-process.js tries again), not go on without a connection. conectar isn't awaited, so what fails in it is only
// logged.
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

// The connection, as the core keeps it (core/whatsapp/conectar.js): it pairs the number the first time, and comes back
// each time it closes. What's ClaudIA's is who gets each thing that comes in, and what she does when it opens.
conectar({
  conexion,
  makeWASocket,
  grupos: { metadataDe, aplicarCambioDeGrupo, aplicarCambioDeChat, vaciar },
  owners: { confirmarOwnersCadaTanto },
  reenvios: { mensajeParaReenviar },
  numero: configuracion.numberBot,
  al: {
    mensaje: (client, m) => handleMessage.call(client, m),
    // What changes for the bot (roles, posts, .inactivos, the blacklist, the rules) is in lib/participantes.js.
    participantes: alCambiarParticipantes,
    // Reaction points: "received" for whoever wrote the message, "given" for whoever reacted (lib/reacciones.js).
    reaccion: contarReaccion,
    abrir: alAbrirse,
    // How long it lasted and how it ended, for .salud (lib/salud.js).
    cerrar: (codigo) => sinRomper(anotarCorte, codigo),
  },
});

// primera: the first time in this process, however many times it reconnects after that.
function alAbrirse({ primera, caidaMs }) {
  sinRomper(anotarConexion);
  resolverCanalDeConfig();
  // Notify the owner: on process start, and when coming back from a long outage. After .actualizar, the start's is
  // «Volví» in the chat it was typed in (lib/actualizar.js).
  if (primera) avisarAlArrancar().catch((e) => console.error("[actualizar] no pude avisar que arranqué:", e.message));
  else if (caidaMs > 5 * 60 * 1000) avisarOwner(`Volví después de ${Math.round(caidaMs / 60000)} min sin conexión.`, "reconexion");
  // The watcher is registered once: it used to re-register on every reconnect, so each plugin change reloaded several
  // times.
  if (primera) watchPlugins();
}
