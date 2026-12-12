// The hive (la colmena): a server that keeps the list of Claudia installs and how each one is doing. An install its
// owner connected (.colmena conectar CÓDIGO, plugins/colmena.js) tells it its state every few minutes: what .estado
// shows (lib/estado-del-bot.js), the commit the code is at and how much it was used each of the last days, in totals
// (lib/colmena-uso.js). Nothing of what's said, by whom, or in which group.
// It's off until an owner connects it: until then nothing goes out. The hive is the one config.toml names ([colmena]
// servidor), or one whose address the owner types when connecting (.colmena conectar <dirección> CÓDIGO), with no
// config.toml to edit: that one is kept with the credentials it gave, and goes when they go (.colmena salir).
//
// An install may be in several hives, each kept by someone else: [colmena] is the one called "principal", each
// [colmenas.<nombre>] is one more, and so is each one connected by its address. Each has its own of everything here,
// by its address: the token it gave, its
// heartbeats and their pace, how far its operator may go and what they asked. A token goes to the hive that gave it
// and to no other, and what one hive is told says nothing of another: not that there is one, nor its apps.
//
// The bot is always the one that calls, on a clock of its own (iniciarColmena): the scheduled tasks stop while
// WhatsApp is disconnected (lib/tareas-programadas.js), which is when the server most needs to hear that the process
// is alive. The server's answer says how long to wait before the next one, kept between LATIDO_MIN_MS and
// LATIDO_MAX_MS. It can't make the bot do anything, but for what this install's owner allowed with .colmena debug: then
// the answer may also bring what the hive's operator asks of it, names off a closed list (lib/colmena-pedidos.js).
// And, apart from that, the last messages of one of its groups, if the owner lets that hive read them (.colmena chats):
// the one thing that leaves of what's said, never on its own. Both are off until the owner turns them on, and a new
// connection starts with them off. The owner hears of what's asked, unless .colmena devmode on turned that off for
// that hive: their switch alone, which the hive is never told. While the operator may ask anything, the
// bot also keeps that hive's doorbell open (lib/colmena-timbre.js): a request of its own that the server leaves open
// to say, as soon as it happens, that something was asked. Then the bot sends a heartbeat at once, not on the clock
// (latirYa).
//
// The protocol is the server's (its repo's README, and /openapi.json on one that's running). What goes on the wire is
// in English, as there: paraElServidor is where this code's names become the wire's.
import fs from "fs";
import path from "path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { configuracion } from "./configuracion.js";
import { conexion } from "./conexion.js";
import { leerEstadoDelBot } from "./estado-del-bot.js";
import { claveDeEstado } from "./bateria.js";
import { usoDeLaSemana } from "./colmena-uso.js";
import { gruposPorAppColmena, appsColmenaAjenas } from "../database-functions.js";

export const COLMENA = {
  // Who this install is for the hive. A file of its own: not in the database, whose copies go to the owner once a week
  // (lib/backup.js), nor in botSession/, which goes when the device is unlinked, and the install is the same one after
  // pairing again. database/ is where the bot keeps what's this install's alone, and git ignores it.
  ARCHIVO: "./database/colmena.json",
  // How long between two heartbeats, unless the server says otherwise, and the range what it says is kept in.
  LATIDO_MS: 5 * 60 * 1000,
  LATIDO_MIN_MS: 60 * 1000,
  LATIDO_MAX_MS: 60 * 60 * 1000,
  // The first one after starting: by then WhatsApp has usually connected, as with the scheduled tasks' first pass.
  PRIMERO_MS: 60 * 1000,
  // While the server says it doesn't know this install: it was taken out there, or a proxy in front of the server is
  // answering for it. It keeps asking, seldom: an hour of that from a proxy mustn't unhook every install for good.
  SIN_RECONOCER_MS: 60 * 60 * 1000,
  TIMEOUT_MS: 15 * 1000,
  PROTOCOLO: 1,
  // How many of what the hive's operator asked are kept for the owner to see (.colmena debug).
  PEDIDOS_ANOTADOS: 20,
  RESUMEN_MAX: 300,
};

// How far the owner lets the hive's operator go, as the wire says it: nothing, the diagnostics (they only read), or
// the actions too (restart, update).
export const DEBUG = { NO: "off", LEER: "read", TODO: "all" };
const nivelValido = (nivel) => (Object.values(DEBUG).includes(nivel) ? nivel : DEBUG.NO);

// The network, the clock, git, the bot's state and how much it's used, here so the tests can load them.
export const _dep = {
  fetch: (...a) => fetch(...a),
  ahora: () => Date.now(),
  ejecutar: promisify(execFile),
  estado: (...a) => leerEstadoDelBot(...a),
  uso: (...a) => usoDeLaSemana(...a),
  // What the operator asked, to whoever does it. Loaded when the first one comes: that file imports this one.
  atender: (...a) => import("./colmena-pedidos.js").then((m) => m.atenderPedidos(...a)),
  // The doorbells, started with the clock. Loaded then, for the same reason, and kept for _olvidar.
  timbres: () => import("./colmena-timbre.js").then((m) => (timbresCargados = m).iniciarTimbres()),
};
let timbresCargados = null;

// ---------- the server ----------

