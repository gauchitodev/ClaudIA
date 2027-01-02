import { actualizarDesde } from "../lib/actualizar.js";

// .actualizar: the owner brings the bot's new code from WhatsApp, and its packages when they change or the installed ones
// aren't the ones the code asks for; the bot restarts and says so in the same chat when it's back (lib/actualizar.js).
const plugin = {};
plugin.cmd = ["actualizar"];
plugin.onlyOwner = true;
plugin.menu = { tema: "owner", uso: ".actualizar", emoji: "🆙", hace: "Trae el código nuevo de su rama (y los paquetes, si cambian o no son los que pide el código), reinicia el bot y avisa en el mismo chat cuando vuelve." };

plugin.run = async (m, { client }) => {
  try {
    await actualizarDesde(m, client);
  } catch (e) {
    console.error("[actualizar] ERROR:", e);
    await client.sendText(m.chat, "❌ Algo falló al actualizarme. Mirá el log.", m).catch(() => {});
  }
};

export default plugin;
