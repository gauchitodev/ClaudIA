import { canalConEnlace, canalDeEnlace, canalDelBot, canalGuardado, codigoDeCanal, enlaceDeCodigo, etiquetaDelCanal, guardarCanal, gruposConCanal, nombreDeCanal } from "../lib/canal.js";
import { configuracion } from "../lib/configuracion.js";

// .setcanal: the bot's channel (lib/canal.js), the owner's alone, from anywhere.
//   .setcanal <link of the channel>: asks WhatsApp which one it is and keeps it, over config.toml's [canal]. It shows
//   in the groups where .mostrarcanal is on, and switches it on in none;
//   .setcanal alone: which one it is, and whether it was chosen here or comes from config.toml.
// Both say the text on top of what goes out as forwarded, if the owner wrote one (.setcanaltag,
// plugins/owner-set-canal-tag.js): it stays with another channel. .rmcanal takes it away (plugins/owner-rm-canal.js).
const plugin = {};
plugin.cmd = ["setcanal"];
plugin.onlyOwner = true;
plugin.menu = { tema: "owner", uso: ".setcanal <link del canal>", emoji: "📣", hace: "Elige el canal del bot, el que muestra .mostrarcanal (si no, es el de config.toml); sin link, dice cuál es." };

plugin.run = async (m, { client, args = [], chat = {}, usedPrefix = "." }) => {
  const responder = (texto) => client.sendText(m.chat, texto, m);
  const etiqueta = etiquetaDelCanal();

  if (!args.length) {
    const arriba = etiqueta ? ` Arriba de lo reenviado desde él sale «${etiqueta}» (${usedPrefix}setcanaltag).` : "";
    const guardado = canalGuardado();
    if (guardado) return responder(`📣 El canal del bot es ${canalConEnlace(guardado)}, elegido con ${usedPrefix}setcanal. ${usedPrefix}setcanal <link del canal> lo cambia y ${usedPrefix}rmcanal lo saca.${arriba}`);
    const deConfig = canalDelBot();
    if (deConfig) return responder(`📣 El canal del bot es ${canalConEnlace(deConfig)}, el de config.toml. ${usedPrefix}setcanal <link del canal> elige otro.${arriba}`);
    const enlace = configuracion.canalConfig?.enlace;
    if (enlace) return responder(`📣 Todavía no hay canal: WhatsApp no me dio el de config.toml (${enlace}). ${usedPrefix}setcanal <link del canal> elige uno.`);
    return responder(`📣 Todavía no hay canal: ${usedPrefix}setcanal https://whatsapp.com/channel/… lo elige.`);
  }

  const enlace = args.find((a) => codigoDeCanal(a));
  if (!enlace) return responder(`Pasame el link del canal: ${usedPrefix}setcanal https://whatsapp.com/channel/…`);
  let canal;
  try {
    canal = { enlace: enlaceDeCodigo(codigoDeCanal(enlace)), ...(await canalDeEnlace(enlace, client)) };
  } catch (e) {
    console.error("[setcanal] WhatsApp no dio el canal:", e?.message || e);
    return responder("❌ WhatsApp no me dio ese canal. Fijate que el link sea el de un canal (https://whatsapp.com/channel/…) y probá de nuevo.");
  }
  guardarCanal(canal);
  const sigue = etiqueta ? ` Arriba de lo reenviado desde él sigue saliendo «${etiqueta}»: ${usedPrefix}setcanaltag solo vuelve a su nombre.` : "";
  if (String(m.chat).endsWith("@g.us")) {
    const aca = chat.mostrarCanal === 1 ? "En este grupo ya lo muestro." : `En este grupo se prende con ${usedPrefix}mostrarcanal on.`;
    return responder(`📣 Listo: el canal del bot es ${nombreDeCanal(canal)}. ${aca}${sigue}`);
  }
  const prendidos = gruposConCanal().length;
  const donde = prendidos ? `Lo muestro en ${prendidos === 1 ? "un grupo" : `${prendidos} grupos`}.` : `Todavía no lo muestro en ningún grupo: se prende en cada uno con ${usedPrefix}mostrarcanal on.`;
  return responder(`📣 Listo: el canal del bot es ${nombreDeCanal(canal)}. ${donde}${sigue}`);
};

export default plugin;
