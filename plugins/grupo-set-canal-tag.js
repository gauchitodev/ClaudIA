import { updateChat } from "../database-functions.js";
import { ETIQUETA_MAX, borrarEtiqueta, canalDelBot, etiquetaDelCanal, gruposConEtiqueta, guardarEtiqueta, limpiarEtiqueta, nombreDeCanal, olvidarMostrado } from "../lib/canal.js";

// .setcanaltag: the name on top of what goes out as forwarded from the bot's channel (lib/canal.js), in place of the
// channel's own. It shows only where the channel goes as forwarded (.mostrarcanal on and .canalreenviado on): the link
// at the foot, the other way, keeps the channel's name in its preview.
//   In a group, its admins' (WhatsApp's or the bot's) and the owner's: that group's, over the bot's;
//   by private, the owner's alone: the bot's, for every group that didn't choose one.
//   .setcanaltag <text>: that text, as it was typed (HOLAAAAAA stays in capitals), in one line, up to 100 characters;
//   .setcanaltag alone: back to what shows without it (in a group, the bot's or the channel's name; by private, the
//   channel's name), saying which text it took away.
// Neither is the channel's: they hold through .setcanal and .rmcanal.
const plugin = {};
plugin.cmd = ["setcanaltag"];
plugin.onlyAdmin = true;
plugin.menu = { tema: "config", uso: ".setcanaltag [texto]", emoji: "📣", hace: "Lo que sale arriba de lo reenviado desde el canal en el grupo (donde está .canalreenviado on), en lugar de su nombre, como .setcanaltag HOLAAAAAA; sin texto, vuelve al de siempre. Por privado, el owner pone el de los grupos que no eligieron uno." };

plugin.run = async (m, { client, text = "", chat = {}, usedPrefix = ".", isOwner = false }) => {
  const responder = (texto) => client.sendText(m.chat, texto, m);
  const canal = canalDelBot();
  const nombre = canal?.nombre ? nombreDeCanal(canal) : "";
  const delCanal = nombre ? `el nombre del canal, ${nombre}` : "el nombre del canal";
  const sinCanal = canal ? "" : ` Todavía no hay canal: ${isOwner ? "elegilo" : "lo elige el owner del bot"} con ${usedPrefix}setcanal <link del canal>.`;
  const etiqueta = limpiarEtiqueta(text);
  if ([...etiqueta].length > ETIQUETA_MAX) return responder(`Es muy largo: el nombre de arriba de lo reenviado puede tener hasta ${ETIQUETA_MAX} caracteres.`);

  if (!String(m.chat).endsWith("@g.us")) {
    const propios = gruposConEtiqueta();
    const otros = propios ? ` En ${propios === 1 ? "un grupo" : `${propios} grupos`} sale el que eligieron ahí.` : "";
    if (!etiqueta) {
      const habia = borrarEtiqueta();
      if (habia) return responder(`📣 Listo: saqué «${habia}». Arriba de lo reenviado desde el canal vuelve a salir ${delCanal}.${otros}${sinCanal}`);
      return responder(`📣 Ya estaba así: arriba de lo reenviado desde el canal sale ${delCanal}. ${usedPrefix}setcanaltag <texto> pone otro.${otros}${sinCanal}`);
    }
    if (etiqueta === etiquetaDelCanal()) return responder(`📣 Ya estaba así: arriba de lo reenviado desde el canal sale «${etiqueta}».${otros}${sinCanal}`);
    guardarEtiqueta(etiqueta);
    return responder(
      `📣 Listo: arriba de lo reenviado desde el canal sale «${etiqueta}»${nombre ? ` en vez de ${nombre}` : ""}. Se ve donde el canal sale reenviado (${usedPrefix}canalreenviado on); ${usedPrefix}setcanaltag solo vuelve al nombre del canal.${otros}${sinCanal}`,
    );
  }

  // The group's: without it, the bot's shows, or else the channel's name.
  const delBot = etiquetaDelCanal();
  const sinElDelGrupo = delBot ? `«${delBot}», el de todos los grupos` : delCanal;
  const habia = chat.canalEtiqueta || "";
  if (!etiqueta) {
    if (!habia) return responder(`📣 Ya estaba así: en este grupo, arriba de lo reenviado desde el canal sale ${sinElDelGrupo}. ${usedPrefix}setcanaltag <texto> pone otro.${sinCanal}`);
    updateChat(m.chat, { canalEtiqueta: "" });
    return responder(`📣 Listo: saqué «${habia}». En este grupo, arriba de lo reenviado desde el canal vuelve a salir ${sinElDelGrupo}.${sinCanal}`);
  }
  if (etiqueta === habia) return responder(`📣 Ya estaba así: en este grupo, arriba de lo reenviado desde el canal sale «${etiqueta}».${sinCanal}`);
  updateChat(m.chat, { canalEtiqueta: etiqueta });
  olvidarMostrado(m.chat);
  // Where it already goes as forwarded, this very answer shows it.
  const falta = chat.mostrarCanal !== 1 ? `${usedPrefix}mostrarcanal on y ${usedPrefix}canalreenviado on` : chat.canalReenviado !== 1 ? `${usedPrefix}canalreenviado on` : "";
  const cuando = falta ? ` Se ve cuando acá el canal sale reenviado: ${falta}.` : "";
  return responder(`📣 Listo: en este grupo, arriba de lo reenviado desde el canal sale «${etiqueta}».${cuando}${sinCanal}`);
};

export default plugin;
