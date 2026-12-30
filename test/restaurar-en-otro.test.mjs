import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  A,
  AHORA,
  ANA,
  APP,
  B,
  BETO,
  C,
  CARO,
  DANI,
  DIA,
  F,
  GENTE,
  HORA,
  NUMERO_ANA,
  NUMERO_BETO,
  R,
  RESPALDO,
  RO,
  aMano,
  archivoDe,
  cargarEnOtro,
  columnaDelGrupo,
  columnasDe,
  dados,
  deLaPersona,
  diaDe,
  enganchadas,
  fila,
  filas,
  foto,
  guardar,
  ins,
  limpiar,
  llenar,
  mudanza,
  persona,
  preparar,
  sinElGrupo,
  todoLleno,
  vistaEnOtro,
  volver,
} from "./helpers-backup-grupo.mjs";
import { clienteFalso } from "./helpers.mjs";

// A group's backup, loaded into a group that isn't the one it was made of (lib/restaurar-en-otro.js): what comes and
// what stays, against what .importartodo moves between two groups and against what's written here by hand. The
// command is in test/grupo-restaurar-en-otro.test.mjs.

let IT, IG, IP, IS, VISTAZOS;
before(async () => {
  await preparar("restaurar-en-otro");
  IT = await import("../lib/importar-todo.js");
  IG = await import("../lib/importar-grupo.js");
  IP = await import("../lib/importar-pueblo.js");
  IS = await import("../lib/importar-stats.js");
  VISTAZOS = await import("../lib/vistazos.js");
});
beforeEach(limpiar);

const uno = (sql, ...args) => F.db.prepare(sql).get(...args);
const saldo = (chat, usuario) => uno(`SELECT saldo FROM urucoins WHERE chat = ? AND usuario = ?`, chat, usuario)?.saldo ?? 0;
const enGrupo = (lid, chat) => deLaPersona(lid)?.inGroup[chat];
const hayAlgo = (q) => RO.hayAlgoQueTraer(q);
// What waits for its moment in each town of two groups that have everything (todoLleno's), and something else waiting
// that isn't the town's.
function conLoQueEspera({ deA, deB }) {
  for (const [chat, suyo] of [
    [A, deA],
    [B, deB],
  ]) {
    for (const [tipo, tabla] of Object.entries(IP.ESPERAN)) fila("pendientes", { chat, tipo, estado: "pendiente", datos: JSON.stringify({ id: suyo[tabla].id, algo: tipo }), ejecutar_en: AHORA + HORA, intentos: 0 });
    fila("pendientes", { chat, tipo: "recordatorio", estado: "pendiente", datos: '{"texto":"algo"}', ejecutar_en: AHORA + DIA, intentos: 0 });
  }
}
// A client that keeps what's asked of a group's settings (open, closed).
function cliente() {
  const client = clienteFalso();
  client.ajustes = [];
  client.groupSettingUpdate = async (chat, ajuste) => client.ajustes.push([chat, ajuste]);
  return client;
}

// What an import by the bot's owner brings and a file doesn't: the tables, and the columns of the group's own row.
const SOLO_LA_IMPORTACION = { tablas: ["chat_blacklist", "espias_agentes"], columnas: ["mentions", "blacklistMode"] };

// Loads the same group into the same other one twice from the same start, once as .importartodo and once from its
// backup, and returns the database after each (antes, importado, cargado) with what each said it did (r, c).
async function deLasDosFormas(t, { ahora = AHORA } = {}) {
  const guardado = guardar();
  const antes = foto();
  // The clock the import's own parts read, and the dice the initiative's first glance is drawn with.
  t.mock.method(Date, "now", () => ahora);
  t.mock.method(VISTAZOS._dep, "random", () => 0.5);
  const r = await IT.importarTodo(A, B, { client: cliente(), ahora });
  const importado = foto();
  volver(guardado);
  assert.deepEqual(foto(), antes, "la base vuelve al punto de partida");
  const c = cargarEnOtro(t, archivoDe(t), { ahora });
  // Taking the hours away is WhatsApp's, and the command's to ask for.
  if (c.quitarHorario) await IG.sacarHorario(B, cliente());
  return { antes, importado, cargado: foto(), r, c };
}

// The two are the same, table by table, but for what only the import brings, which the file leaves as it was.
// conTodo: the start has something of each of those in both groups, and so the import has to have changed them.
function sonLoMismo({ antes, importado, cargado }, { conTodo = false } = {}) {
  for (const tabla of Object.keys(antes)) {
    if (SOLO_LA_IMPORTACION.tablas.includes(tabla)) {
      assert.deepEqual(cargado[tabla], antes[tabla], `${tabla} queda como estaba`);
      if (conTodo) assert.notDeepEqual(importado[tabla], antes[tabla], `${tabla} viene con la importación`);
    } else if (tabla === "chats") {
      const sin = (suyas) => suyas.map((x) => Object.fromEntries(Object.entries(x).filter(([c]) => !SOLO_LA_IMPORTACION.columnas.includes(c))));
      const de = (suyas, c) => suyas.map((x) => x[c]);
      assert.deepEqual(sin(cargado.chats), sin(importado.chats), "chats");
      for (const c of SOLO_LA_IMPORTACION.columnas) {
        assert.deepEqual(de(cargado.chats, c), de(antes.chats, c), `${c} queda como estaba`);
        if (conTodo) assert.notDeepEqual(de(importado.chats, c), de(antes.chats, c), `${c} viene con la importación`);
      }
    } else assert.deepEqual(cargado[tabla], importado[tabla], tabla);
  }
}

test("lo que trae un archivo a otro grupo es lo que trae .importartodo, fila por fila, menos lo que es del dueño del bot y los espías", async (t) => {
  conLoQueEspera(todoLleno());
  const dos = await deLasDosFormas(t);

  sonLoMismo(dos, { conTodo: true });
  // And nothing that isn't the group's was touched: the group it came from, the others, the bot's own.
  assert.deepEqual(sinElGrupo(B, dos.cargado), sinElGrupo(B, dos.antes));
});

