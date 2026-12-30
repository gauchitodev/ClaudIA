// A group's backup (.backupgrupo, plugins/grupo-backup.js): one SQLite file with everything the bot keeps of a group
// and nothing of any other, for whoever runs the group to take with them. The only copy there was is the whole
// database's (.backup, lib/backup.js), which goes to the bot's owner and has every group in it: a group's own people
// had no way to hold what's theirs without asking whoever hosts the bot.
//
// The file is a database as the bot makes its own (ponerAlDia, database-schema.js), with the group's rows in the same
// tables under the same names, so a later version reads an older file by bringing it up to date, as it does its own
// at startup. Three things in it aren't as they are in the bot's:
// - users has only the people with something in the group, and of each only what's theirs there (inGroup, under the
//   group's id), their id and their name. Not their number: the bot's list of who has which number is the bot's. The
//   numbers written in the group's own rows (its blacklist, its spies, its errands) go as they are.
// - No indexes but the ones a table's own keys make: they're half of a big group's file, and ponerAlDia makes them
//   again on a file it brings up to date.
// - Two tables of its own: backup_info (what it's a copy of, made when, asked by whom, with which version) and
//   backup_stickers (the group's sticker files and their sounds, which the database only names:
//   lib/stickers-grupo.js). The file's tables are made where the bot's are (tablasDeBackup, database-schema.js).
import fs from "fs";
import path from "path";
import { randomUUID } from "crypto";
import Database from "better-sqlite3";
import { db } from "../database-functions.js";
import { tablasDeBackup } from "../database-schema.js";
import { BACKUP, tamano } from "./backup.js";
import { copiasVigentes, guardarVarios } from "./cache-grupos.js";
import { configuracion } from "./configuracion.js";
import { conexion } from "./conexion.js";
import { buscarEnGrupo, esElBot } from "./identidad.js";
import { sinMenciones } from "./menciones.js";
import { archivoDe, archivoDelSonido, esNombre } from "./stickers-grupo.js";

// FORMATO: what backup_info says the file is, for whatever reads it later. VIEJO_MS: a file left in the folder for
// that long was never sent (the bot went down halfway), and the next backup takes it away. For manejaAlgunGrupo:
// LISTA_MS, how long every group as WhatsApp gave them answers for whoever comes next; SIN_GRUPO_MS, how long "runs no
// group" stands for someone before they're looked up again, and RECORDADOS, of how many people.
export const BACKUP_GRUPO = { FORMATO: 1, VIEJO_MS: 60 * 60 * 1000, LISTA_MS: 60 * 1000, SIN_GRUPO_MS: 10 * 60 * 1000, RECORDADOS: 500 };

// The folder the files are made in, each one there only until it's sent. Swappable by the tests.
export const _dep = { carpeta: () => path.join(BACKUP.CARPETA, "grupos") };

// ---------- whose each table is ----------

// Every table of the database says here whose its rows are, and test/backup-grupo.test.mjs fails on one that
// doesn't: a new table can't stay out of the groups' backups because nobody thought of it.

// A group's, by the column that has its id. Some keep under other keys rows that are no group's (the all-groups
// blacklist under "*", the private chats' sends and uses under "privado", the bot's own periods under "backup" and
// "encargos"): those stay where they are.
export const DEL_GRUPO = {
  chat: [
    "acertijos_hechos",
    "actividad_diaria",
    "actividad_horaria",
    "alertas_compraventa",
    "antecedentes",
    "aura_mensual",
    "banco",
    "banco_clientes",
    "banco_depositos",
    "banco_historia",
    "banco_prestamos",
    "banco_remates",
    "bolsa_changas",
    "bolsa_disponibles",
    "changas",
    "cierres_grupo",
    "colmena_apps_grupos",
    "cumpleanos",
    "diario_grupo",
    "elecciones",
    "elecciones_juicios",
    "elecciones_promesas",
    "empresas",
    "empresas_experiencia",
    "encargos",
    "envios_bot",
    "espias_agentes",
    "espias_misiones",
    "hashtag_entries",
    "iniciativa_estado",
    "interacciones_mensuales",
    "intervenciones",
    "inventario",
    "laburos",
    "laburos_escenas",
    "laburos_experiencia",
    "laburos_fama",
    "lista_negra",
    "loteria_boletos",
    "memoria_grupo",
    "mensajes_mercado",
    "mercados",
    "novedades_vistas",
    "pendientes",
    "periodos_cerrados",
    "preguntas_dia",
    "presencia_grupo",
    "presencia_inicio",
    "publicaciones",
    "pueblo_diarios",
    "pueblo_eventos",
    "pueblo_hechos",
    "pueblo_heridos",
    "pueblo_memoria",
    "pueblos",
    "rachas",
    "roles_grupo",
    "servicios",
    "servicios_resenas",
    "stickers_grupo",
    "tags_personas",
    "tienda_avisos",
    "tienda_estatuas",
    "tope_avisos",
    "tope_rondas",
    "trivia_diaria",
    "trivia_hechas",
    "trivia_ia",
    "urucoins",
    "urucoins_log",
    "usos_comandos",
  ],
  remoteJid: ["chats", "chat_blacklist"],
};

