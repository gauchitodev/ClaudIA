// Reads a group's backup someone handed in (.restaurargrupo, lib/restaurar-grupo.js) and leaves a database the bot
// can load from, with only what it would have kept itself.
//
// Whoever created a group hands the file in, and nobody else has a say: so it's a file from anyone. It may come from
// another bot, from an older version, or from a text editor, and nothing in it is taken on its word:
// - It's read as a stranger's file, the way SQLite asks (sqlite.org/security.html, "Untrusted SQLite Database
//   Files"): checked whole before anything else is read from it, with nothing of its schema trusted, and refused if
//   it has anything but plain tables (a view, a trigger, a virtual table, a computed column, an index of its own).
// - Its tables are made again in a database of the bot's own from what their columns are, never from the file's own
//   text, and the rows copied over (cruda). That one is brought up to date the way the bot's database is at startup
//   (ponerAlDia), which is how a file of an older version is read.
// - From there, the rows go into a second database with the tables as the bot makes them (lista), each one only if
//   every value in it is what its column holds, within what the bot itself would have written (opciones.reglas, which
//   lib/restaurar-grupo.js puts together). What doesn't pass stays out, and is counted.
// The bot's own database is attached to none of them: it only ever sees the last one.
//
// Nothing here knows the bot: no settings, no database, no WhatsApp. Whatever it needs comes in opciones, so that it
// can run on a thread of its own (the last lines), where a file that takes too long is cut off without the bot having
// stopped for it.
import fs from "fs";
import { createHash } from "crypto";
import { isMainThread, parentPort, workerData } from "worker_threads";
import Database from "better-sqlite3";
import { ponerAlDia, tablasDeBackup, tablasRecibidas, tablaDeIds } from "../database-schema.js";

// What's wrong with a file, as whoever handed it in is told. Anything else that fails is the bot's own trouble.
export class ArchivoInvalido extends Error {
  constructor(motivo, detalle = "") {
    super(detalle ? `${motivo} (${detalle})` : motivo);
    this.motivo = motivo;
    this.detalle = detalle;
  }
}
export const MOTIVOS = {
  GRANDE: "es más grande de lo que leo",
  NO_ES: "no es un backup de un grupo hecho con .backupgrupo",
  DANADO: "está dañado",
  MAS_NUEVO: "lo hizo una versión más nueva que la mía",
  LENTO: "tardé demasiado en leerlo",
};
const invalido = (motivo, detalle) => new ArchivoInvalido(motivo, detalle);

// ---------- the file as it arrives ----------

// The first hundred bytes say what the file is (sqlite.org/fileformat.html): an SQLite database, written and read
// with a rollback journal (1 and 1 at 18 and 19: with 2, write-ahead logging, SQLite makes two more files beside it)
// and with its text in UTF-8 (1 at 56), which is how the bot's own are.
function mirarEncabezado(archivo, maxBytes) {
  if (fs.statSync(archivo).size > maxBytes) throw invalido(MOTIVOS.GRANDE);
  const cabeza = Buffer.alloc(100);
  const entrada = fs.openSync(archivo, "r");
  try {
    if (fs.readSync(entrada, cabeza, 0, 100, 0) < 100) throw invalido(MOTIVOS.NO_ES, "es más corto que un encabezado");
  } finally {
    fs.closeSync(entrada);
  }
  if (cabeza.subarray(0, 16).toString("latin1") !== "SQLite format 3\0") throw invalido(MOTIVOS.NO_ES, "no es una base SQLite");
  if (cabeza[18] !== 1 || cabeza[19] !== 1 || cabeza.readUInt32BE(56) !== 1) throw invalido(MOTIVOS.NO_ES, "no está guardado como los míos");
}

