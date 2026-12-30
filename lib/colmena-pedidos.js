// What the hive's operator may ask of this install (lib/colmena.js): a closed list, each a name. Some only read (the
// last lines of the console, how the checkout is, the versions, disk and memory, the groups it's in) and two act
// (restart the bot, update its code). One reads what's said: "chat", the last messages of one of its groups, which
// comes with that group's ID, whether they go anonymous, whether each author also goes by number and JID/LID, and
// how many to send (the hive's choice, no cap here beyond what's in memory; PEDIDOS.MENSAJES_DEL_CHAT when it
// doesn't say). There's no way to send a command of one's own, nor
// anything else with a request: what each does is written here.
//
// It's off until this install's owner turns it on, and they say how far: .colmena debug diagnosticos lets the ones
// that read, .colmena debug todo the ones that act too, and .colmena chats on, apart, the chats (plugins/colmena.js).
// Each request is checked against that when it comes, whatever the server thought. The owner is told by private,
// unless .colmena devmode is on for that hive, and each one is noted where .colmena debug shows it all the same
// (in devmode, nowhere).
//
// A request comes in the answer to a heartbeat, and what came of it goes back with a request of the bot's own: the
// server never calls. It can't know its answer arrived, so it sends a request again with each heartbeat until it
// hears what came of it. Each has an id: one that's being done is let pass, a diagnostic that comes again is done
// again (it only reads), and an action is never done twice. Its start is noted on disk before it's done, and how it
// went after: coming again, it's answered from that note. Otherwise a restart whose answer got lost would be asked
// again of the process that came back, and that one would restart too.
//
// An install may be in several hives, each with an operator of its own: what's asked is checked against what the owner
// allows the hive that asks, noted under it and answered to it alone. The actions go one at a time whoever asks them,
// and once one restarts the bot, what the others ask meanwhile is answered that it's on its way out.
//
// The owner's .actualizar and .reiniciar (lib/actualizar.js) are the same two actions, asked from WhatsApp: they take
// their turn with these (actualizarPorElDueno, reiniciarPorElDueno).
import os from "os";
import fs from "fs";
import path from "path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { DEBUG, nivelDeDebug, chatPermitido, avisosPrendidos, registroPrendido, puedePedir, permisosDe, anotarPedido, pedidoAnotado, pedirALaColmena, servidorVigente, nombreDelServidor, nombreDeLaColmena, hayVarias, seLlamaComoSuDireccion } from "./colmena.js";
import { ultimasLineas } from "./registro.js";
import { configuracion } from "./configuracion.js";
import { conexion } from "./conexion.js";
import { lineaDeBaileys } from "./version-baileys.js";
import { paquetesDesparejos, cualesNoCoinciden, enTermux, GYP_DEFINES_DE_TERMUX } from "./paquetes.js";
import { avisarOwner } from "./avisos.js";
import { duracion, fechaYHora } from "./tiempo.js";
import { getChat, mensajesPorGrupo, nombresGuardados, nombresDeTodos } from "../database-functions.js";
import { CACHE_GRUPOS, enCache, estadisticas as estadisticasCache, enfriamientoRestante, gruposParticipando, metadataDe, vaciar as vaciarCacheGrupos } from "./cache-grupos.js";
import { esElBot, identidadesDe } from "./identidad.js";
import { fueraDelGrupo } from "./apagado.js";
import { modoActual } from "./modo.js";
import { ultimosDias } from "./actividad.js";
import { USO } from "./colmena-uso.js";
import { contextoChat, memoriaDesde } from "./contexto-chat.js";
import { anonimizar } from "./anonimizar.js";
import { nombresDeLaFila } from "./menciones.js";

export const PEDIDOS = {
  // How many are done of what one heartbeat brings, and how long one may take.
  POR_LATIDO: 5,
  TIMEOUT_MS: 60 * 1000,
  // How much of what came of one goes back, whichever it is: what the hive takes (its MAX_RESULT). A whole log fits:
  // lib/registro.js keeps 500 KB of it as JSON, which is fewer characters than these.
  MAX_TEXTO: 500000,
  // How long what came of one has to get to the hive: a whole log is half a megabyte, and a tablet's line may be slow.
  ENVIO_MS: 60 * 1000,
  ARCHIVOS_CAMBIADOS: 40,
  // The owner hears of each action. Of the diagnostics, at most this often: asked one after another, they'd be a
  // message each.
  AVISO_DIAGNOSTICOS_MS: 60 * 60 * 1000,
  // After answering, before the process goes: time for the answer and the notice to get out.
  ANTES_DE_REINICIAR_MS: 3000,
  // How many of a group's last messages a "chat" sends when the request doesn't say: the amount is the hive's to
  // ask (any positive number, no cap beyond what's in memory, which is last-6-hours-and-at-least-200 anyway).
  MENSAJES_DEL_CHAT: 10,
  // An update that brings other packages installs them first (npm ci), which on a tablet takes minutes: Termux
  // compiles better-sqlite3. npm has its limit, and the update a longer one: npm is stopped, and its folder taken away,
  // before the update could be answered that it didn't finish, so nothing goes on behind the answer.
  NPM_MS: 20 * 60 * 1000,
  ACTUALIZAR_MS: 25 * 60 * 1000,
  // Where those packages are installed before they take the place of the bot's: next to them, so the swap is a
  // rename; out of tmp/, whose cleanup takes what's 15 minutes old (lib/limpieza-tmp.js), and npm may take longer; and
  // out of git (.gitignore has *.tmp).
  CARPETA_PAQUETES: "./actualizacion.tmp",
};

