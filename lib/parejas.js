// Couples, requests and marriages. A couple is a row in the parejas table; an unanswered request is a row in
// solicitudes_pareja and expires on its own; an ended relationship lands in exparejas. All the logic goes through
// here and returns { ok, motivo }: the plugins only pick the wording. People are identified by lid, as in mentions.
import { getUser, parejaDe as parejaEnBase, crearPareja, actualizarPareja, borrarPareja, listaParejas as listaEnBase, guardarSolicitudPareja, getSolicitudPareja, solicitudesParejaEn, borrarSolicitudPareja, borrarSolicitudesCon, guardarExPareja, exParejasDe as exEnBase } from "../database-functions.js";
import { DIA_MS, parsearDuracion, duracionLarga } from "./tiempo.js";
import { parentescoDe } from "./familia.js";
import { nombreDe } from "./menciones.js";
import { lidDe, lidDeDigitos, numeroDeDigitos, lidsSegunWhatsApp, comoLosConoce, lidMencionadoActual, esElBot } from "./identidad.js";

export const PAREJAS = {
  DIAS_SOLICITUD: 7, // an unanswered request expires after a week
  DIAS_PARA_CASARSE: 7,
  ENOJO_MS: 60 * 60 * 1000, // how long the huff over an attempted infidelity lasts
  ABANDONO_DIAS: 3, // days without a kiss or a gift before the next kiss can be turned down
  CHANCE_RECHAZO_ABANDONO: 0.5,
  MAX_EN_LISTA: 40, // .listaparejas
};

// Injectable for the tests.
export const _dep = { azar: Math.random };

export const parejaDe = (lid) => parejaEnBase(lid);
export const sonPareja = (a, b) => parejaDe(a)?.pareja === b;

// the pending request this person made, if it hasn't expired
export function solicitudDe(de, ahora = Date.now()) {
  const s = getSolicitudPareja(de);
  if (!s) return null;
  if (ahora - s.fecha > PAREJAS.DIAS_SOLICITUD * DIA_MS) {
    borrarSolicitudPareja(de);
    return null;
  }
  return s;
}
const solicitudPendiente = (de, para, ahora) => {
  const s = solicitudDe(de, ahora);
  return s && s.para === para ? s : null;
};
export const cancelarSolicitud = (de) => borrarSolicitudPareja(de);
// The requests made in a chat that haven't expired, oldest first.
export const solicitudesEn = (chat, ahora = Date.now()) => solicitudesParejaEn(chat).filter((s) => solicitudDe(s.de, ahora));

// Whom .aceptar and .rechazar answer: whoever they name and, replying to the request itself, whoever made it. The
// request is Claudia's message, so by its author, as any other reply is read, the answer went to her; its text says
// ".aceptar @them". Any other message of hers (a job offer, a duel) still gives Claudia: that isn't answered with these.
export function aQuienResponde(client, m, text, participants) {
  const citado = esElBot(m.quoted?.sender, client) ? String(m.quoted.text || "") : "";
  const nombrados = new Set([...citado.matchAll(/aceptar\*? (@\d{3,})/g)].map(([, arroba]) => arroba));
  return lidMencionadoActual(client, m, nombrados.size === 1 ? `${text || ""} ${[...nombrados][0]}` : text, participants);
}

function formar(a, b, desde) {
  borrarSolicitudesCon(a);
  borrarSolicitudesCon(b);
  return crearPareja(a, b, desde);
}

// .pareja @x
export function pedirPareja(de, para, chat = "", ahora = Date.now()) {
  if (de === para) return { ok: false, motivo: "mismo" };
  const parentesco = parentescoDe(de, para);
  if (parentesco) return { ok: false, motivo: "parientes", parentesco };
  const mia = parejaDe(de);
  if (mia?.pareja === para) return { ok: false, motivo: "yaJuntos" };
  if (mia) return { ok: false, motivo: "vosTenesPareja", pareja: mia.pareja };
  const suya = parejaDe(para);
  if (suya) return { ok: false, motivo: "tienePareja", pareja: suya.pareja };
  if (solicitudPendiente(para, de, ahora)) return { ok: false, motivo: "teLoPidio" };
  guardarSolicitudPareja(de, para, chat, ahora);
  return { ok: true };
}

