// .importantecedentes, .importconfig, .importmemoria and .importpreferencias (plugins/owner-importstats.js): what's left
// of a group after its people's stats (lib/importar-stats.js) and its town (lib/importar-pueblo.js), each copied on its
// own into another: the first three over what that one had, and what each one chose added to what they chose there.
// It's a copy: the group it comes from keeps its own.
//
// - The record: each warning noted, with who gave it, who took it away and whether it got someone removed
//   (.antecedentes); the warnings standing and who's silenced (users.inGroup: warn, mute); and the group's blacklist,
//   so that whoever is on it can't get in here either, and is removed if they write (plugins/_manejador-lista-negra.js).
// - The settings: what .config shows, the bot's admins and moderators with them, the commands the owner blocked there
//   (.bllist) and the hive's apps switched on (.apps). The initiative, the diary and the group's hours go on and off as
//   their commands do it: the diary notes from now on, and the hours taken away open the group if they had closed it.
//   Left as they are here: whether the bot runs in the group (.claudia, .bc), this group's call; the town (.pueblo),
//   which is born or falls asleep with its own command; and how things stand (the group closed by its hours, the last
//   catalogue sent).
// - Claudia's memory: what she learned of each person there and when each one last talked to her (users.inGroup:
//   memoria, ultimaCharla), and the group's notes (.notas). She keeps the first per group so that what's said in one
//   doesn't reach another: the owner says otherwise for these two. Not her diary (.diario): each one reads it, and she's
//   told it, from the day after they came into the group, so the other one's days wouldn't be read here, and each goes
//   on its own in 14 days.
// - What each one chose for themselves there: out of the calls to everyone (.notagall) and of the aura's battles
//   (.noaura), their networks on their profile (.misredes), their marketplace alerts (.avisame) and their spy sign-up
//   (.espia). Added and not copied over, each thing only for whoever didn't choose it here: what they chose here was
//   their call, and stays. Whoever isn't in the group yet finds theirs when they come in: the envelopes go only to the
//   spies who are in it (lib/espias.js).
import { db } from "../database-functions.js";
import { activarIniciativa, desactivarIniciativa } from "./vistazos.js";
import { prenderDiario, apagarDiario } from "./diario.js";
import { fijarHorarioGrupo, quitarHorarioGrupo } from "./horario-grupo.js";
import { modoActual } from "./modo.js";
import { conexion } from "./conexion.js";
import { lidDe } from "./identidad.js";

const esGrupo = (chat) => typeof chat === "string" && chat.endsWith("@g.us");
const validar = (origen, destino) => {
  if (!esGrupo(origen) || !esGrupo(destino) || origen === destino) throw new Error("hacen falta dos grupos distintos");
};
// Where a group's data sits in users.inGroup, for SQLite's JSON functions. A group's id has nothing to escape.
const ruta = (chat) => `$."${chat}"`;
const ultimoDe = (chat) => db.prepare(`SELECT MAX(fecha) AS fecha FROM actividad_diaria WHERE chat = ?`).get(chat)?.fecha || null;
// The latest talked in first: ultimo is the last day anyone talked there ("YYYY-MM-DD", or null).
const porUltimo = (a, b) => (b.ultimo || "").localeCompare(a.ultimo || "") || a.chat.localeCompare(b.chat);

// Each person's data of every group they have some (users.inGroup), as [{ lid, grupos }].
function datosEnGrupos() {
  return db
    .prepare(`SELECT lid, inGroup FROM users WHERE json_valid(inGroup) AND json_type(inGroup) = 'object'`)
    .all()
    .map(({ lid, inGroup }) => ({ lid, grupos: JSON.parse(inGroup) }));
}

// Each person's data of a group: [{ lid, datos }].
function datosEnGrupo(chat) {
  return db
    .prepare(`SELECT lid, json_extract(inGroup, ?) AS datos FROM users WHERE json_valid(inGroup) AND json_type(inGroup, ?) = 'object'`)
    .all(ruta(chat), ruta(chat))
    .map(({ lid, datos }) => ({ lid, datos: JSON.parse(datos) }));
}

