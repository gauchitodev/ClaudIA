// Jobs: each person picks a trade and collects a daily wage with .cobrar, with a random event that bumps it up or
// down; some paydays come as a scene with options instead (lib/escenas.js). The trade shows up in .baltop and .timba, and Claudia knows it so she can tease people in conversation when
// it's about work or money (hablaDeLaburoOPlata).
// The events are random (the AI doesn't decide them). It has its own table, created right here.
// The base wage is dynamic, like Jobs Reborn's "dynamic payment": it rises for trades with few people and falls for
// crowded ones, counting people across every group the bot is in (see LABURO.DINAMICO_* and factorSueldo).
// There are levels too, as in Jobs Reborn: each payday adds experience and each level grants a wage bonus (see
// LABURO.NIVEL_* and nivelDe). Each trade keeps its own experience: switching takes you to what you had in the new one
// (level 1 if you never had it) and what you had in the one you leave waits for you (experienciaEn, pasarAOficio).
// Working in a company counts as working its post's trade, which is theirs while they hold it (lib/empresas.js).
// The trades go by rubro (RUBROS): .laburos shows a line a rubro, with what each trade pays today, and .laburos <rubro>
// tells each one of it. Every post of a company (lib/empresas.js) is one of these trades.
import { generoDe, concordar } from "./genero.js";
import { randomInt } from "crypto";
import { ganarCoins, gastarCoins, getSaldoCoins, getItem, db } from "../database-functions.js";
import { PUEBLO, modificador, eventosActivos, estaHerido, curar } from "./pueblo.js";

export const LABURO = {
  CAMBIO_COSTO: 20, // switching jobs costs this (the first one is free)
  CAMBIO_ESPERA_DIAS: 3, // and you have to wait this long since taking the previous one
  // Dynamic wage: for each person a trade is below the average across all trades, the wage rises by DINAMICO_PASO;
  // for each one above, it drops by the same. Capped, so an empty trade doesn't pay a fortune nor a crowded one pay
  // nothing. The average is computed over the people in every group the bot is in.
  DINAMICO_PASO: 0.1,
  DINAMICO_BONUS_MAX: 0.5, // an empty trade pays up to +50 %
  DINAMICO_PENALIZACION_MAX: 0, // 0 = crowded trades do NOT earn less, they stay at the base wage
  // Levels: level 2 takes NIVEL_DIAS_BASE paydays and each level after that takes one more than the last (3, 4, 5...).
  // Each level above 1 adds NIVEL_BONUS to the wage, up to NIVEL_MAX. Paydays are counted per trade.
  NIVEL_DIAS_BASE: 3,
  NIVEL_BONUS: 0.05, // +5 % per level: level 10 pays +45 %
  NIVEL_MAX: 10,
};

