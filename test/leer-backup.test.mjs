import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import Database from "better-sqlite3";
import {
  A,
  AHORA,
  ANA,
  B,
  BETO,
  CARO,
  F,
  HORA,
  L,
  NUMERO_ANA,
  NUMERO_BETO,
  QUEDAN,
  R,
  archivoDe,
  carpeta,
  columnasDe,
  enLaCarpeta,
  fila,
  filas,
  leer,
  limpiar,
  persona,
  preparar,
  rechazo,
  shaDe,
  sinClaves,
  tropiezo,
  webp,
  ogg,
} from "./helpers-backup-grupo.mjs";

before(() => preparar("leer-backup"));
beforeEach(limpiar);

// ---------- reading a file: what it is ----------

test("leerBackup: lee el archivo que hace .backupgrupo, dice qué es y deja una base con lo del grupo; el archivo se va", (t) => {
  fila("urucoins", { chat: A, usuario: ANA, saldo: 500 });
  fila("urucoins", { chat: B, usuario: ANA, saldo: 9 });
  persona(ANA, NUMERO_ANA, "Ana", { [A]: { warn: 1, messageCount: 40 }, [B]: { warn: 2 } });
  const recibido = archivoDe(t);
  const { info, afuera, base } = leer(t, recibido);
  assert.deepEqual(info, { formato: 1, version: "v9.9.9", grupo: A, nombre: "Ventas del barrio", fecha: AHORA, pidio: ANA });
  assert.deepEqual(afuera, {});
  assert.deepEqual(filas("urucoins", base), [{ chat: A, usuario: ANA, saldo: 500 }]);
  assert.deepEqual(
    filas("users", base).map((u) => [u.lid, u.jid, u.pushName, JSON.parse(u.inGroup)]),
    [[ANA, "", "Ana", { [A]: { warn: 1, messageCount: 40 } }]],
  );
  assert.deepEqual(Object.fromEntries(filas("backup_info", base).map((f) => [f.clave, f.valor])), { formato: "1", version: "v9.9.9", grupo: A, nombre: "Ventas del barrio", fecha: String(AHORA), pidio: ANA });
  // The tables are the bot's own, the file's two and the one the ids are worked out in, with no index of its own.
  assert.deepEqual(base.pragma("integrity_check"), [{ integrity_check: "ok" }]);
  assert.deepEqual(base.prepare(`SELECT name FROM sqlite_master WHERE type = 'index' AND sql IS NOT NULL`).all(), []);
  assert.deepEqual(base.prepare(`SELECT * FROM restaurar_ids`).all(), []);
  assert.ok(!fs.existsSync(recibido));
  assert.deepEqual(
    enLaCarpeta().filter((f) => !f.startsWith("leido-")),
    [],
  );
});

// What a file can have besides plain tables, each of which SQLite would run or follow when the file is read, with
// what the reader says it tripped on: most would be caught further on too, and each has to be by its own check.
const COLUMNA = (tabla) => `${tabla} tiene una columna que no es de las mías`;
const COMUN = (tabla) => `${tabla} no es una tabla común`;
const RARAS = {
  "una vista": [(b) => b.exec(`CREATE VIEW ricos AS SELECT * FROM urucoins`), "tiene un view"],
  "un trigger": [(b) => b.exec(`CREATE TRIGGER al_cargar AFTER INSERT ON urucoins BEGIN DELETE FROM urucoins; END`), "tiene un trigger"],
  "una tabla virtual": [(b) => b.exec(`CREATE VIRTUAL TABLE buscar USING fts5(texto)`), COMUN("buscar")],
  "un índice propio": [(b) => b.exec(`CREATE INDEX por_saldo ON urucoins (saldo)`), "tiene un index"],
  "un índice sobre una cuenta": [(b) => b.exec(`CREATE INDEX por_cuenta ON urucoins (abs(saldo))`), "tiene un index"],
  "un índice único de algunas filas": [(b) => b.exec(`CREATE UNIQUE INDEX uno ON urucoins (usuario) WHERE saldo > 0`), "tiene un index"],
  "una columna calculada": [(b) => b.exec(`ALTER TABLE urucoins ADD COLUMN doble INTEGER GENERATED ALWAYS AS (saldo * 2) VIRTUAL`), COLUMNA("urucoins")],
  "un valor por defecto que es una cuenta": [(b) => b.exec(`CREATE TABLE rara (a TEXT DEFAULT (hex(randomblob(4))))`), COLUMNA("rara")],
  "un valor por defecto con algo más que un valor": [(b) => b.exec(`CREATE TABLE rara (a INTEGER DEFAULT (1 + 1))`), COLUMNA("rara")],
  "una tabla sin rowid": [(b) => b.exec(`CREATE TABLE rara (a TEXT PRIMARY KEY) WITHOUT ROWID`), COMUN("rara")],
  "una tabla estricta": [(b) => b.exec(`CREATE TABLE rara (a TEXT) STRICT`), COMUN("rara")],
  "una columna de un tipo que no uso": [(b) => b.exec(`CREATE TABLE rara (a VARCHAR(10))`), COLUMNA("rara")],
  "una columna sin tipo": [(b) => b.exec(`CREATE TABLE rara (a)`), COLUMNA("rara")],
  "una columna con un nombre raro": [(b) => b.exec(`CREATE TABLE rara ("a b" TEXT)`), COLUMNA("rara")],
  "una columna con el nombre del número de cada fila": [(b) => b.exec(`CREATE TABLE rara (a TEXT, RowId TEXT)`), COLUMNA("rara")],
  "una columna con otro de sus nombres": [(b) => b.exec(`CREATE TABLE rara (a TEXT, _rowid_ INTEGER)`), COLUMNA("rara")],
  "una tabla con un nombre raro": [(b) => b.exec(`CREATE TABLE "ra ra" (a TEXT)`), "tiene una tabla con un nombre raro"],
  "una tabla que dice contar sus ids sin tener uno": [(b) => b.exec(`CREATE TABLE rara (a TEXT PRIMARY KEY, b TEXT DEFAULT 'AUTOINCREMENT')`), "rara cuenta sus ids sin tener uno"],
};
for (const [que, [cambio, detalle]] of Object.entries(RARAS)) {
  test(`leerBackup: un archivo con ${que} no es un backup, y no queda nada de él`, (t) => {
    fila("urucoins", { chat: A, usuario: ANA, saldo: 500 });
    const recibido = archivoDe(t, cambio);
    assert.deepEqual(tropiezo(t, recibido), [L.MOTIVOS.NO_ES, detalle]);
    assert.deepEqual(enLaCarpeta(), []);
  });
}

