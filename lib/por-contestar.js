// What waits on someone's answer in a group, each thing with the commands that answer it. Every kind has its own, and
// .aceptar and .rechazar are the couples' alone (plugins/pareja-aceptar.js and pareja-rechazar.js): whoever tries them
// on a job offer or a duel is told the ones that are, instead of being sent round in circles.
import { parejaDe, solicitudesEn } from "./parejas.js";
import { porAdoptar, solicitudAdopcionDe } from "./familia.js";
import { ofertasPorFirmar, empleoDe } from "./empresas.js";
import { prestamosPorFirmar } from "./banco.js";
import { servicioDe, pedidoA } from "./servicios.js";
import { retadosEn } from "./duelos.js";
import { retadoEn } from "./aura.js";
import { puebloActivo } from "./pueblo.js";
import { monedasActivas } from "./urucoins.js";
import { comoLoEsperan, lidMencionadoActual, esElBot } from "./identidad.js";

const arroba = (lid) => `@${lid.split("@")[0]}`;
const MARCA = "▸ "; // what each line of the list starts with

// Whom .aceptar and .rechazar answer: whoever they name and, replying to the request itself, whoever made it. The
// request is Claudia's message, so by its author, as any other reply is read, the answer went to her; its text says
// ".aceptar @them". Any other message of hers (a job offer, a duel) still gives Claudia: that isn't answered with these.
// Nor is the list below when it has more than the request in it: whoever gets it had just tried .aceptar on something
// else, and trying it again on the list would have left them in a couple.
export function aQuienResponde(client, m, text, participants) {
  const citado = esElBot(m.quoted?.sender, client) ? String(m.quoted.text || "") : "";
  const enLista = citado.split("\n").filter((linea) => linea.startsWith(MARCA)).length;
  const nombrado = enLista > 1 ? null : citado.match(/aceptar\*? (@\d{3,})/)?.[1];
  return lidMencionadoActual(client, m, nombrado ? `${text || ""} ${nombrado}` : text, participants);
}

// A line per kind that has something waiting on whoever wrote the message, and one per couple request, which is
// answered naming whoever made it. Returns { lineas, mentions }: only the couple requests mention anyone.
export async function porContestar(client, m, participants) {
  const { chat, sender } = m;
  const pedidos = solicitudesEn(chat);
  const [duelos, auras] = [retadosEn(chat, sender), retadoEn(chat, sender)];
  // These four wait on the id they were named by, which for someone who writes from their number alone may be their
  // LID; a proposal and the economy's, on the one they write from: each as its own command looks for it.
  const yo = await comoLoEsperan(client, m, participants, [...pedidos.map((p) => p.para), ...porAdoptar(sender), ...duelos, ...auras]);
  const mios = pedidos.filter((p) => p.para === yo);
  const pareja = parejaDe(sender);

  const cosas = [
    ...mios.map((p) => [true, `El pedido de pareja de ${arroba(p.de)}`, `.aceptar ${arroba(p.de)} o .rechazar ${arroba(p.de)}`]),
    [pareja && pareja.propusoCasamiento === pareja.pareja, "La propuesta de casamiento", ".si o .no"],
    [solicitudAdopcionDe(yo)?.chat === chat, "El pedido de adopción", ".si o .no"],
    [auras.includes(yo), "La batalla de aura", ".aura si o .aura no"],
  ];
  // With .monedas off their commands don't run.
  if (monedasActivas(chat)) {
    const turnos = ofertasPorFirmar(chat, sender).map((o) => o.turno);
    cosas.push(
      // Someone who already works for a company is only ever offered another wage.
      [turnos.includes("empleado"), empleoDe(chat, sender) ? "El sueldo que te proponen" : "La oferta de laburo", ".firmar o .rechazaroferta"],
      [turnos.includes("patron"), "El sueldo que te piden", ".firmar o .rechazaroferta"],
      [puebloActivo(chat) && prestamosPorFirmar(chat, sender).length > 0, "El préstamo", ".firmarprestamo o .rechazarprestamo"],
      [servicioDe(chat, sender)?.estado === "precio", "El precio que te pasaron", ".trato o .regateo <precio>"],
      [pedidoA(chat, sender)?.estado === "esperando", "El trabajo que te encargan", ".cobro <precio> o .cobro no"],
      [duelos.includes(yo), "El duelo", ".acepto o .rechazo"],
    );
  }
  return { lineas: cosas.filter(([hay]) => hay).map(([, que, como]) => `${MARCA}${que}: ${como}`), mentions: mios.map((p) => p.de) };
}
