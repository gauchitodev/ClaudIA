// Who is who, for the whole bot, and how to actually remove someone. Everyone has a LID (...@lid), theirs for good,
// and a number (...@s.whatsapp.net), which moves on: recycled, or left by its owner for another. The same question
// asked several ways got several answers once a number changed hands, so they're answered here, and this file imports
// nothing else of the bot's but the database: lib/menciones.js and the rest ask it.
//
// In newer groups WhatsApp identifies each participant by their LID (...@lid) and the number (...@s.whatsapp.net)
// may never arrive: Baileys only fills in participant.phoneNumber when the server sends phone_number. Anything
// stored by number (the blacklist, warnings) has to cross-reference both identities before writing or removing, and
// removal must use the same id the group lists that person under: handing the number to a LID-addressed group
// throws no exception, it returns an error status you have to check by hand.
import { setTimeout as esperar } from "node:timers/promises";
import { getUser, lidDeNumero, jidDeLid, esOwner, numerosDeOwners, idsDeOwners as idsDeOwnersEnLaBase } from "../database-functions.js";
import { conexion, idsDelBot } from "./conexion.js";

export const IDENTIDAD = {
  CONSULTA_MS: 3000, // how long it waits for WhatsApp's answer about a number (lidSegunWhatsApp), as .inactivos does
};
// Swappable from the tests.
export const _dep = { esperar };

// The ids a group participant comes with, as the group gives them, without asking the database: its id, and the lid or
// the phoneNumber it brings apart. A bare id is itself.
export function idsDelGrupo(participante) {
  const crudos = typeof participante === "string" ? [participante] : [participante?.id, participante?.lid, participante?.phoneNumber];
  return crudos.filter((id) => typeof id === "string" && id);
}

// Whether an id, any id of a list, or a group participant (by any id it comes with) is the bot, by its LID or by its
// number.
export function esElBot(x, client = conexion.client) {
  const suyos = idsDelBot(client);
  return (Array.isArray(x) ? x : idsDelGrupo(x)).some((id) => id && suyos.includes(id));
}

// Whether this id, or any of these, is one of the bot's owners, for leaving them alone (moderation, notices, ranks):
// whoever has an owner's powers (esOwnerConfirmado), and whoever esOwner finds by the owner's rows, by the number or a
// LID; a person may come with both. One too many is no harm there. Through the rows alone, an owner whose row has no
// number, confirmed by WhatsApp, had the powers and no protection: any admin could mute, warn, kick or blacklist them.
export const esOwnerDe = (ids) => esOwnerConfirmado(ids) || (Array.isArray(ids) ? ids : [ids]).some((id) => esOwner(id));

// The owners' ids in one go, for what goes over a whole group at once (.inactivos), where esOwnerDe for each member was
// a query per member and id: their numbers, the LIDs of all their rows, and the ones WhatsApp confirmed.
export function idsDeOwners() {
  const ids = idsDeOwnersEnLaBase();
  for (const numero of numerosDeOwners()) if (ownersConfirmados.has(numero)) ids.add(ownersConfirmados.get(numero));
  return ids;
}

// Who has an owner's powers: by their number, or by the LID WhatsApp says has it now, and no other. With any row that
// had the owner's number, a row that kept it from before (whoever had it, or the owner's old one) had the powers until
// the owner wrote with the number again: .backup sent it the whole database, and .addowner made it stay. Until WhatsApp
// answers, the owner is recognized by the number the message brings.
export const OWNERS = {
  CONFIRMAR_CADA_MS: 6 * 60 * 60 * 1000, // how often WhatsApp is asked again while the bot runs
  TOPE_MS: 15_000, // how long a round's question waits for WhatsApp, which no command waits for (confirmarOwnerNuevo)
  REINTENTO_MS: 60_000, // the first retry while an owner is left without an answer, each next one twice as late
};
// Owner number -> the LID WhatsApp said has it.
export const ownersConfirmados = new Map();
// Owner number -> how many times it was forgotten (olvidarOwner).
const olvidos = new Map();

// Forgets what WhatsApp said of an owner's number, for .removeowner: an answer that doesn't come keeps the last one
// there was (confirmarOwners), and a number removed and added again gave the powers to the LID it had before, someone
// else's by then. And so did an answer asked for before forgetting it, which came in after: confirmarOwners counts the
// times.
export const olvidarOwner = (numero) => {
  olvidos.set(numero, (olvidos.get(numero) || 0) + 1);
  return ownersConfirmados.delete(numero);
};

// Whether any of these ids has an owner's powers: an owner's number, or the LID WhatsApp said has it. A message may
// bring both (handle-message).
export function esOwnerConfirmado(ids) {
  const numeros = numerosDeOwners();
  const lids = numeros.map((n) => ownersConfirmados.get(n)).filter(Boolean);
  return (Array.isArray(ids) ? ids : [ids]).some((id) => typeof id === "string" && (numeros.includes(id) || lids.includes(id)));
}

// Whether this is an owner's number WhatsApp hasn't said who has yet: whoever comes with it in their row alone may be
// the owner, or whoever had it before (lib/lista-negra.js).
export const ownerSinConfirmar = (numero) => !ownersConfirmados.has(numero) && numerosDeOwners().includes(numero);

// Asks WhatsApp which LID has each owner's number now, all at once (lidSegunWhatsApp, waiting up to TOPE_MS), and
// keeps each answer: one that doesn't come, or comes without a LID, leaves the last one there was, and one for a number
// forgotten while it was coming (olvidarOwner) is about whoever had it then. In each round (rondaDeOwners). Returns how
// many owners were left without an answer.
export async function confirmarOwners(client = conexion.client) {
  const lids = await Promise.all(
    numerosDeOwners().map(async (numero) => {
      const olvido = olvidos.get(numero);
      const lid = await lidSegunWhatsApp(client, numero, OWNERS.TOPE_MS);
      if (lid && olvidos.get(numero) === olvido) ownersConfirmados.set(numero, lid);
      return lid;
    }),
  );
  return lids.filter((lid) => !lid).length;
}