// Whether a value of someone's data says something: what a group's data starts with (getUser: mute false) doesn't, and
// copied it would give everybody of origen data in destino, without the day they came (lib/rangos.js).
const dice = (v) => !(v === undefined || v === null || v === 0 || v === false || v === "" || (Array.isArray(v) && v.length === 0));

// The keys of each person's data of a group (users.inGroup) that are their record there, and the ones that are what
// Claudia knows of them; and the tables, by the group, that go with each.
export const CAMPOS_ANTECEDENTES = ["warn", "mute"];
export const CAMPOS_MEMORIA = ["memoria", "ultimaCharla"];
export const TABLAS_ANTECEDENTES = ["antecedentes", "lista_negra"];
export const TABLAS_MEMORIA = ["memoria_grupo"];

// Someone's data of a group (aca, or nothing) with these keys as they have them in another (alla, or nothing): the ones
// that say nothing there are left out here, and the rest of their data stays as it was. lib/restaurar-en-otro.js goes
// by it too, for a group that comes in a file.
export function conCampos(aca, alla, campos) {
  const suyo = { ...(aca || {}) };
  for (const k of campos) delete suyo[k];
  for (const k of campos) if (dice(alla?.[k])) suyo[k] = alla[k];
  return suyo;
}

// Copies these keys of each person's data of origen over the ones of destino: whoever has none of them in origen is
// left without them in destino. The rest of their data there stays as it was.
function pasarCamposEnGrupo(origen, destino, campos) {
  const filas = db
    .prepare(`SELECT lid, inGroup FROM users WHERE json_valid(inGroup) AND (json_type(inGroup, ?) = 'object' OR json_type(inGroup, ?) = 'object')`)
    .all(ruta(origen), ruta(destino));
  const escribir = db.prepare(`UPDATE users SET inGroup = ? WHERE lid = ?`);
  for (const { lid, inGroup } of filas) {
    const grupos = JSON.parse(inGroup);
    const aca = conCampos(grupos[destino], grupos[origen], campos);
    if (!grupos[destino] && Object.keys(aca).length === 0) continue;
    grupos[destino] = aca;
    escribir.run(JSON.stringify(grupos), lid);
  }
}

// A table's columns but the group's and a row's own id, which a copied row gets anew.
const columnasDe = (tabla, columnaGrupo) =>
  db
    .prepare(`PRAGMA table_info(${tabla})`)
    .all()
    .filter((c) => c.name !== columnaGrupo && !(c.pk && c.name === "id"))
    .map((c) => c.name);

// The rows of destino in a table go, and origen's come, in the order they were written: the record's go by it
// (.antecedentes tells which warnings stand by their order).
function reemplazarFilas(tabla, columnaGrupo, origen, destino) {
  const columnas = columnasDe(tabla, columnaGrupo).join(", ");
  db.prepare(`DELETE FROM ${tabla} WHERE ${columnaGrupo} = ?`).run(destino);
  db.prepare(`INSERT INTO ${tabla} (${columnaGrupo}, ${columnas}) SELECT ?, ${columnas} FROM ${tabla} WHERE ${columnaGrupo} = ? ORDER BY rowid`).run(destino, origen);
}

// ---------- the record ----------

// What a group has of it: { anotadas, vigentes, silenciados, listaNegra }, the warnings noted (taken away ones too), the
// people with warnings standing, the ones silenced and the ones on the group's blacklist.
export function resumenAntecedentes(chat) {
  let vigentes = 0;
  let silenciados = 0;
  for (const { datos } of datosEnGrupo(chat)) {
    if (datos?.warn > 0) vigentes++;
    if (datos?.mute) silenciados++;
  }
  return {
    anotadas: db.prepare(`SELECT COUNT(*) AS n FROM antecedentes WHERE chat = ?`).get(chat).n,
    vigentes,
    silenciados,
    listaNegra: db.prepare(`SELECT COUNT(*) AS n FROM lista_negra WHERE chat = ?`).get(chat).n,
  };
}

// Whether a group's record (resumenAntecedentes) has anything in it.
export const hayAntecedentes = (r) => Boolean(r.anotadas || r.vigentes || r.silenciados || r.listaNegra);

