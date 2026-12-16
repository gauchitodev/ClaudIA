import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import Database from "better-sqlite3";
import { clienteFalso, esperar } from "./helpers.mjs";
import { partidasMines } from "../lib/mines.js";
import { fechaYHora, haceCuanto } from "../lib/tiempo.js";
import {
  A,
  AHORA,
  ANA,
  B,
  BETO,
  CACHE,
  CARO,
  DIA,
  F,
  GENTE,
  HORA,
  L,
  NUMERO_ANA,
  NUMERO_BETO,
  R,
  RESPALDO,
  archivoDe,
  carpeta,
  columnasDe,
  deLaPersona,
  enLaCarpeta,
  enPiezas,
  enganchadas,
  fila,
  filas,
  limpiar,
  persona,
  preparar,
} from "./helpers-backup-grupo.mjs";

let P, plugin, LECTOR;

before(async () => {
  await preparar("grupo-restaurar");
  P = await import("../plugins/grupo-restaurar.js");
  plugin = P.default;
  LECTOR = R._dep.lector;
});
beforeEach(() => {
  limpiar();
  R._dep.lector = LECTOR;
  P._olvidar();
  P._dep.ahora = () => AHORA;
  P._dep.bajar = async (documento) => enPiezas(documento.bytes);
  partidasMines.clear();
});

// ---------- receiving one, and reading it apart ----------

test("guardarRecibido: lo que baja queda en un archivo, y si pasa del tope se corta ahí y no queda nada", async (t) => {
  const bytes = Buffer.from("0123456789".repeat(1000));
  const archivo = await R.guardarRecibido(enPiezas(bytes, 777));
  assert.deepEqual(fs.readFileSync(archivo), bytes);
  assert.deepEqual(enLaCarpeta(), [path.basename(archivo)]);
  fs.rmSync(archivo);
  const tope = R.RESTAURAR.MAX_BYTES;
  R.RESTAURAR.MAX_BYTES = 5000;
  t.after(() => (R.RESTAURAR.MAX_BYTES = tope));
  let pedidas = 0;
  const contadas = (async function* () {
    for await (const pieza of enPiezas(bytes, 777)) {
      pedidas++;
      yield pieza;
    }
  })();
  await assert.rejects(R.guardarRecibido(contadas), (e) => e instanceof L.ArchivoInvalido && e.motivo === L.MOTIVOS.GRANDE);
  // Not one piece more than it took to know.
  assert.equal(pedidas, 7);
  assert.deepEqual(enLaCarpeta(), []);
  // Exactly the cap fits.
  fs.rmSync(await R.guardarRecibido(enPiezas(bytes.subarray(0, 5000), 777)));
  // And if the download fails halfway, what came down goes too.
  const cortada = (async function* () {
    yield bytes.subarray(0, 100);
    throw new Error("se cortó");
  })();
  await assert.rejects(R.guardarRecibido(cortada), /se cortó/);
  assert.deepEqual(enLaCarpeta(), []);
});

test("leerAparte: lee el archivo en un hilo aparte y deja la base para cargar; el archivo recibido se va", async (t) => {
  fila("urucoins", { chat: A, usuario: ANA, saldo: 500 });
  const recibido = archivoDe(t, (b) => fila("urucoins", { chat: B, usuario: ANA, saldo: 1 }, b));
  const leido = await R.leerAparte(recibido);
  t.after(() => fs.rmSync(leido.archivo, { force: true }));
  assert.deepEqual(Object.keys(leido).sort(), ["afuera", "archivo", "info"]);
  assert.deepEqual(leido.info, { formato: 1, version: "v9.9.9", grupo: A, nombre: "Ventas del barrio", fecha: AHORA, pidio: ANA });
  assert.deepEqual(leido.afuera, { urucoins: 1 });
  assert.deepEqual(enLaCarpeta(), [path.basename(leido.archivo)]);
  const base = new Database(leido.archivo, { readonly: true });
  t.after(() => base.close());
  assert.deepEqual(filas("urucoins", base), [{ chat: A, usuario: ANA, saldo: 500 }]);
  // And it loads.
  F.db.prepare(`UPDATE urucoins SET saldo = 1 WHERE chat = ?`).run(A);
  R.restaurar(A, leido.archivo, { participantes: GENTE, ahora: AHORA });
  assert.equal(F.db.prepare(`SELECT saldo FROM urucoins WHERE chat = ?`).get(A).saldo, 500);
});

test("leerAparte: lo que no es un backup se rechaza con su motivo, y no queda nada de él", async (t) => {
  const noEs = archivoDe(t, (b) => b.exec(`CREATE VIEW ricos AS SELECT * FROM urucoins`));
  await assert.rejects(R.leerAparte(noEs), (e) => e instanceof L.ArchivoInvalido && e.motivo === L.MOTIVOS.NO_ES && e.detalle === "tiene un view" && e.message === `${L.MOTIVOS.NO_ES} (tiene un view)`);
  const masNuevo = archivoDe(t, (b) => b.prepare(`UPDATE backup_info SET valor = 'v10.0.0' WHERE clave = 'version'`).run());
  await assert.rejects(R.leerAparte(masNuevo), (e) => e instanceof L.ArchivoInvalido && e.motivo === L.MOTIVOS.MAS_NUEVO && e.detalle === "");
  assert.deepEqual(enLaCarpeta(), []);
});

test("leerAparte: una lectura que tarda más de lo que se espera se corta, y una que termina sin contestar se dice; de ninguna queda nada", async (t) => {
  // A reader that never answers, and one that goes without a word.
  fs.writeFileSync("lento.mjs", `import fs from "fs";\nimport { workerData } from "worker_threads";\nfs.writeFileSync(workerData.leerBackup.archivo, "a medias");\nfs.writeFileSync(workerData.leerBackup.archivo + ".cruda", "a medias");\nsetInterval(() => {}, 1000);\n`);
  fs.writeFileSync("mudo.mjs", `process.exit(3);\n`);
  fs.writeFileSync("roto.mjs", `throw new Error("no arranco");\n`);
  t.after(() => {
    for (const f of ["lento.mjs", "mudo.mjs", "roto.mjs"]) fs.rmSync(f, { force: true });
  });
  R._dep.lector = path.resolve("lento.mjs");
  await assert.rejects(R.leerAparte(archivoDe(t), { limiteMs: 300 }), (e) => e instanceof L.ArchivoInvalido && e.motivo === L.MOTIVOS.LENTO);
  assert.deepEqual(enLaCarpeta(), []);
  R._dep.lector = path.resolve("mudo.mjs");
  await assert.rejects(R.leerAparte(archivoDe(t)), (e) => !(e instanceof L.ArchivoInvalido) && /terminó sin contestar \(3\)/.test(e.message));
  assert.deepEqual(enLaCarpeta(), []);
  R._dep.lector = path.resolve("roto.mjs");
  await assert.rejects(R.leerAparte(archivoDe(t)), (e) => !(e instanceof L.ArchivoInvalido) && /no arranco/.test(e.message));
  assert.deepEqual(enLaCarpeta(), []);
  R._dep.lector = path.resolve("no-existe.mjs");
  await assert.rejects(R.leerAparte(archivoDe(t)));
  assert.deepEqual(enLaCarpeta(), []);
});

