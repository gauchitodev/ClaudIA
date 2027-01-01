import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { prepararBase } from "./helpers.mjs";
import strings from "../lib/strings.js";
import { estadoDe } from "../lib/estado-de-plugins.js";
import { configuracion } from "../lib/configuracion.js";
import { cargados } from "../lib/plugins-cargados.js";

// what the plugins keep through a reload of their file, the same objects (lib/estado-de-plugins.js)
const ritmoDeClaudia = estadoDe("ia-ultima-respuesta", () => new Map()); // Claudia's pace in each chat

// Claudia's initiative: the glances (lib/vistazos.js), the feedback (lib/iniciativa.js), the hook and the commands.
// Gemini is swapped for canned decisions; the typing wait, the pause between reactions and the dice are pinned.

let F, I, V, C, E, MP, RITMO, Hook, Iniciativa, OwnerVistazo, geminiEnPausa;
const decisiones = []; // what "Gemini" answers, in order: an object (sent as JSON), a raw string, 429, or a function returning one
const cuerpos = []; // every request sent to "Gemini"
let consultas = 0;
const fetchReal = globalThis.fetch;
const logReal = console.log;
const tipeoReal = {};

before(async () => {
  ({ F } = await prepararBase("iniciativa"));
  configuracion.geminiApiKey = "clave";
  ({ RITMO } = await import("../lib/ritmo.js"));
  for (const k of ["TIPEO_MIN_MS", "TIPEO_MAX_MS", "TIPEO_POR_LETRA_MS"]) tipeoReal[k] = RITMO[k];
  Object.assign(RITMO, { TIPEO_MIN_MS: 0, TIPEO_MAX_MS: 1, TIPEO_POR_LETRA_MS: 0 });
  console.log = () => {}; // the glances and the AI module narrate what they do
  globalThis.fetch = async (url, opciones) => {
    consultas++;
    cuerpos.push(JSON.parse(opciones.body));
    let d = decisiones.shift();
    if (typeof d === "function") d = d(); // something that happens while the AI thinks, then its answer
    if (d === 429) return { ok: false, status: 429, text: async () => "" };
    const texto = typeof d === "string" ? d : JSON.stringify(d ?? { motivo: "nada", accion: "nada" });
    return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: texto }] } }] }) };
  };
  I = await import("../lib/iniciativa.js");
  V = await import("../lib/vistazos.js");
  C = await import("../lib/contexto-chat.js");
  E = await import("../lib/envios.js");
  MP = await import("../lib/memoria-persona.js");
  Hook = (await import("../plugins/_iniciativa.js")).default;
  Iniciativa = (await import("../plugins/iniciativa.js")).default;
  OwnerVistazo = (await import("../plugins/owner-vistazo.js")).default;
  ({ geminiEnPausa } = await import("../lib/gemini.js"));
  V._dep.esperar = async () => {};
  V._dep.random = () => 0.5;
});
after(() => {
  globalThis.fetch = fetchReal;
  console.log = logReal;
  Object.assign(RITMO, tipeoReal);
});

const MIN = 60 * 1000;
const HORA = 60 * MIN;
const AHORA = new Date(2026, 8, 24, 15, 0).getTime();
const CHARLA = [
  ["Ana", "che, ¿vieron el partido de anoche?", 20, "A1"],
  ["Beto", "sí, un desastre el arbitraje", 18, "A2"],
  ["Carla", "yo me dormí en el primer tiempo", 15, "A3"],
  ["Ana", "jaja típico de Carla", 10, "A4"],
  ["Beto", "el domingo hay otro, ¿lo vemos juntos?", 2, "A5"],
];

let grupos = 0;
function nuevoGrupo(ahora = AHORA) {
  const chat = `iniciativa${++grupos}@g.us`;
  F.initDataDB({ chat, sender: "111@lid", senderJid: "111@s.whatsapp.net", pushName: "Ana" });
  V.activarIniciativa(chat, ahora);
  return chat;
}
function charlar(chat, mensajes = CHARLA, ahora = AHORA) {
  for (const [quien, texto, haceMin, id] of mensajes) C.recordarMensaje(chat, quien, texto, false, { id, usuario: `${quien}@lid`, participant: `${quien}@lid`, fecha: ahora - haceMin * MIN });
}
function cliente(chat) {
  const salidas = [];
  const salio = () => ({ key: { id: `BOT${salidas.length}` } });
  return {
    salidas,
    user: { lid: "bot@lid", id: "bot@s.whatsapp.net" },
    chats: { [chat]: { subject: "Prueba" } },
    sendPresenceUpdate: async () => {},
    sendMessage: async (jid, contenido) => {
      salidas.push({ jid, contenido });
      return salio();
    },
    sendText: async (jid, text, quoted) => {
      salidas.push({ jid, contenido: { text }, quoted });
      return salio();
    },
  };
}
const ultimoPrompt = () => cuerpos.at(-1).contents[0].parts[0].text;
const ultimoEsquema = () => cuerpos.at(-1).generationConfig.responseSchema;

// ---------- when she glances ----------

test("agenda: los vistazos caen en las horas despierta y se tiran hacia las horas en que el grupo habla", () => {
  const permitidas = V.horasPermitidas(null);
  assert.deepEqual(permitidas, [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22]);
  assert.deepEqual(V.horasPermitidas({ horarioGrupo: "10:00-18:00" }), [10, 11, 12, 13, 14, 15, 16, 17], "y dentro del horario del grupo");

  // Even: about eight a day over fourteen hours, one every 105 minutes; with the dice at the middle, 73 after the
  // 40-minute gap that follows every glance.
  const mediodia = new Date(2026, 8, 24, 12, 0).getTime();
  const t = V.proximoVistazo(mediodia, { random: () => 0.5, permitidas });
  const minutos = (t - mediodia) / MIN;
  assert.ok(minutos > 110 && minutos < 116, `cae a los ${minutos} minutos`);

  const tarde = new Date(2026, 8, 24, 22, 50).getTime();
  const manana = new Date(V.proximoVistazo(tarde, { random: () => 0.5, permitidas }));
  assert.deepEqual([manana.getDate(), manana.getHours()], [25, 10], "de noche no mira: pasa a la mañana siguiente");

  const perfil = Array(24).fill(0);
  perfil[21] = 1000;
  assert.equal(new Date(V.proximoVistazo(mediodia, { perfil, random: () => 0.5, permitidas })).getHours(), 21, "un grupo que habla a las 21 la tiene mirando a las 21");
  assert.equal(V.proximoVistazo(mediodia, { permitidas: [] }), null);
});

