// The bot out of a group: switched off there by its admins (.claudia off, plugins/claudia.js) or the group banned by an
// owner (.banchat). Silent in a group (.claudia mensajes off, the bot owner's call there, not a group admin's) is
// the middle state: she reads and keeps everything (the dispatcher lets the message through to her memory), but
// takes no part at all — no commands but .claudia's, no moderation, no scheduled tasks, and nothing sent there
// (lib/envios.js drops it, the last door). A group with no decision of its own follows config.toml's `mensajes`
// default: "off" leaves them all silent until the owner turns one on there. Every part
// of the bot asks here before reading, doing or saying anything in a group: the dispatcher
// (handle-message.js), the group's events (lib/participantes.js, lib/reacciones.js), the scheduled tasks
// (chatsConOpcion and the rest of lib/tareas-programadas.js) and the pending ones (lib/pendientes.js). What's sent to a
// group switched off is dropped too (lib/envios.js), but for the answers to the commands that work there. .banchat lets
// the owners through, as it always did; .claudia off, nobody. .banchat used to stop only the commands and some hooks:
// the moderation kept going, the greeting to a "hola" too, and most of the scheduled tasks never asked.
import { atrasarPlazosDelGrupo, correrPlazosDelGrupo, getChat } from "../database-functions.js";
import { claveDia } from "./actividad.js";
import { configuracion } from "./configuracion.js";
import { DIA_MS } from "./tiempo.js";

// Whether a chat's row says the bot takes no part in it, switched off, banned or silent: for the loops that
// already have the row. Not for reading: a silent group is still read and kept (fueraDelGrupo is only the cut).
export const estaFuera = (fila) => Boolean(fila && (Number(fila.apagadoDesde) > 0 || fila.isBanned || silenciosaFila(fila)));

// Whether the row's messages are effectively silent: an explicit decision of the bot's owner there
// (.claudia mensajes on/off, by whichever moved last) always wins; a group nobody decided on follows the
// config.toml default (`mensajes = "off"` leaves every group silent, anything else talking).
function silenciosaFila(fila) {
  const desde = Number(fila?.mensajesDesde) || 0;
  const enDesde = Number(fila?.mensajesOnDesde) || 0;
  if (desde || enDesde) return desde > enDesde;
  return configuracion.mensajes === "off";
}

// Whether the bot is silent in a group (.claudia mensajes off, or the config default above). Not for a
// private chat, where she answers her owner as always.
export function silenciosaEn(chat, fila = null) {
  if (!String(chat || "").endsWith("@g.us")) return false;
  return silenciosaFila(fila || getChat(chat));
}

// "apagado" (.claudia off), "baneado" (.banchat) or null, for a group by its id. Not for a private chat: neither goes
// there.
export function fueraDelGrupo(chat, fila = null) {
  if (!String(chat || "").endsWith("@g.us")) return null;
  const datos = fila || getChat(chat);
  if (Number(datos?.apagadoDesde) > 0) return "apagado";
  if (datos?.isBanned) return "baneado";
  return null;
}

// When the bot is back in a group (.claudia on, from "desde"): what was going on goes on from where it was, as if the
// time off hadn't passed (correrPlazosDelGrupo). The streaks by the bot's calendar days: one alive when it went off
// goes on from the day before it came back. "esquema" is as correrPlazosDelGrupo takes it.
export function reanudarPlazos(chat, desde, ahora = Date.now(), { esquema = "main" } = {}) {
  const otroDia = dia(ahora) !== dia(desde);
  return correrPlazosDelGrupo(chat, desde, ahora, { ...(otroDia ? { antesDeApagar: dia(desde, 1), ayerDeVuelta: dia(ahora, 1) } : {}), esquema });
}
// The bot's calendar day a moment falls on, or the one `antes` days before it.
function dia(ms, antes = 0) {
  const d = new Date(ms);
  d.setDate(d.getDate() - antes);
  return claveDia(d);
}

// The other way round: rows whose deadlines stopped counting at `desde` (a backup's), about to go into a group the bot
// has been off in since `hasta`, before that (lib/restaurar-en-otro.js). reanudarPlazos, when the bot is back there,
// moves on everything the group has by all the time it was off: so they go back first by what's between the two, the
// streaks by the bot's calendar days between them, and come out of it as far along as they were.
export function atrasarPlazos(chat, desde, hasta, { esquema = "main" } = {}) {
  const dias = Math.round((Date.parse(dia(desde)) - Date.parse(dia(hasta))) / DIA_MS);
  atrasarPlazosDelGrupo(chat, desde - hasta, { dias, esquema });
}