test("leerAparte: un archivo con filas numeradas más allá de lo que un número de JavaScript cuenta se lee igual, y una sola vez cada una", async (t) => {
  const recibido = archivoDe(t, (b) => {
    b.prepare(`UPDATE backup_info SET valor = 'v9.9.8' WHERE clave = 'version'`).run();
    const suyas = columnasDe("users", b).map((c) => `"${c.name}" ${c.type}`);
    b.exec(`DROP TABLE users`);
    b.exec(`CREATE TABLE users (n INTEGER PRIMARY KEY, ${suyas.join(", ")})`);
    // 2^53 + 1: read as a number it's 2^53, and asking for the rows after that one gave this one again, forever.
    b.prepare(`INSERT INTO users (n, lid, pushName, inGroup) VALUES (?, ?, 'x', ?)`).run(5n, BETO, JSON.stringify({ [A]: { warn: 2 } }));
    b.prepare(`INSERT INTO users (n, lid, pushName, inGroup) VALUES (?, ?, 'x', ?)`).run(9007199254740993n, ANA, JSON.stringify({ [A]: { warn: 1 } }));
  });
  const leido = await R.leerAparte(recibido, { limiteMs: 20_000 });
  t.after(() => fs.rmSync(leido.archivo, { force: true }));
  assert.deepEqual(leido.afuera, {});
  const base = new Database(leido.archivo, { readonly: true });
  t.after(() => base.close());
  assert.deepEqual(
    filas("users", base).map((u) => u.lid),
    [BETO, ANA],
  );
});

test("leerAparte: lo que quedó en la carpeta de una lectura que el bot no terminó se va con la siguiente, pasada una hora", async (t) => {
  // The file to read first: making one sweeps the folder too, and here it's the reading that has to.
  const recibido = archivoDe(t);
  const viejos = ["a.recibido", "b.db", "b.db.cruda"];
  const hace = (ms) => new Date(AHORA - ms);
  for (const f of viejos) {
    fs.writeFileSync(path.join(carpeta(), f), "x");
    fs.utimesSync(path.join(carpeta(), f), hace(2 * HORA), hace(2 * HORA));
  }
  for (const f of ["c.recibido", "otra.cosa"]) {
    fs.writeFileSync(path.join(carpeta(), f), "x");
    fs.utimesSync(path.join(carpeta(), f), hace(f === "otra.cosa" ? 2 * HORA : HORA / 2), hace(HORA / 2));
  }
  const leido = await R.leerAparte(recibido);
  assert.deepEqual(enLaCarpeta().sort(), ["c.recibido", "otra.cosa", path.basename(leido.archivo)].sort());
});

// ---------- the command ----------

