import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { prepararBase, clienteFalso } from "./helpers.mjs";

// The groups: the one the town comes from, the one it goes to, and one more that nothing touches.
const VIEJO = "120363000000000001@g.us";
const NUEVO = "120363000000000002@g.us";
const OTRO = "120363000000000003@g.us";
const ANA = "ana@lid";
const BETO = "beto@lid";
const CARO = "caro@lid";
const OWNER = { sender: "owner@lid", senderJid: "59899111222@s.whatsapp.net" };
const HORA = 3600e3;
const DIA = 24 * HORA;

// The town's tables, written here and not taken from the module: one it stopped copying has to show. The ones found by
// the group, the ones that hang from another (by the column given) and the ones that point at another.
const GRUPO = ["pueblos", "pueblo_diarios", "pueblo_eventos", "pueblo_hechos", "pueblo_heridos", "pueblo_memoria", "tienda_estatuas", "tienda_avisos", "elecciones", "elecciones_promesas", "elecciones_juicios", "banco", "banco_historia", "banco_clientes", "banco_depositos", "banco_prestamos", "banco_remates", "empresas", "bolsa_disponibles", "servicios"];
const HIJAS = {
  elecciones_candidatos: ["eleccion", "elecciones"],
  elecciones_votos: ["eleccion", "elecciones"],
  elecciones_firmas: ["juicio", "elecciones_juicios"],
  banco_pujas: ["remate", "banco_remates"],
  empresas_bienes: ["empresa", "empresas"],
  empresas_depositos: ["empresa", "empresas"],
  empresas_empleados: ["empresa", "empresas"],
  empresas_ofertas: ["empresa", "empresas"],
  servicios_resenas: ["servicio", "servicios"],
};
const APUNTAN = { elecciones_promesas: { eleccion: "elecciones" }, banco_remates: { prestamo: "banco_prestamos" } };
const TABLAS = [...GRUPO, ...Object.keys(HIJAS)];

let F, LP, P, plugin, B, Banco, Bolsa;

before(async () => {
  ({ F } = await prepararBase("importar-pueblo"));
  LP = await import("../lib/importar-pueblo.js");
  P = await import("../plugins/owner-importstats.js");
  plugin = P.default;
  B = await import("../lib/backup.js");
  Banco = await import("../lib/banco.js");
  Bolsa = await import("../lib/bolsa.js");
});

beforeEach(() => {
  for (const tabla of [...TABLAS, "pendientes", "novedades_vistas", "mercados", "apuestas_mercado", "urucoins", "urucoins_log", "actividad_diaria", "bolsa_changas", "chats"]) F.db.prepare(`DELETE FROM ${tabla}`).run();
  P._olvidar();
  P._dep.ahora = () => Date.now();
});

// Inserts a row, and returns its id.
const ins = (tabla, fila) =>
  Number(
    F.db
      .prepare(`INSERT INTO ${tabla} (${Object.keys(fila).join(", ")}) VALUES (${Object.keys(fila)
        .map(() => "?")
        .join(", ")})`)
      .run(...Object.values(fila)).lastInsertRowid,
  );
const uno = (sql, ...valores) => F.db.prepare(sql).get(...valores);
const saldo = (chat, usuario) => F.getSaldoCoins(chat, usuario);

