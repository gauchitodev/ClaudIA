import { existsSync, mkdirSync } from "fs";
import Database from "better-sqlite3";
import { ponerAlDia } from "./database-schema.js";
import { configuracion } from "./lib/configuracion.js";
import { idsDelBot, lidDelBot, nombreDelBot } from "./lib/conexion.js";
import { nombresDelComando } from "./lib/comandos.js";

// The connection every function here uses, loadDatabase's. It used to be a global main.js set (globalThis.db), and this
// module only worked once someone had set it; what else needs the connection imports it from here.
export let db = null;

// loadDatabase's connection becomes everyone's only once it opened all right: one that failed halfway leaves the one
// there was. Out here because inside loadDatabase, "db" is its own.
function usarBase(nueva) {
  db = nueva;
  return nueva;
}

// Load the SQLite database
export function loadDatabase() {
  // Create the "databases" folder if it isn't there.
  if (!existsSync("./database")) mkdirSync("./database");

  // Open the db (better-sqlite3 is synchronous)
  const db = new Database("./database/database.db");
  console.log("🟢 Base de datos SQLite (better-sqlite3) conectada");
  // The tables, and the migrations an older file needs (database-schema.js).
  ponerAlDia(db);

  const { deDispositivos, repetidos } = soloUnaFilaPorNumero(db);
  if (deDispositivos || repetidos) console.log(`🟢 Migración: cada número quedó en una sola fila (${repetidos} repetida(s), ${deDispositivos} de dispositivos)`);
  const { juntadas, pasadas } = juntarFilasDeDispositivo(db);
  if (juntadas || pasadas) console.log(`🟢 Migración: las filas de dispositivo pasaron a la de su LID (${juntadas} juntada(s), ${pasadas} que pasaron a serlo)`);

  return usarBase(db);
}

// A number is one person's at a time (syncUserInfo takes it off any other row), but rows from before that may still
// share one, and getUser by number reads the one FILA_DEL_NUMERO puts first anyway. With two, what was kept under the
// number (a blacklist entry, a role) stayed with it only while both had it: once one left, the other was the only one,
// and took it all when its turn came (seguirALaPersona). A row with a device's LID ("…:12@lid", left by the group
// notices of before lib/wa-socket.js took the device out) is nobody's, and kept a number too: once the person's own row
// left it, that one was the number's row. The number stays only on the row reads by number go to. loadDatabase runs
// this on every start, on the database it opens; past the first one there's nothing to change.
export function soloUnaFilaPorNumero(base) {
  const deDispositivos = base.prepare(`UPDATE users SET jid = '' WHERE lid LIKE '%:%@lid' AND jid <> ''`).run().changes;
  const repetidos = base.prepare(`UPDATE users SET jid = '' WHERE lid LIKE '%@lid' AND jid LIKE '%@s.whatsapp.net' AND lid <> ${LID_DE_SU_NUMERO}`).run().changes;
  return { deDispositivos, repetidos };
}

// Two rows of one person into one: into `en` goes what only `de` had, and of a group both have, the higher warning, the
// silence if either, the messages added up and the earliest seniority (desde). The ban if either had it; the name, the
// nickname and the memory of `de` only where `en` has none. Then `de` goes. On the connection it's handed.
function juntarFilas(base, en, de) {
  const [a, b] = [en, de].map((lid) => base.prepare(`SELECT * FROM users WHERE lid = ?`).get(lid));
  if (!a || !b) return false;
  const [gruposA, gruposB] = [a, b].map((f) => conDatosLeidos({ ...f }).inGroup);
  for (const [chat, suyo] of Object.entries(gruposB)) {
    const mio = gruposA[chat];
    if (!mio) {
      gruposA[chat] = suyo;
      continue;
    }
    const junto = { ...suyo, ...mio };
    if ("messageCount" in mio || "messageCount" in suyo) junto.messageCount = (mio.messageCount || 0) + (suyo.messageCount || 0);
    const desdes = [mio.desde, suyo.desde].filter((d) => typeof d === "number");
    if (desdes.length) junto.desde = Math.min(...desdes);
    if ("warn" in mio || "warn" in suyo) junto.warn = Math.max(mio.warn || 0, suyo.warn || 0);
    if (mio.mute || suyo.mute) junto.mute = true;
    gruposA[chat] = junto;
  }
  base.transaction(() => {
    base
      .prepare(`UPDATE users SET inGroup = ?, banned = ?, pushName = ?, apodo = ?, memoria = ?, timestamp = ? WHERE lid = ?`)
      .run(JSON.stringify(gruposA), a.banned || b.banned ? 1 : 0, a.pushName || b.pushName, a.apodo || b.apodo, a.memoria || b.memoria, Math.max(a.timestamp || 0, b.timestamp || 0) || null, en);
    // The record of the warnings (.antecedentes) goes where their count goes.
    base.prepare(`UPDATE antecedentes SET usuario = ? WHERE usuario = ?`).run(en, de);
    base.prepare(`DELETE FROM users WHERE lid = ?`).run(de);
  })();
  return true;
}

// The rows with a device's LID ("…:12@lid"), from group notices of before lib/wa-socket.js took the device out, are
// their person's: each one goes into the row of its LID without the device, or becomes it when there's none. Counted
// and listed, they were someone else: .estado counted the person twice, and .conteo showed them twice. loadDatabase
// runs this on every start, on the database it opens, after soloUnaFilaPorNumero has taken their numbers off.
export function juntarFilasDeDispositivo(base) {
  let [juntadas, pasadas] = [0, 0];
  for (const { lid } of base.prepare(`SELECT lid FROM users WHERE lid LIKE '%:%@lid' ORDER BY rowid`).all()) {
    if (!/:\d+@lid$/.test(lid)) continue; // a colon but no device after it: whose it is, no telling
    const suya = lid.replace(/:\d+@lid$/, "@lid");
    if (base.prepare(`SELECT 1 FROM users WHERE lid = ?`).get(suya)) {
      if (juntarFilas(base, suya, lid)) juntadas++;
    } else {
      base.prepare(`UPDATE users SET lid = ? WHERE lid = ?`).run(suya, lid);
      base.prepare(`UPDATE antecedentes SET usuario = ? WHERE usuario = ?`).run(suya, lid);
      pasadas++;
    }
  }
  return { juntadas, pasadas };
}

// Called on every message
export function initDataDB(m) {
  const chatJid = m.chat;
  const botJid = lidDelBot();
  const pushName = m?.pushName || "";

  // Make sure the user's default data exists. A message that came with only the number, from someone the database
  // already knows by it, adds no row keyed by the number: getUser and updateUser by number go to the one there is. A
  // group notice may come without anyone (handle-message lets it through): it has the chat's and the bot's, not a row
  // "".
  if (m.sender && (m.sender.endsWith("@lid") || !lidDeNumero(m.sender))) db.prepare(`INSERT OR IGNORE INTO users (lid, jid, pushName) VALUES (?, ?, ?)`).run(m.sender, m.senderJid, pushName);

  // Make sure the chat's default data exists
  db.prepare(`INSERT OR IGNORE INTO chats (remoteJid) VALUES (?)`).run(chatJid);

  // Make sure the bot's default settings exist
  db.prepare(`INSERT OR IGNORE INTO settings (botJid) VALUES (?)`).run(botJid);
}

// Of the rows with a number, the one it stands for: the one with a LID, and of those the one updated last (syncUserInfo
// stamps each message). A number may also have an old row keyed by itself, from before WhatsApp used LIDs or a message
// that came without the LID; a recycled number has two people's LIDs, and the last one to write is the one using it.
const FILA_DEL_NUMERO = `ORDER BY lid LIKE '%@lid' DESC, timestamp DESC`;
// In a query over users, the LID of the row the current row's number stands for.
const LID_DE_SU_NUMERO = `(SELECT v.lid FROM users v WHERE v.jid = users.jid ${FILA_DEL_NUMERO} LIMIT 1)`;
// Where the row of an id is, for a query with the id as its parameter: by LID, that row; by number, the one the number
// stands for.
const dondeLaFilaDe = (id) => (id.endsWith("@lid") ? "lid = ?" : `jid = ? ${FILA_DEL_NUMERO}`);
// What looks like one of these and isn't, left as it is: getAllUsers keeps every row with a LID (two people with one
// number are two people to list), and syncUserInfo takes the number off every other LID row, not off all but the one
// FILA_DEL_NUMERO puts first. Nor are the three ways a device's row is told apart one and the same: lid LIKE '%:%@lid'
// (any colon before the end), lid NOT LIKE '%:%' (no colon anywhere) and /:\d+@lid$/ (a colon and digits at the end).

// A users row as the rest of the bot reads it: inGroup parsed, or empty if it isn't valid JSON. couplesHistory stays
// as stored: the couples moved to their own tables (database-schema.js), and only that move reads it.
function conDatosLeidos(row) {
  try {
    row.inGroup = JSON.parse(row.inGroup || "{}");
  } catch {
    row.inGroup = {};
  }
  return row;
}

// Get a user's data: by LID, that row; by number, the one the number stands for (FILA_DEL_NUMERO), which is also the
// one updateUser writes to. getUser by number used to find the old row keyed by the number, and updateUser wrote to
// every row with it: a message that came with only the number copied the old row over the one with the LID, and the
// person lost their warnings, their silence and their .afk in every group.
export function getUser(userId, chatJid = null) {
  // Nobody is "": rows without a number have that jid, and by number "" was one of them (a message from Meta AI, which
  // writes as …@bot, was counted as theirs).
  if (!userId) return null;
  const fila = db.prepare(`SELECT * FROM users WHERE ${dondeLaFilaDe(userId)}`).get(userId);
  if (!fila) return null;
  const row = conDatosLeidos(fila);

  // Initialize inGroup[m.chat] if needed
  if (chatJid) {
    if (!row.inGroup[chatJid]) {
      row.inGroup[chatJid] = {
        afk: -1,
        afkReason: "",
        mute: false,
        messageCount: 0,
        desde: Date.now(), // first time the bot saw this person in this group (seniority, for the ranks)
      };

      updateRow("users", "lid", row.lid, { inGroup: JSON.stringify(row.inGroup) });
    }
  }

  return row;
}

// The LID of whoever uses a number now, the row the number stands for (FILA_DEL_NUMERO): getUser by number used to
// find the old row keyed by the number first, so a mention by number came out as the number, a role given by LID
// wasn't seen, and in a group listed by number whoever wrote under their LID looked silent to .inactivos. Without a LID
// row, the old one's id (the number itself), or null.
export function lidDeNumero(jid) {
  if (!jid) return null;
  return db.prepare(`SELECT lid FROM users WHERE jid = ? ${FILA_DEL_NUMERO}`).get(jid)?.lid || null;
}

// Just what .inactivos and .toprangos need of someone in a group, { afk, messageCount, desde } (desde 0 when it isn't
// stored), or null without a row: read by SQLite out of inGroup, since getUser parses all of it in JS, every group the
// person is in, and in a full group that was most of the time. A row whose inGroup isn't valid JSON counts as having
// nothing there, as getUser takes it. By number, the row getUser would read.
export function enGrupoDe(id, chat) {
  const dato = "CASE WHEN json_valid(inGroup) THEN json_extract(inGroup, ?) END";
  const sql = `SELECT ${dato} AS afk, ${dato} AS mensajes, ${dato} AS desde FROM users WHERE ${dondeLaFilaDe(id)}`;
  const fila = db.prepare(sql).get(`$."${chat}".afk`, `$."${chat}".messageCount`, `$."${chat}".desde`, id);
  return fila ? { afk: fila.afk ?? -1, messageCount: fila.mensajes || 0, desde: fila.desde > 0 ? fila.desde : 0 } : null;
}

// The number the database knows for a LID, or null. Just that column, for what runs on every message: getUser parses
// the whole of inGroup, every group the person is in.
export function jidDeLid(lid) {
  if (!lid) return null;
  return db.prepare(`SELECT jid FROM users WHERE lid = ?`).get(lid)?.jid || null;
}

// Just the names someone has, { apodo, pushName }, or null without a row: what naming them takes (lib/menciones.js),
// once for each "@" of a text, which getUser made a read of all of their data, every group they're in. By number, the
// row getUser would read.
export function nombresGuardados(id) {
  if (!id) return null;
  return db.prepare(`SELECT apodo, pushName FROM users WHERE ${dondeLaFilaDe(id)}`).get(id) || null;
}

// The names of everyone the database has, [{ apodo, pushName }]: whom a mention in a stored text may name, for what has
// to go without them (lib/anonimizar.js). One read, not one for each person.
export function nombresDeTodos() {
  return db.prepare(`SELECT apodo, pushName FROM users`).all();
}

// Get a chat's data
export function getChat(jid) {
  return db.prepare(`SELECT * FROM chats WHERE remoteJid = ?`).get(jid) || null;
}

// Get the bot's settings
export function getBotSettings(botJid) {
  return db.prepare(`SELECT * FROM settings WHERE botJid = ?`).get(botJid) || null;
}

// Update pushName, jid and timestamp on the user's row. The number a message brings along with the LID is the one that
// person uses now: it goes on their row, and off any other LID's, since a number is one person's at a time. It used to
// be filled in once and kept: whoever changed numbers stayed under the old one, and whoever had a recycled number
// before kept it, so "the row of the number" (FILA_DEL_NUMERO) could be theirs. Whoever had the owner's number was the
// owner.
export function syncUserInfo(m) {
  const lid = m.sender;
  const newJid = m.senderJid;
  const newPush = m.pushName || (m.fromMe ? nombreDelBot() : null);
  const timestamp = Date.now();

  // A LID with a device ("…:12@lid") is nobody's row: with the number on it, it took it away from the real one.
  // lib/wa-socket.js takes the device out of m.sender; this is for whatever else brings one.
  if (!lid || /:\d+@lid$/.test(lid)) return;

  const user = getUser(lid);
  const numero = newJid?.endsWith?.("@s.whatsapp.net") ? newJid : null;

  let finalJid = user?.jid;
  const isRegularJid = finalJid?.endsWith?.("@s.whatsapp.net");

  if (!finalJid || !isRegularJid) finalJid = newJid;
  if (numero && lid.endsWith("@lid")) {
    finalJid = numero;
    // New for the row, or for a row initDataDB has just made: it puts the number on it, and only this stamps it.
    const nuevo = user?.jid !== numero || user?.timestamp == null;
    db.transaction(() => {
      if (nuevo) seguirALaPersona(lid, user?.jid, numero);
      db.prepare(`UPDATE users SET jid = '' WHERE jid = ? AND lid <> ? AND lid LIKE '%@lid'`).run(numero, lid);
    })();
  }

  const datos = { jid: finalJid, timestamp };
  // Group notices and some message types come without a pushName: don't overwrite the stored name with null.
  if (newPush) datos.pushName = newPush;
  updateUser(lid, datos);
}

// A LID comes with a number its row didn't have: the person changed numbers, or the number was someone else's. What was
// kept under a number with no LID known, a blacklist entry or a bot role given by number, goes to the LID the number
// was on: it used to stay with the number, and whoever changed numbers was no longer kept out by the blacklist nor
// protected by their role, while whoever got the number next got both. What .inactivos noted under the number goes to
// the person whose number it was or is now, and not to whoever had it before (pasarPresencia). Only when a single LID
// row had the number: with two, there's no telling whose it was, and it stays as it was. A row with a device's LID,
// from before syncUserInfo left them out, isn't anybody's.
// The old row keyed by the number this row leaves, from before LIDs, goes when no other LID row has that number: while
// one had it, the number stood for that one, and the old row was read by nobody. With the number left to it, getUser
// read it again for whatever came with only that number, its ban and its silence of back then included, and the
// listings showed it again (.listaadv, .listabaneados, .conteo).
function seguirALaPersona(lid, antes, numero) {
  const filasCon = (n) => db.prepare(`SELECT lid FROM users WHERE jid = ? AND lid LIKE '%@lid' AND lid NOT LIKE '%:%'`).all(n).map((f) => f.lid);
  if (antes !== numero && antes?.endsWith?.("@s.whatsapp.net") && filasCon(antes).length === 1) {
    // The only row with it is this one: the number was theirs.
    atarAlLid(antes, lid);
    pasarPresencia(antes, lid, { suyo: true });
    db.prepare(`DELETE FROM users WHERE lid = ?`).run(antes);
  }
  const otros = filasCon(numero).filter((l) => l !== lid);
  if (otros.length === 1) {
    atarAlLid(numero, otros[0]);
    pasarPresencia(numero, lid); // the number is theirs now
  }
}

// Under the LID, in the entry's key too: the number is someone else's now, or nobody's, and with the entry still under
// it, listing whoever has it now overwrote the entry (one per group and key). So does an entry of the person's own LID
// kept under the number, as ".ln @persona" keeps it: only the ones with no LID moved, and listing the number's next
// owner took the person off the list without a word. One the person already had under the LID in that group stays,
// and the one by number goes. Of two roles in one group, the higher one stays.
function atarAlLid(numero, lid) {
  db.prepare(`UPDATE OR IGNORE lista_negra SET jid = ?, lid = ? WHERE jid = ? AND (lid IS NULL OR lid IN ('', ?))`).run(lid, lid, numero, lid);
  db.prepare(`DELETE FROM lista_negra WHERE jid = ? AND (lid IS NULL OR lid IN ('', ?))`).run(numero, lid);
  db.prepare(
    `INSERT INTO roles_grupo (chat, usuario, rol, dadoPor, fecha) SELECT chat, ?, rol, dadoPor, fecha FROM roles_grupo WHERE usuario = ?
     ON CONFLICT(chat, usuario) DO UPDATE SET rol = excluded.rol, dadoPor = excluded.dadoPor, fecha = excluded.fecha WHERE excluded.rol = 'admin'`,
  ).run(lid, numero);
  db.prepare(`DELETE FROM roles_grupo WHERE usuario = ?`).run(numero);
  // And the record of the warnings given under the number (.antecedentes), as the role: left there, the number's next
  // owner would have shown it.
  db.prepare(`UPDATE antecedentes SET usuario = ? WHERE usuario = ?`).run(lid, numero);
}