// .aceptar @x: x must have asked, and neither of them can be in another couple
export function aceptarPareja(quien, de, ahora = Date.now()) {
  if (quien === de) return { ok: false, motivo: "mismo" };
  const parentesco = parentescoDe(quien, de);
  if (parentesco) return { ok: false, motivo: "parientes", parentesco };
  const mia = parejaDe(quien);
  if (mia?.pareja === de) return { ok: false, motivo: "yaJuntos" };
  if (!solicitudPendiente(de, quien, ahora)) return { ok: false, motivo: "sinSolicitud" };
  if (mia) return { ok: false, motivo: "tenesPareja", pareja: mia.pareja };
  const suya = parejaDe(de);
  if (suya) {
    borrarSolicitudPareja(de);
    return { ok: false, motivo: "tienePareja", pareja: suya.pareja };
  }
  formar(quien, de, ahora);
  return { ok: true };
}

// .rechazar @x
export function rechazarPareja(quien, de, ahora = Date.now()) {
  if (parejaDe(quien)?.pareja === de) return { ok: false, motivo: "yaJuntos" };
  if (!solicitudPendiente(de, quien, ahora)) return { ok: false, motivo: "sinSolicitud" };
  borrarSolicitudPareja(de);
  return { ok: true };
}

// .terminar: the relationship moves to both of their exes
export function terminarPareja(lid, ahora = Date.now()) {
  const p = parejaDe(lid);
  if (!p) return { ok: false, motivo: "sinPareja" };
  guardarExPareja(lid, p.pareja, p.desde, ahora);
  borrarPareja(p.id);
  return { ok: true, pareja: p.pareja, casados: p.casadosDesde > 0 };
}

// a person's exes, not counting their current partner if they got back together
export function exParejasDe(lid) {
  const actual = parejaDe(lid)?.pareja;
  return exEnBase(lid).filter((x) => x !== actual);
}

// .casarse: only with a partner of at least a week, and never a relative: a couple formed before the incest checks saw
// that far (a great-grandparent and a great-grandchild) could marry, since only forming a couple looked.
export function proponerCasamiento(lid, ahora = Date.now()) {
  const p = parejaDe(lid);
  if (!p) return { ok: false, motivo: "sinPareja" };
  if (p.casadosDesde > 0) return { ok: false, motivo: "yaCasados" };
  const parentesco = parentescoDe(lid, p.pareja);
  if (parentesco) return { ok: false, motivo: "parientes", parentesco };
  if (ahora - p.desde < PAREJAS.DIAS_PARA_CASARSE * DIA_MS) return { ok: false, motivo: "pocoTiempo" };
  if (p.propusoCasamiento === p.pareja) return { ok: false, motivo: "yaTePropuso" };
  actualizarPareja(p.id, { propuso_casamiento: lid });
  return { ok: true, pareja: p.pareja };
}

// .si / .no to a partner's marriage proposal. A yes to a relative's, made before .casarse looked, isn't one: the
// proposal goes, and they're told why.
export function responderCasamiento(lid, acepta, ahora = Date.now()) {
  const p = parejaDe(lid);
  if (!p) return { ok: false, motivo: "sinPareja" };
  if (p.casadosDesde > 0) return { ok: false, motivo: "yaCasados" };
  if (p.propusoCasamiento !== p.pareja) return { ok: false, motivo: "sinPropuesta" };
  const parentesco = acepta ? parentescoDe(lid, p.pareja) : null;
  if (parentesco) {
    actualizarPareja(p.id, { propuso_casamiento: "" });
    return { ok: false, motivo: "parientes", parentesco };
  }
  actualizarPareja(p.id, acepta ? { propuso_casamiento: "", casados_desde: ahora } : { propuso_casamiento: "" });
  return { ok: true, pareja: p.pareja };
}

