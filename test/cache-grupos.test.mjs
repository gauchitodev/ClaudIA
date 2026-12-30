import { test, before } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { clienteFalso, G, esperar, nodosQue, recorreElEvento, esElCliente } from "./helpers.mjs";

// The cache is what keeps Baileys from asking WhatsApp for the participant list on every message the bot sends to a
// group. clienteFalso() has no groupMetadata, so it's added here counting the queries, the way test/moderacion
// patches groupParticipantsUpdate; the hit is proven by counting, like test/aero does with NOAA.

let C;
before(async () => {
  C = await import("../lib/cache-grupos.js");
});

const T0 = 1_800_000_000_000; // a real date: what matters is the distance between calls, not the date itself
let consultas = [];
let demora = 0;
let responder = (jid) => ({ id: jid, subject: jid.split("@")[0], participants: [{ id: "a@lid", admin: "admin" }, { id: "b@lid" }] });

function cliente() {
  consultas = [];
  C.vaciar();
  const client = clienteFalso();
  client.groupMetadata = async (jid) => {
    consultas.push(jid);
    if (demora) await esperar(demora);
    return responder(jid);
  };
  return client;
}

test("cache de grupos: la segunda consulta sale del caché y pasada la vida útil se vuelve a preguntar", async () => {
  const client = cliente();
  const primera = await C.metadataDe(client, G, { ahora: T0 });
  const segunda = await C.metadataDe(client, G, { ahora: T0 + 1000 });
  assert.equal(consultas.length, 1, "la segunda salió del caché");
  assert.equal(segunda, primera, "es la misma copia, no una nueva");

  await C.metadataDe(client, G, { ahora: T0 + C.CACHE_GRUPOS.VIDA_MS });
  assert.equal(consultas.length, 2, "pasada la vida útil se vuelve a preguntar");
  assert.deepEqual(C.estadisticas({ ahora: T0 + C.CACHE_GRUPOS.VIDA_MS }), {
    grupos: 1,
    aciertos: 1,
    pedidos: 2,
    misses: 2,
    deduplicadas: 0,
    rateLimits: 0,
    evitadasPorEnfriamiento: 0,
    cargas: 0,
    enfriamientoMs: 0,
    ultimaConsultaExitosa: T0 + C.CACHE_GRUPOS.VIDA_MS,
  });

  assert.equal(await C.metadataDe(client, "alguien@s.whatsapp.net"), null, "un privado no tiene metadata de grupo");
  assert.equal(consultas.length, 2, "y no se pregunta por él");
});

test("cache de grupos: varios pedidos a la vez comparten una sola consulta", async () => {
  const client = cliente();
  demora = 20; // so the five overlap: without coalescing each one would query on its own
  const todas = await Promise.all([1, 2, 3, 4, 5].map(() => C.metadataDe(client, G, { ahora: T0 })));
  demora = 0;
  assert.equal(consultas.length, 1, "cinco pedidos simultáneos, una sola consulta a WhatsApp");
  for (const metadata of todas) assert.equal(metadata, todas[0], "todos reciben la misma copia");
  assert.equal(C.estadisticas().pedidos, 1);

  // And once it settles, the next one comes out of the cache: the in-flight entry was cleaned up.
  await C.metadataDe(client, G, { ahora: T0 + 1000 });
  assert.equal(consultas.length, 1);
});

test("cache de grupos: un refresco forzado no se repite si otro acaba de traerla", async () => {
  const client = cliente();
  // Someone joining the group arrives twice: the group notice, and group-participants.update.
  await C.metadataDe(client, G, { fresca: true, ahora: T0 });
  await C.metadataDe(client, G, { fresca: true, ahora: T0 + 500 });
  assert.equal(consultas.length, 1, "dos eventos por la misma entrada, una sola consulta");

  await C.metadataDe(client, G, { fresca: true, ahora: T0 + C.CACHE_GRUPOS.REFRESCO_MIN_MS });
  assert.equal(consultas.length, 2, "pasada la ventana, un refresco forzado sí vuelve a preguntar");
  assert.ok(C.CACHE_GRUPOS.REFRESCO_MIN_MS < C.CACHE_GRUPOS.VIDA_MS, "o sea que forzar se saltea la vida útil");
});

test("cache de grupos: un refresco forzado no se conforma con una copia de rutina, por reciente que sea", async () => {
  const client = cliente();
  // A routine read went out half a second before someone was demoted: its copy is recent but still from before.
  await C.metadataDe(client, G, { ahora: T0 });
  await C.metadataDe(client, G, { fresca: true, ahora: T0 + 500 });
  assert.equal(consultas.length, 2, "el evento vuelve a preguntar aunque la copia tenga medio segundo");
});

test("cache de grupos: una consulta de rutina que termina tarde no deshace el refresco forzado", async () => {
  const client = cliente();
  let llamada = 0;
  client.groupMetadata = async (jid) => {
    llamada++;
    // The routine query left first and is slow; the forced one left after the join and comes back first.
    if (llamada === 1) {
      await esperar(40);
      return { id: jid, subject: "antes", participants: [{ id: "a@lid" }] };
    }
    await esperar(5);
    return { id: jid, subject: "después", participants: [{ id: "a@lid" }, { id: "nuevo@lid" }] };
  };
  const rutina = C.metadataDe(client, G, { ahora: T0 });
  const forzada = C.metadataDe(client, G, { fresca: true, ahora: T0 + 100 });
  assert.equal((await forzada).subject, "después");
  assert.equal((await rutina).subject, "después", "la de rutina terminó última y recibe la copia nueva, no la suya");
  assert.equal(C.enCache(G, T0 + 200).participants.length, 2, "en el caché queda la de después de la entrada");
});

test("cache de grupos: una consulta de rutina que termina antes no le saca el lugar al refresco forzado", async () => {
  const client = cliente();
  let llamada = 0;
  client.groupMetadata = async (jid) => {
    llamada++;
    // This time the routine query comes back first, while the forced one is still on its way.
    if (llamada === 1) {
      await esperar(5);
      return { id: jid, subject: "antes", participants: [{ id: "a@lid" }] };
    }
    await esperar(40);
    return { id: jid, subject: "después", participants: [{ id: "a@lid" }, { id: "nuevo@lid" }] };
  };
  const rutina = C.metadataDe(client, G, { ahora: T0 });
  const forzada = C.metadataDe(client, G, { fresca: true, ahora: T0 + 100 });
  assert.equal((await rutina).subject, "antes");
  // The routine query is done; the forced one isn't. A read now has to wait for it, not settle for "antes".
  assert.equal((await C.metadataDe(client, G, { ahora: T0 + 200 })).subject, "después");
  await forzada;
});

