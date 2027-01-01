import { test } from "node:test";
import assert from "node:assert/strict";
import * as D from "../whatsapp/difusion.js";
import { crearEnvios, tipoDeEnvio } from "../whatsapp/envios.js";
import * as R from "../whatsapp/ritmo.js";

// What the bot sends: the pace every send goes through (ritmo.js), and what the bot does with each one (envios.js). A
// bot was blocked by WhatsApp for volume, and the pace used to apply only to sendText: the games, the reactions and
// every direct sendMessage went out without waiting. The queue's minimum is lowered so the tests run in milliseconds.
R.RITMO.MIN_ENTRE_MENSAJES_MS = 40;

// A client whose sendMessage (what Baileys provides) writes down what went out, with the options Baileys got, and
// when, wrapped the way crearSocket wraps the real one. opciones: crearEnvios's.
function clienteEnvuelto(opciones = {}) {
  const salidas = [];
  const client = {
    sendMessage: async (jid, contenido, opciones) => {
      salidas.push({ jid, contenido, opciones, cuando: Date.now() });
      return { key: { id: `MSG${salidas.length}` } };
    },
  };
  const envios = crearEnvios(opciones);
  envios.envolverEnvios(client);
  return { client, salidas, envios };
}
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

test("envíos: el tipo sale del contenido", () => {
  assert.equal(tipoDeEnvio({ text: "hola" }), "texto");
  assert.equal(tipoDeEnvio({ text: "" }), "texto", "un hidetag sin texto sigue siendo un mensaje");
  assert.equal(tipoDeEnvio({ image: { url: "x.jpg" }, caption: "foto" }), "multimedia");
  assert.equal(tipoDeEnvio({ sticker: Buffer.alloc(1) }), "multimedia");
  assert.equal(tipoDeEnvio({ react: { text: "🔥", key: {} } }), "reaccion");
  assert.equal(tipoDeEnvio({ react: { text: "", key: {} } }), "reaccion", "sacar una reacción también es una");
  assert.equal(tipoDeEnvio({ delete: { id: "X" } }), "borrado");
  assert.equal(tipoDeEnvio({ poll: { name: "¿?", values: ["a", "b"] } }), "otro");
  // A forward (the anti-delete, the hidetags) is whatever it forwards.
  assert.equal(tipoDeEnvio({ forward: { message: { stickerMessage: {} } } }), "multimedia");
  assert.equal(tipoDeEnvio({ forward: { message: { conversation: "hola" } } }), "texto");
  assert.equal(tipoDeEnvio({ forward: { message: { locationMessage: {} } } }), "otro");
  // An edit wraps any content, text included.
  assert.equal(tipoDeEnvio({ text: "corregido", edit: { id: "X" } }), "otro");
  // It runs before every send, so nothing can make it throw.
  for (const raro of [null, undefined, "texto suelto", 42]) assert.equal(tipoDeEnvio(raro), "otro");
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
  // By order, not by milliseconds: on a slow machine (GitHub's runners) those alone took more than the 20 ms these used
  // to allow. What matters is that neither waited behind "dos".
  const dos = posicion((s) => s.contenido.text === "dos");
  assert.ok(posicion((s) => s.contenido.delete) < dos, "el borrado salió sin esperar: es moderación");
  assert.ok(posicion((s) => s.jid === "cola2@g.us") < dos, "otro grupo no espera la cola de este");
});

test("envíos: una ráfaga de reacciones se espacia, las tardías no salen y los mensajes no las esperan", async () => {
  const { client, salidas, envios } = clienteEnvuelto();
  const G1 = "trivia@g.us";
  const limiteReal = R.RITMO.REACCION_ESPERA_MAX_MS;
  R.RITMO.REACCION_ESPERA_MAX_MS = 100;
  try {
    // Ten wrong answers in a busy trivia, and the bot's "¡correcto!" in the middle of them.
    const [reacciones, correcto] = aLaVez(() => [Array.from({ length: 10 }, (_, i) => client.sendMessage(G1, { react: { text: "❌", key: { id: `R${i}` } } })), client.sendMessage(G1, { text: "¡correcto!" })]);
    const resultados = await Promise.all(reacciones);
    await correcto;

    assert.equal(resultados.filter((r) => r === undefined).length, 7, "entran las de 0, 40 y 80 ms; las demás llegarían tarde");
    assert.equal(envios.descartados("reacciones"), 7);
    // By order, not by milliseconds (see the test above): it went out before the burst's second reaction, 40 ms in.
    const segundaReaccion = salidas.filter((s) => s.contenido.react)[1];
    assert.ok(salidas.findIndex((s) => s.contenido.text === "¡correcto!") < salidas.indexOf(segundaReaccion), "el mensaje no esperó detrás de las reacciones");
    assert.equal(salidas.length, 4, "tres reacciones y el mensaje");
  } finally {
    R.RITMO.REACCION_ESPERA_MAX_MS = limiteReal;
  }
});