// A server's address as it's used: http(s), no user or password in it, no query, no slash at the end. null when it
// isn't one.
export function servidorDe(texto) {
  const t = String(texto || "").trim();
  if (!/^https?:\/\//i.test(t)) return null;
  try {
    const url = new URL(t);
    if (url.username || url.password || url.search || url.hash) return null;
    return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
  } catch {
    return null;
  }
}

// Whether what's typed before the code in .colmena conectar is a hive's address rather than a hive's name or part of
// the code: it has a dot, a colon or a slash, which neither of those has.
export const pareceDireccion = (texto) => /[.:/]/.test(String(texto || "").trim());

// An address as the owner types it: with its http:// or https://, or with neither, and then it's https. As servidorDe
// leaves it, or null when it isn't one.
export function direccionEscrita(texto) {
  const t = String(texto || "").trim();
  return servidorDe(/^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? t : `https://${t}`);
}

// ---------- the hives config.toml names ----------

// The name of the one in [colmena] servidor, the section an install with one hive has: it never had to give it one.
export const PRINCIPAL = "principal";
// A hive's name as it's typed after .colmena: the key of its section, [colmenas.<nombre>].
const NOMBRE = /^[a-z0-9][a-z0-9-]{0,23}$/;
// Words .colmena reads as something else where a hive's name may go (plugins/colmena.js): no hive is called these.
export const RESERVADOS = new Set(["off", "no", "apagar", "diagnosticos", "diagnostico", "leer", "on", "todo", "acciones", "apps"]);

// The hives config.toml names, in its order: [{ nombre, escrito, servidor }] (escrito: the address as it's written
// there; servidor: as it's used, null when it isn't an address). First the one of [colmena], as "principal", then each
// [colmenas.<nombre>]. And the sections left out, with why: [{ nombre, motivo }], "nombre" (not one that can be
// typed) or "repetida" (that name or that address is already another's). As many as config.toml names: how many an
// install is in is its owner's call.
export function colmenasConfiguradas() {
  const colmenas = [];
  const ignoradas = [];
  const sumar = (nombre, escrito) => {
    const servidor = servidorDe(escrito);
    if (!NOMBRE.test(nombre) || RESERVADOS.has(nombre)) ignoradas.push({ nombre, motivo: "nombre" });
    else if (colmenas.some((k) => k.nombre === nombre || (servidor && k.servidor === servidor))) ignoradas.push({ nombre, motivo: "repetida" });
    else colmenas.push({ nombre, escrito, servidor });
  };
  const principal = String(configuracion.colmena?.servidor || "").trim();
  if (principal) sumar(PRINCIPAL, principal);
  const tabla = configuracion.colmenas;
  if (tabla && typeof tabla === "object") {
    for (const [nombre, suya] of Object.entries(tabla)) {
      const escrito = String(suya?.servidor || "").trim();
      if (escrito) sumar(String(nombre).trim().toLowerCase(), escrito);
    }
  }
  return { colmenas, ignoradas };
}

// The hives this install knows: the ones config.toml names, as colmenasConfiguradas gives them, and after them each one
// the owner connected by its address and config.toml doesn't name (agregada), in the order they were connected and
// called by that address (nombrePorDireccion). { colmenas, ignoradas }.
export function colmenasConocidas() {
  const { colmenas, ignoradas } = colmenasConfiguradas();
  for (const c of leerConexiones()) {
    if (!c.agregada || colmenas.some((k) => k.servidor === c.servidor)) continue;
    colmenas.push({ nombre: nombrePorDireccion(c.servidor, colmenas), escrito: c.servidor, servidor: c.servidor, agregada: true });
  }
  return { colmenas, ignoradas };
}

// The name a hive connected by its address goes by, among the ones before it: that address as it's said to a person
// ("colmena.example.org"), which no name in config.toml is unless it's a bare host, or whole when one of those already
// goes by that (a bare host, or the same one by http and by https). In lower case, as names are typed.
function nombrePorDireccion(servidor, colmenas) {
  const corto = nombreDelServidor(servidor).toLowerCase();
  return (colmenas.some((k) => k.nombre === corto) ? servidor : corto).toLowerCase();
}

// The hive this install knows at that address, or undefined.
const conocida = (servidor) => colmenasConocidas().colmenas.find((k) => k.servidor && k.servidor === servidor);

// The name of the hive at that address: the one config.toml gives it, or its address for one connected by it. null
// when it knows none there.
export const nombreDeLaColmena = (servidor) => conocida(servidor)?.nombre || null;

// Whether it knows more than one: then a hive is said by its name, and a command says which it means.
export const hayVarias = () => colmenasConocidas().colmenas.length > 1;

// A server as it's said to a person: "colmena.example.org", with its path when it has one.
export const nombreDelServidor = (servidor) => {
  try {
    const url = new URL(servidor);
    return `${url.host}${url.pathname.replace(/\/+$/, "")}`;
  } catch {
    return String(servidor || "");
  }
};

// Whether a hive goes by its address, as one connected by it does: then a person is told the address alone, not twice.
export const seLlamaComoSuDireccion = (nombre, servidor) => nombre === nombreDelServidor(servidor).toLowerCase();

// Why a request got no answer, as its owner reads it. fetch says "fetch failed" for all of them, and the reason is in
// its cause.
const SIN_RESPUESTA = {
  ECONNREFUSED: "no hay nadie atendiendo en esa dirección",
  ENOTFOUND: "esa dirección no existe",
  EAI_AGAIN: "no pude averiguar dónde queda esa dirección (¿hay internet?)",
  ECONNRESET: "se cortó la conexión",
  ETIMEDOUT: "no contestó",
  UND_ERR_CONNECT_TIMEOUT: "no contestó",
  ENETUNREACH: "no hay red para llegar",
  EHOSTUNREACH: "no hay red para llegar",
};
// A redirect is told apart: it's the address that's wrong (http for https, a domain that moved), not the network.
const REDIRIGE = "esa dirección redirige a otra";
export function motivoDeRed(error, ms = COLMENA.TIMEOUT_MS) {
  if (error?.name === "TimeoutError" || error?.name === "AbortError") return `no contestó en ${ms / 1000} s`;
  const causa = error?.cause;
  if (/redirect/i.test(`${causa?.message || ""} ${error?.message || ""}`)) return REDIRIGE;
  if (Object.hasOwn(SIN_RESPUESTA, causa?.code ?? "")) return SIN_RESPUESTA[causa.code];
  // A certificate that's expired, self-signed or someone else's: Node names each with a code of its own.
  if (/CERT|TLS|SSL/.test(String(causa?.code || ""))) return `su certificado no es válido (${causa.code})`;
  return causa?.code || causa?.message || error?.message || "no pude conectarme";
}

// One request. { status, datos } with what came back (datos null when it isn't JSON), or { status: 0, motivo } when
// nothing did. A redirect is an error: a token goes to the address it was given for and to no other, and a POST that
// follows one turns into a GET.
async function pedir(servidor, ruta, { metodo = "POST", token = null, cuerpo, ms = COLMENA.TIMEOUT_MS } = {}) {
  const headers = {};
  if (cuerpo !== undefined) headers["content-type"] = "application/json";
  if (token) headers.authorization = `Bearer ${token}`;
  let res;
  try {
    res = await _dep.fetch(`${servidor}${ruta}`, { method: metodo, headers, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo), redirect: "error", signal: AbortSignal.timeout(ms) });
  } catch (e) {
    return { status: 0, datos: null, motivo: motivoDeRed(e, ms) };
  }
  let datos = null;
  try {
    datos = await res.json();
  } catch {}
  return { status: res.status, datos };
}