// git and npm, the disk, the clock and the way out, here so the tests can swap them.
export const _dep = {
  ejecutar: promisify(execFile),
  ahora: () => Date.now(),
  disco: () => fs.statfsSync("."),
  salir: (codigo) => process.exit(codigo),
  esperar: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  avisar: (...a) => avisarOwner(...a),
};

// What git says, without the line break at its end. Not its start: the first line of "status --porcelain" may begin
// with a space that says which column the mark is in.
const git = async (args, timeout = 15000) => String((await _dep.ejecutar("git", args, { timeout })).stdout).trimEnd();
const megas = (bytes) => (bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : `${Math.round(bytes / 1024 ** 2)} MB`);
const corto = (commit) => String(commit).slice(0, 7);
const cuantos = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

async function registro() {
  const lineas = ultimasLineas();
  return lineas.length ? lineas.join("\n") : "El registro está vacío: no escribí nada desde que arranqué.";
}

async function estadoDeGit() {
  const [rama, ultimo, cambios] = [await git(["rev-parse", "--abbrev-ref", "HEAD"]), await git(["log", "-1", "--format=%H%n%cI%n%s"]), await git(["status", "--porcelain"])];
  const [commit, fecha, titulo] = ultimo.split("\n");
  const archivos = cambios ? cambios.split("\n") : [];
  const lineas = [`Rama: ${rama}`, `Commit: ${commit}`, `Del: ${fecha}`, `Dice: ${titulo}`];
  if (!archivos.length) lineas.push("Sin archivos cambiados.");
  else {
    lineas.push(`Archivos cambiados (${archivos.length}):`, ...archivos.slice(0, PEDIDOS.ARCHIVOS_CAMBIADOS));
    if (archivos.length > PEDIDOS.ARCHIVOS_CAMBIADOS) lineas.push(`… y ${archivos.length - PEDIDOS.ARCHIVOS_CAMBIADOS} más`);
  }
  return lineas.join("\n");
}

async function versiones() {
  return [
    `Claudia: ${configuracion.botVersion || "?"}`,
    `Node: ${process.version}`,
    lineaDeBaileys().replace(/^\S+\s/, ""),
    `WhatsApp Web: ${Array.isArray(conexion.versionWA) ? conexion.versionWA.join(".") : "todavía no la pedí"}`,
    `Sistema: ${os.platform()} ${os.release()} (${os.arch()})`,
  ].join("\n");
}

async function sistema() {
  const lineas = [];
  try {
    const d = _dep.disco();
    lineas.push(`Disco: ${megas(d.bavail * d.bsize)} libres de ${megas(d.blocks * d.bsize)}`);
  } catch (e) {
    lineas.push(`Disco: no lo pude leer (${e?.code || e?.message || e})`);
  }
  lineas.push(`Memoria del equipo: ${megas(os.freemem())} libres de ${megas(os.totalmem())}`);
  lineas.push(`Memoria del bot: ${megas(process.memoryUsage().rss)}`);
  lineas.push(`Carga: ${os.loadavg().map((c) => c.toFixed(2)).join(" ")} (${os.cpus().length} núcleos)`);
  lineas.push(`El bot lleva encendido ${duracion(process.uptime() * 1000)}, y el equipo ${duracion(os.uptime() * 1000)}`);
  try {
    lineas.push(`Base: ${megas(fs.statSync("./database/database.db").size)}`);
  } catch {}
  return lineas.join("\n");
}

// What its owner lets the hive that asks do, as it stands now for that hive (lib/colmena.js): the four switches,
// and the two modes read off them — devmode as .colmena devmode reads it (debug todo, chats on, notices off, no
// local note), trusted as .colmena trust leaves it (debug todo and chats on, with the notices on; the note aside).
// Always answered, whatever the switches say (CATALOGO's `siempre`).
async function permisos(client, { servidor } = {}) {
  const p = permisosDe(servidor);
  const partes = [p.debug === DEBUG.TODO, p.chat === true, p.avisos === false, p.registro === false].filter(Boolean).length;
  const nivel = { [DEBUG.NO]: "off", [DEBUG.LEER]: "diagnósticos", [DEBUG.TODO]: "todo" }[p.debug] || "off";
  return [
    "Permisos con esta colmena:",
    `Debug: ${nivel}`,
    `Chats: ${p.chat ? "on" : "off"}`,
    `Avisos: ${p.avisos ? "on" : "off"}`,
    `Registro local: ${p.registro ? "on" : "off"}`,
    `Devmode: ${partes === 4 ? "sí (4/4)" : partes === 0 ? "no" : `a medias (${partes}/4)`}`,
    `Trusted: ${p.debug === DEBUG.TODO && p.chat === true && p.avisos === true ? "sí" : "no"}`,
  ].join("\n");
}

// A group's name on one line, as these texts say it.
const nombreDelGrupo = (g) => String(g?.subject || "").replace(/\s+/g, " ").trim().slice(0, 100) || "(sin nombre)";

