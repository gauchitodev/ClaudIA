import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import Database from "better-sqlite3";
import { prepararBase, clienteFalso } from "./helpers.mjs";
import { configuracion } from "../lib/configuracion.js";
import { RITMO } from "../lib/ritmo.js";

// The group the backup is of, and another one nothing of which may go.
const A = "120363000000000001@g.us";
const B = "120363000000000002@g.us";
const ANA = "ana@lid";
const BETO = "beto@lid";
const CARO = "caro@lid";
const NUMERO_ANA = "59899000001@s.whatsapp.net";
const NUMERO_BETO = "59899000002@s.whatsapp.net";
const OWNER = { sender: "owner@lid", senderJid: "59899111222@s.whatsapp.net" };
const AHORA = Date.UTC(2026, 11, 15, 15);

// Whose each table is, written here and not taken from the module, so that one it stopped copying shows, and a new
// table nobody said anything of. The ones with a column for the group that are the bot's all the same:
const CON_CHAT_Y_DEL_BOT = ["backups_semanales", "calificaciones", "solicitudes_adopcion", "solicitudes_pareja"];
// the ones without one that are a group's through another table's rows:
const POR_SUS_FILAS = {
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
// and the ones that are nobody's group.
const DEL_BOT = [
  "apellidos",
  "avisos_owner",
  "backups_semanales",
  "calificaciones",
  "canal_bot",
  "canal_etiqueta",
  "colmena_apps",
  "conexion_rechazos",
  "conexion_tramos",
  "consumo_ia",
  "encargos_usos",
  "exparejas",
  "familia_hijos",
  "mantenimiento_pendiente",
  "parejas",
  "pueblo_ilustraciones",
  "reenvios_perdidos",
  "settings",
  "solicitudes_adopcion",
  "solicitudes_pareja",
];
// A row the generic filler below can't make up: these tables take a single row, with id 1.
const FIJAS = { canal_bot: { id: 1 }, canal_etiqueta: { id: 1 } };

let F, R, P, plugin, CACHE, ponerAlDia;

before(async () => {
  ({ F } = await prepararBase("backup-grupo"));
  R = await import("../lib/backup-grupo.js");
  P = await import("../plugins/grupo-backup.js");
  plugin = P.default;
  CACHE = await import("../lib/cache-grupos.js");
  ({ ponerAlDia } = await import("../database-schema.js"));
  configuracion.botVersion = "v9.9.9";
});

const tablas = () =>
  F.db
    .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`)
    .all()
    .map((t) => t.name);
const columnasDe = (tabla, base = F.db) => base.prepare(`PRAGMA table_info("${tabla}")`).all();
const leer = (base, tabla) => base.prepare(`SELECT * FROM "${tabla}" ORDER BY rowid`).all();
const carpeta = () => path.join("database", "backups", "grupos");
const enLaCarpeta = () => (fs.existsSync(carpeta()) ? fs.readdirSync(carpeta()) : []);
// The databases attached to the bot's, by name: its own, "main". Not "temp", which SQLite opens when it needs it.
const enganchadas = () =>
  F.db
    .pragma("database_list")
    .map((d) => d.name)
    .filter((nombre) => nombre !== "temp");

beforeEach(() => {
  for (const tabla of tablas()) F.db.exec(`DELETE FROM "${tabla}"`);
  fs.rmSync("database/backups", { recursive: true, force: true });
  fs.rmSync("database/stickers", { recursive: true, force: true });
  P._olvidar();
  P._dep.ahora = () => Date.now();
  CACHE.vaciar();
});

// A row for a table with something in every column: what's given, and in the rest a value of the column's type that
// no other row has (most keys are the group and something else; a few are one column alone). Returns the row.
let cuenta = 0;
function fila(tabla, dados = {}) {
  const valores = {};
  for (const c of columnasDe(tabla)) {
    cuenta++;
    if (c.name in dados) valores[c.name] = dados[c.name];
    else if (/INT|BOOL/i.test(c.type)) valores[c.name] = cuenta;
    else if (/REAL/i.test(c.type)) valores[c.name] = cuenta + 0.5;
    else if (/BLOB/i.test(c.type)) valores[c.name] = Buffer.from(`blob ${cuenta}`);
    else valores[c.name] = `${c.name} ${cuenta}`;
  }
  const nombres = Object.keys(valores);
  F.db.prepare(`INSERT INTO "${tabla}" (${nombres.map((c) => `"${c}"`).join(", ")}) VALUES (${nombres.map(() => "?").join(", ")})`).run(...Object.values(valores));
  return valores;
}

// Someone's data in each group (users.inGroup), as it's stored.
function persona(lid, jid, nombre, inGroup) {
  F.db.prepare(`INSERT INTO users (lid, jid, pushName, inGroup, apodo, genero, banned) VALUES (?, ?, ?, ?, 'apodo', 'mujer', 1)`).run(lid, jid, nombre, typeof inGroup === "string" ? inGroup : JSON.stringify(inGroup));
}

// The file of a group, opened, and taken away at the end of the test.
function abrir(t, chat, datos = {}) {
  const copia = R.armarBackup(chat, { nombre: "Ventas del barrio", pidio: ANA, ahora: AHORA, ...datos });
  const base = new Database(copia.archivo, { readonly: true });
  t.after(() => {
    base.close();
    fs.rmSync(copia.archivo, { force: true });
  });
  return { copia, base };
}

// ---------- whose each table is ----------

test("cada tabla de la base dice de quién son sus filas: de un grupo por una columna, de un grupo por las filas de otra, de cada persona o del bot", () => {
  const todas = tablas();
  const clasificadas = [...R.DEL_GRUPO.chat, ...R.DEL_GRUPO.remoteJid, ...Object.keys(R.POR_SUS_FILAS), ...Object.keys(R.DEL_BOT), R.PERSONAS];
  // Each one once, and none that isn't a table any more.
  assert.deepEqual([...clasificadas].sort(), [...todas].sort());
  // A table with a column for the group is the group's by it, but for the ones that are the bot's.
  for (const columna of ["chat", "remoteJid"]) {
    const conEsa = todas.filter((t) => columnasDe(t).some((c) => c.name === columna) && !CON_CHAT_Y_DEL_BOT.includes(t));
    assert.deepEqual([...R.DEL_GRUPO[columna]].sort(), conEsa.sort(), `las tablas con la columna ${columna}`);
  }
  assert.deepEqual(Object.keys(R.DEL_GRUPO), ["chat", "remoteJid"]);
  assert.deepEqual(R.POR_SUS_FILAS, POR_SUS_FILAS);
  for (const [tabla, [columna, suTabla, suColumna]] of Object.entries(R.POR_SUS_FILAS)) {
    assert.ok(columnasDe(tabla).some((c) => c.name === columna), `${tabla}.${columna}`);
    assert.ok(R.DEL_GRUPO.chat.includes(suTabla) || R.DEL_GRUPO.remoteJid.includes(suTabla), `${suTabla} es de un grupo`);
    assert.ok(columnasDe(suTabla).some((c) => c.name === suColumna), `${suTabla}.${suColumna}`);
  }
  assert.deepEqual(Object.keys(R.DEL_BOT).sort(), [...DEL_BOT].sort());
  for (const [tabla, porQue] of Object.entries(R.DEL_BOT)) assert.ok(typeof porQue === "string" && porQue.length > 10, `${tabla} dice por qué`);
  assert.equal(R.PERSONAS, "users");
});

// ---------- the file ----------

test("armarBackup: el archivo tiene las filas del grupo de cada tabla, tal cual, y ninguna de otro grupo ni del bot", (t) => {
  const deA = {};
  const deB = {};
  for (const [columna, suyas] of Object.entries(R.DEL_GRUPO)) {
    for (const tabla of suyas) {
      deA[tabla] = fila(tabla, { [columna]: A });
      deB[tabla] = fila(tabla, { [columna]: B });
    }
  }
  for (const [tabla, [columna, suTabla, suColumna]] of Object.entries(R.POR_SUS_FILAS)) {
    deA[tabla] = fila(tabla, { [columna]: deA[suTabla][suColumna] });
    deB[tabla] = fila(tabla, { [columna]: deB[suTabla][suColumna] });
  }
  for (const tabla of Object.keys(R.DEL_BOT)) fila(tabla, FIJAS[tabla]);
  // Under the keys that are no group's: the blacklist of every group, the private chats' sends, the bot's periods.
  fila("lista_negra", { chat: "*" });
  fila("envios_bot", { chat: "privado" });
  fila("periodos_cerrados", { chat: "backup" });

  const antes = Object.fromEntries(tablas().map((tabla) => [tabla, leer(F.db, tabla)]));
  const { copia, base } = abrir(t, A);
  const delGrupo = [...R.DEL_GRUPO.chat, ...R.DEL_GRUPO.remoteJid, ...Object.keys(R.POR_SUS_FILAS)];
  for (const tabla of delGrupo) assert.deepEqual(leer(base, tabla), [deA[tabla]], tabla);
  for (const tabla of Object.keys(R.DEL_BOT)) assert.deepEqual(leer(base, tabla), [], tabla);
  assert.deepEqual(leer(base, "users"), []);
  assert.deepEqual(Object.keys(copia), ["archivo", "bytes"]);
  assert.equal(copia.bytes, fs.statSync(copia.archivo).size);
  // It reads: the bot's database is as it was, with nothing left attached to it.
  for (const tabla of tablas()) assert.deepEqual(leer(F.db, tabla), antes[tabla], tabla);
  assert.deepEqual(enganchadas(), ["main"]);
});

test("armarBackup: una columna que quedó de una versión vieja, y que una base nueva no tiene, no va ni lo frena", (t) => {
  F.db.exec(`ALTER TABLE urucoins ADD COLUMN de_antes TEXT`);
  t.after(() => F.db.exec(`ALTER TABLE urucoins DROP COLUMN de_antes`));
  F.db.prepare(`INSERT INTO urucoins (chat, usuario, saldo, de_antes) VALUES (?, ?, 100, 'lo que nadie lee')`).run(A, ANA);
  const { base } = abrir(t, A);
  assert.deepEqual(leer(base, "urucoins"), [{ chat: A, usuario: ANA, saldo: 100 }]);
});

test("armarBackup: de la gente, solo quien tiene algo en el grupo, con lo suyo de ese grupo, su id y su nombre; ni su número ni lo que es del bot", (t) => {
  const enA = { warn: 2, mute: true, messageCount: 40, desde: 1000, memoria: ["le gusta el mate"], ultimaCharla: 5000 };
  persona(ANA, NUMERO_ANA, "Ana", { [A]: enA, [B]: { warn: 1, memoria: ["de otro grupo"] }, [NUMERO_ANA]: { memoria: ["por privado"] } });
  persona(BETO, NUMERO_BETO, "Beto", { [B]: { warn: 3 } });
  persona(CARO, "", "Caro", {});
  // One that doesn't parse: nothing the bot can read either, and it doesn't stop the rest.
  persona("rota@lid", "", "Rota", `{"${A}": {`);
  const { copia, base } = abrir(t, A);
  const gente = leer(base, "users");
  assert.deepEqual(
    gente.map((u) => [u.lid, u.pushName, JSON.parse(u.inGroup)]),
    [[ANA, "Ana", { [A]: enA }]],
  );
  // The rest of the row, as a new one starts.
  const { lid, pushName, inGroup, ...resto } = gente[0];
  assert.deepEqual(resto, { jid: null, banned: 0, couple: "", coupleTime: -1, couplesHistory: "[]", commandAttempts: 0, lastmining: 0, married: "", marriedTime: -1, mute: 0, warn: 0, memoria: "", timestamp: null, apodo: "", genero: "", sinMusicaHasta: 0 });
  assert.ok(!fs.readFileSync(copia.archivo).includes("de otro grupo"));
  assert.ok(!fs.readFileSync(copia.archivo).includes("59899000001"));
});

// A sticker's file as the bot keeps it (lib/stickers-grupo.js): database/stickers/<sha>.webp.
function sticker(chat, sha, { sacado = 0, conArchivo = true } = {}) {
  F.db.prepare(`INSERT INTO stickers_grupo (chat, sha, autor, veces, primero, ultimo, sacado) VALUES (?, ?, ?, 1, 1, 1, ?)`).run(chat, sha, ANA, sacado);
  F.db.prepare(`INSERT OR IGNORE INTO stickers_descripcion (sha, descripcion) VALUES (?, ?)`).run(sha, `lo que muestra ${sha.slice(0, 2)}`);
  if (!conArchivo) return;
  fs.mkdirSync("database/stickers", { recursive: true });
  fs.writeFileSync(`database/stickers/${sha}.webp`, `RIFF....WEBP de ${sha.slice(0, 2)}`);
}

test("armarBackup: los archivos de los stickers que el grupo tiene van adentro, con lo que la IA vio en ellos; no el de uno sacado ni los de otro grupo", (t) => {
  const [suyo, compartido, sacado, sinArchivo, ajeno] = ["a1", "b2", "c3", "d4", "e5"].map((x) => x.repeat(32));
  sticker(A, suyo);
  sticker(A, compartido);
  sticker(B, compartido);
  sticker(A, sacado, { sacado: 1 });
  sticker(A, sinArchivo, { conArchivo: false });
  sticker(B, ajeno);
  // A sha that isn't one names no file: not one outside the stickers' folder either.
  F.db.prepare(`INSERT INTO stickers_grupo (chat, sha, autor, veces, primero, ultimo) VALUES (?, '../../fuera', ?, 1, 1, 1)`).run(A, ANA);
  fs.writeFileSync("fuera.webp", "RIFF....WEBP de afuera");
  t.after(() => fs.rmSync("fuera.webp", { force: true }));
  const { base } = abrir(t, A);
  assert.deepEqual(
    base.prepare(`SELECT sha, CAST(webp AS TEXT) AS webp FROM backup_stickers ORDER BY sha`).all(),
    [
      { sha: suyo, webp: "RIFF....WEBP de a1" },
      { sha: compartido, webp: "RIFF....WEBP de b2" },
    ],
  );
  // The rows, all of the group's: the one taken out is how it's known not to keep it again.
  assert.deepEqual(base.prepare(`SELECT sha, sacado FROM stickers_grupo ORDER BY sha`).all(), ["../../fuera", suyo, compartido, sacado, sinArchivo].map((sha) => ({ sha, sacado: sha === sacado ? 1 : 0 })));
  assert.deepEqual(base.prepare(`SELECT sha, descripcion FROM stickers_descripcion ORDER BY sha`).all(), [suyo, compartido, sacado, sinArchivo].map((sha) => ({ sha, descripcion: `lo que muestra ${sha.slice(0, 2)}` })));
});

test("armarBackup: con cada sticker va su sonido, el que tiene en ese grupo, y lo que la IA escuchó en él", (t) => {
  const [uno, dos, mudo, sinArchivo, raro] = ["a1", "b2", "c3", "d4", "e5"].map((x) => x.repeat(32));
  const [suyo, ajeno, perdido] = ["0a", "0b", "0c"].map((x) => x.repeat(32));
  const suena = (chat, sha, sonido) => F.db.prepare(`UPDATE stickers_grupo SET sonido = ? WHERE chat = ? AND sha = ?`).run(sonido, chat, sha);
  for (const sha of [uno, dos, mudo, sinArchivo, raro]) sticker(A, sha);
  sticker(B, mudo);
  // Two of them with the same sound: its file goes once.
  suena(A, uno, suyo);
  suena(A, dos, suyo);
  suena(B, mudo, ajeno); // the same image, with a sound the other group gave it
  suena(A, sinArchivo, perdido);
  suena(A, raro, "../../fuera"); // a name that isn't one names no file
  for (const sonido of [suyo, ajeno, "../../fuera"]) fs.writeFileSync(`database/stickers/${sonido}.sonido`, `OggS de ${sonido.slice(0, 2)}`);
  t.after(() => fs.rmSync("fuera.sonido", { force: true }));
  for (const sonido of [suyo, ajeno]) F.db.prepare(`INSERT INTO stickers_sonido (sha, descripcion) VALUES (?, ?)`).run(sonido, `lo que suena en ${sonido.slice(0, 2)}`);
  const { base } = abrir(t, A);
  assert.deepEqual(
    base.prepare(`SELECT sha, CAST(webp AS TEXT) AS archivo FROM backup_stickers ORDER BY sha`).all(),
    [{ sha: suyo, archivo: "OggS de 0a" }, ...[uno, dos, mudo, sinArchivo, raro].map((sha) => ({ sha, archivo: `RIFF....WEBP de ${sha.slice(0, 2)}` }))],
  );
  assert.deepEqual(base.prepare(`SELECT sonido FROM stickers_grupo ORDER BY sha`).pluck().all(), [suyo, suyo, null, perdido, "../../fuera"]);
  assert.deepEqual(base.prepare(`SELECT sha, descripcion FROM stickers_sonido`).all(), [{ sha: suyo, descripcion: "lo que suena en 0a" }]);
});

test("armarBackup: el archivo dice de qué grupo es, de cuándo, quién lo pidió y con qué versión, y es una base sana y sin índices que ponerAlDia completa sin tocarle una fila", (t) => {
  fila("urucoins", { chat: A });
  fila("urucoins_log", { chat: A });
  persona(ANA, NUMERO_ANA, "Ana", { [A]: { warn: 1 } });
  const { copia, base } = abrir(t, A, { nombre: "Los de siempre" });
  assert.deepEqual(Object.fromEntries(leer(base, "backup_info").map((f) => [f.clave, f.valor])), { formato: "1", version: "v9.9.9", grupo: A, nombre: "Los de siempre", fecha: String(AHORA), pidio: ANA });
  assert.deepEqual(base.pragma("quick_check"), [{ quick_check: "ok" }]);
  const indices = (b) => b.prepare(`SELECT name FROM sqlite_master WHERE type = 'index' AND sql IS NOT NULL ORDER BY name`).all().map((i) => i.name);
  assert.deepEqual(indices(base), []);
  // Every table of the bot's, and the file's own two.
  const suyas = base.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`).all().map((x) => x.name);
  assert.deepEqual(suyas.sort(), [...tablas(), "backup_info", "backup_stickers"].sort());
  for (const tabla of tablas()) assert.deepEqual(columnasDe(tabla, base).map((c) => c.name), columnasDe(tabla).map((c) => c.name), tabla);

  // Lighter than a new database of the bot's: what it would weigh with the indexes, or with the room they left.
  const nueva = new Database(":memory:");
  ponerAlDia(nueva);
  const pesoDeUnaNueva = nueva.serialize().length;
  nueva.close();
  assert.ok(copia.bytes < pesoDeUnaNueva, `${copia.bytes} < ${pesoDeUnaNueva}`);

  // As a later version would read it: brought up to date, it has the bot's indexes again and the same rows.
  const leida = new Database(fs.readFileSync(copia.archivo));
  t.after(() => leida.close());
  const filasDe = (b) => Object.fromEntries(["urucoins", "urucoins_log", "users", "backup_info"].map((tabla) => [tabla, leer(b, tabla)]));
  const antes = filasDe(leida);
  ponerAlDia(leida);
  assert.deepEqual(indices(leida), indices(F.db));
  assert.ok(indices(leida).length > 30);
  assert.deepEqual(filasDe(leida), antes);
});

