import { crearIdentidad } from "#core/whatsapp/identidad";
import { crearOwners } from "#core/whatsapp/owners";
import { getUser, lidDeNumero, jidDeLid, esOwner, numerosDeOwners, idsDeOwners as idsDeOwnersEnLaBase } from "../database-functions.js";
import { conexion, idsDelBot } from "./conexion.js";

// Who is who, for the whole bot, and who its owners are: the core's (core/whatsapp/identidad.js and owners.js), on
// ClaudIA's database. This file imports nothing else of the bot's but that and the connection: lib/menciones.js and the
// rest ask it, and nobody else asks the database who is who (SOLO_IDENTIDAD, eslint.config.js).
const libreta = { getUser, lidDeNumero, jidDeLid, esOwner, numerosDeOwners, idsDeOwners: idsDeOwnersEnLaBase };

// What doesn't need the database: a group's participants as WhatsApp lists them, and what goes to WhatsApp.
export {
  IDENTIDAD, _dep, idsDelGrupo, identidadDelGrupo, esParticipante, buscarEnGrupo, conIndice, lidEnElGrupo, sinCitado,
  cambiarParticipante, expulsar, idDelAutor, lidSegunWhatsApp, noSeDeQuien, numeroSinConfirmar,
} from "#core/whatsapp/identidad";
export const {
  esElBot, idsDeParticipante, idsDe, mismaPersona, estaEnGrupo, participanteDe, lidDeDigitos, lidDe, conCitadoSi,
  numeroTipeado, lidMencionado, lidsMencionados, identidadesDe, filaDe, numeroDeLaLid, conElMapaDeWhatsApp,
  destinatario, deQuienEs, deQuienEsActual, numeroDeDigitos, lidsSegunWhatsApp, comoLosConoce, destinatarioActual,
  numeroActual, lidMencionadoActual, mencionadoActual, lidsMencionadosActual, comoLoEsperan,
} = crearIdentidad({ conexion, idsDelBot, libreta });

export { OWNERS } from "#core/whatsapp/owners";
export const {
  esOwnerDe, idsDeOwners, ownersConfirmados, olvidarOwner, esOwnerConfirmado, ownerSinConfirmar, confirmarOwners,
  rondaDeOwners, confirmarOwnersCadaTanto, confirmarOwnerNuevo,
} = crearOwners({ conexion, libreta });
