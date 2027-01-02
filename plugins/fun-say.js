import txt from "../lib/strings.js";

// The bot says the text as its own, without quoting whoever asked: it's for admins and moderators, because
// otherwise anyone can make it talk and no trace is left of who wrote it.
const plugin = {};
plugin.cmd = ["say", "decir"];
plugin.diversion = true;
plugin.onlyGroup = true;
plugin.botAdmin = true;
plugin.onlyMod = true;
plugin.menu = { tema: "admins", uso: ".say <texto>", emoji: "🗣️", hace: "El bot lo repite como propio." };

plugin.run = async (m, { client, text: unaLinea, textoCompleto }) => {
  // The text as it was typed, line breaks included (textoCompleto, lib/comandos.js); whoever calls it directly may
  // pass just text.
  const text = textoCompleto ?? unaLinea;
  if (!text) return client.sendText(m.chat, txt.sayText, m);
  await client.sendText(m.chat, text, null);
};

export default plugin;
