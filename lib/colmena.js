// The hive (la colmena): a server that keeps the list of Claudia installs and how each one is doing. An install its
// owner connected (.colmena conectar CÓDIGO, plugins/colmena.js) tells it its state every few minutes: what .estado
// shows (lib/estado-del-bot.js), the commit the code is at and how much it was used each of the last days, in totals
// (lib/colmena-uso.js). Nothing of what's said, by whom, or in which group.
// It's off unless config.toml names a server ([colmena] servidor) and an owner connected: until then nothing goes out.
//
// The bot is always the one that calls, on a clock of its own (iniciarColmena): the scheduled tasks stop while
// WhatsApp is disconnected (lib/tareas-programadas.js), which is when the server most needs to hear that the process
// is alive. The server's answer says how long to wait before the next one, kept between LATIDO_MIN_MS and
// LATIDO_MAX_MS. It can't make the bot do anything, but for what this install's owner allowed with .colmena debug: then
// the answer may also bring what the hive's operator asks of it, names off a closed list (lib/colmena-pedidos.js).
// That's off until the owner turns it on, and a new connection starts with it off.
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
import { gruposPorAppColmena } from "../database-functions.js";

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
};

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

// The one config.toml names, or null.
const servidorConfigurado = () => servidorDe(configuracion.colmena?.servidor);

// A server as it's said to a person: "colmena.example.org", with its path when it has one.
export const nombreDelServidor = (servidor) => {
  try {
    const url = new URL(servidor);
    return `${url.host}${url.pathname.replace(/\/+$/, "")}`;
  } catch {
    return String(servidor || "");
  }
};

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
function motivoDeRed(error) {
  if (error?.name === "TimeoutError" || error?.name === "AbortError") return `no contestó en ${COLMENA.TIMEOUT_MS / 1000} s`;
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
async function pedir(servidor, ruta, { metodo = "POST", token = null, cuerpo } = {}) {
  const headers = {};
  if (cuerpo !== undefined) headers["content-type"] = "application/json";
  if (token) headers.authorization = `Bearer ${token}`;
  let res;
  try {
    res = await _dep.fetch(`${servidor}${ruta}`, { method: metodo, headers, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo), redirect: "error", signal: AbortSignal.timeout(COLMENA.TIMEOUT_MS) });
  } catch (e) {
    return { status: 0, datos: null, motivo: motivoDeRed(e) };
  }
  let datos = null;
  try {
    datos = await res.json();
  } catch {}
  return { status: res.status, datos };
}

// ---------- who this install is there ----------

// { servidor, nodo, nombre, token, desde, debug, pedidos }, or null. Read once: this process is the only one that
// writes it. debug is how far the owner lets the operator go (DEBUG), and pedidos what was asked of it, the newest
// last: [{ id, nombre, en, ok, resumen }]. ok is null for an action that was started and whose end nobody noted;
// resumen is what an action answered, kept to answer it again (a diagnostic's text isn't kept).
let credenciales;
function leerCredenciales() {
  if (credenciales !== undefined) return credenciales;
  credenciales = null;
  try {
    const c = JSON.parse(fs.readFileSync(COLMENA.ARCHIVO, "utf8"));
    if (c && servidorDe(c.servidor) === c.servidor && typeof c.nodo === "string" && typeof c.token === "string" && c.token) credenciales = { servidor: c.servidor, nodo: c.nodo, nombre: typeof c.nombre === "string" ? c.nombre : "", token: c.token, desde: Number(c.desde) || 0, debug: nivelValido(c.debug), pedidos: pedidosLeidos(c.pedidos) };
  } catch (e) {
    if (e?.code !== "ENOENT") console.error("[colmena] no pude leer mis credenciales:", e?.message || e);
  }
  return credenciales;
}