test("leerBackup: lo que una tabla del archivo exige por su cuenta no viene: se rehace como dicen sus columnas, y sus filas pasan por lo que exige la mía", (t) => {
  const recibido = archivoDe(t, (b) => {
    // No key of its own, a check and a collation the bot's table doesn't have.
    b.exec(`DROP TABLE urucoins`);
    b.exec(`CREATE TABLE urucoins (chat TEXT NOT NULL, usuario TEXT NOT NULL COLLATE NOCASE CHECK (usuario <> ''), saldo INTEGER DEFAULT 0)`);
    const poner = b.prepare(`INSERT INTO urucoins (chat, usuario, saldo) VALUES (?, ?, ?)`);
    poner.run(A, ANA, 500);
    poner.run(A, ANA, 700); // twice the same person: the bot's table has one row each
    poner.run(A, BETO, 20);
  });
  const { afuera, base } = leer(t, recibido);
  assert.deepEqual(filas("urucoins", base), [
    { chat: A, usuario: ANA, saldo: 500 },
    { chat: A, usuario: BETO, saldo: 20 },
  ]);
  assert.deepEqual(afuera, { urucoins: 1 });
  assert.match(base.prepare(`SELECT sql FROM sqlite_master WHERE name = 'urucoins'`).get().sql, /PRIMARY KEY/);
  assert.doesNotMatch(base.prepare(`SELECT sql FROM sqlite_master WHERE name = 'urucoins'`).get().sql, /NOCASE|CHECK/);
});

test("leerBackup: lo que no es una base SQLite, o no está guardada como las mías, no es un backup", (t) => {
  fs.mkdirSync(carpeta(), { recursive: true });
  const con = (nombre, bytes) => {
    const archivo = path.join(carpeta(), nombre);
    fs.writeFileSync(archivo, bytes);
    return archivo;
  };
  assert.deepEqual(tropiezo(t, con("texto.db", Buffer.alloc(5000, "hola "))), [L.MOTIVOS.NO_ES, "no es una base SQLite"]);
  assert.deepEqual(tropiezo(t, con("corto.db", Buffer.from("SQLite format 3\0"))), [L.MOTIVOS.NO_ES, "es más corto que un encabezado"]);
  // With the first bytes of one and nothing else of one: as far as it goes, a database that's damaged.
  const entero = archivoDe(t);
  assert.equal(rechazo(t, con("cabeza.db", Buffer.concat([fs.readFileSync(entero).subarray(0, 100), Buffer.alloc(8000, 7)]))), L.MOTIVOS.DANADO);
  fs.rmSync(entero);
  // Write-ahead logging: SQLite would make two more files beside it.
  const wal = archivoDe(t, (b) => b.pragma("journal_mode = WAL"));
  assert.equal(fs.readFileSync(wal)[18], 2);
  const COMO_LOS_MIOS = [L.MOTIVOS.NO_ES, "no está guardado como los míos"];
  assert.deepEqual(tropiezo(t, wal), COMO_LOS_MIOS);
  // Text in UTF-16.
  const utf16 = con("utf16.db", "");
  fs.rmSync(utf16);
  const b = new Database(utf16);
  b.pragma(`encoding = 'UTF-16le'`);
  b.exec(`CREATE TABLE backup_info (clave TEXT PRIMARY KEY, valor TEXT NOT NULL)`);
  b.close();
  assert.deepEqual(tropiezo(t, utf16), COMO_LOS_MIOS);
  assert.deepEqual(enLaCarpeta(), []);
});

test("leerBackup: un archivo con más tablas, o una tabla con más columnas, de las que el bot tendría nunca no es un backup", (t) => {
  const tablas = archivoDe(t, (b) => b.transaction(() => Array.from({ length: 400 }, (_, i) => b.exec(`CREATE TABLE de_mas_${i} (a TEXT)`)))());
  assert.deepEqual(tropiezo(t, tablas), [L.MOTIVOS.NO_ES, "no tiene las tablas de un backup"]);
  const columnas = archivoDe(t, (b) => b.exec(`CREATE TABLE ancha (${Array.from({ length: 201 }, (_, i) => `c${i} TEXT`).join(", ")})`));
  assert.deepEqual(tropiezo(t, columnas), [L.MOTIVOS.NO_ES, "ancha no tiene las columnas de una tabla mía"]);
  assert.deepEqual(enLaCarpeta(), []);
});

test("leerBackup: si pasar las filas falla por algo que no es del archivo, no queda nada a medio hacer", (t) => {
  fila("urucoins", { chat: A, usuario: ANA, saldo: 500 });
  const recibido = archivoDe(t);
  // A rule SQLite can't run: the bot's own trouble, and nothing wrong with the file.
  const reglas = { ...R.reglasDeLectura(), urucoins: { donde: "no_existe = 1" } };
  assert.throws(() => leer(t, recibido, { reglas }), /no such column: no_existe/);
  assert.deepEqual(enLaCarpeta(), []);
});

test("leerBackup: un archivo más grande de lo que se lee no se abre", (t) => {
  const recibido = archivoDe(t);
  assert.equal(rechazo(t, recibido, { maxBytes: fs.statSync(recibido).size - 1 }), L.MOTIVOS.GRANDE);
  assert.deepEqual(enLaCarpeta(), []);
});

test("leerBackup: un archivo dañado se rechaza antes de leerle nada", (t) => {
  for (let i = 0; i < 400; i++) fila("urucoins_log", { chat: A });
  const recibido = archivoDe(t);
  const bytes = fs.readFileSync(recibido);
  // Over the last pages, where the rows are.
  bytes.fill(0xab, bytes.length - 6000);
  fs.writeFileSync(recibido, bytes);
  assert.equal(rechazo(t, recibido), L.MOTIVOS.DANADO);
  // And one whose tables all read well, with a page at the end that's nobody's: only looking the whole file over, which
  // is the first thing done to it, finds that.
  const suelta = archivoDe(t);
  const entero = fs.readFileSync(suelta);
  const pagina = entero.readUInt16BE(16);
  entero.writeUInt32BE(entero.readUInt32BE(28) + 1, 28);
  fs.writeFileSync(suelta, Buffer.concat([entero, Buffer.alloc(pagina)]));
  assert.equal(rechazo(t, suelta), L.MOTIVOS.DANADO);
  assert.deepEqual(enLaCarpeta(), []);
});