test("armarBackup: si falla a medio hacer no queda el archivo ni nada enganchado a la base, y el siguiente sale; lo que no es un grupo no se copia", (t) => {
  fila("urucoins", { chat: A });
  const falla = {
    toString() {
      throw new Error("falla de prueba");
    },
  };
  assert.throws(() => R.armarBackup(A, { nombre: falla, pidio: ANA, ahora: AHORA }), /falla de prueba/);
  assert.deepEqual(enLaCarpeta(), []);
  assert.deepEqual(enganchadas(), ["main"]);
  const { base } = abrir(t, A);
  assert.equal(leer(base, "urucoins").length, 1);

  for (const chat of ["privado", NUMERO_ANA, ANA, "*", "", null, undefined, `${A}" OR 1`, `x"@g.us`]) assert.throws(() => R.armarBackup(chat), /el backup es de un grupo/, String(chat));
  assert.deepEqual(enganchadas(), ["main"]);
});

test("armarBackup: lo que quedó en la carpeta de un backup que no llegó a mandarse se va con el siguiente, pasada una hora", (t) => {
  fs.mkdirSync(carpeta(), { recursive: true });
  const viejo = path.join(carpeta(), "viejo.db");
  const reciente = path.join(carpeta(), "reciente.db");
  const otraCosa = path.join(carpeta(), "notas.txt");
  for (const archivo of [viejo, reciente, otraCosa]) fs.writeFileSync(archivo, "x");
  const hace = (ms) => new Date(Date.now() - ms);
  fs.utimesSync(viejo, hace(R.BACKUP_GRUPO.VIEJO_MS + 60e3), hace(R.BACKUP_GRUPO.VIEJO_MS + 60e3));
  fs.utimesSync(otraCosa, hace(R.BACKUP_GRUPO.VIEJO_MS + 60e3), hace(R.BACKUP_GRUPO.VIEJO_MS + 60e3));
  fs.utimesSync(reciente, hace(R.BACKUP_GRUPO.VIEJO_MS - 60e3), hace(R.BACKUP_GRUPO.VIEJO_MS - 60e3));
  const { copia } = abrir(t, A, { ahora: Date.now() });
  assert.deepEqual(enLaCarpeta().sort(), [path.basename(copia.archivo), "notas.txt", "reciente.db"].sort());
});

