import { test, before } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { createHash } from "node:crypto";
import { prepararBase, ultimoEnviado } from "./helpers.mjs";
import { conexion } from "../lib/conexion.js";

// What the bot sends: the pace every send goes through (lib/ritmo.js) and the count of what went out (lib/envios.js).
// Claudia was blocked by WhatsApp for volume, and the pace used to apply only to sendText: the roulette, reactions and
// every direct sendMessage went out without waiting. The queue's minimum is lowered so the tests run in milliseconds.

let F, R, E, A;
before(async () => {
  ({ F } = await prepararBase("envios"));
  R = await import("../lib/ritmo.js");
  E = await import("../lib/envios.js");
  A = await import("../lib/actividad.js");
  R.RITMO.MIN_ENTRE_MENSAJES_MS = 40;
  // What turns Baileys' message into the bot's m, once: a second time it can't redefine what the first one did.
  (await import("../lib/wa-socket.js")).serialize();
});

// A client whose sendMessage (what Baileys provides) writes down what went out, with the options Baileys got, and
// when. Wrapped the way lib/wa-socket.js wraps the real one.
function clienteEnvuelto({ falla = null } = {}) {
  const salidas = [];
  const client = {
    sendMessage: async (jid, contenido, opciones) => {
      if (falla && falla(jid, contenido)) throw new Error("WhatsApp dijo que no");
      salidas.push({ jid, contenido, opciones, cuando: Date.now() });
      return { key: { id: `MSG${salidas.length}` } };
    },
  };
  E.envolverEnvios(client);
  return { client, salidas };
}
const hoy = () => A.claveDia();
const contados = (chat) => Object.fromEntries(F.enviosBotPorTipo(chat, [hoy()]).map((r) => [r.tipo, r.total]));
// Several turns asked for at once, with the clock still while they're asked for: each one takes its turn from Date.now,
// and under load (the whole suite at once) the asking itself took 20 ms or more, so a turn that shouldn't fit did.
function aLaVez(pedir) {
  const ahoraReal = Date.now;
  const quieto = ahoraReal();
  Date.now = () => quieto;
  try {
    return pedir();
  } finally {
    Date.now = ahoraReal;
  }
}

// ---------- the queue ----------

test("ritmo: dos mensajes al mismo chat se separan, y otro chat no espera", async () => {
  const esperas = await Promise.all(aLaVez(() => [R.esperarTurno("fila1@g.us"), R.esperarTurno("fila1@g.us"), R.esperarTurno("otro1@g.us")]));
  assert.equal(esperas[0], 0);
  assert.ok(esperas[1] >= 35, `el segundo espera su turno (esperó ${esperas[1]} ms)`);
  assert.equal(esperas[2], 0, "otro chat no espera al primero");
});

test("ritmo: una cola larga sale tarde pero espaciada, sin ráfaga", async (t) => {
  // The wait used to stop at 25 s, and everything further off went out at that moment: 30 messages at once came out
  // 17 spaced and 13 together. With the clock mocked, the real spacing runs without waiting for it.
  const minimo = R.RITMO.MIN_ENTRE_MENSAJES_MS;
  R.RITMO.MIN_ENTRE_MENSAJES_MS = 1500;
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
  try {
    const salidas = [];
    const turnos = Array.from({ length: 30 }, () => R.esperarTurno("larga@g.us").then(() => salidas.push(Date.now())));
    const soltar = () => new Promise((r) => setImmediate(r));
    await soltar(); // the first one goes right away
    for (let i = 0; i < 1000 && salidas.length < 30; i++) {
      t.mock.timers.tick(100);
      await soltar();
    }
    await Promise.all(turnos);
    const huecos = salidas.slice(1).map((s, i) => s - salidas[i]);
    assert.ok(Math.min(...huecos) >= 1500, `salieron más juntas que el mínimo: ${huecos.join(", ")} ms`);
    assert.equal(salidas.at(-1) - salidas[0], 29 * 1500, "la última sale a los 43,5 s");
  } finally {
    t.mock.timers.reset();
    R.RITMO.MIN_ENTRE_MENSAJES_MS = minimo;
  }
});

test("ritmo: las reacciones tienen su propia fila y se descartan si el turno queda lejos", async () => {
  const chat = "fila2@g.us";
  // A burst of five with a 100 ms limit: turns at 0, 40 and 80 ms fit; the next ones would wait too long.
  const esperas = await Promise.all(aLaVez(() => [1, 2, 3, 4, 5].map(() => R.esperarTurno(chat, { fila: "reacciones", descartarSiPasa: 100 }))));
  assert.deepEqual(
    esperas.map((e) => e === null),
    [false, false, false, true, true],
    "las que llegarían tarde no se mandan",
  );
  // The messages' queue for that chat is untouched: a message goes out right away.
  assert.equal(await R.esperarTurno(chat), 0, "las reacciones no le reservan turnos a los mensajes");
});

// ---------- the wrapper: every send waits its turn and gets counted ----------

test("envíos: el tipo sale del contenido", () => {
  assert.equal(E.tipoDeEnvio({ text: "hola" }), "texto");
  assert.equal(E.tipoDeEnvio({ text: "" }), "texto", "un hidetag sin texto sigue siendo un mensaje");
  assert.equal(E.tipoDeEnvio({ image: { url: "x.jpg" }, caption: "foto" }), "multimedia");
  assert.equal(E.tipoDeEnvio({ sticker: Buffer.alloc(1) }), "multimedia");
  assert.equal(E.tipoDeEnvio({ react: { text: "🔥", key: {} } }), "reaccion");
  assert.equal(E.tipoDeEnvio({ react: { text: "", key: {} } }), "reaccion", "sacar una reacción también es una");
  assert.equal(E.tipoDeEnvio({ delete: { id: "X" } }), "borrado");
  assert.equal(E.tipoDeEnvio({ poll: { name: "¿?", values: ["a", "b"] } }), "otro");
  // A forward (the anti-delete, the hidetags) is whatever it forwards.
  assert.equal(E.tipoDeEnvio({ forward: { message: { stickerMessage: {} } } }), "multimedia");
  assert.equal(E.tipoDeEnvio({ forward: { message: { conversation: "hola" } } }), "texto");
  assert.equal(E.tipoDeEnvio({ forward: { message: { locationMessage: {} } } }), "otro");
  // An edit wraps any content, text included.
  assert.equal(E.tipoDeEnvio({ text: "corregido", edit: { id: "X" } }), "otro");
  // It runs before every send, so nothing can make it throw.
  for (const raro of [null, undefined, "texto suelto", 42]) assert.equal(E.tipoDeEnvio(raro), "otro");
});

test("envíos: los mensajes esperan su turno, los borrados no, y otro chat no espera al primero", async () => {
  const { client, salidas } = clienteEnvuelto();
  const G1 = "cola1@g.us";
  const antes = Date.now();
  await Promise.all(
    aLaVez(() => [
      client.sendMessage(G1, { text: "uno" }),
      client.sendMessage(G1, { text: "dos" }),
      client.sendMessage(G1, { delete: { id: "SPAM" } }),
      client.sendMessage("cola2@g.us", { text: "en otro grupo" }),
    ]),
  );
  const cuando = (pred) => salidas.find(pred).cuando;
  const posicion = (pred) => salidas.findIndex(pred);
  // "dos" goes out MIN_ENTRE_MENSAJES_MS (40 here) after its turn was asked for, measured from before asking: measured
  // from when "uno" went out, under load (the whole suite at once) "uno" was sometimes noted a few ms late, and the gap
  // came out under 35 ms about once in forty runs.
  const espero = cuando((s) => s.contenido.text === "dos") - antes;
  assert.ok(espero >= 35, `el segundo mensaje esperó su turno (salió a los ${espero} ms)`);
  // By order, not by milliseconds: counting each send writes to SQLite in between, and on a slow disk (GitHub's
  // runners) that alone took more than the 20 ms these used to allow. What matters is that neither waited behind "dos".
  const dos = posicion((s) => s.contenido.text === "dos");
  assert.ok(posicion((s) => s.contenido.delete) < dos, "el borrado salió sin esperar: es moderación");
  assert.ok(posicion((s) => s.jid === "cola2@g.us") < dos, "otro grupo no espera la cola de este");
});

