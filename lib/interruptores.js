import { CASINO_APAGADO, DIVERSION_APAGADA, CONVERTIDORES_APAGADOS, COMPRAVENTA_APAGADA } from "./modo.js";
import txt from "./strings.js";

// The group's switches that stop a plugin by its flag, once for the dispatcher (lib/politicas.js) and for the menu
// (lib/menu.js), which used to keep a copy of these conditions and a test that compared them as text. Each has the
// command that turns it back on (nombre), whether it stops a plugin here, and what's answered then.
//
// .juegos (plugin.juego): each game plugin used to check chat.games on its own. .casino (plugin.casino), apart from it:
// it turns off just the betting —roulette, slots, blackjack, poker, duels, races, lottery, markets and the 4 en línea's
// bets— leaving the rest running. .monedas (plugin.economia), .diversion (plugin.diversion: couples and families,
// quotes and jokes, the horoscope, the verses…), .convertidores (plugin.convertidores: .s, .ttp, .tts, .vn, .qr, the
// audio effects…) and .compraventa (plugin.compraventa: .vendo, .catalogo, .avisame…; #vendo and the loose sales stop
// in plugins/_compraventa.js). .modo compraventa turns off all but the casino, which goes with the games, and the
// marketplace, which it turns on: .modo amigos turns that one off.
export const INTERRUPTORES = [
  { nombre: "juegos", apaga: (p, { datosChat }) => p.juego && datosChat && !datosChat.games, aviso: txt.disabledGames },
  { nombre: "casino", apaga: (p, { isGroup, datosChat }) => p.casino && isGroup && datosChat?.casino === 0, aviso: CASINO_APAGADO },
  { nombre: "monedas", apaga: (p, { isGroup, datosChat }) => p.economia && isGroup && datosChat?.monedas === 0, aviso: txt.disabledEconomy },
  { nombre: "diversion", apaga: (p, { isGroup, datosChat }) => p.diversion && isGroup && datosChat?.diversion === 0, aviso: DIVERSION_APAGADA },
  { nombre: "convertidores", apaga: (p, { isGroup, datosChat }) => p.convertidores && isGroup && datosChat?.convertidores === 0, aviso: CONVERTIDORES_APAGADOS },
  { nombre: "compraventa", apaga: (p, { isGroup, datosChat }) => p.compraventa && isGroup && datosChat?.compraventa === 0, aviso: COMPRAVENTA_APAGADA },
];
