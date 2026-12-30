// .toptrivia: who gets the most of a group's trivias right, .trivia's and the lightning ones alike, this month or since
// they're counted. Each answer is counted where it's read (responderTrivia, lib/trivia.js), whether it pays or not: the
// UruCoins double with the double streak, stop at twenty prizes a day and aren't there with the economy off, so they
// don't say who gets more right.
//
// By right answers, with the percentage next to them. By the percentage, whoever answered one question and guessed it
// would come first, and somebody else's ❌ rules an option out for whoever waits. The best aim has a line of its own,
// among whoever answered enough for it to mean something. Only the trivia: the flags and the words mark the right
// answer alone, and how many came out wrong isn't known.
import { respuestasTrivia, primerDiaTrivia } from "../database-functions.js";
import { mesDe, MESES } from "./hashtags.js";
import { conIndice, participanteDe } from "./identidad.js";
import { nombreDe } from "./menciones.js";
import { fechaEnPalabras, mediodiaDe } from "./tiempo.js";

export const TOP_TRIVIA = {
  PUESTOS: 10,
  // The answers it takes to have the best aim. Picking letters at random, one right out of one comes up once in four
  // times, and seven or more out of ten, once in some three hundred.
  PUNTERIA_DESDE: 10,
};

const porcentaje = (e) => Math.round((100 * e.aciertos) / e.respuestas);
const tantas = (n) => `${n} ${n === 1 ? "respuesta" : "respuestas"}`;
// "29 de 71 (41 %)", and the first of the list "34 aciertos de 52 (65 %)", which says what the others are.
const cuenta = (e, { conPalabra = false } = {}) => `${e.aciertos}${conPalabra ? (e.aciertos === 1 ? " acierto" : " aciertos") : ""} de ${e.respuestas} (${porcentaje(e)} %)`;

// Everyone in the group now who answered any, in a month ("YYYY-MM") or ever: the ones with more right first and, with
// as many, whoever needed fewer answers. [{ participante, usuario, respuestas, aciertos }], participante being the
// group's own (quienEs finds them by an id: participanteDe, lib/identidad.js) and usuario the id to name them by.
// Added up by participant: someone who answered while the bot knew them by their number alone, and later by their LID,
// has rows under both.
function contarRespuestas(chat, quienEs, mes) {
  const por = new Map();
  for (const { usuario, respuestas, aciertos } of respuestasTrivia(chat, mes)) {
    const participante = quienEs(usuario);
    if (!participante) continue;
    const suyo = por.get(participante) || { participante, usuario, respuestas: 0, aciertos: 0 };
    if (usuario.endsWith("@lid")) suyo.usuario = usuario;
    suyo.respuestas += respuestas;
    suyo.aciertos += aciertos;
    por.set(participante, suyo);
  }
  return [...por.values()].sort((a, b) => b.aciertos - a.aciertos || a.respuestas - b.respuestas);
}

// The first PUESTOS by their names, without tagging them, as .baltop; the best aim, and how whoever asks is doing if
// they aren't among those. With total, since the first day anything was counted, which it says: what was answered
// before that isn't anywhere. To name people another way, wrap it in nombrandoPor (lib/menciones.js).
export function textoTopTrivia(chat, participants, quien, { total = false, ahora = Date.now() } = {}) {
  const mes = mesDe(ahora);
  const nombreDelMes = MESES[Number(mes.slice(5)) - 1];
  const desde = primerDiaTrivia(chat);
  const quienEs = participanteDe(conIndice(participants));
  const todos = contarRespuestas(chat, quienEs, total ? null : mes);
  const top = todos.filter((e) => e.aciertos > 0);
  if (!top.length) {
    const hayDeAntes = !total && desde && desde < mes;
    return `🧠 ${total ? "Nadie" : `En ${nombreDelMes} nadie`} del grupo acertó una trivia todavía. Se juega con .trivia.${hayDeAntes ? " Lo de los meses de antes, en .toptrivia total." : ""}`;
  }

  const lineas = top.slice(0, TOP_TRIVIA.PUESTOS).map((e, i) => `${i + 1}. ${nombreDe(e.usuario)} — ${cuenta(e, { conPalabra: i === 0 })}`);
  const pie = [];
  // With the same aim, whoever answered more: they have more right, so they come first in the top, and stay so here.
  const [punteria] = top.filter((e) => e.respuestas >= TOP_TRIVIA.PUNTERIA_DESDE).sort((a, b) => b.aciertos / b.respuestas - a.aciertos / a.respuestas);
  if (punteria) pie.push(`🎯 Mejor puntería (${tantas(TOP_TRIVIA.PUNTERIA_DESDE)} o más): ${nombreDe(punteria.usuario)}, ${porcentaje(punteria)} %`);
  const yo = quienEs(quien);
  const puesto = top.findIndex((e) => e.participante === yo);
  if (puesto >= TOP_TRIVIA.PUESTOS) pie.push(`Vos: puesto ${puesto + 1} de ${top.length} — ${cuenta(top[puesto])}`);
  if (yo && puesto < 0) {
    const mias = todos.find((e) => e.participante === yo)?.respuestas;
    // "a tiempo": whoever is always a moment late gets no reaction and no count, but did answer.
    pie.push(mias ? `Vos: ningún acierto todavía, en ${tantas(mias)}.` : `Vos: todavía no respondiste ninguna a tiempo${total ? "" : " este mes"}.`);
  }
  const periodo = total ? `desde el ${fechaEnPalabras(mediodiaDe(desde))}` : nombreDelMes;
  return `🧠 *TOP DE TRIVIA* — ${periodo}\n\n${lineas.join("\n")}${pie.length ? `\n\n${pie.join("\n")}` : ""}`;
}