test("cache de grupos: mientras hay un refresco forzado en camino, las lecturas lo esperan", async () => {
  const client = cliente();
  await C.metadataDe(client, G, { ahora: T0 });
  responder = (jid) => ({ id: jid, subject: "después del demote", participants: [{ id: "a@lid" }] });
  demora = 20;
  const forzada = C.metadataDe(client, G, { fresca: true, ahora: T0 + 1000 });
  // The copy from T0 is well within its lifetime, but a forced refresh on its way says it's stale.
  const lectura = C.metadataDe(client, G, { ahora: T0 + 1001 });
  demora = 0;
  assert.equal((await lectura).subject, "después del demote", "un comando justo después del demote no se chequea contra la lista vieja");
  assert.equal(await lectura, await forzada);
  assert.equal(consultas.length, 2, "y no dispara una consulta propia");
  responder = (jid) => ({ id: jid, subject: jid.split("@")[0], participants: [{ id: "a@lid", admin: "admin" }, { id: "b@lid" }] });
});

test("cache de grupos: la espera a un refresco forzado tiene tope si hay una copia a mano", async () => {
  const client = cliente();
  await C.metadataDe(client, G, { ahora: T0 });
  const topeReal = C.CACHE_GRUPOS.ESPERA_MAX_MS;
  C.CACHE_GRUPOS.ESPERA_MAX_MS = 30;
  responder = (jid) => ({ id: jid, subject: "la nueva", participants: [{ id: "a@lid" }] });
  demora = 300; // WhatsApp taking its time with the answer
  try {
    const forzada = C.metadataDe(client, G, { fresca: true, ahora: T0 + 1000 });
    const inicio = Date.now();
    const lectura = await C.metadataDe(client, G, { ahora: T0 + 1001 });
    assert.equal(lectura.subject, "grupo", "pasado el tope usa la copia que tenía");
    assert.ok(Date.now() - inicio < 200, "sin quedarse esperando los 300 ms de WhatsApp");
    assert.equal((await forzada).subject, "la nueva", "el refresco sigue su curso y termina igual");
    assert.equal(C.enCache(G, T0 + 2000).subject, "la nueva");

    // With no copy at all there's nothing better to hand over: it waits for the answer.
    const OTRO = "otro@g.us";
    const forzadaSinCopia = C.metadataDe(client, OTRO, { fresca: true, ahora: T0 });
    assert.equal((await C.metadataDe(client, OTRO, { ahora: T0 + 1 })).subject, "la nueva", "sin copia, espera");
    await forzadaSinCopia;
  } finally {
    C.CACHE_GRUPOS.ESPERA_MAX_MS = topeReal;
    demora = 0;
    responder = (jid) => ({ id: jid, subject: jid.split("@")[0], participants: [{ id: "a@lid", admin: "admin" }, { id: "b@lid" }] });
  }
});

test("cache de grupos: prender o apagar los mensajes temporales invalida la copia", async () => {
  const client = cliente();
  await C.metadataDe(client, G, { ahora: T0 });

  // chats.update fires for every ordinary message too, with no ephemeralExpiration: those leave the copy alone.
  assert.equal(C.aplicarCambioDeChat(client, { id: G, conversationTimestamp: 1, unreadCount: 1 }), false);
  assert.ok(C.enCache(G, T0), "un mensaje común no toca la copia");

  // Disappearing messages turned on: Baileys reports it as ephemeralExpiration on the chat.
  assert.equal(C.aplicarCambioDeChat(client, { id: G, ephemeralExpiration: 86400, ephemeralSettingTimestamp: 1 }), true);
  assert.equal(C.enCache(G, T0), null, "la copia traía el vencimiento de antes, con el que Baileys firma cada envío");
  await C.metadataDe(client, G, { ahora: T0 + 1000 });
  assert.equal(consultas.length, 2, "la próxima lectura la vuelve a pedir");

  // Turned off arrives as null, and counts just the same; a private chat is none of the cache's business.
  assert.equal(C.aplicarCambioDeChat(client, { id: G, ephemeralExpiration: null }), true);
  assert.equal(C.aplicarCambioDeChat(client, { id: "alguien@s.whatsapp.net", ephemeralExpiration: 86400 }), false);
});

