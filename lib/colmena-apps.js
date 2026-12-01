// The hive's apps on this install: commands the bot runs on the hive's server (lib/colmena.js) instead of in its own
// code, so a new one reaches every Claudia with nothing to update on the phone.
//
// Who decides what: the hive offers its apps (GET /v1/apps); this install's owner approves the ones they want (.colmena
// aprobar, plugins/colmena.js), and from then on they run in private; in a group, one runs where an admin switched it
// on (.apps, plugins/colmena-apps.js). An approval is of the commands the app had then: one it got later doesn't run
// until the owner approves again.
//
// What travels when someone types a command of one: the command and what was typed after it, with the mentions taken
// out, and nothing else: not who typed it, nor in which chat. What comes back is text, which goes out as text: cut to
// RESPUESTA_MAX, and with no mention in it, whatever the server wrote.
//
// A command of the bot's own always goes first: handle-message.js asks here only when no plugin declares the name, and
// an app that uses one can't be approved.
//
// An install may be in several hives (lib/colmena.js), and the apps of all of them are typed the same way, so among
// the approved ones each id and each command is one hive's alone: the first approved keeps it, and another hive's app
// with that id, or with a command of that name, can't be approved until the owner takes the first back. A command
// goes to the hive its app was approved from, with that hive's token, and to no other.
import { pedirALaColmena, servidoresVigentes, colmenaPorNombre, nombreDeLaColmena, hayVarias } from "./colmena.js";
import { comandoDeclarado, pareceComando } from "./comandos.js";
import { appsColmena, guardarAppColmena, borrarAppColmena, appColmenaPrendida, prenderAppColmena, gruposPorAppColmena } from "../database-functions.js";

export const APPS = {
  // What goes to the server after the command, and what the bot takes of what comes back, in characters: the server
  // has the same two (MAX_TEXT and MAX_REPLY, src/colmena/apps there).
  TEXTO_MAX: 500,
  RESPUESTA_MAX: 1500,
  // How many commands of the hive's apps one chat may run in a minute: past that the bot doesn't ask the server.
  POR_MINUTO: 10,
  COMANDOS_MAX: 10,
};

// The clock, here so the tests can set it.
export const _dep = { ahora: () => Date.now() };

// ---------- what the hive offers ----------

const ID = /^[a-z0-9][a-z0-9-]{0,31}$/;
// A command's name as the parser leaves one (limpiarNombre, lib/comandos.js): lower case, no accents, no signs.
const COMANDO = /^[a-z0-9]{1,24}$/;
// A mention as WhatsApp writes it in a text: "@" and the digits of an id.
const MENCION = /@(\d{5,})/g;

// A text of the hive's as the bot shows it: one line, no mention in it, and no longer than max. "" when it isn't text.
function unaLinea(texto, max) {
  if (typeof texto !== "string") return "";
  return texto.replace(MENCION, "$1").replace(/\s+/g, " ").trim().slice(0, max);
}

// An app as the hive describes it, checked: { id, nombre, descripcion, comandos: [{ nombre, descripcion, uso }] }, or
// null when it isn't one the bot takes. A command's name is one the parser could read off a message, with a letter in
// it (pareceComando): any other could never be typed. Whatever else the server says of an app is left out.
export function leerApp(cruda) {
  if (!cruda || typeof cruda !== "object" || typeof cruda.id !== "string" || !ID.test(cruda.id)) return null;
  const nombre = unaLinea(cruda.name, 40);
  if (!nombre || !Array.isArray(cruda.commands) || cruda.commands.length < 1 || cruda.commands.length > APPS.COMANDOS_MAX) return null;
  const comandos = [];
  for (const c of cruda.commands) {
    const suyo = typeof c?.name === "string" ? c.name : "";
    if (!COMANDO.test(suyo) || !pareceComando(suyo) || comandos.some((otro) => otro.nombre === suyo)) return null;
    comandos.push({ nombre: suyo, descripcion: unaLinea(c.description, 200), uso: unaLinea(c.usage, 60) });
  }
  return { id: cruda.id, nombre, descripcion: unaLinea(cruda.description, 200), comandos };
}

// The apps this install's owner approved for the hives it's connected to, in the hives' order: [] when it's connected
// to none. Each says which server it's of (servidor).
export function appsAprobadas() {
  return servidoresVigentes().flatMap((servidor) => appsColmena(servidor));
}