let cadaTanto = null;
let reintento = null;
let rondas = 0;
// A round: the owners now (confirmarOwners), on the connection there is then, and while one is left without an answer,
// again REINTENTO_MS later, each time twice as late, up to the next round: right after connecting WhatsApp may be slow,
// busy with what came while the bot was off, and waiting for the next round left an owner whose messages bring only
// their LID without powers for hours. A round calls off the one before, its retry waiting and the one in flight: one
// that came with a question in flight left two chains of retries, each asking on its own, and twelve questions went
// out in the time of four. The timers don't keep the process going. Returns the first question, answered.
export function rondaDeOwners() {
  clearTimeout(reintento);
  const esta = ++rondas;
  const preguntar = (espera) =>
    confirmarOwners()
      .catch(() => 1)
      .then((sinRespuesta) => {
        if (esta !== rondas || !sinRespuesta || espera >= OWNERS.CONFIRMAR_CADA_MS) return;
        reintento = setTimeout(() => preguntar(espera * 2), espera);
        reintento.unref?.();
      });
  return preguntar(OWNERS.REINTENTO_MS);
}

// main.js, when the connection opens: a round now, and another every CONFIRMAR_CADA_MS while the bot runs. Returns the
// first question, answered.
export function confirmarOwnersCadaTanto() {
  if (!cadaTanto) {
    cadaTanto = setInterval(rondaDeOwners, OWNERS.CONFIRMAR_CADA_MS);
    cadaTanto.unref?.();
  }
  return rondaDeOwners();
}

// .addowner, for whoever it adds, and the blacklist, for whoever it would keep out by an owner's number
// (lib/lista-negra.js): a round, retries and all, waited for at most CONSULTA_MS, as a command waits on WhatsApp. It
// waited TOPE_MS for one question, and with WhatsApp slow the owner heard back 18 s later; and asked only once, a new
// owner left without an answer had no powers by their LID until the next round, 6 hours later.
export async function confirmarOwnerNuevo() {
  // The cap keeps the process going and is called off once the round is in, as lidSegunWhatsApp's.
  const reloj = new AbortController();
  const espera = _dep.esperar(IDENTIDAD.CONSULTA_MS, null, { signal: reloj.signal }).catch(() => null);
  await Promise.race([rondaDeOwners(), espera]);
  reloj.abort();
}

// A group participant's two identities as the group gives them, without asking the database: the LID (its id in a group
// that lists people by LID, its lid in one that lists them by number) and the number (the other way around), each null
// when the group doesn't bring it.
export function identidadDelGrupo(participante) {
  const ids = idsDelGrupo(participante);
  return { lid: ids.find((id) => id.endsWith("@lid")) || null, jid: ids.find((id) => id.endsWith("@s.whatsapp.net")) || null };
}

// The ids a participant of a group event (someone joining or leaving) may be known by: whatever the event brings (id,
// lid, phoneNumber) and, when it brings only a number, the LID the database knows for it. With the LID in hand, the
// database's may be whoever had the number before: when the one who has it now left, the other one lost their roles
// and their sales. Nor is the database's taken when the group lists it with another number (lidDe, with participants,
// the group's): it's whoever had the number before, and whoever has it now was seen with their warning, and paid their
// "Volvió".
// For the cleanups on leaving (lib/roles.js, lib/compraventa.js), for when someone came in (lib/contexto-chat.js),
// and for .inactivos.
export function idsDeParticipante(participante, participants = null) {
  const ids = new Set(idsDelGrupo(participante));
  if ([...ids].some((id) => id.endsWith("@lid"))) return [...ids];
  for (const id of [...ids]) {
    const lid = lidDe(id, participants, { oElMismo: false });
    if (lid) ids.add(lid);
  }
  return [...ids];
}

// Every id someone may come under, from these: the given ones and, for a number, the LID the database knows for it;
// with conSuNumero, for a LID also the number the database knows for it. A LID taken to a number may reach whoever has
// the number now, which is why mismaPersona doesn't: it's for where a match only protects someone or finds what's
// theirs, the owners and the bot's roles in .inactivos, or a warning kept under either id.
export function idsDe(ids, { conSuNumero = false } = {}) {
  const todos = new Set((Array.isArray(ids) ? ids : [ids]).filter((id) => typeof id === "string" && id));
  for (const id of [...todos]) {
    const otro = id.endsWith("@lid") ? (conSuNumero ? jidDeLid(id) : null) : lidDeNumero(id);
    if (otro) todos.add(otro);
  }
  return [...todos];
}

// Whether two ids, or two lists of them, are the same person: an id in common, counting the LID the database knows for
// a number. One message may bring someone's number and the next their LID: compared as they came, whoever replied to
// their own photo with .vendo heard it wasn't theirs, and couldn't close their own post. A LID isn't turned into a
// number: a recycled number has two people's LIDs, and through it they'd be one.
export function mismaPersona(a, b) {
  const ids = (x) => (Array.isArray(x) ? x : [x]).flatMap((id) => idsDeParticipante(id));
  const deA = new Set(ids(a));
  return ids(b).some((id) => deA.has(id));
}

// Whether a group's participant is this person, by either of their two identities. A group that lists people by LID
// names them by it (id) and may bring the number apart (phoneNumber); one that lists them by number, the other way
// around (lid): Baileys' groupMetadata. Looking at the id alone, in those groups the bot wouldn't see itself as admin,
// nor a WhatsApp admin whose message brings their LID.
export const esParticipante = (p, { jid, lid } = {}) => Boolean(p) && Boolean((lid && (p.id === lid || p.lid === lid)) || (jid && (p.id === jid || p.phoneNumber === jid)));

// Find someone among a group's participants by either of their two identities: by the LID first, which is theirs for
// good, and only failing that by the number, which moves on (recycled, or its owner changed numbers) while the database
// may still have it on whoever had it before. Looking for either in the group's order, ".kick @persona" removed whoever
// came first with the number the person's row still had. By the number, never someone the group lists with another
// LID: the number is theirs now, and ".kick" replying to an old message of whoever had it removed them.
export function buscarEnGrupo(participants, { jid, lid } = {}) {
  if (!participants?.length) return null;
  return (lid && candidatos(participants, lid).find((p) => esParticipante(p, { lid }))) || (jid && candidatos(participants, jid).find((p) => esParticipante(p, { jid }) && !conOtraLid(p, lid))) || null;
}