// Whoever sends a reaction may ask for another turn (opciones.turno, turnoDeReaccion in envios.js), and Baileys never
// sees it: the messages' turn, where nothing is dropped, for one that goes with a message (the trivia's ✅ with its
// announcement); a shorter wait for one worth less (its 🙅); and a last check, once its turn comes, for one that may
// have stopped meaning anything meanwhile (the ❌ of a round already closed).
test("envíos: una reacción puede pedir otro turno: el de los mensajes, una espera más corta o seguir vigente", async () => {
  const { client, salidas, envios } = clienteEnvuelto();
  const reaccion = (chat, text, id, opciones) => client.sendMessage(chat, { react: { text, key: { id } } }, opciones);
  const limiteReal = R.RITMO.REACCION_ESPERA_MAX_MS;
  R.RITMO.REACCION_ESPERA_MAX_MS = 100;
  try {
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
    assert.equal(envios.descartados("reacciones"), 3, "la ❌ tardía, el 🙅 y la que dejó de valer");
  } finally {
    R.RITMO.REACCION_ESPERA_MAX_MS = limiteReal;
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
  crearEnvios().envolverEnvios(client);
  const cita = { key: { id: "Q" } };
  // The hidetags pass a fourth argument: it has to get there too.
  const r = await client.sendMessage("args@g.us", { text: "hola" }, { quoted: cita }, { ephemeralExpiration: 60 });
  assert.equal(r.key.id, "DE_BAILEYS", "lo usan después para reaccionar sobre su key");
  assert.deepEqual(llamadas[0], ["args@g.us", { text: "hola" }, { quoted: cita }, { ephemeralExpiration: 60 }]);
});

test("envíos: envolver dos veces no hace esperar dos veces", () => {
  const { client, envios } = clienteEnvuelto();
  const envuelto = client.sendMessage;
  envios.envolverEnvios(client);
  assert.equal(client.sendMessage, envuelto);
});

// ---------- between groups: what the bot says on its own (difusion.js) ----------

// The scheduled tasks and the pending work used to reach every group in the same second: each group has its own queue.
// Inside a broadcast, a send to a group waits a random 15 to 40 s since the last one to another group; here the stretch
// is swapped for milliseconds.
async function conIntervalo(ms, probar) {
  const azarReal = R._azar.intervalo;
  R._azar.intervalo = () => ms;
  R.reiniciarDifusion();
  try {
    return await probar();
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

// Measured from before asking, each one a turn after the one before: the turns are taken up front
// (esperarTurnoDifusion), so a timer that fires late takes from the gap after it, not from when the next one goes.
// Measured between sends, on GitHub (Node 22) the second came 64 ms late and the gap after it was 62.
test("difusión: dos grupos salen espaciados, y dos tareas a la vez no salen juntas", async () => {
  await conIntervalo(120, async () => {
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
  await conIntervalo(400, async () => {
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
  await conIntervalo(400, async () => {
    const { client, salidas } = clienteEnvuelto();
    await D.enDifusion(() => client.sendMessage("dif5@g.us", { text: "recap" }));
    const antes = Date.now();
    await client.sendMessage("dif6@g.us", { text: "la respuesta a un comando" });
    await D.enDifusion(async () => {
      await client.sendMessage("dif7@s.whatsapp.net", { text: "al dueño, por privado" });
      await client.sendMessage("dif8@g.us", { react: { text: "🔥", key: { id: "X" } } });
      await client.sendMessage("dif9@g.us", { delete: { id: "Y" } });
      // What answers people from inside one (a game's own timer, conectar.js) leaves it.
      await D.fueraDeDifusion(() => client.sendMessage("dif10@g.us", { text: "nadie acertó" }));
    });
    assert.equal(salidas.length, 6);
    assert.ok(Date.now() - antes < 300, `algo esperó el turno entre grupos: ${Date.now() - antes} ms`);
  });
});


test("difusión: la marca pasa a los timers que arranca, y no sale de ella", async () => {
  assert.equal(D.esDifusion(), false);
  const enElTimer = await D.enDifusion(() => new Promise((r) => setTimeout(() => r(D.esDifusion()), 1)));
  assert.equal(enElTimer, true, "un timer arrancado adentro sigue en difusión");
  assert.equal(D.enDifusion(() => D.fueraDeDifusion(() => D.esDifusion())), false);
  assert.equal(D.esDifusion(), false);
});

// ---------- what the bot does with each one ----------

test("envíos: donde el bot está callado no sale nada, y se cuenta por qué", async () => {
  const callados = { "apagado@g.us": "apagado", "mudo@g.us": "silencioso" };
  const { client, salidas, envios } = clienteEnvuelto({ callado: (jid) => callados[jid] });
  assert.equal(await client.sendMessage("apagado@g.us", { text: "no sale" }), undefined);
  assert.equal(await client.sendMessage("apagado@g.us", { react: { text: "👍", key: { id: "X" } } }), undefined);
  assert.equal(await client.sendMessage("mudo@g.us", { delete: { id: "Y" } }), undefined, "ni un borrado");
  assert.ok(await client.sendMessage("otro@g.us", { text: "sale" }));
  delete callados["mudo@g.us"];
  assert.ok(await client.sendMessage("mudo@g.us", { text: "ya puede" }));
  assert.deepEqual([envios.descartados("apagado"), envios.descartados("silencioso"), envios.descartados("reacciones"), envios.descartados("otro motivo")], [2, 1, 0, 0]);
  assert.deepEqual(salidas.map((s) => s.contenido.text), ["sale", "ya puede"]);
});

test("envíos: si no puede saber si está callado, manda igual", async (t) => {
  const errores = t.mock.method(console, "error", () => {});
  const { client } = clienteEnvuelto({ callado: () => { throw new Error("sin base"); } });
  assert.ok(await client.sendMessage("x@g.us", { text: "sale" }));
  assert.match(errores.mock.calls[0].arguments.join(" "), /no pude ver si el bot puede hablar ahí: sin base/);
});

// A broadcast may wait minutes for its turn among the groups: switched off meanwhile, the bot says nothing there; and a
// group where it was quiet already takes nobody's turn.
test("difusión: a un grupo callado no le guarda turno, y si lo callan mientras espera tampoco sale", async () => {
  await conIntervalo(60, async () => {
    const callados = new Set(["callado1@g.us"]);
    const { client, salidas, envios } = clienteEnvuelto({ callado: (jid) => (callados.has(jid) ? "apagado" : null) });
    const antes = Date.now();
    await D.enDifusion(() => {
      const envios = ["callado1@g.us", "habla1@g.us", "callado2@g.us"].map((jid) => client.sendMessage(jid, { text: "recap" }));
      callados.add("callado2@g.us"); // while it waits its turn, 60 ms after the one before
      return Promise.all(envios);
    });
    assert.deepEqual(salidas.map((s) => s.jid), ["habla1@g.us"]);
    assert.ok(salidas[0].cuando - antes < 50, `el primero que habla no esperó por el callado: salió a los ${salidas[0].cuando - antes} ms`);
    assert.equal(envios.descartados("apagado"), 2);
  });
});

test("envíos: el bot agrega lo suyo a cada uno, con su turno ya llegado, y ve lo que salió", async () => {
  const vistos = [];
  const { client, salidas } = clienteEnvuelto({
    envolver: async ({ jid, contenido, opciones, tipo }, mandar) => {
      const desde = Date.now();
      const enviado = await mandar({ ...contenido, text: `✦ ${contenido.text}` });
      vistos.push([jid, tipo, opciones?.quoted?.key?.id, enviado.key.id, Date.now() - desde < 30]);
      return enviado;
    },
  });
  const enviados = await Promise.all([client.sendMessage("env@g.us", { text: "uno" }, { quoted: { key: { id: "Q" } } }), client.sendMessage("env@g.us", { text: "dos" })]);
  assert.deepEqual(salidas.map((s) => s.contenido.text), ["✦ uno", "✦ dos"]);
  assert.deepEqual(vistos, [["env@g.us", "texto", "Q", "MSG1", true], ["env@g.us", "texto", undefined, "MSG2", true]]);
  assert.deepEqual(enviados.map((e) => e.key.id), ["MSG1", "MSG2"]);
});

// WhatsApp keeps one reaction per person and message: whatever reacts on its own looks here first.
test("envíos: se acuerda de a qué reaccionó y avisa de cada uno que salió, no de los que no", async () => {
  const anotados = [];
  const { client, envios } = clienteEnvuelto({ anotarEnviado: (id) => anotados.push(id), callado: (jid) => jid === "callado@g.us" && "apagado" });
  await client.sendMessage("r@g.us", { react: { text: "🔥", key: { id: "M1" } } });
  await client.sendMessage("callado@g.us", { react: { text: "🔥", key: { id: "M2" } } });
  assert.deepEqual(["M1", "M2", undefined].map(envios.yaReaccionoElBot), [true, false, false]);
  assert.deepEqual(anotados, ["MSG1"]);
  const nada = crearEnvios({ anotarEnviado: (id) => anotados.push(id) }).envolverEnvios({ sendMessage: async () => undefined });
  assert.equal(await nada.sendMessage("x@g.us", { text: "Baileys no mandó nada" }), undefined);
  assert.equal(anotados.length, 1);
});

test("envíos: un nombre que no conoce no arranca", () => {
  assert.throws(() => crearEnvios({ callada: () => null }), /crearEnvios no conoce «callada» en sus opciones\. Lo que recibe: callado, envolver, anotarEnviado\./);
});
