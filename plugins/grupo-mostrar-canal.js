import { updateChat } from "../database-functions.js";
import { MOSTRAR_CANAL, canalConEnlace, canalDelBot, codigoDeCanal, cuanto, gruposConCanal, nombreDeCanal, olvidarMostrado, queLleva, reenviadoEn, vecesEn } from "../lib/canal.js";
import { leerEntero, leerInterruptor, limpiarPalabra } from "../lib/comandos.js";
import { nombreDeGrupo } from "../lib/cache-grupos.js";

// .mostrarcanal: the switch, group by group, for the bot's channel on what it sends in the group (lib/canal.js): the
// group's admins' (WhatsApp's or the bot's) and the owner's. Off by default.
//   .mostrarcanal on / off, in the group: shows it there or stops; on goes on even before there's a channel, and it
//   shows from when there is one;
//   .mostrarcanal 6, in the group: how many times a day it shows there, up to MOSTRAR_CANAL.MAX (four unless they
//   chose), and switches it on; 0 is off;
//   .mostrarcanal siempre, in the group: on everything that can carry it, at any hour, and switches it on;
//   .mostrarcanal alone: how it stands, in the group there, and by private (the owner's alone) which channel and in
//   which groups.
// How it shows, as its link or as forwarded, is .canalreenviado's (plugins/grupo-canal-reenviado.js). The channel is the
// owner's to choose, with .setcanal <link> (plugins/owner-set-canal.js): a link given here only points there.
const plugin = {};
plugin.cmd = ["mostrarcanal"];
plugin.onlyAdmin = true;

plugin.run = async (m, { client, args = [], chat = {}, usedPrefix = ".", isOwner = false }) => {
  const responder = (texto) => client.sendText(m.chat, texto, m);
  const enGrupo = String(m.chat).endsWith("@g.us");
  // The owner alone chooses the channel: an admin is told who does.
  const SETCANAL = `${usedPrefix}setcanal <link del canal>`;
  const ELEGIR = isOwner ? `elegilo con ${SETCANAL}` : `lo elige el owner del bot con ${SETCANAL}`;
  const SE_ELIGE = isOwner ? `El canal se elige con ${SETCANAL}` : `El canal lo elige el owner del bot con ${SETCANAL}`;
  // What carries it in the group, and how to change how it looks.
  const comoVa = () => {
    const cambiar = reenviadoEn(m.chat) ? `${usedPrefix}canalreenviado off lo cambia por su link` : `${usedPrefix}canalreenviado on lo muestra como reenviado`;
    return `${queLleva(m.chat)}. Lo que charlo, no. ${usedPrefix}mostrarcanal off lo saca, ${usedPrefix}mostrarcanal <número> cambia cuántas veces por día${vecesEn(m.chat) === MOSTRAR_CANAL.SIEMPRE ? "" : `, ${usedPrefix}mostrarcanal siempre lo pone en todo`}, y ${cambiar}.`;
  };

  if (args.some((a) => codigoDeCanal(a))) {
    return responder(`📣 ${SE_ELIGE}; ${usedPrefix}mostrarcanal on u off lo muestra o no en cada grupo.`);
  }

  const canal = canalDelBot();
  const estaba = chat.mostrarCanal === 1;
  if (!args.length) {
    if (enGrupo) {
      if (!canal) return responder(`📣 En este grupo está ${estaba ? "prendido" : "apagado"}, pero todavía no hay canal: ${ELEGIR}.`);
      return responder(
        estaba
          ? `📣 En este grupo muestro el canal ${canalConEnlace(canal)}: ${comoVa()}`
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

  // A number is how many times a day ("1" would read as on), and "siempre", every time.
  const siempre = limpiarPalabra(args[0]) === "siempre";
  const veces = siempre ? MOSTRAR_CANAL.SIEMPRE : leerEntero(args[0]);
  if (veces > MOSTRAR_CANAL.MAX) return responder(`Es mucho: lo puedo mostrar hasta ${MOSTRAR_CANAL.MAX} veces por día.`);
  const prender = siempre || (veces === null ? leerInterruptor(args[0]) : veces > 0);
  if (prender === null) {
    return responder(`Usá ${usedPrefix}mostrarcanal on o ${usedPrefix}mostrarcanal off en un grupo, o ${usedPrefix}mostrarcanal <número> para elegir cuántas veces por día, o ${usedPrefix}mostrarcanal siempre para que salga en todo; sin nada, te digo cómo está. ${SE_ELIGE}.`);
  }
  if (!enGrupo) return responder(`📣 Se prende grupo por grupo: mandá ${usedPrefix}mostrarcanal ${siempre ? "siempre" : veces ?? (prender ? "on" : "off")} en el grupo.`);
  if (!prender) {
    if (estaba) updateChat(m.chat, { mostrarCanal: 0 });
    return responder(estaba ? "📣 Listo: en este grupo ya no muestro el canal." : "📣 Ya estaba así: en este grupo no muestro el canal.");
  }
  const cambia = veces !== null && veces !== vecesEn(m.chat);
  if (!estaba || cambia) {
    updateChat(m.chat, { mostrarCanal: 1, ...(cambia && { canalVeces: veces }) });
    olvidarMostrado(m.chat); // this very answer shows how it looks
  }
  if (!canal) return responder(`📣 ${estaba ? "Ya estaba prendido" : "Listo, prendido"} en este grupo, pero todavía no hay canal: ${ELEGIR} y empieza a salir.`);
  if (estaba && cambia) return responder(`📣 Listo: en este grupo muestro el canal ${cuanto(m.chat)}.`);
  if (estaba) return responder(`📣 Ya estaba así: en este grupo muestro el canal ${nombreDeCanal(canal)}, ${cuanto(m.chat)}.`);
  return responder(`📣 Listo: en este grupo muestro el canal ${nombreDeCanal(canal)}: ${comoVa()}`);
};

export default plugin;
