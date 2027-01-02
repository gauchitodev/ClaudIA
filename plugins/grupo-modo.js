import { aplicarModo, textoModo } from "../lib/modo.js";

const plugin = {};
plugin.cmd = ["modo"];
plugin.onlyGroup = true;
plugin.onlyAdmin = true;
plugin.menu = { tema: "config", uso: ".modo compraventa|amigos", emoji: "⚙️", hace: "Apaga o prende todo eso de una, según el tipo de grupo." };

// .modo compraventa / .modo amigos flip all the "group of friends" switches at once · .modo shows how it stands
plugin.run = async (m, { client, text }) => {
  if (!(text || "").trim()) return client.sendText(m.chat, textoModo(m.chat), m);
  const r = aplicarModo(m.chat, text);
  return client.sendText(m.chat, r.ok ? r.mensaje : `❌ ${r.error}`, m);
};

export default plugin;