export const OFICIOS = {
  tambero: { nombre: "Tambero", femenino: "Tambera", emoji: "🐄", sueldo: 25, rubro: "campo", afines: ["peon", "quesero", "veterinario"], desc: "Te levantás a las 5. Las vacas no saben de feriados.",
    eventos: [[0.5, "Se te escapó una vaca al camino y perdiste media mañana buscándola."], [1.5, "Ordeñe récord: la cooperativa te pagó de más."], [2, "Vendiste un ternero por encima del precio. Día redondo."]] },
  camionero: { nombre: "Camionero", femenino: "Camionera", emoji: "🚛", sueldo: 30, rubro: "ruta", afines: ["chofer", "taxista", "despachante"], desc: "Ruta, termo y radio. Cobra bien, dormís poco.",
    eventos: [[0.5, "Cortaron la ruta 5 y quedaste varado: cobrás la mitad."], [1.5, "Viaje de ida y vuelta con carga completa. Extra."], [2, "Flete urgente a Rivera, doble tarifa."]] },
  peon: { nombre: "Peón de estancia", femenino: "Peona de estancia", emoji: "🐎", sueldo: 22, rubro: "campo", afines: ["tambero", "veterinario"], desc: "Alambrar, aparte, esquila. Sueldo justo, cuero curtido.",
    eventos: [[0.5, "Se rompió el alambrado del fondo y el patrón te lo descontó."], [1.5, "Esquila terminada antes de tiempo, te dieron un extra."], [2, "Doma un potro que nadie podía. El patrón te subió el sueldo hoy."]] },
  guardavidas: { nombre: "Guardavidas", emoji: "🏖️", sueldo: 20, rubro: "vocacion", afines: ["enfermero", "patovica"], desc: "Silla alta, silbato y protector. En invierno cobrás igual, no preguntes.",
    eventos: [[0.5, "Día de lluvia, playa vacía, la intendencia te mandó a casa temprano."], [1.5, "Rescataste a un turista. Salió en el diario, propina incluida."], [2, "Te contrataron para una fiesta privada en Punta. Doble."]] },
  chofer: { nombre: "Chofer de ómnibus", emoji: "🚌", sueldo: 25, rubro: "ruta", afines: ["camionero", "taxista"], desc: "Línea del interior, paradas que no existen en el mapa.",
    eventos: [[0.5, "Se rompió el ómnibus en Durazno. Medio día de sueldo."], [1.5, "Turno extra en la Terminal, cobrás y medio."], [2, "Viaje especial a un casamiento. Te pagaron doble y comiste gratis."]] },
  oficinista: { nombre: "Oficinista", emoji: "💼", sueldo: 22, rubro: "oficina", afines: ["contador", "gerente", "despachante"], desc: "Planillas, mails y aire acondicionado. Estable, sin gloria.",
    eventos: [[0.5, "Se cayó el sistema y te mandaron a casa sin las horas."], [1.5, "Cerraste el balance antes de tiempo. Bono chico."], [2, "Ascenso. Bueno, un ascenso de oficina: doble hoy y ya."]] },
  dj: { nombre: "DJ", emoji: "🎧", sueldo: 28, rubro: "noche", afines: ["rrpp", "streamer"], desc: "Fiestas, cumples de 15 y algún boliche. Cobrás cuando hay evento.",
    eventos: [[0.5, "Se suspendió la fiesta por lluvia. Cobraste la seña nomás."], [1.5, "Pasaste hasta las 7 de la mañana. Te dieron propina."], [2, "Te contrató un boliche de Punta para la temporada. Doble."]] },
  mecanico: { nombre: "Mecánico", femenino: "Mecánica", emoji: "🔧", sueldo: 26, rubro: "ruta", afines: ["camionero", "taxista", "chofer"], desc: "Manos negras y clientes que te dicen \"hace un ruidito raro\".",
    eventos: [[0.5, "Te equivocaste de junta y tuviste que desarmar todo de nuevo. Perdiste el día."], [1.5, "Arreglaste una caja que tres talleres habían rebotado. Pagaron sin chistar."], [2, "Te trajeron una cosechadora en plena zafra. Urgencia, tarifa doble."]] },
  mozo: { nombre: "Mozo", femenino: "Moza", emoji: "🍽️", sueldo: 21, rubro: "barrio", afines: ["panadero", "rrpp"], desc: "Bandeja, sonrisa y pies rotos. La propina es lo que salva.",
    eventos: [[0.5, "Se te cayó una bandeja llena y te la descontaron."], [1.5, "Mesa de doce que dejó buena propina."], [2, "Cubriste un casamiento entero. Cobraste doble y te llevaste comida."]] },
  feriante: { nombre: "Feriante", emoji: "🍅", sueldo: 23, rubro: "barrio", afines: ["panadero", "quesero"], desc: "Cuatro de la mañana, puesto armado, y a gritar precios.",
    eventos: [[0.5, "Llovió toda la mañana y no fue nadie. Media feria perdida."], [1.5, "Vendiste todo antes del mediodía y levantaste temprano."], [2, "Se te acercó un restorán a comprar por cajón. Día redondo."]] },
  taxista: { nombre: "Taxista", emoji: "🚕", sueldo: 24, rubro: "ruta", afines: ["chofer", "camionero"], desc: "Vueltas, tarifa dinámica y conversación obligatoria.",
    eventos: [[0.5, "Se te pinchó una goma y perdiste medio turno."], [1.5, "Agarraste hora pico con tarifa alta toda la tarde."], [2, "Viaje al aeropuerto ida y vuelta con espera paga. Doble."]] },
  enfermero: { nombre: "Enfermero", femenino: "Enfermera", emoji: "🏥", sueldo: 27, rubro: "vocacion", afines: ["veterinario", "guardavidas"], desc: "Turnos de doce horas. Te agradecen poco y te necesitan siempre.",
    eventos: [[0.5, "Te mandaron a cubrir a un compañero y saliste tarde sin las horas."], [1.5, "Guardia tranquila con adicional nocturno."], [2, "Doble turno en emergencia. Te pagaron todo y con recargo."]] },
  maestra: { nombre: "Maestra", masculino: "Maestro", emoji: "📚", sueldo: 20, rubro: "vocacion", afines: ["enfermero", "oficinista"], desc: "Treinta gurises, cero materiales y todo el amor del mundo.",
    eventos: [[0.5, "Se cortó la luz en la escuela y mandaron a todos a casa."], [1.5, "Diste clases particulares después de hora."], [2, "Te salió una suplencia doble en la escuela de al lado."]] },
  futbolista: { nombre: "Futbolista", emoji: "⚽", sueldo: 24, rubro: "vocacion", afines: ["guardavidas", "patovica"], desc: "Ascenso uruguayo: cancha de tierra, sueño de Primera.",
    eventos: [[0.5, "Te sacaron roja a los diez minutos y te multaron."], [1.5, "Metiste el gol del triunfo. Premio por partido ganado."], [2, "Vino un veedor a verte y jugaste el partido de tu vida. Prima."]] },
  naranjita: { nombre: "Cuidacoches", emoji: "🅿️", sueldo: 18, rubro: "barrio", afines: ["patovica", "feriante"], desc: "Trapo en mano y \"tranquilo que te lo cuido\". Todo a la gorra.",
    eventos: [[0.5, "Vino la municipal y tuviste que levantar campamento."], [1.5, "Había partido en el Centenario y se llenó la cuadra."], [2, "Un tipo de traje te dejó un billete grande y ni esperó el vuelto."]] },
  streamer: { nombre: "Streamer", emoji: "📺", sueldo: 22, rubro: "noche", afines: ["dj", "rrpp"], desc: "Ocho horas en vivo para catorce personas. Pero un día pegás.",
    eventos: [[0.5, "Se te cayó internet en la mitad del directo. Adiós audiencia."], [1.5, "Te cayeron unas suscripciones de la nada."], [2, "Un clip tuyo se hizo viral. Doble de todo esta semana."]] },
  panadero: { nombre: "Panadero", femenino: "Panadera", emoji: "🥖", sueldo: 23, rubro: "barrio", afines: ["quesero", "mozo", "feriante"], desc: "Arrancás a las tres de la mañana y el barrio te quiere.",
    eventos: [[0.5, "Se te pasó la hornada entera y la tuviste que tirar."], [1.5, "Vendiste todos los bizcochos antes de las nueve."], [2, "Te encargaron el pan de un casamiento. Doble."]] },
  politico: { nombre: "Político", femenino: "Política", emoji: "🏛️", sueldo: 15, rubro: "oficina", afines: ["gerente", "rrpp"], desc: "Paga poco, todos te odian, y encima te cae la prensa.",
    eventos: [[0.5, "Te escracharon en la puerta de tu casa. Cobrás la mitad por la vergüenza."], [1.5, "Inauguraste una placa. Viático."], [2, "Cobraste 'gastos de representación'. Mejor no preguntar."]] },
  // The posts of the companies (lib/empresas.js) that weren't a trade yet: every post is one now.
  despachante: { nombre: "Despachante de aduana", emoji: "📑", sueldo: 27, rubro: "ruta", afines: ["contador", "oficinista", "camionero"], desc: "Sellos, guías y un contenedor trancado en el puerto desde el martes.",
    eventos: [[0.5, "Paro en el puerto: el contenedor sigue arriba del barco y tus honorarios también."], [1.5, "Sacaste una carga de la Aduana en una mañana. El cliente no lo podía creer, y pagó extra."], [2, "Un importador grande se pasó a tu estudio por recomendación. Doble."]] },
  veterinario: { nombre: "Veterinario", femenino: "Veterinaria", emoji: "🐾", sueldo: 28, rubro: "campo", afines: ["enfermero", "tambero", "peon"], desc: "Partos a las tres de la mañana y perros que muerden al que los cura.",
    eventos: [[0.5, "Un toro te dio una patada en plena vacunación. Media jornada mirando el techo del galpón."], [1.5, "Vacunaste todo el rodeo de una estancia en una mañana. Pagaron al contado."], [2, "Salvaste al caballo de carrera de un estanciero. Te pagó como si fueras de la familia."]] },
  quesero: { nombre: "Quesero", femenino: "Quesera", emoji: "🧀", sueldo: 24, rubro: "campo", afines: ["tambero", "panadero"], desc: "Tina, cuajo y paciencia. El colonia no se apura.",
    eventos: [[0.5, "Se te cortó la cuajada y salió ricota. Ricota cara."], [1.5, "Vendiste toda la horma en la feria antes del mediodía."], [2, "Un restorán de Punta te encargó quesos para la temporada. Doble."]] },
  patovica: { nombre: "Patovica", emoji: "💪", sueldo: 22, rubro: "noche", afines: ["guardavidas", "naranjita"], desc: "Brazos cruzados, cara de pocos amigos y \"hoy no, flaco\".",
    eventos: [[0.5, "Separaste una pelea y te llevaste el único piñón de la noche."], [1.5, "Noche tranquila y el dueño te dio propina por la cara de malo."], [2, "Te contrataron de seguridad para el recital de una banda argentina. Doble."]] },
  rrpp: { nombre: "RRPP", emoji: "🎟️", sueldo: 22, rubro: "noche", afines: ["dj", "mozo", "politico"], desc: "Listas, pulseras y \"te pongo free hasta la una\". Vivís del celular.",
    eventos: [[0.5, "Llenaste la lista de amigos que no pagan. El dueño hizo cuentas."], [1.5, "Metiste una despedida de soltera de cuarenta. Comisión por cabeza."], [2, "Trajiste a un futbolista famoso al boliche y salió en todas las redes. Doble."]] },
  gerente: { nombre: "Gerente", emoji: "👔", sueldo: 30, rubro: "oficina", afines: ["contador", "oficinista", "politico"], desc: "Reuniones que podrían haber sido un mail, y la culpa siempre es de otro.",
    eventos: [[0.5, "Te pasaste la jornada en una reunión para decidir cuándo hacer la reunión."], [1.5, "Presentaste un PowerPoint con flechitas y el directorio aplaudió. Bono."], [2, "Cerraste el trimestre en verde, aunque nadie sabe bien cómo. Doble."]] },
  contador: { nombre: "Contador", femenino: "Contadora", emoji: "🧮", sueldo: 28, rubro: "oficina", afines: ["oficinista", "despachante", "gerente"], desc: "Balances, la DGI y clientes que traen las boletas en una bolsa del súper.",
    eventos: [[0.5, "Se cayó la página de la DGI el día del vencimiento. Trabajaste gratis hasta las tres."], [1.5, "Cerraste tres balances en el día, y cobraste los honorarios, que es lo más raro."], [2, "Le encontraste a un cliente un crédito fiscal que ni sabía que tenía. Te pagó doble."]] },
};

