// How much this install is used, day by day, as the hive is told (lib/colmena.js): the counts the bot already keeps for
// .actividad, .enviados and .usos, of every chat together. Counts alone: nothing of what's said, by whom, or in which
// group.
import { ultimosDias } from "./actividad.js";
import { pareceComando } from "./comandos.js";
import { mensajesDeGruposPorDia, enviosBotPorDiaYTipo, usosPorDia, usosPorComando } from "../database-functions.js";

export const USO = {
  DIAS: 7, // today and the six before it
  COMANDOS: 10, // the most used ones that are named
};

// The kinds a send is counted as (tipoDeEnvio, lib/envios.js).
const TIPOS = ["texto", "multimedia", "reaccion", "borrado", "otro"];
// A command that's told by its name: one the parser could have read off a message. The counts also have the bot's own
// number, from when mentioning her was a command (lib/usos.js): that one is in the totals and isn't named.
const esNombrable = (comando) => /^[a-z0-9]{1,32}$/.test(comando) && pareceComando(comando);

// The last USO.DIAS days, the oldest first and today last, each with: mensajes (written in the groups the bot is in),
// envios (what the bot sent, by kind, in groups and in private) and comandos (how many were run, anywhere). And the
// most used commands of those days together, the most used first: [{ comando, usos }].
export function usoDeLaSemana(ahora = new Date()) {
  const dias = ultimosDias(ahora, USO.DIAS).reverse();
  const mensajes = new Map(mensajesDeGruposPorDia(dias).map((f) => [f.fecha, f.total]));
  const usos = new Map(usosPorDia(dias).map((f) => [f.fecha, f.total]));
  const envios = new Map(dias.map((dia) => [dia, Object.fromEntries(TIPOS.map((tipo) => [tipo, 0]))]));
  // A kind this list doesn't know, from a later version's counts, is "otro": the day's total stays whole.
  for (const f of enviosBotPorDiaYTipo(dias)) envios.get(f.fecha)[TIPOS.includes(f.tipo) ? f.tipo : "otro"] += f.total;
  return {
    dias: dias.map((fecha) => ({ fecha, mensajes: mensajes.get(fecha) || 0, envios: envios.get(fecha), comandos: usos.get(fecha) || 0 })),
    comandos: usosPorComando(null, dias, { conPrivados: true })
      .filter((c) => esNombrable(c.comando))
      .slice(0, USO.COMANDOS)
      .map((c) => ({ comando: c.comando, usos: c.total })),
  };
}
