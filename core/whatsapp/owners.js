// The bot's owners: who has an owner's powers, and whom to leave alone for being one. They're given by their number,
// and what the messages bring is mostly the LID, so WhatsApp is asked who has each number now.
import { IDENTIDAD, _dep, lidSegunWhatsApp } from "./identidad.js";
import { revisarLibreta } from "./libreta.js";

// Who has an owner's powers: by their number, or by the LID WhatsApp says has it now, and no other. With any row that
// had the owner's number, a row that kept it from before (whoever had it, or the owner's old one) had the powers until
// the owner wrote with the number again: .backup sent it the whole database, and .addowner made it stay. Until WhatsApp
// answers, the owner is recognized by the number the message brings.
export const OWNERS = {
  CONFIRMAR_CADA_MS: 6 * 60 * 60 * 1000, // how often WhatsApp is asked again while the bot runs
  TOPE_MS: 15_000, // how long a round's question waits for WhatsApp, which no command waits for (confirmarOwnerNuevo)
  REINTENTO_MS: 60_000, // the first retry while an owner is left without an answer, each next one twice as late
};

// conexion: where the socket is (crearConexion, conexion.js). libreta: what the bot knows of people, the owners'
// numbers among it (libreta.js).
export function crearOwners({ conexion, libreta }) {
  const { numerosDeOwners, esOwner, idsDeOwners: idsDeOwnersEnLaBase } = revisarLibreta(libreta);

  // Whether this id, or any of these, is one of the bot's owners, for leaving them alone (moderation, notices, ranks):
  // whoever has an owner's powers (esOwnerConfirmado), and whoever esOwner finds by the owner's rows, by the number or
  // a LID; a person may come with both. One too many is no harm there. Through the rows alone, an owner whose row has
  // no number, confirmed by WhatsApp, had the powers and no protection: any admin could mute, warn, kick or blacklist
  // them.
  const esOwnerDe = (ids) => esOwnerConfirmado(ids) || (Array.isArray(ids) ? ids : [ids]).some((id) => esOwner(id));

  // The owners' ids in one go, for what goes over a whole group at once (.inactivos), where esOwnerDe for each member
  // was a query per member and id: their numbers, the LIDs of all their rows, and the ones WhatsApp confirmed.
  function idsDeOwners() {
    const ids = idsDeOwnersEnLaBase();
    for (const numero of numerosDeOwners()) if (ownersConfirmados.has(numero)) ids.add(ownersConfirmados.get(numero));
    return ids;
  }

  // Owner number -> the LID WhatsApp said has it.
  const ownersConfirmados = new Map();
  // Owner number -> how many times it was forgotten (olvidarOwner).
  const olvidos = new Map();

  // Forgets what WhatsApp said of an owner's number, for .removeowner: an answer that doesn't come keeps the last one
  // there was (confirmarOwners), and a number removed and added again gave the powers to the LID it had before, someone
  // else's by then. And so did an answer asked for before forgetting it, which came in after: confirmarOwners counts
  // the times.
  const olvidarOwner = (numero) => {
    olvidos.set(numero, (olvidos.get(numero) || 0) + 1);
    return ownersConfirmados.delete(numero);
  };

  // Whether any of these ids has an owner's powers: an owner's number, or the LID WhatsApp said has it. A message may
  // bring both (m.sender and m.senderJid).
  function esOwnerConfirmado(ids) {
    const numeros = numerosDeOwners();
    const lids = numeros.map((n) => ownersConfirmados.get(n)).filter(Boolean);
    return (Array.isArray(ids) ? ids : [ids]).some((id) => typeof id === "string" && (numeros.includes(id) || lids.includes(id)));
  }

  // Whether this is an owner's number WhatsApp hasn't said who has yet: whoever comes with it in their row alone may be
  // the owner, or whoever had it before.
  const ownerSinConfirmar = (numero) => !ownersConfirmados.has(numero) && numerosDeOwners().includes(numero);

  // Asks WhatsApp which LID has each owner's number now, all at once (lidSegunWhatsApp, waiting up to TOPE_MS), and
  // keeps each answer: one that doesn't come, or comes without a LID, leaves the last one there was, and one for a
  // number forgotten while it was coming (olvidarOwner) is about whoever had it then. In each round (rondaDeOwners).
  // Returns how many owners were left without an answer.
  async function confirmarOwners(client = conexion.client) {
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
  // A round: the owners now (confirmarOwners), on the connection there is then, and while one is left without an
  // answer, again REINTENTO_MS later, each time twice as late, up to the next round: right after connecting WhatsApp
  // may be slow, busy with what came while the bot was off, and waiting for the next round left an owner whose messages
  // bring only their LID without powers for hours. A round calls off the one before, its retry waiting and the one in
  // flight: one that came with a question in flight left two chains of retries, each asking on its own, and twelve
  // questions went out in the time of four. The timers don't keep the process going. Returns the first question,
  // answered.
  function rondaDeOwners() {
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

  // When the connection opens (conectar.js): a round now, and another every CONFIRMAR_CADA_MS while the bot runs.
  // Returns the first question, answered.
  function confirmarOwnersCadaTanto() {
    if (!cadaTanto) {
      cadaTanto = setInterval(rondaDeOwners, OWNERS.CONFIRMAR_CADA_MS);
      cadaTanto.unref?.();
    }
    return rondaDeOwners();
  }

  // For a command that adds an owner (.addowner), or that would keep someone out by an owner's number: a round, retries
  // and all, waited for at most CONSULTA_MS, as a command waits on WhatsApp. It waited TOPE_MS for one question, and
  // with WhatsApp slow the owner heard back 18 s later; and asked only once, a new owner left without an answer had no
  // powers by their LID until the next round, 6 hours later.
  async function confirmarOwnerNuevo() {
    // The cap keeps the process going and is called off once the round is in, as lidSegunWhatsApp's.
    const reloj = new AbortController();
    const espera = _dep.esperar(IDENTIDAD.CONSULTA_MS, null, { signal: reloj.signal }).catch(() => null);
    await Promise.race([rondaDeOwners(), espera]);
    reloj.abort();
  }

  return { esOwnerDe, idsDeOwners, ownersConfirmados, olvidarOwner, esOwnerConfirmado, ownerSinConfirmar, confirmarOwners, rondaDeOwners, confirmarOwnersCadaTanto, confirmarOwnerNuevo };
}