test("cache de grupos: metadataAlDia da la lista solo como WhatsApp la dio para ese pedido, y nunca la copia que había a mano", async () => {
  const client = cliente();
  const RESPONDE = responder;
  const errorReal = console.error;
  console.error = () => {};
  const topeReal = C.CACHE_GRUPOS.ESPERA_MAX_MS;
  try {
    // Asked of WhatsApp, though the bot had a copy from a moment ago.
    const deRutina = await C.metadataDe(client, G, { ahora: T0 });
    responder = (jid) => ({ id: jid, subject: "la nueva", participants: [{ id: "b@lid", admin: "superadmin" }] });
    const alDia = await C.metadataAlDia(client, G, { ahora: T0 + 1000 });
    assert.equal(alDia.subject, "la nueva");
    assert.notEqual(alDia, deRutina);
    assert.equal(consultas.length, 2);
    // Asked again right after, the same answer does: it's from now.
    assert.equal(await C.metadataAlDia(client, G, { ahora: T0 + 1500 }), alDia);
    assert.equal(consultas.length, 2);
    // WhatsApp doesn't answer: metadataDe settles for the copy there was, and this doesn't.
    responder = () => {
      throw new Error("timed out");
    };
    const despues = T0 + 1000 + C.CACHE_GRUPOS.REFRESCO_MIN_MS;
    assert.equal(await C.metadataAlDia(client, G, { ahora: despues }), null);
    assert.equal(consultas.length, 3);
    assert.equal(await C.metadataDe(client, G, { fresca: true, ahora: despues + C.CACHE_GRUPOS.REFRESCO_MIN_MS }), alDia);
    // Nor while a failure is remembered and nothing is asked.
    assert.equal(await C.metadataAlDia(client, G, { ahora: despues + C.CACHE_GRUPOS.REFRESCO_MIN_MS + 1 }), null);
    assert.equal(consultas.length, 4);
    // With no copy at all, and what isn't a group.
    C.vaciar();
    assert.equal(await C.metadataAlDia(client, G, { ahora: T0 }), null);
    assert.equal(await C.metadataAlDia(client, "alguien@s.whatsapp.net"), null);
    // But all the groups, asked of WhatsApp a moment before, brought this one: that copy is from now, whoever asked.
    C.vaciar();
    const deTodos = { id: G, subject: "la de todos", participants: [{ id: "a@lid", admin: "superadmin" }] };
    C.guardarVarios(client, { [G]: deTodos }, T0 + 20_000);
    assert.equal(await C.metadataAlDia(client, G, { ahora: T0 + 20_100 }), deTodos);
    assert.equal(await C.metadataAlDia(client, G, { ahora: T0 + 20_000 + 2 * C.CACHE_GRUPOS.REFRESCO_MIN_MS }), null);
    // And what a groups.update brought is taken as asked for long before, so it isn't.
    C.vaciar();
    C.aplicarCambioDeGrupo(client, deTodos);
    assert.equal(await C.metadataAlDia(client, G, { ahora: Date.now() + C.CACHE_GRUPOS.REFRESCO_MIN_MS }), null);

    // A refresh already on its way that takes long: the copy at hand is what the wait ends with, and it isn't taken.
    C.vaciar();
    responder = RESPONDE;
    await C.metadataDe(client, G, { fresca: true, ahora: T0 });
    C.CACHE_GRUPOS.ESPERA_MAX_MS = 30;
    demora = 300;
    const forzada = C.metadataDe(client, G, { fresca: true, ahora: T0 + 10_000 });
    assert.equal(await C.metadataAlDia(client, G, { ahora: T0 + 10_001 }), null);
    assert.ok(await forzada);
    // Once that one arrived, it's from a moment before this ask, and it does.
    assert.equal(await C.metadataAlDia(client, G, { ahora: T0 + 10_002 }), await forzada);
  } finally {
    console.error = errorReal;
    C.CACHE_GRUPOS.ESPERA_MAX_MS = topeReal;
    demora = 0;
    responder = RESPONDE;
  }
});

test("cache de grupos: si WhatsApp no contesta se usa la copia vieja", async () => {
  const client = cliente();
  const buena = await C.metadataDe(client, G, { ahora: T0 });

  const errorReal = console.error;
  console.error = () => {};
  try {
    responder = () => {
      throw new Error("timed out");
    };
    const vencida = await C.metadataDe(client, G, { ahora: T0 + C.CACHE_GRUPOS.VIDA_MS });
    assert.equal(vencida, buena, "vale más la lista de admins vieja que ninguna");

    // Never rejects: Baileys awaits this in the middle of sending a message, and a rejection would take the
    // message down with it.
    C.vaciar();
    consultas = [];
    assert.equal(await C.metadataDe(client, G, { ahora: T0 }), null, "sin copia previa devuelve null, no tira");
    assert.equal(await C.metadataDe(client, G, { ahora: T0 + 500 }), null);
    assert.equal(consultas.length, 1, "un grupo que falla no se vuelve a preguntar en cada mensaje");
    assert.equal(await C.metadataDe(client, G, { ahora: T0 + C.CACHE_GRUPOS.REFRESCO_MIN_MS }), null);
    assert.equal(consultas.length, 2, "pero se reintenta pasada la ventana: la falla puede ser pasajera");
  } finally {
    console.error = errorReal;
    responder = (jid) => ({ id: jid, subject: jid.split("@")[0], participants: [{ id: "a@lid", admin: "admin" }, { id: "b@lid" }] });
  }
});

test("cache de grupos: guardar deja copia en client.chats e invalidar la tira", async () => {
  const client = cliente();
  // pushMessage files the chat's last 40 messages here, and client.loadMessage() digs them out for the anti-delete:
  // if guardar replaced the entry instead of editing it, they'd go with it.
  client.chats[G] = { id: G, messages: { ABC: { key: { id: "ABC" } } } };
  await C.metadataDe(client, G, { ahora: T0 });
  assert.ok(client.chats[G].messages.ABC, "guardar la metadata no se lleva los mensajes del chat");
  assert.equal(client.chats[G].subject, "grupo", "los que leen client.chats directo siguen encontrándolo");
  assert.equal(client.chats[G].metadata.participants.length, 2);
  assert.equal(C.enCache(G, T0).subject, "grupo");
  assert.equal(C.enCache(G, T0 + C.CACHE_GRUPOS.VIDA_MS), null, "enCache no devuelve copias vencidas");

  C.invalidar(client, G);
  assert.equal(C.enCache(G, T0), null);
  assert.equal(client.chats[G].metadata, undefined, "también se va la copia de client.chats");
  await C.metadataDe(client, G, { ahora: T0 });
  assert.equal(consultas.length, 2, "después de invalidar se vuelve a preguntar");
});

test("cache de grupos: guardarVarios llena todo de una y nombreDeGrupo no pregunta si ya lo sabe", async () => {
  const client = cliente();
  const todos = { [G]: { id: G, subject: "grupo", participants: [] }, "otro@g.us": { id: "otro@g.us", subject: "otro", participants: [] } };
  assert.equal(C.guardarVarios(client, todos, T0), 2, "groupFetchAllParticipating llena todos los grupos gratis");
  assert.equal(C.estadisticas().grupos, 2);

  // A bulk load asked for before a forced refresh, and arriving after it, doesn't undo it.
  await C.metadataDe(client, G, { fresca: true, ahora: T0 + 1000 });
  C.guardarVarios(client, { [G]: { id: G, subject: "carga vieja", participants: [] } }, T0 + 500);
  assert.equal(C.enCache(G, T0 + 2000).subject, "grupo", "la carga masiva vieja no pisa el refresco forzado");
  consultas = [];

  assert.equal(await C.nombreDeGrupo(client, G), "grupo");
  assert.equal(consultas.length, 0, "el nombre salió del caché");
  assert.equal(await C.nombreDeGrupo(client, "nuevo@g.us"), "nuevo");
  assert.equal(consultas.length, 1, "uno que no estaba sí se pregunta");
  assert.equal(await C.nombreDeGrupo(client, "alguien@s.whatsapp.net"), "alguien@s.whatsapp.net", "un privado no tiene nombre de grupo");
});

