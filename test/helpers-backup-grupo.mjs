// What the tests of a group's backup coming back share: reading the file (test/leer-backup.test.mjs), loading it
// (test/restaurar-grupo.test.mjs) and the command (test/grupo-restaurar.test.mjs). Three files and not one: each takes
// a fresh database of every table the bot has for nearly every test, and on Node 22 --test-timeout counts for a whole
// file too.
import fs from "fs";
import path from "path";
import { createHash } from "crypto";
import Database from "better-sqlite3";
import { prepararBase } from "./helpers.mjs";
import { configuracion } from "../lib/configuracion.js";

// The group that's restored, and another one nothing of which may be touched.
export const A = "120363000000000001@g.us";
export const B = "120363000000000002@g.us";
export const ANA = "11111111@lid";
export const BETO = "22222222@lid";
export const CARO = "33333333@lid";
export const NUMERO_ANA = "59899000001@s.whatsapp.net";
export const NUMERO_BETO = "59899000002@s.whatsapp.net";
export const AHORA = Date.UTC(2026, 11, 15, 15);
export const HORA = 60 * 60 * 1000;
export const DIA = 24 * HORA;

// The bot's database and the modules under test, there once preparar() is through.
export let F, R, L, RESPALDO, CACHE;

// Before a file's tests: a database of its own (prepararBase) and the modules, loaded after it.
export async function preparar(nombre) {
  ({ F } = await prepararBase(nombre));
  RESPALDO = await import("../lib/backup-grupo.js");
  R = await import("../lib/restaurar-grupo.js");
  L = await import("../lib/leer-backup.js");
  CACHE = await import("../lib/cache-grupos.js");
  configuracion.botVersion = "v9.9.9";
}

