// Lightning trivia: in the groups that switched it on (.triviarelampago), a couple of times a day at random hours,
// Claudia drops a question and the first to get it right takes the coins. The round itself is the same one .trivia
// uses (lib/trivia.js). The times are scheduled as pending work, so they survive restarts.
import { chatsConOpcion, periodoCerrado, marcarPeriodoCerrado, crearPendiente, ganarCoins, totalMensajesEntre, getChat } from "../database-functions.js";
import { COINS, monedasActivas } from "./urucoins.js";
import { ACTIVIDAD, claveDia } from "./actividad.js";
import { generarPregunta, textoPregunta, abrirRonda, reservarRonda, liberarRonda } from "./trivia.js";
import { estaApagado } from "./juegos-apagados.js";
import { enHorarioDeJuegos } from "./horario-juegos.js";
import { CHARLA, nivelDeCharla, anotarPregunta } from "./charla-grupo.js";

// Schedules the day's trivias (once a day per group), at random moments inside the time window.
// "ahora" can be passed in (the tests pin it to midday) so it doesn't depend on the clock.
export function programarTriviasDelDia(ahora = new Date()) {
  if (ahora.getHours() < ACTIVIDAD.RELAMPAGO_DESDE) return 0;
  const hoy = claveDia(ahora);
  let agendadas = 0;
  for (const chat of chatsConOpcion("triviaRelampago")) {
    // One group's failing doesn't keep the groups after it from their day.
    try {
      // With the trivia switched off one by one (.juego trivia off) nothing is scheduled, and the day isn't marked done
      // either: turned back on, the next pass schedules it.
      if (estaApagado(getChat(chat), "trivia")) continue;
      if (periodoCerrado(chat, "trivia_relampago_prog", hoy)) continue;
      marcarPeriodoCerrado(chat, "trivia_relampago_prog", hoy);
      const inicio = Math.max(ahora.getTime() + 60 * 1000, new Date(ahora).setHours(ACTIVIDAD.RELAMPAGO_DESDE, 0, 0, 0));
      const fin = new Date(ahora).setHours(ACTIVIDAD.RELAMPAGO_HASTA, 0, 0, 0);
      if (fin <= inicio) continue;
      // It doesn't fire every day, nor always the same number of times: each one is rolled for, and only in groups
      // that had activity yesterday. That way it feels like something that happens, not a clock.
      const ayer = new Date(ahora);
      ayer.setDate(ayer.getDate() - 1);
      if (totalMensajesEntre(chat, [claveDia(ayer)]) < ACTIVIDAD.RELAMPAGO_MENSAJES_MINIMOS) continue;

      for (let i = 0; i < ACTIVIDAD.RELAMPAGO_VECES; i++) {
        if (Math.random() > ACTIVIDAD.RELAMPAGO_PROBABILIDAD) continue;
        crearPendiente(chat, "bot", "trivia_relampago", {}, inicio + Math.floor(Math.random() * (fin - inicio)));
        agendadas++;
      }
    } catch (e) {
      console.error("[trivia relámpago]", chat, e);
    }
  }
  return agendadas;
}

// Called by the pending-work processor at the scheduled time. If a trivia is already open in the group, it leaves it
// alone. It was scheduled that morning, so it checks again that it still applies: the group may have switched it off
// since (.modo compraventa does), and with the bot down at the scheduled time it went out on reconnecting, at 2 AM too.
// The prize is decided now as well: with the economy off it's played for nothing, like .trivia, and it used to pay
// anyway.
export async function lanzarTriviaRelampago(client, chat, ahora = new Date(), datos = {}) {
  const hora = ahora.getHours();
  const fila = getChat(chat);
  if (fila?.triviaRelampago !== 1 || estaApagado(fila, "trivia") || hora < ACTIVIDAD.RELAMPAGO_DESDE || hora >= ACTIVIDAD.RELAMPAGO_HASTA) return;
  // In the middle of a lively conversation it would cut in: it goes a bit later, a few times at most, and if the group
  // is still at it, not today (lib/charla-grupo.js). Past the hours by then, the check above lets it go. Not in the
  // group's game hours (.horariojuegos): that time is for playing.
  if (!enHorarioDeJuegos(fila, ahora) && nivelDeCharla(chat, { ahora: ahora.getTime() }).nivel === "muy_activo") {
    const corridas = Number(datos?.corridas) || 0;
    if (corridas < CHARLA.CORRIDAS) crearPendiente(chat, "bot", "trivia_relampago", { corridas: corridas + 1 }, ahora.getTime() + CHARLA.CORRER_MS);
    return;
  }
  const reserva = reservarRonda(chat, "relampago");
  if (!reserva) return; // a trivia is already open or being set up in the group
  const premio = monedasActivas(chat) ? COINS.TRIVIA_RELAMPAGO : 0;
  let pregunta;
  let enviado;
  try {
    pregunta = await generarPregunta(chat);
    enviado = await client.sendMessage(chat, { text: textoPregunta({ titulo: "⚡ *TRIVIA RELÁMPAGO*", premio, pregunta, segundos: ACTIVIDAD.RELAMPAGO_SEGUNDOS }) });
    anotarPregunta(chat, { abiertaMs: ACTIVIDAD.RELAMPAGO_SEGUNDOS * 1000 }); // the next question round waits as long as the group's chat asks (lib/charla-grupo.js)
  } catch (e) {
    liberarRonda(chat, reserva);
    throw e;
  }
  abrirRonda(chat, {
    reserva,
    tipo: "relampago",
    pregunta,
    mensajeId: enviado?.key?.id,
    segundos: ACTIVIDAD.RELAMPAGO_SEGUNDOS,
    client,
    alGanar: (lid) => {
      if (!premio) return "";
      ganarCoins(chat, lid, premio, "trivia_relampago");
      return `🪙 +${premio} UruCoins.`;
    },
  });
}
