// Families: a married couple adopts people and the tree follows from that. Only who is whose child (with both
// parents) and each person's surname are stored; siblings, grandparents, grandchildren, uncles, cousins, nephews,
// in-laws and parents-in-law are all derived on the fly. Like couples, families are global, not per group. All the
// logic returns { ok, motivo } and the plugins pick the wording. People are identified by lid.
import { parejaDe, padresDe as padresEnBase, hijosDe as hijosEnBase, crearAdopcion, borrarAdopcion, adopcionesDesde, guardarSolicitudAdopcion, getSolicitudAdopcion, getSolicitudAdopcionDe, solicitudesAdopcion, borrarSolicitudAdopcion, getApellido, setApellido, gastarCoins, ganarCoins, listaAdopciones, listaParejas, exParejasDe } from "../database-functions.js";
import { monedasActivas } from "./urucoins.js";
import { nombreDe } from "./menciones.js";
import { DIA_MS } from "./tiempo.js";
import { generoDe, generoDeVarios, concordar, concordarPlural } from "./genero.js";

export const FAMILIA = {
  COSTO_ADOPCION: 30, // UruCoins from the adopter, in the group where they ask (a sink, like nicknames). Refunded on refusal.
  MAX_HIJOS: 4, // per person
  ADOPCIONES_POR_DIA: 1, // per adopting person
  DIAS_SOLICITUD: 7, // an unanswered request expires after a week, no refund: the paperwork was paid for anyway
  APELLIDO_MAX: 20,
  FAMILIAS_EN_LISTA: 10, // .familias
  LINEAS_POR_ARBOL: 12,
};

// ---- basic reads ----
export const padresDe = (lid) => {
  const p = padresEnBase(lid);
  return p ? [p.padre_a, p.padre_b] : null;
};
export const hijosDe = (lid) => hijosEnBase(lid).map((h) => h.hijo);
export const apellidoDe = (lid) => getApellido(lid);
const conyugeDe = (lid) => parejaDe(lid)?.pareja || null; // partner, married or not
const casadoCon = (lid) => {
  const p = parejaDe(lid);
  return p && p.casadosDesde > 0 ? p.pareja : null;
};
const unicos = (lista) => [...new Set(lista)];

export function ancestrosDe(lid) {
  const vistos = new Set();
  const cola = [lid];
  while (cola.length) {
    for (const p of padresDe(cola.shift()) || []) {
      if (vistos.has(p)) continue;
      vistos.add(p);
      cola.push(p);
    }
  }
  return vistos;
}

// ---- parentescos ----
// Everything comes from "parents of" and "children of": siblings are my parents' other children (half-siblings
// included), uncles my parents' siblings, cousins my uncles' children, great-uncles my grandparents' siblings and
// grandnephews my nephews' children, in-laws my partner's siblings and my siblings' partners, parents-in-law my
// partner's parents, sons- and daughters-in-law my children's partners, and co-parents-in-law (consuegros) their
// parents.
export function parientesDe(lid) {
  const padres = padresDe(lid) || [];
  const hijos = hijosDe(lid);
  const hermanos = unicos(padres.flatMap(hijosDe)).filter((x) => x !== lid);
  const abuelos = unicos(padres.flatMap((p) => padresDe(p) || []));
  const nietos = unicos(hijos.flatMap(hijosDe));
  const bisabuelos = unicos(abuelos.flatMap((p) => padresDe(p) || []));
  const bisnietos = unicos(nietos.flatMap(hijosDe));
  const tios = unicos(abuelos.flatMap(hijosDe)).filter((x) => !padres.includes(x));
  const primos = unicos(tios.flatMap(hijosDe)).filter((x) => x !== lid && !hermanos.includes(x));
  const sobrinos = unicos(hermanos.flatMap(hijosDe));
  const tiosAbuelos = unicos(bisabuelos.flatMap(hijosDe)).filter((x) => !abuelos.includes(x));
  const sobrinosNietos = unicos(sobrinos.flatMap(hijosDe));
  const conyuge = conyugeDe(lid);
  const suegros = conyuge ? padresDe(conyuge) || [] : [];
  const cunados = unicos([...(conyuge ? suegros.flatMap(hijosDe).filter((x) => x !== conyuge) : []), ...hermanos.map(conyugeDe).filter(Boolean)]).filter((x) => x !== lid);
  const yernos = unicos(hijos.map(conyugeDe).filter(Boolean));
  const consuegros = unicos(yernos.flatMap((y) => padresDe(y) || [])).filter((x) => x !== lid && x !== conyuge);
  return { conyuge, padres, hijos, hermanos, abuelos, nietos, bisabuelos, bisnietos, tios, primos, sobrinos, tiosAbuelos, sobrinosNietos, suegros, cunados, yernos, consuegros };
}