// For whoever wants the number without asking WhatsApp (lib/estado-del-bot.js, for the hive's heartbeat): not
// estadisticas().grupos, which is the copies at hand.
test("cache de grupos: gruposConocidos es cuántos trajo la última carga entera, y una que falló lo deja como estaba", () => {
  const client = cliente();
  const grupo = (id) => ({ id, subject: id, participants: [] });
  C.guardarVarios(client, { [G]: grupo(G), "otro@g.us": grupo("otro@g.us"), "tercero@g.us": grupo("tercero@g.us") }, T0);
  assert.equal(C.gruposConocidos(), 3);
  // A group whose settings changed is out of the copies until someone asks, and still one the bot is in.
  C.invalidar(client, G);
  assert.equal(C.estadisticas().grupos, 2);
  assert.equal(C.gruposConocidos(), 3);
  // A query that failed says nothing about how many there are (lib/wa-socket.js hands it over as null).
  assert.equal(C.guardarVarios(client, null, T0 + 1), 0);
  assert.equal(C.guardarVarios(client, undefined, T0 + 2), 0);
  assert.equal(C.gruposConocidos(), 3);
  // Reconnecting empties the copies, and asks again.
  C.vaciar();
  assert.equal(C.estadisticas().grupos, 0);
  assert.equal(C.gruposConocidos(), 3);
  C.guardarVarios(client, { [G]: grupo(G) }, T0 + 3);
  assert.equal(C.gruposConocidos(), 1);
  // A bot that's in no group is told so by WhatsApp with an empty answer.
  C.guardarVarios(client, {}, T0 + 4);
  assert.equal(C.gruposConocidos(), 0);
});

test("cache de grupos: insertAllGroup pide todos los grupos por gruposParticipando y un fallo no cambia las copias", async () => {
  const fuente = fs.readFileSync(path.join(RAIZ, "lib", "wa-socket.js"), "utf8");
  const cargas = await nodosQue('Property[key.name="insertAllGroup"] CallExpression[callee.property.name="catch"] CallExpression[callee.name="gruposParticipando"]', fuente);
  assert.equal(cargas.length, 1, "lib/wa-socket.js ya no pide todos los grupos por su cuenta en insertAllGroup");
  const directas = await nodosQue('CallExpression[callee.property.name="groupFetchAllParticipating"]', fuente);
  assert.deepEqual(directas, [], "sin llamadas directas a groupFetchAllParticipating en lib/wa-socket.js");
});

test("cache de grupos: groups.update con la metadata entera la guarda, y un cambio de configuración solo invalida", () => {
  const client = cliente();
  // groupFetchAllParticipating() emits this event with the whole metadata of every group: it's already paid for.
  assert.ok(C.aplicarCambioDeGrupo(client, { id: G, subject: "grupo", participants: [{ id: "a@lid" }] }));
  assert.equal(C.enCache(G).participants.length, 1, "la metadata completa se guarda, no se tira");
  // Baileys may have held this event back for up to 30 s: with a copy still current, it doesn't replace it.
  assert.equal(C.aplicarCambioDeGrupo(client, { id: G, subject: "volcado viejo", participants: [] }), null);
  assert.equal(C.enCache(G).subject, "grupo", "un volcado de groups.update no pisa una copia vigente");

  // A settings change arrives partial, with no participants: that one can't be trusted as a full copy.
  assert.equal(C.aplicarCambioDeGrupo(client, { id: G, announce: true }), null);
  assert.equal(C.enCache(G), null, "y deja el grupo para volver a preguntar");
  assert.equal(consultas.length, 0, "nada de esto le pregunta a WhatsApp");
});

// The last copy of each group stays after reconnecting, and after a settings change, for who is who alone
// (ultimaCopia): the messages that arrive late after reconnecting reach .inactivos before the bot asks for the group.
// Never for who is an admin: the copy that serves that goes with vaciar, as before, and a query that fails after
// reconnecting still gives nothing. A chat of its own: the last copy outlives the vaciar() of every test.
test("cache de grupos: la última copia queda después de reconectar, solo para saber quién es quién", async () => {
  const client = cliente();
  const ULTIMA = "ultima@g.us";
  assert.equal(C.ultimaCopia(ULTIMA), null, "sin copia, nada");
  await C.metadataDe(client, ULTIMA, { ahora: T0 });
  C.vaciar();
  assert.deepEqual([C.enCache(ULTIMA, T0), C.ultimaCopia(ULTIMA)?.subject], [null, "ultima"], "la vigente se fue, la última no");
  C.invalidar(client, ULTIMA);
  assert.equal(C.ultimaCopia(ULTIMA)?.subject, "ultima", "un cambio de configuración no cambia quién está");
  const errorReal = console.error;
  console.error = () => {};
  const deSiempre = responder;
  try {
    responder = () => {
      throw new Error("rate-overlimit");
    };
    assert.equal(await C.metadataDe(client, ULTIMA, { fresca: true, ahora: T0 + 1000 }), null, "para los admins no sirve");
    responder = (jid) => ({ ...deSiempre(jid), subject: "la nueva" });
    await C.metadataDe(client, ULTIMA, { ahora: T0 + 1000 + C.CACHE_GRUPOS.REFRESCO_MIN_MS });
    assert.equal(C.ultimaCopia(ULTIMA)?.subject, "la nueva", "la que llega después es la última");
  } finally {
    console.error = errorReal;
    responder = deSiempre;
  }
});

