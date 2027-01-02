import { textoConsumo } from "../lib/consumo-ia.js";

// .consumo: what the AI cost over the last 30 days (or the days asked for), by model, with the month at that pace
// (lib/consumo-ia.js). For admins, in the group where they are one, and for the owner anywhere, private included.
const plugin = {};
plugin.cmd = ["consumo", "gastoia"];
plugin.onlyAdmin = true;
plugin.conElBotApagado = true;
plugin.menu = { tema: "admins", uso: ".consumo", emoji: "🧮", hace: "Solo admins: cuánto costó la IA del bot en los últimos 30 días, por modelo y con lo que daría el mes; .consumo 7 para otro período." };

plugin.run = async (m, { client, args }) => {
  const dias = Math.min(365, Math.max(1, parseInt(args[0], 10) || 30));
  await client.sendText(m.chat, textoConsumo(dias), m);
};

export default plugin;
