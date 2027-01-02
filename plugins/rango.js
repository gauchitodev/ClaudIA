import { getUser } from "../database-functions.js";
import { lidMencionadoActual } from "../lib/identidad.js";
import { textoRango, textoRangos } from "../lib/rangos.js";

const plugin = {};
plugin.cmd = ["rango", "rangos"];
plugin.comandos = plugin.cmd.map((nombre) => [nombre]);
plugin.onlyGroup = true;
plugin.menu = { tema: "extras", uso: ".rango", emoji: "🎖️", hace: "Tu rango por antigüedad y actividad; .rangos muestra la escalera y .toprangos, los de rango más alto del grupo con sus días y mensajes (con nombres o numeros al final, por nombre de WhatsApp o por número)." };

// .rango → your rank and what's left to the next · .rango @person → someone else's · .rangos → the ladder
plugin.run = async (m, { client, command, text, participants }) => {
  if (command === "rangos") return client.sendText(m.chat, textoRangos(), m);

  const lid = await lidMencionadoActual(client, m, text, participants) || m.sender;

  const user = getUser(lid);
  if (!user) return client.sendText(m.chat, "No tengo datos de esa persona todavía. Cuando escriba algo en el grupo, la conozco.", m);

  const r = textoRango(m.chat, lid, user, lid === m.sender);
  await client.sendMessage(m.chat, { text: r.texto, mentions: r.mentions }, { quoted: m });
};

export default plugin;
