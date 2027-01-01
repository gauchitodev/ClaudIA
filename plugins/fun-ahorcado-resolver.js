// .ahorcador <palabra> ("ahorcado resolver"): the whole word of the hangman whoever writes it is playing in this chat
// (lib/ahorcado.js). A command, and not the word alone, so that no word of the chat is taken for a guess. Apart from
// .ahorcado, as .del4enlinea is from .4enlinea: a move starts no round, so it doesn't count for the per-person cap
// (plugin.ronda), and a game going on can be finished with .juego ahorcado off.
import { partidaDe, probarPalabra } from "../lib/ahorcado.js";

const plugin = {};
plugin.cmd = ["ahorcador"];
plugin.juego = true;

plugin.run = async (m, { client, text }) => {
  const juego = partidaDe(m.chat, m.sender);
  const aviso = juego ? probarPalabra(m, client, juego, text) : "No tenés una partida de ahorcado en este chat. Para empezar una: .ahorcado";
  if (aviso) return client.sendText(m.chat, `*[❗]* ${aviso}`, m);
};

export default plugin;