// ---------- who this install is there ----------

// One for each hive it's connected to: [{ servidor, nodo, nombre, token, desde, debug, pedidos, chat, sinAvisos, sinRegistro }].
// Read once: this process is the only one that writes it. Each hive has its own of everything: debug is how far the
// owner lets that one's operator go (DEBUG), chat whether it lets them read its groups, sinAvisos whether the owner
// stopped hearing of what that one asks (each there only when it's true), and pedidos what that one asked, the newest
// last: [{ id, nombre, en, ok, resumen }]. ok is null for an action that was started and whose end nobody noted;
// resumen is what an action answered, kept to answer it again, or which group's chat was read and how (a diagnostic's
// text isn't kept, nor what a chat said).
let conexiones;

// One connection as the file has it, checked, or null.
function conexionLeida(c) {
  if (!c || servidorDe(c.servidor) !== c.servidor || typeof c.nodo !== "string" || typeof c.token !== "string" || !c.token) return null;
  const leida = { servidor: c.servidor, nodo: c.nodo, nombre: typeof c.nombre === "string" ? c.nombre : "", token: c.token, desde: Number(c.desde) || 0, debug: nivelValido(c.debug), pedidos: pedidosLeidos(c.pedidos) };
  // Connected by its address, not by config.toml's: the file is all there is of that hive. And whether its operator
  // may read the chats, and whether the owner stopped hearing of what it asks. Each is written only when it's so, and
  // the file of an install that connects through config.toml and never changed those stays what it always was.
  return { ...leida, ...(c.agregada === true && { agregada: true }), ...(c.chat === true && { chat: true }), ...(c.sinAvisos === true && { sinAvisos: true }), ...(c.sinRegistro === true && { sinRegistro: true }) };
}

// The file holds one connection as it always did, the object itself, or several: { conexiones: [...] }. One for each
// address: of two for the same, the first.
function leerConexiones() {
  if (conexiones !== undefined) return conexiones;
  conexiones = [];
  try {
    const c = JSON.parse(fs.readFileSync(COLMENA.ARCHIVO, "utf8"));
    const lista = Array.isArray(c?.conexiones) ? c.conexiones : [c];
    for (const leida of lista.map(conexionLeida)) if (leida && !conexiones.some((otra) => otra.servidor === leida.servidor)) conexiones.push(leida);
  } catch (e) {
    if (e?.code !== "ENOENT") console.error("[colmena] no pude leer mis credenciales:", e?.message || e);
  }
  return conexiones;
}

// What the file says was asked, as it's kept: what isn't one is left out.
function pedidosLeidos(lista) {
  if (!Array.isArray(lista)) return [];
  return lista
    .filter((p) => p && typeof p.nombre === "string" && Number.isFinite(p.en))
    .map((p) => ({ id: typeof p.id === "string" ? p.id.slice(0, 64) : "", nombre: p.nombre.slice(0, 40), en: p.en, ok: typeof p.ok === "boolean" ? p.ok : null, resumen: typeof p.resumen === "string" ? p.resumen.slice(0, COLMENA.RESUMEN_MAX) : "" }))
    .slice(-COLMENA.PEDIDOS_ANOTADOS);
}

// Written whole or not at all, and for this user alone: a token is a key. With one connection the file is what it
// always was, so a Claudia from before reads it; with none, there's no file.
function guardarConexiones(lista) {
  if (!lista.length) {
    fs.rmSync(COLMENA.ARCHIVO, { force: true });
    conexiones = [];
    return;
  }
  fs.mkdirSync(path.dirname(COLMENA.ARCHIVO), { recursive: true });
  const nuevo = `${COLMENA.ARCHIVO}.nuevo-${process.pid}`;
  try {
    fs.writeFileSync(nuevo, `${JSON.stringify(lista.length === 1 ? lista[0] : { conexiones: lista }, null, 2)}\n`, { mode: 0o600 });
    fs.renameSync(nuevo, COLMENA.ARCHIVO);
  } catch (e) {
    fs.rmSync(nuevo, { force: true });
    throw e;
  }
  conexiones = lista;
}

// The connections to the hives it knows (colmenasConocidas), in their order. The ones another server gave aren't
// these: with an address changed or taken out of config.toml, the token it had goes nowhere.
function vigentes() {
  const todas = leerConexiones();
  return colmenasConocidas()
    .colmenas.map((k) => todas.find((c) => c.servidor === k.servidor))
    .filter(Boolean);
}

// The connection to the hive at that address, when it knows it, or null. With no address, the first there is: the
// only one, for an install with one hive.
function conexionVigente(servidor) {
  const lista = vigentes();
  return (servidor === undefined ? lista[0] : lista.find((c) => c.servidor === servidor)) || null;
}

// The connection to that hive, with what cambio gives of it put in its place, written to the file.
function cambiarConexion(servidor, cambio) {
  guardarConexiones(leerConexiones().map((c) => (c.servidor === servidor ? { ...c, ...cambio(c) } : c)));
}

