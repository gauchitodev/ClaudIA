import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import Database from "better-sqlite3";
import { A, B, C, ANA, BETO, CARO, DANI, NUMERO_ANA, NUMERO_BETO, AHORA, DIA, F, CACHE, RESPALDO, preparar, limpiar, persona, archivoDe, cargar, clienteDeGrupos, textos, DE_ANA, DE_BETO, DE_CARO, OWNER, SUYOS, VENTAS, CON_OTRO, porPrivado, callarErrores } from "./helpers-backup-grupo.mjs";
import { elDia } from "../lib/tiempo.js";

// The copies of a group's backup that nobody asks for right then (lib/copias-grupo.js): the weekly one, asked for once
// with .backupgrupo semanal, and the one whoever runs a group is left with when the bot goes from it, on its owner's
// word (.leave) or taken out.

let CO, P, plugin, PARTICIPANTES, LEAVE;
before(async () => {
  await preparar("copias-grupo");
  CO = await import("../lib/copias-grupo.js");
  P = await import("../plugins/grupo-backup.js");
  plugin = P.default;
  PARTICIPANTES = await import("../lib/participantes.js");
  LEAVE = (await import("../plugins/owner-leave-group.js")).default;
});
beforeEach(() => {
  limpiar();
  CO.olvidarDespedidas();
  RESPALDO.olvidarSinGrupo();
  P._olvidar();
  P._dep.ahora = () => AHORA;
});

const SEMANA = 7 * DIA;
const NUMERO_NUEVO = "59899000099@s.whatsapp.net";
const BOT = "bot@lid";
const ana = { lid: ANA, jid: NUMERO_ANA };
const beto = { lid: BETO, jid: NUMERO_BETO };
const semanales = () => F.db.prepare(`SELECT chat, usuario, jid, desde, proximo, fallos FROM backups_semanales ORDER BY chat, usuario`).all();
const enElGrupo = (quien, chat = A) => ({ chat, isGroup: true, sender: quien.sender, senderJid: quien.senderJid || "" });
// Someone wrote in the group: the bot keeps something of it.
const conAlgo = (chat = A, quien = CARO) => persona(quien, "", "Alguien", { [chat]: { messageCount: 4 } });
// What went out as a file: [chat, how its text starts].
const archivos = (client) => client.archivos.map((a) => [a.chat, a.caption.split(" (")[0]]);
// What the bot wrote to its log from this module, of what a test caught (callarErrores).
const delRegistro = (vistos) => vistos.map((v) => String(v[0])).filter((linea) => linea.startsWith("[backup"));
// Who each file that goes out says asked for it, noted as it goes: the file is gone right after.
function conQuienPidio(client) {
  const mandar = client.sendFile;
  client.pidieron = [];
  client.sendFile = async (chat, archivo, ...resto) => {
    const base = new Database(fs.readFileSync(archivo));
    client.pidieron.push(base.prepare(`SELECT valor FROM backup_info WHERE clave = 'pidio'`).get().valor);
    base.close();
    return mandar(chat, archivo, ...resto);
  };
  return client;
}
// A group as WhatsApp gives it, with each one's number apart.
const conNumeros = (participants) => participants.map((p) => (p.id === ANA ? { ...p, phoneNumber: NUMERO_ANA } : p.id === BETO ? { ...p, phoneNumber: NUMERO_BETO } : p));

// ---------- the weekly one: who gets it ----------

test("pedirSemanal: la primera llega a la semana; pedida de nuevo no la corre ni la repite, y cada uno tiene las suyas por la id con la que escribe", () => {
  assert.equal(CO.proximoSemanal(A, ana), null);
  assert.deepEqual(CO.semanalesDe(ana), []);
  assert.equal(CO.pedirSemanal(A, ana, AHORA), AHORA + SEMANA);
  assert.deepEqual(semanales(), [{ chat: A, usuario: ANA, jid: NUMERO_ANA, desde: AHORA, proximo: AHORA + SEMANA, fallos: 0 }]);
  // Asked again three days later: the next one is due when it was.
  assert.equal(CO.pedirSemanal(A, ana, AHORA + 3 * DIA), AHORA + SEMANA);
  assert.deepEqual(semanales(), [{ chat: A, usuario: ANA, jid: NUMERO_ANA, desde: AHORA, proximo: AHORA + SEMANA, fallos: 0 }]);
  assert.equal(CO.proximoSemanal(A, ana), AHORA + SEMANA);
  // With her LID alone, or with her number alone, it's still hers; nobody else's.
  assert.equal(CO.proximoSemanal(A, { lid: ANA, jid: null }), AHORA + SEMANA);
  assert.equal(CO.proximoSemanal(A, { lid: NUMERO_ANA, jid: NUMERO_ANA }), AHORA + SEMANA);
  assert.equal(CO.proximoSemanal(A, { lid: null, jid: NUMERO_ANA }), AHORA + SEMANA);
  assert.equal(CO.proximoSemanal(A, beto), null);
  assert.equal(CO.proximoSemanal(A, { lid: BETO, jid: null }), null);
  assert.equal(CO.proximoSemanal(B, ana), null);
  // Whoever has her number now, with another LID, isn't her.
  assert.equal(CO.proximoSemanal(A, { lid: DANI, jid: NUMERO_ANA }), null);
  // Asked with the number alone, and then again with the LID it came with later: one row, under what she is now.
  CO.pedirSemanal(B, { lid: NUMERO_BETO, jid: NUMERO_BETO }, AHORA + DIA);
  assert.equal(CO.proximoSemanal(B, beto), AHORA + DIA + SEMANA);
  assert.equal(CO.pedirSemanal(B, beto, AHORA + 2 * DIA), AHORA + DIA + SEMANA);
  assert.deepEqual(semanales().filter((f) => f.chat === B), [{ chat: B, usuario: BETO, jid: NUMERO_BETO, desde: AHORA + DIA, proximo: AHORA + DIA + SEMANA, fallos: 0 }]);
  // Another one's, of the same group, is apart.
  CO.pedirSemanal(A, beto, AHORA + DIA);
  assert.deepEqual(CO.semanalesDe(ana), [{ chat: A, proximo: AHORA + SEMANA }]);
  assert.deepEqual(CO.semanalesDe(beto), [
    { chat: A, proximo: AHORA + DIA + SEMANA },
    { chat: B, proximo: AHORA + DIA + SEMANA },
  ]);
  assert.throws(() => CO.pedirSemanal(A, {}, AHORA), /no sé quién/);
  assert.equal(semanales().length, 3);
});

