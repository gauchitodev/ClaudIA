import { test } from "node:test";
import assert from "node:assert/strict";
import { atrasoDeLlegada, procesarTanda } from "../whatsapp/tandas.js";

// A batch of incoming messages (one messages.upsert, conectar.js) used to go one message at a time: a chat whose
// replies were waiting their turn to be sent held up every other chat in the batch. Now it's in order within each chat,
// and the chats side by side.

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const msg = (chat, n) => ({ key: { remoteJid: chat, id: `${chat}-${n}` } });

test("tandas: un chat lento no frena a los otros, y dentro de cada chat se respeta el orden", async () => {
  const hechos = [];
  const procesar = async (m) => {
    if (m.key.remoteJid === "lento@g.us") await esperar(60);
    hechos.push(m.key.id);
  };
  await procesarTanda([msg("lento@g.us", 1), msg("lento@g.us", 2), msg("rapido@g.us", 1), msg("otro@g.us", 1), msg("rapido@g.us", 2)], procesar);
  assert.deepEqual(hechos.slice(0, 3), ["rapido@g.us-1", "otro@g.us-1", "rapido@g.us-2"], "los demás chats no esperaron al lento");
  assert.deepEqual(hechos.slice(3), ["lento@g.us-1", "lento@g.us-2"], "y el lento, en su orden");
});

test("tandas: lo que falla en un mensaje no corta el resto", async () => {
  const hechos = [];
  const errorReal = console.error;
  console.error = () => {};
  try {
    await procesarTanda([msg("a@g.us", 1), msg("a@g.us", 2), msg("b@g.us", 1)], async (m) => {
      if (m.key.id === "a@g.us-1") throw new Error("se rompió");
      hechos.push(m.key.id);
    });
  } finally {
    console.error = errorReal;
  }
  assert.deepEqual(hechos.sort(), ["a@g.us-2", "b@g.us-1"]);
  await procesarTanda(undefined, async () => assert.fail("no hay nada que procesar"));
});

// ---------- how late a message arrived (the dispatcher's 60-second cut) ----------
// The age used to be measured when the message got processed. A batch goes one message at a time and every reply
// waits its turn in the queue, so the last command of a busy batch could pass the 60 s mark while waiting and be
// dropped without a word.

test("atraso: se mide contra la llegada, no contra cuándo se procesa", async () => {
  const enviado = 1_800_000_000; // seconds, like messageTimestamp
  const llegada = enviado * 1000 + 2000; // it reached the bot 2 s after it was sent
  const m = { messageTimestamp: enviado, _llegada: llegada };
  // Processed 90 s later, after the rest of its batch: its age is still the 2 s it took to arrive.
  assert.equal(atrasoDeLlegada(m, llegada + 90_000), 2);
  assert.equal(atrasoDeLlegada({ messageTimestamp: enviado }, llegada + 90_000), 92, "sin marca de llegada mide contra ahora, como antes");

  // What the filter is for: a message delivered late, because the bot was offline, is still stale.
  assert.ok(atrasoDeLlegada({ messageTimestamp: enviado, _llegada: (enviado + 300) * 1000 }) > 60);
  // The timestamp may come as a protobuf Long, and a message with none isn't dropped.
  assert.equal(atrasoDeLlegada({ messageTimestamp: { toNumber: () => enviado }, _llegada: llegada }), 2);
  assert.equal(atrasoDeLlegada({ _llegada: llegada }), 0);
});