// The trades by rubro, for .laburos: the list whole doesn't fit in a WhatsApp message without being a wall, so it goes
// a line a rubro, and .laburos <rubro> tells each trade of it. In the order .laburos shows them.
export const RUBROS = {
  campo: { nombre: "Campo", emoji: "🌾" },
  ruta: { nombre: "Ruta", emoji: "🛣️", alias: ["transporte"] },
  barrio: { nombre: "Barrio", emoji: "🏪", alias: ["comercio"] },
  noche: { nombre: "Noche y pantalla", emoji: "🪩", alias: ["pantalla", "boliche"] },
  oficina: { nombre: "Oficina", emoji: "🏢" },
  vocacion: { nombre: "Vocación", emoji: "🏅", alias: ["servicio"] },
};
export const oficiosDelRubro = (rubro) => Object.keys(OFICIOS).filter((k) => OFICIOS[k].rubro === rubro);

const EVENTOS_GENERALES = [
  [1, "Día normal, cobraste tu sueldo."],
  [1, "Nada raro hoy. Sueldo de siempre."],
  [1.5, "Horas extra: te pagaron y medio."],
  [0.5, "Llegaste tarde y te descontaron medio día."],
];

const pad = (n) => String(n).padStart(2, "0");
const claveDia = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

// The row even after quitting (.renunciar leaves it with no trade): it says when they took their last job.
const filaDe = (chat, usuario) => db.prepare(`SELECT * FROM laburos WHERE chat = ? AND usuario = ?`).get(chat, usuario);

export function laburoDe(chat, usuario) {
  const row = filaDe(chat, usuario);
  if (!row || !OFICIOS[row.laburo]) return null;
  return { ...row, oficio: OFICIOS[row.laburo] };
}

