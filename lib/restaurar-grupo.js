// A group's backup, back in (.restaurargrupo, plugins/grupo-restaurar.js): the file .backupgrupo made
// (lib/backup-grupo.js), loaded over what the bot has of that group. Like the backup, it's the group's creator's to
// ask, with nobody's leave.
//
// That makes the file anyone's: whoever makes a group with the bot in it can hand one in, written by hand. So it's
// read apart, on a thread of its own, by something that takes nothing in it on its word (lib/leer-backup.js), and
// what comes out of that is a database with the bot's own tables and only rows the bot could have written. This file
// says what "could have written" is (opcionesDeLectura), and loads that database (restaurar):
// - Everything of the group goes, and what the file has takes its place, in one go: all of it or nothing.
// - Every row is written under the group's id, whatever the file says, and nothing of any other group is read,
//   written or pointed at. A row's id is kept only when it's one the group has right now; otherwise the table's rows
//   get new ones, above any the bot ever gave, and what pointed at them follows (APUNTAN). An id the file made up
//   can't land on another group's row, nor on one the bot gives later.
// - What isn't the group's to bring stays as it is (QUEDAN, QUEDAN_DEL_CHAT): what the bot's owner set there, what
//   the bot's own brakes count, and who asked to be written to in private.
// - The time between the file and now is, for the group's deadlines, the bot having been off (reanudarPlazos,
//   lib/apagado.js): what was running goes on from where it was.
import fs from "fs";
import path from "path";
import { randomUUID } from "crypto";
import { Worker } from "worker_threads";
import Database from "better-sqlite3";
import { db, PENDIENTES_QUE_TERMINAN, PENDIENTES_QUE_EMPIEZAN, PENDIENTES_A_SU_HORA } from "../database-functions.js";
import { ANTILINK } from "./antilink.js";
import { reanudarPlazos } from "./apagado.js";
import { BACKUP_GRUPO, DEL_GRUPO, POR_SUS_FILAS, barrer, _dep as backup } from "./backup-grupo.js";
import { MOSTRAR_CANAL } from "./canal.js";
import { COMPRAVENTA } from "./compraventa.js";
import { conexion } from "./conexion.js";
import { configuracion } from "./configuracion.js";
import { DIARIO, prenderDiario, apagarDiario } from "./diario.js";
import { fijarHorarioGrupo } from "./horario-grupo.js";
import { esElBot, esOwnerDe, estaEnGrupo, idsDe, lidDe, participanteDe } from "./identidad.js";
import { ArchivoInvalido, MOTIVOS } from "./leer-backup.js";
import { MEMORIA } from "./memoria-grupo.js";
import { MEMORIA_PERSONA } from "./memoria-persona.js";
import { PUEBLO } from "./pueblo.js";
import { RECORDATORIOS } from "./recordatorios.js";
import { REGLAS as REGLAS_DEL_GRUPO } from "./reglas.js";
import { ROLES } from "./roles.js";
import { STICKERS, archivoDe, archivoDelSonido, borrarSiNadieLosTiene, esWebp } from "./stickers-grupo.js";
import { TAGS } from "./tags.js";
import { activarIniciativa, desactivarIniciativa } from "./vistazos.js";

export { ArchivoInvalido, MOTIVOS };

export const RESTAURAR = {
  MAX_BYTES: 100 * 1024 * 1024, // the biggest file read: a group with 450,000 rows makes one of 47 MB
  LECTURA_MS: 3 * 60 * 1000, // a file's reading is cut off past this
  // The most a value may be, of anything: a number either way (a date in milliseconds fits, and a table full of them
  // still adds up without overflowing: SQLite refuses a sum that does), a text's and a file's bytes.
  ENTERO: 4e12,
  REAL: 1e15,
  TEXTO: 100_000,
  BLOB: 8 * 1024 * 1024,
  CONTADOR: 1e9, // what's counted and added up over every group (messages, uses)
  PERSONA_BYTES: 16_000, // what someone has in the group, all of it
  NOMBRE: 60,
  PENDIENTE_BYTES: 2000, // a pending one's data
  TEXTO_DEL_CHAT: 4000, // a group's own texts (its sale template, its networks), where their command says no less
  CUMPLES_POR_DIA: 15, // birthdays on one day: each is a greeting, written by the AI
  ESPACIO_MS: 20 * 1000, // between two pending ones that were already due when the file was loaded
};

// The reader, and the clock: swappable by the tests.
export const _dep = { lector: new URL("./leer-backup.js", import.meta.url), ahora: () => Date.now() };

// ---------- what stays as it is ----------

// A group's tables a file doesn't bring, with why: they aren't the group's to set.
export const QUEDAN = {
  chat_blacklist: "the commands the bot's owner blocked in the group (.bladd)",
  envios_bot: "what the bot sent there, by the hour: what its own brake counts (lib/cuota.js)",
  espias_agentes: "who asked to be a spy, and where to write to them in private: each one's own asking, not a file's",
  iniciativa_estado: "Claudia's glances and silences, and the AI calls they took today, which count for every group",
  intervenciones: "what Claudia said on her own, which paces what she says next",
  tope_avisos: "each person's cap on quick rounds, as it stands",
  tope_rondas: "each person's cap on quick rounds, as it stands",
  trivia_ia: "the questions the AI wrote for the group today: the day's ration",
};
// The bot's own tables a group's rows name (lib/backup-grupo.js): what the AI saw in a sticker and heard in its sound,
// read into the prompts of every group that keeps it, and the matches the bot follows, which settle every group's
// markets. A file writes none of them: the bot looks at the stickers again, and a market finds its match among the ones
// the bot has, by its key.
const LO_QUE_VIO_LA_IA = ["stickers_descripcion", "stickers_sonido"];
export const DEL_BOT_POR_REFERENCIA = [...LO_QUE_VIO_LA_IA, "partidos"];
// And of the group's own row (chats), the columns that stay: the bot owner's switches there, whether the bot is on,
// and what mirrors WhatsApp's side of things as it is now.
export const QUEDAN_DEL_CHAT = {
  remoteJid: "the group itself",
  isBanned: "the bot's owner's (.banchat)",
  mentions: "the bot's owner's (.menciones)",
  blacklistMode: "the bot's owner's (.blon, .bloff)",
  mensajesDesde: "the bot's owner's (.claudia mensajes)",
  mensajesPor: "the bot's owner's (.claudia mensajes)",
  mensajesOnDesde: "the bot's owner's (.claudia mensajes)",
  apagadoDesde: "whether the bot is on in the group, as it is now (cargar says what becomes of it)",
  apagadoPor: "who switched it off",
  grupoCerradoPorHorario: "whether the group is closed by its hours right now",
  horarioGrupoFalla: "since when WhatsApp doesn't let the bot keep the hours",
  catalogoMostrado: "when the catalogue was last shown",
  catalogoMensaje: "the catalogue's message in the group, which the bot deletes to show the next",
  canalFaltan: "how many commands are left until the bot's channel shows again",
};
// Set as their commands set them, and not as a value: the hours, which close and open the group
// (lib/horario-grupo.js), Claudia's initiative, whose next glance is drawn when it's switched on (lib/vistazos.js), and
// the diary, which is kept from the moment it's on (lib/diario.js).
export const COMO_SUS_COMANDOS = ["horarioGrupo", "iniciativa", "diarioDesde"];

