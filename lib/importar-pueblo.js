// .importstatspueblo (plugins/owner-importstats.js): one group's town copied into another, over the one it had. What
// goes is the town itself (lib/pueblo.js: its name, places and people, its numbers, its intendente, what happened
// there and what its people remember, the hurt, the events running, El Eco's numbers, the statue and the notices for
// the next one), its elections (lib/elecciones.js: the one running too, with its candidates, votes and bribes, and the
// juicios), its bank (lib/banco.js: the rate and its history, each one's standing, the deposits, the loans and the
// auctions with their bids), the services between neighbours (lib/servicios.js) and the companies (lib/empresas.js,
// with their goods, deposits, employees and offers, and who's available for a job, lib/bolsa.js): the bank lends to
// them and auctions their goods, the services fix those, and what they bill moves the town. It's a copy: the group it
// comes from keeps its own. People's stats (their coins, trades and inventory) go apart, with .importstats
// (lib/importar-stats.js).
//
// What's tied by ids gets new ones, and what points at them is pointed again: an election's candidates, votes and
// bribes, a juicio's signatures, an auction's loan and bids, a company's goods, deposits, employees and offers, a
// service's company and good, and its reviews. What waits for its moment (an auction's closing, an event's end, a
// service's deadline, lib/pendientes.js) is scheduled again for the copy. The town's news already told (lib/novedades.js)
// count as told here too, so that the copy doesn't hear them all again.
//
// Left out, on purpose, what's in play outside the town, with switches of its own and on messages of the old group: the
// betting markets (a championship comes without its market: its bets are settled there), the lottery, the changas, the
// errands, the spies and the payday scenes. Those end where they started.
//
// The town that was here is replaced. First what was running in it ends, as when it falls asleep (dormirPueblo,
// lib/pueblo.js): the election running is void and its bribes go back, and so do a championship's bets. Then it's
// gone, and the copy's rows get ids above every one their table had, the ones that went included: SQLite would give a
// gone row's id again, and whatever still points at one of those (a one-day changa of a company that's gone,
// lib/bolsa.js) has to find nothing instead of a stranger.
import { db, crearPendiente } from "../database-functions.js";
import { anularElecciones, eleccionEnCurso } from "./elecciones.js";
import { anularPorPartido } from "./mercados.js";

// The town's tables, in the order they're copied: a row's parents before it. A table's rows in a group are found by
// the group (chat), or by the rows they hang from (padre: [column, table]). id: rows with an id of their own, which a
// copy gets anew; apunta: columns with the id of a row of another of these tables (a row whose one isn't copied isn't
// either); json: ids inside a JSON column (one whose row isn't copied is left out: null); fijas: columns the copy gets
// with a set value.
export const TABLAS_PUEBLO = [
  // the town
  { tabla: "pueblos" },
  { tabla: "pueblo_diarios", id: true },
  // A championship's market (lib/mercados.js) stays in the old group, with its bets: the copy is decided without one.
  { tabla: "pueblo_eventos", id: true, fijas: { mercado: 0 } },
  { tabla: "pueblo_hechos", id: true },
  { tabla: "pueblo_heridos" },
  { tabla: "pueblo_memoria" },
  { tabla: "tienda_estatuas", id: true },
  { tabla: "tienda_avisos", id: true },
  // the elections
  { tabla: "elecciones", id: true },
  { tabla: "elecciones_candidatos", padre: ["eleccion", "elecciones"] },
  { tabla: "elecciones_votos", padre: ["eleccion", "elecciones"] },
  { tabla: "elecciones_promesas", id: true, apunta: { eleccion: "elecciones" } },
  { tabla: "elecciones_juicios", id: true },
  { tabla: "elecciones_firmas", padre: ["juicio", "elecciones_juicios"] },
  // the bank
  { tabla: "banco" },
  { tabla: "banco_historia" },
  { tabla: "banco_clientes" },
  { tabla: "banco_depositos", id: true },
  { tabla: "banco_prestamos", id: true },
  { tabla: "banco_remates", id: true, apunta: { prestamo: "banco_prestamos" } },
  { tabla: "banco_pujas", padre: ["remate", "banco_remates"] },
  // the companies, and who's available for a job
  { tabla: "empresas", id: true },
  { tabla: "empresas_bienes", id: true, padre: ["empresa", "empresas"] },
  { tabla: "empresas_depositos", id: true, padre: ["empresa", "empresas"] },
  { tabla: "empresas_empleados", id: true, padre: ["empresa", "empresas"] },
  { tabla: "empresas_ofertas", padre: ["empresa", "empresas"] },
  { tabla: "bolsa_disponibles" },
  // the services between neighbours: a company's good to fix is in its ref
  { tabla: "servicios", id: true, json: { ref: { empresa: "empresas", bien: "empresas_bienes" } } },
  { tabla: "servicios_resenas", padre: ["servicio", "servicios"] },
];

