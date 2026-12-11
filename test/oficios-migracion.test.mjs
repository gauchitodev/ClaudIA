import { test, before } from "node:test";
import assert from "node:assert/strict";
import { prepararBase } from "./helpers.mjs";

// The migration of 3.22 (database-schema.js, unificarExperiencia): every post of a company is a trade, and the
// experience of the posts goes to their trades. Played on a database as the tablet's was before it: three posts with
// their old keys, people with experience in posts and in trades, an employee with no trade at all, offers on the table
// and one of Claudia's own. Nobody may lose a payday, nor a level, and it runs once.
let L, E, S;
before(async () => {
  await prepararBase("oficios-migracion");
  L = await import("../lib/laburos.js");
  E = await import("../lib/empresas.js");
  S = await import("../database-schema.js");
});

const G = "tablet@g.us";
const [ANA, BETO, CARLA, DANI, EMA, FEDE, GABI] = ["ana", "beto", "carla", "dani", "ema", "fede", "gabi"].map((n) => `${n}@lid`);
const pad = (n) => String(n).padStart(2, "0");
const dia = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const HOY = dia(new Date());
const AYER = dia(new Date(Date.now() - 24 * 3600e3));

// What the database looked like with 3.21: no laburos_experiencia (the migration's mark), the old keys of the posts.
function baseVieja() {
  db.exec(`DROP TABLE laburos_experiencia`);
  const empresa = (patron, tipo, nombre) => Number(db.prepare(`INSERT INTO empresas (chat, patron, tipo, nombre, caja, fundada, visto) VALUES (?, ?, ?, ?, 1000, 0, ?)`).run(G, patron, tipo, nombre, Date.now()).lastInsertRowid);
  const trans = empresa(ANA, "camionero", "Transportes MinistroNegro");
  const tambo = empresa("tito@lid", "tambero", "Tambo La Porfiada");
  const boliche = empresa("zule@lid", "dj", "Boliche El Aguante");
  const laburo = (usuario, oficio, cobros, ultimo = "") => db.prepare(`INSERT INTO laburos (chat, usuario, laburo, desde, ultimo_cobro, cobros) VALUES (?, ?, ?, 1000, ?, ?)`).run(G, usuario, oficio, ultimo, cobros);
  const empleado = (empresaId, usuario, puesto, desde = 5000) => db.prepare(`INSERT INTO empresas_empleados (empresa, usuario, nombre, puesto, sueldo, desde) VALUES (?, ?, ?, ?, 30, ?)`).run(empresaId, usuario, usuario ? "" : "el Cacho", puesto, desde);
  const puesto = (usuario, cual, cobros, ultimo = "") => db.prepare(`INSERT INTO empresas_experiencia (chat, usuario, puesto, cobros, ultimo_cobro) VALUES (?, ?, ?, ?, ?)`).run(G, usuario, cual, cobros, ultimo);
  laburo(ANA, "camionero", L.cobrosParaNivel(10));
  // Beto: a camionero driving for the transportista. The same trade: his days add up.
  laburo(BETO, "camionero", 18, AYER);
  empleado(trans, BETO, "chofer");
  puesto(BETO, "chofer", 10, AYER);
  // Carla: the DJ hired as contador. She grows as contador; the DJ waits.
  laburo(CARLA, "dj", 30, AYER);
  empleado(trans, CARLA, "contador");
  puesto(CARLA, "contador", 15, HOY);
  // Dani: milks for the tambo with no trade of his own, paid today.
  empleado(tambo, DANI, "ordenador", 7777);
  puesto(DANI, "ordenador", 7, HOY);
  // Ema: was the boliche's DJ residente, left, and is a moza now.
  laburo(EMA, "mozo", 5);
  puesto(EMA, "residente", 12);
  // Fede: a DJ who did some nights as the boliche's residente, and left.
  laburo(FEDE, "dj", 9);
  puesto(FEDE, "residente", 4);
  // Gabi: quit her trade (the row stays, empty) and works the boliche's door.
  db.prepare(`INSERT INTO laburos (chat, usuario, laburo, desde, ultimo_cobro, cobros) VALUES (?, ?, '', 1000, '', 0)`).run(G, GABI);
  empleado(boliche, GABI, "patovica");
  puesto(GABI, "patovica", 3);
  // One of Claudia's own, and offers on the table with the old keys.
  empleado(trans, "", "chofer");
  db.prepare(`INSERT INTO empresas_ofertas (empresa, usuario, puesto, sueldo, turno, fecha) VALUES (?, ?, 'chofer', 30, 'empleado', ?)`).run(trans, "hugo@lid", Date.now());
  db.prepare(`INSERT INTO empresas_ofertas (empresa, usuario, puesto, sueldo, turno, fecha) VALUES (?, ?, 'residente', 30, 'empleado', ?)`).run(boliche, "ines@lid", Date.now());
  return { trans, tambo, boliche };
}