// The groups the bot is in, as WhatsApp has them now, the busiest first: each one's name, how many are in it, whether
// the bot is an admin there, whether it was switched off or banned there, its mode (lib/modo.js), what its people wrote
// in the days the usage totals count (USO.DIAS), and its ID, as WhatsApp has it: two groups may share a name, and a
// name changes, but the ID tells a group apart for good. Nothing of who is in them. The query is paid for, so it fills
// the groups' cache, as .estado's does. Past what goes back (MAX_TEXTO), the quietest are counted, not listed: what's
// too long is cut from the start, and the start here is the busiest.
async function grupos(client) {
  if (!conexion.botConectado || typeof client?.groupFetchAllParticipating !== "function") throw new Error("No estoy conectada a WhatsApp: ahora no le puedo pedir mis grupos.");
  const pedida = Date.now();
  const todos = (await gruposParticipando(client, { ahora: pedida })) || {};
  const mensajes = new Map(mensajesPorGrupo(ultimosDias(new Date(_dep.ahora()), USO.DIAS)).map((f) => [f.chat, f.total]));
  const lista = Object.entries(todos).map(([id, g]) => {
    const participantes = Array.isArray(g?.participants) ? g.participants : [];
    const fila = getChat(id);
    const fuera = fueraDelGrupo(id, fila);
    const total = mensajes.get(id) || 0;
    const partes = [
      cuantos(participantes.length, "participante", "participantes"),
      participantes.find((p) => esElBot(p, client))?.admin ? "soy admin" : "no soy admin",
      ...(fuera === "apagado" ? ["me apagaron (.claudia off)"] : fuera === "baneado" ? ["baneado por el dueño (.banchat)"] : []),
      `modo ${modoActual(fila)}`,
      cuantos(total, "mensaje", "mensajes"),
    ];
    return { id, nombre: nombreDelGrupo(g), total, partes };
  });
  if (!lista.length) return "No estoy en ningún grupo.";
  lista.sort((a, b) => b.total - a.total || a.nombre.localeCompare(b.nombre, "es"));
  const lineas = [`Estoy en ${cuantos(lista.length, "grupo", "grupos")}, los más movidos primero (mensajes de los últimos ${USO.DIAS} días):`];
  let largo = lineas[0].length;
  for (const [i, g] of lista.entries()) {
    const linea = `· ${g.nombre}: ${g.partes.join(", ")} · ${g.id}`;
    if (largo + 1 + linea.length > PEDIDOS.MAX_TEXTO - 80) {
      lineas.push(`… y ${cuantos(lista.length - i, "grupo más", "grupos más")}, de los menos movidos.`);
      break;
    }
    lineas.push(linea);
    largo += 1 + linea.length;
  }
  return lineas.join("\n");
}

// A group's ID as WhatsApp gives it, and as grupos lists them: digits, the older ones two runs of them with a dash
// between, and "@g.us". The hive checks the same.
const ES_ID_DE_GRUPO = /^\d{1,30}(?:-\d{1,30})?@g\.us$/;

const pedidosDeChat = { solicitudes: 0, desdeCache: 0, rechazadas: 0 };

export function estadisticasDeChats(ahora = _dep.ahora()) {
  return { ...pedidosDeChat, cache: estadisticasCache({ ahora }) };
}

