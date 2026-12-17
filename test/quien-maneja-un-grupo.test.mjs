import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { prepararBase, clienteFalso } from "./helpers.mjs";
import { conexion } from "../lib/conexion.js";
import { cargados } from "../lib/plugins-cargados.js";

// By private, what's a group's own people's (.backupgrupo, .restaurargrupo) isn't the bot's owner's to close for
// whoever runs a group: through the whole of handle-message, from the message as Baileys hands it over, with the
// privates closed (.antiprivado), the person banned from the bot (.banuser) or their private chat banned (.banchat).
// For anyone else, and for any other command, each switch stands as it was.

const GRUPO = "120363000000000001@g.us";
const OTRO = "120363000000000002@g.us";
const BOT = "200000000000001@lid";
// Ana created a group the bot is in; Beto is an admin of it, which with its creator there is nobody; Caro is an admin
// of another one, whose creator is gone.
const ANA = { lid: "300000000000002@lid", jid: "59899000002@s.whatsapp.net", nombre: "Ana" };
const BETO = { lid: "300000000000003@lid", jid: "59899000003@s.whatsapp.net", nombre: "Beto" };
const CARO = { lid: "300000000000004@lid", jid: "", nombre: "Caro" };
const OWNER = { lid: "300000000000009@lid", jid: "59899111222@s.whatsapp.net", nombre: "Dueño" };
// Dani created a group that lists its people by their numbers.
const DANI = { lid: "300000000000005@lid", jid: "59899000005@s.whatsapp.net", nombre: "Dani" };
const POR_NUMERO = "120363000000000003@g.us";
const GRUPOS = {
  [POR_NUMERO]: { subject: "Por número", participants: [{ id: DANI.jid, admin: "superadmin" }, { id: "59800000001@s.whatsapp.net", admin: "admin" }] },
  [GRUPO]: { subject: "Ventas del barrio", participants: [{ id: ANA.lid, admin: "superadmin" }, { id: BETO.lid, admin: "admin" }, { id: OWNER.lid, admin: "admin" }, { id: BOT, admin: "admin" }] },
  [OTRO]: { subject: "Los de siempre", participants: [{ id: CARO.lid, admin: "admin" }, { id: BETO.lid, admin: null }, { id: BOT, admin: "superadmin" }] },
};
const BANEADO = "🚫ESTÁS BANEADO(A)🚫";

let F, handleMessage, RESPALDO, CACHE, BACKUP;
const real = {}; // file name -> the real plugin
const corridos = []; // what the stand-in command ran for
const vistos = []; // what the stand-in hook saw

before(async () => {
  ({ F } = await prepararBase("quien-maneja-un-grupo"));
  (await import("../lib/wa-socket.js")).serialize(); // what turns Baileys' message into the bot's m
  ({ handleMessage } = await import("../handle-message.js"));
  RESPALDO = await import("../lib/backup-grupo.js");
  CACHE = await import("../lib/cache-grupos.js");
  for (const archivo of ["grupo-backup.js", "grupo-restaurar.js"]) real[archivo] = (await import(`../plugins/${archivo}`)).default;
  BACKUP = await import("../plugins/grupo-backup.js");
});

let client;
beforeEach(() => {
  for (const tabla of ["users", "chats", "settings", "backups_semanales"]) F.db.exec(`DELETE FROM "${tabla}"`);
  CACHE.vaciar();
  RESPALDO.olvidarSinGrupo();
  BACKUP._olvidar();
  corridos.length = 0;
  vistos.length = 0;
  cargados.plugins = {
    ...real,
    "espia.js": { cmd: ["espia"], run: async (m) => corridos.push(m.sender) },
    "_gancho.js": { before: async (m) => vistos.push(m.text) },
  };
  const base = clienteFalso();
  client = {
    ...base,
    user: { id: "59800000001:5@s.whatsapp.net", lid: BOT, jid: "59800000001@s.whatsapp.net", name: "Claudia" },
    decodeJid: (j) => (typeof j === "string" ? j.replace(/:\d+@/, "@") : j),
    pushMessage: async () => {},
    readMessages: async () => {},
    ev: { emit() {}, on() {} },
    sendPresenceUpdate: async () => {},
    listas: 0,
    groupMetadata: async (id) => ({ id, ...GRUPOS[id] }),
    groupFetchAllParticipating: async () => {
      client.listas++;
      return Object.fromEntries(Object.entries(GRUPOS).map(([id, grupo]) => [id, { id, ...grupo }]));
    },
  };
  conexion.client = client; // handle-message reads the bot's own ids from it
  // The bot's settings and each one's row, as their first message leaves them.
  for (const quien of [ANA, BETO, CARO, DANI, OWNER]) F.initDataDB({ chat: quien.lid, sender: quien.lid, senderJid: quien.jid, pushName: quien.nombre });
});

