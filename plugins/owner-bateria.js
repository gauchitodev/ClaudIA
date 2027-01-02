import { leerBateria, estadoBateria, SIN_BATERIA } from "../lib/bateria.js";

// .bat: the battery of the phone or tablet the bot runs on (see lib/bateria.js). .estado has the same in one line.
// For the admins (WhatsApp's or the bot's) and the owner, who counts as one anywhere (permisosDe, lib/roles.js).
const plugin = {};
plugin.cmd = ["bat", "bateria"];
plugin.onlyAdmin = true;
plugin.menu = { tema: "admins", uso: ".bat", emoji: "🔋", hace: "Solo admins: batería del teléfono o la tablet donde corre el bot (necesita Termux:API)." };

plugin.run = async (m, { client }) => {
  const b = await leerBateria();
  if (!b) return client.sendText(m.chat, SIN_BATERIA, m);

  const estado = estadoBateria(b.estado);
  const temperatura = Number.isFinite(b.temperatura) ? `\n🌡️ Temperatura: ${b.temperatura.toFixed(1)} °C` : "";
  return client.sendText(m.chat, `🔋 Batería: *${b.porcentaje}%*${estado ? ` (${estado})` : ""}${temperatura}`, m);
};

export default plugin;