// A group's participants with an index of them by every id they come with, for what looks up a whole group's members
// in it (.inactivos): one at a time, each lookup went over the whole group, and in a group listed by number, with 3000
// members, .inactivos held the bot 2 s, and 0.8 s by the index. The same participants, in their order: buscarEnGrupo
// and lidEnElGrupo go by the index (candidatos).
export function conIndice(participants) {
  const grupo = [...(participants || [])];
  const indice = new Map();
  for (const p of grupo) for (const id of new Set(idsDelGrupo(p))) (indice.get(id) || indice.set(id, []).get(id)).push(p);
  return Object.defineProperty(grupo, "indice", { value: indice });
}

// The participants that may be this id, in the group's order: by its index (conIndice), or all of them.
const candidatos = (participants, id) => (participants?.indice ? participants.indice.get(id) || [] : participants || []);

// Whether the group lists this participant with a LID other than this one. A device's (…:12@lid) is the person's own,
// and what isn't a LID tells nothing.
function conOtraLid(p, lid) {
  const suya = p.id?.endsWith("@lid") ? p.id : p.lid;
  const sinDispositivo = (id) => id.replace(/:\d+@/, "@");
  return Boolean(lid?.endsWith("@lid") && suya?.endsWith("@lid")) && sinDispositivo(suya) !== sinDispositivo(lid);
}

// "Is this person in the group?" as a lid -> boolean, for the lists that only show a group's own people (.familias,
// .listaparejas): couples and families are stored by lid, and the group may list someone by number. By the number
// WhatsApp said they have, when it did (deWhatsApp, from mencionadoActual), or the one their row has: in a group that
// lists people by number alone, ".calificar @598…" of whoever has that number now, with no number on their row yet,
// found them nowhere.
export const estaEnGrupo = (participants, deWhatsApp = null) => (lid) => Boolean(participanteDe(participants, deWhatsApp)(lid));

// Which of the group's participants that is, found the same way, or null: for whoever needs the participant itself and
// not only whether it's there (lib/aura.js, the ids the group gives the one challenged).
export const participanteDe = (participants, deWhatsApp = null) => (lid) => buscarEnGrupo(participants, { lid, jid: [...(deWhatsApp || [])].find(([, suyo]) => suyo === lid)?.[0] || getUser(lid)?.jid });

// ---------- whom a message names ----------

// "@<digits>" typed by hand, instead of picked from WhatsApp's mention list, may be a LID or a phone number: which one
// shows up depends on the group and on the client. A known LID wins (it has a row, or the group lists it), then the
// number as lidDe takes it: whoever the group lists with it, who has it now, then whoever WhatsApp said has it, then
// the LID the database knows for it, which may be whoever had it before, unless the group lists that one with another
// number. With none of them it's taken as a LID, which is what real mentions carry nowadays. Building "<digits>@lid"
// blindly turned every typed phone number into a LID that matches nobody. participants are the group's, when at hand:
// with the database alone, ".mute @598…" landed on whoever had the number before, and so it did when the group listed
// them with another number by then: ".kick" removed them, and ".addowner" wrote that number down and made them an
// owner. deWhatsApp is as in lidDe.
export function lidDeDigitos(digitos, participants = null, deWhatsApp = null) {
  const comoLid = `${digitos}@lid`;
  if (getUser(comoLid) || (participants || []).some((p) => esParticipante(p, { lid: comoLid }))) return comoLid;
  return lidDe(`${digitos}@s.whatsapp.net`, participants, { oElMismo: false, deWhatsApp }) || comoLid;
}

// The LID of whoever a group lists with this number (as its id in a group that lists people by number, as phoneNumber
// in one that lists them by LID), or null: who has the number now, as WhatsApp says.
export function lidEnElGrupo(participants, jid) {
  const p = jid ? candidatos(participants, jid).find((v) => v?.id === jid || v?.phoneNumber === jid) : null;
  return (p?.id?.endsWith("@lid") ? p.id : p?.lid) || null;
}

// An id to a LID: a LID stays as it is, and a number goes to whoever the group lists with it, failing that to whoever
// WhatsApp said has it, then to the LID the database knows for it (which may be whoever had it before), and with none,
// to the number itself (oElMismo) or null. deWhatsApp, a Map of number -> id, is what WhatsApp said of the numbers the
// group doesn't pair, as the *Actual functions hand it: the LID, or the number for someone the bot knows by it alone
// (comoLosConoce).
export function lidDe(id, participants = null, { oElMismo = true, deWhatsApp = null } = {}) {
  if (typeof id !== "string") return null;
  if (id.endsWith("@lid")) return id;
  const delGrupo = lidEnElGrupo(participants, id);
  if (delGrupo) return delGrupo;
  if (deWhatsApp?.has(id)) return deWhatsApp.get(id);
  // Not one the group lists with another number, as in identidadesDe: the number moved on from them.
  const deLaBase = lidDeNumero(id);
  if (deLaBase && !conOtroNumero(participants, deLaBase, id)) return deLaBase;
  return oElMismo ? id : null;
}

// What a message says about whom it points at, read the same way by lidMencionado, destinatario and numeroSinLid: its
// first mention, the first "@<digits>" typed in the text, the author of the message it quotes, and a "+number" typed by
// hand, cut where it ends (numeroTipeado: { tipeado, digitos } or { dudas }). /@(\d+)/ and not "@[0-9\s]+" as the old
// plugins had: with spaces, a number following the mention (the stars in .calificar @persona 5) got glued onto the
// person's. So did a reason's digits onto a "+number": ".adv +598… 3 veces" asked WhatsApp about another number, and
// warned whoever had it. Each reader keeps its own order among them.
function leerMencion(m, text, participants) {
  const texto = String(text || "");
  const conMas = texto.match(/\+\d[\d\s-]*/)?.[0];
  return { mencion: m?.mentionedJid?.[0] || null, digitos: texto.match(/@(\d{3,})/)?.[1] || null, citado: m?.quoted?.sender || null, conMas: conMas ? numeroTipeado(conMas, participants) : null };
}