test("una mudanza de verdad queda igual por el archivo que por .importartodo: el pueblo con lo que apunta a qué, lo que el de acá devuelve, lo que espera su momento y lo de cada persona", async (t) => {
  const ids = mudanza();
  const dos = await deLasDosFormas(t);
  sonLoMismo(dos);
  const { r, c, antes, cargado } = dos;

  // What each said it did.
  assert.equal(c.anulada, true);
  assert.equal(c.anulada, r.pueblo.anulada);
  assert.deepEqual(c.avisos, r.pueblo.avisos);
  assert.deepEqual(
    c.avisos.map((a) => a.mentions),
    [[ANA]],
    "la apuesta del campeonato de acá, para avisarle a quien la hizo",
  );
  assert.equal(c.quitarHorario, true);
  assert.equal(c.quitarHorario, r.config.quitarHorario);
  assert.equal(c.puebloPrendido, r.puebloPrendido);
  assert.equal(c.apagada, false);
  // And that it's what moving a group is: the balances that came, with what the town that was here gave back on them.
  assert.equal(saldo(B, ANA), 500 + 15);
  assert.equal(saldo(B, BETO), 200 + 20);
  assert.equal(saldo(B, CARO), 0);
  assert.deepEqual(enGrupo(ANA, B), { messageCount: 50, desde: 1000, rango: "nuevo", warn: 1, memoria: [{ dato: "toma mate amargo", fecha: 100 }], ultimaCharla: 300, redes: { instagram: "ana" } });
  // Since noon of his first day with activity there, by the bot's calendar.
  assert.deepEqual(enGrupo(BETO, B), { sinAura: false, afk: -1, messageCount: 20, desde: new Date(2026, 10, 1, 12).getTime(), mute: true, sinTagall: true });
  assert.deepEqual(enGrupo(CARO, B), { redes: {} });
  assert.deepEqual(enGrupo(DANI, B), { sinTagall: true });
  assert.equal(uno(`SELECT nombre FROM pueblos WHERE chat = ?`, B).nombre, "Villa Vieja");
  // The old group and the third one, as they were.
  assert.deepEqual(sinElGrupo(B, cargado), sinElGrupo(B, antes));
  // What pointed at what there does here, at the rows that came.
  const deAca = (tabla) => filas(tabla).filter((x) => x.chat === B);
  const [empresaDeBeto] = deAca("empresas").filter((e) => e.patron === BETO);
  const servicio = deAca("servicios").find((x) => x.tipo === "bien");
  const bien = uno(`SELECT * FROM empresas_bienes WHERE id = ?`, JSON.parse(servicio.ref).bien);
  assert.deepEqual([JSON.parse(servicio.ref).empresa, bien.empresa, bien.bien], [empresaDeBeto.id, empresaDeBeto.id, "torno 2"]);
  assert.ok(!Object.values(ids).flat().includes(empresaDeBeto.id), "con un número nuevo");
  const remate = deAca("banco_remates")[0];
  assert.equal(uno(`SELECT monto FROM banco_prestamos WHERE id = ? AND chat = ?`, remate.prestamo, B).monto, 301);
  assert.deepEqual(
    filas("pendientes")
      .filter((x) => x.chat === B && x.estado === "pendiente")
      .map((x) => [x.tipo, x.tipo === "recordatorio" ? "el suyo" : uno(`SELECT chat FROM ${IP.ESPERAN[x.tipo]} WHERE id = ?`, JSON.parse(x.datos).id)?.chat])
      .sort(),
    [
      ["banco_remate", B],
      ["pueblo_evento_fin", B],
      ["recordatorio", "el suyo"],
      ["servicio_vence", B],
    ],
  );
  // The championship that came has no market: the one there stays there, with its bets, and the one here was settled.
  assert.deepEqual(
    deAca("pueblo_eventos").map((e) => [e.clave, e.mercado]),
    [["campeonato", 0]],
  );
  assert.deepEqual(
    filas("mercados").map((m) => [m.id, m.chat, m.estado]),
    [
      [ids.mercadoAlla, A, "abierto"],
      [ids.mercado, B, "anulado"],
    ],
  );
  // The one-day job of the company that went finds no company, and not one that came.
  assert.equal(uno(`SELECT 1 AS hay FROM empresas WHERE id = ?`, ids.empresaAca), undefined);
  assert.equal(uno(`SELECT empresa FROM bolsa_changas WHERE id = ?`, ids.changa).empresa, ids.empresaAca);
});

// ---------- what's whose ----------

// Written here and not taken from the modules, so that a table nobody said anything of shows: what moving a group
// brings into the one it goes to, part by part and in the order it's loaded. Every other table of a group's stays in
// that one as it is.
const SE_MUDAN = {
  stats: ["urucoins", "urucoins_log", "aura_mensual", "interacciones_mensuales", "rachas", "trivia_diaria", "laburos", "laburos_experiencia", "laburos_fama", "inventario", "cumpleanos"],
  pueblo: [
    ...["pueblos", "pueblo_diarios", "pueblo_eventos", "pueblo_hechos", "pueblo_heridos", "pueblo_memoria", "tienda_estatuas", "tienda_avisos"],
    ...["elecciones", "elecciones_candidatos", "elecciones_votos", "elecciones_promesas", "elecciones_juicios", "elecciones_firmas"],
    ...["banco", "banco_historia", "banco_clientes", "banco_depositos", "banco_prestamos", "banco_remates", "banco_pujas"],
    ...["empresas", "empresas_bienes", "empresas_depositos", "empresas_empleados", "empresas_ofertas", "bolsa_disponibles", "servicios", "servicios_resenas"],
  ],
  antecedentes: ["antecedentes", "lista_negra"],
  config: ["roles_grupo", "colmena_apps_grupos"],
  memoria: ["memoria_grupo"],
};
// And what's added to what the group has: what waits for its moment in the town that comes, the town's news it was
// already told, and the alerts each one asked for.
const SE_SUMAN = ["pendientes", "novedades_vistas", "alertas_compraventa"];
const PARTES = ["stats", "pueblo", "antecedentes", "config", "memoria", "preferencias"];
// Of the group's own row (chats): what comes as it is, what's set as its command sets it, and what stays.
const VIENEN_DE_LA_FILA = [
  ...["adminMode", "adultMode", "antiStatus", "antiGroups", "antiChannels", "antiInstagram", "antiTiktok", "antiTelegram", "allAntiLinks", "antiLiveLocation", "antiViewOnce", "antiStickerSonido", "antiFlood", "detect", "antiDelete", "welcome"],
  ...["mostrarCanal", "canalReenviado", "games", "casino", "diversion", "convertidores", "reactions", "preguntaDia", "triviaRelampago", "recapSemanal", "charla", "saludos", "saludoCumple", "monedas", "ascensos", "changas"],
  ...["espias", "encargos", "eco", "compraventa", "tags", "tagsSoloAdmins", "tagsSacarse", "catalogoAuto", "mercadosSolos", "mercadosEnHorario", "stickersAuto", "playCorto", "reglas", "plantilla", "redes", "voz", "horarioJuegos", "juegosApagados", "canalVeces", "canalCada", "canalEtiqueta", "linksReglas"],
];
const COMO_SUS_COMANDOS = ["horarioGrupo", "iniciativa", "diarioDesde"];
const QUEDAN_DE_LA_FILA = ["remoteJid", "isBanned", "mentions", "blacklistMode", "mensajesDesde", "mensajesPor", "mensajesOnDesde", "apagadoDesde", "apagadoPor", "pueblo", "grupoCerradoPorHorario", "horarioGrupoFalla", "catalogoMostrado", "catalogoMensaje", "canalFaltan"];

test("cada tabla de un grupo se muda con el archivo, se le suma a lo que hay o queda como está en el grupo al que va", (t) => {
  // What the loading goes by is what's written above.
  assert.deepEqual(IS.TABLAS_STATS, SE_MUDAN.stats);
  assert.deepEqual(
    IP.TABLAS_PUEBLO.map((def) => def.tabla),
    SE_MUDAN.pueblo,
  );
  assert.deepEqual(IG.TABLAS_ANTECEDENTES, SE_MUDAN.antecedentes);
  assert.deepEqual(RO.tablasDeConfig(), SE_MUDAN.config);
  assert.deepEqual(IG.TABLAS_MEMORIA, SE_MUDAN.memoria);
  const todas = [...Object.values(SE_MUDAN).flat(), ...SE_SUMAN];
  assert.equal(new Set(todas).size, todas.length, "ninguna está dos veces");
  const delGrupo = [...R.tablasDelGrupo(), ...R.tablasPorSusFilas()];
  for (const tabla of todas) assert.ok(delGrupo.includes(tabla), `${tabla} es de un grupo, y viene en su backup`);

  // Two groups with something in every table, and a file of one of them from three days ago.
  conLoQueEspera(todoLleno());
  const antes = foto();
  const hecho = cargarEnOtro(t, archivoDe(t, null, { ahora: AHORA - 3 * DIA }));
  const despues = foto();
  for (const parte of PARTES) assert.ok(hecho[parte], `viene ${parte}`);
  for (const tabla of Object.keys(antes)) {
    // The people and the group's own row have their own tests below.
    if (tabla === "users" || tabla === "chats") continue;
    if (todas.includes(tabla)) assert.notDeepEqual(despues[tabla], antes[tabla], `${tabla} cambia`);
    else assert.deepEqual(despues[tabla], antes[tabla], `${tabla} queda como estaba`);
  }
  // And what changes does in the group it goes into, and nowhere else.
  assert.deepEqual(sinElGrupo(B, despues), sinElGrupo(B, antes));
});

