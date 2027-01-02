// .mitimba: your gambling in this group, game by game — how much you put into each one and how it went.
// .mitimba mes → this month only · .mitimba @persona (or replying to one of their messages) → that person's.
// The group ranking is .timba; both read the same catalogue in lib/timba.js.

import { textoTimbaPersonal, inicioDeMes } from "../lib/timba.js";
import { deQuienEsActual, noSeDeQuien } from "../lib/identidad.js";

const plugin = {};
plugin.cmd = ["mitimba"];
plugin.economia = true;
plugin.onlyGroup = true;
plugin.menu = { tema: "coins", uso: ".mitimba [@mención]", emoji: "🎲", hace: "Cuánto apostaste en cada juego y cómo te fue; .timba, los que más apuestan en el grupo." };

plugin.run = async (m, { client, args, text, participants }) => {
  const soloMes = /^mes$/i.test(args[0] || "");
  const objetivo = await deQuienEsActual(client, m, text, participants);
  if (!objetivo) return client.sendText(m.chat, `🎰 ${noSeDeQuien("la timba", ".mitimba")}`, m);

  const r = textoTimbaPersonal(m.chat, objetivo, { desde: soloMes ? inicioDeMes() : 0, esPropio: objetivo === m.sender, soloMes });
  await client.sendText(m.chat, r.texto, m);
};

export default plugin;