test("nombreDeArchivo: el nombre del grupo con lo que un nombre de archivo lleva en cualquier teléfono, y el día; sin nada que sirva, el id", () => {
  const dia = `${new Date(AHORA).getFullYear()}-${String(new Date(AHORA).getMonth() + 1).padStart(2, "0")}-${String(new Date(AHORA).getDate()).padStart(2, "0")}`;
  assert.equal(R.nombreDeArchivo("Ventas del barrio", A, AHORA), `backup-Ventas-del-barrio-${dia}.db`);
  assert.equal(R.nombreDeArchivo("  ¡Ñandú & cía.! 🛒 Año 2026  ", A, AHORA), `backup-Nandu-cia-Ano-2026-${dia}.db`);
  assert.equal(R.nombreDeArchivo("../../etc/passwd", A, AHORA), `backup-etc-passwd-${dia}.db`);
  assert.equal(R.nombreDeArchivo("🔥🔥", A, AHORA), `backup-120363000000000001-${dia}.db`);
  assert.equal(R.nombreDeArchivo("", A, AHORA), `backup-120363000000000001-${dia}.db`);
  // Up to 40 characters of the name, without ending on a dash.
  assert.equal(R.nombreDeArchivo(`${"a".repeat(39)} bcd`, A, AHORA), `backup-${"a".repeat(39)}-${dia}.db`);
});

// ---------- who may ----------

test("quienPuede: quien creó el grupo; un admin solo si quien lo creó ya no está; nadie más", () => {
  const conCreador = [
    { id: ANA, admin: "superadmin" },
    { id: BETO, admin: "admin" },
    { id: CARO, admin: null },
  ];
  assert.deepEqual(R.quienPuede(conCreador, { lid: ANA }), { puede: true, hayCreador: true });
  assert.deepEqual(R.quienPuede(conCreador, { lid: BETO }), { puede: false, hayCreador: true });
  assert.deepEqual(R.quienPuede(conCreador, { lid: CARO }), { puede: false, hayCreador: true });
  assert.deepEqual(R.quienPuede(conCreador, { lid: "nadie@lid" }), { puede: false, hayCreador: true });
  const sinCreador = [
    { id: BETO, admin: "admin" },
    { id: CARO, admin: null },
  ];
  assert.deepEqual(R.quienPuede(sinCreador, { lid: BETO }), { puede: true, hayCreador: false });
  assert.deepEqual(R.quienPuede(sinCreador, { lid: CARO }), { puede: false, hayCreador: false });
  assert.deepEqual(R.quienPuede(sinCreador, { lid: ANA }), { puede: false, hayCreador: false });
  // A group that lists its people by number: by the number the message brings.
  const porNumero = [
    { id: NUMERO_ANA, admin: "superadmin" },
    { id: NUMERO_BETO, lid: BETO, admin: "admin" },
  ];
  assert.equal(R.quienPuede(porNumero, { lid: ANA, jid: NUMERO_ANA }).puede, true);
  assert.equal(R.quienPuede(porNumero, { lid: ANA, jid: null }).puede, false);
  assert.equal(R.quienPuede(porNumero, { lid: BETO, jid: NUMERO_BETO }).puede, false);
  // A group the bot's own account made: nobody to ask it of, so any of its admins; and the bot's account itself
  // never, creator or admin.
  const BOT = "bot@lid";
  const delBot = [
    { id: BOT, admin: "superadmin" },
    { id: BETO, admin: "admin" },
    { id: CARO, admin: null },
  ];
  assert.deepEqual(R.quienPuede(delBot, { lid: BETO }), { puede: true, hayCreador: false });
  assert.deepEqual(R.quienPuede(delBot, { lid: CARO }), { puede: false, hayCreador: false });
  assert.deepEqual(R.quienPuede(delBot, { lid: BOT, jid: "bot@s.whatsapp.net" }), { puede: false, hayCreador: false });
  assert.deepEqual(R.quienPuede([{ id: BOT, admin: "admin" }, ...sinCreador], { lid: BOT }), { puede: false, hayCreador: false });
  assert.deepEqual(R.quienPuede([{ id: BOT, admin: "admin" }, ...conCreador], { lid: BOT }), { puede: false, hayCreador: true });
  // By the account the client says is the bot's.
  assert.deepEqual(R.quienPuede(delBot, { lid: BETO }, { user: { lid: "otro@lid", id: "otro@s.whatsapp.net" } }), { puede: false, hayCreador: true });
  // Without a list of the group, nobody.
  for (const lista of [null, undefined, []]) assert.deepEqual(R.quienPuede(lista, { lid: ANA, jid: NUMERO_ANA }), { puede: false, hayCreador: false });
  assert.deepEqual(R.quienPuede(conCreador, {}), { puede: false, hayCreador: true });
});