test("dejarSemanal: la de un grupo o las de todos, solo las de quien lo pide; olvidarSemanales: las de un grupo, de quien sean", () => {
  CO.pedirSemanal(A, ana, AHORA);
  CO.pedirSemanal(B, ana, AHORA + DIA);
  CO.pedirSemanal(A, beto, AHORA);
  CO.pedirSemanal(C, beto, AHORA);
  assert.equal(CO.dejarSemanal(ana, C), 0, "la de un grupo del que no la recibía");
  assert.equal(CO.dejarSemanal({ lid: DANI, jid: null }), 0, "ni las de quien no recibe ninguna");
  assert.equal(semanales().length, 4);
  assert.equal(CO.dejarSemanal({ lid: ANA, jid: null }, A), 1);
  assert.deepEqual(semanales().map((f) => [f.chat, f.usuario]), [[A, BETO], [B, ANA], [C, BETO]]);
  CO.pedirSemanal(A, ana, AHORA);
  assert.equal(CO.dejarSemanal(ana), 2, "las de todos sus grupos");
  assert.deepEqual(semanales().map((f) => [f.chat, f.usuario]), [[A, BETO], [C, BETO]]);
  CO.pedirSemanal(A, ana, AHORA);
  assert.equal(CO.olvidarSemanales(A), 2);
  assert.deepEqual(semanales().map((f) => [f.chat, f.usuario]), [[C, BETO]]);
  assert.equal(CO.olvidarSemanales(A), 0);
});

// ---------- the weekly one: the pass ----------

test("la copia semanal: cuando toca le llega por privado a quien la pidió, al chat que el grupo le da hoy, y la siguiente queda para la otra semana", async () => {
  conAlgo();
  F.db.prepare(`INSERT INTO urucoins (chat, usuario, saldo) VALUES (?, ?, 100), (?, ?, 7)`).run(A, ANA, B, ANA);
  const client = conQuienPidio(clienteDeGrupos({ [A]: { subject: "Ventas @59899000002 del barrio", participants: conNumeros(SUYOS) } }));
  CO.pedirSemanal(A, ana, AHORA);
  assert.equal(await CO.chequearCopiasSemanales(client, AHORA + SEMANA - 1), 0);
  assert.deepEqual([client.archivos.length, client.pedidas.length, textos().length], [0, 0, 0], "antes de que toque, nada: ni le pregunta a WhatsApp");
  const toca = AHORA + SEMANA;
  assert.equal(await CO.chequearCopiasSemanales(client, toca), 1);
  assert.deepEqual(client.pedidas, [A], "quién es quién se le pregunta a WhatsApp ese día");
  assert.equal(client.archivos.length, 1);
  const [mandado] = client.archivos;
  assert.equal(mandado.chat, NUMERO_ANA);
  assert.match(mandado.nombre, /^backup-Ventas-59899000002-del-barrio-\d{4}-\d{2}-\d{2}\.db$/);
  assert.deepEqual(mandado.opciones, { asDocument: true });
  assert.deepEqual(mandado.saldos, [{ chat: A, usuario: ANA, saldo: 100 }], "lo de ese grupo y de ningún otro");
  assert.deepEqual(client.pidieron, [ANA], "y dice quién lo pidió");
  assert.match(mandado.caption, /^🗄️ Backup de \*Ventas 59899000002 del barrio\* \([\d.,]+ [KM]?B\), el de esta semana\.\n\n/);
  assert.match(mandado.caption, /respondé a este archivo con \*\.restaurargrupo\*/);
  assert.match(mandado.caption, /con \*\.backupgrupo semanal off\* dejo de hacerlo\.$/);
  assert.doesNotMatch(mandado.caption, /@\d/, "sin arrobar a nadie");
  assert.deepEqual(textos(), [], "y nada más, ni en el grupo");
  assert.deepEqual(semanales(), [{ chat: A, usuario: ANA, jid: NUMERO_ANA, desde: AHORA, proximo: toca + SEMANA, fallos: 0 }]);
  // The same pass again, or one the day after: not until its week is through.
  assert.equal(await CO.chequearCopiasSemanales(client, toca + DIA), 0);
  assert.equal(client.archivos.length, 1);
  assert.equal(await CO.chequearCopiasSemanales(client, toca + SEMANA), 1);
  assert.equal(client.archivos.length, 2);
  // One that goes out late (the bot was off for days) is a week from when it went, not from when it was due.
  const tarde = toca + 2 * SEMANA + 3 * DIA;
  assert.equal(await CO.chequearCopiasSemanales(client, tarde), 1);
  assert.deepEqual(semanales().map((f) => f.proximo), [tarde + SEMANA]);
});

test("la copia semanal: va al número que WhatsApp le da hoy a esa persona, o al chat de su LID; nunca a un número que quedó anotado", async () => {
  conAlgo();
  // Asked with a number that since then is someone else's: the group lists her with the one she has now.
  CO.pedirSemanal(A, ana, AHORA);
  let client = clienteDeGrupos({ [A]: { subject: "Ventas del barrio", participants: [{ id: ANA, phoneNumber: NUMERO_NUEVO, admin: "superadmin" }, { id: DANI, phoneNumber: NUMERO_ANA, admin: null }] } });
  await CO.chequearCopiasSemanales(client, AHORA + SEMANA);
  assert.deepEqual(archivos(client), [[NUMERO_NUEVO, "🗄️ Backup de *Ventas del barrio*"]]);
  // A group that doesn't say her number: to the chat of her LID.
  CACHE.vaciar();
  client = clienteDeGrupos(VENTAS);
  await CO.chequearCopiasSemanales(client, AHORA + 2 * SEMANA);
  assert.deepEqual(archivos(client), [[ANA, "🗄️ Backup de *Ventas del barrio*"]]);
  // A group that lists its people by number: to the number it lists her with.
  CACHE.vaciar();
  client = clienteDeGrupos({ [A]: { subject: "Ventas del barrio", participants: [{ id: NUMERO_ANA, lid: ANA, admin: "superadmin" }] } });
  await CO.chequearCopiasSemanales(client, AHORA + 3 * SEMANA);
  assert.deepEqual(archivos(client), [[NUMERO_ANA, "🗄️ Backup de *Ventas del barrio*"]]);
  // Asked with the number alone, which is someone else's by now, who isn't who created the group: no file for them.
  CACHE.vaciar();
  F.db.exec(`DELETE FROM backups_semanales`);
  CO.pedirSemanal(A, { lid: NUMERO_ANA, jid: NUMERO_ANA }, AHORA);
  client = clienteDeGrupos({ [A]: { subject: "Ventas del barrio", participants: [{ id: ANA, phoneNumber: NUMERO_NUEVO, admin: "superadmin" }, { id: DANI, phoneNumber: NUMERO_ANA, admin: null }] } });
  await CO.chequearCopiasSemanales(client, AHORA + SEMANA);
  assert.deepEqual(client.archivos, []);
  assert.deepEqual(semanales(), []);
});