// ---------- what points at what ----------

// The columns that hold another table's id: [table, column, the table pointed at]. 0 and nothing are no row.
export const APUNTAN = [
  ["apuestas_mercado", "mercado_id", "mercados"],
  ["mensajes_mercado", "mercado_id", "mercados"],
  ["encargos", "mercado", "mercados"],
  ["pueblo_eventos", "mercado", "mercados"],
  ["banco_pujas", "remate", "banco_remates"],
  ["banco_remates", "prestamo", "banco_prestamos"],
  ["bolsa_changas", "empresa", "empresas"],
  ["changas_anotados", "changa", "changas"],
  ["elecciones_candidatos", "eleccion", "elecciones"],
  ["elecciones_votos", "eleccion", "elecciones"],
  ["elecciones_promesas", "eleccion", "elecciones"],
  ["elecciones_firmas", "juicio", "elecciones_juicios"],
  ["empresas_bienes", "empresa", "empresas"],
  ["empresas_depositos", "empresa", "empresas"],
  ["empresas_empleados", "empresa", "empresas"],
  ["empresas_ofertas", "empresa", "empresas"],
  ["encargos_aportes", "encargo", "encargos"],
  ["espias_denuncias", "mision", "espias_misiones"],
  ["tienda_pistas", "mision", "espias_misiones"],
  ["servicios_resenas", "servicio", "servicios"],
];
// The ones inside a column's JSON: [table, column, path, the table pointed at, the rows that have one].
export const APUNTAN_EN_JSON = [
  ["servicios", "ref", "$.empresa", "empresas", `tipo = 'bien'`],
  ["servicios", "ref", "$.bien", "empresas_bienes", `tipo = 'bien'`],
  ["banco_remates", "ref", "$.id", "empresas_bienes", `origen = 'empresa'`],
];
// And a pending one's, in its data, by its kind: { kind: the table its id is of }.
export const PENDIENTES_CON_ID = {
  cerrar_mercado: "mercados",
  anular_mercado: "mercados",
  changa_vence: "changas",
  bolsa_changa_vence: "bolsa_changas",
  espia_vence: "espias_misiones",
  encargo_vence: "encargos",
  pueblo_evento_fin: "pueblo_eventos",
  servicio_vence: "servicios",
  banco_remate: "banco_remates",
};
// How many of each kind may be left waiting: what the bot itself leaves, with room. A download to try again isn't
// brought back: it was about a message from back then, and they all go through one queue, the whole bot's.
export const PENDIENTES_MAX = { escena_laburo: 150, recordatorio: 100, cerrar_mercado: 30, anular_mercado: 30, robo_auto: 20, reintento_descarga: 0 };
const maximoDe = (tipo) => PENDIENTES_MAX[tipo] ?? (PENDIENTES_QUE_EMPIEZAN.includes(tipo) ? 3 : 50);

// ---------- what a file may bring ----------

const jsonDe = (columna, tipo) => `CASE WHEN json_valid(${columna}) THEN json_type(${columna}) = '${tipo}' ELSE 0 END`;
const vacioO = (columna, condicion) => `(${columna} IS NULL OR ${columna} = '' OR ${condicion})`;
// What a sticker's file is called, or its sound's (lib/stickers-grupo.js): 64 hexadecimal digits.
const nombreDeArchivo = (columna) => `(length(${columna}) = 64 AND ${columna} NOT GLOB '*[^0-9a-f]*')`;