// A whole town in a group, with values of its own (n) so that each group's differ, and one of each thing that waits
// for its moment. Returns the ids the tests look at.
function sembrarPueblo(chat, n, ahora = Date.now()) {
  ins("pueblos", { chat, nombre: `Pueblo ${n}`, anio: 1800 + n, fundado: 1000 + n, prosperidad: 50 + n, seguridad: 60, humor: 40 + n, impuesto: 10 + n, impuesto_fijado: 1000, arcas: 100 * n, intendente: ANA, intendente_desde: 2000, npcs: JSON.stringify({ comisario: `Comisario ${n}` }), lugares: JSON.stringify({ plaza: `Plaza ${n}` }), dia: "2026-12-10", inflacion: n, bienvenida: 3000 + n, mandatos: 1 });
  ins("pueblo_diarios", { chat, semana: "2026-W48", numero: 1, titulares: `Titulares ${n}`, fecha: 4000 });
  ins("pueblo_diarios", { chat, semana: "2026-W49", numero: 2, titulares: `Más titulares ${n}`, fecha: 5000, ilustrada: 1, datos: JSON.stringify({ n }), imagen: Buffer.from(`tapa ${n}`) });
  // The championship running has its market, with a bet: they stay here.
  const mercado = ins("mercados", { chat, titulo: `¿Pueblo ${n} sale campeón?`, opciones: JSON.stringify(["Sí", "No"]), cierra_en: ahora + DIA, creado_por: "bot", creado: 1, estado: "abierto", tipo: "pueblo" });
  ins("apuestas_mercado", { mercado_id: mercado, usuario: CARO, opcion: 0, cantidad: 10 + n, fecha: 1 });
  ins("pueblo_eventos", { chat, clave: "temporal", desde: 1000, hasta: 2000, mercado: 0, estado: "terminado" });
  const evento = ins("pueblo_eventos", { chat, clave: "campeonato", desde: ahora - HORA, hasta: ahora + DIA, mercado, estado: "activo" });
  ins("pueblo_hechos", { chat, tipo: "remate", usuario: BETO, datos: JSON.stringify({ precio: n }), peso: 1, fecha: 6000 + n });
  ins("pueblo_hechos", { chat, tipo: "prestamo", usuario: ANA, datos: JSON.stringify({ monto: n }), peso: 2, fecha: 6100 + n });
  ins("pueblo_heridos", { chat, usuario: CARO, desde: 7000 + n });
  ins("pueblo_memoria", { chat, npc: "comisario", usuario: BETO, motivo: `coima ${n}`, veces: n, ultima: 8000 });
  ins("tienda_estatuas", { chat, usuario: ANA, monto: 500 + n, fecha: 9000 });
  ins("tienda_avisos", { chat, usuario: BETO, tipo: "aviso", texto: `Vendo bici ${n}`, precio: 50, fecha: 9100, estado: "pendiente" });
  // An election closed and one running, with a vote and a bribe; and a juicio with a signature.
  const cerrada = ins("elecciones", { chat, mes: "2026-11", anuncio: 1, cierra_inscripcion: 2, cierra_votacion: 3, estado: "cerrada", ganador: ANA, resultado: JSON.stringify({ lista: [] }), cerrada: 4 });
  ins("elecciones_candidatos", { eleccion: cerrada, usuario: ANA, numero: 1, desde: 1, votos: 3 });
  const eleccion = ins("elecciones", { chat, mes: "2026-12", anuncio: ahora - 3 * DIA, cierra_inscripcion: ahora - DIA, cierra_votacion: ahora + DIA, estado: "votacion" });
  ins("elecciones_candidatos", { eleccion, usuario: ANA, numero: 1, frase: `Asado ${n}`, desde: 1 });
  ins("elecciones_candidatos", { eleccion, usuario: BETO, numero: 2, desde: 1 });
  ins("elecciones_votos", { eleccion, votante: CARO, fecha: 1 });
  ins("elecciones_promesas", { eleccion, chat, candidato: BETO, votante: CARO, monto: 30 + n, fecha: 1, estado: "pendiente" });
  const juicio = ins("elecciones_juicios", { chat, intendente: ANA, desde: ahora - DIA, hasta: ahora + DIA, necesarias: 3, estado: "abierto" });
  ins("elecciones_firmas", { juicio, usuario: BETO, fecha: 1 });
  // The bank: a deposit running and one paid, Ana's loan and Beto's, whose seized good is up for auction.
  ins("banco", { chat, tasa: 30 + n, tasa_anunciada: 30, inflacion: n, dia: "2026-12-10", prestado: 100 * n });
  ins("banco_historia", { chat, dia: "2026-12-09", fecha: 1, circulante: 1000 * n, personas: 3, tasa: 30 });
  ins("banco_historia", { chat, dia: "2026-12-10", fecha: 2, circulante: 1100 * n, personas: 3, tasa: 31 });
  ins("banco_clientes", { chat, usuario: BETO, estado: "moroso", hasta: ahora + DIA, limpios: 0 });
  ins("banco_depositos", { chat, usuario: ANA, monto: 200 + n, tna: 30, dias: 30, interes: 5, creado: 1, vence: ahora + 10 * DIA });
  ins("banco_depositos", { chat, usuario: BETO, monto: 50, tna: 30, dias: 30, interes: 1, creado: 1, vence: 2, estado: "cobrado" });
  ins("banco_prestamos", { chat, deudor: ANA, monto: 300, total: 360, saldo: 200 + n, cuota: 60, cuotas: 6, destino: "caja", tna: 50, dias: 42, proxima: ahora + DIA, creado: 1 });
  const prestamo = ins("banco_prestamos", { chat, deudor: BETO, monto: 100, total: 120, saldo: 120, cuota: 20, cuotas: 6, embargado: 1, creado: 1 });
  const remate = ins("banco_remates", { chat, prestamo, deudor: BETO, origen: "empresa", clave: "tractor", ref: JSON.stringify({ id: 999, tipo: "tambero", estado: 80, roto: 0 }), nombre: `🚜 Tractor de Fletes ${n}`, valor: 400, base: 200, cierra: ahora + DIA });
  ins("banco_pujas", { remate, usuario: CARO, monto: 250, fecha: 1 });
  // The companies, with their goods, a deposit, a person and an NPC employed, an offer, and someone available.
  const tambo = ins("empresas", { chat, patron: ANA, tipo: "tambero", nombre: `Tambo ${n}`, caja: 1000 + n, facturado: 5000, fundada: 1, visto: 1, categoria: 2, categoria_max: 2 });
  const fletes = ins("empresas", { chat, patron: BETO, tipo: "camionero", nombre: `Fletes ${n}`, caja: 300, fundada: 1, visto: 1 });
  const tractor = ins("empresas_bienes", { empresa: tambo, bien: "tractor", estado: 70, roto: 1, comprado: 1 });
  ins("empresas_bienes", { empresa: tambo, bien: "ordenadora", comprado: 2 });
  ins("empresas_bienes", { empresa: fletes, bien: "camion", comprado: 3 });
  ins("empresas_depositos", { empresa: tambo, monto: 100 + n, fecha: 1 });
  ins("empresas_empleados", { empresa: tambo, usuario: CARO, puesto: "peon", sueldo: 30, desde: 1, vino_de: "peon" });
  ins("empresas_empleados", { empresa: fletes, nombre: `Ramón ${n}`, puesto: "chofer", sueldo: 20, desde: 1 });
  ins("empresas_ofertas", { empresa: fletes, usuario: CARO, puesto: "chofer", sueldo: 25, turno: "patron", fecha: 1 });
  ins("bolsa_disponibles", { chat, usuario: CARO, nota: `lo que salga ${n}`, desde: 1 });
  // A service waiting for the tractor, and one done, with its review.
  const servicio = ins("servicios", { chat, cliente: ANA, tipo: "bien", ref: JSON.stringify({ empresa: tambo, bien: tractor, tipo: "tambero", bienNombre: "Tractor", empresaNombre: `Tambo ${n}` }), opciones: JSON.stringify([{ usuario: null, nombre: "El taller", precio: 80 }]), estado: "opciones", vence: ahora + HORA, creado: 1 });
  const hecho = ins("servicios", { chat, cliente: CARO, tipo: "herido", ref: "{}", estado: "hecho", proveedor: BETO, precio: 40, vence: 1, creado: 1, hecho: 2 });
  ins("servicios_resenas", { servicio: hecho, chat, proveedor: BETO, cliente: CARO, estrellas: 5, fecha: 3 });
  // What waits for its moment, and two more pending works that aren't the town's to take along.
  F.crearPendiente(chat, "bot", "banco_remate", { id: remate }, ahora + DIA);
  F.crearPendiente(chat, "bot", "pueblo_evento_fin", { id: evento }, ahora + DIA);
  F.crearPendiente(chat, ANA, "servicio_vence", { id: servicio }, ahora + HORA);
  F.crearPendiente(chat, "bot", "cerrar_mercado", { id: mercado }, ahora + DIA);
  F.crearPendiente(chat, "bot", "pueblo_evento", {}, ahora + 2 * HORA);
  ins("novedades_vistas", { chat, clave: "banco-central", fecha: 1 });
  return { mercado, evento, eleccion, prestamo, remate, tambo, tractor, servicio };
}

