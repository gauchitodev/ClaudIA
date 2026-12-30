// .importstats (plugins/owner-importstats.js): one group's people's stats copied into another, over the ones it had.
// What goes is what .perfil, the ranks and the rankings show of each person: the messages counted, since when they're
// in the group and their rank (announced and paid there already: copied, it isn't paid again), UruCoins and their
// history, aura, the month's ranking, streaks, their answers to the trivia, trades with their level, experience and
// fame, the inventory (the house, the car, the pet and the shop's things) and birthdays. It's a copy: the group they
// come from keeps its own.
//
// Left out, on purpose:
// - the group's world (town, bank, companies, elections, markets…): tied together by ids, with things still open in it
//   (loans, bets, ballots) and messages of the old group it points at;
// - its moderation and settings, and Claudia's memory of each one, which is kept per group so that what's said in one
//   doesn't reach another;
// - the daily activity (actividad_diaria): it's each person's, but the group's events start by how much it talked the
//   day before, and .inactivos (which .k inactivos goes by) tells who stopped writing by it: the new group would
//   inherit the old one's.
import { db } from "../database-functions.js";
import { desdePorActividad } from "./rangos.js";

// The tables with each person's rows in a group (chat, usuario…): copied whole.
export const TABLAS_STATS = ["urucoins", "urucoins_log", "aura_mensual", "interacciones_mensuales", "rachas", "trivia_diaria", "laburos", "laburos_experiencia", "laburos_fama", "inventario", "cumpleanos"];
// The stats in each one's data of a group (users.inGroup[chat]): the rest there (warnings, silence, afk, Claudia's
// memory of them, their networks…) stays as it was in each group.
export const CAMPOS_EN_GRUPO = ["messageCount", "desde", "rango"];

const esGrupo = (chat) => typeof chat === "string" && chat.endsWith("@g.us");
// Where a group's data sits in users.inGroup, for SQLite's JSON functions. A group's id has nothing to escape.
const ruta = (chat) => `$."${chat}"`;
// Whether someone's data of a group holds a stat: a count of 0 is none, but the day they came is one.
export const tieneStats = (datos) => CAMPOS_EN_GRUPO.some((k) => datos?.[k] !== undefined && datos[k] !== null && datos[k] !== 0 && datos[k] !== "");

// Someone's data of a group (aca, or nothing) with the stats they have in another (alla, or nothing) in place of its
// own: the rest of it stays as it was. desdeDe() says since when they've been in that other one, for a row from before
// the ranks, which has no day: the one the old group would have worked out, not today's. lib/restaurar-en-otro.js
// goes by it too, for a group that comes in a file.
export function conStats(aca, alla, desdeDe) {
  const suyo = { ...(aca || {}) };
  for (const k of CAMPOS_EN_GRUPO) delete suyo[k];
  if (tieneStats(alla)) {
    if (typeof alla.messageCount === "number") suyo.messageCount = alla.messageCount;
    const desde = alla.desde > 0 ? alla.desde : desdeDe();
    if (desde) suyo.desde = desde;
    if (alla.rango) suyo.rango = alla.rango;
  }
  return suyo;
}

// A table's columns but the group's and the row's own id, which a copied row gets anew.
const columnasDe = (tabla) =>
  db
    .prepare(`PRAGMA table_info(${tabla})`)
    .all()
    .filter((c) => c.name !== "chat" && !(c.pk && c.name === "id"))
    .map((c) => c.name);

// Who has stats in a group: anyone with a row of theirs in those tables, or a stat in their data of the group.
export function personasDe(chat) {
  const personas = new Set();
  for (const tabla of TABLAS_STATS) for (const { usuario } of db.prepare(`SELECT DISTINCT usuario FROM ${tabla} WHERE chat = ?`).all(chat)) personas.add(usuario);
  const filas = db.prepare(`SELECT lid, json_extract(inGroup, ?) AS datos FROM users WHERE json_valid(inGroup) AND json_type(inGroup, ?) = 'object'`).all(ruta(chat), ruta(chat));
  for (const { lid, datos } of filas) if (tieneStats(JSON.parse(datos))) personas.add(lid);
  return personas;
}

// The groups where someone has stats, but `excepto`: [{ chat, personas, ultimo }], ultimo being the last day anyone
// talked there ("YYYY-MM-DD", or null), the latest first. The ones the bot left too: their stats are still here.
export function gruposConStats(excepto = null) {
  const por = new Map();
  const sumar = (chat, persona) => {
    if (!esGrupo(chat) || chat === excepto) return;
    if (!por.has(chat)) por.set(chat, new Set());
    por.get(chat).add(persona);
  };
  for (const tabla of TABLAS_STATS) for (const { chat, usuario } of db.prepare(`SELECT DISTINCT chat, usuario FROM ${tabla}`).all()) sumar(chat, usuario);
  for (const { lid, inGroup } of db.prepare(`SELECT lid, inGroup FROM users WHERE json_valid(inGroup)`).all()) {
    const grupos = JSON.parse(inGroup);
    if (grupos && typeof grupos === "object") for (const [chat, datos] of Object.entries(grupos)) if (tieneStats(datos)) sumar(chat, lid);
  }
  const ultimo = db.prepare(`SELECT MAX(fecha) AS fecha FROM actividad_diaria WHERE chat = ?`);
  return [...por]
    .map(([chat, personas]) => ({ chat, personas: personas.size, ultimo: ultimo.get(chat)?.fecha || null }))
    .sort((a, b) => (b.ultimo || "").localeCompare(a.ultimo || "") || b.personas - a.personas || a.chat.localeCompare(b.chat));
}

// What copying origen's stats into destino would do, changing nothing: { traidas, pierden }, how many people it brings
// and how many have stats in destino and none in origen (they're left without them there).
export function queHariaImportar(origen, destino) {
  const alla = personasDe(origen);
  return { traidas: alla.size, pierden: [...personasDe(destino)].filter((p) => !alla.has(p)).length };
}

// Copies origen's stats into destino, over the ones destino had, all or nothing. Returns { personas }: how many people
// have stats in destino now. Whoever had them there and has none in origen is left without them; the day they came is
// worked out again from their first message there, as it is for a row from before the ranks (lib/rangos.js).
export function copiarStats(origen, destino) {
  if (!esGrupo(origen) || !esGrupo(destino) || origen === destino) throw new Error("hacen falta dos grupos distintos");
  return db.transaction(() => {
    for (const tabla of TABLAS_STATS) {
      const columnas = columnasDe(tabla).join(", ");
      db.prepare(`DELETE FROM ${tabla} WHERE chat = ?`).run(destino);
      db.prepare(`INSERT INTO ${tabla} (chat, ${columnas}) SELECT ?, ${columnas} FROM ${tabla} WHERE chat = ?`).run(destino, origen);
    }
    const filas = db
      .prepare(`SELECT lid, inGroup FROM users WHERE json_valid(inGroup) AND (json_type(inGroup, ?) = 'object' OR json_type(inGroup, ?) = 'object')`)
      .all(ruta(origen), ruta(destino));
    const escribir = db.prepare(`UPDATE users SET inGroup = ? WHERE lid = ?`);
    for (const { lid, inGroup } of filas) {
      const grupos = JSON.parse(inGroup);
      const aca = conStats(grupos[destino], grupos[origen], () => desdePorActividad(origen, lid));
      if (!grupos[destino] && Object.keys(aca).length === 0) continue;
      grupos[destino] = aca;
      escribir.run(JSON.stringify(grupos), lid);
    }
    return { personas: personasDe(destino).size };
  })();
}