// A client that keeps what goes out as a file with what the file had when it went: the plugin takes it away after.
// grupos: what WhatsApp says of each group, { chat: { subject, participants } }.
function cliente(grupos = {}) {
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
const textos = () => globalThis.enviados.filter((e) => e.msg?.text).map((e) => [e.chat, e.msg.text]);
const DE_ANA = { sender: ANA, senderJid: NUMERO_ANA };
const DE_BETO = { sender: BETO, senderJid: NUMERO_BETO };
const DE_CARO = { sender: CARO, senderJid: "" };
const OWNER = { sender: "99999999@lid", senderJid: "59899111222@s.whatsapp.net" };
// Ana created the group, Beto is an admin of it and Caro is in it.
const SUYOS = [
  { id: ANA, admin: "superadmin" },
  { id: BETO, admin: "admin" },
  { id: CARO, admin: null },
  { id: OWNER.sender, admin: "admin" },
];
const VENTAS = { [A]: { subject: "Ventas del barrio", participants: SUYOS } };
// And another group, which Beto created, with the bot's owner and Caro as its admins.
const CON_OTRO = {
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
const SIN_GRUPO = "🗄️ Ese backup es de un grupo en el que no estoy, o WhatsApp no me contestó por él. Un backup se carga en el grupo del que se hizo, y tengo que estar ahí: si estoy, probá de nuevo en un rato.";
const NINGUNO = "🗄️ No estoy en ningún grupo que hayas creado. El backup de un grupo lo carga quien lo creó o, si ya no está en el grupo, cualquiera de sus admins de WhatsApp.";
const porPrivado = (quien) => ({ chat: quien.senderJid || quien.sender, isGroup: false, sender: quien.sender, senderJid: quien.senderJid || "" });
// A message by private with a file: replying to it, or the file itself with the command written on it.
function conArchivo(quien, bytes, { citado = true, pesa = bytes.length } = {}) {
  const adjunto = { mediaType: "documentMessage", mediaMessage: { documentMessage: { fileLength: pesa, fileName: "backup.db", bytes } } };
  return { ...porPrivado(quien), ...(citado ? { quoted: adjunto } : adjunto) };
}
const correr = (m, client, ...args) => plugin.run(m, { client, args });
const saldo = (chat, usuario, n) => F.db.prepare(`INSERT INTO urucoins (chat, usuario, saldo) VALUES (?, ?, ?) ON CONFLICT (chat, usuario) DO UPDATE SET saldo = excluded.saldo`).run(chat, usuario, n);
const saldoDe = (chat, usuario) => F.db.prepare(`SELECT saldo FROM urucoins WHERE chat = ? AND usuario = ?`).get(chat, usuario)?.saldo;
const copiasDeLaBase = () => (fs.existsSync("database/backups") ? fs.readdirSync("database/backups").filter((f) => /^antes-de-restaurargrupo-.*\.db$/.test(f)) : []);
const DE_ANTES = AHORA - 3 * DIA;
const MINUTO = 60 * 1000;
const cuando = () => `el ${fechaYHora(DE_ANTES)} (${haceCuanto(DE_ANTES, AHORA)})`;
// The group with Ana at 100, its backup of three days ago, and Ana at 900 since. Returns the file's bytes.
function grupoConBackup(t, cambio = null) {
  F.db.prepare(`INSERT OR IGNORE INTO chats (remoteJid) VALUES (?)`).run(A);
  saldo(A, ANA, 100);
  saldo(B, ANA, 7);
  const bytes = fs.readFileSync(archivoDe(t, cambio, { ahora: DE_ANTES }));
  fs.rmSync(carpeta(), { recursive: true, force: true });
  saldo(A, ANA, 900);
  return bytes;
}
function callarErrores(t) {
  const original = console.error;
  const vistos = [];
  console.error = (...a) => vistos.push(a);
  t.after(() => (console.error = original));
  return vistos;
}
// What a call gives, or SIGUE if it was left waiting behind a gate the test holds closed: awaited as it is, a call that
// got through where it shouldn't would wait there for good, and the file would never end.
const SIGUE = "sigue esperando";
const pronto = async (promesa) => {
  const corte = new AbortController();
  try {
    return await Promise.race([promesa, esperar(2000, SIGUE, { signal: corte.signal })]);
  } finally {
    corte.abort();
  }
};
const COMO = "🗄️ Va así: por privado, respondé con *.restaurargrupo* al archivo que te mandé con .backupgrupo (o mandámelo con eso escrito). Te digo qué trae y qué pasaría, y recién lo cargo con *.restaurargrupo confirmar*.";
const NADA = "🗄️ No hay nada para confirmar: respondé con *.restaurargrupo* al archivo del backup, y confirmá dentro de los 5 minutos.";

test(".restaurargrupo: quien creó el grupo responde por privado al archivo, ve qué trae y qué pasaría, y al confirmar el grupo queda como estaba en él", async (t) => {
  const bytes = grupoConBackup(t);
  persona(ANA, NUMERO_ANA, "Ana", { [A]: { warn: 1 } });
  const client = cliente(VENTAS);
  // No flag of the dispatcher's decides it: the bot's owner and the bot's own admins pass those.
  for (const bandera of ["onlyOwner", "onlyAdmin", "onlyMod", "onlyGroup", "botAdmin"]) assert.equal(plugin[bandera], undefined, bandera);
  assert.deepEqual(plugin.cmd, ["restaurargrupo"]);

  await correr(conArchivo(DE_ANA, bytes), client);
  assert.deepEqual(textos(), [
    [
      NUMERO_ANA,
      [
        "🗄️ *Backup de Ventas del barrio*",
        `Es del ${fechaYHora(DE_ANTES)} (${haceCuanto(DE_ANTES, AHORA)}), hecho con la versión v9.9.9.`,
        "",
        "Trae 2 datos del grupo, lo de 0 personas y 0 stickers.",
        "",
        "Si lo cargo, *todo lo que guardo hoy de ese grupo se reemplaza por lo del archivo*: las monedas, el pueblo, los rangos, las advertencias, la configuración, lo que sé de cada uno y los stickers quedan como estaban ese día, y lo que pasó desde entonces se pierde. Antes te mando un backup de cómo está ahora, por si querés volver.",
        "",
        "Queda como está: si estoy prendida o apagada en el grupo, lo que el dueño del bot configuró ahí y quiénes pidieron ser espías. Los recordatorios que ya pasaron no salen.",
        "",
        "Para cargarlo, mandame *.restaurargrupo confirmar* en los próximos 5 minutos. Con *.restaurargrupo cancelar* lo descarto.",
      ].join("\n"),
    ],
  ]);
  // Read, and nothing else: the group is as it was, and nothing went out but the answer.
  assert.equal(saldoDe(A, ANA), 900);
  assert.deepEqual([client.archivos, client.pedidas, client.listas, copiasDeLaBase()], [[], [A], 1, []]);
  assert.equal(enLaCarpeta().length, 1);

  // A minute later.
  P._dep.ahora = () => AHORA + MINUTO;
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_ANA), client, "confirmar");
  assert.equal(saldoDe(A, ANA), 100);
  assert.equal(saldoDe(B, ANA), 7);
  // What Ana had there since the file was made is gone with the rest.
  assert.deepEqual(deLaPersona(ANA).inGroup, {});
  // First, the group as it was up to now, to whoever asked; and the whole database's copy, for whoever hosts the bot.
  assert.equal(client.archivos.length, 1);
  const [antes] = client.archivos;
  assert.equal(antes.chat, NUMERO_ANA);
  assert.deepEqual(antes.saldos, [{ chat: A, usuario: ANA, saldo: 900 }]);
  assert.ok(antes.caption.startsWith("🗄️ Backup de *Ventas del barrio* como está ahora, antes de cargarle el otro ("), antes.caption);
  assert.ok(antes.caption.endsWith("Si querés volver a esto, respondé a este archivo con *.restaurargrupo*. Cuidalo: tiene datos de toda la gente del grupo."), antes.caption);
  assert.deepEqual(antes.opciones, { asDocument: true });
  assert.equal(copiasDeLaBase().length, 1);
  // The group is told, and whoever asked.
  assert.deepEqual(textos(), [
    [A, `♻️ Cargué un backup de este grupo, a pedido de @11111111: todo lo que guardo de acá quedó como estaba ${cuando()}. Lo que pasó desde entonces no está.`],
    [NUMERO_ANA, `✅ Listo: *Ventas del barrio* quedó como estaba ${cuando()}. Arriba te dejé el backup de cómo estaba hasta recién.`],
  ]);
  // Whoever asked is tagged in the group as who they are, and not as whatever the digits in the text read as.
  assert.deepEqual(globalThis.enviados.find((e) => e.chat === A).msg.mentions, [ANA]);
  // Who's who was asked of WhatsApp both times, and nothing of the file is left.
  assert.deepEqual(client.pedidas, [A, A]);
  assert.deepEqual(enLaCarpeta(), []);
  assert.deepEqual(enganchadas(), ["main"]);

  // Loaded once: there's nothing left to confirm.
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_ANA), client, "confirmar");
  assert.deepEqual(textos(), [[NUMERO_ANA, NADA]]);
  assert.equal(client.archivos.length, 1);
});