// The message as if it answered none, for when the author of the one it answers isn't whom it's about.
export const sinCitado = (m) => Object.create(m, { quoted: { value: null } });

// The message for a command about oneself that takes someone else too (.cumple, .genero, .misredes): whoever wrote the
// one it answers is whom it's about only when that can be (cuenta, each command's to say), and never the bot. Answering
// Claudia with ".genero mujer" named her, and from someone who isn't an admin, answering anybody with it was turned
// down as if it were for them.
export const conCitadoSi = (m, cuenta, client) => (cuenta && !esElBot([m?.quoted?.sender], client) ? m : sinCitado(m));

// Where a number typed after a command ends: the reason may start with digits too. Typed all together, ten digits or
// more, it ends where they do: "+59899666666 2 veces me estafó" listed 598996666662. Spaced out or with dashes, any
// group may be the reason's first word ("+598 99 666 666 2 veces me estafó" listed 598996666662 too, and "+59899666
// 666" became 59899666 when it was taken as typed all together). The cut that is someone the bot knows wins, in the
// group or in the database, unless a shorter one makes a whole number too: the longer one may be the number and the
// reason's digits, someone else's by chance ("+43 664 123456 7 veces" listed whoever had 436641234567). With nobody
// known, the only cut that makes a whole number with its country's code, 10 to 15 digits, and with no cut that long,
// the only one of 7 or more, as long as the shortest numbers are with theirs: "+50012345 2 veces" listed 500123452.
// With more than one it asks, rather than picking someone else. Past 15 digits no cut is a number, and it stops: a long
// run of spaced digits was otherwise copied once for each of them. Returns { tipeado, digitos } or { dudas }.
export function numeroTipeado(texto, participants) {
  const cortes = [];
  for (const grupo of texto.matchAll(/\d+/g)) {
    const tipeado = texto.slice(0, grupo.index + grupo[0].length);
    const digitos = tipeado.replace(/\D/g, "");
    if (digitos.length > 15) break;
    cortes.push({ tipeado, digitos });
  }
  if (!cortes.length) return { tipeado: texto.match(/^\+\d+/)[0], digitos: texto.match(/^\+(\d+)/)[1] }; // no number is that long
  if (cortes[0].digitos.length >= 10) return cortes[0];
  const conocidos = cortes.filter(({ digitos }) => {
    const jid = `${digitos}@s.whatsapp.net`;
    return digitos.length >= 7 && ((participants || []).some((p) => p?.phoneNumber === jid || p?.id === jid) || getUser(jid));
  });
  const enteros = cortes.filter(({ digitos }) => digitos.length >= 10);
  const dudas = (opciones) => ({ dudas: opciones.map(({ digitos }) => digitos) });
  if (conocidos.length > 1) return dudas(conocidos);
  if (conocidos.length === 1 && !enteros.some(({ digitos }) => digitos.length < conocidos[0].digitos.length)) return conocidos[0];
  const posibles = enteros.length ? enteros : cortes.filter(({ digitos }) => digitos.length >= 7);
  if (posibles.length > 1) return dudas(posibles);
  return posibles[0] || cortes.at(-1);
}

// Who a command points at: the message's mention (which may arrive as @lid or by number, and is resolved to a LID), the
// "@number" written in the text, or the author of the quoted message. Returns the LID or null. A number, mentioned,
// typed or as the quoted message's author, is whoever the group lists with it: the LID the database knows for it may
// be whoever had it before, a number that moved on to someone who hasn't written where the bot is, and ".moderador
// @persona" gave them the role. A group that lists people by number brings the quoted author that way: ".regalar"
// answering their message paid whoever had the number. participants are the group's, when at hand, and deWhatsApp what
// WhatsApp said of a number, as in lidDe (lidMencionadoActual, which the commands use).
export function lidMencionado(m, text, participants, deWhatsApp = null) {
  const { mencion, digitos, citado } = leerMencion(m, text, participants);
  if (mencion) return lidDe(mencion, participants, { deWhatsApp });
  if (digitos) return lidDeDigitos(digitos, participants, deWhatsApp);
  return citado && lidDe(citado, participants, { deWhatsApp });
}

// Everyone a command points at, for the ones that take more than one. What the message carries as mentions comes
// first; failing that, the typed "@number"s; failing that, the author of the quoted message. A number is whoever the
// group lists with it, as in lidMencionado.
export function lidsMencionados(m, text, participants = null, deWhatsApp = null) {
  const mencionados = (m?.mentionedJid || []).map((j) => lidDe(j, participants, { deWhatsApp }));
  if (mencionados.length) return [...new Set(mencionados)];
  const tipeados = [...String(text || "").matchAll(/@(\d{3,})/g)].map(([, digitos]) => lidDeDigitos(digitos, participants, deWhatsApp));
  if (tipeados.length) return [...new Set(tipeados)];
  return m?.quoted?.sender ? [lidDe(m.quoted.sender, participants, { deWhatsApp })] : [];
}

// ---------- both identities ----------