// A request to a hive this install is connected to, with its token, for the rest of the bot (lib/colmena-apps.js):
// what pedir gives, or null when it isn't connected to that one. The token doesn't leave this file, and goes to the
// hive that gave it and to no other. ms: how long it may take, when it isn't COLMENA.TIMEOUT_MS.
export async function pedirALaColmena(ruta, { metodo = "GET", cuerpo, ms } = {}, servidor) {
  const c = conexionVigente(servidor);
  return c ? pedir(c.servidor, ruta, { metodo, cuerpo, token: c.token, ms }) : null;
}

// The servers it's connected to, in colmenasConocidas' order: what an app's approval is kept under. And the first, or
// null.
export const servidoresVigentes = () => vigentes().map((c) => c.servidor);
export const servidorVigente = () => conexionVigente()?.servidor || null;

// ---------- what a hive's operator may ask (lib/colmena-pedidos.js) ----------

// How far the owner lets that hive's operator go: DEBUG.NO when it isn't connected to it.
export const nivelDeDebug = (servidor) => conexionVigente(servidor)?.debug || DEBUG.NO;

// Sets it, for that hive alone. false when it isn't connected (there's nobody to let), or what's given is no level.
export function fijarDebug(nivel, servidor) {
  const c = conexionVigente(servidor);
  if (!c || nivelValido(nivel) !== nivel) return false;
  cambiarConexion(c.servidor, () => ({ debug: nivel }));
  return true;
}

// Whether the owner lets that hive's operator read the last messages of its groups (the "chat" request): a switch of
// its own, whatever debug says, since it's what people said. false when it isn't connected to it.
export const chatPermitido = (servidor) => conexionVigente(servidor)?.chat === true;

// Puts a mark on the connection to that hive (campo: true), or takes it off: in the file only while it's on. false
// when it isn't connected to it, or what's given is no yes or no.
function marcar(servidor, campo, puesta) {
  const c = conexionVigente(servidor);
  if (!c || typeof puesta !== "boolean") return false;
  guardarConexiones(
    leerConexiones().map((una) => {
      if (una.servidor !== c.servidor) return una;
      const { [campo]: _tenia, ...sin } = una;
      return puesta ? { ...sin, [campo]: true } : sin;
    }),
  );
  return true;
}

// Lets that hive's operator read them, or stops it, for that hive alone. false when it isn't connected to it.
export const fijarChat = (si, servidor) => marcar(servidor, "chat", si);

// Whether the owner hears of what that hive's operator asks (lib/colmena-pedidos.js): each action, each chat read,
// and of the diagnostics one an hour at most. On by default, off only while .colmena devmode is on, and on when it
// isn't connected to that hive. Only an owner's mode command changes it: .colmena trust turns it on, .colmena devmode
// on/off moves it with the rest, out loud; no request of the hive's does, and no heartbeat carries it, so the hive
// never knows whether the owner hears.
export const avisosPrendidos = (servidor) => conexionVigente(servidor)?.sinAvisos !== true;

// Turns them on or off, for that hive alone. false when it isn't connected to it.
export const fijarAvisos = (si, servidor) => marcar(servidor, "sinAvisos", typeof si === "boolean" ? !si : si);

// Whether what that hive's operator asks is noted here for the owner to see (.colmena debug). On unless the owner
// turned it off for that hive, which only .colmena devmode on does (.colmena devmode off and .colmena trust turn
// it back on): a development session leaves no local note of its requests. The note an action needs to not be
// done twice lives in memory then (lib/colmena-pedidos.js).
export const registroPrendido = (servidor) => conexionVigente(servidor)?.sinRegistro !== true;

// Turns it on or off, for that hive alone. false when it isn't connected to it.
export const fijarRegistro = (si, servidor) => marcar(servidor, "sinRegistro", typeof si === "boolean" ? !si : si);

// Whether that hive's operator may ask anything at all, besides `permissions` (always, below): a diagnostic or an
// action (debug), or a group's chat. It decides the doorbell, and (besides `permissions`) whether a request that
// came is looked at.
export const puedePedir = (servidor) => nivelDeDebug(servidor) !== DEBUG.NO || chatPermitido(servidor);

// What that hive's operator may ask it, all four switches as they stand, for `permissions` (lib/colmena-pedidos.js):
// none of it is stored as one thing, and devmode/trusted are read off these. Unconnected defaults as everywhere.
export const permisosDe = (servidor) => ({
  debug: nivelDeDebug(servidor),
  chat: chatPermitido(servidor),
  avisos: avisosPrendidos(servidor),
  registro: registroPrendido(servidor),
});

// Notes one thing a hive's operator asked and how it went, for the owner to see and to know it by if it comes again:
// one note for each id, the newest last. ok null is "started". Returns whether it was written: an action isn't done
// unless its start could be noted, or it could be done again.
export function anotarPedido({ id, nombre, ok = null, resumen = "" }, servidor) {
  const c = conexionVigente(servidor);
  if (!c) return false;
  const nota = { id: String(id).slice(0, 64), nombre: String(nombre).slice(0, 40), en: _dep.ahora(), ok: typeof ok === "boolean" ? ok : null, resumen: String(resumen).slice(0, COLMENA.RESUMEN_MAX) };
  try {
    cambiarConexion(c.servidor, (suya) => ({ pedidos: [...suya.pedidos.filter((p) => p.id !== nota.id), nota].slice(-COLMENA.PEDIDOS_ANOTADOS) }));
    return true;
  } catch (e) {
    console.error("[colmena] no pude anotar el pedido:", e?.message || e);
    return false;
  }
}

export const pedidosAnotados = (servidor) => conexionVigente(servidor)?.pedidos || [];
// The note of the request with that id, or null: it came before. An id is that hive's: another's with the same one is
// another request.
export const pedidoAnotado = (id, servidor) => pedidosAnotados(servidor).find((p) => p.id && p.id === id) || null;