// The town this group had: smaller, with an election running with a bribe, a championship with a bet, and one of each
// thing that waits. Returns its ids.
function sembrarAca(ahora = Date.now()) {
  ins("pueblos", { chat: NUEVO, nombre: "Villa Nueva", anio: 1950, fundado: 1 });
  const eleccion = ins("elecciones", { chat: NUEVO, mes: "2026-12", anuncio: 1, cierra_inscripcion: ahora + DIA, cierra_votacion: ahora + 2 * DIA, estado: "campana" });
  ins("elecciones_candidatos", { eleccion, usuario: BETO, numero: 1, desde: 1 });
  ins("elecciones_promesas", { eleccion, chat: NUEVO, candidato: BETO, votante: CARO, monto: 20, fecha: 1, estado: "pendiente" });
  const mercado = ins("mercados", { chat: NUEVO, titulo: "¿Villa Nueva sale campeón?", opciones: JSON.stringify(["Sí", "No"]), cierra_en: ahora + DIA, creado_por: "bot", creado: 1, estado: "abierto", tipo: "pueblo" });
  ins("apuestas_mercado", { mercado_id: mercado, usuario: ANA, opcion: 0, cantidad: 15, fecha: 1 });
  const evento = ins("pueblo_eventos", { chat: NUEVO, clave: "campeonato", desde: 1, hasta: ahora + DIA, mercado, estado: "activo" });
  const empresa = ins("empresas", { chat: NUEVO, patron: CARO, tipo: "camionero", nombre: "Fletes Caro", caja: 10, fundada: 1, visto: 1 });
  const bien = ins("empresas_bienes", { empresa, bien: "camion", comprado: 1 });
  ins("empresas_empleados", { empresa, usuario: ANA, puesto: "chofer", sueldo: 10, desde: 1 });
  ins("empresas_ofertas", { empresa, usuario: BETO, puesto: "chofer", sueldo: 10, turno: "patron", fecha: 1 });
  const prestamo = ins("banco_prestamos", { chat: NUEVO, deudor: CARO, monto: 50, total: 60, saldo: 60, cuota: 10, cuotas: 6, creado: 1 });
  const remate = ins("banco_remates", { chat: NUEVO, prestamo, deudor: CARO, origen: "tienda", clave: "auto", ref: JSON.stringify({ nivel: 1 }), nombre: "🚗 Auto", valor: 100, base: 50, cierra: ahora + DIA });
  ins("banco_pujas", { remate, usuario: ANA, monto: 60, fecha: 1 });
  ins("banco_depositos", { chat: NUEVO, usuario: CARO, monto: 40, tna: 30, dias: 30, interes: 1, creado: 1, vence: ahora + DIA });
  const servicio = ins("servicios", { chat: NUEVO, cliente: CARO, tipo: "bien", ref: JSON.stringify({ empresa, bien }), vence: ahora + HORA, creado: 1 });
  ins("servicios_resenas", { servicio, chat: NUEVO, proveedor: ANA, cliente: CARO, estrellas: 1, fecha: 1 });
  ins("novedades_vistas", { chat: NUEVO, clave: "otra-novedad", fecha: 1 });
  F.crearPendiente(NUEVO, "bot", "banco_remate", { id: remate }, ahora + DIA);
  F.crearPendiente(NUEVO, "bot", "pueblo_evento_fin", { id: evento }, ahora + DIA);
  F.crearPendiente(NUEVO, CARO, "servicio_vence", { id: servicio }, ahora + HORA);
  F.crearPendiente(NUEVO, "bot", "pueblo_evento", {}, ahora + 3 * HORA);
  return { eleccion, mercado, evento, empresa, bien, prestamo, remate, servicio };
}