test("dentro de lo que se muda, lo que apunta a otra tabla apunta a una que viene con ella, lo que cuelga de otra viene después, y un id propio es uno que el bot cuenta", () => {
  const parteDe = (tabla) => Object.keys(SE_MUDAN).find((parte) => SE_MUDAN[parte].includes(tabla)) || null;
  // The one thing that points out of what comes: a championship's market, which stays where it was with its bets.
  const AFUERA = [["pueblo_eventos", "mercado", "mercados"]];
  const apuntan = [...R.APUNTAN, ...R.APUNTAN_EN_JSON.map(([tabla, columna, , apunta]) => [tabla, columna, apunta])].filter(([tabla]) => parteDe(tabla));
  assert.ok(apuntan.length > 10);
  for (const [tabla, columna, apunta] of apuntan) {
    if (AFUERA.some((a) => a.join() === [tabla, columna, apunta].join())) assert.equal(parteDe(apunta), null, `${tabla}.${columna}`);
    else assert.equal(parteDe(apunta), parteDe(tabla), `${tabla}.${columna}`);
  }
  // That one comes with no market, whatever the file says.
  assert.deepEqual(
    IP.TABLAS_PUEBLO.filter((def) => def.fijas).map((def) => [def.tabla, def.fijas]),
    [["pueblo_eventos", { mercado: 0 }]],
  );
  // What waits for its moment in the town is of a kind whose id the loading follows, to a table that comes with it.
  assert.deepEqual(IP.ESPERAN, { banco_remate: "banco_remates", pueblo_evento_fin: "pueblo_eventos", servicio_vence: "servicios" });
  for (const [tipo, tabla] of Object.entries(IP.ESPERAN)) {
    assert.equal(R.PENDIENTES_CON_ID[tipo], tabla, tipo);
    assert.equal(parteDe(tabla), "pueblo", tipo);
    assert.ok(F.PENDIENTES_QUE_TERMINAN.includes(tipo), `${tipo} corre con el tiempo que el bot no estuvo`);
  }
  for (const [parte, tablas] of Object.entries(SE_MUDAN)) {
    for (const tabla of tablas) {
      // Rows found by the ones they hang from: those come in first, and go out last.
      if (!columnaDelGrupo(tabla)) {
        const [, suTabla] = RESPALDO.POR_SUS_FILAS[tabla];
        assert.ok(tablas.indexOf(suTabla) >= 0 && tablas.indexOf(suTabla) < tablas.indexOf(tabla), `${parte}: ${suTabla} antes que ${tabla}`);
      }
    }
  }
  for (const tabla of [...Object.values(SE_MUDAN).flat(), ...SE_SUMAN]) {
    const conId = columnasDe(tabla).some((c) => c.name === "id");
    assert.equal(/AUTOINCREMENT/i.test(uno(`SELECT sql FROM sqlite_master WHERE name = ?`, tabla).sql), conId, `${tabla}: su id lo cuenta el bot`);
  }
});

test("cada columna de la fila del grupo viene con el archivo, se pone como la pone su comando o queda como está en el grupo al que va", (t) => {
  const todas = columnasDe("chats").map((c) => c.name);
  assert.deepEqual([...VIENEN_DE_LA_FILA, ...COMO_SUS_COMANDOS, ...QUEDAN_DE_LA_FILA].sort(), [...todas].sort());
  assert.deepEqual([...RO.columnasDeConfig()].sort(), [...VIENEN_DE_LA_FILA].sort());
  assert.deepEqual(R.COMO_SUS_COMANDOS, COMO_SUS_COMANDOS);
  // Each group with a value of its own in every column: the ones the filler leaves alike, set here.
  const { deA, deB } = todoLleno();
  const deAhora = { canalVeces: 6, canalCada: 10, isBanned: 1, mensajesDesde: 111, mensajesOnDesde: 222, grupoCerradoPorHorario: 1, apagadoDesde: AHORA - HORA };
  F.db.prepare(`UPDATE chats SET ${Object.keys(deAhora).map((c) => `"${c}" = @${c}`).join(", ")} WHERE remoteJid = @chat`).run({ ...deAhora, chat: B });
  Object.assign(deB.chats, deAhora);
  const hecho = cargarEnOtro(t, archivoDe(t));
  assert.ok(hecho.config);
  const quedo = uno(`SELECT * FROM chats WHERE remoteJid = ?`, B);
  for (const columna of VIENEN_DE_LA_FILA) assert.deepEqual(quedo[columna], deA.chats[columna], `${columna} viene`);
  for (const columna of QUEDAN_DE_LA_FILA) assert.deepEqual(quedo[columna], deB.chats[columna], `${columna} queda`);
  for (const columna of [...VIENEN_DE_LA_FILA, ...QUEDAN_DE_LA_FILA.filter((c) => c !== "remoteJid")]) assert.notDeepEqual(deA.chats[columna], deB.chats[columna], `${columna} era distinta`);
  // What stays isn't a change to bring: with the rest alike by now, the settings have nothing to come for.
  assert.equal(vistaEnOtro(t, archivoDe(t)).config, null);
});

test("el horario del grupo, la iniciativa y el diario quedan como los ponen sus comandos, y un horario que el bot no lee deja el que hay", (t) => {
  const suya = () => F.getChat(B);
  const proximo = () => uno(`SELECT proximoVistazo FROM iniciativa_estado WHERE chat = ?`, B)?.proximoVistazo || 0;
  // The file's group: hours, initiative and a diary. The one it goes into has none of the three.
  F.db.prepare(`INSERT INTO chats (remoteJid, horarioGrupo, iniciativa, diarioDesde, horarioGrupoFalla) VALUES (?, '08:00-22:00', 1, ?, 555)`).run(A, AHORA - 9 * DIA);
  F.db.prepare(`INSERT INTO chats (remoteJid, horarioGrupoFalla) VALUES (?, 777)`).run(B);
  const hecho = cargarEnOtro(t, archivoDe(t));
  assert.equal(hecho.quitarHorario, false);
  // The hours, set: what kept the bot from keeping the ones there were is forgotten, as when .horariogrupo is sent.
  assert.deepEqual([suya().horarioGrupo, suya().horarioGrupoFalla], ["08:00-22:00", 0]);
  // Switched on now: her next glance is drawn, and the diary is kept from now on, not from when the other's was.
  assert.equal(suya().iniciativa, 1);
  assert.ok(proximo() > AHORA);
  assert.equal(suya().diarioDesde, AHORA);

  // With the three on on both sides, and something else to bring, none is set again.
  F.db.prepare(`UPDATE chats SET horarioGrupoFalla = 888, casino = 0 WHERE remoteJid = ?`).run(B);
  const eraProximo = proximo();
  assert.ok(cargarEnOtro(t, archivoDe(t), { ahora: AHORA + HORA }).config);
  assert.deepEqual([suya().casino, suya().horarioGrupo, suya().horarioGrupoFalla, suya().iniciativa, suya().diarioDesde, proximo()], [1, "08:00-22:00", 888, 1, AHORA, eraProximo]);

  // The file has none: the initiative and the diary go off, and the hours are for whoever called to take away, which
  // is WhatsApp's to do (it opens the group).
  F.db.prepare(`UPDATE chats SET horarioGrupo = '', iniciativa = 0, diarioDesde = 0 WHERE remoteJid = ?`).run(A);
  const sin = cargarEnOtro(t, archivoDe(t));
  assert.equal(sin.quitarHorario, true);
  assert.deepEqual([suya().horarioGrupo, suya().iniciativa, suya().diarioDesde, proximo()], ["08:00-22:00", 0, 0, 0]);
  // Hours the bot can't read aren't hours: the group keeps the ones it has.
  const raro = cargarEnOtro(
    t,
    archivoDe(t, (b) => b.prepare(`UPDATE chats SET horarioGrupo = 'a cualquier hora', casino = 0 WHERE remoteJid = ?`).run(A)),
  );
  assert.equal(raro.quitarHorario, false);
  assert.deepEqual([suya().horarioGrupo, suya().casino], ["08:00-22:00", 0]);
});