test(".restaurargrupo: va por privado y con un archivo; con el archivo mismo también; y cancelar lo descarta", async (t) => {
  const bytes = grupoConBackup(t);
  const client = cliente(VENTAS);
  let bajados = 0;
  P._dep.bajar = async (documento) => {
    bajados++;
    return enPiezas(documento.bytes);
  };
  // In the group, whatever comes with it.
  for (const args of [[], ["confirmar"], ["cancelar"]]) await plugin.run({ ...conArchivo(DE_ANA, bytes), chat: A, isGroup: true }, { client, args });
  const POR_PRIVADO = "🗄️ Eso va por privado: el archivo tiene datos de toda la gente del grupo. Escribime ahí y respondé con *.restaurargrupo* al archivo del backup.";
  assert.deepEqual(textos(), [1, 2, 3].map(() => [A, POR_PRIVADO]));
  // By private, with no file, replying to something that isn't one, or with something else written.
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_ANA), client);
  await correr({ ...porPrivado(DE_ANA), quoted: { mediaType: "imageMessage", mediaMessage: { imageMessage: {} } } }, client);
  await correr(conArchivo(DE_ANA, bytes), client, "ya");
  await correr(conArchivo(DE_ANA, bytes), client, "confirmar", "ya");
  assert.deepEqual(textos(), [1, 2, 3, 4].map(() => [NUMERO_ANA, COMO]));
  assert.deepEqual([bajados, client.pedidas, enLaCarpeta()], [0, [], []]);
  // Nothing was read, so there's nothing to confirm or to cancel.
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_ANA), client, "confirmar");
  await correr(porPrivado(DE_ANA), client, "cancelar");
  assert.deepEqual(textos(), [
    [NUMERO_ANA, NADA],
    [NUMERO_ANA, "🗄️ No tenía ningún archivo tuyo esperando."],
  ]);

  // The file itself, with the command written on it.
  globalThis.enviados.length = 0;
  await correr(conArchivo(DE_ANA, bytes, { citado: false }), client);
  assert.match(textos()[0][1], /^🗄️ \*Backup de Ventas del barrio\*\n/);
  assert.equal(enLaCarpeta().length, 1);
  // With something else written after it, it isn't that: the file stays.
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_ANA), client, "cancelar", "ya");
  assert.deepEqual(textos(), [[NUMERO_ANA, COMO]]);
  assert.equal(enLaCarpeta().length, 1);
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_ANA), client, "CANCELAR");
  assert.deepEqual(textos(), [[NUMERO_ANA, "🗄️ Listo, descarté ese archivo: no cargué nada."]]);
  assert.deepEqual(enLaCarpeta(), []);
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_ANA), client, "confirmar");
  assert.deepEqual(textos(), [[NUMERO_ANA, NADA]]);
  assert.equal(saldoDe(A, ANA), 900);
  assert.deepEqual(client.archivos, []);
});

test(".restaurargrupo: solo quien creó el grupo; ni el dueño del bot, ni un admin, ni nadie más; y si quien lo creó ya no está, cualquiera de sus admins", async (t) => {
  const bytes = grupoConBackup(t);
  let bajados = 0;
  P._dep.bajar = async (documento) => {
    bajados++;
    return enPiezas(documento.bytes);
  };
  // Whoever may load a backup in no group the bot is in is told so before anything comes down: the bot's owner, an
  // admin of a group whose creator is in it, someone in it and nothing more, and a stranger.
  const client = cliente(VENTAS);
  for (const quien of [OWNER, DE_BETO, DE_CARO, { sender: "77777777@lid", senderJid: "" }]) {
    globalThis.enviados.length = 0;
    await plugin.run(conArchivo(quien, bytes), { client, args: [], isOwner: quien === OWNER, isAdmin: true, isWaAdmin: true });
    assert.deepEqual(textos(), [[quien.senderJid || quien.sender, NINGUNO]], quien.sender);
  }
  assert.deepEqual([bajados, client.pedidas, enLaCarpeta()], [0, [], []]);
  // And whoever may in another group, when the file turns out to be this one's: Beto created the other, and Caro and
  // the bot's owner are admins of it with its creator there.
  const conOtro = cliente(CON_OTRO);
  for (const quien of [DE_BETO, OWNER]) {
    globalThis.enviados.length = 0;
    await plugin.run(conArchivo(quien, bytes), { client: conOtro, args: [], isOwner: quien === OWNER, isAdmin: true, isWaAdmin: true });
    await correr(porPrivado(quien), conOtro, "confirmar");
    assert.deepEqual(
      textos(),
      [
        [quien.senderJid, quien === OWNER ? NINGUNO : "🗄️ El backup de ese grupo lo carga quien lo creó."],
        [quien.senderJid, NADA],
      ],
      quien.sender,
    );
    // Nothing of the file is kept for someone who can't load it.
    assert.deepEqual(enLaCarpeta(), [], quien.sender);
  }
  assert.deepEqual([bajados, saldoDe(A, ANA)], [1, 900]);

  // With whoever created it gone: any of its admins, and nobody who isn't one.
  const sinAna = cliente({ [A]: { subject: "Ventas del barrio", participants: SUYOS.filter((p) => p.id !== ANA) } });
  CACHE.vaciar();
  globalThis.enviados.length = 0;
  await correr(conArchivo(DE_CARO, bytes), sinAna);
  await correr(conArchivo(DE_ANA, bytes), sinAna);
  assert.deepEqual(textos(), [
    [CARO, NINGUNO],
    [NUMERO_ANA, NINGUNO],
  ]);
  globalThis.enviados.length = 0;
  await correr(conArchivo(DE_BETO, bytes), sinAna);
  assert.match(textos()[0][1], /^🗄️ \*Backup de Ventas del barrio\*\n/);
  await correr(porPrivado(DE_BETO), sinAna, "confirmar");
  assert.equal(saldoDe(A, ANA), 100);
  assert.match(textos()[1][1], /^♻️ Cargué un backup de este grupo, a pedido de @22222222: /);
});