// A group's town as it is: every row of its own, found by the group or by the rows it hangs from.
function filasDe(chat) {
  const filas = {};
  for (const tabla of GRUPO) filas[tabla] = F.db.prepare(`SELECT * FROM ${tabla} WHERE chat = ? ORDER BY rowid`).all(chat);
  for (const [tabla, [columna, de]] of Object.entries(HIJAS)) filas[tabla] = F.db.prepare(`SELECT * FROM ${tabla} WHERE ${columna} IN (SELECT value FROM json_each(?)) ORDER BY rowid`).all(JSON.stringify(filas[de].map((f) => f.id)));
  return filas;
}

// The same without its ids: each row's id is its place among the group's rows of its table, and an id it points at is
// the place of that row there ("afuera" when it isn't one of the group's). Two groups with the same town compare
// equal. A championship's market is looked at apart: the copy comes without it.
function mundoDe(chat) {
  const filas = filasDe(chat);
  const lugar = (tabla, id) => {
    const i = filas[tabla].findIndex((f) => f.id === id);
    return i < 0 ? "afuera" : i + 1;
  };
  const mundo = {};
  for (const tabla of TABLAS) {
    mundo[tabla] = filas[tabla].map((f) => {
      const fila = { ...f };
      delete fila.chat;
      if (tabla === "pueblo_eventos") delete fila.mercado;
      if ("id" in fila) fila.id = lugar(tabla, f.id);
      if (HIJAS[tabla]) fila[HIJAS[tabla][0]] = lugar(HIJAS[tabla][1], f[HIJAS[tabla][0]]);
      for (const [columna, de] of Object.entries(APUNTAN[tabla] || {})) fila[columna] = lugar(de, f[columna]);
      if (tabla === "servicios") {
        const ref = JSON.parse(f.ref || "{}");
        if (ref.empresa != null) ref.empresa = lugar("empresas", ref.empresa);
        if (ref.bien != null) ref.bien = lugar("empresas_bienes", ref.bien);
        fila.ref = ref;
      }
      return fila;
    });
  }
  return mundo;
}

const total = (tabla) => uno(`SELECT COUNT(*) AS n FROM ${tabla}`).n;

// ---------- the copy ----------

test("copiarPueblo: trae el pueblo entero, con ids nuevos y lo que apunta a ellos apuntado de nuevo; el de allá y el de otro grupo quedan como estaban, y del de acá no queda nada", () => {
  const ahora = Date.now();
  sembrarPueblo(VIEJO, 1, ahora);
  sembrarPueblo(OTRO, 9, ahora);
  sembrarAca(ahora);
  const viejo = mundoDe(VIEJO);
  const crudoViejo = filasDe(VIEJO);
  const otro = filasDe(OTRO);

  const r = LP.copiarPueblo(VIEJO, NUEVO);

  assert.equal(r.pueblo, "Pueblo 1");
  assert.deepEqual(mundoDe(NUEVO), viejo, "cada tabla, igual a la del grupo viejo");
  assert.deepEqual(filasDe(VIEJO), crudoViejo, "el grupo viejo conserva el suyo, con sus ids");
  assert.deepEqual(filasDe(OTRO), otro);
  // Each table holds the old group's rows, their copy and the other group's: nothing of the town that was here, not
  // even what hung from its rows.
  for (const tabla of TABLAS) assert.equal(total(tabla), 2 * viejo[tabla].length + otro[tabla].length, tabla);
  // The championship comes without its market, which stays with its bet in the old group.
  assert.deepEqual(
    F.db
      .prepare(`SELECT clave, mercado FROM pueblo_eventos WHERE chat = ? ORDER BY rowid`)
      .all(NUEVO)
      .map((e) => [e.clave, e.mercado]),
    [
      ["temporal", 0],
      ["campeonato", 0],
    ],
  );
});

test("copiarPueblo: los ids nuevos quedan por encima de los que había acá, así que lo que apuntaba a uno de esos no encuentra a un extraño", () => {
  const ahora = Date.now();
  sembrarPueblo(VIEJO, 1, ahora);
  const aca = sembrarAca(ahora);
  // A one-day changa of the company that was here, still open: when it expires, its pay goes back.
  const changa = ins("bolsa_changas", { chat: NUEVO, patron: CARO, empresa: aca.empresa, titulo: "Cargar el camión", paga: 30, creada: 1, vence: ahora - 1, estado: "abierta" });

  LP.copiarPueblo(VIEJO, NUEVO);

  for (const [tabla, id] of [
    ["empresas", aca.empresa],
    ["empresas_bienes", aca.bien],
    ["elecciones", aca.eleccion],
    ["pueblo_eventos", aca.evento],
    ["banco_prestamos", aca.prestamo],
    ["banco_remates", aca.remate],
    ["servicios", aca.servicio],
  ]) {
    assert.equal(uno(`SELECT id FROM ${tabla} WHERE id = ?`, id), undefined, `${tabla}: el de acá ya no está`);
    const nuevos = tabla === "empresas_bienes" ? F.db.prepare(`SELECT b.id FROM empresas_bienes b JOIN empresas e ON e.id = b.empresa WHERE e.chat = ?`).all(NUEVO) : F.db.prepare(`SELECT id FROM ${tabla} WHERE chat = ?`).all(NUEVO);
    assert.ok(nuevos.length && nuevos.every((f) => f.id > id), `${tabla}: los nuevos, por encima`);
  }
  const cajas = F.db.prepare(`SELECT id, caja FROM empresas ORDER BY id`).all();
  assert.ok(Bolsa.vencerChangaDelDia(changa, ahora));
  assert.deepEqual(F.db.prepare(`SELECT id, caja FROM empresas ORDER BY id`).all(), cajas, "ninguna caja la cobra");
  assert.equal(saldo(NUEVO, CARO), 30, "a su patrón");
});