// ---------- each part, and nothing ----------

test("cada parte viene solo si el archivo tiene algo de ella, y lo demás del grupo al que va queda como está; un archivo que no tiene nada de lo que se muda no carga nada", (t) => {
  // The group it goes into has everything, and its people something of every kind.
  fila("colmena_apps", { app: APP });
  llenar(B);
  const deCaro = { messageCount: 7, desde: 4000, rango: "veterana", warn: 1, mute: true, memoria: [{ dato: "tiene un perro", fecha: 70 }], ultimaCharla: 80, sinTagall: true, redes: { instagram: "caro" }, afk: -1 };
  persona(CARO, "", "Caro", { [B]: deCaro, [C]: { messageCount: 1 } });
  const base = guardar();
  const antes = foto();
  const sin = (...claves) => Object.fromEntries(Object.entries(deCaro).filter(([k]) => !claves.includes(k)));
  // What the old group has of each part alone, the tables it changes there, and what's left of Caro's.
  const CASOS = {
    stats: [() => ins("urucoins", { chat: A, usuario: ANA, saldo: 5 }), SE_MUDAN.stats, sin("messageCount", "desde", "rango")],
    pueblo: [() => ins("pueblos", { chat: A, nombre: "Solo", anio: 1900, fundado: 1 }), [...SE_MUDAN.pueblo, "pendientes", "novedades_vistas", "urucoins", "urucoins_log", "mercados", "apuestas_mercado"], deCaro],
    antecedentes: [() => ins("antecedentes", { chat: A, usuario: ANA, tipo: "advertencia", motivo: "spam", dadoPor: "mod@lid", fecha: 5 }), SE_MUDAN.antecedentes, sin("warn", "mute")],
    config: [() => F.db.prepare(`INSERT INTO chats (remoteJid, casino) VALUES (?, 0)`).run(A), [...SE_MUDAN.config, "chats"], deCaro],
    memoria: [() => ins("memoria_grupo", { chat: A, texto: "El asado es los sábados", autor: ANA, fecha: 5 }), SE_MUDAN.memoria, sin("memoria", "ultimaCharla")],
    preferencias: [() => ins("alertas_compraventa", { chat: A, usuario: ANA, palabra: "bici", creada: 5 }), ["alertas_compraventa"], deCaro],
  };
  assert.deepEqual(Object.keys(CASOS), PARTES);
  for (const [parte, [sembrar, cambian, quedaDeCaro]] of Object.entries(CASOS)) {
    sembrar();
    const recibido = archivoDe(t);
    volver(base);
    const hecho = cargarEnOtro(t, recibido);
    assert.deepEqual(
      PARTES.filter((p) => hecho[p]),
      [parte],
    );
    const despues = foto();
    for (const tabla of Object.keys(antes)) if (!cambian.includes(tabla) && tabla !== "users") assert.deepEqual(despues[tabla], antes[tabla], `${parte}: ${tabla} queda como estaba`);
    assert.deepEqual(enGrupo(CARO, B), quedaDeCaro, parte);
    assert.deepEqual(enGrupo(CARO, C), { messageCount: 1 }, parte);
    assert.deepEqual(sinElGrupo(B, despues), sinElGrupo(B, antes), parte);
    volver(base);
  }

  // What Claudia learned of someone there is what she knows too, with no note of the group's: it comes, over what she
  // knew of each one in the group it goes into.
  const deDani = { memoria: [{ dato: "es de Peñarol", fecha: 9 }], ultimaCharla: 90 };
  persona(DANI, "", "Dani", { [A]: deDani });
  const sinNotas = archivoDe(t);
  volver(base);
  const deUno = cargarEnOtro(t, sinNotas);
  assert.deepEqual(
    PARTES.filter((p) => deUno[p]),
    ["memoria"],
  );
  assert.deepEqual([enGrupo(DANI, B), enGrupo(CARO, B)], [deDani, sin("memoria", "ultimaCharla")]);
  volver(base);

  // What stays in the old group: its diary, its activity, its posts, what was in play.
  ins("diario_grupo", { chat: A, dia: "2026-12-14", texto: "Un día tranquilo", hasta: 32 });
  ins("actividad_diaria", { chat: A, usuario: ANA, fecha: "2026-12-14", mensajes: 9 });
  fila("mercados", { chat: A });
  fila("changas", { chat: A });
  fila("espias_agentes", { chat: A });
  // A file is read once: one to ask of, and one to load.
  const sinNada = [archivoDe(t), archivoDe(t)];
  volver(base);
  assert.equal(hayAlgo(vistaEnOtro(t, sinNada[0])), false);
  assert.throws(
    () => cargarEnOtro(t, sinNada[1]),
    (e) => e instanceof RO.NadaQueTraer && e.message === "no hay nada que traer de ese archivo",
  );
  assert.deepEqual([foto(), enganchadas()], [antes, ["main"]]);
});

test("lo que dice que traería es lo que después trae, y decirlo no cambia nada", (t) => {
  mudanza();
  const antes = foto();
  const diria = vistaEnOtro(t, archivoDe(t));
  assert.deepEqual([foto(), enganchadas()], [antes, ["main"]]);
  assert.deepEqual(diria.info, { formato: "1", grupo: A, nombre: "Ventas del barrio", fecha: AHORA, version: "v9.9.9", pidio: ANA });
  const hecho = cargarEnOtro(t, archivoDe(t));
  for (const parte of [...PARTES, "puebloPrendido"]) assert.deepEqual(hecho[parte], diria[parte], parte);
  assert.deepEqual(diria.stats, { traidas: 2, pierden: 1 });
  assert.deepEqual([diria.pueblo.alla.pueblo.nombre, diria.pueblo.aca.pueblo.nombre, diria.puebloPrendido], ["Villa Vieja", "Villa Nueva", true]);
  assert.deepEqual(diria.antecedentes, { alla: { anotadas: 2, vigentes: 1, silenciados: 1, listaNegra: 1 }, aca: { anotadas: 1, vigentes: 1, silenciados: 0, listaNegra: 1 } });
  assert.deepEqual(diria.memoria, { personas: 1, notas: 2, personasAca: 1, pierden: 1, notasAca: 1 });
  assert.deepEqual(diria.preferencias, { sinTagall: 1, sinAura: 0, redes: 1, alertas: 2, conAlertas: 1, espias: 0, sinDisfraz: 0 });
  assert.deepEqual([diria.config.modo, diria.config.prende, diria.config.apaga, diria.config.roles, diria.config.bloqueados, diria.config.apps], ["amigos", [".antiflood", ".iniciativa", ".diario"], [".casino"], { alla: { admin: 0, mod: 1 }, aca: { admin: 1, mod: 0 } }, null, { alla: 1, aca: 0 }]);
});

test("no carga un archivo en su mismo grupo ni en lo que no es un grupo, ni dice qué traería, y deja la base como estaba", (t) => {
  mudanza();
  const antes = foto();
  for (const hacer of [cargarEnOtro, vistaEnOtro]) {
    assert.throws(() => hacer(t, archivoDe(t), {}, A), /^Error: el archivo es de este mismo grupo$/);
    for (const destino of [NUMERO_ANA, "", null, "status@broadcast", `${B}' OR '1'='1`, `x".y@g.us`]) assert.throws(() => hacer(t, archivoDe(t), {}, destino), /^Error: se restaura un grupo$/, String(destino));
  }
  assert.deepEqual([foto(), enganchadas()], [antes, ["main"]]);
});