// What .inactivos noted under a number goes to whoever it's someone's: the person whose own number it was, who changed
// it (suyo), or whoever has it now. In a group that lists people by number alone, whose messages bring no LID, what
// they did there is only under the number: dropped, whoever had written three days before was tagged as never seen, so
// was whoever had just come in, and a warning came back without its "Volvió". Passed on to whoever had the number
// before, the next owner's join or late message took them off .inactivos for weeks. The latest of each, as .inactivos
// takes a person's latest under any of their ids.
// A warning passes marked with the number it was under (aviso_de): it pays the "Volvió" of whoever writes, but doesn't
// stand for .inactivos nor .k inactivos (avisoPasado), as there's no telling for sure that whoever the number tagged
// was them; at worst, someone is tagged again. A warning still under the number when whoever has it now writes with
// their LID was theirs most likely: a join clears it (registrarIngresoGrupo). One that went out with a LID (aviso_de)
// is that LID's, whose own row has it, and stays out, and so does one from before aviso_de when the number was someone
// else's: it went under every id, the previous owner's too.
// A number that was the person's own keeps its last message and its join as well: the bot may not have seen it go to
// someone else, whose they'd be then, and moved, that someone was left with nothing, tagged as soon as they came in. At
// worst, someone is spared a while. Its warnings go.
function pasarPresencia(numero, lid, { suyo = false } = {}) {
  const pasa = suyo ? "COALESCE(aviso_de, '') = ''" : "aviso_de = ''";
  const elUltimo = (c) => `MAX(COALESCE(${c}, excluded.${c}), COALESCE(excluded.${c}, ${c}))`; // MAX of a NULL is NULL
  db.prepare(
    `INSERT INTO presencia_grupo (chat, usuario, ingreso, ultimo_mensaje, avisado, aviso_de)
     SELECT chat, ?, ingreso, ultimo_mensaje, CASE WHEN ${pasa} THEN avisado END, CASE WHEN ${pasa} AND avisado IS NOT NULL THEN ? END FROM presencia_grupo WHERE usuario = ?
     ON CONFLICT(chat, usuario) DO UPDATE SET ingreso = ${elUltimo("ingreso")}, ultimo_mensaje = ${elUltimo("ultimo_mensaje")},
       avisado = COALESCE(avisado, excluded.avisado), aviso_de = CASE WHEN avisado IS NULL THEN excluded.aviso_de ELSE aviso_de END`,
  ).run(lid, numero, numero);
  if (!suyo) {
    db.prepare(`DELETE FROM presencia_grupo WHERE usuario = ?`).run(numero);
    return;
  }
  db.prepare(`UPDATE presencia_grupo SET avisado = NULL, aviso_de = NULL WHERE usuario = ?`).run(numero);
  db.prepare(`DELETE FROM presencia_grupo WHERE usuario = ? AND ingreso IS NULL AND ultimo_mensaje IS NULL`).run(numero);
}

// update data in the db
function updateRow(table, primaryKey, primaryValue, data) {
  if (!data || Object.keys(data).length === 0) return true;

  const keys = Object.keys(data);
  const setClause = keys.map((k) => `${k} = ?`).join(", ");
  const values = Object.values(data);

  // normalize booleans for better-sqlite3: turn true/false into 1/0
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (typeof v === "boolean") {
      values[i] = v ? 1 : 0;
    }
  }

  const sql = `UPDATE ${table} SET ${setClause} WHERE ${primaryKey} = ?`;

  // Reports whether it actually touched a row: it used to return true always, so an UPDATE that matched nobody
  // passed as good (that's how warnings got "saved" without ever being saved).
  return db.prepare(sql).run(...values, primaryValue).changes > 0;
}

// update a user's data
// Takes a LID or a number, like getUser, and writes to the row getUser reads: by number, the one the number stands for
// (FILA_DEL_NUMERO), and only that one. It used to write to every row with the number, the old one keyed by it too.
export function updateUser(userId, data) {
  const id = String(userId);
  const lid = id.endsWith("@lid") ? id : lidDeNumero(id);
  return lid ? updateRow("users", "lid", lid, data) : false;
}

// A person's data inside one particular group (users.inGroup), merged with whatever they already had.
// It's the way to write inGroup: it reads the row as it is now and touches only the given fields, in that same row.
// Writing back the whole "user" handle-message read when the message arrived undid whatever changed meanwhile (a
// .silenciar or an .adv given while that message was still being handled).
export function updateUserInGroup(userId, chat, data) {
  const row = getUser(userId);
  if (!row) return false;
  const inGroup = { ...row.inGroup, [chat]: { ...(row.inGroup[chat] || {}), ...data } };
  return updateRow("users", "lid", row.lid, { inGroup: JSON.stringify(inGroup) });
}

// The rows that hold `clave` in the data of some group (inGroup), oldest first, as stored: a flag few people set, read
// in one query instead of one getUser per member of a big group (lib/menciones-generales.js, for .notagall).
// delNumero says whether the row is the one its number stands for (FILA_DEL_NUMERO), the one getUser and updateUser go
// to by number; for a row with no number, nothing is looked up: every LID that came without one has jid '', and sorting
// all of them for each row made a .tagall take seconds.
export function filasConDatoDeGrupo(clave) {
  return db.prepare(`SELECT lid, jid, inGroup, CASE WHEN jid <> '' THEN lid = ${LID_DE_SU_NUMERO} END AS delNumero FROM users WHERE inGroup LIKE ? ORDER BY rowid`).all(`%"${clave}"%`);
}

// One more message from a person in a group (inGroup[chat].messageCount), counted over the row as it is now: two
// messages from the same person handled at once each used to add one to the same old count. Returns the new total, or
// null if the person has no row.
export function sumarMensajeEnGrupo(userId, chat) {
  const row = getUser(userId);
  if (!row) return null;
  const previo = row.inGroup[chat]?.messageCount;
  const total = (typeof previo === "number" ? previo : 0) + 1;
  updateUserInGroup(userId, chat, { messageCount: total });
  return total;
}

// ===================== Warnings (.adv / .warn), per group =====================
// They live in inGroup[chat].warn. They used to be a single count across every group, in the users.warn column.
export const MAX_ADVERTENCIAS = 3; // on the third one they're kicked from the group
export function advertenciasDe(userId, chat) {
  return getUser(userId)?.inGroup?.[chat]?.warn || 0;
}

export function setAdvertencias(userId, chat, cantidad) {
  return updateUserInGroup(userId, chat, { warn: Math.max(0, cantidad) });
}

// Who has warnings: those of one group, or of every group when none is given.
export function advertidos(chat = null) {
  const lista = [];
  for (const u of getAllUsers()) {
    for (const [grupo, datos] of Object.entries(u.inGroup || {})) {
      if (chat && grupo !== chat) continue;
      if (datos?.warn > 0) lista.push({ lid: u.lid, chat: grupo, warn: datos.warn });
    }
  }
  return lista.sort((a, b) => b.warn - a.warn);
}

// ===================== The record of each one's warnings (.antecedentes), per group =====================
// The count above only says how many are standing: the reason, who gave each one and when were lost once the message
// scrolled away, and on the third one the count went back to 0. Kept under the row the count is kept in, the one
// getUser reads: by LID, that one; by number, the one the number stands for (lidDeNumero). So the record and the count
// are always about the same person; the rows' moves take it along (juntarFilas, atarAlLid), and deleteUser takes it
// away.
const filaDelAntecedente = (usuario) => (usuario.endsWith("@lid") ? usuario : lidDeNumero(usuario) || usuario);

// A warning .adv gave: its id, for marking it as the one that got them removed (marcarExpulsion).
export function anotarAdvertencia(usuario, chat, { motivo = "", dadoPor = "", fecha = Date.now() } = {}) {
  const sql = `INSERT INTO antecedentes (chat, usuario, tipo, motivo, dadoPor, fecha) VALUES (?, ?, 'advertencia', ?, ?, ?)`;
  return Number(db.prepare(sql).run(chat, filaDelAntecedente(usuario), motivo, dadoPor, fecha).lastInsertRowid);
}

export function marcarExpulsion(id) {
  db.prepare(`UPDATE antecedentes SET expulso = 1 WHERE id = ?`).run(id);
}

// The warnings of someone in a group, oldest first, each with how it stands (estado): "quitada" by .unwarn, "expulso"
// if it was the one that got them removed, "cerrada" if one after it did, and the rest still open ("abierta").
function advertenciasAnotadas(fila, chat) {
  const todas = db.prepare(`SELECT * FROM antecedentes WHERE chat = ? AND usuario = ? AND tipo = 'advertencia' ORDER BY id`).all(chat, fila);
  let abiertas = [];
  for (const a of todas) {
    if (a.quitadaEn != null) a.estado = "quitada";
    else if (a.expulso) {
      for (const antes of abiertas) [antes.estado, antes.cerradaEn] = ["cerrada", a.fecha];
      [abiertas, a.estado] = [[], "expulso"];
    } else {
      a.estado = "abierta";
      abiertas.push(a);
    }
  }
  return todas;
}

// .unwarn: the newest warning still open is the one taken away. False when none is: the count may have some from
// before the record.
export function quitarUltimaAdvertencia(usuario, chat, { quitadaPor = "", fecha = Date.now() } = {}) {
  const abierta = advertenciasAnotadas(filaDelAntecedente(usuario), chat).findLast((a) => a.estado === "abierta");
  if (!abierta) return false;
  db.prepare(`UPDATE antecedentes SET quitadaPor = ?, quitadaEn = ? WHERE id = ?`).run(quitadaPor, fecha, abierta.id);
  return true;
}

// .unwarn of an admin to themselves: the newest of the standing warnings they gave themselves (dadoPor among "suyos"),
// taken away; false when none of the standing ones is theirs. Standing are the newest open ones, as many as the count
// says (antecedentesDe): taking away an older open one, which no longer counted, would lower the count by one that does,
// given by someone else.
export function quitarAdvertenciaPropia(usuario, chat, suyos, { quitadaPor = "", fecha = Date.now() } = {}) {
  const vigentes = advertenciasDe(usuario, chat);
  if (!vigentes) return false;
  const abiertas = advertenciasAnotadas(filaDelAntecedente(usuario), chat).filter((a) => a.estado === "abierta");
  const propia = abiertas.slice(-vigentes).findLast((a) => suyos.includes(a.dadoPor));
  if (!propia) return false;
  db.prepare(`UPDATE antecedentes SET quitadaPor = ?, quitadaEn = ? WHERE id = ?`).run(quitadaPor, fecha, propia.id);
  return true;
}

// Someone's record in a group: the last `limite` warnings, newest first, and the totals. The count is what says how
// many are standing (vigentes): of the open ones, the newest that many are; any older open one no longer counts (a
// merge of two rows keeps the higher count, not the sum), and when the count has more, those are from before the
// record (deAntes).
export function antecedentesDe(usuario, chat, { limite = 30 } = {}) {
  const todas = advertenciasAnotadas(filaDelAntecedente(usuario), chat);
  const vigentes = advertenciasDe(usuario, chat);
  const abiertas = todas.filter((a) => a.estado === "abierta");
  for (const [i, a] of abiertas.entries()) a.estado = i >= abiertas.length - vigentes ? "vigente" : "noCuenta";
  return { total: todas.length, expulsiones: todas.filter((a) => a.estado === "expulso").length, vigentes, deAntes: Math.max(0, vigentes - abiertas.length), ultimas: todas.slice(-limite).reverse() };
}

// .clearantecedentes: the whole record of someone in a group, and the warnings standing, which the record no longer
// accounts for. How many of each it took.
export function borrarAntecedentes(usuario, chat) {
  return db.transaction(() => {
    const borrados = db.prepare(`DELETE FROM antecedentes WHERE chat = ? AND usuario = ?`).run(chat, filaDelAntecedente(usuario)).changes;
    const vigentes = advertenciasDe(usuario, chat);
    if (vigentes) setAdvertencias(usuario, chat, 0);
    return { borrados, vigentes };
  })();
}

// update a chat's data
export function updateChat(remoteJid, data) {
  return updateRow("chats", "remoteJid", remoteJid, data);
}

// update the bot's settings
export function updateSettings(botJid, data) {
  return updateRow("settings", "botJid", botJid, data);
}

// add a person to a group's blacklist ("*" = every group). If they were already on it, the reason is updated, and the
// LID only if it is known now: a null lid does not overwrite the stored one. An entry under the same key with another
// LID than the person's (quien) is someone else's, whose number this was: it goes under their LID first, since written
// over, they came off the list without anybody saying so. quien is the LID that tells whose an entry is, which may be
// one the database knows for the number and the entry doesn't keep (plugins/grupo-lista-negra.js).
export function addToBlacklist(jid, reason, addedBy, chat = "*", lid = null, quien = lid) {
  db.transaction(() => {
    if (quien) {
      db.prepare(`UPDATE OR IGNORE lista_negra SET jid = lid WHERE chat = ? AND jid = ? AND lid NOT IN ('', ?)`).run(chat, jid, quien);
      db.prepare(`DELETE FROM lista_negra WHERE chat = ? AND jid = ? AND lid NOT IN ('', ?)`).run(chat, jid, quien); // already under it
    }
    db.prepare(
      `INSERT INTO lista_negra (chat, jid, lid, reason, dateAdded, addedBy) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(chat, jid) DO UPDATE SET reason = excluded.reason, lid = COALESCE(excluded.lid, lista_negra.lid)`,
    ).run(chat, jid, lid || null, reason, Date.now(), addedBy);
  })();
}

// store the LID of someone already on the list, once it turns up later (when they join, when they write).
// That way they're recognized right away next time.
export function recordarLidEnListaNegra(chat, jid, lid) {
  if (!chat || !jid || !lid) return false;
  return db.prepare(`UPDATE lista_negra SET lid = ? WHERE chat = ? AND jid = ? AND (lid IS NULL OR lid = '')`).run(lid, chat, jid).changes > 0;
}

// change the reason of an entry (".ln 3 <motivo nuevo>"): only the reason, the date and who listed them stay. true if
// the entry was there. It never adds one, as addToBlacklist would.
export function cambiarMotivoEnListaNegra(chat, jid, reason) {
  return db.prepare(`UPDATE lista_negra SET reason = ? WHERE chat = ? AND jid = ?`).run(reason, chat, jid).changes > 0;
}

// remove from a group's blacklist; true if they were on it. Takes a number or a LID.
export function removeFromBlacklist(id, chat = "*") {
  if (!id) return false;
  return db.prepare(`DELETE FROM lista_negra WHERE chat = ? AND (jid = ? OR lid = ?)`).run(chat, id, id).changes > 0;
}

// are they on that group's blacklist, or on the all-groups one? Returns the entry (the group's before the global
// one) or null. Takes one identifier or several (a person's number and LID), and checks both columns.
// By number only for an entry with no LID of its own, or for someone who brings none: with the two LIDs at hand and
// different, it's someone else with that number, a recycled one or one the listed person left, who used to be removed.
export function isBlacklisted(id, chat = "*") {
  const ids = (Array.isArray(id) ? id : [id]).filter(Boolean);
  if (ids.length === 0) return null;
  const marcadores = ids.map(() => "?").join(", ");
  const porNumero = ids.some((v) => v.endsWith("@lid")) ? `(jid IN (${marcadores}) AND (lid IS NULL OR lid = ''))` : `jid IN (${marcadores})`;
  return (
    db
      .prepare(`SELECT * FROM lista_negra WHERE (${porNumero} OR lid IN (${marcadores})) AND chat IN (?, '*') ORDER BY CASE WHEN chat = '*' THEN 1 ELSE 0 END LIMIT 1`)
      .get(...ids, ...ids, chat) || null
  );
}

// a group's entries plus the global ones; with no chat, every entry of every group
// Oldest first, and among entries of the same millisecond, in the order they came (rowid): by the date alone, SQLite
// gave those in its primary key's order, by number, and .vln's numbering, which .ln2 goes by, moved around.
export function getBlacklist(chat = null) {
  if (!chat) return db.prepare(`SELECT * FROM lista_negra ORDER BY dateAdded ASC, rowid ASC`).all();
  return db.prepare(`SELECT * FROM lista_negra WHERE chat IN (?, '*') ORDER BY dateAdded ASC, rowid ASC`).all(chat);
}

// The rows the listings show: every one with a LID, and an old one keyed by the number only while no row with a LID has
// its number, since nothing reads it or writes it any more (FILA_DEL_NUMERO).
const LISTADOS = `lid LIKE '%@lid' OR jid = '' OR NOT EXISTS (SELECT 1 FROM users v WHERE v.jid = users.jid AND v.lid LIKE '%@lid')`;

// How many people the bot knows (.estado, .menu): as many as the listings show. It counted every row in the table, the
// old ones keyed by a number nobody reads any more too.
export function getTotalUsers() {
  const row = db.prepare(`SELECT COUNT(*) AS total FROM users WHERE ${LISTADOS}`).get();
  return row?.total || 0;
}

// every user in the users table, once: an old row keyed by the number (from before WhatsApp used LIDs, or from a
// message that came without the LID) is left out when its number has a row with a LID, since nothing reads it or writes
// it any more (FILA_DEL_NUMERO). Listed, it showed warnings no one could take off, a ban that no longer applied, and
// the same person twice in .conteo.
export function getAllUsers() {
  const rows = db.prepare(`SELECT * FROM users WHERE ${LISTADOS}`).all();

  return rows.map(conDatosLeidos);
}

// The rows with messages counted in a group, [{ lid, jid, mensajes }], once each as the listings show them (LISTADOS),
// in the order they were written: what .conteo ranks (lib/conteo.js). Read by SQLite out of inGroup, as enGrupoDe, and
// only from the rows that name the group: through getAllUsers, every person the bot knows had all of inGroup parsed in
// JS, every group they're in. A count that isn't a number counts as none, as .conteo always took it.
export function mensajesEnGrupo(chat) {
  const sql = `SELECT lid, jid, CASE WHEN json_valid(inGroup) THEN json_extract(inGroup, ?) END AS mensajes FROM users WHERE inGroup LIKE ? AND (${LISTADOS}) ORDER BY rowid`;
  return db
    .prepare(sql)
    .all(`$."${chat}".messageCount`, `%"${chat}"%`)
    .filter((f) => typeof f.mensajes === "number" && f.mensajes > 0);
}

// Delete someone's row (.rd), and with it the old one keyed by their number, from before LIDs, when no other LID row
// has that number: left behind, it was the number's row again, and whatever came with only the number read its
// warnings, its silence and its ban of back then, and the listings showed it. With another LID on the number, the old
// row may be theirs, and it stays.
export function deleteUser(lid) {
  const numero = jidDeLid(lid);
  return db.transaction(() => {
    const borrada = db.prepare(`DELETE FROM users WHERE lid = ?`).run(lid);
    // The record of their warnings goes with the row (.antecedentes): left behind, whoever came to have that key next
    // would have found it, and the one kept under a number may be reached by the number's next owner.
    db.prepare(`DELETE FROM antecedentes WHERE usuario = ?`).run(lid);
    if (numero?.endsWith("@s.whatsapp.net") && !db.prepare(`SELECT 1 FROM users WHERE jid = ? AND lid LIKE '%@lid'`).get(numero)) {
      db.prepare(`DELETE FROM users WHERE lid = ?`).run(numero);
      db.prepare(`DELETE FROM antecedentes WHERE usuario = ?`).run(numero);
    }
    return borrada;
  })();
}

