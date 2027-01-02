import { textoIniciativa } from "../lib/iniciativa.js";
import { activarIniciativa, desactivarIniciativa } from "../lib/vistazos.js";
import txt from "../lib/strings.js";
import { leerInterruptor } from "../lib/comandos.js";

// .iniciativa: how Claudia's initiative is going in this group · .iniciativa on|off (admins). It isn't one more switch
// of config-on-off.js: those need the bot to be a group admin, and this one has a status to show.
const plugin = {};
plugin.cmd = ["iniciativa"];
plugin.onlyGroup = true;
plugin.menu = { tema: "config", uso: ".iniciativa on|off", emoji: "🙋", hace: "Claudia participa sola de vez en cuando (reacciona o comenta). Sin nada, muestra cómo viene.", paraTodosEnParte: true };

plugin.run = async (m, { client, args, isAdmin, isOwner }) => {
  const estado = leerInterruptor(args[0]);
  if (estado !== null) {
    if (!isAdmin && !isOwner) return client.sendText(m.chat, txt.onlyAdmin, m);
    if (!estado) {
      desactivarIniciativa(m.chat);
      return client.sendText(m.chat, "🙋 Listo, vuelvo a hablar solo cuando me nombran.", m);
    }
    activarIniciativa(m.chat);
    return client.sendText(m.chat, "🙋 Listo: desde ahora a veces miro el grupo por mi cuenta (unas pocas veces por día, nunca de noche) y, si viene al caso, reacciono o comento algo. .iniciativa off lo apaga.", m);
  }
  await client.sendText(m.chat, textoIniciativa(m.chat), m);
};

export default plugin;