test("si algo falla no cambia nada: ni una fila, ni un número dado, ni nada enganchado a la base", (t) => {
  mudanza();
  const antes = foto();
  const ultimos = dados();
  // The last thing written, after everything else was.
  F.db.exec(`CREATE TRIGGER falla BEFORE INSERT ON alertas_compraventa BEGIN SELECT RAISE(ABORT, 'se rompió'); END`);
  t.after(() => F.db.exec(`DROP TRIGGER IF EXISTS falla`));
  assert.throws(() => cargarEnOtro(t, archivoDe(t)), /se rompió/);
  assert.deepEqual([foto(), dados(), enganchadas()], [antes, ultimos, ["main"]]);
  F.db.exec(`DROP TRIGGER falla`);
  assert.equal(cargarEnOtro(t, archivoDe(t)).pueblo.alla.pueblo.nombre, "Villa Vieja");
  assert.equal(uno(`SELECT nombre FROM pueblos WHERE chat = ?`, B).nombre, "Villa Vieja");
});

// ---------- the people ----------

test("nadie queda silenciado por un archivo en el grupo al que va si no podría estarlo por el comando: ni el bot, ni sus dueños, ni los admins de ese grupo", (t) => {
  const OWNER = "99999999@lid";
  const BOT = "88888888@lid";
  const client = { user: { lid: BOT, jid: "59899000009@s.whatsapp.net" } };
  persona(OWNER, "59899111222@s.whatsapp.net", "La dueña", {});
  persona(BOT, "59899000009@s.whatsapp.net", "Claudia", {});
  persona(ANA, NUMERO_ANA, "Ana", { [B]: { mute: true, afk: -1 } });
  persona(BETO, NUMERO_BETO, "Beto", {});
  persona(CARO, "", "Caro", { [B]: { mute: true, warn: 5, afk: -1 } });
  const recibido = () =>
    aMano(t, (b) => {
      for (const lid of [BETO, CARO, OWNER, BOT, "77777777@lid"]) b.prepare(`INSERT INTO users (lid, pushName, inGroup) VALUES (?, 'x', ?)`).run(lid, JSON.stringify({ [A]: { mute: true, warn: 2 } }));
    });
  // The group it goes into lists Beto by his number, as its creator, and Caro by her id, as an admin.
  const participantes = [...GENTE, { id: NUMERO_BETO, admin: "superadmin" }].filter((p) => p.id !== BETO);
  // Who'd be silenced is told as who will be: one.
  assert.deepEqual(vistaEnOtro(t, recibido(), { client, participantes }).antecedentes.alla, { anotadas: 0, vigentes: 5, silenciados: 1, listaNegra: 0 });
  cargarEnOtro(t, recibido(), { client, participantes });
  for (const lid of [BETO, OWNER, BOT]) assert.deepEqual(enGrupo(lid, B), { warn: 2 }, lid);
  // The rest of what an admin had there stays; the silence she had there goes with the record that was there.
  assert.deepEqual(enGrupo(CARO, B), { afk: -1, warn: 2 });
  assert.deepEqual(enGrupo("77777777@lid", B), { warn: 2, mute: true });
  // Whoever the file says nothing of has no record there any more, silenced or not.
  assert.deepEqual(enGrupo(ANA, B), { afk: -1 });
});

test("la lista negra viene sin el bot, y la del grupo del que viene queda como está", (t) => {
  const client = { user: { lid: "88888888@lid", jid: "59899000009@s.whatsapp.net" } };
  const recibido = aMano(t, (b) => {
    fila("lista_negra", { chat: A, jid: NUMERO_ANA, lid: ANA }, b);
    fila("lista_negra", { chat: A, jid: "59899000009@s.whatsapp.net", lid: "" }, b);
    fila("lista_negra", { chat: A, jid: "otro", lid: "88888888@lid" }, b);
  });
  fila("lista_negra", { chat: B, jid: NUMERO_BETO });
  fila("lista_negra", { chat: C, jid: "59899000009@s.whatsapp.net" });
  cargarEnOtro(t, recibido, { client });
  assert.deepEqual(
    F.db
      .prepare(`SELECT chat, jid FROM lista_negra ORDER BY chat, jid`)
      .all()
      .map((n) => [n.chat, n.jid]),
    [
      [B, NUMERO_ANA],
      [C, "59899000009@s.whatsapp.net"],
    ],
  );
});

test("lo de quien el archivo trae por su número va a la fila que hoy es de ese número en el grupo al que va, y una fila que no se lee vuelve a servir", (t) => {
  const NUMERO = "59899000009@s.whatsapp.net";
  const NUEVA = "55555555@lid";
  // The database knows Beto by that number, from when it was his; Ana's row doesn't read, and Caro's is a list.
  persona(BETO, NUMERO, "Beto", { [C]: { warn: 2 } });
  persona(ANA, NUMERO_ANA, "Ana", `{"${B}": {`);
  persona(CARO, "", "Caro", "[1, 2]");
  persona(DANI, "", "Dani", `{"${C}": {`);
  const recibido = () =>
    aMano(t, (b) => {
      const poner = (clave, enA) => b.prepare(`INSERT INTO users (lid, pushName, inGroup) VALUES (?, 'x', ?)`).run(clave, JSON.stringify({ [A]: enA }));
      poner(NUMERO, { messageCount: 4, warn: 4 });
      poner(NUMERO_ANA, { messageCount: 1 });
      poner(ANA, { messageCount: 9 });
      poner(CARO, { warn: 1 });
      // None says since when they've been in the group: the days they wrote in it do, under whichever id.
      const escribio = (usuario, fecha) => fila("actividad_diaria", { chat: A, usuario, fecha, mensajes: 2 }, b);
      escribio(NUMERO, "2026-11-09");
      escribio(NUMERO, "2026-11-03");
      escribio(NUMERO_ANA, "2026-11-05");
      escribio(ANA, "2026-11-20");
    });
  // Noon of that day, by the bot's calendar.
  const mediodia = (dia) => new Date(2026, 10, dia, 12).getTime();
  // The group it goes into lists that number as someone else's, and Beto with another one.
  const deBeto = { id: BETO, phoneNumber: NUMERO_BETO, admin: null };
  const hecho = cargarEnOtro(t, recibido(), { participantes: [{ id: NUEVA, phoneNumber: NUMERO, admin: null }, deBeto] });
  // Two people with stats, and not three: Ana comes both ways, and what's under her id is what stays.
  assert.deepEqual(hecho.stats, { traidas: 2, pierden: 0 });
  assert.deepEqual(deLaPersona(BETO).inGroup, { [C]: { warn: 2 } });
  const nueva = deLaPersona(NUEVA);
  assert.deepEqual([nueva.jid, nueva.pushName, nueva.inGroup], ["", "", { [B]: { messageCount: 4, warn: 4, desde: mediodia(3) } }]);
  assert.deepEqual(deLaPersona(ANA).inGroup, { [B]: { messageCount: 9, desde: mediodia(5) } });
  assert.deepEqual(deLaPersona(CARO).inGroup, { [B]: { warn: 1 } });
  // One the file says nothing of is left as it is.
  assert.equal(uno(`SELECT inGroup FROM users WHERE lid = ?`, DANI).inGroup, `{"${C}": {`);
  // With the group saying nothing of the number, the database's word is all there is: it's Beto's.
  F.db.prepare(`DELETE FROM users WHERE lid = ?`).run(NUEVA);
  cargarEnOtro(t, recibido(), { participantes: [] });
  assert.deepEqual(deLaPersona(BETO).inGroup, { [C]: { warn: 2 }, [B]: { messageCount: 4, warn: 4, desde: mediodia(3) } });
  assert.equal(uno(`SELECT COUNT(*) AS n FROM users`).n, 4);
});