// Someone's two identities, starting from one or more known ids. They're filled in from the database (users, which
// only has people who wrote at some point) and from the group participants, which sometimes carry the number of
// someone who never spoke. Given only the number, the LID is whoever the group lists with it, who has it now: the one
// the database knows may be whoever had it before, a number that moved on to someone who hasn't written where the bot
// is. lidDeLaBase says the LID came only from the database, which is right most of the time and still a guess:
// recorded on a blacklist entry, whoever was listed got back in as soon as they came with their own LID. A guess the
// group itself belies, listing that LID with another number, isn't taken (desmentida): the person moved on to that
// number, and this one may be someone else's by now. With WhatsApp not saying who has it, ".ln +598…", ".kick" and
// ".rd" removed, listed or reset whoever had it before.
export function identidadesDe(id, participants) {
  const ids = (Array.isArray(id) ? id : [id]).filter(Boolean);
  if (ids.length === 0) return { jid: null, lid: null, participante: null, lidDeLaBase: false, desmentida: false };

  let lid = ids.find((v) => v.endsWith("@lid")) || null;
  let jid = ids.find((v) => v.endsWith("@s.whatsapp.net")) || null;
  const jidDado = Boolean(jid);
  if (!lid && jid) lid = lidEnElGrupo(participants, jid);
  let deLaBase = !lid && jid ? lidDeNumero(jid) : null;
  const desmentida = Boolean(deLaBase) && conOtroNumero(participants, deLaBase, jid);
  if (desmentida) deLaBase = null;
  if (deLaBase) lid = deLaBase;
  if (!jid && lid) jid = getUser(lid)?.jid || null;

  const participante = buscarEnGrupo(participants, { jid, lid });
  if (participante) {
    // The id the group lists the person under wins over a LID built from typed digits, which may be a phone number
    // disguised as a LID and not exist at all. A group that lists people by number brings the LID apart.
    const lidDelGrupo = participante.id?.endsWith("@lid") ? participante.id : participante.lid;
    if (lidDelGrupo && (!lid || !getUser(lid))) lid = lidDelGrupo;
    // The number the group lists them with is the one they have now, over the one their row has, which stays until a
    // message brings another (syncUserInfo): ".addowner @persona" wrote the one they had before into config.toml, and
    // whoever has it now got the owner's powers; ".bloquear @persona" blocked them.
    if (!jidDado) jid = identidadDelGrupo(participante).jid || jid;
  }
  return { jid, lid, participante, lidDeLaBase: Boolean(deLaBase) && lid === deLaBase, desmentida };
}

// Whether the group lists this LID along with a number other than this one.
function conOtroNumero(participants, lid, numero) {
  const suyo = identidadDelGrupo(buscarEnGrupo(participants, { lid })).jid;
  return Boolean(suyo) && suyo !== numero;
}

// The row a number stands for, unless the group lists that row's LID with another number: it's out of date then, and
// writing to it by the number, ".mute +598…" and ".adv" landed on whoever had the number before.
function filaDelNumero(numero, participants) {
  const fila = getUser(numero);
  return fila && !(fila.lid?.endsWith("@lid") && conOtroNumero(participants, fila.lid, numero)) ? fila : null;
}

// The row of whoever an id names, for what shows their data (.perfil): by LID, theirs, and by number, the one it
// stands for, unless the group lists that row's LID with another number (filaDelNumero). With the row the number
// stood for, ".perfil @598…" of whoever has it now showed the data and the role of whoever had it before.
export const filaDe = (id, participants = null) => (!id ? null : id.endsWith("@lid") ? getUser(id) : filaDelNumero(id, participants));

// Every row of whoever destinatario names, for what the bot reads off the row of whoever writes (.mute, .banuser, and
// .rd, which clears them): quien's and, for a LID, the row kept under their number itself, if it has one. A group that
// lists people by number may bring the number alone in their messages, and those go to that row: ".mute @598…"
// silenced the LID's row, and their messages there weren't deleted; ".banuser" banned a row their commands there
// didn't read. A number with a row of its own goes with a LID only as the group or WhatsApp says, never by the
// database: a LID row with that number would be the number's row instead (FILA_DEL_NUMERO, database-functions.js).
const filasDe = (quien, numero) => (!quien ? [] : numero && numero !== quien && lidDeNumero(numero) === numero ? [quien, numero] : [quien]);

// The number a LID goes by now, for what's kept under either of a person's ids (the bot's roles): the one the group
// lists it with, failing that the one its row has, unless the group lists that one with another LID; null without
// one. The row's stays until a message brings another: read as theirs, the role given to whoever has the number now
// made whoever had it before a moderator, and went with them when they left.
export function numeroDeLaLid(lid, participants = null) {
  if (!lid?.endsWith("@lid")) return null;
  const delGrupo = identidadDelGrupo(buscarEnGrupo(participants, { lid })).jid;
  if (delGrupo) return delGrupo;
  const deLaFila = jidDeLid(lid);
  if (!deLaFila?.endsWith("@s.whatsapp.net")) return null;
  const suLid = lidEnElGrupo(participants, deLaFila);
  return !suLid || suLid === lid ? deLaFila : null;
}

// Remove, promote or demote while checking what WhatsApp answers: groupParticipantsUpdate does not fail when the
// group rejects the change, it returns the status inside the result ("200" is ok; 403 no permission, 404 not in the
// group).
export async function cambiarParticipante(client, chat, id, accion) {
  if (!id) return { ok: false, status: "sin-id" };
  try {
    const resultado = await client.groupParticipantsUpdate(chat, [id], accion);
    const status = String(resultado?.[0]?.status ?? "200");
    return { ok: status === "200", status };
  } catch (e) {
    return { ok: false, status: e?.message || "error" };
  }
}

export const expulsar = (client, chat, id) => cambiarParticipante(client, chat, id, "remove");

// The id the group lists whoever wrote a message under, which is the one WhatsApp takes for removing, promoting or
// demoting them: their LID alone (m.sender), in a group that lists people by number, came back with an error status
// nobody read, and nothing happened.
export const idDelAutor = (m, participants) => buscarEnGrupo(participants, { lid: m.sender, jid: m.senderJid })?.id || m.sender;

// The LID WhatsApp has now for a number, asking its server, or null. The one the database knows may be whoever had the
// number before (recycled, or left by its owner for another), and so may the one Baileys keeps: its lidMapping answers
// from its own store when it has the number there, and asks the server only when it doesn't (Signal/lid-mapping.js).
// This is the question it asks then, USync's LID query (pnFromLIDUSync, Socket/socket.js), made always. At most `tope`,
// CONSULTA_MS for a command, which doesn't hang on WhatsApp. Baileys is loaded only to ask.
export async function lidSegunWhatsApp(client, numero, tope = IDENTIDAD.CONSULTA_MS) {
  if (typeof client?.executeUSyncQuery !== "function" || !String(numero || "").endsWith("@s.whatsapp.net")) return null;
  const { USyncQuery, USyncUser } = await import("@whiskeysockets/baileys");
  const consulta = new USyncQuery().withLIDProtocol().withContext("background").withUser(new USyncUser().withId(numero));
  // The cap keeps the process going while it lasts, and it's called off once there's an answer, so it doesn't hold the
  // process up after one either: called off, it rejects into the race, which is over by then and takes no notice. Not
  // keeping it going (ref: false), it left the wait to whatever else did: with nothing else, as in a test where
  // WhatsApp never answers, the process ran out in the middle of it, and on Node 22 the test runner gave up on that
  // test and on every one after it in the file.
  const reloj = new AbortController();
  const espera = _dep.esperar(tope, null, { signal: reloj.signal });
  const respuesta = await Promise.race([Promise.resolve().then(() => client.executeUSyncQuery(consulta)).catch(() => null), espera]);
  reloj.abort();
  const lid = respuesta?.list?.find((r) => r?.lid)?.lid; // asked about one number, whatever comes is about it
  return typeof lid === "string" && lid.endsWith("@lid") ? lid.replace(/:\d+@/, "@") : null;
}