// ---------- sending it ----------

// A client that keeps what goes out as a file with what the file had when it went: the plugin takes it away after.
// groups: what WhatsApp says of each group, { chat: { subject, participants } }.
function cliente(grupos = {}) {
  const client = clienteFalso();
  client.archivos = [];
  client.pedidas = [];
  client.groupMetadata = async (chat) => {
    client.pedidas.push(chat);
    if (!grupos[chat]) throw new Error("item-not-found");
    return { id: chat, ...grupos[chat] };
  };
  client.groupFetchAllParticipating = async () => Object.fromEntries(Object.entries(grupos).map(([chat, g]) => [chat, { id: chat, ...g }]));
  client.sendFile = async (chat, archivo, nombre, caption, quoted, ptt, opciones) => {
    const contenido = fs.readFileSync(archivo);
    const base = new Database(contenido);
    const info = Object.fromEntries(base.prepare(`SELECT clave, valor FROM backup_info`).all().map((f) => [f.clave, f.valor]));
    const saldos = base.prepare(`SELECT chat, usuario, saldo FROM urucoins ORDER BY usuario`).all();
    base.close();
    client.archivos.push({ chat, archivo, nombre, caption, quoted, ptt, opciones, bytes: contenido.length, info, saldos });
    return {};
  };
  return client;
}
const textos = () => globalThis.enviados.filter((e) => e.msg?.text).map((e) => [e.chat, e.msg.text]);
const enElGrupo = (quien, chat = A) => ({ chat, isGroup: true, sender: quien.sender, senderJid: quien.senderJid || "" });
const porPrivado = (quien) => ({ chat: quien.senderJid || quien.sender, isGroup: false, sender: quien.sender, senderJid: quien.senderJid || "" });
const DE_ANA = { sender: ANA, senderJid: NUMERO_ANA };
const DE_BETO = { sender: BETO, senderJid: NUMERO_BETO };
const DE_CARO = { sender: CARO, senderJid: "" };
const saldo = (chat, usuario, n) => F.db.prepare(`INSERT INTO urucoins (chat, usuario, saldo) VALUES (?, ?, ?)`).run(chat, usuario, n);

test("quienesPueden: quien creó el grupo, o cada admin si no está, y nunca la cuenta del bot; los mismos a los que quienPuede deja", async () => {
  const { identidadDelGrupo } = await import("../lib/identidad.js");
  const BOT = "bot@lid";
  const DANI = "dani@lid";
  const ids = (lista, client) => R.quienesPueden(lista, client).map((p) => p.id);
  const conCreador = [
    { id: ANA, admin: "superadmin" },
    { id: BETO, admin: "admin" },
    { id: CARO, admin: null },
    { id: BOT, admin: "admin" },
  ];
  assert.deepEqual(ids(conCreador), [ANA]);
  const sinCreador = [
    { id: BETO, admin: "admin" },
    { id: CARO, admin: null },
    { id: DANI, admin: "admin" },
    { id: BOT, admin: "admin" },
  ];
  assert.deepEqual(ids(sinCreador), [BETO, DANI]);
  // A group the bot's own account made: its admins, and with none, nobody.
  const delBot = [
    { id: BOT, admin: "superadmin" },
    { id: BETO, admin: "admin" },
    { id: CARO, admin: null },
  ];
  assert.deepEqual(ids(delBot), [BETO]);
  assert.deepEqual(ids([{ id: BOT, admin: "superadmin" }, { id: CARO, admin: null }]), []);
  // By the account the client says is the bot's.
  assert.deepEqual(ids(delBot, { user: { lid: "otro@lid", id: "otro@s.whatsapp.net" } }), [BOT]);
  // A group that lists its people by number.
  const porNumero = [
    { id: NUMERO_ANA, admin: "superadmin" },
    { id: NUMERO_BETO, lid: BETO, admin: "admin" },
  ];
  assert.deepEqual(ids(porNumero), [NUMERO_ANA]);
  for (const lista of [null, undefined, [], [null]]) assert.deepEqual(R.quienesPueden(lista), []);
  // One by one, they're whoever quienPuede lets through, by the ids the group lists each with.
  for (const lista of [conCreador, sinCreador, delBot, porNumero]) {
    const pasan = lista.filter((p) => {
      const { lid, jid } = identidadDelGrupo(p);
      return R.quienPuede(lista, { lid: lid || jid, jid }).puede;
    });
    assert.deepEqual(R.quienesPueden(lista), pasan);
  }
});

test("hayAlgoDe: si alguien tiene algo en el grupo; no por lo de otro grupo, ni por una fila rota, ni de lo que no es un grupo", () => {
  assert.equal(R.hayAlgoDe(A), false, "sin nadie");
  persona(ANA, NUMERO_ANA, "Ana", { [B]: { warn: 1 }, [NUMERO_ANA]: { memoria: "por privado" } });
  assert.equal(R.hayAlgoDe(A), false, "lo de otro grupo no es de este");
  persona("rota@lid", "", "Rota", "{esto no es json");
  persona("lista@lid", "", "Lista", "[1, 2]");
  assert.equal(R.hayAlgoDe(A), false, "una fila que no se lee no es de ninguno");
  persona(BETO, NUMERO_BETO, "Beto", { [A]: { messageCount: 3 } });
  assert.equal(R.hayAlgoDe(A), true);
  assert.equal(R.hayAlgoDe(B), true);
  assert.equal(R.hayAlgoDe(NUMERO_ANA), false, "un chat privado no es un grupo");
  for (const raro of [null, undefined, "", 12, 'x".y@g.us']) assert.equal(R.hayAlgoDe(raro), false);
});

// ---------- who runs some group ----------

// A client that counts how many times every group is asked of WhatsApp.
function clienteQueCuenta(grupos) {
  const client = cliente(grupos);
  const pedir = client.groupFetchAllParticipating;
  client.listas = 0;
  client.groupFetchAllParticipating = async () => {
    client.listas++;
    return pedir();
  };
  return client;
}
const MINUTO = 60 * 1000;
const DOS_GRUPOS = {
  [A]: { subject: "Ventas del barrio", participants: [{ id: ANA, admin: "superadmin" }, { id: BETO, admin: "admin" }, { id: CARO, admin: null }] },
  [B]: { subject: "Los de siempre", participants: [{ id: CARO, admin: "admin" }, { id: BETO, admin: null }] },
};

