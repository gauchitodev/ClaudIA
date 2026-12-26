import { updateChat, updateSettings, isCommandBlacklisted } from "../database-functions.js";
import txt from "../lib/strings.js";
import { leerInterruptor, limpiarPalabra, agruparPor } from "../lib/comandos.js";
import { cambiarJuego } from "../lib/juegos-apagados.js";

const plugin = {};
plugin.cmd = ["antiestados", "antistatus", "modoadmin", "adminmode", "welcome", "detect", "delete", "antieliminar", "modoadulto", "18", "adultmode", "mentions", "menciones", "bc", "banchat", "autoread", "antiprivate", "antiprivado", "anticanales", "antigrupos", "allantilink", "antilink2", "antitiktok", "antitt", "antitelegram", "antitg", "antiinstagram", "antiig", "antiubicacion", "antivistaunica", "antiviewonce", "avu", "antistickersonido", "antiflood", "reactions", "reacciones", "juegos", "games", "preguntadeldia", "triviarelampago", "recapsemanal", "charla", "saludos", "saludocumple", "monedas", "ascensos", "casino", "diversion", "convertidores", "compraventa", "respuestastickers", "playcorto", "catalogoauto", "mercadosauto"];
plugin.botAdmin = true;

// Each command's switch, with its field in the database: the names of one switch are one command (lib/comandos.js), so
// blocking .antilink2 holds .allantilink (.bladd), and .welcome doesn't take the others with it.
const OPCIONES = {
  antiestados: { key: "antiStatus", from: "chat" },
  antistatus: { key: "antiStatus", from: "chat" },
  modoadmin: { key: "adminMode", from: "chat" },
  adminmode: { key: "adminMode", from: "chat" },
  welcome: { key: "welcome", from: "chat" },
  detect: { key: "detect", from: "chat" },
  delete: { key: "antiDelete", from: "chat" },
  antieliminar: { key: "antiDelete", from: "chat" },
  modoadulto: { key: "adultMode", from: "chat" },
  18: { key: "adultMode", from: "chat" },
  adultmode: { key: "adultMode", from: "chat" },
  mentions: { key: "mentions", from: "chat" },
  menciones: { key: "mentions", from: "chat" },
  bc: { key: "isBanned", from: "chat" },
  banchat: { key: "isBanned", from: "chat" },
  autoread: { key: "autoRead", from: "bot" },
  antiprivate: { key: "antiPrivate", from: "bot" },
  antiprivado: { key: "antiPrivate", from: "bot" },
  anticanales: { key: "antiChannels", from: "chat" },
  antigrupos: { key: "antiGroups", from: "chat" },
  allantilink: { key: "allAntiLinks", from: "chat" },
  antilink2: { key: "allAntiLinks", from: "chat" },
  antitiktok: { key: "antiTiktok", from: "chat" },
  antitt: { key: "antiTiktok", from: "chat" },
  antitelegram: { key: "antiTelegram", from: "chat" },
  antitg: { key: "antiTelegram", from: "chat" },
  antiinstagram: { key: "antiInstagram", from: "chat" },
  antiig: { key: "antiInstagram", from: "chat" },
  antiubicacion: { key: "antiLiveLocation", from: "chat" },
  // View-once photos, videos and voice notes from whoever isn't a mod or above get deleted
  // (plugins/_chatbot-events.js).
  antivistaunica: { key: "antiViewOnce", from: "chat" },
  antiviewonce: { key: "antiViewOnce", from: "chat" },
  avu: { key: "antiViewOnce", from: "chat" },
  // Stickers with sound from whoever isn't a mod or above get deleted (plugins/_chatbot-events.js), and Claudia's own
  // go out mute (lib/stickers-grupo.js).
  antistickersonido: { key: "antiStickerSonido", from: "chat" },
  // Whoever isn't a mod or above and sends too many messages in a row is told, and then warned (plugins/_antiflood.js).
  antiflood: { key: "antiFlood", from: "chat" },
  reactions: { key: "reactions", from: "chat" },
  reacciones: { key: "reactions", from: "chat" },
  juegos: { key: "games", from: "chat" },
  games: { key: "games", from: "chat" },
  preguntadeldia: { key: "preguntaDia", from: "chat" },
  triviarelampago: { key: "triviaRelampago", from: "chat" },
  casino: { key: "casino", from: "chat" },
  // The fun commands (plugin.diversion): couples and families, quotes, the horoscope… (handle-message.js).
  diversion: { key: "diversion", from: "chat" },
  // The stickers and converters (plugin.convertidores): .s, .ttp, .tts, .qr, the audio effects…
  convertidores: { key: "convertidores", from: "chat" },
  // The marketplace: its commands (plugin.compraventa), #vendo and the loose sales (plugins/_compraventa.js).
  compraventa: { key: "compraventa", from: "chat" },
  recapsemanal: { key: "recapSemanal", from: "chat" },
  // marketplace mode switches: Claudia's automatic chat, the automatic greeting,
  // the UruCoins economy and promotion notices
  charla: { key: "charla", from: "chat" },
  saludos: { key: "saludos", from: "chat" },
  // The birthdays' greeting, apart from the answer to a "hola" (lib/cumpleanos.js).
  saludocumple: { key: "saludoCumple", from: "chat" },
  monedas: { key: "monedas", from: "chat" },
  ascensos: { key: "ascensos", from: "chat" },
  // Claudia sending the group's stickers unasked: answering one, and in her glances (lib/stickers-grupo.js).
  respuestastickers: { key: "stickersAuto", from: "chat" },
  // .play and .video answering with one message at most and then the song (plugins/dl-youtube.js). Off by default.
  playcorto: { key: "playCorto", from: "chat" },
  // The catalogue a buy-and-sell group gets unasked every few hours (lib/compraventa.js).
  catalogoauto: { key: "catalogoAuto", from: "chat" },
  // The markets the bot opens on its own for Peñarol's and Nacional's matches (lib/partidos.js). Off by default:
  // the column is mercadosSolos, as the old mercadosAuto came on everywhere (database-schema.js).
  mercadosauto: { key: "mercadosSolos", from: "chat" },
};