// What each table's rows have to meet besides being of their columns' kinds, as lib/leer-backup.js takes it (pasarTabla
// says what each part is). What's here is what, written by hand, reached past the group: a number added up over
// every group, a text read into every prompt, a value a pass over all the groups trips on, a list with no end.
export function reglasDeLectura() {
  const contado = (columna) => `${columna} BETWEEN 0 AND ${RESTAURAR.CONTADOR}`;
  const textos = Object.fromEntries(
    db
      .prepare(`SELECT name FROM pragma_table_xinfo('chats') WHERE type = 'TEXT' AND name <> 'remoteJid'`)
      .all()
      .map((c) => [c.name, RESTAURAR.TEXTO_DEL_CHAT]),
  );
  return {
    actividad_diaria: { donde: contado("mensajes") },
    actividad_horaria: { donde: contado("mensajes") },
    usos_comandos: { donde: contado("usos") },
    // .toptrivia divides one by the other, and says since what day.
    trivia_diaria: { donde: `respuestas BETWEEN 1 AND ${RESTAURAR.CONTADOR} AND aciertos BETWEEN 0 AND respuestas AND date(fecha) IS fecha` },
    // A sticker's name is what its bytes add up to (lib/stickers-grupo.js), and it's read as a file's. Its sound's, too.
    stickers_grupo: { donde: `${nombreDeArchivo("sha")} AND (sonido IS NULL OR ${nombreDeArchivo("sonido")}) AND ${contado("veces")}`, maximo: { filas: STICKERS.MAX_POR_GRUPO, por: "sacado", orden: "veces DESC, ultimo DESC" } },
    cumpleanos: { donde: `dia BETWEEN 1 AND 31 AND mes BETWEEN 1 AND 12 AND (anio IS NULL OR anio = 0 OR anio BETWEEN 1900 AND 2100)`, maximo: { filas: RESTAURAR.CUMPLES_POR_DIA, por: "dia, mes", orden: "fecha, usuario" } },
    pueblos: { donde: `prosperidad BETWEEN 0 AND 100 AND seguridad BETWEEN 0 AND 100 AND humor BETWEEN 0 AND 100 AND ${vacioO("dia", "date(dia) IS dia")}`, topes: { nombre: PUEBLO.NOMBRE_MAX } },
    banco: { donde: `tasa BETWEEN 0 AND 1000 AND tasa_anunciada BETWEEN 0 AND 1000` },
    mercados: { donde: jsonDe("opciones", "array") },
    servicios: { donde: `${vacioO("ref", jsonDe("ref", "object"))} AND ${vacioO("opciones", jsonDe("opciones", "array"))}` },
    banco_remates: { donde: vacioO("ref", jsonDe("ref", "object")) },
    memoria_grupo: { topes: { texto: MEMORIA.MAX_LARGO }, maximo: { filas: MEMORIA.MAX_POR_GRUPO, orden: "id DESC" } },
    diario_grupo: { topes: { texto: DIARIO.MAX_LINEAS * (DIARIO.MAX_LINEA + 1) } },
    alertas_compraventa: { donde: `length(palabra) >= 3 AND instr(palabra, '@') = 0`, topes: { palabra: 60 }, maximo: { filas: COMPRAVENTA.MAX_ALERTAS, por: "usuario", orden: "creada, palabra" } },
    // As .tag keeps them: what's shown goes into the lists as it is.
    tags_personas: {
      donde: `length(tag) > 0 AND length(nombre) > 0 AND nombre NOT GLOB '*[@ *~' || char(96, 9, 10, 13) || ']*'`,
      topes: { tag: TAGS.MAX_LARGO, nombre: TAGS.MAX_LARGO },
      maximo: { filas: TAGS.MAX_POR_PERSONA, por: "usuario", orden: "creado, tag" },
    },
    publicaciones: { topes: { texto: COMPRAVENTA.MAX_LARGO_TEXTO } },
    roles_grupo: {
      donde: `rol IN (${Object.keys(ROLES)
        .map((r) => `'${r}'`)
        .join(", ")})`,
    },
    // The group's one row: a value that isn't one of its column's is left out, and the rest of the row comes.
    chats: {
      porColumna: true,
      topes: { ...textos, reglas: REGLAS_DEL_GRUPO.MAX_LARGO, canalEtiqueta: 100, linksReglas: ANTILINK.MAX_GUARDADO },
      columnas: { canalVeces: `canalVeces = ${MOSTRAR_CANAL.SIEMPRE} OR canalVeces BETWEEN 1 AND ${MOSTRAR_CANAL.MAX}`, canalCada: `canalCada BETWEEN 0 AND ${MOSTRAR_CANAL.CADA_MAX}` },
    },
  };
}

// Everything the reader is told (lib/leer-backup.js), which knows nothing of the bot: the tables that are a group's,
// what each may bring, and the caps the bot's own code keeps to.
export function opcionesDeLectura() {
  const viene = (tabla) => !(tabla in QUEDAN);
  const tipos = {};
  for (const tipo of [...PENDIENTES_QUE_TERMINAN, ...PENDIENTES_QUE_EMPIEZAN, ...PENDIENTES_A_SU_HORA]) {
    tipos[tipo] = { maximo: maximoDe(tipo), conId: tipo in PENDIENTES_CON_ID, porPersona: tipo === "recordatorio" };
  }
  return {
    version: configuracion.botVersion,
    formato: BACKUP_GRUPO.FORMATO,
    maxBytes: RESTAURAR.MAX_BYTES,
    limites: { entero: RESTAURAR.ENTERO, real: RESTAURAR.REAL, texto: RESTAURAR.TEXTO, blob: RESTAURAR.BLOB },
    delGrupo: Object.fromEntries(Object.entries(DEL_GRUPO).map(([columna, tablas]) => [columna, tablas.filter(viene)])),
    // The matches a market names come along, for their keys; nothing is written from them.
    porSusFilas: Object.fromEntries(Object.entries(POR_SUS_FILAS).filter(([tabla]) => !LO_QUE_VIO_LA_IA.includes(tabla))),
    reglas: reglasDeLectura(),
    personas: { tope: MEMORIA_PERSONA.TOPE, maxDato: MEMORIA_PERSONA.MAX_DATO, maxBytes: RESTAURAR.PERSONA_BYTES, maxNombre: RESTAURAR.NOMBRE },
    pendientes: { tipos, maxTexto: RECORDATORIOS.MAX_LARGO, maxPorPersona: RECORDATORIOS.MAX_POR_PERSONA, maxBytes: RESTAURAR.PENDIENTE_BYTES },
    stickers: { maxBytes: STICKERS.MAX_BYTES, maxSonido: STICKERS.SONIDO_BYTES },
  };
}

// ---------- receiving and reading ----------

