import { elegirAlAzar } from "../lib/azar.js";
import txt from "../lib/strings.js";

const plugin = {};
plugin.cmd = ["siono"];
plugin.juego = true;
plugin.ronda = true; // a quick round: counts for the per-person cap (lib/tope-juegos.js)
plugin.botAdmin = true;
plugin.menu = { tema: "juegos", uso: ".siono <pregunta>", hace: "✅ o ❌." };

plugin.run = async (m, { client, text }) => {
  if (!text) return client.sendText(m.chat, txt.sionoNull, m);
  const emoji = elegirAlAzar(["✅", "❌"]);
  m.react(emoji);
};

export default plugin;