test("cache de grupos: copiasVigentes da las copias dentro de su vida útil, y ninguna vencida ni de antes de reconectar", async () => {
  const client = cliente();
  const [UNO, DOS] = ["vigente1@g.us", "vigente2@g.us"];
  assert.deepEqual(C.copiasVigentes(T0), []);
  await C.metadataDe(client, UNO, { ahora: T0 });
  await C.metadataDe(client, DOS, { ahora: T0 + 60_000 });
  const ids = (ahora) => C.copiasVigentes(ahora).map((grupo) => grupo.id).sort();
  assert.deepEqual(ids(T0 + 60_000), [UNO, DOS]);
  assert.deepEqual(C.copiasVigentes(T0 + 60_000)[0].participants, [{ id: "a@lid", admin: "admin" }, { id: "b@lid" }], "cada una como la dio WhatsApp");
  assert.deepEqual(ids(T0 + C.CACHE_GRUPOS.VIDA_MS - 1), [UNO, DOS]);
  assert.deepEqual(ids(T0 + C.CACHE_GRUPOS.VIDA_MS), [DOS], "pasada su vida útil, no");
  assert.deepEqual(ids(T0 + 60_000 + C.CACHE_GRUPOS.VIDA_MS), []);
  C.vaciar();
  assert.deepEqual(ids(T0 + 60_000), [], "al reconectar, ninguna");
  assert.deepEqual(consultas, [UNO, DOS], "y no le pregunta a WhatsApp");
});

// Who is left with a group's backup when the bot is taken out of it (lib/copias-grupo.js) is decided by this copy,
// with nobody left to ask.
test("cache de grupos: la copia de esta conexión es el grupo como quedó tras su último cambio: no la de antes de reconectar, ni la de antes de un cambio que no se pudo ver", async () => {
  const client = cliente();
  const CHAT = "conexion@g.us";
  const { VIDA_MS, REFRESCO_MIN_MS } = C.CACHE_GRUPOS;
  assert.equal(await C.copiaDeEstaConexion(CHAT), null, "sin copia, nada");
  await C.metadataDe(client, CHAT, { ahora: T0 });
  assert.equal((await C.copiaDeEstaConexion(CHAT))?.subject, "conexion");
  C.invalidar(client, CHAT);
  assert.equal((await C.copiaDeEstaConexion(CHAT))?.subject, "conexion", "un cambio de configuración no cambia quién está");
  // Reconnected: the last copy stays, but the bot may have missed any number of changes.
  C.vaciar();
  assert.equal(C.ultimaCopia(CHAT)?.subject, "conexion");
  assert.equal(await C.copiaDeEstaConexion(CHAT), null, "la de antes de reconectar no");
  await C.metadataDe(client, CHAT, { ahora: T0 + 1000 });
  assert.equal((await C.copiaDeEstaConexion(CHAT))?.subject, "conexion", "la que llega después, sí");

  const errorReal = console.error;
  console.error = () => {};
  const deSiempre = responder;
  try {
    responder = () => {
      throw new Error("rate-overlimit");
    };
    // A routine query that fails says nothing of the group having changed.
    const rutina = T0 + 1000 + VIDA_MS;
    await C.metadataDe(client, CHAT, { ahora: rutina });
    assert.equal((await C.copiaDeEstaConexion(CHAT))?.subject, "conexion", "una consulta de rutina que falla no la saca");
    // Nor one that isn't even asked, WhatsApp having just failed to answer for the group.
    await C.metadataDe(client, CHAT, { ahora: rutina + 1 });
    assert.equal(consultas.length, 3, "no se le pregunta de nuevo enseguida");
    assert.equal((await C.copiaDeEstaConexion(CHAT))?.subject, "conexion");
    // A refresh asked for because it changed, that brings nothing: the copy is from before that change.
    const cambio = rutina + REFRESCO_MIN_MS;
    const antes = consultas.length;
    await C.metadataDe(client, CHAT, { fresca: true, ahora: cambio });
    assert.equal(consultas.length, antes + 1);
    assert.equal(await C.copiaDeEstaConexion(CHAT), null);
    assert.equal(C.ultimaCopia(CHAT)?.subject, "conexion", "para saber quién es quién sigue estando");
    // A whole load asked for before the change, that lands after it, doesn't make up for it; one asked for since does.
    C.guardarVarios(client, { [CHAT]: { id: CHAT, subject: "de antes", participants: [] } }, cambio - 1);
    assert.equal(await C.copiaDeEstaConexion(CHAT), null);
    C.guardarVarios(client, { [CHAT]: { id: CHAT, subject: "de después", participants: [] } }, cambio);
    assert.equal((await C.copiaDeEstaConexion(CHAT))?.subject, "de después");
    // The same for a refresh that isn't even asked, WhatsApp having just failed to answer for the group.
    const otraRutina = cambio + VIDA_MS;
    await C.metadataDe(client, CHAT, { ahora: otraRutina });
    assert.equal((await C.copiaDeEstaConexion(CHAT))?.subject, "de después");
    const sinPreguntar = consultas.length;
    await C.metadataDe(client, CHAT, { fresca: true, ahora: otraRutina + 1 });
    assert.equal(consultas.length, sinPreguntar, "no se le pregunta de nuevo enseguida");
    assert.equal(await C.copiaDeEstaConexion(CHAT), null);
    // And reconnecting forgets that too: what counts from then on is the copy that comes, whatever its date.
    C.vaciar();
    assert.equal(await C.copiaDeEstaConexion(CHAT), null);
    C.guardar(client, CHAT, { id: CHAT, subject: "al reconectar", participants: [] }, { ahora: T0 });
    assert.equal((await C.copiaDeEstaConexion(CHAT))?.subject, "al reconectar");
  } finally {
    console.error = errorReal;
    responder = deSiempre;
  }
});

// What a call gives, or "sigue esperando" if it's still waiting for an answer the test holds back: awaited as it is, a
// call that waits where it shouldn't would never come back, and the file would never end.
const pronto = async (promesa) => {
  const corte = new AbortController();
  try {
    return await Promise.race([promesa, esperar(1000, "sigue esperando", { signal: corte.signal })]);
  } finally {
    corte.abort();
  }
};