// A file's pieces, as they come down from WhatsApp, onto the disk, stopping at the biggest size read: the size the
// message says is whatever its sender wrote. Returns where it is; whoever reads it takes it away (leerAparte).
export async function guardarRecibido(piezas) {
  const carpeta = backup.carpeta();
  fs.mkdirSync(carpeta, { recursive: true });
  const archivo = path.join(carpeta, `${randomUUID()}.recibido`);
  const salida = fs.openSync(archivo, "w");
  let bytes = 0;
  try {
    for await (const pieza of piezas) {
      bytes += pieza.length;
      if (bytes > RESTAURAR.MAX_BYTES) throw new ArchivoInvalido(MOTIVOS.GRANDE);
      fs.writeSync(salida, pieza);
    }
  } catch (e) {
    fs.closeSync(salida);
    fs.rmSync(archivo, { force: true });
    throw e;
  }
  fs.closeSync(salida);
  return archivo;
}

// Reads the file at `recibido` on a thread of its own and says what came of it: { archivo, info, afuera }, where the
// database to load from is, what the file says it is, and how many rows of each table stayed out (leerBackup,
// lib/leer-backup.js). The bot goes on meanwhile: a big file takes seconds, and one made to take forever is cut off at
// `limiteMs`. The file is taken away, read or not. Rejects with ArchivoInvalido for one that isn't a group's backup.
export function leerAparte(recibido, { limiteMs = RESTAURAR.LECTURA_MS } = {}) {
  fs.mkdirSync(backup.carpeta(), { recursive: true });
  // What an earlier one left that nobody came back for.
  barrer(backup.carpeta(), _dep.ahora());
  const archivo = path.resolve(backup.carpeta(), `${randomUUID()}.db`);
  const limpiar = () => {
    for (const f of [recibido, archivo, `${archivo}.cruda`]) fs.rmSync(f, { force: true });
  };
  return new Promise((resolve, reject) => {
    let hilo = null;
    try {
      hilo = new Worker(_dep.lector, { workerData: { leerBackup: { recibido: path.resolve(recibido), archivo, opciones: opcionesDeLectura() } } });
    } catch (e) {
      limpiar();
      reject(e);
      return;
    }
    let listo = false;
    let cortado = false;
    const fallar = (e) => {
      if (listo) return;
      listo = true;
      clearTimeout(reloj);
      limpiar();
      reject(e);
    };
    // Cut off, its files go once the thread is gone (exit): it may have them open.
    const reloj = setTimeout(() => {
      cortado = true;
      hilo.terminate();
    }, limiteMs);
    hilo.once("message", (m) => {
      if (!m?.leido) return fallar(m?.invalido ? new ArchivoInvalido(m.invalido.motivo, m.invalido.detalle) : new Error(m?.error || "el lector no dijo qué pasó"));
      listo = true;
      clearTimeout(reloj);
      return resolve({ archivo, ...m.leido });
    });
    hilo.once("error", fallar);
    hilo.once("exit", (codigo) => fallar(cortado ? new ArchivoInvalido(MOTIVOS.LENTO) : new Error(`el lector terminó sin contestar (${codigo})`)));
  });
}

// ---------- what a read file brings ----------

export const esGrupo = (chat) => typeof chat === "string" && /^[\w-]{1,40}@g\.us$/.test(chat);
// Where a group's data sits in users.inGroup, for SQLite's JSON functions: a group's id has nothing a path would have
// to escape.
export const ruta = (chat) => `$."${chat}"`;

export const columnaDelGrupo = (tabla) => Object.keys(DEL_GRUPO).find((columna) => DEL_GRUPO[columna].includes(tabla)) || null;
// The tables a file's rows are loaded into, in the order they're loaded: the ones with a column for the group, then
// the ones that are a group's through those.
export const tablasDelGrupo = () => [...DEL_GRUPO.chat, ...DEL_GRUPO.remoteJid].filter((tabla) => !(tabla in QUEDAN) && tabla !== "chats");
export const tablasPorSusFilas = () => Object.keys(POR_SUS_FILAS).filter((tabla) => !DEL_BOT_POR_REFERENCIA.includes(tabla));

// What the database at `archivo` (leerAparte's) has, for telling whoever asked before anything is loaded:
// { info, personas, datos, stickers }.
export function queTrae(archivo) {
  const base = new Database(archivo, { readonly: true, fileMustExist: true });
  try {
    const contar = (tabla) => base.prepare(`SELECT COUNT(*) AS n FROM "${tabla}"`).get().n;
    const info = Object.fromEntries(
      base
        .prepare(`SELECT clave, valor FROM backup_info`)
        .all()
        .map((f) => [f.clave, f.valor]),
    );
    const datos = [...tablasDelGrupo(), ...tablasPorSusFilas(), "chats"].reduce((n, tabla) => n + contar(tabla), 0);
    // The stickers, and not their sounds, which are in the same table.
    const stickers = base.prepare(`SELECT COUNT(*) FROM backup_stickers WHERE sha IN (SELECT sha FROM stickers_grupo)`).pluck().get();
    return { info: { ...info, fecha: Number(info.fecha) }, personas: contar("users"), datos, stickers };
  } finally {
    base.close();
  }
}

// Whether the bot is halfway through something of the group's that it took up before and will finish after (a pending
// one it's running): loaded right then, the file's rows would get what's left of it.
export const enMedioDeAlgo = (chat) => Boolean(db.prepare(`SELECT 1 FROM pendientes WHERE chat = ? AND estado = 'ejecutando' LIMIT 1`).get(chat));

// ---------- what loading one is made of ----------

// What's below is shared by the two ways a file is loaded: over the group it was made of (restaurar, further down),
// and into another one (lib/restaurar-en-otro.js). All of it runs with the file's database attached (conElArchivo).

// Runs `hacer` with the database at `archivo` (leerAparte's) attached to the bot's as "lista", and hands it what the
// file says it is (backup_info, as texts). Returns what `hacer` does.
export function conElArchivo(archivo, hacer) {
  db.prepare(`ATTACH DATABASE ? AS lista`).run(archivo);
  try {
    // The ids are worked out in the file's database, which is thrown away: nothing in it waits for the disk.
    db.pragma(`lista.journal_mode = MEMORY`);
    db.pragma(`lista.synchronous = OFF`);
    const info = Object.fromEntries(
      db
        .prepare(`SELECT clave, valor FROM lista.backup_info`)
        .all()
        .map((f) => [f.clave, f.valor]),
    );
    return hacer(info);
  } finally {
    db.exec(`DETACH DATABASE lista`);
  }
}

