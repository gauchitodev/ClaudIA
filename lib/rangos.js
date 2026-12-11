// Ranks by seniority and activity, like a server's ranks: they go up on their own. Each rank asks for days in the
// group (since the first time the bot saw the person there) and messages sent, and both have to be met: that way a
// newcomer can't climb by spamming, nor can someone who never writes climb by sticking around. On promotion the bot
// announces it in the group and pays a small prize. The stored rank lives in users.inGroup[chat].rango; the
// seniority in .desde.
import { generoDe } from "./genero.js";
import { updateUserInGroup, ganarCoins, primeraActividad } from "../database-functions.js";
import { esOwnerDe } from "./identidad.js";
import { DIA_MS, mediodiaDe } from "./tiempo.js";

// The bot owner's rank: it isn't earned with days or messages, it belongs to whoever is in "owners" in config.toml.
// It sits apart from RANGOS so it stays out of the automatic ladder and fires no promotion announcements.
export const RANGO_OWNER = { clave: "owner", nombre: "Owner", emoji: "🗿", dias: 0, mensajes: 0, premio: 0 };

export const RANGOS = [
  { clave: "nuevo", nombre: "Nuevo", femenino: "Nueva", emoji: "🌱", dias: 0, mensajes: 0, premio: 0 },
  { clave: "habitue", nombre: "Habitué", emoji: "🧉", dias: 7, mensajes: 100, premio: 10 },
  { clave: "delacasa", nombre: "De la casa", emoji: "🪑", dias: 30, mensajes: 500, premio: 25 },
  { clave: "veterano", nombre: "Veterano", femenino: "Veterana", emoji: "🎖️", dias: 90, mensajes: 2000, premio: 50 },
  { clave: "leyenda", nombre: "Leyenda", emoji: "👑", dias: 365, mensajes: 10000, premio: 100 },
];

const indice = (clave) => Math.max(0, RANGOS.findIndex((r) => r.clave === clave));
const mencion = (id) => `@${id.split("@")[0]}`;

// The caller's copy gets the new fields too, but only those fields reach the database, over the row as it is now:
// writing the whole copy back undid whatever changed since it was read (a mute, a warning, a message counted).
function guardarEnGrupo(chat, usuario, user, datos) {
  if (!user) return;
  if (!user.inGroup) user.inGroup = {};
  user.inGroup[chat] = { ...(user.inGroup[chat] || {}), ...datos };
  updateUserInGroup(usuario, chat, datos);
}

// Since when someone is in a group by their first day with recorded activity there (ms, its noon), or null with none.
// Nothing is stored: .importstats (lib/importar-stats.js) works it out for the group it copies from.
export function desdePorActividad(chat, usuario) {
  const primera = primeraActividad(chat, usuario);
  return primera ? mediodiaDe(primera) : null;
}

// Since when the bot has known the person in the group (ms). Rows predating the ranks don't have it: the first day
// with recorded activity is taken (or today, failing that) and stored so it doesn't drift.
export function desdeCuando(chat, usuario, user) {
  const guardado = user?.inGroup?.[chat]?.desde;
  if (guardado > 0) return guardado;
  const desde = desdePorActividad(chat, usuario) ?? Date.now();
  guardarEnGrupo(chat, usuario, user, { desde });
  return desde;
}

export const diasEnGrupo = (chat, usuario, user, ahora = Date.now()) => Math.max(0, Math.floor((ahora - desdeCuando(chat, usuario, user)) / DIA_MS));
export const mensajesEn = (chat, user) => user?.inGroup?.[chat]?.messageCount || 0;

// The highest rank whose two requirements are both met.
export function rangoPara(dias, mensajes) {
  let rango = RANGOS[0];
  for (const r of RANGOS) if (dias >= r.dias && mensajes >= r.mensajes) rango = r;
  return rango;
}

// { rango, dias, mensajes, siguiente, faltanDias, faltanMensajes }
export function rangoDe(chat, usuario, user, ahora = Date.now()) {
  const dias = diasEnGrupo(chat, usuario, user, ahora);
  const mensajes = mensajesEn(chat, user);
  // the owner has their own rank and climbs no further: there is no "next"
  const rango = esOwnerDe(usuario) ? RANGO_OWNER : rangoPara(dias, mensajes);
  const siguiente = rango.clave === "owner" ? null : RANGOS[indice(rango.clave) + 1] || null;
  return {
    rango,
    dias,
    mensajes,
    siguiente,
    faltanDias: siguiente ? Math.max(0, siguiente.dias - dias) : 0,
    faltanMensajes: siguiente ? Math.max(0, siguiente.mensajes - mensajes) : 0,
  };
}