// A group's through another table's rows, with no column for the group: [its column, the group's table, that table's
// column]. The last three are the bot's, the same for every group, and a group's rows name some of theirs: what the AI
// saw in a sticker the group keeps and heard in its sound, and the match one of its markets is about. Of those, the ones
// named go, as a copy.
export const POR_SUS_FILAS = {
  apuestas_mercado: ["mercado_id", "mercados", "id"],
  banco_pujas: ["remate", "banco_remates", "id"],
  changas_anotados: ["changa", "changas", "id"],
  elecciones_candidatos: ["eleccion", "elecciones", "id"],
  elecciones_firmas: ["juicio", "elecciones_juicios", "id"],
  elecciones_votos: ["eleccion", "elecciones", "id"],
  empresas_bienes: ["empresa", "empresas", "id"],
  empresas_depositos: ["empresa", "empresas", "id"],
  empresas_empleados: ["empresa", "empresas", "id"],
  empresas_ofertas: ["empresa", "empresas", "id"],
  encargos_aportes: ["encargo", "encargos", "id"],
  espias_denuncias: ["mision", "espias_misiones", "id"],
  tienda_pistas: ["mision", "espias_misiones", "id"],
  stickers_descripcion: ["sha", "stickers_grupo", "sha"],
  stickers_sonido: ["sha", "stickers_grupo", "sonido"],
  partidos: ["id", "mercados", "partido"],
};

// The people: one row each for the whole bot, with what's theirs in each group under that group's id (inGroup). What
// goes of it is at the top.
export const PERSONAS = "users";

// No group's, with why: the bot's, the same in every group, or this install's.
export const DEL_BOT = {
  apellidos: "a family's surname: families are the bot's, the same in every group",
  avisos_owner: "this install's: when its owner was last told each thing",
  backups_semanales: "this install's: who asked it for a group's backup every week, each one's own asking",
  calificaciones: "what a seller is rated, the same in every group: chat is only where the last rating was given",
  canal_bot: "the bot's channel",
  canal_etiqueta: "the bot's text over its channel, for the groups without one of their own (theirs is in chats)",
  colmena_apps: "the hive's apps this install's owner approved: what this install runs",
  conexion_rechazos: "this install's connection",
  conexion_tramos: "this install's connection",
  consumo_ia: "this install's use of the AI",
  encargos_usos: "how often each errand went out, all groups together",
  exparejas: "couples are the bot's, the same in every group",
  familia_hijos: "families are the bot's, the same in every group",
  mantenimiento_pendiente: "this install's maintenance",
  parejas: "couples are the bot's, the same in every group",
  pueblo_ilustraciones: "this install's count of front pages drawn in the month",
  reenvios_perdidos: "this install's resends",
  settings: "the bot's settings",
  solicitudes_adopcion: "a family's pending request: chat is only where it was asked",
  solicitudes_pareja: "a couple's pending request: chat is only where it was asked",
};

// ---------- who may ----------

