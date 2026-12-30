import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { prepararBase, clienteFalso } from "./helpers.mjs";

// The groups: the one people come from, the one they go to, and one more that nothing touches.
const VIEJO = "120363000000000001@g.us";
const NUEVO = "120363000000000002@g.us";
const OTRO = "120363000000000003@g.us";
const ANA = "ana@lid";
const BETO = "beto@lid";
const CARO = "caro@lid";
const DANI = "dani@lid";
const OWNER = { sender: "owner@lid", senderJid: "59899111222@s.whatsapp.net" };
const DIA = 86400e3;
// The tables with people's stats, written here and not taken from the module: one it stopped copying has to show.
const STATS = ["urucoins", "urucoins_log", "aura_mensual", "interacciones_mensuales", "rachas", "trivia_diaria", "laburos", "laburos_experiencia", "laburos_fama", "inventario", "cumpleanos"];

let F, L, P, B, R, Lab, plugin;

before(async () => {
  ({ F } = await prepararBase("importar-stats"));
  L = await import("../lib/importar-stats.js");
  P = await import("../plugins/owner-importstats.js");
  plugin = P.default;
  B = await import("../lib/backup.js");
  R = await import("../lib/rangos.js");
  Lab = await import("../lib/laburos.js");
});

beforeEach(() => {
  for (const tabla of [...STATS, "users", "actividad_diaria", "roles_grupo", "presencia_grupo"]) F.db.prepare(`DELETE FROM ${tabla}`).run();
  P._olvidar();
  P._dep.ahora = () => Date.now();
});

// Someone's data in each group (users.inGroup), as it's stored.
function persona(lid, inGroup) {
  F.db.prepare(`INSERT INTO users (lid, jid, pushName, inGroup) VALUES (?, '', ?, ?) ON CONFLICT(lid) DO UPDATE SET inGroup = excluded.inGroup`).run(lid, lid.split("@")[0], JSON.stringify(inGroup));
}
const enGrupo = (lid, chat) => F.getUser(lid).inGroup[chat];

// A row of someone's in every stats table, with values of their own (n) so that each group's differ.
function sembrar(chat, quien, n) {
  const d = F.db;
  d.prepare(`INSERT INTO urucoins (chat, usuario, saldo) VALUES (?, ?, ?)`).run(chat, quien, 100 * n);
  d.prepare(`INSERT INTO urucoins_log (chat, usuario, cantidad, motivo, fecha) VALUES (?, ?, ?, ?, ?)`).run(chat, quien, 100 * n, `prueba ${n}`, 1000 + n);
  d.prepare(`INSERT INTO urucoins_log (chat, usuario, cantidad, motivo, fecha) VALUES (?, ?, ?, ?, ?)`).run(chat, quien, -n, `gasto ${n}`, 2000 + n);
  d.prepare(`INSERT INTO aura_mensual (mes, chat, usuario, aura, ganados, perdidos, ultima_victoria) VALUES (?, ?, ?, ?, ?, ?, ?)`).run("2026-11", chat, quien, 1000 * n, n, 1, 5 + n);
  d.prepare(`INSERT INTO interacciones_mensuales (mes, chat, usuario, recibidas, emitidas) VALUES (?, ?, ?, ?, ?)`).run("2026-12", chat, quien, n, 2 * n);
  d.prepare(`INSERT INTO rachas (chat, usuario, dias, ultimoDia, mejor) VALUES (?, ?, ?, ?, ?)`).run(chat, quien, n, "2026-12-10", n + 1);
  d.prepare(`INSERT INTO trivia_diaria (chat, usuario, fecha, respuestas, aciertos) VALUES (?, ?, ?, ?, ?)`).run(chat, quien, "2026-12-10", 3 * n, n);
  d.prepare(`INSERT INTO laburos (chat, usuario, laburo, desde, ultimo_cobro, cobros) VALUES (?, ?, ?, ?, ?, ?)`).run(chat, quien, "tambero", 1000 + n, "2026-12-10", 10 * n);
  d.prepare(`INSERT INTO laburos_experiencia (chat, usuario, oficio, cobros) VALUES (?, ?, ?, ?)`).run(chat, quien, "camionero", 5 * n);
  d.prepare(`INSERT INTO laburos_fama (chat, usuario, picaro, valiente, escenas, ultima) VALUES (?, ?, ?, ?, ?, ?)`).run(chat, quien, n, -n, n, `escena ${n}`);
  d.prepare(`INSERT INTO inventario (chat, usuario, item, cantidad, extra, fecha) VALUES (?, ?, ?, ?, ?, ?)`).run(chat, quien, "casa", 1, JSON.stringify({ nivel: n }), 1000 + n);
  d.prepare(`INSERT INTO cumpleanos (chat, usuario, dia, mes, fecha, anio) VALUES (?, ?, ?, ?, ?, ?)`).run(chat, quien, n, 5, 1000 + n, 1990 + n);
}