// A rank's name in someone's gender (.genero, lib/genero.js): "Nueva", "Veterana"; the rest read the same.
export const nombreDeRango = (rango, genero) => (genero === "mujer" && rango.femenino) || rango.nombre;

export const etiquetaRango = (chat, usuario, user) => {
  const { rango } = rangoDe(chat, usuario, user);
  return `${rango.emoji} ${nombreDeRango(rango, generoDe(usuario))}`;
};

// Called on every message. The first time it stores the current rank silently (so old promotions aren't announced
// when the feature ships); after that, if they climbed, it stores it, pays the prize and returns the notice for the
// group. "pagar" set to false (economy off) still promotes and announces, just without the prize.
export function chequearAscenso(chat, usuario, user, ahora = Date.now(), { pagar = true } = {}) {
  if (!user) return null;
  if (esOwnerDe(usuario)) return null; // the owner doesn't get promoted: they already have their rank
  const { rango } = rangoDe(chat, usuario, user, ahora);
  const guardado = user.inGroup?.[chat]?.rango;
  if (!guardado || indice(rango.clave) <= indice(guardado)) {
    if (guardado !== rango.clave) guardarEnGrupo(chat, usuario, user, { rango: rango.clave });
    return null;
  }
  guardarEnGrupo(chat, usuario, user, { rango: rango.clave });
  const conPremio = pagar && rango.premio > 0;
  if (conPremio) ganarCoins(chat, usuario, rango.premio, "rango_ascenso");
  const requisitos = `${rango.dias} ${rango.dias === 1 ? "día" : "días"} en el grupo y ${rango.mensajes} mensajes`;
  const premio = conPremio ? ` +${rango.premio} UruCoins.` : "";
  return { texto: `${rango.emoji} ${mencion(usuario)} subió a *${nombreDeRango(rango, generoDe(usuario))}* (${requisitos}).${premio}`, mentions: [usuario] };
}

// ---------- textos ----------
export function textoRango(chat, usuario, user, esPropio = false) {
  const r = rangoDe(chat, usuario, user);
  const genero = generoDe(usuario);
  const titulo = esPropio ? "🎖️ *Tu rango:*" : `🎖️ *Rango de ${mencion(usuario)}:*`;
  const lineas = [`${titulo} ${r.rango.emoji} *${nombreDeRango(r.rango, genero)}*`, `${r.dias} ${r.dias === 1 ? "día" : "días"} en el grupo · ${r.mensajes} ${r.mensajes === 1 ? "mensaje" : "mensajes"}`];
  if (r.siguiente) {
    const faltan = [];
    if (r.faltanDias > 0) faltan.push(`${r.faltanDias} ${r.faltanDias === 1 ? "día" : "días"}`);
    if (r.faltanMensajes > 0) faltan.push(`${r.faltanMensajes} ${r.faltanMensajes === 1 ? "mensaje" : "mensajes"}`);
    lineas.push(`Siguiente: ${r.siguiente.emoji} ${nombreDeRango(r.siguiente, genero)}, ${faltan.length ? `faltan ${faltan.join(" y ")}` : "ya casi"}.`);
  } else if (r.rango.clave === "owner") {
    lineas.push("Rango de dueño del bot. No se sube ni se baja.");
  } else {
    lineas.push("Es el rango máximo. No hay más que subir, solo mantenerse.");
  }
  return { texto: lineas.join("\n"), mentions: [usuario] };
}

export function textoRangos() {
  const lineas = RANGOS.map((r) => {
    const pide = r.dias === 0 && r.mensajes === 0 ? "desde que llegás" : `${r.dias} días y ${r.mensajes} mensajes`;
    return `${r.emoji} *${r.nombre}* — ${pide}${r.premio > 0 ? ` (+${r.premio} coins al subir)` : ""}`;
  });
  return `🎖️ *RANGOS DEL GRUPO*\nSuben solos con días en el grupo (desde que el bot te vio por primera vez acá) y mensajes mandados; hay que cumplir los dos.\n\n${lineas.join("\n")}\n\n${RANGO_OWNER.emoji} *${RANGO_OWNER.nombre}* — no se gana: lo tiene quien hizo el bot.\n\nTu rango: .rango · el de otra persona: .rango @alguien`;
}