test("envíos: una ráfaga de reacciones se espacia, las tardías no salen y los mensajes no las esperan", async () => {
  const { client, salidas } = clienteEnvuelto();
  const G1 = "trivia@g.us";
  const limiteReal = R.RITMO.REACCION_ESPERA_MAX_MS;
  R.RITMO.REACCION_ESPERA_MAX_MS = 100;
  try {
    const antes = E.reaccionesDescartadas();
    // Ten wrong answers in a busy trivia, and the bot's "¡correcto!" in the middle of them.
    const [reacciones, correcto] = aLaVez(() => [Array.from({ length: 10 }, (_, i) => client.sendMessage(G1, { react: { text: "❌", key: { id: `R${i}` } } })), client.sendMessage(G1, { text: "¡correcto!" })]);
    const resultados = await Promise.all(reacciones);
    await correcto;

    assert.equal(resultados.filter((r) => r === undefined).length, 7, "entran las de 0, 40 y 80 ms; las demás llegarían tarde");
    assert.equal(E.reaccionesDescartadas() - antes, 7);
    // By order, not by milliseconds (see the test above): it went out before the burst's second reaction, 40 ms in.
    const segundaReaccion = salidas.filter((s) => s.contenido.react)[1];
    assert.ok(salidas.findIndex((s) => s.contenido.text === "¡correcto!") < salidas.indexOf(segundaReaccion), "el mensaje no esperó detrás de las reacciones");
    assert.deepEqual(contados(G1), { reaccion: 3, texto: 1 }, "solo cuenta lo que salió");
  } finally {
    R.RITMO.REACCION_ESPERA_MAX_MS = limiteReal;
  }
});

// Whoever sends a reaction may ask for another turn (opciones.turno, turnoDeReaccion in lib/envios.js), and Baileys
// never sees it: the messages' turn, where nothing is dropped, for one that goes with a message (the trivia's ✅ with its
// announcement); a shorter wait for one worth less (its 🙅); and a last check, once its turn comes, for one that may
// have stopped meaning anything meanwhile (the ❌ of a round already closed).
test("envíos: una reacción puede pedir otro turno: el de los mensajes, una espera más corta o seguir vigente", async () => {
  const { client, salidas } = clienteEnvuelto();
  const reaccion = (chat, text, id, opciones) => client.sendMessage(chat, { react: { text, key: { id } } }, opciones);
  const limiteReal = R.RITMO.REACCION_ESPERA_MAX_MS;
  R.RITMO.REACCION_ESPERA_MAX_MS = 100;
  try {
    const antes = E.reaccionesDescartadas();
    // With the reactions' queue full (turns at 0, 40 and 80 ms; a fourth would wait 120), the ✅ goes all the same, in
    // the messages' turn: after the announcement asked for with it, and as far from it as two messages.
    const LLENA = "turno-mensajes@g.us";
    const opcionesGana = { turno: { fila: "mensajes" }, ephemeralExpiration: 86400 };
    const pedidoEn = Date.now();
    const pedidas = aLaVez(() => [
      ...[1, 2, 3, 4].map((i) => reaccion(LLENA, "❌", `M${i}`)),
      client.sendMessage(LLENA, { text: "✅ ¡Acertó!" }),
      reaccion(LLENA, "✅", "GANA", opcionesGana),
    ]);
    const resultados = await Promise.all(pedidas);
    assert.deepEqual(
      resultados.map((r) => r !== undefined),
      [true, true, true, false, true, true],
      "las tres primeras ❌ entran; la cuarta llegaría tarde; el ✅ sale igual",
    );
    // Measured from before asking, and by order, not from when the announcement went out (see the queue's test above).
    const gana = salidas.find((s) => s.contenido.react?.key?.id === "GANA");
    assert.ok(salidas.findIndex((s) => s.contenido.text === "✅ ¡Acertó!") < salidas.indexOf(gana), "el ✅ sale detrás del anuncio");
    assert.ok(gana.cuando - pedidoEn >= 35, `y espera su turno de mensaje (salió a los ${gana.cuando - pedidoEn} ms)`);
    // The turn is the wrapper's: Baileys gets the rest of the options, and the caller's own are left as they were.
    assert.deepEqual(gana.opciones, { ephemeralExpiration: 86400 });
    assert.deepEqual(opcionesGana.turno, { fila: "mensajes" });

    // A 🙅 that may not wait: with the queue taken it doesn't go out; with it free, it goes.
    const CORTA = "turno-corta@g.us";
    const [primera, segundoIntento] = await Promise.all(aLaVez(() => [reaccion(CORTA, "❌", "C1"), reaccion(CORTA, "🙅", "C2", { turno: { descartarSiPasa: 0 } })]));
    assert.deepEqual([primera !== undefined, segundoIntento], [true, undefined], "con la fila ocupada, el 🙅 no espera");
    assert.ok(await reaccion("turno-libre@g.us", "🙅", "L1", { turno: { descartarSiPasa: 0 } }), "con la fila libre, sale");

    // Whether it still means anything is asked when its turn comes, not when it's asked for.
    const VIGENTE = "turno-vigente@g.us";
    let abierta = true;
    const turno = { vigente: () => abierta };
    const [v1, v2] = aLaVez(() => [reaccion(VIGENTE, "❌", "V1", { turno }), reaccion(VIGENTE, "❌", "V2", { turno })]);
    assert.ok(await v1, "vigente cuando le tocó, salió");
    abierta = false; // the round closed while the second one waited its turn
    assert.equal(await v2, undefined, "ya no, cuando le tocó: no salió");
    assert.equal(E.reaccionesDescartadas() - antes, 3, "la ❌ tardía, el 🙅 y la que dejó de valer");
  } finally {
    R.RITMO.REACCION_ESPERA_MAX_MS = limiteReal;
  }
});