// A group's rows in every stats table, without the group and the log's ids: what the copy has to repeat.
function filasDe(chat) {
  const todo = {};
  for (const tabla of STATS) {
    const columnas = F.db
      .prepare(`PRAGMA table_info(${tabla})`)
      .all()
      .map((c) => c.name)
      .filter((c) => c !== "chat" && c !== "id")
      .join(", ");
    todo[tabla] = F.db.prepare(`SELECT ${columnas} FROM ${tabla} WHERE chat = ? ORDER BY ${columnas}`).all(chat);
  }
  return todo;
}

// The three groups of most tests: Ana and Beto in the old one; Beto, with other stats, and Caro in the new one; Dani in
// another one.
function tresGrupos() {
  sembrar(VIEJO, ANA, 1);
  sembrar(VIEJO, BETO, 2);
  sembrar(NUEVO, BETO, 7);
  sembrar(NUEVO, CARO, 8);
  sembrar(OTRO, DANI, 9);
  persona(ANA, { [VIEJO]: { messageCount: 500, desde: 1000, rango: "delacasa", warn: 1, memoria: "le gusta el mate" } });
  persona(BETO, { [VIEJO]: { messageCount: 50, desde: 2000, rango: "nuevo" }, [NUEVO]: { messageCount: 7, desde: 3000, rango: "nuevo", warn: 2, memoria: "lo de acá" } });
  persona(CARO, { [NUEVO]: { messageCount: 30, desde: 4000, rango: "nuevo", afk: 123 } });
  persona(DANI, { [OTRO]: { messageCount: 9, desde: 5000 } });
}

// ---------- the copy ----------