test("lo que cada uno eligió se suma: lo que eligió en el grupo al que va queda, y las alertas vienen solo para quien no tiene ninguna ahí", (t) => {
  persona(ANA, NUMERO_ANA, "Ana", { [A]: { sinTagall: true, sinAura: true, redes: { instagram: "ana" } }, [B]: { sinTagall: false, redes: {} } });
  persona(BETO, NUMERO_BETO, "Beto", { [A]: { sinAura: true, redes: { x: "beto" } }, [B]: { afk: -1 } });
  persona(CARO, "", "Caro", { [A]: { sinTagall: false, redes: {} }, [B]: { sinTagall: true } });
  persona(DANI, "", "Dani", {});
  // Someone who has nothing there that moves.
  const EVA = "66666666@lid";
  persona(EVA, "", "Eva", { [A]: { afk: -1, sinTagall: false } });
  const alerta = (chat, usuario, palabra, creada) => ins("alertas_compraventa", { chat, usuario, palabra, creada });
  alerta(A, ANA, "bici", 1);
  alerta(A, ANA, "termo", 2);
  alerta(A, BETO, "mate", 3);
  alerta(A, DANI, "silla", 4);
  alerta(A, DANI, "mesa", 5);
  // And one of Ana's from when the old group knew her by her number.
  alerta(A, NUMERO_ANA, "radio", 9);
  // In the group it goes into, Ana has one, and Beto one from when he was known by his number.
  alerta(B, ANA, "auto", 6);
  alerta(B, NUMERO_BETO, "yerba", 7);
  alerta(C, DANI, "cama", 8);
  const antes = foto();
  const hecho = cargarEnOtro(t, archivoDe(t));
  assert.deepEqual(
    PARTES.filter((p) => hecho[p]),
    ["preferencias"],
  );
  assert.deepEqual(hecho.preferencias, { sinTagall: 0, sinAura: 2, redes: 1, alertas: 2, conAlertas: 1, espias: 0, sinDisfraz: 0 });
  // What she chose there stays, a no and an empty list too; what she hadn't chosen there comes.
  assert.deepEqual(enGrupo(ANA, B), { sinTagall: false, redes: {}, sinAura: true });
  assert.deepEqual(enGrupo(BETO, B), { afk: -1, sinAura: true, redes: { x: "beto" } });
  assert.deepEqual(enGrupo(CARO, B), { sinTagall: true });
  assert.equal(enGrupo(DANI, B), undefined);
  assert.deepEqual(deLaPersona(EVA).inGroup, { [A]: { afk: -1, sinTagall: false } });
  assert.deepEqual(
    F.db
      .prepare(`SELECT usuario, palabra, creada FROM alertas_compraventa WHERE chat = ? ORDER BY creada`)
      .all(B)
      .map((a) => [a.usuario, a.palabra, a.creada]),
    [
      [DANI, "silla", 4],
      [DANI, "mesa", 5],
      [ANA, "auto", 6],
      [NUMERO_BETO, "yerba", 7],
    ],
  );
  assert.deepEqual(sinElGrupo(B, foto()), sinElGrupo(B, antes));
});

test("una app de la colmena queda prendida en el grupo al que va solo si este bot la tiene", (t) => {
  fila("colmena_apps", { app: APP });
  const recibido = () =>
    aMano(t, (b) => {
      fila("colmena_apps_grupos", { chat: A, app: APP }, b);
      fila("colmena_apps_grupos", { chat: A, app: "una-que-no-tengo" }, b);
    });
  fila("colmena_apps_grupos", { chat: C, app: APP });
  assert.deepEqual(vistaEnOtro(t, recibido()).config.apps, { alla: 1, aca: 0 });
  cargarEnOtro(t, recibido());
  assert.deepEqual(
    F.db
      .prepare(`SELECT chat, app FROM colmena_apps_grupos ORDER BY chat`)
      .all()
      .map((x) => [x.chat, x.app]),
    [
      [B, APP],
      [C, APP],
    ],
  );
  // With the one this bot has already on there, a file that has nothing else to switch on brings nothing.
  assert.equal(hayAlgo(vistaEnOtro(t, recibido())), false);
});

// ---------- the ids ----------

test("ninguna fila llega con el número que traía: reciben números nuevos, por encima de todos los que el bot dio, aunque traigan los de las filas de otro grupo o del mismo al que van, y lo que apuntaba a ellas las sigue", (t) => {
  // The group it goes into: a company with a thing, a loan with its auction, and the auction's close waiting.
  const empresaB = fila("empresas", { chat: B });
  fila("empresas_bienes", { empresa: empresaB.id });
  const prestamoB = fila("banco_prestamos", { chat: B });
  const remateB = fila("banco_remates", { chat: B, prestamo: prestamoB.id, origen: "persona" });
  const cierreB = fila("pendientes", { chat: B, tipo: "banco_remate", datos: JSON.stringify({ id: remateB.id }), estado: "pendiente", ejecutar_en: AHORA + HORA });
  // A third group's, and a row of it that's gone: its number isn't given again.
  const empresaC = fila("empresas", { chat: C });
  const bienC = fila("empresas_bienes", { empresa: empresaC.id });
  const prestamoC = fila("banco_prestamos", { chat: C });
  const ida = fila("empresas", { chat: C });
  F.db.prepare(`DELETE FROM empresas WHERE id = ?`).run(ida.id);
  F.db.prepare(`INSERT INTO chats (remoteJid) VALUES (?)`).run(A);
  const antes = foto();
  const ultimos = dados();
  const recibido = aMano(t, (b) => {
    fila("pueblos", { chat: A }, b);
    // Under the third group's numbers, and under the ones of the group it goes into.
    fila("empresas", { chat: A, id: empresaC.id, nombre: "la mía" }, b);
    fila("empresas_bienes", { id: bienC.id, empresa: empresaC.id, bien: "el torno" }, b);
    fila("empresas", { chat: A, id: empresaB.id, nombre: "la otra" }, b);
    fila("banco_prestamos", { chat: A, id: prestamoB.id, monto: 777 }, b);
    fila("banco_remates", { chat: A, id: remateB.id, prestamo: prestamoB.id, origen: "empresa", ref: JSON.stringify({ id: bienC.id, nombre: "el torno" }) }, b);
    fila("servicios", { chat: A, id: 5, tipo: "bien", ref: JSON.stringify({ empresa: empresaC.id, bien: bienC.id }) }, b);
    fila("pendientes", { chat: A, id: cierreB.id, tipo: "banco_remate", datos: JSON.stringify({ id: remateB.id }), estado: "pendiente", ejecutar_en: AHORA + HORA }, b);
    // And what points at rows the file doesn't have: the third group's loan, and the company that's gone.
    fila("banco_remates", { chat: A, id: 9001, prestamo: prestamoC.id, origen: "persona", ref: "{}" }, b);
    fila("servicios", { chat: A, id: 6, tipo: "bien", ref: JSON.stringify({ empresa: ida.id, bien: 4242 }) }, b);
  });
  const hecho = cargarEnOtro(t, recibido);
  assert.deepEqual(hecho.afuera, {});
  const despues = foto();
  // Everything that isn't of the group it goes into, as it was: the third group's rows above all.
  assert.deepEqual(sinElGrupo(B, despues), sinElGrupo(B, antes));
  const deB = (tabla) => despues[tabla].filter((x) => x.chat === B);
  const nuevo = (tabla, id) => assert.ok(id > (ultimos[tabla] || 0), `${tabla}: ${id} es un número nuevo`);
  // What the group had is gone, and every row that came has a number the bot had never given.
  for (const tabla of ["empresas", "banco_prestamos", "banco_remates", "servicios"]) for (const f of deB(tabla)) nuevo(tabla, f.id);
  assert.deepEqual(deB("empresas").map((e) => e.nombre).sort(), ["la mía", "la otra"]);
  const mia = deB("empresas").find((e) => e.nombre === "la mía");
  const bienes = despues.empresas_bienes.filter((x) => x.empresa === mia.id);
  assert.deepEqual(bienes.map((x) => x.bien), ["el torno"]);
  nuevo("empresas_bienes", bienes[0].id);
  const [prestamo] = deB("banco_prestamos");
  assert.equal(prestamo.monto, 777);
  const remate = deB("banco_remates").find((r) => r.origen === "empresa");
  assert.deepEqual([remate.prestamo, JSON.parse(remate.ref)], [prestamo.id, { id: bienes[0].id, nombre: "el torno" }]);
  const servicios = deB("servicios").map((x) => JSON.parse(x.ref));
  assert.deepEqual(servicios[0], { empresa: mia.id, bien: bienes[0].id });
  // What waited for the auction that went is cancelled, and what waits for the one that came has a number of its own.
  const esperan = deB("pendientes").map((p) => [p.estado, JSON.parse(p.datos).id, p.id === cierreB.id]);
  assert.deepEqual(esperan.sort(), [
    ["cancelado", remateB.id, true],
    ["pendiente", remate.id, false],
  ]);
  nuevo("pendientes", deB("pendientes").find((p) => p.estado === "pendiente").id);
  // What pointed at a row the file doesn't have points at a number that's nobody's, and that nobody will get.
  const deNadie = (tabla, id) => {
    nuevo(tabla, id);
    assert.equal(uno(`SELECT COUNT(*) AS n FROM "${tabla}" WHERE id = ?`, id).n, 0, `${tabla}: ${id} no es de nadie`);
    assert.ok(dados()[tabla] >= id, `${tabla}: ${id} no se vuelve a dar`);
  };
  deNadie("banco_prestamos", deB("banco_remates").find((r) => r.origen === "persona").prestamo);
  deNadie("empresas", servicios[1].empresa);
  deNadie("empresas_bienes", servicios[1].bien);
});