// The groups with something of it, but `excepto`: [{ chat, personas, listaNegra, ultimo }], personas being the ones
// with a warning noted or standing, or silenced. The ones the bot left too: their record is still here.
export function gruposConAntecedentes(excepto = null) {
  const por = new Map();
  const grupo = (chat) => {
    if (!por.has(chat)) por.set(chat, { personas: new Set(), listaNegra: 0 });
    return por.get(chat);
  };
  for (const { chat, usuario } of db.prepare(`SELECT DISTINCT chat, usuario FROM antecedentes`).all()) grupo(chat).personas.add(usuario);
  for (const { lid, grupos } of datosEnGrupos()) {
    for (const [chat, datos] of Object.entries(grupos || {})) if (datos?.warn > 0 || datos?.mute) grupo(chat).personas.add(lid);
  }
  for (const { chat, n } of db.prepare(`SELECT chat, COUNT(*) AS n FROM lista_negra GROUP BY chat`).all()) grupo(chat).listaNegra = n;
  return [...por]
    .filter(([chat]) => esGrupo(chat) && chat !== excepto)
    .map(([chat, g]) => ({ chat, personas: g.personas.size, listaNegra: g.listaNegra, ultimo: ultimoDe(chat) }))
    .sort(porUltimo);
}

// Copies origen's record into destino, over the one destino had, all or nothing. Returns destino's, as
// resumenAntecedentes tells it.
export function copiarAntecedentes(origen, destino) {
  validar(origen, destino);
  return db.transaction(() => {
    for (const tabla of TABLAS_ANTECEDENTES) reemplazarFilas(tabla, "chat", origen, destino);
    pasarCamposEnGrupo(origen, destino, CAMPOS_ANTECEDENTES);
    return resumenAntecedentes(destino);
  })();
}

// ---------- the settings ----------

// Every column of a group's row (chats) is in one of these four, which the tests make sure of: a new one has to say
// whether it's brought. Copied as they are, with the command that changes each, as the preview names it: the
// switches…
export const INTERRUPTORES = {
  adminMode: ".modoadmin",
  adultMode: ".modoadulto",
  antiStatus: ".antiestados",
  antiGroups: ".antigrupos",
  antiChannels: ".anticanales",
  antiInstagram: ".antiinstagram",
  antiTiktok: ".antitiktok",
  antiTelegram: ".antitelegram",
  allAntiLinks: ".antilink",
  antiLiveLocation: ".antiubicacion",
  antiViewOnce: ".antivistaunica",
  antiStickerSonido: ".antistickersonido",
  antiFlood: ".antiflood",
  detect: ".detect",
  antiDelete: ".antieliminar",
  welcome: ".welcome",
  mentions: ".menciones",
  mostrarCanal: ".mostrarcanal",
  canalReenviado: ".canalreenviado",
  blacklistMode: ".blon",
  games: ".juegos",
  casino: ".casino",
  diversion: ".diversion",
  convertidores: ".convertidores",
  reactions: ".reacciones",
  preguntaDia: ".preguntadeldia",
  triviaRelampago: ".triviarelampago",
  recapSemanal: ".recapsemanal",
  charla: ".charla",
  saludos: ".saludos",
  saludoCumple: ".saludocumple",
  monedas: ".monedas",
  ascensos: ".ascensos",
  changas: ".changas",
  espias: ".espias",
  encargos: ".encargos",
  eco: ".eco",
  compraventa: ".compraventa",
  tags: ".tags",
  tagsSoloAdmins: ".tags soloadmins",
  tagsSacarse: ".tags sacarse",
  catalogoAuto: ".catalogoauto",
  mercadosSolos: ".mercadosauto",
  mercadosEnHorario: ".horariojuegos mercados",
  stickersAuto: ".respuestastickers",
  playCorto: ".playcorto",
};
// …and what's a text, a list or a time.
export const TEXTOS = {
  reglas: "las reglas (.reglas)",
  plantilla: "la plantilla para publicar (.plantilla)",
  redes: "las redes del grupo (.redes)",
  linksReglas: "los links permitidos y prohibidos, y quién puede mandar cualquiera (.antilink)",
  voz: "la voz (.voz)",
  horarioJuegos: "el horario de juegos (.horariojuegos)",
  juegosApagados: "los juegos apagados de a uno (.juego)",
  canalVeces: "cuántas veces por día se ve el canal (.mostrarcanal)",
  canalCada: "cada cuántos comandos se ve el canal (.mostrarcanal cada)",
  canalEtiqueta: "lo que sale arriba de lo reenviado desde el canal (.setcanaltag)",
};
// Switched as their commands do it: the initiative's first glance (lib/vistazos.js), the diary from now on
// (lib/diario.js) and the group's hours, which close and open it (lib/horario-grupo.js).
export const PROPIAS = { iniciativa: ".iniciativa", diarioDesde: ".diario", horarioGrupo: "el horario del grupo (.horariogrupo)" };
// Left as they are: whether the bot runs in the group (.bc, .claudia), the town (.pueblo), and how things stand.
export const QUEDAN = ["remoteJid", "isBanned", "apagadoDesde", "apagadoPor", "mensajesDesde", "mensajesPor", "mensajesOnDesde", "pueblo", "grupoCerradoPorHorario", "horarioGrupoFalla", "catalogoMostrado", "catalogoMensaje", "canalFaltan"];
// The other tables of a group's settings, by the column that says the group: the bot's roles (.adminbot, .moderador),
// the commands the owner blocked (.bladd) and the hive's apps switched on (.apps).
export const TABLAS_CONFIG = [
  ["roles_grupo", "chat"],
  ["chat_blacklist", "remoteJid"],
  ["colmena_apps_grupos", "chat"],
];