test("copiarStats: trae las stats de cada uno y pisa las de acá; el otro grupo y lo que no son stats quedan como estaban", () => {
  tresGrupos();
  // Not stats: the day's activity, a role and the presence the new group has of Caro stay where they are.
  F.db.prepare(`INSERT INTO actividad_diaria (chat, usuario, fecha, mensajes) VALUES (?, ?, ?, ?)`).run(NUEVO, CARO, "2026-12-09", 12);
  F.db.prepare(`INSERT INTO roles_grupo (chat, usuario, rol, dadoPor, fecha) VALUES (?, ?, ?, ?, ?)`).run(NUEVO, CARO, "mod", "", 1);
  F.db.prepare(`INSERT INTO presencia_grupo (chat, usuario, ingreso, ultimo_mensaje) VALUES (?, ?, ?, ?)`).run(NUEVO, CARO, 10, 20);
  const viejo = filasDe(VIEJO);
  const otro = filasDe(OTRO);
  const anaAlla = enGrupo(ANA, VIEJO);

  assert.deepEqual(L.copiarStats(VIEJO, NUEVO), { personas: 2 });

  assert.deepEqual(filasDe(NUEVO), viejo, "cada tabla, igual a la del grupo viejo");
  assert.deepEqual(filasDe(VIEJO), viejo, "el grupo viejo conserva las suyas");
  assert.deepEqual(filasDe(OTRO), otro);
  assert.equal(F.db.prepare(`SELECT COUNT(*) AS n FROM urucoins_log WHERE chat = ?`).get(NUEVO).n, 4, "el historial entero, con ids nuevos");
  // In each one's data of the group, the stats come and the rest stays: Ana's warning and memory are the old group's.
  assert.deepEqual(enGrupo(ANA, NUEVO), { messageCount: 500, desde: 1000, rango: "delacasa" });
  assert.deepEqual(enGrupo(BETO, NUEVO), { messageCount: 50, desde: 2000, rango: "nuevo", warn: 2, memoria: "lo de acá" });
  assert.deepEqual(enGrupo(CARO, NUEVO), { afk: 123 }, "con stats acá y no allá, queda sin ellas");
  assert.deepEqual(enGrupo(ANA, VIEJO), anaAlla);
  assert.deepEqual(enGrupo(DANI, OTRO), { messageCount: 9, desde: 5000 });
  assert.equal(F.db.prepare(`SELECT mensajes FROM actividad_diaria WHERE chat = ? AND usuario = ?`).get(NUEVO, CARO).mensajes, 12);
  assert.equal(F.db.prepare(`SELECT rol FROM roles_grupo WHERE chat = ? AND usuario = ?`).get(NUEVO, CARO).rol, "mod");
  assert.equal(F.db.prepare(`SELECT ingreso FROM presencia_grupo WHERE chat = ? AND usuario = ?`).get(NUEVO, CARO).ingreso, 10);
  // As the bot reads them.
  assert.equal(F.getSaldoCoins(NUEVO, ANA), 100);
  assert.equal(F.getSaldoCoins(NUEVO, CARO), 0);
  assert.equal(Lab.laburoDe(NUEVO, BETO).oficio, Lab.OFICIOS.tambero);
  assert.deepEqual(
    Lab.experienciasDe(NUEVO, BETO).map((x) => [x.oficio, x.cobros]),
    [
      ["tambero", 20],
      ["camionero", 10],
    ],
  );
});

test("copiarStats: el rango viaja con los mensajes, así que nadie cobra dos veces su premio; sin día guardado, va el del grupo viejo", () => {
  const ahora = Date.now();
  // Eva comes from before the ranks: her day is the first she talked in the old group, as the old group would say.
  persona("eva@lid", { [VIEJO]: { messageCount: 600 } });
  F.db.prepare(`INSERT INTO actividad_diaria (chat, usuario, fecha, mensajes) VALUES (?, ?, ?, ?)`).run(VIEJO, "eva@lid", "2026-01-15", 3);
  // Fede is a veteran there, paid already; here he had just come.
  persona("fede@lid", { [VIEJO]: { messageCount: 2500, desde: ahora - 100 * DIA, rango: "veterano" }, [NUEVO]: { messageCount: 3, desde: ahora - 2 * DIA, rango: "nuevo" } });
  // Gabi has no day and no activity there: none goes, and the new group works it out as it does for anyone.
  persona("gabi@lid", { [VIEJO]: { messageCount: 5 } });

  L.copiarStats(VIEJO, NUEVO);

  assert.deepEqual(enGrupo("gabi@lid", NUEVO), { messageCount: 5 });
  assert.equal(enGrupo("eva@lid", NUEVO).desde, new Date(2026, 0, 15, 12).getTime());
  assert.equal(enGrupo("eva@lid", VIEJO).desde, undefined, "en el grupo viejo no se escribe nada");
  assert.equal(enGrupo("fede@lid", NUEVO).rango, "veterano");
  assert.equal(R.chequearAscenso(NUEVO, "fede@lid", F.getUser("fede@lid"), ahora), null, "veterano ya era: no sube ni cobra");
  assert.equal(R.chequearAscenso(NUEVO, "eva@lid", F.getUser("eva@lid"), ahora), null, "sin rango guardado, se anota sin anunciar");
  assert.equal(F.getSaldoCoins(NUEVO, "fede@lid"), 0);
  assert.equal(F.getSaldoCoins(NUEVO, "eva@lid"), 0);
});