// The hive a command about the apps means: { servidor, colmena } (its address and its name), or { ok: false, motivo }:
// "sin_colmena" (connected to none, or not to that one) or "cual" (connected to several and none was said, or none
// has that name; with the names of the ones it's connected to, in colmenas).
function colmenaConectada(nombre) {
  const conectadas = servidoresVigentes();
  if (!conectadas.length) return { ok: false, motivo: "sin_colmena" };
  const cual = { ok: false, motivo: "cual", colmenas: conectadas.map(nombreDeLaColmena) };
  if (!String(nombre || "").trim()) return conectadas.length === 1 ? { servidor: conectadas[0], colmena: nombreDeLaColmena(conectadas[0]) } : cual;
  const { colmena } = colmenaPorNombre(nombre);
  if (!colmena) return cual;
  return conectadas.includes(colmena.servidor) ? { servidor: colmena.servidor, colmena: colmena.nombre } : { ok: false, motivo: "sin_colmena", colmena: colmena.nombre };
}

// The names of an approved app's commands that are the bot's own by now: those don't run (the bot's go first).
const pisados = (app) => app.comandos.filter((c) => comandoDeclarado(c.nombre)).map((c) => c.nombre);

// What a hive offers and what was approved of it, side by side, for .colmena apps (nombre: which hive, when it's
// connected to several). { ok: true, servidor, colmena, apps }, each app with: aprobada (whether it is), grupos (where
// it's on), nuevos (commands it has now that weren't approved), pisados (commands of it that are the bot's own) and
// enLaColmena (false for one approved that the hive no longer offers). Or { ok: false, motivo, detalle, colmena }:
// "sin_colmena", "cual" (see colmenaConectada), "red", "desconocida" (the server doesn't know this install) or
// "respuesta".
export async function appsDeLaColmena(nombre) {
  const elegida = colmenaConectada(nombre);
  if (!elegida.servidor) return elegida;
  const { servidor, colmena } = elegida;
  const r = await pedirALaColmena("/v1/apps", {}, servidor);
  if (!r) return { ok: false, motivo: "sin_colmena", colmena };
  if (!r.status) return { ok: false, motivo: "red", detalle: r.motivo, colmena };
  if (r.status === 401) return { ok: false, motivo: "desconocida", colmena };
  if (r.status !== 200 || !Array.isArray(r.datos?.apps)) return { ok: false, motivo: "respuesta", detalle: `respondió ${r.status}`, colmena };
  const aprobadas = new Map(appsColmena(servidor).map((a) => [a.app, a]));
  const grupos = gruposPorAppColmena(servidor);
  const apps = [];
  for (const cruda of r.datos.apps) {
    const app = leerApp(cruda);
    if (!app || apps.some((otra) => otra.id === app.id)) continue;
    const aprobada = aprobadas.get(app.id);
    const suyos = new Set((aprobada?.comandos || []).map((c) => c.nombre));
    apps.push({
      ...app,
      enLaColmena: true,
      aprobada: Boolean(aprobada),
      grupos: grupos[app.id] || 0,
      nuevos: aprobada ? app.comandos.filter((c) => !suyos.has(c.nombre)).map((c) => c.nombre) : [],
      pisados: pisados(app),
    });
    aprobadas.delete(app.id);
  }
  // What's left was approved once and isn't offered any more.
  for (const vieja of aprobadas.values()) apps.push({ id: vieja.app, nombre: vieja.nombre, descripcion: vieja.descripcion, comandos: vieja.comandos, enLaColmena: false, aprobada: true, grupos: grupos[vieja.app] || 0, nuevos: [], pisados: pisados(vieja) });
  return { ok: true, servidor, colmena, apps };
}

// The same of every hive it's connected to, in their order: [what appsDeLaColmena gives for each].
export async function appsDeCadaColmena() {
  return Promise.all(servidoresVigentes().map((servidor) => appsDeLaColmena(nombreDeLaColmena(servidor))));
}

// ---------- approving ----------