test("copiarPueblo: lo que esperaba su momento allá lo espera acá, con los ids nuevos; lo que esperaba por lo de acá ya no, y lo demás sigue como estaba", () => {
  const ahora = Date.now();
  const alla = sembrarPueblo(VIEJO, 1, ahora);
  const aca = sembrarAca(ahora);
  const deAlla = F.db.prepare(`SELECT * FROM pendientes WHERE chat = ? ORDER BY id`).all(VIEJO);

  LP.copiarPueblo(VIEJO, NUEVO);

  const remate = uno(`SELECT id FROM banco_remates WHERE chat = ? AND estado = 'abierto'`, NUEVO).id;
  const evento = uno(`SELECT id FROM pueblo_eventos WHERE chat = ? AND estado = 'activo'`, NUEVO).id;
  const servicio = uno(`SELECT id FROM servicios WHERE chat = ? AND estado = 'opciones'`, NUEVO).id;
  assert.deepEqual(
    F.db
      .prepare(`SELECT usuario, tipo, datos, ejecutar_en, estado FROM pendientes WHERE chat = ? ORDER BY id`)
      .all(NUEVO)
      .map((p) => [p.tipo, JSON.parse(p.datos).id ?? null, p.estado, p.usuario]),
    [
      ["banco_remate", aca.remate, "cancelado", "bot"],
      ["pueblo_evento_fin", aca.evento, "cancelado", "bot"],
      ["servicio_vence", aca.servicio, "cancelado", CARO],
      ["pueblo_evento", null, "pendiente", "bot"],
      ["banco_remate", remate, "pendiente", "bot"],
      ["pueblo_evento_fin", evento, "pendiente", "bot"],
      ["servicio_vence", servicio, "pendiente", ANA],
    ],
  );
  // At the same moment as there.
  const cuando = (chat, tipo) => uno(`SELECT ejecutar_en FROM pendientes WHERE chat = ? AND tipo = ? AND estado = 'pendiente'`, chat, tipo).ejecutar_en;
  for (const tipo of ["banco_remate", "pueblo_evento_fin", "servicio_vence"]) assert.equal(cuando(NUEVO, tipo), cuando(VIEJO, tipo), tipo);
  assert.deepEqual(F.db.prepare(`SELECT * FROM pendientes WHERE chat = ? ORDER BY id`).all(VIEJO), deAlla);
  assert.notEqual(remate, alla.remate);
});

test("copiarPueblo: lo que corría en el pueblo de acá termina antes, como al dormirse: la elección, anulada con sus coimas devueltas, y el campeonato, con sus apuestas", () => {
  const ahora = Date.now();
  sembrarPueblo(VIEJO, 1, ahora);
  const aca = sembrarAca(ahora);

  const r = LP.copiarPueblo(VIEJO, NUEVO);

  assert.equal(r.anulada, true);
  assert.equal(saldo(NUEVO, BETO), 20, "la coima, a quien la prometió");
  assert.equal(saldo(NUEVO, ANA), 15, "la apuesta, a quien la hizo");
  assert.equal(uno(`SELECT estado FROM mercados WHERE id = ?`, aca.mercado).estado, "anulado");
  assert.equal(r.avisos.length, 1);
  assert.match(r.avisos[0].texto, new RegExp(`^📊 \\*Mercado #${aca.mercado} anulado: ¿Villa Nueva sale campeón\\?\\*\\nLlegó el pueblo de otro grupo, y el campeonato de acá quedó sin resultado\\. Se devolvieron 15 UruCoins a 1 persona\\.$`));
  assert.deepEqual(r.avisos[0].mentions, [ANA]);
  // The one that came keeps going: its bribe still held, and its market and bet where they were.
  assert.equal(uno(`SELECT estado FROM elecciones WHERE chat = ? AND mes = '2026-12'`, NUEVO).estado, "votacion");
  assert.equal(uno(`SELECT estado FROM elecciones_promesas WHERE chat = ?`, NUEVO).estado, "pendiente");
  assert.equal(saldo(VIEJO, BETO), 0);
  assert.equal(saldo(VIEJO, CARO), 0);
  assert.equal(uno(`SELECT estado FROM mercados WHERE chat = ?`, VIEJO).estado, "abierto");
});

test("copiarPueblo: con nada corriendo acá, no anula nada ni avisa", () => {
  sembrarPueblo(VIEJO, 1);
  assert.deepEqual(LP.copiarPueblo(VIEJO, NUEVO), { pueblo: "Pueblo 1", anulada: false, avisos: [] });
});

test("copiarPueblo: un remate copiado se cierra en su grupo, contra la deuda de ahí", () => {
  const ahora = Date.now();
  const alla = sembrarPueblo(VIEJO, 1, ahora);
  LP.copiarPueblo(VIEJO, NUEVO);
  const remate = uno(`SELECT * FROM banco_remates WHERE chat = ?`, NUEVO);
  const deuda = uno(`SELECT saldo FROM banco_prestamos WHERE id = ?`, remate.prestamo).saldo;

  // Caro's bid can't take it (she has no company here), so the scrap dealer does: a quarter of what it's worth.
  const r = Banco.cerrarRemate(remate.id, ahora + 2 * DIA);

  assert.match(r.texto, /se lo llevó el chatarrero por 100/);
  assert.equal(r.chat, NUEVO);
  assert.equal(uno(`SELECT saldo FROM banco_prestamos WHERE id = ?`, remate.prestamo).saldo, deuda - 100);
  assert.equal(uno(`SELECT saldo FROM banco_prestamos WHERE id = ?`, alla.prestamo).saldo, 120, "la deuda de allá, como estaba");
  assert.equal(uno(`SELECT estado FROM banco_remates WHERE id = ?`, alla.remate).estado, "abierto");
});

