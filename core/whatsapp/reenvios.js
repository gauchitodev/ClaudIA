// The resends the bot couldn't make. When someone's device can't read one of the bot's messages, it asks for it again,
// and Baileys sends it again out of the ones it keeps (message-retry-manager.js): the last 512, for five minutes, in
// memory, each socket its own, so a reconnect starts with none. Those are conectar.js's numbers (REENVIOS): Baileys
// keeps 256 with no time limit since 7.2. Since 7.3 a message goes again only to the device that asked for it, and only
// if it was among those meant to get it; before, a phone's request sent it to the whole group again. It files each
// one under the chat it went to, and looks a request up under whoever asks: in a group that's the group, but in a
// private chat it's the device asking, so a person's linked device (their WhatsApp Web, a tablet) doesn't find it a
// minute later either. When Baileys doesn't have it, it asks the bot (getMessage, conectar.js), which keeps none:
// Baileys still sets the session right, so what comes next arrives, but that message stays as "Esperando el mensaje" on
// the device that asked. Having it to hand over would take keeping what the bot sends; this tells how often it would
// have been used (alFaltar), why it was missing (causaDe) and what asked for it (quienPide), so that's decided on what
// happens in the groups, and so is what to keep. And whether that device had asked already that day: a thousand a day
// can be a few devices that were off asking for all they missed, the bot's own phone among them. Neither which message
// nor who asked is told. Whatever the bot sent counts, a reaction or a deletion too, which leave nobody looking at a
// message that won't come, and so does a device that missed one while the person's phone showed it: what people miss is
// this number at most.
import { jidDecode } from "@whiskeysockets/baileys";
import { soloConocidos } from "../conocidos.js";

export const REENVIOS = {
  // The requests already counted that are remembered (pedidos).
  RECORDADOS: 5000,
  // How long Baileys keeps what the bot sends, to send it again, and how many at most (message-retry-manager.js, its
  // ttl and max): what conectar.js asks of it.
  EN_BAILEYS_MS: 5 * 60 * 1000,
  EN_BAILEYS_MENSAJES: 512,
  // The bot's messages remembered by their id (enviados): a busy week's.
  ENVIADOS: 20000,
  // The devices remembered as having asked today, of each kind (hanPedido): more than the groups have people.
  DISPOSITIVOS: 5000,
};

// Swappable from the tests.
export const _dep = { ahora: () => Date.now() };

const dos = (n) => String(n).padStart(2, "0");
const claveDia = (d) => `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;

// idsDelBot: the bot's own ids (crearConexion, conexion.js). alFaltar({ dia, causa, quien, nuevo }) is told of each
// resend that couldn't be made: the day ("YYYY-MM-DD"), why, what asked for it, and whether it's the first one that
// device asks for that day. If it throws, that request isn't taken as counted, and is told again if it comes again.
export function crearReenvios(opciones) {
  const { idsDelBot, alFaltar = () => {} } = opciones;
  soloConocidos("crearReenvios", "sus opciones", opciones, ["idsDelBot", "alFaltar"]);

  // A device that doesn't get the message asks again, and Baileys hears it out up to five times an hour: each message
  // counts once for each device that asks. In memory, capped: one asked for again after a restart counts again.
  const pedidos = new Set();

  // When each of the bot's messages went out, by its id, in this run of the bot: envios.js notes every one that goes
  // out. Past ENVIADOS the oldest go, and count as from before the start, which a run seldom lasts long enough to
  // reach.
  const enviados = new Map();

  function anotarEnviado(id) {
    if (!id) return;
    enviados.set(id, _dep.ahora());
    while (enviados.size > REENVIOS.ENVIADOS) enviados.delete(enviados.keys().next().value);
  }

  // Why Baileys didn't have it, which is also what would have had it:
  // - "antes_de_arrancar": it went out before the bot last started. Only a store that outlives it, as the disk.
  // - "tarde": it went out in this run, more than EN_BAILEYS_MS before it was asked for. A store in memory with a longer
  //   window.
  // - "reciente": it went out in this run, and Baileys should have had it: a reconnect emptied it, or a linked device
  //   asked in private. A store of minutes, looked up by the message's id alone.
  function causaDe(id, ahora) {
    const enviado = enviados.get(id);
    if (enviado === undefined) return "antes_de_arrancar";
    return ahora - enviado > REENVIOS.EN_BAILEYS_MS ? "tarde" : "reciente";
  }

  // What's asking. If the bot had the message to hand over, Baileys would send it to that device alone, whichever it is
  // (sendMessagesAgain, messages-recv.js); before 7.3, a phone's request sent it to the whole chat again, which is why
  // they're told apart:
  // - "telefono": someone's phone. One that was off for a day asks for all it couldn't read.
  // - "vinculado": someone's linked device (their WhatsApp Web, a tablet).
  // - "propio": a device of the bot's own number, its phone or another one linked to it, where nobody reads the groups.
  // A phone is an id with no device in it.
  function quienPide(participante) {
    const pide = jidDecode(participante);
    const esDelBot = (suyo) => {
      const bot = jidDecode(suyo);
      return bot?.user === pide.user && bot?.server === pide.server;
    };
    if (pide && idsDelBot().some(esDelBot)) return "propio";
    return pide?.device ? "vinculado" : "telefono";
  }

  // The devices of each kind that already asked on hanPedido.dia, to count each one once a day. In memory, capped: one
  // that asks again after a restart counts again. Who they are stays here; what's told is whether it's a new one.
  const hanPedido = { dia: null, telefono: new Set(), vinculado: new Set(), propio: new Set() };

  function yaPidioHoy(dia, quien, participante) {
    if (hanPedido.dia !== dia) {
      hanPedido.dia = dia;
      for (const cual of ["telefono", "vinculado", "propio"]) hanPedido[cual].clear();
    }
    return hanPedido[quien].has(participante);
  }

  // What conectar.js gives Baileys as getMessage, which in this Baileys is asked for one of the bot's own messages
  // (fromMe) to send it again (messages-recv.js); for someone else's, it's to read a vote, an edit or an answer to an
  // event, and that's no resend. One of the bot's own can be asked for that way too: a vote on a poll the bot sent
  // before the last restart, whose secret Baileys no longer has (sesion.js keeps none). That one counts, once per run.
  // Baileys says who's asking in the key (participant), in a private chat too. It's called in the middle of setting the
  // session right for whoever asked, so it never throws.
  function mensajeParaReenviar(clave) {
    try {
      const participante = clave?.participant || clave?.remoteJid;
      const pedido = `${clave?.id}|${participante}`;
      if (!clave?.fromMe || pedidos.has(pedido)) return;
      const ahora = _dep.ahora();
      const dia = claveDia(new Date(ahora));
      const quien = quienPide(participante);
      alFaltar({ dia, causa: causaDe(clave.id, ahora), quien, nuevo: !yaPidioHoy(dia, quien, participante) });
      pedidos.add(pedido);
      while (pedidos.size > REENVIOS.RECORDADOS) pedidos.delete(pedidos.values().next().value);
      const los = hanPedido[quien];
      los.add(participante);
      while (los.size > REENVIOS.DISPOSITIVOS) los.delete(los.values().next().value);
    } catch (e) {
      console.error("[reenvios] no pude anotar un reenvío que no se hizo:", e?.message || e);
    }
  }

  return { anotarEnviado, mensajeParaReenviar };
}
