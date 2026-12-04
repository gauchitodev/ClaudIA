import { test, before } from "node:test";
import assert from "node:assert/strict";
import { prepararBase, G, clienteFalso, ultimoEnviado } from "./helpers.mjs";

let F, L;
before(async () => {
  ({ F } = await prepararBase("laburos"));
  L = await import("../lib/laburos.js");
});
const OTRO = "otro@g.us";
const conteo = (parcial = {}) => ({ ...Object.fromEntries(Object.keys(L.OFICIOS).map((k) => [k, 0])), ...parcial });
// The trades count people in every group (afiliadosPorOficio), so the tests that look at those counts start with nobody
// working anywhere and put to work whoever they need: run after the tests that quit and change jobs, they counted those
// people too, and the ones after the count test needed the people it put to work.
const sinLaburantes = () => globalThis.db.prepare("DELETE FROM laburos").run();
// Who the count test puts to work: a is a tambero in G and OTRO, b in OTRO, and c a DJ in G.
const laburantes = () => {
  sinLaburantes();
  for (const [chat, quien, oficio] of [[G, "a@lid", "tambero"], [OTRO, "a@lid", "tambero"], [OTRO, "b@lid", "tambero"], [G, "c@lid", "dj"]]) {
    assert.ok(L.tomarLaburo(chat, quien, oficio).ok, `${quien} de ${oficio} en ${chat}`);
  }
};

test("laburos: el sueldo sube en los oficios con poca gente y nunca baja en los llenos", () => {
  assert.equal(L.factorSueldo("tambero", conteo()), 1, "sin nadie laburando, sueldo base");

  // With people piled into one trade, that trade stays at the base wage (no penalty) and the empty ones rise.
  const c = conteo({ tambero: 3 });
  assert.equal(L.factorSueldo("tambero", c), 1, "el oficio lleno no cobra menos que el base");
  assert.ok(L.factorSueldo("camionero", c) > 1, "el oficio vacío cobra más");
  assert.equal(L.sueldoActual("tambero", c), L.OFICIOS.tambero.sueldo);

  // Caps: the bonus never exceeds DINAMICO_BONUS_MAX and the crowded one never falls below the base.
  assert.equal(L.factorSueldo("tambero", conteo({ tambero: 200 })), 1);
  assert.equal(L.factorSueldo("dj", conteo({ tambero: 200 })), 1 + L.LABURO.DINAMICO_BONUS_MAX);

  assert.equal(L.textoAjuste("tambero", c), "sueldo base, 3 personas");
  assert.match(L.textoAjuste("camionero", c), /^\+\d+ %, 0 personas$/);
});