test(".restaurargrupo: el archivo se carga en el grupo del que se hizo, y el bot tiene que estar en él; si WhatsApp no dice quién es quién, no se carga", async (t) => {
  const bytes = grupoConBackup(t);
  const vistos = callarErrores(t);
  // Ana created another group, and the bot isn't in the file's.
  const client = cliente({ [B]: { subject: "Otro", participants: SUYOS } });
  await correr(conArchivo(DE_ANA, bytes), client);
  assert.deepEqual(textos(), [[NUMERO_ANA, SIN_GRUPO]]);
  assert.deepEqual([client.pedidas, enLaCarpeta()], [[A], []]);
  // WhatsApp doesn't give the bot's groups: nothing comes down.
  const sinGrupos = cliente(null);
  let bajados = 0;
  const bajar = P._dep.bajar;
  P._dep.bajar = async (documento) => {
    bajados++;
    return enPiezas(documento.bytes);
  };
  globalThis.enviados.length = 0;
  await correr(conArchivo(DE_ANA, bytes), sinGrupos);
  assert.deepEqual(textos(), [[NUMERO_ANA, "❌ No pude pedirle a WhatsApp los grupos en los que estoy. Probá de nuevo en un rato."]]);
  assert.deepEqual([bajados, sinGrupos.listas, enLaCarpeta()], [0, 1, []]);
  P._dep.bajar = bajar;

  // Between reading it and loading it WhatsApp is asked again: by then Ana isn't who created it.
  const antes = cliente(VENTAS);
  CACHE.vaciar();
  await correr(conArchivo(DE_ANA, bytes), antes);
  const despues = cliente({ [A]: { subject: "Ventas del barrio", participants: [{ id: BETO, admin: "superadmin" }, { id: ANA, admin: "admin" }] } });
  P._dep.ahora = () => AHORA + MINUTO;
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_ANA), despues, "confirmar");
  assert.deepEqual(textos(), [[NUMERO_ANA, "🗄️ El backup de ese grupo lo carga quien lo creó."]]);
  assert.deepEqual([saldoDe(A, ANA), despues.archivos, copiasDeLaBase(), enLaCarpeta()], [900, [], [], []]);
  // With the list the bot had at hand from a minute before, in which she still was, it asked all the same.
  assert.deepEqual(despues.pedidas, [A]);

  // And if WhatsApp doesn't answer when it's time to load it, that list doesn't count either: nothing is loaded, and
  // the file waits for when it does.
  P._olvidar();
  CACHE.vaciar();
  P._dep.ahora = () => AHORA;
  await correr(conArchivo(DE_ANA, bytes), antes);
  const mudo = cliente({});
  P._dep.ahora = () => AHORA + MINUTO;
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_ANA), mudo, "confirmar");
  assert.deepEqual(textos(), [[NUMERO_ANA, SIN_GRUPO]]);
  assert.deepEqual([saldoDe(A, ANA), mudo.pedidas, mudo.archivos, copiasDeLaBase(), enLaCarpeta().length], [900, [A], [], [], 1]);
  P._dep.ahora = () => AHORA + 2 * MINUTO;
  await correr(porPrivado(DE_ANA), antes, "confirmar");
  assert.deepEqual([saldoDe(A, ANA), antes.archivos.length, enLaCarpeta()], [100, 1, []]);
  // What was logged: the group's list that didn't come, twice, and the bot's groups, once.
  assert.equal(vistos.length, 3);
});

test(".restaurargrupo: lo que no es un backup se dice con su motivo, y un archivo más grande de lo que se lee no se baja o se corta al bajarlo", async (t) => {
  const bytes = grupoConBackup(t);
  const client = cliente(VENTAS);
  const vistos = callarErrores(t);
  let bajados = 0;
  P._dep.bajar = async (documento) => {
    bajados++;
    if (!documento.bytes) throw new Error("410 Gone");
    return enPiezas(documento.bytes);
  };
  await correr(conArchivo(DE_ANA, Buffer.from("esto es una foto de mi gato".repeat(50))), client);
  const conVista = new Database(bytes);
  conVista.exec(`CREATE VIEW ricos AS SELECT * FROM urucoins`);
  await correr(conArchivo(DE_ANA, conVista.serialize()), client);
  conVista.close();
  // What the message says it weighs is enough to say no.
  await correr(conArchivo(DE_ANA, bytes, { pesa: 101 * 1024 * 1024 }), client);
  assert.equal(bajados, 2);
  // And when it says less than it weighs, the download stops at the cap.
  const tope = R.RESTAURAR.MAX_BYTES;
  R.RESTAURAR.MAX_BYTES = 1000;
  t.after(() => (R.RESTAURAR.MAX_BYTES = tope));
  await correr(conArchivo(DE_ANA, bytes, { pesa: 10 }), client);
  R.RESTAURAR.MAX_BYTES = tope;
  // One WhatsApp no longer has.
  await correr({ ...porPrivado(DE_ANA), quoted: { mediaType: "documentMessage", mediaMessage: { documentMessage: { fileLength: 10 } } } }, client);
  assert.deepEqual(textos(), [
    [NUMERO_ANA, "🗄️ No puedo cargar ese archivo: no es un backup de un grupo hecho con .backupgrupo."],
    [NUMERO_ANA, "🗄️ No puedo cargar ese archivo: no es un backup de un grupo hecho con .backupgrupo."],
    [NUMERO_ANA, "🗄️ Ese archivo pesa 101.0 MB y leo backups de hasta 100.0 MB."],
    [NUMERO_ANA, "🗄️ No puedo cargar ese archivo: es más grande de lo que leo."],
    [NUMERO_ANA, "❌ No pude bajar ese archivo. Si hace mucho que te lo mandé, reenviámelo y respondé al reenviado."],
  ]);
  assert.deepEqual([enLaCarpeta(), client.pedidas, vistos.length], [[], [], 1]);
});

test(".restaurargrupo: pasados los minutos para confirmar no hay nada que confirmar, y leer otro archivo olvida el anterior", async (t) => {
  const bytes = grupoConBackup(t);
  const client = cliente(VENTAS);
  await correr(conArchivo(DE_ANA, bytes), client);
  P._dep.ahora = () => AHORA + 5 * 60 * 1000;
  // Up to the last moment it's there: read again, it's another file waiting, and only one.
  await correr(conArchivo(DE_ANA, bytes), client);
  assert.equal(enLaCarpeta().length, 1);
  P._dep.ahora = () => AHORA + 10 * 60 * 1000 + 1;
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_ANA), client, "confirmar");
  assert.deepEqual(textos(), [[NUMERO_ANA, NADA]]);
  assert.deepEqual([saldoDe(A, ANA), client.archivos, enLaCarpeta()], [900, [], []]);
  // One that doesn't read forgets the one before all the same: what's confirmed is the last file handed in.
  await correr(conArchivo(DE_ANA, bytes), client);
  assert.equal(enLaCarpeta().length, 1);
  globalThis.enviados.length = 0;
  await correr(conArchivo(DE_ANA, Buffer.from("x".repeat(200))), client);
  await correr(porPrivado(DE_ANA), client, "confirmar");
  assert.deepEqual(textos(), [
    [NUMERO_ANA, "🗄️ No puedo cargar ese archivo: no es un backup de un grupo hecho con .backupgrupo."],
    [NUMERO_ANA, NADA],
  ]);
  assert.deepEqual([saldoDe(A, ANA), client.archivos, enLaCarpeta()], [900, [], []]);
});

