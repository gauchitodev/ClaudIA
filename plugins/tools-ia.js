import { preguntarGemini } from "../lib/gemini.js";
import { sinMenciones, conNombres, nombreDe } from "../lib/menciones.js";
import { tratoPara, tratoDeQuienesAparecen } from "../lib/genero.js";
import txt from "../lib/strings.js";
import { estadoDe } from "../lib/estado-de-plugins.js";
import { configuracion } from "../lib/configuracion.js";

// One question at a time per chat: each one is a request to the models Claudia chats with, and .ia over and over spent
// the quota of the whole bot. It counts from the question, answered or not.
const ESPERA_MS = 20 * 1000;
const esperaIa = estadoDe("tools-ia", () => new Map()); // chat -> when she was last asked

// The bot's number used to be one of the commands too, so "@Claudia ..." came here and got an answer without the
// group's context. Mentioning her is now talking to her: plugins/_auto-ia.js answers it, like naming her.
const plugin = {};
plugin.cmd = ["gemini", "ia", "ai", "bot"];
plugin.botAdmin = true;
plugin.menu = { tema: "ia", uso: ".ia <texto>", emoji: "🤖", hace: "Pregunta a la IA (también .ai y .gemini)." };

plugin.run = async (m, { client, text: unaLinea, textoCompleto }) => {
  // The text as it was typed, line breaks included (textoCompleto, lib/comandos.js); whoever calls it directly may
  // pass just text.
  const text = textoCompleto ?? unaLinea;
  if (!text) return client.sendText(m.chat, txt.iaPeticion, m);

  if (!configuracion.geminiApiKey) {
    return client.sendText(m.chat, "Falta configurar la API key de Gemini en config.toml (geminiApiKey).", m);
  }

  const ahora = Date.now();
  const falta = (esperaIa.get(m.chat) || 0) + ESPERA_MS - ahora;
  if (falta > 0) return client.sendText(m.chat, `Recién me preguntaron algo; probá de nuevo en ${Math.ceil(falta / 1000)} s.`, m);
  esperaIa.set(m.chat, ahora);

  await client.sendPresenceUpdate("composing", m.chat).catch(() => {}); // a nicety: a failure there mustn't end the command

  // How whoever asks set to be addressed (.genero, lib/genero.js), and the people the question names: she answers as
  // herself and to a person, and here she was told nothing of them.
  const mencionados = (m.mentionedJid || []).map((id) => ({ id, nombre: nombreDe(id) }));
  const tratos = [tratoPara(m.sender, "Quien te pregunta"), tratoDeQuienesAparecen(mencionados, { donde: "que nombra la pregunta", menos: [m.sender, m.senderJid] })].filter(Boolean);
  const aparte = tratos.length ? `\n\n(Aparte, solo para vos, no lo muestres: ${tratos.join(" ")})` : "";
  // The mentions as names: a mention travels as the digits of a LID, and the answer would repeat them.
  const respuesta = await preguntarGemini(`${conNombres(text, m.mentionedJid)}${aparte}`);
  if (respuesta.ok) {
    return client.sendText(m.chat, sinMenciones(respuesta.texto), m);
  } else if (respuesta.porHoy) {
    return client.sendText(m.chat, "Se me acabó la cuota gratis de la IA por hoy, probá de nuevo mañana.", m);
  } else {
    return client.sendText(m.chat, "Ta, se me complicó pensar ahora, probá de nuevo en un rato bo.", m);
  }
};

export default plugin;