// Whether a row of the bot's is the group's, as SQL. `alias` is how the statement names the table.
function esDelGrupo(tabla, alias) {
  const columna = columnaDelGrupo(tabla);
  if (columna) return `${alias}."${columna}" = @grupo`;
  const [suya, suTabla, suColumna] = POR_SUS_FILAS[tabla];
  return `${alias}."${suya}" IN (SELECT "${suColumna}" FROM main."${suTabla}" WHERE "${columnaDelGrupo(suTabla)}" = @grupo)`;
}

// The id a row, or what points at it, gets in the bot's database, as SQL: looked up where repartirIds wrote it.
const nuevo = (tabla, viejo) => `(SELECT nuevo FROM lista.restaurar_ids WHERE tabla = '${tabla}' AND viejo = ${viejo})`;

// A JSON column with the ids in it changed for the new ones, as SQL, and the rest as it was.
function jsonConIdsNuevos(tabla, columna) {
  let valor = `x."${columna}"`;
  for (const [suTabla, suColumna, camino, apunta, donde] of APUNTAN_EN_JSON) {
    if (suTabla !== tabla || suColumna !== columna) continue;
    const tiene = `CASE WHEN (${donde}) AND json_valid(${valor}) THEN json_type(${valor}, '${camino}') = 'integer' ELSE 0 END`;
    valor = `CASE WHEN ${tiene} THEN json_set(${valor}, '${camino}', ${nuevo(apunta, `json_extract(${valor}, '${camino}')`)}) ELSE ${valor} END`;
  }
  return valor;
}

// A pending one's data with its id changed for the new one, when it's waiting and its kind has one.
const datosConIdNuevo = () =>
  `CASE WHEN x.estado = 'pendiente' THEN CASE x.tipo ${Object.entries(PENDIENTES_CON_ID)
    .map(([tipo, tabla]) => `WHEN '${tipo}' THEN json_set(x.datos, '$.id', ${nuevo(tabla, `json_extract(x.datos, '$.id')`)})`)
    .join(" ")} ELSE x.datos END ELSE x.datos END`;

// The match a market is about, among the ones the bot follows: the one with the key the file's had.
const SU_PARTIDO = `(SELECT m.id FROM main.partidos m JOIN lista.partidos p ON p.clave = m.clave WHERE p.id = x.partido)`;

// What goes into each column of a table when the file's rows (x) are loaded, as SQL. fijas: { column: value } for the
// ones that get a set number whatever the file says.
function valoresDe(tabla, columnas, conId, fijas = {}) {
  return columnas.map((c) => {
    if (c === columnaDelGrupo(tabla)) return `@grupo`;
    if (c in fijas) return String(Number(fijas[c]));
    if (c === "id" && conId.has(tabla)) return nuevo(tabla, `x."id"`);
    const apunta = APUNTAN.find(([suTabla, suColumna]) => suTabla === tabla && suColumna === c);
    if (apunta) return `CASE WHEN x."${c}" IS NULL OR x."${c}" = 0 THEN x."${c}" ELSE ${nuevo(apunta[2], `x."${c}"`)} END`;
    if (tabla === "mercados" && c === "partido") return SU_PARTIDO;
    // A market on a match the bot doesn't have is one like any other: someone settles it by hand.
    if (tabla === "mercados" && c === "tipo") return `CASE WHEN x.partido IS NULL OR ${SU_PARTIDO} IS NOT NULL THEN x.tipo END`;
    if (tabla === "pendientes" && c === "datos") return datosConIdNuevo();
    // A stretch the group was closed for and still was when the file was made ended then, as far as the file knows:
    // left open, the group would be closed for good to .inactivos.
    if (tabla === "cierres_grupo" && c === "hasta") return `COALESCE(x.hasta, MAX(x.desde, @fecha))`;
    if (APUNTAN_EN_JSON.some(([suTabla, suColumna]) => suTabla === tabla && suColumna === c)) return jsonConIdsNuevos(tabla, c);
    return `x."${c}"`;
  });
}

// Every id the file's rows point at in `tabla`, from wherever they do, as one query, or "" when nothing points there.
function apuntadosA(tabla) {
  const partes = [];
  for (const [suTabla, columna, apunta] of APUNTAN) if (apunta === tabla) partes.push(`SELECT "${columna}" AS v FROM lista."${suTabla}" WHERE "${columna}" IS NOT NULL AND "${columna}" <> 0`);
  for (const [suTabla, columna, camino, apunta, donde] of APUNTAN_EN_JSON) {
    if (apunta === tabla) partes.push(`SELECT json_extract("${columna}", '${camino}') AS v FROM lista."${suTabla}" WHERE CASE WHEN (${donde}) AND json_valid("${columna}") THEN json_type("${columna}", '${camino}') = 'integer' ELSE 0 END`);
  }
  const tipos = Object.keys(PENDIENTES_CON_ID).filter((tipo) => PENDIENTES_CON_ID[tipo] === tabla);
  if (tipos.length) partes.push(`SELECT json_extract(datos, '$.id') AS v FROM lista.pendientes WHERE estado = 'pendiente' AND tipo IN (${tipos.map((t) => `'${t}'`).join(", ")})`);
  return partes.join(" UNION ");
}

// A table's columns as a read file has them, which is as the bot makes them.
export const columnasDe = (tabla) =>
  db
    .prepare(`SELECT name FROM pragma_table_xinfo(?, 'lista')`)
    .all(tabla)
    .map((c) => c.name);

// The ones among `tablas` whose rows have an id the bot counts.
export const lasQueCuentanIds = (tablas) =>
  new Set(
    db
      .prepare(`SELECT name FROM main.sqlite_master WHERE type = 'table' AND sql LIKE '%AUTOINCREMENT%'`)
      .all()
      .map((t) => t.name)
      .filter((t) => tablas.includes(t)),
  );