test("manejaAlgunGrupo: por las copias a mano sin preguntarle a WhatsApp; si ninguna lo dice, por todos sus grupos, y de quien no maneja ninguno no se pregunta de nuevo por un rato", async () => {
  R.olvidarSinGrupo();
  const client = clienteQueCuenta(DOS_GRUPOS);
  const maneja = (quien, cuando) => R.manejaAlgunGrupo(client, quien, cuando);
  // A copy at hand says Ana created a group: nobody is asked.
  CACHE.guardar(client, A, { id: A, ...DOS_GRUPOS[A] }, { ahora: AHORA });
  assert.equal(await maneja({ lid: ANA, jid: NUMERO_ANA }, AHORA), true);
  assert.equal(client.listas, 0);
  // Beto is an admin of a group that has its creator, and nothing in the other one: asked of WhatsApp, once.
  assert.equal(await maneja({ lid: BETO, jid: NUMERO_BETO }, AHORA), false);
  assert.equal(client.listas, 1);
  assert.equal(await maneja({ lid: BETO, jid: NUMERO_BETO }, AHORA + 1000), false);
  assert.equal(client.listas, 1, "de quien no maneja ninguno no se pregunta de nuevo");
  // What that answer brought is at hand for the next ones, for as long as a copy lasts: Caro is an admin of a group
  // without its creator.
  assert.equal(await maneja({ lid: CARO }, AHORA + 2 * MINUTO), true);
  assert.equal(client.listas, 1);
  // With the copies past their lifetime, asked again.
  const vencidas = AHORA + CACHE.CACHE_GRUPOS.VIDA_MS + 1;
  assert.equal(await maneja({ lid: ANA, jid: NUMERO_ANA }, vencidas), true);
  assert.equal(client.listas, 2);
  // Beto's no stands for SIN_GRUPO_MS, and not a moment longer.
  assert.equal(await maneja({ lid: BETO, jid: NUMERO_BETO }, AHORA + R.BACKUP_GRUPO.SIN_GRUPO_MS - 1), false);
  assert.equal(client.listas, 2);
  const despues = AHORA + R.BACKUP_GRUPO.SIN_GRUPO_MS;
  assert.equal(await maneja({ lid: BETO, jid: NUMERO_BETO }, despues), false);
  assert.equal(client.listas, 3);
  // Made an admin of the group without its creator: the copy that change asks for says so, whatever was remembered.
  CACHE.guardar(client, B, { id: B, subject: "Los de siempre", participants: [{ id: CARO, admin: "admin" }, { id: BETO, admin: "admin" }] }, { ahora: despues + 1000, forzada: true });
  assert.equal(await maneja({ lid: BETO, jid: NUMERO_BETO }, despues + 2000), true);
  assert.equal(client.listas, 3);
  // Nobody at all isn't asked about.
  for (const nadie of [{}, { lid: null, jid: null }, null, undefined]) assert.equal(await maneja(nadie, despues + 3000), false);
  assert.equal(client.listas, 3);
  // By the number alone, in a group that lists its people by number.
  R.olvidarSinGrupo();
  CACHE.vaciar();
  const porNumero = clienteQueCuenta({ [A]: { subject: "Por número", participants: [{ id: NUMERO_ANA, admin: "superadmin" }] } });
  assert.equal(await R.manejaAlgunGrupo(porNumero, { lid: null, jid: NUMERO_ANA }, AHORA), true);
  assert.equal(await R.manejaAlgunGrupo(porNumero, { lid: NUMERO_BETO, jid: NUMERO_BETO }, AHORA), false);
});

test("manejaAlgunGrupo: la lista de WhatsApp le sirve a quien venga enseguida, y varios a la vez la piden una sola vez", async () => {
  R.olvidarSinGrupo();
  const client = clienteQueCuenta(DOS_GRUPOS);
  const nadie = (n) => ({ lid: `nadie${n}@lid` });
  assert.equal(await R.manejaAlgunGrupo(client, nadie(1), AHORA), false);
  // The copies it left don't answer for whoever runs none: the list itself does, for LISTA_MS.
  assert.equal(await R.manejaAlgunGrupo(client, nadie(2), AHORA + R.BACKUP_GRUPO.LISTA_MS - 1), false);
  assert.equal(client.listas, 1);
  assert.equal(await R.manejaAlgunGrupo(client, nadie(3), AHORA + R.BACKUP_GRUPO.LISTA_MS), false);
  assert.equal(client.listas, 2);

  // Several at once: the one on its way answers them all, each by what it says of them.
  R.olvidarSinGrupo();
  CACHE.vaciar();
  let soltar;
  const espera = new Promise((resolve) => (soltar = resolve));
  const lento = clienteQueCuenta(DOS_GRUPOS);
  const pedir = lento.groupFetchAllParticipating;
  lento.groupFetchAllParticipating = async () => {
    await espera;
    return pedir();
  };
  const aLaVez = [R.manejaAlgunGrupo(lento, { lid: ANA }, AHORA), R.manejaAlgunGrupo(lento, nadie(4), AHORA), R.manejaAlgunGrupo(lento, { lid: CARO }, AHORA)];
  soltar();
  assert.deepEqual(await Promise.all(aLaVez), [true, false, true]);
  assert.equal(lento.listas, 1);
});

test("manejaAlgunGrupo: si WhatsApp no da los grupos es un no, sin preguntar de nuevo enseguida y sin dejar a nadie anotado como que no maneja ninguno", async (t) => {
  R.olvidarSinGrupo();
  const errorReal = console.error;
  console.error = () => {};
  t.after(() => (console.error = errorReal));
  const client = clienteQueCuenta(DOS_GRUPOS);
  const pedir = client.groupFetchAllParticipating;
  let anda = false;
  client.groupFetchAllParticipating = async () => {
    const todos = await pedir();
    if (!anda) throw new Error("rate-overlimit");
    return todos;
  };
  const ana = { lid: ANA, jid: NUMERO_ANA };
  assert.equal(await R.manejaAlgunGrupo(client, ana, AHORA), false);
  assert.equal(client.listas, 1);
  anda = true;
  assert.equal(await R.manejaAlgunGrupo(client, ana, AHORA + R.BACKUP_GRUPO.LISTA_MS - 1), false);
  assert.equal(client.listas, 1, "no se le pregunta de nuevo enseguida");
  assert.equal(await R.manejaAlgunGrupo(client, ana, AHORA + R.BACKUP_GRUPO.LISTA_MS), true, "y apenas se puede preguntar, pasa: no quedó anotada");
  assert.equal(client.listas, 2);
  // A list that comes back with nothing is an answer: the bot is in no group.
  R.olvidarSinGrupo();
  CACHE.vaciar();
  const sinGrupos = clienteQueCuenta({});
  sinGrupos.groupFetchAllParticipating = async () => (sinGrupos.listas++, undefined);
  assert.equal(await R.manejaAlgunGrupo(sinGrupos, ana, AHORA), false);
  assert.equal(await R.manejaAlgunGrupo(sinGrupos, ana, AHORA + R.BACKUP_GRUPO.LISTA_MS), false);
  assert.equal(sinGrupos.listas, 1, "esa sí queda anotada");
});

test("manejaAlgunGrupo: de quienes no manejan ninguno se acuerda de los últimos, no de todos", async (t) => {
  R.olvidarSinGrupo();
  const tope = R.BACKUP_GRUPO.RECORDADOS;
  R.BACKUP_GRUPO.RECORDADOS = 2;
  t.after(() => (R.BACKUP_GRUPO.RECORDADOS = tope));
  const client = clienteQueCuenta(DOS_GRUPOS);
  const nadie = (n) => ({ lid: `nadie${n}@lid` });
  const { SIN_GRUPO_MS } = R.BACKUP_GRUPO;
  await R.manejaAlgunGrupo(client, nadie(1), AHORA);
  await R.manejaAlgunGrupo(client, nadie(2), AHORA + 5 * MINUTO);
  assert.equal(client.listas, 2);
  // The first one's no ran out: found to run none again, it's the latest one remembered.
  await R.manejaAlgunGrupo(client, nadie(1), AHORA + SIN_GRUPO_MS);
  assert.equal(client.listas, 3);
  // A third one: the one remembered longest ago goes, which by now is the second.
  await R.manejaAlgunGrupo(client, nadie(3), AHORA + SIN_GRUPO_MS);
  assert.equal(client.listas, 3, "con la lista de recién");
  const luego = AHORA + SIN_GRUPO_MS + MINUTO;
  assert.equal(await R.manejaAlgunGrupo(client, nadie(1), luego), false);
  assert.equal(await R.manejaAlgunGrupo(client, nadie(3), luego), false);
  assert.equal(client.listas, 3, "de los dos últimos se acuerda");
  assert.equal(await R.manejaAlgunGrupo(client, nadie(2), luego), false);
  assert.equal(client.listas, 4, "del que salió de la cuenta se pregunta de nuevo");
});