// ---------- experience, trade by trade ----------
// What someone has worked in each trade of a group is theirs: the one they're in now is laburos.cobros, as always, and
// what they had in the ones they left waits in laburos_experiencia until they come back. Working in a company counts
// too (lib/empresas.js): the post is a trade, and while they hold it, it's theirs.
const guardadaEn = (chat, usuario, oficio) => db.prepare(`SELECT cobros FROM laburos_experiencia WHERE chat = ? AND usuario = ? AND oficio = ?`).get(chat, usuario, oficio)?.cobros || 0;

export function experienciaEn(chat, usuario, oficio) {
  const fila = filaDe(chat, usuario);
  return fila && fila.laburo === oficio ? fila.cobros || 0 : guardadaEn(chat, usuario, oficio);
}
export const nivelEn = (chat, usuario, oficio) => nivelDe(experienciaEn(chat, usuario, oficio));

// Every trade someone has worked in, in a group, the current one first and then the most worked: [{ oficio, cobros,
// nivel, actual }].
export function experienciasDe(chat, usuario) {
  const fila = filaDe(chat, usuario);
  const actual = fila && OFICIOS[fila.laburo] ? [{ oficio: fila.laburo, cobros: fila.cobros || 0, actual: true }] : [];
  const guardadas = db.prepare(`SELECT oficio, cobros FROM laburos_experiencia WHERE chat = ? AND usuario = ? AND cobros > 0 ORDER BY cobros DESC, oficio ASC`).all(chat, usuario).filter((x) => OFICIOS[x.oficio] && x.oficio !== fila?.laburo);
  return [...actual, ...guardadas.map((x) => ({ ...x, actual: false }))].map((x) => ({ ...x, nivel: nivelDe(x.cobros) }));
}

// What someone has worked in all their trades of a group, and the best level they have in any: how much they play,
// whatever trade they're in now (lib/elecciones.js, who votes; lib/banco.js, how much it lends). Being hired into a
// new trade doesn't make anyone a beginner there.
export const experienciaTotal = (chat, usuario) => experienciasDe(chat, usuario).reduce((s, x) => s + x.cobros, 0);
export const mejorNivel = (chat, usuario) => Math.max(0, ...experienciasDe(chat, usuario).map((x) => x.nivel));

// Someone moves to another trade: what they had in the one they leave is kept, and what they had kept of the new one
// comes back. desde is when they took it (the wait to change again, and who votes in the elections, count from it);
// null keeps the one they had, as a hire does (lib/empresas.js): being hired isn't taking a trade by hand. Returns
// { antes: { oficio, cobros } | null, cobros } (what they bring to the new one).
export function pasarAOficio(chat, usuario, clave, { desde = Date.now() } = {}) {
  return db.transaction(() => {
    const fila = filaDe(chat, usuario);
    const antes = fila && OFICIOS[fila.laburo] ? { oficio: fila.laburo, cobros: fila.cobros || 0 } : null;
    if (antes?.oficio === clave) return { antes: null, cobros: antes.cobros };
    // MAX, not the one or the other: if it ever were in both places, nobody loses what they worked.
    if (antes?.cobros > 0) db.prepare(`INSERT INTO laburos_experiencia (chat, usuario, oficio, cobros) VALUES (?, ?, ?, ?) ON CONFLICT(chat, usuario, oficio) DO UPDATE SET cobros = MAX(cobros, excluded.cobros)`).run(chat, usuario, antes.oficio, antes.cobros);
    const cobros = guardadaEn(chat, usuario, clave);
    db.prepare(`DELETE FROM laburos_experiencia WHERE chat = ? AND usuario = ? AND oficio = ?`).run(chat, usuario, clave);
    if (fila) db.prepare(`UPDATE laburos SET laburo = ?, cobros = ?, desde = COALESCE(?, desde) WHERE chat = ? AND usuario = ?`).run(clave, cobros, desde, chat, usuario);
    else db.prepare(`INSERT INTO laburos (chat, usuario, laburo, desde, ultimo_cobro, cobros) VALUES (?, ?, ?, ?, '', ?)`).run(chat, usuario, clave, desde ?? Date.now(), cobros);
    return { antes, cobros };
  })();
}

// The post someone holds in a company of the group, or null (lib/empresas.js's tables, read here: that file imports
// this one). While they hold it, the post's trade is theirs.
const puestoQueOcupa = (chat, usuario) => db.prepare(`SELECT emp.puesto, e.nombre FROM empresas_empleados emp JOIN empresas e ON e.id = emp.empresa WHERE e.chat = ? AND emp.usuario = ?`).get(chat, usuario) || null;

// The words of a talk about work or money, on text without accents. Claudia is told someone's job only then
// (plugins/_auto-ia.js): told with every message, she dragged it in where it had nothing to do. Left out, words that
// mostly mean something else in a chat: "turno" (a game's), "ganar" (a game), "facturas" (pastries), "Lucas" (a
// name), "bancar" (to back someone), "peso" (weight), "me cuesta" (it's hard for me), "gastar" (to tease).
const LABURO_O_PLATA = new RegExp(
  `\\b(${[
    // work
    "labur\\w*",
    "trabaj\\w*",
    "emplead[oa]s?",
    "empleos?",
    "desemple\\w*",
    "oficios?",
    "profesion\\w*",
    "jef[ae]s?",
    "patron(es|a|as)?",
    "oficinas?",
    "changas?",
    "renunci\\w*",
    "despid\\w*",
    "jubil\\w*",
    "sueldos?",
    "salarios?",
    "aguinaldos?",
    "horas extras?",
    "cobr(o|os|a|as|an|ar|e|en|aste|amos|ando|ado|ados)",
    "pag(o|os|a|as|an|ar|ue|uen|aste|amos|ando|ado|ados)",
    // money
    "plata",
    "guita",
    "dinero",
    "mangos?",
    "pesos",
    "dolar(es)?",
    "urucoins?",
    "coins",
    "monedas?",
    "saldo",
    "deudas?",
    "prest\\w*",
    "ahorr\\w*",
    "fundid[oa]s?",
    "precios?",
    "caros?",
    "barat[oa]s?",
    "alquiler(es)?",
    "impuestos?",
    "negocios?",
    "inversion(es)?",
    "millonari[oa]s?",
  ].join("|")})\\b`,
);
export const hablaDeLaburoOPlata = (...textos) =>
  LABURO_O_PLATA.test(
    textos
      .filter(Boolean)
      .join(" ")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, ""),
  );