// The highest id the bot ever gave in a table, the ones whose rows are gone included.
const dados = (tabla) => db.prepare(`SELECT MAX(COALESCE((SELECT seq FROM main.sqlite_sequence WHERE name = ?), 0), COALESCE((SELECT MAX(id) FROM main."${tabla}"), 0)) AS n`).get(tabla).n;

// Says which id each of the file's rows gets in the bot's database, for the tables in conId (lista.restaurar_ids, where
// valoresDe looks them up), and returns the tables whose rows got new ones.
//   grupo: the group they're loaded into. conserva(tabla): whether a table's rows keep the ids they have when every one
//   of them is a row that group has right now.
export function repartirIds(conId, grupo, conserva) {
  db.exec(`DELETE FROM lista.restaurar_ids`);
  const numeros = [];
  for (const tabla of conId) {
    // Kept, when every one of them is a row the group has right now: nothing else can be pointing at them.
    const ajenos = conserva(tabla) ? db.prepare(`SELECT COUNT(*) AS n FROM lista."${tabla}" x WHERE NOT EXISTS (SELECT 1 FROM main."${tabla}" m WHERE m.id = x.id AND ${esDelGrupo(tabla, "m")})`).get({ grupo }).n : 1;
    if (!ajenos) {
      db.prepare(`INSERT INTO lista.restaurar_ids (tabla, viejo, nuevo) SELECT ?, id, id FROM lista."${tabla}"`).run(tabla);
      continue;
    }
    // New ones, above every one the bot gave, in the order they had: the latest is still the highest.
    const cuantas = db.prepare(`INSERT INTO lista.restaurar_ids (tabla, viejo, nuevo) SELECT ?, id, ? + ROW_NUMBER() OVER (ORDER BY id) FROM lista."${tabla}"`).run(tabla, dados(tabla)).changes;
    if (cuantas) numeros.push(tabla);
  }
  // What points at a row the file doesn't have gets an id too, one that's nobody's and stays so: left as it came, it
  // could be another group's row, or the next one the bot makes.
  for (const tabla of conId) {
    const apuntados = apuntadosA(tabla);
    if (!apuntados) continue;
    const desde = Math.max(dados(tabla), db.prepare(`SELECT COALESCE(MAX(nuevo), 0) AS n FROM lista.restaurar_ids WHERE tabla = ?`).get(tabla).n);
    db.prepare(
      `INSERT INTO lista.restaurar_ids (tabla, viejo, nuevo) SELECT ?, v, ? + ROW_NUMBER() OVER (ORDER BY v) FROM (SELECT DISTINCT v FROM (${apuntados}) WHERE typeof(v) IN ('integer', 'real') AND v NOT IN (SELECT viejo FROM lista.restaurar_ids WHERE tabla = ?))`,
    ).run(tabla, desde, tabla);
  }
  return numeros;
}

// The group's rows of a table go.
export const sacarFilas = (tabla, grupo) => db.prepare(`DELETE FROM main."${tabla}" WHERE ${esDelGrupo(tabla, `"${tabla}"`)}`).run({ grupo }).changes;

// An app of the hive's is switched on in a group out of the ones this bot's owner took in: one this bot doesn't have
// isn't there to switch on.
export const SOLO_LAS_APPS_DE_ACA = `x.app IN (SELECT app FROM main.colmena_apps)`;

// The file's rows of a table come in, under the group's id and with the ids repartirIds gave. Returns how many.
//   fecha: when the file was made. solo: a condition on the file's rows (x). fijas: as valoresDe takes them.
//   siChoca: what a row does where the group has one with its key already ("IGNORE": it stays out).
export function traerFilas(tabla, conId, { grupo, fecha }, { solo = "", fijas = {}, siChoca = "" } = {}) {
  const columnas = columnasDe(tabla);
  const valores = valoresDe(tabla, columnas, conId, fijas).join(", ");
  const traer = db.prepare(`INSERT${siChoca ? ` OR ${siChoca}` : ""} INTO main."${tabla}" (${columnas.map((c) => `"${c}"`).join(", ")}) SELECT ${valores} FROM lista."${tabla}" x${solo ? ` WHERE ${solo}` : ""}`);
  return traer.run({ ...(valores.includes("@grupo") ? { grupo } : {}), ...(valores.includes("@fecha") ? { fecha } : {}) }).changes;
}

// No id repartirIds handed out is given again, the ones nothing was written under included. A table's count is there
// by now even if it never had a row: SQLite starts it on traerFilas' INSERT, of no rows too. The INSERT here is for the
// day it doesn't.
export function subirContadores() {
  for (const { tabla, tope } of db.prepare(`SELECT tabla, MAX(nuevo) AS tope FROM lista.restaurar_ids GROUP BY tabla`).all()) {
    if (!db.prepare(`UPDATE main.sqlite_sequence SET seq = MAX(seq, ?) WHERE name = ?`).run(tope, tabla).changes) db.prepare(`INSERT INTO main.sqlite_sequence (name, seq) VALUES (?, ?)`).run(tabla, tope);
  }
}

// The people a file has something of, each with the row the bot reads for them: [{ suya, datos }], what's theirs in
// the group as text. origen: the group the file is of. participantes: the ones of the group it's loaded into, as
// WhatsApp gives them now.
// Each one's goes to the row the bot reads for them: their own by the id WhatsApp gives them; by a number (a row from
// before those ids), that of whoever has the number now, as the group lists them and, failing that, as the database
// knows them (lidDe). The numbers first: where a file has someone both ways, what's under their id is what stays.
export function genteDelArchivo(origen, participantes, client) {
  const enElGrupo = participanteDe(participantes);
  const gente = [];
  for (const p of db.prepare(`SELECT lid, json_extract(inGroup, ?) AS datos FROM lista.users ORDER BY lid LIKE '%@lid', rowid`).all(ruta(origen))) {
    if (typeof p.datos !== "string") continue;
    const suya = lidDe(p.lid, participantes);
    let datos = p.datos;
    // Silenced, the bot deletes whatever they write: nobody is by a file who couldn't be by the command (.silenciar
    // goes only from strictly above): not the bot, nor its owners, nor the group's own admins. By any id they may come
    // under: it only protects them.
    const suyo = JSON.parse(datos);
    const ids = idsDe([p.lid, suya], { conSuNumero: true });
    if (suyo.mute && (esElBot(ids, client) || esOwnerDe(ids) || enElGrupo(suya)?.admin)) datos = JSON.stringify({ ...suyo, mute: false });
    gente.push({ suya, datos });
  }
  return gente;
}