// ---------- the glance ----------

test("vistazo: sin nada nuevo no gasta ninguna llamada", async () => {
  const chat = nuevoGrupo();
  const antes = consultas;
  const informe = await V.hacerVistazo(cliente(chat), chat, { ahora: AHORA });
  assert.equal(consultas, antes);
  assert.equal(informe.tacto, "no hay nada nuevo");
  assert.equal(F.estadoIniciativa(chat).ultimoVistazo, AHORA, "queda leído");
});

test("vistazo: reacciona con la key del mensaje guardado", async () => {
  const chat = nuevoGrupo();
  charlar(chat);
  decisiones.push({ motivo: "me causó gracia", reacciones: [{ mensaje: 4, emoji: "😂" }], accion: "nada", mensaje: 0, texto: "" });
  const client = cliente(chat);
  await V.hacerVistazo(client, chat, { ahora: AHORA });

  assert.match(ultimoPrompt(), /\[4\] Ana \(hace 10 min\): jaja típico de Carla/, "le llegan los mensajes numerados, con hace cuánto");
  assert.deepEqual(ultimoEsquema().properties.accion.enum, ["nada", "responder", "comentar"]);
  assert.deepEqual(ultimoEsquema().propertyOrdering[0], "motivo");
  assert.deepEqual(client.salidas, [{ jid: chat, contenido: { react: { text: "😂", key: { remoteJid: chat, fromMe: false, id: "A4", participant: "Ana@lid" } } } }]);
  assert.deepEqual(
    F.intervencionesDesde(chat, 0).map((f) => [f.tipo, f.objetivoId, f.texto, f.motivo]),
    [["reaccion", "A4", "😂", "me causó gracia"]],
  );
  assert.equal(F.estadoIniciativa(chat).ultimoVistazo, AHORA);
});

test("vistazo: responde citando el mensaje, sin arrobar a nadie", async () => {
  const chat = nuevoGrupo();
  charlar(chat);
  decisiones.push({ motivo: "me prendo", reacciones: [], accion: "responder", mensaje: 5, texto: "@59899111222 yo me prendo, llevo el mate" });
  const client = cliente(chat);
  await V.hacerVistazo(client, chat, { ahora: AHORA });

  const salida = client.salidas.at(-1);
  assert.equal(salida.contenido.text, "yo me prendo, llevo el mate");
  assert.deepEqual(salida.quoted, { key: { remoteJid: chat, fromMe: false, id: "A5", participant: "Beto@lid" }, message: { conversation: "el domingo hay otro, ¿lo vemos juntos?" } });
  const fila = F.intervencionesDesde(chat, 0).at(-1);
  assert.deepEqual([fila.tipo, fila.mensajeId, fila.objetivoId, fila.objetivoUsuario], ["respuesta", "BOT1", "A5", "Beto@lid"]);
  const suyo = C.mensajesRecientes(chat, 0).at(-1);
  assert.deepEqual([suyo.esBot, suyo.id, suyo.texto], [true, "BOT1", "yo me prendo, llevo el mate"], "queda en la memoria corta, para la charla");
});

test("vistazo: la IA no puede pasarse de lo que permite el tacto", async () => {
  const chat = nuevoGrupo();
  charlar(chat);
  // Her last two messages went unanswered: today she only reacts.
  F.registrarIntervencion({ chat, fecha: AHORA - 150 * MIN, tipo: "comentario", mensajeId: "BOTMASVIEJO", texto: "qué frío hace" });
  F.registrarIntervencion({ chat, fecha: AHORA - 90 * MIN, tipo: "comentario", mensajeId: "BOTVIEJO", texto: "¿alguien vio la lluvia?" });
  decisiones.push({
    motivo: "todo",
    reacciones: [
      { mensaje: 1, emoji: "😂" },
      { mensaje: 1, emoji: "🤣" }, // the same message twice
      { mensaje: 9, emoji: "😂" }, // doesn't exist
      { mensaje: 2, emoji: "🔥" }, // not hers: it's the streaks'
      { mensaje: 3, emoji: "👍" },
      { mensaje: 4, emoji: "👏" }, // one too many
    ],
    accion: "comentar",
    mensaje: 0,
    texto: "hola a todos",
  });
  const client = cliente(chat);
  await V.hacerVistazo(client, chat, { ahora: AHORA });

  const esquema = ultimoEsquema();
  assert.deepEqual(esquema.properties.accion.enum, ["nada"], "ni se le ofrece escribir");
  assert.equal(esquema.properties.texto, undefined);
  assert.equal(esquema.properties.reacciones.maxItems, 2);
  assert.match(ultimoPrompt(), /"¿alguien vio la lluvia\?" \(hace 1 h 30 min; nadie te dio bola\)/);
  assert.deepEqual(
    client.salidas.map((s) => [s.contenido.react?.key.id, s.contenido.react?.text]),
    [
      ["A1", "😂"],
      ["A3", "👍"],
    ],
  );
});

test("vistazo: si la IA falla o devuelve cualquier cosa, no hace nada y no da nada por leído", async () => {
  const chat = nuevoGrupo();
  charlar(chat);
  const leido = F.estadoIniciativa(chat).ultimoVistazo;

  // A broken JSON is that model's failure, and the next one gets a go (lib/gemini.js): here all three answer junk.
  const consultasAntes = consultas;
  decisiones.push("esto no es JSON", "{ tampoco", "ni esto");
  let client = cliente(chat);
  let informe = await V.hacerVistazo(client, chat, { ahora: AHORA });
  assert.equal(informe.error, "no respondió");
  assert.equal(consultas - consultasAntes, 3, "una consulta por modelo, sin repetir el mismo");
  assert.equal(client.salidas.length, 0);
  assert.equal(F.estadoIniciativa(chat).ultimoVistazo, leido);

  decisiones.push(429, 429, 429); // the three Gemini models out of quota
  client = cliente(chat);
  informe = await V.hacerVistazo(client, chat, { ahora: AHORA });
  geminiEnPausa.clear();
  assert.equal(informe.error, "sin cuota");
  assert.equal(client.salidas.length, 0);
  assert.equal(F.estadoIniciativa(chat).ultimoVistazo, leido);
});

