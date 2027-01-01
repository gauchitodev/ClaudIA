import { crearReenvios } from "#core/whatsapp/reenvios";
import { ultimosDias } from "./actividad.js";
import { idsDelBot } from "./conexion.js";
import { sumarReenvioPerdido, leerReenviosPerdidos } from "../database-functions.js";

// The resends the bot couldn't make (core/whatsapp/reenvios.js), counted by day, by why and by what asked for them, for
// .estado to show: having the messages to hand over would take keeping what the bot sends (issue #5), and this is for
// deciding that, and what to keep, on what happens in the groups. Each why says what would have had the message: for
// one from before main.js last started, start-process.js's relay, or the disk.
export { REENVIOS, _dep } from "#core/whatsapp/reenvios";
export const { anotarEnviado, mensajeParaReenviar } = crearReenvios({
  idsDelBot,
  alFaltar: ({ dia, causa, quien, nuevo }) => sumarReenvioPerdido(dia, causa, quien, nuevo),
});

// For .estado: today's and the last seven days' (hoy, semana), and the day they're counted from ("YYYY-MM-DD": the
// table is born with that day's row, database-schema.js) while it's one of those seven, which then aren't seven whole
// days yet (desde; null after that). And the seven days' by why (antesDeArrancar, tarde, reciente), with the ones
// counted before the bot told why apart (sinClasificar): the four add up to semana. And by what asked for them
// (deTelefono, deVinculado, dePropio), with the ones counted before the bot told that apart (sinQuien), which add up
// to semana too, and the most devices of each kind that asked on one of those days (telefonos, vinculados, propios):
// the days aren't added up, since one that asks on two of them is the same one.
export function reenviosPerdidos(ahora = new Date()) {
  const dias = ultimosDias(ahora);
  const { desde, ...contados } = leerReenviosPerdidos(dias[0], dias.at(-1));
  const { semana, antesDeArrancar, tarde, reciente, deTelefono, deVinculado, dePropio } = contados;
  return { ...contados, desde: desde >= dias.at(-1) ? desde : null, sinClasificar: semana - antesDeArrancar - tarde - reciente, sinQuien: semana - deTelefono - deVinculado - dePropio };
}