// What writes someone's data of a group (as text) on their row: (suya, datos) => nothing.
export function escritorDeGente(chat) {
  const poner = db.prepare(`UPDATE main.users SET inGroup = json_set(CASE WHEN json_valid(inGroup) THEN CASE WHEN json_type(inGroup) = 'object' THEN inGroup ELSE '{}' END ELSE '{}' END, ?, json(?)) WHERE lid = ?`);
  const crear = db.prepare(`INSERT INTO main.users (lid, jid, pushName, inGroup) VALUES (?, ?, '', json_object(?, json(?)))`);
  const tieneFila = db.prepare(`SELECT 1 FROM main.users WHERE lid = ?`).pluck();
  return (suya, datos) => {
    if (tieneFila.get(suya)) poner.run(ruta(chat), datos, suya);
    // Someone the bot has never seen gets a row as their first message would make it, without a name: the group's file
    // says what's theirs in the group, and what they're called shows in every group they're in. Nor with a number,
    // unless that's all they're known by: who has which number isn't a file's to say.
    else crear.run(suya, suya.endsWith("@lid") ? "" : suya, chat, datos);
  };
}

// The blacklist is the group's, but not for the bot to take itself out by.
export function sacarAlBotDeLaListaNegra(chat, client) {
  for (const n of db.prepare(`SELECT jid, lid FROM main.lista_negra WHERE chat = ?`).all(chat)) {
    if (esElBot([n.jid, n.lid], client)) db.prepare(`DELETE FROM main.lista_negra WHERE chat = ? AND jid = ?`).run(chat, n.jid);
  }
}