test("vistazo: no reacciona donde ya reaccionó el bot, que le pisaría la reacción", async () => {
  const chat = nuevoGrupo();
  charlar(chat);
  const envuelto = { sendMessage: async () => ({ key: { id: "X" } }) };
  E.envolverEnvios(envuelto);
  await envuelto.sendMessage(chat, { react: { text: "🔥", key: { id: "A2" } } }); // the streak's 🔥
  decisiones.push({ motivo: "x", reacciones: [{ mensaje: 2, emoji: "😂" }], accion: "nada", mensaje: 0, texto: "" });
  const client = cliente(chat);
  await V.hacerVistazo(client, chat, { ahora: AHORA });
  assert.equal(client.salidas.length, 0);
});

test("vistazo: si mientras pensaba ya contestó en la charla, no escribe", async () => {
  const chat = nuevoGrupo();
  charlar(chat);
  decisiones.push({ motivo: "x", reacciones: [], accion: "comentar", mensaje: 0, texto: "qué partido" });
  const client = cliente(chat);
  // Someone named her a moment ago: the chat answered, so her pace says wait.
  ritmoDeClaudia.set(chat, Date.now());
  const informe = await V.hacerVistazo(client, chat, { ahora: AHORA });
  assert.equal(client.salidas.length, 0);
  assert.equal(informe.retenido, true);
});

// ---------- reading the room ----------

test("ambiente: citarla o nombrarla es contestarle, y una reacción también cuenta", () => {
  const chat = nuevoGrupo();
  F.registrarIntervencion({ chat, fecha: AHORA - 30 * MIN, tipo: "comentario", mensajeId: "BOTC1", texto: "uno" });
  assert.equal(I.registrarMensajeDelGrupo({ chat, text: "jaja sí", quoted: { fromMe: true, id: "BOTC1" } }, AHORA), "respondida");
  F.registrarIntervencion({ chat, fecha: AHORA - 5 * MIN, tipo: "respuesta", mensajeId: "BOTC2", texto: "dos" });
  assert.equal(I.registrarMensajeDelGrupo({ chat, text: "Claudia, tenés razón" }, AHORA), "respondida");
  assert.equal(I.registrarMensajeDelGrupo({ chat, text: "qué lindo día" }, AHORA), null, "si no la nombra ni la cita, no es para ella");
  assert.equal(I.registrarReaccionAClaudia(chat, "BOTC2"), true);
  assert.equal(I.registrarReaccionAClaudia(chat, "NO-ES-SUYO"), false);
  assert.deepEqual(Object.fromEntries(F.intervencionesDesde(chat, 0).map((f) => [f.mensajeId, [f.respondida, f.reaccionada]])), { BOTC1: [1, 0], BOTC2: [1, 1] });
});

test("ambiente: una ráfaga de mensajes adelanta el próximo vistazo, una vez", () => {
  const chat = nuevoGrupo();
  F.guardarEstadoIniciativa(chat, { ultimoVistazo: AHORA - HORA, proximoVistazo: AHORA + 2 * HORA });
  V._dep.random = () => 0;
  const resultados = Array.from({ length: 8 }, (_, i) => V.anotarMensaje(chat, AHORA + i * 1000));
  V._dep.random = () => 0.5;
  assert.deepEqual(resultados, [false, false, false, false, false, false, false, true]);
  const e = F.estadoIniciativa(chat);
  assert.deepEqual([e.proximoVistazo, e.motivoProximo], [AHORA + 7000 + MIN, "rafaga"], "un minuto después del octavo mensaje");
  assert.equal(Array.from({ length: 8 }, (_, i) => V.anotarMensaje(chat, AHORA + 10_000 + i * 1000)).some(Boolean), false, "la siguiente ráfaga espera");
});

test("ambiente: el hook anota lo que llega y deja pasar comandos y reacciones", async () => {
  const chat = nuevoGrupo();
  const fila = F.getChat(chat);
  const base = { chat, isGroup: true, message: {}, sender: "222@lid", mtype: "conversation" };
  F.registrarIntervencion({ chat, fecha: AHORA - 5 * MIN, tipo: "comentario", mensajeId: "BOTH1", texto: "uno" });
  const respondida = () => F.intervencionesDesde(chat, 0)[0].respondida;
  await Hook.before({ ...base, text: ".menu claudia", _llegada: AHORA }, { chat: fila });
  await Hook.before({ ...base, text: "claudia 😂", mtype: "reactionMessage", _llegada: AHORA }, { chat: fila });
  assert.equal(respondida(), 0, "un comando o una reacción no le contestan");
  await Hook.before({ ...base, text: "jaja bot", _llegada: AHORA }, { chat: fila });
  assert.equal(respondida(), 1);
});

// ---------- the ticker ----------

test("ticker: lanza el vistazo que toca, re-sortea el vencido y no pisa uno en curso", async () => {
  db.prepare(`UPDATE chats SET iniciativa = 0`).run(); // only this test's group
  const chat = nuevoGrupo();
  const client = cliente(chat);

  F.guardarEstadoIniciativa(chat, { proximoVistazo: AHORA - MIN });
  let lanzados = V.tickVistazos(client, AHORA);
  assert.equal(lanzados.length, 1);
  await Promise.all(lanzados);
  assert.ok(F.estadoIniciativa(chat).proximoVistazo >= AHORA + 40 * MIN, "el siguiente ya quedó sorteado");

  F.guardarEstadoIniciativa(chat, { proximoVistazo: AHORA - 30 * MIN });
  lanzados = V.tickVistazos(client, AHORA);
  assert.equal(lanzados.length, 0, "el bot estuvo caído: no mira tarde");
  assert.ok(F.estadoIniciativa(chat).proximoVistazo > AHORA);

  F.guardarEstadoIniciativa(chat, { proximoVistazo: AHORA - MIN });
  V.vistazosEnCurso.add(chat);
  lanzados = V.tickVistazos(client, AHORA);
  V.vistazosEnCurso.delete(chat);
  assert.equal(lanzados.length, 0);
});

// ---------- the commands ----------