// Days left before they can take another job (0: now). The wait counts from when they took the last one.
function diasParaCambiar(fila, ahora = Date.now()) {
  const diasDesde = (ahora - fila.desde) / (24 * 60 * 60 * 1000);
  return diasDesde < LABURO.CAMBIO_ESPERA_DIAS ? Math.ceil(LABURO.CAMBIO_ESPERA_DIAS - diasDesde) : 0;
}
const dias = (n) => `${n} ${n === 1 ? "día" : "días"}`;

// A trade's name in someone's gender (.genero, lib/genero.js): "Tambera", and "Maestro" for a man; the rest read the
// same.
export const nombreDeOficio = (oficio, genero) => (genero === "mujer" && oficio.femenino) || (genero === "hombre" && oficio.masculino) || oficio.nombre;

// "🐄 Tambero" or "" — to show next to the name
export function etiquetaLaburo(chat, usuario) {
  const l = laburoDe(chat, usuario);
  if (!l) return "";
  const nivel = nivelDe(l.cobros);
  return `${l.oficio.emoji} ${nombreDeOficio(l.oficio, generoDe(usuario))}${nivel > 1 ? ` nv.${nivel}` : ""}`;
}

// ---------- niveles ----------
// Total paydays a level takes: level 1 is free, level 2 takes NIVEL_DIAS_BASE, level 3 one more, and so on.
export function cobrosParaNivel(nivel) {
  let total = 0;
  for (let n = 2; n <= nivel; n++) total += LABURO.NIVEL_DIAS_BASE + (n - 2);
  return total;
}

export function nivelDe(cobros) {
  let nivel = 1;
  while (nivel < LABURO.NIVEL_MAX && cobros >= cobrosParaNivel(nivel + 1)) nivel++;
  return nivel;
}

// The level's wage multiplier: 1 at level 1, 1.05 at level 2...
export const factorNivel = (nivel) => 1 + (nivel - 1) * LABURO.NIVEL_BONUS;

const pctNivel = (nivel) => Math.round((factorNivel(nivel) - 1) * 100);

// "nivel 3 (+10 %); faltan 5 cobros para el nivel 4" / "nivel 10 (+45 %), el máximo"
export function textoNivel(cobros) {
  const nivel = nivelDe(cobros);
  if (nivel >= LABURO.NIVEL_MAX) return `nivel ${nivel} (+${pctNivel(nivel)} %), el máximo`;
  const faltan = cobrosParaNivel(nivel + 1) - cobros;
  return `nivel ${nivel}${nivel > 1 ? ` (+${pctNivel(nivel)} %)` : ""}; ${faltan === 1 ? "falta 1 cobro" : `faltan ${faltan} cobros`} para el nivel ${nivel + 1}`;
}

// ---------- dynamic wage ----------
// People per trade, counting every group (the same person with the same trade in two groups counts once).
export function afiliadosPorOficio() {
  const conteo = Object.fromEntries(Object.keys(OFICIOS).map((k) => [k, 0]));
  for (const f of db.prepare(`SELECT laburo, COUNT(DISTINCT usuario) AS n FROM laburos GROUP BY laburo`).all()) {
    if (f.laburo in conteo) conteo[f.laburo] = f.n;
  }
  return conteo;
}

// The multiplier on a trade's base wage: 1 = base wage, 1.2 = +20 %, 0.7 = −30 %.
export function factorSueldo(clave, conteo = afiliadosPorOficio()) {
  const total = Object.values(conteo).reduce((s, n) => s + n, 0);
  const promedio = total / Object.keys(OFICIOS).length;
  const ajuste = (promedio - (conteo[clave] || 0)) * LABURO.DINAMICO_PASO;
  return 1 + Math.min(LABURO.DINAMICO_BONUS_MAX, Math.max(-LABURO.DINAMICO_PENALIZACION_MAX, ajuste));
}

// Today's base wage for a trade, already adjusted (minimum 1).
export function sueldoActual(clave, conteo = afiliadosPorOficio()) {
  return Math.max(1, Math.round(OFICIOS[clave].sueldo * factorSueldo(clave, conteo)));
}

// "+15 %, 1 persona" / "−20 %, 3 personas" / "sueldo base, 2 personas"
export function textoAjuste(clave, conteo = afiliadosPorOficio()) {
  const n = conteo[clave] || 0;
  const pct = Math.round((factorSueldo(clave, conteo) - 1) * 100);
  const gente = `${n} ${n === 1 ? "persona" : "personas"}`;
  return pct === 0 ? `sueldo base, ${gente}` : `${pct > 0 ? "+" : "−"}${Math.abs(pct)} %, ${gente}`;
}

const letras = (texto) => String(texto || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z]/g, "");

