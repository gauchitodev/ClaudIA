import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { prepararBase, clienteFalso } from "./helpers.mjs";

// The groups: the one things come from, the one they go to, and one more that nothing touches.
const VIEJO = "120363000000000001@g.us";
const NUEVO = "120363000000000002@g.us";
const OTRO = "120363000000000003@g.us";
const ANA = "ana@lid";
const BETO = "beto@lid";
const CARO = "caro@lid";
const DANI = "dani@lid";
const EVA = "eva@lid";
const NUMERO_CARO = "59899000003@s.whatsapp.net";
const NUMERO_EVA = "59899000005@s.whatsapp.net";
const OWNER = { sender: "owner@lid", senderJid: "59899111222@s.whatsapp.net" };
const DIA = 86400e3;

// A group's settings, column by column, as the module has to take them: written here and not taken from it, so that
// one it stopped copying, or a new column nobody said what to do with, shows. Copied as they are, switched as their
// commands do it, and left as they are here.
const SE_COPIAN = ["adminMode", "adultMode", "antiStatus", "antiGroups", "antiChannels", "antiInstagram", "antiTiktok", "antiTelegram", "allAntiLinks", "antiLiveLocation", "antiViewOnce", "antiStickerSonido", "antiFlood", "detect", "antiDelete", "welcome", "mentions", "mostrarCanal", "canalReenviado", "canalVeces", "canalCada", "canalEtiqueta", "blacklistMode", "games", "casino", "diversion", "convertidores", "reactions", "preguntaDia", "triviaRelampago", "recapSemanal", "charla", "saludos", "saludoCumple", "monedas", "ascensos", "changas", "espias", "encargos", "eco", "compraventa", "tags", "tagsSoloAdmins", "tagsSacarse", "catalogoAuto", "mercadosSolos", "mercadosEnHorario", "stickersAuto", "playCorto", "reglas", "plantilla", "redes", "voz", "horarioJuegos", "juegosApagados", "linksReglas"];
const PROPIAS = ["iniciativa", "diarioDesde", "horarioGrupo"];
const QUEDAN = ["remoteJid", "isBanned", "apagadoDesde", "apagadoPor", "mensajesDesde", "mensajesPor", "mensajesOnDesde", "pueblo", "grupoCerradoPorHorario", "horarioGrupoFalla", "catalogoMostrado", "catalogoMensaje", "canalFaltan"];
// The texts' values in the group things come from.
const TEXTOS_ALLA = { reglas: "Nada de spam", plantilla: "#vendo qué · precio", redes: JSON.stringify({ instagram: "losdesiempre" }), voz: "audios", horarioJuegos: "10:00-22:00", juegosApagados: JSON.stringify(["mines"]), canalEtiqueta: "HOLAAAAAA", canalVeces: 6, canalCada: 10, linksReglas: JSON.stringify({ permitidos: ["youtube.com"], prohibidos: ["*casino*"], personas: ["eva@lid"] }) };

let F, G, P, plugin, INICIATIVA;

before(async () => {
  ({ F } = await prepararBase("importar-grupo"));
  G = await import("../lib/importar-grupo.js");
  P = await import("../plugins/owner-importstats.js");
  plugin = P.default;
  ({ INICIATIVA } = await import("../lib/iniciativa.js"));
});

beforeEach(() => {
  for (const tabla of ["users", "chats", "antecedentes", "lista_negra", "roles_grupo", "chat_blacklist", "colmena_apps_grupos", "memoria_grupo", "diario_grupo", "iniciativa_estado", "actividad_diaria", "cierres_grupo", "alertas_compraventa", "espias_agentes"]) F.db.prepare(`DELETE FROM ${tabla}`).run();
  P._olvidar();
  P._dep.ahora = () => Date.now();
});

// Someone's data in each group (users.inGroup), as it's stored.
function persona(lid, inGroup) {
  F.db.prepare(`INSERT INTO users (lid, jid, pushName, inGroup) VALUES (?, '', ?, ?) ON CONFLICT(lid) DO UPDATE SET inGroup = excluded.inGroup`).run(lid, lid.split("@")[0], JSON.stringify(inGroup));
}
const enGrupo = (lid, chat) => F.getUser(lid).inGroup[chat];
const filas = (sql, ...args) => F.db.prepare(sql).all(...args);
const grupo = (...chats) => {
  for (const chat of chats) F.db.prepare(`INSERT OR IGNORE INTO chats (remoteJid) VALUES (?)`).run(chat);
};
const fallaAlInsertar = (tabla) => F.db.exec(`CREATE TEMP TRIGGER falla_${tabla} BEFORE INSERT ON ${tabla} BEGIN SELECT RAISE(ABORT, 'falla de prueba'); END`);
const sinFalla = (tabla) => F.db.exec(`DROP TRIGGER falla_${tabla}`);

// ---------- the record ----------

function advertencia(chat, usuario, motivo, fecha, { quitadaPor = null, quitadaEn = null, expulso = 0 } = {}) {
  F.db.prepare(`INSERT INTO antecedentes (chat, usuario, tipo, motivo, dadoPor, fecha, quitadaPor, quitadaEn, expulso) VALUES (?, ?, 'advertencia', ?, 'mod@lid', ?, ?, ?, ?)`).run(chat, usuario, motivo, fecha, quitadaPor, quitadaEn, expulso);
}
function negra(chat, jid, lid, motivo) {
  F.db.prepare(`INSERT INTO lista_negra (chat, jid, lid, reason, dateAdded, addedBy) VALUES (?, ?, ?, ?, ?, 'mod@lid')`).run(chat, jid, lid, motivo, 1000);
}
const anotadas = (chat) => filas(`SELECT usuario, tipo, motivo, dadoPor, fecha, quitadaPor, quitadaEn, expulso FROM antecedentes WHERE chat = ? ORDER BY id`, chat);
const listaNegra = (chat) => filas(`SELECT jid, lid, reason, dateAdded, addedBy FROM lista_negra WHERE chat = ? ORDER BY jid`, chat);
// .antecedentes of someone, without what's of the row itself (its id and group).
const sinFila = (a) => ({ ...a, ultimas: a.ultimas.map(({ id, chat, ...resto }) => resto) });

test("copiarAntecedentes: trae lo anotado en su orden, las advertencias vigentes, los silenciados y la lista negra, en lugar de los de acá; lo demás de cada uno, el otro grupo y la lista de todos quedan como estaban", () => {
  // There: Ana with four warnings, the first taken away by .unwarn and the third the one that removed her, and one
  // standing; Beto silenced, with none.
  persona(ANA, { [VIEJO]: { warn: 1, messageCount: 50 }, [NUEVO]: { messageCount: 7, afk: -1 } });
  persona(BETO, { [VIEJO]: { mute: true } });
  // Here: Caro, with two warnings standing and silenced. In another group, one more.
  persona(CARO, { [NUEVO]: { warn: 2, mute: true, messageCount: 3 }, [OTRO]: { warn: 1 } });
  // Dani, there with what a group's data starts with and nothing else: none of it comes.
  persona(DANI, { [VIEJO]: { afk: -1, afkReason: "", mute: false, warn: 0, messageCount: 5 } });
  advertencia(VIEJO, ANA, "spam", 1000, { quitadaPor: "mod@lid", quitadaEn: 1500 });
  advertencia(VIEJO, ANA, "insultos", 2000);
  advertencia(NUEVO, CARO, "acá", 2500);
  advertencia(VIEJO, BETO, "le dio mute a todos", 2700, { quitadaPor: "mod@lid", quitadaEn: 2800 });
  advertencia(VIEJO, ANA, "flood", 3000, { expulso: 1 });
  advertencia(OTRO, CARO, "en otro", 3500);
  advertencia(VIEJO, ANA, "de nuevo", 4000);
  negra(VIEJO, "59899000001@s.whatsapp.net", "estafa@lid", "estafa");
  negra(NUEVO, "59899000002@s.whatsapp.net", null, "de acá");
  negra("*", "59899000003@s.whatsapp.net", null, "de todos");
  const alla = { ana: F.antecedentesDe(ANA, VIEJO), anotadas: anotadas(VIEJO), negra: listaNegra(VIEJO) };
  const otro = anotadas(OTRO);

  assert.deepEqual(G.copiarAntecedentes(VIEJO, NUEVO), { anotadas: 5, vigentes: 1, silenciados: 1, listaNegra: 1 });

  assert.deepEqual(anotadas(NUEVO), alla.anotadas);
  // What .antecedentes says of each warning goes by their order: it's the same here.
  assert.deepEqual(sinFila(F.antecedentesDe(ANA, NUEVO)), sinFila(alla.ana));
  assert.deepEqual(
    F.antecedentesDe(ANA, NUEVO).ultimas.map((a) => a.estado),
    ["vigente", "expulso", "cerrada", "quitada"],
  );
  assert.deepEqual(enGrupo(ANA, NUEVO), { messageCount: 7, afk: -1, warn: 1 });
  assert.deepEqual(enGrupo(BETO, NUEVO), { mute: true });
  assert.deepEqual(enGrupo(CARO, NUEVO), { messageCount: 3 }, "what Caro had here goes");
  assert.equal(enGrupo(DANI, NUEVO), undefined);
  assert.equal(F.antecedentesDe(CARO, NUEVO).total, 0);
  assert.deepEqual(listaNegra(NUEVO), alla.negra);
  // There, in the other group and on everybody's list, as it was.
  assert.deepEqual({ ana: F.antecedentesDe(ANA, VIEJO), anotadas: anotadas(VIEJO), negra: listaNegra(VIEJO) }, alla);
  assert.deepEqual(anotadas(OTRO), otro);
  assert.deepEqual(enGrupo(CARO, OTRO), { warn: 1 });
  assert.equal(listaNegra("*").length, 1);
});