// The pending work (lib/pendientes.js) of what waits for its moment, by its kind: the table its id is of.
export const ESPERAN = { banco_remate: "banco_remates", pueblo_evento_fin: "pueblo_eventos", servicio_vence: "servicios" };

const esGrupo = (chat) => typeof chat === "string" && chat.endsWith("@g.us");
// A list of ids for SQLite (… IN (SELECT value FROM json_each(?))): no limit on how many.
const lista = (ids) => JSON.stringify([...ids]);
const leer = (texto) => {
  try {
    return JSON.parse(texto);
  } catch {
    return null;
  }
};
const columnasDe = (tabla) =>
  db
    .prepare(`PRAGMA table_info(${tabla})`)
    .all()
    .map((c) => c.name);

// A table's rows in a group: by the group, or by the ids of the rows they hang from there (ids: table → ids). In the
// order they were written, which the copy keeps: "the last election", "the last one closed" go by the id.
function filasDe(def, chat, ids) {
  if (!def.padre) return db.prepare(`SELECT * FROM ${def.tabla} WHERE chat = ? ORDER BY rowid`).all(chat);
  const [columna, de] = def.padre;
  return db.prepare(`SELECT * FROM ${def.tabla} WHERE ${columna} IN (SELECT value FROM json_each(?)) ORDER BY rowid`).all(lista(ids.get(de) || []));
}

// The groups with a town, but `excepto`: [{ chat, pueblo, empresas, ultimo }], ultimo being the last day anyone talked
// there ("YYYY-MM-DD", or null), the latest first. The ones the bot left too: their town is still here.
export function gruposConPueblo(excepto = null) {
  const empresas = db.prepare(`SELECT COUNT(*) AS n FROM empresas WHERE chat = ?`);
  const ultimo = db.prepare(`SELECT MAX(fecha) AS fecha FROM actividad_diaria WHERE chat = ?`);
  return db
    .prepare(`SELECT chat, nombre FROM pueblos`)
    .all()
    .filter((p) => esGrupo(p.chat) && p.chat !== excepto)
    .map((p) => ({ chat: p.chat, pueblo: p.nombre, empresas: empresas.get(p.chat).n, ultimo: ultimo.get(p.chat)?.fecha || null }))
    .sort((a, b) => (b.ultimo || "").localeCompare(a.ultimo || "") || a.chat.localeCompare(b.chat));
}

// What a group has of what this copies, for saying what it would do: { pueblo: { nombre, anio } or null, empresas,
// plazos, prestamos, diarios }, the deposits and loans being the ones still running. de: the database its rows are in,
// the bot's own unless the group comes in a file (lib/restaurar-en-otro.js).
export function resumenPueblo(chat, de = "main") {
  const contar = (sql) => db.prepare(sql).get(chat).n;
  return {
    pueblo: db.prepare(`SELECT nombre, anio FROM ${de}.pueblos WHERE chat = ?`).get(chat) || null,
    empresas: contar(`SELECT COUNT(*) AS n FROM ${de}.empresas WHERE chat = ?`),
    plazos: contar(`SELECT COUNT(*) AS n FROM ${de}.banco_depositos WHERE chat = ? AND estado = 'abierto'`),
    prestamos: contar(`SELECT COUNT(*) AS n FROM ${de}.banco_prestamos WHERE chat = ? AND estado = 'activo'`),
    diarios: contar(`SELECT COUNT(*) AS n FROM ${de}.pueblo_diarios WHERE chat = ?`),
  };
}

// What was running in the town here ends, as when it falls asleep: the election running is void, its bribes back to
// whoever promised them, and a championship's bets go back. Returns what to tell the group about those bets.
export function terminarLoDeAca(chat) {
  anularElecciones(chat);
  const avisos = [];
  for (const { mercado } of db.prepare(`SELECT mercado FROM pueblo_eventos WHERE chat = ? AND estado = 'activo' AND mercado > 0`).all(chat)) {
    const r = anularPorPartido(mercado, "Llegó el pueblo de otro grupo, y el campeonato de acá quedó sin resultado.");
    if (r?.mentions?.length) avisos.push(r);
  }
  return avisos;
}

// The town that was in a group goes, all of it: what hangs from its rows too.
function borrarPueblo(chat) {
  const ids = new Map();
  for (const def of TABLAS_PUEBLO) if (def.id) ids.set(def.tabla, filasDe(def, chat, ids).map((f) => f.id));
  for (const def of TABLAS_PUEBLO) {
    if (!def.padre) db.prepare(`DELETE FROM ${def.tabla} WHERE chat = ?`).run(chat);
    else db.prepare(`DELETE FROM ${def.tabla} WHERE ${def.padre[0]} IN (SELECT value FROM json_each(?))`).run(lista(ids.get(def.padre[1])));
  }
}

