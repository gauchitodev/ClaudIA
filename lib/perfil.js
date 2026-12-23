// A person's record in the group: it gathers into one message what the economy, the jobs, the activity, the couples,
// the birthdays and the shop each store. Used by .perfil.
import { getChat, getSaldoCoins, puestoCoins, getCumple, puestoRankingMensual, contarMovimientos } from "../database-functions.js";
import { laburoDe, textoNivel, nombreDeOficio, experienciasDe, OFICIOS } from "./laburos.js";
import { empleoDe } from "./empresas.js";
import { lineaDeFama } from "./escenas.js";
import { textoRacha } from "./actividad.js";
import { textoInventario, lineaDeBienes } from "./tienda.js";
import { MESES, edad } from "./cumpleanos.js";
import { mesDe } from "./hashtags.js";
import { duracion } from "./tiempo.js";
import { rangoDe, nombreDeRango } from "./rangos.js";
import { generoDe } from "./genero.js";
import { lineaDeRedes } from "./redes-persona.js";
import { lineaDeTags } from "./tags.js";
import { monedasActivas, apuestaMaxima, COINS } from "./urucoins.js";
import { resumenReputacion } from "./reputacion.js";
import { parejaDe } from "./parejas.js";
import { resumenFamilia } from "./familia.js";
import { contarPublicacionesActivas } from "../database-functions.js";
import { etiquetaRol } from "./roles.js";
import { noRecibeLlamados } from "./menciones-generales.js";
import { idsDe } from "./identidad.js";

const mencion = (id) => `@${id.split("@")[0]}`;

