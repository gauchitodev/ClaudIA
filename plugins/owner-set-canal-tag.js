import { ETIQUETA_MAX, borrarEtiqueta, canalDelBot, etiquetaDelCanal, guardarEtiqueta, limpiarEtiqueta, nombreDeCanal } from "../lib/canal.js";

// .setcanaltag: the name on top of what goes out as forwarded from the bot's channel (lib/canal.js), in place of the
// channel's own, the owner's alone, from anywhere. It shows only where the channel goes as forwarded (.mostrarcanal on
// and .canalreenviado on): the link at the foot, the other way, keeps the channel's name in its preview.
//   .setcanaltag <text>: that text, as it was typed (HOLAAAAAA stays in capitals), in one line, up to 100 characters;
//   .setcanaltag alone: back to the channel's name, saying which text it took away.
// It's the bot's, not the channel's: it holds through .setcanal and .rmcanal.
const plugin = {};
plugin.cmd = ["setcanaltag"];
plugin.onlyOwner = true;

plugin.run = async (m, { client, text = "", usedPrefix = "." }) => {
  const responder = (texto) => client.sendText(m.chat, texto, m);
  const canal = canalDelBot();
  const nombre = canal?.nombre ? nombreDeCanal(canal) : "";
  const sinCanal = canal ? "" : ` Todavía no hay canal: elegilo con ${usedPrefix}setcanal <link del canal>.`;
  const etiqueta = limpiarEtiqueta(text);

  if (!etiqueta) {
    const delCanal = nombre ? `el nombre del canal, ${nombre}` : "el nombre del canal";
    const habia = borrarEtiqueta();
    if (habia) return responder(`📣 Listo: saqué «${habia}». Arriba de lo reenviado desde el canal vuelve a salir ${delCanal}.${sinCanal}`);
    return responder(`📣 Ya estaba así: arriba de lo reenviado desde el canal sale ${delCanal}. ${usedPrefix}setcanaltag <texto> pone otro.${sinCanal}`);
  }
  if ([...etiqueta].length > ETIQUETA_MAX) return responder(`Es muy largo: el nombre de arriba de lo reenviado puede tener hasta ${ETIQUETA_MAX} caracteres.`);
  if (etiqueta === etiquetaDelCanal()) return responder(`📣 Ya estaba así: arriba de lo reenviado desde el canal sale «${etiqueta}».${sinCanal}`);
  guardarEtiqueta(etiqueta);
  return responder(
    `📣 Listo: arriba de lo reenviado desde el canal sale «${etiqueta}»${nombre ? ` en vez de ${nombre}` : ""}. Se ve donde el canal sale reenviado (${usedPrefix}canalreenviado on); ${usedPrefix}setcanaltag solo vuelve al nombre del canal.${sinCanal}`,
  );
};

export default plugin;