export const tablas = () =>
  F.db
    .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`)
    .all()
    .map((t) => t.name);
export const columnasDe = (tabla, base = F.db) => base.prepare(`PRAGMA table_info("${tabla}")`).all();
export const filas = (tabla, base = F.db) => base.prepare(`SELECT * FROM "${tabla}" ORDER BY rowid`).all();
export const carpeta = () => path.join("database", "backups", "grupos");
export const enLaCarpeta = () => (fs.existsSync(carpeta()) ? fs.readdirSync(carpeta()) : []);
// The databases attached to the bot's, by name: its own, "main". Not "temp", which SQLite opens when it needs it.
export const enganchadas = () =>
  F.db
    .pragma("database_list")
    .map((d) => d.name)
    .filter((nombre) => nombre !== "temp");

// Before each test: nothing in the database, in its folders or in what the bot has of the groups, and the clock at
// AHORA.
export function limpiar() {
  for (const tabla of tablas()) F.db.exec(`DELETE FROM "${tabla}"`);
  F.db.exec(`DELETE FROM sqlite_sequence`);
  fs.rmSync("database/backups", { recursive: true, force: true });
  fs.rmSync("database/stickers", { recursive: true, force: true });
  CACHE.vaciar();
  R._dep.ahora = () => AHORA;
  globalThis.enviados = [];
}

// A file's bytes as they come down from WhatsApp: a piece at a time.
export async function* enPiezas(bytes, de = 64 * 1024) {
  for (let i = 0; i < bytes.length; i += de) yield bytes.subarray(i, i + de);
}

// A sticker as the bot keeps one: its bytes, and the name they add up to.
export const webp = (n) => Buffer.from(`RIFF....WEBP el sticker ${n}`);
export const shaDe = (bytes) => createHash("sha256").update(bytes).digest("hex");

// What the generic filler below can't make up: the columns a file's rows are checked on (reglasDeLectura).
let cuenta = 0;
export const A_MEDIDA = {
  stickers_grupo: () => ({ sha: shaDe(webp(cuenta)), sacado: 0 }),
  cumpleanos: () => ({ dia: 1 + (cuenta % 28), mes: 1 + (cuenta % 12), anio: 1990 }),
  pueblos: () => ({ prosperidad: 50.5, seguridad: 40, humor: 60, dia: "2026-12-10" }),
  banco: () => ({ tasa: 50, tasa_anunciada: 48.5 }),
  mercados: () => ({ opciones: '["sí","no"]', partido: null, tipo: null }),
  servicios: () => ({ ref: "{}", opciones: "[]" }),
  banco_remates: () => ({ ref: "{}" }),
  roles_grupo: () => ({ rol: "mod" }),
  pendientes: () => ({ tipo: "recordatorio", datos: '{"texto":"algo"}', estado: "hecho" }),
  // On, heard and with nothing set as a command sets it: what a restore leaves alone, or does its own way.
  chats: () => ({ canalVeces: 4, horarioGrupo: "", iniciativa: 0, diarioDesde: 0, apagadoDesde: 0, isBanned: 0, mensajesDesde: 0, mensajesOnDesde: 0, grupoCerradoPorHorario: 0 }),
};

// A row for a table with something in every column: what's given, and in the rest a value of the column's type that
// no other row has (most keys are the group and something else; a few are one column alone). Returns the row.
export function fila(tabla, dados = {}, base = F.db) {
  const valores = {};
  const suyos = { ...(A_MEDIDA[tabla]?.() || {}), ...dados };
  for (const c of columnasDe(tabla, base)) {
    cuenta++;
    if (c.name in suyos) valores[c.name] = suyos[c.name];
    else if (/INT|BOOL/i.test(c.type)) valores[c.name] = cuenta;
    else if (/REAL/i.test(c.type)) valores[c.name] = cuenta + 0.5;
    else if (/BLOB/i.test(c.type)) valores[c.name] = Buffer.from(`blob ${cuenta}`);
    else valores[c.name] = `${c.name} ${cuenta}`;
  }
  const nombres = Object.keys(valores);
  base.prepare(`INSERT INTO "${tabla}" (${nombres.map((c) => `"${c}"`).join(", ")}) VALUES (${nombres.map(() => "?").join(", ")})`).run(...Object.values(valores));
  return valores;
}

// One of a file's tables made again from its columns alone, with no key: so that it holds what the bot's own never
// would, two rows under one key.
export function sinClaves(base, tabla) {
  const columnas = columnasDe(tabla, base).map((c) => `"${c.name}" ${c.type}`);
  base.exec(`DROP TABLE "${tabla}"`);
  base.exec(`CREATE TABLE "${tabla}" (${columnas.join(", ")})`);
}

// Someone's data in each group (users.inGroup), as it's stored.
export function persona(lid, jid, nombre, inGroup, base = F.db) {
  base.prepare(`INSERT INTO users (lid, jid, pushName, inGroup) VALUES (?, ?, ?, ?)`).run(lid, jid, nombre, typeof inGroup === "string" ? inGroup : JSON.stringify(inGroup));
}
export const deLaPersona = (lid) => {
  const u = F.db.prepare(`SELECT * FROM users WHERE lid = ?`).get(lid);
  return u ? { ...u, inGroup: JSON.parse(u.inGroup) } : null;
};

// A group's backup as .backupgrupo makes it, with whatever `cambio` then does to it by hand: where it is. Taken away
// at the end of the test, if reading it didn't.
export function archivoDe(t, cambio = null, { chat = A, ...datos } = {}) {
  const copia = RESPALDO.armarBackup(chat, { nombre: "Ventas del barrio", pidio: ANA, ahora: AHORA, ...datos });
  t.after(() => fs.rmSync(copia.archivo, { force: true }));
  if (!cambio) return copia.archivo;
  const base = new Database(copia.archivo);
  try {
    cambio(base);
  } finally {
    base.close();
  }
  return copia.archivo;
}

// Reads a file as the restore does, here and not on a thread of its own: { info, afuera, archivo, base }, the
// database it left and that database opened, both taken away at the end of the test.
let leidos = 0;
export function leer(t, recibido, opciones = {}) {
  const archivo = path.resolve(carpeta(), `leido-${++leidos}.db`);
  const leido = L.leerBackup(recibido, archivo, { ...R.opcionesDeLectura(), ...opciones });
  const base = new Database(archivo, { readonly: true });
  t.after(() => {
    base.close();
    fs.rmSync(archivo, { force: true });
  });
  return { ...leido, archivo, base };
}
// Why a file isn't read: the reason it's refused with (MOTIVOS) and what exactly it tripped on, [motivo, detalle], or
// the error that isn't one. A file that's wrong in one way is often wrong in others further on, and the reason alone
// would read the same whichever check caught it.
export function tropiezo(t, recibido, opciones = {}) {
  try {
    leer(t, recibido, opciones);
  } catch (e) {
    if (e instanceof L.ArchivoInvalido) return [e.motivo, e.detalle];
    throw e;
  }
  return null;
}
export const rechazo = (t, recibido, opciones = {}) => tropiezo(t, recibido, opciones)?.[0] ?? null;

// ---------- what's whose ----------

// Written here and not taken from the module, so that a table, a column or a kind of pending work nobody said anything
// of shows: each one either comes with a file or stays as it is, and someone has to say which.
export const QUEDAN = ["chat_blacklist", "envios_bot", "espias_agentes", "iniciativa_estado", "intervenciones", "tope_avisos", "tope_rondas", "trivia_ia"];
export const QUEDAN_DEL_CHAT = ["remoteJid", "isBanned", "mentions", "blacklistMode", "mensajesDesde", "mensajesPor", "mensajesOnDesde", "apagadoDesde", "apagadoPor", "grupoCerradoPorHorario", "horarioGrupoFalla", "catalogoMostrado", "catalogoMensaje"];
export const VIENEN_DEL_CHAT = [
  "adminMode",
  "adultMode",
  "antiStatus",
  "antiGroups",
  "antiChannels",
  "antiInstagram",
  "antiTiktok",
  "antiTelegram",
  "allAntiLinks",
  "detect",
  "antiDelete",
  "games",
  "reactions",
  "welcome",
  "preguntaDia",
  "triviaRelampago",
  "changas",
  "espias",
  "encargos",
  "pueblo",
  "eco",
  "recapSemanal",
  "horarioJuegos",
  "charla",
  "saludos",
  "saludoCumple",
  "monedas",
  "casino",
  "ascensos",
];

// ---------- loading one ----------

export const APP = "faltanavidad";
// The group's people, as WhatsApp lists them: Caro is an admin.
export const GENTE = [
  { id: ANA, admin: null },
  { id: BETO, admin: null },
  { id: CARO, admin: "admin" },
];
export const columnaDelGrupo = (tabla) => Object.keys(RESPALDO.DEL_GRUPO).find((c) => RESPALDO.DEL_GRUPO[c].includes(tabla)) || null;
// The bot's tables that take a single row, with id 1.
export const FIJAS = { canal_bot: { id: 1 }, canal_etiqueta: { id: 1 } };

// A group with something in every table that's a group's, and in every one that hangs from those, each row pointing
// at the group's own wherever it points at another table. Returns { table: row }.
export function llenar(chat) {
  const suyo = {};
  const crear = (tabla) => {
    if (suyo[tabla]) return suyo[tabla];
    const dados = {};
    if (columnaDelGrupo(tabla)) dados[columnaDelGrupo(tabla)] = chat;
    else {
      const [columna, suTabla, suColumna] = RESPALDO.POR_SUS_FILAS[tabla];
      dados[columna] = crear(suTabla)[suColumna];
    }
    for (const [suTabla, columna, apunta] of R.APUNTAN) if (suTabla === tabla) dados[columna] = crear(apunta).id;
    if (tabla === "colmena_apps_grupos") dados.app = APP;
    return (suyo[tabla] = fila(tabla, dados));
  };
  for (const tabla of [...RESPALDO.DEL_GRUPO.chat, ...RESPALDO.DEL_GRUPO.remoteJid, ...R.tablasPorSusFilas()]) crear(tabla);
  return suyo;
}

// Two groups with everything, the bot's own tables with something, and people with something in both.
export function todoLleno() {
  fila("colmena_apps", { app: APP });
  for (const tabla of Object.keys(RESPALDO.DEL_BOT)) fila(tabla, FIJAS[tabla]);
  fila("partidos");
  fila("lista_negra", { chat: "*" });
  fila("envios_bot", { chat: "privado" });
  persona(ANA, NUMERO_ANA, "Ana", { [A]: { warn: 1, messageCount: 40, memoria: [{ dato: "le gusta el mate", fecha: 5 }] }, [B]: { warn: 2 }, [NUMERO_ANA]: { memoria: "por privado" } });
  persona(BETO, NUMERO_BETO, "Beto", { [A]: { mute: true, afk: -1 } });
  persona(CARO, "", "Caro", { [B]: { warn: 3 } });
  return { deA: llenar(A), deB: llenar(B) };
}

// A table's rows in an order that's theirs whatever order they were written in: a row loaded again is a new one.
export const enOrden = (suyas) => suyas.map((x) => [JSON.stringify(x), x]).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, x]) => x);
// Every table as it is: { table: rows }, with what each person has in each group read.
export function foto() {
  const todo = Object.fromEntries(tablas().map((tabla) => [tabla, enOrden(F.db.prepare(`SELECT * FROM "${tabla}"`).all())]));
  const leido = (texto) => {
    try {
      return JSON.parse(texto);
    } catch {
      return texto;
    }
  };
  todo.users = todo.users.map((u) => ({ ...u, inGroup: leido(u.inGroup) }));
  return todo;
}
// A photo without the numbers of what's left to do, which are new every time.
export const sinNumeros = (f) => ({ ...f, pendientes: enOrden(f.pendientes.map(({ id, ...resto }) => resto)) });
// A photo without a group: the other groups' rows, the bot's own, and of each person what they have elsewhere.
export function sinElGrupo(chat, f) {
  const resto = {};
  for (const [tabla, suyas] of Object.entries(f)) {
    const columna = columnaDelGrupo(tabla);
    if (columna) resto[tabla] = suyas.filter((x) => x[columna] !== chat);
    else if (R.tablasPorSusFilas().includes(tabla)) {
      const [suya, suTabla, suColumna] = RESPALDO.POR_SUS_FILAS[tabla];
      const delGrupo = new Set(f[suTabla].filter((x) => x[columnaDelGrupo(suTabla)] === chat).map((x) => x[suColumna]));
      resto[tabla] = suyas.filter((x) => !delGrupo.has(x[suya]));
    } else if (tabla === "users") resto[tabla] = suyas.map((u) => ({ ...u, inGroup: Object.fromEntries(Object.entries(u.inGroup).filter(([clave]) => clave !== chat)) }));
    else resto[tabla] = suyas;
  }
  return resto;
}
// The last id each table ever gave.
export const dados = () => Object.fromEntries(F.db.prepare(`SELECT name, seq FROM sqlite_sequence`).all().map((f) => [f.name, f.seq]));

// Reads a file and loads it over the group, as .restaurargrupo does: what the reading says, and what the loading does.
export function cargar(t, recibido, opciones = {}) {
  const archivo = path.resolve(carpeta(), `lista-${++leidos}.db`);
  t.after(() => fs.rmSync(archivo, { force: true }));
  const leido = L.leerBackup(recibido, archivo, R.opcionesDeLectura());
  return { ...leido, ...R.restaurar(A, archivo, { participantes: GENTE, ahora: AHORA, ...opciones }) };
}

// A file with what `cambio` writes into it by hand, over a group that has nothing: for what only a made-up file brings.
export function aMano(t, cambio) {
  F.db.prepare(`INSERT OR IGNORE INTO chats (remoteJid) VALUES (?)`).run(A);
  return archivoDe(t, cambio);
}