// ---------- the time since the file ----------

test("el tiempo entre el archivo y ahora es, para lo que corría en su pueblo y para las rachas, tiempo que el bot no estuvo; lo que el grupo al que va ya tenía no se corre", (t) => {
  const DE_ANTES = AHORA - 3 * DIA;
  fila("pueblos", { chat: A });
  const prestamo = fila("banco_prestamos", { chat: A, proxima: DE_ANTES + DIA });
  const remate = fila("banco_remates", { chat: A, prestamo: prestamo.id, origen: "persona", cierra: DE_ANTES + 2 * HORA });
  const vencido = fila("banco_remates", { chat: A, prestamo: prestamo.id, origen: "persona", cierra: DE_ANTES - HORA });
  const servicio = fila("servicios", { chat: A, tipo: "herido", vence: DE_ANTES - 2 * HORA });
  fila("rachas", { chat: A, usuario: ANA, ultimoDia: diaDe(DE_ANTES, 1) });
  fila("rachas", { chat: A, usuario: BETO, ultimoDia: diaDe(DE_ANTES, 2) });
  const espera = (tipo, id, cuando) => fila("pendientes", { chat: A, usuario: "", tipo, datos: JSON.stringify({ id }), estado: "pendiente", ejecutar_en: cuando, intentos: 3, creado: 5 });
  espera("banco_remate", remate.id, DE_ANTES + 2 * HORA);
  espera("banco_remate", vencido.id, DE_ANTES - HORA);
  espera("servicio_vence", servicio.id, DE_ANTES - 2 * HORA);
  // And one that isn't waiting any more, for a row that comes: what that group already did stays in its file.
  fila("pendientes", { chat: A, usuario: "", tipo: "servicio_vence", datos: JSON.stringify({ id: servicio.id }), estado: "hecho", ejecutar_en: DE_ANTES - 3 * HORA, intentos: 1, creado: 4 });
  // The group it goes into: a job and a reminder running, which aren't the town's.
  fila("changas", { chat: B, vence: DE_ANTES + 2 * HORA });
  const recordatorio = fila("pendientes", { chat: B, usuario: ANA, tipo: "recordatorio", datos: '{"texto":"algo"}', estado: "pendiente", ejecutar_en: DE_ANTES + HORA, intentos: 2, creado: 7 });
  const antes = foto();
  const hecho = cargarEnOtro(t, archivoDe(t, null, { ahora: DE_ANTES }));
  assert.equal(hecho.apagada, false);
  const enB = (tabla, columna) =>
    F.db
      .prepare(`SELECT "${columna}" AS v FROM "${tabla}" WHERE chat = ? ORDER BY "${columna}"`)
      .all(B)
      .map((f) => f.v);
  // What was still running then has as long to go now; what had run out then, hasn't any more now.
  assert.deepEqual(enB("banco_prestamos", "proxima"), [AHORA + DIA]);
  assert.deepEqual(enB("banco_remates", "cierra"), [DE_ANTES - HORA, AHORA + 2 * HORA]);
  assert.deepEqual(enB("servicios", "vence"), [DE_ANTES - 2 * HORA]);
  // A streak alive when the file was made (its last day was that day or the one before) is alive: its last day is
  // yesterday's. One that was already cut then, still is.
  assert.deepEqual(enB("rachas", "ultimoDia"), [diaDe(DE_ANTES, 2), diaDe(AHORA, 1)]);
  assert.deepEqual(
    F.db
      .prepare(`SELECT tipo, estado, ejecutar_en, creado, intentos FROM pendientes WHERE chat = ? ORDER BY ejecutar_en, tipo`)
      .all(B)
      .map((p) => [p.tipo, p.estado, p.ejecutar_en - AHORA, p.creado, p.intentos]),
    [
      // The group's own reminder, as it was.
      ["recordatorio", "pendiente", DE_ANTES + HORA - AHORA, 7, 2],
      // What was already due when the file was made, one after the other and not all together; and each one as new.
      ["servicio_vence", "pendiente", 20_000, AHORA, 0],
      ["banco_remate", "pendiente", 40_000, AHORA, 0],
      ["banco_remate", "pendiente", 2 * HORA, AHORA, 0],
    ],
  );
  assert.equal(uno(`SELECT id FROM pendientes WHERE chat = ? AND tipo = 'recordatorio'`, B).id, recordatorio.id);
  // What the group had running goes on as it was, nothing counts as a stretch nobody could write in, and the group
  // the file is of is as it was.
  assert.deepEqual(enB("changas", "vence"), [DE_ANTES + 2 * HORA]);
  assert.deepEqual(foto().cierres_grupo, []);
  assert.deepEqual(sinElGrupo(B, foto()), sinElGrupo(B, antes));
});

