import { updateChat } from "../database-functions.js";
import { canalDelBot, canalDeEnlace, codigoDeCanal, enlaceDeCodigo, guardarCanal, gruposConCanal } from "../lib/canal.js";
import { leerInterruptor } from "../lib/comandos.js";
import { nombreDeGrupo } from "../lib/cache-grupos.js";

// .mostrarcanal: the bot's channel on what it sends in a group (lib/canal.js), the owner's alone and group by group.
//   .mostrarcanal on / off, in the group: shows it there or stops;
//   .mostrarcanal <link of the channel>, anywhere: makes it the bot's channel, over config.toml's [canal], and in a
//   group switches it on there too, as whoever gives it there wants it seen there;
//   .mostrarcanal alone: how it stands, in the group there, and by private which channel and in which groups.
const plugin = {};
plugin.cmd = ["mostrarcanal"];
plugin.onlyOwner = true;

const PEDIR_ENLACE = "pasame su link con .mostrarcanal https://whatsapp.com/channel/…";
const QUE_LLEVA = "lo que contesto a un comando y los archivos que mando salen como reenviados desde él. Lo que charlo, no";

// A channel by its name, or by its link when WhatsApp gave it none.
const nombreDe = (canal) => (canal.nombre ? `*${canal.nombre}*` : canal.enlace || "sin nombre");
// And with its link too, when it has both.
const conEnlace = (canal) => (canal.nombre && canal.enlace ? `${nombreDe(canal)} (${canal.enlace})` : nombreDe(canal));

plugin.run = async (m, { client, args = [], chat = {}, usedPrefix = "." }) => {
  const responder = (texto) => client.sendText(m.chat, texto, m);
  const enGrupo = String(m.chat).endsWith("@g.us");

  const enlace = args.find((a) => codigoDeCanal(a));
  if (enlace) {
    let canal;
    try {
      canal = { enlace: enlaceDeCodigo(codigoDeCanal(enlace)), ...(await canalDeEnlace(enlace, client)) };
    } catch (e) {
      console.error("[mostrarcanal] WhatsApp no dio el canal:", e?.message || e);
      return responder("❌ WhatsApp no me dio ese canal. Fijate que el link sea el de un canal (https://whatsapp.com/channel/…) y probá de nuevo.");
    }
    guardarCanal(canal);
    if (enGrupo) {
      updateChat(m.chat, { mostrarCanal: 1 });
      return responder(`📣 Listo: el canal del bot es ${nombreDe(canal)}. En este grupo, ${QUE_LLEVA}. En otro grupo se prende con ${usedPrefix}mostrarcanal on.`);
    }
    const prendidos = gruposConCanal().length;
    const donde = prendidos ? `Ya lo muestro en ${prendidos === 1 ? "un grupo" : `${prendidos} grupos`}, y en otro se prende` : "Se prende en cada grupo";
    return responder(`📣 Listo: el canal del bot es ${nombreDe(canal)}. ${donde} con ${usedPrefix}mostrarcanal on.`);
  }

  const canal = canalDelBot();
  if (!args.length) {
    if (enGrupo) {
      if (!canal) return responder(`📣 Todavía no tengo canal: ${PEDIR_ENLACE}, y lo prendo acá.`);
      return responder(
        chat.mostrarCanal === 1
          ? `📣 En este grupo muestro el canal ${conEnlace(canal)}: ${QUE_LLEVA}. ${usedPrefix}mostrarcanal off lo saca.`
          : `📣 En este grupo no muestro el canal ${conEnlace(canal)}. ${usedPrefix}mostrarcanal on lo prende.`,
      );
    }
    if (!canal) return responder(`📣 Todavía no tengo canal: ${PEDIR_ENLACE}; después se prende en cada grupo con ${usedPrefix}mostrarcanal on.`);
    const grupos = await Promise.all(gruposConCanal().map((g) => nombreDeGrupo(client, g)));
    const donde = grupos.length ? `Lo muestro en ${grupos.map((n) => `*${n}*`).join(", ")}.` : `No lo muestro en ningún grupo: se prende en cada uno con ${usedPrefix}mostrarcanal on.`;
    return responder(`📣 El canal del bot es ${conEnlace(canal)}. ${donde}`);
  }

  const prender = leerInterruptor(args[0]);
  if (prender === null) {
    return responder(`Usá ${usedPrefix}mostrarcanal on o ${usedPrefix}mostrarcanal off en un grupo, o ${usedPrefix}mostrarcanal <link del canal> para elegirlo. Sin nada, te digo cómo está.`);
  }
  if (!enGrupo) return responder(`📣 Se prende grupo por grupo: mandá ${usedPrefix}mostrarcanal ${prender ? "on" : "off"} en el grupo.`);
  const estaba = chat.mostrarCanal === 1;
  if (!prender) {
    if (estaba) updateChat(m.chat, { mostrarCanal: 0 });
    return responder(estaba ? "📣 Listo: en este grupo ya no muestro el canal." : "📣 Ya estaba así: en este grupo no muestro el canal.");
  }
  if (!canal) return responder(`❌ Todavía no sé cuál es el canal del bot: ${PEDIR_ENLACE}, y lo prendo acá.`);
  if (estaba) return responder(`📣 Ya estaba así: en este grupo muestro el canal ${nombreDe(canal)}.`);
  updateChat(m.chat, { mostrarCanal: 1 });
  return responder(`📣 Listo: en este grupo muestro el canal ${nombreDe(canal)}: ${QUE_LLEVA}. ${usedPrefix}mostrarcanal off lo saca.`);
};

export default plugin;