// How to name each kind of relative. Blood first: the incest checks (parentescoDe) stop there, since in-laws share no
// blood. Then the rest, for .parentesco. Great-grandparents and great-grandchildren used to be in the rest, with the
// in-laws: a great-grandfather could pair with his great-granddaughter, kiss her and marry her. Great-uncles and
// grandnephews are as close as cousins (fourth degree), and weren't worked out at all: they came out as distant.
const SANGRE = [
  ["padres", "padre o madre"],
  ["hijos", "hijo/a"],
  ["hermanos", "hermano/a"],
  ["abuelos", "abuelo/a"],
  ["nietos", "nieto/a"],
  ["bisabuelos", "bisabuelo/a"],
  ["bisnietos", "bisnieto/a"],
  ["tios", "tío/a"],
  ["sobrinos", "sobrino/a"],
  ["primos", "primo/a"],
  ["tiosAbuelos", "tío abuelo o tía abuela"],
  ["sobrinosNietos", "sobrino nieto o sobrina nieta"],
];
const OTROS = [
  ["suegros", "suegro/a"],
  ["yernos", "yerno o nuera"],
  ["cunados", "cuñado/a"],
  ["consuegros", "consuegro/a"],
];

// How many generations above a person another one is, the shortest way: 1 a parent, 2 a grandparent; 0 if they aren't
// one of their ancestors.
function generacionesHasta(lid, ancestro) {
  const vistos = new Set();
  let nivel = [lid];
  for (let n = 1; nivel.length; n++) {
    const arriba = [];
    for (const x of nivel) {
      for (const p of padresDe(x) || []) {
        if (p === ancestro) return n;
        if (vistos.has(p)) continue;
        vistos.add(p);
        arriba.push(p);
      }
    }
    nivel = arriba;
  }
  return 0;
}

// What b is to a along the same line, past the great-grandparents that parientesDe names: blood all the same, however
// far. null if neither comes from the other.
const ARRIBA = { 4: "tatarabuelo/a" };
const ABAJO = { 4: "tataranieto/a" };
function enLaMismaLinea(a, b) {
  const arriba = generacionesHasta(a, b);
  if (arriba) return ARRIBA[arriba] || "antepasado/a";
  const abajo = generacionesHasta(b, a);
  if (abajo) return ABAJO[abajo] || "descendiente";
  return null;
}

// "tu hermano/a" if b is a close relative of a, or anyone up or down the same line; null otherwise. Couples, marriage
// and kisses use it to block incest. In b's gender when they set it (.genero, lib/genero.js): "tu hermana".
export function parentescoDe(a, b) {
  if (!a || !b || a === b) return null;
  const r = parientesDe(a);
  for (const [clave, nombre] of SANGRE) if (r[clave].includes(b)) return concordar(`tu ${nombre}`, generoDe(b));
  const linea = enLaMismaLinea(a, b);
  return linea ? concordar(`tu ${linea}`, generoDe(b)) : null;
}

// What b is to a ("abuelo/a", "suegro/a", "esposo/a"): blood, in-laws, the couple and the exes. "pariente lejano/a"
// when all they share is an older ancestor (second cousins, say). null if they aren't related. In b's gender when
// they set it.
export function parentescoEntre(a, b) {
  if (!a || !b || a === b) return null;
  const r = parientesDe(a);
  return concordar(sinGenero(a, b, r), generoDe(b));
}
function sinGenero(a, b, r) {
  if (r.conyuge === b) return casadoCon(a) === b ? "esposo/a" : "pareja";
  for (const [clave, nombre] of [...SANGRE, ...OTROS]) if (r[clave].includes(b)) return nombre;
  // Further up or down the line: a great-great-grandparent with no parents of their own came out as no relative.
  const linea = enLaMismaLinea(a, b);
  if (linea) return linea;
  if (exParejasDe(a).includes(b)) return "ex pareja";
  const deB = ancestrosDe(b);
  if ([...ancestrosDe(a)].some((x) => deB.has(x))) return "pariente lejano/a";
  return null;
}