test("copiarPueblo: un servicio sigue apuntando a la empresa y al bien copiados; uno que ya no existe queda en nada, y una fila sin su elección no viene", () => {
  const alla = sembrarPueblo(VIEJO, 1);
  ins("servicios", { chat: VIEJO, cliente: ANA, tipo: "bien", ref: JSON.stringify({ empresa: alla.tambo, bien: 88888, bienNombre: "Pala" }), vence: 1, creado: 1, estado: "vencido" });
  ins("elecciones_promesas", { eleccion: 99999, chat: VIEJO, candidato: BETO, votante: ANA, monto: 5, fecha: 1, estado: "pendiente" });

  LP.copiarPueblo(VIEJO, NUEVO);

  const tambo = uno(`SELECT id FROM empresas WHERE chat = ? AND nombre = 'Tambo 1'`, NUEVO).id;
  const tractor = uno(`SELECT id FROM empresas_bienes WHERE empresa = ? AND bien = 'tractor'`, tambo).id;
  const refs = F.db
    .prepare(`SELECT ref FROM servicios WHERE chat = ? AND tipo = 'bien' ORDER BY rowid`)
    .all(NUEVO)
    .map((s) => JSON.parse(s.ref));
  assert.deepEqual(refs, [
    { empresa: tambo, bien: tractor, tipo: "tambero", bienNombre: "Tractor", empresaNombre: "Tambo 1" },
    { empresa: tambo, bien: null, bienNombre: "Pala" },
  ]);
  assert.equal(uno(`SELECT COUNT(*) AS n FROM elecciones_promesas WHERE chat = ? AND monto = 5`, NUEVO).n, 0);
});

test("copiarPueblo: las novedades que ya se contaron allá cuentan como contadas acá, sin olvidar las de acá", async () => {
  sembrarPueblo(VIEJO, 1);
  sembrarAca();
  LP.copiarPueblo(VIEJO, NUEVO);
  assert.deepEqual(
    F.db
      .prepare(`SELECT clave FROM novedades_vistas WHERE chat = ? ORDER BY clave`)
      .all(NUEVO)
      .map((r) => r.clave),
    ["banco-central", "otra-novedad"],
  );
  const { novedadesPendientes } = await import("../lib/novedades.js");
  assert.ok(!novedadesPendientes(NUEVO).some((n) => n.clave === "banco-central"));
});

test("copiarPueblo: todo o nada, si algo falla en el medio no cambia nada, ni lo que terminó antes", () => {
  const ahora = Date.now();
  sembrarPueblo(VIEJO, 1, ahora);
  const aca = sembrarAca(ahora);
  const foto = () => ({ nuevo: filasDe(NUEVO), viejo: filasDe(VIEJO), pendientes: F.db.prepare(`SELECT * FROM pendientes ORDER BY id`).all(), coins: F.db.prepare(`SELECT * FROM urucoins ORDER BY chat, usuario`).all(), mercados: F.db.prepare(`SELECT * FROM mercados ORDER BY id`).all(), vistas: F.db.prepare(`SELECT * FROM novedades_vistas ORDER BY chat, clave`).all() });
  const antes = foto();
  // The reviews are copied last: by then everything else was written, and what was running here had ended.
  F.db.exec(`CREATE TEMP TRIGGER falla_pueblo BEFORE INSERT ON servicios_resenas BEGIN SELECT RAISE(ABORT, 'falla de prueba'); END`);
  try {
    assert.throws(() => LP.copiarPueblo(VIEJO, NUEVO), /falla de prueba/);
  } finally {
    F.db.exec(`DROP TRIGGER falla_pueblo`);
  }
  assert.deepEqual(foto(), antes);
  assert.equal(uno(`SELECT estado FROM elecciones WHERE id = ?`, aca.eleccion).estado, "campana");
});

test("copiarPueblo: solo entre dos grupos distintos, y de uno que tenga pueblo", () => {
  assert.throws(() => LP.copiarPueblo(VIEJO, VIEJO), /dos grupos distintos/);
  assert.throws(() => LP.copiarPueblo("59899000000@s.whatsapp.net", NUEVO), /dos grupos distintos/);
  ins("empresas", { chat: VIEJO, patron: ANA, tipo: "tambero", nombre: "Sin pueblo", fundada: 1, visto: 1 });
  assert.throws(() => LP.copiarPueblo(VIEJO, NUEVO), /allá no hay pueblo/);
});

// ---------- which groups, and what it would do ----------

test("gruposConPueblo: los grupos con pueblo menos el de acá, el de charla más reciente primero, con sus empresas", () => {
  sembrarPueblo(VIEJO, 1);
  sembrarPueblo(OTRO, 9);
  ins("pueblos", { chat: NUEVO, nombre: "Villa Nueva", anio: 1950, fundado: 1 });
  ins("pueblos", { chat: "59899000000@s.whatsapp.net", nombre: "Privado", anio: 1900, fundado: 1 });
  ins("empresas", { chat: OTRO, patron: CARO, tipo: "camionero", nombre: "Otra más", fundada: 1, visto: 1 });
  ins("actividad_diaria", { chat: OTRO, usuario: ANA, fecha: "2026-12-10", mensajes: 1 });
  assert.deepEqual(LP.gruposConPueblo(NUEVO), [
    { chat: OTRO, pueblo: "Pueblo 9", empresas: 3, ultimo: "2026-12-10" },
    { chat: VIEJO, pueblo: "Pueblo 1", empresas: 2, ultimo: null },
  ]);
  assert.ok(LP.gruposConPueblo().some((g) => g.chat === NUEVO), "sin excepción, también el de acá");
});

