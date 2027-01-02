import { borrarCanal, canalDelBot, gruposConCanal, nombreDeCanal, resolverCanalDeConfig } from "../lib/canal.js";
import { configuracion } from "../lib/configuracion.js";

// .rmcanal (or .delcanal, as .delcumple goes with .setcumple): forgets the channel chosen with .setcanal (lib/canal.js),
// the owner's alone, from anywhere. config.toml's [canal] is the bot's again at once, if it has one; if not, there's
// none, and the groups where .mostrarcanal is on keep it on, so it shows there again when another one is chosen.
const plugin = {};
plugin.cmd = ["rmcanal", "delcanal"];
plugin.onlyOwner = true;
plugin.menu = { tema: "owner", uso: ".rmcanal", emoji: "📣", hace: "Saca el canal elegido con .setcanal y vuelve al de config.toml, si hay. También .delcanal." };

plugin.run = async (m, { client, usedPrefix = "." }) => {
  const responder = (texto) => client.sendText(m.chat, texto, m);
  const habia = borrarCanal();
  if (!habia) {
    const enlace = configuracion.canalConfig?.enlace;
    return responder(enlace ? `📣 No hay un canal elegido con ${usedPrefix}setcanal. El de config.toml (${enlace}) se saca de ahí.` : "📣 No hay canal para sacar.");
  }
  await resolverCanalDeConfig(client);
  const queda = canalDelBot();
  if (queda) return responder(`📣 Listo: saqué ${nombreDeCanal(habia)}. Ahora uso el de config.toml, ${nombreDeCanal(queda)}.`);
  const prendidos = gruposConCanal().length;
  const grupos = prendidos
    ? ` ${prendidos === 1 ? "En un grupo sigue prendido" : `En ${prendidos} grupos sigue prendido`} ${usedPrefix}mostrarcanal: ahí vuelve a salir cuando elijas otro con ${usedPrefix}setcanal <link del canal>.`
    : "";
  return responder(`📣 Listo: saqué ${nombreDeCanal(habia)}. No me queda otro canal, así que no muestro ninguno.${grupos}`);
};

export default plugin;