// Returns { texto, mentions }. "user" is that person's users row (getUser); esPropio changes the title and the tone.
// participants are the group's, for their bot role (etiquetaRol): by the database alone, the record of whoever has a
// number now showed the role of whoever had it before.
export function textoPerfil(chat, lid, user, esPropio = false, participants = null) {
  const mentions = [lid];
  const lineas = [];

  const r = rangoDe(chat, lid, user);
  const rol = etiquetaRol(chat, lid, participants);
  const genero = generoDe(lid);
  lineas.push(`${r.rango.emoji} ${nombreDeRango(r.rango, genero)}${rol ? ` · ${rol}` : ""} · ${r.dias === 0 ? "en el grupo desde hoy" : `${r.dias} ${r.dias === 1 ? "día" : "días"} en el grupo`}`);

  // with the economy off (.monedas / .modo compraventa) the record shows no coins, job, streak, duels or items
  const conEconomia = monedasActivas(chat);
  if (conEconomia) {
    const saldo = getSaldoCoins(chat, lid);
    const puesto = puestoCoins(chat, lid);
    lineas.push(`🪙 ${saldo} UruCoins${puesto ? ` · puesto ${puesto} del grupo` : ""}${saldo >= COINS.APUESTA_MIN ? ` · apuesta máxima ${apuestaMaxima(chat, lid, COINS.CASINO_APUESTA_MAX)}` : ""}`);

    const laburo = laburoDe(chat, lid);
    // Whoever works in a company has its post's trade as theirs: where, said after it (lib/empresas.js).
    const empleo = laburo ? empleoDe(chat, lid) : null;
    lineas.push(laburo ? `💼 ${laburo.oficio.emoji} ${nombreDeOficio(laburo.oficio, genero)}, ${textoNivel(laburo.cobros)}${empleo ? ` · en *${empleo.empresa.nombre}*` : ""}` : "💼 Sin laburo (.laburos)");
    // The trades they had and left: their level waits for them.
    const guardados = experienciasDe(chat, lid).filter((x) => !x.actual);
    if (guardados.length) lineas.push(`🎒 Oficios guardados: ${guardados.map((x) => `${nombreDeOficio(OFICIOS[x.oficio], genero).toLowerCase()} nv.${x.nivel}`).join(", ")}`);
    // The fame the payday scenes gave them, with the nickname it earned (lib/escenas.js).
    const fama = lineaDeFama(chat, lid);
    if (fama) lineas.push(fama);

    lineas.push(textoRacha(chat, lid, { esPropio }) || "🔥 Sin racha diaria");
  }

  const ranking = puestoRankingMensual(mesDe(), chat, lid);
  if (ranking) lineas.push(`🏆 Ranking del mes: puesto ${ranking.puesto} · ${ranking.recibidas} reacciones recibidas, ${ranking.emitidas} dadas`);

  // duels played = bets minus refunds (challenges declined or expired and draws don't count as played)
  const jugados = contarMovimientos(chat, lid, "duelo_apuesta") - contarMovimientos(chat, lid, "duelo_devolucion");
  if (conEconomia && jugados > 0) {
    const ganados = contarMovimientos(chat, lid, "duelo_premio");
    lineas.push(`⚔️ Duelos: ${ganados} ${ganados === 1 ? "ganado" : "ganados"} de ${jugados}`);
  }

  const pareja = parejaDe(lid);
  if (pareja) {
    mentions.push(pareja.pareja);
    const casados = pareja.casadosDesde > 0;
    const desde = casados ? pareja.casadosDesde : pareja.desde;
    const hace = desde > 0 ? `, desde hace ${duracion(Date.now() - desde)}` : "";
    lineas.push(`${casados ? "💍 Matrimonio con" : "💞 Pareja:"} ${mencion(pareja.pareja)}${hace}`);
  }

  const familia = resumenFamilia(lid);
  if (familia) lineas.push(familia);

  const reputacion = resumenReputacion(lid);
  if (reputacion) lineas.push(`⭐ Reputación: ${reputacion}`);
  const publicaciones = contarPublicacionesActivas(chat, lid);
  if (publicaciones > 0) lineas.push(`🏷️ ${publicaciones} ${publicaciones === 1 ? "publicación activa" : "publicaciones activas"} (.mias)`);

  const cumple = getCumple(chat, lid);
  // With the age if the year was noted (lib/cumpleanos.js): the ones from before .cumple asked for it have none.
  if (cumple) lineas.push(`🎂 Cumple: ${cumple.dia} de ${MESES[cumple.mes - 1]}${cumple.anio ? ` · ${edad(cumple)} años` : ""}`);

  // As they set it with .genero (lib/genero.js); nothing set, nothing said.
  if (genero) lineas.push(genero === "mujer" ? "♀️ Mujer" : "♂️ Hombre");

  const mensajes = user?.inGroup?.[chat]?.messageCount;
  if (mensajes > 0) lineas.push(`💬 ${mensajes} mensajes en el grupo`);

  // the inventory already carries the job line; here it goes at the top, so it's filtered out
  const items = textoInventario(chat, lid, null, { sinBienes: true }).split("\n").filter((l) => l && !l.startsWith("💼"));
  if (conEconomia && items.length) lineas.push(`🎒 ${items.join(" · ")}`);
  // The house, the car and the pet bought in the shop (lib/tienda.js), on a line of their own.
  const bienes = conEconomia ? lineaDeBienes(chat, lid) : "";
  if (bienes) lineas.push(`🏠 ${bienes}`);

  if (user?.apodo) lineas.push(`🏷️ Claudia ${esPropio ? "te" : "le"} dice "${user.apodo}"`);
  // Their own social links in this group (.misredes, lib/redes-persona.js).
  const redes = lineaDeRedes(lid, chat);
  if (redes) lineas.push(redes);
  // The tags they put on themselves in this group (.tag, lib/tags.js), unless it has them off.
  const tags = getChat(chat)?.tags === 0 ? "" : lineaDeTags(chat, lid);
  if (tags) lineas.push(tags);
  // Out of this group's calls to everyone (.notagall, lib/menciones-generales.js).
  if (noRecibeLlamados(chat, idsDe(lid, { conSuNumero: true }))) lineas.push(esPropio ? "🔕 No recibís los llamados a todos (.sitagall para volver)" : "🔕 No recibe los llamados a todos (.notagall)");

  const titulo = esPropio ? "👤 *Tu perfil*" : `👤 *Perfil de ${mencion(lid)}*`;
  return { texto: `${titulo}\n\n${lineas.join("\n")}`, mentions };
}