// Who may take a group's backup: whoever created it, whom WhatsApp marks "superadmin" among its participants; with
// nobody marked so (the creator left), any of its admins. By what WhatsApp says and nothing else: the bot's owner
// doesn't pass for being that, nor do the bot's own admins (.adminbot), and nobody has to approve it. quien is
// { lid, jid } as the message brings them, not as the database knows the person: a number its row still has may be
// someone else's by now.
// The bot's own account is nobody here. A group it made has it marked as the creator, and there's no one to ask the
// backup of: that's a group without its creator, and any of its admins may. And what's typed from the bot's own phone
// doesn't pass for the bot being an admin, which it is nearly everywhere so that it can moderate.
export function quienPuede(participants, quien, client = conexion.client) {
  const hayCreador = (participants || []).some((p) => p?.admin === "superadmin" && !esElBot(p, client));
  const persona = buscarEnGrupo(participants, quien);
  const rol = persona && !esElBot(persona, client) ? persona.admin || null : null;
  return { puede: hayCreador ? rol === "superadmin" : rol === "admin", hayCreador };
}

// Who may take a group's backup, of its participants: whoever created it or, with nobody marked so, each of its
// admins; never the bot's own account (quienPuede says it of one person). For the copies nobody asks for one by one
// (lib/copias-grupo.js).
export function quienesPueden(participants, client = conexion.client) {
  const personas = (participants || []).filter((p) => p && !esElBot(p, client));
  const creadores = personas.filter((p) => p.admin === "superadmin");
  return creadores.length ? creadores : personas.filter((p) => p.admin === "admin");
}

// Whether someone may take the backup of at least one group the bot is in. For the dispatcher (handle-message.js): by
// private, what's a group's own people's (.backupgrupo, .restaurargrupo) isn't the bot's owner's to close for them,
// with the privates closed or the person banned, and for anyone else those switches stand. It only opens the door:
// each command asks WhatsApp again about the group it's for.
// By the copies at hand first (lib/cache-grupos.js): a change of who's an admin anywhere asks for a new one. With none
// saying so, by every group as WhatsApp gives them, asked at most once every LISTA_MS whoever writes, and of each
// person found to run none, not again for SIN_GRUPO_MS: whoever is turned away can't have it asked with each message.
const sinGrupo = new Map(); // who -> when they were found to run none
let lista = null; // the last time every group was asked for here: { cuando, grupos }, or { promesa } while on its way
function listaDeGrupos(client, ahora) {
  if (lista?.promesa) return lista.promesa;
  if (lista && ahora - lista.cuando < BACKUP_GRUPO.LISTA_MS) return lista.grupos;
  const promesa = (async () => {
    let grupos = null; // WhatsApp didn't answer: not asked again for that long either
    try {
      const todos = await client.groupFetchAllParticipating();
      guardarVarios(client, todos, ahora);
      grupos = Object.values(todos || {});
    } catch (e) {
      console.error("[backupgrupo] no pude pedir los grupos:", e?.message || e);
    }
    lista = { cuando: ahora, grupos };
    return grupos;
  })();
  lista = { promesa };
  return promesa;
}
export async function manejaAlgunGrupo(client, quien, ahora = Date.now()) {
  const clave = quien?.lid || quien?.jid;
  if (!clave) return false;
  const enAlguno = (grupos) => grupos.some((grupo) => quienPuede(grupo?.participants, quien, client).puede);
  if (enAlguno(copiasVigentes(ahora))) return true;
  if (ahora - (sinGrupo.get(clave) ?? -Infinity) < BACKUP_GRUPO.SIN_GRUPO_MS) return false;
  const todos = await listaDeGrupos(client, ahora);
  // Without an answer nobody is remembered as running none: they're asked about again once the list is.
  if (!todos) return false;
  if (enAlguno(todos)) return true;
  sinGrupo.delete(clave);
  sinGrupo.set(clave, ahora);
  // The oldest goes: whoever writes from many numbers doesn't get to fill the bot's memory with them.
  if (sinGrupo.size > BACKUP_GRUPO.RECORDADOS) sinGrupo.delete(sinGrupo.keys().next().value);
  return false;
}
// For the tests: nobody remembered as running no group, and no list at hand.
export function olvidarSinGrupo() {
  sinGrupo.clear();
  lista = null;
}

// Whether the bot keeps something of anyone in the group: someone wrote there while it was in it. A group it was added
// to and taken out of with nobody saying a word has nothing worth leaving a copy of (lib/copias-grupo.js).
export function hayAlgoDe(chat) {
  if (!esGrupo(chat)) return false;
  return Boolean(db.prepare(`SELECT 1 FROM main."${PERSONAS}" WHERE CASE WHEN json_valid(inGroup) THEN json_type(inGroup, ?) END IS NOT NULL LIMIT 1`).get(ruta(chat)));
}