test("la copia semanal: quien ya no puede pedir el backup deja de recibirla, y se entera; a quien ya no está no se le escribe a un número", async () => {
  conAlgo();
  CO.pedirSemanal(A, beto, AHORA);
  CO.pedirSemanal(B, beto, AHORA);
  CO.pedirSemanal(C, { lid: NUMERO_BETO, jid: NUMERO_BETO }, AHORA);
  // In A he was an admin with the creator gone, and the creator is back; in B he's no longer an admin; C he left.
  const client = clienteDeGrupos({
    [A]: { subject: "Ventas @59899000002 del barrio", participants: conNumeros(SUYOS) },
    [B]: { subject: "Otro", participants: [{ id: BETO, admin: null }, { id: CARO, admin: "admin" }] },
    [C]: { subject: "El tercero", participants: [{ id: CARO, admin: "admin" }] },
  });
  // As the bot had each group a moment ago, he still could: it's asked of WhatsApp each time.
  for (const chat of [A, B, C]) CACHE.guardar(client, chat, { id: chat, subject: "De hace un rato", participants: [{ id: BETO, phoneNumber: NUMERO_BETO, admin: "admin" }] });
  assert.equal(await CO.chequearCopiasSemanales(client, AHORA + SEMANA), 3);
  assert.deepEqual(client.pedidas, [A, B, C]);
  assert.deepEqual(client.archivos, []);
  assert.deepEqual(semanales(), []);
  assert.deepEqual(textos(), [
    [NUMERO_BETO, "🗄️ Dejé de mandarte el backup semanal de *Ventas 59899000002 del barrio*: el backup de ese grupo lo pide quien lo creó."],
    [BETO, "🗄️ Dejé de mandarte el backup semanal de *Otro*: el backup de ese grupo lo pide cualquiera de sus admins de WhatsApp."],
  ]);
  // Gone from the group, by their LID: told there.
  globalThis.enviados = [];
  CACHE.vaciar();
  CO.pedirSemanal(C, beto, AHORA);
  await CO.chequearCopiasSemanales(client, AHORA + SEMANA);
  assert.deepEqual(textos(), [[BETO, "🗄️ Dejé de mandarte el backup semanal de *El tercero*: el backup de ese grupo lo pide cualquiera de sus admins de WhatsApp."]]);
  // A notice that doesn't go out changes nothing.
  CACHE.vaciar();
  CO.pedirSemanal(C, beto, AHORA);
  client.sendText = async () => {
    throw new Error("sin conexión");
  };
  const errorReal = console.error;
  const vistos = [];
  console.error = (...a) => vistos.push(a);
  try {
    assert.equal(await CO.chequearCopiasSemanales(client, AHORA + SEMANA), 1);
  } finally {
    console.error = errorReal;
  }
  assert.deepEqual(semanales(), []);
  assert.deepEqual(delRegistro(vistos), ["[backup semanal] no pude avisarle a"]);
});

test("la copia semanal: si WhatsApp no dice quién es quién, o el archivo no sale, se prueba al otro día; a la semana de no poder se deja, y se avisa", async (t) => {
  const vistos = callarErrores(t);
  conAlgo();
  CO.pedirSemanal(A, ana, AHORA);
  const grupos = {};
  const client = clienteDeGrupos(grupos);
  let dia = AHORA + SEMANA;
  // WhatsApp doesn't answer for the group: nobody gets it on what was true a week ago, and nobody loses it.
  await CO.chequearCopiasSemanales(client, dia);
  assert.deepEqual([client.archivos.length, textos().length], [0, 0]);
  assert.deepEqual(semanales(), [{ chat: A, usuario: ANA, jid: NUMERO_ANA, desde: AHORA, proximo: dia + DIA, fallos: 1 }]);
  assert.deepEqual(delRegistro(vistos), [], "no es un error del bot");
  // It answers, and the file doesn't go out: the same.
  CACHE.vaciar();
  grupos[A] = VENTAS[A];
  const mandar = client.sendFile;
  client.sendFile = async () => {
    throw new Error("sin conexión");
  };
  dia += DIA;
  await CO.chequearCopiasSemanales(client, dia);
  assert.deepEqual(semanales(), [{ chat: A, usuario: ANA, jid: NUMERO_ANA, desde: AHORA, proximo: dia + DIA, fallos: 2 }]);
  assert.deepEqual(delRegistro(vistos), ["[backup semanal] no pude mandar el de"]);
  // It goes out: a week from then, and the count starts over.
  client.sendFile = mandar;
  dia += DIA;
  await CO.chequearCopiasSemanales(client, dia);
  assert.deepEqual(archivos(client), [[ANA, "🗄️ Backup de *Ventas del barrio*"]]);
  assert.deepEqual(semanales(), [{ chat: A, usuario: ANA, jid: NUMERO_ANA, desde: AHORA, proximo: dia + SEMANA, fallos: 0 }]);

  // A week of days without an answer: on the last one it's given up, and she's told, by her LID, with the name the bot
  // had for the group.
  delete grupos[A];
  dia += SEMANA;
  for (let intento = 1; intento < CO.COPIAS_GRUPO.FALLOS; intento++) {
    CACHE.vaciar();
    await CO.chequearCopiasSemanales(client, dia);
    assert.deepEqual(semanales().map((f) => [f.fallos, f.proximo]), [[intento, dia + DIA]], `el intento ${intento}`);
    dia += DIA;
  }
  assert.deepEqual(textos(), []);
  CACHE.vaciar();
  await CO.chequearCopiasSemanales(client, dia);
  assert.deepEqual(semanales(), []);
  assert.deepEqual(textos(), [[ANA, "🗄️ Dejé de mandarte el backup semanal de *Ventas del barrio*: hace una semana que no puedo. Puede que ya no esté en ese grupo."]]);
  assert.equal(client.archivos.length, 1);
});

test("la copia semanal: sin el nombre del grupo a mano lo dice sin nombrarlo, y a quien la pidió con su número solo no se le escribe", async (t) => {
  callarErrores(t);
  // Two groups the bot never had a copy of: the last one it had of a group stays for good (ultimaCopia).
  CO.pedirSemanal("120363000000000201@g.us", ana, AHORA);
  CO.pedirSemanal("120363000000000202@g.us", { lid: NUMERO_BETO, jid: NUMERO_BETO }, AHORA);
  F.db.prepare(`UPDATE backups_semanales SET fallos = ?`).run(CO.COPIAS_GRUPO.FALLOS - 1);
  const client = clienteDeGrupos({});
  await CO.chequearCopiasSemanales(client, AHORA + SEMANA);
  assert.deepEqual(semanales(), []);
  assert.deepEqual(textos(), [[ANA, "🗄️ Dejé de mandarte el backup semanal de un grupo: hace una semana que no puedo. Puede que ya no esté en ese grupo."]]);
});