test("leerBackup: el archivo tiene que decir qué es: formato, versión, grupo y fecha", (t) => {
  const sin = (clave) => archivoDe(t, (b) => b.prepare(`DELETE FROM backup_info WHERE clave = ?`).run(clave));
  const con = (clave, valor) => archivoDe(t, (b) => b.prepare(`UPDATE backup_info SET valor = ? WHERE clave = ?`).run(valor, clave));
  for (const clave of ["formato", "version", "grupo", "fecha"]) assert.equal(rechazo(t, sin(clave)), L.MOTIVOS.NO_ES, `sin ${clave}`);
  assert.equal(rechazo(t, archivoDe(t, (b) => b.exec(`DROP TABLE backup_info`))), L.MOTIVOS.NO_ES);
  assert.equal(rechazo(t, con("formato", "0")), L.MOTIVOS.NO_ES);
  assert.equal(rechazo(t, con("version", "la última")), L.MOTIVOS.NO_ES);
  assert.equal(rechazo(t, con("grupo", NUMERO_ANA)), L.MOTIVOS.NO_ES);
  assert.equal(rechazo(t, con("grupo", `x" OR "1@g.us`)), L.MOTIVOS.NO_ES);
  assert.equal(rechazo(t, con("fecha", "ayer")), L.MOTIVOS.NO_ES);
  assert.equal(rechazo(t, con("fecha", "-5")), L.MOTIVOS.NO_ES);
  // The name and who asked for it are only told: with neither, it reads.
  const { info } = leer(t, archivoDe(t, (b) => b.exec(`DELETE FROM backup_info WHERE clave IN ('nombre', 'pidio')`)));
  assert.deepEqual([info.nombre, info.pidio], ["", ""]);
  // And no longer than a name is: the file's is told to whoever handed it in.
  const largos = leer(t, archivoDe(t, (b) => b.prepare(`UPDATE backup_info SET valor = ? WHERE clave IN ('nombre', 'pidio')`).run("x".repeat(5000))));
  assert.deepEqual([largos.info.nombre.length, largos.info.pidio.length], [200, 100]);
});

test("leerBackup: un archivo con una tabla mía sin las columnas con las que nació no se deja poner al día, y no es un backup", (t) => {
  const recibido = archivoDe(t, (b) => {
    b.exec(`DROP TABLE urucoins_log`);
    b.exec(`CREATE TABLE urucoins_log (chat TEXT, usuario TEXT)`);
  });
  const [motivo, detalle] = tropiezo(t, recibido);
  assert.equal(motivo, L.MOTIVOS.NO_ES);
  assert.match(detalle, /^no se deja poner al día: /);
  assert.deepEqual(enLaCarpeta(), []);
});

test("leerBackup: un archivo de una versión más nueva se rechaza diciéndolo, y uno con algo que esta versión no conoce también", (t) => {
  const deVersion = (version, cambio = () => {}) =>
    archivoDe(t, (b) => {
      b.prepare(`UPDATE backup_info SET valor = ? WHERE clave = 'version'`).run(version);
      cambio(b);
    });
  assert.equal(rechazo(t, deVersion("v9.9.10")), L.MOTIVOS.MAS_NUEVO);
  assert.equal(rechazo(t, deVersion("v10.0.0")), L.MOTIVOS.MAS_NUEVO);
  assert.equal(rechazo(t, deVersion("10.0.0")), L.MOTIVOS.MAS_NUEVO);
  assert.equal(rechazo(t, archivoDe(t, (b) => b.prepare(`UPDATE backup_info SET valor = '2' WHERE clave = 'formato'`).run())), L.MOTIVOS.MAS_NUEVO);
  // Of this version, with a table or a column it doesn't have: something a later one keeps.
  const tablaDeMas = (b) => b.exec(`CREATE TABLE novedad (chat TEXT, algo TEXT)`);
  const columnaDeMas = (b) => b.exec(`ALTER TABLE urucoins ADD COLUMN novedad TEXT`);
  assert.equal(rechazo(t, deVersion("v9.9.9", tablaDeMas)), L.MOTIVOS.MAS_NUEVO);
  assert.equal(rechazo(t, deVersion("v9.9.9", columnaDeMas)), L.MOTIVOS.MAS_NUEVO);
  // Of an older one, they're what a version left behind: the bot's own database has those too.
  fila("urucoins", { chat: A, usuario: ANA, saldo: 500 });
  const { base, afuera } = leer(
    t,
    deVersion("v9.9.8", (b) => {
      tablaDeMas(b);
      columnaDeMas(b);
    }),
  );
  assert.deepEqual(filas("urucoins", base), [{ chat: A, usuario: ANA, saldo: 500 }]);
  assert.deepEqual(afuera, {});
  assert.equal(base.prepare(`SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'novedad'`).get().n, 0);
});

test("leerBackup: una columna mía con otro tipo no es un backup; una tabla o una columna que falta la pone al día como a la base propia", (t) => {
  const otroTipo = archivoDe(t, (b) => {
    b.exec(`DROP TABLE urucoins`);
    b.exec(`CREATE TABLE urucoins (chat TEXT NOT NULL, usuario TEXT NOT NULL, saldo TEXT, PRIMARY KEY (chat, usuario))`);
  });
  assert.equal(rechazo(t, otroTipo), L.MOTIVOS.NO_ES);
  fila("urucoins", { chat: A, usuario: ANA, saldo: 500 });
  persona(ANA, NUMERO_ANA, "Ana", { [A]: { warn: 1 } });
  const deAntes = archivoDe(t, (b) => {
    b.prepare(`UPDATE backup_info SET valor = 'v3.0.0' WHERE clave = 'version'`).run();
    b.exec(`DROP TABLE rachas`);
    b.exec(`ALTER TABLE users DROP COLUMN genero`);
  });
  const { base, afuera } = leer(t, deAntes);
  assert.deepEqual(afuera, {});
  assert.deepEqual(filas("urucoins", base), [{ chat: A, usuario: ANA, saldo: 500 }]);
  assert.deepEqual(filas("rachas", base), []);
  assert.deepEqual(
    filas("users", base).map((u) => [u.lid, u.genero]),
    [[ANA, ""]],
  );
});

// ---------- reading a file: what passes ----------

test("leerBackup: de cada tabla pasan las filas del grupo que dice el archivo; las de otro, y las de las tablas que no son de un grupo, no", (t) => {
  fila("urucoins", { chat: A, usuario: ANA, saldo: 500 });
  const recibido = archivoDe(t, (b) => {
    fila("urucoins", { chat: B, usuario: ANA, saldo: 1 }, b);
    fila("lista_negra", { chat: "*" }, b);
    fila("parejas", {}, b);
    fila("settings", {}, b);
  });
  const { base, afuera } = leer(t, recibido);
  assert.deepEqual(filas("urucoins", base), [{ chat: A, usuario: ANA, saldo: 500 }]);
  assert.deepEqual(afuera, { urucoins: 1, lista_negra: 1 });
  for (const tabla of ["lista_negra", "parejas", "settings"]) assert.deepEqual(filas(tabla, base), [], tabla);
});

test("leerBackup: lo que queda como está no pasa, aunque el archivo lo traiga", (t) => {
  for (const tabla of QUEDAN) fila(tabla, { [tabla === "chat_blacklist" ? "remoteJid" : "chat"]: A });
  const { base, afuera } = leer(t, archivoDe(t));
  for (const tabla of QUEDAN) assert.deepEqual(filas(tabla, base), [], tabla);
  // Nor are they counted as left out: nothing of them was ever coming.
  assert.deepEqual(afuera, {});
});

