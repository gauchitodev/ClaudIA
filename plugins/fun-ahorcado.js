// .ahorcado: the hangman (lib/ahorcado.js). It starts a game, and its hook takes the letters, plain messages of whoever
// is playing. The whole word goes with .ahorcador (plugins/fun-ahorcado-resolver.js).
import { empezarPartida, partidaDe, anotarMensaje, letraDe, probarLetra } from "../lib/ahorcado.js";
import { citaOtroJuego } from "../lib/mensajes-de-juego.js";
import { esComando } from "../lib/comandos.js";
import txt from "../lib/strings.js";

const plugin = {};
plugin.cmd = ["ahorcado"];
plugin.juego = true;
plugin.ronda = true; // a quick round: counts for the per-person cap (lib/tope-juegos.js)
plugin.botAdmin = true;
// Its guesses are plain letters: taken before any other game sees them (hooksEnOrden, load-functions.js).
plugin.jugadas = true;
plugin.menu = { tema: "juegos", uso: ".ahorcado", emoji: "💬", hace: "Adivina la palabra en 8 intentos, letra por letra o entera con .ahorcador <palabra>." };

plugin.run = async (m, { client }) => {
  // With a game on, they may have meant .ahorcador, one letter away.
  if (!empezarPartida(m, client)) return client.sendText(m.chat, `${txt.gameAlready} Para decir la palabra entera: .ahorcador <palabra>`, m);
};

plugin.before = async (m, { client }) => {
  anotarMensaje(m);
  // Their game in this chat: what they write in other groups or in private is nothing to it.
  const juego = partidaDe(m.chat, m.sender);
  if (!juego) return;
  // let commands (.play, etc.) and text-less messages through
  // A command isn't a letter, told the dispatcher's way (lib/comandos.js).
  if (!m.text || esComando(m.text)) return;
  // One message, one game: a reply quoting another game's message (a letter quoting the trivia, an answer to a riddle)
  // is that game's, not a guess.
  if (citaOtroJuego(m, "ahorcado")) return;

  const letra = letraDe(m.text);
  // Long messages are ordinary chat, the word itself too: said whole, it goes with .ahorcador. It only speaks up if they
  // sent a single non-letter character. A digit is a move of the tic-tac-toe or the 4 en línea, played at the same time:
  // it got "una letra" as well.
  if (letra.length !== 1 || /^\d$/.test(letra)) return;
  if (!/^[a-zñ]$/.test(letra)) return void client.sendText(m.chat, txt.ahorcadoLetra, m).catch(console.error);
  // A guess is the hangman's: the trivia doesn't take an "a", and Claudia doesn't chat back.
  m.respuestaDeJuego = true;
  probarLetra(m, client, juego, letra);
};

export default plugin;