// add a blocked command to a chat's blacklist
export function addToChatBlacklist(remoteJid, command) {
  db.prepare(`INSERT OR IGNORE INTO chat_blacklist (remoteJid, command) VALUES (?, ?)`).run(remoteJid, command);
}

// remove a blocked command from a chat's blacklist
export function removeFromChatBlacklist(remoteJid, command) {
  db.prepare(`DELETE FROM chat_blacklist WHERE remoteJid = ? AND command = ?`).run(remoteJid, command);
}

// add several commands at once to a chat's blacklist
export function addManyToChatBlacklist(remoteJid, commands) {
  const stmt = db.prepare(`INSERT OR IGNORE INTO chat_blacklist (remoteJid, command) VALUES (?, ?)`);
  const insertMany = db.transaction((cmds) => {
    for (const cmd of cmds) stmt.run(remoteJid, cmd);
  });
  insertMany(commands);
}

// remove several commands at once from a chat's blacklist
export function removeManyFromChatBlacklist(remoteJid, commands) {
  const stmt = db.prepare(`DELETE FROM chat_blacklist WHERE remoteJid = ? AND command = ?`);
  const deleteMany = db.transaction((cmds) => {
    for (const cmd of cmds) stmt.run(remoteJid, cmd);
  });
  deleteMany(commands);
}

// every blocked command of a chat, in alphabetical order (.bllist), as the table's key already gave them
export function getChatBlacklist(remoteJid) {
  return db
    .prepare(`SELECT command FROM chat_blacklist WHERE remoteJid = ? ORDER BY command`)
    .all(remoteJid)
    .map((row) => row.command);
}

// Whether a command is blocked in this chat (blacklist mode, .bladd): kept under any of its names (lib/comandos.js),
// so a block on .genero holds .setgenero too, and .kick one kept as .rifle. It compared the name as written: whoever
// had a command blocked ran it by one of its aliases, and Claudia and the sales, which ask by one name, let the
// others through (plugins/_auto-ia.js, plugins/_compraventa.js).
export function isCommandBlacklisted(remoteJid, command) {
  const nombres = JSON.stringify(nombresDelComando(command));
  return !!db.prepare(`SELECT 1 FROM chat_blacklist WHERE remoteJid = ? AND command IN (SELECT value FROM json_each(?))`).get(remoteJid, nombres);
}

// record a hashtag entry (a random story, say). Returns the number it got within that week
// (so we can say "Story #4 recorded").
export function agregarEntradaHashtag({ chat, hashtag, usuario, contenido, messageId, semana }) {
  const fecha = Date.now();
  db.prepare(
    `INSERT INTO hashtag_entries (chat, hashtag, usuario, contenido, messageId, semana, fecha)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(chat, hashtag, usuario, contenido || "", messageId || null, semana, fecha);

  const row = db.prepare(`SELECT COUNT(*) AS total FROM hashtag_entries WHERE chat = ? AND hashtag = ? AND semana = ?`).get(chat, hashtag, semana);
  return row?.total || 1;
}

// every entry of a hashtag in a chat, for one particular week, in arrival order.
export function obtenerEntradasHashtag(chat, hashtag, semana) {
  return db
    .prepare(`SELECT * FROM hashtag_entries WHERE chat = ? AND hashtag = ? AND semana = ? ORDER BY id ASC`)
    .all(chat, hashtag, semana);
}

// add a monthly interaction (a reaction), either "received" (the author of the message reacted to)
// or "given" (whoever reacted). Creates the user's row for that month/chat if it isn't there yet.
export function sumarInteraccion(mes, chat, usuario, tipo) {
  if (tipo !== "recibidas" && tipo !== "emitidas") return;
  db.prepare(`INSERT OR IGNORE INTO interacciones_mensuales (mes, chat, usuario) VALUES (?, ?, ?)`).run(mes, chat, usuario);
  db.prepare(`UPDATE interacciones_mensuales SET ${tipo} = ${tipo} + 1 WHERE mes = ? AND chat = ? AND usuario = ?`).run(mes, chat, usuario);
}

// Claudia's own ids, to leave her out of the rankings, the tops and the totals. Reactions to her messages paid her
// UruCoins and "received" points until lib/reacciones.js stopped it, and what she gathered is still in the tables.
function sinClaudia() {
  const ids = idsDelBot();
  return { sql: ids.length ? ` AND usuario NOT IN (${ids.map(() => "?").join(", ")})` : "", ids };
}

// a person's place in the month's ranking by reactions received (1 = most voted); null if they have none
export function puestoRankingMensual(mes, chat, usuario) {
  const fila = db.prepare(`SELECT recibidas, emitidas FROM interacciones_mensuales WHERE mes = ? AND chat = ? AND usuario = ?`).get(mes, chat, usuario);
  if (!fila || (fila.recibidas <= 0 && fila.emitidas <= 0)) return null;
  const sin = sinClaudia();
  const puesto = db.prepare(`SELECT COUNT(*) + 1 AS puesto FROM interacciones_mensuales WHERE mes = ? AND chat = ? AND recibidas > ?${sin.sql}`).get(mes, chat, fila.recibidas, ...sin.ids).puesto;
  return { ...fila, puesto };
}

// the top 5 "most voted" (received) and "most active" (given) of a chat, for a given month.
export function obtenerRankingMensual(chat, mes) {
  const sin = sinClaudia();
  const masVotado = db.prepare(`SELECT usuario, recibidas FROM interacciones_mensuales WHERE chat = ? AND mes = ? AND recibidas > 0${sin.sql} ORDER BY recibidas DESC LIMIT 5`).all(chat, mes, ...sin.ids);
  const masActivo = db.prepare(`SELECT usuario, emitidas FROM interacciones_mensuales WHERE chat = ? AND mes = ? AND emitidas > 0${sin.sql} ORDER BY emitidas DESC LIMIT 5`).all(chat, mes, ...sin.ids);
  return { masVotado, masActivo };
}

// ===================== Aura (lib/aura.js) =====================
// Claudia never plays an aura duel, so these need no sinClaudia().

// An aura duel with a winner: they add "aura" to the month and one duel won, the loser one lost; both or neither.
export function anotarDueloDeAura(mes, chat, ganador, perdedor, aura, ahora = Date.now()) {
  db.transaction(() => {
    db.prepare(`INSERT INTO aura_mensual (mes, chat, usuario, aura, ganados, ultima_victoria) VALUES (?, ?, ?, ?, 1, ?) ON CONFLICT(mes, chat, usuario) DO UPDATE SET aura = aura + excluded.aura, ganados = ganados + 1, ultima_victoria = excluded.ultima_victoria`).run(mes, chat, ganador, aura, ahora);
    db.prepare(`INSERT INTO aura_mensual (mes, chat, usuario, perdidos) VALUES (?, ?, ?, 1) ON CONFLICT(mes, chat, usuario) DO UPDATE SET perdidos = perdidos + 1`).run(mes, chat, perdedor);
  })();
}

// The month's aura ranking of a group, most first; a tie goes to whoever got there first.
export function topAura(chat, mes, n = 10) {
  return db.prepare(`SELECT usuario, aura FROM aura_mensual WHERE chat = ? AND mes = ? AND aura > 0 ORDER BY aura DESC, ultima_victoria ASC LIMIT ?`).all(chat, mes, n);
}

// Someone's aura in a group: the month's and their place in it (null with none), and every month's, with the duels
// won and lost.
export function auraDe(chat, mes, usuario) {
  const fila = db.prepare(`SELECT aura, ultima_victoria FROM aura_mensual WHERE chat = ? AND mes = ? AND usuario = ?`).get(chat, mes, usuario);
  const delMes = fila?.aura || 0;
  const puesto = delMes > 0 ? db.prepare(`SELECT COUNT(*) + 1 AS puesto FROM aura_mensual WHERE chat = ? AND mes = ? AND (aura > ? OR (aura = ? AND ultima_victoria < ?))`).get(chat, mes, delMes, delMes, fila.ultima_victoria).puesto : null;
  const suma = db.prepare(`SELECT COALESCE(SUM(aura), 0) AS aura, COALESCE(SUM(ganados), 0) AS ganados, COALESCE(SUM(perdidos), 0) AS perdidos FROM aura_mensual WHERE chat = ? AND usuario = ?`).get(chat, usuario);
  return { delMes, puesto, total: suma.aura, ganados: suma.ganados, perdidos: suma.perdidos };
}

// The owners' numbers as ids, from config.toml as it writes them: with "+" and spaces, they're just the digits.
export const numerosDeOwners = () => (configuracion.owners || []).map((n) => String(n).replace(/[^0-9]/g, "")).filter(Boolean).map((d) => `${d}@s.whatsapp.net`);

// Does this identifier (lid or jid) belong to a bot owner? Owners are configured by phone number, but in groups
// participants arrive as @lid, so the owner's lid is resolved through the users table. For leaving an owner alone,
// where one too many is no harm: who has an owner's powers goes by the LID WhatsApp confirms (lib/identidad.js).
export function esOwner(id) {
  if (!id || typeof id !== "string") return false;
  for (const jid of numerosDeOwners()) {
    if (id === jid) return true;
    // Any row with the owner's number and this id: the owner may have several (an old one keyed by the number, from
    // before WhatsApp used LIDs, and the one with the LID), and taking just the first one stopped recognizing the LID.
    if (db.prepare(`SELECT 1 FROM users WHERE jid = ? AND lid = ?`).get(jid, id)) return true;
  }
  return false;
}

// Every id the owners may come under, at once, for checking many people (lib/inactivos.js): their numbers and the ids
// of every row with them, as esOwner looks one up.
export function idsDeOwners() {
  const ids = new Set();
  for (const jid of numerosDeOwners()) {
    ids.add(jid);
    for (const fila of db.prepare(`SELECT lid FROM users WHERE jid = ?`).all(jid)) ids.add(fila.lid);
  }
  return ids;
}

// ===================== UruCoins =====================

// a person's current balance in a group
export function getSaldoCoins(chat, usuario) {
  const row = db.prepare(`SELECT saldo FROM urucoins WHERE chat = ? AND usuario = ?`).get(chat, usuario);
  return row?.saldo || 0;
}

// moves coins (positive = earned, negative = spent) and logs it. Returns the new balance.
export function moverCoins(chat, usuario, cantidad, motivo) {
  const tx = db.transaction(() => {
    db.prepare(`INSERT OR IGNORE INTO urucoins (chat, usuario, saldo) VALUES (?, ?, 0)`).run(chat, usuario);
    db.prepare(`UPDATE urucoins SET saldo = saldo + ? WHERE chat = ? AND usuario = ?`).run(cantidad, chat, usuario);
    db.prepare(`INSERT INTO urucoins_log (chat, usuario, cantidad, motivo, fecha) VALUES (?, ?, ?, ?, ?)`).run(chat, usuario, cantidad, motivo, Date.now());
    return db.prepare(`SELECT saldo FROM urucoins WHERE chat = ? AND usuario = ?`).get(chat, usuario).saldo;
  });
  return tx();
}

export function ganarCoins(chat, usuario, cantidad, motivo) {
  if (!(cantidad > 0)) return getSaldoCoins(chat, usuario);
  return moverCoins(chat, usuario, cantidad, motivo);
}

// tries to spend; returns true if the balance covered it, false otherwise (and touches nothing)
export function gastarCoins(chat, usuario, cantidad, motivo) {
  if (!(cantidad > 0)) return false;
  const tx = db.transaction(() => {
    if (getSaldoCoins(chat, usuario) < cantidad) return false;
    moverCoins(chat, usuario, -cantidad, motivo);
    return true;
  });
  return tx();
}

// transfer between two people in the same group
export function transferirCoins(chat, de, para, cantidad) {
  const tx = db.transaction(() => {
    if (!gastarCoins(chat, de, cantidad, "regalo_enviado")) return false;
    ganarCoins(chat, para, cantidad, "regalo_recibido");
    return true;
  });
  return tx();
}

// When someone was last paid for a reason (ms), 0 if never: for a prize that goes once every so often.
export function ultimoCobro(chat, usuario, motivo) {
  return db.prepare(`SELECT MAX(fecha) AS fecha FROM urucoins_log WHERE chat = ? AND usuario = ? AND motivo = ? AND cantidad > 0`).get(chat, usuario, motivo)?.fecha || 0;
}

// total earned TODAY from reasons starting with a prefix (say "reaccion_") — for the daily cap
export function coinsGanadasHoy(chat, usuario, prefijoMotivo) {
  const inicioHoy = new Date();
  inicioHoy.setHours(0, 0, 0, 0);
  const row = db
    .prepare(`SELECT COALESCE(SUM(cantidad), 0) AS total FROM urucoins_log WHERE chat = ? AND usuario = ? AND cantidad > 0 AND motivo LIKE ? AND fecha >= ?`)
    .get(chat, usuario, `${prefijoMotivo}%`, inicioHoy.getTime());
  return row?.total || 0;
}

// how many movements with exactly that reason a person had TODAY (the hangman's prizes, for its daily cap)
export function movimientosHoy(chat, usuario, motivo) {
  const inicioHoy = new Date();
  inicioHoy.setHours(0, 0, 0, 0);
  return db.prepare(`SELECT COUNT(*) AS total FROM urucoins_log WHERE chat = ? AND usuario = ? AND motivo = ? AND fecha >= ?`).get(chat, usuario, motivo, inicioHoy.getTime())?.total || 0;
}

export function topCoins(chat, n = 5) {
  const sin = sinClaudia();
  return db.prepare(`SELECT usuario, saldo FROM urucoins WHERE chat = ? AND saldo > 0${sin.sql} ORDER BY saldo DESC LIMIT ?`).all(chat, ...sin.ids, n);
}

// a person's place in the group's balance ranking (1 = richest; ties share a place); null if they have no coins
export function puestoCoins(chat, usuario) {
  const saldo = getSaldoCoins(chat, usuario);
  if (saldo <= 0) return null;
  const sin = sinClaudia();
  return db.prepare(`SELECT COUNT(*) + 1 AS puesto FROM urucoins WHERE chat = ? AND saldo > ?${sin.sql}`).get(chat, saldo, ...sin.ids).puesto;
}

// how many movements with that reason a person has in the group (duels won = "duelo_premio", for instance)
export function contarMovimientos(chat, usuario, motivo) {
  return db.prepare(`SELECT COUNT(*) AS total FROM urucoins_log WHERE chat = ? AND usuario = ? AND motivo = ?`).get(chat, usuario, motivo)?.total || 0;
}

// how many entries a person sent for a hashtag in one week (for the prize cap)
export function contarEntradasUsuarioSemana(chat, hashtag, usuario, semana) {
  const row = db.prepare(`SELECT COUNT(*) AS total FROM hashtag_entries WHERE chat = ? AND hashtag = ? AND usuario = ? AND semana = ?`).get(chat, hashtag, usuario, semana);
  return row?.total || 0;
}

// add a reaction to the hashtag entry matching that message (if there is one)
export function sumarReaccionEntradaHashtag(chat, messageId, cantidad = 1) {
  if (!messageId) return false;
  const res = db.prepare(`UPDATE hashtag_entries SET reacciones = reacciones + ? WHERE chat = ? AND messageId = ?`).run(cantidad, chat, messageId);
  return res.changes > 0; // true if the message reacted to was a hashtag entry
}

// the most-reacted entry of a hashtag in one week (ties broken by arrival order)
export function entradaMasVotada(chat, hashtag, semana) {
  return db
    .prepare(`SELECT * FROM hashtag_entries WHERE chat = ? AND hashtag = ? AND semana = ? AND reacciones > 0 ORDER BY reacciones DESC, id ASC LIMIT 1`)
    .get(chat, hashtag, semana);
}

// closed periods (so winners are announced only once)
export function periodoCerrado(chat, tipo, periodo) {
  return !!db.prepare(`SELECT 1 FROM periodos_cerrados WHERE chat = ? AND tipo = ? AND periodo = ?`).get(chat, tipo, periodo);
}

export function marcarPeriodoCerrado(chat, tipo, periodo) {
  db.prepare(`INSERT OR IGNORE INTO periodos_cerrados (chat, tipo, periodo) VALUES (?, ?, ?)`).run(chat, tipo, periodo);
}

// Undoes marcarPeriodoCerrado, for an announcement marked before it went out whose send failed
// (lib/avisos-programados.js).
export function desmarcarPeriodoCerrado(chat, tipo, periodo) {
  db.prepare(`DELETE FROM periodos_cerrados WHERE chat = ? AND tipo = ? AND periodo = ?`).run(chat, tipo, periodo);
}

// The latest period of that type closed in a chat, or null. Weeks ("YYYY-MM-DD") and months ("YYYY-MM") sort as text.
export function ultimoPeriodoCerrado(chat, tipo) {
  return db.prepare(`SELECT MAX(periodo) AS periodo FROM periodos_cerrados WHERE chat = ? AND tipo = ?`).get(chat, tipo)?.periodo || null;
}

// ===================== Inventory (UruCoins shop) =====================

export function getItem(chat, usuario, item) {
  return db.prepare(`SELECT * FROM inventario WHERE chat = ? AND usuario = ? AND item = ?`).get(chat, usuario, item) || null;
}

export function getInventario(chat, usuario) {
  return db.prepare(`SELECT * FROM inventario WHERE chat = ? AND usuario = ? AND cantidad > 0 ORDER BY fecha ASC`).all(chat, usuario);
}

// adds units of an item (and optionally stores an extra value, like a streak's expiry)
export function agregarItem(chat, usuario, item, cantidad = 1, extra = null) {
  db.prepare(
    `INSERT INTO inventario (chat, usuario, item, cantidad, extra, fecha) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(chat, usuario, item) DO UPDATE SET cantidad = cantidad + excluded.cantidad, extra = COALESCE(excluded.extra, inventario.extra), fecha = excluded.fecha`,
  ).run(chat, usuario, item, cantidad, extra, Date.now());
}

// subtracts one unit; returns true if there was something to consume. At 0, the row is deleted.
export function consumirItem(chat, usuario, item) {
  const tx = db.transaction(() => {
    const row = getItem(chat, usuario, item);
    if (!row || row.cantidad <= 0) return false;
    if (row.cantidad === 1) db.prepare(`DELETE FROM inventario WHERE chat = ? AND usuario = ? AND item = ?`).run(chat, usuario, item);
    else db.prepare(`UPDATE inventario SET cantidad = cantidad - 1 WHERE chat = ? AND usuario = ? AND item = ?`).run(chat, usuario, item);
    return true;
  });
  return tx();
}

export function borrarItem(chat, usuario, item) {
  db.prepare(`DELETE FROM inventario WHERE chat = ? AND usuario = ? AND item = ?`).run(chat, usuario, item);
}

// ===================== Pendientes =====================

export function crearPendiente(chat, usuario, tipo, datos, ejecutarEn) {
  const res = db
    .prepare(`INSERT INTO pendientes (chat, usuario, tipo, datos, ejecutar_en, estado, creado) VALUES (?, ?, ?, ?, ?, 'pendiente', ?)`)
    .run(chat, usuario, tipo, JSON.stringify(datos), ejecutarEn, Date.now());
  return res.lastInsertRowid;
}

// is there already a pending item of this kind waiting for this person in this chat?
export function hayPendiente(chat, usuario, tipo) {
  return !!db.prepare(`SELECT 1 FROM pendientes WHERE chat = ? AND usuario = ? AND tipo = ? AND estado = 'pendiente'`).get(chat, usuario, tipo);
}

export function contarPendientesHoy(chat, tipo) {
  const inicioHoy = new Date();
  inicioHoy.setHours(0, 0, 0, 0);
  const row = db.prepare(`SELECT COUNT(*) AS total FROM pendientes WHERE chat = ? AND tipo = ? AND creado >= ?`).get(chat, tipo, inicioHoy.getTime());
  return row?.total || 0;
}

// the ones due to run; marks them as "running" in the same operation so they aren't repeated. One whose data can't be
// read is closed as failed, and the rest go on: left waiting, it threw on every pass, and nothing that was due ran, in
// any group.
export function tomarPendientesVencidos() {
  const tx = db.transaction(() => {
    const filas = db.prepare(`SELECT * FROM pendientes WHERE estado = 'pendiente' AND ejecutar_en <= ? ORDER BY ejecutar_en ASC`).all(Date.now());
    const marcar = db.prepare(`UPDATE pendientes SET estado = ? WHERE id = ?`);
    const tomadas = [];
    for (const f of filas) {
      let datos;
      try {
        datos = JSON.parse(f.datos || "{}");
      } catch {
        console.error(`[pendientes] #${f.id} (${f.tipo}) tiene datos que no se leen, lo dejo`);
        marcar.run("error", f.id);
        continue;
      }
      marcar.run("ejecutando", f.id);
      tomadas.push({ ...f, datos });
    }
    return tomadas;
  });
  return tx();
}

