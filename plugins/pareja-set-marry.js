import { pausa } from "../lib/pausas.js";
import { fijarCasamiento, dosPersonasActual, tiempoIndicado, AVISO_DOS_PERSONAS } from "../lib/parejas.js";
import txt from "../lib/strings.js";

// .setmarry @a @b [| 3 días]: the owner marries a couple, with however long they've been married.
const plugin = {};
plugin.cmd = ["setmarry"];
plugin.diversion = true;
plugin.onlyOwner = true;
plugin.menu = { tema: "owner", uso: ".setmarry @a @b", emoji: "💍", hace: 'Casa a una pareja de una; con "| 3 días", desde hace cuánto.' };

plugin.run = async (m, { client, text, participants }) => {
  const personas = await dosPersonasActual(client, m, text, participants);
  if (!personas) return client.sendText(m.chat, AVISO_DOS_PERSONAS, m);
  const tiempo = tiempoIndicado(text);
  if (tiempo === null) return client.sendText(m.chat, "Formato de tiempo incorrecto. Asegúrate de usar días, horas o minutos válidos.", m);

  const [a, b] = personas;
  const r = fijarCasamiento(a, b, Date.now() - tiempo);
  if (!r.ok) return client.sendText(m.chat, "💍 *Antes de casarse, primero deben ser pareja!*\nUsa: `.setpareja @user1 @user2`", m);

  // With the mentions: of someone the bot knows by their number alone, the "@" in the text tagged nobody (sendText).
  const kz = await client.sendText(m.chat, txt.parejaCasamientoSuccess(a, b), m, { mentions: [a, b] });
  await pausa(700);
  for (const emoji of ["💗", "❤️‍🔥", "🩵", "💚", "💛", "🩷", "❤️"]) {
    await client.sendMessage(m.chat, { react: { text: emoji, key: kz.key } });
    await pausa(700);
  }
};

export default plugin;