test("copiarAntecedentes: todo o nada, si algo falla en el medio no cambia nada", () => {
  persona(ANA, { [VIEJO]: { warn: 2 } });
  persona(CARO, { [NUEVO]: { warn: 1 } });
  advertencia(VIEJO, ANA, "spam", 1000);
  advertencia(NUEVO, CARO, "acá", 2000);
  negra(VIEJO, "59899000001@s.whatsapp.net", null, "estafa");
  const aca = anotadas(NUEVO);
  fallaAlInsertar("lista_negra");
  try {
    assert.throws(() => G.copiarAntecedentes(VIEJO, NUEVO), /falla de prueba/);
  } finally {
    sinFalla("lista_negra");
  }
  assert.deepEqual(anotadas(NUEVO), aca);
  assert.deepEqual(enGrupo(CARO, NUEVO), { warn: 1 });
  assert.equal(enGrupo(ANA, NUEVO), undefined);
});

test("copiarAntecedentes, copiarConfig, copiarMemoria y sumarPreferencias: solo entre dos grupos distintos", async () => {
  for (const copiar of [G.copiarAntecedentes, G.copiarMemoria, G.sumarPreferencias]) {
    assert.throws(() => copiar(VIEJO, VIEJO), /dos grupos distintos/);
    assert.throws(() => copiar("59899000001@s.whatsapp.net", NUEVO), /dos grupos distintos/);
    assert.throws(() => copiar(VIEJO, "59899000001@s.whatsapp.net"), /dos grupos distintos/);
  }
  await assert.rejects(G.copiarConfig(VIEJO, VIEJO), /dos grupos distintos/);
  await assert.rejects(G.copiarConfig(VIEJO, NUEVO), /allá no hay configuración/);
});

test("gruposConAntecedentes: los grupos con algo anotado, advertencias vigentes, silenciados o lista negra, menos el de acá y la lista de todos, el de charla más reciente primero", () => {
  persona(ANA, { [VIEJO]: { warn: 1 }, [OTRO]: { warn: 0, mute: false } });
  persona(BETO, { [OTRO]: { mute: true } });
  persona(CARO, { [NUEVO]: { warn: 1 } });
  advertencia(VIEJO, ANA, "spam", 1000);
  advertencia(VIEJO, CARO, "flood", 2000);
  negra(VIEJO, "59899000001@s.whatsapp.net", null, "estafa");
  negra(VIEJO, "59899000002@s.whatsapp.net", null, "estafa");
  negra("120363000000000004@g.us", "59899000003@s.whatsapp.net", null, "estafa");
  negra("*", "59899000004@s.whatsapp.net", null, "de todos");
  F.db.prepare(`INSERT INTO actividad_diaria (chat, usuario, fecha, mensajes) VALUES (?, ?, ?, 1)`).run(OTRO, ANA, "2026-12-10");
  F.db.prepare(`INSERT INTO actividad_diaria (chat, usuario, fecha, mensajes) VALUES (?, ?, ?, 1)`).run(VIEJO, ANA, "2026-12-01");
  assert.deepEqual(G.gruposConAntecedentes(NUEVO), [
    { chat: OTRO, personas: 1, listaNegra: 0, ultimo: "2026-12-10" },
    { chat: VIEJO, personas: 2, listaNegra: 2, ultimo: "2026-12-01" },
    { chat: "120363000000000004@g.us", personas: 0, listaNegra: 1, ultimo: null },
  ]);
  assert.ok(G.gruposConAntecedentes().some((g) => g.chat === NUEVO), "sin excepción, también el de acá");
  assert.deepEqual(G.resumenAntecedentes(VIEJO), { anotadas: 2, vigentes: 1, silenciados: 0, listaNegra: 2 });
  // A count of 0 and a mute taken away are nothing.
  assert.deepEqual(G.resumenAntecedentes(OTRO), { anotadas: 0, vigentes: 0, silenciados: 1, listaNegra: 0 });
});

// ---------- the settings ----------

const config = (chat) => F.getChat(chat);
const columnasDeConfig = () => F.db.prepare(`PRAGMA table_info(chats)`).all();
// Each setting copied as it is, other than the one a group starts with.
function configurarDistinto(chat) {
  grupo(chat);
  const valores = { ...TEXTOS_ALLA };
  for (const c of columnasDeConfig()) if (SE_COPIAN.includes(c.name) && !(c.name in valores)) valores[c.name] = c.dflt_value === "1" ? 0 : 1;
  F.updateChat(chat, valores);
}
const roles = (chat) => filas(`SELECT usuario, rol, dadoPor, fecha FROM roles_grupo WHERE chat = ? ORDER BY usuario`, chat);
const bloqueados = (chat) => filas(`SELECT command FROM chat_blacklist WHERE remoteJid = ? ORDER BY command`, chat).map((f) => f.command);
const apps = (chat) => filas(`SELECT app, desde FROM colmena_apps_grupos WHERE chat = ? ORDER BY app`, chat);
const rol = (chat, usuario, r, fecha = 1000) => F.db.prepare(`INSERT INTO roles_grupo (chat, usuario, rol, dadoPor, fecha) VALUES (?, ?, ?, 'owner@lid', ?)`).run(chat, usuario, r, fecha);
const bloquear = (chat, comando) => F.db.prepare(`INSERT INTO chat_blacklist (remoteJid, command) VALUES (?, ?)`).run(chat, comando);
const app = (chat, nombre, desde = 1000) => F.db.prepare(`INSERT INTO colmena_apps_grupos (chat, app, desde) VALUES (?, ?, ?)`).run(chat, nombre, desde);
// A client that keeps what's asked of the group's settings (open, closed).
function cliente() {
  const client = clienteFalso();
  client.groupFetchAllParticipating = async () => ({ [VIEJO]: { id: VIEJO, subject: "Los de siempre" }, [NUEVO]: { id: NUEVO, subject: "Los de siempre 2" } });
  client.ajustes = [];
  client.groupSettingUpdate = async (chat, ajuste) => client.ajustes.push([chat, ajuste]);
  return client;
}

test("la configuración: cada columna de un grupo dice si se trae tal cual, como con su comando, o si queda como está", () => {
  const columnas = columnasDeConfig().map((c) => c.name);
  assert.deepEqual([...SE_COPIAN, ...PROPIAS, ...QUEDAN].sort(), [...columnas].sort());
  assert.deepEqual([...Object.keys(G.INTERRUPTORES), ...Object.keys(G.TEXTOS)].sort(), [...SE_COPIAN].sort());
  assert.deepEqual(Object.keys(G.PROPIAS).sort(), [...PROPIAS].sort());
  assert.deepEqual([...G.QUEDAN].sort(), [...QUEDAN].sort());
});

