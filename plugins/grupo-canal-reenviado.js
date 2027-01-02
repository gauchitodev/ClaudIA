import { updateChat } from "../database-functions.js";
import { cadaEn, canalDelBot, cuanto, olvidarMostrado } from "../lib/canal.js";
import { leerInterruptor } from "../lib/comandos.js";

// .canalreenviado: how the bot's channel shows in the group, where .mostrarcanal shows it (lib/canal.js): the group's
// admins' (WhatsApp's or the bot's) and the owner's. Off by default.
//   on: what answers a command and the files, audios too, go out as forwarded from the channel: WhatsApp
//   labels them «Forwarded» and shows the channel on top;
//   off: the channel's link at their foot, with its preview;
//   either way, as often as .mostrarcanal says, and by commands only on what answers one (lib/canal.js, tocaMostrar);
//   alone: how it stands.
// It's said and kept even while the group doesn't show the channel, or there's none yet: it holds once there is.
const plugin = {};
plugin.cmd = ["canalreenviado"];
plugin.onlyGroup = true;
plugin.onlyAdmin = true;
plugin.menu = { tema: "config", uso: ".canalreenviado on|off", emoji: "📣", hace: "Cómo se ve el canal del bot donde está .mostrarcanal: con on, lo que contesto a un comando y los archivos (audios incluidos) salen como reenviados desde el canal, con «Forwarded»; con off, como viene, su link abajo. De las dos formas, tan seguido como diga .mostrarcanal." };

const como = (reenviado, chat) =>
  reenviado
    ? `sale como reenviado desde él, con «Forwarded», en lo que contesto a un comando${cadaEn(chat) ? "" : " y en los archivos"}, ${cuanto(chat)}`
    : `sale como su link, abajo de lo que contesto a un comando${cadaEn(chat) ? "" : " y de las fotos, videos y documentos"}, ${cuanto(chat)}`;

plugin.run = async (m, { client, args = [], chat = {}, usedPrefix = ".", isOwner = false }) => {
  const responder = (texto) => client.sendText(m.chat, texto, m);
  const estaba = chat.canalReenviado === 1;
  let aparte = "";
  if (chat.mostrarCanal !== 1) aparte = ` Por ahora no lo muestro en este grupo: ${usedPrefix}mostrarcanal on lo prende.`;
  else if (!canalDelBot()) aparte = ` Todavía no hay canal: ${isOwner ? "elegilo" : "lo elige el owner del bot"} con ${usedPrefix}setcanal <link del canal>.`;

  if (!args.length) return responder(`📣 En este grupo el canal ${como(estaba, m.chat)}. ${usedPrefix}canalreenviado ${estaba ? "off" : "on"} lo cambia.${aparte}`);
  const reenviado = leerInterruptor(args[0]);
  if (reenviado === null) {
    return responder(
      `Usá ${usedPrefix}canalreenviado on para que el canal salga como reenviado, con «Forwarded», o ${usedPrefix}canalreenviado off para su link abajo; sin nada, te digo cómo está.`,
    );
  }
  if (reenviado === estaba) return responder(`📣 Ya estaba así: en este grupo el canal ${como(estaba, m.chat)}.${aparte}`);
  updateChat(m.chat, { canalReenviado: reenviado ? 1 : 0 });
  olvidarMostrado(m.chat); // this very answer shows how it looks now
  return responder(`📣 Listo: en este grupo el canal ${como(reenviado, m.chat)}.${aparte}`);
};

export default plugin;