// Approves an app as a hive offers it now (nombre: which hive; with several and none said, the one that offers it,
// when it's one alone). { ok: true, app, colmena } or { ok: false, motivo }: what appsDeLaColmena gives, "no_existe"
// (with the ids there are, in apps), "en_varias" (more than one hive offers it: colmenas), or "choca": one of its commands
// is the bot's own (propios) or another approved app's (ajenos: [{ comando, app, colmena }]), or another hive's app of
// the same id is approved (misma: { app, colmena }). An app that uses a name of the bot's isn't approved in part:
// whoever keeps the hive gives the command another name. And of two hives' apps that would be typed the same, the one
// approved first stays: the owner takes it back to approve the other.
export async function aprobar(id, nombre) {
  let lista;
  if (String(nombre || "").trim() || servidoresVigentes().length < 2) {
    lista = await appsDeLaColmena(nombre);
    if (!lista.ok) return lista;
  } else {
    // Several hives and none said: whichever offers it. One that can't be asked isn't in the way of the others.
    const listas = await appsDeCadaColmena();
    const lasQueLaTienen = listas.filter((l) => l.ok && l.apps.some((a) => a.enLaColmena && a.id === id));
    if (lasQueLaTienen.length > 1) return { ok: false, motivo: "en_varias", colmenas: lasQueLaTienen.map((l) => l.colmena) };
    lista = lasQueLaTienen[0];
    if (!lista) {
      const caida = listas.find((l) => !l.ok);
      if (caida) return caida;
      return { ok: false, motivo: "no_existe", apps: [...new Set(listas.flatMap((l) => l.apps.filter((a) => a.enLaColmena).map((a) => a.id)))] };
    }
  }
  const app = lista.apps.find((a) => a.enLaColmena && a.id === id);
  if (!app) return { ok: false, motivo: "no_existe", apps: lista.apps.filter((a) => a.enLaColmena).map((a) => a.id), colmena: lista.colmena };
  const ajenos = [];
  let misma = null;
  for (const otra of appsAprobadas()) {
    const deOtra = otra.servidor !== lista.servidor;
    if (otra.app === app.id) {
      if (deOtra) misma = { app: otra.nombre, colmena: nombreDeLaColmena(otra.servidor) };
      continue;
    }
    for (const c of otra.comandos) if (app.comandos.some((suyo) => suyo.nombre === c.nombre)) ajenos.push({ comando: c.nombre, app: otra.nombre, id: otra.app, colmena: deOtra ? nombreDeLaColmena(otra.servidor) : null });
  }
  if (app.pisados.length || ajenos.length || misma) return { ok: false, motivo: "choca", propios: app.pisados, ajenos, misma, id: app.id };
  guardarAppColmena({ app: app.id, servidor: lista.servidor, nombre: app.nombre, descripcion: app.descripcion, comandos: app.comandos }, _dep.ahora());
  return { ok: true, app, colmena: lista.colmena };
}

// Takes an approval back: the app stops running, in private and in every group. { ok: true, app, grupos } (grupos: in
// how many it was on), or { ok: false }: no such app approved, or no hive.
export function revocar(id) {
  const app = appsAprobadas().find((a) => a.app === id);
  if (!app) return { ok: false };
  return { ok: true, app, grupos: borrarAppColmena(id) || 0 };
}

// ---------- a group's switch ----------

// The approved apps as a chat has them: each with prendida (in a group, whether an admin switched it on there; in
// private they're all on).
export function appsEn(chat) {
  const enGrupo = String(chat).endsWith("@g.us");
  return appsAprobadas().map((app) => ({ ...app, prendida: !enGrupo || appColmenaPrendida(chat, app.app) }));
}

// Switches an approved app on or off in a group. { ok: true, app, cambio } (cambio: whether it wasn't like that
// already), or { ok: false, apps } with the ids there are, when none has that one.
export function prender(chat, id, si) {
  const aprobadas = appsAprobadas();
  const app = aprobadas.find((a) => a.app === id);
  if (!app) return { ok: false, apps: aprobadas.map((a) => a.app) };
  return { ok: true, app, cambio: prenderAppColmena(chat, id, si, _dep.ahora()) };
}

// ---------- running a command ----------

// The approved app a command is of, and the command as it was approved: { app, comando }, or null. handle-message.js
// asks only for a name no plugin declares, which is what puts the bot's own commands first.
export function comandoRemoto(nombre) {
  for (const app of appsAprobadas()) {
    const comando = app.comandos.find((c) => c.nombre === nombre);
    if (comando) return { app, comando };
  }
  return null;
}

// Whether an app runs in this chat: anywhere in private, and in a group where it's switched on.
export const correEn = (chat, id) => !String(chat).endsWith("@g.us") || appColmenaPrendida(chat, id);

// What's typed after a command, as it goes to the server: no mentions (they're someone's id), and no longer than
// TEXTO_MAX.
export function textoParaLaApp(texto) {
  return String(texto ?? "")
    .replace(/@\d{5,}/g, " ")
    .replace(/[^\S\n]+/g, " ")
    .trim()
    .slice(0, APPS.TEXTO_MAX)
    .trim();
}