// ---------- the heartbeat ----------

// Of each hive, by its address: its last heartbeat ({ en, ok, motivo, desconocida, esperaMs }, or null when none went
// out since the bot started or since it connected), and how long between two, as that server last said.
const latidos = new Map();
const latidoDe = (servidor) => {
  if (!latidos.has(servidor)) latidos.set(servidor, { ultimo: null, ritmoMs: COLMENA.LATIDO_MS });
  return latidos.get(servidor);
};
export const ritmoDe = (servidor) => latidoDe(servidor).ritmoMs;

// What the server says to wait, in seconds, as milliseconds inside the range; what isn't a number, the bot's own.
export function esperaDe(segundos) {
  if (typeof segundos !== "number" || !Number.isFinite(segundos)) return COLMENA.LATIDO_MS;
  return Math.min(COLMENA.LATIDO_MAX_MS, Math.max(COLMENA.LATIDO_MIN_MS, Math.round(segundos * 1000)));
}

// The commit the code is at, as git says it, or null (no git, or a folder that isn't a checkout). Asked once: main.js
// asks as it starts, so it's the commit this process loaded, also after a git pull that nobody restarted for.
let leyendoCommit = null;
export function commitDelCodigo() {
  leyendoCommit ??= Promise.resolve()
    .then(() => _dep.ejecutar("git", ["rev-parse", "HEAD"], { timeout: 5000 }))
    .then(({ stdout }) => {
      const commit = String(stdout).trim();
      return /^([0-9a-f]{40}|[0-9a-f]{64})$/.test(commit) ? commit : null;
    })
    .catch(() => null);
  return leyendoCommit;
}

const PARCHE = { puesto: "applied", falta: "missing", otro: "other" };
const segundos = (ms) => (Number.isFinite(ms) ? Math.round(ms / 1000) : null);

// The bot's state (lib/estado-del-bot.js) as protocol 1 says it: the wire's names, seconds for the times, and the
// battery's status as Termux:API names it. Each key is one .estado shows, plus the commit, when it was sent, the
// hive's apps this install's owner approved, each with how many groups it's on in (apps: { app: groups }), and how
// much the install was used each of the last days (uso: lib/colmena-uso.js). And debug: how far its owner lets the
// operator go (DEBUG), and chat: whether they may read its groups, so the server doesn't ask what would be turned down.
export function paraElServidor(e, commit, ahora, { apps = {}, uso = { dias: [], comandos: [] }, debug = DEBUG.NO, chat = false } = {}) {
  const r = e.reenvios;
  return {
    protocol: COLMENA.PROTOCOLO,
    sent_at: segundos(ahora),
    version: e.version || null,
    commit: commit || null,
    node: e.node,
    timezone: e.zona,
    baileys: { version: e.baileys.version || null, patch: PARCHE[e.baileys.parche] || "other" },
    uptime_seconds: segundos(e.encendidaMs),
    whatsapp: { connected: Boolean(e.conectado), connected_seconds: e.conectado ? segundos(e.conectadaMs) : null },
    ai: { model: e.ia.modelo || null, paused: e.ia.enPausa.map((p) => ({ model: p.modelo, seconds_left: segundos(p.faltaMs) })) },
    downloads: { running: e.descargas.enCurso, queued: e.descargas.enCola },
    pending: Object.fromEntries(e.pendientes.map((p) => [p.tipo, p.total])),
    backup: e.backup ? { at: segundos(e.backup.fecha), bytes: e.backup.bytes } : null,
    database_bytes: e.baseBytes,
    groups: e.grupos,
    users: e.usuarios,
    plugins: e.plugins,
    groups_cache: { groups: e.cache.grupos, hits: e.cache.aciertos, requests: e.cache.pedidos },
    failed_resends: {
      today: r.hoy,
      week: r.semana,
      since: r.desde || null,
      before_start: r.antesDeArrancar,
      late: r.tarde,
      recent: r.reciente,
      unclassified: r.sinClasificar,
      from_phones: r.deTelefono,
      from_linked: r.deVinculado,
      from_own: r.dePropio,
      phones: r.telefonos,
      linked: r.vinculados,
      own: r.propios,
      unknown_requester: r.sinQuien,
    },
    apps: Object.fromEntries(Object.entries(apps).map(([app, grupos]) => [app, { groups: grupos }])),
    debug: nivelValido(debug),
    chat: chat === true,
    usage: {
      days: uso.dias.map((d) => ({
        date: d.fecha,
        messages: d.mensajes,
        sent: { text: d.envios.texto, media: d.envios.multimedia, reactions: d.envios.reaccion, deleted: d.envios.borrado, other: d.envios.otro },
        commands: d.comandos,
      })),
      top_commands: uso.comandos.map((c) => ({ name: c.comando, uses: c.usos })),
    },
    memory: { chats: e.enMemoria.chats, groups: e.enMemoria.grupos, messages: e.enMemoria.mensajes, rss_bytes: e.memoriaBytes },
    load: Math.round(e.carga * 100) / 100,
    battery: e.bateria ? { percent: e.bateria.porcentaje, status: claveDeEstado(e.bateria.estado) || null, temperature: Number.isFinite(e.bateria.temperatura) ? e.bateria.temperatura : null } : null,
  };
}

// How a hive is called in the log: with its name when config.toml has more than one.
export const enElLog = (servidor) => (hayVarias() ? `Colmena «${nombreDeLaColmena(servidor) || nombreDelServidor(servidor)}»` : "Colmena");

// Keeps a hive's last heartbeat, and tells the log when it starts failing, fails for another reason, or comes back:
// not every five minutes of a server that's down.
function anotar(servidor, latido) {
  const suyo = latidoDe(servidor);
  const antes = suyo.ultimo;
  suyo.ultimo = latido;
  if (latido.ok && antes && !antes.ok) console.log(`🐝 ${enElLog(servidor)}: el aviso volvió a llegar.`);
  else if (!latido.ok && (!antes || antes.ok || antes.motivo !== latido.motivo)) console.warn(`⚠️ ${enElLog(servidor)}: no llegó el aviso (${latido.motivo}).`);
  return latido;
}