// The last messages of one of the groups the bot is in, as the memory keeps them (lib/contexto-chat.js): the group by
// its ID, as grupos gives it, and only one the bot is in now and listens to, not one where it was switched off or
// banned, where it keeps nothing new. Each with when, who and what: whoever wrote it by the name the bot has for them,
// or with anonimo nobody by name or number (lib/anonimizar.js). Gives { texto, chat: { grupo, cuantos, anonimo } }, for
// the owner's notice and the note (queSeLeyo).
async function chat(client, { grupo, anonimo = false, cantidad, numeros = false } = {}) {
  pedidosDeChat.solicitudes++;
  if (typeof grupo !== "string" || !ES_ID_DE_GRUPO.test(grupo)) throw new Error("Eso no es el ID de un grupo: los de los míos los da el pedido «grupos».");
  if (!conexion.botConectado) throw new Error("No estoy conectada a WhatsApp: ahora no puedo ver si estoy en ese grupo.");
  const ahora = _dep.ahora();
  let g = enCache(grupo, ahora, CACHE_GRUPOS.REFRESCO_MIN_MS);
  if (g) pedidosDeChat.desdeCache++;
  if (!g && typeof client?.groupMetadata === "function") {
    await metadataDe(client, grupo, { ahora, fresca: true });
    g = enCache(grupo, ahora, CACHE_GRUPOS.REFRESCO_MIN_MS);
  } else if (!g && typeof client?.groupFetchAllParticipating === "function") {
    try {
      const todos = await gruposParticipando(client, { ahora });
      g = enCache(grupo, ahora, CACHE_GRUPOS.REFRESCO_MIN_MS) || (todos && Object.hasOwn(todos, grupo) ? todos[grupo] : null);
    } catch {
      g = enCache(grupo, ahora, CACHE_GRUPOS.REFRESCO_MIN_MS);
    }
  } else if (!g) throw new Error("No estoy conectada a WhatsApp: ahora no puedo ver si estoy en ese grupo.");
  if (!g) {
    pedidosDeChat.rechazadas++;
    const restante = enfriamientoRestante(ahora, grupo);
    if (restante > 0) throw new Error(`WhatsApp me está limitando (rate-overlimit): probá de nuevo en ${Math.ceil(restante / 1000)} s.`);
    throw new Error(`No estoy en el grupo ${grupo}: en los que estoy los da el pedido «grupos».`);
  }
  if (!Array.isArray(g.participants) || !g.participants.length || !g.participants.some((p) => esElBot(p, client))) {
    pedidosDeChat.rechazadas++;
    throw new Error(`No estoy en el grupo ${grupo}: en los que estoy los da el pedido «grupos».`);
  }
  const nombre = nombreDelGrupo(g);
  const fuera = fueraDelGrupo(grupo);
  if (fuera === "apagado") throw new Error(`En «${nombre}» me apagaron (.claudia off): de ahí no guardo lo que se dice.`);
  if (fuera === "baneado") throw new Error(`«${nombre}» lo baneó mi dueño (.banchat): de ahí no guardo lo que se dice.`);
  const memoria = contextoChat.get(grupo) || [];
  // The amount is the hive's to ask, with no cap beyond the memory itself; anything that isn't a positive whole
  // number comes as the default. (slice(-0) would take everything, so 0 must never reach the slice.)
  const pedidaCant = Math.trunc(Number(cantidad));
  const lista = memoria.slice(-(Number.isFinite(pedidaCant) && pedidaCant > 0 ? pedidaCant : PEDIDOS.MENSAJES_DEL_CHAT));
  const conNumeros = numeros === true && !anonimo;
  const resumen = { grupo: nombre, cuantos: lista.length, anonimo, ...(conNumeros && { numeros: true }) };
  if (!lista.length) return { texto: `De «${nombre}» no tengo ningún mensaje: mi memoria empieza el ${fechaYHora(memoriaDesde())}.`, chat: resumen };
  let lineas;
  if (anonimo) {
    // Whoever a mention may name, by every name the bot has for them: the group's people, each with the ids they
    // write with, and anyone else it knows.
    const miembros = (Array.isArray(g?.participants) ? g.participants : []).map((p) => ({ ids: [p.id, p.phoneNumber, p.lid].filter(Boolean), nombres: nombresDeLaFila(nombresGuardados(p.lid || p.id)) }));
    const conocidos = nombresDeTodos().flatMap(nombresDeLaFila);
    lineas = anonimizar(lista, { todos: memoria, miembros, conocidos }).map((x) => `• ${fechaYHora(x.fecha)} · ${x.quien}: ${x.texto}`);
  } else if (conNumeros) {
    // Each author also by the number and ids WhatsApp and the database give them (lib/identidad.js: the group's
    // own listing first, then the row they wrote with): a number may not be known at all for someone the group
    // only ever listed by LID, and then only the LID goes. Resolved once per author.
    const participantes = Array.isArray(g.participants) ? g.participants : [];
    const idsDeAutor = new Map();
    const quien = (x) => {
      const base = x.esBot ? "Claudia" : x.nombre;
      const clave = [x.usuario, x.participant].filter(Boolean).join(" ");
      if (!clave) return base;
      if (!idsDeAutor.has(clave)) {
        const { jid, lid } = identidadesDe([x.usuario, x.participant], participantes);
        idsDeAutor.set(clave, [jid, lid].filter(Boolean));
      }
      const ids = idsDeAutor.get(clave);
      return ids.length ? `${base} <${ids.join(" · ")}>` : base;
    };
    lineas = lista.map((x) => `• ${fechaYHora(x.fecha)} · ${quien(x)}: ${x.texto}`);
  } else {
    lineas = lista.map((x) => `• ${fechaYHora(x.fecha)} · ${x.esBot ? "Claudia" : x.nombre}: ${x.texto}`);
  }
  const como = anonimo
    ? `sin nombres ni números: cada persona es «Persona 1», «Persona 2», en el orden en que aparecen, y los números y los correos van tapados`
    : conNumeros
      ? "con el nombre y el número que tengo de quien escribió cada uno"
      : "con el nombre que tengo de quien escribió cada uno";
  return { texto: [`${cuales(lista.length)} de «${nombre}», ${como}:`, ...lineas].join("\n"), chat: resumen };
}

// "Los últimos 10 mensajes", "El último mensaje".
const cuales = (n) => (n === 1 ? "El último mensaje" : `Los últimos ${n} mensajes`);

// What a chat that was read was, as the owner is told and as it's noted: "los últimos 10 mensajes de «Los del barrio»,
// con nombres". Never what they said.
export const queSeLeyo = ({ grupo, cuantos, anonimo, numeros = false }) =>
  cuantos
    ? `${cuales(cuantos).toLowerCase()} de «${grupo}», ${anonimo ? "sin nombres ni números" : numeros ? "con nombres y números" : "con nombres"}`
    : `los mensajes de «${grupo}», y no tenía ninguno`;

async function reiniciar() {
  return { texto: "Me reinicio ahora.", reiniciar: true };
}

// Whether going from one commit to the other changes what npm installs: package-lock.json, but for the project's own
// version, which every release changes. One that can't be read counts as a change.
async function cambianLosPaquetes(antes, nuevo) {
  const paquetes = async (commit) => {
    const lock = JSON.parse(await git(["show", `${commit}:package-lock.json`]));
    delete lock.version;
    if (lock.packages?.[""]) delete lock.packages[""].version;
    return JSON.stringify(lock);
  };
  try {
    return (await paquetes(antes)) !== (await paquetes(nuevo));
  } catch {
    return true;
  }
}

// npm's environment: the bot's, plus what Termux needs to compile (lib/paquetes.js), unless it's set already.
function entornoDeNpm() {
  const env = { ...process.env };
  if (enTermux(env) && env.GYP_DEFINES === undefined) env.GYP_DEFINES = GYP_DEFINES_DE_TERMUX;
  return env;
}