export function cerrarPendiente(id, estado = "hecho") {
  db.prepare(`UPDATE pendientes SET estado = ? WHERE id = ?`).run(estado, id);
}

// Back to waiting, to run at "ejecutarEn". "contarIntento" adds one to its failed attempts: a pass cut short by a
// disconnection doesn't count as one.
export function reprogramarPendiente(id, ejecutarEn, { contarIntento = true } = {}) {
  db.prepare(`UPDATE pendientes SET estado = 'pendiente', ejecutar_en = ?, intentos = COALESCE(intentos, 0) + ? WHERE id = ?`).run(ejecutarEn, contarIntento ? 1 : 0, id);
}

// ===================== A group whose bot was switched off (.claudia off), when it's back =====================
// What was going on when it went off goes on from where it was, as if the time off hadn't passed (lib/apagado.js): the
// deadlines still ahead then move on by the time off, and so do the pending ones that end something; the pending ones
// that were to start something while it was off are dropped, or they'd all come at once when it's back. Not a market's
// close, which is the match's or the event's own hour, nor a reminder, which goes out late.
export const PLAZOS_QUE_SE_CORREN = [
  ["laburos_escenas", "vence"], // a payday scene's answer
  ["changas", "vence"],
  ["bolsa_changas", "vence"], // a one-day job
  ["espias_misiones", "vence"],
  ["encargos", "vence"],
  ["pueblo_eventos", "hasta"], // a town's event of several days
  ["elecciones", "cierra_inscripcion"],
  ["elecciones", "cierra_votacion"],
  ["elecciones_juicios", "hasta"], // a juicio político's signatures
  ["servicios", "vence"],
  ["banco", "presion_hasta"],
  ["banco", "rebote_hasta"],
  ["banco_depositos", "vence"],
  ["banco_prestamos", "proxima"], // a loan's next instalment
  ["banco_clientes", "hasta"], // a client's standing
  ["banco_remates", "cierra"],
];
// The columns that say until when and don't move: a market closes at its match's or event's hour; the rest isn't a
// deadline of the group's (Claudia's glances and silences, a couple's anger, a diary's stretch, when an event began,
// the week a group's backup goes out by private, whatever the bot is doing in the group).
export const PLAZOS_QUE_NO_SE_CORREN = [
  ["backups_semanales", "proximo"],
  ["mercados", "cierra_en"],
  ["iniciativa_estado", "proximoVistazo"],
  ["iniciativa_estado", "silencioHasta"],
  ["parejas", "enojo_hasta"],
  ["exparejas", "hasta"],
  ["diario_grupo", "hasta"],
];
export const PENDIENTES_QUE_TERMINAN = ["escena_laburo", "changa_vence", "bolsa_changa_vence", "espia_vence", "encargo_vence", "pueblo_evento_fin", "servicio_vence", "banco_remate"];
export const PENDIENTES_QUE_EMPIEZAN = ["trivia_relampago", "changa_grupal", "espia_sobre", "encargo_urgente", "pueblo_evento", "robo_auto", "reintento_descarga"];
export const PENDIENTES_A_SU_HORA = ["recordatorio", "cerrar_mercado", "anular_mercado"];

// From "desde" (when it went off) to "ahora". The time since a post's last news and since it was asked about leave the
// time off out, so nobody is asked nor has a post taken down for the days nobody could answer; .inactivos counts it as a
// closed stretch (cierres_grupo); and a streak alive when it went off ("antesDeApagar": its last day was that day or
// the one before) goes on from the day before it came back ("ayerDeVuelta"), when that's a later day. Returns how many
// pending ones moved and how many were dropped.
// "esquema": the database the group's rows are in. The bot's own, but for a group's backup read into one of its own
// and attached (lib/restaurar-en-otro.js), whose rows are moved on there before any of them is loaded.
export function correrPlazosDelGrupo(chat, desde, ahora, { antesDeApagar = null, ayerDeVuelta = null, esquema = "main" } = {}) {
  const ms = Math.max(0, ahora - desde);
  const tipos = (lista) => lista.map((t) => `'${t}'`).join(", ");
  const de = (tabla) => `${esquema}.${tabla}`;
  return db.transaction(() => {
    for (const [tabla, columna] of PLAZOS_QUE_SE_CORREN) db.prepare(`UPDATE ${de(tabla)} SET ${columna} = ${columna} + ? WHERE chat = ? AND ${columna} > ?`).run(ms, chat, desde);
    const corridos = db.prepare(`UPDATE ${de("pendientes")} SET ejecutar_en = ejecutar_en + ? WHERE chat = ? AND estado = 'pendiente' AND ejecutar_en > ? AND tipo IN (${tipos(PENDIENTES_QUE_TERMINAN)})`).run(ms, chat, desde).changes;
    const cancelados = db.prepare(`UPDATE ${de("pendientes")} SET estado = 'cancelado' WHERE chat = ? AND estado = 'pendiente' AND ejecutar_en <= ? AND tipo IN (${tipos(PENDIENTES_QUE_EMPIEZAN)})`).run(chat, ahora).changes;
    db.prepare(`UPDATE ${de("publicaciones")} SET actualizada = actualizada + ? WHERE chat = ? AND estado IN ${ESTADOS_VIGENTES}`).run(ms, chat);
    db.prepare(`UPDATE ${de("publicaciones")} SET aviso = aviso + ? WHERE chat = ? AND estado IN ${ESTADOS_VIGENTES} AND aviso > 0`).run(ms, chat);
    if (ms > 0) db.prepare(`INSERT INTO ${de("cierres_grupo")} (chat, desde, hasta) VALUES (?, ?, ?)`).run(chat, desde, ahora);
    if (antesDeApagar && ayerDeVuelta) db.prepare(`UPDATE ${de("rachas")} SET ultimoDia = ? WHERE chat = ? AND ultimoDia >= ? AND ultimoDia < ?`).run(ayerDeVuelta, chat, antesDeApagar, ayerDeVuelta);
    return { corridos, cancelados };
  })();
}

// The other way round, for rows about to go into a group the bot has been off in since before their deadlines stopped
// counting (a backup's, lib/restaurar-en-otro.js): every deadline "ms" earlier, the ones that had run out too, and each
// streak's last day "dias" days earlier. Each is then as far from when the bot went off there as it was from when it
// stopped counting, so that correrPlazosDelGrupo, once the bot is back there, moves on the ones that were still ahead
// and only those. None is left at zero or below, which most of these columns read as having none.
export function atrasarPlazosDelGrupo(chat, ms, { dias = 0, esquema = "main" } = {}) {
  const de = (tabla) => `${esquema}.${tabla}`;
  db.transaction(() => {
    for (const [tabla, columna] of PLAZOS_QUE_SE_CORREN) db.prepare(`UPDATE ${de(tabla)} SET ${columna} = MAX(1, ${columna} - ?) WHERE chat = ? AND ${columna} > 0`).run(ms, chat);
    const terminan = PENDIENTES_QUE_TERMINAN.map((t) => `'${t}'`).join(", ");
    db.prepare(`UPDATE ${de("pendientes")} SET ejecutar_en = MAX(1, ejecutar_en - ?) WHERE chat = ? AND estado = 'pendiente' AND ejecutar_en > 0 AND tipo IN (${terminan})`).run(ms, chat);
    if (dias > 0) db.prepare(`UPDATE ${de("rachas")} SET ultimoDia = date(ultimoDia, ?) WHERE chat = ? AND date(ultimoDia) IS ultimoDia`).run(`-${dias} days`, chat);
  })();
}

// if the bot went down mid-run, those stay "running" forever: they go back to pending on startup
export function recuperarPendientesColgados() {
  return db.prepare(`UPDATE pendientes SET estado = 'pendiente' WHERE estado = 'ejecutando'`).run().changes;
}

// ===================== Casino and lottery =====================

// total SPENT today on reasons starting with a prefix (say "casino_") — for the daily betting cap
export function coinsGastadasHoy(chat, usuario, prefijoMotivo) {
  const inicioHoy = new Date();
  inicioHoy.setHours(0, 0, 0, 0);
  const row = db
    .prepare(`SELECT COALESCE(SUM(-cantidad), 0) AS total FROM urucoins_log WHERE chat = ? AND usuario = ? AND cantidad < 0 AND motivo LIKE ? AND fecha >= ?`)
    .get(chat, usuario, `${prefijoMotivo}%`, inicioHoy.getTime());
  return row?.total || 0;
}

export function agregarBoletosLoteria(chat, semana, usuario, cantidad) {
  db.prepare(
    `INSERT INTO loteria_boletos (chat, semana, usuario, cantidad, fecha) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(chat, semana, usuario) DO UPDATE SET cantidad = cantidad + excluded.cantidad, fecha = excluded.fecha`,
  ).run(chat, semana, usuario, cantidad, Date.now());
}

// a week's tickets in a chat, in purchase order
export function boletosLoteria(chat, semana) {
  return db.prepare(`SELECT usuario, cantidad FROM loteria_boletos WHERE chat = ? AND semana = ? ORDER BY fecha ASC`).all(chat, semana);
}

export function boletosLoteriaDe(chat, semana, usuario) {
  return db.prepare(`SELECT cantidad FROM loteria_boletos WHERE chat = ? AND semana = ? AND usuario = ?`).get(chat, semana, usuario)?.cantidad || 0;
}

// ===================== Betting markets =====================

function parsearMercado(row) {
  if (!row) return null;
  try {
    row.opciones = JSON.parse(row.opciones || "[]");
  } catch {
    row.opciones = [];
  }
  return row;
}

// partido and tipo for a market on a match the bot follows (lib/partidos.js), null otherwise.
export function crearMercado(chat, titulo, opciones, cierraEn, creadoPor, { partido = null, tipo = null } = {}) {
  const res = db
    .prepare(`INSERT INTO mercados (chat, titulo, opciones, cierra_en, estado, creado_por, creado, partido, tipo) VALUES (?, ?, ?, ?, 'abierto', ?, ?, ?, ?)`)
    .run(chat, titulo, JSON.stringify(opciones), cierraEn, creadoPor, Date.now(), partido, tipo);
  return Number(res.lastInsertRowid);
}

export function getMercado(id) {
  return parsearMercado(db.prepare(`SELECT * FROM mercados WHERE id = ?`).get(id));
}

export function mercadosDeChat(chat, estados = ["abierto", "cerrado"]) {
  const marcas = estados.map(() => "?").join(", ");
  return db.prepare(`SELECT * FROM mercados WHERE chat = ? AND estado IN (${marcas}) ORDER BY cierra_en ASC`).all(chat, ...estados).map(parsearMercado);
}

export function actualizarMercado(id, data) {
  return updateRow("mercados", "id", id, data);
}

export function apuestaEnMercado(mercadoId, usuario) {
  return db.prepare(`SELECT * FROM apuestas_mercado WHERE mercado_id = ? AND usuario = ?`).get(mercadoId, usuario) || null;
}

// one bet per person and market; betting the same option again adds to it
export function apostarEnMercado(mercadoId, usuario, opcion, cantidad) {
  db.prepare(
    `INSERT INTO apuestas_mercado (mercado_id, usuario, opcion, cantidad, fecha) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(mercado_id, usuario) DO UPDATE SET cantidad = cantidad + excluded.cantidad, fecha = excluded.fecha`,
  ).run(mercadoId, usuario, opcion, cantidad, Date.now());
}

export function apuestasDeMercado(mercadoId) {
  return db.prepare(`SELECT * FROM apuestas_mercado WHERE mercado_id = ? ORDER BY fecha ASC`).all(mercadoId);
}

export function guardarMensajeMercado(chat, mensajeId, mercadoId) {
  if (!mensajeId) return;
  db.prepare(`INSERT OR IGNORE INTO mensajes_mercado (chat, mensaje_id, mercado_id) SELECT chat, ?, id FROM mercados WHERE chat = ? AND id = ?`).run(mensajeId, chat, mercadoId);
}

export function mercadoDelMensaje(chat, mensajeId) {
  if (!mensajeId) return null;
  return parsearMercado(db.prepare(`SELECT m.* FROM mercados m JOIN mensajes_mercado a ON a.mercado_id = m.id AND a.chat = m.chat WHERE a.chat = ? AND a.mensaje_id = ?`).get(chat, mensajeId));
}

// The markets on a match in a group, of a kind ("90" or "pasa"), whatever their state: one annulled with its match
// still linked counts, so the bot doesn't open it again.
export function mercadosDelPartido(chat, partido, tipo) {
  return db.prepare(`SELECT * FROM mercados WHERE chat = ? AND partido = ? AND tipo = ? ORDER BY id ASC`).all(chat, partido, tipo).map(parsearMercado);
}

// The markets on a match that are still waiting for its result, in every group.
export function mercadosConPartidoPendientes() {
  return db.prepare(`SELECT * FROM mercados WHERE partido IS NOT NULL AND estado IN ('abierto', 'cerrado') ORDER BY id ASC`).all().map(parsearMercado);
}

// The open markets whose bets close after "desde" and by "hasta", in every group, that haven't had their last call
// (lib/ultimo-llamado.js).
export function mercadosPorCerrar(desde, hasta) {
  return db.prepare(`SELECT * FROM mercados WHERE estado = 'abierto' AND recordado = 0 AND cierra_en > ? AND cierra_en <= ? ORDER BY chat ASC, cierra_en ASC, id ASC`).all(desde, hasta).map(parsearMercado);
}

// ===================== Matches the bot follows (lib/partidos.js) =====================

function parsearPartido(row) {
  if (!row) return null;
  try {
    row.resultado = row.resultado ? JSON.parse(row.resultado) : null;
  } catch {
    row.resultado = null;
  }
  return row;
}

// Stores a match as the source gives it, by its clave: a new one gets the next number, a known one keeps its own and
// takes what changed. Returns its id.
export function guardarPartido(p, ahora = Date.now()) {
  const fila = {
    competencia: p.competencia,
    fase: p.fase || "",
    vuelta: p.vuelta || 0,
    local: p.local,
    visitante: p.visitante,
    local_id: String(p.localId),
    visitante_id: String(p.visitanteId),
    inicio: p.inicio,
    estado: p.estado,
    detalle: p.detalle || "",
    resultado: p.resultado ? JSON.stringify(p.resultado) : "",
    actualizado: ahora,
  };
  const previo = db.prepare(`SELECT id FROM partidos WHERE clave = ?`).get(p.clave);
  if (previo) {
    updateRow("partidos", "id", previo.id, fila);
    return previo.id;
  }
  const columnas = ["clave", ...Object.keys(fila)];
  const res = db.prepare(`INSERT INTO partidos (${columnas.join(", ")}) VALUES (${columnas.map(() => "?").join(", ")})`).run(p.clave, ...Object.values(fila));
  return Number(res.lastInsertRowid);
}

export function actualizarPartido(id, data) {
  return updateRow("partidos", "id", id, data.resultado !== undefined && typeof data.resultado !== "string" ? { ...data, resultado: data.resultado ? JSON.stringify(data.resultado) : "" } : data);
}

export function getPartido(id) {
  return parsearPartido(db.prepare(`SELECT * FROM partidos WHERE id = ?`).get(id));
}

// The matches that start between two moments, the earliest first.
export function partidosEntre(desde, hasta) {
  return db.prepare(`SELECT * FROM partidos WHERE inicio >= ? AND inicio < ? ORDER BY inicio ASC, id ASC`).all(desde, hasta).map(parsearPartido);
}

// The teams that played or will play a competition, among the matches stored: the Uruguayan clubs, for uru.1.
export function equiposDe(competencia) {
  const filas = db.prepare(`SELECT local_id, visitante_id FROM partidos WHERE competencia = ?`).all(competencia);
  return new Set(filas.flatMap((f) => [f.local_id, f.visitante_id]));
}