test(".restaurargrupo: lo que estaba en juego en el grupo se devuelve antes; si cambian los números de las apuestas, se avisa; y un horario que el archivo no tiene se saca", async (t) => {
  F.db.prepare(`INSERT INTO chats (remoteJid) VALUES (?)`).run(A);
  const mercado = fila("mercados", { chat: A });
  const bytes = grupoConBackup(t);
  // Since the file: that market is gone, the group has hours, and there's a hand of Mines going on, here and elsewhere.
  F.db.prepare(`DELETE FROM mercados WHERE id = ?`).run(mercado.id);
  F.db.prepare(`UPDATE chats SET horarioGrupo = '08:00-22:00' WHERE remoteJid = ?`).run(A);
  partidasMines.set(`${A}|${ANA}`, { chat: A, usuario: ANA, apuesta: 50, timeout: null });
  partidasMines.set(`${B}|${ANA}`, { chat: B, usuario: ANA, apuesta: 30, timeout: null });
  const client = cliente(VENTAS);
  await correr(conArchivo(DE_ANA, bytes), client);
  assert.equal(partidasMines.size, 2);
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_ANA), client, "confirmar");
  // The bet went back before the copy of how the group was: it's in it. Then the balance is the file's.
  assert.deepEqual([...partidasMines.keys()], [`${B}|${ANA}`]);
  assert.deepEqual(client.archivos[0].saldos, [{ chat: A, usuario: ANA, saldo: 950 }]);
  assert.equal(saldoDe(A, ANA), 100);
  assert.equal(F.getChat(A).horarioGrupo, "");
  const notas = ["Cancelé lo que estaba en juego y devolví 1 apuesta (50 UruCoins) antes de cargarlo.", "Cambiaron los números de apuestas: fijate en sus listas antes de usar uno de memoria."];
  assert.deepEqual(textos(), [
    [A, [`♻️ Cargué un backup de este grupo, a pedido de @11111111: todo lo que guardo de acá quedó como estaba ${cuando()}. Lo que pasó desde entonces no está.`, ...notas].join("\n\n")],
    [NUMERO_ANA, [`✅ Listo: *Ventas del barrio* quedó como estaba ${cuando()}. Arriba te dejé el backup de cómo estaba hasta recién.`, ...notas].join("\n\n")],
  ]);
});

test(".restaurargrupo: con el bot apagado en el grupo se carga igual y sigue apagado, y se le dice a quien lo pidió", async (t) => {
  const bytes = grupoConBackup(t);
  F.db.prepare(`UPDATE chats SET apagadoDesde = ? WHERE remoteJid = ?`).run(AHORA - DIA, A);
  const client = cliente(VENTAS);
  await correr(conArchivo(DE_ANA, bytes), client);
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_ANA), client, "confirmar");
  assert.equal(saldoDe(A, ANA), 100);
  assert.equal(F.getChat(A).apagadoDesde, AHORA - DIA);
  assert.deepEqual(textos()[1], [NUMERO_ANA, `✅ Listo: *Ventas del barrio* quedó como estaba ${cuando()}. Arriba te dejé el backup de cómo estaba hasta recién.\n\nSigo apagada en ese grupo: con .claudia on vuelvo, y los plazos siguen desde donde estaban.`]);
});

test(".restaurargrupo: si no puede mandar el backup de cómo está el grupo, o copiar la base, o está a medio hacer algo ahí, no carga nada, y se puede confirmar de nuevo", async (t) => {
  const bytes = grupoConBackup(t);
  const client = cliente(VENTAS);
  const vistos = callarErrores(t);
  await correr(conArchivo(DE_ANA, bytes), client);
  // It can't send the group as it is now. There was a hand of Mines going on: it went back, and the group is told why.
  partidasMines.set(`${A}|${ANA}`, { chat: A, usuario: ANA, apuesta: 50, timeout: null });
  const mandar = client.sendFile;
  client.sendFile = async () => {
    throw new Error("sin conexión");
  };
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_ANA), client, "confirmar");
  assert.deepEqual(textos(), [
    [A, "♻️ Cancelé lo que estaba en juego acá y devolví 1 apuesta (50 UruCoins): iba a cargar un backup de este grupo, y al final no lo cargué."],
    [NUMERO_ANA, "❌ No pude mandarte el backup de cómo está el grupo ahora, así que no cargué nada. Probá de nuevo en un rato.\n\nLo que estaba en juego en el grupo ya lo había cancelado: devolví 1 apuesta (50 UruCoins)."],
  ]);
  assert.deepEqual([saldoDe(A, ANA), partidasMines.size, enLaCarpeta().length], [950, 0, 1]);
  client.sendFile = mandar;

  // Halfway through something of the group's, which it took up and will finish.
  const enCurso = fila("pendientes", { chat: A, estado: "ejecutando" });
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_ANA), client, "confirmar");
  F.db.prepare(`DELETE FROM pendientes WHERE id = ?`).run(enCurso.id);
  assert.deepEqual(textos(), [[NUMERO_ANA, "🗄️ Justo estoy en medio de algo en ese grupo. Probá de nuevo en un minuto."]]);
  assert.deepEqual(client.archivos, []);

  // The database can't be copied: where its copies go there's a file in the way. The group's copy did go out.
  const { BACKUP } = await import("../lib/backup.js");
  const [suCarpeta, deGrupos] = [BACKUP.CARPETA, RESPALDO._dep.carpeta];
  const fija = path.resolve(carpeta());
  const volver = () => {
    BACKUP.CARPETA = suCarpeta;
    RESPALDO._dep.carpeta = deGrupos;
  };
  t.after(() => {
    volver();
    fs.rmSync("un-archivo", { force: true });
  });
  RESPALDO._dep.carpeta = () => fija;
  fs.writeFileSync("un-archivo", "x");
  BACKUP.CARPETA = "./un-archivo/adentro";
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_ANA), client, "confirmar");
  assert.deepEqual(textos(), [[NUMERO_ANA, "❌ No pude hacer la copia de la base de antes, así que no cargué nada. Probá de nuevo en un rato."]]);
  assert.deepEqual([saldoDe(A, ANA), client.archivos.length, copiasDeLaBase(), vistos.length], [950, 1, [], 2]);

  // None of it kept the file from being loaded afterwards.
  volver();
  await correr(porPrivado(DE_ANA), client, "confirmar");
  assert.deepEqual([saldoDe(A, ANA), client.archivos.length, copiasDeLaBase().length, enLaCarpeta()], [100, 2, 1, []]);
});