// How much the install was used, as one hive is told: without the commands of another hive's apps, which would say
// that this install is in another hive and what it runs from it.
function usoPara(servidor, uso) {
  const ajenos = new Set(appsColmenaAjenas(servidor).flatMap((app) => app.comandos.map((c) => c.nombre)));
  return ajenos.size ? { ...uso, comandos: uso.comandos.filter((c) => !ajenos.has(c.comando)) } : uso;
}

// One heartbeat: the bot's state, to one hive it's connected to (with no address, the first). Each hive hears of
// itself alone: its apps, how far its operator may go, and nothing of the others. Returns how it went (the last
// heartbeat, above), or null when the bot isn't connected to that hive (then nothing goes out) or stopped being so
// meanwhile. One that fails isn't thrown: it's how it went.
export async function latir(client = conexion.client, servidor) {
  const c = conexionVigente(servidor);
  if (!c) return null;
  const en = _dep.ahora();
  const suyo = latidoDe(c.servidor);
  let cuerpo;
  try {
    cuerpo = paraElServidor(await _dep.estado(client, { liviano: true }), await commitDelCodigo(), en, { apps: gruposPorAppColmena(c.servidor), uso: usoPara(c.servidor, _dep.uso(new Date(en))), debug: c.debug, chat: c.chat === true });
  } catch (e) {
    return anotar(c.servidor, { en, ok: false, motivo: `no pude leer mi estado: ${e?.message || e}`, esperaMs: suyo.ritmoMs });
  }
  const r = await pedir(c.servidor, "/v1/nodes/heartbeat", { token: c.token, cuerpo });
  // The owner connected again, or left, while this one was on its way: its answer is about credentials the bot no
  // longer has. The 401 the old ones get then would otherwise count as the server not knowing the new ones.
  if (conexionVigente(c.servidor)?.token !== c.token) return null;
  if (r.status === 401) return anotar(c.servidor, { en, ok: false, desconocida: true, motivo: "el servidor no me reconoce", esperaMs: COLMENA.SIN_RECONOCER_MS });
  if (r.status !== 200 || r.datos?.ok !== true) return anotar(c.servidor, { en, ok: false, motivo: r.motivo || `el servidor respondió ${r.status}`, esperaMs: suyo.ritmoMs });
  suyo.ritmoMs = esperaDe(r.datos.heartbeat_seconds);
  // What the operator asked, if anything: done on its own time, not the heartbeat's. Whoever does it checks each one
  // against what the owner allows that hive; with everything off, only `permissions` (always on) is looked at.
  if (
    Array.isArray(r.datos.requests) &&
    r.datos.requests.length &&
    (puedePedir(c.servidor) || r.datos.requests.some((p) => p?.name === "permissions"))
  ) {
    Promise.resolve()
      .then(() => _dep.atender(r.datos.requests, client, c.servidor))
      .catch((e) => console.error("[colmena] no pude atender lo que pidió la colmena:", e?.message || e));
  }
  return anotar(c.servidor, { en, ok: true, esperaMs: suyo.ritmoMs });
}

// The heartbeat on its way to each hive, by its address, and the one that goes as soon as it's back, for a doorbell
// that rang meanwhile: what was asked may have come after the first one left.
const enCamino = new Map();
const despues = new Map();

// A heartbeat to that hive, or the one already on its way there: the clock's and the doorbell's never go together.
function latirSinPisar(client, servidor) {
  if (enCamino.has(servidor)) return enCamino.get(servidor);
  const vuelta = latir(client, servidor).finally(() => enCamino.delete(servidor));
  enCamino.set(servidor, vuelta);
  return vuelta;
}

// The doorbell rang (lib/colmena-timbre.js): a heartbeat to that hive now, for what was asked to come in its answer.
// With one on its way, the next, and one alone however many times it rings meanwhile. Returns how it went, when it's
// back; it doesn't fail.
export function latirYa(servidor) {
  const enViaje = enCamino.get(servidor);
  if (!enViaje) return latirSinPisar(conexion.client, servidor).catch((e) => console.error("[colmena]", e));
  if (!despues.has(servidor)) {
    const siguiente = enViaje
      .catch(() => {})
      .then(() => {
        despues.delete(servidor);
        return latirYa(servidor);
      });
    despues.set(servidor, siguiente);
  }
  return despues.get(servidor);
}

// The doorbell's request (lib/colmena-timbre.js): GET /v1/nodes/events to that hive, with this install's token, held
// open for as long as the server keeps it so. null when the bot isn't connected to that hive or its operator may ask
// nothing (puedePedir): then there's nothing to ring for. Otherwise { status, tipo, cuerpo, sigue } (tipo: the content type;
// cuerpo: the body, as it comes), or { status: 0, motivo, sigue } when nothing answered. sigue() says whether the bot
// still has there the credentials it went with: when it doesn't, what it rings is no news. The token goes to that
// hive alone, and as with pedir, a redirect is an error.
export async function abrirTimbre(servidor, signal) {
  const c = conexionVigente(servidor);
  if (!c || !puedePedir(c.servidor)) return null;
  const sigue = () => conexionVigente(c.servidor)?.token === c.token;
  let res;
  try {
    res = await _dep.fetch(`${c.servidor}/v1/nodes/events`, { method: "GET", headers: { authorization: `Bearer ${c.token}`, accept: "text/event-stream" }, redirect: "error", signal });
  } catch (e) {
    return { status: 0, motivo: motivoDeRed(e), sigue };
  }
  return { status: res.status, tipo: res.headers?.get?.("content-type") || "", cuerpo: res.body || null, sigue };
}

// ---------- connecting and leaving ----------