// The trivia on all this (plugins/_trivia.js), through the real message (lib/wa-socket.js). Before, every reaction took
// its turn in the reactions' queue: a second try's 🙅 took the turn of someone else's answer, the ❌ still waiting went
// out after the announcement, and the ✅ of whoever got it right came last, seconds late, or was dropped.
test("envíos y trivia: en una ronda movida el ✅ sale con el anuncio, el 🙅 no le quita el turno a nadie y lo que esperaba de la ronda cerrada no sale", async () => {
  const { smsg } = await import("../lib/wa-socket.js");
  const Tr = await import("../lib/trivia.js");
  const hook = (await import("../plugins/_trivia.js")).default;
  const { client, salidas } = clienteEnvuelto();
  client.user = { lid: "bot@lid", id: "bot@s.whatsapp.net", jid: "bot@s.whatsapp.net" };
  const chat = "trivia-movida@g.us";
  // Turns 200 ms apart, and a reaction may wait 300 at most: what's said here of each turn holds under load too.
  const [entreReal, limiteReal] = [R.RITMO.MIN_ENTRE_MENSAJES_MS, R.RITMO.REACCION_ESPERA_MAX_MS];
  Object.assign(R.RITMO, { MIN_ENTRE_MENSAJES_MS: 200, REACCION_ESPERA_MAX_MS: 300 });
  let n = 0;
  const contesta = (quien, texto) => {
    const m = smsg(client, { key: { remoteJid: chat, fromMe: false, id: `RESP${++n}`, participant: `${quien}@lid` }, message: { conversation: texto } });
    hook.before(m, { client });
    return m.key.id;
  };
  const dormir = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  try {
    const pregunta = { pregunta: "¿Capital de Japón?", opciones: ["Osaka", "Kioto", "Tokio", "Nara"], correcta: "c" };
    Tr.abrirRonda(chat, { tipo: "trivia", pregunta, mensajeId: "TRIVIA-MOVIDA", segundos: 30, client });
    // Ana gets it wrong and fires one more letter, and Beto gets it wrong, all at once: Ana's 🙅 doesn't take Beto's
    // turn, behind which his ❌ would have waited 400 ms and been dropped.
    const [ana, anaOtraVez, beto] = aLaVez(() => [contesta("ana", "a"), contesta("ana", "b"), contesta("beto", "b")]);
    await dormir(700); // Beto's ❌ is out, and the queue free again
    // Carla and Dani get it wrong at once, and Eva gets it right while Dani's ❌ waits its turn.
    const [carla, dani] = aLaVez(() => [contesta("carla", "d"), contesta("dani", "a")]);
    await new Promise((resolve) => setImmediate(resolve)); // Carla's ❌, whose turn was then, is out
    const eva = aLaVez(() => contesta("eva", "c"));
    await dormir(500);

    const reaccionA = (id) => salidas.find((s) => s.contenido.react?.key?.id === id)?.contenido.react.text ?? null;
    assert.deepEqual([ana, anaOtraVez, beto, carla, dani, eva].map(reaccionA), ["❌", null, "❌", "❌", null, "✅"]);
    // The ✅ right after the announcement: behind Dani's ❌, in the reactions' queue, it would have waited 400 ms, and
    // been dropped.
    assert.deepEqual(salidas.map((s) => s.contenido.react?.text ?? s.contenido.text), ["❌", "❌", "❌", "✅ ¡Acertó @eva! Era *C) Tokio*.", "✅"]);
  } finally {
    Object.assign(R.RITMO, { MIN_ENTRE_MENSAJES_MS: entreReal, REACCION_ESPERA_MAX_MS: limiteReal });
    Tr.cerrarRonda(chat);
  }
});

test("envíos: se acuerda de a qué mensajes reaccionó el bot, para que la iniciativa no le pise la reacción", async () => {
  const { client } = clienteEnvuelto();
  assert.equal(E.yaReaccionoElBot("RX1"), false);
  await client.sendMessage("reacciono@g.us", { react: { text: "🔥", key: { id: "RX1" } } });
  await client.sendMessage("reacciono@g.us", { text: "un mensaje no es una reacción", key: { id: "RX2" } });
  assert.equal(E.yaReaccionoElBot("RX1"), true);
  assert.equal(E.yaReaccionoElBot("RX2"), false);
  assert.equal(E.yaReaccionoElBot(undefined), false);
});

// The bot's own deletions don't come back through the hooks (handle-message drops its own echoes), so _auto-ia never
// forgot them: what .del or the blacklist deleted stayed for .resumen and the initiative.
test("envíos: lo que borra el bot sale de la memoria corta de Claudia; si el borrado falla, queda", async () => {
  const CC = await import("../lib/contexto-chat.js");
  const B = "borra@g.us";
  CC.recordarMensaje(B, "Ana", "uno", false, { id: "B1" });
  CC.recordarMensaje(B, "Ana", "dos", false, { id: "B2" });
  const { client } = clienteEnvuelto({ falla: (jid, contenido) => contenido.delete?.id === "B2" });
  await client.sendMessage(B, { delete: { remoteJid: B, fromMe: false, id: "B1", participant: "555@lid" } });
  await assert.rejects(() => client.sendMessage(B, { delete: { remoteJid: B, fromMe: false, id: "B2", participant: "555@lid" } }));
  assert.deepEqual(CC.contextoChat.get(B).map((x) => x.texto), ["dos"]);
});

test("envíos: cuenta por chat, hora y tipo, y los privados van todos juntos", async () => {
  const { client } = clienteEnvuelto();
  const privadosAntes = contados("privado").texto || 0; // other tests here send by private too, whichever runs first
  await client.sendMessage("conteo@g.us", { text: "hola" });
  await client.sendMessage("conteo@g.us", { image: { url: "x.jpg" } });
  await client.sendMessage("123@lid", { text: "por privado" });
  await client.sendMessage("456@s.whatsapp.net", { text: "otro privado" });

  assert.deepEqual(contados("conteo@g.us"), { texto: 1, multimedia: 1 });
  assert.equal(contados("privado").texto - privadosAntes, 2, "a quién le habló por privado no se guarda");
  const hora = new Date().getHours();
  assert.ok(F.enviosBotPorHora("conteo@g.us", [hoy()]).some((r) => r.hora === hora && r.total === 2), "queda en la hora en que salió");
});

test("envíos: lo que falla no cuenta, y el error le llega a quien mandó", async () => {
  const { client } = clienteEnvuelto({ falla: (jid) => jid === "falla@g.us" });
  await assert.rejects(() => client.sendMessage("falla@g.us", { text: "no sale" }), /WhatsApp dijo que no/);
  assert.deepEqual(contados("falla@g.us"), {}, "no se cuenta lo que no salió");
});

test("envíos: si contar falla, el mensaje igual se da por mandado", async () => {
  const { client, salidas } = clienteEnvuelto();
  const errorReal = console.error;
  const errores = [];
  // Broken in place: database-functions.js keeps its own connection, and a fake one on globalThis would go unused.
  db.prepare = () => {
    throw new Error("base caída");
  };
  console.error = (...args) => errores.push(args.join(" "));
  try {
    const enviado = await client.sendMessage("sinbase@g.us", { text: "igual sale" });
    assert.equal(enviado.key.id, "MSG1", "devuelve lo que devolvió WhatsApp");
    assert.equal(salidas.length, 1);
    assert.ok(errores.some((e) => /\[envios\].*base caída/.test(e)), "el conteo falló de verdad, y quedó anotado");
  } finally {
    delete db.prepare;
    console.error = errorReal;
  }
});

test("envíos: devuelve lo que devuelve Baileys y le pasa todos los argumentos", async () => {
  const llamadas = [];
  const client = {
    sendMessage: async (...args) => {
      llamadas.push(args);
      return { key: { id: "DE_BAILEYS" } };
    },
  };
  E.envolverEnvios(client);
  const cita = { key: { id: "Q" } };
  // The hidetags pass a fourth argument: it has to get there too.
  const r = await client.sendMessage("args@g.us", { text: "hola" }, { quoted: cita }, { ephemeralExpiration: 60 });
  assert.equal(r.key.id, "DE_BAILEYS", "lo usan después para reaccionar sobre su key");
  assert.deepEqual(llamadas[0], ["args@g.us", { text: "hola" }, { quoted: cita }, { ephemeralExpiration: 60 }]);
});