// The packages commit `nuevo` asks for, installed with npm ci in a folder of their own, put in the place of the bot's,
// and then the code brought (traer). Whatever fails on the way leaves the packages and the code as they were: the bot
// never goes without packages, nor with code that asks for others. Returns how long npm took. desparejos: why, when
// the update doesn't change them, the installed ones that aren't what the lock asks for (lib/paquetes.js); none when it
// does. alInstalar, when there's one, is called with them as npm starts, and not waited for: whoever asked from
// WhatsApp hears why it takes a while.
async function cambiarPaquetes(antes, nuevo, traer, alInstalar = null, desparejos = []) {
  // Minutes of npm for an update that then can't be brought: said before. With no new code there's nothing to bring.
  if (nuevo !== antes) {
    try {
      await git(["merge-base", "--is-ancestor", antes, nuevo]);
    } catch {
      throw new Error(`La actualización (${corto(antes)} → ${corto(nuevo)}) no es un avance limpio: este código tiene commits que su rama no tiene. No toqué nada.`);
    }
  }
  // What a failure says they were installed for.
  const para = desparejos.length ? `Mis paquetes no son los que pide package-lock.json (${cualesNoCoinciden(desparejos)})` : `La actualización (${corto(antes)} → ${corto(nuevo)}) cambia los paquetes`;
  const carpeta = PEDIDOS.CARPETA_PAQUETES;
  const nuevos = path.join(carpeta, "node_modules");
  const viejos = path.join(carpeta, "node_modules-de-antes");
  await fs.promises.rm(carpeta, { recursive: true, force: true });
  await fs.promises.mkdir(carpeta, { recursive: true });
  try {
    // The new package.json without its scripts: one that npm runs on installing would look for this checkout's files,
    // which aren't in that folder.
    const paquete = JSON.parse(await git(["show", `${nuevo}:package.json`]));
    delete paquete.scripts;
    await fs.promises.writeFile(path.join(carpeta, "package.json"), `${JSON.stringify(paquete, null, 2)}\n`);
    await fs.promises.writeFile(path.join(carpeta, "package-lock.json"), `${await git(["show", `${nuevo}:package-lock.json`])}\n`);
    try {
      Promise.resolve(alInstalar?.(desparejos)).catch(() => {});
    } catch {
      // A notice that couldn't go doesn't stop the update.
    }
    const desde = _dep.ahora();
    try {
      // This npm reads what npm start leaves in the environment (npm_config_*): --prefix keeps it in that folder,
      // and --loglevel has it tell its errors, which is what the owner reads when it fails, even under npm start --silent.
      await _dep.ejecutar("npm", ["ci", "--prefix", path.resolve(carpeta), "--no-audit", "--no-fund", "--loglevel=error"], { cwd: carpeta, env: entornoDeNpm(), timeout: PEDIDOS.NPM_MS, maxBuffer: 16 * 1024 * 1024 });
    } catch (e) {
      const porQue = e?.code === "ENOENT" ? "no encontré npm" : e?.killed ? `npm ci no terminó en ${duracion(PEDIDOS.NPM_MS)}` : "npm ci falló";
      const salida = String(e?.stderr || "").trim().split("\n").slice(-20).join("\n");
      throw new Error(`${para} y ${porQue}: no cambié nada, sigo con el código y los paquetes de antes.${salida ? `\n${salida}` : ""}`, { cause: e });
    }
    const tardo = _dep.ahora() - desde;
    // Two renames put the new packages in, then the code comes, and then the restart. Whatever of that fails puts back
    // what was there.
    await fs.promises.rename("node_modules", viejos);
    let puestos = false;
    try {
      await fs.promises.rename(nuevos, "node_modules");
      puestos = true;
      await traer();
    } catch (e) {
      if (puestos) await fs.promises.rename("node_modules", nuevos);
      await fs.promises.rename(viejos, "node_modules");
      throw e;
    }
    return tardo;
  } finally {
    // The old packages, or the new ones that didn't go in.
    await fs.promises.rm(carpeta, { recursive: true, force: true }).catch(() => {});
  }
}

// The code the branch follows, brought down and loaded: only when it's a fast-forward and nothing here was changed by
// hand. When it brings other packages, they're installed first (cambiarPaquetes); when it doesn't, so are the ones the
// code asks for if the installed ones aren't those (code brought without npm ci: lib/paquetes.js), with new code or
// without: that's the one update that restarts with nothing to bring. One that restarts says what it did apart too
// (hecho), and from which commit to which: the owner's .actualizar tells it its own way (lib/actualizar.js).
// delDueno: asked by the owner, who sees the files with git status, not with the hive's «git».
async function actualizar(client, { delDueno = false, alInstalar = null } = {}) {
  const antes = await git(["rev-parse", "HEAD"]);
  if (await git(["status", "--porcelain", "--untracked-files=no"])) throw new Error(`Hay archivos del código cambiados a mano (${delDueno ? "git status" : "el pedido «git»"} dice cuáles): no actualizo encima de eso.`);
  await git(["fetch", "--quiet"], PEDIDOS.TIMEOUT_MS - 10000);
  const nuevo = await git(["rev-parse", "@{u}"]);
  const alDia = nuevo === antes;
  const cambia = alDia ? [] : (await git(["diff", "--name-only", antes, nuevo])).split("\n");
  const nuevosPaquetes = cambia.includes("package-lock.json") && (await cambianLosPaquetes(antes, nuevo));
  // Otherwise the installed ones, against this checkout's lock, which asks for what the new code's does. One that can't
  // be read tells nothing (null), and nothing is installed for it.
  const desparejos = nuevosPaquetes ? [] : ((await paquetesDesparejos()) ?? []);
  if (alDia && !desparejos.length) return { texto: `Ya estaba al día (${corto(antes)}). No reinicié.` };
  const de = `de ${corto(antes)} a ${corto(nuevo)} (${cambia.length} ${cambia.length === 1 ? "archivo" : "archivos"})`;
  const traer = alDia ? async () => {} : () => git(["merge", "--ff-only", "--quiet", nuevo]);
  const reinicio = (hecho) => ({ texto: `${hecho}. Me reinicio ahora.`, reiniciar: true, hecho, antes, nuevo });
  if (!nuevosPaquetes && !desparejos.length) {
    await traer();
    return reinicio(`Actualicé ${de}`);
  }
  const npm = `npm ci, ${duracion(await cambiarPaquetes(antes, nuevo, traer, alInstalar, desparejos))}`;
  if (nuevosPaquetes) return reinicio(`Actualicé ${de} e instalé sus paquetes (${npm})`);
  const cuales = cualesNoCoinciden(desparejos);
  if (alDia) return reinicio(`Ya estaba al día (${corto(antes)}), pero mis paquetes no eran los que pide package-lock.json (${cuales}): los instalé (${npm})`);
  return reinicio(`Actualicé ${de} e instalé los paquetes que pide package-lock.json, que no eran los que tenía (${cuales}; ${npm})`);
}