// The hive a command means, by the name typed, among the ones it knows (colmenasConocidas): { colmena }, or { motivo }:
// "sin_servidor" (it knows none) or "cual" (it knows several and none was said, or there's none by that name; with
// their names in colmenas). With one alone, no name is needed.
export function colmenaPorNombre(nombre) {
  const { colmenas } = colmenasConocidas();
  if (!colmenas.length) return { motivo: "sin_servidor" };
  const dicho = String(nombre || "").trim().toLowerCase();
  const colmena = dicho ? colmenas.find((k) => k.nombre === dicho) : colmenas.length === 1 ? colmenas[0] : null;
  return colmena ? { colmena } : { motivo: "cual", colmenas: colmenas.map((k) => k.nombre) };
}

// The hive .colmena conectar means, by what was typed before the code (destino): one it knows, by its name
// (colmenaPorNombre), or one by its address (pareceDireccion), known or not. { colmena }, or { motivo } as
// colmenaPorNombre says it, or "direccion" when it looks like an address and isn't one (detalle: as it was typed).
function colmenaParaConectar(destino) {
  const dicho = String(destino || "").trim();
  const porNombre = colmenaPorNombre(dicho);
  if (porNombre.colmena || !pareceDireccion(dicho)) return porNombre;
  const servidor = direccionEscrita(dicho);
  if (!servidor) return { motivo: "direccion", detalle: dicho };
  // A new one goes after the ones it knows, and is named as it will be then.
  const { colmenas } = colmenasConocidas();
  return { colmena: colmenas.find((k) => k.servidor === servidor) || { nombre: nombrePorDireccion(servidor, colmenas), escrito: dicho, servidor, agregada: true } };
}

// Connects this install to a hive with a code of that hive's. destino: which, by its name when it knows several, or by
// its address, which needs no config.toml: a hive config.toml doesn't name is kept with its credentials (agregada).
// Returns { ok: true, servidor, colmena, nombre, antes, agregada } (colmena: the hive's name here; nombre: this
// install's there; antes: the name it was connected under, when it was), or { ok: false, motivo, detalle, agregada }:
// "sin_servidor" (it knows none, or what config.toml names isn't an address), "cual" (see colmenaPorNombre),
// "direccion" (see colmenaParaConectar), "codigo" (the code is no good), "red" (no answer), "redirige" (the address
// sends elsewhere, and the bot doesn't follow), "respuesta" (an answer that isn't the hive's) or "archivo" (the
// credentials couldn't be written).
//
// An install that's connected to that hive can connect again: with a good code the new credentials replace the ones
// it had, and the old ones are given up there, so it isn't listed twice. That's also the way back for one the server
// no longer knows. The connections to the other hives it knows stay as they are; one to a hive it no longer knows
// (config.toml stopped naming it) is given up too.
export async function conectar(codigo, destino) {
  const elegida = colmenaParaConectar(destino);
  if (!elegida.colmena) return { ok: false, ...elegida };
  const { servidor, nombre: colmena, agregada = false } = elegida.colmena;
  if (!servidor) return { ok: false, motivo: "sin_servidor", colmena };
  const r = await pedir(servidor, "/v1/nodes/enroll", { cuerpo: { code: String(codigo || "") } });
  if (!r.status) return { ok: false, motivo: r.motivo === REDIRIGE ? "redirige" : "red", detalle: r.motivo, servidor, colmena, agregada };
  if (r.status === 403 || r.status === 422) return { ok: false, motivo: "codigo", servidor, colmena, agregada };
  const { node_id: nodo, token, name: suNombre } = r.datos || {};
  if (r.status !== 200 || typeof nodo !== "string" || !nodo || typeof token !== "string" || token.length < 20) return { ok: false, motivo: "respuesta", detalle: `respondió ${r.status}`, servidor, colmena, agregada };
  const tenia = vigentes();
  const quedan = tenia.filter((c) => c.servidor !== servidor);
  // In the place the one it replaces had: the ones connected by their address are named in that order.
  const lugar = tenia.findIndex((c) => c.servidor === servidor);
  // What it had with this hive first, then with hives it no longer knows.
  const dejadas = leerConexiones().filter((c) => !quedan.includes(c));
  dejadas.sort((a, b) => Number(b.servidor === servidor) - Number(a.servidor === servidor));
  // debug starts off, and so does chat (it isn't there): what the owner allowed one hive isn't allowed to the next.
  const nueva = { servidor, nodo, nombre: typeof suNombre === "string" ? suNombre : "", token, desde: _dep.ahora(), debug: DEBUG.NO, pedidos: [], ...(agregada ? { agregada: true } : {}) };
  try {
    guardarConexiones(lugar < 0 ? [...quedan, nueva] : [...quedan.slice(0, lugar), nueva, ...quedan.slice(lugar)]);
  } catch (e) {
    // The code is spent and nobody kept what it gave: given up there, so the install isn't listed with a token no one has.
    await pedir(servidor, "/v1/nodes/me", { metodo: "DELETE", token });
    return { ok: false, motivo: "archivo", detalle: e?.message || String(e), servidor, colmena, agregada };
  }
  latidos.set(servidor, { ultimo: null, ritmoMs: esperaDe(r.datos.heartbeat_seconds) });
  // What it had: taken out where it was, so the install isn't there twice. If that fails it stays there, silent.
  for (const dejada of dejadas) {
    if (dejada.servidor !== servidor) latidos.delete(dejada.servidor);
    await pedir(dejada.servidor, "/v1/nodes/me", { metodo: "DELETE", token: dejada.token });
  }
  return { ok: true, servidor, colmena, nombre: nueva.nombre, antes: dejadas.length ? dejadas[0].nombre : null, agregada };
}

// How a connection is named to leave it: the hive's name (nombreDeLaColmena), or its address as it's said to a person,
// for one config.toml no longer names.
const comoSeLlama = (c) => nombreDeLaColmena(c.servidor) || nombreDelServidor(c.servidor).toLowerCase();