// What's older than a moment goes, unless a market still waits for it.
export function borrarPartidosViejos(antesDe) {
  return db.prepare(`DELETE FROM partidos WHERE inicio < ? AND id NOT IN (SELECT partido FROM mercados WHERE partido IS NOT NULL AND estado IN ('abierto', 'cerrado'))`).run(antesDe).changes;
}

// The groups and their switches, for the markets the bot opens on its own: every group it has a row for.
export function gruposParaMercados() {
  return db.prepare(`SELECT * FROM chats WHERE remoteJid LIKE '%@g.us'`).all();
}

// ===================== Pending work: queries for reminders and .estado =====================

export function pendientesDeUsuario(usuario, tipo) {
  return db
    .prepare(`SELECT * FROM pendientes WHERE usuario = ? AND tipo = ? AND estado = 'pendiente' ORDER BY ejecutar_en ASC`)
    .all(usuario, tipo)
    .map((f) => ({ ...f, datos: JSON.parse(f.datos || "{}") }));
}

// cancels one of your own pending items; true if it existed and was pending
export function cancelarPendiente(id, usuario, tipo) {
  return db.prepare(`UPDATE pendientes SET estado = 'cancelado' WHERE id = ? AND usuario = ? AND tipo = ? AND estado = 'pendiente'`).run(id, usuario, tipo).changes > 0;
}

export function contarPendientesPorTipo() {
  return db.prepare(`SELECT tipo, COUNT(*) AS total FROM pendientes WHERE estado = 'pendiente' GROUP BY tipo ORDER BY total DESC`).all();
}

// ===================== Birthdays =====================

// The year is null on the ones noted before .cumple asked for it (database-schema.js).
export function setCumple(chat, usuario, dia, mes, anio = null) {
  db.prepare(
    `INSERT INTO cumpleanos (chat, usuario, dia, mes, anio, fecha) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(chat, usuario) DO UPDATE SET dia = excluded.dia, mes = excluded.mes, anio = excluded.anio, fecha = excluded.fecha`,
  ).run(chat, usuario, dia, mes, anio, Date.now());
}

export function getCumple(chat, usuario) {
  return db.prepare(`SELECT dia, mes, anio FROM cumpleanos WHERE chat = ? AND usuario = ?`).get(chat, usuario) || null;
}

export function borrarCumple(chat, usuario) {
  return db.prepare(`DELETE FROM cumpleanos WHERE chat = ? AND usuario = ?`).run(chat, usuario).changes > 0;
}

export function cumplesDeChat(chat) {
  return db.prepare(`SELECT usuario, dia, mes, anio FROM cumpleanos WHERE chat = ? ORDER BY mes ASC, dia ASC`).all(chat);
}

export function cumplesDeHoy(dia, mes) {
  return db.prepare(`SELECT chat, usuario, dia, mes, anio FROM cumpleanos WHERE dia = ? AND mes = ?`).all(dia, mes);
}

// ===================== Activity: daily streak, daily question, recap =====================

// adds a message to the day's counter and returns the running total
export function sumarMensajeDiario(chat, usuario, fecha) {
  db.prepare(`INSERT INTO actividad_diaria (chat, usuario, fecha, mensajes) VALUES (?, ?, ?, 1) ON CONFLICT(chat, usuario, fecha) DO UPDATE SET mensajes = mensajes + 1`).run(chat, usuario, fecha);
  return db.prepare(`SELECT mensajes FROM actividad_diaria WHERE chat = ? AND usuario = ? AND fecha = ?`).get(chat, usuario, fecha)?.mensajes || 0;
}

// a person's first day with recorded activity in a group ("YYYY-MM-DD"), or null
export function primeraActividad(chat, usuario) {
  return db.prepare(`SELECT MIN(fecha) AS fecha FROM actividad_diaria WHERE chat = ? AND usuario = ?`).get(chat, usuario)?.fecha || null;
}

export function topMensajesEntre(chat, fechas, n = 3) {
  if (!fechas.length) return [];
  const marcas = fechas.map(() => "?").join(", ");
  return db.prepare(`SELECT usuario, SUM(mensajes) AS total FROM actividad_diaria WHERE chat = ? AND fecha IN (${marcas}) GROUP BY usuario ORDER BY total DESC LIMIT ?`).all(chat, ...fechas, n);
}

export function totalMensajesEntre(chat, fechas) {
  if (!fechas.length) return 0;
  const marcas = fechas.map(() => "?").join(", ");
  return db.prepare(`SELECT COALESCE(SUM(mensajes), 0) AS total FROM actividad_diaria WHERE chat = ? AND fecha IN (${marcas})`).get(chat, ...fechas)?.total || 0;
}

// ---------- group activity by hour ----------
export function sumarMensajeHora(chat, fecha, hora) {
  db.prepare(`INSERT INTO actividad_horaria (chat, fecha, hora, mensajes) VALUES (?, ?, ?, 1) ON CONFLICT(chat, fecha, hora) DO UPDATE SET mensajes = mensajes + 1`).run(chat, fecha, hora);
}

// Totals per hour (0-23) across the given days.
export function mensajesPorHora(chat, fechas) {
  if (!fechas.length) return [];
  const marcas = fechas.map(() => "?").join(", ");
  return db.prepare(`SELECT hora, SUM(mensajes) AS total FROM actividad_horaria WHERE chat = ? AND fecha IN (${marcas}) GROUP BY hora ORDER BY hora`).all(chat, ...fechas);
}

// Totals per day, for the same set of days.
export function mensajesPorDia(chat, fechas) {
  if (!fechas.length) return [];
  const marcas = fechas.map(() => "?").join(", ");
  return db.prepare(`SELECT fecha, SUM(mensajes) AS total FROM actividad_horaria WHERE chat = ? AND fecha IN (${marcas}) GROUP BY fecha ORDER BY fecha`).all(chat, ...fechas);
}

// Totals per day of every group together, for the same set of days: how much is written where the bot is, with
// nothing of where (lib/colmena-uso.js).
export function mensajesDeGruposPorDia(fechas) {
  if (!fechas.length) return [];
  const marcas = fechas.map(() => "?").join(", ");
  return db.prepare(`SELECT fecha, SUM(mensajes) AS total FROM actividad_horaria WHERE fecha IN (${marcas}) GROUP BY fecha ORDER BY fecha`).all(...fechas);
}

// What each group wrote on those days ("YYYY-MM-DD"), as .actividad counts it: [{ chat, total }].
export function mensajesPorGrupo(fechas) {
  if (!fechas.length) return [];
  const marcas = fechas.map(() => "?").join(", ");
  return db.prepare(`SELECT chat, SUM(mensajes) AS total FROM actividad_horaria WHERE fecha IN (${marcas}) GROUP BY chat`).all(...fechas);
}

// How much the group wrote after an hour of a day ("YYYY-MM-DD", 0-23), that hour left out: the count is kept by the
// hour, and what was written earlier in it isn't "after".
export function mensajesDespuesDe(chat, fecha, hora) {
  return db.prepare(`SELECT COALESCE(SUM(mensajes), 0) AS total FROM actividad_horaria WHERE chat = ? AND (fecha > ? OR (fecha = ? AND hora > ?))`).get(chat, fecha, fecha, hora).total;
}

// Whether the bot counted any message in this group on a day after "desde" and before "hasta" ("YYYY-MM-DD", both
// left out): the daily streak goes on over the days it didn't (lib/actividad.js).
export function huboActividadEntre(chat, desde, hasta) {
  return Boolean(db.prepare(`SELECT 1 FROM actividad_horaria WHERE chat = ? AND fecha > ? AND fecha < ? LIMIT 1`).get(chat, desde, hasta));
}

// The first day the bot counted a message in this group, or null if it never did.
export function primerDiaActividadHoraria(chat) {
  return db.prepare(`SELECT MIN(fecha) AS fecha FROM actividad_horaria WHERE chat = ?`).get(chat)?.fecha || null;
}

// Drops the hourly detail older than a date, in every group. Returns how many rows went.
export function podarActividadHoraria(antesDe) {
  return db.prepare(`DELETE FROM actividad_horaria WHERE fecha < ?`).run(antesDe).changes;
}

// ---------- presence, for .inactivos (presencia_grupo) ----------
const marcasDe = (ids) => ids.map(() => "?").join(", ");

// Since when the bot keeps track of a group (presencia_inicio): the first message or join noted there, kept.
const marcarInicioPresencia = (chat, cuando) => db.prepare(`INSERT OR IGNORE INTO presencia_inicio (chat, desde) VALUES (?, ?)`).run(chat, cuando);

// In ms, 0 if it hasn't noted anything there yet.
export function inicioPresencia(chat) {
  return db.prepare(`SELECT desde FROM presencia_inicio WHERE chat = ?`).get(chat)?.desde || 0;
}

// The bot itself came into the group or left it: what it noted before doesn't cover the time it wasn't there, and the
// next message starts the count again. The warnings it gave before don't stand either (whoever it warned may have
// written meanwhile: they weren't tagged again, and coming back weeks later paid the prize), nor the closings it noted.
export function reiniciarPresencia(chat) {
  db.transaction(() => {
    db.prepare(`DELETE FROM presencia_inicio WHERE chat = ?`).run(chat);
    db.prepare(`UPDATE presencia_grupo SET avisado = NULL, aviso_de = NULL WHERE chat = ? AND avisado IS NOT NULL`).run(chat);
    db.prepare(`DELETE FROM cierres_grupo WHERE chat = ?`).run(chat);
  })();
}

// A group closed (only the admins write) or opened at `cuando`: it starts a stretch in cierres_grupo, or ends the one
// going on. Seen twice (the group's notice and the bot's own .g, say), the second changes nothing, and so does a notice
// from before the last change on record, repeated or out of order: an old opening during a later closing ended that
// closing as it began, and an old closing after the group opened started one that ran until someone looked. One that
// came late but fits moves the change back to when it happened: the copy of the group the bot asked for
// (lib/cache-grupos.js) may have told it first.
export function anotarCierreGrupo(chat, cerrado, cuando = Date.now()) {
  const enCurso = db.prepare(`SELECT rowid, desde FROM cierres_grupo WHERE chat = ? AND hasta IS NULL`).get(chat);
  const ultimo = db.prepare(`SELECT rowid, desde, hasta FROM cierres_grupo WHERE chat = ? AND hasta IS NOT NULL ORDER BY hasta DESC LIMIT 1`).get(chat);
  const abrio = ultimo?.hasta ?? -Infinity;
  if (cerrado && !enCurso && cuando >= abrio) db.prepare(`INSERT INTO cierres_grupo (chat, desde) VALUES (?, ?)`).run(chat, cuando);
  if (cerrado && enCurso && cuando < enCurso.desde && cuando >= abrio) db.prepare(`UPDATE cierres_grupo SET desde = ? WHERE rowid = ?`).run(cuando, enCurso.rowid);
  if (!cerrado && enCurso && cuando >= enCurso.desde) db.prepare(`UPDATE cierres_grupo SET hasta = ? WHERE rowid = ?`).run(cuando, enCurso.rowid);
  if (!cerrado && !enCurso && ultimo && cuando >= ultimo.desde && cuando < ultimo.hasta) db.prepare(`UPDATE cierres_grupo SET hasta = ? WHERE rowid = ?`).run(cuando, ultimo.rowid);
}

// When a group was closed, oldest first: { desde, hasta } in ms, hasta null while it still is.
export function cierresGrupo(chat) {
  return db.prepare(`SELECT desde, hasta FROM cierres_grupo WHERE chat = ? ORDER BY desde`).all(chat);
}

// Someone came into a group, under each of their ids. Coming back is a fresh start: a warning from before they left
// doesn't carry over.
export function registrarIngresoGrupo(chat, ids, cuando = Date.now()) {
  const st = db.prepare(`INSERT INTO presencia_grupo (chat, usuario, ingreso) VALUES (?, ?, ?) ON CONFLICT(chat, usuario) DO UPDATE SET ingreso = excluded.ingreso, avisado = NULL, aviso_de = NULL`);
  for (const id of ids) st.run(chat, id, cuando);
  marcarInicioPresencia(chat, cuando);
}

// A message from someone: it's stamped on the ids it came with (sellar; the first one, failing that) and lifts the
// warning from all of them. Returns the warning of theirs that stood (avisoSuyo), or null: who comes back after
// .inactivos is spared, and paid once (better-sqlite3 runs this whole, so two messages at once can't both find the
// warning). It's { avisado, de }: when they had been warned, and the numbers the ones passed on from a number came
// from (avisoPasado), where a return paid to that number is (lib/inactivos.js).
// A warning from before their last message doesn't count, and goes all the same: it went out while they were writing,
// and they had answered it already. Nor does one from before they last came in, under an id the join didn't bring
// (the LID the database guesses for a number): coming back is a fresh start, and whoever had just come in with the
// number of someone warned was paid a "Volvió" for it. So does one under their number that went out with someone
// else's LID: it was the number's previous owner's, and when the bot hadn't seen the number change hands, the next
// owner's first message was a "Volvió", with the prize, for it. The stamp only moves forward: a message that arrives
// late, with the time it was sent, doesn't take back a newer one.
export function registrarMensajeGrupo(chat, ids, cuando = Date.now(), sellar = ids.slice(0, 1)) {
  if (!ids.length) return null;
  const filas = db.prepare(`SELECT usuario, ingreso, ultimo_mensaje, avisado, aviso_de FROM presencia_grupo WHERE chat = ? AND usuario IN (${marcasDe(ids)})`).all(chat, ...ids);
  const lids = ids.filter((id) => id.endsWith("@lid"));
  const suyos = filas.filter((f) => f.avisado && avisoSuyo(f, lids));
  const avisado = Math.max(0, ...suyos.map((f) => f.avisado));
  const ultimo = Math.max(0, ...filas.map((f) => Math.max(f.ultimo_mensaje || 0, f.ingreso || 0)));
  if (filas.some((f) => f.avisado)) quitarAvisoInactivo(chat, ids);
  const st = db.prepare(`INSERT INTO presencia_grupo (chat, usuario, ultimo_mensaje) VALUES (?, ?, ?) ON CONFLICT(chat, usuario) DO UPDATE SET ultimo_mensaje = MAX(COALESCE(ultimo_mensaje, 0), excluded.ultimo_mensaje)`);
  for (const id of sellar) st.run(chat, id, cuando);
  marcarInicioPresencia(chat, cuando);
  return avisado > ultimo ? { avisado, de: suyos.filter(avisoPasado).map((f) => f.aviso_de) } : null;
}

// Whether a warning in presencia_grupo is the person's, given their LIDs: under a LID, always. Under a number, when it
// went there alone (aviso_de "": the bot knew no LID for it), or when the bot knows no LID of theirs to tell. One that
// went out with a LID (aviso_de) is that LID's, whose own row has it too; one from before aviso_de (null) may be the
// number's previous owner's, as a warning goes under every id and the bot doesn't always see a number change hands
// (seguirALaPersona).
export const avisoSuyo = (fila, lids) => fila.usuario.endsWith("@lid") || !lids.length || fila.aviso_de === "";

// Whether a warning under a LID came from a number, which it's marked with (pasarPresencia): it pays the "Volvió" of
// whoever writes, but doesn't stand for .inactivos nor .k inactivos. Given under a LID, a warning has no aviso_de.
export const avisoPasado = (fila) => fila.usuario.endsWith("@lid") && Boolean(fila.aviso_de);

// The warning of .inactivos. Whoever has one standing isn't warned again (lib/inactivos.js), so what's here is a first
// one, or one that no longer stands (from before the person last wrote, or before the bot came back into the group),
// and it's written over. It used to keep the first date always: whoever was tagged again could be removed that minute.
// Under a number it notes whose it is (aviso_de): the LID it went along with, or "" when there was none (avisoSuyo).
export function marcarAvisoInactivo(chat, ids, cuando = Date.now()) {
  const lid = ids.find((id) => id.endsWith("@lid")) ?? "";
  const st = db.prepare(`INSERT INTO presencia_grupo (chat, usuario, avisado, aviso_de) VALUES (?, ?, ?, ?) ON CONFLICT(chat, usuario) DO UPDATE SET avisado = excluded.avisado, aviso_de = excluded.aviso_de`);
  for (const id of ids) st.run(chat, id, cuando, id.endsWith("@lid") ? null : lid);
}

export function quitarAvisoInactivo(chat, ids) {
  if (!ids.length) return;
  db.prepare(`UPDATE presencia_grupo SET avisado = NULL, aviso_de = NULL WHERE chat = ? AND usuario IN (${marcasDe(ids)})`).run(chat, ...ids);
}

export function presenciaDelGrupo(chat) {
  return db.prepare(`SELECT usuario, ingreso, ultimo_mensaje, avisado, aviso_de FROM presencia_grupo WHERE chat = ?`).all(chat);
}

// Each person's last day with conversation in a group ("YYYY-MM-DD"): what's known of before presencia_grupo.
export function ultimoDiaConversacion(chat) {
  return db.prepare(`SELECT usuario, MAX(fecha) AS fecha FROM actividad_diaria WHERE chat = ? AND mensajes > 0 GROUP BY usuario`).all(chat);
}

// ---------- what the bot itself sends ----------
export function sumarEnvioBot(chat, fecha, hora, tipo) {
  db.prepare(`INSERT INTO envios_bot (chat, fecha, hora, tipo, mensajes) VALUES (?, ?, ?, ?, 1) ON CONFLICT(chat, fecha, hora, tipo) DO UPDATE SET mensajes = mensajes + 1`).run(chat, fecha, hora, tipo);
}

// Totals over the given days, grouped by one column. With a chat, only that one; with null, every chat together.
const AGRUPABLES_ENVIOS = new Set(["hora", "fecha", "chat", "tipo"]);
function enviosBotPor(columna, chat, fechas) {
  if (!AGRUPABLES_ENVIOS.has(columna) || !fechas.length) return [];
  const marcas = fechas.map(() => "?").join(", ");
  const filtro = chat ? "chat = ? AND " : "";
  return db.prepare(`SELECT ${columna}, SUM(mensajes) AS total FROM envios_bot WHERE ${filtro}fecha IN (${marcas}) GROUP BY ${columna} ORDER BY total DESC`).all(...(chat ? [chat] : []), ...fechas);
}
export const enviosBotPorHora = (chat, fechas) => enviosBotPor("hora", chat, fechas);
export const enviosBotPorDia = (chat, fechas) => enviosBotPor("fecha", chat, fechas);
export const enviosBotPorTipo = (chat, fechas) => enviosBotPor("tipo", chat, fechas);
export const enviosBotPorChat = (fechas) => enviosBotPor("chat", null, fechas);