test("la copia semanal: de a pocas por pasada, primero la que más esperó; una que revienta no frena a las demás", async (t) => {
  const vistos = callarErrores(t);
  const grupos = {};
  const chats = [1, 2, 3, 4, 5].map((n) => `12036300000000010${n}@g.us`);
  chats.forEach((chat, i) => {
    grupos[chat] = { subject: `Grupo ${i + 1}`, participants: [{ id: ANA, admin: "superadmin" }] };
    conAlgo(chat, `alguien${i}@lid`);
    // The later the group, the longer its copy has waited.
    if (i < 4) CO.pedirSemanal(chat, ana, AHORA - i * DIA);
  });
  // The one that waited longest is a row the bot never wrote, which blows up on the way: the next ones go all the
  // same, and it waits as one that failed.
  F.db.prepare(`INSERT INTO backups_semanales (chat, usuario, jid, desde, proximo) VALUES (?, x'00ff', '', ?, ?)`).run(chats[4], AHORA - 4 * DIA, AHORA - 4 * DIA + SEMANA);
  const client = clienteDeGrupos(grupos);
  const toca = AHORA + SEMANA;
  assert.equal(CO.COPIAS_GRUPO.POR_PASADA, 3);
  assert.equal(await CO.chequearCopiasSemanales(client, toca), 3);
  assert.deepEqual(archivos(client), [
    [ANA, "🗄️ Backup de *Grupo 4*"],
    [ANA, "🗄️ Backup de *Grupo 3*"],
  ]);
  assert.ok(vistos.some((v) => String(v[0]).startsWith("[backup semanal] ERROR")), "y queda en el registro");
  assert.deepEqual(semanales().map((f) => [f.chat, f.proximo, f.fallos]), [
    [chats[0], toca, 0],
    [chats[1], toca - DIA, 0],
    [chats[2], toca + SEMANA, 0],
    [chats[3], toca + SEMANA, 0],
    [chats[4], toca + DIA, 1],
  ]);
  // The rest, with the next pass.
  assert.equal(await CO.chequearCopiasSemanales(client, toca), 2);
  assert.deepEqual(archivos(client).slice(2), [
    [ANA, "🗄️ Backup de *Grupo 2*"],
    [ANA, "🗄️ Backup de *Grupo 1*"],
  ]);
  assert.equal(await CO.chequearCopiasSemanales(client, toca), 0);
});

test("la copia semanal: sale aunque el bot esté apagado, en silencio o baneado en el grupo, y al grupo no va nada", async () => {
  for (const [chat, cambio] of [[A, { apagadoDesde: AHORA }], [B, { mensajesDesde: AHORA }], [C, { isBanned: 1 }]]) {
    F.db.prepare(`INSERT INTO chats (remoteJid) VALUES (?)`).run(chat);
    F.updateChat(chat, cambio);
    conAlgo(chat, `alguien-${chat}`);
    CO.pedirSemanal(chat, ana, AHORA);
  }
  const de = (nombre) => ({ subject: nombre, participants: [{ id: ANA, admin: "superadmin" }, { id: BOT, admin: "admin" }] });
  const client = clienteDeGrupos({ [A]: de("Apagado"), [B]: de("Callado"), [C]: de("Baneado") });
  assert.equal(await CO.chequearCopiasSemanales(client, AHORA + SEMANA), 3);
  assert.deepEqual(archivos(client), [
    [ANA, "🗄️ Backup de *Apagado*"],
    [ANA, "🗄️ Backup de *Callado*"],
    [ANA, "🗄️ Backup de *Baneado*"],
  ]);
  assert.deepEqual(globalThis.enviados, [], "ni un texto, ni nada al grupo");
});

test("la copia semanal: la lista de quién la recibe es del bot: no va en el backup del grupo, y cargar uno no la toca ni le suma a nadie", (t) => {
  conAlgo();
  CO.pedirSemanal(A, ana, AHORA);
  CO.pedirSemanal(B, beto, AHORA);
  const antes = semanales();
  // A file made by hand that says Dani gets the group's copy every week.
  const recibido = archivoDe(t, (base) => {
    assert.equal(base.prepare(`SELECT COUNT(*) AS n FROM backups_semanales`).get().n, 0, "el archivo no trae la lista");
    base.prepare(`INSERT INTO backups_semanales (chat, usuario, jid, desde, proximo) VALUES (?, ?, '', 1, 1)`).run(A, DANI);
  });
  cargar(t, recibido);
  assert.deepEqual(semanales(), antes);
});

// ---------- the weekly one: the command ----------

const pedir = (m, client, ...args) => plugin.run(m, { client, args });

test(".backupgrupo semanal on, en un grupo: lo pide quien puede pedir el backup, preguntándole a WhatsApp, y queda para dentro de una semana", async () => {
  const client = clienteDeGrupos(VENTAS);
  await pedir(enElGrupo(DE_ANA), client, "semanal", "on");
  assert.deepEqual(client.pedidas, [A]);
  const cuando = elDia(AHORA + SEMANA, AHORA);
  assert.match(cuando, /^el \S+ \d+ de \S+$/);
  assert.deepEqual(textos(), [[A, `🗄️ Listo: una vez por semana te mando por privado el backup de este grupo, mientras lo puedas pedir: el próximo, ${cuando}. Con *.backupgrupo semanal off* dejo de hacerlo.`]]);
  assert.deepEqual(semanales(), [{ chat: A, usuario: ANA, jid: NUMERO_ANA, desde: AHORA, proximo: AHORA + SEMANA, fallos: 0 }]);
  assert.deepEqual(client.archivos, [], "y no manda ninguno ahora");
  // An admin of a group that has its creator, the bot's owner and anyone else: no. Not on the list the bot has at
  // hand either, where Beto created the group: it's WhatsApp's, asked right then.
  CACHE.guardar(client, A, { id: A, subject: "Ventas del barrio", participants: [{ id: BETO, admin: "superadmin" }] });
  for (const quien of [DE_BETO, OWNER, DE_CARO]) {
    globalThis.enviados = [];
    await pedir(enElGrupo(quien), client, "semanal", "on");
    assert.deepEqual(textos(), [[A, "🗄️ El backup de este grupo lo pide quien lo creó."]]);
  }
  assert.equal(semanales().length, 1);
  assert.deepEqual(client.pedidas, [A, A]);
  // With the creator gone, any of its admins; and without the number in the message, by the LID.
  CACHE.vaciar();
  const sinCreador = clienteDeGrupos({ [B]: { subject: "Otro", participants: [{ id: CARO, admin: "admin" }, { id: BETO, admin: null }] } });
  globalThis.enviados = [];
  await pedir(enElGrupo(DE_BETO, B), sinCreador, "semanal", "on");
  assert.deepEqual(textos(), [[B, "🗄️ El backup de este grupo lo pide cualquiera de sus admins de WhatsApp."]]);
  await pedir(enElGrupo(DE_CARO, B), sinCreador, "semanal", "on");
  assert.deepEqual(semanales().map((f) => [f.chat, f.usuario, f.jid]), [[A, ANA, NUMERO_ANA], [B, CARO, ""]]);
  // WhatsApp doesn't say who's who: nobody is taken on the list the bot had.
  CACHE.vaciar();
  const sinRespuesta = clienteDeGrupos({});
  const errorReal = console.error;
  console.error = () => {};
  try {
    globalThis.enviados = [];
    await pedir(enElGrupo(DE_ANA, C), sinRespuesta, "semanal", "on");
  } finally {
    console.error = errorReal;
  }
  assert.deepEqual(textos(), [[C, "❌ No pude preguntarle a WhatsApp quién creó este grupo. Probá de nuevo en un rato."]]);
  assert.equal(semanales().length, 2);
});