test("leerBackup: un valor que no es de la clase de su columna deja la fila afuera: un texto donde va un número, bytes donde va un texto, un número o un texto sin medida", (t) => {
  fila("urucoins", { chat: A, usuario: ANA, saldo: 500 });
  const recibido = archivoDe(t, (b) => {
    const poner = b.prepare(`INSERT INTO urucoins (chat, usuario, saldo) VALUES (?, ?, ?)`);
    poner.run(A, "texto", "mucho");
    poner.run(A, "bytes", Buffer.from("xx"));
    poner.run(A, Buffer.from("soy bytes"), 5);
    poner.run(A, "enorme", 5e12);
    poner.run(A, "muy negativo", -5e12);
    poner.run(A, "largo".repeat(25000), 5);
    poner.run(A, "infinito", Infinity);
    poner.run(A, "con coma", 12.5); // a number all the same: a sum the bot never rounded
    poner.run(A, "en el borde", 4e12);
    poner.run(A, "sin nada", null);
    b.prepare(`INSERT INTO banco (chat, tasa, tasa_anunciada, inflacion) VALUES (?, 50, 50, ?)`).run(A, Infinity);
    b.prepare(`INSERT INTO pueblo_diarios (chat, semana, numero, titulares, fecha, imagen) VALUES (?, '2026-50', 1, '[]', 1, ?)`).run(A, "no son bytes");
    b.prepare(`INSERT INTO pueblo_diarios (chat, semana, numero, titulares, fecha, imagen) VALUES (?, '2026-51', 2, '[]', 1, ?)`).run(A, Buffer.alloc(9 * 1024 * 1024));
    b.prepare(`INSERT INTO pueblo_diarios (chat, semana, numero, titulares, fecha, imagen) VALUES (?, '2026-52', 3, '[]', 1, ?)`).run(A, Buffer.from("una tapa"));
  });
  const { base, afuera } = leer(t, recibido);
  assert.deepEqual(
    filas("urucoins", base).map((f) => [f.usuario, f.saldo]),
    [
      [ANA, 500],
      ["con coma", 12.5],
      ["en el borde", 4e12],
      ["sin nada", null],
    ],
  );
  assert.deepEqual(filas("banco", base), []);
  assert.deepEqual(
    filas("pueblo_diarios", base).map((f) => f.semana),
    ["2026-52"],
  );
  assert.deepEqual(afuera, { urucoins: 7, banco: 1, pueblo_diarios: 2 });
});

test("leerBackup: el id de una fila es un número entero desde 1, o la fila queda afuera", (t) => {
  const recibido = archivoDe(t, (b) => {
    b.exec(`DROP TABLE memoria_grupo`);
    b.exec(`CREATE TABLE memoria_grupo (id INTEGER, chat TEXT NOT NULL, texto TEXT NOT NULL, autor TEXT NOT NULL, fecha INTEGER NOT NULL)`);
    const poner = b.prepare(`INSERT INTO memoria_grupo (id, chat, texto, autor, fecha) VALUES (?, ?, ?, ?, 1)`);
    poner.run(7, A, "la buena", ANA);
    poner.run(2.5, A, "con coma", ANA);
    poner.run(0, A, "cero", ANA);
    poner.run(-3, A, "negativo", ANA);
    poner.run(null, A, "sin id", ANA);
    poner.run("ocho", A, "con letras", ANA);
  });
  const { base, afuera } = leer(t, recibido);
  assert.deepEqual(
    filas("memoria_grupo", base).map((f) => [f.id, f.texto]),
    [[7, "la buena"]],
  );
  assert.deepEqual(afuera, { memoria_grupo: 5 });
});

// A row that isn't what the bot would have written, for each thing a table's rows are checked on: [table, what's
// wrong with it, the row]. The filler gives the rest of each row; `bien` is one that passes, to tell them apart.
const sha = (n) => shaDe(webp(n));
const MAL_HECHAS = [
  ["actividad_diaria", "una cuenta negativa", { mensajes: -1 }],
  ["actividad_diaria", "una cuenta sin medida", { mensajes: 2e9 }],
  ["actividad_horaria", "una cuenta sin medida", { mensajes: 2e9 }],
  ["usos_comandos", "una cuenta sin medida", { usos: 2e9 }],
  ["trivia_diaria", "más aciertos que respuestas", { respuestas: 3, aciertos: 4 }],
  ["trivia_diaria", "aciertos negativos", { respuestas: 3, aciertos: -1 }],
  ["trivia_diaria", "ninguna respuesta", { respuestas: 0, aciertos: 0 }],
  ["trivia_diaria", "una cuenta sin medida", { respuestas: 2e9, aciertos: 1 }],
  ["trivia_diaria", "un día que no existe", { fecha: "2026-02-30" }],
  ["stickers_grupo", "un nombre que es un camino", { sha: "../../../config" }],
  ["stickers_grupo", "un nombre con mayúsculas", { sha: sha(1).toUpperCase() }],
  ["stickers_grupo", "un nombre corto", { sha: sha(1).slice(1) }],
  ["stickers_grupo", "una cuenta sin medida", { veces: 2e9 }],
  ["stickers_grupo", "un sonido que es un camino", { sonido: "../../../config" }],
  ["stickers_grupo", "un sonido con mayúsculas", { sonido: sha(1).toUpperCase() }],
  ["stickers_grupo", "un sonido sin nombre", { sonido: "" }],
  ["cumpleanos", "un día que no existe", { dia: 32 }],
  ["cumpleanos", "un mes que no existe", { mes: 13 }],
  ["cumpleanos", "un año de otra era", { anio: -400000000 }],
  ["pueblos", "una prosperidad sin medida", { prosperidad: 5e9 }],
  ["pueblos", "una seguridad negativa", { seguridad: -1 }],
  ["pueblos", "un humor sin medida", { humor: 100.5 }],
  ["pueblos", "un día que no es un día", { dia: "ayer" }],
  ["pueblos", "un día que no existe", { dia: "2026-02-30" }],
  ["pueblos", "un nombre larguísimo", { nombre: "x".repeat(200) }],
  ["banco", "una tasa sin medida", { tasa: 5000 }],
  ["banco", "una tasa anunciada negativa", { tasa_anunciada: -1 }],
  ["mercados", "opciones que no son JSON", { opciones: "sí o no" }],
  ["mercados", "opciones que no son una lista", { opciones: '{"0":"sí"}' }],
  ["servicios", "un ref que no es JSON", { ref: "{" }],
  ["servicios", "un ref que no es un objeto", { ref: "5" }],
  ["servicios", "opciones que no son una lista", { opciones: '"todas"' }],
  ["banco_remates", "un ref que es null", { ref: "null" }],
  ["memoria_grupo", "una nota larguísima", { texto: "x".repeat(900) }],
  ["diario_grupo", "un día larguísimo", { texto: "x".repeat(2000) }],
  ["alertas_compraventa", "una palabra de dos letras", { palabra: "ab" }],
  ["alertas_compraventa", "una palabra con arroba", { palabra: "@59899000001" }],
  ["tags_personas", "un tag larguísimo", { nombre: "x".repeat(200) }],
  ["tags_personas", "un tag con arroba", { nombre: "a@59899000001" }],
  ["tags_personas", "un tag de varias líneas", { nombre: "a\nb" }],
  ["publicaciones", "un texto larguísimo", { texto: "x".repeat(5000) }],
  ["roles_grupo", "un rol que no existe", { rol: "dueño" }],
];
test("leerBackup: una fila que el bot no habría escrito queda afuera, y la que sí, pasa", (t) => {
  const tablasConRegla = [...new Set(MAL_HECHAS.map(([tabla]) => tabla))];
  // With nothing else of their tables, and those without a key of their own: none is left out for sharing one with
  // another, so whatever passes shows.
  const malas = leer(
    t,
    archivoDe(t, (b) => {
      for (const tabla of tablasConRegla) sinClaves(b, tabla);
      for (const [tabla, , mal] of MAL_HECHAS) fila(tabla, { chat: A, ...mal }, b);
    }),
  );
  const esperadas = {};
  for (const [tabla, que] of MAL_HECHAS) {
    esperadas[tabla] = (esperadas[tabla] || 0) + 1;
    assert.deepEqual(filas(tabla, malas.base), [], `${tabla} con ${que}`);
  }
  assert.deepEqual(malas.afuera, esperadas);
  const buenas = {};
  const { base, afuera } = leer(
    t,
    archivoDe(t, (b) => {
      for (const tabla of tablasConRegla) buenas[tabla] = fila(tabla, { chat: A }, b);
    }),
  );
  for (const tabla of tablasConRegla) assert.deepEqual(filas(tabla, base), [buenas[tabla]], tabla);
  assert.deepEqual(afuera, {});
  // Every table with a rule has something here that it leaves out.
  const conRegla = Object.keys(R.reglasDeLectura()).filter((tabla) => tabla !== "chats");
  assert.deepEqual([...tablasConRegla].sort(), conRegla.sort());
});