test("comandos: .iniciativa muestra, prende y apaga; .vistazo prueba no toca nada", async () => {
  const chat = "comandos@g.us";
  F.initDataDB({ chat, sender: "111@lid", senderJid: "111@s.whatsapp.net", pushName: "Ana" });
  const client = cliente(chat);
  const m = { chat, isGroup: true, id: "CMD", sender: "111@lid", senderJid: "59899111222@s.whatsapp.net" };
  const ultimo = () => client.salidas.at(-1).contenido.text;

  await Iniciativa.run(m, { client, args: [], isAdmin: false, isOwner: false });
  assert.match(ultimo(), /\*Iniciativa de Claudia\*: apagada/);
  await Iniciativa.run(m, { client, args: ["on"], isAdmin: false, isOwner: false });
  assert.equal(ultimo(), strings.onlyAdmin);
  assert.equal(F.getChat(chat).iniciativa, 0);
  await Iniciativa.run(m, { client, args: ["on"], isAdmin: true, isOwner: false });
  assert.match(ultimo(), /\.iniciativa off lo apaga\./);
  assert.equal(F.getChat(chat).iniciativa, 1);
  assert.ok(F.estadoIniciativa(chat).proximoVistazo > 0);
  await Iniciativa.run(m, { client, args: [], isAdmin: false, isOwner: false });
  assert.match(ultimo(), /prendida\.\n\nHoy: 0 vistazos, 0 mensajes y 0 reacciones por mi cuenta\./);

  // .vistazo prueba asks the AI but sends nothing to the group and changes nothing.
  const ahora = Date.now();
  charlar(chat, CHARLA.map(([quien, texto, haceMin, id]) => [quien, texto, haceMin, `P${id}`]), ahora);
  decisiones.push({ motivo: "para probar", reacciones: [{ mensaje: 1, emoji: "😂" }], accion: "comentar", mensaje: 0, texto: "jaja qué partido" });
  const leido = F.estadoIniciativa(chat).ultimoVistazo;
  const enElGrupo = client.salidas.filter((s) => s.jid === chat).length;
  await OwnerVistazo.run(m, { client, args: ["prueba"] });
  assert.equal(client.salidas.filter((s) => s.jid === chat).length, enElGrupo);
  assert.equal(client.salidas.at(-1).jid, m.senderJid, "el informe va por privado");
  assert.match(ultimo(), /Vistazo de prueba\* en Prueba/);
  assert.match(ultimo(), /habría hecho una reacción y un comentario \(para probar\)/);
  assert.equal(F.estadoIniciativa(chat).ultimoVistazo, leido);

  // .vistazo cita quotes the last message from someone the way a glance would, without the AI.
  await OwnerVistazo.run(m, { client, args: ["cita"] });
  const cita = client.salidas.find((s) => s.contenido.text === "(prueba de cita)");
  assert.equal(cita.quoted.key.id, "PA5");

  await Iniciativa.run(m, { client, args: ["Off."], isAdmin: true, isOwner: false }); // with a sign at the end, too
  assert.equal(F.getChat(chat).iniciativa, 0);
  assert.equal(F.estadoIniciativa(chat).proximoVistazo, 0);
});

// ---------- what the group sees, and what changed while she thought ----------

test(".iniciativa no muestra el motivo de la IA ni los vistazos de prueba", async () => {
  const chat = nuevoGrupo();
  charlar(chat);
  decisiones.push({ motivo: "Beto se hace el gracioso", reacciones: [{ mensaje: 4, emoji: "😂" }], accion: "nada", mensaje: 0, texto: "" });
  const client = cliente(chat);
  const m = { chat, isGroup: true, id: "CMD", sender: "111@lid", senderJid: "59899111222@s.whatsapp.net" };
  const estado = async () => {
    await Iniciativa.run(m, { client, args: [], isAdmin: false, isOwner: false });
    return client.salidas.at(-1).contenido.text;
  };

  const informe = await V.hacerVistazo(client, chat, { ahora: AHORA });
  assert.match(informe.resumen, /\(Beto se hace el gracioso\)/, "el log y .vistazo lo siguen teniendo");
  assert.match(await estado(), /Último vistazo, hace .*: leí 5 mensajes de 3 personas → una reacción\n/);
  assert.doesNotMatch(await estado(), /gracioso/);

  // A test glance (what .vistazo prueba runs) goes to the owner only.
  charlar(chat, [["Ana", "¿y el domingo?", 0, "A7"]], AHORA + MIN);
  decisiones.push({ motivo: "para probar", reacciones: [{ mensaje: 1, emoji: "👀" }], accion: "nada", mensaje: 0, texto: "" });
  const prueba = await V.hacerVistazo(client, chat, { ahora: AHORA + 2 * MIN, forzado: true, prueba: true });
  assert.match(prueba.resumen, /habría hecho una reacción \(para probar\)/);
  assert.equal(decisiones.length, 0);
  assert.doesNotMatch(await estado(), /habría hecho|para probar/);
});

test("vistazo: si la apagan mientras piensa, tampoco reacciona", async () => {
  const chat = nuevoGrupo();
  charlar(chat);
  decisiones.push(() => {
    V.desactivarIniciativa(chat);
    return { motivo: "x", reacciones: [{ mensaje: 4, emoji: "😂" }], accion: "comentar", mensaje: 0, texto: "qué partido" };
  });
  const client = cliente(chat);
  const informe = await V.hacerVistazo(client, chat, { ahora: AHORA });
  assert.equal(client.salidas.length, 0);
  assert.equal(informe.retenido, true);
  assert.deepEqual(F.intervencionesDesde(chat, 0), []);
});

// .banchat and .modoadmin were looked at only before asking the AI: put while she thought, she reacted and commented
// anyway.
for (const [cambio, valor] of [
  ["isBanned", ".banchat"],
  ["adminMode", ".modoadmin"],
]) {
  test(`vistazo: si le ponen ${valor} mientras piensa, no reacciona ni comenta`, async () => {
    const chat = nuevoGrupo();
    charlar(chat);
    decisiones.push(() => {
      F.updateChat(chat, { [cambio]: 1 });
      return { motivo: "x", reacciones: [{ mensaje: 4, emoji: "😂" }], accion: "comentar", mensaje: 0, texto: "qué partido" };
    });
    const client = cliente(chat);
    const informe = await V.hacerVistazo(client, chat, { ahora: AHORA });
    assert.equal(client.salidas.length, 0);
    assert.equal(informe.retenido, true);
    assert.deepEqual(F.intervencionesDesde(chat, 0), []);
  });
}