// These ids and, for the ones whose other identity the database doesn't know, the one in WhatsApp's own map (Baileys'
// lidMapping, from node_modules): an owner, or a mod given the role by number, who never wrote anywhere the bot is had
// no row, and in a group listed by LID they were tagged. All of them in one question each way (getPNsForLIDs,
// getLIDsForPNs), which may ask WhatsApp, and at most `tope` for both: it used to ask one person at a time, each with a
// wait of its own, and with WhatsApp slow every .inactivos waited that long times the people it didn't know.
export async function conElMapaDeWhatsApp(client, ids, tope = IDENTIDAD.CONSULTA_MS) {
  const todos = new Set(ids);
  const mapa = client?.signalRepository?.lidMapping;
  if (typeof mapa?.getLIDsForPNs !== "function" || typeof mapa?.getPNsForLIDs !== "function") return todos;
  const sinLaOtra = [...todos].filter((id) => !(id.endsWith("@lid") ? jidDeLid(id) : lidDeNumero(id)?.endsWith("@lid")));
  if (!sinLaOtra.length) return todos;
  // The cap keeps the process going while it lasts and is called off once both answers are in, as lidSegunWhatsApp's.
  const reloj = new AbortController();
  const espera = _dep.esperar(tope, null, { signal: reloj.signal });
  const preguntar = (cuales, consulta) => (cuales.length ? Promise.race([Promise.resolve().then(() => consulta.call(mapa, cuales)).catch(() => null), espera]) : null);
  const respuestas = await Promise.all([preguntar(sinLaOtra.filter((id) => id.endsWith("@lid")), mapa.getPNsForLIDs), preguntar(sinLaOtra.filter((id) => !id.endsWith("@lid")), mapa.getLIDsForPNs)]);
  reloj.abort();
  // Pairs of { lid, pn }, which may bring the device: "59899…:0@s.whatsapp.net".
  for (const par of respuestas.flatMap((r) => (Array.isArray(r) ? r : []))) for (const id of [par?.lid, par?.pn]) if (typeof id === "string") todos.add(id.replace(/:\d+@/, "@"));
  return todos;
}

// Who a command points at, resolved to an id that exists in the database: it joins parsing the mention with the
// identity cross-reference, which is what has to happen before writing anything under that person's name. "quien" is
// the id to write with (null when there is no row), "filas" every row of theirs (filasDe), and "participante" is how
// the group lists them, which is what removal takes. segunWhatsApp, { lid, numero }, is who WhatsApp said has the
// number the command named them by (destinatarioActual), and it comes back as it came, or null. jidDeLaFila says the
// number is only the one their row has: neither the message names it nor the group lists their LID with it.
// desmentida, as identidadesDe gives it: the database has the number on someone the group lists with another number,
// and nobody said who has it now.
export function destinatario(m, text, participants, segunWhatsApp = null) {
  // A hand-typed "+598 99 111 222" comes last: a real mention or a quoted message always wins over it.
  const { mencion, digitos, citado, conMas } = leerMencion(m, text, participants);
  const mencionado = lidMencionado(m, text, participants) || (conMas?.digitos ? `${conMas.digitos}@s.whatsapp.net` : null);
  if (!mencionado) return { mencionado: null, quien: null, filas: [], objetivo: null, lid: null, jid: null, participante: null, segunWhatsApp: null, jidDeLaFila: false, desmentida: false };

  // That's who it is, and their row only if they have one: by the number, the database may still read whoever had it.
  // Unless the bot knew them by the number alone (comoLoConoce): then their row is the one kept under the number
  // itself. With the LID WhatsApp gave, which has none, ".adv @598…" had no record of someone warned there, ".mute" no
  // data, and ".rd" deleted nothing.
  if (segunWhatsApp) {
    const { lid, jid, participante } = identidadesDe([segunWhatsApp.lid, segunWhatsApp.numero], participants);
    const suyo = comoLoConoce(lid, segunWhatsApp.numero);
    const quien = getUser(suyo) ? suyo : null;
    return { mencionado: segunWhatsApp.numero, quien, filas: filasDe(quien, segunWhatsApp.numero), objetivo: quien || participante?.id || lid, lid, jid, participante, segunWhatsApp, jidDeLaFila: false, desmentida: false };
  }

  // Typed "@<digits>" nothing is known of (no row, and the group neither lists them as a LID nor pairs them as a number
  // with one) may still be the number of someone who never wrote, in a group that lists them by number alone: that form
  // is tried against the group's participants. Only then: for a mention or a quoted message, whose LID is real, it made
  // up a number out of the LID's digits, which .id showed, .bloquear tried to block and .addowner wrote down.
  const sinSaber = !mencion && digitos && !getUser(mencionado) && !buscarEnGrupo(participants, { lid: mencionado });
  const ids = sinSaber ? [mencionado, `${digitos}@s.whatsapp.net`] : [mencionado];
  const identidades = identidadesDe(ids, participants);
  const { jid, participante } = identidades;
  // Nor are those digits their LID for having been taken as one: unless the group gives one for them, none is known,
  // and with "<digits>@lid" as their LID, ".moderador @598…" gave the role to a LID nobody has. They're still something
  // to point at (objetivo).
  const lid = sinSaber && identidades.lid === mencionado ? null : identidades.lid;
  const quien = [lid, jid, mencionado].find((id) => id && (id.endsWith("@lid") ? getUser(id) : filaDelNumero(id, participants))) || null;
  // The number the row has stays there until a message brings another, and may be someone else's by then
  // (numeroActual). A group that lists people by number alone may list it, which says nothing of whose it is now.
  const nombrados = [mencion, citado, digitos && `${digitos}@s.whatsapp.net`, conMas?.digitos && `${conMas.digitos}@s.whatsapp.net`];
  const jidDeLaFila = Boolean(jid) && !nombrados.includes(jid) && jid !== identidadDelGrupo(lid && buscarEnGrupo(participants, { lid })).jid;

  // "quien" is for writing to the database (it definitely has a row) and "objetivo" for what does not need one, like
  // fetching the profile picture of someone who never wrote.
  return { mencionado, quien, filas: filasDe(quien, jid), objetivo: quien || participante?.id || identidades.lid || jid || mencionado, lid, jid, participante, segunWhatsApp: null, jidDeLaFila, desmentida: identidades.desmentida };
}