test("enviarBackup: va como documento, con el nombre del grupo en el archivo y en el texto sin arrobar a nadie, y el archivo no queda, se haya mandado o no", async () => {
  saldo(A, ANA, 100);
  const client = cliente();
  const copia = await R.enviarBackup(client, NUMERO_ANA, A, { nombre: "Ventas @59899000002 del barrio", pidio: ANA, ahora: AHORA });
  assert.equal(client.archivos.length, 1);
  const [mandado] = client.archivos;
  assert.equal(mandado.chat, NUMERO_ANA);
  assert.match(mandado.nombre, /^backup-Ventas-59899000002-del-barrio-\d{4}-\d{2}-\d{2}\.db$/);
  assert.deepEqual(mandado.opciones, { asDocument: true });
  assert.equal(mandado.bytes, copia.bytes);
  assert.equal(mandado.info.grupo, A);
  assert.ok(mandado.caption.startsWith("🗄️ Backup de *Ventas 59899000002 del barrio* ("), mandado.caption);
  assert.doesNotMatch(mandado.caption, /@\d/);
  assert.ok(!fs.existsSync(mandado.archivo));
  assert.deepEqual(enLaCarpeta(), []);

  client.sendFile = async () => {
    throw new Error("sin conexión");
  };
  await assert.rejects(R.enviarBackup(client, NUMERO_ANA, A, { nombre: "Ventas del barrio", pidio: ANA }), /sin conexión/);
  assert.deepEqual(enLaCarpeta(), []);
});

test("enviarBackup: una copia que nadie pidió recién dice lo suyo, con el nombre del grupo sin arrobar a nadie y lo que pesa", async () => {
  saldo(A, ANA, 100);
  const client = cliente();
  const vistos = [];
  const copia = await R.enviarBackup(client, NUMERO_ANA, A, {
    nombre: "Ventas @59899000002 del barrio",
    ahora: AHORA,
    decir: (grupo, peso) => {
      vistos.push([grupo, peso]);
      return `La copia de ${grupo}, ${peso}`;
    },
  });
  const { tamano } = await import("../lib/backup.js");
  assert.deepEqual(vistos, [["Ventas 59899000002 del barrio", tamano(copia.bytes)]]);
  assert.equal(client.archivos[0].caption, `La copia de Ventas 59899000002 del barrio, ${tamano(copia.bytes)}`);
  assert.equal(client.archivos[0].info.pidio, "", "nadie la pidió");
  // Without a name, the group's id.
  await R.enviarBackup(client, NUMERO_ANA, A, { ahora: AHORA, decir: (grupo) => `La copia de ${grupo}` });
  assert.equal(client.archivos[1].caption, `La copia de ${A}`);
  // And the one right before loading another keeps saying its own.
  await R.enviarBackup(client, NUMERO_ANA, A, { nombre: "Ventas del barrio", ahora: AHORA, deAntes: true });
  assert.ok(client.archivos[2].caption.startsWith("🗄️ Backup de *Ventas del barrio* como está ahora, antes de cargarle el otro ("), client.archivos[2].caption);
  assert.deepEqual(enLaCarpeta(), []);
});

// Through the bot's own wrapper (lib/wa-socket.js) around a socket that never connects, as it goes out of a tablet:
// its sendFile reads the file, says what it is and hands the socket the message.
test("enviarBackup: por el envoltorio del bot sale un documento SQLite con su nombre, leído del archivo que todavía está, y sin mencionar a nadie", async (t) => {
  saldo(A, ANA, 100);
  // Every send waits its turn in the chat (lib/ritmo.js): here it goes at once.
  const pausa = RITMO.MIN_ENTRE_MENSAJES_MS;
  RITMO.MIN_ENTRE_MENSAJES_MS = 0;
  t.after(() => (RITMO.MIN_ENTRE_MENSAJES_MS = pausa));
  const WS = await import("../lib/wa-socket.js");
  const crearReal = WS._dep.crearSocket;
  const salidos = [];
  const socket = {
    ...clienteFalso(),
    user: { lid: "200000000000150@lid", jid: "59800000150@s.whatsapp.net", id: "59800000150:7@s.whatsapp.net", name: "Claudia" },
    ev: { emit() {}, on() {} },
    // What the socket is handed, with what the file it names has at that moment.
    sendMessage: async (chat, msg) => {
      const archivo = msg.document?.url;
      salidos.push({ chat, msg, cabecera: archivo && fs.existsSync(archivo) ? fs.readFileSync(archivo).subarray(0, 15).toString() : null });
      return { key: { id: "MSG" } };
    },
  };
  WS._dep.crearSocket = () => socket;
  let client;
  try {
    client = WS.makeWASocket({});
  } finally {
    WS._dep.crearSocket = crearReal;
  }
  const copia = await R.enviarBackup(client, NUMERO_ANA, A, { nombre: "Ventas @59899000002 del barrio", pidio: ANA, ahora: AHORA });
  assert.equal(salidos.length, 1);
  const [{ chat, msg, cabecera }] = salidos;
  assert.equal(chat, NUMERO_ANA);
  assert.equal(cabecera, "SQLite format 3");
  assert.deepEqual(msg.document, { url: copia.archivo });
  assert.equal(msg.mimetype, "application/x-sqlite3");
  assert.match(msg.fileName, /^backup-Ventas-59899000002-del-barrio-\d{4}-\d{2}-\d{2}\.db$/);
  assert.ok(msg.caption.startsWith("🗄️ Backup de *Ventas 59899000002 del barrio* ("), msg.caption);
  assert.deepEqual(msg.contextInfo.mentionedJid, []);
  assert.ok(!fs.existsSync(copia.archivo));
});

test(".backupgrupo en un grupo: a quien lo creó le llega por privado el de ese grupo, preguntándole a WhatsApp quién es quién; no al dueño del bot, ni a un admin, ni a nadie más", async () => {
  saldo(A, ANA, 100);
  saldo(B, ANA, 7);
  const participants = [
    { id: ANA, admin: "superadmin" },
    { id: BETO, admin: "admin" },
    { id: CARO, admin: null },
    { id: OWNER.sender, admin: "admin" },
  ];
  const client = cliente({ [A]: { subject: "Ventas del barrio", participants } });
  // No flag of the dispatcher's decides it: the bot's owner and the bot's own admins pass those.
  for (const bandera of ["onlyOwner", "onlyAdmin", "onlyMod", "onlyGroup"]) assert.equal(plugin[bandera], undefined, bandera);
  assert.deepEqual(plugin.cmd, ["backupgrupo"]);

  // What handle-message had of the group isn't what counts: there, Beto created it.
  const viejos = [{ id: BETO, admin: "superadmin" }];
  await plugin.run(enElGrupo(DE_ANA), { client, participants: viejos, isOwner: false, isAdmin: true, isWaAdmin: true });
  assert.deepEqual(client.pedidas, [A]);
  assert.equal(client.archivos.length, 1);
  const [mandado] = client.archivos;
  assert.equal(mandado.chat, NUMERO_ANA);
  assert.deepEqual(mandado.saldos, [{ chat: A, usuario: ANA, saldo: 100 }]);
  assert.deepEqual({ grupo: mandado.info.grupo, nombre: mandado.info.nombre, pidio: mandado.info.pidio }, { grupo: A, nombre: "Ventas del barrio", pidio: ANA });
  assert.match(mandado.nombre, /^backup-Ventas-del-barrio-/);
  assert.deepEqual(textos(), [[A, `🗄️ Listo: te mandé por privado el backup de este grupo (${Math.round(mandado.bytes / 1024)} KB).`]]);
  assert.deepEqual(enLaCarpeta(), []);

  for (const [quien, permisos] of [
    [OWNER, { isOwner: true, isAdmin: true, isWaAdmin: true }],
    [DE_BETO, { isOwner: false, isAdmin: true, isWaAdmin: true }],
    [DE_CARO, { isOwner: false, isAdmin: true, isWaAdmin: false, rolBot: "admin" }],
    [{ sender: "nadie@lid", senderJid: "" }, { isOwner: false, isAdmin: false, isWaAdmin: false }],
  ]) {
    CACHE.vaciar();
    client.archivos.length = 0;
    globalThis.enviados.length = 0;
    await plugin.run(enElGrupo(quien), { client, participants, ...permisos });
    assert.deepEqual(client.archivos, [], quien.sender);
    assert.deepEqual(textos(), [[A, "🗄️ El backup de este grupo lo pide quien lo creó."]], quien.sender);
  }

  // Nor the list the bot had at hand from a minute ago, in which Beto still was the one who created it.
  CACHE.vaciar();
  CACHE.guardar(client, A, { id: A, subject: "Ventas del barrio", participants: viejos });
  client.archivos.length = 0;
  client.pedidas.length = 0;
  globalThis.enviados.length = 0;
  await plugin.run(enElGrupo(DE_BETO), { client, participants: viejos });
  assert.deepEqual(client.pedidas, [A]);
  assert.deepEqual(client.archivos, []);
  assert.deepEqual(textos(), [[A, "🗄️ El backup de este grupo lo pide quien lo creó."]]);
});