let numero = 0;
// What Baileys hands over for a text someone just wrote to the bot by private, or in a group.
async function escribe(quien, texto, grupo = null) {
  globalThis.enviados = [];
  const key = grupo ? { remoteJid: grupo, participant: quien.lid, participantAlt: quien.jid || undefined } : { remoteJid: quien.lid, remoteJidAlt: quien.jid || undefined };
  await handleMessage.call(client, { key: { ...key, fromMe: false, id: `PRIVADO${String(++numero).padStart(5, "0")}` }, message: { conversation: texto }, messageTimestamp: Math.floor(Date.now() / 1000), pushName: quien.nombre, _upsertType: "notify", _llegada: Date.now() });
  return {
    // The groups whose backup went out, by the name of each file, and to which chat.
    archivos: globalThis.enviados.filter((e) => e.archivo).map((e) => e.chat),
    textos: globalThis.enviados.filter((e) => e.msg?.text).map((e) => e.msg.text),
  };
}
const cerrarPrivados = () => F.updateSettings(BOT, { antiPrivate: 1 });

test("con los privados cerrados, .backupgrupo y .restaurargrupo siguen andando para quien maneja un grupo, como comandos y nada más", async () => {
  cerrarPrivados();
  // Ana created a group: her backup goes out, and no hook saw the message.
  let hecho = await escribe(ANA, ".backupgrupo");
  assert.deepEqual(hecho.archivos, [ANA.lid]);
  assert.deepEqual(vistos, [], "ningún hook lo ve");
  // .restaurargrupo with no file says how it goes: it got through.
  hecho = await escribe(ANA, ".restaurargrupo");
  assert.equal(hecho.textos.length, 1);
  assert.match(hecho.textos[0], /^🗄️ Va así: por privado, respondé con \*\.restaurargrupo\*/);
  // The weekly one is the same command.
  hecho = await escribe(ANA, ".backupgrupo semanal on");
  assert.match(hecho.textos[0], /^🗄️ Listo: una vez por semana te mando por acá el backup de cada grupo tuyo/);
  // An admin of a group whose creator is gone runs it too, without a number in the message.
  hecho = await escribe(CARO, ".backupgrupo");
  assert.deepEqual(hecho.archivos, [CARO.lid]);
  // And whoever created one that lists its people by number, by the number their message brings.
  hecho = await escribe(DANI, ".backupgrupo");
  assert.deepEqual(hecho.archivos, [DANI.lid]);
  // Any other command of theirs, and what isn't a command, stay closed: nothing runs, nothing is said, no hook.
  for (const texto of [".espia", "hola, ¿estás?", ".menu", "backupgrupo", "che .backupgrupo"]) {
    hecho = await escribe(ANA, texto);
    assert.deepEqual([hecho.archivos, hecho.textos], [[], []], texto);
  }
  assert.deepEqual([corridos, vistos], [[], []]);
  // The bot's owner, as always: commands, hooks and all.
  await escribe(OWNER, ".espia");
  await escribe(OWNER, "hola");
  assert.deepEqual([corridos, vistos], [[OWNER.lid], [".espia", "hola"]]);
});

test("con los privados cerrados, quien no maneja ningún grupo sigue sin respuesta, y por más que insista se le pregunta a WhatsApp una vez", async () => {
  cerrarPrivados();
  // For what isn't a command, or is one of any other kind, WhatsApp isn't asked a thing.
  for (const texto of ["hola, ¿estás?", ".espia", ".menu"]) await escribe(BETO, texto);
  assert.equal(client.listas, 0);
  for (const texto of [".backupgrupo", ".restaurargrupo", ".backupgrupo semanal on", ".backupgrupo"]) {
    const hecho = await escribe(BETO, texto);
    assert.deepEqual([hecho.archivos, hecho.textos], [[], []], texto);
  }
  assert.equal(client.listas, 1);
  assert.deepEqual(vistos, []);
  assert.equal(F.db.prepare(`SELECT COUNT(*) AS n FROM backups_semanales`).get().n, 0);
  // With the privates open he's answered, as before: the command itself says it isn't his.
  F.updateSettings(BOT, { antiPrivate: 0 });
  const hecho = await escribe(BETO, ".backupgrupo");
  assert.match(hecho.textos[0], /^🗄️ No estoy en ningún grupo que hayas creado\./);
  assert.deepEqual(vistos, [".backupgrupo"], "y con hooks, como cualquier mensaje");
});