// ---- adoption ----
function solicitudVigente(s, ahora) {
  if (!s) return null;
  if (ahora - s.fecha > FAMILIA.DIAS_SOLICITUD * DIA_MS) {
    borrarSolicitudAdopcion(s.hijo);
    return null;
  }
  return s;
}
export const solicitudAdopcionDe = (hijo, ahora = Date.now()) => solicitudVigente(getSolicitudAdopcion(hijo), ahora);
const solicitudPendienteDelPadre = (padre, ahora) => solicitudVigente(getSolicitudAdopcionDe(padre), ahora);
// Whom an adoption request waits on for a .si or a .no, but the ones `quien` is a parent in: for whoever answers from
// another id than the one they were asked by (lib/identidad.js, comoLoEsperan), who doesn't answer their own request.
export const porAdoptar = (quien = null, ahora = Date.now()) => solicitudesAdopcion().filter((s) => solicitudVigente(s, ahora) && s.padre_a !== quien && s.padre_b !== quien).map((s) => s.hijo);
const devolverCosto = (s) => s.costo > 0 && ganarCoins(s.chat, s.padre_a, s.costo, "adopcion_devolucion");

// .adoptar @x, by someone married: x can't already have parents, nor be an ancestor or close relative of the couple
// (nor be partnered with one), and each person has a cap on children and one adoption a day. The fee is charged on
// request.
export function pedirAdopcion(chat, de, hijo, ahora = Date.now()) {
  if (de === hijo) return { ok: false, motivo: "mismo" };
  const conyuge = casadoCon(de);
  if (!conyuge) return { ok: false, motivo: "sinCasar" };
  if (hijo === conyuge) return { ok: false, motivo: "esTuPareja" };
  const padres = padresDe(hijo);
  if (padres) return { ok: false, motivo: "tienePadres", padres };
  if (ancestrosDe(de).has(hijo) || ancestrosDe(conyuge).has(hijo)) return { ok: false, motivo: "antepasado" };
  const parentesco = parentescoDe(de, hijo) || parentescoDe(conyuge, hijo);
  if (parentesco) return { ok: false, motivo: "pariente", parentesco };
  const suPareja = conyugeDe(hijo);
  const parentescoPolitico = suPareja && (parentescoDe(de, suPareja) || parentescoDe(conyuge, suPareja));
  if (parentescoPolitico) return { ok: false, motivo: "pariente", parentesco: `la pareja de ${parentescoPolitico}` };
  if (hijosDe(de).length >= FAMILIA.MAX_HIJOS || hijosDe(conyuge).length >= FAMILIA.MAX_HIJOS) return { ok: false, motivo: "muchosHijos" };
  if (adopcionesDesde(de, ahora - DIA_MS) >= FAMILIA.ADOPCIONES_POR_DIA) return { ok: false, motivo: "porHoy" };
  const pendiente = solicitudPendienteDelPadre(de, ahora);
  if (pendiente) return { ok: false, motivo: pendiente.hijo === hijo ? "yaPedida" : "pendiente", hijo: pendiente.hijo };
  const costo = monedasActivas(chat) ? FAMILIA.COSTO_ADOPCION : 0;
  if (costo && !gastarCoins(chat, de, costo, "adopcion")) return { ok: false, motivo: "sinCoins", costo };
  // if another couple had asked the same person, that request is dropped and their fee refunded
  const anterior = solicitudAdopcionDe(hijo, ahora);
  if (anterior) devolverCosto(anterior);
  guardarSolicitudAdopcion(hijo, de, conyuge, chat, costo, ahora);
  return { ok: true, conyuge, costo };
}

// .si / .no from the person being adopted. On accepting they inherit the family's surname, if it has one.
export function responderAdopcion(hijo, acepta, ahora = Date.now()) {
  const s = solicitudAdopcionDe(hijo, ahora);
  if (!s) return { ok: false, motivo: "sinSolicitud" };
  borrarSolicitudAdopcion(hijo);
  const padres = [s.padre_a, s.padre_b];
  if (!acepta) {
    devolverCosto(s);
    return { ok: true, acepta: false, padres, devuelto: s.costo };
  }
  if (casadoCon(s.padre_a) !== s.padre_b) {
    devolverCosto(s);
    return { ok: false, motivo: "yaNoCasados", padres, devuelto: s.costo };
  }
  // Family elsewhere by now (another couple adopted them first): the fee goes back, as when the couple split up. It
  // used to be kept.
  if (padresDe(hijo) || ancestrosDe(s.padre_a).has(hijo) || ancestrosDe(s.padre_b).has(hijo)) {
    devolverCosto(s);
    return { ok: false, motivo: "yaNoSePuede", padres, devuelto: s.costo };
  }
  crearAdopcion(hijo, s.padre_a, s.padre_b, ahora);
  const apellido = getApellido(s.padre_a) || getApellido(s.padre_b);
  if (apellido) renombrar(hijo, apellido);
  return { ok: true, acepta: true, padres, apellido };
}