test(".backupgrupo semanal, en un grupo: sola dice cómo está, off la saca, y con otra palabra dice cómo va; nada de eso le pregunta a WhatsApp", async () => {
  const client = clienteDeGrupos(VENTAS);
  const COMO = "🗄️ Va así: *.backupgrupo semanal on* para que te lo mande por privado una vez por semana, y *.backupgrupo semanal off* para que deje de hacerlo.";
  const dice = async (m, ...args) => {
    globalThis.enviados = [];
    await pedir(m, client, ...args);
    return textos();
  };
  assert.deepEqual(await dice(enElGrupo(DE_ANA), "semanal"), [[A, `🗄️ No te estoy mandando el backup semanal de este grupo. ${COMO}`]]);
  assert.deepEqual(await dice(enElGrupo(DE_ANA), "semanal", "off"), [[A, "🗄️ No te estaba mandando el backup semanal de este grupo."]]);
  assert.deepEqual(await dice(enElGrupo(DE_ANA), "semanal", "quizás"), [[A, COMO]]);
  assert.deepEqual(client.pedidas, []);
  CO.pedirSemanal(A, ana, AHORA - 2 * DIA);
  CO.pedirSemanal(A, beto, AHORA);
  CO.pedirSemanal(B, ana, AHORA);
  assert.deepEqual(await dice(enElGrupo(DE_ANA), "SEMANAL"), [[A, `🗄️ Te mando por privado el backup de este grupo una vez por semana: el próximo, ${elDia(AHORA + 5 * DIA, AHORA)}. Con *.backupgrupo semanal off* dejo de hacerlo.`]]);
  // One that's due and didn't go out yet.
  P._dep.ahora = () => AHORA + 5 * DIA;
  assert.match((await dice(enElGrupo(DE_ANA), "semanal"))[0][1], /: el próximo, en un rato\. Con/);
  P._dep.ahora = () => AHORA;
  // Whoever doesn't get it is told so, whoever they are.
  assert.deepEqual(await dice(enElGrupo(DE_CARO), "semanal"), [[A, `🗄️ No te estoy mandando el backup semanal de este grupo. ${COMO}`]]);
  // Off: hers alone, of this group alone, and hers to say whether or not she may still ask for the backup.
  assert.deepEqual(await dice(enElGrupo(DE_ANA), "semanal", "Off"), [[A, "🗄️ Listo: ya no te mando el backup de este grupo todas las semanas."]]);
  assert.deepEqual(semanales().map((f) => [f.chat, f.usuario]), [[A, BETO], [B, ANA]]);
  assert.deepEqual(await dice(enElGrupo(DE_BETO), "semanal", "no"), [[A, "🗄️ Listo: ya no te mando el backup de este grupo todas las semanas."]]);
  assert.deepEqual(semanales().map((f) => [f.chat, f.usuario]), [[B, ANA]]);
  assert.deepEqual(client.pedidas, []);
  assert.deepEqual(client.archivos, []);
});

test(".backupgrupo semanal, por privado: on es la de cada grupo suyo, sola las lista y off las saca todas", async () => {
  const client = clienteDeGrupos(CON_OTRO);
  const dice = async (m, ...args) => {
    globalThis.enviados = [];
    await pedir(m, client, ...args);
    return textos();
  };
  const cuando = elDia(AHORA + SEMANA, AHORA);
  const COMO = "🗄️ Va así: *.backupgrupo semanal on* para que te lo mande por privado una vez por semana, y *.backupgrupo semanal off* para que deje de hacerlo.";
  assert.deepEqual(await dice(porPrivado(DE_BETO), "semanal"), [[NUMERO_BETO, `🗄️ No te estoy mandando el backup semanal de ningún grupo. ${COMO}`]]);
  assert.equal(client.listas, 0);
  // Beto created one of the two groups, and is only an admin of the other, which has its creator.
  assert.deepEqual(await dice(porPrivado(DE_BETO), "semanal", "on"), [
    [NUMERO_BETO, ["🗄️ Listo: una vez por semana te mando por acá el backup de cada grupo tuyo, mientras lo puedas pedir:", `• *Otro*: el próximo, ${cuando}`, "", "Con *.backupgrupo semanal off* dejo de hacerlo."].join("\n")],
  ]);
  assert.equal(client.listas, 1);
  assert.deepEqual(semanales(), [{ chat: B, usuario: BETO, jid: NUMERO_BETO, desde: AHORA, proximo: AHORA + SEMANA, fallos: 0 }]);
  // Whoever runs none: no. The bot's owner included, an admin of both.
  for (const quien of [DE_CARO, OWNER]) {
    const suChat = quien.senderJid || quien.sender;
    assert.deepEqual(await dice(porPrivado(quien), "semanal", "on"), [[suChat, "🗄️ No estoy en ningún grupo que hayas creado. El backup de un grupo lo pide quien lo creó o, si ya no está en el grupo, cualquiera de sus admins de WhatsApp."]]);
  }
  assert.equal(semanales().length, 1);
  // The list, by name, with the next one of each; a group the bot has no name for, by its id.
  CO.pedirSemanal(C, beto, AHORA - 6 * DIA);
  client.chats[B] = { subject: "Otro @59899000001" };
  const lista = await dice(porPrivado(DE_BETO), "semanal");
  assert.deepEqual(lista, [[NUMERO_BETO, ["🗄️ Una vez por semana te mando por acá el backup de:", `• *${C}*: el próximo, mañana`, `• *Otro 59899000001*: el próximo, ${cuando}`, "", "Con *.backupgrupo semanal off* dejo de hacerlo."].join("\n")]]);
  // Off: every one of his, and nobody else's.
  CO.pedirSemanal(A, ana, AHORA);
  assert.deepEqual(await dice(porPrivado(DE_BETO), "semanal", "off"), [[NUMERO_BETO, "🗄️ Listo: ya no te mando el backup de ningún grupo todas las semanas."]]);
  assert.deepEqual(semanales().map((f) => [f.chat, f.usuario]), [[A, ANA]]);
  assert.deepEqual(await dice(porPrivado(DE_BETO), "semanal", "off"), [[NUMERO_BETO, "🗄️ No te estaba mandando el backup semanal de ningún grupo."]]);
  assert.deepEqual(client.archivos, []);
  // WhatsApp doesn't give the groups: said, and nothing is noted.
  const sinGrupos = clienteDeGrupos(null);
  const errorReal = console.error;
  console.error = () => {};
  try {
    globalThis.enviados = [];
    await pedir(porPrivado(DE_BETO), sinGrupos, "semanal", "on");
  } finally {
    console.error = errorReal;
  }
  assert.deepEqual(textos(), [[NUMERO_BETO, "❌ No pude pedirle a WhatsApp los grupos en los que estoy. Probá de nuevo en un rato."]]);
  assert.deepEqual(semanales().map((f) => [f.chat, f.usuario]), [[A, ANA]]);
});