test("cache de grupos: con un refresco por un cambio en camino, la copia de esta conexión es la que ese refresco traiga, o ninguna si no trae", async () => {
  const client = cliente();
  const CHAT = "conexion@g.us";
  const deSiempre = responder;
  const errorReal = console.error;
  console.error = () => {};
  // WhatsApp takes its time: each ask waits here until the test lets it through, with what it's to answer.
  const esperando = [];
  responder = () => new Promise((resolve, reject) => esperando.push({ resolve, reject }));
  const lista = (subject) => ({ id: CHAT, subject, participants: [{ id: "a@lid", admin: "admin" }] });
  try {
    C.guardar(client, CHAT, lista("de antes"), { ahora: T0 });
    // A routine ask on its way says nothing of the group having changed: the copy at hand is the one.
    const rutina = C.metadataDe(client, CHAT, { ahora: T0 + C.CACHE_GRUPOS.VIDA_MS });
    assert.equal((await pronto(C.copiaDeEstaConexion(CHAT)))?.subject, "de antes");
    esperando.shift().resolve(lista("de rutina"));
    await rutina;
    assert.equal((await C.copiaDeEstaConexion(CHAT))?.subject, "de rutina");

    // The group changed, and the new list is on its way: the one at hand is from before that.
    const cambio = T0 + C.CACHE_GRUPOS.VIDA_MS + 1000;
    const refresco = C.metadataDe(client, CHAT, { fresca: true, ahora: cambio });
    let llego = null;
    const copia = C.copiaDeEstaConexion(CHAT).then((metadata) => (llego = metadata));
    await esperar(20);
    assert.equal(llego, null, "espera a la que viene");
    esperando.shift().resolve(lista("de después"));
    assert.equal((await copia)?.subject, "de después");
    await refresco;

    // And one that brings nothing leaves none to go by.
    const otro = cambio + C.CACHE_GRUPOS.REFRESCO_MIN_MS;
    const fallido = C.metadataDe(client, CHAT, { fresca: true, ahora: otro });
    const sinCopia = C.copiaDeEstaConexion(CHAT);
    esperando.shift().reject(new Error("forbidden"));
    assert.equal(await sinCopia, null);
    await fallido;
    assert.equal(consultas.length, 3, "y ella no le pregunta nada a WhatsApp");
  } finally {
    for (const { resolve } of esperando) resolve(null);
    console.error = errorReal;
    responder = deSiempre;
  }
});

test("cache de grupos: un rate-overlimit abre un enfriamiento para ese grupo y una respuesta exitosa lo cierra", async () => {
  const client = cliente();
  const deSiempre = responder;
  const errorReal = console.error;
  console.error = () => {};
  try {
    responder = () => {
      throw Object.assign(new Error("rate-overlimit"), { statusCode: 429, retryAfter: 120 });
    };
    assert.equal(await C.metadataDe(client, G, { ahora: T0 }), null);
    assert.equal(consultas.length, 1);
    const restante = C.enfriamientoRestante(T0);
    assert.ok(restante >= 120 * 1000 && restante <= C.CACHE_GRUPOS.RATE_LIMIT_MAX_MS, `enfriamiento ${restante}`);
    assert.equal(C.esRateLimit(Object.assign(new Error("sin detalle"), { statusCode: 429 })), true);
    assert.equal(C.estadisticas({ ahora: T0 }).rateLimits, 1);
    assert.equal(await C.metadataDe(client, "otro@g.us", { ahora: T0 + 1000 }), null);
    assert.equal(consultas.length, 2, "otro grupo hace su primera pregunta");
    assert.equal(await C.metadataDe(client, "otro@g.us", { ahora: T0 + 1000 + C.CACHE_GRUPOS.REFRESCO_MIN_MS + 1000 }), null);
    assert.equal(consultas.length, 2, "ese grupo no se vuelve a preguntar durante su enfriamiento");
    assert.ok(C.estadisticas({ ahora: T0 }).evitadasPorEnfriamiento >= 1);
    responder = deSiempre;
    const despues = T0 + restante + 1000;
    assert.equal((await C.metadataDe(client, G, { ahora: despues }))?.subject, "grupo");
    assert.equal(C.enfriamientoRestante(despues, G), 0);
    assert.equal(C.estadisticas({ ahora: despues }).ultimaConsultaExitosa, despues);
  } finally {
    console.error = errorReal;
    responder = deSiempre;
    demora = 0;
  }
});

test("cache de grupos: una consulta masiva exitosa conserva un enfriamiento individual vigente de 120 segundos", async () => {
  const client = cliente();
  const deSiempre = responder;
  const errorReal = console.error;
  console.error = () => {};
  try {
    responder = () => {
      throw Object.assign(new Error("rate-overlimit"), { statusCode: 429, retryAfter: 120 });
    };
    assert.equal(await C.metadataDe(client, G, { ahora: T0 }), null);
    assert.equal(consultas.length, 1);
    assert.equal(C.enfriamientoRestante(T0, G), 120 * 1000);

    let cargas = 0;
    client.groupFetchAllParticipating = async () => {
      cargas++;
      return {};
    };
    assert.deepEqual(await C.gruposParticipando(client, { ahora: T0 + 5000 }), {});
    assert.equal(cargas, 1);
    assert.equal(C.enfriamientoRestante(T0 + 5000, G), 115 * 1000);

    responder = deSiempre;
    assert.equal(await C.metadataDe(client, G, { ahora: T0 + 60 * 1000, fresca: true }), null);
    assert.equal(consultas.length, 1, "a los 60 segundos la consulta individual sigue bloqueada");
    assert.equal(C.enfriamientoRestante(T0 + 60 * 1000, G), 60 * 1000);

    assert.equal((await C.metadataDe(client, G, { ahora: T0 + 121 * 1000, fresca: true }))?.subject, "grupo");
    assert.equal(consultas.length, 2);
    assert.equal(C.enfriamientoRestante(T0 + 121 * 1000, G), 0);
  } finally {
    console.error = errorReal;
    responder = deSiempre;
    demora = 0;
  }
});