// ---- apellidos ----
// Changes a person's surname and carries along the descendants who shared it (those who picked another one with
// their own marriage keep theirs).
function renombrar(lid, nuevo) {
  const viejo = getApellido(lid);
  setApellido(lid, nuevo);
  for (const h of hijosDe(lid)) if (getApellido(h) === viejo) renombrar(h, nuevo);
}

export function limpiarApellido(texto) {
  const t = String(texto || "").replace(/\s+/g, " ").trim();
  return t.length >= 2 && t.length <= FAMILIA.APELLIDO_MAX && /^\p{L}[\p{L}' -]*$/u.test(t) ? t : "";
}

// .apellido Rodríguez, by someone married: it applies to both of them and to the descendants who bore either one.
export function elegirApellido(lid, texto) {
  const conyuge = casadoCon(lid);
  if (!conyuge) return { ok: false, motivo: "sinCasar" };
  const apellido = limpiarApellido(texto);
  if (!apellido) return { ok: false, motivo: "invalido" };
  renombrar(lid, apellido);
  renombrar(conyuge, apellido);
  return { ok: true, apellido, conyuge };
}

// ---- leaving the family ----
// The child loses their parents. If they bore the family surname, they drop it (along with descendants who shared it).
function separar(hijo, padres) {
  borrarAdopcion(hijo);
  const apellido = getApellido(hijo);
  const deLaFamilia = apellido && (apellido === getApellido(padres[0]) || apellido === getApellido(padres[1]));
  if (deLaFamilia) renombrar(hijo, "");
  return deLaFamilia ? apellido : "";
}

// .emancipar
export function emanciparse(lid) {
  const padres = padresDe(lid);
  if (!padres) return { ok: false, motivo: "sinPadres" };
  return { ok: true, padres, apellidoPerdido: separar(lid, padres) };
}

// .desheredar @hijo
export function desheredar(padre, hijo) {
  const padres = padresDe(hijo);
  if (!padres || !padres.includes(padre)) return { ok: false, motivo: "noEsTuHijo" };
  return { ok: true, padres, apellidoPerdido: separar(hijo, padres) };
}

// ---- textos ----
const enumerar = (lista) => (lista.length <= 1 ? lista.join("") : `${lista.slice(0, -1).join(", ")} y ${lista.at(-1)}`);
const nombres = (lista) => enumerar(lista.map(nombreDe));
const cuenta = (n, singular, plural) => `${n} ${n === 1 ? singular : plural}`;

// .familia: a person's whole tree, with names and without tagging anyone
export function textoFamilia(lid, esPropio = false) {
  const r = parientesDe(lid);
  const apellido = getApellido(lid);
  const titulo = apellido ? `👨‍👩‍👧‍👦 *Familia ${apellido}* · ${nombreDe(lid)}` : `👨‍👩‍👧‍👦 *Familia de ${nombreDe(lid)}*`;
  const lineas = [];
  if (r.conyuge) lineas.push(`${casadoCon(lid) ? "💍 Cónyuge" : "💞 Pareja"}: ${nombreDe(r.conyuge)}`);
  const partes = [
    ["👨‍👩‍👧 Padres", r.padres],
    ["👶 Hijos", r.hijos],
    ["🧑‍🤝‍🧑 Hermanos", r.hermanos],
    ["🧓 Abuelos", r.abuelos],
    ["🍼 Nietos", r.nietos],
    ["👴 Bisabuelos", r.bisabuelos],
    ["👣 Bisnietos", r.bisnietos],
    ["🎩 Tíos", r.tios],
    ["🤝 Primos", r.primos],
    ["🧒 Sobrinos", r.sobrinos],
    ["🏠 Suegros", r.suegros],
    ["🍻 Cuñados", r.cunados],
    ["💒 Yernos y nueras", r.yernos],
    ["🫂 Consuegros", r.consuegros],
  ];
  for (const [etiqueta, lista] of partes) if (lista.length) lineas.push(`${etiqueta}: ${nombres(lista)}`);
  if (!lineas.length) return `${titulo}\n${esPropio ? "No tenés" : "No tiene"} familia todavía. Un matrimonio adopta con .adoptar @persona, y elige apellido con .apellido.`;
  return `${titulo}\n${lineas.join("\n")}`;
}

// ---- .familias ----
// Each family hangs from a founding couple: two people who adopted together or are married, and who either have no
// parents or chose a surname of their own (a child who married and took another surname heads that family, besides
// being a branch of their parents'). Under them go their children, each with their partner, and so on down. Families
// without a surname count too (they used to be left out). A child of two families shows in both trees, which is what
// they are.
function parejasFundadoras() {
  const pares = new Map();
  const apellidoDeSusPadres = (x) => {
    const padres = padresDe(x);
    return padres ? getApellido(padres[0]) || getApellido(padres[1]) : "";
  };
  const sumar = (x, y) => {
    const apellido = getApellido(x) || getApellido(y);
    if (![x, y].every((z) => !padresDe(z) || (apellido && apellidoDeSusPadres(z) !== apellido))) return;
    pares.set([x, y].sort().join("|"), [x, y]);
  };
  for (const a of listaAdopciones()) sumar(a.padre_a, a.padre_b);
  for (const p of listaParejas()) if (p.casadosDesde > 0) sumar(p.a, p.b);
  return [...pares.values()];
}

const juntos = (a, b) => `${nombreDe(a)} ${casadoCon(a) === b ? "💍" : conyugeDe(a) === b ? "💞" : "y"} ${nombreDe(b)}`;

// The family of a founding couple: its name, its people, its founding couple (pareja) and its tree (ramas), one line
// per person with the branches drawn: ├ for a child with siblings below, └ for the last, and │ down the side while a
// branch goes on. Every child hung from a └ and each generation moved three spaces, which on a phone is less than a
// letter wide, so a grandchild and the next child looked like one level. A child who chose a surname of their own, one
// their parents don't carry, has it on their branch, and their family, listed on its own too (parejasFundadoras), says
// whose branch it is (ramaDe).
function familiaDe([a, b]) {
  const apellido = getApellido(a) || getApellido(b);
  const miembros = new Set([a, b]);
  const ramas = [];
  // heredado: the surname these children got from their parents, so only one chosen apart from it is written.
  const bajar = (personas, prefijo, heredado) => {
    const hijos = personas.filter((p) => !miembros.has(p)); // the adoption rules leave no cycles, but a tree must never loop
    hijos.forEach((p, i) => {
      miembros.add(p);
      const pareja = conyugeDe(p);
      if (pareja) miembros.add(pareja);
      const ultimo = i === hijos.length - 1;
      const propio = getApellido(p);
      ramas.push(`${prefijo}${ultimo ? "└" : "├"} ${pareja ? juntos(p, pareja) : nombreDe(p)}${propio && propio !== heredado ? ` · ${propio}` : ""}`);
      bajar(hijosDe(p), `${prefijo}${ultimo ? "   " : "│  "}`, propio || (pareja && getApellido(pareja)) || heredado);
    });
  };
  bajar(
    hijosDe(a).filter((h) => (padresDe(h) || []).includes(b)),
    "",
    apellido,
  );
  // The families the founders come from: by surname, or by their founding couple when they have none, those last.
  const sinApellido = (nombre) => nombre.startsWith("la familia de ");
  const ramaDe = unicos(
    [a, b].flatMap((x) => {
      const padres = padresDe(x);
      return padres ? [getApellido(padres[0]) || getApellido(padres[1]) || `la familia de ${nombreDe(padres[0])} y ${nombreDe(padres[1])}`] : [];
    }),
  ).sort((x, y) => sinApellido(x) - sinApellido(y));
  return { miembros, pareja: juntos(a, b), ramas, apellido, ramaDe, nombre: apellido || `${nombreDe(a)} y ${nombreDe(b)}` };
}

// .familias: the families with someone in this group ("enGrupo", a lid -> boolean), largest first; every family with
// null. Families and couples are the same in every group.
export function textoFamilias(enGrupo = null) {
  const titulo = enGrupo ? "👨‍👩‍👧‍👦 *Familias del grupo*" : "👨‍👩‍👧‍👦 *Familias*";
  const familias = parejasFundadoras()
    .map(familiaDe)
    .filter((f) => !enGrupo || [...f.miembros].some(enGrupo))
    .sort((x, y) => y.miembros.size - x.miembros.size || x.nombre.localeCompare(y.nombre, "es"));
  if (!familias.length) return `${titulo}\n\nTodavía no hay ninguna. Un matrimonio adopta con .adoptar @persona y elige apellido con .apellido.`;
  const bloques = familias.slice(0, FAMILIA.FAMILIAS_EN_LISTA).map((f, i) => {
    const arbol = f.ramas.slice(0, FAMILIA.LINEAS_POR_ARBOL);
    if (f.ramas.length > arbol.length) arbol.push(`…y ${cuenta(f.ramas.length - arbol.length, "rama", "ramas")} más (.familia @alguien para ver la suya)`);
    const personas = cuenta(f.miembros.size, "persona", "personas");
    const rama = f.ramaDe.length ? ` · rama de ${f.ramaDe.join(" y de ")}` : "";
    // With a surname, the family goes by it and its founding couple opens the tree; without one, the couple is its
    // name, and it isn't written twice.
    const cabeza = f.apellido ? [`${i + 1}. *${f.apellido}* · ${personas}${rama}`, f.pareja] : [`${i + 1}. *${f.pareja}* · ${personas} · sin apellido${rama}`];
    return [...cabeza, ...arbol].join("\n");
  });
  const resto = familias.length - bloques.length;
  return `${titulo}\n\n${bloques.join("\n\n")}${resto > 0 ? `\n\n…y ${cuenta(resto, "familia", "familias")} más.` : ""}`;
}

// .parentesco: what "quien" is to "deQuien", told from the second one's side ("es tu abuelo/a" when they asked).
export function textoParentesco(quien, deQuien, esPropio = false) {
  const nombre = nombreDe(quien);
  if (quien === deQuien) return esPropio ? "🪞 Sos vos." : `🪞 ${nombre} es la misma persona.`;
  const parentesco = parentescoEntre(deQuien, quien);
  if (!parentesco) return esPropio ? `🧬 ${nombre} no es pariente tuyo.` : `🧬 ${nombre} y ${nombreDe(deQuien)} no son parientes.`;
  return esPropio ? `🧬 ${nombre} es tu ${parentesco}.` : `🧬 ${nombre} es ${parentesco} de ${nombreDe(deQuien)}.`;
}

// the family line in .perfil; "" when there is nothing to say
export function resumenFamilia(lid) {
  const r = parientesDe(lid);
  const apellido = getApellido(lid);
  const partes = [];
  if (apellido) partes.push(`Familia ${apellido}`);
  if (r.padres.length) partes.push(`padres: ${nombres(r.padres)}`);
  if (r.hermanos.length) partes.push(cuenta(r.hermanos.length, "hermano", "hermanos"));
  if (r.hijos.length) partes.push(cuenta(r.hijos.length, "hijo", "hijos"));
  return partes.length ? `👨‍👩‍👧 ${partes.join(" · ")}` : "";
}

// What the bot answers to an adoption .si / .no: { text, mentions } to send; null if there was no request.
export function textoRespuestaAdopcion(hijo, r) {
  if (r.motivo === "sinSolicitud") return null;
  const padres = r.padres.map(nombreDe);
  const mentions = [hijo];
  const hijoM = `@${hijo.split("@")[0]}`;
  // The fee went back to whoever asked (lib/familia.js, devolverCosto): said, so nobody wonders.
  const devuelto = r.devuelto > 0 ? ` A ${padres[0]} le devolví los ${r.devuelto} UruCoins del trámite.` : "";
  if (r.motivo === "yaNoCasados") return { text: concordarPlural(`${padres[0]} y ${padres[1]} ya no están casados, así que la adopción quedó sin efecto.${devuelto}`, generoDeVarios(r.padres)), mentions };
  if (!r.ok) return { text: `La adopción ya no se puede hacer: ${hijoM} tiene familia por otro lado.${devuelto}`, mentions };
  if (!r.acepta) return { text: `💔 ${hijoM} rechazó la adopción de ${padres[0]} y ${padres[1]}.${devuelto}`, mentions };
  return { text: `👨‍👩‍👧 ¡${hijoM} ya es parte de la familia! Sus padres son ${padres[0]} y ${padres[1]}.${r.apellido ? ` Desde hoy es ${nombreDe(hijo)} ${r.apellido}.` : ""}`, mentions };
}