// ---------- the parting one ----------

const DESPEDIDA = /^🗄️ Ya no estoy en \*Ventas 59899000002 del barrio\*, y te dejo su backup \([\d.,]+ [KM]?B\): todo lo que guardo de ese grupo, y nada de ningún otro\. Cuidalo: tiene datos de toda la gente del grupo\.\n\nSi vuelvo a ese grupo, respondé a este archivo con \*\.restaurargrupo\* y lo dejo como está ahora\. Y sin volver, con eso mismo te digo en qué otro grupo tuyo lo podés cargar\.$/;

test("la copia de despedida: le queda a quien creó el grupo, por el chat que el grupo le da, con lo de ese grupo y de ningún otro", async () => {
  conAlgo();
  F.db.prepare(`INSERT INTO urucoins (chat, usuario, saldo) VALUES (?, ?, 100), (?, ?, 7)`).run(A, ANA, B, ANA);
  const client = clienteDeGrupos({});
  const grupo = { id: A, subject: "Ventas @59899000002 del barrio", participants: conNumeros(SUYOS) };
  assert.equal(await CO.despedirse(client, A, { metadata: grupo, ahora: AHORA }), 1);
  assert.equal(client.archivos.length, 1);
  const [mandado] = client.archivos;
  assert.equal(mandado.chat, NUMERO_ANA, "ni a un admin, ni al dueño del bot");
  assert.match(mandado.caption, DESPEDIDA);
  assert.match(mandado.nombre, /^backup-Ventas-59899000002-del-barrio-\d{4}-\d{2}-\d{2}\.db$/);
  assert.deepEqual(mandado.opciones, { asDocument: true });
  assert.deepEqual(mandado.saldos, [{ chat: A, usuario: ANA, saldo: 100 }]);
  assert.deepEqual(globalThis.enviados, [], "y nada más, ni en el grupo");
  assert.deepEqual(client.pedidas, [], "no le pregunta nada a WhatsApp: ya no hay a quién");
});

test("la copia de despedida: si quien creó el grupo no está, a cada uno de sus admins de WhatsApp, y nunca a la cuenta del bot", async () => {
  conAlgo();
  const client = clienteDeGrupos({});
  const participants = [
    { id: BOT, admin: "superadmin" },
    { id: BETO, phoneNumber: NUMERO_BETO, admin: "admin" },
    { id: CARO, admin: "admin" },
    { id: DANI, admin: null },
    { id: OWNER.sender, admin: null },
  ];
  assert.equal(await CO.despedirse(client, A, { metadata: { id: A, subject: "Ventas del barrio", participants }, ahora: AHORA }), 2);
  assert.deepEqual(archivos(client), [
    [NUMERO_BETO, "🗄️ Ya no estoy en *Ventas del barrio*, y te dejo su backup"],
    [CARO, "🗄️ Ya no estoy en *Ventas del barrio*, y te dejo su backup"],
  ]);
  // A group with nobody to leave it with, or one nobody ever wrote in: nothing.
  CO.olvidarDespedidas();
  assert.equal(await CO.despedirse(client, A, { metadata: { id: A, subject: "Solo", participants: [{ id: BOT, admin: "superadmin" }, { id: DANI, admin: null }] }, ahora: AHORA }), 0);
  assert.equal(await CO.despedirse(client, B, { metadata: { id: B, subject: "Vacío", participants }, ahora: AHORA }), 0);
  assert.equal(client.archivos.length, 2);
});

test("la copia de despedida: una por grupo por día, la mande quien la mande; y si ninguna salió, la próxima vez se prueba de nuevo", async (t) => {
  callarErrores(t);
  conAlgo(A);
  conAlgo(B, DANI);
  const client = clienteDeGrupos({});
  const de = (chat) => ({ metadata: { id: chat, subject: "Ventas del barrio", participants: SUYOS } });
  assert.equal(await CO.despedirse(client, A, { ...de(A), ahora: AHORA }), 1);
  // Taken out and put back in, over and over: no more files for that group that day.
  assert.equal(await CO.despedirse(client, A, { ...de(A), ahora: AHORA + 1000 }), 0);
  assert.equal(await CO.despedirse(client, A, { ...de(A), ahora: AHORA + CO.COPIAS_GRUPO.DESPEDIDA_MS - 1 }), 0);
  assert.equal(client.archivos.length, 1);
  // Another group's is its own.
  assert.equal(await CO.despedirse(client, B, { ...de(B), ahora: AHORA + 2000 }), 1);
  // A day later, again.
  assert.equal(await CO.despedirse(client, A, { ...de(A), ahora: AHORA + CO.COPIAS_GRUPO.DESPEDIDA_MS }), 1);
  assert.equal(client.archivos.length, 3);

  // Told twice at once that the bot is out of a group (by the group as the bot had it, which is how that's heard): once.
  CO.olvidarDespedidas();
  CACHE.guardar(client, C, { id: C, subject: "Los de siempre", participants: SUYOS });
  conAlgo(C, BETO);
  assert.deepEqual(await Promise.all([CO.despedirse(client, C, { ahora: AHORA }), CO.despedirse(client, C, { ahora: AHORA })]), [1, 0]);
  assert.equal(client.archivos.length, 4);
  client.archivos.pop();

  // With two to leave it with and one send failing, the other one gets it, and that counts as the day's.
  CO.olvidarDespedidas();
  const dos = { metadata: { id: A, subject: "Ventas del barrio", participants: [{ id: BETO, admin: "admin" }, { id: CARO, admin: "admin" }] } };
  const mandar = client.sendFile;
  client.sendFile = async (chat, ...resto) => {
    if (chat === BETO) throw new Error("sin conexión");
    return mandar(chat, ...resto);
  };
  assert.equal(await CO.despedirse(client, A, { ...dos, ahora: AHORA }), 1);
  assert.deepEqual(archivos(client).slice(3), [[CARO, "🗄️ Ya no estoy en *Ventas del barrio*, y te dejo su backup"]]);
  assert.equal(await CO.despedirse(client, A, { ...dos, ahora: AHORA + 1000 }), 0);
  // With none going out it isn't the day's: it's tried again, and it never throws.
  CO.olvidarDespedidas();
  client.sendFile = async () => {
    throw new Error("sin conexión");
  };
  assert.equal(await CO.despedirse(client, A, { ...dos, ahora: AHORA }), 0);
  client.sendFile = mandar;
  assert.equal(await CO.despedirse(client, A, { ...dos, ahora: AHORA + 1000 }), 2);
  assert.equal(client.archivos.length, 6);
  // Whoever the group lists with no id of a person's gets none: nothing is sent to nobody, and the day's brake isn't
  // left on for it.
  CO.olvidarDespedidas();
  const sinId = { id: A, subject: "Raro", participants: [{ id: "alguien@otra.cosa", admin: "superadmin" }, { id: ANA, admin: "admin" }] };
  assert.equal(await CO.despedirse(client, A, { metadata: sinId, ahora: AHORA }), 0);
  assert.equal(client.archivos.length, 6);
  assert.equal(await CO.despedirse(client, A, { ...dos, ahora: AHORA + 2000 }), 2);
  assert.equal(client.archivos.length, 8);
  // Nor with a list of the group it can't make sense of: it runs where the bot hears it's out of a group.
  CO.olvidarDespedidas();
  const rota = { id: A, subject: "Roto", participants: [{ get id() { throw new Error("roto"); }, admin: "superadmin" }] };
  assert.equal(await CO.despedirse(client, A, { metadata: rota, ahora: AHORA }), 0);
  assert.equal(client.archivos.length, 8);
});

