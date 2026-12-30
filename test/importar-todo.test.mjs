import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { prepararBase, clienteFalso } from "./helpers.mjs";

// The groups: the one everything comes from, the one it goes to, and one more that nothing touches.
const VIEJO = "120363000000000001@g.us";
const NUEVO = "120363000000000002@g.us";
const OTRO = "120363000000000003@g.us";
const CUARTO = "120363000000000004@g.us";
const ANA = "ana@lid";
const BETO = "beto@lid";
const CARO = "caro@lid";
const DANI = "dani@lid";
const OWNER = { sender: "owner@lid", senderJid: "59899111222@s.whatsapp.net" };
const DIA = 86400e3;
// The tables these tests write in, or the imports do from what they write.
const TABLAS = ["users", "chats", "urucoins", "urucoins_log", "actividad_diaria", "pueblos", "elecciones", "elecciones_candidatos", "elecciones_promesas", "mercados", "apuestas_mercado", "pueblo_eventos", "pendientes", "novedades_vistas", "antecedentes", "lista_negra", "roles_grupo", "chat_blacklist", "colmena_apps_grupos", "memoria_grupo", "diario_grupo", "iniciativa_estado", "cierres_grupo", "alertas_compraventa", "espias_agentes"];

let F, LT, P, plugin;

before(async () => {
  ({ F } = await prepararBase("importar-todo"));
  LT = await import("../lib/importar-todo.js");
  P = await import("../plugins/owner-importstats.js");
  plugin = P.default;
});

