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
import { comoLoEsperan } from "./identidad.js";

const arroba = (lid) => `@${lid.split("@")[0]}`;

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
  return { lineas: cosas.filter(([hay]) => hay).map(([, que, como]) => `▸ ${que}: ${como}`), mentions: mios.map((p) => p.de) };
}