test("cache de grupos: rate-overlimits seguidos duplican el enfriamiento hasta el tope, y un éxito vuelve al inicial", async () => {
  const client = cliente();
  const deSiempre = responder;
  const errorReal = console.error;
  console.error = () => {};
  try {
    responder = () => {
      throw new Error("rate-overlimit");
    };
    let ahora = T0;
    await C.metadataDe(client, G, { ahora });
    const primero = C.enfriamientoRestante(ahora);
    assert.ok(primero >= C.CACHE_GRUPOS.RATE_LIMIT_INICIAL_MS / 2 && primero <= C.CACHE_GRUPOS.RATE_LIMIT_INICIAL_MS, `primero ${primero}`);
    ahora += primero + C.CACHE_GRUPOS.REFRESCO_MIN_MS + 1000;
    await C.metadataDe(client, G, { ahora });
    const segundo = C.enfriamientoRestante(ahora);
    assert.ok(segundo >= C.CACHE_GRUPOS.RATE_LIMIT_INICIAL_MS && segundo <= C.CACHE_GRUPOS.RATE_LIMIT_INICIAL_MS * 2, `segundo ${segundo}`);
    ahora += segundo + C.CACHE_GRUPOS.REFRESCO_MIN_MS + 1000;
    await C.metadataDe(client, G, { ahora });
    const tercero = C.enfriamientoRestante(ahora);
    assert.ok(tercero >= C.CACHE_GRUPOS.RATE_LIMIT_INICIAL_MS * 2 && tercero <= C.CACHE_GRUPOS.RATE_LIMIT_INICIAL_MS * 4, `tercero ${tercero}`);
    ahora += tercero + C.CACHE_GRUPOS.REFRESCO_MIN_MS + 1000;
    responder = deSiempre;
    assert.equal((await C.metadataDe(client, G, { ahora }))?.subject, "grupo");
    responder = () => {
      throw new Error("rate-overlimit");
    };
    ahora += C.CACHE_GRUPOS.REFRESCO_MIN_MS + 1000;
    await C.metadataDe(client, G, { ahora, fresca: true });
    const deNuevo = C.enfriamientoRestante(ahora);
    assert.ok(deNuevo >= C.CACHE_GRUPOS.RATE_LIMIT_INICIAL_MS / 2 && deNuevo <= C.CACHE_GRUPOS.RATE_LIMIT_INICIAL_MS, `de nuevo ${deNuevo}`);
  } finally {
    console.error = errorReal;
    responder = deSiempre;
    demora = 0;
  }
});

test("cache de grupos: cinco pedidos simultáneos que fallan comparten una consulta y la siguiente vuelve a preguntar", async () => {
  const client = cliente();
  const deSiempre = responder;
  const errorReal = console.error;
  console.error = () => {};
  try {
    demora = 20;
    responder = () => {
      throw new Error("timed out");
    };
    const todas = await Promise.all([1, 2, 3, 4, 5].map(() => C.metadataDe(client, G, { ahora: T0 })));
    assert.deepEqual(todas, [null, null, null, null, null]);
    assert.equal(consultas.length, 1);
    assert.equal(C.estadisticas().deduplicadas, 4);
    demora = 0;
    responder = deSiempre;
    assert.equal((await C.metadataDe(client, G, { ahora: T0 + C.CACHE_GRUPOS.REFRESCO_MIN_MS }))?.subject, "grupo");
    assert.equal(consultas.length, 2, "la promesa en vuelo quedó limpia tras el error");
  } finally {
    console.error = errorReal;
    demora = 0;
    responder = deSiempre;
  }
});

test("cache de grupos: gruposParticipando comparte una carga, guarda las copias y respeta el enfriamiento", async () => {
  const client = cliente();
  let cargas = 0;
  client.groupFetchAllParticipating = async () => {
    cargas++;
    await esperar(20);
    return { [G]: { id: G, subject: "grupo", participants: [] }, "otro@g.us": { id: "otro@g.us", subject: "otro", participants: [] } };
  };
  const todas = await Promise.all([C.gruposParticipando(client, { ahora: T0 }), C.gruposParticipando(client, { ahora: T0 }), C.gruposParticipando(client, { ahora: T0 })]);
  assert.equal(cargas, 1);
  assert.equal(todas[0], todas[1]);
  assert.equal(todas[0], todas[2]);
  assert.equal(C.enCache(G, T0)?.subject, "grupo");
  assert.equal(C.estadisticas({ ahora: T0 }).cargas, 1);

  C.vaciar();
  cargas = 0;
  client.groupFetchAllParticipating = async () => {
    cargas++;
    throw Object.assign(new Error("rate-overlimit"), { statusCode: 429 });
  };
  await assert.rejects(C.gruposParticipando(client, { ahora: T0 }), /rate-overlimit/);
  assert.ok(C.enfriamientoRestante(T0) > 0);
  await assert.rejects(C.gruposParticipando(client, { ahora: T0 + 1 }), /rate-overlimit/);
  assert.equal(cargas, 1);
  assert.equal(C.estadisticas({ ahora: T0 }).rateLimits, 1);
  assert.equal(await C.metadataDe(client, G, { ahora: T0 + 1 }), null);
  assert.equal(consultas.length, 0, "la metadata de un grupo tampoco se pregunta durante el enfriamiento de la carga masiva");
  const despues = T0 + C.enfriamientoRestante(T0) + 1000;
  client.groupFetchAllParticipating = async () => {
    cargas++;
    return {};
  };
  assert.deepEqual(await C.gruposParticipando(client, { ahora: despues }), {});
  assert.equal(cargas, 2, "la promesa en vuelo quedó limpia tras el error");
});

test("cache de grupos: una consulta en vuelo al vaciar no guarda su copia en la conexión nueva", async () => {
  const client = cliente();
  const deSiempre = responder;
  let soltar;
  const compuerta = new Promise((resolve) => (soltar = resolve));
  responder = (jid) => compuerta.then(() => ({ id: jid, subject: "antes de reconectar", participants: [{ id: "a@lid" }] }));
  try {
    const enCurso = C.metadataDe(client, G, { ahora: T0 });
    await esperar(10);
    assert.equal(consultas.length, 1);
    C.vaciar();
    soltar();
    assert.equal((await enCurso)?.subject, "antes de reconectar");
    assert.equal(C.enCache(G, T0), null);
    responder = deSiempre;
    assert.equal((await C.metadataDe(client, G, { ahora: T0 + 1000 }))?.subject, "grupo");
    assert.equal(consultas.length, 2);
  } finally {
    soltar();
    responder = deSiempre;
    demora = 0;
  }
});

test("cache de grupos: dos pedidos por minuto durante 24 horas resuelven del caché entre una consulta cada cinco minutos", async () => {
  const client = cliente();
  for (let minuto = 0; minuto < 24 * 60; minuto++) {
    const ahora = T0 + minuto * 60 * 1000;
    await C.metadataDe(client, G, { ahora });
    await C.metadataDe(client, G, { ahora });
  }
  assert.equal(consultas.length, 288);
  const estadisticas = C.estadisticas({ ahora: T0 + 24 * 60 * 60 * 1000 });
  assert.deepEqual([estadisticas.pedidos, estadisticas.misses, estadisticas.aciertos], [288, 288, 2592]);
});

