import { getUser } from "../database-functions.js";
import { esElBot, comoLoEsperan } from "../lib/identidad.js";
import { aceptarPareja, solicitudDe } from "../lib/parejas.js";
import { porContestar, aQuienResponde } from "../lib/por-contestar.js";
import txt from "../lib/strings.js";

// .aceptar @x, or .aceptar replying to the request: accepts x's couple request.
const plugin = {};
plugin.cmd = ["aceptar"];
plugin.diversion = true;
plugin.onlyGroup = true;
plugin.botAdmin = true;
plugin.menu = { tema: "pareja", uso: ".aceptar @mención", emoji: "✅", hace: "Acepta su petición de pareja. También respondiendo a esa petición con .aceptar." };

plugin.run = async (m, { client, text, usedPrefix, command, participants }) => {
  const who = await aQuienResponde(client, m, text, participants);
  // Nobody named, or Claudia, by replying to something else of hers (a job offer, a duel): what waits on them, each
  // thing with its commands. With the mentions: of someone the bot knows by their number alone, the "@" in the text
  // tagged nobody (sendText).
  if (!who || esElBot(who, client)) {
    const { lineas, mentions } = await porContestar(client, m, participants);
    return client.sendText(m.chat, txt.parejaQueContestar(`${usedPrefix}${command}`, lineas, mentions.length > 0), m, { mentions });
  }
  if (!getUser(who)) return client.sendText(m.chat, txt.parejaDefaultWho(usedPrefix, command), m);
  if (who === m.sender) return client.sendText(m.chat, txt.parejaWhoSender, m);

  // Asked by their LID, whoever writes from their number alone answers from it (lib/identidad.js), and the couple is
  // that LID's, as everything done to them when they're named.
  const r = aceptarPareja(await comoLoEsperan(client, m, participants, [solicitudDe(who)?.para]), who);
  if (!r.ok) {
    if (r.motivo === "tenesPareja") return client.sendText(m.chat, txt.parejaInfiel(r.pareja, who), m, { mentions: [r.pareja, who] });
    if (r.motivo === "tienePareja") return client.sendText(m.chat, `@${who.split("@")[0]} ya tiene pareja, respete 🤨`, m, { mentions: [who] });
    // The rest asked for no couple, and may have asked for something else: whoever offers them a job, say.
    const { lineas, mentions } = await porContestar(client, m, participants);
    const responder = (texto, nombrados) => client.sendText(m.chat, texto + txt.parejaTambien(lineas), m, { mentions: [...nombrados, ...mentions] });
    if (r.motivo === "yaJuntos") {
      const kz = await responder(txt.parejaAlready(who), [who]);
      return client.sendMessage(m.chat, { react: { text: "🥰", key: kz.key } });
    }
    if (r.motivo === "parientes") return responder(`🤢 ¡Es ${r.parentesco}! Pareja con un familiar no, respete.`, []);
    return responder(txt.parejaNoAccept(who), [who]);
  }
  const kz = await client.sendText(m.chat, txt.parejaAccept(m.sender, who), m, { mentions: [m.sender, who] });
  client.sendMessage(m.chat, { react: { text: "🥰", key: kz.key } });
};

export default plugin;