// What the bot sent on each of the given days, by kind, every chat together: [{ fecha, tipo, total }].
export function enviosBotPorDiaYTipo(fechas) {
  if (!fechas.length) return [];
  const marcas = fechas.map(() => "?").join(", ");
  return db.prepare(`SELECT fecha, tipo, SUM(mensajes) AS total FROM envios_bot WHERE fecha IN (${marcas}) GROUP BY fecha, tipo ORDER BY fecha, tipo`).all(...fechas);
}

// The first day anything was counted (in a chat, or anywhere with null), or null.
export function primerDiaEnviosBot(chat = null) {
  const fila = chat ? db.prepare(`SELECT MIN(fecha) AS fecha FROM envios_bot WHERE chat = ?`).get(chat) : db.prepare(`SELECT MIN(fecha) AS fecha FROM envios_bot`).get();
  return fila?.fecha || null;
}

export function podarEnviosBot(antesDe) {
  return db.prepare(`DELETE FROM envios_bot WHERE fecha < ?`).run(antesDe).changes;
}

// The most messages the bot sent in one hour of the given days, every chat together, reactions and deletions aside.
export function mayorHoraDeEnvios(fechas) {
  if (!fechas.length) return 0;
  const marcas = fechas.map(() => "?").join(", ");
  return db.prepare(`SELECT SUM(mensajes) AS total FROM envios_bot WHERE fecha IN (${marcas}) AND tipo NOT IN ('reaccion', 'borrado') GROUP BY fecha, hora ORDER BY total DESC LIMIT 1`).get(...fechas)?.total || 0;
}

// ---------- the stretches connected to WhatsApp (lib/salud.js) ----------
export const abrirTramo = (ahora) => db.prepare(`INSERT INTO conexion_tramos (desde, hasta) VALUES (?, ?)`).run(ahora, ahora).lastInsertRowid;
export const estirarTramo = (id, ahora) => db.prepare(`UPDATE conexion_tramos SET hasta = ? WHERE id = ?`).run(ahora, id);
export const cerrarTramo = (id, hasta, fin) => db.prepare(`UPDATE conexion_tramos SET hasta = ?, fin = ? WHERE id = ?`).run(hasta, fin, id);
export const ultimoTramo = () => db.prepare(`SELECT id, desde, hasta, fin FROM conexion_tramos ORDER BY id DESC LIMIT 1`).get() || null;
// The stretches that reach past a moment, in order, each with when the very first one began (primero).
export const tramosDesde = (limite) => db.prepare(`SELECT id, desde, hasta, fin, (SELECT MIN(desde) FROM conexion_tramos) AS primero FROM conexion_tramos WHERE hasta >= ? ORDER BY id`).all(limite);
export const anotarRechazo = (cuando, codigo) => db.prepare(`INSERT INTO conexion_rechazos (cuando, codigo) VALUES (?, ?)`).run(cuando, codigo);
export const rechazosDesde = (limite) => db.prepare(`SELECT cuando, codigo FROM conexion_rechazos WHERE cuando >= ? ORDER BY cuando`).all(limite);
export function podarConexion(antesDe) {
  db.prepare(`DELETE FROM conexion_tramos WHERE hasta < ?`).run(antesDe);
  db.prepare(`DELETE FROM conexion_rechazos WHERE cuando < ?`).run(antesDe);
}

// ---------- the resends the bot couldn't make (lib/reenvios.js) ----------
// Why one was missing is one of these columns, and nothing else: it goes into the SQL.
const CAUSAS_DE_REENVIO = new Set(["antes_de_arrancar", "tarde", "reciente"]);
// And what asked for it is one of these, each with its two columns: the ones it asked for, and how many of them asked
// that day.
const QUIEN_PIDE_REENVIO = new Map([
  ["telefono", ["de_telefono", "telefonos"]],
  ["vinculado", ["de_vinculado", "vinculados"]],
  ["propio", ["de_propio", "propios"]],
]);

// One more that day, with why it was missing and what asked for it; "dispositivoNuevo", when that one hadn't asked yet
// that day.
export function sumarReenvioPerdido(fecha, causa, quien, dispositivoNuevo) {
  if (!CAUSAS_DE_REENVIO.has(causa)) throw new Error(`no sé por qué faltaba ese reenvío: ${causa}`);
  if (!QUIEN_PIDE_REENVIO.has(quien)) throw new Error(`no sé quién pidió ese reenvío: ${quien}`);
  const [pedidos, dispositivos] = QUIEN_PIDE_REENVIO.get(quien);
  const uno = dispositivoNuevo ? 1 : 0;
  const sql = `INSERT INTO reenvios_perdidos (fecha, mensajes, ${causa}, ${pedidos}, ${dispositivos}) VALUES (?, 1, 1, 1, ?)
    ON CONFLICT(fecha) DO UPDATE SET mensajes = mensajes + 1, ${causa} = ${causa} + 1, ${pedidos} = ${pedidos} + 1, ${dispositivos} = ${dispositivos} + ?`;
  db.prepare(sql).run(fecha, uno, uno);
}

// The ones of a day (hoy), and of the days from another one up to it: all of them (semana), by why (antesDeArrancar,
// tarde, reciente) and by what asked (deTelefono, deVinculado, dePropio), and the most of each that asked on one of
// those days (telefonos, vinculados, propios). And the first day there's a row for (desde: the table is born with one,
// database-schema.js), or null. A day after "hoy" doesn't count: there's none unless the tablet's clock went back.
export function leerReenviosPerdidos(hoy, desdeElDia) {
  const enLaSemana = (columna, juntar = "SUM") => `COALESCE(${juntar}(CASE WHEN fecha BETWEEN @desde AND @hoy THEN ${columna} END), 0)`;
  const columnas = [
    `COALESCE(SUM(CASE WHEN fecha = @hoy THEN mensajes END), 0) AS hoy`,
    `${enLaSemana("mensajes")} AS semana`,
    `${enLaSemana("antes_de_arrancar")} AS antesDeArrancar`,
    `${enLaSemana("tarde")} AS tarde`,
    `${enLaSemana("reciente")} AS reciente`,
    `${enLaSemana("de_telefono")} AS deTelefono`,
    `${enLaSemana("de_vinculado")} AS deVinculado`,
    `${enLaSemana("de_propio")} AS dePropio`,
    `${enLaSemana("telefonos", "MAX")} AS telefonos`,
    `${enLaSemana("vinculados", "MAX")} AS vinculados`,
    `${enLaSemana("propios", "MAX")} AS propios`,
    `MIN(fecha) AS desde`,
  ];
  return db.prepare(`SELECT ${columnas.join(", ")} FROM reenvios_perdidos`).get({ hoy, desde: desdeElDia });
}

// ---------- the hive's apps (lib/colmena-apps.js) ----------

// A row of colmena_apps as the bot uses it: its commands as a list, [] when what's stored can't be read.
function appColmena(fila) {
  let comandos = [];
  try {
    comandos = JSON.parse(fila.comandos);
  } catch {}
  return { app: fila.app, servidor: fila.servidor, nombre: fila.nombre, descripcion: fila.descripcion, comandos: Array.isArray(comandos) ? comandos : [], aprobada: fila.aprobada };
}

// The apps approved for a hive's server, by id.
export function appsColmena(servidor) {
  return db.prepare(`SELECT * FROM colmena_apps WHERE servidor = ? ORDER BY app`).all(servidor).map(appColmena);
}

// The apps approved for any other server than that one: what one hive isn't told of (lib/colmena.js).
export function appsColmenaAjenas(servidor) {
  return db.prepare(`SELECT * FROM colmena_apps WHERE servidor != ? ORDER BY app`).all(servidor).map(appColmena);
}

// Approves an app, or approves it again as it is now. One of the same id approved for another server gives way: its
// groups go with it, since that approval was of another hive's app.
export function guardarAppColmena({ app, servidor, nombre, descripcion, comandos }, ahora = Date.now()) {
  db.transaction(() => {
    const antes = db.prepare(`SELECT servidor FROM colmena_apps WHERE app = ?`).get(app);
    if (antes && antes.servidor !== servidor) db.prepare(`DELETE FROM colmena_apps_grupos WHERE app = ?`).run(app);
    db.prepare(
      `INSERT INTO colmena_apps (app, servidor, nombre, descripcion, comandos, aprobada) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(app) DO UPDATE SET servidor = excluded.servidor, nombre = excluded.nombre, descripcion = excluded.descripcion, comandos = excluded.comandos, aprobada = excluded.aprobada`,
    ).run(app, servidor, nombre, descripcion, JSON.stringify(comandos), ahora);
  })();
}

// Takes an app's approval back, and switches it off wherever it was on. Returns in how many groups it was, or null
// when it wasn't approved.
export function borrarAppColmena(app) {
  return db.transaction(() => {
    if (!db.prepare(`DELETE FROM colmena_apps WHERE app = ?`).run(app).changes) return null;
    return db.prepare(`DELETE FROM colmena_apps_grupos WHERE app = ?`).run(app).changes;
  })();
}

export function appColmenaPrendida(chat, app) {
  return Boolean(db.prepare(`SELECT 1 FROM colmena_apps_grupos WHERE chat = ? AND app = ?`).get(chat, app));
}

// Switches an app on or off in a group. Returns whether that changed anything.
export function prenderAppColmena(chat, app, prender, ahora = Date.now()) {
  if (prender) return db.prepare(`INSERT OR IGNORE INTO colmena_apps_grupos (chat, app, desde) VALUES (?, ?, ?)`).run(chat, app, ahora).changes > 0;
  return db.prepare(`DELETE FROM colmena_apps_grupos WHERE chat = ? AND app = ?`).run(chat, app).changes > 0;
}

// In how many groups each app approved for a server is on: { app: groups }, 0 for one that's on nowhere.
export function gruposPorAppColmena(servidor) {
  const filas = db.prepare(`SELECT a.app AS app, COUNT(g.chat) AS grupos FROM colmena_apps a LEFT JOIN colmena_apps_grupos g ON g.app = a.app WHERE a.servidor = ? GROUP BY a.app ORDER BY a.app`).all(servidor);
  return Object.fromEntries(filas.map((f) => [f.app, f.grupos]));
}

// ---------- the commands people use (lib/usos.js) ----------
export function sumarUsoComando(chat, fecha, comando) {
  db.prepare(`INSERT INTO usos_comandos (chat, fecha, comando, usos) VALUES (?, ?, ?, 1) ON CONFLICT(chat, fecha, comando) DO UPDATE SET usos = usos + 1`).run(chat, fecha, comando);
}

// Uses per command over the given days, most used first. With a chat, only that one; with null, every group together,
// and private chats too only if asked for (the menu falls back on what groups use; .usos in private shows everything).
export function usosPorComando(chat, fechas, { conPrivados = false } = {}) {
  if (!fechas.length) return [];
  const marcas = fechas.map(() => "?").join(", ");
  const filtro = chat ? "chat = ? AND " : conPrivados ? "" : "chat != 'privado' AND ";
  return db.prepare(`SELECT comando, SUM(usos) AS total FROM usos_comandos WHERE ${filtro}fecha IN (${marcas}) GROUP BY comando ORDER BY total DESC, comando ASC`).all(...(chat ? [chat] : []), ...fechas);
}

// Uses per chat over the given days ("privado" included), most first.
export function usosPorChat(fechas) {
  if (!fechas.length) return [];
  const marcas = fechas.map(() => "?").join(", ");
  return db.prepare(`SELECT chat, SUM(usos) AS total FROM usos_comandos WHERE fecha IN (${marcas}) GROUP BY chat ORDER BY total DESC`).all(...fechas);
}

// Commands run on each of the given days, every chat together, the private ones too: [{ fecha, total }].
export function usosPorDia(fechas) {
  if (!fechas.length) return [];
  const marcas = fechas.map(() => "?").join(", ");
  return db.prepare(`SELECT fecha, SUM(usos) AS total FROM usos_comandos WHERE fecha IN (${marcas}) GROUP BY fecha ORDER BY fecha`).all(...fechas);
}

// The first day anything was counted (in a chat, or anywhere with null), or null.
export function primerDiaUsos(chat = null) {
  const fila = chat ? db.prepare(`SELECT MIN(fecha) AS fecha FROM usos_comandos WHERE chat = ?`).get(chat) : db.prepare(`SELECT MIN(fecha) AS fecha FROM usos_comandos`).get();
  return fila?.fecha || null;
}

export function podarUsosComandos(antesDe) {
  return db.prepare(`DELETE FROM usos_comandos WHERE fecha < ?`).run(antesDe).changes;
}

export function getRacha(chat, usuario) {
  return db.prepare(`SELECT dias, ultimoDia, mejor FROM rachas WHERE chat = ? AND usuario = ?`).get(chat, usuario) || null;
}

export function setRacha(chat, usuario, dias, ultimoDia) {
  db.prepare(
    `INSERT INTO rachas (chat, usuario, dias, ultimoDia, mejor) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(chat, usuario) DO UPDATE SET dias = excluded.dias, ultimoDia = excluded.ultimoDia, mejor = MAX(rachas.mejor, excluded.dias)`,
  ).run(chat, usuario, dias, ultimoDia, dias);
}

export function guardarPreguntaDia(chat, fecha, pregunta, messageId) {
  db.prepare(
    `INSERT INTO preguntas_dia (chat, fecha, pregunta, messageId) VALUES (?, ?, ?, ?)
     ON CONFLICT(chat, fecha) DO UPDATE SET pregunta = excluded.pregunta, messageId = excluded.messageId`,
  ).run(chat, fecha, pregunta, messageId);
}

// Drops the day's mark when the question never went out (it's saved empty before it's generated), so it's tried again.
export function borrarPreguntaDiaSinEnviar(chat, fecha) {
  db.prepare(`DELETE FROM preguntas_dia WHERE chat = ? AND fecha = ? AND pregunta = ''`).run(chat, fecha);
}

export function preguntaDiaDe(chat, fecha) {
  return db.prepare(`SELECT * FROM preguntas_dia WHERE chat = ? AND fecha = ?`).get(chat, fecha) || null;
}

export function ultimasPreguntasDia(chat, n = 10) {
  return db.prepare(`SELECT pregunta FROM preguntas_dia WHERE chat = ? AND pregunta != '' ORDER BY fecha DESC LIMIT ?`).all(chat, n).map((r) => r.pregunta);
}

// ===================== Trivia (lib/trivia.js) =====================
// The questions asked in each group, the latest "tope" of them, oldest first; the AI's ration of the day; and what each
// person answered. In the database, so an update (which restarts main.js) doesn't forget them.

export function anotarPreguntaTrivia(chat, pregunta, tope) {
  db.prepare(`INSERT INTO trivia_hechas (chat, pregunta) VALUES (?, ?)`).run(chat, pregunta);
  db.prepare(`DELETE FROM trivia_hechas WHERE chat = ? AND id NOT IN (SELECT id FROM trivia_hechas WHERE chat = ? ORDER BY id DESC LIMIT ?)`).run(chat, chat, tope);
}

export function preguntasTriviaHechas(chat) {
  return db.prepare(`SELECT pregunta FROM trivia_hechas WHERE chat = ? ORDER BY id`).all(chat).map((r) => r.pregunta);
}

// { dia, usadas, ultima }: the day as lib/trivia.js writes it, how many questions the AI wrote that day, and when the
// last one. null if it never wrote one there.
export function usoIaTrivia(chat) {
  return db.prepare(`SELECT dia, usadas, ultima FROM trivia_ia WHERE chat = ?`).get(chat) || null;
}

export function anotarUsoIaTrivia(chat, { dia, usadas, ultima }) {
  db.prepare(
    `INSERT INTO trivia_ia (chat, dia, usadas, ultima) VALUES (?, ?, ?, ?)
     ON CONFLICT(chat) DO UPDATE SET dia = excluded.dia, usadas = excluded.usadas, ultima = excluded.ultima`,
  ).run(chat, dia, usadas, ultima);
}

export function olvidarUsoIaTrivia(chat) {
  db.prepare(`DELETE FROM trivia_ia WHERE chat = ?`).run(chat);
}

// One more answer of someone's to a group's trivia, right or wrong, on that day ("YYYY-MM-DD").
export function anotarRespuestaTrivia(chat, usuario, fecha, acerto) {
  db.prepare(
    `INSERT INTO trivia_diaria (chat, usuario, fecha, respuestas, aciertos) VALUES (?, ?, ?, 1, ?)
     ON CONFLICT(chat, usuario, fecha) DO UPDATE SET respuestas = respuestas + 1, aciertos = aciertos + excluded.aciertos`,
  ).run(chat, usuario, fecha, acerto ? 1 : 0);
}

// What each person answered of a group's trivias, [{ usuario, respuestas, aciertos }]: in a month ("YYYY-MM"), or ever.
export function respuestasTrivia(chat, mes = null) {
  return db
    .prepare(`SELECT usuario, SUM(respuestas) AS respuestas, SUM(aciertos) AS aciertos FROM trivia_diaria WHERE chat = ?${mes ? " AND substr(fecha, 1, 7) = ?" : ""} GROUP BY usuario`)
    .all(...(mes ? [chat, mes] : [chat]));
}

// The first day anyone answered one there, or null.
export function primerDiaTrivia(chat) {
  return db.prepare(`SELECT MIN(fecha) AS fecha FROM trivia_diaria WHERE chat = ?`).get(chat).fecha;
}

// ===================== Riddles (lib/acertijos.js) =====================
// The riddles asked in each group, by their question, the latest "tope" of them, oldest first.

export function anotarAcertijoHecho(chat, pregunta, tope) {
  db.prepare(`INSERT INTO acertijos_hechos (chat, pregunta) VALUES (?, ?)`).run(chat, pregunta);
  db.prepare(`DELETE FROM acertijos_hechos WHERE chat = ? AND id NOT IN (SELECT id FROM acertijos_hechos WHERE chat = ? ORDER BY id DESC LIMIT ?)`).run(chat, chat, tope);
}

export function acertijosHechos(chat) {
  return db.prepare(`SELECT pregunta FROM acertijos_hechos WHERE chat = ? ORDER BY id`).all(chat).map((r) => r.pregunta);
}

