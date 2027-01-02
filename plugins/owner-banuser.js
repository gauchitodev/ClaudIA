import { updateUser } from "../database-functions.js";
import { destinatarioActual, esElBot, esOwnerDe } from "../lib/identidad.js";
import txt from "../lib/strings.js";

const plugin = {};
plugin.cmd = ["banuser", "unbanuser"];
plugin.comandos = plugin.cmd.map((nombre) => [nombre]);
plugin.menu = [
  { tema: "admins", uso: ".unbanuser @mención", emoji: "☑️", hace: "Solo admins: le levanta el ban del bot (vale en todos los grupos) y le devuelve la música si se quedó sin ella por pedirla muchas veces." },
  { tema: "owner", uso: ".banuser", emoji: "🚫", hace: "Banea al participante, no podrá usar el bot (si maneja un grupo, por privado le siguen andando .backupgrupo y .restaurargrupo)." },
];

// Banning is the owner's; lifting a ban, a group's admins' too (isAdmin: the owner, WhatsApp's admins and the bot's).
// A ban is from the whole bot, so an admin who lifts it lifts it in every group.
plugin.run = async (m, { client, text, usedPrefix, command, participants, isOwner, isAdmin }) => {
  if (command === "banuser" && !isOwner) return client.sendText(m.chat, txt.onlyOwner, m);
  if (command === "unbanuser" && !isAdmin) return client.sendText(m.chat, txt.onlyAdmin, m);

  // The mention may arrive as a LID or as a number: it's resolved to an id that exists before writing, because an
  // UPDATE against a row that isn't there used to pass as good.
  const { quien, filas, lid, jid, mencionado } = await destinatarioActual(client, m, text, participants);
  if (!mencionado) return client.sendText(m.chat, txt.defaultWho(usedPrefix, command), m);
  if (esElBot([lid, jid], client)) return client.sendText(m.chat, txt.defaultWho(usedPrefix, command), m);

  // leave the bot's owners alone (this used to call getUser without importing it, so the command always blew up)
  if (esOwnerDe([mencionado, lid, jid])) return m.react("❌");
  if (!quien) return client.sendText(m.chat, "No tengo registro de esa persona todavía: que escriba algo y probá de nuevo.", m);

  // On every row of theirs (lib/identidad.js, filasDe): their commands from a group that lists people by number may
  // bring the number alone, and the bot reads the row kept under it.
  // Lifting a ban gives the music back too, if they were left without it (plugins/dl-youtube.js).
  const cambio = command === "banuser" ? { banned: true } : { banned: false, sinMusicaHasta: 0 };
  const guardados = filas.map((fila) => updateUser(fila, cambio));
  if (!guardados.every(Boolean)) return client.sendText(m.chat, "No pude guardar el cambio.", m);
  m.react("☑️");
};

export default plugin;
