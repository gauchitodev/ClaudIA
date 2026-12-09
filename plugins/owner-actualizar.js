import { actualizarDesde } from "../lib/actualizar.js";

// .actualizar: the owner brings the bot's new code, and its packages when they change, from WhatsApp; the bot restarts
// and says so in the same chat when it's back (lib/actualizar.js).
const plugin = {};
plugin.cmd = ["actualizar"];
plugin.onlyOwner = true;

plugin.run = async (m, { client }) => {
  try {
    await actualizarDesde(m, client);
  } catch (e) {
    console.error("[actualizar] ERROR:", e);
    await client.sendText(m.chat, "❌ Algo falló al actualizarme. Mirá el log.", m).catch(() => {});
  }
};

export default plugin;