test("vistazo: si contestó en la charla recién, igual puede reaccionar", async () => {
  const chat = nuevoGrupo();
  charlar(chat);
  decisiones.push({ motivo: "x", reacciones: [{ mensaje: 4, emoji: "😂" }], accion: "nada", mensaje: 0, texto: "" });
  ritmoDeClaudia.set(chat, Date.now());
  const client = cliente(chat);
  await V.hacerVistazo(client, chat, { ahora: AHORA });
  assert.equal(client.salidas.length, 1);
});

test("vistazo: a un audio le reacciona pero no lo cita", async () => {
  const chat = nuevoGrupo();
  charlar(chat);
  C.recordarMensaje(chat, "Carla", "🎤 (audio) cuenta que se le rompió el auto", false, { id: "AUD", usuario: "Carla@lid", participant: "Carla@lid", fecha: AHORA - MIN, esAudio: true });
  decisiones.push({ motivo: "x", reacciones: [{ mensaje: 6, emoji: "😢" }], accion: "responder", mensaje: 6, texto: "uh, qué garrón" });
  const client = cliente(chat);
  const informe = await V.hacerVistazo(client, chat, { ahora: AHORA });
  assert.match(ultimoPrompt(), /Los audios \(🎤\) no se pueden citar/);
  assert.deepEqual(client.salidas.map((s) => s.contenido.react?.key.id ?? s.contenido.text), ["AUD"]);
  assert.equal(informe.decision.accion, "nada");
});

// What isn't text is in what she reads, by its mark (lib/adjuntos.js, lib/hilo.js): a photo, a sticker by what the AI
// saw in it, whom each message answers. She reacts or answers only to what she can read, and quotes only text.
test("vistazo: ve las fotos y los stickers por su marca, reacciona a lo que puede leer y no cita un adjunto", async () => {
  const H = await import("../lib/hilo.js");
  const chat = nuevoGrupo();
  charlar(chat);
  const SHA_GATO = "a".repeat(64);
  const de = (quien, id, haceMin, extra = {}) => ({ id, usuario: `${quien}@lid`, participant: `${quien}@lid`, fecha: AHORA - haceMin * MIN, comando: false, ...extra });
  C.recordarMensaje(chat, "Carla", "📷 (foto)", false, de("Carla", "F1", 9));
  C.recordarMensaje(chat, "Carla", "📷 (foto)", false, de("Carla", "F2", 8.9));
  C.recordarMensaje(chat, "Carla", "📷 (foto) el asado de ayer", false, de("Carla", "F3", 8));
  C.recordarMensaje(chat, "Beto", "💟 (sticker)", false, de("Beto", "ST1", 7, { sha: SHA_GATO, citaId: "F3", citaA: "Carla" }));
  C.recordarMensaje(chat, "Beto", "💟 (sticker)", false, de("Beto", "ST2", 6, { sha: "b".repeat(64) }));
  C.recordarMensaje(chat, "Ana", ".ruleta 100 rojo", false, de("Ana", "CMD", 5, { comando: true }));
  C.recordarMensaje(chat, "Claudia", "🎡 salió el 14 rojo", true, { id: "AUTO", fecha: AHORA - 5 * MIN + 1000, comando: true, citaId: "CMD" });
  const real = H._dep.descripcion;
  H._dep.descripcion = (sha) => (sha === SHA_GATO ? "gato llorando, para tristeza exagerada" : null);
  try {
    decisiones.push({ motivo: "x", reacciones: [{ mensaje: 6, emoji: "😂" }, { mensaje: 8, emoji: "👀" }], accion: "responder", mensaje: 5, texto: "qué pinta ese asado" });
    const client = cliente(chat);
    const informe = await V.hacerVistazo(client, chat, { ahora: AHORA });
    const leido = ultimoPrompt().match(/Lo que te perdiste[^\n]*\n([\s\S]*?)\n\n/)[1].split("\n");
    assert.deepEqual(leido, [
      "[1] Ana (hace 20 min): che, ¿vieron el partido de anoche?",
      "[2] Beto (hace 18 min): sí, un desastre el arbitraje",
      "[3] Carla (hace 15 min): yo me dormí en el primer tiempo",
      "[4] Ana (hace 10 min): jaja típico de Carla",
      "- Carla (hace 9 min): 📷 (2 fotos)",
      "[5] Carla (hace 8 min): 📷 (foto) el asado de ayer",
      "[6] Beto (hace 7 min, respondiendo a Carla): 💟 (sticker: gato llorando, para tristeza exagerada)",
      "- Beto (hace 6 min): 💟 (sticker)",
      "[7] Beto (hace 2 min): el domingo hay otro, ¿lo vemos juntos?",
    ], "lo que no puede leer va sin número, y lo que mandó el bot por un comando no va");
    assert.ok(ultimoPrompt().includes(`\n\n(${H.LEYENDA_ADJUNTOS})\n\n`), "con qué es una marca");
    assert.match(ultimoPrompt(), /Los audios \(🎤\) no se pueden citar, ni las fotos, los videos, los stickers o los archivos/);
    assert.deepEqual(client.salidas.map((s) => s.contenido.react?.key.id ?? s.contenido.text), ["ST1"], "al sticker que leyó le reacciona; a la foto con pie no la cita");
    assert.equal(informe.decision.accion, "nada");
    assert.equal(informe.leidos, 7, "cuenta lo que pudo leer");
  } finally {
    H._dep.descripcion = real;
  }
  // Without anything it explains, the prompt carries no legend, as before.
  const sinNada = nuevoGrupo();
  charlar(sinNada);
  decisiones.push({ motivo: "x", reacciones: [], accion: "nada", mensaje: 0, texto: "" });
  await V.hacerVistazo(cliente(sinNada), sinNada, { ahora: AHORA });
  assert.equal(ultimoPrompt().includes(H.LEYENDA_ADJUNTOS), false);
});

