import { reiniciarDesde } from "../lib/actualizar.js";

// .reiniciar: the owner restarts the bot from WhatsApp, once an update in progress is over; the bot says so in the same
// chat when it's back (lib/actualizar.js).
const plugin = {};
plugin.cmd = ["reiniciar"];
plugin.onlyOwner = true;
plugin.menu = { tema: "owner", uso: ".reiniciar", emoji: "🔁", hace: "Reinicia el bot (si hay una actualización en curso, cuando termina) y avisa en el mismo chat cuando vuelve." };

plugin.run = async (m, { client }) => {
  try {
    await reiniciarDesde(m, client);
  } catch (e) {
    console.error("[reiniciar] ERROR:", e);
    await client.sendText(m.chat, "❌ Algo falló al reiniciarme. Mirá el log.", m).catch(() => {});
  }
};

export default plugin;