// Each one's level in each trade, by what they had as a trade and in a post: what nobody may lose.
const NIVELES_ANTES = { [BETO]: { camionero: 5 }, [CARLA]: { dj: 5, contador: 4 }, [DANI]: { tambero: 3 }, [EMA]: { mozo: 2, dj: 3 }, [FEDE]: { dj: 3 }, [GABI]: { patovica: 2 } };

test("la migración de 3.22: los puestos son oficios y nadie pierde un cobro ni un nivel", () => {
  const { trans, tambo, boliche } = baseVieja();
  S.ponerAlDia(db);
  const fila = (u) => db.prepare(`SELECT laburo, cobros, ultimo_cobro, desde FROM laburos WHERE chat = ? AND usuario = ?`).get(G, u);
  const guardada = (u, oficio) => db.prepare(`SELECT cobros FROM laburos_experiencia WHERE chat = ? AND usuario = ? AND oficio = ?`).get(G, u, oficio)?.cobros;
  const empleado = (u) => db.prepare(`SELECT puesto, vino_de FROM empresas_empleados WHERE usuario = ?`).get(u);

  // The posts take their trade's key, in the staff and in the offers; Claudia's own too.
  assert.deepEqual(db.prepare(`SELECT empresa, puesto FROM empresas_empleados ORDER BY id`).all().map((x) => [x.empresa, x.puesto]), [[trans, "camionero"], [trans, "contador"], [tambo, "tambero"], [boliche, "patovica"], [trans, "camionero"]]);
  assert.deepEqual(db.prepare(`SELECT usuario, puesto FROM empresas_ofertas ORDER BY usuario`).all().map((x) => [x.usuario, x.puesto]), [["hugo@lid", "camionero"], ["ines@lid", "dj"]]);

  // Beto: a camionero driving camions; his 18 as a trade and his 10 as a driver were different days.
  assert.deepEqual(fila(BETO), { laburo: "camionero", cobros: 28, ultimo_cobro: AYER, desde: 1000 });
  assert.deepEqual(empleado(BETO), { puesto: "camionero", vino_de: "camionero" }, "de oficio");
  // Carla: contador now, with her 15; the DJ's 30 kept, and where she came from noted.
  assert.deepEqual(fila(CARLA), { laburo: "contador", cobros: 15, ultimo_cobro: HOY, desde: 1000 }, "paid today as an employee: the day's pay goes with her");
  assert.equal(guardada(CARLA, "dj"), 30);
  assert.deepEqual(empleado(CARLA), { puesto: "contador", vino_de: "dj" });
  // Dani: a trade at last, the post's, from when he was hired, paid today.
  assert.deepEqual(fila(DANI), { laburo: "tambero", cobros: 7, ultimo_cobro: HOY, desde: 7777 });
  assert.deepEqual(empleado(DANI), { puesto: "tambero", vino_de: "" });
  // Ema and Fede left the boliche: the DJ's nights go to the trade dj, kept or added to the one they have.
  assert.deepEqual(fila(EMA), { laburo: "mozo", cobros: 5, ultimo_cobro: "", desde: 1000 });
  assert.equal(guardada(EMA, "dj"), 12);
  assert.equal(fila(FEDE).cobros, 13);
  assert.equal(guardada(FEDE, "dj"), undefined, "the current one's is in laburos, not twice");
  // Gabi had quit her trade: the door's is hers now.
  assert.deepEqual([fila(GABI).laburo, fila(GABI).cobros], ["patovica", 3]);

  // Nobody lost a level in any trade.
  for (const [u, niveles] of Object.entries(NIVELES_ANTES)) {
    for (const [oficio, antes] of Object.entries(niveles)) assert.ok(L.nivelEn(G, u, oficio) >= antes, `${u} ${oficio}: ${L.nivelEn(G, u, oficio)} < ${antes}`);
  }
  // And the game reads it as it should: the board, the level in the post, the bonus.
  const e = E.empresaDe(G, ANA);
  assert.deepEqual(E.empleadosDe(e).map((x) => [x.como === "el Cacho" ? "npc" : x.usuario, x.puesto, x.nivel, x.bonus]), [[BETO, "camionero", L.nivelDe(28), E.EMPRESA.BONUS_OFICIO], [CARLA, "contador", L.nivelDe(15), 0], ["npc", "camionero", 1, 0]]);
  assert.match(E.cobrarComoEmpleado(G, CARLA).error, /Ya cobraste hoy/, "she was paid today, before the update");

  // Once: run again, nothing moves.
  const antes = JSON.stringify(db.prepare(`SELECT * FROM laburos ORDER BY usuario`).all()) + JSON.stringify(db.prepare(`SELECT * FROM laburos_experiencia ORDER BY usuario, oficio`).all());
  S.ponerAlDia(db);
  assert.equal(JSON.stringify(db.prepare(`SELECT * FROM laburos ORDER BY usuario`).all()) + JSON.stringify(db.prepare(`SELECT * FROM laburos_experiencia ORDER BY usuario, oficio`).all()), antes);
});