test("la copia de despedida: sin el grupo de recién, vale el que el bot tenía desde su último cambio; el de antes de reconectar, o de antes de un cambio que no pudo ver, no", async (t) => {
  callarErrores(t);
  conAlgo();
  const client = clienteDeGrupos({});
  // No copy of the group at all.
  assert.equal(await CO.despedirse(client, A, { ahora: AHORA }), 0);
  CACHE.guardar(client, A, { id: A, subject: "Ventas del barrio", participants: SUYOS });
  // From before reconnecting: who created it back then may not be in it now.
  CACHE.vaciar();
  assert.equal(await CO.despedirse(client, A, { ahora: AHORA }), 0);
  assert.equal(client.archivos.length, 0);
  // As the bot had it since it connected.
  CACHE.guardar(client, A, { id: A, subject: "Ventas del barrio", participants: SUYOS });
  assert.equal(await CO.despedirse(client, A, { ahora: AHORA }), 1);
  assert.deepEqual(archivos(client), [[ANA, "🗄️ Ya no estoy en *Ventas del barrio*, y te dejo su backup"]]);
  // The group changed and WhatsApp didn't say how: the one from before that isn't the group of now.
  CO.olvidarDespedidas();
  await CACHE.metadataDe(client, A, { fresca: true });
  assert.equal(await CO.despedirse(client, A, { ahora: AHORA }), 0);
  assert.equal(client.archivos.length, 1);
  // The group as WhatsApp gives it right then comes first, whatever the bot had.
  const deRecien = { id: A, subject: "Ventas del barrio", participants: [{ id: BETO, admin: "superadmin" }, { id: ANA, admin: "admin" }] };
  assert.equal(await CO.despedirse(client, A, { metadata: deRecien, ahora: AHORA }), 1);
  assert.deepEqual(archivos(client).slice(1), [[BETO, "🗄️ Ya no estoy en *Ventas del barrio*, y te dejo su backup"]]);
  assert.deepEqual(client.pedidas, [A], "y de despedida no le pregunta nada a WhatsApp");
});

// ---------- the bot goes: .leave ----------

test(".leave: antes de despedirse y de irse, a quien maneja el grupo le queda su backup, por quien es quien en ese momento; las copias semanales siguen hasta que el bot esté afuera", async () => {
  conAlgo();
  CO.pedirSemanal(A, ana, AHORA);
  const client = clienteDeGrupos({ [A]: { subject: "Ventas @59899000002 del barrio", participants: conNumeros(SUYOS) } });
  // The bot had another list at hand, from a moment ago: it's WhatsApp's, asked right then, that says who.
  CACHE.guardar(client, A, { id: A, subject: "Ventas del barrio", participants: [{ id: BETO, admin: "superadmin" }] });
  const orden = [];
  const [mandarArchivo, mandarTexto] = [client.sendFile, client.sendText];
  // The file takes a while to go up: the bot says goodbye once it's through, not meanwhile.
  client.sendFile = async (chat, ...resto) => {
    const enviado = await mandarArchivo(chat, ...resto);
    await new Promise((resolve) => setTimeout(resolve, 20));
    orden.push(`archivo a ${chat}`);
    return enviado;
  };
  client.sendText = async (chat, texto, ...resto) => (orden.push(`texto a ${chat}`), mandarTexto(chat, texto, ...resto));
  client.groupLeave = async (chat) => orden.push(`salir de ${chat}`);
  await LEAVE.run(enElGrupo(OWNER), { client });
  assert.deepEqual(orden, [`archivo a ${NUMERO_ANA}`, `texto a ${A}`, `salir de ${A}`]);
  assert.deepEqual(client.pedidas, [A]);
  assert.match(client.archivos[0].caption, DESPEDIDA);
  assert.deepEqual(textos(), [[A, "*❗SE DESPIDE EL BOT❗*"]]);
  assert.equal(semanales().length, 1, "si al final no sale del grupo, siguen");
  // The notice of the bot being out comes right after: no second file, and the weekly ones end.
  await PARTICIPANTES.alCambiarParticipantes(client, { id: A, action: "remove", participants: [{ id: BOT, admin: null }] });
  assert.equal(client.archivos.length, 1);
  assert.deepEqual(semanales(), []);
});