// ---------- the file ----------

// A group's id: digits as WhatsApp gives them, with a dash in the oldest ones. Nothing in it that a JSON path would
// have to escape, which is how it goes into one (ruta).
const esGrupo = (chat) => typeof chat === "string" && /^[\w-]+@g\.us$/.test(chat);
// Where a group's data sits in users.inGroup, for SQLite's JSON functions.
const ruta = (chat) => `$."${chat}"`;

// The file as it starts: every table the bot has, empty, and the file's own two (tablasDeBackup, database-schema.js,
// where every table is made). Made once: it's the same every time. VACUUM, for the room the indexes left.
let vacia = null;
function baseVacia() {
  if (vacia) return vacia;
  const nueva = new Database(":memory:");
  try {
    tablasDeBackup(nueva);
    nueva.exec(`VACUUM`);
    vacia = nueva.serialize();
  } finally {
    nueva.close();
  }
  return vacia;
}

// A table's columns as the file has them, which is as a new database does. One that only the bot's database has was
// made by an older version, and no code reads it any more: it stays out.
const columnasDe = (tabla) =>
  db
    .prepare(`PRAGMA copia.table_info("${tabla}")`)
    .all()
    .map((c) => `"${c.name}"`)
    .join(", ");

// The group's rows into the file at `archivo`, which already has the tables. One statement per table, from the bot's
// database straight into the file attached to it: row by row through JavaScript, a group with 450,000 rows held the
// bot 9 s; like this, 1.4 s. All of it in one go, with nothing awaited: what the file has is the group at one moment.
function copiar(chat, archivo, { nombre, pidio, ahora }) {
  db.prepare(`ATTACH DATABASE ? AS copia`).run(archivo);
  try {
    // Half made, the file is thrown away: nothing in it is worth waiting for the disk.
    db.pragma(`copia.journal_mode = MEMORY`);
    db.pragma(`copia.synchronous = OFF`);
    db.transaction(() => {
      for (const [columna, tablas] of Object.entries(DEL_GRUPO)) {
        for (const tabla of tablas) {
          const columnas = columnasDe(tabla);
          db.prepare(`INSERT INTO copia."${tabla}" (${columnas}) SELECT ${columnas} FROM main."${tabla}" WHERE "${columna}" = ?`).run(chat);
        }
      }
      const columnaDelGrupo = (tabla) => Object.keys(DEL_GRUPO).find((columna) => DEL_GRUPO[columna].includes(tabla));
      for (const [tabla, [columna, suTabla, suColumna]] of Object.entries(POR_SUS_FILAS)) {
        const columnas = columnasDe(tabla);
        const lasDelGrupo = `SELECT "${suColumna}" FROM main."${suTabla}" WHERE "${columnaDelGrupo(suTabla)}" = ?`;
        db.prepare(`INSERT INTO copia."${tabla}" (${columnas}) SELECT ${columnas} FROM main."${tabla}" WHERE "${columna}" IN (${lasDelGrupo})`).run(chat);
      }
      // A row whose inGroup doesn't parse has nothing the bot can read either. CASE, because SQLite may look at the
      // two sides of an AND in either order, and json_type fails on what isn't JSON.
      db.prepare(`INSERT INTO copia."${PERSONAS}" (lid, pushName, inGroup) SELECT lid, pushName, json_object(?, json_extract(inGroup, ?)) FROM main."${PERSONAS}" WHERE CASE WHEN json_valid(inGroup) THEN json_type(inGroup, ?) END IS NOT NULL`).run(chat, ruta(chat), ruta(chat));
      // The files of the stickers it keeps, each with its sound's, which two of them may share: one taken out
      // (.sacarsticker) is only its row, to know it by.
      const guardar = db.prepare(`INSERT OR IGNORE INTO copia.backup_stickers (sha, webp) VALUES (?, ?)`);
      const meter = (nombre, archivo) => {
        if (!esNombre(nombre)) return;
        let bytes = null;
        try {
          bytes = fs.readFileSync(archivo);
        } catch {}
        if (bytes?.length) guardar.run(nombre, bytes);
      };
      for (const { sha, sonido } of db.prepare(`SELECT sha, sonido FROM main.stickers_grupo WHERE chat = ? AND sacado = 0`).all(chat)) {
        meter(sha, archivoDe(sha));
        meter(sonido, archivoDelSonido(sonido));
      }
      const anotar = db.prepare(`INSERT INTO copia.backup_info (clave, valor) VALUES (?, ?)`);
      const info = { formato: BACKUP_GRUPO.FORMATO, version: configuracion.botVersion, grupo: chat, nombre, fecha: ahora, pidio };
      for (const [clave, valor] of Object.entries(info)) anotar.run(clave, String(valor ?? ""));
    })();
  } finally {
    db.exec(`DETACH DATABASE copia`);
  }
}