test("copiarConfig: trae cada interruptor y texto, los roles del bot, los comandos bloqueados y las apps, en lugar de los de acá; si el bot anda, el pueblo y cómo están las cosas quedan como estaban, y el otro grupo también", async () => {
  configurarDistinto(VIEJO);
  F.updateChat(VIEJO, { isBanned: 1, apagadoDesde: 5, apagadoPor: ANA, mensajesDesde: 5, mensajesPor: ANA, mensajesOnDesde: 3, pueblo: 1, grupoCerradoPorHorario: 1, horarioGrupoFalla: 7, catalogoMostrado: 9, catalogoMensaje: "MSG allá" });
  grupo(NUEVO, OTRO);
  F.updateChat(NUEVO, { mensajesDesde: 9, mensajesPor: BETO, mensajesOnDesde: 7, catalogoMostrado: 11, catalogoMensaje: "MSG acá" });
  rol(VIEJO, ANA, "admin");
  rol(VIEJO, BETO, "mod", 2000);
  rol(NUEVO, CARO, "admin");
  rol(OTRO, CARO, "mod");
  bloquear(VIEJO, "casino");
  bloquear(VIEJO, "slot");
  bloquear(NUEVO, "ppt");
  app(VIEJO, "navidad");
  app(NUEVO, "trivia");
  app(OTRO, "trivia");
  const alla = { config: config(VIEJO), roles: roles(VIEJO), bloqueados: bloqueados(VIEJO), apps: apps(VIEJO) };
  const aca = config(NUEVO);
  const otro = { config: config(OTRO), roles: roles(OTRO), bloqueados: bloqueados(OTRO), apps: apps(OTRO) };

  assert.deepEqual(await G.copiarConfig(VIEJO, NUEVO, { client: cliente() }), { horario: null, pueblo: true });

  const ahora = config(NUEVO);
  for (const c of SE_COPIAN) assert.equal(ahora[c], alla.config[c], c);
  for (const c of QUEDAN) assert.equal(ahora[c], aca[c], c);
  for (const c of PROPIAS) assert.equal(ahora[c], aca[c], `${c}: igual en los dos, no se toca`);
  assert.deepEqual(roles(NUEVO), alla.roles);
  assert.deepEqual(bloqueados(NUEVO), ["casino", "slot"]);
  assert.deepEqual(apps(NUEVO), [{ app: "navidad", desde: 1000 }]);
  assert.deepEqual({ config: config(VIEJO), roles: roles(VIEJO), bloqueados: bloqueados(VIEJO), apps: apps(VIEJO) }, alla);
  assert.deepEqual({ config: config(OTRO), roles: roles(OTRO), bloqueados: bloqueados(OTRO), apps: apps(OTRO) }, otro);
  // Nothing left to change.
  assert.equal(G.hayCambios(G.cambiosDeConfig(VIEJO, NUEVO)), false);
});

test("copiarConfig: un grupo que todavía no tenía configuración queda con la de allá", async () => {
  grupo(VIEJO);
  F.updateChat(VIEJO, { casino: 0, reglas: "Nada de spam" });
  assert.equal(config(NUEVO), null);
  await G.copiarConfig(VIEJO, NUEVO, { client: cliente() });
  assert.equal(config(NUEVO).casino, 0);
  assert.equal(config(NUEVO).reglas, "Nada de spam");
});

test("copiarConfig: la iniciativa y el diario se prenden y se apagan como con .iniciativa y .diario", async () => {
  const ahora = Date.parse("2026-12-11T15:00:00");
  grupo(VIEJO, NUEVO);
  F.updateChat(VIEJO, { iniciativa: 1, diarioDesde: ahora - 5 * DIA });
  F.guardarEstadoIniciativa(NUEVO, { ultimoVistazo: ahora - 10 * DIA });
  await G.copiarConfig(VIEJO, NUEVO, { client: cliente(), ahora });
  assert.equal(config(NUEVO).iniciativa, 1);
  assert.equal(F.estadoIniciativa(NUEVO).ultimoVistazo, ahora - INICIATIVA.PRIMERA_LECTURA_MS, "su primer vistazo lee media hora para atrás");
  assert.equal(config(NUEVO).diarioDesde, ahora, "el diario anota desde ahora, no lo que se dijo antes acá");

  // Off there and on here: off.
  F.updateChat(VIEJO, { iniciativa: 0, diarioDesde: 0 });
  await G.copiarConfig(VIEJO, NUEVO, { client: cliente(), ahora: ahora + DIA });
  assert.equal(config(NUEVO).iniciativa, 0);
  assert.equal(F.estadoIniciativa(NUEVO).proximoVistazo, 0);
  assert.equal(config(NUEVO).diarioDesde, 0);

  // On in both: the diary here goes on from its own day.
  F.updateChat(VIEJO, { diarioDesde: ahora - 9 * DIA });
  F.updateChat(NUEVO, { diarioDesde: ahora - 2 * DIA });
  await G.copiarConfig(VIEJO, NUEVO, { client: cliente(), ahora: ahora + 2 * DIA });
  assert.equal(config(NUEVO).diarioDesde, ahora - 2 * DIA);
});

test("copiarConfig: el horario del grupo se pone como con .horariogrupo, y sacarlo abre el grupo que había cerrado, o dice que no pudo", async () => {
  grupo(VIEJO, NUEVO);
  F.updateChat(VIEJO, { horarioGrupo: "08:00-23:00" });
  F.updateChat(NUEVO, { horarioGrupoFalla: 5 });
  assert.deepEqual(await G.copiarConfig(VIEJO, NUEVO, { client: cliente() }), { horario: null, pueblo: null });
  assert.equal(config(NUEVO).horarioGrupo, "08:00-23:00");
  assert.equal(config(NUEVO).horarioGrupoFalla, 0, "puesto de nuevo, lo intenta enseguida");

  // Taken away: the group its hours had closed opens.
  F.updateChat(VIEJO, { horarioGrupo: "" });
  F.updateChat(NUEVO, { grupoCerradoPorHorario: 1 });
  const client = cliente();
  assert.deepEqual(await G.copiarConfig(VIEJO, NUEVO, { client }), { horario: { ok: true, mensaje: "🌙 Listo, saqué el horario del grupo: queda abierto hasta que un admin lo cierre a mano." }, pueblo: null });
  assert.deepEqual(client.ajustes, [[NUEVO, "not_announcement"]]);
  assert.equal(config(NUEVO).horarioGrupo, "");
  assert.equal(config(NUEVO).grupoCerradoPorHorario, 0);

  // Without being admin, it's left closed, and it says so.
  F.updateChat(NUEVO, { horarioGrupo: "08:00-23:00", grupoCerradoPorHorario: 1 });
  const sinAdmin = cliente();
  sinAdmin.groupSettingUpdate = async () => {
    throw new Error("not-authorized");
  };
  const r = await G.copiarConfig(VIEJO, NUEVO, { client: sinAdmin });
  assert.equal(r.horario.mensaje, "🌙 Listo, saqué el horario del grupo. Lo dejé cerrado porque no pude abrirlo (no soy admin): abrilo a mano.");

  // If taking them away fails, the rest is done all the same, and it says how to take them away.
  F.updateChat(NUEVO, { horarioGrupo: "08:00-23:00", grupoCerradoPorHorario: 0, casino: 0 });
  F.db.exec(`CREATE TEMP TRIGGER falla_horario BEFORE UPDATE OF horarioGrupo ON chats WHEN NEW.horarioGrupo = '' BEGIN SELECT RAISE(ABORT, 'falla de prueba'); END`);
  try {
    assert.deepEqual(await G.copiarConfig(VIEJO, NUEVO, { client: cliente() }), { horario: { ok: false, mensaje: "🌙 No pude sacar el horario de este grupo: sacalo con *.horariogrupo off*." }, pueblo: null });
  } finally {
    F.db.exec(`DROP TRIGGER falla_horario`);
  }
  assert.equal(config(NUEVO).casino, 1);
  assert.equal(config(NUEVO).horarioGrupo, "08:00-23:00");
});

test("copiarConfig: todo o nada, si algo falla en el medio no cambia nada, ni la iniciativa ni el diario", async () => {
  configurarDistinto(VIEJO);
  F.updateChat(VIEJO, { iniciativa: 1, diarioDesde: 5, horarioGrupo: "08:00-23:00" });
  grupo(NUEVO);
  rol(NUEVO, CARO, "admin");
  app(VIEJO, "navidad");
  const aca = config(NUEVO);
  fallaAlInsertar("colmena_apps_grupos");
  try {
    await assert.rejects(G.copiarConfig(VIEJO, NUEVO, { client: cliente() }), /falla de prueba/);
  } finally {
    sinFalla("colmena_apps_grupos");
  }
  assert.deepEqual(config(NUEVO), aca);
  assert.deepEqual(roles(NUEVO), [{ usuario: CARO, rol: "admin", dadoPor: "owner@lid", fecha: 1000 }]);
  // Hours there it can't read, as .horariogrupo wouldn't have kept them: nothing either.
  F.db.prepare(`DELETE FROM colmena_apps_grupos`).run();
  F.updateChat(VIEJO, { horarioGrupo: "de mañana" });
  await assert.rejects(G.copiarConfig(VIEJO, NUEVO, { client: cliente() }), /no entiendo el horario del grupo de allá \(de mañana\)/);
  assert.deepEqual(config(NUEVO), aca);
});