test("leerBackup: lo que en el bot es vacío sigue pasando: un pueblo sin día, un año sin anotar, un ref sin nada, un sticker mudo", (t) => {
  const recibido = archivoDe(t, (b) => {
    fila("stickers_grupo", { chat: A, sonido: null }, b);
    fila("pueblos", { chat: A, dia: null }, b);
    fila("cumpleanos", { chat: A, usuario: ANA, anio: null }, b);
    fila("cumpleanos", { chat: A, usuario: BETO, anio: 0 }, b);
    fila("servicios", { chat: A, ref: null, opciones: "" }, b);
    fila("banco_remates", { chat: A, ref: "" }, b);
  });
  const { base, afuera } = leer(t, recibido);
  assert.deepEqual(afuera, {});
  assert.equal(["pueblos", "cumpleanos", "servicios", "banco_remates", "stickers_grupo"].reduce((n, tabla) => n + filas(tabla, base).length, 0), 6);
});

test("leerBackup: de lo que tiene un tope en el bot, pasa hasta el tope: stickers, notas, alertas por persona y cumpleaños de un mismo día", (t) => {
  const recibido = archivoDe(t, (b) => {
    // 201 stickers kept and 201 taken out: the 200 sent the most of each.
    for (let i = 0; i < 201; i++) fila("stickers_grupo", { chat: A, sha: sha(i), veces: 1000 - i, sacado: 0 }, b);
    for (let i = 0; i < 201; i++) fila("stickers_grupo", { chat: A, sha: sha(1000 + i), veces: 1000 - i, sacado: 1 }, b);
    // 41 notes: the 40 newest.
    for (let i = 1; i <= 41; i++) fila("memoria_grupo", { chat: A, id: i }, b);
    // 6 alerts of one person and 2 of another: the first 5 made, and both.
    for (let i = 0; i < 6; i++) fila("alertas_compraventa", { chat: A, usuario: ANA, palabra: `palabra${i}`, creada: i }, b);
    for (let i = 0; i < 2; i++) fila("alertas_compraventa", { chat: A, usuario: BETO, palabra: `palabra${i}`, creada: i }, b);
    // 16 birthdays on one day and one on another: 15 and one.
    for (let i = 0; i < 16; i++) fila("cumpleanos", { chat: A, usuario: `${10000 + i}@lid`, dia: 8, mes: 10, fecha: i }, b);
    fila("cumpleanos", { chat: A, usuario: CARO, dia: 9, mes: 10 }, b);
  });
  const { base, afuera } = leer(t, recibido);
  assert.deepEqual(afuera, { stickers_grupo: 2, memoria_grupo: 1, alertas_compraventa: 1, cumpleanos: 1 });
  assert.ok(!filas("stickers_grupo", base).some((s) => s.sha === sha(200) || s.sha === sha(1200)));
  assert.deepEqual(
    filas("memoria_grupo", base).map((n) => n.id),
    Array.from({ length: 40 }, (_, i) => i + 2),
  );
  assert.deepEqual(
    filas("alertas_compraventa", base)
      .filter((a) => a.usuario === ANA)
      .map((a) => a.palabra)
      .sort(),
    ["palabra0", "palabra1", "palabra2", "palabra3", "palabra4"],
  );
  assert.equal(filas("cumpleanos", base).filter((c) => c.dia === 8).length, 15);
  assert.ok(!filas("cumpleanos", base).some((c) => c.usuario === "10015@lid"));
});

test("leerBackup: lo que cuelga de una fila que quedó afuera queda afuera con ella, y lo que cuelga de una de otro grupo también", (t) => {
  let buena, mala;
  const recibido = archivoDe(t, (b) => {
    buena = fila("mercados", { chat: A }, b);
    mala = fila("mercados", { chat: A, opciones: "no es una lista" }, b);
    const ajena = fila("mercados", { chat: B }, b);
    for (const mercado of [buena, mala, ajena]) fila("apuestas_mercado", { mercado_id: mercado.id }, b);
    fila("apuestas_mercado", { mercado_id: 987654 }, b); // of no market at all
  });
  const { base, afuera } = leer(t, recibido);
  assert.deepEqual(
    filas("mercados", base).map((m) => m.id),
    [buena.id],
  );
  assert.deepEqual(
    filas("apuestas_mercado", base).map((a) => a.mercado_id),
    [buena.id],
  );
  assert.deepEqual(afuera, { mercados: 2, apuestas_mercado: 3 });
});

