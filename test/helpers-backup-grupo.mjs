// What the tests of a group's backup coming back share: reading the file (test/leer-backup.test.mjs), loading it over
// its group (test/restaurar-grupo.test.mjs) or into another one (test/restaurar-en-otro.test.mjs), and the command
// (test/grupo-restaurar.test.mjs, test/grupo-restaurar-en-otro.test.mjs). Several files and not one: each takes a
// fresh database of every table the bot has for nearly every test, and on Node 22 --test-timeout counts for a whole
// file too.
import fs from "fs";
import path from "path";
import { createHash } from "crypto";
import Database from "better-sqlite3";
import { clienteFalso, esperar, prepararBase } from "./helpers.mjs";
import { configuracion } from "../lib/configuracion.js";

// The group that's restored, and another one nothing of which may be touched.
export const A = "120363000000000001@g.us";
export const B = "120363000000000002@g.us";
// And a third one, of the same people, which nothing may touch unless a test says so.
export const C = "120363000000000003@g.us";
export const ANA = "11111111@lid";
export const BETO = "22222222@lid";
export const CARO = "33333333@lid";
export const DANI = "44444444@lid";
export const NUMERO_ANA = "59899000001@s.whatsapp.net";
export const NUMERO_BETO = "59899000002@s.whatsapp.net";
export const AHORA = Date.UTC(2026, 11, 15, 15);
export const HORA = 60 * 60 * 1000;
export const DIA = 24 * HORA;
// The day a moment falls on by the bot's calendar, which is the machine's own, written as the bot writes its days, or
// the one `antes` days before it: a day written here by hand is right in one time zone only.
export function diaDe(ms, antes = 0) {
  const d = new Date(ms);
  d.setDate(d.getDate() - antes);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// The bot's database and the modules under test, there once preparar() is through.
export let F, R, RO, L, RESPALDO, CACHE;

// Before a file's tests: a database of its own (prepararBase) and the modules, loaded after it.
export async function preparar(nombre) {
  ({ F } = await prepararBase(nombre));
  RESPALDO = await import("../lib/backup-grupo.js");
  R = await import("../lib/restaurar-grupo.js");
  RO = await import("../lib/restaurar-en-otro.js");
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

// A sticker as the bot keeps one, and a sound for it: its bytes, and the name they add up to.
export const webp = (n) => Buffer.from(`RIFF....WEBP el sticker ${n}`);
export const ogg = (n) => Buffer.from(`OggS.......................OpusHead el sonido ${n}`);
export const shaDe = (bytes) => createHash("sha256").update(bytes).digest("hex");

// What the generic filler below can't make up: the columns a file's rows are checked on (reglasDeLectura).
let cuenta = 0;
export const A_MEDIDA = {
  stickers_grupo: () => ({ sha: shaDe(webp(cuenta)), sacado: 0, sonido: shaDe(ogg(cuenta)) }),
  cumpleanos: () => ({ dia: 1 + (cuenta % 28), mes: 1 + (cuenta % 12), anio: 1990 }),
  trivia_diaria: () => ({ fecha: "2026-12-10", respuestas: cuenta + 1, aciertos: cuenta }),
  pueblos: () => ({ prosperidad: 50.5, seguridad: 40, humor: 60, dia: "2026-12-10" }),
  banco: () => ({ tasa: 50, tasa_anunciada: 48.5 }),
  mercados: () => ({ opciones: '["sí","no"]', partido: null, tipo: null }),
  servicios: () => ({ ref: "{}", opciones: "[]" }),
  banco_remates: () => ({ ref: "{}" }),
  roles_grupo: () => ({ rol: "mod" }),
  tags_personas: () => ({ tag: `tag${cuenta}`, nombre: `tag-${cuenta}` }),
  pendientes: () => ({ tipo: "recordatorio", datos: '{"texto":"algo"}', estado: "hecho" }),
  // On, heard and with nothing set as a command sets it: what a restore leaves alone, or does its own way.
  chats: () => ({ canalVeces: 4, canalCada: 3, horarioGrupo: "", iniciativa: 0, diarioDesde: 0, apagadoDesde: 0, isBanned: 0, mensajesDesde: 0, mensajesOnDesde: 0, grupoCerradoPorHorario: 0 }),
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
export const QUEDAN_DEL_CHAT = ["remoteJid", "isBanned", "mentions", "blacklistMode", "mensajesDesde", "mensajesPor", "mensajesOnDesde", "apagadoDesde", "apagadoPor", "grupoCerradoPorHorario", "horarioGrupoFalla", "catalogoMostrado", "catalogoMensaje", "canalFaltan"];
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

// Reads a file and loads it into a group that isn't the one it was made of, as .restaurargrupo en does: what the
// reading says, and what the loading does.
export function cargarEnOtro(t, recibido, opciones = {}, destino = B) {
  const archivo = path.resolve(carpeta(), `lista-${++leidos}.db`);
  t.after(() => fs.rmSync(archivo, { force: true }));
  const leido = L.leerBackup(recibido, archivo, R.opcionesDeLectura());
  return { ...leido, ...RO.restaurarEnOtro(destino, archivo, { participantes: GENTE, ahora: AHORA, ...opciones }) };
}
// What loading a file into another group would do, read the same way and changing nothing (queTraeriaEnOtro).
export function vistaEnOtro(t, recibido, opciones = {}, destino = B) {
  const archivo = path.resolve(carpeta(), `lista-${++leidos}.db`);
  t.after(() => fs.rmSync(archivo, { force: true }));
  L.leerBackup(recibido, archivo, R.opcionesDeLectura());
  return RO.queTraeriaEnOtro(archivo, destino, { participantes: GENTE, ...opciones });
}

// The whole database as it is, to go back to (volver): every table's rows as they're stored, and the last id each
// table gave.
export const guardar = () => ({ filas: Object.fromEntries(tablas().map((tabla) => [tabla, F.db.prepare(`SELECT * FROM "${tabla}" ORDER BY rowid`).all()])), dados: F.db.prepare(`SELECT name, seq FROM sqlite_sequence`).all() });
export function volver(guardado) {
  for (const tabla of tablas()) F.db.exec(`DELETE FROM "${tabla}"`);
  for (const [tabla, suyas] of Object.entries(guardado.filas)) {
    for (const f of suyas) {
      const nombres = Object.keys(f);
      F.db.prepare(`INSERT INTO "${tabla}" (${nombres.map((c) => `"${c}"`).join(", ")}) VALUES (${nombres.map(() => "?").join(", ")})`).run(...Object.values(f));
    }
  }
  F.db.exec(`DELETE FROM sqlite_sequence`);
  for (const { name, seq } of guardado.dados) F.db.prepare(`INSERT INTO sqlite_sequence (name, seq) VALUES (?, ?)`).run(name, seq);
}

// A file with what `cambio` writes into it by hand, over a group that has nothing: for what only a made-up file brings.
export function aMano(t, cambio) {
  F.db.prepare(`INSERT OR IGNORE INTO chats (remoteJid) VALUES (?)`).run(A);
  return archivoDe(t, cambio);
}

// ---------- a group that moves ----------

// Inserts a row with these columns, the rest as the table gives them (nothing or zero where it gives none and wants
// one), and returns its id.
export function ins(tabla, suya) {
  const completa = { ...suya };
  for (const c of F.db.prepare(`SELECT name, type, "notnull" AS obligatoria, dflt_value AS defecto, pk FROM pragma_table_info(?)`).all(tabla)) {
    if (!(c.name in completa) && c.obligatoria && c.defecto === null && !c.pk) completa[c.name] = /INT|REAL|BOOL/i.test(c.type) ? 0 : "";
  }
  const columnas = Object.keys(completa);
  return Number(F.db.prepare(`INSERT INTO "${tabla}" (${columnas.join(", ")}) VALUES (${columnas.map(() => "?").join(", ")})`).run(...Object.values(completa)).lastInsertRowid);
}

// A group that moves, as one really is: in the old one (A), people with stats, a record and what Claudia knows of
// them, a town with its companies, bank, elections and services, each pointing at the other's rows, with things
// waiting for their moment, and settings of its own. In the new one (B), people who were already there, and a town
// with an election running (Beto's bribe to Caro) and a championship (Ana's bet). Returns the ids there are to ask
// about.
export function mudanza(ahora = AHORA) {
  fila("colmena_apps", { app: APP });
  for (const chat of [A, B]) F.db.prepare(`INSERT OR IGNORE INTO chats (remoteJid) VALUES (?)`).run(chat);
  persona(ANA, NUMERO_ANA, "Ana", { [A]: { messageCount: 50, desde: 1000, rango: "nuevo", warn: 1, memoria: [{ dato: "toma mate amargo", fecha: 100 }], ultimaCharla: 300, redes: { instagram: "ana" } } });
  persona(BETO, NUMERO_BETO, "Beto", { [A]: { messageCount: 20, sinTagall: true, sinAura: true, mute: true }, [B]: { messageCount: 3, desde: 3000, sinAura: false, afk: -1 } });
  persona(CARO, "", "Caro", { [B]: { messageCount: 7, desde: 4000, warn: 1, memoria: [{ dato: "tiene un perro", fecha: 70 }], ultimaCharla: 80, redes: {} }, [C]: { messageCount: 1 } });
  persona(DANI, "", "Dani", { [B]: { sinTagall: true } });

  // ----- people's stats -----
  // The history's dates grow as it's written, as they do in a group: the import copies it by them.
  let fecha = 10;
  for (const [chat, usuario, monto] of [
    [A, ANA, 500],
    [A, BETO, 200],
    [B, CARO, 90],
    [B, BETO, 40],
  ]) {
    ins("urucoins", { chat, usuario, saldo: monto });
    ins("urucoins_log", { chat, usuario, cantidad: monto, motivo: "laburo", fecha: fecha++ });
    ins("urucoins_log", { chat, usuario, cantidad: -1, motivo: "casino_ruleta", fecha: fecha++ });
  }
  ins("rachas", { chat: A, usuario: ANA, dias: 5, ultimoDia: "2026-12-15", mejor: 9 });
  ins("rachas", { chat: B, usuario: CARO, dias: 2, ultimoDia: "2026-12-14", mejor: 2 });
  ins("inventario", { chat: A, usuario: ANA, item: "casa", cantidad: 1, fecha: 5 });
  ins("cumpleanos", { chat: A, usuario: BETO, dia: 3, mes: 4, fecha: 6 });
  // Beto's row there is from before the ranks: since when he's been there is his first day with a message.
  for (const fecha of ["2026-11-20", "2026-11-01"]) ins("actividad_diaria", { chat: A, usuario: BETO, fecha, mensajes: 4 });
  ins("actividad_diaria", { chat: B, usuario: CARO, fecha: "2026-12-14", mensajes: 9 });

  // ----- the town there -----
  ins("pueblos", { chat: A, nombre: "Villa Vieja", anio: 1900, fundado: 1 });
  const empresas = [ANA, BETO].map((patron, i) => ins("empresas", { chat: A, patron, tipo: "taller", nombre: `Taller ${i}`, fundada: 1 }));
  const bienes = [empresas[0], empresas[0], empresas[1]].map((empresa, i) => ins("empresas_bienes", { empresa, bien: `torno ${i}`, comprado: 1 }));
  ins("empresas_depositos", { empresa: empresas[1], monto: 70, fecha: 2 });
  ins("empresas_empleados", { empresa: empresas[0], usuario: BETO, nombre: "Beto", puesto: "tornero", sueldo: 30, desde: 3 });
  ins("empresas_ofertas", { empresa: empresas[1], usuario: ANA, puesto: "cajera", sueldo: 25, fecha: 4 });
  ins("bolsa_disponibles", { chat: A, usuario: BETO, nota: "hago de todo", desde: 5 });
  const servicios = [
    ins("servicios", { chat: A, cliente: ANA, tipo: "bien", ref: JSON.stringify({ empresa: empresas[1], bien: bienes[2], bienNombre: "El torno", empresaNombre: "Taller 1", costo: 40 }), opciones: "[]", estado: "opciones", vence: ahora + DIA, creado: 6 }),
    ins("servicios", { chat: A, cliente: BETO, tipo: "herido", ref: "{}", opciones: "[]", estado: "hecho", proveedor: ANA, vence: ahora - DIA, creado: 7 }),
  ];
  ins("servicios_resenas", { servicio: servicios[1], chat: A, proveedor: ANA, cliente: BETO, estrellas: 5, fecha: 8 });
  ins("banco", { chat: A, tasa: 40, tasa_anunciada: 42 });
  ins("banco_historia", { chat: A, dia: "2026-12-14", fecha: 9, circulante: 700, personas: 2, tasa: 40 });
  ins("banco_clientes", { chat: A, usuario: BETO, estado: "manchado", hasta: ahora + 3 * DIA });
  ins("banco_depositos", { chat: A, usuario: ANA, monto: 100, tna: 40, dias: 7, interes: 1, creado: 10, vence: ahora + 2 * DIA, estado: "abierto" });
  const prestamos = [0, 1].map((i) => ins("banco_prestamos", { chat: A, deudor: BETO, monto: 300 + i, total: 330, saldo: 200, cuota: 30, cuotas: 11, tna: 50, dias: 30, proxima: ahora + DIA, creado: 11, estado: "activo" }));
  const remate = ins("banco_remates", { chat: A, prestamo: prestamos[1], deudor: BETO, origen: "persona", clave: "auto", ref: "{}", nombre: "el auto", valor: 150, base: 100, cierra: ahora + HORA, estado: "abierto" });
  ins("banco_pujas", { remate, usuario: ANA, monto: 110, fecha: 12 });
  const cerrada = ins("elecciones", { chat: A, mes: "2026-11", anuncio: 1, cierra_inscripcion: 2, cierra_votacion: 3, estado: "cerrada", ganador: ANA });
  ins("elecciones_candidatos", { eleccion: cerrada, usuario: ANA, numero: 1, desde: 1 });
  ins("elecciones_votos", { eleccion: cerrada, votante: BETO, fecha: 2 });
  ins("elecciones_promesas", { eleccion: cerrada, chat: A, candidato: ANA, votante: BETO, monto: 10, fecha: 2, estado: "pagada" });
  const juicio = ins("elecciones_juicios", { chat: A, intendente: ANA, desde: 1, hasta: ahora + DIA, necesarias: 3, estado: "abierto" });
  ins("elecciones_firmas", { juicio, usuario: BETO, fecha: 13 });
  // A championship there: its market stays there, with its bets.
  const mercadoAlla = ins("mercados", { chat: A, titulo: "¿Villa Vieja sale campeón?", opciones: '["Sí","No"]', cierra_en: ahora + DIA, creado_por: "bot", creado: 1, estado: "abierto", tipo: "pueblo" });
  ins("apuestas_mercado", { mercado_id: mercadoAlla, usuario: BETO, opcion: 1, cantidad: 25, fecha: 1 });
  const evento = ins("pueblo_eventos", { chat: A, clave: "campeonato", desde: 1, hasta: ahora + DIA, mercado: mercadoAlla, estado: "activo" });
  ins("pueblo_diarios", { chat: A, semana: "2026-W50", numero: 7, titulares: "[]", fecha: 14 });
  ins("pueblo_hechos", { chat: A, tipo: "robo", usuario: BETO, datos: "{}", peso: 2, fecha: 15 });
  ins("pueblo_heridos", { chat: A, usuario: BETO, desde: 16 });
  ins("pueblo_memoria", { chat: A, npc: "el almacenero", usuario: ANA, motivo: "fiado", veces: 2, ultima: 17 });
  ins("tienda_estatuas", { chat: A, usuario: ANA, monto: 1000, fecha: 18 });
  ins("tienda_avisos", { chat: A, usuario: BETO, tipo: "aviso", texto: "Vendo torno", precio: 5, fecha: 19, estado: "pendiente" });
  for (const clave of ["3.20", "3.21"]) ins("novedades_vistas", { chat: A, clave, fecha: 20 });
  ins("novedades_vistas", { chat: B, clave: "3.21", fecha: 99 });
  // What waits for its moment there, and a reminder, which isn't the town's.
  for (const [tipo, id] of [
    ["banco_remate", remate],
    ["pueblo_evento_fin", evento],
    ["servicio_vence", servicios[0]],
  ]) {
    ins("pendientes", { chat: A, usuario: "", tipo, datos: JSON.stringify({ id }), ejecutar_en: ahora + HORA, estado: "pendiente", creado: 21 });
  }
  ins("pendientes", { chat: A, usuario: ANA, tipo: "recordatorio", datos: '{"texto":"el asado"}', ejecutar_en: ahora + DIA, estado: "pendiente", creado: 22 });

  // ----- the town here -----
  ins("pueblos", { chat: B, nombre: "Villa Nueva", anio: 1950, fundado: 1 });
  const eleccion = ins("elecciones", { chat: B, mes: "2026-12", anuncio: 1, cierra_inscripcion: ahora + DIA, cierra_votacion: ahora + 2 * DIA, estado: "campana" });
  ins("elecciones_candidatos", { eleccion, usuario: BETO, numero: 1, desde: 1 });
  ins("elecciones_promesas", { eleccion, chat: B, candidato: BETO, votante: CARO, monto: 20, fecha: 1, estado: "pendiente" });
  const mercado = ins("mercados", { chat: B, titulo: "¿Villa Nueva sale campeón?", opciones: '["Sí","No"]', cierra_en: ahora + DIA, creado_por: "bot", creado: 1, estado: "abierto", tipo: "pueblo" });
  ins("apuestas_mercado", { mercado_id: mercado, usuario: ANA, opcion: 0, cantidad: 15, fecha: 1 });
  const eventoAca = ins("pueblo_eventos", { chat: B, clave: "campeonato", desde: 1, hasta: ahora + DIA, mercado, estado: "activo" });
  const empresaAca = ins("empresas", { chat: B, patron: CARO, tipo: "bar", nombre: "El Bar", fundada: 1 });
  ins("empresas_bienes", { empresa: empresaAca, bien: "heladera", comprado: 1 });
  // A one-day job of that company's, which isn't the town's: it stays, and its company goes.
  const changa = ins("bolsa_changas", { chat: B, empresa: empresaAca, patron: CARO, titulo: "mozo por un día", paga: 10, vence: ahora + HORA, creada: 1, estado: "abierta" });
  ins("pendientes", { chat: B, usuario: "", tipo: "pueblo_evento_fin", datos: JSON.stringify({ id: eventoAca }), ejecutar_en: ahora + HORA, estado: "pendiente", creado: 23 });
  ins("pendientes", { chat: B, usuario: CARO, tipo: "recordatorio", datos: '{"texto":"el dentista"}', ejecutar_en: ahora + DIA, estado: "pendiente", creado: 24 });

  // ----- the record, the settings and what Claudia knows -----
  for (const [chat, usuario, motivo] of [
    [A, ANA, "spam"],
    [A, ANA, "flood"],
    [B, CARO, "insultos"],
  ]) {
    ins("antecedentes", { chat, usuario, tipo: "advertencia", motivo, dadoPor: "mod@lid", fecha: 25 });
  }
  ins("lista_negra", { chat: A, jid: "59899000009@s.whatsapp.net", lid: "99999999@lid", reason: "estafa", dateAdded: 26, addedBy: ANA });
  ins("lista_negra", { chat: B, jid: "59899000008@s.whatsapp.net", lid: "", reason: "spam", dateAdded: 27, addedBy: CARO });
  F.updateChat(A, { casino: 0, antiFlood: 1, reglas: "Nada de spam", pueblo: 1, iniciativa: 1, diarioDesde: 5, mentions: 0, blacklistMode: 1 });
  F.updateChat(B, { horarioGrupo: "08:00-23:00", grupoCerradoPorHorario: 1, welcome: 0 });
  ins("roles_grupo", { chat: A, usuario: BETO, rol: "mod", dadoPor: ANA, fecha: 28 });
  ins("roles_grupo", { chat: B, usuario: CARO, rol: "admin", dadoPor: "owner@lid", fecha: 29 });
  ins("chat_blacklist", { remoteJid: A, command: "ruleta" });
  ins("chat_blacklist", { remoteJid: B, command: "tagall" });
  ins("colmena_apps_grupos", { chat: A, app: APP, desde: 30 });
  for (const [chat, texto] of [
    [A, "El asado es los sábados"],
    [A, "Acá se toma mate"],
    [B, "Nota de acá"],
  ]) {
    ins("memoria_grupo", { chat, texto, autor: ANA, fecha: 31 });
  }
  ins("diario_grupo", { chat: A, dia: "2026-12-14", texto: "Un día tranquilo", hasta: 32 });

  // ----- what each one chose -----
  for (const [chat, usuario, palabra] of [
    [A, BETO, "bici"],
    [A, BETO, "termo"],
    [B, DANI, "mate"],
  ]) {
    ins("alertas_compraventa", { chat, usuario, palabra, creada: 33 });
  }
  ins("tags_personas", { chat: A, usuario: BETO, tag: "backend", nombre: "back-end", creado: 33 });
  ins("tags_personas", { chat: B, usuario: DANI, tag: "node", nombre: "node", creado: 33 });
  ins("espias_agentes", { chat: A, usuario: ANA, jid: "", emoji: "🐊", desde: 34 });
  ins("espias_agentes", { chat: B, usuario: DANI, jid: "", emoji: "🦊", desde: 35 });
  return { empresas, bienes, servicios, prestamos, remate, evento, mercado, mercadoAlla, eventoAca, empresaAca, changa };
}

// ---------- the command ----------

// A client that keeps what goes out as a file with what the file had when it went: the plugin takes it away after.
// grupos: what WhatsApp says of each group, { chat: { subject, participants } }.
export function clienteDeGrupos(grupos = {}) {
  const client = clienteFalso();
  client.archivos = [];
  client.pedidas = [];
  client.groupMetadata = async (chat) => {
    client.pedidas.push(chat);
    if (!grupos[chat]) throw new Error("item-not-found");
    return { id: chat, ...grupos[chat] };
  };
  client.listas = 0;
  client.groupFetchAllParticipating = async () => {
    client.listas++;
    if (!grupos) throw new Error("timed out");
    return Object.fromEntries(Object.entries(grupos).map(([chat, g]) => [chat, { id: chat, ...g }]));
  };
  client.sendFile = async (chat, archivo, nombre, caption, quoted, ptt, opciones) => {
    const base = new Database(fs.readFileSync(archivo));
    const saldos = base.prepare(`SELECT chat, usuario, saldo FROM urucoins ORDER BY usuario`).all();
    base.close();
    client.archivos.push({ chat, nombre, caption, opciones, saldos });
    return {};
  };
  return client;
}
export const textos = () => globalThis.enviados.filter((e) => e.msg?.text).map((e) => [e.chat, e.msg.text]);
export const DE_ANA = { sender: ANA, senderJid: NUMERO_ANA };
export const DE_BETO = { sender: BETO, senderJid: NUMERO_BETO };
export const DE_CARO = { sender: CARO, senderJid: "" };
export const OWNER = { sender: "99999999@lid", senderJid: "59899111222@s.whatsapp.net" };
// Ana created the group, Beto is an admin of it and Caro is in it.
export const SUYOS = [
  { id: ANA, admin: "superadmin" },
  { id: BETO, admin: "admin" },
  { id: CARO, admin: null },
  { id: OWNER.sender, admin: "admin" },
];
export const VENTAS = { [A]: { subject: "Ventas del barrio", participants: SUYOS } };
// And another group, which Beto created, with the bot's owner and Caro as its admins.
export const CON_OTRO = {
  ...VENTAS,
  [B]: {
    subject: "Otro",
    participants: [
      { id: BETO, admin: "superadmin" },
      { id: CARO, admin: "admin" },
      { id: OWNER.sender, admin: "admin" },
    ],
  },
};
export const porPrivado = (quien) => ({ chat: quien.senderJid || quien.sender, isGroup: false, sender: quien.sender, senderJid: quien.senderJid || "" });
// A message by private with a file: replying to it, or the file itself with the command written on it.
export function conArchivo(quien, bytes, { citado = true, pesa = bytes.length } = {}) {
  const adjunto = { mediaType: "documentMessage", mediaMessage: { documentMessage: { fileLength: pesa, fileName: "backup.db", bytes } } };
  return { ...porPrivado(quien), ...(citado ? { quoted: adjunto } : adjunto) };
}
export const copiasDeLaBase = () => (fs.existsSync("database/backups") ? fs.readdirSync("database/backups").filter((f) => /^antes-de-restaurargrupo-.*\.db$/.test(f)) : []);
export const MINUTO = 60 * 1000;
export function callarErrores(t) {
  const original = console.error;
  const vistos = [];
  console.error = (...a) => vistos.push(a);
  t.after(() => (console.error = original));
  return vistos;
}
// What a call gives, or SIGUE if it was left waiting behind a gate the test holds closed: awaited as it is, a call that
// got through where it shouldn't would wait there for good, and the file would never end.
export const SIGUE = "sigue esperando";
export const pronto = async (promesa) => {
  const corte = new AbortController();
  try {
    return await Promise.race([promesa, esperar(2000, SIGUE, { signal: corte.signal })]);
  } finally {
    corte.abort();
  }
};
