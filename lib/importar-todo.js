// .importartodo (plugins/owner-importstats.js): the six imports at once, from one group into another, with one look at
// what it would do, one copy of the database and one transaction: all of it or nothing. Each part does what its own
// command does (lib/importar-stats.js, lib/importar-pueblo.js, lib/importar-grupo.js), and comes only if the group it
// comes from has something of it: what that one doesn't have stays here as it was (a town here stays if there's none
// there, and the stats here if nobody has any there). The stats go in before the town: what the town that was here gives
// back (the bribes of the election it annuls, the bets of its championship) lands on the balances that stay, where the
// other way round the stats coming would take it away. Taking this group's hours away, which opens it on WhatsApp, comes
// once the rest is in, as with .importconfig.
import { db } from "../database-functions.js";
import { gruposConStats, queHariaImportar, copiarStats } from "./importar-stats.js";
import { gruposConPueblo, resumenPueblo, copiarPueblo } from "./importar-pueblo.js";
import { gruposConAntecedentes, resumenAntecedentes, hayAntecedentes, copiarAntecedentes, gruposConConfig, cambiosDeConfig, hayCambios, copiarConfigEnLaBase, sacarHorario, gruposConMemoria, queHariaMemoria, copiarMemoria, gruposConPreferencias, queSumariaPreferencias, haySuma, sumarPreferencias } from "./importar-grupo.js";
import { conexion } from "./conexion.js";

const esGrupo = (chat) => typeof chat === "string" && chat.endsWith("@g.us");

// What bringing all of origen into destino would do, changing nothing. Each part as its own command tells it, or null
// when there's nothing of it to bring: stats (queHariaImportar), pueblo ({ alla, aca }, resumenPueblo of each),
// antecedentes ({ alla, aca }, resumenAntecedentes of each), config (cambiosDeConfig), memoria (queHariaMemoria) and
// preferencias (queSumariaPreferencias). And what stays as it is, but is told: puebloPrendido, whether origen's town is
// on when here it isn't the same (or null), and sinDisfraz, the spies who don't come, their emoji being someone's here.
export function queTraeriaTodo(origen, destino) {
  const stats = queHariaImportar(origen, destino);
  const pueblo = resumenPueblo(origen);
  const antecedentes = resumenAntecedentes(origen);
  const config = cambiosDeConfig(origen, destino);
  const memoria = queHariaMemoria(origen, destino);
  const preferencias = queSumariaPreferencias(origen, destino);
  return {
    stats: stats.traidas ? stats : null,
    pueblo: pueblo.pueblo ? { alla: pueblo, aca: resumenPueblo(destino) } : null,
    antecedentes: hayAntecedentes(antecedentes) ? { alla: antecedentes, aca: resumenAntecedentes(destino) } : null,
    config: hayCambios(config) ? config : null,
    memoria: memoria.personas || memoria.notas ? memoria : null,
    preferencias: haySuma(preferencias) ? preferencias : null,
    puebloPrendido: config ? config.pueblo : null,
    sinDisfraz: preferencias.sinDisfraz,
  };
}

// Whether queTraeriaTodo found anything to bring.
export const hayAlgo = (q) => Boolean(q.stats || q.pueblo || q.antecedentes || q.config || q.memoria || q.preferencias);

// The groups with anything to bring, but `excepto`, the latest talked in first: [{ chat, stats, pueblo, antecedentes,
// modo, memoria, preferencias, ultimo }], how many people have stats, the town's name, whether there's a record, the
// mode (lib/modo.js), whether Claudia knows something, and how many people chose something; 0, null or false without it.
// Every group the bot has seen has settings: they're all here.
export function gruposConAlgo(excepto = null) {
  const por = new Map();
  const de = (g) => {
    if (!por.has(g.chat)) por.set(g.chat, { chat: g.chat, stats: 0, pueblo: null, antecedentes: false, modo: null, memoria: false, preferencias: 0, ultimo: g.ultimo ?? null });
    return por.get(g.chat);
  };
  for (const g of gruposConStats(excepto)) de(g).stats = g.personas;
  for (const g of gruposConPueblo(excepto)) de(g).pueblo = g.pueblo;
  for (const g of gruposConAntecedentes(excepto)) de(g).antecedentes = true;
  for (const g of gruposConConfig(excepto)) de(g).modo = g.modo;
  for (const g of gruposConMemoria(excepto)) de(g).memoria = true;
  for (const g of gruposConPreferencias(excepto)) de(g).preferencias = g.personas;
  return [...por.values()].sort((a, b) => (b.ultimo || "").localeCompare(a.ultimo || "") || a.chat.localeCompare(b.chat));
}

// Brings all of origen into destino, as queTraeriaTodo says it at that moment, all of it or nothing, and then takes the
// hours here away if the settings say so. With nothing to bring any more, it fails and changes nothing. Returns each
// part's own result, or null for the ones that didn't come:
// { stats, pueblo, antecedentes, config, memoria, preferencias } (copiarStats, copiarPueblo, copiarAntecedentes,
// copiarConfigEnLaBase, copiarMemoria, sumarPreferencias), horario (sacarHorario's, or null), and puebloPrendido and
// sinDisfraz, as queTraeriaTodo says them.
export async function importarTodo(origen, destino, { client = conexion.client, ahora = Date.now() } = {}) {
  if (!esGrupo(origen) || !esGrupo(destino) || origen === destino) throw new Error("hacen falta dos grupos distintos");
  const hecho = db.transaction(() => {
    const q = queTraeriaTodo(origen, destino);
    if (!hayAlgo(q)) throw new Error("no hay nada que traer de allá");
    const r = { stats: null, pueblo: null, antecedentes: null, config: null, memoria: null, preferencias: null, puebloPrendido: q.puebloPrendido, sinDisfraz: q.sinDisfraz };
    if (q.stats) r.stats = copiarStats(origen, destino);
    if (q.pueblo) r.pueblo = copiarPueblo(origen, destino);
    if (q.antecedentes) r.antecedentes = copiarAntecedentes(origen, destino);
    if (q.config) r.config = copiarConfigEnLaBase(origen, destino, { ahora });
    if (q.memoria) r.memoria = copiarMemoria(origen, destino);
    if (q.preferencias) r.preferencias = sumarPreferencias(origen, destino);
    return r;
  })();
  return { ...hecho, horario: hecho.config?.quitarHorario ? await sacarHorario(destino, client) : null };
}