test(".leave: si WhatsApp no dice quién es quién, vale el grupo que el bot tenía desde su último cambio; y sin nadie a quien dejárselo, se va igual", async (t) => {
  callarErrores(t);
  conAlgo();
  conAlgo(C, DANI);
  const client = clienteDeGrupos({});
  let salio = null;
  client.groupLeave = async (chat) => (salio = chat);
  // The copies at hand are from a minute ago: none passes for the group as asked of WhatsApp just now.
  const haceUnRato = Date.now() - 60 * 1000;
  CACHE.guardar(client, C, { id: C, subject: "Los de siempre", participants: SUYOS }, { ahora: haceUnRato });
  // Reconnected since: the one of C is from before that.
  CACHE.vaciar();
  CACHE.guardar(client, A, { id: A, subject: "Ventas del barrio", participants: SUYOS }, { ahora: haceUnRato });
  await LEAVE.run(enElGrupo(OWNER), { client });
  assert.deepEqual(client.pedidas, [A], "le preguntó, y no contestó");
  assert.deepEqual(archivos(client), [[ANA, "🗄️ Ya no estoy en *Ventas del barrio*, y te dejo su backup"]]);
  assert.deepEqual(textos(), [[A, "*❗SE DESPIDE EL BOT❗*"]]);
  assert.equal(salio, A);
  // The group as it was before reconnecting isn't one to go by: nobody is left with it, and the bot goes all the same.
  globalThis.enviados = [];
  await LEAVE.run(enElGrupo(OWNER, C), { client });
  assert.equal(client.archivos.length, 1);
  assert.deepEqual(textos(), [[C, "*❗SE DESPIDE EL BOT❗*"]]);
  assert.equal(salio, C);
  // Nor a group with nothing of anyone's.
  globalThis.enviados = [];
  CACHE.guardar(client, B, { id: B, subject: "Vacío", participants: SUYOS }, { ahora: haceUnRato });
  await LEAVE.run(enElGrupo(OWNER, B), { client });
  assert.equal(client.archivos.length, 1);
  assert.deepEqual(textos(), [[B, "*❗SE DESPIDE EL BOT❗*"]]);
  assert.equal(salio, B);
});

// ---------- the bot is taken out ----------

test("cuando sacan al bot de un grupo: a quien lo maneja le queda su backup, aunque el bot estuviera apagado o baneado ahí, y sus copias semanales se terminan", async (t) => {
  callarErrores(t);
  for (const [chat, cambio] of [[A, {}], [B, { apagadoDesde: AHORA }], [C, { isBanned: 1 }]]) {
    F.db.prepare(`INSERT INTO chats (remoteJid) VALUES (?)`).run(chat);
    F.updateChat(chat, cambio);
    conAlgo(chat, `alguien-${chat}`);
    CO.pedirSemanal(chat, ana, AHORA);
  }
  CO.pedirSemanal(A, beto, AHORA);
  const de = (nombre) => ({ subject: nombre, participants: [...conNumeros(SUYOS), { id: BOT, admin: "admin" }] });
  const grupos = { [A]: de("Ventas del barrio"), [B]: de("Apagado"), [C]: de("Baneado") };
  const client = clienteDeGrupos(grupos);
  const cambio = (chat, action, participants = [{ id: BOT, admin: null }]) => PARTICIPANTES.alCambiarParticipantes(client, { id: chat, action, participants });

  // Someone else taken out of a group, or the bot coming into one: nothing. Each asks for the group again, which is
  // how the bot has it as of its last change.
  for (const chat of [A, B, C]) await cambio(chat, "remove", [{ id: DANI, admin: null }]);
  await cambio(A, "add");
  assert.deepEqual(client.archivos, []);
  assert.equal(semanales().length, 4);

  // The bot taken out, a while after the group's last change: WhatsApp no longer answers for the group, and the one
  // the bot had says who's left with the backup. The group's own notice of it asks for the group again right behind
  // (handle-message.js), and finds nobody to ask: who's left with the backup was read before that.
  const reloj = Date.now;
  t.after(() => (Date.now = reloj));
  Date.now = () => reloj() + 60 * 1000;
  delete grupos[A];
  const sacado = cambio(A, "remove");
  const delAviso = CACHE.metadataDe(client, A, { fresca: true });
  await Promise.all([sacado, delAviso]);
  assert.deepEqual(archivos(client), [[NUMERO_ANA, "🗄️ Ya no estoy en *Ventas del barrio*, y te dejo su backup"]]);
  assert.deepEqual(semanales().map((f) => [f.chat, f.usuario]), [[B, ANA], [C, ANA]], "las de ese grupo se terminan, de quien sean");
  // Told twice, one file.
  await cambio(A, "remove");
  assert.equal(client.archivos.length, 1);
  // With the bot switched off in the group, and taken out by its number, in a group that lists by it; and in a group
  // the bot's owner banned.
  delete grupos[B];
  delete grupos[C];
  await cambio(B, "remove", [{ id: "bot@s.whatsapp.net", admin: null }]);
  await cambio(C, "remove");
  assert.deepEqual(archivos(client).slice(1), [
    [NUMERO_ANA, "🗄️ Ya no estoy en *Apagado*, y te dejo su backup"],
    [NUMERO_ANA, "🗄️ Ya no estoy en *Baneado*, y te dejo su backup"],
  ]);
  assert.deepEqual(semanales(), []);
  assert.deepEqual(textos(), [], "y en ningún grupo dice nada");
});

test("cuando sacan al bot de un grupo justo después de otro cambio: espera la lista que ese cambio pidió, y el backup le queda a quien lo maneja según esa", async (t) => {
  callarErrores(t);
  conAlgo();
  const con = (...admins) => ({ id: A, subject: "Ventas del barrio", participants: [ANA, BETO, DANI, BOT].map((id) => ({ id, admin: admins.includes(id) ? "admin" : null })) });
  const client = clienteDeGrupos({});
  const cambio = (action, participants) => PARTICIPANTES.alCambiarParticipantes(client, { id: A, action, participants });
  // A group without whoever created it, as the bot has it: Ana and Beto are its admins.
  CACHE.guardar(client, A, con(ANA, BETO, BOT), { ahora: Date.now() - 60 * 1000 });
  // Ana stops being one, and WhatsApp takes its time with the new list; by when it's asked again, the bot is out.
  let soltar;
  const compuerta = new Promise((resolve) => (soltar = resolve));
  let pedidas = 0;
  client.groupMetadata = async () => {
    const cual = ++pedidas;
    await compuerta;
    if (cual > 1) throw new Error("forbidden");
    return con(BETO, BOT);
  };
  try {
    const degradada = cambio("demote", [{ id: ANA, admin: null }]);
    const sacado = cambio("remove", [{ id: BOT, admin: null }]);
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.deepEqual(client.archivos, [], "con la lista de antes no se lo deja a nadie");
    soltar();
    await Promise.all([degradada, sacado]);
  } finally {
    soltar();
  }
  assert.deepEqual(archivos(client), [[BETO, "🗄️ Ya no estoy en *Ventas del barrio*, y te dejo su backup"]]);
});

test("cuando sacan al bot de un grupo estando desconectado: sin saber quién lo maneja hoy, no se lo deja a nadie; las copias semanales se terminan igual", async (t) => {
  callarErrores(t);
  conAlgo();
  CO.pedirSemanal(A, ana, AHORA);
  const client = clienteDeGrupos({});
  CACHE.guardar(client, A, { id: A, subject: "Ventas del barrio", participants: SUYOS });
  // Reconnected, and the notice of it being out arrives then.
  CACHE.vaciar();
  await PARTICIPANTES.alCambiarParticipantes(client, { id: A, action: "remove", participants: [{ id: BOT, admin: null }] });
  assert.deepEqual(client.archivos, []);
  assert.deepEqual(semanales(), []);
});
