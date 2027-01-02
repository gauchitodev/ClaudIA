import { getUser } from "../database-functions.js";
import { esElBot, comoLoEsperan } from "../lib/identidad.js";
import { rechazarPareja, solicitudDe } from "../lib/parejas.js";
import { porContestar, aQuienResponde } from "../lib/por-contestar.js";
import txt from "../lib/strings.js";

// .rechazar @x, or .rechazar replying to the request: turns down x's couple request.
const plugin = {};
plugin.cmd = ["rechazar"];
plugin.diversion = true;
plugin.onlyGroup = true;
plugin.botAdmin = true;
plugin.menu = { tema: "pareja", uso: ".rechazar @mención", emoji: "❌", hace: "Rechaza su petición de pareja. También respondiendo a esa petición con .rechazar." };

plugin.run = async (m, { client, text, usedPrefix, command, participants }) => {
  const who = await aQuienResponde(client, m, text, participants);
  // Nobody named, or Claudia, by replying to something else of hers: as in .aceptar.
  if (!who || esElBot(who, client)) {
    const { lineas, mentions } = await porContestar(client, m, participants);
    return client.sendText(m.chat, txt.parejaQueContestar(`${usedPrefix}${command}`, lineas, mentions.length > 0), m, { mentions });
  }
  if (!getUser(who)) return client.sendText(m.chat, txt.parejaDefaultWho(usedPrefix, command), m);
  if (who === m.sender) return client.sendText(m.chat, txt.parejaWhoSender, m);

  // Asked by their LID, whoever writes from their number alone answers from it (lib/identidad.js).
  const r = rechazarPareja(await comoLoEsperan(client, m, participants, [solicitudDe(who)?.para]), who);
  if (!r.ok) {
    // They asked for no couple, and may have asked for something else: as in .aceptar.
    const { lineas, mentions } = await porContestar(client, m, participants);
    const responder = (texto) => client.sendText(m.chat, texto + txt.parejaTambien(lineas), m, { mentions: [who, ...mentions] });
    if (r.motivo === "yaJuntos") {
      const kz = await responder(txt.parejaAlready(who));
      return client.sendMessage(m.chat, { react: { text: "🥰", key: kz.key } });
    }
    return responder(txt.parejaNoReject(who));
  }
  const kz = await client.sendText(m.chat, txt.parejaRechazar(m.sender, who), m, { mentions: [m.sender, who] });
  client.sendMessage(m.chat, { react: { text: "💔", key: kz.key } });
};

export default plugin;