plugin.comandos = agruparPor(plugin.cmd, (nombre) => OPCIONES[nombre]?.key ?? nombre);

plugin.run = async (m, { client, command, args = [], usedPrefix = ".", isOwner, isAdmin, chat, botSettings }) => {
  const opcion = OPCIONES[command];
  if (!opcion) return;

  const esChat = opcion.from === "chat";
  const esBot = opcion.from === "bot";

  // permission check.
  if (esChat && !m.isGroup) {
    return client.sendText(m.chat, txt.onlyGroup, m);
  }

  // commands that require being the owner
  if (["mentions", "menciones", "bc", "banchat", "autoread", "antiprivate", "antiprivado"].includes(command)) {
    if (!isOwner) {
      return client.sendMessage(m.chat, { text: txt.onlyOwner }, { quoted: m });
    }
  }
  // admin check
  else if (!isAdmin && !isOwner) {
    return client.sendText(m.chat, txt.onlyAdmin, m);
  }

  // "on" / "off" set the switch, and nothing after the command flips it. It used to flip whatever came after, so
  // ".casino on" with the casino already on switched it off — and on/off is how the README, Claudia's manual and the
  // casino's own notice (handle-message.js) tell people to use it. Any other word touches nothing: ".bc hola" used to
  // ban the chat.
  const nombreComando = command === "18" ? "modoadulto" : ["antiviewonce", "avu"].includes(command) ? "antivistaunica" : command;
  const pedido = limpiarPalabra(args[0]);
  const prender = leerInterruptor(pedido);
  // ".juegos mines off" is one game, as .juego mines off has it (lib/juegos-apagados.js): people write the plural they
  // use for all of them, and it only answered how to switch them all.
  if ((command === "juegos" || command === "games") && pedido && prender === null) {
    // It's .juego's job (plugins/juego.js), done by another plugin: a group whose .juego is blocked (.blon + .bladd)
    // doesn't get it here either, as the dispatcher answers a blocked command, with a 🔒.
    if (chat?.blacklistMode && !isOwner && isCommandBlacklisted(m.chat, "juego")) return m.react?.("🔒");
    const r = cambiarJuego(m.chat, chat, args, usedPrefix);
    return client.sendText(m.chat, r.ok ? r.texto : `Usá ${usedPrefix}juegos on o ${usedPrefix}juegos off (sin nada, lo invierte); para uno solo, ${usedPrefix}juegos mines off.`, m);
  }
  if (pedido && prender === null) {
    return client.sendText(m.chat, `Usá ${usedPrefix}${nombreComando} on o ${usedPrefix}${nombreComando} off (sin nada, lo invierte).`, m);
  }

  // actualizar DB
  const actual = Boolean(esChat ? chat[opcion.key] : botSettings[opcion.key]);
  const nuevoValor = prender ?? !actual;

  if (nuevoValor !== actual) {
    if (esChat) updateChat(m.chat, { [opcion.key]: nuevoValor });
    else if (esBot) updateSettings(client.user.lid, { [opcion.key]: nuevoValor });
  }

  // confirmation message.
  const estado = nuevoValor ? "Activado" : "Desactivado";

  client.sendText(m.chat, `*⚙️ Configuración actualizada*\n\n• Opción: \`${nombreComando}\`\n• Estado: ${estado}${nuevoValor === actual ? " (ya estaba así)" : ""}`, m);
};

export default plugin;
