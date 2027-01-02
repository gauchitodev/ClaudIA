import { copiaDeEstaConexion, invalidar, metadataAlDia } from "../lib/cache-grupos.js";
import { despedirse } from "../lib/copias-grupo.js";
import { pausa } from "../lib/pausas.js";
import txt from "../lib/strings.js";

const plugin = {};
plugin.cmd = ["leave"];
plugin.onlyGroup = true;
plugin.onlyOwner = true;
plugin.menu = { tema: "owner", uso: ".leave", emoji: "👋🏻", hace: "El bot se saldrá del grupo; antes le deja el backup del grupo, por privado, a quien lo creó (si no está, a sus admins)." };

plugin.run = async (m, { client }) => {
  if (!m.isGroup) return client.sendText(m.chat, "No es un grupo", m);
  // Whoever runs the group is left with its backup, by private, before the bot goes (lib/copias-grupo.js): once it's
  // out there's nobody to ask it of. By who's who in the group right now, while WhatsApp still says; and if it doesn't
  // answer, by the group as of its last change, as when the bot is taken out of one. That one is read first: after an
  // ask that brought nothing, the copy at hand can't be told from one that's from before a change.
  const deAntes = await copiaDeEstaConexion(m.chat);
  await despedirse(client, m.chat, { metadata: (await metadataAlDia(client, m.chat)) || deAntes });
  await client.sendText(m.chat, txt.leaveGroup, null);
  await pausa(2000);
  await client.groupLeave(m.chat);
  invalidar(client, m.chat);
};

export default plugin;