test(".restaurargrupo: si la carga falla no cambia nada, se dice, y ese archivo no se confirma otra vez", async (t) => {
  const bytes = grupoConBackup(t);
  const client = cliente(VENTAS);
  const vistos = callarErrores(t);
  await correr(conArchivo(DE_ANA, bytes), client);
  F.db.exec(`CREATE TRIGGER falla BEFORE INSERT ON urucoins BEGIN SELECT RAISE(ABORT, 'se rompió'); END`);
  t.after(() => F.db.exec(`DROP TRIGGER IF EXISTS falla`));
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_ANA), client, "confirmar");
  F.db.exec(`DROP TRIGGER falla`);
  await correr(porPrivado(DE_ANA), client, "confirmar");
  assert.deepEqual(textos(), [
    [NUMERO_ANA, "❌ No pude cargar ese backup, así que no cambió nada."],
    [NUMERO_ANA, NADA],
  ]);
  assert.deepEqual([saldoDe(A, ANA), enLaCarpeta(), enganchadas(), vistos.length], [900, [], ["main"], 1]);
  // The copy of how it was did go out: it was made before trying.
  assert.equal(client.archivos.length, 1);
  // And it counted as one of the group's loads of the day: its copies were made all the same.
  const cargas = P.RESTAURAR_GRUPO.CARGAS;
  P.RESTAURAR_GRUPO.CARGAS = 1;
  t.after(() => (P.RESTAURAR_GRUPO.CARGAS = cargas));
  await correr(conArchivo(DE_ANA, bytes), client);
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_ANA), client, "confirmar");
  assert.deepEqual(textos(), [[NUMERO_ANA, "🗄️ Ese grupo ya tuvo 1 backups cargados en las últimas 24 horas. Probá de nuevo más adelante."]]);
});

// A client whose files, once up, are followed by `despues`: what happens in the group while the copy of how it was
// goes out, which takes seconds.
function mientrasSube(client, despues) {
  const mandar = client.sendFile;
  client.sendFile = async (...a) => {
    const enviado = await mandar(...a);
    despues();
    return enviado;
  };
  return () => (client.sendFile = mandar);
}

test(".restaurargrupo: lo que entra en juego mientras sube el backup de cómo estaba el grupo se devuelve también, antes de cargar", async (t) => {
  const bytes = grupoConBackup(t);
  const client = cliente(VENTAS);
  await correr(conArchivo(DE_ANA, bytes), client);
  partidasMines.set(`${A}|${ANA}`, { chat: A, usuario: ANA, apuesta: 50, timeout: null });
  mientrasSube(client, () => partidasMines.set(`${A}|${BETO}`, { chat: A, usuario: BETO, apuesta: 20, timeout: null }));
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_ANA), client, "confirmar");
  // Left going, it would have settled over the file's balances.
  assert.equal(partidasMines.size, 0);
  assert.deepEqual([saldoDe(A, ANA), saldoDe(A, BETO)], [100, undefined]);
  const nota = "Cancelé lo que estaba en juego y devolví 2 apuestas (70 UruCoins) antes de cargarlo.";
  assert.deepEqual(textos()[1], [NUMERO_ANA, [`✅ Listo: *Ventas del barrio* quedó como estaba ${cuando()}. Arriba te dejé el backup de cómo estaba hasta recién.`, nota].join("\n\n")]);
});

test(".restaurargrupo: si mientras sube el backup de cómo estaba el grupo el bot toma algo de ese grupo, no carga nada, y se puede confirmar de nuevo", async (t) => {
  const bytes = grupoConBackup(t);
  const client = cliente(VENTAS);
  await correr(conArchivo(DE_ANA, bytes), client);
  let enCurso = null;
  const volver = mientrasSube(client, () => (enCurso = fila("pendientes", { chat: A, estado: "ejecutando" })));
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_ANA), client, "confirmar");
  assert.deepEqual(textos(), [[NUMERO_ANA, "🗄️ Justo estoy en medio de algo en ese grupo, así que no cargué nada. Probá de nuevo en un minuto."]]);
  assert.deepEqual([saldoDe(A, ANA), enLaCarpeta().length], [900, 1]);
  // Once that's done, the same file loads.
  volver();
  F.db.prepare(`DELETE FROM pendientes WHERE id = ?`).run(enCurso.id);
  await correr(porPrivado(DE_ANA), client, "confirmar");
  assert.deepEqual([saldoDe(A, ANA), enLaCarpeta()], [100, []]);
});

test(".restaurargrupo: una carga a la vez en todo el bot: la otra espera su turno, y su archivo sigue ahí", async (t) => {
  const bytes = grupoConBackup(t);
  // With whoever created it gone, Beto and the bot's owner are both admins who may.
  const client = cliente({ [A]: { subject: "Ventas del barrio", participants: SUYOS.filter((p) => p.id !== ANA) } });
  await correr(conArchivo(DE_BETO, bytes), client);
  await correr(conArchivo(OWNER, bytes), client);
  // Beto's is held while the copy of how the group was goes up.
  let soltar;
  const compuerta = new Promise((r) => (soltar = r));
  const mandar = client.sendFile;
  client.sendFile = async (...a) => {
    await compuerta;
    return mandar(...a);
  };
  globalThis.enviados.length = 0;
  const primera = correr(porPrivado(DE_BETO), client, "confirmar");
  try {
    assert.notEqual(await pronto(correr(porPrivado(OWNER), client, "confirmar")), SIGUE);
    assert.deepEqual(textos(), [[OWNER.senderJid, "🗄️ Estoy cargando otro backup. Probá de nuevo en un momento."]]);
  } finally {
    soltar();
  }
  await primera;
  assert.equal(saldoDe(A, ANA), 100);
  // The other one's file is still waiting, and loads when its turn comes.
  saldo(A, ANA, 900);
  await correr(porPrivado(OWNER), client, "confirmar");
  assert.deepEqual([saldoDe(A, ANA), enLaCarpeta()], [100, []]);
});

test(".restaurargrupo: si no llega a decir qué trae el archivo, no queda esperando: nada se confirma sin haberlo visto", async (t) => {
  const bytes = grupoConBackup(t);
  const client = cliente(VENTAS);
  const decir = client.sendText;
  client.sendText = async (chat, texto, ...resto) => {
    if (texto.startsWith("🗄️ *Backup de ")) throw new Error("sin conexión");
    return decir(chat, texto, ...resto);
  };
  await assert.rejects(correr(conArchivo(DE_ANA, bytes), client), /sin conexión/);
  assert.deepEqual(enLaCarpeta(), []);
  client.sendText = decir;
  await correr(porPrivado(DE_ANA), client, "confirmar");
  assert.deepEqual(textos(), [[NUMERO_ANA, NADA]]);
  assert.deepEqual([saldoDe(A, ANA), client.archivos], [900, []]);
});