export function buscarOficio(texto) {
  const k = letras(texto);
  if (!k) return null;
  if (OFICIOS[k]) return k;
  // By its name, in any gender: "Contadora", "Maestro", "Peona de estancia".
  const porNombre = Object.entries(OFICIOS).find(([, o]) => [o.nombre, o.femenino, o.masculino].some((n) => n && letras(n) === k));
  if (porNombre) return porNombre[0];
  if (k === "aduana" || k === "aduanero" || k === "despachanta") return "despachante";
  if (k === "vete" || k === "veterinaria") return "veterinario";
  if (k === "queso" || k === "queseria") return "quesero";
  if (k === "seguridad" || k === "pato" || k === "patova" || k === "guardia") return "patovica";
  if (k === "relacionespublicas" || k === "publica" || k === "promotor" || k === "promotora") return "rrpp";
  if (k === "gerenta" || k === "encargado" || k === "encargada") return "gerente";
  if (k === "contable") return "contador";
  if (k === "peondeestancia" || k === "estancia") return "peon";
  if (k === "omnibus" || k === "choferdeomnibus" || k === "colectivero") return "chofer";
  if (k === "oficina") return "oficinista";
  if (k === "cuidacoches" || k === "trapito") return "naranjita";
  if (k === "profesora" || k === "profesor" || k === "maestro" || k === "docente") return "maestra";
  if (k === "moza" || k === "camarero" || k === "camarera") return "mozo";
  if (k === "mecanica" || k === "taller") return "mecanico";
  if (k === "uber" || k === "remise") return "taxista";
  if (k === "enfermera") return "enfermero";
  if (k === "futbol" || k === "jugador") return "futbolista";
  return null;
}

// ---------- acciones ----------
export function tomarLaburo(chat, usuario, clave) {
  const oficio = OFICIOS[clave];
  const genero = generoDe(usuario);
  if (!oficio) return { ok: false, error: "Ese laburo no existe. Mirá la lista con .laburos" };
  const actual = laburoDe(chat, usuario);
  if (actual?.laburo === clave) return { ok: false, error: `Ya sos ${nombreDeOficio(oficio, genero).toLowerCase()}. Andá a laburar: .cobrar` };
  // While they hold a post in a company, the post's trade is theirs: changing it is leaving the post first.
  const puesto = puestoQueOcupa(chat, usuario);
  if (puesto) return { ok: false, error: `Laburás de ${OFICIOS[puesto.puesto] ? nombreDeOficio(OFICIOS[puesto.puesto], genero).toLowerCase() : "lo tuyo"} en *${puesto.nombre}*: mientras tengas el puesto, ese es tu oficio. Para cambiar, primero dejá el puesto con .renunciar` };

  // Whoever already had a job pays for the change and waits, even if they quit in between: quitting used to make the
  // next one a first job (free, with no wait), so anyone could move every day to the trade paying the most.
  const anterior = filaDe(chat, usuario);
  if (anterior) {
    const faltan = diasParaCambiar(anterior);
    if (faltan > 0) {
      return { ok: false, error: actual ? `Hace nada que agarraste ${nombreDeOficio(actual.oficio, genero).toLowerCase()}. Podés cambiar en ${dias(faltan)}.` : `Hace nada que agarraste tu último laburo. Podés agarrar otro en ${dias(faltan)}.` };
    }
    if (!gastarCoins(chat, usuario, LABURO.CAMBIO_COSTO, "cambio_laburo")) {
      return { ok: false, error: `Cambiar de laburo cuesta ${LABURO.CAMBIO_COSTO} UruCoins (trámites, vio) y tenés ${getSaldoCoins(chat, usuario)}.` };
    }
  }

  // What they had in this one comes back, and what they had in the one they leave is kept.
  const { antes, cobros } = pasarAOficio(chat, usuario, clave);
  const vuelve = cobros > 0 ? `retomás donde lo dejaste: nivel ${nivelDe(cobros)}.` : "arrancás de nivel 1.";
  const costo = anterior ? ` Pagaste ${LABURO.CAMBIO_COSTO} de trámites y ${vuelve}` : cobros > 0 ? ` Ya lo conocías: ${vuelve}` : "";
  const guardado = antes?.cobros > 0 ? ` Lo de ${nombreDeOficio(OFICIOS[antes.oficio], genero).toLowerCase()} queda guardado (nivel ${nivelDe(antes.cobros)}), por si volvés.` : "";
  const conteo = afiliadosPorOficio();
  return { ok: true, mensaje: `${oficio.emoji} Listo, de ahora en más sos *${nombreDeOficio(oficio, genero).toLowerCase()}*.${costo}${guardado} ${oficio.desc}\nCobrá una vez por día con .cobrar: hoy paga ${sueldoActual(clave, conteo)} (${textoAjuste(clave, conteo)} en el oficio).` };
}

export function renunciar(chat, usuario) {
  const actual = laburoDe(chat, usuario);
  if (!actual) return { ok: false, error: "No tenés laburo. Mirá .laburos" };
  // The row stays, with no trade and no paydays, so the last payday's date survives. Deleting it let anyone collect,
  // quit, take another job (free, as a first one) and collect again the same day, as many times as they liked. What
  // they worked in it is kept, for when they come back.
  db.transaction(() => {
    if (actual.cobros > 0) db.prepare(`INSERT INTO laburos_experiencia (chat, usuario, oficio, cobros) VALUES (?, ?, ?, ?) ON CONFLICT(chat, usuario, oficio) DO UPDATE SET cobros = MAX(cobros, excluded.cobros)`).run(chat, usuario, actual.laburo, actual.cobros);
    db.prepare(`UPDATE laburos SET laburo = '', cobros = 0 WHERE chat = ? AND usuario = ?`).run(chat, usuario);
  })();
  const faltan = diasParaCambiar(actual);
  const queda = actual.cobros > 0 ? ` Lo que aprendiste queda: si volvés, retomás de nivel ${nivelDe(actual.cobros)}.` : "";
  return { ok: true, mensaje: `Renunciaste a ${nombreDeOficio(actual.oficio, generoDe(usuario)).toLowerCase()}. Ahora sos ${concordar("desocupado", generoDe(usuario))} con orgullo.${queda} El próximo cuesta ${LABURO.CAMBIO_COSTO} de trámites${faltan ? ` y lo podés agarrar en ${dias(faltan)}` : ""}. Cuando quieras, .laburos` };
}

// Whether the shop's double streak is on (read directly so we don't import tienda.js, which imports this).
export function conRachaDoble(chat, usuario) {
  const item = getItem(chat, usuario, "racha");
  return Boolean(item) && Date.now() <= Number(item.extra || 0);
}