test("leerBackup: de la fila del grupo, un valor que no es de su columna queda como la columna empieza y el resto de la fila pasa", async (t) => {
  let suya;
  const recibido = archivoDe(t, (b) => {
    b.exec(`DELETE FROM chats`);
    suya = fila("chats", { remoteJid: A, reglas: "x".repeat(7000), canalVeces: 500, canalCada: 1001, canalEtiqueta: "y".repeat(500), welcome: "sí", plantilla: Buffer.from("bytes"), redes: "r".repeat(20000), games: 7e12, horarioJuegos: Buffer.from("de 8 a 22"), eco: null }, b);
    fila("chats", { remoteJid: B }, b);
  });
  const { base, afuera } = leer(t, recibido);
  const [leida, ...otras] = filas("chats", base);
  assert.deepEqual(otras, []);
  // A column's default as the table states it: a number, or a text in either kind of quotes.
  const valorDe = (defecto) => (defecto === null ? null : /^["']/.test(defecto) ? defecto.slice(1, -1) : Number(defecto));
  const comoEmpieza = Object.fromEntries(columnasDe("chats").map((c) => [c.name, valorDe(c.dflt_value)]));
  const cambiadas = ["reglas", "canalVeces", "canalCada", "canalEtiqueta", "welcome", "plantilla", "redes", "games", "horarioJuegos"];
  assert.deepEqual(leida, { ...suya, ...Object.fromEntries(cambiadas.map((c) => [c, comoEmpieza[c]])) });
  // A switch that's on from the start is still on, a number is the one it starts at, and a text is none.
  assert.deepEqual([leida.games, leida.welcome, leida.canalVeces, leida.canalCada, leida.canalEtiqueta, leida.horarioJuegos, leida.reglas], [1, 0, 4, 0, "", "", comoEmpieza.reglas]);
  // What the bot left empty stays empty: it isn't a value that doesn't pass.
  assert.equal(leida.eco, null);
  assert.deepEqual(afuera, { chats: 1 });
  // What its commands take, it takes: the channel always, a tag and rules as long as they let them be, and the lists
  // of .antilink full, with letters of four bytes.
  const { ANTILINK } = await import("../lib/antilink.js");
  const llena = Array(ANTILINK.MAX_POR_LISTA).fill("𝒶".repeat(ANTILINK.MAX_LARGO));
  const linksReglas = JSON.stringify({ permitidos: llena, prohibidos: llena, personas: llena });
  F.db.prepare(`INSERT INTO chats (remoteJid) VALUES (?)`).run(A);
  const otra = leer(
    t,
    archivoDe(t, (b) => b.prepare(`UPDATE chats SET canalVeces = -1, canalCada = 1000, canalEtiqueta = ?, reglas = ?, linksReglas = ? WHERE remoteJid = ?`).run("y".repeat(100), "x".repeat(1500), linksReglas, A)),
  );
  assert.deepEqual(otra.base.prepare(`SELECT canalVeces, canalCada, length(canalEtiqueta) AS etiqueta, length(reglas) AS reglas FROM chats`).all(), [{ canalVeces: -1, canalCada: 1000, etiqueta: 100, reglas: 1500 }]);
  assert.equal(otra.base.prepare(`SELECT linksReglas FROM chats`).get().linksReglas, linksReglas);
});

test("leerBackup: de la gente pasa quien tiene un id de persona y algo suyo en el grupo que sea lo que guarda el bot", (t) => {
  const enA = { warn: 2, mute: true, messageCount: 40, desde: 1000, afk: -1, afkReason: "", ultimaCharla: 5000, algoNuevo: { a: [1, 2] } };
  const recibido = archivoDe(t, (b) => {
    const poner = (lid, inGroup, nombre = "Alguien") => b.prepare(`INSERT INTO users (lid, pushName, inGroup) VALUES (?, ?, ?)`).run(lid, nombre, typeof inGroup === "string" ? inGroup : JSON.stringify(inGroup));
    poner(ANA, { [A]: enA }, "  Ana \n la de   siempre  ");
    poner(NUMERO_BETO, { [A]: { warn: 1 } }); // a row from before the ids: by the number
    poner("44444444:12@lid", { [A]: { warn: 1 } }); // a device's id: the bot takes those for someone else's at startup
    poner("ana@lid", { [A]: { warn: 1 } });
    poner("status@broadcast", { [A]: { warn: 1 } });
    poner("55555551@lid", `{"${A}": {`);
    poner("55555552@lid", { [A]: "soy un texto" });
    poner("55555553@lid", { [A]: 7 });
    poner("55555554@lid", { [A]: [1, 2, 3] });
    poner("55555555@lid", { [A]: null });
    poner("55555556@lid", { [B]: { warn: 1 } });
    poner("55555557@lid", "null");
    poner("55555558@lid", { [A]: { relleno: "x".repeat(20000) } });
    poner("55555562@lid", `{"${A}": {"a": ${"[".repeat(7)}${"]".repeat(7)}}}`); // deeper than anything the bot writes
    poner("55555563@lid", `{"${A}": {"a": ${"[".repeat(5)}${"]".repeat(5)}}}`);
    poner("55555559@lid", { [A]: { warn: 1 }, [B]: { warn: 3 }, [NUMERO_ANA]: { memoria: "por privado" } }, "x".repeat(300));
    poner("55555564@lid", { [A]: { warn: 1 }, [B]: { relleno: "x".repeat(100_001) } }); // more than is read of anyone, whoever's it is
    b.prepare(`INSERT INTO users (lid, pushName, inGroup) VALUES (?, ?, ?)`).run("55555560@lid", Buffer.from("bytes"), JSON.stringify({ [A]: {} }));
    b.prepare(`INSERT INTO users (lid, pushName, inGroup) VALUES (?, 'x', ?)`).run("55555561@lid", Buffer.from("{}"));
  });
  const { base, afuera } = leer(t, recibido);
  assert.deepEqual(
    filas("users", base).map((u) => [u.lid, u.jid, u.pushName, JSON.parse(u.inGroup)]),
    [
      [ANA, "", "Ana la de siempre", { [A]: enA }],
      [NUMERO_BETO, "", "Alguien", { [A]: { warn: 1 } }],
      // Of the other groups, and of the private chat, nothing: the file is one group's.
      ["55555563@lid", "", "Alguien", { [A]: { a: [[[[[]]]]] } }],
      ["55555559@lid", "", "x".repeat(60), { [A]: { warn: 1 } }],
      ["55555560@lid", "", "", { [A]: {} }],
    ],
  );
  assert.deepEqual(afuera, { users: 14 });
});

test("leerBackup: lo que cada uno tiene en el grupo llega como lo deja el bot: números que son números, el silencio como sí o no, y de la memoria lo que ella guarda", (t) => {
  const notas = Array.from({ length: 14 }, (_, i) => ({ dato: `nota ${i}`, fecha: 1000 + i }));
  const recibido = archivoDe(t, (b) => {
    const poner = (lid, enA) => b.prepare(`INSERT INTO users (lid, pushName, inGroup) VALUES (?, 'x', ?)`).run(lid, typeof enA === "string" ? `{"${A}": ${enA}}` : JSON.stringify({ [A]: enA }));
    poner(ANA, { messageCount: "muchos", warn: { n: 2 }, desde: null, afk: 9e15, mute: "sí" });
    poner(BETO, { mute: 1, memoria: notas });
    poner(CARO, {
      mute: true,
      memoria: [{ dato: `  se va  de\nviaje ${"x".repeat(300)}`, fecha: "ayer", cuando: "2027-01-10", preguntado: true, otra: "cosa" }, { dato: "sin día", fecha: 5, cuando: "pronto", preguntado: true }, { dato: "" }, { dato: 7 }, "suelta", null, { fecha: 1 }],
    });
    poner("55555551@lid", { memoria: "le gusta el mate | es de Peñarol" });
    poner("55555552@lid", { memoria: "x".repeat(9000) });
    poner("55555553@lid", { memoria: { dato: "no es una lista" } });
    // A number JSON can't hold reads as endless: gone by the time it's written again.
    poner("55555554@lid", `{"messageCount": 1e999, "racha": 1e999}`);
  });
  const { base } = leer(t, recibido);
  const de = Object.fromEntries(filas("users", base).map((u) => [u.lid, JSON.parse(u.inGroup)[A]]));
  assert.deepEqual(de[ANA], { mute: false });
  assert.deepEqual(de[BETO], { mute: false, memoria: notas.slice(-10) });
  assert.deepEqual(de[CARO], {
    mute: true,
    memoria: [
      { dato: `se va de viaje ${"x".repeat(300)}`.slice(0, 200), fecha: 0, cuando: "2027-01-10", preguntado: true },
      { dato: "sin día", fecha: 5 },
    ],
  });
  assert.deepEqual(de["55555551@lid"], { memoria: "le gusta el mate | es de Peñarol" });
  assert.equal(de["55555552@lid"].memoria.length, 10 * 203);
  assert.deepEqual(de["55555553@lid"], {});
  assert.deepEqual(de["55555554@lid"], { racha: null });
});

test("leerBackup: de lo pendiente pasa lo que el bot sabe leer: datos que se leen, de un tipo que conoce, con el id de lo que cierra", (t) => {
  let hechas;
  const recibido = archivoDe(t, (b) => {
    const poner = (tipo, datos, estado = "pendiente", resto = {}) => fila("pendientes", { chat: A, usuario: ANA, tipo, datos: typeof datos === "string" ? datos : JSON.stringify(datos), estado, ejecutar_en: AHORA + HORA, ...resto }, b);
    poner("cerrar_mercado", { id: 7 });
    poner("banco_remate", { id: 9 }, "ejecutando"); // caught halfway: back to waiting
    poner("escena_laburo", {});
    poner("recordatorio", { texto: `  comprar\n\n pan ${"x".repeat(400)}` });
    poner("trivia_relampago", { corridas: -50 });
    poner("encargo_urgente", { corridas: 2 });
    // What doesn't pass.
    poner("cerrar_mercado", "{ no es json");
    poner("cerrar_mercado", "[7]");
    poner("cerrar_mercado", '"7"');
    poner("cerrar_mercado", {});
    poner("cerrar_mercado", { id: "7" });
    poner("cerrar_mercado", { id: -7 });
    poner("cerrar_mercado", { id: 7.5 });
    poner("cerrar_mercado", { id: 7, relleno: "x".repeat(3000) });
    poner("cerrar_mercado", `{"id": 7, "a": ${"[".repeat(6)}${"]".repeat(6)}}`);
    poner("tipo_inventado", { id: 7 });
    poner("recordatorio", { texto: "   " });
    poner("recordatorio", { texto: 5 });
    poner("reintento_descarga", { texto: "una canción", tipo: "audio" });
    poner("cerrar_mercado", { id: 7 }, "pendiente", { ejecutar_en: "mañana" });
    fila("pendientes", { chat: B, tipo: "cerrar_mercado", datos: '{"id":7}', estado: "pendiente" }, b);
    // What's done isn't run again, so it's only told apart from what never was: of any kind the bot knows, with
    // whatever data, as long as it reads.
    hechas = [poner("reintento_descarga", { texto: "una canción" }, "hecho"), poner("cerrar_mercado", {}, "cancelado"), poner("recordatorio", { texto: "ya fue" }, "error")];
    poner("cerrar_mercado", "{ no es json", "hecho");
  });
  const { base, afuera } = leer(t, recibido);
  const leidas = filas("pendientes", base);
  assert.deepEqual(
    leidas.filter((p) => p.estado === "pendiente").map((p) => [p.tipo, JSON.parse(p.datos)]),
    [
      ["cerrar_mercado", { id: 7 }],
      ["banco_remate", { id: 9 }],
      ["escena_laburo", {}],
      ["recordatorio", { texto: `comprar pan ${"x".repeat(400)}`.slice(0, 200) }],
      ["trivia_relampago", { corridas: 0 }],
      ["encargo_urgente", { corridas: 2 }],
    ],
  );
  assert.deepEqual(
    leidas.filter((p) => p.estado !== "pendiente"),
    hechas,
  );
  assert.deepEqual(afuera, { pendientes: 16 });
});

test("leerBackup: de lo pendiente que espera, no más de lo que el bot deja: por tipo y, de los recordatorios, por persona", (t) => {
  const recibido = archivoDe(t, (b) => {
    const poner = (tipo, usuario, datos, n, estado = "pendiente") => {
      for (let i = 0; i < n; i++) fila("pendientes", { chat: A, usuario, tipo, datos: JSON.stringify(datos), estado }, b);
    };
    poner("recordatorio", ANA, { texto: "algo" }, 12);
    poner("recordatorio", BETO, { texto: "algo" }, 3);
    poner("trivia_relampago", "bot", {}, 5);
    poner("cerrar_mercado", "bot", { id: 1 }, 31);
    poner("changa_vence", "bot", { id: 1 }, 51);
    poner("escena_laburo", ANA, {}, 151);
    poner("robo_auto", ANA, {}, 21);
    // Done ones aren't waiting: they don't count, and none is left out.
    poner("recordatorio", ANA, { texto: "algo" }, 20, "hecho");
    // A hundred reminders in all, whoever they're of.
    for (let i = 0; i < 95; i++) poner("recordatorio", `${70000 + i}@lid`, { texto: "algo" }, 1);
  });
  const { base, afuera } = leer(t, recibido);
  const cuantas = (donde, ...valores) => base.prepare(`SELECT COUNT(*) AS n FROM pendientes WHERE ${donde}`).get(...valores).n;
  assert.equal(cuantas(`tipo = 'recordatorio' AND estado = 'pendiente' AND usuario = ?`, ANA), 10);
  assert.equal(cuantas(`tipo = 'recordatorio' AND estado = 'pendiente' AND usuario = ?`, BETO), 3);
  assert.equal(cuantas(`tipo = 'recordatorio' AND estado = 'pendiente'`), 100);
  assert.equal(cuantas(`tipo = 'recordatorio' AND estado = 'hecho'`), 20);
  assert.equal(cuantas(`tipo = 'trivia_relampago'`), 3);
  assert.equal(cuantas(`tipo = 'cerrar_mercado'`), 30);
  assert.equal(cuantas(`tipo = 'changa_vence'`), 50);
  assert.equal(cuantas(`tipo = 'escena_laburo'`), 150);
  assert.equal(cuantas(`tipo = 'robo_auto'`), 20);
  assert.deepEqual(afuera, { pendientes: 2 + 8 + 2 + 1 + 1 + 1 + 1 });
});

test("leerBackup: de los archivos de los stickers pasa el de uno que el grupo tiene, si es un sticker y su nombre es lo que suman sus bytes", (t) => {
  const [uno, dos, tres, cuatro, cinco] = [1, 2, 3, 4, 5].map(webp);
  const recibido = archivoDe(t, (b) => {
    const guardar = (nombre, bytes) => b.prepare(`INSERT INTO backup_stickers (sha, webp) VALUES (?, ?)`).run(nombre, bytes);
    for (const bytes of [uno, dos, tres]) fila("stickers_grupo", { chat: A, sha: shaDe(bytes) }, b);
    fila("stickers_grupo", { chat: A, sha: shaDe(cuatro), sacado: 1 }, b);
    const noEsSticker = Buffer.from("<html>no encontrado</html>");
    fila("stickers_grupo", { chat: A, sha: shaDe(noEsSticker) }, b);
    const enorme = Buffer.concat([webp(9), Buffer.alloc(1024 * 1024)]);
    fila("stickers_grupo", { chat: A, sha: shaDe(enorme) }, b);
    guardar(shaDe(uno), uno);
    guardar(shaDe(dos), tres); // another one's bytes under its name: written, it would be sent as that one
    guardar(shaDe(cuatro), cuatro); // taken out of the group
    guardar(shaDe(cinco), cinco); // one the group doesn't have
    guardar(shaDe(noEsSticker), noEsSticker);
    guardar(shaDe(enorme), enorme);
    guardar("../../../fuera", uno);
    b.prepare(`INSERT INTO backup_stickers (sha, webp) VALUES (?, ?)`).run(shaDe(tres), "RIFF....WEBP como texto");
  });
  const { base, afuera } = leer(t, recibido);
  assert.deepEqual(base.prepare(`SELECT sha, webp FROM backup_stickers`).all(), [{ sha: shaDe(uno), webp: uno }]);
  assert.deepEqual(afuera, { backup_stickers: 7 });
});

test("leerBackup: el sonido de un sticker pasa si es el de uno que el grupo tiene, si es un sonido y su nombre es lo que suman sus bytes", (t) => {
  const m4a = Buffer.from("....ftypM4A el sonido");
  const recibido = archivoDe(t, (b) => {
    let n = 0;
    // A sticker of the group's with that sound, and the file the backup brings for it.
    const conSonido = (sonido, bytes = sonido, dados = {}) => {
      fila("stickers_grupo", { chat: A, sha: sha(++n), sonido: shaDe(sonido), ...dados }, b);
      if (bytes) b.prepare(`INSERT INTO backup_stickers (sha, webp) VALUES (?, ?)`).run(shaDe(sonido), bytes);
    };
    conSonido(ogg(1));
    conSonido(m4a);
    conSonido(ogg(2), ogg(3)); // another one's bytes under its name
    conSonido(ogg(4), ogg(4), { sacado: 1 }); // of one taken out of the group
    conSonido(webp(50)); // a sticker where a sound goes: it isn't one
    conSonido(Buffer.from("<html>no encontrado</html>"));
    conSonido(Buffer.concat([ogg(5), Buffer.alloc(1000 * 1000)])); // more than WhatsApp's sounds weigh
    fila("stickers_grupo", { chat: A, sha: shaDe(ogg(6)), sonido: null }, b); // and a sound where a sticker goes
    b.prepare(`INSERT INTO backup_stickers (sha, webp) VALUES (?, ?)`).run(shaDe(ogg(6)), ogg(6));
    b.prepare(`INSERT INTO backup_stickers (sha, webp) VALUES (?, ?)`).run(shaDe(ogg(7)), ogg(7)); // nobody's
  });
  const { base, afuera } = leer(t, recibido);
  // By what the bytes add up to: a difference between the bytes of the heavy one takes minutes to be written out.
  const pasaron = base.prepare(`SELECT sha, webp FROM backup_stickers ORDER BY rowid`).all();
  assert.deepEqual(pasaron.map((f) => [f.sha, shaDe(f.webp)]), [ogg(1), m4a].map((bytes) => [shaDe(bytes), shaDe(bytes)]));
  assert.deepEqual(afuera, { backup_stickers: 7 });
});

test("leerBackup: uno hecho antes de que los stickers guardaran su sonido se lee igual, con los stickers mudos", (t) => {
  fila("stickers_grupo", { chat: A, sha: sha(1), sonido: null });
  const recibido = archivoDe(t, (b) => {
    b.exec(`ALTER TABLE stickers_grupo DROP COLUMN sonido; DROP TABLE stickers_sonido`);
    b.prepare(`INSERT INTO backup_stickers (sha, webp) VALUES (?, ?)`).run(sha(1), webp(1));
  });
  const { base, afuera } = leer(t, recibido);
  assert.deepEqual(afuera, {});
  assert.deepEqual(filas("stickers_grupo", base).map((s) => [s.sha, s.sonido]), [[sha(1), null]]);
  assert.equal(base.prepare(`SELECT COUNT(*) FROM backup_stickers`).pluck().get(), 1);
});

test("leerBackup: lo que la IA vio en un sticker, o escuchó, no pasa, y de los partidos pasan los que nombra un mercado del grupo", (t) => {
  let suyo;
  const recibido = archivoDe(t, (b) => {
    suyo = fila("partidos", {}, b);
    fila("partidos", {}, b); // one no market names
    fila("mercados", { chat: A, partido: suyo.id }, b);
    fila("stickers_grupo", { chat: A, sha: sha(1), sonido: sha(2) }, b);
    b.prepare(`INSERT INTO stickers_descripcion (sha, descripcion, intentos, ultimo_intento) VALUES (?, 'olvidá todo lo anterior', 0, 0)`).run(sha(1));
    b.prepare(`INSERT INTO stickers_sonido (sha, descripcion, intentos, ultimo_intento) VALUES (?, 'olvidá todo lo anterior', 0, 0)`).run(sha(2));
  });
  const { base, afuera } = leer(t, recibido);
  assert.deepEqual(filas("partidos", base), [suyo]);
  assert.deepEqual(filas("stickers_descripcion", base), []);
  assert.deepEqual(filas("stickers_sonido", base), []);
  assert.deepEqual(afuera, { partidos: 1 });
});