test("resumenPueblo: el pueblo, sus empresas, los plazos fijos y préstamos que corren, y los números de El Eco", () => {
  sembrarPueblo(VIEJO, 1);
  assert.deepEqual(LP.resumenPueblo(VIEJO), { pueblo: { nombre: "Pueblo 1", anio: 1801 }, empresas: 2, plazos: 1, prestamos: 2, diarios: 2 });
  assert.deepEqual(LP.resumenPueblo(NUEVO), { pueblo: null, empresas: 0, plazos: 0, prestamos: 0, diarios: 0 });
});

// ---------- .importstatspueblo ----------

function cliente() {
  const client = clienteFalso();
  client.groupFetchAllParticipating = async () => ({ [VIEJO]: { id: VIEJO, subject: "Los de siempre" }, [NUEVO]: { id: NUEVO, subject: "Los de siempre 2" } });
  return client;
}
const enElGrupo = (extra = {}) => ({ chat: NUEVO, isGroup: true, ...OWNER, ...extra });
// What the bot answers to a command: [{ chat, text, mentions }].
async function pedir(command, args, { client = cliente(), m = enElGrupo() } = {}) {
  globalThis.enviados = [];
  await plugin.run(m, { client, args, command });
  return globalThis.enviados.map((e) => ({ chat: e.chat, text: e.msg.text, mentions: e.msg.mentions }));
}

test(".importstatspueblo: la lista va por privado, el número muestra qué trae y qué reemplaza, y confirmar lo hace, con una copia de la base antes", async () => {
  const ahora = Date.now();
  sembrarPueblo(VIEJO, 1, ahora);
  const aca = sembrarAca(ahora);
  const viejo = mundoDe(VIEJO);

  const [privado, aviso] = await pedir("importstatspueblo", []);
  assert.equal(privado.chat, OWNER.senderJid);
  assert.equal(privado.text, "🏘️ *Grupos con pueblo*, para traer a *Los de siempre 2*:\n\n1. *Los de siempre* · pueblo *Pueblo 1*, 2 empresas\n\nEn el grupo, elegí uno con *.importstatspueblo <número>*: antes de traer nada te digo qué cambiaría.");
  assert.deepEqual(aviso, { chat: NUEVO, text: "🏘️ Te mandé por privado el grupo que tiene pueblo. Elegí uno con *.importstatspueblo <número>*.", mentions: undefined });

  const [muestra] = await pedir("importstatspueblo", ["1"]);
  assert.equal(
    muestra.text,
    "🏘️ Traería acá el pueblo de *Los de siempre*: *Pueblo 1* (fundado en 1801), con su banco (1 plazo fijo y 2 préstamos), 2 empresas, sus elecciones y los 2 números de *El Eco*.\n\n⚠️ Reemplaza al pueblo de este grupo, *Villa Nueva*, con su banco (1 plazo fijo y 1 préstamo), 1 empresa y sus elecciones. Lo que está en juego allá y no es del pueblo (apuestas, lotería, changas, encargos y espías) termina allá, y *Los de siempre* conserva su pueblo. La plata y los laburos de cada uno van aparte, con *.importstats*.\n\nAntes hago una copia de la base. Para hacerlo, confirmá en los próximos 5 minutos: *.importstatspueblo confirmar*",
  );
  assert.equal(uno(`SELECT nombre FROM pueblos WHERE chat = ?`, NUEVO).nombre, "Villa Nueva", "mostrarlo no cambia nada");
  // .importstats has a confirmar of its own: it doesn't take this one's.
  assert.match((await pedir("importstats", ["confirmar"]))[0].text, /^📊 No hay nada para confirmar/);

  const [hecho, apuestas] = await pedir("importstatspueblo", ["confirmar"]);
  const copia = /quedó en (database\/backups\/antes-de-importstatspueblo-\d{4}-\d{2}-\d{2}-\d{6}\.db)\./.exec(hecho.text)?.[1];
  assert.equal(hecho.text, `✅ Listo: *Pueblo 1* ahora es el pueblo de acá, con su banco, sus empresas y sus elecciones. La copia de la base de antes quedó en ${copia}.\n\nLa elección que corría acá quedó anulada, y cada coima volvió a quien la prometió.\n\nAcá el pueblo está apagado: un admin lo prende con *.pueblo on*.`);
  assert.equal(apuestas.chat, NUEVO);
  assert.match(apuestas.text, new RegExp(`^📊 \\*Mercado #${aca.mercado} anulado`));
  assert.deepEqual(apuestas.mentions, [ANA]);
  assert.deepEqual(mundoDe(NUEVO), viejo);
  // The copy is the database as it was before: this group's own town.
  const antes = new Database(copia, { readonly: true, fileMustExist: true });
  try {
    assert.equal(antes.prepare(`SELECT nombre FROM pueblos WHERE chat = ?`).get(NUEVO).nombre, "Villa Nueva");
  } finally {
    antes.close();
  }
  assert.match((await pedir("importstatspueblo", ["confirmar"]))[0].text, /^🏘️ No hay nada para confirmar: elegí primero el grupo con \*\.importstatspueblo <número>\*/);
});

