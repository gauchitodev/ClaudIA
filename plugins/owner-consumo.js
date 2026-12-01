import { textoConsumo } from "../lib/consumo-ia.js";

// .consumo: what the AI cost over the last 30 days (or the days asked for), by model, with the month at that pace
// (lib/consumo-ia.js). The owner's alone, and only in private: it's the bot's bill, not a group's business, so in a
// group it just says where to ask.
const plugin = {};
plugin.cmd = ["consumo", "gastoia"];
plugin.onlyOwner = true;
plugin.conElBotApagado = true;

plugin.run = async (m, { client, args }) => {
  if (m.isGroup) return client.sendText(m.chat, "🧮 Eso te lo paso solo por privado: escribime .consumo ahí.", m);
  const dias = Math.min(365, Math.max(1, parseInt(args[0], 10) || 30));
  await client.sendText(m.chat, textoConsumo(dias), m);
};

export default plugin;