test("copiarStats: todo o nada, si algo falla en el medio no cambia nada", () => {
  tresGrupos();
  const nuevo = filasDe(NUEVO);
  const beto = enGrupo(BETO, NUEVO);
  // Caro's row comes after Ana's and Beto's: by then they were written already, inside the transaction.
  F.db.exec(`CREATE TEMP TRIGGER falla_importar BEFORE UPDATE OF inGroup ON users WHEN NEW.lid = '${CARO}' BEGIN SELECT RAISE(ABORT, 'falla de prueba'); END`);
  try {
    assert.throws(() => L.copiarStats(VIEJO, NUEVO), /falla de prueba/);
  } finally {
    F.db.exec(`DROP TRIGGER falla_importar`);
  }
  assert.deepEqual(filasDe(NUEVO), nuevo);
  assert.deepEqual(enGrupo(BETO, NUEVO), beto);
  assert.equal(enGrupo(ANA, NUEVO), undefined);
});

test("copiarStats: solo entre dos grupos distintos", () => {
  assert.throws(() => L.copiarStats(VIEJO, VIEJO), /dos grupos distintos/);
  assert.throws(() => L.copiarStats("59899@s.whatsapp.net", NUEVO), /dos grupos distintos/);
});

// ---------- which groups, and what it would do ----------

test("gruposConStats: los grupos con stats de alguien menos el de acá, el de charla más reciente primero", () => {
  tresGrupos();
  // One with stats in someone's data alone, and one where nobody has any: a count of 0 isn't one.
  const SOLO_DATOS = "120363000000000004@g.us";
  const SIN_STATS = "120363000000000005@g.us";
  persona("gabi@lid", { [SOLO_DATOS]: { messageCount: 10 }, [SIN_STATS]: { messageCount: 0, warn: 1 } });
  // Not a group: a private chat's rows don't make it one.
  F.db.prepare(`INSERT INTO urucoins (chat, usuario, saldo) VALUES (?, ?, ?)`).run("59899000000@s.whatsapp.net", ANA, 5);
  F.db.prepare(`INSERT INTO actividad_diaria (chat, usuario, fecha, mensajes) VALUES (?, ?, ?, ?)`).run(VIEJO, ANA, "2026-12-10", 1);
  F.db.prepare(`INSERT INTO actividad_diaria (chat, usuario, fecha, mensajes) VALUES (?, ?, ?, ?)`).run(SOLO_DATOS, "gabi@lid", "2026-12-11", 1);

  assert.deepEqual(L.gruposConStats(NUEVO), [
    { chat: SOLO_DATOS, personas: 1, ultimo: "2026-12-11" },
    { chat: VIEJO, personas: 2, ultimo: "2026-12-10" },
    { chat: OTRO, personas: 1, ultimo: null },
  ]);
  assert.ok(L.gruposConStats().some((g) => g.chat === NUEVO), "sin excepción, también el de acá");
});

test("queHariaImportar: cuántos trae y cuántos de acá quedan sin stats, sin cambiar nada", () => {
  tresGrupos();
  const nuevo = filasDe(NUEVO);
  assert.deepEqual(L.queHariaImportar(VIEJO, NUEVO), { traidas: 2, pierden: 1 });
  assert.deepEqual(L.queHariaImportar(OTRO, NUEVO), { traidas: 1, pierden: 2 });
  assert.deepEqual(filasDe(NUEVO), nuevo);
});

// ---------- .importstats ----------

// The bot is in the old group and in this one, not in the other one any more.
function cliente({ participando = { [VIEJO]: { id: VIEJO, subject: "Los de siempre @59899123456" }, [NUEVO]: { id: NUEVO, subject: "Los de siempre 2" } } } = {}) {
  const client = clienteFalso();
  client.groupFetchAllParticipating = async () => participando;
  return client;
}
const enElGrupo = (extra = {}) => ({ chat: NUEVO, isGroup: true, ...OWNER, ...extra });
// What the bot answers to a .importstats: [{ chat, text }].
async function importstats(args, { client = cliente(), m = enElGrupo() } = {}) {
  globalThis.enviados = [];
  await plugin.run(m, { client, args });
  return globalThis.enviados.map((e) => ({ chat: e.chat, text: e.msg.text, mentions: e.msg.mentions }));
}

