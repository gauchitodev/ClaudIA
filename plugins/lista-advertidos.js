import { advertidos, MAX_ADVERTENCIAS, getUser } from "../database-functions.js";
import { identidadesDe } from "../lib/identidad.js";
import { nombreDe, modoDeNombre, nombrandoPor } from "../lib/menciones.js";

// Who has warnings: in a group, that group's, for the moderators and the admins, who give and take them (.advertir,
// .unwarn); from a private chat, every group's, for the owner alone, since the roles are a group's (lib/roles.js,
// permisosDe) and in a private chat nobody else is a moderator. It used to be the owner's everywhere, and in no menu.
const plugin = {};
plugin.cmd = ["listaadv", "listaadvertidos", "advertidos"];
plugin.onlyMod = true;
plugin.menu = { tema: "admins", uso: ".listaadv", emoji: "📋", hace: "Quiénes tienen advertencias en el grupo y cuántas lleva cada uno, sin arrobar, por nombre de WhatsApp; con alias o numero al final, por apodo o por número." };

plugin.run = async (m, { client, text }) => {
  // By WhatsApp name, as .cumples goes: a nickname from the shop can be anything, and a list of warned people has to
  // say who they are. "alias" at the end names them by nickname, and "numero" by number (lib/menciones.js).
  const { modo } = modoDeNombre(text, { porDefecto: "nombres" });
  // In a group, that group's warnings; from a private chat, everyone's, with the group's name.
  const lista = advertidos(m.isGroup ? m.chat : null);
  if (!lista.length) return client.sendText(m.chat, "⚠️ No hay nadie con advertencias.", m);

  // They're named without being tagged: a list of warned people has no business notifying each of them. In the owner's
  // private chat, someone without a name shows their number, or failing that their LID, since "alguien" wouldn't say
  // who; in a group the whole group reads the list, and there it stays "alguien" (.id tells the owner who it is),
  // unless whoever asked wrote "numeros" (lib/menciones.js), which names everyone by their number.
  const quien = (lid) => {
    const u = getUser(lid);
    if (m.isGroup || (u?.apodo || u?.pushName || "").trim()) return nombreDe(lid);
    const { jid } = identidadesDe(lid);
    return jid ? `+${jid.split("@")[0]}` : lid.split("@")[0];
  };
  const lineas = nombrandoPor(modo, () => lista.map((u) => `│ ${quien(u.lid)} *(${u.warn}/${MAX_ADVERTENCIAS})*${m.isGroup ? "" : ` · ${client.chats?.[u.chat]?.subject || u.chat}`}`));

  await client.sendText(m.chat, `⚠️ \`USUARIOS ADVERTIDOS\` ⚠️\n\n│ *Total : ${lista.length}*\n│ - - - - - - - - -\n${lineas.join("\n")}`, m);
};

export default plugin;