// What the file says was asked, as it's kept: what isn't one is left out.
function pedidosLeidos(lista) {
  if (!Array.isArray(lista)) return [];
  return lista
    .filter((p) => p && typeof p.nombre === "string" && Number.isFinite(p.en))
    .map((p) => ({ id: typeof p.id === "string" ? p.id.slice(0, 64) : "", nombre: p.nombre.slice(0, 40), en: p.en, ok: typeof p.ok === "boolean" ? p.ok : null, resumen: typeof p.resumen === "string" ? p.resumen.slice(0, COLMENA.RESUMEN_MAX) : "" }))
    .slice(-COLMENA.PEDIDOS_ANOTADOS);
}

// Written whole or not at all, and for this user alone: the token is a key.
function guardarCredenciales(c) {
  fs.mkdirSync(path.dirname(COLMENA.ARCHIVO), { recursive: true });
  const nuevo = `${COLMENA.ARCHIVO}.nuevo-${process.pid}`;
  try {
    fs.writeFileSync(nuevo, `${JSON.stringify(c, null, 2)}\n`, { mode: 0o600 });
    fs.renameSync(nuevo, COLMENA.ARCHIVO);
  } catch (e) {
    fs.rmSync(nuevo, { force: true });
    throw e;
  }
  credenciales = c;
}

function borrarCredenciales() {
  fs.rmSync(COLMENA.ARCHIVO, { force: true });
  credenciales = null;
}

// The credentials for the server config.toml names, or null. The ones another server gave aren't this one's: with the
// address changed in config.toml, the token it had doesn't go to the new one.
function conexionVigente() {
  const servidor = servidorConfigurado();
  const c = leerCredenciales();
  return servidor && c?.servidor === servidor ? c : null;
}

// A request to the hive this install is connected to, with its token, for the rest of the bot (lib/colmena-apps.js):
// what pedir gives, or null when it isn't connected to the one config.toml names. The token doesn't leave this file.
export async function pedirALaColmena(ruta, { metodo = "GET", cuerpo } = {}) {
  const c = conexionVigente();
  return c ? pedir(c.servidor, ruta, { metodo, cuerpo, token: c.token }) : null;
}

// The server it's connected to, or null: what an app's approval is kept under.
export const servidorVigente = () => conexionVigente()?.servidor || null;

// ---------- what the hive's operator may ask (lib/colmena-pedidos.js) ----------

// How far the owner lets the operator go: DEBUG.NO when it isn't connected to the hive config.toml names.
export const nivelDeDebug = () => conexionVigente()?.debug || DEBUG.NO;

// Sets it. false when it isn't connected (there's nobody to let), or what's given is no level.
export function fijarDebug(nivel) {
  const c = conexionVigente();
  if (!c || nivelValido(nivel) !== nivel) return false;
  guardarCredenciales({ ...c, debug: nivel });
  return true;
}

// Notes one thing the operator asked and how it went, for the owner to see and to know it by if it comes again: one
// note for each id, the newest last. ok null is "started". Returns whether it was written: an action isn't done unless
// its start could be noted, or it could be done again.
export function anotarPedido({ id, nombre, ok = null, resumen = "" }) {
  const c = conexionVigente();
  if (!c) return false;
  const nota = { id: String(id).slice(0, 64), nombre: String(nombre).slice(0, 40), en: _dep.ahora(), ok: typeof ok === "boolean" ? ok : null, resumen: String(resumen).slice(0, COLMENA.RESUMEN_MAX) };
  try {
    guardarCredenciales({ ...c, pedidos: [...c.pedidos.filter((p) => p.id !== nota.id), nota].slice(-COLMENA.PEDIDOS_ANOTADOS) });
    return true;
  } catch (e) {
    console.error("[colmena] no pude anotar el pedido:", e?.message || e);
    return false;
  }
}

export const pedidosAnotados = () => conexionVigente()?.pedidos || [];
// The note of the request with that id, or null: it came before.
export const pedidoAnotado = (id) => pedidosAnotados().find((p) => p.id && p.id === id) || null;

// ---------- the heartbeat ----------

