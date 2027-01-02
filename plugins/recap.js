import { armarRecap } from "../lib/recap.js";
import { estadoDe } from "../lib/estado-de-plugins.js";

const plugin = {};
plugin.cmd = ["recap"];
plugin.onlyGroup = true;
plugin.menu = { tema: "extras", uso: ".recap", emoji: "📅", hace: "Resumen de la semana en curso; el domingo a la noche sale solo, si el grupo no lo apagó." };

// How long a group waits between two .recap. Each one asked the AI about up to 150 of the week's messages (some 9.000
// tokens) and mentioned some ten people: twenty in a row, or a script, were twenty of each. In lib/estado-de-plugins.js,
// so a reload of this file doesn't forget it.
export const RECAP_PEDIDO = { ESPERA_MS: 15 * 60 * 1000 };
const ultimoRecap = estadoDe("recap-a-pedido", () => new Map());

// .recap: the current week's summary, on demand (the automatic one goes out on Sunday night if it's on).
plugin.run = async (m, { client }) => {
  const antes = ultimoRecap.get(m.chat);
  if (antes && Date.now() - antes < RECAP_PEDIDO.ESPERA_MS) {
    const minutos = Math.max(1, Math.ceil((RECAP_PEDIDO.ESPERA_MS - (Date.now() - antes)) / 60000));
    return client.sendText(m.chat, `📅 El recap de la semana ya salió hace un rato, acá arriba. Otro en ${minutos} min.`, m);
  }
  // Taken before thinking: two .recap at once (the messages of a chat run side by side) were two calls to the AI.
  ultimoRecap.set(m.chat, Date.now());
  const r = await armarRecap(m.chat);
  if (!r) {
    ultimoRecap.delete(m.chat);
    return client.sendText(m.chat, "Esta semana todavía no hay nada que contar.", m);
  }
  await client.sendMessage(m.chat, { text: r.texto, mentions: r.mentions }, { quoted: m });
};

export default plugin;
