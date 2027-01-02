import { destinatarioActual, esOwnerDe } from "../lib/identidad.js";

// The bot sends a message quoting something the person never wrote, and in WhatsApp that fake quote looks exactly
// like a real one: it puts words in someone else's mouth. So it's for moderators, like .say, and not for anyone.
const plugin = {};
plugin.cmd = ["fakereply", "fr"];
plugin.diversion = true;
plugin.onlyGroup = true;
plugin.botAdmin = true;
plugin.onlyMod = true;
plugin.menu = { tema: "admins", uso: ".fr @mención <texto>", emoji: "💬", hace: "Manda un mensaje citando uno inventado de esa persona; parece real, por eso es de moderadores." };

plugin.run = async (m, { client, text, usedPrefix, command, participants }) => {
  if (!text) return client.sendText(m.chat, `Uso incorrecto.\nEjemplo:\n${usedPrefix}${command} *textoDelBot* @usuario *textoFake*`, m);

  const { objetivo: who, lid, jid, mencionado } = await destinatarioActual(client, m, text, participants);
  if (!mencionado) return client.sendText(m.chat, `Uso incorrecto.\nEjemplo:\n${usedPrefix}${command} *textoDelBot* @usuario *textoFake*`, m);

  // leave the bot's owners alone
  if (esOwnerDe([mencionado, lid, jid])) return m.react("❌");

  // The text is split on the "@number" exactly as written, which may not be the id the person resolved to: splitting
  // on the resolved one would cut the message in the wrong place.
  const sp = text.match(/@\d{3,}/)?.[0] || `@${String(who).split("@")[0]}`;
  const splitText = text.split(sp);

  if (splitText.length < 2) return;

  const firstPart = splitText[0].trim();
  const thirdPart = splitText.slice(1).join(sp).trim();

  const quotedMessage = {
    key: {
      participant: who,
    },
    message: {
      extendedTextMessage: {
        text: thirdPart,
      },
    },
  };

  await client.sendMessage(m.chat, { text: firstPart, mentions: client.parseMention(firstPart) }, { quoted: quotedMessage, ephemeralExpiration: 24 * 60 * 100 });
};

export default plugin;
