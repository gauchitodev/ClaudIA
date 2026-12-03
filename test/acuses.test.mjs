import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { acuseDe, queHacer, vigilarSinAtender } from "../lib/acuses.js";

// lib/acuses.js: the <status> stanza Baileys never acked, which made WhatsApp close the stream every 50 minutes.

const STATUS = { tag: "status", attrs: { id: "AC2E7D22BE5166C521CA4FE518B8B2C1", from: "s.whatsapp.net", type: "media" } };

test("acuses: el <status> se confirma como WhatsApp Web, con su id, clase y tipo", () => {
  assert.equal(queHacer(STATUS), "confirmar");
  assert.deepEqual(acuseDe(STATUS), { tag: "ack", attrs: { id: STATUS.attrs.id, to: "s.whatsapp.net", class: "status", type: "media" } });
});

test("acuses: lo que Baileys ya atiende no se toca, y lo demás sin atender solo se anota", () => {
  for (const tag of ["message", "receipt", "notification", "call", "ack", "iq", "presence", "chatstate", "ib"]) assert.equal(queHacer({ tag, attrs: { id: "x", from: "y" } }), null);
  assert.equal(queHacer({ tag: "algo-nuevo", attrs: { id: "x", from: "y" } }), "anotar");
  assert.equal(queHacer({ tag: "status", attrs: { type: "media" } }), "anotar"); // without an id there is nothing to ack
});

test("acuses: con el socket, un <status> que llega se confirma una vez por llegada, y se avisa una sola vez por tipo", async () => {
  const enviados = [];
  const avisos = [];
  const logReal = console.log;
  console.log = (t) => avisos.push(t);
  try {
    const client = { ws: new EventEmitter(), sendNode: async (n) => enviados.push(n) };
    vigilarSinAtender(client);
    client.ws.emit("frame", STATUS);
    client.ws.emit("frame", { ...STATUS, attrs: { ...STATUS.attrs, id: "OTRO" } });
    client.ws.emit("frame", { tag: "message", attrs: { id: "m", from: "a" } });
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(enviados.map((n) => n.attrs.id), [STATUS.attrs.id, "OTRO"]);
    assert.equal(avisos.filter((a) => a.startsWith("[acuses]")).length, 1);
  } finally {
    console.log = logReal;
  }
});