// Photos with nothing said aren't conversation to her tact, as they weren't when they left no trace at all.
test("vistazo: si lo único nuevo son fotos sin nada dicho, no gasta una llamada", async () => {
  const chat = nuevoGrupo();
  for (let i = 0; i < 6; i++) C.recordarMensaje(chat, "Ana", "📷 (foto)", false, { id: `SOLA${i}`, usuario: "Ana@lid", participant: "Ana@lid", fecha: AHORA - (10 - i) * MIN, comando: false });
  const antes = consultas;
  const informe = await V.hacerVistazo(cliente(chat), chat, { ahora: AHORA });
  assert.equal(consultas, antes);
  assert.equal(informe.tacto, "no hay nada nuevo");
  assert.equal(informe.leidos, 0);
});

// Her own comment goes out through the same sendMessage as everything (lib/envios.js keeps what the bot sends as its
// machinery): it stays in her memory once, as her chat.
test("vistazo: lo que comenta queda en su memoria como charla suya, una sola vez", async () => {
  const chat = nuevoGrupo();
  charlar(chat);
  decisiones.push({ motivo: "me prendo", reacciones: [], accion: "responder", mensaje: 5, texto: "yo me prendo" });
  const client = cliente(chat);
  E.envolverEnvios(client);
  client.sendText = (jid, text, quoted) => client.sendMessage(jid, { text }, quoted ? { quoted } : {});
  await V.hacerVistazo(client, chat, { ahora: AHORA });
  const suyas = C.mensajesRecientes(chat, 0).filter((e) => e.esBot);
  assert.deepEqual(suyas.map((e) => [e.texto, e.comando, e.citaId, e.id]), [["yo me prendo", false, "A5", "BOT1"]]);
  const { fueComando } = await import("../lib/comandos.js");
  assert.equal(fueComando(suyas[0]), false, ".resumen y el vistazo siguiente la leen como charla");
});

// .vistazo cita quotes the last message the way a glance would: one a glance can quote, so not a photo, which is kept
// as its mark. .vistazo reaccion takes the photo: a reaction needs only its key.
test(".vistazo cita: cita lo último que un vistazo puede citar, no una foto", async () => {
  const chat = nuevoGrupo();
  charlar(chat);
  C.recordarMensaje(chat, "Carla", "📷 (foto) mirá esto", false, { id: "FOTO", usuario: "Carla@lid", participant: "Carla@lid", fecha: AHORA - MIN / 2, comando: false });
  const client = cliente(chat);
  const pedir = (opcion) => OwnerVistazo.run({ chat, isGroup: true, sender: "100@lid", senderJid: "59899100100@s.whatsapp.net", id: "PIDE" }, { client, args: [opcion], isOwner: true });
  await pedir("cita");
  assert.deepEqual(client.salidas[0].quoted, { key: { remoteJid: chat, fromMe: false, id: "A5", participant: "Beto@lid" }, message: { conversation: "el domingo hay otro, ¿lo vemos juntos?" } });
  assert.match(client.salidas[1].contenido.text, /Cita de prueba sobre el mensaje A5 de Beto/);
  await pedir("reaccion");
  assert.equal(client.salidas[2].contenido.react.key.id, "FOTO");
});

test("ambiente: un mensaje que arranca con una mención no es un comando", async () => {
  const chat = nuevoGrupo();
  const fila = F.getChat(chat);
  F.registrarIntervencion({ chat, fecha: AHORA - 5 * MIN, tipo: "comentario", mensajeId: "BOTM1", texto: "uno" });
  await Hook.before({ chat, isGroup: true, message: {}, sender: "222@lid", mtype: "conversation", text: "@59899123456 jaja tal cual", quoted: { fromMe: true, id: "BOTM1" }, _llegada: AHORA }, { chat: fila });
  assert.equal(F.intervencionesDesde(chat, 0)[0].respondida, 1, "citarla arrancando con una mención le contesta");

  charlar(chat, [...CHARLA, ["Beto", "@59899111222 vení que te cuento", 1, "A6"]]);
  decisiones.push({ motivo: "x", reacciones: [], accion: "nada", mensaje: 0, texto: "" });
  await V.hacerVistazo(cliente(chat), chat, { ahora: AHORA });
  assert.match(ultimoPrompt(), /\[6\] Beto \(hace 1 min\): @59899111222 vení que te cuento/, "y lo lee");
});

// The memory keeps the mentions as names, and whether a message is a command is marked as it comes (fueComando): by its
// text, "@Sol ¿venís?" read as "@" and the command .sol. The glances go by the mark, and so does .vistazo reaccion,
// which skipped anything that started with a prefix.
test("vistazos: lo que le dicen a Sol entra y un comando no, por la marca de la memoria", async () => {
  const chat = nuevoGrupo();
  const pluginsReales = cargados.plugins;
  cargados.plugins = { ...(pluginsReales || {}), "aero.js": { cmd: ["sol"] } };
  try {
    C.recordarMensaje(chat, "Ana", "@Sol ¿venís al cumple?", false, { id: "SOL1", usuario: "Ana@lid", participant: "Ana@lid", fecha: AHORA - 2 * MIN, comando: false });
    C.recordarMensaje(chat, "Beto", ".sol montevideo", false, { id: "SOL2", usuario: "Beto@lid", participant: "Beto@lid", fecha: AHORA - MIN, comando: true });
    assert.deepEqual(V.leerLoNuevo(chat, F.estadoIniciativa(chat), AHORA).nuevos.map((e) => e.id), ["SOL1"]);
    const client = cliente(chat);
    await OwnerVistazo.run({ chat, isGroup: true, sender: "100@lid", senderJid: "59899100100@s.whatsapp.net", id: "SOL3" }, { client, args: ["reaccion"], isOwner: true });
    assert.match(client.salidas.at(-1).contenido.text, /mensaje SOL1 de Ana/);
  } finally {
    cargados.plugins = pluginsReales;
  }
});

