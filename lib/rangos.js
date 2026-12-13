// Ranks by seniority and activity, like a server's ranks: they go up on their own. Each rank asks for days in the
// group (since the first time the bot saw the person there) and messages sent, and both have to be met: that way a
// newcomer can't climb by spamming, nor can someone who never writes climb by sticking around. On promotion the bot
// announces it in the group and pays a small prize. The stored rank lives in users.inGroup[chat].rango; the
// seniority in .desde.
import { generoDe } from "./genero.js";
import { updateUserInGroup, ganarCoins, primeraActividad, enGrupoDe } from "../database-functions.js";
import { esOwnerDe, esElBot, idsDeParticipante, idsDeOwners, conIndice } from "./identidad.js";
import { nombreDe } from "./menciones.js";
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

const diasDesde = (desde, ahora) => Math.max(0, Math.floor((ahora - desde) / DIA_MS));
export const diasEnGrupo = (chat, usuario, user, ahora = Date.now()) => diasDesde(desdeCuando(chat, usuario, user), ahora);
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
  return `🎖️ *RANGOS DEL GRUPO*\nSuben solos con días en el grupo (desde que el bot te vio por primera vez acá) y mensajes mandados; hay que cumplir los dos.\n\n${lineas.join("\n")}\n\n${RANGO_OWNER.emoji} *${RANGO_OWNER.nombre}* — no se gana: lo tiene quien hizo el bot.\n\nTu rango: .rango · el de otra persona: .rango @alguien · los más altos del grupo: .toprangos`;
}

// ---------- the group's top (.toprangos) ----------
export const TOP_RANGOS = 10;

// Someone's ids with the LIDs first, as .inactivos reads them: a number may also have an old row keyed by itself.
const lidPrimero = (ids) => [...ids].sort((a, b) => b.endsWith("@lid") - a.endsWith("@lid"));

// The first of someone's ids, the LIDs first, that has a row, with what the row has of the group: [id, datos], or []
// with none. It stops there: in a group of 3000, asking for every id took the top from 0.3 s to 0.6 s.
function filaEnGrupo(ids, chat) {
  for (const id of lidPrimero(ids)) {
    const datos = enGrupoDe(id, chat);
    if (datos) return [id, datos];
  }
  return [];
}

// Everyone the group has now with a message counted there, but the bot and its owners (theirs isn't a rank earned with
// days or messages): their rank, days and messages as .rango works them out, the highest rank first, then whoever sent
// more messages, then whoever has been there longer. It goes by the group's participants and not by the rows that have
// the group: whoever left keeps their row, and their days kept running. Nothing is stored: a row from before the ranks,
// without "desde", gets its days from its first activity, as desdeCuando would (.rango stores them when asked).
// [{ usuario, ids, rango, dias, mensajes }], usuario being the id their row was found by.
export function topRangos(chat, participants, { client, ahora = Date.now() } = {}) {
  const grupo = conIndice(participants);
  const owners = idsDeOwners();
  const top = [];
  for (const p of grupo) {
    if (esElBot(p, client)) continue;
    const ids = idsDeParticipante(p, grupo);
    if (ids.some((id) => owners.has(id))) continue;
    const [usuario, fila] = filaEnGrupo(ids, chat);
    if (!(fila?.messageCount > 0)) continue;
    const dias = diasDesde(fila.desde || (desdePorActividad(chat, usuario) ?? ahora), ahora);
    top.push({ usuario, ids, rango: rangoPara(dias, fila.messageCount), dias, mensajes: fila.messageCount });
  }
  return top.sort((a, b) => indice(b.rango.clave) - indice(a.rango.clave) || b.mensajes - a.mensajes || b.dias - a.dias);
}

const tantos = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

// Someone's place in the top past their name: their rank in their gender, their days and their messages.
const enElTop = (e) => `${e.rango.emoji} ${nombreDeRango(e.rango, generoDe(e.usuario))} · ${tantos(e.dias, "día", "días")} · ${tantos(e.mensajes, "mensaje", "mensajes")}`;

// .toprangos: the first TOP_RANGOS by their names, without tagging them (ten mentions per query filled their phones
// with notifications, as .baltop found), and where whoever asks stands when they didn't make it. To name them another
// way, wrap it in nombrandoPor (lib/menciones.js).
export function textoTopRangos(chat, participants, quien, { client, ahora = Date.now() } = {}) {
  const top = topRangos(chat, participants, { client, ahora });
  if (!top.length) return "🎖️ Todavía no hay mensajes contados de nadie que esté en el grupo.";
  const lineas = top.slice(0, TOP_RANGOS).map((e, i) => `${i + 1}. ${nombreDe(e.usuario)} — ${enElTop(e)}`);
  const puesto = top.findIndex((e) => e.ids.includes(quien));
  let pie = "";
  if (puesto >= TOP_RANGOS) pie = `\n\nVos: puesto ${puesto + 1} de ${top.length} — ${enElTop(top[puesto])}`;
  else if (puesto < 0 && esOwnerDe(quien)) pie = `\n\n${RANGO_OWNER.emoji} Vos no entrás: el rango de owner no se gana con días ni mensajes.`;
  return `🎖️ *TOP DE RANGOS*\n_Por rango; con el mismo rango, primero el que mandó más mensajes._\n\n${lineas.join("\n")}${pie}`;
}