test("cache de grupos: un pedido por minuto durante 24 horas, con frescura de REFRESCO_MIN_MS, pregunta ese grupo en cada pedido", async () => {
  const client = cliente();
  for (let minuto = 0; minuto < 24 * 60; minuto++) {
    const ahora = T0 + minuto * 60 * 1000;
    if (!C.enCache(G, ahora, C.CACHE_GRUPOS.REFRESCO_MIN_MS)) await C.metadataDe(client, G, { ahora, fresca: true });
    assert.ok(C.enCache(G, ahora, C.CACHE_GRUPOS.REFRESCO_MIN_MS), `copia fresca en el minuto ${minuto}`);
  }
  assert.equal(consultas.length, 24 * 60);
});

// ---------- consistency: scanning the source ----------
// The cache has one owner and one way into Baileys. None of this shows when it breaks: the bot keeps working, it just
// goes back to asking WhatsApp on every message it sends. Modelled on test/motivos.test.mjs.

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const MODULO = "lib/cache-grupos.js";
const rel = (archivo) => path.relative(RAIZ, archivo);
const archivosDe = (carpeta) =>
  fs
    .readdirSync(path.join(RAIZ, carpeta))
    .filter((f) => f.endsWith(".js"))
    .map((f) => path.join(RAIZ, carpeta, f));
const FUENTES = [...archivosDe("lib"), ...archivosDe("plugins"), path.join(RAIZ, "main.js"), path.join(RAIZ, "handle-message.js")];

// Every line of the repo that matches, as "file:line".
function lineasQueCoinciden(regex) {
  const encontradas = [];
  for (const archivo of FUENTES) {
    fs.readFileSync(archivo, "utf8")
      .split("\n")
      .forEach((linea, i) => {
        if (regex.test(linea)) encontradas.push(`${rel(archivo)}:${i + 1}`);
      });
  }
  return encontradas;
}

test("consistencia: main.js le sigue pasando cachedGroupMetadata al socket", async () => {
  // Without it, Baileys asks WhatsApp for the participant list on EVERY message the bot sends to a group
  // (messages-send.js:501-507), which is the shortest road to a ratelimit. It's one line in a big options object:
  // exactly the kind of thing a merge eats without anyone noticing. Read as code (nodosQue): in the options the socket
  // is made with, and out of this module.
  const main = fs.readFileSync(path.join(RAIZ, "main.js"), "utf8");
  const nodos = await nodosQue('Property[key.name="cachedGroupMetadata"], CallExpression[callee.name="makeWASocket"], Property[key.name="cachedGroupMetadata"] CallExpression[callee.name="metadataDe"]', main);
  const opcion = nodos.find((n) => n.type === "Property");
  assert.ok(opcion, "falta cachedGroupMetadata en las opciones del socket de main.js");
  const [opciones, nombre] = [opcion.parent, opcion.parent.parent.type === "VariableDeclarator" ? opcion.parent.parent.id.name : null];
  const socket = nodos.filter((n) => n.callee?.name === "makeWASocket");
  assert.ok(socket.some((s) => s.arguments[0] === opciones || (nombre && s.arguments[0]?.name === nombre)), "cachedGroupMetadata no está en las opciones con que se hace el socket");
  assert.ok(nodos.some((n) => n.callee?.name === "metadataDe"), `cachedGroupMetadata tiene que salir de ${MODULO}`);
});

test("consistencia: main.js le avisa al cache de los cambios de grupo y de chat", async () => {
  // Without these two the cache only learns about a change when its copy expires: a settings change, or disappearing
  // messages turned on, would take up to VIDA_MS to show. Another pair of lines a merge could eat without a sound. Each
  // change the event brings, with the client, read as code (nodosQue).
  const main = fs.readFileSync(path.join(RAIZ, "main.js"), "utf8");
  for (const [evento, funcion] of [["groups.update", "aplicarCambioDeGrupo"], ["chats.update", "aplicarCambioDeChat"]]) {
    const llamadas = await nodosQue(`CallExpression[callee.property.name="on"][arguments.0.value="${evento}"] CallExpression[callee.name="${funcion}"]`, main);
    assert.ok(llamadas.some((llamada) => esElCliente(llamada.arguments[0]) && recorreElEvento(llamada)), `falta el aviso de ${evento}`);
  }
});

test("consistencia: la metadata de grupos tiene un solo dueño", () => {
  assert.ok(FUENTES.length > 100, `se encontraron muy pocos archivos (${FUENTES.length}): el escaneo no está andando`);

  const piden = lineasQueCoinciden(/\.groupMetadata\(/);
  assert.equal(piden.filter((donde) => donde.startsWith(MODULO)).length, 1, `el escaneo no encuentra el pedido de ${MODULO}: no está andando`);
  const porSuCuenta = piden.filter((donde) => !donde.startsWith(MODULO));
  assert.deepEqual(porSuCuenta, [], `le piden la metadata a WhatsApp por su cuenta:\n${porSuCuenta.join("\n")}\n\nUsá metadataDe() de ${MODULO}.`);

  const escriben = lineasQueCoinciden(/\.metadata\s*=[^=]/).filter((d) => !d.startsWith(MODULO));
  assert.deepEqual(escriben, [], `escriben el cache sin pasar por ${MODULO}:\n${escriben.join("\n")}\n\nUsá guardar() o metadataDe().`);
});

test("consistencia: nadie muta los participants, que ahora son los del cache y no una copia por mensaje", () => {
  // Every plugin gets the very object the cache holds. A participants.sort() would corrupt it for the whole group
  // until the copy expires. Today nobody does it; this is the alarm for the day somebody tries.
  const mutan = lineasQueCoinciden(/participants\.(sort|push|splice|reverse|shift|pop|unshift|fill)\(/);
  assert.deepEqual(mutan, [], `mutan la lista de participantes compartida:\n${mutan.join("\n")}\n\nCopiala antes: [...participants].`);
});