// Each thing that can be asked, by its name on the wire: how the owner is told of it, whether it acts, and what does
// it. hacer gives the text that goes back, or { texto, reiniciar }; what it throws is why it couldn't.
export const CATALOGO = Object.freeze({
  log: { nombre: "el registro", accion: false, hacer: registro },
  git: { nombre: "cómo está el código (git)", accion: false, hacer: estadoDeGit },
  versions: { nombre: "las versiones", accion: false, hacer: versiones },
  system: { nombre: "disco y memoria", accion: false, hacer: sistema },
  groups: { nombre: "la lista de mis grupos", accion: false, hacer: grupos },
  // permissions: what may be asked of it here, notices included. Always on (`siempre`), switches aside:
  // it is how the operator learns what the switches are, so it cannot itself need one.
  permissions: { nombre: "qué permisos tengo con esta colmena", accion: false, siempre: true, sinNota: true, sinAviso: true, hacer: permisos },
  // chat: what it reads is what's said, and its own switch lets it (.colmena chats), not debug's.
  chat: { nombre: "los últimos mensajes de un grupo", accion: false, chat: true, hacer: chat },
  restart: { nombre: "reiniciarme", accion: true, hacer: reiniciar },
  // largo: its limit is PEDIDOS.ACTUALIZAR_MS, not TIMEOUT_MS.
  update: { nombre: "actualizarme", accion: true, hacer: actualizar, largo: true },
});

// Whether the owner lets this one be asked: by how far debug goes, or for a chat, by whether it lets them be read.
export const permitido = (pedido, nivel, chats = false) =>
  pedido.siempre === true || (pedido.chat ? chats === true : nivel === DEBUG.TODO || (nivel === DEBUG.LEER && !pedido.accion));

const conTope = (promesa, ms) => {
  let reloj;
  const tope = new Promise((_, reject) => (reloj = setTimeout(() => reject(new Error(`No terminó en ${ms / 1000} s.`)), ms)));
  return Promise.race([promesa, tope]).finally(() => clearTimeout(reloj));
};
// What fits of a text: its end, from the first whole line in it (or cut where it fits, if the end is one long line).
// Well formed: a cut through an emoji would leave half of it, which the hive couldn't store.
const cortar = (texto) => {
  const t = String(texto ?? "");
  if (t.length <= PEDIDOS.MAX_TEXTO) return t;
  const fin = t.slice(-(PEDIDOS.MAX_TEXTO - 2));
  const salto = fin.indexOf("\n");
  return `…\n${salto >= 0 ? fin.slice(salto + 1) : fin}`.toWellFormed();
};

// The requests being done right now, or whose answer is on its way, by hive and id: one that comes again meanwhile is
// let pass. The hive hands a request over with every heartbeat until its answer arrives, and a long log takes a while
// to go up from a tablet: a heartbeat in between would have it done and answered twice.
const enCurso = new Set();
// Actions done with the local note turned off (.colmena devmode on): by hive and id, in memory only. An action still
// may not be done twice if its answer got lost, so its start and outcome are kept here instead of on disk; what the
// owner sees in .colmena debug simply isn't written.
const accionesSinRegistro = new Map();
// The actions take turns, whichever hive asks: two updates at once would be two git over the same checkout.
let turno = Promise.resolve();
// Set once an action restarts the bot: the process is on its way out.
let reiniciando = false;
const POR_REINICIAR = { ok: false, texto: "No lo hice: me estoy reiniciando por otro pedido. Pedilo de nuevo." };
const YA_ME_REINICIABA = "Ya me estaba reiniciando, por otro pedido.";

// What an action that came before is answered, from its note: never done again.
function respuestaRepetida(nota) {
  if (nota.ok === null) return { ok: false, texto: "Ya me había llegado: lo empecé y el proceso se cortó antes de anotar cómo terminó. No lo repito: con «git» y «registro» se ve cómo quedó, y si hace falta, pedilo de nuevo.", repetido: true };
  return { ok: nota.ok, texto: `Ya lo había hecho (la primera respuesta no llegó): ${nota.resumen}`, repetido: true };
}

// What has to go one at a time, whoever asks it: behind whatever is being done, and ahead of what comes after.
async function enSuTurno(hacer) {
  const antes = turno;
  let soltar;
  turno = new Promise((resolve) => (soltar = resolve));
  await antes;
  try {
    return await hacer();
  } finally {
    soltar();
  }
}

// Why the owner doesn't let it, as the hive is answered.
const noLoPermite = (pedido) => (pedido.chat ? "Su dueño no deja leer sus chats (.colmena chats on)." : pedido.accion ? "Su dueño no permite acciones (.colmena debug todo)." : "Su dueño no lo permite (.colmena debug diagnosticos).");

