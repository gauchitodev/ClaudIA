import { anotarCharla } from "../lib/charla-grupo.js";

// Notes how much the group is chatting, for the pause between question games (lib/charla-grupo.js). Last, with
// Claudia's chat: by then the games have marked their answers and moves (m.respuestaDeJuego).
const plugin = {};
plugin.alFinal = true;

plugin.before = async (m) => {
  anotarCharla(m);
};

export default plugin;
