import { INTERRUPTORES } from "./interruptores.js";
import { juegosAbiertos, enHorarioDeJuegos, mensajeJuegosCerrados, correspondeAvisar } from "./horario-juegos.js";
import { juegoApagadoPara, correspondeAvisarApagado, textoJuegoApagado } from "./juegos-apagados.js";
import { puedeJugar, textoTope } from "./tope-juegos.js";
import { puedeEmpezarPregunta, textoPausaCharla } from "./charla-grupo.js";
import { correEn } from "./colmena-apps.js";

// What keeps a command from running in ClaudIA besides who asks for it, in the order it's checked: the dispatcher
// (core/despachador.js) tells the first one that stops it. Each is (plugin, c) => nothing, or the function that says
// why, which runs only if no other plugin that answers to the command did: what counts a notice as given goes in there.

const decir = ({ client, m }, texto) => client.sendText(m.chat, texto, m);

const interruptor = (nombre) => {
  const { apaga, aviso } = INTERRUPTORES.find((i) => i.nombre === nombre);
  return (plugin, c) => (apaga(plugin, { isGroup: c.m.isGroup, datosChat: c.chat }) ? () => decir(c, aviso) : null);
};

// One game switched off here (.juego mines off, lib/juegos-apagados.js): only what starts it, by the command typed, so
// a game going on is played out through its moves and exits, which are other commands. After the group-wide switches,
// which say more, and before the hours, whose notice promises an opening time. The notice goes out once every 10
// minutes per group and game.
function unJuegoApagado(plugin, c) {
  if (!(plugin.juego || plugin.casino) || !c.m.isGroup) return null;
  const apagado = juegoApagadoPara(c.chat, c.command, c.args);
  return apagado && (() => (correspondeAvisarApagado(c.m.chat, apagado.clave) ? decir(c, textoJuegoApagado(apagado, c.usedPrefix)) : c.m.react("⛔")));
}

// A question game (plugin.pregunta: trivia, flags, riddles, words) waits after the last one as long as the group's chat
// asks: with people talking, minutes (lib/charla-grupo.js). Told once per pause, then a ⏳ and nothing more. Before the
// per-person cap, so a round held back isn't counted there. Owners don't wait, nor does anyone in the group's game
// hours (.horariojuegos), the time it set apart for playing.
function pausaDeLaCharla(plugin, c) {
  if (!plugin.pregunta || !c.m.isGroup || c.isOwner || enHorarioDeJuegos(c.chat)) return null;
  const pausa = puedeEmpezarPregunta(c.m.chat, c.m.sender);
  return pausa.ok ? null : () => (pausa.avisar ? decir(c, textoPausaCharla(pausa.minutos)) : c.m.react("⏳"));
}

// One person starting round after round (plugin.ronda: trivia, flags, hangman…) rests a while: told once, then let go
// quietly, so the cap adds no messages of its own (lib/tope-juegos.js). Owners aren't capped. Asked once per message.
function topePorPersona(plugin, c) {
  if (!plugin.ronda || !c.m.isGroup || c.isOwner) return null;
  c.rondaPermitida ??= puedeJugar(c.m.chat, c.m.sender);
  const { ok, avisar, minutos } = c.rondaPermitida;
  return ok ? null : () => (avisar ? decir(c, textoTope(minutos)) : undefined);
}

// The .horariojuegos schedule stops the casino (plugin.casino) and the board games (plugin.conHorario: the tic-tac-toe
// and the 4 en línea). It stops starting one: their moves are plain messages that their hooks take, so a game already
// going is played out, and cancelling and giving up live in plugins of their own. The rest of the games —trivia,
// hangman, flags, canvas, raffles— run at any hour. Plugins that are a casino only sometimes (a .4enlinea with a bet)
// check the same switches with frenoDelCasino (lib/casino.js). The markets (plugin.aCualquierHora) don't wait for it: a
// bet on a match closes when the match starts, and the hours left only their own stretch of the time before it (with
// 20:00-23:00, a Saturday 16:00 match was bet on from 20 to 23 on Friday, and that was all); looking at them, and
// opening and resolving them, stopped too. Unless the group put them in its hours (.horariojuegos mercados on,
// chats.mercadosEnHorario). What the bot says of them on its own does wait for the hours (abrirMercadosSolos,
// lib/partidos.js).
function fueraDeHorario(plugin, c) {
  if (!(plugin.casino || plugin.conHorario) || (plugin.aCualquierHora && !c.chat.mercadosEnHorario) || !c.m.isGroup || juegosAbiertos(c.chat)) return null;
  return () => (correspondeAvisar(c.m.chat) ? decir(c, mensajeJuegosCerrados(c.chat)) : c.m.react("🕒"));
}

// An app of the hive (plugin.colmena): in a group it runs where an admin switched it on (.apps). In private, they all
// do.
const appApagada = (plugin, c) => (plugin.colmena && !correEn(c.m.chat, plugin.colmena) ? () => decir(c, plugin.apagadaAca) : null);

export const POLITICAS = [
  interruptor("juegos"),
  interruptor("casino"),
  unJuegoApagado,
  pausaDeLaCharla,
  topePorPersona,
  fueraDeHorario,
  appApagada,
  interruptor("monedas"),
  interruptor("diversion"),
  interruptor("convertidores"),
  interruptor("compraventa"),
];
