import { elegirAlAzar } from "../lib/azar.js";
import { lidMencionadoActual, esElBot } from "../lib/identidad.js";
import { parejaDe, enojarPareja, besoEntrePareja } from "../lib/parejas.js";
import { parentescoDe } from "../lib/familia.js";
import { generoDe, generoDeVarios, concordar, concordarPlural } from "../lib/genero.js";
import txt from "../lib/strings.js";

// .besar @x: a virtual kiss, unless either of them is partnered with someone else. A pending couple request doesn't
// count as a couple. Between partners or spouses the kiss always lands, unless the partner is in a huff: over an
// attempted infidelity (an hour, or until a gift) or over days with no kiss or gift, where the first can be turned
// down.
const plugin = {};
plugin.cmd = ["kiss", "beso", "besar"];
plugin.juego = true;
plugin.onlyGroup = true;
plugin.botAdmin = true;
plugin.menu = { tema: "juegos", uso: ".besar @mención", emoji: "💋", hace: "Un beso para alguien del grupo." };

plugin.run = async (m, { client, text, usedPrefix, command, participants }) => {
  const who = await lidMencionadoActual(client, m, text, participants);
  if (!who) return client.sendText(m.chat, txt.defaultWho(usedPrefix, command), m);
  if (esElBot(who, client)) return client.sendText(m.chat, txt.besarBot, m);
  const parentesco = parentescoDe(m.sender, who);
  if (parentesco) return client.sendText(m.chat, `🤢 ¡Es ${parentesco}! Besos con un familiar no, respete.`, m);

  const mia = parejaDe(m.sender);
  if (mia && mia.pareja !== who) {
    enojarPareja(m.sender, who);
    return client.sendText(m.chat, `${txt.besarInfiel(mia.pareja)}\n\n💢 @${mia.pareja.split("@")[0]} se enteró y quedó enojada: por una hora no te acepta besos. Se le pasa con un regalo (.regalar).`, m, { mentions: [mia.pareja] });
  }
  const suya = parejaDe(who);
  if (suya && suya.pareja !== m.sender) return client.sendText(m.chat, txt.besarTienePareja(who), m, { mentions: [who] });

  const enPareja = mia && mia.pareja === who;
  if (enPareja) {
    const beso = besoEntrePareja(m.sender, who);
    if (beso.tipo === "enojo") {
      const kz = await client.sendText(m.chat, `💢 @${who.split("@")[0]} te corrió la cara: todavía está enojada por lo de @${beso.por.split("@")[0]}. Le quedan ${beso.minutos} min, o regalale algo.`, m, { mentions: [who, beso.por] });
      return client.sendMessage(m.chat, { react: { text: "💢", key: kz.key } });
    }
    if (beso.tipo === "abandono") {
      const kz = await client.sendText(m.chat, `🙄 @${who.split("@")[0]} te corrió la cara: "¿Ahora te acordás? Hace ${beso.dias} días que ni un beso". Probá de nuevo.`, m, { mentions: [who] });
      return client.sendMessage(m.chat, { react: { text: "🙄", key: kz.key } });
    }
  }
  const casados = enPareja && mia.casadosDesde > 0;
  const teks = enPareja ? elegirAlAzar(casados ? ["💍 Beso de casados, como el primer día.", "💍 Un beso para tu marido/mujer. Qué lindo verlos así.", "💍 Beso con anillo puesto. Se nota el amor."] : ["💞 Beso de novios, de esos que no se rechazan.", "💞 Un beso para tu pareja. Ay, el amor.", "💞 Beso entre novios: aceptado sin mirar."]) : elegirAlAzar(["¡Muah! 💋 Beso virtual enviado con cariño.", "¡Besoo enviado! 💋", "¡Hermoso beso virtual para ti! 💋"]);
  // "tu marido" or "tu mujer" by the partner's gender, and "casadas", "novias" when both are women (.genero,
  // lib/genero.js); as always when nothing is set.
  const recibido = `${concordarPlural(concordar(teks, generoDe(who)), generoDeVarios([m.sender, who]))}\n\n*💌Lo recibe:* @${who.split("@")[0]}\n\n*😚De parte de:* @${m.sender.split("@")[0]}`;
  const rechazado = `@${who.split("@")[0]} rechazó el beso y le corrió la cara a @${m.sender.split("@")[0]} 🤣`;
  const mensaje = enPareja ? recibido : elegirAlAzar([recibido, rechazado]);
  // With the mentions: of someone the bot knows by their number alone, the "@" in the text tagged nobody (sendText).
  const kz = await client.sendText(m.chat, mensaje, m, { mentions: [who, m.sender] });
  client.sendMessage(m.chat, { react: { text: mensaje !== recibido ? "🤣" : casados ? "💍" : enPareja ? "💞" : "💋", key: kz.key } });
};

export default plugin;