// What an app answered, as it goes out: text alone. Without the "@" of anything that reads as a mention, whoever the
// server meant to tag; without control characters; no more than a blank line between two; and cut to RESPUESTA_MAX. ""
// when what came isn't text.
export function limpiarRespuesta(texto) {
  if (typeof texto !== "string") return "";
  const limpio = texto
    .replace(/\r\n?/g, "\n")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, "")
    .replace(MENCION, "$1")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return limpio.length <= APPS.RESPUESTA_MAX ? limpio : `${limpio.slice(0, APPS.RESPUESTA_MAX - 1).trimEnd()}…`;
}

// When each chat last ran a command of an app, for the limit: chat -> [ms].
const corridas = new Map();
function pasaElLimite(chat) {
  const ahora = _dep.ahora();
  const recientes = (corridas.get(chat) || []).filter((t) => ahora - t < 60 * 1000);
  const pasa = recientes.length < APPS.POR_MINUTO;
  if (pasa) recientes.push(ahora);
  corridas.set(chat, recientes);
  return pasa;
}

// Runs a command of an approved app on the hive's server. { ok: true, texto }, or { ok: false, motivo, detalle }:
// "limite" (the chat ran too many in a minute, and the server wasn't asked), "sin_colmena", "red", "desconocida" (the
// server doesn't know this install), "no_esta" (the hive no longer has that app or that command), or "fallo" (the app
// failed, or answered nothing the bot takes). The chat is for the limit alone: it doesn't travel.
export async function invocar(id, comando, texto, chat, servidor = appsAprobadas().find((a) => a.app === id)?.servidor) {
  if (!pasaElLimite(chat)) return { ok: false, motivo: "limite" };
  // To the hive the app was approved from, and to no other. One it isn't connected to any more: to none.
  const r = servidor ? await pedirALaColmena(`/v1/apps/${encodeURIComponent(id)}/invoke`, { metodo: "POST", cuerpo: { command: comando, text: textoParaLaApp(texto) } }, servidor) : null;
  if (!r) return { ok: false, motivo: "sin_colmena" };
  if (!r.status) return { ok: false, motivo: "red", detalle: r.motivo };
  if (r.status === 401) return { ok: false, motivo: "desconocida" };
  if (r.status === 404) return { ok: false, motivo: "no_esta" };
  const respuesta = r.status === 200 ? limpiarRespuesta(r.datos?.text) : "";
  if (!respuesta) return { ok: false, motivo: "fallo", detalle: `respondió ${r.status}` };
  return { ok: true, texto: respuesta };
}

// ---------- as the dispatcher sees one ----------

// A command of an approved app as handle-message.js runs a plugin's, or null when the name isn't one: { cmd, colmena
// (the app's id: the dispatcher checks the group's switch by it), apagadaAca (what it says where the app is off) and
// run }. Made when asked, from what's approved right then: nothing of it is kept among the plugins.
export function pluginDeLaColmena(nombre) {
  const remoto = comandoRemoto(nombre);
  if (!remoto) return null;
  const { app, comando } = remoto;
  return {
    cmd: [comando.nombre],
    colmena: app.app,
    apagadaAca: `🐝 *${app.nombre}* es una app de la colmena y en este grupo está apagada. Un admin la prende con .apps ${app.app} on`,
    run: async (m, { client, textoCompleto }) => {
      const r = await invocar(app.app, comando.nombre, textoCompleto, m.chat, app.servidor);
      // Not sendText: that one makes a mention of every "@digits" in a text (lib/wa-socket.js), and this text is the
      // server's.
      if (r.ok) return client.sendMessage(m.chat, { text: r.texto }, { quoted: m });
      if (r.motivo === "limite") return m.react?.("⏳");
      if (r.motivo === "sin_colmena") return client.sendText(m.chat, "🐝 Esta Claudia ya no está conectada a la colmena, así que esa app no anda.", m);
      if (r.motivo === "desconocida") return client.sendText(m.chat, `🐝 La colmena ya no reconoce a esta Claudia, así que esa app no anda. Un owner la vuelve a conectar con .colmena conectar${hayVarias() ? ` ${nombreDeLaColmena(app.servidor)}` : ""}.`, m);
      if (r.motivo === "no_esta") return client.sendText(m.chat, `🐝 *${app.nombre}* ya no está en la colmena. Un owner la saca de acá con .colmena revocar ${app.app}`, m);
      if (r.motivo === "red") return client.sendText(m.chat, `🐝 No pude preguntarle a la colmena: ${r.detalle}. Probá de nuevo en un rato.`, m);
      return client.sendText(m.chat, "🐝 Esa app falló del lado de la colmena. Probá de nuevo en un rato.", m);
    },
  };
}

// For the tests: as when the process starts.
export function _olvidar() {
  corridas.clear();
}
