import txt from "../lib/strings.js";

const plugin = {};
plugin.cmd = ["setbotname"];
plugin.onlyOwner = true;
plugin.menu = { tema: "owner", uso: ".setbotname", emoji: "✏️", hace: "Establece nombre al bot [no funciona con WhatsApp Business]" };

plugin.run = async (m, { client, text }) => {
  if (!text) return client.sendText(m.chat, txt.setbotnameNull, m);
  await client.updateProfileName(text);
  m.react("✔️");
};

export default plugin;
