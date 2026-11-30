// Claudia's share of a group's day: what she sent today (lib/envios.js counts it, reactions included) against what
// people sent (plugins/_actividad-horaria.js counts every message of theirs). In a busy group she came to one message
// in five, and a number that writes that much of a group is what WhatsApp looks at.
//
// Past CUOTA.FRENO, what she does on her own goes quiet for the rest of the day: the greeting back, her glances
// (lib/vistazos.js), a sticker answering one of hers, the streak's 🔥. A spy's envelope still goes out: each one
// ends in a private chat, and those do the number good. What someone asks her (a
// command, a question to her, a song) is never held back by this: that's what she's there for, and it keeps its
// speed. A group that has barely talked today isn't judged by a handful of messages (CUOTA.MIN_GENTE).
import { db } from "../database-functions.js";
import { claveDia } from "./actividad.js";

export const CUOTA = {
  FRENO: 0.18, // her part of everything said in the group today, from which her own initiatives stop
  MIN_GENTE: 150, // messages from people today before her share counts at all
  CACHE_MS: 60 * 1000, // the counts are read again at most once a minute per group
};

const cache = new Map(); // chat -> { hasta, bot, gente }

export const _dep = {
  ahora: () => Date.now(),
  contar: (chat, fecha) => ({
    bot: db.prepare(`SELECT COALESCE(SUM(mensajes), 0) AS n FROM envios_bot WHERE chat = ? AND fecha = ?`).get(chat, fecha)?.n || 0,
    gente: db.prepare(`SELECT COALESCE(SUM(mensajes), 0) AS n FROM actividad_horaria WHERE chat = ? AND fecha = ?`).get(chat, fecha)?.n || 0,
  }),
};

// { bot, gente, parte } for today in a group; parte is 0 to 1.
export function cuotaDeHoy(chat) {
  const ahora = _dep.ahora();
  const fecha = claveDia(new Date(ahora));
  let fila = cache.get(chat);
  if (!fila || fila.hasta <= ahora || fila.fecha !== fecha) {
    let cuentas = { bot: 0, gente: 0 };
    try {
      cuentas = _dep.contar(chat, fecha);
    } catch {
      // no database (a test, a broken file): no brake rather than a crash
    }
    fila = { ...cuentas, fecha, hasta: ahora + CUOTA.CACHE_MS };
    cache.set(chat, fila);
  }
  const total = fila.bot + fila.gente;
  return { bot: fila.bot, gente: fila.gente, parte: total ? fila.bot / total : 0 };
}

// Whether her own initiatives are off in this group for the rest of today. Only groups.
export function cuotaLlena(chat) {
  if (!String(chat || "").endsWith("@g.us")) return false;
  const { gente, parte } = cuotaDeHoy(chat);
  return gente >= CUOTA.MIN_GENTE && parte >= CUOTA.FRENO;
}

export const _vaciarCache = () => cache.clear();