test(".importstatspueblo: con el pueblo prendido acá y nada corriendo, «Listo» no agrega nada; sin pueblo acá, dice qué empresas reemplaza", async () => {
  sembrarPueblo(VIEJO, 1);
  ins("empresas", { chat: NUEVO, patron: CARO, tipo: "camionero", nombre: "Fletes Caro", fundada: 1, visto: 1 });
  ins("empresas", { chat: NUEVO, patron: BETO, tipo: "tambero", nombre: "Tambo Beto", fundada: 1, visto: 1 });
  F.db.prepare(`INSERT OR IGNORE INTO chats (remoteJid) VALUES (?)`).run(NUEVO);
  F.updateChat(NUEVO, { pueblo: 1 });
  await pedir("importstatspueblo", []);
  const [muestra] = await pedir("importstatspueblo", ["1"]);
  assert.match(muestra.text, /\n\n⚠️ Reemplaza a las 2 empresas de este grupo\. Lo que está en juego allá/);
  const [hecho] = await pedir("importstatspueblo", ["confirmar"]);
  assert.match(hecho.text, /^✅ Listo: \*Pueblo 1\* ahora es el pueblo de acá, con su banco, sus empresas y sus elecciones\. La copia de la base de antes quedó en database\/backups\/antes-de-importstatspueblo-[\d-]+\.db\.$/);
  // With nothing here, nothing is replaced.
  F.db.prepare(`DELETE FROM pueblos WHERE chat = ?`).run(NUEVO);
  F.db.prepare(`DELETE FROM empresas WHERE chat = ?`).run(NUEVO);
  await pedir("importstatspueblo", []);
  assert.match((await pedir("importstatspueblo", ["1"]))[0].text, /\n\n⚠️ Lo que está en juego allá/);
});

test(".importstatspueblo: cada comando tiene su lista, y uno que se quedó sin pueblo no se ofrece", async () => {
  sembrarPueblo(VIEJO, 1);
  ins("urucoins", { chat: VIEJO, usuario: ANA, saldo: 5 });
  await pedir("importstats", []);
  assert.equal((await pedir("importstatspueblo", ["1"]))[0].text, "🏘️ Primero pedí la lista con *.importstatspueblo* (te la mando por privado), y después elegí el número.");
  P._olvidar();
  await pedir("importstatspueblo", []);
  assert.match((await pedir("importstats", ["1"]))[0].text, /^📊 Primero pedí la lista con \*\.importstats\*/);
  assert.equal((await pedir("importstatspueblo", ["2"]))[0].text, "🏘️ Ese número no está en la lista: elegí uno del 1 al 1.");
  assert.equal((await pedir("importstatspueblo", ["todo"]))[0].text, "🏘️ Va así: *.importstatspueblo* (te mando por privado los grupos que tienen pueblo), *.importstatspueblo viejos* (los de los que ya me fui), *.importstatspueblo <número>* (qué traería) y *.importstatspueblo confirmar* (lo hace).");
  F.db.prepare(`DELETE FROM pueblos WHERE chat = ?`).run(VIEJO);
  assert.equal((await pedir("importstatspueblo", ["1"]))[0].text, "🏘️ *Los de siempre* ya no tiene pueblo: no hay nada para traer.");
  assert.deepEqual(await pedir("importstatspueblo", []), [{ chat: NUEVO, text: "🏘️ No hay otro grupo con pueblo para traer acá.", mentions: undefined }]);
});

test(".importstatspueblo: si no puede traer el pueblo, lo dice y no cambia nada", async () => {
  sembrarPueblo(VIEJO, 1);
  const aca = sembrarAca();
  await pedir("importstatspueblo", []);
  await pedir("importstatspueblo", ["1"]);
  F.db.exec(`CREATE TEMP TRIGGER falla_pueblo BEFORE INSERT ON empresas BEGIN SELECT RAISE(ABORT, 'falla de prueba'); END`);
  try {
    const [r] = await pedir("importstatspueblo", ["confirmar"]);
    assert.equal(r.text, "❌ No pude traer el pueblo, así que no cambió nada: falla de prueba");
  } finally {
    F.db.exec(`DROP TRIGGER falla_pueblo`);
  }
  assert.equal(uno(`SELECT nombre FROM pueblos WHERE chat = ?`, NUEVO).nombre, "Villa Nueva");
  assert.equal(uno(`SELECT estado FROM elecciones WHERE id = ?`, aca.eleccion).estado, "campana");
});

// ---------- the copy before ----------

test("respaldarAntesDe: las copias de antes de cada comando se cuentan aparte, aunque un nombre empiece como el otro", async () => {
  fs.rmSync(B.BACKUP.CARPETA, { recursive: true, force: true });
  const copia = (motivo, s) => B.respaldarAntesDe(motivo, new Date(2026, 11, 11, 20, 0, s));
  const pueblo = [await copia("importstatspueblo", 1), await copia("importstatspueblo", 2), await copia("importstatspueblo", 3)];
  const stats = [await copia("importstats", 4), await copia("importstats", 5)];
  pueblo.push(await copia("importstatspueblo", 6));
  assert.deepEqual(fs.readdirSync(B.BACKUP.CARPETA).sort(), [...stats, ...pueblo.slice(1)].map((f) => path.basename(f)).sort());
});