test("cambiosDeConfig: qué prende, qué apaga, qué textos trae, los roles, comandos bloqueados y apps si son otros, y el pueblo si allá no está igual, sin cambiar nada", () => {
  assert.equal(G.cambiosDeConfig(VIEJO, NUEVO), null, "sin configuración allá, nada");
  grupo(VIEJO);
  assert.deepEqual(G.cambiosDeConfig(VIEJO, NUEVO), { modo: "amigos", prende: [], apaga: [], cambia: [], roles: null, bloqueados: null, apps: null, pueblo: null }, "sin fila acá, como empieza un grupo");
  F.updateChat(VIEJO, { antiFlood: 1, casino: 0, mercadosSolos: 1, iniciativa: 1, diarioDesde: 5, reglas: "Nada de spam", horarioGrupo: "08:00-23:00", pueblo: 1 });
  grupo(NUEVO);
  F.updateChat(NUEVO, { charla: 0, redes: JSON.stringify({ instagram: "otro" }) });
  rol(VIEJO, ANA, "admin");
  rol(VIEJO, BETO, "mod");
  rol(NUEVO, CARO, "mod");
  bloquear(VIEJO, "casino");
  app(NUEVO, "trivia");
  const antes = config(NUEVO);
  assert.deepEqual(G.cambiosDeConfig(VIEJO, NUEVO), {
    modo: "amigos",
    prende: [".antiflood", ".charla", ".mercadosauto", ".iniciativa", ".diario"],
    apaga: [".casino"],
    cambia: ["las reglas (.reglas)", "las redes del grupo (.redes)", "el horario del grupo (.horariogrupo)"],
    roles: { alla: { admin: 1, mod: 1 }, aca: { admin: 0, mod: 1 } },
    bloqueados: { alla: 1, aca: 0 },
    apps: { alla: 0, aca: 1 },
    pueblo: true,
  });
  assert.equal(G.hayCambios(G.cambiosDeConfig(VIEJO, NUEVO)), true);
  assert.deepEqual(config(NUEVO), antes);
  // The same people with the same roles, given by someone else or on another day, are the same roles.
  F.db.prepare(`DELETE FROM roles_grupo`).run();
  rol(VIEJO, ANA, "admin", 1);
  rol(NUEVO, ANA, "admin", 2);
  assert.equal(G.cambiosDeConfig(VIEJO, NUEVO).roles, null);
  // Only the apps, or only the blocked commands, are something to change too.
  F.db.prepare(`UPDATE chats SET antiFlood = 0, casino = 1, mercadosSolos = 0, iniciativa = 0, diarioDesde = 0, reglas = '', horarioGrupo = '', charla = 1, redes = '{}'`).run();
  F.db.prepare(`DELETE FROM chat_blacklist`).run();
  assert.deepEqual(G.cambiosDeConfig(VIEJO, NUEVO), { modo: "amigos", prende: [], apaga: [], cambia: [], roles: null, bloqueados: null, apps: { alla: 0, aca: 1 }, pueblo: true });
  assert.equal(G.hayCambios(G.cambiosDeConfig(VIEJO, NUEVO)), true);
  F.db.prepare(`DELETE FROM colmena_apps_grupos`).run();
  bloquear(NUEVO, "ppt");
  assert.equal(G.hayCambios(G.cambiosDeConfig(VIEJO, NUEVO)), true);
});

test("gruposConConfig: los grupos que el bot conoce, menos el de acá, con su modo, el de charla más reciente primero", () => {
  grupo(VIEJO, NUEVO, OTRO, "59899000001@s.whatsapp.net");
  F.updateChat(OTRO, { games: 0, diversion: 0, convertidores: 0, charla: 0, saludos: 0, saludoCumple: 0, monedas: 0, ascensos: 0, recapSemanal: 0 });
  F.db.prepare(`INSERT INTO actividad_diaria (chat, usuario, fecha, mensajes) VALUES (?, ?, ?, 1)`).run(OTRO, ANA, "2026-12-10");
  assert.deepEqual(G.gruposConConfig(NUEVO), [
    { chat: OTRO, modo: "compraventa", ultimo: "2026-12-10" },
    { chat: VIEJO, modo: "amigos", ultimo: null },
  ]);
});

// ---------- Claudia's memory ----------

function nota(chat, texto, autor, fecha) {
  F.db.prepare(`INSERT INTO memoria_grupo (chat, texto, autor, fecha) VALUES (?, ?, ?, ?)`).run(chat, texto, autor, fecha);
}
const notas = (chat) => filas(`SELECT texto, autor, fecha FROM memoria_grupo WHERE chat = ? ORDER BY id`, chat);
const diario = (chat) => filas(`SELECT dia, texto, hasta FROM diario_grupo WHERE chat = ? ORDER BY dia`, chat);
function dia(chat, fecha, texto) {
  F.db.prepare(`INSERT INTO diario_grupo (chat, dia, texto, hasta) VALUES (?, ?, ?, ?)`).run(chat, fecha, texto, 1000);
}

test("copiarMemoria: trae lo que aprendió de cada uno y cuándo le habló por última vez, y las notas del grupo en su orden, en lugar de lo de acá; el diario, lo demás de cada uno y el otro grupo quedan como estaban", async () => {
  const anaAlla = [
    { dato: "toma mate amargo", fecha: 100 },
    { dato: "rinde física", fecha: 200, cuando: "2026-12-20" },
  ];
  persona(ANA, { [VIEJO]: { memoria: anaAlla, ultimaCharla: 300, warn: 1 }, [NUEVO]: { memoria: [{ dato: "vive en el Cerro", fecha: 50 }], ultimaCharla: 60, messageCount: 4 } });
  // Kept before the dates, as one text.
  persona(BETO, { [VIEJO]: { memoria: "toca la guitarra | es de Peñarol" } });
  persona(CARO, { [NUEVO]: { memoria: [{ dato: "tiene un perro", fecha: 70 }], ultimaCharla: 80 }, [OTRO]: { memoria: [{ dato: "en otro", fecha: 1 }] } });
  // Dani: she forgot all she knew of her there, and never talked to her.
  persona(DANI, { [VIEJO]: { memoria: "", ultimaCharla: 0, messageCount: 5 } });
  nota(VIEJO, "El asado es los sábados", ANA, 10);
  nota(NUEVO, "Nota de acá", CARO, 15);
  nota(VIEJO, "Beto trae el vino", BETO, 20);
  nota(OTRO, "Nota de otro", CARO, 40);
  dia(VIEJO, "2026-12-10", "Se habló del asado");
  dia(NUEVO, "2026-12-10", "Acá se habló de fútbol");
  const alla = notas(VIEJO);

  assert.deepEqual(G.copiarMemoria(VIEJO, NUEVO), { personas: 2, notas: 2 });

  assert.deepEqual(enGrupo(ANA, NUEVO), { memoria: anaAlla, ultimaCharla: 300, messageCount: 4 });
  assert.deepEqual(enGrupo(BETO, NUEVO), { memoria: "toca la guitarra | es de Peñarol" });
  assert.deepEqual(enGrupo(CARO, NUEVO), {}, "lo que sabía de Caro acá se va");
  assert.equal(enGrupo(DANI, NUEVO), undefined);
  const { recuerdosDe } = await import("../lib/memoria-persona.js");
  assert.deepEqual(recuerdosDe(ANA, NUEVO), recuerdosDe(ANA, VIEJO));
  assert.deepEqual(notas(NUEVO), alla);
  assert.deepEqual(diario(NUEVO), [{ dia: "2026-12-10", texto: "Acá se habló de fútbol", hasta: 1000 }]);
  // There and in the other group, as it was.
  assert.deepEqual(notas(VIEJO), alla);
  assert.deepEqual(enGrupo(ANA, VIEJO), { memoria: anaAlla, ultimaCharla: 300, warn: 1 });
  assert.deepEqual(enGrupo(CARO, OTRO), { memoria: [{ dato: "en otro", fecha: 1 }] });
  assert.deepEqual(notas(OTRO), [{ texto: "Nota de otro", autor: CARO, fecha: 40 }]);
});

