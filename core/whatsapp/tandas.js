// A batch of incoming messages (one messages.upsert, conectar.js): in order within each chat, so the replies there
// don't get interleaved, and the chats side by side. The whole batch used to go one message at a time, and a chat whose
// replies were waiting their turn to be sent (ritmo.js has no ceiling) held up every other chat in the batch. Batches
// come above all when reconnecting; live, each message usually arrives in a batch of its own.

// procesar(m) handles one message; whatever it throws is its own problem, the rest of the batch goes on.
export async function procesarTanda(mensajes, procesar) {
  const porChat = new Map();
  for (const m of mensajes || []) {
    const chat = m?.key?.remoteJid || "";
    if (!porChat.has(chat)) porChat.set(chat, []);
    porChat.get(chat).push(m);
  }
  await Promise.all(
    [...porChat.values()].map(async (delChat) => {
      for (const m of delChat) {
        try {
          await procesar(m);
        } catch (e) {
          console.error(e);
        }
      }
    }),
  );
}

// How late a message reached the bot, in seconds: its own timestamp against the moment its batch arrived (conectar.js
// stamps it as m._llegada), not the moment it gets processed. A batch goes one message at a time in each chat and every
// reply waits its turn (envios.js), so the last message of a busy batch can take a while to be looked at, and that wait
// isn't the message's age. 0 when the message carries no timestamp.
export function atrasoDeLlegada(m, ahora = Date.now()) {
  const enviado = enviadoEn(m);
  if (!enviado) return 0;
  return ((m._llegada || ahora) - enviado) / 1000;
}

// When a message was sent, in ms, or 0 when it carries no timestamp.
// messageTimestamp may be a number or a protobuf Long.
export function enviadoEn(m) {
  const crudo = m?.messageTimestamp ?? m?.timestamp ?? 0;
  return (Number(typeof crudo?.toNumber === "function" ? crudo.toNumber() : crudo) || 0) * 1000;
}