test("envíos: si Baileys no manda nada, no se cuenta", async () => {
  // Baileys returns nothing when it sends nothing, as with a disappearing-messages setting in a group.
  const client = { sendMessage: async () => undefined };
  E.envolverEnvios(client);
  await client.sendMessage("nada@g.us", { text: "?" });
  assert.deepEqual(contados("nada@g.us"), {});
});

test("envíos: envolver dos veces no hace esperar dos veces", () => {
  const { client } = clienteEnvuelto();
  const envuelto = client.sendMessage;
  E.envolverEnvios(client);
  assert.equal(client.sendMessage, envuelto);
});

// ---------- the hooks that send: they don't wait for their turn ----------
// With every send waiting its turn, a before-hook that awaited one held up everything after it for that message.

test("reacciones automáticas: no frenan al resto del mensaje", async () => {
  const Reacciones = (await import("../plugins/bot-reactions.js")).default;
  // A reaction whose turn never comes: the hook has to finish anyway.
  const m = { text: "la verdad que sí", react: () => new Promise(() => {}) };
  const tarde = new Promise((resolve) => setTimeout(() => resolve("tarde"), 200));
  const quien = await Promise.race([Reacciones.before(m, { chat: { reactions: 1 } }).then(() => "a tiempo"), tarde]);
  assert.equal(quien, "a tiempo", "el hook terminó sin esperar la reacción");
});

test("anti-links: borra antes de avisar", async () => {
  const orden = [];
  const client = {
    sendText: async () => {
      orden.push("aviso");
    },
  };
  const m = { isGroup: true, chat: "links@g.us", sender: "x@lid", text: "miren esto https://spam.com", delete: async () => orden.push("borrado") };
  const AntiLinks = (await import("../plugins/_all-anti-links.js")).default;
  await AntiLinks.before(m, { client, isMod: false, isBotAdmin: true, isOwner: false, participants: [], chat: { allAntiLinks: 1 } });
  assert.deepEqual(orden, ["borrado", "aviso"], "el link no queda a la vista mientras el aviso espera su turno");
});

// ---------- the panels: .enviados and the bot's line in .actividad ----------
// A fixed date years away, so what the wrapper tests above counted (today, for real) stays out of its week.

const AHORA = new Date(2031, 0, 15, 15, 30); // January 15, 15:30
const dia = (atras) => A.claveDia(new Date(AHORA.getTime() - atras * 24 * 3600e3));
const sembrar = (chat, atras, hora, tipo, n) => {
  for (let i = 0; i < n; i++) F.sumarEnvioBot(chat, dia(atras), hora, tipo);
};

test(".enviados en un grupo: días, horas pico y tipos de lo que mandó ahí", async () => {
  const G1 = "panel@g.us";
  sembrar(G1, 0, 21, "texto", 30);
  sembrar(G1, 0, 21, "reaccion", 10);
  sembrar(G1, 0, 13, "multimedia", 5);
  sembrar(G1, 1, 22, "texto", 20);

  const { texto } = await E.textoEnviados(conexion.client, { chat: G1, ahora: AHORA });
  assert.match(texto, /LO QUE MANDÉ EN ESTE GRUPO/);
  assert.match(texto, /Hoy: \*45\* mensajes · ayer 20/);
  assert.match(texto, /Últimos 2 días: \*65\* · 33 por día/, "el promedio, sobre los días que contó");
  assert.match(texto, /21:00 █+░* 40\n22:00 █+░* 20\n13:00 █+░* 5/, "las horas pico, de mayor a menor");
  assert.match(texto, /\*Por tipo:\* 50 textos · 10 reacciones · 5 multimedia/);
  assert.doesNotMatch(texto, /\*Dónde\*/, "el de un grupo no lista los demás");

  const vacio = await E.textoEnviados(conexion.client, { chat: "mudo@g.us", ahora: AHORA });
  assert.match(vacio.texto, /No tengo envíos contados de los últimos 7 días en este grupo/);
});

// In a week of its own: the general count adds up every chat, and what the other tests sow in theirs went into it, or
// not, depending on which ran first.
test(".enviados general: todos juntos, con los grupos que más la hacen hablar", async () => {
  const OTRA = new Date(2031, 2, 15, 15, 30);
  const sembrarEn = (chat, atras, hora, tipo, n) => {
    for (let i = 0; i < n; i++) F.sumarEnvioBot(chat, A.claveDia(new Date(OTRA.getTime() - atras * 24 * 3600e3)), hora, tipo);
  };
  conexion.client.chats["panel@g.us"] = { subject: "Panel" };
  conexion.client.chats["casino@g.us"] = { subject: "Casino de los pibes" };
  conexion.client.chats["ventas@g.us"] = { subject: "Compraventa Pocitos" };
  sembrarEn("panel@g.us", 0, 21, "texto", 30);
  sembrarEn("panel@g.us", 0, 21, "reaccion", 10);
  sembrarEn("panel@g.us", 0, 13, "multimedia", 5);
  sembrarEn("panel@g.us", 1, 22, "texto", 20);
  sembrarEn("casino@g.us", 0, 22, "texto", 60);
  sembrarEn("ventas@g.us", 0, 10, "texto", 25);
  sembrarEn("privado", 0, 9, "texto", 15);

  const { texto } = await E.textoEnviados(conexion.client, { ahora: OTRA });
  assert.match(texto, /🤖 \*LO QUE MANDÉ\*\n/);
  assert.match(texto, /Hoy: \*145\* mensajes/, "todos los chats juntos");
  assert.match(
    texto,
    /\*Dónde\*\nPanel: 65 · 39%\nCasino de los pibes: 60 · 36%\nCompraventa Pocitos: 25 · 15%\nprivados: 15 · 9%/,
    "por nombre, de más a menos, con su parte del total; los privados, todos juntos",
  );
  // The ones the queue dropped in this same process, whatever other tests did.
  const sinMandar = E.reaccionesDescartadas();
  if (sinMandar) assert.match(texto, new RegExp(`\nReacciones que la cola no mandó desde que arranqué: ${sinMandar}$`));
  else assert.doesNotMatch(texto, /Reacciones que la cola/);
});