// For the owner: forms the couple outright, ending any they had with other people.
export function fijarPareja(a, b, desde = Date.now()) {
  if (a === b) return { ok: false, motivo: "mismo" };
  const actual = parejaDe(a);
  if (actual?.pareja === b) {
    actualizarPareja(actual.id, { desde });
    return { ok: true };
  }
  for (const lid of [a, b]) if (parejaDe(lid)) terminarPareja(lid);
  formar(a, b, desde);
  return { ok: true };
}

export function fijarCasamiento(a, b, desde = Date.now()) {
  const p = parejaDe(a);
  if (!p || p.pareja !== b) return { ok: false, motivo: "noSonPareja" };
  actualizarPareja(p.id, { casados_desde: desde, propuso_casamiento: "" });
  return { ok: true };
}

export const listaParejas = () => listaEnBase();

// .listaparejas: one line per couple, the married ones first and the longest together first. By name and without
// tagging anyone: it used to mention every couple the bot knew, from every group, in one message. With "enGrupo" (a
// lid -> boolean) only the couples with someone in that group; couples are the same in every group.
export function textoParejas(enGrupo = null, ahora = Date.now()) {
  const titulo = enGrupo ? "💞 *Parejas del grupo*" : "💞 *Parejas*";
  const parejas = listaParejas().filter((p) => !enGrupo || enGrupo(p.a) || enGrupo(p.b));
  if (!parejas.length) return `${titulo}\n\nNo hay ninguna todavía. Se pide con .pareja @persona.`;
  const hace = (desde) => (desde > 0 ? `hace ${duracionLarga(ahora - desde).split(", ")[0]}` : "desde hace poco");
  const lineas = parejas
    .sort((x, y) => (y.casadosDesde > 0) - (x.casadosDesde > 0) || x.desde - y.desde)
    .slice(0, PAREJAS.MAX_EN_LISTA)
    .map((p) => `${p.casadosDesde > 0 ? "💍" : "💞"} ${nombreDe(p.a)} y ${nombreDe(p.b)} — juntos ${hace(p.desde)}${p.casadosDesde > 0 ? `, casados ${hace(p.casadosDesde)}` : ""}`);
  const resto = parejas.length - lineas.length;
  return `${titulo} (${parejas.length})\n\n${lineas.join("\n")}${resto > 0 ? `\n…y ${resto} más.` : ""}`;
}

// ---- kisses, huffs and making up ----

// Someone in a couple tried to kiss another person: their partner is in a huff for a while. Returns the partner's lid.
export function enojarPareja(ofensor, por, ahora = Date.now()) {
  const p = parejaDe(ofensor);
  if (!p) return null;
  actualizarPareja(p.id, { enojada: p.pareja, enojo_hasta: ahora + PAREJAS.ENOJO_MS, enojo_por: por });
  return p.pareja;
}

// The live huff of `lid`'s partner against `lid`, or null.
export function enojoVigente(lid, ahora = Date.now()) {
  const p = parejaDe(lid);
  if (!p || p.enojada !== p.pareja || p.enojoHasta <= ahora) return null;
  return { por: p.enojoPor, hasta: p.enojoHasta, minutos: Math.max(1, Math.ceil((p.enojoHasta - ahora) / 60000)) };
}

// A gift to your partner: it gets them over a huff, and counts as attention (like a kiss).
// Returns true if there was a huff.
export function contentarPareja(de, para, ahora = Date.now()) {
  const p = parejaDe(de);
  if (!p || p.pareja !== para) return false;
  const habiaEnojo = p.enojada === para && p.enojoHasta > ahora;
  actualizarPareja(p.id, { enojada: "", enojo_hasta: 0, enojo_por: "", ultimo_beso: ahora });
  return habiaEnojo;
}