test(".importstats: es del owner y en un grupo", () => {
  assert.deepEqual(plugin.cmd, ["importstats", "importstatspueblo", "importantecedentes", "importconfig", "importmemoria", "importpreferencias", "importartodo"]);
  assert.equal(plugin.onlyOwner, true);
  assert.equal(plugin.onlyGroup, true);
});

test(".importstats: la lista va por privado, el número muestra qué cambiaría y confirmar lo hace, con una copia de la base antes", async () => {
  tresGrupos();
  const nuevo = filasDe(NUEVO);
  const viejo = filasDe(VIEJO);

  const [privado, aviso] = await importstats([]);
  assert.equal(privado.chat, OWNER.senderJid, "por privado, a quien lo pidió");
  assert.equal(privado.text, `📊 *Grupos con stats*, para traer a *Los de siempre 2*:\n\n1. *Los de siempre @59899123456* · 2 personas\n\nEn el grupo, elegí uno con *.importstats <número>*: antes de traer nada te digo qué cambiaría.\n\nHay 1 más donde ya no estoy: te lo paso con *.importstats viejos*.`);
  assert.equal(privado.mentions, undefined, "los nombres van como son: no arroban a nadie");
  assert.deepEqual(aviso, { chat: NUEVO, text: "📊 Te mandé por privado el grupo que tiene stats. Elegí uno con *.importstats <número>*.", mentions: undefined });

  const [muestra] = await importstats(["1"]);
  assert.equal(muestra.chat, NUEVO);
  assert.equal(
    muestra.text,
    "📊 Traería acá las stats de *Los de siempre 59899123456*: 2 personas (mensajes, rango, UruCoins, aura, ranking del mes, rachas, trivia, laburos, inventario y cumpleaños).\n\n⚠️ Reemplazan a las de este grupo: 1 persona que tiene stats acá y no allá queda en cero. El resto del grupo (pueblo, banco, empresas, configuración) queda como está, y *Los de siempre 59899123456* conserva las suyas. El pueblo, con su banco y sus empresas, se trae aparte con *.importstatspueblo*.\n\nAntes hago una copia de la base. Para hacerlo, confirmá en los próximos 5 minutos: *.importstats confirmar*",
  );
  assert.deepEqual(filasDe(NUEVO), nuevo, "mostrarlo no cambia nada");

  // Another owner can't confirm what was shown to this one.
  const [ajeno] = await importstats(["confirmar"], { m: enElGrupo({ sender: "otro@lid", senderJid: "59899000000@s.whatsapp.net" }) });
  assert.match(ajeno.text, /^📊 No hay nada para confirmar/);
  assert.deepEqual(filasDe(NUEVO), nuevo);

  const [hecho] = await importstats(["confirmar"]);
  const copia = /quedó en (database\/backups\/antes-de-importstats-\d{4}-\d{2}-\d{2}-\d{6}\.db)\.$/.exec(hecho.text)?.[1];
  assert.equal(hecho.text, `✅ Listo: traje las stats de *Los de siempre 59899123456* (2 personas). La copia de la base de antes quedó en ${copia}.`);
  assert.deepEqual(filasDe(NUEVO), viejo);
  // The copy is the database as it was before: the new group's own stats.
  const antes = new Database(copia, { readonly: true, fileMustExist: true });
  try {
    assert.equal(antes.prepare(`SELECT saldo FROM urucoins WHERE chat = ? AND usuario = ?`).get(NUEVO, CARO).saldo, 800);
  } finally {
    antes.close();
  }

  const [otraVez] = await importstats(["confirmar"]);
  assert.match(otraVez.text, /^📊 No hay nada para confirmar/, "una vez hecho, no queda nada por confirmar");
});

