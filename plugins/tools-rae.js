import { definir } from "../lib/rae.js";

// .rae <word or phrase>: definitions from the RAE dictionary.
const plugin = {};
plugin.cmd = ["rae", "definicion"];
plugin.botAdmin = true;
plugin.menu = { tema: "extras", uso: ".rae <palabra>", emoji: "📚", hace: "Definición de la RAE (ej: .rae mal de ojo)." };

plugin.run = async (m, { client, text, usedPrefix, command }) => {
  if (!text?.trim()) return client.sendText(m.chat, `¿Qué palabra? Ejemplo: ${usedPrefix}${command} chivito, o una expresión: ${usedPrefix}${command} mal de ojo`, m);
  await client.sendPresenceUpdate?.("composing", m.chat);
  await client.sendText(m.chat, await definir(text), m);
};

export default plugin;