// What a table of the bot's may have: a name, columns of these types, and a default that's a number or a quoted text.
// Every one the bot has ever made fits (test/restaurar-grupo.test.mjs checks the ones it makes now). No column goes by
// one of the names SQLite gives each row's own number: the rows are read by it (recorrer).
const NOMBRE = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/;
const DE_LA_FILA = /^(?:rowid|oid|_rowid_)$/i;
const TIPOS = new Set(["TEXT", "INTEGER", "BOOLEAN", "REAL", "BLOB"]);
const DEFECTO = /^(?:-?\d{1,15}(?:\.\d{1,15})?|'[^'"\\\n]{0,60}'|"[^'"\\\n]{0,60}")$/;
const MAX_TABLAS = 400;
const MAX_COLUMNAS = 200;

// A connection for a stranger's file, as SQLite asks for one: nothing of its schema runs a function, each page is
// checked as it's read, and it isn't mapped into memory.
function desconfiar(base) {
  base.pragma(`trusted_schema = OFF`);
  base.pragma(`cell_size_check = ON`);
  base.pragma(`mmap_size = 0`);
}

// A database that's thrown away if it's left half made: nothing in it is worth waiting for the disk.
function sinEsperarAlDisco(base) {
  base.pragma(`journal_mode = MEMORY`);
  base.pragma(`synchronous = OFF`);
}

// What the file's tables are, [{ nombre, columnas, unicas, contador }] as tablasRecibidas takes them
// (database-schema.js), or why it isn't a backup. Read through SQLite's own account of each table, with every name
// handed over as a value: nothing of the file goes into a statement's text.
function estructuraDe(base) {
  const tablas = [];
  for (const o of base.prepare(`SELECT type, name, sql FROM sqlite_master`).all()) {
    // The index a table's own key makes has no statement of its own; any other one does.
    if (o.type === "index" && o.sql === null) continue;
    if (o.type !== "table" || typeof o.name !== "string") throw invalido(MOTIVOS.NO_ES, `tiene un ${o.type}`);
    // Where SQLite keeps the last id of each table that counts them: it makes its own.
    if (o.name === "sqlite_sequence") continue;
    if (!NOMBRE.test(o.name) || /^sqlite_/i.test(o.name)) throw invalido(MOTIVOS.NO_ES, "tiene una tabla con un nombre raro");
    tablas.push({ nombre: o.name, contador: /\bAUTOINCREMENT\b/i.test(String(o.sql)) });
  }
  if (!tablas.length || tablas.length > MAX_TABLAS) throw invalido(MOTIVOS.NO_ES, "no tiene las tablas de un backup");
  // Plain tables: not a view, a virtual table or one of its shadows, and with the rows where SQLite puts them.
  const comunes = new Set(
    base
      .prepare(`SELECT name FROM pragma_table_list WHERE schema = 'main' AND type = 'table' AND wr = 0 AND strict = 0`)
      .all()
      .map((t) => t.name),
  );
  const columnasDe = base.prepare(`SELECT name, type, "notnull" AS noNulo, dflt_value AS defecto, pk, hidden FROM pragma_table_xinfo(?)`);
  const indicesDe = base.prepare(`SELECT name, origin, partial FROM pragma_index_list(?)`);
  const columnasDelIndice = base.prepare(`SELECT name FROM pragma_index_info(?) ORDER BY seqno`);
  for (const t of tablas) {
    if (!comunes.has(t.nombre)) throw invalido(MOTIVOS.NO_ES, `${t.nombre} no es una tabla común`);
    t.columnas = columnasDe.all(t.nombre).map((c) => {
      const bien = c.hidden === 0 && NOMBRE.test(c.name) && !DE_LA_FILA.test(c.name) && TIPOS.has(c.type) && (c.defecto === null || DEFECTO.test(c.defecto));
      if (!bien) throw invalido(MOTIVOS.NO_ES, `${t.nombre} tiene una columna que no es de las mías`);
      return { nombre: c.name, tipo: c.type, noNulo: Boolean(c.noNulo), defecto: c.defecto, clave: c.pk };
    });
    if (!t.columnas.length || t.columnas.length > MAX_COLUMNAS) throw invalido(MOTIVOS.NO_ES, `${t.nombre} no tiene las columnas de una tabla mía`);
    const clave = t.columnas.filter((c) => c.clave);
    if (t.contador && (clave.length !== 1 || clave[0].tipo !== "INTEGER")) throw invalido(MOTIVOS.NO_ES, `${t.nombre} cuenta sus ids sin tener uno`);
    t.unicas = [];
    for (const i of indicesDe.all(t.nombre)) {
      if (i.partial || !["pk", "u"].includes(i.origin)) throw invalido(MOTIVOS.NO_ES, `${t.nombre} tiene un índice propio`);
      if (i.origin !== "u") continue;
      const suyas = columnasDelIndice.all(i.name).map((c) => c.name);
      if (!suyas.length || suyas.some((c) => !t.columnas.some((k) => k.nombre === c))) throw invalido(MOTIVOS.NO_ES, `${t.nombre} tiene una clave rara`);
      t.unicas.push(suyas);
    }
  }
  return tablas;
}

// A table's columns as SQLite tells them, for comparing two databases' tables: asked of `base` table by table.
const comoTexto = (base) => {
  const columnas = base.prepare(`SELECT name, type, "notnull", dflt_value, pk, hidden FROM pragma_table_xinfo(?) ORDER BY cid`);
  return (tabla) => JSON.stringify(columnas.all(tabla));
};

// The file's rows into a database of the bot's own at `archivo`, with the file's tables made again from `estructura`.
// The file is attached to that new database, never to the bot's, and only read.
function copiarFilas(recibido, leida, estructura, archivo) {
  const cruda = new Database(archivo);
  try {
    desconfiar(cruda);
    sinEsperarAlDisco(cruda);
    cruda.transaction(() => tablasRecibidas(cruda, estructura))();
    // Made again, each table is what it was: otherwise something of the file's got past the reading above.
    const [rehecha, recibida] = [comoTexto(cruda), comoTexto(leida)];
    for (const t of estructura) if (rehecha(t.nombre) !== recibida(t.nombre)) throw invalido(MOTIVOS.NO_ES, `${t.nombre} no se deja rehacer`);
    cruda.prepare(`ATTACH DATABASE ? AS recibido`).run(recibido);
    try {
      cruda.transaction(() => {
        for (const t of estructura) {
          const columnas = t.columnas.map((c) => `"${c.nombre}"`).join(", ");
          cruda.prepare(`INSERT INTO main."${t.nombre}" (${columnas}) SELECT ${columnas} FROM recibido."${t.nombre}"`).run();
        }
      })();
    } finally {
      cruda.exec(`DETACH DATABASE recibido`);
    }
    return cruda;
  } catch (e) {
    cruda.close();
    throw e;
  }
}

// ---------- what the file says it is ----------

// A version as its numbers, [3, 28, 4] for "3.28.4" or "v3.28.4", or null when it isn't one.
const numeros = (version) => {
  const partes = /^v?(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/.exec(String(version || "").trim());
  return partes ? partes.slice(1).map(Number) : null;
};
// Whether version `a` came out after `b`.
const esMasNueva = (a, b) => {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
};

const esGrupo = (chat) => typeof chat === "string" && /^[\w-]{1,40}@g\.us$/.test(chat);
// What the file says it is (backup_info, lib/backup-grupo.js), checked: { formato, version, grupo, nombre, fecha,
// pidio }.
function infoDe(cruda, formatoActual) {
  const dicho = new Map();
  for (const f of cruda.prepare(`SELECT clave, valor FROM backup_info`).all()) if (typeof f.clave === "string" && typeof f.valor === "string") dicho.set(f.clave, f.valor);
  const formato = Number(dicho.get("formato"));
  if (!Number.isInteger(formato) || formato < 1) throw invalido(MOTIVOS.NO_ES, "no dice qué formato tiene");
  if (formato > formatoActual) throw invalido(MOTIVOS.MAS_NUEVO);
  const version = dicho.get("version") || "";
  if (!numeros(version)) throw invalido(MOTIVOS.NO_ES, "no dice con qué versión se hizo");
  const grupo = dicho.get("grupo");
  if (!esGrupo(grupo)) throw invalido(MOTIVOS.NO_ES, "no dice de qué grupo es");
  const fecha = Number(dicho.get("fecha"));
  if (!Number.isSafeInteger(fecha) || fecha <= 0) throw invalido(MOTIVOS.NO_ES, "no dice de cuándo es");
  return { formato, version, grupo, nombre: String(dicho.get("nombre") || "").slice(0, 200), fecha, pidio: String(dicho.get("pidio") || "").slice(0, 100) };
}

// A database's tables, by name, each with its columns: Map(name → Map(column → { tipo, clave, defecto })).
function tablasDe(base) {
  const columnasDe = base.prepare(`SELECT name, type, pk, dflt_value FROM pragma_table_xinfo(?) ORDER BY cid`);
  return new Map(
    base
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`)
      .all()
      .map((t) => [t.name, new Map(columnasDe.all(t.name).map((c) => [c.name, { tipo: c.type, clave: c.pk, defecto: c.dflt_value }]))]),
  );
}
// A column's default, as the bot's own table states it, as a value in a statement: a number, or a text in single
// quotes however it's quoted there.
const porDefecto = (defecto) => (defecto === null ? "NULL" : /^".*"$/s.test(defecto) ? `'${defecto.slice(1, -1).replace(/'/g, "''")}'` : defecto);

// Whether the file, brought up to date, is something this version reads. Every table and column the bot's own has
// must be there, as it is in the bot's. One the bot doesn't know is a leftover in a file older than the bot (the bot's
// own database has those too, and nothing reads them); in a file as new as the bot, or newer, it's something a later
// version keeps, and loading the file without it would lose it.
function comprobarTablas(cruda, propias, info, versionActual) {
  const esta = numeros(versionActual);
  const suya = numeros(info.version);
  if (esta && esMasNueva(suya, esta)) throw invalido(MOTIVOS.MAS_NUEVO);
  const suyas = tablasDe(cruda);
  for (const [tabla, columnas] of propias) {
    for (const [columna, { tipo }] of columnas) if (suyas.get(tabla)?.get(columna)?.tipo !== tipo) throw invalido(MOTIVOS.NO_ES, `${tabla}.${columna} no es como la mía`);
  }
  const deMas = [...suyas].some(([tabla, columnas]) => !propias.has(tabla) || [...columnas.keys()].some((c) => !propias.get(tabla).has(c)));
  if (deMas && !(esta && esMasNueva(esta, suya))) throw invalido(MOTIVOS.MAS_NUEVO);
}

// ---------- what passes ----------

// Whether a value is one its column holds, as SQL: of the column's kind, and no bigger than anything the bot writes.
// A number where a text goes, or a text where a number goes, reaches the bot's code as something it never expects.
//   limites: { entero, real, texto, blob }, the most a number may be either way, and a text's and a file's bytes.
//   tope: for a text, the most letters the bot itself would have written in that column. Counted in bytes, four to a
//   letter at most: a text's length in letters stops at a zero byte, and what's after it would come along.
function valeComo(columna, tipo, limites, tope = null) {
  const c = `"${columna}"`;
  if (tipo === "TEXT") return `(${c} IS NULL OR (typeof(${c}) = 'text' AND octet_length(${c}) <= ${tope === null ? limites.texto : Math.min(limites.texto, tope * 4)}))`;
  if (tipo === "BLOB") return `(${c} IS NULL OR (typeof(${c}) = 'blob' AND octet_length(${c}) <= ${limites.blob}))`;
  const maximo = tipo === "REAL" ? limites.real : limites.entero;
  return `(${c} IS NULL OR (typeof(${c}) IN ('integer', 'real') AND ${c} BETWEEN -${maximo} AND ${maximo}))`;
}

// A table's rows from cruda into lista, the ones that pass. Returns how many stayed out.
//   de: { columna, grupo } for a table with a column for the group, or { columna, tabla, suColumna } for one that's a
//   group's through another table's rows (lib/backup-grupo.js): of those, the rows whose row passed.
//   regla: what lib/restaurar-grupo.js says of the table, all of it optional:
//     donde: a condition the row has to meet.
//     topes: { column: letters } for the texts with a cap of their own.
//     columnas: { column: condition } for a value with rules of its own.
//     porColumna: a value that doesn't pass is left as the column starts out, instead of the row staying out. For
//       chats, the group's one row.
//     maximo: { filas, orden, por }: no more than `filas` rows, the first by `orden`, for each value of `por` (or in
//       all, without it).
function pasarTabla(lista, tabla, columnas, de, regla, limites) {
  const nombres = [...columnas.keys()];
  const vale = (c) => {
    const { tipo, clave } = columnas.get(c);
    // The id SQLite counts by: a whole number from 1 up, or the row can't be written at all.
    const esId = tipo === "INTEGER" && clave === 1 && [...columnas.values()].filter((k) => k.clave).length === 1;
    const propia = regla.columnas?.[c] ? ` AND (${regla.columnas[c]})` : "";
    return esId ? `(typeof("${c}") = 'integer' AND "${c}" BETWEEN 1 AND ${limites.entero})` : `(${valeComo(c, tipo, limites, regla.topes?.[c] ?? null)}${propia})`;
  };
  const suya = de.tabla ? `"${de.columna}" IN (SELECT "${de.suColumna}" FROM main."${de.tabla}")` : `"${de.columna}" = @grupo`;
  const condiciones = [suya, ...(regla.donde ? [`(${regla.donde})`] : []), ...(regla.porColumna ? [] : nombres.map(vale))];
  const valores = nombres.map((c) => (regla.porColumna && c !== de.columna ? `CASE WHEN ${vale(c)} THEN "${c}" ELSE ${porDefecto(columnas.get(c).defecto)} END AS "${c}"` : `"${c}"`)).join(", ");
  const lasQuePasan = `SELECT ${valores} FROM cruda."${tabla}" WHERE ${condiciones.join(" AND ")}`;
  const entre = nombres.map((c) => `"${c}"`).join(", ");
  const m = regla.maximo;
  const elegidas = m ? `SELECT ${entre} FROM (SELECT *, ROW_NUMBER() OVER (${m.por ? `PARTITION BY ${m.por} ` : ""}ORDER BY ${m.orden}) AS _lugar FROM (${lasQuePasan})) WHERE _lugar <= ${Number(m.filas)}` : lasQuePasan;
  const pasaron = lista.prepare(`INSERT OR IGNORE INTO main."${tabla}" (${entre}) ${elegidas}`).run(de.tabla ? {} : { grupo: de.grupo }).changes;
  return lista.prepare(`SELECT COUNT(*) AS n FROM cruda."${tabla}"`).get().n - pasaron;
}

const esObjeto = (x) => Boolean(x) && typeof x === "object" && !Array.isArray(x);
const leerJson = (texto) => {
  try {
    return JSON.parse(texto);
  } catch {
    return undefined;
  }
};
const unRenglon = (texto, largo) => String(texto).replace(/\s+/g, " ").trim().slice(0, largo);

// Whether what was read from JSON has lists or objects more than `niveles` deep. What the bot writes goes three deep;
// one that goes thousands can be read and not written again (JSON.stringify gives up), and sooner on the bot's own
// thread than on this one: whoever it's of would break the bot every time it wrote their row, in every group.
const NIVELES = 6;
function esHondo(valor, niveles = NIVELES) {
  let nivel = valor && typeof valor === "object" ? [valor] : [];
  for (let n = 1; nivel.length; n++) {
    if (n > niveles) return true;
    nivel = nivel.flatMap((x) => (Array.isArray(x) ? x : Object.values(x)).filter((y) => y && typeof y === "object"));
  }
  return false;
}

// A table's rows that meet `donde`, one at a time and in the order they were written, read a few at once: a connection
// that's going over a query can't write until it's done with it. Where it's at goes back and forth as text: a row's
// number may be one a JavaScript number can't hold, and the same rows would come again without end.
function recorrer(base, tabla, columnas, donde, cada, { parametros = [], tanda = 500 } = {}) {
  const leer = base.prepare(`SELECT CAST(rowid AS TEXT) AS _fila, ${columnas} FROM ${tabla} WHERE rowid > CAST(? AS INTEGER) AND (${donde}) ORDER BY rowid LIMIT ${tanda}`);
  let ultima = "-9223372036854775808";
  for (;;) {
    const filas = leer.all(ultima, ...parametros);
    if (!filas.length) return;
    for (const { _fila, ...fila } of filas) cada(fila);
    ultima = filas[filas.length - 1]._fila;
  }
}

// What someone has in the group (users.inGroup, under the group's id), as the bot would have left it, or null when it
// isn't something the bot wrote. What Claudia knows of them (lib/memoria-persona.js) goes with no more notes than she
// keeps, each no longer than she writes them: she reads them all on every message she answers.
//   de: { tope, maxDato, maxBytes }.
function datosDePersona(texto, grupo, de, limites) {
  const todo = typeof texto === "string" ? leerJson(texto) : undefined;
  const suyo = esObjeto(todo) ? todo[grupo] : undefined;
  if (!esObjeto(suyo) || esHondo(suyo)) return null;
  const esNumero = (x) => typeof x === "number" && Math.abs(x) <= limites.entero;
  const datos = { ...suyo };
  for (const numero of ["messageCount", "warn", "desde", "afk"]) if (numero in datos && !esNumero(datos[numero])) delete datos[numero];
  if ("mute" in datos) datos.mute = datos.mute === true;
  if (Array.isArray(datos.memoria)) {
    datos.memoria = datos.memoria
      .filter((r) => esObjeto(r) && typeof r.dato === "string" && r.dato.trim())
      .slice(-de.tope)
      .map((r) => ({
        dato: unRenglon(r.dato, de.maxDato),
        fecha: esNumero(r.fecha) ? r.fecha : 0,
        ...(typeof r.cuando === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.cuando) ? { cuando: r.cuando, ...(r.preguntado === true ? { preguntado: true } : {}) } : {}),
      }));
  } else if (typeof datos.memoria === "string") datos.memoria = datos.memoria.slice(0, de.tope * (de.maxDato + 3));
  else delete datos.memoria;
  // Written again from what was read: a number JSON can't hold (1e999) is gone by now.
  const limpio = JSON.stringify(datos);
  return Buffer.byteLength(limpio) <= de.maxBytes ? limpio : null;
}

// The people with something in the group: their id, their name and what's theirs there. Only the ids WhatsApp gives a
// person, or a number: a row under anything else (a device's id, "…:12@lid") is one the bot takes for someone else's
// at startup (juntarFilasDeDispositivo, database-functions.js). Returns how many stayed out.
function pasarPersonas(lista, grupo, de, limites) {
  const guardar = lista.prepare(`INSERT OR IGNORE INTO main.users (lid, jid, pushName, inGroup) VALUES (?, '', ?, json_object(?, json(?)))`);
  let pasaron = 0;
  recorrer(lista, "cruda.users", "lid, pushName, inGroup", `typeof(lid) = 'text' AND typeof(inGroup) = 'text' AND octet_length(inGroup) <= ${limites.texto}`, (f) => {
    if (!/^\d{5,25}@(?:lid|s\.whatsapp\.net)$/.test(f.lid)) return;
    const datos = datosDePersona(f.inGroup, grupo, de, limites);
    if (datos !== null) pasaron += guardar.run(f.lid, typeof f.pushName === "string" ? unRenglon(f.pushName, de.maxNombre) : "", grupo, datos).changes;
  });
  return lista.prepare(`SELECT COUNT(*) AS n FROM cruda.users`).get().n - pasaron;
}

// What's left to do in the group (pendientes): each row's data is read by the pass that runs them, for every group at
// once, and one it couldn't read stopped them all. So: data that reads, of a kind the bot knows, with the id it's
// about when its kind has one. One caught halfway (ejecutando) goes back to waiting, as at startup. Of the ones
// waiting, no more than the bot would have left, the first ones made: `maximo` of each kind, and of a kind that's
// each person's (porPersona), `maxPorPersona` each. Returns how many stayed out.
//   de: { tipos: { kind: { maximo, conId, porPersona } }, maxTexto, maxPorPersona, maxBytes }.
function pasarPendientes(lista, grupo, columnas, de, limites) {
  const nombres = [...columnas.keys()];
  const validas = nombres.map((c) => (c === "id" ? `(typeof(id) = 'integer' AND id BETWEEN 1 AND ${limites.entero})` : valeComo(c, columnas.get(c).tipo, limites))).join(" AND ");
  const guardar = lista.prepare(`INSERT OR IGNORE INTO main.pendientes (${nombres.map((c) => `"${c}"`).join(", ")}) VALUES (${nombres.map((c) => `@${c}`).join(", ")})`);
  const enEspera = new Map();
  let pasaron = 0;
  const lleva = (clave) => enEspera.get(clave) || 0;
  const pasa = (f) => {
    const tipo = de.tipos[f.tipo];
    const datos = leerJson(f.datos);
    if (!tipo || !esObjeto(datos) || esHondo(datos)) return;
    const persona = `${f.tipo} ${f.usuario}`;
    if (f.estado === "pendiente" || f.estado === "ejecutando") {
      if (lleva(f.tipo) >= tipo.maximo || (tipo.porPersona && lleva(persona) >= de.maxPorPersona)) return;
      if (tipo.conId && !(Number.isSafeInteger(datos.id) && datos.id > 0)) return;
      if ("texto" in datos) {
        if (typeof datos.texto !== "string" || !datos.texto.trim()) return;
        datos.texto = unRenglon(datos.texto, de.maxTexto);
      }
      if ("corridas" in datos && !(Number.isSafeInteger(datos.corridas) && datos.corridas >= 0)) datos.corridas = 0;
    }
    const limpio = JSON.stringify(datos);
    if (Buffer.byteLength(limpio) > de.maxBytes) return;
    if (!guardar.run({ ...Object.fromEntries(nombres.map((c) => [c, f[c]])), datos: limpio, estado: f.estado === "ejecutando" ? "pendiente" : f.estado }).changes) return;
    pasaron++;
    if (f.estado === "pendiente" || f.estado === "ejecutando") for (const clave of [f.tipo, persona]) enEspera.set(clave, lleva(clave) + 1);
  };
  recorrer(lista, "cruda.pendientes", nombres.map((c) => `"${c}"`).join(", "), `chat = ? AND ${validas}`, pasa, { parametros: [grupo] });
  return lista.prepare(`SELECT COUNT(*) AS n FROM cruda.pendientes`).get().n - pasaron;
}

// The files of the group's stickers (backup_stickers), and of their sounds: of the ones the group keeps, each one only
// if it's a sticker, or a sticker's sound (lib/stickers-grupo.js), and its name is what its bytes add up to, which is
// how the bot names them. A name the file chose would be written over another group's sticker, or anywhere on the disk.
// Returns how many stayed out.
//   de: { maxBytes, maxSonido }.
function pasarStickers(lista, de) {
  const guardar = lista.prepare(`INSERT OR IGNORE INTO main.backup_stickers (sha, webp) VALUES (?, ?)`);
  const nombraUno = (columna) => `sha IN (SELECT ${columna} FROM main.stickers_grupo WHERE sacado = 0)`;
  const suyos = `typeof(sha) = 'text' AND typeof(webp) = 'blob' AND octet_length(webp) BETWEEN 13 AND ${Number(de.maxBytes)} AND (${nombraUno("sha")} OR ${nombraUno("sonido")})`;
  let pasaron = 0;
  const pasa = ({ sha, webp: bytes, esSticker }) => {
    const dice = (desde, hasta) => bytes.toString("latin1", desde, hasta);
    const esWebp = dice(0, 4) === "RIFF" && dice(8, 12) === "WEBP";
    const esSonido = bytes.length <= de.maxSonido && ((dice(0, 4) === "OggS" && bytes.subarray(0, 512).includes("OpusHead")) || dice(4, 8) === "ftyp");
    if ((esSticker ? esWebp : esSonido) && createHash("sha256").update(bytes).digest("hex") === sha) pasaron += guardar.run(sha, bytes).changes;
  };
  // A few at a time: each is up to a megabyte.
  recorrer(lista, "cruda.backup_stickers", `sha, webp, ${nombraUno("sha")} AS esSticker`, suyos, pasa, { tanda: 8 });
  return lista.prepare(`SELECT COUNT(*) AS n FROM cruda.backup_stickers`).get().n - pasaron;
}

// The database a read file ends up in, as it starts: every table the bot has, empty, the file's own two
// (tablasDeBackup, database-schema.js) and the one the ids are worked out in when it's loaded (tablaDeIds). Made once:
// it's the same every time.
const DE_LOS_IDS = "restaurar_ids";
let vacia = null;
function baseVacia() {
  if (vacia) return vacia;
  const nueva = new Database(":memory:");
  try {
    tablasDeBackup(nueva);
    tablaDeIds(nueva);
    nueva.exec(`VACUUM`);
    vacia = { bytes: nueva.serialize(), tablas: tablasDe(nueva) };
    vacia.tablas.delete(DE_LOS_IDS);
  } finally {
    nueva.close();
  }
  return vacia;
}

// What passes of cruda, into a new database at `archivo` with the tables as the bot makes them. Returns
// { tabla: how many of its rows stayed out }, for the tables that had some.
function pasar(crudaEn, archivo, info, opciones) {
  fs.writeFileSync(archivo, baseVacia().bytes);
  const lista = new Database(archivo);
  try {
    sinEsperarAlDisco(lista);
    const propias = baseVacia().tablas;
    lista.prepare(`ATTACH DATABASE ? AS cruda`).run(crudaEn);
    const afuera = {};
    try {
      lista.transaction(() => {
        const anotar = (tabla, cuantas) => {
          if (cuantas > 0) afuera[tabla] = cuantas;
        };
        const { delGrupo, porSusFilas, limites, reglas } = opciones;
        for (const [columna, tablas] of Object.entries(delGrupo)) {
          for (const tabla of tablas) {
            if (tabla === "pendientes") anotar(tabla, pasarPendientes(lista, info.grupo, propias.get(tabla), opciones.pendientes, limites));
            else anotar(tabla, pasarTabla(lista, tabla, propias.get(tabla), { columna, grupo: info.grupo }, reglas[tabla] || {}, limites));
          }
        }
        // After the tables they hang from: a row whose own row stayed out stays out with it.
        for (const [tabla, [columna, suTabla, suColumna]] of Object.entries(porSusFilas)) anotar(tabla, pasarTabla(lista, tabla, propias.get(tabla), { columna, tabla: suTabla, suColumna }, reglas[tabla] || {}, limites));
        anotar("users", pasarPersonas(lista, info.grupo, opciones.personas, limites));
        anotar("backup_stickers", pasarStickers(lista, opciones.stickers));
        const anotarInfo = lista.prepare(`INSERT INTO main.backup_info (clave, valor) VALUES (?, ?)`);
        for (const [clave, valor] of Object.entries(info)) anotarInfo.run(clave, String(valor));
      })();
    } finally {
      lista.exec(`DETACH DATABASE cruda`);
    }
    return afuera;
  } finally {
    lista.close();
  }
}

// ---------- reading one ----------

// Reads the file at `recibido` and leaves at `archivo` the database the bot loads from. Returns { info, afuera }: what
// the file says it is ({ formato, version, grupo, nombre, fecha, pidio }) and how many rows of each table stayed out.
// The file itself is taken away, read or not, and so is whatever was half made. Throws ArchivoInvalido, with why, for
// a file that isn't a group's backup.
//   opciones: { version, formato, maxBytes, limites, delGrupo, porSusFilas, reglas, personas, pendientes, stickers },
//   as lib/restaurar-grupo.js puts them together (opcionesDeLectura).
export function leerBackup(recibido, archivo, opciones) {
  const crudaEn = `${archivo}.cruda`;
  let leida = null;
  let cruda = null;
  try {
    mirarEncabezado(recibido, opciones.maxBytes);
    try {
      leida = new Database(recibido, { readonly: true, fileMustExist: true });
      desconfiar(leida);
      // The first thing asked of it, as SQLite's own advice goes: every page, every key, every index against its table.
      const dano = leida.pragma(`integrity_check`).map((f) => Object.values(f)[0]);
      if (dano.length !== 1 || dano[0] !== "ok") throw invalido(MOTIVOS.DANADO);
      cruda = copiarFilas(recibido, leida, estructuraDe(leida), crudaEn);
    } catch (e) {
      // What SQLite itself refuses: not a database, a damaged one, a schema it can't read.
      if (e instanceof ArchivoInvalido) throw e;
      if (String(e?.code || "").startsWith("SQLITE_")) throw invalido(String(e.code).startsWith("SQLITE_CORRUPT") ? MOTIVOS.DANADO : MOTIVOS.NO_ES, e.code);
      throw e;
    } finally {
      leida?.close();
    }
    const callado = console.log;
    try {
      // What each migration says is for the bot's own database, at startup.
      console.log = () => {};
      ponerAlDia(cruda);
    } catch (e) {
      throw invalido(MOTIVOS.NO_ES, `no se deja poner al día: ${e.message}`);
    } finally {
      console.log = callado;
    }
    let info = null;
    try {
      info = infoDe(cruda, opciones.formato);
      comprobarTablas(cruda, baseVacia().tablas, info, opciones.version);
    } catch (e) {
      if (e instanceof ArchivoInvalido) throw e;
      if (String(e?.code || "").startsWith("SQLITE_")) throw invalido(MOTIVOS.NO_ES, e.message);
      throw e;
    }
    cruda.close();
    cruda = null;
    return { info, afuera: pasar(crudaEn, archivo, info, opciones) };
  } catch (e) {
    fs.rmSync(archivo, { force: true });
    throw e;
  } finally {
    cruda?.close();
    fs.rmSync(crudaEn, { force: true });
    fs.rmSync(recibido, { force: true });
  }
}

// On a thread of its own (leerAparte, lib/restaurar-grupo.js): reads the one file it was started for and says what
// came of it.
if (!isMainThread && workerData?.leerBackup) {
  const { recibido, archivo, opciones } = workerData.leerBackup;
  try {
    parentPort.postMessage({ leido: leerBackup(recibido, archivo, opciones) });
  } catch (e) {
    parentPort.postMessage(e instanceof ArchivoInvalido ? { invalido: { motivo: e.motivo, detalle: e.detalle } } : { error: String(e?.stack || e) });
  }
}