test("comandos: .vistazo es para admins, con un vistazo cada tanto; el owner no tiene límite", async () => {
  const chat = nuevoGrupo();
  const client = cliente(chat);
  const m = { chat, isGroup: true, id: "CMD", sender: "333@lid", senderJid: "59899333333@s.whatsapp.net" };
  const alGrupo = () => client.salidas.filter((s) => s.jid === chat).at(-1)?.contenido.text;
  assert.equal(OwnerVistazo.onlyAdmin, true);
  assert.equal(OwnerVistazo.onlyOwner, undefined);

  await OwnerVistazo.run(m, { client, args: ["prueba"], isOwner: false });
  assert.equal(client.salidas.at(-1).jid, m.senderJid, "el informe le llega al admin por privado");
  await OwnerVistazo.run(m, { client, args: ["prueba"], isOwner: false });
  assert.match(alGrupo(), /Recién miré el grupo; esperá (9|10) min para pedir otro vistazo\./);
  // saving the plugin's file doesn't hand out another glance: the wait is kept in lib/estado-de-plugins.js
  const pluginsAntes = cargados.plugins;
  const logReal = console.log;
  cargados.plugins = {};
  console.log = () => {};
  try {
    const { recargarPlugin } = await import("../load-functions.js");
    await recargarPlugin("owner-vistazo.js", "change", `${new URL("../plugins/", import.meta.url).pathname}`);
    assert.notEqual(cargados.plugins["owner-vistazo"], OwnerVistazo, "un módulo nuevo, como al guardar el archivo");
    const yaSalidas = client.salidas.length;
    await cargados.plugins["owner-vistazo"].run(m, { client, args: ["prueba"], isOwner: false });
    // its answer, to the group: the wait, and no report to the admin's private chat
    assert.deepEqual([client.salidas.length, client.salidas.at(-1).jid], [yaSalidas + 1, chat]);
    assert.match(client.salidas.at(-1).contenido.text, /Recién miré el grupo; esperá (9|10) min para pedir otro vistazo\./);
  } finally {
    cargados.plugins = pluginsAntes;
    console.log = logReal;
  }
  const antes = client.salidas.length;
  await OwnerVistazo.run(m, { client, args: ["prueba"], isOwner: true });
  assert.equal(client.salidas.length, antes + 1);
  assert.equal(client.salidas.at(-1).jid, m.senderJid);
});

// The glances' timer starts once, however many times iniciarVistazos is called (lib/tareas-programadas.js calls it at
// startup): a second one would glance twice as often.
test("vistazos: el timer arranca una sola vez", () => {
  const intervaloReal = globalThis.setInterval;
  let arrancados = 0;
  globalThis.setInterval = () => (arrancados++, { unref() {} });
  try {
    V.iniciarVistazos();
    V.iniciarVistazos();
  } finally {
    globalThis.setInterval = intervaloReal;
  }
  assert.equal(arrancados, 1);
});

// ---------- how it went ----------
// What someone had told her was to happen on a day, come and gone (lib/memoria-persona.js): in a glance she may answer
// one of their messages asking how it went, once; and their writing brings the glance forward. AHORA is Thursday 24.

const DIA = 24 * HORA;
const NADA = { motivo: "nada", reacciones: [], accion: "nada" };
const YA_PASO = /\n\nDe quienes escribieron, hay algo que te habían contado que les iba a pasar, que ya pasó, y no sabés cómo les fue: Ana: "rinde física el miércoles" \(fue ayer\)\. Si viene al caso, podés responder un mensaje suyo preguntándole cómo le fue \(no es una pregunta de relleno: te lo había contado\), una sola vez y sin insistir; si en la charla ya se contó cómo le fue, o algo dice que cambió, no\.\n\n/;
// What Ana had told her on Monday was to happen on Wednesday, in that group.
function conAlgoQuePaso(chat) {
  F.initDataDB({ chat, sender: "Ana@lid", senderJid: "", pushName: "Ana" });
  assert.ok(MP.anotarDe("Ana@lid", chat, "rinde física el miércoles", AHORA - 3 * DIA, "2026-09-23"));
}
const preguntado = (chat) => MP.recuerdosDe("Ana@lid", chat)[0].preguntado;

test("vistazo: a quien escribió y le había contado algo que ya pasó, le puede responder preguntándole cómo le fue, y con eso tuvo su vez", async () => {
  const chat = nuevoGrupo();
  charlar(chat);
  conAlgoQuePaso(chat);
  decisiones.push({ motivo: "le pregunto por el examen", reacciones: [], accion: "responder", mensaje: 4, texto: "¿y? ¿cómo te fue en física?" });
  const client = cliente(chat);
  await V.hacerVistazo(client, chat, { ahora: AHORA });
  assert.match(ultimoPrompt(), YA_PASO);
  assert.equal(client.salidas.at(-1).quoted.key.id, "A4", "le responde a Ana");
  assert.equal(preguntado(chat), true);
});

test("vistazo: si no le responde a esa persona no queda preguntado, y otro vistazo no se lo vuelve a ofrecer ni se adelanta por eso", async () => {
  const chat = nuevoGrupo();
  charlar(chat);
  conAlgoQuePaso(chat);
  decisiones.push({ motivo: "me prendo", reacciones: [], accion: "responder", mensaje: 5, texto: "yo me prendo el domingo" });
  await V.hacerVistazo(cliente(chat), chat, { ahora: AHORA });
  assert.match(ultimoPrompt(), YA_PASO);
  assert.equal(preguntado(chat), undefined, "le respondió a Beto: lo de Ana queda para cuando ella le hable");

  // She lets it go by; an hour later Ana and the rest write again, and she may write: it isn't offered again.
  const otro = nuevoGrupo();
  charlar(otro);
  conAlgoQuePaso(otro);
  decisiones.push(NADA);
  await V.hacerVistazo(cliente(otro), otro, { ahora: AHORA });
  assert.match(ultimoPrompt(), YA_PASO);
  const despues = AHORA + HORA;
  charlar(
    otro,
    CHARLA.map(([quien, texto, haceMin, id]) => [quien, texto, haceMin, `${id}b`]),
    despues,
  );
  decisiones.push(NADA);
  await V.hacerVistazo(cliente(otro), otro, { ahora: despues });
  assert.deepEqual(ultimoEsquema().properties.accion.enum, ["nada", "responder", "comentar"], "puede escribir");
  assert.doesNotMatch(ultimoPrompt(), /no sabés cómo les fue/);
  assert.equal(preguntado(otro), undefined);
  // Her writing, past the gap after that glance and with the next one hours away, doesn't bring one forward either.
  F.guardarEstadoIniciativa(otro, { proximoVistazo: despues + 5 * HORA });
  assert.equal(V.anotarSeguimiento(otro, "Ana@lid", despues + HORA), false);
  assert.equal(F.estadoIniciativa(otro).proximoVistazo, despues + 5 * HORA);
});

