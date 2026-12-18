// .conteo: the ones who talk most in a group, by the messages counted for each one there (plugins/_messsage-count.js),
// and apart, below, the ones who talked most of those who left: their rows keep the count, and they were listed (and
// tagged) as if they were still there. Who is in the group is told as .cumples tells it (estaEnGrupo, lib/identidad.js),
// with the number the row already brings; with no list of the group at hand, they all go together.
import { mensajesEnGrupo } from "../database-functions.js";
import { buscarEnGrupo, conIndice, esElBot } from "./identidad.js";
import { nombreDe } from "./menciones.js";

export const CONTEO = { TOP: 10 }; // how many each part shows

const CABEZA = "🏆 *LOS 10 QUE MÁS HABLAN EN ESTE GRUPO* 🏆\n\n";
const esLid = (id) => id.endsWith("@lid");
const porMensajes = (a, b) => b.mensajes - a.mensajes;

// { estan, idos }, the most messages first and, with the same, in the order their rows were written. estan: who is in
// the group, one each, as { usuario, participante, mensajes }: two rows the group shows are one person's (their LID's,
// and the one kept under their number in a group that listed them by it) add up, as the database adds them when it
// joins two rows, and they're named by the LID's. idos: whoever left, as { usuario, mensajes }. Never the bot. Without
// the group's list everyone is in estan, with participante null.
export function conteoDelGrupo(chat, participants, { client } = {}) {
  const grupo = participants?.length ? conIndice(participants) : null;
  const estan = new Map();
  const idos = [];
  for (const fila of mensajesEnGrupo(chat)) {
    if (esElBot([fila.lid, fila.jid].filter(Boolean), client)) continue;
    const participante = grupo && buscarEnGrupo(grupo, { lid: fila.lid, jid: fila.jid || null });
    if (grupo && !participante) {
      idos.push({ usuario: fila.lid, mensajes: fila.mensajes });
      continue;
    }
    const clave = participante ? participante.id : fila.lid;
    const ya = estan.get(clave);
    if (!ya) estan.set(clave, { usuario: fila.lid, participante, mensajes: fila.mensajes });
    else {
      ya.mensajes += fila.mensajes;
      if (!esLid(ya.usuario) && esLid(fila.lid)) ya.usuario = fila.lid;
    }
  }
  return { estan: [...estan.values()].sort(porMensajes), idos: idos.sort(porMensajes) };
}

const mensajes = (n) => `*${n}* ${n === 1 ? "mensaje" : "mensajes"}`;

// The text, and the ids it tags: { texto, mentions }. With etiquetar, the ones in the group go as an "@" with the id the
// group lists them by (sendText takes the mentions given), as .tagall mentions them; nobody else is tagged, ever: whoever
// left isn't there to be told, and with no list of the group at hand nobody is known to be there. Everyone else goes
// by name, as nombreDe gives it (nombrandoPor, lib/menciones.js, says which).
export function textoConteo(chat, participants, { etiquetar = false, client } = {}) {
  const { estan, idos } = conteoDelGrupo(chat, participants, { client });
  if (!estan.length && !idos.length) return { texto: `${CABEZA}Aún nadie ha enviado mensajes (o el contador está vacío).`, mentions: [] };
  const top = estan.slice(0, CONTEO.TOP);
  const conMencion = (e) => etiquetar && e.participante;
  const lineas = top.map((e, i) => `${i + 1}. ${conMencion(e) ? `@${e.participante.id.split("@")[0]}` : nombreDe(e.usuario)} — ${mensajes(e.mensajes)}`);
  const bloques = [`${CABEZA}${lineas.join("\n") || "Nadie de los que están tiene mensajes contados todavía."}`];
  if (idos.length) bloques.push(`🚪 *Ya no están en el grupo*\n${idos.slice(0, CONTEO.TOP).map((e, i) => `${i + 1}. ${nombreDe(e.usuario)} — ${mensajes(e.mensajes)}`).join("\n")}`);
  return { texto: bloques.join("\n\n"), mentions: top.filter(conMencion).map((e) => e.participante.id) };
}
