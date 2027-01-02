import { textoConteo } from "../lib/conteo.js";
import { modoDeNombre, nombrandoPor } from "../lib/menciones.js";

const plugin = {};
plugin.cmd = ["conteo"];
plugin.onlyGroup = true;
plugin.menu = { tema: "extras", uso: ".conteo", emoji: "🏆", hace: "Los 10 que más hablan en el grupo y, abajo, los que más hablaron de los que ya no están: por apodo y sin arrobar; con nombres o numeros al final, por nombre de WhatsApp o por número. Si lo pide un admin o moderador sin nada más, arroba a los que están (con alias, no)." };

// .conteo: the ten who talk most in the group and, below, the ones who left (lib/conteo.js). Anyone can ask, and it
// tags nobody: by nickname, or with "nombres" or "numeros" by WhatsApp name or by the number the group shows each one
// with, and none for whoever the group doesn't show (lib/menciones.js). A plain .conteo from an admin or a moderator
// tags the ones in the group, as it did when it was theirs alone; with a word ("alias" for the nickname), not even
// theirs. It used to need the bot to be an admin, which a list doesn't.
plugin.run = async (m, { client, text, participants, isMod }) => {
  const { modo } = modoDeNombre(text, { porDefecto: null });
  const etiquetar = !modo && Boolean(isMod);
  const { texto, mentions } = nombrandoPor(modo || "apodo", () => textoConteo(m.chat, participants, { etiquetar, client }), { grupo: participants || [] });
  await (mentions.length ? client.sendText(m.chat, texto, m, { mentions }) : client.sendText(m.chat, texto, m));
};

export default plugin;