// A kiss between partners. Returns null if they aren't a couple; otherwise { tipo: "enojo" | "abandono" | "ok", ... }.
// With a live huff it is always turned down; after days with no kiss or gift, the first one may be turned down once.
export function besoEntrePareja(de, para, ahora = Date.now()) {
  const p = parejaDe(de);
  if (!p || p.pareja !== para) return null;
  const enojo = enojoVigente(de, ahora);
  if (enojo) return { tipo: "enojo", ...enojo };
  const ultimo = p.ultimoBeso || p.desde;
  const dias = Math.floor((ahora - ultimo) / DIA_MS);
  actualizarPareja(p.id, { ultimo_beso: ahora });
  if (dias >= PAREJAS.ABANDONO_DIAS && _dep.azar() < PAREJAS.CHANCE_RECHAZO_ABANDONO) return { tipo: "abandono", dias };
  return { tipo: "ok", casados: p.casadosDesde > 0 };
}

// ---- helpers for the owner commands ----
export const AVISO_DOS_PERSONAS = "❌ No se pudieron obtener los dos usuarios.\n\nPuede que:\n• No hayas mencionado correctamente a ambos.\n• Uno de los usuarios no exista en la base de datos.\n• Alguno aún no haya hablado con el bot.\n\nEjemplo válido:\n+59899999999 +59898888888";

// Two people by mention, by typed "@number" or by two phone numbers with +. Returns [lid, lid] or null. A number is
// whoever the group lists with it, as for any command that names someone; participants are the group's, when at hand,
// and deWhatsApp what WhatsApp said of a number the group doesn't pair, as in lidDe (dosPersonasActual, which the
// commands use).
export function dosPersonas(m, text, participants = null, deWhatsApp = null) {
  const texto = String(text || "");
  const suLid = (id) => lidDe(id, participants, { oElMismo: false, deWhatsApp });
  let lids = (m?.mentionedJid || []).map(suLid).filter(Boolean);
  if (lids.length < 2) lids = [...texto.matchAll(/@(\d{3,})/g)].map((x) => lidDeDigitos(x[1], participants, deWhatsApp));
  if (lids.length < 2) lids = [...texto.matchAll(/\+\d[\d\s]*/g)].map((x) => suLid(`${x[0].replace(/[+\s]/g, "")}@s.whatsapp.net`)).filter(Boolean);
  lids = lids.slice(0, 2);
  if (lids.length < 2 || lids[0] === lids[1] || !getUser(lids[0]) || !getUser(lids[1])) return null;
  return lids;
}

// dosPersonas, asking WhatsApp who has each number the group doesn't pair with a LID, in any of the three ways
// (lidsSegunWhatsApp), as the bot knows them (comoLosConoce): with the database's guess, ".setpareja" paired whoever
// had the number before.
export async function dosPersonasActual(client, m, text, participants = null) {
  const texto = String(text || "");
  const tipeados = [...texto.matchAll(/@(\d{3,})/g)].map((x) => numeroDeDigitos(x[1], participants));
  const conMas = [...texto.matchAll(/\+\d[\d\s]*/g)].map((x) => `${x[0].replace(/[+\s]/g, "")}@s.whatsapp.net`);
  return dosPersonas(m, text, participants, comoLosConoce(await lidsSegunWhatsApp(client, [...(m?.mentionedJid || []), ...tipeados, ...conMas], participants)));
}

// ".setpareja @a @b | 3 días": how long they have been together. Without "|" it is one second; with a time it can't
// parse, null.
export function tiempoIndicado(text) {
  const partes = String(text || "").split("|");
  if (partes.length < 2) return 1000;
  const ms = parsearDuracion(partes[1]);
  return ms > 0 ? ms : null;
}