beforeEach(() => {
  for (const tabla of TABLAS) F.db.prepare(`DELETE FROM ${tabla}`).run();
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
const uno = (sql, ...args) => F.db.prepare(sql).get(...args);
const filas = (sql, ...args) => F.db.prepare(sql).all(...args);
// Someone's data in each group (users.inGroup), as it's stored.
function persona(lid, inGroup) {
  F.db.prepare(`INSERT INTO users (lid, jid, pushName, inGroup) VALUES (?, '', ?, ?) ON CONFLICT(lid) DO UPDATE SET inGroup = excluded.inGroup`).run(lid, lid.split("@")[0], JSON.stringify(inGroup));
}
const enGrupo = (lid, chat) => F.getUser(lid).inGroup[chat];
const grupo = (...chats) => {
  for (const chat of chats) F.db.prepare(`INSERT OR IGNORE INTO chats (remoteJid) VALUES (?)`).run(chat);
};
const config = (chat) => F.getChat(chat);
const coins = (chat, usuario, saldo) => ins("urucoins", { chat, usuario, saldo });
const saldo = (chat, usuario) => uno(`SELECT saldo FROM urucoins WHERE chat = ? AND usuario = ?`, chat, usuario)?.saldo ?? 0;
const advertencia = (chat, usuario, motivo, fecha) => ins("antecedentes", { chat, usuario, tipo: "advertencia", motivo, dadoPor: "mod@lid", fecha });
const nota = (chat, texto, autor, fecha) => ins("memoria_grupo", { chat, texto, autor, fecha });
const alerta = (chat, usuario, palabra, creada) => ins("alertas_compraventa", { chat, usuario, palabra, creada });
const espia = (chat, usuario, emoji, desde) => ins("espias_agentes", { chat, usuario, jid: "", emoji, desde });
const fallaAlInsertar = (tabla) => F.db.exec(`CREATE TEMP TRIGGER falla_${tabla} BEFORE INSERT ON ${tabla} BEGIN SELECT RAISE(ABORT, 'falla de prueba'); END`);
const sinFalla = (tabla) => F.db.exec(`DROP TRIGGER falla_${tabla}`);
// A client that names the two groups and keeps what's asked of their settings (open, closed).
function cliente() {
  const client = clienteFalso();
  client.groupFetchAllParticipating = async () => ({ [VIEJO]: { id: VIEJO, subject: "Los de siempre" }, [NUEVO]: { id: NUEVO, subject: "Los de siempre 2" } });
  client.ajustes = [];
  client.groupSettingUpdate = async (chat, ajuste) => client.ajustes.push([chat, ajuste]);
  return client;
}

// A town of this group's, Villa Nueva, with an election running with Beto's bribe to Caro and a championship with
// Ana's bet. Returns the championship's market.
function puebloAca(ahora = Date.now()) {
  ins("pueblos", { chat: NUEVO, nombre: "Villa Nueva", anio: 1950, fundado: 1 });
  const eleccion = ins("elecciones", { chat: NUEVO, mes: "2026-12", anuncio: 1, cierra_inscripcion: ahora + DIA, cierra_votacion: ahora + 2 * DIA, estado: "campana" });
  ins("elecciones_candidatos", { eleccion, usuario: BETO, numero: 1, desde: 1 });
  ins("elecciones_promesas", { eleccion, chat: NUEVO, candidato: BETO, votante: CARO, monto: 20, fecha: 1, estado: "pendiente" });
  const mercado = ins("mercados", { chat: NUEVO, titulo: "¿Villa Nueva sale campeón?", opciones: JSON.stringify(["Sí", "No"]), cierra_en: ahora + DIA, creado_por: "bot", creado: 1, estado: "abierto", tipo: "pueblo" });
  ins("apuestas_mercado", { mercado_id: mercado, usuario: ANA, opcion: 0, cantidad: 15, fecha: 1 });
  ins("pueblo_eventos", { chat: NUEVO, clave: "campeonato", desde: 1, hasta: ahora + DIA, mercado, estado: "activo" });
  return mercado;
}

// There, some of each: Ana's and Beto's stats, a town, Ana's warning, other settings with the town on, what Claudia
// knows of Ana and a note, Ana's spy, and what Beto chose, his spy's disguise being Dani's here. Here: Caro's stats, her warning
// and what Claudia knows of her, Beto's stats, the town of puebloAca, and hours that had closed the group. In the other
// group, Caro's messages. Returns the championship's market here.
function sembrarTodo(ahora = Date.now()) {
  grupo(VIEJO, NUEVO);
  const MEMORIA_ANA = [{ dato: "toma mate amargo", fecha: 100 }];
  persona(ANA, { [VIEJO]: { messageCount: 50, desde: 1000, warn: 1, memoria: MEMORIA_ANA, ultimaCharla: 300 } });
  persona(BETO, { [VIEJO]: { messageCount: 20, desde: 2000, sinTagall: true }, [NUEVO]: { messageCount: 3, desde: 3000 } });
  persona(CARO, { [NUEVO]: { messageCount: 7, desde: 4000, warn: 1, memoria: [{ dato: "tiene un perro", fecha: 70 }], ultimaCharla: 80 }, [OTRO]: { messageCount: 1 } });
  persona(DANI, {});
  coins(VIEJO, ANA, 500);
  coins(VIEJO, BETO, 200);
  coins(NUEVO, CARO, 90);
  coins(NUEVO, BETO, 40);
  ins("pueblos", { chat: VIEJO, nombre: "Villa Vieja", anio: 1900, fundado: 1 });
  const mercado = puebloAca(ahora);
  advertencia(VIEJO, ANA, "spam", 1000);
  advertencia(NUEVO, CARO, "flood", 2000);
  F.updateChat(VIEJO, { casino: 0, antiFlood: 1, reglas: "Nada de spam", pueblo: 1 });
  F.updateChat(NUEVO, { horarioGrupo: "08:00-23:00", grupoCerradoPorHorario: 1 });
  nota(VIEJO, "El asado es los sábados", ANA, 10);
  alerta(VIEJO, BETO, "bici", 10);
  espia(VIEJO, ANA, "🐊", 50);
  espia(VIEJO, BETO, "🦊", 100);
  espia(NUEVO, DANI, "🦊", 400);
  return mercado;
}

// What this group has, all of it that an import could change.
const fotoDe = (chat) => ({
  personas: filas(`SELECT lid, inGroup FROM users ORDER BY lid`),
  coins: filas(`SELECT usuario, saldo FROM urucoins WHERE chat = ? ORDER BY usuario`, chat),
  log: filas(`SELECT usuario, cantidad, motivo FROM urucoins_log WHERE chat = ? ORDER BY id`, chat),
  pueblo: filas(`SELECT * FROM pueblos WHERE chat = ?`, chat),
  elecciones: filas(`SELECT id, estado FROM elecciones WHERE chat = ? ORDER BY id`, chat),
  promesas: filas(`SELECT candidato, votante, monto, estado FROM elecciones_promesas WHERE chat = ? ORDER BY id`, chat),
  mercados: filas(`SELECT id, estado FROM mercados WHERE chat = ? ORDER BY id`, chat),
  eventos: filas(`SELECT clave, estado FROM pueblo_eventos WHERE chat = ? ORDER BY id`, chat),
  antecedentes: filas(`SELECT usuario, motivo FROM antecedentes WHERE chat = ? ORDER BY id`, chat),
  config: config(chat),
  roles: filas(`SELECT usuario, rol FROM roles_grupo WHERE chat = ? ORDER BY usuario`, chat),
  notas: filas(`SELECT texto, autor, fecha FROM memoria_grupo WHERE chat = ? ORDER BY id`, chat),
  alertas: filas(`SELECT usuario, palabra FROM alertas_compraventa WHERE chat = ? ORDER BY rowid`, chat),
  espias: filas(`SELECT usuario, emoji FROM espias_agentes WHERE chat = ? ORDER BY usuario`, chat),
  iniciativa: filas(`SELECT * FROM iniciativa_estado WHERE chat = ?`, chat),
});

// ---------- the library ----------

test("importarTodo: trae las seis partes como sus comandos, las stats antes que el pueblo para que lo que este devuelve quede; después saca el horario de acá; el grupo de allá y el otro quedan como estaban", async () => {
  sembrarTodo();
  const alla = fotoDe(VIEJO);
  const otro = enGrupo(CARO, OTRO);
  const client = cliente();

  const r = await LT.importarTodo(VIEJO, NUEVO, { client });

  assert.deepEqual(r.stats, { personas: 2 });
  assert.equal(r.pueblo.pueblo, "Villa Vieja");
  assert.equal(r.pueblo.anulada, true);
  assert.deepEqual(
    r.pueblo.avisos.map((a) => a.mentions),
    [[ANA]],
    "la apuesta del campeonato de acá, para avisarle a quien la hizo",
  );
  assert.deepEqual(r.antecedentes, { anotadas: 1, vigentes: 1, silenciados: 0, listaNegra: 0 });
  assert.deepEqual(r.config, { quitarHorario: true, pueblo: true });
  assert.deepEqual(r.memoria, { personas: 1, notas: 1 });
  assert.deepEqual(r.preferencias, { sinTagall: 1, sinAura: 0, redes: 0, alertas: 1, conAlertas: 1, espias: 1, sinDisfraz: 1 });
  assert.equal(r.puebloPrendido, true);
  assert.equal(r.sinDisfraz, 1);
  assert.deepEqual(r.horario, { ok: true, mensaje: "🌙 Listo, saqué el horario del grupo: queda abierto hasta que un admin lo cierre a mano." });
  assert.deepEqual(client.ajustes, [[NUEVO, "not_announcement"]]);

  // Each one's data here: what came, in place of what was here; Caro, with nothing there, is left with nothing.
  assert.deepEqual(enGrupo(ANA, NUEVO), { messageCount: 50, desde: 1000, warn: 1, memoria: [{ dato: "toma mate amargo", fecha: 100 }], ultimaCharla: 300 });
  assert.deepEqual(enGrupo(BETO, NUEVO), { messageCount: 20, desde: 2000, sinTagall: true });
  assert.deepEqual(enGrupo(CARO, NUEVO), {});
  // The balances that came, with what the town that was here gave back: Beto's bribe and Ana's bet.
  assert.equal(saldo(NUEVO, ANA), 515);
  assert.equal(saldo(NUEVO, BETO), 220);
  assert.equal(saldo(NUEVO, CARO), 0);
  assert.equal(uno(`SELECT nombre FROM pueblos WHERE chat = ?`, NUEVO).nombre, "Villa Vieja");
  assert.deepEqual(
    filas(`SELECT usuario, motivo FROM antecedentes WHERE chat = ?`, NUEVO),
    [{ usuario: ANA, motivo: "spam" }],
  );
  const aca = config(NUEVO);
  assert.equal(aca.casino, 0);
  assert.equal(aca.antiFlood, 1);
  assert.equal(aca.reglas, "Nada de spam");
  assert.equal(aca.horarioGrupo, "");
  assert.equal(aca.grupoCerradoPorHorario, 0);
  assert.equal(aca.pueblo, 0, "si el pueblo anda acá no se toca");
  assert.deepEqual(fotoDe(NUEVO).notas, [{ texto: "El asado es los sábados", autor: ANA, fecha: 10 }]);
  assert.deepEqual(fotoDe(NUEVO).alertas, [{ usuario: BETO, palabra: "bici" }]);
  assert.deepEqual(fotoDe(NUEVO).espias, [
    { usuario: ANA, emoji: "🐊" },
    { usuario: DANI, emoji: "🦊" },
  ]);
  // There and in the other group, as it was.
  assert.deepEqual(fotoDe(VIEJO), { ...alla, personas: fotoDe(VIEJO).personas });
  for (const quien of [ANA, BETO]) assert.deepEqual(enGrupo(quien, VIEJO), JSON.parse(alla.personas.find((p) => p.lid === quien).inGroup)[VIEJO]);
  assert.deepEqual(enGrupo(CARO, OTRO), otro);
});

test("importarTodo: lo que allá no hay no viene, y lo de acá queda como estaba", async () => {
  // There, only what Beto chose: no stats, no town, no record, no memory, and no settings either.
  persona(BETO, { [VIEJO]: { sinTagall: true }, [NUEVO]: { messageCount: 3 } });
  persona(CARO, { [NUEVO]: { messageCount: 7, warn: 1, memoria: [{ dato: "tiene un perro", fecha: 70 }] } });
  grupo(NUEVO);
  F.updateChat(NUEVO, { casino: 0, horarioGrupo: "08:00-23:00" });
  coins(NUEVO, CARO, 90);
  puebloAca();
  advertencia(NUEVO, CARO, "flood", 2000);
  nota(NUEVO, "Nota de acá", CARO, 15);
  const aca = fotoDe(NUEVO);
  const client = cliente();

  const r = await LT.importarTodo(VIEJO, NUEVO, { client });

  assert.deepEqual(r, {
    stats: null,
    pueblo: null,
    antecedentes: null,
    config: null,
    memoria: null,
    preferencias: { sinTagall: 1, sinAura: 0, redes: 0, alertas: 0, conAlertas: 0, espias: 0, sinDisfraz: 0 },
    puebloPrendido: null,
    sinDisfraz: 0,
    horario: null,
  });
  assert.deepEqual(client.ajustes, []);
  const personas = aca.personas.map((p) => (p.lid === BETO ? { ...p, inGroup: JSON.stringify({ [VIEJO]: { sinTagall: true }, [NUEVO]: { messageCount: 3, sinTagall: true } }) } : p));
  assert.deepEqual(fotoDe(NUEVO), { ...aca, personas });
});

test("importarTodo: todo o nada, si la última parte falla no cambia nada, ni saca el horario", async () => {
  sembrarTodo();
  F.updateChat(VIEJO, { iniciativa: 1, diarioDesde: 5 });
  const antes = { aca: fotoDe(NUEVO), alla: fotoDe(VIEJO) };
  const client = cliente();
  fallaAlInsertar("alertas_compraventa");
  try {
    await assert.rejects(LT.importarTodo(VIEJO, NUEVO, { client }), /falla de prueba/);
  } finally {
    sinFalla("alertas_compraventa");
  }
  assert.deepEqual({ aca: fotoDe(NUEVO), alla: fotoDe(VIEJO) }, antes);
  assert.deepEqual(client.ajustes, []);
});

test("importarTodo: sin nada que traer falla sin cambiar nada, y solo entre dos grupos distintos", async () => {
  grupo(VIEJO, NUEVO);
  persona(BETO, { [VIEJO]: { sinTagall: true }, [NUEVO]: { sinTagall: false } });
  const aca = fotoDe(NUEVO);
  // The same settings, and what Beto chose here wins.
  assert.deepEqual(LT.queTraeriaTodo(VIEJO, NUEVO), { stats: null, pueblo: null, antecedentes: null, config: null, memoria: null, preferencias: null, puebloPrendido: null, sinDisfraz: 0 });
  assert.equal(LT.hayAlgo(LT.queTraeriaTodo(VIEJO, NUEVO)), false);
  await assert.rejects(LT.importarTodo(VIEJO, NUEVO, { client: cliente() }), /^Error: no hay nada que traer de allá$/);
  assert.deepEqual(fotoDe(NUEVO), aca);
  // A note of the group's is enough for Claudia's memory to come.
  nota(VIEJO, "El asado es los sábados", BETO, 10);
  assert.deepEqual(LT.queTraeriaTodo(VIEJO, NUEVO).memoria, { personas: 0, notas: 1, diario: 0, personasAca: 0, pierden: 0, notasAca: 0 });
  await assert.rejects(LT.importarTodo(VIEJO, VIEJO), /dos grupos distintos/);
  await assert.rejects(LT.importarTodo("59899000001@s.whatsapp.net", NUEVO), /dos grupos distintos/);
  await assert.rejects(LT.importarTodo(VIEJO, "59899000001@s.whatsapp.net"), /dos grupos distintos/);
});

test("queTraeriaTodo y gruposConAlgo: qué traería cada parte, y los grupos con algo, cada uno una vez con lo que tiene, sin cambiar nada", () => {
  sembrarTodo();
  ins("actividad_diaria", { chat: VIEJO, usuario: ANA, fecha: "2026-12-10", mensajes: 1 });
  // A group with nothing but its settings, the latest talked in: first, though it comes last of all the lists.
  grupo(CUARTO);
  ins("actividad_diaria", { chat: CUARTO, usuario: DANI, fecha: "2026-12-11", mensajes: 1 });
  const aca = fotoDe(NUEVO);

  const q = LT.queTraeriaTodo(VIEJO, NUEVO);
  assert.deepEqual(q.stats, { traidas: 2, pierden: 1 });
  assert.equal(q.pueblo.alla.pueblo.nombre, "Villa Vieja");
  assert.equal(q.pueblo.aca.pueblo.nombre, "Villa Nueva");
  assert.deepEqual(q.antecedentes.alla, { anotadas: 1, vigentes: 1, silenciados: 0, listaNegra: 0 });
  assert.deepEqual(q.antecedentes.aca, { anotadas: 1, vigentes: 1, silenciados: 0, listaNegra: 0 });
  assert.equal(q.config.pueblo, true);
  assert.deepEqual(q.memoria, { personas: 1, notas: 1, diario: 0, personasAca: 1, pierden: 1, notasAca: 0 });
  assert.deepEqual(q.preferencias, { sinTagall: 1, sinAura: 0, redes: 0, alertas: 1, conAlertas: 1, espias: 1, sinDisfraz: 1 });
  assert.equal(q.puebloPrendido, true);
  assert.equal(q.sinDisfraz, 1);
  assert.equal(LT.hayAlgo(q), true);
  assert.deepEqual(fotoDe(NUEVO), aca, "decirlo no cambia nada");

  assert.deepEqual(LT.gruposConAlgo(NUEVO), [
    { chat: CUARTO, stats: 0, pueblo: null, antecedentes: false, modo: "amigos", memoria: false, preferencias: 0, ultimo: "2026-12-11" },
    { chat: VIEJO, stats: 2, pueblo: "Villa Vieja", antecedentes: true, modo: "amigos", memoria: true, preferencias: 2, ultimo: "2026-12-10" },
    { chat: OTRO, stats: 1, pueblo: null, antecedentes: false, modo: null, memoria: false, preferencias: 0, ultimo: null },
  ]);
  assert.deepEqual(
    LT.gruposConAlgo(VIEJO).map((g) => g.chat),
    [CUARTO, NUEVO, OTRO],
  );
});

// ---------- the command ----------

const enElGrupo = (extra = {}) => ({ chat: NUEVO, isGroup: true, ...OWNER, ...extra });
// What the bot answers to a command: [{ chat, text, mentions }].
async function pedir(command, args, { client = cliente(), m = enElGrupo() } = {}) {
  globalThis.enviados = [];
  await plugin.run(m, { client, args, command });
  return globalThis.enviados.map((e) => ({ chat: e.chat, text: e.msg.text, mentions: e.msg.mentions }));
}
const copiaDe = (texto) => /quedó en (database\/backups\/antes-de-importartodo-\d{4}-\d{2}-\d{2}-\d{6}\.db)\./.exec(texto)?.[1];

test(".importartodo: la lista va por privado, el número muestra todo lo que traería, y confirmar lo hace con una copia de la base antes, saca el horario y avisa lo que terminó acá", async () => {
  const mercado = sembrarTodo();
  // Caro, only here: the other group isn't offered.
  persona(CARO, { [NUEVO]: { messageCount: 7, desde: 4000, warn: 1, memoria: [{ dato: "tiene un perro", fecha: 70 }], ultimaCharla: 80 } });

  const [privado, aviso] = await pedir("importartodo", []);
  assert.equal(privado.chat, OWNER.senderJid);
  assert.equal(
    privado.text,
    "📦 *Grupos con datos*, para traer a *Los de siempre 2*:\n\n1. *Los de siempre* · stats de 2 personas, pueblo *Villa Vieja*, antecedentes, modo amigos, memoria de Claudia y preferencias de 2 personas\n\nEn el grupo, elegí uno con *.importartodo <número>*: antes de traer nada te digo qué cambiaría.",
  );
  assert.deepEqual(aviso, { chat: NUEVO, text: "📦 Te mandé por privado el grupo que tiene datos. Elegí uno con *.importartodo <número>*.", mentions: undefined });

  const [muestra] = await pedir("importartodo", ["1"]);
  assert.equal(
    muestra.text,
    [
      "📦 Traería acá todo lo de *Los de siempre*:",
      "📊 Las stats de 2 personas (mensajes, rango, UruCoins, aura, ranking del mes, rachas, trivia, laburos, inventario y cumpleaños), en lugar de las de acá: 1 persona que tiene stats acá y no allá queda en cero.",
      "🏘️ El pueblo *Villa Vieja* (fundado en 1900), con su banco y sus elecciones. Reemplaza al pueblo de este grupo, *Villa Nueva*, con su banco y sus elecciones.",
      "📋 Los antecedentes: 1 advertencia anotada y 1 persona con advertencias vigentes. Reemplazan a los de este grupo: 1 advertencia anotada y 1 persona con advertencias vigentes.",
      "⚙️ La configuración (modo *amigos*). Cambiaría:\n• Prende .antiflood\n• Apaga .casino\n• Trae como están allá las reglas (.reglas) y el horario del grupo (.horariogrupo)",
      "🧠 Lo que Claudia sabe: lo que aprendió de 1 persona y la nota del grupo (.notas). Reemplaza a lo de este grupo: lo que sabe de 1 persona. De 1 persona que conoce acá y no allá se olvida.",
      "🙋 Lo que cada uno eligió, sumado sin tocar lo que eligió acá:\n• 1 persona fuera de los llamados a todos (.notagall)\n• 1 alerta de compraventa, de 1 persona (.avisame)\n• 1 espía, con el mismo disfraz que allá (.espia)",
      "⚠️ No toco si el bot anda acá (.claudia, .bc) ni si el pueblo está prendido (.pueblo): allá está prendido y acá no (lo prende *.pueblo on*). 1 espía de allá no viene, porque acá otro tiene su disfraz: con *.espia* por privado, cada uno ve dónde quedó anotado. Lo que está en juego allá (apuestas, lotería, changas, encargos y sobres de espías) termina allá, y *Los de siempre* conserva todo lo suyo.",
      "Antes hago una copia de la base. Para hacerlo, confirmá en los próximos 5 minutos: *.importartodo confirmar*",
    ].join("\n\n"),
  );
  assert.equal(uno(`SELECT nombre FROM pueblos WHERE chat = ?`, NUEVO).nombre, "Villa Nueva", "mostrarlo no cambia nada");
  // Each import has a confirmar of its own: none takes this one's.
  assert.match((await pedir("importstats", ["confirmar"]))[0].text, /^📊 No hay nada para confirmar/);

  const client = cliente();
  const [hecho, apuestas, ...mas] = await pedir("importartodo", ["confirmar"], { client });
  const copia = copiaDe(hecho.text);
  assert.equal(
    hecho.text,
    `✅ Listo: traje de *Los de siempre* las stats de 2 personas, el pueblo *Villa Vieja*, los antecedentes, la configuración y lo que Claudia sabe, y sumé lo que cada uno eligió allá (1 persona fuera de los llamados a todos, 1 alerta de compraventa y 1 espía). La copia de la base de antes quedó en ${copia}.\n\n🌙 Listo, saqué el horario del grupo: queda abierto hasta que un admin lo cierre a mano.\n\nLa elección que corría acá quedó anulada, y cada coima volvió a quien la prometió.\n\nAcá el pueblo sigue apagado (allá está prendido): un admin lo prende con *.pueblo on*.\n\n1 espía de allá no vino, porque acá otro tiene su disfraz: con *.espia* por privado, cada uno ve dónde quedó anotado.\n\nEl juego de espías está apagado acá: un admin lo prende con *.espias on*.`,
  );
  assert.deepEqual(apuestas, {
    chat: NUEVO,
    text: `📊 *Mercado #${mercado} anulado: ¿Villa Nueva sale campeón?*\nLlegó el pueblo de otro grupo, y el campeonato de acá quedó sin resultado. Se devolvieron 15 UruCoins a 1 persona.`,
    mentions: [ANA],
  });
  assert.deepEqual(mas, []);
  assert.deepEqual(client.ajustes, [[NUEVO, "not_announcement"]]);
  assert.equal(uno(`SELECT nombre FROM pueblos WHERE chat = ?`, NUEVO).nombre, "Villa Vieja");
  assert.equal(saldo(NUEVO, ANA), 515);
  // The copy is the database as it was before: this group's own town, and Caro's stats.
  const antes = new Database(copia, { readonly: true, fileMustExist: true });
  try {
    assert.equal(antes.prepare(`SELECT nombre FROM pueblos WHERE chat = ?`).get(NUEVO).nombre, "Villa Nueva");
    assert.equal(antes.prepare(`SELECT saldo FROM urucoins WHERE chat = ? AND usuario = ?`).get(NUEVO, CARO).saldo, 90);
  } finally {
    antes.close();
  }
  assert.match((await pedir("importartodo", ["confirmar"]))[0].text, /^📦 No hay nada para confirmar: elegí primero el grupo con \*\.importartodo <número>\*/);
});

test(".importartodo: si el pueblo anda acá no lo toca, y lo dice si allá no está igual o llega un pueblo apagado; con todo igual no hay nada que traer, y si entre la vista y confirmar ya no queda nada, lo dice sin cambiar nada", async () => {
  grupo(VIEJO, NUEVO);
  ins("pueblos", { chat: VIEJO, nombre: "Villa Vieja", anio: 1900, fundado: 1 });
  // [the switch there, here, what the preview's warning says of it, what «Listo» ends with]
  const casos = [
    [1, 0, ": allá está prendido y acá no (lo prende *.pueblo on*).", "\n\nAcá el pueblo sigue apagado (allá está prendido): un admin lo prende con *.pueblo on*."],
    [0, 0, ".", "\n\nAcá el pueblo sigue apagado: un admin lo prende con *.pueblo on*."],
    [0, 1, ": allá está apagado y acá no (lo apaga *.pueblo off*).", "\n\nAcá el pueblo sigue prendido (allá está apagado): un admin lo apaga con *.pueblo off*."],
    [1, 1, ".", ""],
  ];
  for (const [alla, aca, aviso, final] of casos) {
    F.updateChat(VIEJO, { pueblo: alla });
    F.updateChat(NUEVO, { pueblo: aca });
    await pedir("importartodo", []);
    const [muestra] = await pedir("importartodo", ["1"]);
    assert.ok(muestra.text.includes(`ni si el pueblo está prendido (.pueblo)${aviso} Lo que está en juego`), `allá ${alla}, acá ${aca}: ${muestra.text}`);
    const [hecho] = await pedir("importartodo", ["confirmar"]);
    assert.equal(hecho.text, `✅ Listo: traje de *Los de siempre* el pueblo *Villa Vieja*. La copia de la base de antes quedó en ${copiaDe(hecho.text)}.${final}`, `allá ${alla}, acá ${aca}`);
    assert.equal(config(NUEVO).pueblo, aca);
  }

  // The same settings, and there only a spy whose disguise is someone's here: nothing to bring, and it says who doesn't come.
  F.db.prepare(`DELETE FROM pueblos WHERE chat = ?`).run(VIEJO);
  espia(VIEJO, BETO, "🦊", 100);
  espia(NUEVO, DANI, "🦊", 400);
  await pedir("importartodo", []);
  assert.deepEqual(await pedir("importartodo", ["1"]), [
    { chat: NUEVO, text: "📦 No hay nada que traer de *Los de siempre*: lo que tiene ya está igual acá. 1 espía de allá no viene, porque acá otro tiene su disfraz: con *.espia* por privado, cada uno ve dónde quedó anotado.", mentions: undefined },
  ]);
  assert.match((await pedir("importartodo", ["confirmar"]))[0].text, /^📦 No hay nada para confirmar/);

  // Only a choice there: «Listo» says it added it, and that the spy still doesn't come.
  persona(ANA, { [VIEJO]: { sinAura: true } });
  await pedir("importartodo", ["1"]);
  const [suma] = await pedir("importartodo", ["confirmar"]);
  assert.equal(
    suma.text,
    `✅ Listo: sumé lo que cada uno eligió en *Los de siempre* (1 persona fuera de las batallas de aura). La copia de la base de antes quedó en ${copiaDe(suma.text)}.\n\n1 espía de allá no vino, porque acá otro tiene su disfraz: con *.espia* por privado, cada uno ve dónde quedó anotado.`,
  );
  assert.deepEqual(enGrupo(ANA, NUEVO), { sinAura: true });

  // Something there again, gone between the preview and confirmar: it says so, and nothing changes.
  persona(ANA, { [VIEJO]: { sinTagall: true }, [NUEVO]: { sinAura: true } });
  await pedir("importartodo", []);
  await pedir("importartodo", ["1"]);
  persona(ANA, { [VIEJO]: {}, [NUEVO]: { sinAura: true } });
  const aca = fotoDe(NUEVO);
  assert.deepEqual(await pedir("importartodo", ["confirmar"]), [{ chat: NUEVO, text: "❌ No pude traer lo de ese grupo, así que no cambió nada: no hay nada que traer de allá", mentions: undefined }]);
  assert.deepEqual(fotoDe(NUEVO), aca);

  // Left without anything at all between the list and the number, and then not offered.
  await pedir("importartodo", []);
  F.db.prepare(`DELETE FROM chats WHERE remoteJid = ?`).run(VIEJO);
  F.db.prepare(`DELETE FROM espias_agentes WHERE chat = ?`).run(VIEJO);
  assert.equal((await pedir("importartodo", ["1"]))[0].text, "📦 *Los de siempre* ya no tiene datos: no hay nada para traer.");
  assert.deepEqual(await pedir("importartodo", []), [{ chat: NUEVO, text: "📦 No hay otro grupo con datos para traer acá.", mentions: undefined }]);
});