test("vistazo: con un solo mensaje nuevo no se mete, salvo que sea de alguien a quien preguntarle cómo le fue", async () => {
  const solo = nuevoGrupo();
  charlar(solo, [["Ana", "buenas genteee", 3, "B1"]]);
  decisiones.push(NADA);
  await V.hacerVistazo(cliente(solo), solo, { ahora: AHORA });
  assert.deepEqual(ultimoEsquema().properties.accion.enum, ["nada"]);

  const chat = nuevoGrupo();
  charlar(chat, [["Ana", "buenas genteee", 3, "B2"]]);
  conAlgoQuePaso(chat);
  decisiones.push({ motivo: "le pregunto", reacciones: [], accion: "responder", mensaje: 1, texto: "¡Epa! ¿Cómo te fue en física al final?" });
  const client = cliente(chat);
  await V.hacerVistazo(client, chat, { ahora: AHORA });
  assert.deepEqual(ultimoEsquema().properties.accion.enum, ["nada", "responder", "comentar"]);
  assert.match(ultimoPrompt(), YA_PASO);
  assert.equal(client.salidas.at(-1).contenido.text, "¡Epa! ¿Cómo te fue en física al final?");
  assert.equal(preguntado(chat), true);
});

test("vistazo: si no puede escribir, o el mensaje de esa persona es de hace rato, no se lo ofrece, y queda para un vistazo en que pueda", async () => {
  // The group went quiet forty minutes ago: she may react, not write.
  const chat = nuevoGrupo();
  F.guardarEstadoIniciativa(chat, { ultimoVistazo: AHORA - 2 * HORA });
  charlar(
    chat,
    CHARLA.map(([quien, texto, haceMin, id]) => [quien, texto, haceMin + 40, id]),
  );
  conAlgoQuePaso(chat);
  decisiones.push(NADA);
  await V.hacerVistazo(cliente(chat), chat, { ahora: AHORA });
  assert.deepEqual(ultimoEsquema().properties.accion.enum, ["nada"]);
  assert.doesNotMatch(ultimoPrompt(), /no sabés cómo les fue/, "sin poder escribir, no hay cómo preguntarle");
  const despues = AHORA + 20 * MIN;
  charlar(chat, [["Ana", "¿y el domingo a qué hora?", 1, "D1"]], despues);
  decisiones.push(NADA);
  await V.hacerVistazo(cliente(chat), chat, { ahora: despues });
  assert.match(ultimoPrompt(), YA_PASO);

  // Ana's message is from seven hours back: too old to answer, so there's no asking her.
  const viejo = nuevoGrupo();
  F.guardarEstadoIniciativa(viejo, { ultimoVistazo: AHORA - 8 * HORA });
  charlar(viejo, [["Ana", "me voy a dormir", 7 * 60, "V1"], ...CHARLA.filter(([quien]) => quien !== "Ana")]);
  conAlgoQuePaso(viejo);
  decisiones.push(NADA);
  await V.hacerVistazo(cliente(viejo), viejo, { ahora: AHORA });
  assert.doesNotMatch(ultimoPrompt(), /no sabés cómo les fue/);

  // Ana only sent a voice note: a glance can't quote one, so there's no answering her.
  const audio = nuevoGrupo();
  charlar(audio, CHARLA.filter(([quien]) => quien !== "Ana"));
  C.recordarMensaje(audio, "Ana", "cuenta que llegó bien de viaje", false, { id: "AU1", usuario: "Ana@lid", participant: "Ana@lid", fecha: AHORA - MIN, esAudio: true });
  conAlgoQuePaso(audio);
  decisiones.push(NADA);
  await V.hacerVistazo(cliente(audio), audio, { ahora: AHORA });
  assert.match(ultimoPrompt(), /cuenta que llegó bien de viaje/, "lo lee");
  assert.doesNotMatch(ultimoPrompt(), /no sabés cómo les fue/);
});

test("vistazo de prueba: se lo muestra, pero no lo da por ofrecido ni por preguntado", async () => {
  const chat = nuevoGrupo();
  charlar(chat);
  conAlgoQuePaso(chat);
  decisiones.push({ motivo: "le pregunto", reacciones: [], accion: "responder", mensaje: 4, texto: "¿cómo te fue en física?" });
  await V.hacerVistazo(cliente(chat), chat, { ahora: AHORA, prueba: true });
  assert.match(ultimoPrompt(), YA_PASO);
  assert.equal(preguntado(chat), undefined);
  decisiones.push(NADA);
  await V.hacerVistazo(cliente(chat), chat, { ahora: AHORA });
  assert.match(ultimoPrompt(), YA_PASO, "el de verdad se lo ofrece");
});

test("ambiente: quien tenía algo que ya pasó y escribe adelanta el vistazo unos minutos, una vez; si le habla a ella, no", async () => {
  const chat = nuevoGrupo();
  F.guardarEstadoIniciativa(chat, { ultimoVistazo: AHORA - HORA, proximoVistazo: AHORA + 2 * HORA });
  conAlgoQuePaso(chat);
  const fila = F.getChat(chat);
  const base = { chat, isGroup: true, message: {}, sender: "Ana@lid", mtype: "conversation", _llegada: AHORA };
  V._dep.random = () => 0;
  try {
    assert.equal(V.anotarSeguimiento(chat, "Beto@lid", AHORA), false, "Beto no tiene nada");
    await Hook.before({ ...base, text: "claudia, ¿viste el partido?" }, { chat: fila });
    await Hook.before({ ...base, text: "jaja", quoted: { fromMe: true } }, { chat: fila });
    assert.equal(F.estadoIniciativa(chat).proximoVistazo, AHORA + 2 * HORA, "a ella le contesta la charla, y le pregunta ahí");
    await Hook.before({ ...base, text: "buenas genteee" }, { chat: fila });
    const e = F.estadoIniciativa(chat);
    assert.deepEqual([e.proximoVistazo, e.motivoProximo], [AHORA + 2 * MIN, "seguimiento"]);
    assert.equal(V.anotarSeguimiento(chat, "Ana@lid", AHORA + MIN), false, "ya viene uno antes");
  } finally {
    V._dep.random = () => 0.5;
  }
});
