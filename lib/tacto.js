// Claudia's tact: the rules that decide, in code and before any AI call, whether a glance reads the chat at all,
// whether she may write or only react, and how much. They are pure functions over a snapshot of the chat (the
// "situación", built by lib/vistazos.js or by hand in the tests):
//   { ahora, fila (chats row), estado (iniciativa_estado row), nuevos (buffer entries since the last glance, hers
//     included, commands left out), previos, propiasHoy (today's intervenciones), promedio ({ personas, total }),
//     juegoAbierto, llamadasHoy, vistazosHoy, hayApiKey, forzado (.vistazo), prueba (.vistazo prueba) }
import { INICIATIVA, TEMA_SERIO, normalizar } from "./iniciativa.js";
import { franjaAbierta, franjaDesdeTexto } from "./horario-juegos.js";
import { juegoRecienteEn } from "./mensajes-de-juego.js";
import { rondasTrivia } from "./trivia.js";
import { mesasRuleta } from "./casino.js";
import { carreras } from "./carrera.js";
import { peleas } from "./duelos.js";
import { mesasPoker } from "./poker.js";
import { estaFuera } from "./apagado.js";

const TIPOS_TEXTO = new Set(["respuesta", "comentario"]); // what she writes on her own
const TIPOS_HABLA = new Set(["charla", "respuesta", "comentario"]); // everything she says, named or not
const humanos = (entradas) => entradas.filter((e) => !e.esBot);

export function esHoraDespierta(ahora) {
  const hora = new Date(ahora).getHours();
  return hora >= INICIATIVA.DESDE_HORA && hora < INICIATIVA.HASTA_HORA;
}

// Closed by its schedule (.horariogrupo): closed by the bot, or outside the window.
export function grupoCerrado(fila, ahora) {
  if (fila?.grupoCerradoPorHorario === 1) return true;
  const h = franjaDesdeTexto(fila?.horarioGrupo);
  return Boolean(h) && !franjaAbierta(h, new Date(ahora));
}

// The first message from someone that touches something serious (a death, a hospital, an accident), or null.
export function hayTemaSerio(entradas) {
  return humanos(entradas).find((e) => TEMA_SERIO.test(normalizar(e.texto)))?.texto || null;
}

// The last MANO_A_MANO_MENSAJES messages from people, all inside the window and between exactly two of them: their
// conversation, which a third party doesn't barge into.
export function esManoAMano(entradas, ahora) {
  const ultimos = humanos(entradas).slice(-INICIATIVA.MANO_A_MANO_MENSAJES);
  if (ultimos.length < INICIATIVA.MANO_A_MANO_MENSAJES) return false;
  if (ahora - ultimos[0].fecha > INICIATIVA.MANO_A_MANO_VENTANA_MS) return false;
  return new Set(ultimos.map((e) => e.usuario || e.nombre)).size === 2;
}

// A game in play: a trivia round, the roulette table, a horse race, a fight, a poker hand, or a game message (riddle,
// flags, words, hangman) in the last few minutes. The registries are each game's own.
export function hayJuegoAbierto(chat, ahora = Date.now()) {
  if (rondasTrivia.has(chat) || mesasRuleta.has(chat) || carreras.has(chat)) return true;
  if (mesasPoker.get(chat)?.estado === "MANO") return true;
  for (const clave of peleas.keys()) if (clave.startsWith(`${chat}|`)) return true;
  return juegoRecienteEn(chat, ahora, INICIATIVA.JUEGO_RECIENTE_MS);
}