// What a bot that went down halfway left in the folder: a file it was making, or one handed in to be loaded and what
// was made of it (lib/restaurar-grupo.js).
export function barrer(carpeta = _dep.carpeta(), ahora = Date.now()) {
  if (!fs.existsSync(carpeta)) return;
  for (const f of fs.readdirSync(carpeta)) {
    const archivo = path.join(carpeta, f);
    try {
      if (/\.(?:db|recibido|cruda)$/.test(f) && ahora - fs.statSync(archivo).mtimeMs > BACKUP_GRUPO.VIEJO_MS) fs.rmSync(archivo, { force: true });
    } catch {}
  }
}

// Makes a group's file and says where and how big: { archivo, bytes }. Whoever asks for it sends it and takes it away
// (enviarBackup). nombre is the group's, as WhatsApp has it; pidio, whoever asked.
export function armarBackup(chat, { nombre = "", pidio = "", ahora = Date.now() } = {}) {
  if (!esGrupo(chat)) throw new Error("el backup es de un grupo");
  const carpeta = _dep.carpeta();
  fs.mkdirSync(carpeta, { recursive: true });
  barrer(carpeta, ahora);
  const archivo = path.join(carpeta, `${randomUUID()}.db`);
  try {
    fs.writeFileSync(archivo, baseVacia());
    copiar(chat, archivo, { nombre, pidio, ahora });
    return { archivo, bytes: fs.statSync(archivo).size };
  } catch (e) {
    fs.rmSync(archivo, { force: true });
    throw e;
  }
}

const pad = (n) => String(n).padStart(2, "0");
const dia = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

// The name the file goes out with: the group's, with what a file name takes on any phone, and the day.
export function nombreDeArchivo(nombre, chat, ahora = Date.now()) {
  const limpio = String(nombre || "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "");
  return `backup-${limpio || String(chat).split("@")[0]}-${dia(ahora)}.db`;
}

// Makes a group's file, sends it to `destino` as a document and takes it away, sent or not. The group's name goes in
// the caption without what sendFile would turn into a mention (lib/wa-socket.js): a group can be called "@59899…".
// deAntes: it's the group as it is right before another backup is loaded over it (.restaurargrupo), and says so.
// decir: what a copy nobody asked for just now says instead (lib/copias-grupo.js), from the group's name and the
// file's size.
export async function enviarBackup(client, destino, chat, { nombre = "", pidio = "", ahora = Date.now(), deAntes = false, decir = null } = {}) {
  const copia = armarBackup(chat, { nombre, pidio, ahora });
  try {
    const grupo = sinMenciones(nombre) || chat;
    const peso = tamano(copia.bytes);
    let texto;
    if (decir) texto = decir(grupo, peso);
    else if (deAntes) texto = `🗄️ Backup de *${grupo}* como está ahora, antes de cargarle el otro (${peso}).\n\nSi querés volver a esto, respondé a este archivo con *.restaurargrupo*. Cuidalo: tiene datos de toda la gente del grupo.`;
    else texto = `🗄️ Backup de *${grupo}* (${peso}).\n\nEs todo lo que guardo de ese grupo, y nada de ningún otro: las monedas, el pueblo, los rangos, las advertencias, la configuración, lo que sé de cada uno y los stickers. Cuidalo: tiene datos de toda la gente del grupo.\n\nPara volver el grupo a como está ahora, respondé a este archivo con *.restaurargrupo*.`;
    await client.sendFile(destino, copia.archivo, nombreDeArchivo(nombre, chat, ahora), texto, null, false, { asDocument: true });
  } finally {
    fs.rmSync(copia.archivo, { force: true });
  }
  return copia;
}