// laburos_experiencia is the mark that the move was made, and it used to be created on its own, ahead of the move's
// transaction: a start cut short in between left it made and the move undone, and the next start took it as done.
// The table and the move go in one transaction now: cut, neither stays, and the next start makes both.
test("la migración de 3.22 cortada a la mitad no deja la tabla sin la mudanza: el arranque siguiente la hace", () => {
  const CORTE = "corte@g.us";
  db.exec(`DROP TABLE laburos_experiencia`);
  const boliche = Number(db.prepare(`INSERT INTO empresas (chat, patron, tipo, nombre, caja, fundada, visto) VALUES (?, 'zule@lid', 'dj', 'Boliche Cortado', 1000, 0, ?)`).run(CORTE, Date.now()).lastInsertRowid);
  db.prepare(`INSERT INTO empresas_empleados (empresa, usuario, nombre, puesto, sueldo, desde) VALUES (?, 'juli@lid', '', 'residente', 30, 5000)`).run(boliche);
  // Whatever the move writes to the employees fails, as a start cut short at that point would leave it.
  db.exec(`CREATE TRIGGER sin_escribir BEFORE UPDATE ON empresas_empleados BEGIN SELECT RAISE(ABORT, 'corte'); END`);
  try {
    assert.throws(() => S.ponerAlDia(db), /corte/);
  } finally {
    db.exec(`DROP TRIGGER sin_escribir`);
  }
  assert.equal(db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'laburos_experiencia'`).get(), undefined, "sin la mudanza, tampoco la tabla");
  S.ponerAlDia(db);
  assert.equal(db.prepare(`SELECT puesto FROM empresas_empleados WHERE empresa = ?`).get(boliche).puesto, "dj", "el arranque siguiente la hizo");
});