// Leaves a hive: tells the server, and forgets its credentials whatever it answers, so nothing more goes out to it.
// With one connection no name is needed, and it's left even if config.toml names another one now, or none. Returns
// { ok: true, servidor, colmena, avisado, motivo } (avisado: the server took it out, or didn't know it any more), or
// { ok: false } when it wasn't in any, or { ok: false, motivo: "cual", colmenas } when it's in several and none was
// said, or it's in none by that name.
export async function salir(nombre) {
  const todas = leerConexiones();
  if (!todas.length) return { ok: false };
  const dicho = String(nombre || "").trim().toLowerCase();
  const c = dicho ? todas.find((una) => comoSeLlama(una) === dicho) : todas.length === 1 ? todas[0] : null;
  if (!c) return { ok: false, motivo: "cual", colmenas: todas.map(comoSeLlama) };
  const colmena = nombreDeLaColmena(c.servidor);
  const r = await pedir(c.servidor, "/v1/nodes/me", { metodo: "DELETE", token: c.token });
  guardarConexiones(leerConexiones().filter((una) => una.servidor !== c.servidor));
  latidos.delete(c.servidor);
  const avisado = r.status === 204 || r.status === 401;
  return { ok: true, servidor: c.servidor, colmena, avisado, motivo: avisado ? null : r.motivo || `respondió ${r.status}` };
}

// How things stand with every hive, for .colmena: the ones it knows (colmenas: each with nombre, escrito, servidor,
// agregada when it was connected by its address, alta ({ nombre, desde }, or null when it isn't connected to it),
// debug, chat, avisos (whether the owner hears of what it asks), ultimo and ritmoMs), the sections of config.toml left
// out (ignoradas, see colmenasConfiguradas), the connections to hives it no longer knows (huerfanas: [{ servidor,
// nombre, desde }]: nothing goes to those), and the time by the clock the heartbeats are stamped with.
export function estadoDeLasColmenas() {
  const { colmenas, ignoradas } = colmenasConocidas();
  const todas = leerConexiones();
  return {
    ahora: _dep.ahora(),
    colmenas: colmenas.map((k) => {
      const c = k.servidor ? todas.find((una) => una.servidor === k.servidor) : null;
      const suyo = k.servidor ? latidoDe(k.servidor) : { ultimo: null, ritmoMs: COLMENA.LATIDO_MS };
      return { ...k, alta: c ? { nombre: c.nombre, desde: c.desde } : null, debug: c ? c.debug : DEBUG.NO, chat: c?.chat === true, avisos: c?.sinAvisos !== true, registro: c?.sinRegistro !== true, ultimo: c ? suyo.ultimo : null, ritmoMs: suyo.ritmoMs };
    }),
    ignoradas,
    huerfanas: todas.filter((c) => !colmenas.some((k) => k.servidor === c.servidor)).map((c) => ({ servidor: c.servidor, nombre: c.nombre, desde: c.desde })),
  };
}

// The same for an install with one hive, as .colmena says it then: the hive it knows (configurado: whether it knows
// one; servidor: its address, null when what config.toml names isn't one), where the bot is connected (alta:
// { servidor, nombre, desde }, or null), whether that is the one it knows (vigente), what its operator may ask (debug,
// chat), whether the owner hears of it (avisos), the last heartbeat and the pace.
export function estadoDeLaColmena() {
  const e = estadoDeLasColmenas();
  const [k] = e.colmenas;
  const vieja = e.huerfanas[0] || null;
  return {
    ahora: e.ahora,
    configurado: Boolean(k),
    servidor: k?.servidor || null,
    alta: k?.alta ? { servidor: k.servidor, ...k.alta } : vieja,
    vigente: Boolean(k?.alta),
    debug: k?.debug || DEBUG.NO,
    chat: k?.chat === true,
    avisos: k?.avisos !== false,
    registro: k?.registro !== false,
    ultimo: k?.ultimo || null,
    ritmoMs: k?.ritmoMs || COLMENA.LATIDO_MS,
  };
}

// The hives' clock, from main.js: a pass a minute after starting, and then one whenever a hive's next heartbeat is
// due: each has its own pace, the one its server said. A pass is scheduled when the one before is done, so a slow one
// never piles up. Connected to none, each pass is a look at the credentials and nothing else. Not tied to WhatsApp's
// connection, on purpose (see the top). The doorbells start with it, and keep their own time.
let reloj = null;
// How long until each hive's next heartbeat, by its address, counted from the last pass.
const faltan = new Map();
export function iniciarColmena() {
  if (reloj) return;
  commitDelCodigo();
  const pasada = async () => {
    const servidores = servidoresVigentes();
    for (const servidor of [...faltan.keys()]) if (!servidores.includes(servidor)) faltan.delete(servidor);
    for (const servidor of servidores) {
      if (faltan.get(servidor) > 0) continue;
      let espera = COLMENA.LATIDO_MS;
      try {
        espera = (await latirSinPisar(conexion.client, servidor))?.esperaMs || espera;
      } catch (e) {
        console.error("[colmena]", e);
      }
      faltan.set(servidor, espera);
    }
    const siguiente = faltan.size ? Math.min(...faltan.values()) : COLMENA.LATIDO_MS;
    for (const [servidor, ms] of faltan) faltan.set(servidor, ms - siguiente);
    reloj = setTimeout(pasada, siguiente);
  };
  reloj = setTimeout(pasada, COLMENA.PRIMERO_MS);
  _dep.timbres().catch((e) => console.error("[colmena] no pude arrancar los timbres:", e?.message || e));
}

// For the tests: as when the process starts.
export function _olvidar() {
  conexiones = undefined;
  latidos.clear();
  faltan.clear();
  enCamino.clear();
  despues.clear();
  timbresCargados?._olvidar();
  leyendoCommit = null;
  clearTimeout(reloj);
  reloj = null;
}