test("copiarMemoria: todo o nada, si algo falla en el medio no cambia nada", () => {
  persona(ANA, { [VIEJO]: { memoria: [{ dato: "toma mate", fecha: 1 }] }, [NUEVO]: { memoria: [{ dato: "vive en el Cerro", fecha: 2 }] } });
  nota(VIEJO, "El asado es los sábados", ANA, 10);
  nota(NUEVO, "Nota de acá", ANA, 20);
  fallaAlInsertar("memoria_grupo");
  try {
    assert.throws(() => G.copiarMemoria(VIEJO, NUEVO), /falla de prueba/);
  } finally {
    sinFalla("memoria_grupo");
  }
  assert.deepEqual(enGrupo(ANA, NUEVO), { memoria: [{ dato: "vive en el Cerro", fecha: 2 }] });
  assert.deepEqual(notas(NUEVO), [{ texto: "Nota de acá", autor: ANA, fecha: 20 }]);
});

test("gruposConMemoria y queHariaMemoria: los grupos de los que sabe algo, y qué traería y qué se olvida, sin cambiar nada", () => {
  persona(ANA, { [VIEJO]: { memoria: [{ dato: "toma mate", fecha: 1 }] }, [NUEVO]: { memoria: [{ dato: "vive en el Cerro", fecha: 2 }] } });
  persona(BETO, { [VIEJO]: { memoria: "", ultimaCharla: 5 }, [NUEVO]: { memoria: [{ dato: "es de Peñarol", fecha: 3 }] } });
  persona(CARO, { [OTRO]: { memoria: [] }, [NUEVO]: { memoria: "tiene un perro" } });
  nota(VIEJO, "El asado es los sábados", ANA, 10);
  nota(OTRO, "Nota de otro", CARO, 40);
  dia(VIEJO, "2026-12-09", "Se habló del asado");
  dia(VIEJO, "2026-12-10", "Se habló del vino");
  F.db.prepare(`INSERT INTO actividad_diaria (chat, usuario, fecha, mensajes) VALUES (?, ?, ?, 1)`).run(VIEJO, ANA, "2026-12-10");
  assert.deepEqual(G.gruposConMemoria(NUEVO), [
    { chat: VIEJO, personas: 1, notas: 1, ultimo: "2026-12-10" },
    { chat: OTRO, personas: 0, notas: 1, ultimo: null },
  ]);
  assert.deepEqual(G.queHariaMemoria(VIEJO, NUEVO), { personas: 1, notas: 1, diario: 2, personasAca: 3, pierden: 2, notasAca: 0 });
  assert.deepEqual(G.resumenMemoria(NUEVO), { personas: 3, notas: 0 });
  assert.deepEqual(enGrupo(BETO, NUEVO), { memoria: [{ dato: "es de Peñarol", fecha: 3 }] });
});

// ---------- what each one chose ----------

function alerta(chat, usuario, palabra, creada) {
  F.db.prepare(`INSERT INTO alertas_compraventa (chat, usuario, palabra, creada) VALUES (?, ?, ?, ?)`).run(chat, usuario, palabra, creada);
}
const alertas = (chat) => filas(`SELECT usuario, palabra, creada FROM alertas_compraventa WHERE chat = ? ORDER BY rowid`, chat);
function espia(chat, usuario, emoji, desde, jid = "") {
  F.db.prepare(`INSERT INTO espias_agentes (chat, usuario, jid, emoji, desde) VALUES (?, ?, ?, ?, ?)`).run(chat, usuario, jid, emoji, desde);
}
const espias = (chat) => filas(`SELECT usuario, jid, emoji, desde FROM espias_agentes WHERE chat = ? ORDER BY usuario`, chat);
const conNumero = (lid, numero) => F.db.prepare(`UPDATE users SET jid = ? WHERE lid = ?`).run(numero, lid);

test("sumarPreferencias: suma lo que cada uno eligió allá y no acá (.notagall, .noaura, .misredes, .avisame y .espia, con su disfraz); lo que eligió acá, lo demás de cada uno y el otro grupo quedan como estaban", () => {
  const REDES_ANA = { instagram: "https://instagram.com/ana", discord: "ana#1" };
  // Ana chose all of it there and nothing here, where she's been talking already.
  persona(ANA, { [VIEJO]: { sinTagall: true, sinAura: true, redes: REDES_ANA, messageCount: 9 }, [NUEVO]: { messageCount: 2, desde: 1000 } });
  // Beto chose otherwise here: he came back to the calls and took his networks away.
  persona(BETO, { [VIEJO]: { sinTagall: true, redes: { x: "https://x.com/beto" } }, [NUEVO]: { sinTagall: false, redes: {} } });
  // Caro came back to all of it there, and has a network here; Eva is out of the aura here and out of the calls there,
  // where she took her networks away.
  persona(CARO, { [VIEJO]: { sinTagall: false, sinAura: false, redes: {} }, [NUEVO]: { redes: { github: "https://github.com/caro" } } });
  conNumero(CARO, NUMERO_CARO);
  persona(EVA, { [VIEJO]: { sinTagall: true, redes: {} }, [NUEVO]: { sinAura: true }, [OTRO]: { sinAura: true } });
  // Dani, there with what a group's data starts with and nothing else: none of it comes.
  persona(DANI, { [VIEJO]: { afk: -1, afkReason: "", mute: false, messageCount: 5 } });
  // The alerts: Ana's two come, in the order she set them; not Beto's, who has one here, nor Caro's, kept there under her
  // number, with one here under her LID.
  alerta(VIEJO, ANA, "bici", 20);
  alerta(VIEJO, ANA, "mate", 10);
  alerta(VIEJO, BETO, "tele", 30);
  alerta(NUEVO, BETO, "radio", 40);
  alerta(VIEJO, NUMERO_CARO, "libros", 50);
  alerta(NUEVO, CARO, "discos", 60);
  // The spies: Ana comes as 🦊; Beto is signed up here already, as 🐸, and Eva too, by her number; Caro's 🦉 is Dani's
  // here.
  espia(VIEJO, ANA, "🦊", 100);
  espia(VIEJO, BETO, "🐊", 200);
  espia(VIEJO, CARO, "🦉", 300, NUMERO_CARO);
  espia(VIEJO, EVA, "🐢", 400, NUMERO_EVA);
  espia(NUEVO, BETO, "🐸", 500);
  espia(NUEVO, DANI, "🦉", 600);
  espia(NUEVO, NUMERO_EVA, "🐝", 700);
  const alla = { ana: enGrupo(ANA, VIEJO), alertas: alertas(VIEJO), espias: espias(VIEJO) };

  assert.deepEqual(G.sumarPreferencias(VIEJO, NUEVO), { sinTagall: 2, sinAura: 1, redes: 1, alertas: 2, conAlertas: 1, espias: 1, sinDisfraz: 1 });

  assert.deepEqual(enGrupo(ANA, NUEVO), { messageCount: 2, desde: 1000, sinTagall: true, sinAura: true, redes: REDES_ANA });
  assert.deepEqual(enGrupo(BETO, NUEVO), { sinTagall: false, redes: {} });
  assert.deepEqual(enGrupo(CARO, NUEVO), { redes: { github: "https://github.com/caro" } });
  assert.deepEqual(enGrupo(EVA, NUEVO), { sinAura: true, sinTagall: true });
  assert.equal(enGrupo(DANI, NUEVO), undefined);
  assert.deepEqual(alertas(NUEVO), [
    { usuario: BETO, palabra: "radio", creada: 40 },
    { usuario: CARO, palabra: "discos", creada: 60 },
    { usuario: ANA, palabra: "mate", creada: 10 },
    { usuario: ANA, palabra: "bici", creada: 20 },
  ]);
  assert.deepEqual(espias(NUEVO), [
    { usuario: NUMERO_EVA, jid: "", emoji: "🐝", desde: 700 },
    { usuario: ANA, jid: "", emoji: "🦊", desde: 100 },
    { usuario: BETO, jid: "", emoji: "🐸", desde: 500 },
    { usuario: DANI, jid: "", emoji: "🦉", desde: 600 },
  ]);
  // There and in the other group, as it was.
  assert.deepEqual({ ana: enGrupo(ANA, VIEJO), alertas: alertas(VIEJO), espias: espias(VIEJO) }, alla);
  assert.deepEqual(enGrupo(EVA, OTRO), { sinAura: true });
  // Twice is once: there's nothing left to add.
  assert.deepEqual(G.sumarPreferencias(VIEJO, NUEVO), { sinTagall: 0, sinAura: 0, redes: 0, alertas: 0, conAlertas: 0, espias: 0, sinDisfraz: 1 });
});

