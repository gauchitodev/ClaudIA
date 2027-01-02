import { updateUserInGroup } from "../database-functions.js";
import { destinatarioActual, esElBot, esOwnerDe } from "../lib/identidad.js";
import { impedimentoParaModerar } from "../lib/roles.js";
import txt from "../lib/strings.js";

// The aliases that LIFT the mute. The rest of plugin.cmd applies it. They come from a single list so a new alias
// can't end up declared as a command but interpreted backwards.
const QUITAN_SILENCIO = ["desilenciar", "unmute"];

const plugin = {};
plugin.cmd = ["silenciar", "mute", "silencio", "hacesilencio", ...QUITAN_SILENCIO];
plugin.comandos = [["silenciar", "mute", "silencio", "hacesilencio"], QUITAN_SILENCIO];
plugin.onlyGroup = true;
plugin.botAdmin = true;
plugin.onlyMod = true;
plugin.menu = [
  { tema: "admins", uso: ".silenciar @mención", emoji: "🔇", hace: "Silencia un participante. También .mute" },
  { tema: "admins", uso: ".desilenciar @mención", emoji: "🔇", hace: "Desilencia un participante. También .unmute" },
];

plugin.run = async (m, { client, text, usedPrefix, command, participants, isOwner, isWaAdmin }) => {
  // Like the rest of the moderation: the identity is resolved before writing, and the mute belongs to this group.
  const { quien, filas, lid, jid, mencionado, participante } = await destinatarioActual(client, m, text, participants);
  if (!mencionado) return client.sendText(m.chat, txt.defaultWho(usedPrefix, command), m);
  if (esElBot([lid, jid], client)) return client.sendText(m.chat, txt.defaultWho(usedPrefix, command), m);

  // leave the bot's owners alone
  if (esOwnerDe([mencionado, lid, jid])) return m.react("❌");
  if (!quien) return client.sendText(m.chat, "No existen datos del usuario, puede que aun no haya enviado mensajes", m);

  const silenciar = !QUITAN_SILENCIO.includes(command);
  // A muted person has every message deleted by the bot: that only goes from strictly above, like .kick. Lifting a
  // mute harms nobody, so it has no such check.
  if (silenciar) {
    const impedimento = impedimentoParaModerar(m.chat, { lid: m.sender, esOwner: isOwner, esAdminWhatsApp: isWaAdmin }, { lid: lid || quien, jid, esAdminWhatsApp: Boolean(participante?.admin) }, participants);
    if (impedimento) return client.sendText(m.chat, `No lo puedo silenciar: ${impedimento}`, m);
  }
  // On every row of theirs (lib/identidad.js, filasDe): their messages from a group that lists people by number may
  // bring the number alone, and the bot reads the row kept under it.
  const guardados = filas.map((fila) => updateUserInGroup(fila, m.chat, { mute: silenciar }));
  if (!guardados.every(Boolean)) return client.sendText(m.chat, "No pude guardar el cambio.", m);
  m.react("☑️");
};

export default plugin;
