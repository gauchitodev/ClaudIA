// WhatsApp's messages, as the dispatcher asks for them (crearDespachador, ../despachador.js): what it does with each as
// it comes in (transporte), and who whoever wrote it is there (quienEs).
import { soloConocidos } from "../conocidos.js";
import { piezaDe } from "./contenido.js";
import { buscarEnGrupo } from "./identidad.js";
import { atrasoDeLlegada } from "./tandas.js";
import { desenvolverStickerConSonido, smsg } from "./wa-socket.js";

// grupos: its groups (crearCacheDeGrupos, cache-grupos.js). identidad: who is who (crearIdentidad, identidad.js).
// owners: its owners (crearOwners, owners.js).
export function crearTransporte(opciones) {
  const { grupos, identidad, owners } = opciones;
  soloConocidos("crearTransporte", "sus opciones", opciones, ["grupos", "identidad", "owners"]);
  const { metadataDe } = grupos;
  const { identidadesDe } = identidad;
  const { esOwnerConfirmado } = owners;

  const transporte = {
    recibir(client, crudo) {
      desenvolverStickerConSonido(crudo.message); // a sticker with sound, a sticker like any other from here on
      // What it's a piece of (m.pieza) is in its messageContextInfo, which is taken off right below.
      const pieza = piezaDe(crudo.message);
      if (pieza) crudo._pieza = pieza;
      client.pushMessage(crudo).catch(console.error);
    },
    normalizar: smsg,
    // Measured at arrival, not now: waiting behind the rest of its batch doesn't make a message stale.
    atraso: atrasoDeLlegada,
    // From while the bot was offline.
    deAntes: (m) => m._upsertType === "append",
    // Someone who's neither a LID nor a number (Meta AI writes as …@bot) is nobody to keep anything of, nor to answer.
    // A group notice goes on without one: Baileys keys it by whoever acted (Socket/messages-recv.js), which a notice
    // may not name (a join request names the one asking inside it), and cut here, nothing could turn away whoever asks.
    esAviso: (m) => Boolean(m.messageStubType),
    // The stored metadata may be stale. Before rejecting, ask WhatsApp; the cache keeps the answer, so the next command
    // doesn't ask again.
    async botEsAdmin({ client, m }) {
      const fresca = await metadataDe(client, m.chat, { fresca: true });
      return buscarEnGrupo(fresca?.participants, { lid: client.user.lid, jid: client.user.jid })?.admin;
    },
  };

  // Who whoever wrote is there: the bot's owner, the group's creator (isRAdmin), one of its admins as WhatsApp has them
  // (isWaAdmin), and by that, what they may do (isAdmin, isMod). A bot with roles of its own adds them to those two.
  // And the group, which the steps and the plugins ask for.
  async function quienEs({ client, m }) {
    const groupMetadata = (m.isGroup ? await metadataDe(client, m.chat) : {}) || {};
    const participants = (m.isGroup ? groupMetadata.participants : []) || [];
    // Whoever wrote, and the bot, by either identity (identidad.js): a group that lists people by number names them by
    // it, and the message may bring their LID.
    const userSender = (m.isGroup ? identidadesDe([m.sender, m.senderJid], participants).participante : {}) || {};
    const bot = (m.isGroup ? buscarEnGrupo(participants, { lid: client.user.lid, jid: client.user.jid }) : {}) || {};
    // By the number the message brings, or by the LID WhatsApp says has an owner's number (owners.js), so the owner is
    // recognized when the message only carries their LID, and nobody else is for having the number on a row.
    const isOwner = m.fromMe || esOwnerConfirmado([m.senderJid, m.sender]);
    const isRAdmin = userSender?.admin === "superadmin" || false;
    const isWaAdmin = isRAdmin || userSender?.admin === "admin" || false;
    const isAdmin = isOwner || isWaAdmin;
    return { groupMetadata, participants, isOwner, isRAdmin, isWaAdmin, isAdmin, isMod: isAdmin, isBotAdmin: !m.isGroup || bot?.admin || false };
  }

  return { transporte, quienEs };
}
