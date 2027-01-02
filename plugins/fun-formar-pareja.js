import { elegirAlAzar } from "../lib/azar.js";
import txt from "../lib/strings.js";

const plugin = {};
plugin.cmd = ["formarpareja"];
plugin.juego = true;
plugin.ronda = true; // a quick round: counts for the per-person cap (lib/tope-juegos.js)
plugin.onlyGroup = true;
plugin.botAdmin = true;
plugin.menu = { tema: "juegos", uso: ".formarpareja", emoji: "👩‍❤️‍💋‍👨", hace: "Forma pareja al azar entre dos participantes." };

plugin.run = async (m, { client, groupMetadata, chat }) => {
  const ps = groupMetadata.participants.map((v) => v.id);
  const a = elegirAlAzar(ps);
  const b = elegirAlAzar(ps);
  client.sendText(m.chat, txt.formarParejaMsg(a, b), m);
};

export default plugin;
