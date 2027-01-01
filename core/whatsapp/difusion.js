// What the bot sends to several groups on its own: a question for the day, a recap, a reminder for everyone... Each
// group has its own queue (ritmo.js), so all of that used to go out to every group in the same second: a number writing
// to ten groups at once, unasked, is the very picture of spam to WhatsApp. What runs inside enDifusion is a broadcast,
// and envios.js spaces its sends to groups among themselves (esperarTurnoDifusion, ritmo.js). The mark lives in the
// async context, so the timers and promises a broadcast starts carry it, and what answers people never does.
//
// It's for the bot's scheduled work to run inside. Whatever is started from there and then answers people, as a game's
// own timer, leaves it with fueraDeDifusion; and so does everything Baileys emits (conectar.js): a send that makes
// Baileys open a buffer or reconnect mustn't leave the incoming messages inside a broadcast.
import { AsyncLocalStorage } from "node:async_hooks";

const difusion = new AsyncLocalStorage();

export const enDifusion = (fn) => difusion.run(true, fn);
export const esDifusion = () => difusion.getStore() === true;
export const fueraDeDifusion = (fn) => difusion.exit(fn);