test(".importstats: sin la lista, con un número que no está, o algo que no entiende, no hace nada", async () => {
  tresGrupos();
  const nuevo = filasDe(NUEVO);
  assert.match((await importstats(["1"]))[0].text, /^📊 Primero pedí la lista con \*\.importstats\*/);
  await importstats([]);
  assert.equal((await importstats(["3"]))[0].text, "📊 Ese número no está en la lista: elegí uno del 1 al 1.");
  assert.equal((await importstats(["0"]))[0].text, "📊 Ese número no está en la lista: elegí uno del 1 al 1.");
  assert.match((await importstats(["1", "ya"]))[0].text, /^📊 Va así: \*\.importstats\*/);
  assert.match((await importstats(["todo"]))[0].text, /^📊 Va así: \*\.importstats\*/);
  // Another owner's list isn't theirs to pick from.
  assert.match((await importstats(["1"], { m: enElGrupo({ sender: "otro@lid", senderJid: "59899000000@s.whatsapp.net" }) }))[0].text, /^📊 Primero pedí la lista/);
  assert.deepEqual(filasDe(NUEVO), nuevo);
});

test(".importstats: los grupos que el bot dejó van aparte, con viejos, y el número elige de la última lista", async () => {
  tresGrupos();
  const [privado, aviso] = await importstats(["viejos"]);
  assert.equal(privado.text, `📊 *Grupos con stats*, para traer a *Los de siempre 2*:\n\n1. ${OTRO} (ya no estoy ahí) · 1 persona\n\nEn el grupo, elegí uno con *.importstats <número>*: antes de traer nada te digo qué cambiaría.`);
  assert.match(aviso.text, /^📊 Te mandé por privado el grupo que tiene stats\./);
  assert.ok((await importstats(["1"]))[0].text.startsWith(`📊 Traería acá las stats de *${OTRO}*: 1 persona`));
  // In none of them any more: the ones it left go without asking.
  const fuera = cliente({ participando: { [NUEVO]: { id: NUEVO, subject: "Los de siempre 2" } } });
  const [todos] = await importstats([], { client: fuera });
  assert.equal(todos.text.match(/\(ya no estoy ahí\)/g).length, 2);
  assert.doesNotMatch(todos.text, /viejos/);
  // Still in all of them.
  const dentro = cliente({ participando: { [VIEJO]: { id: VIEJO, subject: "A" }, [OTRO]: { id: OTRO }, [NUEVO]: { id: NUEVO, subject: "C" } } });
  assert.deepEqual(await importstats(["viejos"], { client: dentro }), [{ chat: NUEVO, text: "📊 No hay grupos con stats de los que me haya ido.", mentions: undefined }]);
});

test(".importstats: la lista y lo mostrado se vencen", async () => {
  tresGrupos();
  const nuevo = filasDe(NUEVO);
  let ahora = Date.now();
  P._dep.ahora = () => ahora;
  await importstats([]);
  await importstats(["1"]);
  ahora += P.IMPORTAR.CONFIRMAR_MS + 1;
  assert.match((await importstats(["confirmar"]))[0].text, /^📊 No hay nada para confirmar/);
  assert.deepEqual(filasDe(NUEVO), nuevo);
  ahora += P.IMPORTAR.LISTA_MS;
  assert.match((await importstats(["1"]))[0].text, /^📊 Primero pedí la lista/);
});

test(".importstats: sin otro grupo con stats lo dice, y sin poder mandar la lista por privado no guarda ninguna", async () => {
  sembrar(NUEVO, CARO, 1);
  assert.deepEqual(await importstats([]), [{ chat: NUEVO, text: "📊 No hay otro grupo con stats para traer acá.", mentions: undefined }]);
  sembrar(VIEJO, ANA, 2);
  const client = cliente();
  client.sendMessage = async () => {
    throw new Error("sin conexión");
  };
  assert.deepEqual(await importstats([], { client }), [{ chat: NUEVO, text: "No te pude mandar por privado la lista de grupos. Probá de nuevo en un rato.", mentions: undefined }]);
  assert.match((await importstats(["1"]))[0].text, /^📊 Primero pedí la lista/);
});