test("un archivo hecho con el bot apagado en su grupo cuenta sus plazos desde que se apagó; y con el bot apagado en el grupo al que va, corren hasta cuando se apagó ahí: .claudia on los corre el resto", async (t) => {
  const DE_ANTES = AHORA - 3 * DIA;
  const APAGADA_ALLA = AHORA - 5 * DIA;
  F.db.prepare(`INSERT INTO chats (remoteJid, apagadoDesde) VALUES (?, ?)`).run(A, APAGADA_ALLA);
  fila("pueblos", { chat: A });
  const prestamo = fila("banco_prestamos", { chat: A, proxima: APAGADA_ALLA + 2 * HORA });
  const remate = fila("banco_remates", { chat: A, prestamo: prestamo.id, origen: "persona", cierra: APAGADA_ALLA - HORA });
  fila("pendientes", { chat: A, usuario: "", tipo: "banco_remate", datos: JSON.stringify({ id: remate.id }), estado: "pendiente", ejecutar_en: APAGADA_ALLA - HORA });
  const recibido = () => archivoDe(t, null, { ahora: DE_ANTES });
  const base = guardar();
  const proxima = () => uno(`SELECT proxima FROM banco_prestamos WHERE chat = ?`, B).proxima;
  const cierre = () => uno(`SELECT ejecutar_en FROM pendientes WHERE chat = ? AND estado = 'pendiente'`, B).ejecutar_en;

  // Into a group the bot is on in: from when it went off there to now.
  assert.equal(cargarEnOtro(t, recibido()).apagada, false);
  assert.deepEqual([proxima(), cierre()], [AHORA + 2 * HORA, AHORA + 20_000]);
  // Neither group is switched on or off by it.
  assert.deepEqual([F.getChat(A).apagadoDesde, F.getChat(B)?.apagadoDesde || 0], [APAGADA_ALLA, 0]);
  // A file that says it went off after it was made isn't believed: from when it was made.
  volver(base);
  F.db.prepare(`UPDATE banco_prestamos SET proxima = ? WHERE chat = ?`).run(DE_ANTES + 2 * HORA, A);
  cargarEnOtro(
    t,
    archivoDe(t, (b) => b.prepare(`UPDATE chats SET apagadoDesde = ? WHERE remoteJid = ?`).run(AHORA + DIA, A), { ahora: DE_ANTES }),
  );
  assert.equal(proxima(), AHORA + 2 * HORA);

  // Into a group it's off in since yesterday: up to then, and what was due isn't spaced out, as nothing runs there.
  volver(base);
  const APAGADA_ACA = AHORA - DIA;
  F.db.prepare(`INSERT INTO chats (remoteJid, apagadoDesde, apagadoPor) VALUES (?, ?, ?)`).run(B, APAGADA_ACA, ANA);
  assert.equal(cargarEnOtro(t, recibido()).apagada, true);
  assert.deepEqual([proxima(), cierre()], [APAGADA_ACA + 2 * HORA, APAGADA_ALLA - HORA]);
  assert.deepEqual([F.getChat(B).apagadoDesde, F.getChat(B).apagadoPor], [APAGADA_ACA, ANA]);
  // Back on, as .claudia on does it.
  const { reanudarPlazos } = await import("../lib/apagado.js");
  reanudarPlazos(B, APAGADA_ACA, AHORA);
  assert.equal(proxima(), AHORA + 2 * HORA);
});

test("con el bot apagado en el grupo al que va desde antes de hacerse el archivo, cada plazo queda tan lejos de cuando se apagó ahí como estaba del archivo: .claudia on los deja donde iban, lo vencido sigue vencido y una racha cortada sigue cortada", async (t) => {
  const { reanudarPlazos } = await import("../lib/apagado.js");
  const DE_ANTES = AHORA - 3 * DIA;
  // Off there for six days: three more than the file has.
  const APAGADA_ACA = AHORA - 6 * DIA;
  fila("pueblos", { chat: A });
  // The bank has no rebound running, and its pressure ran out long ago: a tiny number, as a file made by hand has.
  fila("banco", { chat: A, presion_hasta: 5, rebote_hasta: 0 });
  const prestamo = fila("banco_prestamos", { chat: A, proxima: DE_ANTES + 2 * HORA });
  const remate = fila("banco_remates", { chat: A, prestamo: prestamo.id, origen: "persona", cierra: DE_ANTES + HORA });
  // Run out a day before the file was made, with the bot already off in the group it goes into.
  const servicio = fila("servicios", { chat: A, tipo: "herido", vence: DE_ANTES - DIA });
  const espera = (tipo, id, cuando) => fila("pendientes", { chat: A, usuario: "", tipo, datos: JSON.stringify({ id }), estado: "pendiente", ejecutar_en: cuando });
  espera("banco_remate", remate.id, DE_ANTES + HORA);
  espera("servicio_vence", servicio.id, DE_ANTES - DIA);
  // A streak alive when the file was made, and one cut the day before: its last day is after the bot went off there.
  fila("rachas", { chat: A, usuario: ANA, ultimoDia: diaDe(DE_ANTES, 1) });
  fila("rachas", { chat: A, usuario: BETO, ultimoDia: diaDe(DE_ANTES, 2) });
  // What the group it goes into had running when the bot went off there.
  F.db.prepare(`INSERT INTO chats (remoteJid, apagadoDesde, apagadoPor) VALUES (?, ?, ?)`).run(B, APAGADA_ACA, ANA);
  fila("changas", { chat: B, vence: APAGADA_ACA + HORA });
  const uno = (sql) => F.db.prepare(sql).get(B);
  const plazos = () => ({
    proxima: uno(`SELECT proxima AS v FROM banco_prestamos WHERE chat = ?`).v,
    cierra: uno(`SELECT cierra AS v FROM banco_remates WHERE chat = ?`).v,
    vence: uno(`SELECT vence AS v FROM servicios WHERE chat = ?`).v,
    banco: Object.values(uno(`SELECT presion_hasta, rebote_hasta FROM banco WHERE chat = ?`)),
    esperan: F.db
      .prepare(`SELECT tipo, ejecutar_en FROM pendientes WHERE chat = ? AND estado = 'pendiente' ORDER BY tipo`)
      .all(B)
      .map((p) => [p.tipo, p.ejecutar_en]),
    rachas: F.db
      .prepare(`SELECT usuario, ultimoDia FROM rachas WHERE chat = ? ORDER BY usuario`)
      .all(B)
      .map((r) => [r.usuario, r.ultimoDia]),
    changa: uno(`SELECT vence AS v FROM changas WHERE chat = ?`).v,
  });

  assert.equal(cargarEnOtro(t, archivoDe(t, null, { ahora: DE_ANTES })).apagada, true);
  // As far from when the bot went off there as each was from the file: three days earlier, all of them, and the days.
  assert.deepEqual(plazos(), {
    proxima: APAGADA_ACA + 2 * HORA,
    cierra: APAGADA_ACA + HORA,
    vence: APAGADA_ACA - DIA,
    // None left at zero or below, which reads as having none; and what had none, still has none.
    banco: [1, 0],
    esperan: [
      ["banco_remate", APAGADA_ACA + HORA],
      ["servicio_vence", APAGADA_ACA - DIA],
    ],
    rachas: [
      [ANA, diaDe(APAGADA_ACA, 1)],
      [BETO, diaDe(APAGADA_ACA, 2)],
    ],
    changa: APAGADA_ACA + HORA,
  });
  assert.deepEqual([F.getChat(B).apagadoDesde, foto().cierres_grupo], [APAGADA_ACA, []]);

  // Back on, as .claudia on does it: what was ahead in the file is as far ahead now, what had run out then hasn't any
  // more now, and of the two streaks, the one that was alive.
  reanudarPlazos(B, APAGADA_ACA, AHORA);
  assert.deepEqual(plazos(), {
    proxima: AHORA + 2 * HORA,
    cierra: AHORA + HORA,
    vence: APAGADA_ACA - DIA,
    banco: [1, 0],
    esperan: [
      ["banco_remate", AHORA + HORA],
      ["servicio_vence", APAGADA_ACA - DIA],
    ],
    rachas: [
      [ANA, diaDe(AHORA, 1)],
      [BETO, diaDe(APAGADA_ACA, 2)],
    ],
    changa: AHORA + HORA,
  });

  // A file that says it was made later than now was made now, for this: what it has ahead is as far from when the bot
  // went off there as it is from now, and not further back.
  F.db.prepare(`UPDATE banco_prestamos SET proxima = ? WHERE chat = ?`).run(AHORA + 2 * HORA, A);
  cargarEnOtro(
    t,
    archivoDe(t, (b) => b.prepare(`UPDATE backup_info SET valor = ? WHERE clave = 'fecha'`).run(String(AHORA + 30 * DIA))),
  );
  assert.equal(plazos().proxima, APAGADA_ACA + 2 * HORA);
});