test("sumarPreferencias: el espía que viene trae su número, y se lo reconoce acá por él", () => {
  persona(EVA, {});
  espia(VIEJO, EVA, "🐢", 400, NUMERO_EVA);
  assert.equal(G.sumarPreferencias(VIEJO, NUEVO).espias, 1);
  assert.deepEqual(espias(NUEVO), [{ usuario: EVA, jid: NUMERO_EVA, emoji: "🐢", desde: 400 }]);
  // Signed up here by another LID with the same number: the same person, signed up already.
  F.db.prepare(`DELETE FROM espias_agentes WHERE chat = ?`).run(NUEVO);
  espia(NUEVO, "eva-otra@lid", "🐝", 500, NUMERO_EVA);
  assert.equal(G.queSumariaPreferencias(VIEJO, NUEVO).espias, 0);
});

test("sumarPreferencias: todo o nada, si algo falla en el medio no cambia nada", () => {
  persona(ANA, { [VIEJO]: { sinTagall: true } });
  alerta(VIEJO, ANA, "bici", 10);
  espia(VIEJO, ANA, "🦊", 100);
  fallaAlInsertar("espias_agentes");
  try {
    assert.throws(() => G.sumarPreferencias(VIEJO, NUEVO), /falla de prueba/);
  } finally {
    sinFalla("espias_agentes");
  }
  assert.equal(enGrupo(ANA, NUEVO), undefined);
  assert.deepEqual(alertas(NUEVO), []);
  assert.deepEqual(espias(NUEVO), []);
});

test("gruposConPreferencias, tienePreferencias y queSumariaPreferencias: los grupos donde alguien eligió algo, cada uno una vez, y qué sumaría, sin cambiar nada", () => {
  persona(ANA, { [VIEJO]: { sinTagall: true }, [OTRO]: { sinTagall: false, sinAura: false, redes: {} } });
  persona(BETO, { [VIEJO]: { redes: { x: "https://x.com/beto" } }, [NUEVO]: { sinAura: true } });
  persona(CARO, { [OTRO]: { messageCount: 3 } });
  conNumero(CARO, NUMERO_CARO);
  // Caro, with an alert under her number and a sign-up under her LID: one person.
  alerta(VIEJO, NUMERO_CARO, "bici", 10);
  espia(VIEJO, CARO, "🦊", 100, NUMERO_CARO);
  // A private chat isn't a group.
  alerta("59899000009@s.whatsapp.net", ANA, "mate", 20);
  F.db.prepare(`INSERT INTO actividad_diaria (chat, usuario, fecha, mensajes) VALUES (?, ?, ?, 1)`).run(VIEJO, ANA, "2026-12-10");

  assert.equal(G.tienePreferencias(OTRO), false, "choosing back in is no choice to bring");
  assert.deepEqual(G.gruposConPreferencias(NUEVO), [{ chat: VIEJO, personas: 3, ultimo: "2026-12-10" }]);
  assert.deepEqual(G.gruposConPreferencias(VIEJO), [{ chat: NUEVO, personas: 1, ultimo: null }]);
  // A spy alone, or an alert alone, is a group with something.
  espia(OTRO, DANI, "🐝", 200);
  assert.equal(G.tienePreferencias(OTRO), true);
  F.db.prepare(`DELETE FROM espias_agentes WHERE chat = ?`).run(OTRO);
  alerta(OTRO, DANI, "tele", 30);
  assert.equal(G.tienePreferencias(OTRO), true);
  assert.deepEqual(
    G.gruposConPreferencias(NUEVO).map((g) => g.chat),
    [VIEJO, OTRO],
  );

  const antes = { usuarios: filas(`SELECT lid, inGroup FROM users ORDER BY lid`), alertas: alertas(NUEVO), espias: espias(NUEVO) };
  assert.deepEqual(G.queSumariaPreferencias(VIEJO, NUEVO), { sinTagall: 1, sinAura: 0, redes: 1, alertas: 1, conAlertas: 1, espias: 1, sinDisfraz: 0 });
  assert.deepEqual({ usuarios: filas(`SELECT lid, inGroup FROM users ORDER BY lid`), alertas: alertas(NUEVO), espias: espias(NUEVO) }, antes);
  assert.equal(G.haySuma(G.queSumariaPreferencias(VIEJO, NUEVO)), true);
  const nada = { sinTagall: 0, sinAura: 0, redes: 0, alertas: 0, conAlertas: 0, espias: 0, sinDisfraz: 0 };
  for (const k of ["sinTagall", "sinAura", "redes", "alertas", "espias"]) assert.equal(G.haySuma({ ...nada, [k]: 1 }), true, k);
  assert.equal(G.haySuma({ ...nada, sinDisfraz: 2 }), false);
});

// ---------- the commands ----------

const enElGrupo = (extra = {}) => ({ chat: NUEVO, isGroup: true, ...OWNER, ...extra });
// What the bot answers to a command: [{ chat, text, mentions }].
async function pedir(command, args, { client = cliente(), m = enElGrupo() } = {}) {
  globalThis.enviados = [];
  await plugin.run(m, { client, args, command });
  return globalThis.enviados.map((e) => ({ chat: e.chat, text: e.msg.text, mentions: e.msg.mentions }));
}
const copiaDe = (texto, cmd) => new RegExp(`quedó en (database/backups/antes-de-${cmd}-\\d{4}-\\d{2}-\\d{2}-\\d{6}\\.db)\\.`).exec(texto)?.[1];

test(".importantecedentes: la lista va por privado, el número muestra qué trae y qué reemplaza, y confirmar lo hace, con una copia de la base antes", async () => {
  persona(ANA, { [VIEJO]: { warn: 2 } });
  persona(BETO, { [VIEJO]: { mute: true } });
  persona(CARO, { [NUEVO]: { warn: 1 } });
  advertencia(VIEJO, ANA, "spam", 1000);
  advertencia(VIEJO, ANA, "flood", 2000);
  advertencia(NUEVO, CARO, "acá", 3000);
  negra(VIEJO, "59899000001@s.whatsapp.net", null, "estafa");

  const [privado, aviso] = await pedir("importantecedentes", []);
  assert.equal(privado.chat, OWNER.senderJid);
  assert.equal(privado.text, "📋 *Grupos con antecedentes*, para traer a *Los de siempre 2*:\n\n1. *Los de siempre* · 2 personas con antecedentes y 1 en la lista negra\n\nEn el grupo, elegí uno con *.importantecedentes <número>*: antes de traer nada te digo qué cambiaría.");
  assert.deepEqual(aviso, { chat: NUEVO, text: "📋 Te mandé por privado el grupo que tiene antecedentes. Elegí uno con *.importantecedentes <número>*.", mentions: undefined });

  const [muestra] = await pedir("importantecedentes", ["1"]);
  assert.equal(
    muestra.text,
    "📋 Traería acá los antecedentes de *Los de siempre*: 2 advertencias anotadas, 1 persona con advertencias vigentes, 1 persona silenciada y 1 en la lista negra.\n\n⚠️ Reemplazan a los de este grupo: 1 advertencia anotada y 1 persona con advertencias vigentes. Quien esté en la lista negra no puede entrar acá, y si ya está, sale cuando escriba. *Los de siempre* conserva los suyos.\n\nAntes hago una copia de la base. Para hacerlo, confirmá en los próximos 5 minutos: *.importantecedentes confirmar*",
  );
  assert.deepEqual(enGrupo(CARO, NUEVO), { warn: 1 }, "mostrarlo no cambia nada");

  const [hecho] = await pedir("importantecedentes", ["confirmar"]);
  const copia = copiaDe(hecho.text, "importantecedentes");
  assert.equal(hecho.text, `✅ Listo: traje los antecedentes de *Los de siempre* (2 advertencias anotadas, 1 persona con advertencias vigentes, 1 persona silenciada y 1 en la lista negra). La copia de la base de antes quedó en ${copia}.`);
  assert.deepEqual(enGrupo(ANA, NUEVO), { warn: 2 });
  assert.deepEqual(enGrupo(CARO, NUEVO), {});
  const antes = new Database(copia, { readonly: true, fileMustExist: true });
  try {
    assert.equal(antes.prepare(`SELECT motivo FROM antecedentes WHERE chat = ?`).get(NUEVO).motivo, "acá");
  } finally {
    antes.close();
  }
  // With nothing here, it doesn't say it replaces anything.
  F.db.prepare(`DELETE FROM antecedentes WHERE chat = ?`).run(NUEVO);
  persona(ANA, { [VIEJO]: { warn: 2 } });
  persona(BETO, { [VIEJO]: {} });
  F.db.prepare(`DELETE FROM lista_negra`).run();
  await pedir("importantecedentes", []);
  assert.equal((await pedir("importantecedentes", ["1"]))[0].text.split("\n\n").slice(0, 2).join("\n\n"), "📋 Traería acá los antecedentes de *Los de siempre*: 2 advertencias anotadas y 1 persona con advertencias vigentes.\n\n⚠️ *Los de siempre* conserva los suyos.");
});