// The plugin. In a group, that group's, for its admins: onlyAdmin, which handle-message.js opens to WhatsApp's admins,
// the bot's and the owner. The general one names the other groups, so whoever isn't the owner gets a notice in its
// place: by any of its names, and from a private chat too, should one ever get that far.
test(".enviados: a un admin, lo de su grupo; el general, con todo o por privado, solo al owner", async () => {
  const P = (await import("../plugins/owner-enviados.js")).default;
  assert.deepEqual([P.onlyAdmin, P.onlyOwner, P.onlyGroup], [true, undefined, undefined], "de los admins, y sin onlyGroup: el owner lo pide por privado");
  const [SUYO, AJENO] = ["deana@g.us", "debeto@g.us"];
  conexion.client.chats[SUYO] = { subject: "El grupo de Ana" };
  conexion.client.chats[AJENO] = { subject: "El grupo de Beto" };
  for (let i = 0; i < 60; i++) F.sumarEnvioBot(SUYO, hoy(), 21, "texto");
  for (let i = 0; i < 50; i++) F.sumarEnvioBot(AJENO, hoy(), 22, "texto");
  const correr = async (m, isOwner, args = []) => {
    const antes = globalThis.enviados.length;
    await P.run(m, { client: conexion.client, args, isOwner });
    assert.equal(globalThis.enviados.length, antes + 1, "una sola respuesta");
    assert.equal(ultimoEnviado().chat, m.chat, "donde se pidió");
    return ultimoEnviado().msg.text;
  };
  const enElGrupo = { chat: SUYO, isGroup: true };
  const porPrivado = { chat: "59899111222@s.whatsapp.net", isGroup: false };

  // The owner: the group's where it's asked, and the general one with "todo" or from a private chat.
  const delGrupo = await correr(enElGrupo, true);
  assert.match(delGrupo, /^🤖 \*LO QUE MANDÉ EN ESTE GRUPO\*\n\nHoy: \*60\* mensajes/);
  assert.doesNotMatch(delGrupo, /Beto|Dónde/);
  for (const [m, args] of [[enElGrupo, ["todo"]], [porPrivado, []]]) {
    const general = await correr(m, true, args);
    assert.match(general, /^🤖 \*LO QUE MANDÉ\*\n/);
    assert.match(general, /\n\*Dónde\*\n(.+\n)*El grupo de Beto: 50 · \d+%/, "el general nombra los grupos");
  }

  // An admin who isn't the owner: the same panel of their group, and nothing of the general one.
  assert.equal(await correr(enElGrupo, false), delGrupo);
  const SOLO_OWNER = "🤖 Lo de todos los grupos juntos es solo para el owner. Lo que mandé en un grupo lo ven sus admins ahí, con .enviados.";
  for (const args of [["todo"], ["TODOS"], ["general"]]) assert.equal(await correr(enElGrupo, false, args), SOLO_OWNER, args[0]);
  assert.equal(await correr(porPrivado, false), SOLO_OWNER, "por privado tampoco");

  // And the menus say the same: the group's one among the admins' commands, the general one among the owner's. So
  // does Claudia's manual, and she doesn't recommend it to a moderator or to a member (sinPermisoEn).
  const M = await import("../lib/menu.js");
  const lineasDe = (clave) => M.seccionesDelMenu(".").find((s) => s.clave === clave).lineas;
  assert.match(lineasDe("admins"), /^▸ \.enviados 🤖 – `Solo admins: /m);
  assert.match(lineasDe("owner"), /^▸ \.enviados todo 🤖 – `/m);
  const { MANUAL } = await import("../lib/manual-claudia.js");
  assert.match(MANUAL, / \.enviados \(admins\): cuánto mandaste vos en ese grupo[^\n]*? con \.enviados todo o por privado, es solo del owner\./);
  const plugins = { "owner-enviados": P };
  const sinPermiso = (quien) => M.sinPermisoEn("Probá .enviados.", { ...quien, plugins });
  assert.deepEqual([sinPermiso({}), sinPermiso({ isMod: true }), sinPermiso({ isMod: true, isAdmin: true })], [["enviados"], ["enviados"], []]);
});

test(".actividad muestra lo que dijo Claudia hoy y qué parte del grupo es", () => {
  const G1 = "charla@g.us";
  for (let i = 0; i < 30; i++) F.sumarMensajeHora(G1, dia(0), 20);
  sembrar(G1, 0, 20, "texto", 10);
  assert.match(A.textoActividad(G1, AHORA).texto, /Hoy: \*30\* mensajes\n🤖 Claudia hoy: \*10\* · 25% del grupo/);

  // A group where the bot said nothing today gets no line.
  const G2 = "callada@g.us";
  F.sumarMensajeHora(G2, dia(0), 20);
  assert.doesNotMatch(A.textoActividad(G2, AHORA).texto, /Claudia hoy/);
});

test(".podar también saca los envíos de más de 90 días, en todos los chats", () => {
  // Pruning is global: what the tests above left before the cutoff goes first, so the count below comes out exact.
  E.podarEnvios(AHORA.getTime());
  const P = "vieja@g.us";
  sembrar(P, 100, 10, "texto", 1);
  sembrar(P, 91, 10, "texto", 1);
  sembrar(P, 90, 10, "texto", 1);
  sembrar(P, 5, 10, "texto", 1);

  assert.equal(E.podarEnvios(AHORA.getTime()), 2, "solo lo anterior a los 90 días");
  assert.equal(F.enviosBotPorDia(P, [dia(90)])[0].total, 1, "el día 90 justo se conserva");
  assert.equal(F.enviosBotPorDia(P, [dia(5)])[0].total, 1);
  assert.equal(E.podarEnvios(AHORA.getTime()), 0, "correrlo de nuevo no borra nada");
});

// ---------- consistency: scanning the source ----------
// Neither of these shows when it breaks: without the wrapper the bot keeps working, it just stops pacing and counting;
// with a second wait in some helper, those messages wait twice. Modelled on test/cache-grupos.test.mjs.

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const archivosDe = (carpeta) =>
  fs
    .readdirSync(path.join(RAIZ, carpeta))
    .filter((f) => f.endsWith(".js"))
    .map((f) => path.join(RAIZ, carpeta, f));