// A chats column's value as it reads: one that's empty reads as its default.
export function leido(fila, columna) {
  if (fila?.[columna] !== null && fila?.[columna] !== undefined) return fila[columna];
  const defecto = db.prepare(`SELECT dflt_value AS d FROM pragma_table_xinfo('chats') WHERE name = ?`).get(columna)?.d;
  if (defecto === null || defecto === undefined) return null;
  return /^["'].*["']$/s.test(defecto) ? defecto.slice(1, -1) : Number(defecto);
}

// The group's own row takes `columnas` from the file's (suya), and its hours, Claudia's initiative and the diary are
// set as their commands set them (COMO_SUS_COMANDOS). viva: the row as it was. Returns whether the group's hours are
// to be taken away: the file has none, and it's WhatsApp's to do (lib/importar-grupo.js, sacarHorario).
export function ponerFilaDelGrupo(chat, suya, viva, columnas, ahora) {
  db.prepare(`INSERT OR IGNORE INTO main.chats (remoteJid) VALUES (?)`).run(chat);
  db.prepare(`UPDATE main.chats SET ${columnas.map((c) => `"${c}" = @${c}`).join(", ")} WHERE remoteJid = @remoteJid`).run({ ...Object.fromEntries(columnas.map((c) => [c, suya[c]])), remoteJid: chat });
  const horario = String(leido(suya, "horarioGrupo") || "");
  // Hours the bot can't read aren't hours: the group keeps the ones it has.
  if (horario && horario !== leido(viva, "horarioGrupo")) fijarHorarioGrupo(chat, horario);
  const conIniciativa = (f) => Number(leido(f, "iniciativa")) > 0;
  if (conIniciativa(suya) && !conIniciativa(viva)) activarIniciativa(chat, ahora);
  if (!conIniciativa(suya) && conIniciativa(viva)) desactivarIniciativa(chat);
  const conDiario = (f) => Number(leido(f, "diarioDesde")) > 0;
  if (conDiario(suya) && !conDiario(viva)) prenderDiario(chat, ahora);
  if (!conDiario(suya) && conDiario(viva)) apagarDiario(chat);
  return !horario && Boolean(leido(viva, "horarioGrupo"));
}

// The stretch the file's deadlines stood still for: { desde, hasta, apagada }. From when the file was made, or from
// when the bot was switched off in its group, if it was by then; up to now, or, with the bot switched off in the group
// it's loaded into, up to when that was: .claudia on moves them the rest of the way. suya: the group's row in the
// file; viva: that of the group it's loaded into.
export function tramoSinBot(suya, viva, fecha, ahora) {
  const apagadaAlla = Number(suya?.apagadoDesde) || 0;
  const desde = apagadaAlla > 0 && apagadaAlla <= fecha ? apagadaAlla : fecha;
  const apagada = Number(viva?.apagadoDesde) > 0;
  return { desde, hasta: apagada ? Math.max(desde, Number(viva.apagadoDesde)) : ahora, apagada };
}

// What was already due when the file was made isn't moved by the stretch above, and would all come at once: these
// pending ones, in the order given, go one after the other from now.
export function espaciar(ids, ahora) {
  const correr = db.prepare(`UPDATE main.pendientes SET ejecutar_en = ? WHERE id = ?`);
  ids.forEach((id, i) => correr.run(ahora + (i + 1) * RESTAURAR.ESPACIO_MS, id));
}

// ---------- loading it over its own group ----------

// Loads the database at `archivo` (leerAparte's) over what the bot has of the group: all of it or nothing. What's at
// the top says how. Nothing is awaited: no message is handled halfway through.
//   participantes: the group's, as WhatsApp gives them now.
// Returns { quitarHorario, apagada, numeros }: whether the group's hours are to be taken away (the file has none; it's
// WhatsApp's to do, lib/importar-grupo.js sacarHorario), whether the bot is switched off in the group, and the tables
// whose rows got new ids (some are numbers people type).
export function restaurar(chat, archivo, { participantes = [], ahora = _dep.ahora(), client = conexion.client } = {}) {
  if (!esGrupo(chat)) throw new Error("se restaura un grupo");
  const deAntes = db.prepare(`SELECT sha, sonido FROM stickers_grupo WHERE chat = ? AND sacado = 0`).all(chat);
  const escritos = [];
  try {
    return conElArchivo(archivo, (info) => {
      if (info.grupo !== chat) throw new Error("el archivo es de otro grupo");
      const fecha = Math.min(Number(info.fecha) || ahora, ahora);
      // The stickers' files first, and their sounds': a row without its file is a sticker that can't be sent, and a file
      // without its row is only a file. Each one's name is what its bytes add up to (the reader checked), so one that's
      // there is the same.
      for (const { sha, webp } of db.prepare(`SELECT sha, webp FROM lista.backup_stickers`).iterate()) {
        const archivoSuyo = esWebp(webp) ? archivoDe(sha) : archivoDelSonido(sha);
        if (fs.existsSync(archivoSuyo)) continue;
        fs.mkdirSync(path.dirname(archivoSuyo), { recursive: true });
        fs.writeFileSync(archivoSuyo, webp);
        escritos.push(sha);
      }
      const hecho = db.transaction(() => cargar(chat, { fecha, ahora, participantes, client }))();
      // A file goes once no group keeps its sticker, as when one is pruned (lib/stickers-grupo.js).
      borrarSiNadieLosTiene(deAntes.flatMap((s) => [s.sha, s.sonido]));
      return hecho;
    });
  } catch (e) {
    borrarSiNadieLosTiene(escritos);
    throw e;
  }
}

// restaurar's one transaction.
function cargar(chat, { fecha, ahora, participantes, client }) {
  const tablas = [...tablasDelGrupo(), ...tablasPorSusFilas()];
  const conId = lasQueCuentanIds(tablas);
  const viva = db.prepare(`SELECT * FROM main.chats WHERE remoteJid = ?`).get(chat) || {};
  const cerrado = db.prepare(`SELECT 1 FROM main.cierres_grupo WHERE chat = ? AND hasta IS NULL`).get(chat);

  // ----- the ids -----
  // A pending one's is never kept: the pass that runs them takes them by their id, and one taken before this would
  // close the row that got its number.
  const numeros = repartirIds(conId, chat, (tabla) => tabla !== "pendientes");

  // ----- out with what there is, in with what the file has -----
  for (const tabla of [...tablas].reverse()) sacarFilas(tabla, chat);
  for (const tabla of tablas) traerFilas(tabla, conId, { grupo: chat, fecha }, tabla === "colmena_apps_grupos" ? { solo: SOLO_LAS_APPS_DE_ACA } : {});
  subirContadores();

  // ----- what was left to do -----
  // A reminder goes to who asked for it, if they're in the group, and no later than it was for: the ones whose hour
  // came while the file was put away would all go out now. And nobody ends up with more than they can have, counting
  // the ones they have in other groups.
  const sigue = estaEnGrupo(participantes);
  const suyosEnOtros = db.prepare(`SELECT COUNT(*) AS n FROM main.pendientes WHERE usuario = ? AND tipo = 'recordatorio' AND estado = 'pendiente' AND chat <> ?`);
  const borrar = db.prepare(`DELETE FROM main.pendientes WHERE id = ?`);
  const cuenta = new Map();
  for (const p of db.prepare(`SELECT id, usuario, ejecutar_en FROM main.pendientes WHERE chat = ? AND tipo = 'recordatorio' AND estado = 'pendiente' ORDER BY ejecutar_en, id`).all(chat)) {
    const lleva = cuenta.get(p.usuario) ?? suyosEnOtros.get(p.usuario, chat).n;
    if (p.ejecutar_en <= ahora || lleva >= RECORDATORIOS.MAX_POR_PERSONA || !sigue(p.usuario)) borrar.run(p.id);
    else cuenta.set(p.usuario, lleva + 1);
  }

  // ----- the people -----
  const R = ruta(chat);
  db.prepare(`UPDATE main.users SET inGroup = json_remove(inGroup, ?) WHERE CASE WHEN json_valid(inGroup) THEN json_type(inGroup, ?) END IS NOT NULL`).run(R, R);
  const escribir = escritorDeGente(chat);
  for (const p of genteDelArchivo(chat, participantes, client)) escribir(p.suya, p.datos);
  sacarAlBotDeLaListaNegra(chat, client);

  // ----- the group's own row -----
  let quitarHorario = false;
  const suya = db.prepare(`SELECT * FROM lista.chats WHERE remoteJid = ?`).get(chat);
  if (suya) {
    const columnas = columnasDe("chats").filter((c) => !(c in QUEDAN_DEL_CHAT) && !COMO_SUS_COMANDOS.includes(c));
    quitarHorario = ponerFilaDelGrupo(chat, suya, viva, columnas, ahora);
  }
  // Closed right now, it still is.
  if (cerrado) db.prepare(`INSERT INTO main.cierres_grupo (chat, desde) VALUES (?, ?)`).run(chat, ahora);

  // ----- the time since the file -----
  // Switched off, it stays off since when it was: the file's deadlines move on up to then, and .claudia on moves them
  // the rest of the way.
  const { desde, hasta, apagada } = tramoSinBot(suya, viva, fecha, ahora);
  reanudarPlazos(chat, desde, hasta);
  if (!apagada) {
    espaciar(
      db
        .prepare(`SELECT id FROM main.pendientes WHERE chat = ? AND estado = 'pendiente' AND ejecutar_en <= ? ORDER BY ejecutar_en, id`)
        .all(chat, ahora)
        .map((p) => p.id),
      ahora,
    );
  }
  return { quitarHorario, apagada, numeros };
}