test("a quien maneja un grupo, estar baneado del bot no le saca el backup de su grupo; lo demás sí, y a quien no maneja ninguno, todo", async () => {
  for (const quien of [ANA, BETO]) F.updateUser(quien.lid, { banned: 1 });
  let hecho = await escribe(ANA, ".backupgrupo");
  assert.deepEqual([hecho.archivos, hecho.textos], [[ANA.lid], []]);
  hecho = await escribe(ANA, ".restaurargrupo");
  assert.match(hecho.textos[0], /^🗄️ Va así/);
  // Any other command of hers: the notice, as before.
  hecho = await escribe(ANA, ".espia");
  assert.deepEqual([hecho.archivos, hecho.textos, corridos], [[], [BANEADO], []]);
  // Beto runs no group: the notice for the backup too.
  hecho = await escribe(BETO, ".backupgrupo");
  assert.deepEqual([hecho.archivos, hecho.textos], [[], [BANEADO]]);
  // In the group there's no way around it: it's by private that it's hers whatever the bot's owner switched.
  F.updateUser(ANA.lid, { lastmining: 0 });
  hecho = await escribe(ANA, ".backupgrupo", GRUPO);
  assert.deepEqual([hecho.archivos, hecho.textos], [[], [BANEADO]]);
});

test("con su chat privado baneado, o con todo a la vez, a quien maneja un grupo le sigue andando; a los demás no", async () => {
  for (const quien of [ANA, BETO]) F.updateChat(quien.lid, { isBanned: 1 });
  let hecho = await escribe(ANA, ".backupgrupo");
  assert.deepEqual(hecho.archivos, [ANA.lid]);
  for (const [quien, texto] of [[ANA, ".espia"], [BETO, ".backupgrupo"], [BETO, ".espia"]]) {
    hecho = await escribe(quien, texto);
    assert.deepEqual([hecho.archivos, hecho.textos], [[], []], `${quien.nombre}: ${texto}`);
  }
  assert.deepEqual(corridos, []);
  // The privates closed, her chat banned and herself banned.
  cerrarPrivados();
  F.updateUser(ANA.lid, { banned: 1 });
  hecho = await escribe(ANA, ".backupgrupo");
  assert.deepEqual([hecho.archivos, hecho.textos], [[ANA.lid], []]);
  hecho = await escribe(ANA, ".espia");
  assert.deepEqual([hecho.archivos, hecho.textos, corridos], [[], [], []]);
});

test("el paso es de los comandos que lo dicen, y de ninguno que comparta el nombre con uno que no", async () => {
  cerrarPrivados();
  // A command that says it's a group's own people's: it runs for Ana, and for nobody who runs none.
  cargados.plugins["suyo.js"] = { cmd: ["delgrupo"], deQuienManejaUnGrupo: true, run: async (m) => corridos.push(`delgrupo de ${m.sender}`) };
  await escribe(ANA, ".delgrupo");
  await escribe(BETO, ".delgrupo");
  assert.deepEqual(corridos, [`delgrupo de ${ANA.lid}`]);
  // Another plugin answers to the same name without saying so: neither gets past the closed privates.
  cargados.plugins["otro.js"] = { cmd: ["delgrupo"], run: async (m) => corridos.push(`el otro de ${m.sender}`) };
  await escribe(ANA, ".delgrupo");
  assert.deepEqual(corridos, [`delgrupo de ${ANA.lid}`]);
  // And a hook of its own doesn't run for what gets through.
  delete cargados.plugins["otro.js"];
  cargados.plugins["suyo.js"].before = async (m) => vistos.push(`suyo: ${m.text}`);
  await escribe(ANA, ".delgrupo");
  assert.deepEqual([corridos.length, vistos], [2, []]);
});
