import { reiniciarDesde } from "../lib/actualizar.js";

// .reiniciar: the owner restarts the bot from WhatsApp, once an update in progress is over; the bot says so in the same
// chat when it's back (lib/actualizar.js).
const plugin = {};
plugin.cmd = ["reiniciar"];
plugin.onlyOwner = true;

plugin.run = async (m, { client }) => {
  try {
    await reiniciarDesde(m, client);
  } catch (e) {
    console.error("[reiniciar] ERROR:", e);
    await client.sendText(m.chat, "❌ Algo falló al reiniciarme. Mirá el log.", m).catch(() => {});
  }
};

export default plugin;