// For the tests, which start each one with nothing asked.
export function olvidarAcertijosHechos() {
  db.prepare(`DELETE FROM acertijos_hechos`).run();
}

// ===================== Owner's notices (lib/avisos.js) =====================
// When each kind of notice last went out (0 if never), for its throttle.

export function ultimoAvisoOwner(clave) {
  return db.prepare(`SELECT ultimo FROM avisos_owner WHERE clave = ?`).get(clave)?.ultimo || 0;
}

export function anotarAvisoOwner(clave, momento) {
  db.prepare(`INSERT INTO avisos_owner (clave, ultimo) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET ultimo = excluded.ultimo`).run(clave, momento);
}

// ===================== The quick rounds' cap (lib/tope-juegos.js) =====================
// When each person started each round in a group, and until when they were told they're resting: in the database, so
// a restart doesn't forgive anyone.

// When they started the rounds after "desde" (ms), oldest first.
export function rondasDesde(chat, persona, desde) {
  return db.prepare(`SELECT momento FROM tope_rondas WHERE chat = ? AND persona = ? AND momento > ? ORDER BY momento`).all(chat, persona, desde).map((r) => r.momento);
}

export function anotarRonda(chat, persona, momento) {
  db.prepare(`INSERT INTO tope_rondas (chat, persona, momento) VALUES (?, ?, ?)`).run(chat, persona, momento);
}

// Until when they were told they're resting (ms), or 0 if they never were.
export function avisoTopeHasta(chat, persona) {
  return db.prepare(`SELECT hasta FROM tope_avisos WHERE chat = ? AND persona = ?`).get(chat, persona)?.hasta || 0;
}

export function anotarAvisoTope(chat, persona, hasta) {
  db.prepare(`INSERT INTO tope_avisos (chat, persona, hasta) VALUES (?, ?, ?) ON CONFLICT(chat, persona) DO UPDATE SET hasta = excluded.hasta`).run(chat, persona, hasta);
}

// The rounds started up to "rondasHasta" and the notices that ran out by "avisosHasta" go. Returns how many rows went.
export function podarTopeRondas(rondasHasta, avisosHasta) {
  return db.transaction(() => db.prepare(`DELETE FROM tope_rondas WHERE momento <= ?`).run(rondasHasta).changes + db.prepare(`DELETE FROM tope_avisos WHERE hasta <= ?`).run(avisosHasta).changes)();
}

// For the tests, which start with nobody having played.
export function olvidarTopeRondas() {
  db.prepare(`DELETE FROM tope_rondas`).run();
  db.prepare(`DELETE FROM tope_avisos`).run();
}

// The chats the bot takes part in, in SQL: not switched off by their admins (.claudia off), banned by an owner
// (.banchat) nor silent (.claudia mensajes off — she still reads them, and her memory keeps filling), as
// lib/apagado.js tells them. Silence here follows the same rule there: the owner's explicit decision in the
// group (latest of mensajesDesde/mensajesOnDesde) wins; with none, config.toml's `mensajes` default ("off":
// only a group the owner explicitly turned on takes part). Every scheduled task that goes over the groups
// asks for them through this.
const conElBot = () =>
  `COALESCE(apagadoDesde, 0) = 0 AND COALESCE(isBanned, 0) = 0 AND ${
    configuracion.mensajes === "off"
      ? "COALESCE(mensajesOnDesde, 0) > COALESCE(mensajesDesde, 0)"
      : "(COALESCE(mensajesDesde, 0) = 0 OR COALESCE(mensajesOnDesde, 0) > COALESCE(mensajesDesde, 0))"
  }`;

// groups with an activity switch on (known columns only, so no SQL is built from free text), and the bot in them: the
// scheduled tasks that go through here (the daily question, the trivia, the changas, the towns, the bank, the
// elections…) skip a group the bot is out of.
const OPCIONES_ACTIVIDAD = new Set(["preguntaDia", "triviaRelampago", "recapSemanal", "iniciativa", "changas", "espias", "encargos", "pueblo"]);
export function chatsConOpcion(columna) {
  if (!OPCIONES_ACTIVIDAD.has(columna)) return [];
  return db.prepare(`SELECT remoteJid FROM chats WHERE ${columna} = 1 AND ${conElBot()}`).all().map((r) => r.remoteJid);
}

export function contarLogDesde(chat, motivo, desdeMs) {
  return db.prepare(`SELECT COUNT(*) AS total FROM urucoins_log WHERE chat = ? AND motivo = ? AND cantidad > 0 AND fecha >= ?`).get(chat, motivo, desdeMs)?.total || 0;
}

export function ganadoresLogDesde(chat, motivo, desdeMs) {
  return db.prepare(`SELECT usuario, COUNT(*) AS total FROM urucoins_log WHERE chat = ? AND motivo = ? AND cantidad > 0 AND fecha >= ? GROUP BY usuario ORDER BY total DESC`).all(chat, motivo, desdeMs);
}

export function mercadosResueltosDesde(chat, desdeMs) {
  return db.prepare(`SELECT * FROM mercados WHERE chat = ? AND estado = 'resuelto' AND cierra_en >= ? ORDER BY cierra_en ASC`).all(chat, desdeMs).map(parsearMercado);
}

// ===================== Economy (.economia) =====================

export function totalEnCirculacion(chat) {
  const sin = sinClaudia();
  return db.prepare(`SELECT COALESCE(SUM(saldo), 0) AS total, COUNT(*) AS personas FROM urucoins WHERE chat = ? AND saldo > 0${sin.sql}`).get(chat, ...sin.ids);
}

// money in and out by reason since a given date
// Same as movimientosPorMotivo but broken down by person, which is what .timba and .mitimba need: with "usuario" it
// returns one person's rows, without it everyone's. The classification into games happens in JS (lib/timba.js) instead
// of in SQL, so no LIKE patterns are needed — in SQL "_" is a single-character wildcard, and reasons are full of them.
export function movimientosPorUsuarioYMotivo(chat, { usuario = null, desde = 0 } = {}) {
  const filtro = usuario ? "AND usuario = ?" : "";
  return db
    .prepare(
      `SELECT usuario, motivo, SUM(CASE WHEN cantidad > 0 THEN cantidad ELSE 0 END) AS entradas, SUM(CASE WHEN cantidad < 0 THEN -cantidad ELSE 0 END) AS salidas, COUNT(*) AS n
       FROM urucoins_log WHERE chat = ? AND fecha >= ? ${filtro} GROUP BY usuario, motivo`,
    )
    .all(...(usuario ? [chat, desde, usuario] : [chat, desde]));
}

export function movimientosPorMotivo(chat, desdeMs) {
  return db
    .prepare(
      `SELECT motivo, SUM(CASE WHEN cantidad > 0 THEN cantidad ELSE 0 END) AS entradas, SUM(CASE WHEN cantidad < 0 THEN -cantidad ELSE 0 END) AS salidas, COUNT(*) AS n
       FROM urucoins_log WHERE chat = ? AND fecha >= ? GROUP BY motivo`,
    )
    .all(chat, desdeMs);
}

// ===================== Group memory =====================

export function agregarMemoriaGrupo(chat, texto, autor) {
  return Number(db.prepare(`INSERT INTO memoria_grupo (chat, texto, autor, fecha) VALUES (?, ?, ?, ?)`).run(chat, texto, autor, Date.now()).lastInsertRowid);
}

export function memoriaGrupo(chat) {
  return db.prepare(`SELECT * FROM memoria_grupo WHERE chat = ? ORDER BY id ASC`).all(chat);
}

export function getMemoriaGrupo(chat, id) {
  return db.prepare(`SELECT * FROM memoria_grupo WHERE chat = ? AND id = ?`).get(chat, id) || null;
}

export function borrarMemoriaGrupo(chat, id) {
  return db.prepare(`DELETE FROM memoria_grupo WHERE chat = ? AND id = ?`).run(chat, id).changes > 0;
}

export function limpiarMemoriaGrupo(chat) {
  return db.prepare(`DELETE FROM memoria_grupo WHERE chat = ?`).run(chat).changes;
}

// ===================== Claudia's diary of a group (lib/diario.js) =====================

// The groups with the diary on: [{ chat, desde (when it was turned on, or last erased) }].
export function chatsConDiario() {
  return db.prepare(`SELECT remoteJid AS chat, diarioDesde AS desde FROM chats WHERE diarioDesde > 0`).all();
}

// A group's days, the oldest first: [{ dia ("2026-11-19"), texto, hasta }]. desdeDia: only from that day on.
export function diasDelDiario(chat, desdeDia = "") {
  return db.prepare(`SELECT dia, texto, hasta FROM diario_grupo WHERE chat = ? AND dia >= ? ORDER BY dia`).all(chat, desdeDia);
}

// Up to when a group's messages are noted, in ms: 0 with nothing noted.
export function diarioHasta(chat) {
  return db.prepare(`SELECT MAX(hasta) AS hasta FROM diario_grupo WHERE chat = ?`).get(chat)?.hasta || 0;
}

// A day's entry as it is now, and up to when it covers: the latest of what it had and what it's given.
export function guardarDiaDelDiario(chat, dia, texto, hasta) {
  db.prepare(`INSERT INTO diario_grupo (chat, dia, texto, hasta) VALUES (?, ?, ?, ?) ON CONFLICT(chat, dia) DO UPDATE SET texto = excluded.texto, hasta = MAX(hasta, excluded.hasta)`).run(chat, dia, texto, hasta);
}

// A group's whole diary, gone. Returns how many days had something written.
export function borrarDiario(chat) {
  const escritos = db.prepare(`SELECT COUNT(*) AS n FROM diario_grupo WHERE chat = ? AND texto <> ''`).get(chat).n;
  db.prepare(`DELETE FROM diario_grupo WHERE chat = ?`).run(chat);
  return escritos;
}

// The days before a given one, in every group: what's kept no longer.
export function podarDiarios(antesDe) {
  return db.prepare(`DELETE FROM diario_grupo WHERE dia < ?`).run(antesDe).changes;
}

// When someone last came into a group, by any of their ids, in ms: 0 if the bot didn't see it (presencia_grupo).
export function ingresoAlGrupo(chat, ids) {
  const suyos = (ids || []).filter(Boolean);
  if (!suyos.length) return 0;
  return db.prepare(`SELECT MAX(ingreso) AS ingreso FROM presencia_grupo WHERE chat = ? AND usuario IN (${marcasDe(suyos)})`).get(chat, ...suyos)?.ingreso || 0;
}

// ===================== Claudia's initiative =====================

const asegurarEstadoIniciativa = (chat) => db.prepare(`INSERT OR IGNORE INTO iniciativa_estado (chat) VALUES (?)`).run(chat);

// The group's initiative state, creating the row the first time.
export function estadoIniciativa(chat) {
  asegurarEstadoIniciativa(chat);
  return db.prepare(`SELECT * FROM iniciativa_estado WHERE chat = ?`).get(chat);
}

export function guardarEstadoIniciativa(chat, datos) {
  asegurarEstadoIniciativa(chat);
  return updateRow("iniciativa_estado", "chat", chat, datos);
}

// Brings the next glance forward to "momento", only if the scheduled one is later (or there's none).
// Returns whether it moved.
export function adelantarVistazo(chat, momento, motivo) {
  asegurarEstadoIniciativa(chat);
  return db.prepare(`UPDATE iniciativa_estado SET proximoVistazo = ?, motivoProximo = ? WHERE chat = ? AND (proximoVistazo = 0 OR proximoVistazo > ?)`).run(momento, motivo, chat, momento).changes > 0;
}

// Counts a glance, and with "conLlamada" an AI call, in the group's day. The counters start over when the day changes
// (SQLite evaluates every SET expression against the row as it was, so "dia = ?" is compared before it's overwritten).
export function contarVistazo(chat, dia, conLlamada) {
  asegurarEstadoIniciativa(chat);
  const llamada = conLlamada ? 1 : 0;
  db.prepare(
    `UPDATE iniciativa_estado SET vistazos = CASE WHEN dia = ? THEN vistazos + 1 ELSE 1 END, llamadas = CASE WHEN dia = ? THEN llamadas + ? ELSE ? END, dia = ? WHERE chat = ?`,
  ).run(dia, dia, llamada, llamada, dia, chat);
}

// AI calls spent on glances on a day, across every group.
export function llamadasDelDia(dia) {
  return db.prepare(`SELECT COALESCE(SUM(llamadas), 0) AS total FROM iniciativa_estado WHERE dia = ?`).get(dia)?.total || 0;
}