test("laburos: la gente se cuenta en todos los grupos y una persona cuenta una vez por oficio", () => {
  sinLaburantes();
  assert.ok(L.tomarLaburo(G, "a@lid", "tambero").ok);
  assert.ok(L.tomarLaburo(OTRO, "a@lid", "tambero").ok, "el laburo sigue siendo por grupo");
  assert.equal(L.afiliadosPorOficio().tambero, 1, "la misma persona en dos grupos cuenta una vez");
  assert.ok(L.tomarLaburo(OTRO, "b@lid", "tambero").ok);
  const r = L.tomarLaburo(G, "c@lid", "dj");
  assert.ok(r.ok && /hoy paga \d+ \(/.test(r.mensaje), "al agarrar un laburo dice cuánto paga hoy");
  assert.deepEqual([L.afiliadosPorOficio().tambero, L.afiliadosPorOficio().dj], [2, 1]);
  assert.match(L.textoLaburos(G, "a@lid"), /🌾 \*Campo\*: 🐄 Tambero 25 · /, ".laburos: una línea por rubro, con lo que paga hoy");
  assert.match(L.textoRubro(G, "a@lid", "campo"), /Tambero\* — 25\/día \(sueldo base, 2 personas\) · \.laburo tambero/, "y el rubro cuenta cada uno");
  assert.match(L.textoLaburos(G, "a@lid"), /todos los grupos del bot/);
  assert.match(L.textoLaburos(G, "a@lid"), /nunca te baja el sueldo/);
});

test("laburos: .cobrar paga el sueldo del oficio por el evento del día", () => {
  laburantes();
  // tambero is crowded, so it pays the base wage (25) times the event: 0.5 / 1 / 1.5 / 2
  const antes = F.getSaldoCoins(G, "a@lid");
  const r = L.cobrar(G, "a@lid");
  assert.ok(r.ok, r.error);
  const cobrado = Number(r.mensaje.match(/Cobraste \*(\d+) UruCoins\*/)[1]);
  assert.ok([13, 25, 38, 50].includes(cobrado), `cobró ${cobrado}`);
  assert.equal(F.getSaldoCoins(G, "a@lid") - antes, cobrado);
  assert.doesNotMatch(r.mensaje, /📉/, "ya no existe el castigo por oficio lleno");
  assert.match(L.cobrar(G, "a@lid").error, /Ya cobraste hoy/);
});

test("laburos: niveles por cobros, con bonus por nivel y aviso al subir", () => {
  laburantes();
  assert.deepEqual([2, 3, 4, 10].map(L.cobrosParaNivel), [3, 7, 12, 63]);
  assert.deepEqual([0, 2, 3, 6, 7, 62, 63, 500].map(L.nivelDe), [1, 1, 2, 2, 3, 9, 10, 10]);
  assert.ok(Math.abs(L.factorNivel(10) - 1.45) < 1e-9);
  assert.equal(L.textoNivel(0), "nivel 1; faltan 3 cobros para el nivel 2");
  assert.equal(L.textoNivel(7), "nivel 3 (+10 %); faltan 5 cobros para el nivel 4");
  assert.equal(L.textoNivel(11), "nivel 3 (+10 %); falta 1 cobro para el nivel 4");
  assert.equal(L.textoNivel(63), "nivel 10 (+45 %), el máximo");
  // "a@lid" is a tambero in G with 6 paydays (level 2):
  // they get paid with +5 % and this payday takes them to 7, level 3
  globalThis.db.prepare(`UPDATE laburos SET cobros = 6, ultimo_cobro = '' WHERE chat = ? AND usuario = ?`).run(G, "a@lid");
  assert.equal(L.etiquetaLaburo(G, "a@lid"), "🐄 Tambero nv.2");
  const r = L.cobrar(G, "a@lid");
  assert.ok(r.ok, r.error);
  const cobrado = Number(r.mensaje.match(/Cobraste \*(\d+) UruCoins\*/)[1]);
  assert.ok([13, 26, 39, 53].includes(cobrado), `cobró ${cobrado}`); // 25 × 1.05 × the event (0.5 / 1 / 1.5 / 2)
  assert.match(r.mensaje, /\(nivel 2, \+5 %\)\. Tenés/);
  assert.match(r.mensaje, /⬆️ Subiste a nivel 3 de tambero: \+10 % de sueldo de ahora en más\./);
  assert.equal(L.etiquetaLaburo(G, "a@lid"), "🐄 Tambero nv.3");
  assert.match(L.textoLaburos(G, "a@lid"), /Ahora sos tambero, nivel 3 \(\+10 %\); faltan 5 cobros para el nivel 4\. Cambiar cuesta 20 y hay 3 días de espera; lo que aprendiste en cada oficio queda guardado\./);
  assert.match(L.textoLaburos(G, "b@lid"), /cada nivel da \+5 % de sueldo, hasta el nivel 10/);
  // a trade never had starts at level 1, and the one left is kept
  globalThis.db.prepare(`UPDATE laburos SET desde = 0 WHERE chat = ? AND usuario = ?`).run(G, "a@lid");
  F.moverCoins(G, "a@lid", 100, "test_carga");
  assert.match(L.tomarLaburo(G, "a@lid", "dj").mensaje, /Pagaste 20 de trámites y arrancás de nivel 1\. Lo de tambero queda guardado \(nivel 3\), por si volvés\./);
  assert.equal(L.etiquetaLaburo(G, "a@lid"), "🎧 DJ");
});

test("laburos: cada oficio guarda su experiencia; volver es retomar el nivel, y renunciar no la pierde", () => {
  const C = "experiencia@g.us";
  const yo = "exp@lid";
  const aLaEspera = () => globalThis.db.prepare(`UPDATE laburos SET desde = 0 WHERE chat = ? AND usuario = ?`).run(C, yo);
  F.moverCoins(C, yo, 500, "test_carga");
  assert.ok(L.tomarLaburo(C, yo, "camionero").ok);
  globalThis.db.prepare(`UPDATE laburos SET cobros = ? WHERE chat = ? AND usuario = ?`).run(L.cobrosParaNivel(5), C, yo);
  aLaEspera();
  assert.ok(L.tomarLaburo(C, yo, "contador").ok);
  assert.equal(L.laburoDe(C, yo).cobros, 0, "el oficio nuevo arranca de cero");
  assert.equal(L.experienciaEn(C, yo, "camionero"), L.cobrosParaNivel(5), "y el de antes queda guardado");
  assert.deepEqual([L.nivelEn(C, yo, "camionero"), L.nivelEn(C, yo, "contador"), L.nivelEn(C, yo, "dj")], [5, 1, 1]);
  globalThis.db.prepare(`UPDATE laburos SET cobros = ? WHERE chat = ? AND usuario = ?`).run(L.cobrosParaNivel(2), C, yo);
  assert.deepEqual(L.experienciasDe(C, yo).map((x) => [x.oficio, x.nivel, x.actual]), [["contador", 2, true], ["camionero", 5, false]]);
  assert.match(L.textoLaburos(C, yo), /🎒 Tenés guardado: camionero nv\.5\. Si volvés a alguno, retomás de ahí\./);
  assert.match(L.textoRubro(C, yo, "ruta"), /\.laburo camionero · vos: nv\.5\n/);
  assert.match(L.textoRubro(C, yo, "oficina"), /\.laburo contador · el tuyo: nv\.2\n/);

  // Back to the old one: its level, and the other one kept.
  aLaEspera();
  assert.match(L.tomarLaburo(C, yo, "camionero").mensaje, /Pagaste 20 de trámites y retomás donde lo dejaste: nivel 5\. Lo de contador queda guardado \(nivel 2\), por si volvés\./);
  assert.equal(L.etiquetaLaburo(C, yo), "🚛 Camionero nv.5");
  assert.equal(L.experienciaEn(C, yo, "contador"), L.cobrosParaNivel(2));

  // Quitting keeps it too; the next one is the one they had.
  assert.match(L.renunciar(C, yo).mensaje, /Lo que aprendiste queda: si volvés, retomás de nivel 5\./);
  assert.equal(L.experienciaEn(C, yo, "camionero"), L.cobrosParaNivel(5));
  aLaEspera();
  assert.match(L.tomarLaburo(C, yo, "camionero").mensaje, /retomás donde lo dejaste: nivel 5/);

  // pasarAOficio, as a hire does: desde stays (null), and a first one with no row is created.
  const desde = globalThis.db.prepare(`SELECT desde FROM laburos WHERE chat = ? AND usuario = ?`).get(C, yo).desde;
  const r = L.pasarAOficio(C, yo, "gerente", { desde: null });
  assert.deepEqual([r.antes.oficio, r.antes.cobros, r.cobros], ["camionero", L.cobrosParaNivel(5), 0]);
  assert.equal(globalThis.db.prepare(`SELECT desde FROM laburos WHERE chat = ? AND usuario = ?`).get(C, yo).desde, desde, "contratar no es agarrar un oficio a mano");
  assert.equal(L.pasarAOficio(C, "nuevo@lid", "rrpp", { desde: null }).antes, null);
  assert.equal(L.laburoDe(C, "nuevo@lid").laburo, "rrpp");
});

test("laburos: los oficios nuevos existen y se pueden nombrar de varias formas", () => {
  assert.equal(Object.keys(L.OFICIOS).length, 25);
  for (const clave of ["mecanico", "mozo", "feriante", "taxista", "enfermero", "maestra", "futbolista", "naranjita", "streamer", "panadero"]) {
    assert.ok(L.OFICIOS[clave], `falta el oficio ${clave}`);
    assert.equal(L.OFICIOS[clave].eventos.length, 3, `${clave} tiene que tener sus tres eventos`);
  }
  assert.equal(L.buscarOficio("Cuidacoches"), "naranjita");
  assert.equal(L.buscarOficio("trapito"), "naranjita");
  assert.equal(L.buscarOficio("enfermera"), "enfermero");
  assert.equal(L.buscarOficio("Mecánico"), "mecanico");
  assert.equal(L.buscarOficio("uber"), "taxista");
  assert.equal(L.buscarOficio("banana"), null);
  // The posts of the companies are trades too, by any of their names.
  assert.deepEqual(["Contadora", "Despachante de aduana", "aduana", "veterinaria", "Quesera", "seguridad", "RRPP", "gerenta", "Peona de estancia", "Maestro"].map(L.buscarOficio), ["contador", "despachante", "despachante", "veterinario", "quesero", "patovica", "rrpp", "gerente", "peon", "maestra"]);
});

test("laburos: cada oficio en un rubro, con oficios afines que existen; .laburos los muestra de a rubro", () => {
  for (const [clave, o] of Object.entries(L.OFICIOS)) {
    assert.ok(L.RUBROS[o.rubro], `${clave}: rubro ${o.rubro}`);
    assert.ok(o.afines.length >= 2 && o.afines.every((k) => L.OFICIOS[k] && k !== clave), `${clave}: afines`);
    assert.equal(o.eventos.length, 3, `${clave}: sus tres eventos`);
    assert.deepEqual(o.eventos.map(([m]) => m), [0.5, 1.5, 2], clave);
  }
  for (const r of Object.keys(L.RUBROS)) assert.ok(L.oficiosDelRubro(r).length >= 3, `${r}: con oficios`);
  assert.deepEqual(["campo", "Noche", "noche y pantalla", "vocación", "transporte", "banana", ""].map(L.buscarRubro), ["campo", "noche", "noche", "vocacion", "ruta", null, null]);
  const lista = L.textoLaburos(G, "nadie@lid");
  assert.equal(lista.split("\n").filter((l) => /^\S+ \*[^*]+\*: /.test(l)).length, Object.keys(L.RUBROS).length, "una línea por rubro");
  for (const o of Object.values(L.OFICIOS)) assert.ok(lista.includes(`${o.emoji} ${o.nombre} `), o.nombre);
  assert.match(lista, /\.laburos <rubro> cuenta los de un rubro: campo, ruta, barrio, noche, oficina, vocacion\./);
  const campo = L.textoRubro(G, "nadie@lid", "campo", (k) => (k === "tambero" ? { nombre: "Tambo" } : null));
  assert.match(campo, /^🌾 \*CAMPO\*\n\n🐄 \*Tambero\* — \d+\/día/);
  assert.match(campo, /🏭 A nivel 10 funda: tambo\./);
  assert.match(campo, /🧀 \*Quesero\* — /);
  assert.doesNotMatch(campo, /Camionero/, "solo los del rubro");
  assert.match(campo, /_Los demás rubros: \.laburos ruta · /);
});

test("laburos: renunciar y agarrar otro no deja cobrar dos veces el mismo día", () => {
  // Quitting used to delete the row, and the last payday with it: collect, quit, take another job (free, as a first
  // one) and collect again, as many times as anyone liked.
  const C = "renuncia@g.us";
  L.tomarLaburo(C, "r@lid", "tambero");
  assert.ok(L.cobrar(C, "r@lid").ok);

  assert.ok(L.renunciar(C, "r@lid").ok);
  assert.equal(L.laburoDe(C, "r@lid"), null, "quedó sin laburo");
  assert.deepEqual(L.topLaburantes(C), [], "y no aparece entre los laburantes");
  globalThis.db.prepare(`UPDATE laburos SET desde = 0 WHERE chat = ? AND usuario = ?`).run(C, "r@lid"); // the wait went by
  F.moverCoins(C, "r@lid", 100, "test_carga");
  const saldo = F.getSaldoCoins(C, "r@lid");
  assert.ok(L.tomarLaburo(C, "r@lid", "dj").ok, "puede agarrar otro");
  assert.match(L.cobrar(C, "r@lid").error, /Ya cobraste hoy/, "pero el sueldo de hoy ya lo cobró");
  assert.equal(F.getSaldoCoins(C, "r@lid"), saldo - L.LABURO.CAMBIO_COSTO, "solo pagó el cambio");
  assert.equal(L.laburoDe(C, "r@lid").cobros, 0, "y el oficio nuevo arranca de cero, como siempre");
});

test("laburos: renunciar no saltea la espera ni el costo del cambio", () => {
  // After .renunciar the next job counted as a first one: free and with no wait, so anyone could move every day to
  // the trade paying the most.
  const C = "saltos@g.us";
  const { CAMBIO_COSTO, CAMBIO_ESPERA_DIAS } = L.LABURO;
  assert.doesNotMatch(L.tomarLaburo(C, "s@lid", "tambero").mensaje, /Pagaste/, "el primero es gratis");
  assert.match(L.textoLaburos(C, "t@lid"), /Elegí uno con \.laburo <nombre>\. El primero es gratis\./);

  assert.match(L.renunciar(C, "s@lid").mensaje, new RegExp(`El próximo cuesta ${CAMBIO_COSTO} de trámites y lo podés agarrar en ${CAMBIO_ESPERA_DIAS} días\\.`));
  assert.equal(L.tomarLaburo(C, "s@lid", "dj").error, `Hace nada que agarraste tu último laburo. Podés agarrar otro en ${CAMBIO_ESPERA_DIAS} días.`);
  assert.match(L.textoLaburos(C, "s@lid"), new RegExp(`Como ya tuviste uno, cuesta ${CAMBIO_COSTO} de trámites y lo podés agarrar en ${CAMBIO_ESPERA_DIAS} días\\.`));

  globalThis.db.prepare(`UPDATE laburos SET desde = ? WHERE chat = ? AND usuario = ?`).run(Date.now() - (CAMBIO_ESPERA_DIAS + 1) * 24 * 3600e3, C, "s@lid");
  assert.equal(L.tomarLaburo(C, "s@lid", "dj").error, `Cambiar de laburo cuesta ${CAMBIO_COSTO} UruCoins (trámites, vio) y tenés 0.`);
  F.moverCoins(C, "s@lid", CAMBIO_COSTO + 10, "test_carga");
  assert.match(L.tomarLaburo(C, "s@lid", "dj").mensaje, new RegExp(`Pagaste ${CAMBIO_COSTO} de trámites y arrancás de nivel 1\\.`));
  assert.equal(F.getSaldoCoins(C, "s@lid"), 10);
});

// Claudia is told someone's job only when what's said to her is about work or money (plugins/_auto-ia.js): told with
// every message, she dragged it in where it had nothing to do.
test("laburos: qué habla de laburo o de plata, para que Claudia nombre el oficio", () => {
  const si = ["claudia, ¿cuánto cobrás vos?", "ya cobré", "mañana laburo temprano", "estoy re fundida, no tengo un mango", "¿me prestás plata?", "¿cuántas UruCoins tengo?", "mi jefe me tiene podrido", "¿a cuánto está el dólar?", "renuncié al trabajo", "¿quién paga el asado?", "está muy caro"];
  for (const t of si) assert.equal(L.hablaDeLaburoOPlata(t), true, t);
  const no = ["claudia, ¿qué hora es?", "¿quién ganó ayer?", "dale, es tu turno", "gané la trivia", "Lucas, ¿venís?", "yo te banco", "me cuesta creerlo", "la página no carga", "¿cuánto pesás?", "compré facturas"];
  for (const t of no) assert.equal(L.hablaDeLaburoOPlata(t), false, t);
  assert.equal(L.hablaDeLaburoOPlata("claudia, ¿y vos?", "Te quedan 20 UruCoins"), true, "cualquiera de los textos");
  assert.equal(L.hablaDeLaburoOPlata(undefined, "", null, "hola"), false);
});

test(".laburos <rubro> muestra el rubro; .laburo con una palabra que también es rubro agarra el oficio", async () => {
  const C = "rubros@g.us";
  const client = clienteFalso();
  const plugin = (await import("../plugins/coins-laburos.js")).default;
  const correr = async (texto, sender = "ru@lid") => {
    const [command, ...args] = texto.slice(1).split(/\s+/);
    await plugin.run({ chat: C, sender, isGroup: true, text: texto }, { client, command, args, text: args.join(" ") });
    return ultimoEnviado().msg.text;
  };
  assert.match(await correr(".laburos"), /^💼 \*LABUROS\* — 25 oficios/);
  assert.match(await correr(".laburos campo"), /^🌾 \*CAMPO\*[^]*🏭 A nivel 10 funda: tambo\./, "con la empresa que funda cada uno");
  assert.match(await correr(".laburos oficina"), /^🏢 \*OFICINA\*/, "con .laburos, oficina es el rubro");
  assert.match(await correr(".laburo oficina"), /de ahora en más sos \*oficinista\*/, "con .laburo, el oficio de siempre");
  assert.match(await correr(".laburos contador", "rv@lid"), /de ahora en más sos \*contador\*/, "un oficio por su nombre se agarra con cualquiera de los dos");
  assert.match(await correr(".laburo banana", "rw@lid"), /Ese laburo no existe/);
});