test("consistencia: wa-socket envuelve sendMessage, y la cola se pide en un solo lugar", () => {
  const socket = fs.readFileSync(path.join(RAIZ, "lib/wa-socket.js"), "utf8");
  assert.match(socket, /envolverEnvios\(client\)/, "lib/wa-socket.js dejó de envolver client.sendMessage: el bot manda sin cola y sin contar");

  const fuentes = [...archivosDe("lib"), ...archivosDe("plugins"), path.join(RAIZ, "main.js"), path.join(RAIZ, "handle-message.js")];
  assert.ok(fuentes.length > 100, `se encontraron muy pocos archivos (${fuentes.length}): el escaneo no está andando`);
  const piden = [];
  for (const archivo of fuentes) {
    const rel = path.relative(RAIZ, archivo);
    if (rel === "lib/ritmo.js") continue; // where it's defined
    fs.readFileSync(archivo, "utf8")
      .split("\n")
      .forEach((linea, i) => {
        if (/esperarTurno\(/.test(linea)) piden.push(`${rel}:${i + 1}`);
      });
  }
  assert.ok(piden.some((d) => d.startsWith("lib/envios.js")), "el escaneo no encuentra la espera de lib/envios.js");
  const deMas = piden.filter((d) => !d.startsWith("lib/envios.js"));
  assert.deepEqual(deMas, [], `piden turno por su cuenta, y esos mensajes esperarían dos veces:\n${deMas.join("\n")}`);

  // Nothing sends around sendMessage: relayMessage straight to Baileys would skip both the queue and the count. It's
  // only in two helpers of lib/wa-socket.js that nobody calls.
  const porAfuera = [];
  for (const archivo of fuentes) {
    const rel = path.relative(RAIZ, archivo);
    if (rel === "lib/wa-socket.js") continue;
    fs.readFileSync(archivo, "utf8")
      .split("\n")
      .forEach((linea, i) => {
        if (/\.(relayMessage|relayWAMessage|copyNForward)\(/.test(linea)) porAfuera.push(`${rel}:${i + 1}`);
      });
  }
  assert.deepEqual(porAfuera, [], `mandan por fuera de sendMessage, sin cola ni conteo:\n${porAfuera.join("\n")}`);
});

// ---------- what stays in Claudia's memory ----------

// What the bot sent used to leave no trace in her memory, but for what she said chatting: she saw the ".ruleta 100
// rojo" someone typed and not what came of it. Now it stays there as hers and as the bot's machinery, which .resumen
// and her glances leave out as they do the commands (fueComando), and her chat gets the last few (lib/hilo.js).
test("envíos: lo que manda el bot queda en la memoria corta de Claudia, como suyo y como automático", async () => {
  const CC = await import("../lib/contexto-chat.js");
  const { fueComando } = await import("../lib/comandos.js");
  const chat = "recuerda@g.us";
  const ANA = "7300001@lid";
  F.initDataDB({ chat, sender: ANA, senderJid: "", pushName: "Ana" });
  const { client } = clienteEnvuelto();
  await client.sendMessage(chat, { text: "🎡 salió el 14, @7300001 gana 200", mentions: [ANA] }, { quoted: { key: { id: "CMD1" } } });
  await client.sendMessage(chat, { text: "bien ahí @7300001", contextInfo: { mentionedJid: [ANA] } });
  await client.sendMessage(chat, { image: { url: "x.jpg" }, caption: "el catálogo de hoy" });
  await client.sendMessage(chat, { sticker: Buffer.from("un sticker") });
  await client.sendMessage(chat, { audio: { url: "tema.mp3" }, ptt: false, caption: null });
  await client.sendMessage(chat, { document: { url: "b.db" }, fileName: "backup.db" });
  await client.sendMessage(chat, { poll: { name: "¿Asado el sábado?", values: ["sí", "no"] } });
  await client.sendMessage(chat, { sticker: { url: "hecho-con-s.webp" }, sound: Buffer.from("su sonido") });

  const guardadas = CC.contextoChat.get(chat);
  assert.deepEqual(guardadas.map((e) => e.texto), ["🎡 salió el 14, @Ana gana 200", "bien ahí @Ana", "📷 (foto) el catálogo de hoy", "💟 (sticker)", "🎤 (audio)", "📎 (archivo: backup.db)", "📊 (encuesta: ¿Asado el sábado?)", "💟 (sticker con sonido)"], "con las menciones como nombres, y lo que no es texto por su marca");
  assert.deepEqual(guardadas.map((e) => e.id), ["MSG1", "MSG2", "MSG3", "MSG4", "MSG5", "MSG6", "MSG7", "MSG8"]);
  assert.ok(guardadas.every((e) => e.esBot && e.nombre === "Claudia" && e.comando === true && fueComando(e)), "como lo que hace el bot, no como su charla");
  assert.deepEqual([guardadas[0].citaId, guardadas[1].citaId], ["CMD1", undefined], "con el comando al que contesta");
  const shaDe = (texto) => createHash("sha256").update(texto).digest("hex");
  assert.deepEqual([guardadas[3].sha, guardadas[3].sonido], [shaDe("un sticker"), undefined], "un sticker, con el nombre de su archivo");
  assert.deepEqual([guardadas[7].sha, guardadas[7].sonido], [undefined, shaDe("su sonido")], "y con el de su sonido");

  // What isn't something the bot said to the chat stays out: a reaction, a forward (somebody else's message), an edit,
  // an empty text, and what goes to a status or a channel.
  await client.sendMessage(chat, { react: { text: "🔥", key: { id: "CMD1" } } });
  await client.sendMessage(chat, { forward: { key: { id: "F1" }, message: { conversation: "lo que alguien había borrado" } } });
  await client.sendMessage(chat, { forward: { key: { id: "F2" }, message: { imageMessage: {} } }, caption: "con un pie puesto encima", mentions: [ANA] });
  await client.sendMessage(chat, { edit: { id: "MSG1" }, text: "corregido" });
  await client.sendMessage(chat, { text: "" });
  await client.sendMessage("status@broadcast", { text: "un estado" });
  await client.sendMessage("120363000000000000@newsletter", { text: "al canal" });
  assert.equal(CC.contextoChat.get(chat).length, 8);
  assert.equal(CC.contextoChat.get("status@broadcast"), undefined);
  assert.equal(CC.contextoChat.get("120363000000000000@newsletter"), undefined);

  // A private chat has its own memory, and what the bot deletes of its own leaves it.
  await client.sendMessage(ANA, { text: "por privado" });
  assert.deepEqual(CC.contextoChat.get(ANA).map((e) => [e.texto, e.comando]), [["por privado", true]]);
  await client.sendMessage(chat, { delete: { remoteJid: chat, fromMe: true, id: "MSG3" } });
  assert.equal(CC.contextoChat.get(chat).some((e) => e.id === "MSG3"), false);
});

test("envíos: sinRecordar deja afuera de su memoria lo que se manda adentro, y solo eso", async () => {
  const CC = await import("../lib/contexto-chat.js");
  const chat = "sin-recordar@g.us";
  const { client, salidas } = clienteEnvuelto();
  const textos = () => (CC.contextoChat.get(chat) || []).map((e) => e.texto);
  const enviado = await E.sinRecordar(() => client.sendMessage(chat, { text: "esto lo guarda quien lo manda" }));
  assert.equal(enviado.key.id, "MSG1", "devuelve lo que devuelve el envío");
  assert.deepEqual(textos(), []);
  // Awaited or not, with a turn to wait for in between, and next to a send that isn't inside.
  await Promise.all([E.sinRecordar(() => client.sendMessage(chat, { text: "adentro" })), client.sendMessage(chat, { text: "afuera" }), E.sinRecordar(async () => void (await client.sendMessage(chat, { text: "adentro también" })))]);
  assert.equal(salidas.length, 4);
  assert.deepEqual(textos(), ["afuera"]);
  await client.sendMessage(chat, { text: "y después, de nuevo" });
  assert.deepEqual(textos(), ["afuera", "y después, de nuevo"]);
  await assert.rejects(() => E.sinRecordar(() => Promise.reject(new Error("no salió"))), /no salió/);
});

test("envíos: si su memoria falla, el mensaje igual se da por mandado", async () => {
  const { client, salidas } = clienteEnvuelto();
  const errorReal = console.error;
  const errores = [];
  db.prepare = () => {
    throw new Error("base caída");
  };
  console.error = (...args) => errores.push(args.join(" "));
  try {
    // The name of whoever it mentions comes from the database.
    const enviado = await client.sendMessage("memoria-falla@g.us", { text: "hola @7300009", mentions: ["7300009@lid"] });
    assert.equal(enviado.key.id, "MSG1");
    assert.equal(salidas.length, 1);
    assert.ok(errores.some((e) => /\[envios\] no se pudo dejar un envío en la memoria de Claudia: base caída/.test(e)), errores.join("\n"));
  } finally {
    delete db.prepare;
    console.error = errorReal;
  }
});

// The anti-delete shows the group again what someone deleted, and what's deleted is forgotten: that one send stays out.
test("envíos: lo que vuelve a mostrar el anti-borrado no entra en la memoria de Claudia", async () => {
  const { smsg, mensajeGuardado } = await import("../lib/wa-socket.js");
  const AntiBorrado = (await import("../plugins/_anti-delete-messages.js")).default;
  const CC = await import("../lib/contexto-chat.js");
  const chat = "antiborrado@g.us";
  const { client, salidas } = clienteEnvuelto();
  Object.assign(client, {
    user: { lid: "bot@lid", id: "bot@s.whatsapp.net", jid: "bot@s.whatsapp.net" },
    chats: { [chat]: { subject: "Grupo", messages: { D1: { key: { remoteJid: chat, fromMe: false, id: "D1", participant: "beto@lid" }, message: { conversation: "mi clave es pepito123" } } } } },
    parseMention: () => [],
  });
  client.loadMessage = (id, donde) => mensajeGuardado(client.chats, id, donde);
  client.serializeM = (msg) => smsg(client, msg);
  CC.recordarMensaje(chat, "Beto", "mi clave es pepito123", false, { id: "D1", usuario: "beto@lid" });
  CC.olvidarMensaje(chat, "D1"); // the deletion, as the memory's own hook takes it
  await AntiBorrado.before({ chat, sender: "beto@lid", message: { protocolMessage: { type: 0, key: { id: "D1" } } } }, { client, chat: { antiDelete: 1 }, isWaAdmin: false });
  assert.equal(salidas.length, 1);
  assert.match(salidas[0].contenido.text, /pepito123/, "el grupo lo ve de nuevo");
  assert.deepEqual(CC.contextoChat.get(chat) || [], [], "y ella lo sigue olvidando");
  await client.sendMessage(chat, { text: "otra cosa" });
  assert.deepEqual(CC.contextoChat.get(chat).map((e) => e.texto), ["otra cosa"]);
});

// With the bot switched off in a group (.claudia off, lib/apagado.js), nothing goes out to it but with the permit the
// dispatcher runs .claudia, .estado and .enviados with: whatever else would speak there (a scheduled task, a game's
// timer) is dropped at this last door. A private chat, or a group with the bot on, as always.
test("envíos: a un grupo con el bot apagado no sale nada, salvo con el permiso de los comandos que andan ahí", async () => {
  const { client, salidas } = clienteEnvuelto();
  const [APAGADO, OTRO_APAGADO, PRENDIDO] = ["apagado-envios@g.us", "apagado-otro@g.us", "prendido-envios@g.us"];
  for (const chat of [APAGADO, OTRO_APAGADO, PRENDIDO]) F.initDataDB({ chat, sender: "300@lid", senderJid: "" });
  for (const chat of [APAGADO, OTRO_APAGADO]) F.updateChat(chat, { apagadoDesde: Date.now() });
  const antes = E.enviosAGruposApagados();
  assert.equal(await client.sendMessage(APAGADO, { text: "no sale" }), undefined);
  assert.equal(await client.sendMessage(APAGADO, { react: { text: "👍", key: { id: "X" } } }), undefined, "ni una reacción");
  assert.equal(await client.sendMessage(APAGADO, { delete: { id: "Y" } }), undefined, "ni un borrado");
  assert.deepEqual([salidas.length, E.enviosAGruposApagados() - antes], [0, 3]);
  await E.conPermisoDeEnvio(APAGADO, async () => {
    assert.ok(await client.sendMessage(APAGADO, { text: "con permiso, sale" }));
    assert.equal(await client.sendMessage(OTRO_APAGADO, { text: "el permiso es de ese grupo" }), undefined);
  });
  await client.sendMessage(PRENDIDO, { text: "prendido, sale" });
  await client.sendMessage("59899000300@s.whatsapp.net", { text: "un privado, sale" });
  assert.deepEqual(
    salidas.map((s) => s.contenido.text),
    ["con permiso, sale", "prendido, sale", "un privado, sale"],
  );
  F.updateChat(APAGADO, { apagadoDesde: 0 });
  assert.ok(await client.sendMessage(APAGADO, { text: "prendido de nuevo, sale" }));
});

test("envíos: a un grupo en modo silencioso no sale nada de ningún tipo, salvo con permiso, y un privado sale siempre", async () => {
  const { client, salidas } = clienteEnvuelto();
  const [SILENCIOSO, PRENDIDO] = ["silencioso-envios@g.us", "prendido-envios@g.us"];
  for (const chat of [SILENCIOSO, PRENDIDO]) F.initDataDB({ chat, sender: "300@lid", senderJid: "" });
  F.updateChat(SILENCIOSO, { mensajesDesde: Date.now() });
  const antes = E.enviosSilenciososDescartados();
  assert.equal(await client.sendMessage(SILENCIOSO, { text: "no sale" }), undefined);
  assert.equal(await client.sendMessage(SILENCIOSO, { image: Buffer.from("x") }), undefined, "ni multimedia");
  assert.equal(await client.sendMessage(SILENCIOSO, { react: { text: "👍", key: { id: "X" } } }), undefined, "ni una reacción");
  assert.equal(await client.sendMessage(SILENCIOSO, { delete: { id: "Y" } }), undefined, "ni un borrado: la moderación también está apagada");
  assert.equal(await client.sendMessage(SILENCIOSO, { poll: { name: "¿sí?", options: ["sí", "no"] } }), undefined, "ni una encuesta");
  assert.deepEqual([salidas.length, E.enviosSilenciososDescartados() - antes], [0, 5]);
  await E.conPermisoDeEnvio(SILENCIOSO, async () => {
    assert.ok(await client.sendMessage(SILENCIOSO, { text: "con permiso, sale" }));
  });
  await client.sendMessage(PRENDIDO, { text: "prendido, sale" });
  await client.sendMessage("59899000300@s.whatsapp.net", { text: "un privado al dueño, sale" });
  assert.deepEqual(
    salidas.map((s) => s.contenido.text),
    ["con permiso, sale", "prendido, sale", "un privado al dueño, sale"],
  );
  F.updateChat(SILENCIOSO, { mensajesDesde: 0 });
  assert.ok(await client.sendMessage(SILENCIOSO, { text: "reactivado, sale" }));
});

test("envíos: la respuesta a alguien con insignia arranca con su símbolo; lo demás sale igual", async () => {
  const T = await import("../lib/tienda.js");
  const chat = "insignia-envios@g.us";
  const ANA = "300000000000081@lid";
  F.initDataDB({ chat, sender: ANA, senderJid: "", pushName: "Ana" });
  F.ganarCoins(chat, ANA, 100, "prueba");
  assert.equal(T.comprar(chat, ANA, "insignia", "✦").ok, true);
  const { client, salidas } = clienteEnvuelto();
  await client.sendMessage(chat, { text: "Cobraste 44" }, { quoted: { sender: ANA, key: { id: "A1" } } });
  await client.sendMessage(chat, { text: "Para todos" });
  await client.sendMessage(chat, { text: "A otra persona" }, { quoted: { sender: "300000000000082@lid", key: { id: "A2" } } });
  assert.deepEqual(salidas.map((s) => s.contenido.text), ["✦ Cobraste 44", "Para todos", "A otra persona"]);
});

// ---------- between groups: what the bot says on its own (lib/difusion.js) ----------

// The scheduled tasks and the pending work used to reach every group in the same second: each group has its own queue.
// Inside a broadcast, a send to a group waits a random 15 to 40 s since the last one to another group; here the stretch
// is swapped for milliseconds.
async function conIntervalo(ms, probar) {
  const D = await import("../lib/difusion.js");
  const azarReal = R._azar.intervalo;
  R._azar.intervalo = () => ms;
  R.reiniciarDifusion();
  try {
    return await probar(D);
  } finally {
    R._azar.intervalo = azarReal;
    R.reiniciarDifusion();
  }
}

test("difusión: el intervalo entre grupos sale al azar entre 15 y 40 segundos", () => {
  const azarReal = Math.random;
  try {
    for (const [azar, ms] of [[0, 15000], [0.5, 27500], [0.99999, 39999]]) {
      Math.random = () => azar;
      assert.equal(R._azar.intervalo(), ms);
    }
  } finally {
    Math.random = azarReal;
  }
});

// Measured from before asking, each one a turn after the one before: the turns are taken up front (esperarTurnoDifusion),
// so a timer that fires late takes from the gap after it, not from when the next one goes. Measured between sends, on
// GitHub (Node 22) the second came 64 ms late and the gap after it was 62.
test("difusión: dos grupos salen espaciados, y dos tareas a la vez no salen juntas", async () => {
  await conIntervalo(120, async (D) => {
    const { client, salidas } = clienteEnvuelto();
    const antes = Date.now();
    await D.enDifusion(() => Promise.all([client.sendMessage("dif1@g.us", { text: "pregunta del día" }), client.sendMessage("dif2@g.us", { text: "pregunta del día" }), client.sendMessage("dif3@g.us", { text: "pregunta del día" })]));
    assert.deepEqual(salidas.map((s) => s.jid), ["dif1@g.us", "dif2@g.us", "dif3@g.us"]);
    const desdeElPedido = salidas.map((s) => s.cuando - antes);
    assert.ok(
      desdeElPedido.every((ms, i) => ms >= i * 120 - 10),
      `salieron juntas: a los ${desdeElPedido.join(", ")} ms de pedirlas`,
    );
  });
});

test("difusión: el mismo grupo dos veces no espera de más, y sale en orden", async () => {
  await conIntervalo(400, async (D) => {
    const { client, salidas } = clienteEnvuelto();
    const antes = Date.now();
    await D.enDifusion(() => Promise.all([client.sendMessage("dif4@g.us", { text: "tarjeta" }), client.sendMessage("dif4@g.us", { text: "aviso" })]));
    assert.deepEqual(salidas.map((s) => s.contenido.text), ["tarjeta", "aviso"]);
    assert.ok(salidas[1].cuando - antes < 300, `esperó el intervalo entre grupos: ${salidas[1].cuando - antes} ms`);
    // From before asking too: the chat's turn is also taken up front, and "tarjeta" noted late shrank the gap.
    assert.ok(salidas[1].cuando - antes >= 35, `pero sí su turno en el chat: salió a los ${salidas[1].cuando - antes} ms`);
  });
});

test("difusión: fuera de ella no se espera, ni un privado, ni una reacción, ni un borrado", async () => {
  await conIntervalo(400, async (D) => {
    const { client, salidas } = clienteEnvuelto();
    await D.enDifusion(() => client.sendMessage("dif5@g.us", { text: "recap" }));
    const antes = Date.now();
    await client.sendMessage("dif6@g.us", { text: "la respuesta a un comando" });
    await D.enDifusion(async () => {
      await client.sendMessage("dif7@s.whatsapp.net", { text: "al dueño, por privado" });
      await client.sendMessage("dif8@g.us", { react: { text: "🔥", key: { id: "X" } } });
      await client.sendMessage("dif9@g.us", { delete: { id: "Y" } });
      // What answers people from inside one (a game's own timer, handle-message.js through main.js) leaves it.
      await D.fueraDeDifusion(() => client.sendMessage("dif10@g.us", { text: "nadie acertó" }));
    });
    assert.equal(salidas.length, 6);
    assert.ok(Date.now() - antes < 300, `algo esperó el turno entre grupos: ${Date.now() - antes} ms`);
  });
});

test("difusión: la marca pasa a los timers que arranca, y no sale de ella", async () => {
  const D = await import("../lib/difusion.js");
  assert.equal(D.esDifusion(), false);
  const enElTimer = await D.enDifusion(() => new Promise((r) => setTimeout(() => r(D.esDifusion()), 1)));
  assert.equal(enElTimer, true, "un timer de la pasada (los vistazos, los claros) sigue en difusión");
  assert.equal(D.enDifusion(() => D.fueraDeDifusion(() => D.esDifusion())), false);
  assert.equal(D.esDifusion(), false);
  // What answers people is let out of one, whatever context it's called in.
  const { contarReaccion } = await import("../lib/reacciones.js");
  const { alCambiarParticipantes } = await import("../lib/participantes.js");
  assert.equal(typeof contarReaccion, "function");
  assert.equal(typeof alCambiarParticipantes, "function");
});

// main.js can't run in a test (it connects to WhatsApp): read as code, the tasks and the pending work are marked as
// broadcasts, and people's messages are handled outside them.
test("difusión: las tareas, los pendientes y main.js marcan y desmarcan donde corresponde", async () => {
  const { nodosQue } = await import("./helpers.mjs");
  const leer = (archivo) => fs.readFileSync(new URL(`../${archivo}`, import.meta.url), "utf8");
  const tareas = leer("lib/tareas-programadas.js");
  assert.equal((await nodosQue('CallExpression[callee.name="setInterval"] CallExpression[callee.name="enDifusion"] > Identifier[name="correr"]', tareas)).length, 1, "la pasada de cada 5 minutos");
  assert.equal((await nodosQue('CallExpression[callee.name="setTimeout"] CallExpression[callee.name="enDifusion"] > Identifier[name="correr"]', tareas)).length, 1, "y la primera");
  for (const f of ["iniciarClaros", "iniciarVistazos"]) assert.equal((await nodosQue(`CallExpression[callee.name="enDifusion"] CallExpression[callee.name="${f}"]`, tareas)).length, 1, f);
  assert.equal((await nodosQue('CallExpression[callee.name="setInterval"] CallExpression[callee.name="enDifusion"] CallExpression[callee.name="procesarPendientes"]', leer("lib/pendientes.js"))).length, 1, "los pendientes");
  const main = leer("main.js");
  assert.equal((await nodosQue('AssignmentExpression[left.property.name="handler"] CallExpression[callee.name="fueraDeDifusion"]', main)).length, 1, "los mensajes de la gente, fuera");
  assert.equal((await nodosQue('CallExpression[callee.name="fueraDeDifusion"] > Identifier[name="startBot"]', main)).length, 1, "y la reconexión");
});

// A lightning trivia opens inside a broadcast (the pending work), and its closing used to inherit it: "nadie acertó"
// waited for the other groups' turn with the round already shut.
test("difusión: el cierre de una trivia relámpago no espera el turno entre grupos", async () => {
  const D = await import("../lib/difusion.js");
  const T = await import("../lib/trivia.js");
  let alCerrar = null;
  const cerrada = new Promise((r) => (alCerrar = r));
  const client = { sendMessage: async () => alCerrar(D.esDifusion()) };
  const pregunta = { pregunta: "¿Capital de Uruguay?", opciones: ["Montevideo", "Salto", "Paysandú", "Rivera"], correcta: "a" };
  D.enDifusion(() => T.abrirRonda("trivia-difusion@g.us", { tipo: "relampago", pregunta, mensajeId: "Q1", segundos: 0.01, client }));
  assert.equal(await cerrada, false);
});

// The download queue's loop is started by whoever finds it empty: a retry from the pending work (a broadcast) used to
// leave every download asked for while it drained inside that broadcast.
test("difusión: la cola de descargas corre cada tarea con la marca de quien la pidió", async () => {
  const D = await import("../lib/difusion.js");
  const { encolarDescarga } = await import("../lib/cola-descargas.js");
  let soltar;
  const frenada = new Promise((r) => (soltar = r));
  const vistas = [];
  D.enDifusion(() => encolarDescarga(async () => {
    vistas.push(D.esDifusion());
    await frenada;
  }));
  const termino = new Promise((r) => encolarDescarga(async () => r(vistas.push(D.esDifusion()))));
  soltar();
  await termino;
  assert.deepEqual(vistas, [true, false], "el reintento, en difusión; la descarga de alguien, no");
});