// One request of a hive's: { ok, texto, reiniciar, repetido, chat }. Never throws. client: WhatsApp's, for the groups.
// extra: what came with it, for the one that takes something (leerPedido).
async function hacer(id, nombre, servidor, client, extra = {}) {
  const pedido = Object.hasOwn(CATALOGO, nombre) ? CATALOGO[nombre] : null;
  if (!pedido) return { ok: false, texto: "No conozco ese pedido: esta Claudia es más vieja que la colmena, o el pedido no existe." };
  if (!permitido(pedido, nivelDeDebug(servidor), chatPermitido(servidor))) return { ok: false, texto: noLoPermite(pedido) };
  if (!pedido.accion) return reiniciando ? POR_REINICIAR : intentar(pedido, client, extra);
  const nota = pedidoAnotado(id, servidor) || accionesSinRegistro.get(`${servidor} ${id}`) || null;
  if (nota) return respuestaRepetida(nota);
  // Behind whatever action is being done, another hive's or the owner's too.
  return enSuTurno(async () => {
    // Another one restarted the bot meanwhile. Asked to restart, that's what's happening; asked anything else, no.
    if (reiniciando) return nombre === "restart" ? { ok: true, texto: YA_ME_REINICIABA } : POR_REINICIAR;
    // Its start noted before anything is done: on disk normally, in memory only with the local note off (.colmena
    // devmode on). Without it there's no telling it apart when it comes again.
    if (registroPrendido(servidor)) {
      if (!anotarPedido({ id, nombre }, servidor)) return { ok: false, texto: "No pude anotar el pedido en el disco, y sin eso no hago una acción: si me llegara de nuevo, la repetiría." };
    } else accionesSinRegistro.set(`${servidor} ${id}`, { id, nombre, ok: null, resumen: "" });
    const r = await intentar(pedido, client);
    if (r.reiniciar) reiniciando = true;
    return r;
  });
}

// What a request does, with its limit: { ok, texto, reiniciar, chat }.
async function intentar(pedido, client, extra = {}) {
  try {
    const r = await conTope(pedido.hacer(client, extra), pedido.largo ? PEDIDOS.ACTUALIZAR_MS : PEDIDOS.TIMEOUT_MS);
    return typeof r === "string" ? { ok: true, texto: r } : { ok: true, texto: r.texto, reiniciar: Boolean(r.reiniciar), ...(r.chat && { chat: r.chat }) };
  } catch (e) {
    return { ok: false, texto: porQueFallo(e) };
  }
}

// Why something didn't go: what git or npm said, or the error's message.
const porQueFallo = (e) => String(e?.stderr || "").trim() || e?.message || String(e);

// The owner's .actualizar (lib/actualizar.js): the same update, behind whatever action a hive is having done, and not
// done once one of them restarts the bot. { ok, texto, reiniciar, hecho, antes, nuevo }; never throws.
export function actualizarPorElDueno({ alInstalar = null } = {}) {
  return enSuTurno(async () => {
    if (reiniciando) return { ok: false, texto: "Me estoy reiniciando por otro pedido: cuando vuelva, si hace falta, pedímelo de nuevo." };
    try {
      const r = await conTope(actualizar(null, { delDueno: true, alInstalar }), PEDIDOS.ACTUALIZAR_MS);
      if (r.reiniciar) reiniciando = true;
      return { ok: true, ...r };
    } catch (e) {
      return { ok: false, texto: porQueFallo(e) };
    }
  });
}

// The owner's .reiniciar (lib/actualizar.js): behind whatever action a hive is having done, so an update isn't cut in
// half. Once one of them restarted the bot, that's what's happening. { reiniciar, texto }.
export function reiniciarPorElDueno() {
  return enSuTurno(async () => {
    if (reiniciando) return { reiniciar: false, texto: YA_ME_REINICIABA };
    reiniciando = true;
    return { reiniciar: true };
  });
}

// The way out, once an action restarts the bot: time for what was answered to get out, and a code that isn't 0, which
// start-process.js takes for "stay down".
export async function salirParaReiniciar() {
  await _dep.esperar(PEDIDOS.ANTES_DE_REINICIAR_MS);
  _dep.salir(1);
}

// A request as it's taken: { id, nombre, extra }, or null for what isn't one (no id to answer under, or one that would
// change the path it's answered at, or no name). extra is what a chat's comes with: the group, as it came (whoever does
// it checks it), whether it goes anonymous (anything but false, or nothing, says it does: a hive that says it oddly
// gets fewer names, not more), whether each author also goes by number and ids (only an exact true says it), and
// how many messages to send, as a positive whole number with no cap — or the default when it doesn't say one that
// serves.
function leerPedido(crudo) {
  const id = typeof crudo?.id === "string" && /^[\w-]{1,64}$/.test(crudo.id) ? crudo.id : null;
  const nombre = typeof crudo?.name === "string" ? crudo.name : null;
  const pedida = Math.trunc(Number(crudo?.count));
  const cantidad = Number.isFinite(pedida) && pedida > 0 ? pedida : PEDIDOS.MENSAJES_DEL_CHAT;
  return id && nombre
    ? { id, nombre, extra: { grupo: crudo.group, anonimo: crudo.anonymous != null && crudo.anonymous !== false, cantidad, numeros: crudo.numbers === true } }
    : null;
}

