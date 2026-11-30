// The greeting back ("¡Buenas! ¿Todo en orden por acá?") to a message that starts with a hello (handle-message.js).
//
// It went out every 30 minutes per group, to whoever said hello: in a busy group that's a greeting every half hour of
// the day, about 17 a day in the one that talks the most, answering "hola"s said in the middle of a conversation. A
// person greets when they arrive at a quiet room, not every time someone else does. Now it only greets a hello that
// breaks a silence (SALUDOS.SILENCIO_MS without anyone writing), at most once every SALUDOS.ENTRE_MS, and not at all
// once Claudia's share of the day is full (lib/cuota.js).
import { cuotaLlena } from "./cuota.js";

export const SALUDOS = {
  SILENCIO_MS: 20 * 60 * 1000, // the group was this long without a message before the hello
  ENTRE_MS: 3 * 60 * 60 * 1000, // and at most one greeting this often per group
};

export const SALUDO = /^(hola+|buenas+|buen día|buenos días|holis|q onda)/i;
export const RESPUESTAS_SALUDO = ["¡Buenas! ¿Todo en orden por acá?", "Holaaa, ¿cómo andamos?", "¡Buenas buenas! ¿Qué se cuenta?", "¡Hola grupo!"];

const ultimoMensaje = new Map(); // chat -> when someone last wrote there
const ultimoSaludo = new Map(); // chat -> when she last greeted there

export const _dep = { cuotaLlena: (chat) => cuotaLlena(chat) };

// Called on every group message that reaches the greeting, hello or not: true when this one gets a greeting back.
export function tocaSaludar(chat, texto, ahora = Date.now()) {
  const antes = ultimoMensaje.get(chat);
  ultimoMensaje.set(chat, ahora);
  if (!texto || !SALUDO.test(texto.trim())) return false;
  // Nothing heard there since the bot started is taken for a silence.
  if (antes !== undefined && ahora - antes < SALUDOS.SILENCIO_MS) return false;
  if (ahora - (ultimoSaludo.get(chat) ?? -Infinity) < SALUDOS.ENTRE_MS) return false;
  if (_dep.cuotaLlena(chat)) return false;
  ultimoSaludo.set(chat, ahora);
  return true;
}

export function _reiniciarSaludos() {
  ultimoMensaje.clear();
  ultimoSaludo.clear();
}