test(".backupgrupo en un grupo: si quien lo creó ya no está, lo pide cualquiera de sus admins, y nadie que no lo sea", async () => {
  saldo(A, BETO, 55);
  const participants = [
    { id: BETO, admin: "admin" },
    { id: CARO, admin: null },
    { id: OWNER.sender, admin: null },
  ];
  const client = cliente({ [A]: { subject: "Los de siempre", participants } });
  for (const quien of [DE_CARO, OWNER]) {
    CACHE.vaciar();
    globalThis.enviados.length = 0;
    await plugin.run(enElGrupo(quien), { client, participants, isOwner: quien === OWNER, isAdmin: quien === OWNER });
    assert.deepEqual(client.archivos, [], quien.sender);
    assert.deepEqual(textos(), [[A, "🗄️ El backup de este grupo lo pide cualquiera de sus admins de WhatsApp."]], quien.sender);
  }
  CACHE.vaciar();
  globalThis.enviados.length = 0;
  await plugin.run(enElGrupo(DE_BETO), { client, participants });
  assert.equal(client.archivos.length, 1);
  assert.equal(client.archivos[0].chat, NUMERO_BETO);
  assert.deepEqual(client.archivos[0].saldos, [{ chat: A, usuario: BETO, saldo: 55 }]);
  assert.equal(textos().length, 1);
  assert.match(textos()[0][1], /^🗄️ Listo: te mandé por privado el backup de este grupo/);
});

test(".backupgrupo en un grupo: sin número en el mensaje va al chat de su LID; si WhatsApp no dice quién es quién no se lo da a nadie, y si no puede mandarlo lo dice", async () => {
  saldo(A, CARO, 9);
  const client = cliente({ [A]: { subject: "Ventas del barrio", participants: [{ id: CARO, admin: "superadmin" }] } });
  await plugin.run(enElGrupo(DE_CARO), { client });
  assert.equal(client.archivos.length, 1);
  assert.equal(client.archivos[0].chat, CARO);

  // WhatsApp doesn't answer and there's no list of the group at hand.
  CACHE.vaciar();
  const sinLista = cliente({});
  const errores = callarErrores();
  try {
    await plugin.run(enElGrupo(DE_CARO, B), { client: sinLista, participants: [{ id: CARO, admin: "superadmin" }] });
    assert.deepEqual(sinLista.archivos, []);
    assert.deepEqual(textos(), [[B, "❌ No pude preguntarle a WhatsApp quién creó este grupo. Probá de nuevo en un rato."]]);

    // Nor with one at hand, from a minute ago, in which they created it: it may be from before they stopped being so.
    CACHE.vaciar();
    CACHE.guardar(sinLista, B, { id: B, subject: "Otro", participants: [{ id: CARO, admin: "superadmin" }] }, { ahora: Date.now() - 60 * 1000, forzada: true });
    globalThis.enviados.length = 0;
    await plugin.run(enElGrupo(DE_CARO, B), { client: sinLista, participants: [{ id: CARO, admin: "superadmin" }] });
    assert.deepEqual(sinLista.archivos, []);
    assert.deepEqual(textos(), [[B, "❌ No pude preguntarle a WhatsApp quién creó este grupo. Probá de nuevo en un rato."]]);
    globalThis.enviados.length = 0;

    CACHE.vaciar();
    const sinEnvio = cliente({ [A]: { subject: "Ventas del barrio", participants: [{ id: CARO, admin: "superadmin" }] } });
    sinEnvio.sendFile = async () => {
      throw new Error("sin conexión");
    };
    await plugin.run(enElGrupo(DE_CARO), { client: sinEnvio });
    assert.deepEqual(textos(), [[A, "❌ No pude mandarte el backup por privado. Probá de nuevo en un rato."]]);
    assert.deepEqual(enLaCarpeta(), []);
  } finally {
    errores.volver();
  }
});

// The errors the code under test logs on purpose, kept out of the test's output.
function callarErrores() {
  const original = console.error;
  const vistos = [];
  console.error = (...a) => vistos.push(a);
  return { vistos, volver: () => (console.error = original) };
}

test(".backupgrupo por privado: uno por cada grupo que creó, o del que es admin si quien lo creó no está, por orden de nombre; de los demás, nada", async () => {
  const C = "120363000000000003@g.us";
  const D = "120363000000000004@g.us";
  for (const chat of [A, B, C, D]) saldo(chat, ANA, Number(chat.slice(17, 18)));
  const client = cliente({
    [A]: { subject: "Zapatos usados", participants: [{ id: ANA, admin: "superadmin" }] },
    [B]: { subject: "Amigos del barrio", participants: [{ id: ANA, admin: "admin" }, { id: CARO, admin: null }] },
    [C]: { subject: "Ventas del barrio", participants: [{ id: BETO, admin: "superadmin" }, { id: ANA, admin: "admin" }] },
    [D]: { subject: "El trabajo", participants: [{ id: BETO, admin: "superadmin" }, { id: ANA, admin: null }] },
  });
  await plugin.run(porPrivado(DE_ANA), { client });
  assert.deepEqual(client.archivos.map((a) => [a.chat, a.info.grupo, a.info.nombre, a.info.pidio, a.saldos.map((s) => s.chat)]), [
    [NUMERO_ANA, B, "Amigos del barrio", ANA, [B]],
    [NUMERO_ANA, A, "Zapatos usados", ANA, [A]],
  ]);
  assert.deepEqual(textos(), []);
  assert.deepEqual(enLaCarpeta(), []);

  // The bot's owner, who created none of them and is in none.
  await plugin.run(porPrivado(OWNER), { client, isOwner: true });
  assert.equal(client.archivos.length, 2);
  assert.deepEqual(textos(), [[OWNER.senderJid, "🗄️ No estoy en ningún grupo que hayas creado. El backup de un grupo lo pide quien lo creó o, si ya no está en el grupo, cualquiera de sus admins de WhatsApp."]]);
});

test(".backupgrupo por privado: si WhatsApp no da los grupos lo dice, y si uno no sale manda los demás y dice cuál faltó", async () => {
  const errores = callarErrores();
  try {
    const sinGrupos = cliente({});
    sinGrupos.groupFetchAllParticipating = async () => {
      throw new Error("rate-overlimit");
    };
    await plugin.run(porPrivado(DE_ANA), { client: sinGrupos });
    assert.deepEqual(sinGrupos.archivos, []);
    assert.deepEqual(textos(), [[NUMERO_ANA, "❌ No pude pedirle a WhatsApp los grupos en los que estoy. Probá de nuevo en un rato."]]);

    const client = cliente({
      [A]: { subject: "Amigos @59899000002", participants: [{ id: ANA, admin: "superadmin" }] },
      [B]: { subject: "Ventas del barrio", participants: [{ id: ANA, admin: "superadmin" }] },
    });
    const mandar = client.sendFile;
    client.sendFile = async (chat, archivo, nombre, ...resto) => {
      if (nombre.startsWith("backup-Amigos")) throw new Error("sin conexión");
      return mandar(chat, archivo, nombre, ...resto);
    };
    await plugin.run(porPrivado(DE_ANA), { client });
    assert.deepEqual(client.archivos.map((a) => a.info.grupo), [B]);
    assert.deepEqual(textos(), [[NUMERO_ANA, "❌ No pude mandarte el backup de *Amigos 59899000002*. Probá de nuevo en un rato."]]);
    assert.deepEqual(enLaCarpeta(), []);
    assert.equal(errores.vistos.length, 2);
  } finally {
    errores.volver();
  }
});