const filaDe = (chat) => db.prepare(`SELECT * FROM chats WHERE remoteJid = ?`).get(chat);
// A column's value as it reads: one that's null reads as its default.
function valor(fila, columna) {
  const v = fila?.[columna];
  if (v !== null && v !== undefined) return v;
  const def = db
    .prepare(`PRAGMA table_info(chats)`)
    .all()
    .find((c) => c.name === columna)?.dflt_value;
  if (def === null || def === undefined) return null;
  return /^["'].*["']$/s.test(def) ? def.slice(1, -1) : Number(def);
}
const prendido = (fila, columna) => (columna === "diarioDesde" ? Number(valor(fila, columna)) > 0 : Boolean(Number(valor(fila, columna))));
// A table's rows of a group, as one text to compare by. de: the database they're in, the bot's own unless they come in
// a file (lib/restaurar-en-otro.js); solo: a condition they have to meet.
export const filasComoTexto = (tabla, columnaGrupo, chat, { de = "main", solo = "1" } = {}) =>
  JSON.stringify(
    db
      .prepare(`SELECT ${columnasDe(tabla, columnaGrupo).join(", ")} FROM ${de}.${tabla} WHERE ${columnaGrupo} = ? AND (${solo})`)
      .all(chat)
      .map((f) => JSON.stringify(Object.entries(f).filter(([k]) => !["dadoPor", "fecha", "desde"].includes(k))))
      .sort(),
  );

// The bot's roles in a group: { admin, mod }, how many of each. de is as filasComoTexto takes it.
export function rolesDe(chat, de = "main") {
  const roles = { admin: 0, mod: 0 };
  for (const { rol, n } of db.prepare(`SELECT rol, COUNT(*) AS n FROM ${de}.roles_grupo WHERE chat = ? GROUP BY rol`).all(chat)) roles[rol] = n;
  return roles;
}

// The groups the bot has settings of, but `excepto`: [{ chat, modo, ultimo }], modo being "amigos", "compraventa" or
// "mixto" (lib/modo.js). Every group it has seen: they all have them, if only the ones they start with.
export function gruposConConfig(excepto = null) {
  return db
    .prepare(`SELECT * FROM chats`)
    .all()
    .filter((f) => esGrupo(f.remoteJid) && f.remoteJid !== excepto)
    .map((f) => ({ chat: f.remoteJid, modo: modoActual(f), ultimo: ultimoDe(f.remoteJid) }))
    .sort(porUltimo);
}

// What copying origen's settings into destino would change, changing nothing, or null when origen has none:
// { modo, prende, apaga, cambia, roles, bloqueados, apps, pueblo }. prende and apaga: the switches' commands; cambia:
// the texts that change, as TEXTOS says them; roles: { alla, aca } ({ admin, mod } each), or null when they're the
// same, and so bloqueados and apps (how many in each); pueblo: whether origen's town is on, when here it isn't the
// same (it stays as it is).
export function cambiosDeConfig(origen, destino) {
  const alla = filaDe(origen);
  if (!alla) return null;
  const aca = filaDe(destino) || {};
  const distintas = (tabla, columna) => filasComoTexto(tabla, columna, origen) !== filasComoTexto(tabla, columna, destino);
  const contar = (tabla, columna, chat) => db.prepare(`SELECT COUNT(*) AS n FROM ${tabla} WHERE ${columna} = ?`).get(chat).n;
  const cuantas = (tabla, columna) => (distintas(tabla, columna) ? { alla: contar(tabla, columna, origen), aca: contar(tabla, columna, destino) } : null);
  return {
    ...cambiosEntre(alla, aca),
    roles: distintas("roles_grupo", "chat") ? { alla: rolesDe(origen), aca: rolesDe(destino) } : null,
    bloqueados: cuantas("chat_blacklist", "remoteJid"),
    apps: cuantas("colmena_apps_grupos", "chat"),
  };
}

// What one group's row (chats) would change in another's, of what the settings bring: { modo, prende, apaga, cambia,
// pueblo }, as cambiosDeConfig says them. sin: columns that aren't brought, and so aren't told.
export function cambiosEntre(alla, aca, { sin = [] } = {}) {
  const vienen = (columnas) => Object.entries(columnas).filter(([columna]) => !sin.includes(columna));
  const prende = [];
  const apaga = [];
  for (const [columna, comando] of vienen({ ...INTERRUPTORES, iniciativa: PROPIAS.iniciativa, diarioDesde: PROPIAS.diarioDesde })) {
    if (prendido(alla, columna) && !prendido(aca, columna)) prende.push(comando);
    if (!prendido(alla, columna) && prendido(aca, columna)) apaga.push(comando);
  }
  const cambia = vienen({ ...TEXTOS, horarioGrupo: PROPIAS.horarioGrupo })
    .filter(([columna]) => String(valor(alla, columna) ?? "") !== String(valor(aca, columna) ?? ""))
    .map(([, que]) => que);
  return { modo: modoActual(alla), prende, apaga, cambia, pueblo: prendido(alla, "pueblo") === prendido(aca, "pueblo") ? null : prendido(alla, "pueblo") };
}

export const hayCambios = (c) => Boolean(c && (c.prende.length || c.apaga.length || c.cambia.length || c.roles || c.bloqueados || c.apps));

// What copiarConfig does in the database, all of it or nothing: everything but taking destino's hours away, which is
// WhatsApp's (sacarHorario). Returns { quitarHorario, pueblo }: whether they're to be taken away, and whether origen's
// town is on, when destino's isn't the same (it stays as it is), or null. lib/importar-todo.js runs it inside its own
// transaction.
export function copiarConfigEnLaBase(origen, destino, { ahora = Date.now() } = {}) {
  validar(origen, destino);
  let pueblo = null;
  const quitarHorario = db.transaction(() => {
    const alla = filaDe(origen);
    if (!alla) throw new Error("allá no hay configuración");
    db.prepare(`INSERT OR IGNORE INTO chats (remoteJid) VALUES (?)`).run(destino);
    const aca = filaDe(destino);
    if (prendido(alla, "pueblo") !== prendido(aca, "pueblo")) pueblo = prendido(alla, "pueblo");
    const columnas = [...Object.keys(INTERRUPTORES), ...Object.keys(TEXTOS)];
    db.prepare(`UPDATE chats SET ${columnas.map((c) => `${c} = ?`).join(", ")} WHERE remoteJid = ?`).run(...columnas.map((c) => alla[c]), destino);
    for (const [tabla, columna] of TABLAS_CONFIG) reemplazarFilas(tabla, columna, origen, destino);
    // The hours before the initiative: its next glance is drawn within the hours the group is open.
    if (alla.horarioGrupo && alla.horarioGrupo !== aca.horarioGrupo) {
      const r = fijarHorarioGrupo(destino, alla.horarioGrupo);
      if (!r.ok) throw new Error(`no entiendo el horario del grupo de allá (${alla.horarioGrupo})`);
    }
    if (prendido(alla, "iniciativa") !== prendido(aca, "iniciativa")) {
      if (prendido(alla, "iniciativa")) activarIniciativa(destino, ahora);
      else desactivarIniciativa(destino);
    }
    if (prendido(alla, "diarioDesde") && !prendido(aca, "diarioDesde")) prenderDiario(destino, ahora);
    if (!prendido(alla, "diarioDesde") && prendido(aca, "diarioDesde")) apagarDiario(destino);
    return !alla.horarioGrupo && Boolean(aca.horarioGrupo);
  })();
  return { quitarHorario, pueblo };
}

// Takes a group's hours away, which opens it if they had closed it (WhatsApp). Returns what that said ({ ok, mensaje }),
// or, if it failed, how to do it by hand.
export async function sacarHorario(chat, client = conexion.client) {
  try {
    return await quitarHorarioGrupo(chat, client);
  } catch (e) {
    console.error("[importconfig] no pude sacar el horario del grupo:", e);
    return { ok: false, mensaje: "🌙 No pude sacar el horario de este grupo: sacalo con *.horariogrupo off*." };
  }
}

// Copies origen's settings into destino, over the ones destino had: all of it or nothing, but for taking away its hours,
// which opens the group (WhatsApp) once the rest is done. Returns { horario, pueblo }: what taking them away said
// ({ ok, mensaje }), or null if they weren't taken away; and whether origen's town is on, when destino's isn't the same
// (it stays as it is), or null.
export async function copiarConfig(origen, destino, { client = conexion.client, ahora = Date.now() } = {}) {
  const { quitarHorario, pueblo } = copiarConfigEnLaBase(origen, destino, { ahora });
  return { horario: quitarHorario ? await sacarHorario(destino, client) : null, pueblo };
}

// ---------- Claudia's memory ----------

export const sabeAlgo = (datos) => (Array.isArray(datos?.memoria) ? datos.memoria.length > 0 : Boolean(datos?.memoria));
const contarNotas = (chat) => db.prepare(`SELECT COUNT(*) AS n FROM memoria_grupo WHERE chat = ?`).get(chat).n;
// The people she knows something of in a group.
const conocidosEn = (chat) => new Set(datosEnGrupo(chat).filter(({ datos }) => sabeAlgo(datos)).map(({ lid }) => lid));

// What a group has of it: { personas, notas }, the people she knows something of and the group's notes.
export const resumenMemoria = (chat) => ({ personas: conocidosEn(chat).size, notas: contarNotas(chat) });

// The groups with something of it, but `excepto`: [{ chat, personas, notas, ultimo }]. The ones the bot left too.
export function gruposConMemoria(excepto = null) {
  const por = new Map();
  const grupo = (chat) => {
    if (!por.has(chat)) por.set(chat, { personas: 0, notas: 0 });
    return por.get(chat);
  };
  for (const { grupos } of datosEnGrupos()) for (const [chat, datos] of Object.entries(grupos || {})) if (sabeAlgo(datos)) grupo(chat).personas++;
  for (const { chat, n } of db.prepare(`SELECT chat, COUNT(*) AS n FROM memoria_grupo GROUP BY chat`).all()) grupo(chat).notas = n;
  return [...por]
    .filter(([chat]) => esGrupo(chat) && chat !== excepto)
    .map(([chat, g]) => ({ chat, ...g, ultimo: ultimoDe(chat) }))
    .sort(porUltimo);
}

// What copying it would do, changing nothing: { personas, notas, diario, personasAca, pierden, notasAca }: what origen
// has (diario: the days its diary keeps, which don't come), the people she knows something of in destino, how many of
// those she knows nothing of in origen (she forgets them), and the notes destino has.
export function queHariaMemoria(origen, destino) {
  const alla = conocidosEn(origen);
  const aca = conocidosEn(destino);
  return {
    personas: alla.size,
    notas: contarNotas(origen),
    diario: db.prepare(`SELECT COUNT(*) AS n FROM diario_grupo WHERE chat = ?`).get(origen).n,
    personasAca: aca.size,
    pierden: [...aca].filter((p) => !alla.has(p)).length,
    notasAca: contarNotas(destino),
  };
}

// Copies origen's memory into destino, over the one destino had, all or nothing. Returns destino's, as resumenMemoria
// tells it.
export function copiarMemoria(origen, destino) {
  validar(origen, destino);
  return db.transaction(() => {
    pasarCamposEnGrupo(origen, destino, CAMPOS_MEMORIA);
    for (const tabla of TABLAS_MEMORIA) reemplazarFilas(tabla, "chat", origen, destino);
    return resumenMemoria(destino);
  })();
}

// ---------- what each one chose ----------

// Their choices in users.inGroup, by the command that makes them: true or false is a choice made (.sitagall and .siaura
// say false), and only true is one to bring.
const ELECCIONES = { sinTagall: ".notagall", sinAura: ".noaura" };
// Their networks (.misredes, lib/redes-persona.js): an object, an empty one too (all taken away, by them or by an
// admin), is what they chose here; one with some is what there is to bring.
const tocoRedes = (datos) => Boolean(datos?.redes) && typeof datos.redes === "object" && !Array.isArray(datos.redes);
const tieneRedes = (datos) => tocoRedes(datos) && Object.keys(datos.redes).length > 0;
const eligioAlgo = (datos) => Object.keys(ELECCIONES).some((k) => datos?.[k] === true) || tieneRedes(datos);

// Someone's data of a group (aca, or nothing) with what they chose in another (alla, or nothing) added to it, each thing
// only if they didn't choose it here. Returns { suyo, sumo }: their data, and what was added to it (ELECCIONES' keys,
// and "redes"). lib/restaurar-en-otro.js goes by it too, for a group that comes in a file.
export function conElecciones(aca, alla) {
  const suyo = { ...(aca || {}) };
  const sumo = [];
  for (const clave of Object.keys(ELECCIONES)) {
    if (alla?.[clave] !== true || typeof suyo[clave] === "boolean") continue;
    suyo[clave] = true;
    sumo.push(clave);
  }
  if (tieneRedes(alla) && !tocoRedes(suyo)) {
    suyo.redes = { ...alla.redes };
    sumo.push("redes");
  }
  return { suyo, sumo };
}
// One key per person, as the alerts tell them apart (lib/compraventa.js, avisosPara): an id kept under the number is
// the LID the database knows for it.
const personaDe = (id) => lidDe(id);
const marcas = (ids) => ids.map(() => "?").join(", ");

// What adding origen's choices to destino's would do, changing nothing: { filas, alertas, agentes, cuenta }, each
// person's data to write ([{ lid, grupos }]), the alerts and sign-ups to add, and how many of each, as
// queSumariaPreferencias says them.
function planPreferencias(origen, destino) {
  const cuenta = { sinTagall: 0, sinAura: 0, redes: 0, alertas: 0, conAlertas: 0, espias: 0, sinDisfraz: 0 };
  const filas = [];
  for (const { lid, inGroup } of db.prepare(`SELECT lid, inGroup FROM users WHERE json_valid(inGroup) AND json_type(inGroup, ?) = 'object'`).all(ruta(origen))) {
    const grupos = JSON.parse(inGroup);
    const { suyo, sumo } = conElecciones(grupos[destino], grupos[origen]);
    for (const clave of sumo) cuenta[clave]++;
    if (sumo.length) filas.push({ lid, grupos: { ...grupos, [destino]: suyo } });
  }
  // The alerts of whoever has none here, in the order they were set.
  const conAlertasAca = new Set(db.prepare(`SELECT DISTINCT usuario FROM alertas_compraventa WHERE chat = ?`).all(destino).map((a) => personaDe(a.usuario)));
  const alertas = db
    .prepare(`SELECT usuario, palabra, creada FROM alertas_compraventa WHERE chat = ? ORDER BY creada, rowid`)
    .all(origen)
    .filter((a) => !conAlertasAca.has(personaDe(a.usuario)));
  cuenta.alertas = alertas.length;
  cuenta.conAlertas = new Set(alertas.map((a) => personaDe(a.usuario))).size;
  // The spies who aren't signed up here, by either id, as lib/espias.js finds them (agentesDeQuien), with the emoji they
  // have there: it's how they know an envelope is theirs, and Claudia doesn't write first to tell them another. Not
  // whoever's emoji someone here has: they sign up again, in private.
  const emojisAca = new Set(db.prepare(`SELECT emoji FROM espias_agentes WHERE chat = ?`).all(destino).map((a) => a.emoji));
  const agentes = [];
  for (const a of db.prepare(`SELECT usuario, jid, emoji, desde FROM espias_agentes WHERE chat = ? ORDER BY desde, rowid`).all(origen)) {
    const ids = [a.usuario, a.jid].filter(Boolean);
    if (db.prepare(`SELECT 1 FROM espias_agentes WHERE chat = ? AND (usuario IN (${marcas(ids)}) OR (jid != '' AND jid IN (${marcas(ids)})))`).get(destino, ...ids, ...ids)) continue;
    if (emojisAca.has(a.emoji)) {
      cuenta.sinDisfraz++;
      continue;
    }
    agentes.push(a);
  }
  cuenta.espias = agentes.length;
  return { filas, alertas, agentes, cuenta };
}

// What adding origen's choices to destino's would add, changing nothing: { sinTagall, sinAura, redes, alertas,
// conAlertas, espias, sinDisfraz }, the people out of the calls and out of the aura, the ones whose networks come, the
// alerts and how many people they're of, the spies who come, and the ones who don't, someone here having their emoji.
export const queSumariaPreferencias = (origen, destino) => planPreferencias(origen, destino).cuenta;
export const haySuma = (c) => Boolean(c.sinTagall || c.sinAura || c.redes || c.alertas || c.espias);

// Whether someone chose something in a group.
export function tienePreferencias(chat) {
  if (datosEnGrupo(chat).some(({ datos }) => eligioAlgo(datos))) return true;
  return Boolean(db.prepare(`SELECT 1 FROM alertas_compraventa WHERE chat = ? UNION ALL SELECT 1 FROM espias_agentes WHERE chat = ? LIMIT 1`).get(chat, chat));
}

// The groups where someone chose something, but `excepto`: [{ chat, personas, ultimo }]. The ones the bot left too.
export function gruposConPreferencias(excepto = null) {
  const por = new Map();
  const de = (chat) => {
    if (!por.has(chat)) por.set(chat, new Set());
    return por.get(chat);
  };
  for (const { lid, grupos } of datosEnGrupos()) for (const [chat, datos] of Object.entries(grupos || {})) if (eligioAlgo(datos)) de(chat).add(personaDe(lid));
  for (const { chat, usuario } of db.prepare(`SELECT chat, usuario FROM alertas_compraventa UNION SELECT chat, usuario FROM espias_agentes`).all()) de(chat).add(personaDe(usuario));
  return [...por]
    .filter(([chat]) => esGrupo(chat) && chat !== excepto)
    .map(([chat, personas]) => ({ chat, personas: personas.size, ultimo: ultimoDe(chat) }))
    .sort(porUltimo);
}

// Adds origen's choices to destino's, all or nothing: what each one chose in destino stays. Returns what it added, as
// queSumariaPreferencias says it. Each person's data is read and written inside the transaction, with nothing in
// between, as pasarCamposEnGrupo does: no copy of it gets old (test/datos-por-grupo.test.mjs).
export function sumarPreferencias(origen, destino) {
  validar(origen, destino);
  return db.transaction(() => {
    const { filas, alertas, agentes, cuenta } = planPreferencias(origen, destino);
    const escribir = db.prepare(`UPDATE users SET inGroup = ? WHERE lid = ?`);
    for (const { lid, grupos } of filas) escribir.run(JSON.stringify(grupos), lid);
    const alerta = db.prepare(`INSERT INTO alertas_compraventa (chat, usuario, palabra, creada) VALUES (?, ?, ?, ?)`);
    for (const a of alertas) alerta.run(destino, a.usuario, a.palabra, a.creada);
    const agente = db.prepare(`INSERT INTO espias_agentes (chat, usuario, jid, emoji, desde) VALUES (?, ?, ?, ?, ?)`);
    for (const a of agentes) agente.run(destino, a.usuario, a.jid || "", a.emoji, a.desde);
    return cuenta;
  })();
}