// Whose data a command that only shows it is about (.bal, .mitimba, .inventario, .racha): the LID of whoever it names,
// as destinatario reads them, and failing that whoever wrote it. Named, it's them even without a row, someone who never
// wrote: going back to the asker then, ".mitimba @persona" showed the asker's own. It's the LID the group pairs a
// number with, who has it now: destinatario's "quien" may be whoever had it before. Pointing at the bot, usually by
// replying to a casino result, is asking for one's own: the bot never plays. null when it names nobody the bot can
// tell, a number no one has on record or a name typed by hand after an "@" instead of picked from WhatsApp's list: the
// asker's own, there, was an answer to something else.
export const deQuienEs = (client, m, text, participants) => deQuienSegun(client, m, text, destinatario(m, text, participants));
// And asking WhatsApp as destinatarioActual does, which the commands use: shown by the database's guess, ".bal @598…"
// in a group that lists people by number alone showed the balance of whoever had the number before. With WhatsApp's
// answer, the row it led to (destinatario's "quien"), which is the number's own for someone the bot knows by it alone:
// by the LID, which had nothing, ".bal @598…" showed 0.
export const deQuienEsActual = async (client, m, text, participants) => deQuienSegun(client, m, text, await destinatarioActual(client, m, text, participants));
function deQuienSegun(client, m, text, { mencionado, quien, lid, segunWhatsApp }) {
  if (!mencionado) return String(text || "").includes("@") ? null : m.sender;
  if (esElBot([mencionado, lid], client)) return m.sender;
  return (segunWhatsApp && quien) || lid;
}

// What those commands answer when deQuienEs can't tell whose: how to name the person so it can.
export const noSeDeQuien = (que, comando) => `No sé de quién querés ver ${que}: elegí a la persona de la lista que aparece al escribir @, o respondé un mensaje suyo con ${comando}.`;

// The number a command names someone by, when that's all it brings of them and the group doesn't pair it with a LID:
// typed (".kick +598…", or "@598…" typed by hand, which isn't a LID the bot knows), a mention by number, or the author
// of a quoted message by number, as a group that lists people by number brings them. null for a LID mention or quoted
// author, or digits of a LID the bot knows or the group lists: those digits are a LID, and asking WhatsApp about them
// as a number only made the command wait. The same order as lidMencionado and destinatario, and a "+number" typed by
// hand last, which only destinatario reads (conMasTipeado).
function numeroSinLid(m, text, participants, { conMasTipeado = true } = {}) {
  const { mencion, digitos, citado, conMas } = leerMencion(m, text, participants);
  let numero = null;
  if (mencion) numero = mencion.endsWith("@s.whatsapp.net") ? mencion : null;
  else if (digitos) numero = numeroDeDigitos(digitos, participants);
  else if (citado) numero = citado.endsWith("@s.whatsapp.net") ? citado : null;
  else if (conMasTipeado && conMas?.digitos) numero = `${conMas.digitos}@s.whatsapp.net`;
  return sinPar([numero], participants)[0] || null;
}

// The number typed "@<digits>" stand for, or null for the digits of a LID the bot knows or the group lists, and for
// fewer than 7, which make no number.
export const numeroDeDigitos = (digitos, participants) => (digitos.length >= 7 && !getUser(`${digitos}@lid`) && !buscarEnGrupo(participants, { lid: `${digitos}@lid` }) ? `${digitos}@s.whatsapp.net` : null);

// Of these ids, the numbers the group doesn't pair with a LID: the ones the database would be guessing for.
const sinPar = (ids, participants) => ids.filter((id) => typeof id === "string" && id.endsWith("@s.whatsapp.net") && !lidEnElGrupo(participants, id));

// lidSegunWhatsApp for the numbers among these ids that the group doesn't pair with a LID, all at once and each within
// its own CONSULTA_MS: a Map of number -> LID, with the ones WhatsApp answered. What the group pairs needs no question,
// and neither does the bot's own number: replying to a casino result or to another of its messages, in a group that
// lists it by number alone, ".bal", ".besar" and ".kick" waited on WhatsApp for it, up to CONSULTA_MS when it didn't
// answer.
export async function lidsSegunWhatsApp(client, ids, participants = null) {
  const numeros = [...new Set(sinPar(ids, participants))].filter((numero) => !esElBot(numero, client));
  const respuestas = await Promise.all(numeros.map(async (numero) => [numero, await lidSegunWhatsApp(client, numero)]));
  return new Map(respuestas.filter(([, lid]) => lid));
}

// The id the bot knows whoever WhatsApp says has a number by: the LID it gave, unless that LID has no row and the
// number's row is keyed by the number itself. That's someone the bot knew by the number alone, in a group listed by
// number whose messages bring no LID, and what's theirs is under it: by the LID, which had nothing, ".regalar @598…"
// answered how to use it, ".bal" showed 0 and ".perfil" didn't know them.
const comoLoConoce = (lid, numero) => (getUser(lid) || lidDeNumero(numero) !== numero ? lid : numero);

// WhatsApp's answers (lidsSegunWhatsApp) as the bot knows each one (comoLoConoce), for the commands that go to what's
// the person's: what lidDe and the rest take as deWhatsApp. Not for tagging them, which goes by the LID: a "@<digits>"
// in the text is turned into "<digits>@lid" (parseMention, lib/wa-socket.js), and a number's digits make a LID nobody
// has.
export const comoLosConoce = (deWhatsApp) => new Map([...deWhatsApp].map(([numero, lid]) => [numero, comoLoConoce(lid, numero)]));