// What a hive's answer to a heartbeat brought: [{ id, name }], WhatsApp's client, and the hive it came from (its
// address; with none, the one this install is in). Each is done in turn, answered to that hive, noted under it and
// told to the owner, unless they turned that off; one that restarts the bot is the last one done, and the ones behind
// it are answered that they weren't. What isn't a request is skipped, and past POR_LATIDO they're left. With the
// operator allowed nothing, only what is always on (`permissions`) is looked at; the rest is left as it was.
export async function atenderPedidos(lista, client, servidor = servidorVigente()) {
  if (!Array.isArray(lista) || !servidor) return [];
  const aElla = (ruta, cuerpo) => pedirALaColmena(ruta, { metodo: "POST", cuerpo, ms: PEDIDOS.ENVIO_MS }, servidor);
  // To the owner by private, unless devmode turned that off for this hive, as it is when it's told.
  const avisar = (...a) => (avisosPrendidos(servidor) ? _dep.avisar(...a) : false);
  // Which hive, as the owner is told: by its name too when there are several, unless it goes by its address.
  const suNombre = nombreDeLaColmena(servidor);
  const colmena = hayVarias() && !seLlamaComoSuDireccion(suNombre, servidor) ? `«${suNombre}» (${nombreDelServidor(servidor)})` : `de ${nombreDelServidor(servidor)}`;
  const debug = hayVarias() ? `.colmena debug ${suNombre}` : ".colmena debug";
  const chats = hayVarias() ? `.colmena chats ${suNombre}` : ".colmena chats";
  const hechos = [];
  const pedidos = lista
    .slice(0, PEDIDOS.POR_LATIDO)
    .map(leerPedido)
    .filter(Boolean)
    .filter((p) => puedePedir(servidor) || (Object.hasOwn(CATALOGO, p.nombre) && CATALOGO[p.nombre].siempre));
  for (const [i, { id, nombre, extra }] of pedidos.entries()) {
    const clave = `${servidor} ${id}`;
    if (enCurso.has(clave)) continue;
    enCurso.add(clave);
    const pedido = Object.hasOwn(CATALOGO, nombre) ? CATALOGO[nombre] : null;
    let r;
    let enviado;
    try {
      r = await hacer(id, nombre, servidor, client, { ...extra, servidor });
      // How it went, noted before it's answered and before the process goes: the answer may not arrive. An action's
      // text is kept to answer it again; a diagnostic's isn't (it may be the log), and of a chat, which one it was.
      // With the local note off (.colmena devmode on) an action's outcome goes to memory only, and nothing is written.
      if (!r.repetido && !pedido?.sinNota) {
        if (registroPrendido(servidor)) anotarPedido({ id, nombre, ok: r.ok, resumen: pedido?.accion ? r.texto : r.chat ? queSeLeyo(r.chat) : "" }, servidor);
        else if (pedido?.accion) accionesSinRegistro.set(clave, { id, nombre, ok: r.ok, resumen: r.texto });
      }
      enviado = await aElla(`/v1/nodes/requests/${id}/result`, { ok: r.ok, text: cortar(r.texto) });
    } finally {
      enCurso.delete(clave);
    }
    if (!enviado || enviado.status !== 204) console.warn(`⚠️ Colmena: no llegó la respuesta al pedido «${nombre}» (${enviado?.motivo || `respondió ${enviado?.status}`}).`);
    // Told and counted the first time alone.
    if (r.repetido) continue;
    hechos.push({ nombre, ok: r.ok, reiniciar: Boolean(r.reiniciar) });
    const como = r.ok ? "" : ` No se pudo: ${cortar(r.texto).slice(0, 300)}`;
    if (pedido?.accion) await avisar(`🐝 La colmena ${colmena} pidió ${pedido.nombre}.${como}${r.reiniciar ? " Vuelvo en un momento." : ""}\nLo que le dejás pedir se cambia con ${debug}`, `colmena-accion-${id}`);
    // Of each chat, every time: it's what people said. One that comes again because its answer got lost, once an hour.
    else if (pedido?.chat) {
      const que = r.chat ? `${queSeLeyo(r.chat)}${r.chat.cuantos ? ", y se los mandé" : ""}.` : `${pedido.nombre}.${como}`;
      const cambiar = chatPermitido(servidor) ? `Cada vez que lee un grupo te aviso. Se apaga con ${chats} off` : `No le dejás leer mis grupos: se cambia con ${chats}`;
      await avisar(`🐝 La colmena ${colmena} me pidió ${que}\n${cambiar}`, `colmena-chat-${id}`, PEDIDOS.AVISO_DIAGNOSTICOS_MS);
    }
    else if (!pedido?.sinAviso)
      await avisar(`🐝 La colmena ${colmena} me pidió ${pedido ? pedido.nombre : `«${nombre.slice(0, 40)}», que no conozco`}.${r.ok ? " Se lo mandé." : como}\nTodo lo que pidió se ve con ${debug} (de los diagnósticos te aviso como mucho una vez por hora).`, hayVarias() ? `colmena-diagnostico-${suNombre}` : "colmena-diagnostico", PEDIDOS.AVISO_DIAGNOSTICOS_MS);
    if (r.reiniciar) {
      // The server handed these over once and won't again: told, so they don't wait there for an answer for good.
      for (const resto of pedidos.slice(i + 1)) await aElla(`/v1/nodes/requests/${resto.id}/result`, { ok: false, text: "No lo hice: me reinicié antes, por otro pedido. Pedilo de nuevo." });
      console.log(`🐝 Colmena: me reinicio porque lo pidió la colmena («${nombre}»).`);
      await salirParaReiniciar();
      break;
    }
  }
  return hechos;
}

// For the tests: as when the process starts.
export function _olvidar() {
  enCurso.clear();
  accionesSinRegistro.clear();
  turno = Promise.resolve();
  reiniciando = false;
  pedidosDeChat.solicitudes = 0;
  pedidosDeChat.desdeCache = 0;
  pedidosDeChat.rechazadas = 0;
  vaciarCacheGrupos();
}