// The last heartbeat: { en, ok, motivo, desconocida, esperaMs }, or null when none went out since the bot started or
// since it connected. And how long between two, as the server last said.
let ultimo = null;
let ritmoMs = COLMENA.LATIDO_MS;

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
// operator go (DEBUG), so the server doesn't ask what would be turned down.
export function paraElServidor(e, commit, ahora, { apps = {}, uso = { dias: [], comandos: [] }, debug = DEBUG.NO } = {}) {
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

// Keeps the last heartbeat, and tells the log when it starts failing, fails for another reason, or comes back: not
// every five minutes of a server that's down.
function anotar(latido) {
  const antes = ultimo;
  ultimo = latido;
  if (latido.ok && antes && !antes.ok) console.log("🐝 Colmena: el aviso volvió a llegar.");
  else if (!latido.ok && (!antes || antes.ok || antes.motivo !== latido.motivo)) console.warn(`⚠️ Colmena: no llegó el aviso (${latido.motivo}).`);
  return latido;
}

// One heartbeat: the bot's state, to the server it's connected to. Returns how it went (the last heartbeat, above),
// or null when the bot isn't connected to the hive config.toml names (then nothing goes out) or stopped being so
// meanwhile. One that fails isn't thrown: it's how it went.
export async function latir(client = conexion.client) {
  const c = conexionVigente();
  if (!c) return null;
  const en = _dep.ahora();
  let cuerpo;
  try {
    cuerpo = paraElServidor(await _dep.estado(client, { liviano: true }), await commitDelCodigo(), en, { apps: gruposPorAppColmena(c.servidor), uso: _dep.uso(new Date(en)), debug: c.debug });
  } catch (e) {
    return anotar({ en, ok: false, motivo: `no pude leer mi estado: ${e?.message || e}`, esperaMs: ritmoMs });
  }
  const r = await pedir(c.servidor, "/v1/nodes/heartbeat", { token: c.token, cuerpo });
  // The owner connected again, or left, while this one was on its way: its answer is about credentials the bot no
  // longer has. The 401 the old ones get then would otherwise count as the server not knowing the new ones.
  if (leerCredenciales()?.token !== c.token) return null;
  if (r.status === 401) return anotar({ en, ok: false, desconocida: true, motivo: "el servidor no me reconoce", esperaMs: COLMENA.SIN_RECONOCER_MS });
  if (r.status !== 200 || r.datos?.ok !== true) return anotar({ en, ok: false, motivo: r.motivo || `el servidor respondió ${r.status}`, esperaMs: ritmoMs });
  ritmoMs = esperaDe(r.datos.heartbeat_seconds);
  // What the operator asked, if anything: done on its own time, not the heartbeat's. Whoever does it checks each one
  // against what the owner allows; with it off, what comes isn't even looked at.
  if (Array.isArray(r.datos.requests) && r.datos.requests.length && c.debug !== DEBUG.NO) {
    Promise.resolve()
      .then(() => _dep.atender(r.datos.requests, client))
      .catch((e) => console.error("[colmena] no pude atender lo que pidió la colmena:", e?.message || e));
  }
  return anotar({ en, ok: true, esperaMs: ritmoMs });
}

// ---------- connecting and leaving ----------

// Connects this install with a code of the hive's. Returns { ok: true, servidor, nombre, antes } (antes: the name it
// was connected under, when it was), or { ok: false, motivo, detalle }: "sin_servidor" (config.toml names none, or
// what it names isn't an address), "codigo" (the code is no good), "red" (no answer), "redirige" (the address sends
// elsewhere, and the bot doesn't follow), "respuesta" (an answer that isn't the hive's) or "archivo" (the credentials
// couldn't be written).
//
// An install that's connected can connect again: with a good code the new credentials replace the ones it had, and
// the old ones are given up there, so it isn't listed twice. That's also the way back for one the server no longer
// knows.
export async function conectar(codigo) {
  const servidor = servidorConfigurado();
  if (!servidor) return { ok: false, motivo: "sin_servidor" };
  const r = await pedir(servidor, "/v1/nodes/enroll", { cuerpo: { code: String(codigo || "") } });
  if (!r.status) return { ok: false, motivo: r.motivo === REDIRIGE ? "redirige" : "red", detalle: r.motivo, servidor };
  if (r.status === 403 || r.status === 422) return { ok: false, motivo: "codigo", servidor };
  const { node_id: nodo, token, name: nombre } = r.datos || {};
  if (r.status !== 200 || typeof nodo !== "string" || !nodo || typeof token !== "string" || token.length < 20) return { ok: false, motivo: "respuesta", detalle: `respondió ${r.status}`, servidor };
  const antes = leerCredenciales();
  try {
    // debug starts off: what the owner allowed one hive isn't allowed to the next.
    guardarCredenciales({ servidor, nodo, nombre: typeof nombre === "string" ? nombre : "", token, desde: _dep.ahora(), debug: DEBUG.NO, pedidos: [] });
  } catch (e) {
    // The code is spent and nobody kept what it gave: given up there, so the install isn't listed with a token no one has.
    await pedir(servidor, "/v1/nodes/me", { metodo: "DELETE", token });
    return { ok: false, motivo: "archivo", detalle: e?.message || String(e), servidor };
  }
  ultimo = null;
  ritmoMs = esperaDe(r.datos.heartbeat_seconds);
  // What it had: taken out where it was, so the install isn't there twice. If that fails it stays there, silent.
  if (antes) await pedir(antes.servidor, "/v1/nodes/me", { metodo: "DELETE", token: antes.token });
  return { ok: true, servidor, nombre: credenciales.nombre, antes: antes ? antes.nombre : null };
}

// Leaves the hive: tells the server, and forgets the credentials whatever it answers, so nothing more goes out. Leaves
// the one it was connected to, even if config.toml names another one now, or none. Returns { ok: true, servidor,
// avisado, motivo } (avisado: the server took it out, or didn't know it any more), or { ok: false } when it wasn't in
// any.
export async function salir() {
  const c = leerCredenciales();
  if (!c) return { ok: false };
  const r = await pedir(c.servidor, "/v1/nodes/me", { metodo: "DELETE", token: c.token });
  borrarCredenciales();
  ultimo = null;
  ritmoMs = COLMENA.LATIDO_MS;
  const avisado = r.status === 204 || r.status === 401;
  return { ok: true, servidor: c.servidor, avisado, motivo: avisado ? null : r.motivo || `respondió ${r.status}` };
}

// How things stand, for .colmena: what config.toml names (configurado: whether it names anything; servidor: its
// address, null when it isn't one), where the bot is connected (alta: { servidor, nombre, desde }, or null), whether
// that is the one config.toml names (vigente), the last heartbeat, the pace, and the time by the clock the heartbeats
// are stamped with.
export function estadoDeLaColmena() {
  const c = leerCredenciales();
  return {
    ahora: _dep.ahora(),
    configurado: Boolean(String(configuracion.colmena?.servidor || "").trim()),
    servidor: servidorConfigurado(),
    alta: c ? { servidor: c.servidor, nombre: c.nombre, desde: c.desde } : null,
    vigente: Boolean(conexionVigente()),
    debug: nivelDeDebug(),
    ultimo,
    ritmoMs,
  };
}

// The hive's clock, from main.js: a heartbeat a minute after starting and then one every ritmoMs, each scheduled when
// the one before is done, so a slow one never piles up. Not connected, each pass is a look at the credentials and
// nothing else. Not tied to WhatsApp's connection, on purpose (see the top).
let reloj = null;
export function iniciarColmena() {
  if (reloj) return;
  commitDelCodigo();
  const pasada = async () => {
    let espera = COLMENA.LATIDO_MS;
    try {
      espera = (await latir())?.esperaMs || espera;
    } catch (e) {
      console.error("[colmena]", e);
    }
    reloj = setTimeout(pasada, espera);
  };
  reloj = setTimeout(pasada, COLMENA.PRIMERO_MS);
}

// For the tests: as when the process starts.
export function _olvidar() {
  credenciales = undefined;
  ultimo = null;
  ritmoMs = COLMENA.LATIDO_MS;
  leyendoCommit = null;
  clearTimeout(reloj);
  reloj = null;
}