// Does the glance read the chat at all? { ok } or { ok: false, motivo, marcarLeido, pausaMs }. The reasons show up
// in the log, in .iniciativa and in .vistazo.
export function puedeMirar(s) {
  const no = (motivo, extra = {}) => ({ ok: false, motivo, ...extra });
  if (s.fila?.iniciativa !== 1 && !s.prueba) return no("la iniciativa está apagada");
  if (s.fila?.charla === 0) return no("la charla está apagada (.charla)");
  if (estaFuera(s.fila) || s.fila?.adminMode) return no("el bot está apagado, baneado o en modo silencioso en el grupo, o está en modo solo admins");
  if (!s.hayApiKey) return no("no hay API key de Gemini");
  if (!s.forzado && !esHoraDespierta(s.ahora)) return no("es de noche");
  if (grupoCerrado(s.fila, s.ahora)) return no("el grupo está cerrado por horario");
  if (s.estado?.silencioHasta > s.ahora) return no(`está callada (${s.estado.silencioMotivo || "pausa"})`);
  if (humanos(s.nuevos).length === 0) return no("no hay nada nuevo", { marcarLeido: true });
  if (hayTemaSerio(s.nuevos)) return no("están hablando de algo serio", { marcarLeido: true, pausaMs: INICIATIVA.PAUSA_TEMA_SERIO_MS });
  if (s.juegoAbierto) return no("hay un juego abierto");
  if (s.cuotaLlena && !s.forzado) return no("hoy ya mandó su parte de los mensajes del grupo (lib/cuota.js)", { marcarLeido: true });
  if (s.llamadasHoy >= INICIATIVA.TOPE_LLAMADAS_DIA) return no("se llegó al tope de llamadas a la IA del día");
  if (!s.forzado && s.vistazosHoy >= INICIATIVA.VISTAZOS_MAX_DIA) return no("se llegó al tope de vistazos del día");
  return { ok: true };
}

// May she write (reply to a message or comment)? { ok } or { ok: false, motivo }.
export function permisoTexto(s) {
  const no = (motivo) => ({ ok: false, motivo });
  const propios = s.propiasHoy.filter((i) => TIPOS_TEXTO.has(i.tipo));
  if (propios.length >= INICIATIVA.TOPE_TEXTOS_DIA) return no("hoy ya escribió todo lo que escribe por su cuenta");
  const ultimos = propios.slice(-INICIATIVA.IGNORADOS_SEGUIDOS);
  if (ultimos.length === INICIATIVA.IGNORADOS_SEGUIDOS && ultimos.every((i) => !i.respondida && !i.reaccionada)) return no(`nadie le dio bola a sus últimos ${INICIATIVA.IGNORADOS_SEGUIDOS} mensajes`);
  const habla = s.propiasHoy.filter((i) => TIPOS_HABLA.has(i.tipo));
  const promedio = s.promedio?.personas ? s.promedio.total / s.promedio.personas : 0;
  if (habla.length >= Math.max(1, promedio * INICIATIVA.VECES_EL_PROMEDIO)) return no(`hoy ya habló ${INICIATIVA.VECES_EL_PROMEDIO} veces el promedio del grupo`);
  const gente = humanos(s.nuevos);
  // Unless one who wrote has something come and gone she doesn't know how it went (s.conSeguimiento, lib/vistazos.js):
  // that's someone to ask, not a conversation to butt into, and the one who comes back with a "buenas" is alone.
  if (gente.length < INICIATIVA.MIN_NUEVOS_PARA_HABLAR && !s.conSeguimiento) return no("hay muy poco nuevo como para meterse");
  if (s.ahora - gente[gente.length - 1].fecha > INICIATIVA.VIVO_MS) return no("el grupo está quieto");
  const ultimaVez = habla.length ? habla[habla.length - 1].fecha : 0;
  if (s.ahora - ultimaVez < INICIATIVA.PAUSA_TRAS_HABLAR_MS) return no("habló hace muy poco");
  if (esManoAMano(s.nuevos, s.ahora)) return no("dos están charlando mano a mano");
  return { ok: true };
}

// How many reactions this glance may send: { max, motivo }.
export function permisoReacciones(s) {
  const hechas = s.propiasHoy.filter((i) => i.tipo === "reaccion").length;
  const max = Math.min(INICIATIVA.REACCIONES_POR_VISTAZO, INICIATIVA.TOPE_REACCIONES_DIA - hechas);
  if (max <= 0) return { max: 0, motivo: "hoy ya reaccionó todo lo que reacciona" };
  if (!humanos(s.nuevos).some((e) => e.id && s.ahora - e.fecha <= INICIATIVA.REACCION_MAX_EDAD_MS)) return { max: 0, motivo: "no hay mensajes recientes a los que reaccionar" };
  return { max, motivo: "" };
}
