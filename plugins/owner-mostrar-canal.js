import { updateChat } from "../database-functions.js";
import { canalConEnlace, canalDelBot, codigoDeCanal, gruposConCanal, nombreDeCanal, olvidarMostrado } from "../lib/canal.js";
import { leerInterruptor } from "../lib/comandos.js";
import { nombreDeGrupo } from "../lib/cache-grupos.js";

// .mostrarcanal: the switch, the owner's alone and group by group, for the bot's channel on what it sends in the group
// (lib/canal.js). Off by default.
//   .mostrarcanal on / off, in the group: shows it there or stops; on goes on even before there's a channel, and it
//   shows from when there is one;
//   .mostrarcanal alone: how it stands, in the group there, and by private which channel and in which groups.
// The channel is chosen with .setcanal <link> (plugins/owner-set-canal.js): a link given here only points there.
const plugin = {};
plugin.cmd = ["mostrarcanal"];
plugin.onlyOwner = true;

const QUE_LLEVA = "lo que contesto a un comando y las fotos, videos y documentos que mando llevan abajo el link que lo abre, como mucho una vez cada 10 minutos. Lo que charlo, no";

plugin.run = async (m, { client, args = [], chat = {}, usedPrefix = "." }) => {
  const responder = (texto) => client.sendText(m.chat, texto, m);
  const enGrupo = String(m.chat).endsWith("@g.us");
  const ELEGIR = `elegilo con ${usedPrefix}setcanal <link del canal>`;

  if (args.some((a) => codigoDeCanal(a))) {
    return responder(`📣 El canal se elige con ${usedPrefix}setcanal <link del canal>; ${usedPrefix}mostrarcanal on u off lo muestra o no en cada grupo.`);
  }

  const canal = canalDelBot();
  const estaba = chat.mostrarCanal === 1;
  if (!args.length) {
    if (enGrupo) {
      if (!canal) return responder(`📣 En este grupo está ${estaba ? "prendido" : "apagado"}, pero todavía no hay canal: ${ELEGIR}.`);
      return responder(
        estaba
          ? `📣 En este grupo muestro el canal ${canalConEnlace(canal)}: ${QUE_LLEVA}. ${usedPrefix}mostrarcanal off lo saca.`
          : `📣 En este grupo no muestro el canal ${canalConEnlace(canal)}. ${usedPrefix}mostrarcanal on lo prende.`,
      );
    }
    const grupos = await Promise.all(gruposConCanal().map((g) => nombreDeGrupo(client, g)));
    const nombres = grupos.map((n) => `*${n}*`).join(", ");
    if (!canal) {
      const donde = grupos.length ? `Está prendido en ${nombres}, y ahí sale apenas haya uno.` : `Después se prende en cada grupo con ${usedPrefix}mostrarcanal on.`;
      return responder(`📣 Todavía no hay canal: ${ELEGIR}. ${donde}`);
    }
    const donde = grupos.length ? `Lo muestro en ${nombres}.` : `No lo muestro en ningún grupo: se prende en cada uno con ${usedPrefix}mostrarcanal on.`;
    return responder(`📣 El canal del bot es ${canalConEnlace(canal)}. ${donde}`);
  }

  const prender = leerInterruptor(args[0]);
  if (prender === null) {
    return responder(`Usá ${usedPrefix}mostrarcanal on o ${usedPrefix}mostrarcanal off en un grupo; sin nada, te digo cómo está. El canal se elige con ${usedPrefix}setcanal <link del canal>.`);
  }
  if (!enGrupo) return responder(`📣 Se prende grupo por grupo: mandá ${usedPrefix}mostrarcanal ${prender ? "on" : "off"} en el grupo.`);
  if (!prender) {
    if (estaba) updateChat(m.chat, { mostrarCanal: 0 });
    return responder(estaba ? "📣 Listo: en este grupo ya no muestro el canal." : "📣 Ya estaba así: en este grupo no muestro el canal.");
  }
  if (!estaba) {
    updateChat(m.chat, { mostrarCanal: 1 });
    olvidarMostrado(m.chat); // this very answer shows how it looks
  }
  if (!canal) return responder(`📣 ${estaba ? "Ya estaba prendido" : "Listo, prendido"} en este grupo, pero todavía no hay canal: ${ELEGIR} y empieza a salir.`);
  if (estaba) return responder(`📣 Ya estaba así: en este grupo muestro el canal ${nombreDeCanal(canal)}.`);
  return responder(`📣 Listo: en este grupo muestro el canal ${nombreDeCanal(canal)}: ${QUE_LLEVA}. ${usedPrefix}mostrarcanal off lo saca.`);
};

export default plugin;