// Returns the new row's id.
export function registrarIntervencion({ chat, fecha = Date.now(), tipo, mensajeId = null, objetivoId = null, objetivoUsuario = null, texto = "", motivo = "" }) {
  return Number(
    db.prepare(`INSERT INTO intervenciones (chat, fecha, tipo, mensajeId, objetivoId, objetivoUsuario, texto, motivo) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(chat, fecha, tipo, mensajeId, objetivoId, objetivoUsuario, texto, motivo).lastInsertRowid,
  );
}

export function intervencionesDesde(chat, desde) {
  return db.prepare(`SELECT * FROM intervenciones WHERE chat = ? AND fecha >= ? ORDER BY fecha ASC, id ASC`).all(chat, desde);
}

// Someone quoted one of her spontaneous texts. Returns whether the id was one of them.
export function marcarIntervencionRespondida(chat, mensajeId) {
  if (!mensajeId) return false;
  return db.prepare(`UPDATE intervenciones SET respondida = respondida + 1 WHERE chat = ? AND mensajeId = ? AND tipo IN ('respuesta', 'comentario')`).run(chat, mensajeId).changes > 0;
}

// Someone named her shortly after her latest spontaneous text (sent after "desde"): that one counts as answered.
export function marcarUltimaPropiaRespondida(chat, desde) {
  return (
    db.prepare(`UPDATE intervenciones SET respondida = respondida + 1 WHERE id = (SELECT id FROM intervenciones WHERE chat = ? AND tipo IN ('respuesta', 'comentario') AND fecha >= ? ORDER BY fecha DESC, id DESC LIMIT 1)`).run(chat, desde)
      .changes > 0
  );
}

export function sumarReaccionAIntervencion(chat, mensajeId) {
  if (!mensajeId) return false;
  return db.prepare(`UPDATE intervenciones SET reaccionada = reaccionada + 1 WHERE chat = ? AND mensajeId = ? AND tipo IN ('respuesta', 'comentario')`).run(chat, mensajeId).changes > 0;
}

// Her spontaneous texts since a moment, and how many of them got an answer or a reaction.
export function ecoDeIntervenciones(chat, desde) {
  return db
    .prepare(`SELECT COUNT(*) AS total, COALESCE(SUM(CASE WHEN respondida > 0 OR reaccionada > 0 THEN 1 ELSE 0 END), 0) AS conEco FROM intervenciones WHERE chat = ? AND fecha >= ? AND tipo IN ('respuesta', 'comentario')`)
    .get(chat, desde);
}

// How many people talked in a group on a day and how many messages between them
// (conversation only, see actividad_diaria).
export function promedioPorPersona(chat, fecha) {
  return db.prepare(`SELECT COUNT(*) AS personas, COALESCE(SUM(mensajes), 0) AS total FROM actividad_diaria WHERE chat = ? AND fecha = ? AND mensajes > 0`).get(chat, fecha);
}

export function podarIntervenciones(antesDe) {
  return db.prepare(`DELETE FROM intervenciones WHERE fecha < ?`).run(antesDe).changes;
}

// ===================== Per-group bot roles =====================
// A role is given to the id a mention resolves to, the LID nowadays (the number, for someone the bot didn't know then),
// and a message from a group that lists people by number may bring only the number. So reading, giving and taking one
// all go by the person's two identities: taking it by one alone would leave the row under the other, with the bot
// saying it was gone, and giving it again would add a second one. lib/roles.js works the two out with the group
// (identidadesDelRol), reads and takes each by itself (rolesGrupo, borrarRolGrupo) and hands setRolGrupo the other: the
// database's other identity for an id may be someone else's, a number keeping the LID of whoever had it before, or a
// LID's row keeping the number it moved on from. rolGrupo and quitarRolGrupo, which go by the database's, are left for
// the tests to look into the database with.
function idsDeRol(usuario) {
  const otro = usuario.endsWith("@lid") ? jidDeLid(usuario) : lidDeNumero(usuario);
  return [...new Set([usuario, otro].filter(Boolean))];
}
const enIds = (ids) => `usuario IN (${ids.map(() => "?").join(", ")})`;

// Under the id given, and only there: whatever the person had under their other identity goes. otros are the ids of
// that one, the database's (idsDeRol) unless the caller says: lib/roles.js passes none for a number it has no LID to
// go by for, since the database's may be someone else's, as when the group lists that LID with another number.
export function setRolGrupo(chat, usuario, rol, dadoPor = "", otros = idsDeRol(usuario).filter((id) => id !== usuario)) {
  db.transaction(() => {
    if (otros.length) db.prepare(`DELETE FROM roles_grupo WHERE chat = ? AND ${enIds(otros)}`).run(chat, ...otros);
    db.prepare(`INSERT INTO roles_grupo (chat, usuario, rol, dadoPor, fecha) VALUES (?, ?, ?, ?, ?) ON CONFLICT(chat, usuario) DO UPDATE SET rol = excluded.rol, dadoPor = excluded.dadoPor, fecha = excluded.fecha`).run(chat, usuario, rol, dadoPor, Date.now());
  })();
}

export function quitarRolGrupo(chat, usuario) {
  if (!usuario) return false;
  const ids = idsDeRol(usuario);
  return db.prepare(`DELETE FROM roles_grupo WHERE chat = ? AND ${enIds(ids)}`).run(chat, ...ids).changes > 0;
}

// The role kept under exactly this id, and nothing under the person's other identity: for a role given by a number,
// whose LID the database may have on someone else (lib/roles.js).
export function borrarRolGrupo(chat, usuario) {
  if (!usuario) return false;
  return db.prepare(`DELETE FROM roles_grupo WHERE chat = ? AND usuario = ?`).run(chat, usuario).changes > 0;
}

// "admin", "mod" o null
export function rolGrupo(chat, usuario) {
  if (!usuario) return null;
  const ids = idsDeRol(usuario);
  return db.prepare(`SELECT rol FROM roles_grupo WHERE chat = ? AND ${enIds(ids)} ORDER BY rol = 'admin' DESC`).get(chat, ...ids)?.rol || null;
}

export function rolesGrupo(chat) {
  return db.prepare(`SELECT usuario, rol, dadoPor, fecha FROM roles_grupo WHERE chat = ? ORDER BY rol, fecha`).all(chat);
}

// ===================== Compraventa: publicaciones =====================
const ESTADOS_VIGENTES = "('activa', 'reservada')";

export function crearPublicacion({ chat, usuario, tipo, texto, precio = "", messageId = null }) {
  const numero = db.prepare(`SELECT COALESCE(MAX(numero), 0) + 1 AS n FROM publicaciones WHERE chat = ?`).get(chat).n;
  const ahora = Date.now();
  db.prepare(`INSERT INTO publicaciones (chat, numero, usuario, tipo, texto, precio, messageId, estado, creada, actualizada, aviso) VALUES (?, ?, ?, ?, ?, ?, ?, 'activa', ?, ?, 0)`).run(chat, numero, usuario, tipo, texto, precio, messageId, ahora, ahora);
  return numero;
}

export function getPublicacion(chat, numero) {
  return db.prepare(`SELECT * FROM publicaciones WHERE chat = ? AND numero = ?`).get(chat, numero) || null;
}

// The post a message belongs to: either the person's message or the bot's confirmation works, since quoting either
// one is how you act on a post without its number.
export function getPublicacionPorMensaje(chat, messageId) {
  if (!messageId) return null;
  return db.prepare(`SELECT * FROM publicaciones WHERE chat = ? AND (messageId = ? OR mensajeBot = ?)`).get(chat, messageId, messageId) || null;
}

// live ones (active or reserved), of one type or all, newest first
export function publicacionesActivas(chat, tipo = null, limite = 30) {
  if (tipo) return db.prepare(`SELECT * FROM publicaciones WHERE chat = ? AND tipo = ? AND estado IN ${ESTADOS_VIGENTES} ORDER BY numero DESC LIMIT ?`).all(chat, tipo, limite);
  return db.prepare(`SELECT * FROM publicaciones WHERE chat = ? AND estado IN ${ESTADOS_VIGENTES} ORDER BY numero DESC LIMIT ?`).all(chat, limite);
}

// The posts of one type a moderator took down in a group since a moment, newest first: the same ad isn't taken again
// from its author (lib/compraventa.js).
export function publicacionesRetiradas(chat, tipo, desde) {
  return db.prepare(`SELECT * FROM publicaciones WHERE chat = ? AND tipo = ? AND estado = 'retirada' AND actualizada >= ? ORDER BY numero DESC`).all(chat, tipo, desde);
}

// The groups with something up: the only ones with a catalogue to show (lib/compraventa.js).
export function chatsConPublicaciones() {
  return db.prepare(`SELECT DISTINCT chat FROM publicaciones WHERE estado IN ${ESTADOS_VIGENTES} ORDER BY chat`).all().map((r) => r.chat);
}

export function publicacionesDe(chat, usuario) {
  return db.prepare(`SELECT * FROM publicaciones WHERE chat = ? AND usuario = ? AND estado IN ${ESTADOS_VIGENTES} ORDER BY numero DESC`).all(chat, usuario);
}

export function contarPublicacionesActivas(chat, usuario) {
  return db.prepare(`SELECT COUNT(*) AS n FROM publicaciones WHERE chat = ? AND usuario = ? AND estado IN ${ESTADOS_VIGENTES}`).get(chat, usuario).n;
}

export function actualizarPublicacion(chat, numero, data) {
  const keys = Object.keys(data);
  if (!keys.length) return;
  db.prepare(`UPDATE publicaciones SET ${keys.map((k) => `${k} = ?`).join(", ")} WHERE chat = ? AND numero = ?`).run(...keys.map((k) => data[k]), chat, numero);
}

// Whoever left the group: their live posts are taken down (lib/compraventa.js). Returns how many.
export function cerrarPublicacionesDe(chat, usuario, ahora = Date.now()) {
  return db.prepare(`UPDATE publicaciones SET estado = 'cerrada', actualizada = ? WHERE chat = ? AND usuario = ? AND estado IN ${ESTADOS_VIGENTES}`).run(ahora, chat, usuario).changes;
}

// live ones due for a check: old with no notice sent, or with the notice already expired
export function publicacionesParaRevisar(limiteActualizada, limiteAviso) {
  return db.prepare(`SELECT * FROM publicaciones WHERE estado IN ${ESTADOS_VIGENTES} AND ((aviso = 0 AND actualizada < ?) OR (aviso > 0 AND aviso < ?)) ORDER BY chat, numero`).all(limiteActualizada, limiteAviso);
}

// The posts one of the bot's notices named (the "¿sigue en pie?", or the take-down for lack of an answer), whatever
// their state now: replying to that message is about them.
export function publicacionesDelAviso(chat, messageId) {
  if (!messageId) return [];
  return db.prepare(`SELECT * FROM publicaciones WHERE chat = ? AND mensajeAviso = ? ORDER BY numero`).all(chat, messageId);
}

// A group's posts with an answer owed: the live ones the bot asked about, and the ones it took down for lack of an
// answer since "desde". They are what "todas" means in an answer (lib/compraventa.js).
export function publicacionesPorResponder(chat, desde) {
  return db.prepare(`SELECT * FROM publicaciones WHERE chat = ? AND ((estado IN ${ESTADOS_VIGENTES} AND aviso > 0) OR (estado = 'vencida' AND actualizada >= ?)) ORDER BY numero`).all(chat, desde);
}

// ===================== Compraventa: alertas =====================
export function agregarAlerta(chat, usuario, palabra) {
  return db.prepare(`INSERT OR IGNORE INTO alertas_compraventa (chat, usuario, palabra, creada) VALUES (?, ?, ?, ?)`).run(chat, usuario, palabra, Date.now()).changes > 0;
}

export function quitarAlerta(chat, usuario, palabra) {
  return db.prepare(`DELETE FROM alertas_compraventa WHERE chat = ? AND usuario = ? AND palabra = ?`).run(chat, usuario, palabra).changes > 0;
}

export function alertasDe(chat, usuario) {
  return db.prepare(`SELECT palabra FROM alertas_compraventa WHERE chat = ? AND usuario = ? ORDER BY creada`).all(chat, usuario).map((r) => r.palabra);
}

export function alertasDelChat(chat) {
  return db.prepare(`SELECT usuario, palabra FROM alertas_compraventa WHERE chat = ?`).all(chat);
}

// Every alert of someone who left the group. Returns how many.
export function quitarAlertasDe(chat, usuario) {
  return db.prepare(`DELETE FROM alertas_compraventa WHERE chat = ? AND usuario = ?`).run(chat, usuario).changes;
}

// ===================== Tags =====================
// Each one's in a group (.tag, lib/tags.js), in the order they were put on.
export function tagsDeUsuario(chat, usuario) {
  return db.prepare(`SELECT tag, nombre FROM tags_personas WHERE chat = ? AND usuario = ? ORDER BY creado, rowid`).all(chat, usuario);
}

export function tagsDelChat(chat) {
  return db.prepare(`SELECT usuario, tag, nombre FROM tags_personas WHERE chat = ? ORDER BY creado, rowid`).all(chat);
}

// [{ tag, nombre }]: one the group already has goes by the name it has there.
export function agregarTags(chat, usuario, tags) {
  const comoSeLlama = db.prepare(`SELECT nombre FROM tags_personas WHERE chat = ? AND tag = ? ORDER BY creado, rowid LIMIT 1`);
  const poner = db.prepare(`INSERT OR IGNORE INTO tags_personas (chat, usuario, tag, nombre, creado) VALUES (?, ?, ?, ?, ?)`);
  db.transaction(() => {
    for (const { tag, nombre } of tags) poner.run(chat, usuario, tag, comoSeLlama.get(chat, tag)?.nombre ?? nombre, Date.now());
  })();
}

export function quitarTags(chat, usuario, tags) {
  const quitar = db.prepare(`DELETE FROM tags_personas WHERE chat = ? AND usuario = ? AND tag = ?`);
  db.transaction(() => {
    for (const tag of tags) quitar.run(chat, usuario, tag);
  })();
}

export function quitarTagDelChat(chat, tag) {
  return db.prepare(`DELETE FROM tags_personas WHERE chat = ? AND tag = ?`).run(chat, tag).changes;
}

// ===================== Compraventa: calificaciones =====================
// One per rated person and month: an existing one for this month is replaced. Returns { actualizada }.
export function guardarCalificacion(chat, de, para, estrellas, comentario, desdeMs, ahora = Date.now()) {
  const previa = db.prepare(`SELECT id FROM calificaciones WHERE de = ? AND para = ? AND fecha >= ? ORDER BY fecha DESC LIMIT 1`).get(de, para, desdeMs);
  if (previa) {
    db.prepare(`UPDATE calificaciones SET chat = ?, estrellas = ?, comentario = ?, fecha = ? WHERE id = ?`).run(chat, estrellas, comentario, ahora, previa.id);
    return { actualizada: true };
  }
  db.prepare(`INSERT INTO calificaciones (chat, de, para, estrellas, comentario, fecha) VALUES (?, ?, ?, ?, ?, ?)`).run(chat, de, para, estrellas, comentario, ahora);
  return { actualizada: false };
}

// a person's rating average and count, across every group
export function reputacionDe(para) {
  const r = db.prepare(`SELECT AVG(estrellas) AS promedio, COUNT(*) AS cantidad FROM calificaciones WHERE para = ?`).get(para);
  return { promedio: r.promedio || 0, cantidad: r.cantidad || 0 };
}

export function ultimasCalificaciones(para, n = 3) {
  return db.prepare(`SELECT de, estrellas, comentario, fecha FROM calificaciones WHERE para = ? ORDER BY fecha DESC LIMIT ?`).all(para, n);
}

// ===================== Group hours =====================
// The groups with hours (.horariogrupo), and the bot in them: with it out, nobody closes or opens the group.
export function chatsConHorarioGrupo() {
  return db.prepare(`SELECT remoteJid, horarioGrupo, grupoCerradoPorHorario, horarioGrupoFalla FROM chats WHERE horarioGrupo != '' AND ${conElBot()}`).all();
}

// One rating by id, all the ones a person received (with the group they were made in), plus editing and deleting
// so an admin can fix a malicious one.
export function getCalificacion(id) {
  return db.prepare(`SELECT * FROM calificaciones WHERE id = ?`).get(id) || null;
}

export function calificacionesRecibidas(para, n = 20) {
  return db.prepare(`SELECT * FROM calificaciones WHERE para = ? ORDER BY fecha DESC LIMIT ?`).all(para, n);
}

export function actualizarCalificacion(id, estrellas, comentario) {
  return db.prepare(`UPDATE calificaciones SET estrellas = ?, comentario = ? WHERE id = ?`).run(estrellas, comentario, id).changes > 0;
}

export function borrarCalificacion(id) {
  return db.prepare(`DELETE FROM calificaciones WHERE id = ?`).run(id).changes > 0;
}

// ---------- Parejas ----------
const filaPareja = (p, lid) => ({ id: p.id, pareja: p.a === lid ? p.b : p.a, desde: p.desde, casadosDesde: p.casados_desde || 0, propusoCasamiento: p.propuso_casamiento || "", ultimoBeso: p.ultimo_beso || 0, enojoHasta: p.enojo_hasta || 0, enojoPor: p.enojo_por || "", enojada: p.enojada || "" });

export function parejaDe(lid) {
  const p = db.prepare(`SELECT * FROM parejas WHERE a = ? OR b = ?`).get(lid, lid);
  return p ? filaPareja(p, lid) : null;
}

export function crearPareja(a, b, desde) {
  return db.prepare(`INSERT INTO parejas (a, b, desde) VALUES (?, ?, ?)`).run(a, b, desde).lastInsertRowid;
}

export function actualizarPareja(id, data) {
  return updateRow("parejas", "id", id, data);
}

export function borrarPareja(id) {
  return db.prepare(`DELETE FROM parejas WHERE id = ?`).run(id).changes > 0;
}

export function listaParejas() {
  return db.prepare(`SELECT * FROM parejas ORDER BY desde ASC`).all().map((p) => ({ id: p.id, a: p.a, b: p.b, desde: p.desde, casadosDesde: p.casados_desde || 0 }));
}

export function guardarSolicitudPareja(de, para, chat, fecha) {
  db.prepare(`INSERT OR REPLACE INTO solicitudes_pareja (de, para, chat, fecha) VALUES (?, ?, ?, ?)`).run(de, para, chat || "", fecha);
}

export function getSolicitudPareja(de) {
  return db.prepare(`SELECT * FROM solicitudes_pareja WHERE de = ?`).get(de) || null;
}

// the couple requests made in a chat, oldest first, as stored: the expired ones too, which lib/parejas.js leaves out
export function solicitudesParejaEn(chat) {
  return db.prepare(`SELECT * FROM solicitudes_pareja WHERE chat = ? ORDER BY fecha ASC`).all(chat);
}

export function borrarSolicitudPareja(de) {
  return db.prepare(`DELETE FROM solicitudes_pareja WHERE de = ?`).run(de).changes > 0;
}

// deletes the requests made by and for this person (once a couple forms, nothing stays pending)
export function borrarSolicitudesCon(lid) {
  return db.prepare(`DELETE FROM solicitudes_pareja WHERE de = ? OR para = ?`).run(lid, lid).changes;
}

export function guardarExPareja(x, y, desde, hasta) {
  const [a, b] = [x, y].sort();
  return db.prepare(`INSERT OR IGNORE INTO exparejas (a, b, desde, hasta) VALUES (?, ?, ?, ?)`).run(a, b, desde || 0, hasta || 0).changes > 0;
}

// ---------- Familias ----------
export function padresDe(hijo) {
  return db.prepare(`SELECT * FROM familia_hijos WHERE hijo = ?`).get(hijo) || null;
}

export function hijosDe(padre) {
  return db.prepare(`SELECT hijo, desde FROM familia_hijos WHERE padre_a = ? OR padre_b = ? ORDER BY desde ASC`).all(padre, padre);
}

// every adoption, oldest first: .familias finds each family's founding couple among them
export function listaAdopciones() {
  return db.prepare(`SELECT hijo, padre_a, padre_b, desde FROM familia_hijos ORDER BY desde ASC`).all();
}

export function crearAdopcion(hijo, padreA, padreB, desde) {
  return db.prepare(`INSERT OR REPLACE INTO familia_hijos (hijo, padre_a, padre_b, desde) VALUES (?, ?, ?, ?)`).run(hijo, padreA, padreB, desde).changes > 0;
}

export function borrarAdopcion(hijo) {
  return db.prepare(`DELETE FROM familia_hijos WHERE hijo = ?`).run(hijo).changes > 0;
}

// how many adoptions this person made since a given moment (for the daily cap)
export function adopcionesDesde(padre, desde) {
  return db.prepare(`SELECT COUNT(*) AS n FROM familia_hijos WHERE (padre_a = ? OR padre_b = ?) AND desde >= ?`).get(padre, padre, desde).n;
}

export function guardarSolicitudAdopcion(hijo, padreA, padreB, chat, costo, fecha) {
  db.prepare(`INSERT OR REPLACE INTO solicitudes_adopcion (hijo, padre_a, padre_b, chat, costo, fecha) VALUES (?, ?, ?, ?, ?, ?)`).run(hijo, padreA, padreB, chat || "", costo || 0, fecha);
}

export function getSolicitudAdopcion(hijo) {
  return db.prepare(`SELECT * FROM solicitudes_adopcion WHERE hijo = ?`).get(hijo) || null;
}

// every adoption request, as stored: the expired ones too, which lib/familia.js leaves out
export function solicitudesAdopcion() {
  return db.prepare(`SELECT * FROM solicitudes_adopcion`).all();
}

// the request a person has open as an adopting parent
export function getSolicitudAdopcionDe(padre) {
  return db.prepare(`SELECT * FROM solicitudes_adopcion WHERE padre_a = ? OR padre_b = ?`).get(padre, padre) || null;
}

export function borrarSolicitudAdopcion(hijo) {
  return db.prepare(`DELETE FROM solicitudes_adopcion WHERE hijo = ?`).run(hijo).changes > 0;
}

export function getApellido(lid) {
  return db.prepare(`SELECT apellido FROM apellidos WHERE lid = ?`).get(lid)?.apellido || "";
}

export function setApellido(lid, apellido, desde = Date.now()) {
  if (!apellido) return db.prepare(`DELETE FROM apellidos WHERE lid = ?`).run(lid).changes > 0;
  db.prepare(`INSERT OR REPLACE INTO apellidos (lid, apellido, desde) VALUES (?, ?, ?)`).run(lid, apellido, desde);
  return true;
}

export function listaApellidos() {
  return db.prepare(`SELECT lid, apellido FROM apellidos ORDER BY apellido ASC, desde ASC`).all();
}

// a person's exes, deduplicated, most recent first
export function exParejasDe(lid) {
  const vistos = new Set();
  const lista = [];
  for (const f of db.prepare(`SELECT a, b, hasta FROM exparejas WHERE a = ? OR b = ? ORDER BY hasta DESC`).all(lid, lid)) {
    const otro = f.a === lid ? f.b : f.a;
    if (vistos.has(otro)) continue;
    vistos.add(otro);
    lista.push(otro);
  }
  return lista;
}


// ---------- consumo_ia (lib/consumo-ia.js) ----------

export function sumarConsumoIA(fecha, proveedor, modelo, { llamadas = 0, entrada = 0, salida = 0, pensado = 0, cacheada = 0, sinCuota = 0 }) {
  db.prepare(
    `INSERT INTO consumo_ia (fecha, proveedor, modelo, llamadas, entrada, salida, pensado, cacheada, sin_cuota) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(fecha, proveedor, modelo) DO UPDATE SET llamadas = llamadas + excluded.llamadas, entrada = entrada + excluded.entrada,
     salida = salida + excluded.salida, pensado = pensado + excluded.pensado, cacheada = cacheada + excluded.cacheada, sin_cuota = sin_cuota + excluded.sin_cuota`,
  ).run(fecha, proveedor, modelo, llamadas, entrada, salida, pensado, cacheada, sinCuota);
}

// The rows from a day on ("AAAA-MM-DD"), one per day, provider and model.
export function consumoIADesde(fecha) {
  return db.prepare(`SELECT fecha, proveedor, modelo, llamadas, entrada, salida, pensado, cacheada, sin_cuota AS sinCuota FROM consumo_ia WHERE fecha >= ? ORDER BY fecha`).all(fecha);
}

export function primerDiaConsumoIA() {
  return db.prepare(`SELECT MIN(fecha) AS fecha FROM consumo_ia`).get()?.fecha || null;
}
