import { textoSalud } from "../lib/salud.js";

// .salud: how steady the bot's setup has been and how exposed its number is, each out of 100 (lib/salud.js). For
// whoever .estado is for.
const plugin = {};
plugin.cmd = ["salud"];
plugin.onlyMod = true;

plugin.run = async (m, { client }) => {
  await client.sendText(m.chat, textoSalud(), m);
};

export default plugin;