test(".importconfig: el número muestra qué cambiaría, y confirmar lo hace, saca el horario de acá abriendo el grupo y dice que el pueblo no lo tocó", async () => {
  grupo(VIEJO, NUEVO);
  F.updateChat(VIEJO, { casino: 0, antiFlood: 1, reglas: "Nada de spam", pueblo: 1 });
  F.updateChat(NUEVO, { horarioGrupo: "08:00-23:00", grupoCerradoPorHorario: 1 });
  rol(VIEJO, ANA, "admin");
  rol(VIEJO, BETO, "mod");
  rol(NUEVO, CARO, "mod");

  const [privado] = await pedir("importconfig", []);
  assert.equal(privado.text, "⚙️ *Grupos con configuración*, para traer a *Los de siempre 2*:\n\n1. *Los de siempre* · modo amigos\n\nEn el grupo, elegí uno con *.importconfig <número>*: antes de traer nada te digo qué cambiaría.");

  const [muestra] = await pedir("importconfig", ["1"]);
  assert.equal(
    muestra.text,
    "⚙️ Traería acá la configuración de *Los de siempre* (modo *amigos*). Cambiaría:\n• Prende .antiflood\n• Apaga .casino\n• Trae como están allá las reglas (.reglas) y el horario del grupo (.horariogrupo)\n• Admins y moderadores del bot (.adminbot, .moderador): allá 1 admin y 1 moderador, acá 1 moderador\n\n⚠️ No toco si el bot anda acá (.claudia, .bc) ni el pueblo (.pueblo): allá está prendido y acá no (lo prende *.pueblo on*). *Los de siempre* conserva su configuración.\n\nAntes hago una copia de la base. Para hacerlo, confirmá en los próximos 5 minutos: *.importconfig confirmar*",
  );
  assert.equal(config(NUEVO).casino, 1, "mostrarlo no cambia nada");

  const client = cliente();
  const [hecho] = await pedir("importconfig", ["confirmar"], { client });
  const copia = copiaDe(hecho.text, "importconfig");
  assert.equal(
    hecho.text,
    `✅ Listo: la configuración de acá ahora es la de *Los de siempre*. La copia de la base de antes quedó en ${copia}.\n\n🌙 Listo, saqué el horario del grupo: queda abierto hasta que un admin lo cierre a mano.\n\nEl pueblo no lo toqué: allá está prendido y acá no (un admin lo prende con *.pueblo on*).`,
  );
  assert.deepEqual(client.ajustes, [[NUEVO, "not_announcement"]]);
  assert.equal(config(NUEVO).casino, 0);
  assert.equal(config(NUEVO).pueblo, 0);

  // The same now: nothing to change, and nothing waits for a confirmar.
  await pedir("importconfig", []);
  assert.equal((await pedir("importconfig", ["1"]))[0].text, "⚙️ *Los de siempre* tiene la misma configuración que este grupo: no hay nada que cambiar.");
  assert.match((await pedir("importconfig", ["confirmar"]))[0].text, /^⚙️ No hay nada para confirmar/);

  // With the town on here and off there, it says how to switch it off.
  F.updateChat(VIEJO, { pueblo: 0, casino: 1 });
  F.updateChat(NUEVO, { pueblo: 1 });
  await pedir("importconfig", []);
  assert.match((await pedir("importconfig", ["1"]))[0].text, /ni el pueblo \(\.pueblo\): allá está apagado y acá no \(lo apaga \*\.pueblo off\*\)\./);
  assert.match((await pedir("importconfig", ["confirmar"]))[0].text, /\.db\.\n\nEl pueblo no lo toqué: allá está apagado y acá no \(un admin lo apaga con \*\.pueblo off\*\)\.$/);
});

test(".importconfig: los comandos bloqueados y las apps, si son otros; y si no puede traerla, lo dice y no cambia nada", async () => {
  grupo(VIEJO, NUEVO);
  bloquear(VIEJO, "casino");
  bloquear(VIEJO, "slot");
  app(NUEVO, "trivia");
  await pedir("importconfig", []);
  assert.equal(
    (await pedir("importconfig", ["1"]))[0].text.split("\n\n")[0],
    "⚙️ Traería acá la configuración de *Los de siempre* (modo *amigos*). Cambiaría:\n• Comandos bloqueados (.bllist): allá 2, acá ninguno\n• Apps de la colmena (.apps): allá ninguna, acá 1",
  );
  fallaAlInsertar("chat_blacklist");
  try {
    assert.equal((await pedir("importconfig", ["confirmar"]))[0].text, "❌ No pude traer la configuración, así que no cambió nada: falla de prueba");
  } finally {
    sinFalla("chat_blacklist");
  }
  assert.deepEqual(apps(NUEVO), [{ app: "trivia", desde: 1000 }]);
  assert.deepEqual(bloqueados(NUEVO), []);
});

test(".importmemoria: el número muestra qué trae, qué se olvida y que el diario no viene, y confirmar lo hace, con una copia de la base antes", async () => {
  persona(ANA, { [VIEJO]: { memoria: [{ dato: "toma mate", fecha: 1 }] } });
  persona(BETO, { [VIEJO]: { memoria: "toca la guitarra" } });
  persona(CARO, { [NUEVO]: { memoria: [{ dato: "tiene un perro", fecha: 2 }] } });
  nota(VIEJO, "El asado es los sábados", ANA, 10);
  nota(VIEJO, "Beto trae el vino", BETO, 20);
  nota(NUEVO, "Nota de acá", CARO, 30);
  dia(VIEJO, "2026-12-10", "Se habló del asado");

  const [privado] = await pedir("importmemoria", []);
  assert.equal(privado.text, "🧠 *Grupos con memoria de Claudia*, para traer a *Los de siempre 2*:\n\n1. *Los de siempre* · sabe de 2 personas y 2 notas\n\nEn el grupo, elegí uno con *.importmemoria <número>*: antes de traer nada te digo qué cambiaría.");

  const [muestra] = await pedir("importmemoria", ["1"]);
  assert.equal(
    muestra.text,
    "🧠 Traería acá lo que Claudia sabe de *Los de siempre*: lo que aprendió de 2 personas y las 2 notas del grupo (.notas).\n\n⚠️ Reemplaza a lo de este grupo: lo que sabe de 1 persona y 1 nota. De 1 persona que conoce acá y no allá se olvida. El diario de allá (.diario) no viene: cada uno lo lee desde el día después de entrar al grupo, así que acá no se vería. *Los de siempre* conserva lo suyo.\n\nAntes hago una copia de la base. Para hacerlo, confirmá en los próximos 5 minutos: *.importmemoria confirmar*",
  );

  const [hecho] = await pedir("importmemoria", ["confirmar"]);
  const copia = copiaDe(hecho.text, "importmemoria");
  assert.equal(hecho.text, `✅ Listo: traje lo que Claudia sabe de *Los de siempre* (lo que aprendió de 2 personas y las 2 notas del grupo). La copia de la base de antes quedó en ${copia}.`);
  assert.deepEqual(enGrupo(ANA, NUEVO), { memoria: [{ dato: "toma mate", fecha: 1 }] });
  assert.deepEqual(enGrupo(CARO, NUEVO), {});

  // Nothing here and no diary there: neither is said.
  F.db.prepare(`DELETE FROM diario_grupo`).run();
  F.db.prepare(`DELETE FROM memoria_grupo WHERE chat = ?`).run(NUEVO);
  persona(ANA, { [VIEJO]: { memoria: [{ dato: "toma mate", fecha: 1 }] } });
  persona(BETO, { [VIEJO]: { memoria: "toca la guitarra" } });
  await pedir("importmemoria", []);
  assert.equal((await pedir("importmemoria", ["1"]))[0].text.split("\n\n")[1], "⚠️ *Los de siempre* conserva lo suyo.");
});