// The most a trade can pay with the double streak: the best paid one, with nobody in it and at the top level (no
// event nor town). It's what Claudia puts in, at most, for an employee with the streak (lib/empresas.js).
export const jornalMaximoConRacha = () => Math.round(Math.max(...Object.values(OFICIOS).map((o) => o.sueldo)) * (1 + LABURO.DINAMICO_BONUS_MAX) * factorNivel(LABURO.NIVEL_MAX) * 2);

// What today's payday is worth before its event (or its scene, lib/escenas.js): the trade's wage as it stands today,
// by the level and by the shop's double streak. Not rounded: the event's multiplier still goes on it.
export function jornalDe(chat, usuario, actual) {
  const rachaMult = conRachaDoble(chat, usuario) ? 2 : 1;
  // today's base wage: the trade's, adjusted for how many people it has (see factorSueldo)
  const conteo = afiliadosPorOficio();
  const nivel = nivelDe(actual.cobros);
  // and the group's town, where it has one (lib/pueblo.js): its prosperity and its events; 1 with no town
  const pueblo = modificador(chat, `sueldo:${actual.laburo}`) * (estaHerido(chat, usuario) ? PUEBLO.HERIDO_FACTOR : 1);
  return { conteo, nivel, rachaMult, pueblo, chat, herido: estaHerido(chat, usuario), jornal: sueldoActual(actual.laburo, conteo) * factorNivel(nivel) * rachaMult * pueblo };
}

// "🏘️ En el pueblo hoy se cobra +12 % (fiesta del pueblo)", or "" when the town changes nothing.
function notaDelPueblo(chat, factor, laburo, herido = false) {
  if (herido) return `\n🤕 Cobrás la mitad: seguís lastimado del encargo. Con esto ya quedás pago.`;
  const pct = Math.round((factor - 1) * 100);
  if (!chat || !pct) return "";
  const eventos = eventosActivos(chat).filter((e) => (e.def.sueldo?.[laburo] ?? e.def.sueldo?.["*"] ?? 1) !== 1).map((e) => e.def.nombre.toLowerCase());
  return `\n🏘️ En el pueblo hoy tu oficio cobra ${pct > 0 ? "+" : "−"}${Math.abs(pct)} %${eventos.length ? ` (${eventos.join(", ")})` : pct > 0 ? " (hay plata dando vueltas)" : " (la cosa está floja)"}.`;
}

// Today's payday, taken: one a day, and it counts towards the level. Whoever was hurt (lib/pueblo.js) has paid for it
// with this one.
export function anotarCobro(chat, usuario) {
  db.prepare(`UPDATE laburos SET ultimo_cobro = ?, cobros = cobros + 1 WHERE chat = ? AND usuario = ?`).run(claveDia(), chat, usuario);
  curar(chat, usuario);
}

// A job done for someone in the trade (lib/servicios.js): it counts towards the level as a payday does, with no wage.
export function anotarExperiencia(chat, usuario) {
  db.prepare(`UPDATE laburos SET cobros = cobros + 1 WHERE chat = ? AND usuario = ? AND laburo != ''`).run(chat, usuario);
}

// What a payday's message says besides the amount. actual is the row from before this payday was counted.
export function notasDelCobro(actual, usuario, { conteo, nivel, rachaMult, pueblo = 1, chat = "", herido = false }) {
  const pct = Math.round((factorSueldo(actual.laburo, conteo) - 1) * 100);
  const nombre = nombreDeOficio(actual.oficio, generoDe(usuario)).toLowerCase();
  // this payday already counts towards the level: if it crosses the threshold, the new bonus starts next time
  const nivelNuevo = nivelDe(actual.cobros + 1);
  return {
    racha: rachaMult > 1 ? " (racha doble 🔥)" : "",
    nivel: nivel > 1 ? ` (nivel ${nivel}, +${pctNivel(nivel)} %)` : "",
    dinamico: `${pct === 0 ? "" : `\n${pct > 0 ? "📈" : "📉"} Hoy ${nombre} paga ${pct > 0 ? "+" : "−"}${Math.abs(pct)} %: hay ${pct > 0 ? "poca" : "mucha"} gente en el oficio (${conteo[actual.laburo]} en todos los grupos).`}${notaDelPueblo(chat, pueblo, actual.laburo, herido)}`,
    subida: nivelNuevo > nivel ? `\n⬆️ Subiste a nivel ${nivelNuevo} de ${nombre}: +${pctNivel(nivelNuevo)} % de sueldo de ahora en más${nivelNuevo >= LABURO.NIVEL_MAX ? ", el máximo" : ""}.` : "",
  };
}

export const yaCobroHoy = (actual) => actual.ultimo_cobro === claveDia();
export const textoYaCobro = (actual, usuario) => `Ya cobraste hoy. El sueldo es una vez por día, ${nombreDeOficio(actual.oficio, generoDe(usuario)).toLowerCase()}.`;

export function cobrar(chat, usuario) {
  const actual = laburoDe(chat, usuario);
  if (!actual) return { ok: false, error: "No tenés laburo, no hay de dónde cobrar. Elegí uno con .laburos" };
  if (yaCobroHoy(actual)) return { ok: false, error: textoYaCobro(actual, usuario) };

  // event: 8 % double, 12 % bad, 20 % good, 60 % normal
  // (the trade's own weigh the same as the generic ones of their kind)
  const r = randomInt(0, 100);
  const tipo = r < 8 ? 2 : r < 20 ? 0.5 : r < 40 ? 1.5 : 1;
  const candidatos = [...actual.oficio.eventos, ...EVENTOS_GENERALES].filter(([m]) => m === tipo);
  const [mult, texto] = candidatos[randomInt(0, candidatos.length)];

  const jornal = jornalDe(chat, usuario, actual);
  const cobrado = Math.max(1, Math.round(jornal.jornal * mult));
  ganarCoins(chat, usuario, cobrado, "sueldo_laburo");
  anotarCobro(chat, usuario);

  const notas = notasDelCobro(actual, usuario, jornal);
  return { ok: true, mensaje: `${actual.oficio.emoji} ${texto}\n🪙 Cobraste *${cobrado} UruCoins*${notas.racha}${notas.nivel}. Tenés ${getSaldoCoins(chat, usuario)}.${notas.dinamico}${notas.subida}` };
}