// A client whose files stay going up until soltar(): empezo resolves when the first one starts.
function clienteQueTarda(grupos) {
  const client = cliente(grupos);
  let soltar;
  const subida = new Promise((r) => (soltar = r));
  let avisar;
  const empezo = new Promise((r) => (avisar = r));
  client.subidas = [];
  client.sendFile = async (chat) => {
    client.subidas.push(chat);
    avisar();
    await subida;
    return {};
  };
  return { client, soltar, empezo };
}
const sinTamano = () => textos().map(([chat, texto]) => [chat, texto.replace(/\(.*\)/, "(…)")]);

test(".backupgrupo: pedido de nuevo mientras el archivo todavía sube, no lo arma ni lo manda dos veces; el de otro grupo o de otra persona, sí", async () => {
  const grupos = {
    [A]: { subject: "Ventas del barrio", participants: [{ id: ANA, admin: "superadmin" }] },
    [B]: { subject: "Los de siempre", participants: [{ id: BETO, admin: "superadmin" }] },
  };
  // In a group.
  let { client, soltar, empezo } = clienteQueTarda(grupos);
  let primero = plugin.run(enElGrupo(DE_ANA), { client });
  // Until the first one is going up, or over if it never got there: never on the gate alone.
  await Promise.race([empezo, primero]);
  let otros = [
    plugin.run(enElGrupo(DE_ANA), { client }),
    plugin.run(enElGrupo(DE_BETO, B), { client }),
    plugin.run(porPrivado(DE_ANA), { client }),
    plugin.run(enElGrupo(DE_ANA), { client, args: ["semanal", "on"] }),
  ];
  soltar();
  await Promise.all([primero, ...otros]);
  // Hers in the group once; the other group's and hers by private are other requests, and go. And the weekly one is no
  // file going up: asked for meanwhile, it's set up.
  assert.deepEqual([...client.subidas].sort(), [NUMERO_ANA, NUMERO_ANA, NUMERO_BETO]);
  const semanal = ([, texto]) => texto.startsWith("🗄️ Listo: una vez por semana te mando por privado el backup de este grupo");
  assert.deepEqual(sinTamano().filter((dicho) => !semanal(dicho)).sort(), [
    [A, "🗄️ Listo: te mandé por privado el backup de este grupo (…)."],
    [A, "🗄️ Ya lo estoy mandando: esperá a que llegue."],
    [B, "🗄️ Listo: te mandé por privado el backup de este grupo (…)."],
  ]);
  assert.deepEqual(textos().filter(semanal).map(([chat]) => chat), [A]);
  // And once it went, asked again, it goes again.
  await plugin.run(enElGrupo(DE_ANA), { client });
  assert.equal(client.subidas.length, 4);

  // By private: hers once, and someone else's meanwhile goes.
  ({ client, soltar, empezo } = clienteQueTarda(grupos));
  primero = plugin.run(porPrivado(DE_ANA), { client });
  await Promise.race([empezo, primero]);
  otros = [plugin.run(porPrivado(DE_ANA), { client }), plugin.run(porPrivado(DE_BETO), { client })];
  soltar();
  await Promise.all([primero, ...otros]);
  assert.deepEqual(client.subidas, [NUMERO_ANA, NUMERO_BETO]);
  assert.deepEqual(sinTamano(), [[NUMERO_ANA, "🗄️ Ya lo estoy mandando: esperá a que llegue."]]);
  await plugin.run(porPrivado(DE_ANA), { client });
  assert.equal(client.subidas.length, 3);
});

test(".backupgrupo: de cada persona, unos pocos por hora; pasado eso se le dice una vez y nada más, y lo que no llegó a armarse no cuenta", async () => {
  const grupos = {
    [A]: { subject: "Ventas del barrio", participants: [{ id: ANA, admin: "superadmin" }, { id: BETO, admin: "admin" }] },
    [B]: { subject: "Los de siempre", participants: [{ id: BETO, admin: "superadmin" }] },
  };
  const client = cliente(grupos);
  const { VECES, EN_MS } = P.BACKUP_GRUPO_PEDIDOS;
  const MINUTO = 60 * 1000;
  let ahora = AHORA;
  P._dep.ahora = () => ahora;
  // In the group or by private, each ask is one.
  for (let i = 0; i < VECES; i++) {
    ahora = AHORA + i * MINUTO;
    await plugin.run(i % 2 ? porPrivado(DE_ANA) : enElGrupo(DE_ANA), { client });
  }
  assert.equal(client.archivos.length, VECES);
  // What's turned away isn't one: Beto asks for a group that isn't his to ask for, over and over, and then for his.
  for (let i = 0; i <= VECES; i++) await plugin.run(enElGrupo(DE_BETO), { client });
  await plugin.run(enElGrupo(DE_BETO, B), { client });
  assert.equal(client.archivos.length, VECES + 1);
  assert.equal(client.archivos.at(-1).chat, NUMERO_BETO);
  // Ana is over it: told once, wherever she asks, and nothing is made.
  globalThis.enviados = [];
  await plugin.run(enElGrupo(DE_ANA), { client });
  assert.deepEqual(textos(), [[A, "🗄️ Ya me pediste esto varias veces en la última hora. Probá de nuevo más tarde."]]);
  await plugin.run(porPrivado(DE_ANA), { client });
  await plugin.run(enElGrupo(DE_ANA), { client });
  // Setting up the weekly one is held back with them, and counts as one when it's done.
  await plugin.run(enElGrupo(DE_ANA), { client, args: ["semanal", "on"] });
  await plugin.run(porPrivado(DE_ANA), { client, args: ["semanal", "on"] });
  assert.equal(textos().length, 1);
  assert.equal(client.archivos.length, VECES + 1);
  assert.equal(F.db.prepare(`SELECT COUNT(*) AS n FROM backups_semanales`).get().n, 0);
  // How the weekly one is, and no more of it, ask WhatsApp nothing and make nothing: they aren't.
  await plugin.run(enElGrupo(DE_ANA), { client, args: ["semanal"] });
  assert.match(textos().at(-1)[1], /^🗄️ No te estoy mandando el backup semanal de este grupo\./);
  await plugin.run(porPrivado(DE_ANA), { client, args: ["semanal", "off"] });
  assert.equal(textos().at(-1)[1], "🗄️ No te estaba mandando el backup semanal de ningún grupo.");
  // Beto, with one backup made: five times the weekly one, and he's over it too.
  for (let i = 1; i < VECES; i++) await plugin.run(i % 2 ? porPrivado(DE_BETO) : enElGrupo(DE_BETO, B), { client, args: ["semanal", "on"] });
  assert.equal(F.db.prepare(`SELECT COUNT(*) AS n FROM backups_semanales`).get().n, 1);
  globalThis.enviados = [];
  await plugin.run(enElGrupo(DE_BETO, B), { client });
  assert.deepEqual(textos(), [[B, "🗄️ Ya me pediste esto varias veces en la última hora. Probá de nuevo más tarde."]]);
  assert.equal(client.archivos.length, VECES + 1);
  // An hour after her first one, there's room for one more; and over it again, she's told again.
  ahora = AHORA + EN_MS - 1;
  await plugin.run(enElGrupo(DE_ANA), { client });
  assert.equal(client.archivos.length, VECES + 1);
  ahora = AHORA + EN_MS;
  globalThis.enviados = [];
  await plugin.run(enElGrupo(DE_ANA), { client });
  assert.equal(client.archivos.length, VECES + 2);
  assert.deepEqual(sinTamano(), [[A, "🗄️ Listo: te mandé por privado el backup de este grupo (…)."]]);
  await plugin.run(enElGrupo(DE_ANA), { client });
  await plugin.run(enElGrupo(DE_ANA), { client });
  assert.deepEqual(sinTamano().slice(1), [[A, "🗄️ Ya me pediste esto varias veces en la última hora. Probá de nuevo más tarde."]]);
  assert.equal(client.archivos.length, VECES + 2);
});