test(".importantecedentes, .importconfig y .importmemoria: cada comando tiene su lista y lo suyo para confirmar, y uno que se quedó sin nada no se ofrece", async () => {
  persona(ANA, { [VIEJO]: { warn: 1, memoria: "toma mate" } });
  grupo(VIEJO, NUEVO);
  await pedir("importantecedentes", []);
  assert.equal((await pedir("importmemoria", ["1"]))[0].text, "🧠 Primero pedí la lista con *.importmemoria* (te la mando por privado), y después elegí el número.");
  assert.match((await pedir("importconfig", ["1"]))[0].text, /^⚙️ Primero pedí la lista con \*\.importconfig\*/);
  await pedir("importantecedentes", ["1"]);
  assert.match((await pedir("importmemoria", ["confirmar"]))[0].text, /^🧠 No hay nada para confirmar/);
  assert.match((await pedir("importstats", ["confirmar"]))[0].text, /^📊 No hay nada para confirmar/);
  assert.equal((await pedir("importmemoria", ["todo"]))[0].text, "🧠 Va así: *.importmemoria* (te mando por privado los grupos que tienen memoria de Claudia), *.importmemoria viejos* (los de los que ya me fui), *.importmemoria <número>* (qué traería) y *.importmemoria confirmar* (lo hace).");
  // Left without anything between the list and the number.
  await pedir("importmemoria", []);
  persona(ANA, { [VIEJO]: { warn: 1 } });
  assert.equal((await pedir("importmemoria", ["1"]))[0].text, "🧠 *Los de siempre* ya no tiene memoria de Claudia: no hay nada para traer.");
  assert.deepEqual(await pedir("importmemoria", []), [{ chat: NUEVO, text: "🧠 No hay otro grupo con memoria de Claudia para traer acá.", mentions: undefined }]);
  persona(ANA, { [VIEJO]: {} });
  assert.deepEqual(await pedir("importantecedentes", []), [{ chat: NUEVO, text: "📋 No hay otro grupo con antecedentes para traer acá.", mentions: undefined }]);
  F.db.prepare(`DELETE FROM chats WHERE remoteJid = ?`).run(VIEJO);
  assert.deepEqual(await pedir("importconfig", []), [{ chat: NUEVO, text: "⚙️ No hay otro grupo con configuración para traer acá.", mentions: undefined }]);
});

test(".importpreferencias: el número muestra qué sumaría y qué espías no vienen, confirmar lo hace con una copia de la base antes, y avisa si los espías están apagados acá", async () => {
  persona(ANA, { [VIEJO]: { sinTagall: true, sinAura: true, redes: { instagram: "https://instagram.com/ana" } } });
  persona(BETO, { [VIEJO]: { sinTagall: true }, [NUEVO]: { sinTagall: false } });
  alerta(VIEJO, ANA, "bici", 10);
  alerta(VIEJO, ANA, "mate", 20);
  alerta(VIEJO, BETO, "tele", 30);
  espia(VIEJO, ANA, "🦊", 100);
  espia(VIEJO, BETO, "🐊", 200);
  espia(VIEJO, CARO, "🦉", 300);
  espia(NUEVO, DANI, "🦉", 400);
  grupo(NUEVO);

  const [privado, aviso] = await pedir("importpreferencias", []);
  assert.equal(privado.chat, OWNER.senderJid);
  assert.equal(privado.text, "🙋 *Grupos con preferencias*, para traer a *Los de siempre 2*:\n\n1. *Los de siempre* · 3 personas con preferencias\n\nEn el grupo, elegí uno con *.importpreferencias <número>*: antes de traer nada te digo qué cambiaría.");
  assert.deepEqual(aviso, { chat: NUEVO, text: "🙋 Te mandé por privado el grupo que tiene preferencias. Elegí uno con *.importpreferencias <número>*.", mentions: undefined });

  const [muestra] = await pedir("importpreferencias", ["1"]);
  assert.equal(
    muestra.text,
    "🙋 Sumaría acá lo que cada uno eligió en *Los de siempre*:\n• 1 persona fuera de los llamados a todos (.notagall)\n• 1 persona fuera de las batallas de aura (.noaura)\n• Las redes de 1 persona (.misredes)\n• 3 alertas de compraventa, de 2 personas (.avisame)\n• 2 espías, con el mismo disfraz que allá (.espia)\n\n⚠️ No borra nada: lo que alguien ya eligió acá queda como está, y de allá viene solo lo que acá no eligió. 1 espía de allá no viene, porque acá otro tiene su disfraz: con *.espia* por privado, cada uno ve dónde quedó anotado. *Los de siempre* conserva lo suyo.\n\nAntes hago una copia de la base. Para hacerlo, confirmá en los próximos 5 minutos: *.importpreferencias confirmar*",
  );
  assert.deepEqual(alertas(NUEVO), [], "mostrarlo no cambia nada");

  const [hecho] = await pedir("importpreferencias", ["confirmar"]);
  const copia = copiaDe(hecho.text, "importpreferencias");
  assert.equal(
    hecho.text,
    `✅ Listo: sumé lo que cada uno eligió en *Los de siempre* (1 persona fuera de los llamados a todos, 1 persona fuera de las batallas de aura, las redes de 1 persona, 3 alertas de compraventa y 2 espías). La copia de la base de antes quedó en ${copia}.\n\n1 espía de allá no vino, porque acá otro tiene su disfraz: con *.espia* por privado, cada uno ve dónde quedó anotado.\n\nEl juego de espías está apagado acá: un admin lo prende con *.espias on*.`,
  );
  assert.deepEqual(enGrupo(ANA, NUEVO), { sinTagall: true, sinAura: true, redes: { instagram: "https://instagram.com/ana" } });
  assert.deepEqual(enGrupo(BETO, NUEVO), { sinTagall: false });
  const antes = new Database(copia, { readonly: true, fileMustExist: true });
  try {
    assert.deepEqual(antes.prepare(`SELECT usuario FROM espias_agentes WHERE chat = ?`).all(NUEVO), [{ usuario: DANI }]);
  } finally {
    antes.close();
  }

  // Nothing left to add: it says so, and that a spy still doesn't come.
  await pedir("importpreferencias", []);
  assert.deepEqual(await pedir("importpreferencias", ["1"]), [
    { chat: NUEVO, text: "🙋 No hay nada que sumar de *Los de siempre*: lo que eligieron allá ya está acá, o acá eligieron otra cosa. 1 espía de allá no viene, porque acá otro tiene su disfraz: con *.espia* por privado, cada uno ve dónde quedó anotado.", mentions: undefined },
  ]);
  assert.match((await pedir("importpreferencias", ["confirmar"]))[0].text, /^🙋 No hay nada para confirmar/);

  // With the game on here and every spy in, neither is said.
  F.updateChat(NUEVO, { espias: 1 });
  F.db.prepare(`DELETE FROM espias_agentes WHERE chat = ?`).run(NUEVO);
  F.db.prepare(`DELETE FROM alertas_compraventa WHERE chat = ?`).run(NUEVO);
  await pedir("importpreferencias", ["1"]);
  const [otraVez] = await pedir("importpreferencias", ["confirmar"]);
  assert.equal(otraVez.text, `✅ Listo: sumé lo que cada uno eligió en *Los de siempre* (3 alertas de compraventa y 3 espías). La copia de la base de antes quedó en ${copiaDe(otraVez.text, "importpreferencias")}.`);
  assert.equal(new Set(espias(NUEVO).map((e) => e.emoji)).size, 3);

  // Left without anything between the list and the number, and then not offered.
  await pedir("importpreferencias", []);
  persona(ANA, { [VIEJO]: {}, [NUEVO]: {} });
  persona(BETO, { [VIEJO]: { sinTagall: false } });
  F.db.prepare(`DELETE FROM alertas_compraventa WHERE chat = ?`).run(VIEJO);
  F.db.prepare(`DELETE FROM espias_agentes WHERE chat = ?`).run(VIEJO);
  assert.equal((await pedir("importpreferencias", ["1"]))[0].text, "🙋 *Los de siempre* ya no tiene preferencias: no hay nada para traer.");
  assert.deepEqual(await pedir("importpreferencias", []), [{ chat: NUEVO, text: "🙋 No hay otro grupo con preferencias para traer acá.", mentions: undefined }]);
});

test(".importpreferencias: si entre la vista y confirmar ya no queda nada que sumar, lo dice, y no habla de los espías", async () => {
  persona(ANA, { [VIEJO]: { sinTagall: true } });
  grupo(NUEVO);
  await pedir("importpreferencias", []);
  await pedir("importpreferencias", ["1"]);
  // Meanwhile Ana chose here.
  persona(ANA, { [VIEJO]: { sinTagall: true }, [NUEVO]: { sinTagall: false } });
  const [hecho] = await pedir("importpreferencias", ["confirmar"]);
  assert.equal(hecho.text, `✅ Listo: sumé lo que cada uno eligió en *Los de siempre* (nada nuevo). La copia de la base de antes quedó en ${copiaDe(hecho.text, "importpreferencias")}.`);
  assert.deepEqual(enGrupo(ANA, NUEVO), { sinTagall: false });
});