// Copies a table's rows from origen to destino, with the ids the copied rows got so far (nuevos: table → Map of old id
// to new), and adds its own to them. siguiente: table → the id its next copied row gets.
function copiarTabla(def, origen, destino, nuevos, siguiente) {
  const columnas = columnasDe(def.tabla);
  const insertar = db.prepare(`INSERT INTO ${def.tabla} (${columnas.join(", ")}) VALUES (${columnas.map(() => "?").join(", ")})`);
  const padres = new Map([...nuevos].map(([tabla, ids]) => [tabla, [...ids.keys()]]));
  const propios = new Map();
  for (const fila of filasDe(def, origen, padres)) {
    const copia = { ...fila, ...def.fijas };
    if ("chat" in copia) copia.chat = destino;
    if (def.padre) copia[def.padre[0]] = nuevos.get(def.padre[1]).get(fila[def.padre[0]]);
    const apuntadas = Object.entries(def.apunta || {}).filter(([columna]) => fila[columna] !== null);
    if (apuntadas.some(([columna, de]) => !nuevos.get(de).has(fila[columna]))) continue;
    for (const [columna, de] of apuntadas) copia[columna] = nuevos.get(de).get(fila[columna]);
    for (const [columna, claves] of Object.entries(def.json || {})) {
      const datos = leer(fila[columna]);
      if (!datos || typeof datos !== "object") continue;
      for (const [clave, de] of Object.entries(claves)) if (datos[clave] != null) datos[clave] = nuevos.get(de).get(datos[clave]) ?? null;
      copia[columna] = JSON.stringify(datos);
    }
    if (def.id) {
      copia.id = siguiente.get(def.tabla);
      siguiente.set(def.tabla, copia.id + 1);
      propios.set(fila.id, copia.id);
    }
    insertar.run(...columnas.map((c) => copia[c]));
  }
  if (def.id) nuevos.set(def.tabla, propios);
}

// What was waiting for its moment in origen waits in destino too, for the copy; what waited here for the rows that go
// doesn't any more.
function reprogramar(origen, destino, nuevos) {
  const tipos = lista(Object.keys(ESPERAN));
  db.prepare(`UPDATE pendientes SET estado = 'cancelado' WHERE chat = ? AND estado = 'pendiente' AND tipo IN (SELECT value FROM json_each(?))`).run(destino, tipos);
  for (const p of db.prepare(`SELECT * FROM pendientes WHERE chat = ? AND estado = 'pendiente' AND tipo IN (SELECT value FROM json_each(?)) ORDER BY id`).all(origen, tipos)) {
    const datos = leer(p.datos) || {};
    const id = nuevos.get(ESPERAN[p.tipo])?.get(datos.id);
    if (id !== undefined) crearPendiente(destino, p.usuario, p.tipo, { ...datos, id }, p.ejecutar_en);
  }
}

// Copies origen's town into destino, over the one destino had, all or nothing. Returns { pueblo, anulada, avisos }:
// the town's name, whether an election running here was voided, and what to tell the group about the bets that went
// back ([{ texto, mentions }]).
export function copiarPueblo(origen, destino) {
  if (!esGrupo(origen) || !esGrupo(destino) || origen === destino) throw new Error("hacen falta dos grupos distintos");
  return db.transaction(() => {
    const fila = db.prepare(`SELECT nombre FROM pueblos WHERE chat = ?`).get(origen);
    if (!fila) throw new Error("allá no hay pueblo");
    const anulada = Boolean(eleccionEnCurso(destino));
    const avisos = terminarLoDeAca(destino);
    // Each table's highest id is taken before the town here goes: the copy's ids start above it.
    const siguiente = new Map(TABLAS_PUEBLO.filter((def) => def.id).map((def) => [def.tabla, (db.prepare(`SELECT MAX(id) AS id FROM ${def.tabla}`).get().id || 0) + 1]));
    borrarPueblo(destino);
    const nuevos = new Map();
    for (const def of TABLAS_PUEBLO) copiarTabla(def, origen, destino, nuevos, siguiente);
    reprogramar(origen, destino, nuevos);
    db.prepare(`INSERT OR IGNORE INTO novedades_vistas (chat, clave, fecha) SELECT ?, clave, fecha FROM novedades_vistas WHERE chat = ?`).run(destino, origen);
    return { pueblo: fila.nombre, anulada, avisos };
  })();
}