test(".importstats: sin WhatsApp, la lista sale con lo que el bot tiene a mano y sin decir de cuáles salió", async () => {
  tresGrupos();
  const client = cliente();
  client.groupFetchAllParticipating = async () => {
    throw new Error("Connection Closed");
  };
  client.chats[VIEJO] = { id: VIEJO, subject: "Los de siempre" };
  const [privado] = await importstats([], { client });
  assert.match(privado.text, /\n1\. \*Los de siempre\* · 2 personas\n2\. 120363000000000003@g\.us · 1 persona\n/);
  // Out of client.chats, the last copy the bot had of the group (lib/cache-grupos.js).
  const { guardar } = await import("../lib/cache-grupos.js");
  guardar(null, OTRO, { id: OTRO, subject: "El de antes" });
  const [otra] = await importstats([], { client });
  assert.match(otra.text, /\n2\. \*El de antes\* · 1 persona\n/);
});

test(".importstats: con la fecha del último mensaje de cada grupo", async () => {
  tresGrupos();
  const ayer = new Date(Date.now() - DIA);
  const clave = `${ayer.getFullYear()}-${String(ayer.getMonth() + 1).padStart(2, "0")}-${String(ayer.getDate()).padStart(2, "0")}`;
  F.db.prepare(`INSERT INTO actividad_diaria (chat, usuario, fecha, mensajes) VALUES (?, ?, ?, ?)`).run(VIEJO, ANA, clave, 1);
  const [privado] = await importstats([]);
  assert.match(privado.text, /\n1\. \*Los de siempre @59899123456\* · 2 personas · último mensaje ayer\n/);
});

test(".importstats: si no puede copiar la base, no trae nada", async () => {
  tresGrupos();
  const nuevo = filasDe(NUEVO);
  await importstats([]);
  await importstats(["1"]);
  const carpeta = B.BACKUP.CARPETA;
  // A file where the folder would go: the copy can't be made.
  fs.writeFileSync("no-es-carpeta", "");
  B.BACKUP.CARPETA = "./no-es-carpeta/backups";
  try {
    const [respuesta] = await importstats(["confirmar"]);
    assert.match(respuesta.text, /^❌ No pude hacer la copia de la base, así que no traje nada: /);
  } finally {
    B.BACKUP.CARPETA = carpeta;
  }
  assert.deepEqual(filasDe(NUEVO), nuevo);
});

test(".importstats: un grupo que se quedó sin stats entre la lista y el número no se ofrece", async () => {
  tresGrupos();
  await importstats([]);
  for (const tabla of STATS) F.db.prepare(`DELETE FROM ${tabla} WHERE chat = ?`).run(VIEJO);
  persona(ANA, {});
  persona(BETO, { [NUEVO]: { messageCount: 7 } });
  assert.equal((await importstats(["1"]))[0].text, "📊 *Los de siempre 59899123456* ya no tiene stats: no hay nada para traer.");
  assert.match((await importstats(["confirmar"]))[0].text, /^📊 No hay nada para confirmar/);
});

// ---------- the copy before ----------

test("respaldarAntesDe: una copia aparte, de las que quedan las últimas 3, y las diarias como estaban", async () => {
  fs.rmSync(B.BACKUP.CARPETA, { recursive: true, force: true });
  const diaria = await B.hacerBackup();
  const hechas = [];
  for (let s = 1; s <= 5; s++) hechas.push(await B.respaldarAntesDe("importstats", new Date(2026, 11, 11, 19, 5, s)));
  assert.equal(path.basename(hechas[0]), "antes-de-importstats-2026-12-11-190501.db");
  const quedan = fs.readdirSync(B.BACKUP.CARPETA).sort();
  assert.deepEqual(quedan, [...hechas.slice(2).map((f) => path.basename(f)), path.basename(diaria)].sort());
  // The daily ones go on counting their own: the last one is still the day's.
  assert.equal(B.ultimoBackup().archivo, diaria);
});