// ---------- textos ----------
// A rubro by what someone wrote (".laburos campo", ".laburos Noche"), or null.
export function buscarRubro(texto) {
  const k = letras(texto);
  if (!k) return null;
  return Object.keys(RUBROS).find((r) => r === k || letras(RUBROS[r].nombre) === k || (RUBROS[r].alias || []).includes(k)) || null;
}
const listaDeRubros = () => Object.keys(RUBROS).join(", ");

// What .laburos and a rubro say at the bottom: how someone stands, and how changing goes.
function pieDeLaburos(chat, usuario) {
  const actual = laburoDe(chat, usuario);
  const fila = actual ? null : filaDe(chat, usuario);
  const faltan = fila ? diasParaCambiar(fila) : 0;
  const genero = generoDe(usuario);
  const guardadas = experienciasDe(chat, usuario).filter((x) => !x.actual);
  const mochila = guardadas.length ? `🎒 Tenés guardado: ${guardadas.map((x) => `${nombreDeOficio(OFICIOS[x.oficio], genero).toLowerCase()} nv.${x.nivel}`).join(", ")}. Si volvés a alguno, retomás de ahí.\n` : "";
  return mochila + (actual
    ? `Ahora sos ${nombreDeOficio(actual.oficio, generoDe(usuario)).toLowerCase()}, ${textoNivel(actual.cobros)}. Cambiar cuesta ${LABURO.CAMBIO_COSTO} y hay ${LABURO.CAMBIO_ESPERA_DIAS} días de espera; lo que aprendiste en cada oficio queda guardado.`
    : fila
      ? `Elegí uno con .laburo <nombre>. Como ya tuviste uno, cuesta ${LABURO.CAMBIO_COSTO} de trámites${faltan ? ` y lo podés agarrar en ${dias(faltan)}` : ""}.`
      : "Elegí uno con .laburo <nombre>. El primero es gratis.");
}

// .laburos: every trade, a line a rubro, with what it pays today. The rest (what each one is, the company it founds)
// is in .laburos <rubro>.
export function textoLaburos(chat, usuario) {
  const conteo = afiliadosPorOficio();
  const lineas = Object.entries(RUBROS).map(([r, def]) => `${def.emoji} *${def.nombre}*: ${oficiosDelRubro(r).map((k) => `${OFICIOS[k].emoji} ${OFICIOS[k].nombre} ${sueldoActual(k, conteo)}`).join(" · ")}`);
  const topes = LABURO.DINAMICO_PENALIZACION_MAX > 0 ? `+${Math.round(LABURO.DINAMICO_BONUS_MAX * 100)} % / −${Math.round(LABURO.DINAMICO_PENALIZACION_MAX * 100)} %` : `+${Math.round(LABURO.DINAMICO_BONUS_MAX * 100)} %`;
  const explicacion = LABURO.DINAMICO_PENALIZACION_MAX > 0 ? `El sueldo sube en los oficios con poca gente y baja en los llenos (hasta ${topes})` : `El sueldo sube en los oficios con poca gente (hasta ${topes}); estar en uno lleno nunca te baja el sueldo`;
  return `💼 *LABUROS* — ${Object.keys(OFICIOS).length} oficios, con lo que paga hoy cada uno\n\n${lineas.join("\n")}\n\n📖 .laburos <rubro> cuenta los de un rubro: ${listaDeRubros()}.\n${pieDeLaburos(chat, usuario)} Cobrás una vez por día con .cobrar.\n${explicacion}, contando a la gente de todos los grupos del bot.\nCada cobro suma experiencia: cada nivel da +${Math.round(LABURO.NIVEL_BONUS * 100)} % de sueldo, hasta el nivel ${LABURO.NIVEL_MAX}.`;
}

// .laburos <rubro>: each trade of it, with today's wage, what it's like and, where it has one, the company it founds at
// the top level (empresaDe(clave) gives its { nombre }: lib/empresas.js imports this file, so it's passed in).
export function textoRubro(chat, usuario, rubro, empresaDe = () => null) {
  const def = RUBROS[rubro];
  const conteo = afiliadosPorOficio();
  const mios = new Map(experienciasDe(chat, usuario).map((x) => [x.oficio, x]));
  const lineas = oficiosDelRubro(rubro).map((k) => {
    const o = OFICIOS[k];
    const empresa = empresaDe(k);
    const mio = mios.get(k);
    return `${o.emoji} *${o.nombre}* — ${sueldoActual(k, conteo)}/día (${textoAjuste(k, conteo)}) · .laburo ${k}${mio ? ` · ${mio.actual ? "el tuyo" : "vos"}: nv.${mio.nivel}` : ""}\n${o.desc}${empresa ? `\n🏭 A nivel ${LABURO.NIVEL_MAX} funda: ${empresa.nombre.toLowerCase()}.` : ""}`;
  });
  return `${def.emoji} *${def.nombre.toUpperCase()}*\n\n${lineas.join("\n\n")}\n\n${pieDeLaburos(chat, usuario)}\n_Los demás rubros: ${Object.keys(RUBROS).filter((r) => r !== rubro).map((r) => `.laburos ${r}`).join(" · ")}_`;
}

export function topLaburantes(chat, n = 5) {
  return db.prepare(`SELECT usuario, laburo, cobros FROM laburos WHERE chat = ? AND laburo != '' ORDER BY cobros DESC LIMIT ?`).all(chat, n); // '' = quit
}