// destinatario, for the commands that do something to the person: when they're named only by a number the group doesn't
// pair with a LID, WhatsApp is asked who has it now (lidsSegunWhatsApp). With the database's guess, which may be
// whoever had the number before, ".kick +598…" removed them, ".advertir" and ".mute" landed on them, ".rd" deleted
// their data, and ".moderador" gave them the role. Without an answer in time, destinatario's guess, as before.
export async function destinatarioActual(client, m, text, participants) {
  const numero = numeroSinLid(m, text, participants);
  const lid = (await lidsSegunWhatsApp(client, [numero], participants)).get(numero);
  return destinatario(m, text, participants, lid ? { lid, numero } : null);
}

// destinatarioActual, with the number of whoever it names as they have it now (numero), for the owner's commands that
// go by it: .addowner and .removeowner write it in config.toml, and .bloquear hands it to WhatsApp. When it's only the
// one their row has (jidDeLaFila), WhatsApp is asked whose it is, and it's theirs only if it says so: with the one
// their row had, ".addowner @persona" made whoever has it now an owner, ".bloquear" blocked them, and ".removeowner"
// took away their powers. Otherwise numero is null, and porQue says why: "deOtro" if WhatsApp says it's someone
// else's, "sinRespuesta" if it doesn't say.
// A "+number" typed by hand wins over the message it replies to, which destinatario puts first: the answer asks for it
// typed (numeroSinConfirmar), and the owner who typed it replying to that person's message again got the same answer.
export async function numeroActual(client, m, text, participants) {
  const { mencion, digitos, citado, conMas } = leerMencion(m, text, participants);
  const tipeado = Boolean(citado && conMas?.digitos && !mencion && !digitos);
  const d = await destinatarioActual(client, tipeado ? sinCitado(m) : m, text, participants);
  if (!d.jidDeLaFila) return { ...d, numero: d.jid, porQue: null };
  const suyo = await lidSegunWhatsApp(client, d.jid);
  if (suyo && suyo === d.lid) return { ...d, numero: d.jid, porQue: null };
  return { ...d, numero: null, porQue: suyo ? "deOtro" : "sinRespuesta" };
}

// What those commands answer when numeroActual can't tell the number: why, and how to give it.
export const numeroSinConfirmar = (porQue, comando) =>
  `${porQue === "deOtro" ? "No sé qué número tiene ahora esa persona: el que tengo anotado ya es de otra." : "No pude confirmar con WhatsApp el número de esa persona, y el que tengo anotado puede ser viejo."} Escribilo: ${comando} +598 99 999 999`;

// lidMencionado, for the commands that name someone without doing anything to them (.regalar, .duelo, .besar, the
// couples and the family, .perfil, .rango…): named only by a number the group doesn't pair with a LID, as a group that
// lists people by number alone brings them, WhatsApp is asked who has it now, as destinatarioActual does, and it's
// taken as the bot knows them (comoLosConoce). With the database's guess, which may be whoever had the number before,
// ".regalar @598…" paid them. A "+number" typed by hand isn't asked about: lidMencionado doesn't read it. Without an
// answer in time, the guess.
export const lidMencionadoActual = async (client, m, text, participants) => (await mencionadoActual(client, m, text, participants)).lid;

// The same, along with WhatsApp's answer (deWhatsApp, as comoLosConoce gives it), for a command that needs it again:
// .calificar, to find in the group someone it lists by that number alone (estaEnGrupo).
export async function mencionadoActual(client, m, text, participants) {
  const deWhatsApp = comoLosConoce(await lidsSegunWhatsApp(client, [numeroSinLid(m, text, participants, { conMasTipeado: false })], participants));
  return { lid: lidMencionado(m, text, participants, deWhatsApp), deWhatsApp };
}

// lidsMencionados, asking the same way about each number it would take (.llamar, .parentesco, Claudia's calls): the
// mentions, failing them the typed "@number"s, failing them the quoted message's author. paraArrobar is for the ones
// that only tag them (.llamar, Claudia's calls): by the LID WhatsApp gave, even for someone the bot knows by the number
// alone (comoLosConoce).
export async function lidsMencionadosActual(client, m, text, participants, { paraArrobar = false } = {}) {
  const mencionados = m?.mentionedJid || [];
  const tipeados = [...String(text || "").matchAll(/@(\d{3,})/g)].map(([, digitos]) => numeroDeDigitos(digitos, participants));
  const fuentes = mencionados.length ? mencionados : tipeados.length ? tipeados : [m?.quoted?.sender];
  const deWhatsApp = await lidsSegunWhatsApp(client, fuentes, participants);
  return lidsMencionados(m, text, participants, paraArrobar ? deWhatsApp : comoLosConoce(deWhatsApp));
}

// Which of the ids something waits on (pendientes: whom a couple request, a challenge or an adoption is for) is whoever
// wrote this message, for their answer (.aceptar, .acepto, .si…): m.sender, unless nothing waits on it and it's a
// number, as a message from a group that lists people by number brings it when it brings no LID. Named by that number,
// they were asked by their LID when the bot knows them by it (lidMencionadoActual, comoLoConoce), and from the number
// nothing waited on them: ".pareja @598…", ".duelo" and ".adoptar" couldn't be answered. Then the LID the group pairs
// the number with, failing that the one WhatsApp says has it now, if something waits on it; not the database's, which
// may be whoever had the number before. Asked only when something waits on a LID: in a group that lists people by
// number alone, every answer comes from a number.
export async function comoLoEsperan(client, m, participants, pendientes) {
  const ids = pendientes.filter(Boolean);
  const yo = m?.sender;
  if (ids.includes(yo) || !yo?.endsWith("@s.whatsapp.net") || !ids.some((id) => id.endsWith("@lid"))) return yo;
  const lid = lidEnElGrupo(participants, yo) || (await lidSegunWhatsApp(client, yo));
  return lid && ids.includes(lid) ? lid : yo;
}