test(".restaurargrupo: un archivo a la vez en todo el bot, unos pocos por hora cada uno, y un grupo no se carga más que unas veces por día", async (t) => {
  const bytes = grupoConBackup(t);
  const client = cliente(CON_OTRO);
  // While one is coming down, another one waits its turn.
  let soltar;
  const compuerta = new Promise((r) => (soltar = r));
  P._dep.bajar = async (documento) => {
    await compuerta;
    return enPiezas(documento.bytes);
  };
  const primera = correr(conArchivo(DE_ANA, bytes), client);
  try {
    assert.notEqual(await pronto(correr(conArchivo(DE_BETO, bytes), client)), SIGUE);
    assert.deepEqual(textos(), [[NUMERO_BETO, "🗄️ Estoy leyendo otro backup. Probá de nuevo en un momento."]]);
  } finally {
    soltar();
  }
  await primera;
  assert.match(textos()[1][1], /^🗄️ \*Backup de Ventas del barrio\*\n/);

  // Six an hour each, whatever came of them; then, past the hour, again.
  P._dep.bajar = async (documento) => enPiezas(documento.bytes);
  const basura = Buffer.from("x".repeat(200));
  for (let i = 0; i < 5; i++) await correr(conArchivo(DE_ANA, basura), client);
  globalThis.enviados.length = 0;
  await correr(conArchivo(DE_ANA, bytes), client);
  await correr(conArchivo(DE_BETO, basura), client);
  assert.deepEqual(textos(), [
    [NUMERO_ANA, "🗄️ Ya leí varios archivos tuyos en la última hora. Probá de nuevo más tarde."],
    [NUMERO_BETO, "🗄️ No puedo cargar ese archivo: no es un backup de un grupo hecho con .backupgrupo."],
  ]);
  P._dep.ahora = () => AHORA + HORA;
  globalThis.enviados.length = 0;
  await correr(conArchivo(DE_ANA, bytes), client);
  assert.match(textos()[0][1], /^🗄️ \*Backup de Ventas del barrio\*\n/);

  // One load a day in this test: the second one waits, and nothing of it is done.
  const cargas = P.RESTAURAR_GRUPO.CARGAS;
  P.RESTAURAR_GRUPO.CARGAS = 1;
  t.after(() => (P.RESTAURAR_GRUPO.CARGAS = cargas));
  await correr(porPrivado(DE_ANA), client, "confirmar");
  assert.equal(saldoDe(A, ANA), 100);
  saldo(A, ANA, 900);
  P._dep.ahora = () => AHORA + 3 * HORA;
  await correr(conArchivo(DE_ANA, bytes), client);
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_ANA), client, "confirmar");
  assert.deepEqual(textos(), [[NUMERO_ANA, "🗄️ Ese grupo ya tuvo 1 backups cargados en las últimas 24 horas. Probá de nuevo más adelante."]]);
  assert.deepEqual([saldoDe(A, ANA), client.archivos.length], [900, 1]);
  // It's still there to confirm, and a day after the first one it loads.
  P._dep.ahora = () => AHORA + 3 * HORA + 60 * 1000;
  P.RESTAURAR_GRUPO.CARGAS = 2;
  await correr(porPrivado(DE_ANA), client, "confirmar");
  assert.equal(saldoDe(A, ANA), 100);
});

test(".restaurargrupo: no más de unos pocos archivos esperando en todo el bot: pasado eso, el que más esperó se va", async (t) => {
  const bytes = grupoConBackup(t);
  const tope = P.RESTAURAR_GRUPO.ESPERANDO;
  P.RESTAURAR_GRUPO.ESPERANDO = 1;
  t.after(() => (P.RESTAURAR_GRUPO.ESPERANDO = tope));
  // With whoever created it gone, Beto and the bot's owner are both admins who may.
  const client = cliente({ [A]: { subject: "Ventas del barrio", participants: SUYOS.filter((p) => p.id !== ANA) } });
  await correr(conArchivo(DE_BETO, bytes), client);
  await correr(conArchivo(OWNER, bytes), client);
  assert.equal(enLaCarpeta().length, 1);
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_BETO), client, "confirmar");
  assert.deepEqual(textos(), [[NUMERO_BETO, NADA]]);
  await correr(porPrivado(OWNER), client, "confirmar");
  assert.equal(saldoDe(A, ANA), 100);
});

test("deDonde: un documento se baja solo de un servidor de WhatsApp, diga lo que diga el mensaje", () => {
  const mediaKey = Buffer.from("una clave");
  const de = (documento) => P.deDonde({ mediaKey, fileLength: 10, ...documento });
  assert.deepEqual(de({ directPath: "/v/t62.7119-24/abc", url: "https://mmg.whatsapp.net/v/t62.7119-24/abc" }), { mediaKey, directPath: "/v/t62.7119-24/abc", host: "mmg.whatsapp.net" });
  // Another of WhatsApp's hosts is kept. Any other isn't: with none, Baileys goes to its own.
  assert.equal(de({ directPath: "/x", url: "https://media-gru1-1.cdn.whatsapp.net/x" }).host, "media-gru1-1.cdn.whatsapp.net");
  const ajenas = [
    undefined,
    "",
    "no es una dirección",
    "https://a.whatsapp.net/x",
    "http://mmg.whatsapp.net/x",
    "https://mmg.whatsapp.net:8443/x",
    "https://alguien@mmg.whatsapp.net/x",
    "https://alguien:clave@mmg.whatsapp.net/x",
    "https://mmg.whatsapp.net.otro.example/x",
    "https://otrowhatsapp.net/x",
    "https://whatsapp.net/x",
    "https://192.168.1.1/x",
    "https://localhost/x",
    "https://[::1]/x",
    "file:///etc/passwd",
  ];
  for (const url of ajenas) assert.deepEqual(de({ directPath: "/x", url }), { mediaKey, directPath: "/x", host: undefined }, String(url));
  // The address alone isn't taken: without a path there's nowhere to bring it down from.
  for (const directPath of [undefined, null, "", 7, "v/t62", "@otro.example/x", "otro.example/x", ".otro.example/x", ":8080/x"]) assert.throws(() => de({ directPath, url: "https://otro.example/x" }), /de dónde bajarlo/, String(directPath));
  assert.throws(() => P.deDonde(null), /de dónde bajarlo/);
  // And no path that is taken leads anywhere else, put after the host as Baileys puts it.
  for (const directPath of ["/x", "//otro.example/x", "/\\otro.example/x", "/@otro.example/x", "/../../x", "/?@otro.example", "/#@otro.example", "/:8080@otro.example/"]) {
    const { host } = de({ directPath, url: "https://otro.example/x" });
    assert.equal(new URL(`https://${host ?? "mmg.whatsapp.net"}${directPath}`).hostname, "mmg.whatsapp.net", directPath);
  }
});
