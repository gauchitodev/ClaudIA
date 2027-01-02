// .importstats, .importstatspueblo, .importantecedentes, .importconfig, .importmemoria and .importpreferencias (the
// owner, in the group that gets them): bring here another group's people's stats (lib/importar-stats.js says which
// ones), its town (lib/importar-pueblo.js), its record, its settings or Claudia's memory of it (lib/importar-grupo.js),
// over this group's; or add what each one chose there to what they chose here. .importartodo does the six at once
// (lib/importar-todo.js). In three steps, like .k inactivos:
// - .importstats sends the owner, in private, the groups that have them, numbered: the bot's other groups are none of
//   this one's business. Only the ones it's still in: a bot that has been in many has the list full of ids nobody
//   knows. What the ones it left had is still in the database, and .importstats viejos sends those, by their id.
// - .importstats <número> says here what it would bring and what this group would lose, and changes nothing.
// - .importstats confirmar does it, from the same owner and within a few minutes, after a copy of the database.
// The others go the same way, each with a list and an import waiting of its own: a number picks from the list of its
// own command.
import { gruposConStats, queHariaImportar, copiarStats } from "../lib/importar-stats.js";
import { gruposConPueblo, resumenPueblo, copiarPueblo } from "../lib/importar-pueblo.js";
import { gruposConAntecedentes, resumenAntecedentes, hayAntecedentes, copiarAntecedentes, gruposConConfig, cambiosDeConfig, hayCambios, copiarConfig, gruposConMemoria, queHariaMemoria, copiarMemoria, gruposConPreferencias, queSumariaPreferencias, haySuma, tienePreferencias, sumarPreferencias } from "../lib/importar-grupo.js";
import { gruposConAlgo, queTraeriaTodo, hayAlgo, importarTodo } from "../lib/importar-todo.js";
import { QUE_SE_TRAE, antecedentesEnPalabras, cuenta, enumerar, lineasDePreferencias, loQueTiene, personas, preferenciasEnPalabras, rolesEnPalabras } from "../lib/importar-palabras.js";
import { respaldarAntesDe } from "../lib/backup.js";
import { guardarVarios, nombreDeGrupo, ultimaCopia } from "../lib/cache-grupos.js";
import { sinMenciones } from "../lib/menciones.js";
import { haceCuanto, mediodiaDe } from "../lib/tiempo.js";
import { getChat } from "../database-functions.js";

// How long the list sent stands for picking from it, and an import shown for its confirmar.
export const IMPORTAR = { LISTA_MS: 30 * 60 * 1000, CONFIRMAR_MS: 5 * 60 * 1000 };
export const _dep = { ahora: () => Date.now() };

const plugin = {};
plugin.cmd = ["importstats", "importstatspueblo", "importantecedentes", "importconfig", "importmemoria", "importpreferencias", "importartodo"];
// .importartodo does what the other six do: one command (lib/comandos.js).
plugin.comandos = [plugin.cmd];
plugin.onlyOwner = true;
plugin.onlyGroup = true;
plugin.menu = [
  { tema: "owner", uso: ".importstats", emoji: "📊", hace: "Trae a este grupo las stats de la gente de otro (mensajes, rango, UruCoins, aura, ranking del mes, rachas, trivia, laburos, inventario y cumpleaños) en lugar de las de acá; el otro grupo conserva las suyas. .importstats te manda por privado los grupos que tienen, .importstats viejos los de los que el bot ya se fue, .importstats <número> dice qué cambiaría y .importstats confirmar lo hace, con una copia de la base antes." },
  { tema: "owner", uso: ".importstatspueblo", emoji: "🏘️", hace: "Trae a este grupo el pueblo de otro (con su intendente, sus elecciones y El Eco, el banco con sus plazos fijos, préstamos y remates, las empresas y los servicios entre vecinos) en lugar del de acá; el otro grupo conserva el suyo, y lo que está en juego allá fuera del pueblo (apuestas, lotería, changas, encargos, espías) termina allá. Va como .importstats: la lista por privado, .importstatspueblo <número> dice qué cambiaría y .importstatspueblo confirmar lo hace, con una copia de la base antes." },
  { tema: "owner", uso: ".importantecedentes", emoji: "📋", hace: "Trae a este grupo los antecedentes de otro (las advertencias anotadas y las vigentes, los silenciados y su lista negra) en lugar de los de acá; el otro grupo conserva los suyos. Va como .importstats: la lista por privado, .importantecedentes <número> dice qué cambiaría y .importantecedentes confirmar lo hace, con una copia de la base antes." },
  { tema: "owner", uso: ".importconfig", emoji: "⚙️", hace: "Trae a este grupo la configuración de otro (lo que muestra .config, con los admins y moderadores del bot, los comandos bloqueados y las apps de la colmena) en lugar de la de acá; no toca si el bot anda acá (.claudia, .bc) ni el pueblo. Va como .importstats: la lista por privado, .importconfig <número> dice qué cambiaría y .importconfig confirmar lo hace, con una copia de la base antes." },
  { tema: "owner", uso: ".importmemoria", emoji: "🧠", hace: "Trae a este grupo lo que Claudia sabe de otro (lo que aprendió de cada uno y las notas del grupo; el diario no) en lugar de lo de acá; el otro grupo conserva lo suyo. Va como .importstats: la lista por privado, .importmemoria <número> dice qué cambiaría y .importmemoria confirmar lo hace, con una copia de la base antes." },
  { tema: "owner", uso: ".importpreferencias", emoji: "🙋", hace: "Suma a este grupo lo que cada uno eligió en otro (.notagall, .noaura, sus redes de .misredes, sus alertas de .avisame y su lugar de espía, con el mismo disfraz), sin tocar lo que ya eligió acá. Va como .importstats: la lista por privado, .importpreferencias <número> dice qué sumaría y .importpreferencias confirmar lo hace, con una copia de la base antes." },
  { tema: "owner", uso: ".importartodo", emoji: "📦", hace: "Hace las seis importaciones de una vez: trae a este grupo las stats, el pueblo, los antecedentes, la configuración y lo que Claudia sabe de otro, en lugar de lo de acá, y suma lo que cada uno eligió allá; de cada parte trae solo si el otro grupo tiene algo de eso. Todo o nada, con una sola copia de la base antes. Va como .importstats: la lista por privado, .importartodo <número> dice todo lo que cambiaría y .importartodo confirmar lo hace." },
];

// By command and group: the last list sent ({ quien, grupos: [{ chat, nombre, fuera }], en }), and the import shown and
// not confirmed yet ({ quien, origen, nombre, en }). In memory: a restart asks for them again.
const listas = new Map();
const pendientes = new Map();
const clave = (tipo, m) => `${tipo.cmd}|${m.chat}`;

// The ids the message comes with: whoever confirms has to be whoever was shown.
const idsDe = (m) => [m.sender, m.senderJid].filter(Boolean);
const esDe = (guardado, m, plazo) => guardado && _dep.ahora() - guardado.en <= plazo && guardado.quien.some((id) => idsDe(m).includes(id));

const minutos = () => Math.round(IMPORTAR.CONFIRMAR_MS / 60000);

// What a group has, in the words that are the same for a backup loaded into another group, is in
// lib/importar-palabras.js. What Claudia knows of a group: "lo que aprendió de 23 personas y las 12 notas del grupo".
const memoriaEnPalabras = (personasConocidas, notas) =>
  enumerar([personasConocidas && `lo que aprendió de ${personas(personasConocidas)}`, notas && (notas === 1 ? "la nota del grupo" : `las ${notas} notas del grupo`)].filter(Boolean));
// The spies who don't come, someone here having their emoji: who they are is a secret, so each one finds out in private.
const sinDisfraz = (n, { viene = "viene", vienen = "vienen" } = {}) =>
  `${n === 1 ? `1 espía de allá no ${viene}, porque acá otro tiene su disfraz` : `${n} espías de allá no ${vienen}, porque acá otros tienen sus disfraces`}: con *.espia* por privado, cada uno ve dónde quedó anotado.`;

// What each import says of what it replaces, the same in its own command and in .importartodo's.
// The stats: who's left at zero here (": 2 personas que tienen stats acá y no allá quedan en cero"), or "".
const quedanEnCero = (pierden) => (pierden ? `: ${pierden === 1 ? "1 persona que tiene stats acá y no allá queda" : `${pierden} personas que tienen stats acá y no allá quedan`} en cero` : "");
// The town: what of this group's it replaces (resumenPueblo of here), or "".
const reemplazaPueblo = (r) =>
  r.pueblo
    ? `Reemplaza al pueblo de este grupo, *${sinMenciones(r.pueblo.nombre)}*, con ${loQueTiene(r)}. `
    : r.empresas
      ? `Reemplaza ${r.empresas === 1 ? "a la empresa" : `a las ${r.empresas} empresas`} de este grupo. `
      : "";
const ANULADA = "La elección que corría acá quedó anulada, y cada coima volvió a quien la prometió.";
// The record: what of this group's it replaces (resumenAntecedentes of each), and what the blacklist does here.
const avisoAntecedentes = (alla, aca) =>
  `${hayAntecedentes(aca) ? `Reemplazan a los de este grupo: ${antecedentesEnPalabras(aca)}. ` : ""}${alla.listaNegra ? "Quien esté en la lista negra no puede entrar acá, y si ya está, sale cuando escriba. " : ""}`;
// The settings: a line for each thing that changes (cambiosDeConfig).
const lineasDeConfig = (c) =>
  [
    c.prende.length && `• Prende ${enumerar(c.prende)}`,
    c.apaga.length && `• Apaga ${enumerar(c.apaga)}`,
    c.cambia.length && `• Trae como están allá ${enumerar(c.cambia)}`,
    c.roles && `• Admins y moderadores del bot (.adminbot, .moderador): allá ${rolesEnPalabras(c.roles.alla)}, acá ${rolesEnPalabras(c.roles.aca)}`,
    c.bloqueados && `• Comandos bloqueados (.bllist): allá ${c.bloqueados.alla || "ninguno"}, acá ${c.bloqueados.aca || "ninguno"}`,
    c.apps && `• Apps de la colmena (.apps): allá ${c.apps.alla || "ninguna"}, acá ${c.apps.aca || "ninguna"}`,
  ].filter(Boolean);
// The town's switch, which stays as it is, when there it isn't the same (cambiosDeConfig's pueblo), or "".
const puebloQueQueda = (pueblo) => (pueblo === null ? "" : pueblo ? ": allá está prendido y acá no (lo prende *.pueblo on*)" : ": allá está apagado y acá no (lo apaga *.pueblo off*)");
// Claudia's memory: what of this group's it replaces or she forgets, and that the diary doesn't come (queHariaMemoria).
function avisoMemoria(q) {
  const aquiSabe = enumerar([q.personasAca && `lo que sabe de ${personas(q.personasAca)}`, q.notasAca && cuenta(q.notasAca, "nota", "notas")].filter(Boolean));
  const olvida = q.pierden ? `De ${personas(q.pierden)} que conoce acá y no allá se olvida. ` : "";
  const reemplaza = aquiSabe ? `Reemplaza a lo de este grupo: ${aquiSabe}. ${olvida}` : "";
  const diario = q.diario ? "El diario de allá (.diario) no viene: cada uno lo lee desde el día después de entrar al grupo, así que acá no se vería. " : "";
  return `${reemplaza}${diario}`;
}
// What changes from one import to the other. tienen: what the groups offered have ("los grupos que tienen stats"); lo:
// what's brought ("no pude traer las stats"); grupos(aca): the ones to offer; detalle(g): what their line says of them;
// vista(g, nombre, aca): what it would do, as said in the group, or null with nothing to bring any more, which nada
// (nombre, g, aca) says if it's there and returns something; hacer(origen, aca, nombre, client): does it, and returns
// (or resolves to) { hecho, despues, avisos, registro }: what «Listo» says it did, what goes after the copy's path,
// what else to tell the group ([{ texto, mentions }]) and the log's line.
const TIPOS = {
  importstats: {
    cmd: "importstats",
    emoji: "📊",
    tienen: "stats",
    lo: "las stats",
    grupos: gruposConStats,
    detalle: (g) => personas(g.personas),
    vista(g, nombre, aca) {
      const { traidas, pierden } = queHariaImportar(g.chat, aca);
      if (!traidas) return null;
      return `📊 Traería acá las stats de *${nombre}*: ${personas(traidas)} (${QUE_SE_TRAE}).\n\n⚠️ Reemplazan a las de este grupo${quedanEnCero(pierden)}. El resto del grupo (pueblo, banco, empresas, configuración) queda como está, y *${nombre}* conserva las suyas. El pueblo, con su banco y sus empresas, se trae aparte con *.importstatspueblo*.`;
    },
    hacer(origen, aca, nombre) {
      const { personas: n } = copiarStats(origen, aca);
      return { hecho: `traje las stats de *${nombre}* (${personas(n)})`, despues: "", avisos: [], registro: `las stats de ${origen} pasaron a ${aca} (${personas(n)})` };
    },
  },
  importstatspueblo: {
    cmd: "importstatspueblo",
    emoji: "🏘️",
    tienen: "pueblo",
    lo: "el pueblo",
    grupos: gruposConPueblo,
    detalle: (g) => `pueblo *${g.pueblo}*${g.empresas ? `, ${cuenta(g.empresas, "empresa", "empresas")}` : ""}`,
    vista(g, nombre, aca) {
      const alla = resumenPueblo(g.chat);
      if (!alla.pueblo) return null;
      const reemplaza = reemplazaPueblo(resumenPueblo(aca));
      return [
        `🏘️ Traería acá el pueblo de *${nombre}*: *${sinMenciones(alla.pueblo.nombre)}* (fundado en ${alla.pueblo.anio}), con ${loQueTiene(alla)}.`,
        `⚠️ ${reemplaza}Lo que está en juego allá y no es del pueblo (apuestas, lotería, changas, encargos y espías) termina allá, y *${nombre}* conserva su pueblo. La plata y los laburos de cada uno van aparte, con *.importstats*.`,
      ].join("\n\n");
    },
    hacer(origen, aca) {
      const { pueblo, anulada, avisos } = copiarPueblo(origen, aca);
      const despues = [
        anulada ? ANULADA : "",
        getChat(aca)?.pueblo === 1 ? "" : "Acá el pueblo está apagado: un admin lo prende con *.pueblo on*.",
      ].filter(Boolean);
      return {
        hecho: `*${sinMenciones(pueblo)}* ahora es el pueblo de acá, con su banco, sus empresas y sus elecciones`,
        despues: despues.map((l) => `\n\n${l}`).join(""),
        avisos,
        registro: `el pueblo de ${origen} (${pueblo}) pasó a ${aca}`,
      };
    },
  },
  importantecedentes: {
    cmd: "importantecedentes",
    emoji: "📋",
    tienen: "antecedentes",
    lo: "los antecedentes",
    grupos: gruposConAntecedentes,
    detalle: (g) => enumerar([g.personas && `${personas(g.personas)} con antecedentes`, g.listaNegra && `${g.listaNegra} en la lista negra`].filter(Boolean)),
    vista(g, nombre, aca) {
      const alla = resumenAntecedentes(g.chat);
      if (!hayAntecedentes(alla)) return null;
      return [`📋 Traería acá los antecedentes de *${nombre}*: ${antecedentesEnPalabras(alla)}.`, `⚠️ ${avisoAntecedentes(alla, resumenAntecedentes(aca))}*${nombre}* conserva los suyos.`].join("\n\n");
    },
    hacer(origen, aca, nombre) {
      const r = copiarAntecedentes(origen, aca);
      return { hecho: `traje los antecedentes de *${nombre}* (${antecedentesEnPalabras(r)})`, despues: "", avisos: [], registro: `los antecedentes de ${origen} pasaron a ${aca}` };
    },
  },
  importconfig: {
    cmd: "importconfig",
    emoji: "⚙️",
    tienen: "configuración",
    lo: "la configuración",
    grupos: gruposConConfig,
    detalle: (g) => `modo ${g.modo}`,
    nada: (nombre) => `⚙️ *${nombre}* tiene la misma configuración que este grupo: no hay nada que cambiar.`,
    vista(g, nombre, aca) {
      const c = cambiosDeConfig(g.chat, aca);
      if (!hayCambios(c)) return null;
      return [
        `⚙️ Traería acá la configuración de *${nombre}* (modo *${c.modo}*). Cambiaría:\n${lineasDeConfig(c).join("\n")}`,
        `⚠️ No toco si el bot anda acá (.claudia, .bc) ni el pueblo (.pueblo)${puebloQueQueda(c.pueblo)}. *${nombre}* conserva su configuración.`,
      ].join("\n\n");
    },
    async hacer(origen, aca, nombre, client) {
      const { horario, pueblo } = await copiarConfig(origen, aca, { client });
      const despues = [
        horario?.mensaje,
        pueblo === null ? "" : pueblo ? "El pueblo no lo toqué: allá está prendido y acá no (un admin lo prende con *.pueblo on*)." : "El pueblo no lo toqué: allá está apagado y acá no (un admin lo apaga con *.pueblo off*).",
      ].filter(Boolean);
      return {
        hecho: `la configuración de acá ahora es la de *${nombre}*`,
        despues: despues.map((l) => `\n\n${l}`).join(""),
        avisos: [],
        registro: `la configuración de ${origen} pasó a ${aca}`,
      };
    },
  },
  importmemoria: {
    cmd: "importmemoria",
    emoji: "🧠",
    tienen: "memoria de Claudia",
    lo: "la memoria de Claudia",
    grupos: gruposConMemoria,
    detalle: (g) => enumerar([g.personas && `sabe de ${personas(g.personas)}`, g.notas && cuenta(g.notas, "nota", "notas")].filter(Boolean)),
    vista(g, nombre, aca) {
      const q = queHariaMemoria(g.chat, aca);
      if (!q.personas && !q.notas) return null;
      return [`🧠 Traería acá lo que Claudia sabe de *${nombre}*: ${memoriaEnPalabras(q.personas, q.notas)} (.notas).`, `⚠️ ${avisoMemoria(q)}*${nombre}* conserva lo suyo.`].join("\n\n");
    },
    hacer(origen, aca, nombre) {
      const r = copiarMemoria(origen, aca);
      return { hecho: `traje lo que Claudia sabe de *${nombre}* (${memoriaEnPalabras(r.personas, r.notas)})`, despues: "", avisos: [], registro: `la memoria de Claudia de ${origen} pasó a ${aca}` };
    },
  },
  importpreferencias: {
    cmd: "importpreferencias",
    emoji: "🙋",
    tienen: "preferencias",
    lo: "las preferencias",
    grupos: gruposConPreferencias,
    detalle: (g) => `${personas(g.personas)} con preferencias`,
    // There's something there, and it's all here already, or here they chose otherwise.
    nada(nombre, g, aca) {
      if (!tienePreferencias(g.chat)) return null;
      const c = queSumariaPreferencias(g.chat, aca);
      return `🙋 No hay nada que sumar de *${nombre}*: lo que eligieron allá ya está acá, o acá eligieron otra cosa.${c.sinDisfraz ? ` ${sinDisfraz(c.sinDisfraz)}` : ""}`;
    },
    vista(g, nombre, aca) {
      const c = queSumariaPreferencias(g.chat, aca);
      if (!haySuma(c)) return null;
      return [
        `🙋 Sumaría acá lo que cada uno eligió en *${nombre}*:\n${lineasDePreferencias(c).join("\n")}`,
        `⚠️ No borra nada: lo que alguien ya eligió acá queda como está, y de allá viene solo lo que acá no eligió. ${c.sinDisfraz ? `${sinDisfraz(c.sinDisfraz)} ` : ""}*${nombre}* conserva lo suyo.`,
      ].join("\n\n");
    },
    hacer(origen, aca, nombre) {
      const c = sumarPreferencias(origen, aca);
      const despues = [
        c.sinDisfraz ? sinDisfraz(c.sinDisfraz, { viene: "vino", vienen: "vinieron" }) : "",
        c.espias && getChat(aca)?.espias !== 1 ? "El juego de espías está apagado acá: un admin lo prende con *.espias on*." : "",
      ].filter(Boolean);
      return {
        hecho: `sumé lo que cada uno eligió en *${nombre}* (${preferenciasEnPalabras(c)})`,
        despues: despues.map((l) => `\n\n${l}`).join(""),
        avisos: [],
        registro: `las preferencias de ${origen} se sumaron a ${aca}`,
      };
    },
  },
  importartodo: {
    cmd: "importartodo",
    emoji: "📦",
    tienen: "datos",
    lo: "lo de ese grupo",
    grupos: gruposConAlgo,
    detalle: (g) =>
      enumerar(
        [
          g.stats && `stats de ${personas(g.stats)}`,
          g.pueblo && `pueblo *${g.pueblo}*`,
          g.antecedentes && "antecedentes",
          g.modo && `modo ${g.modo}`,
          g.memoria && "memoria de Claudia",
          g.preferencias && `preferencias de ${personas(g.preferencias)}`,
        ].filter(Boolean),
      ),
    // There's something there, and none of it to bring: the same settings, and each one's choices here already.
    nada(nombre, g, aca) {
      if (!gruposConAlgo(aca).some((otro) => otro.chat === g.chat)) return null;
      const { sinDisfraz: n } = queTraeriaTodo(g.chat, aca);
      return `📦 No hay nada que traer de *${nombre}*: lo que tiene ya está igual acá.${n ? ` ${sinDisfraz(n)}` : ""}`;
    },
    vista(g, nombre, aca) {
      const q = queTraeriaTodo(g.chat, aca);
      if (!hayAlgo(q)) return null;
      const partes = [
        q.stats && `📊 Las stats de ${personas(q.stats.traidas)} (${QUE_SE_TRAE}), en lugar de las de acá${quedanEnCero(q.stats.pierden)}.`,
        q.pueblo && `🏘️ El pueblo *${sinMenciones(q.pueblo.alla.pueblo.nombre)}* (fundado en ${q.pueblo.alla.pueblo.anio}), con ${loQueTiene(q.pueblo.alla)}. ${reemplazaPueblo(q.pueblo.aca)}`,
        q.antecedentes && `📋 Los antecedentes: ${antecedentesEnPalabras(q.antecedentes.alla)}. ${avisoAntecedentes(q.antecedentes.alla, q.antecedentes.aca)}`,
        q.config && `⚙️ La configuración (modo *${q.config.modo}*). Cambiaría:\n${lineasDeConfig(q.config).join("\n")}`,
        q.memoria && `🧠 Lo que Claudia sabe: ${memoriaEnPalabras(q.memoria.personas, q.memoria.notas)} (.notas). ${avisoMemoria(q.memoria)}`,
        q.preferencias && `🙋 Lo que cada uno eligió, sumado sin tocar lo que eligió acá:\n${lineasDePreferencias(q.preferencias).join("\n")}`,
      ]
        .filter(Boolean)
        .map((p) => p.trim());
      const espias = q.sinDisfraz ? `${sinDisfraz(q.sinDisfraz)} ` : "";
      return [
        `📦 Traería acá todo lo de *${nombre}*:`,
        ...partes,
        `⚠️ No toco si el bot anda acá (.claudia, .bc) ni si el pueblo está prendido (.pueblo)${puebloQueQueda(q.puebloPrendido)}. ${espias}Lo que está en juego allá (apuestas, lotería, changas, encargos y sobres de espías) termina allá, y *${nombre}* conserva todo lo suyo.`,
      ].join("\n\n");
    },
    async hacer(origen, aca, nombre, client) {
      const r = await importarTodo(origen, aca, { client });
      const traidas = [
        r.stats && `las stats de ${personas(r.stats.personas)}`,
        r.pueblo && `el pueblo *${sinMenciones(r.pueblo.pueblo)}*`,
        r.antecedentes && "los antecedentes",
        r.config && "la configuración",
        r.memoria && "lo que Claudia sabe",
      ].filter(Boolean);
      const sumadas = (donde) => `sumé lo que cada uno eligió ${donde} (${preferenciasEnPalabras(r.preferencias)})`;
      const hecho = traidas.length ? `traje de *${nombre}* ${enumerar(traidas)}${r.preferencias ? `, y ${sumadas("allá")}` : ""}` : sumadas(`en *${nombre}*`);
      // The town's switch stays as it was: said if it's off here and there's a town to turn on, or there it's otherwise.
      const prendido = getChat(aca)?.pueblo === 1;
      const pueblo =
        !prendido && (r.puebloPrendido === true || r.pueblo)
          ? `Acá el pueblo sigue apagado${r.puebloPrendido === true ? " (allá está prendido)" : ""}: un admin lo prende con *.pueblo on*.`
          : prendido && r.puebloPrendido === false
            ? "Acá el pueblo sigue prendido (allá está apagado): un admin lo apaga con *.pueblo off*."
            : "";
      const despues = [
        r.horario?.mensaje,
        r.pueblo?.anulada ? ANULADA : "",
        pueblo,
        r.sinDisfraz ? sinDisfraz(r.sinDisfraz, { viene: "vino", vienen: "vinieron" }) : "",
        r.preferencias?.espias && getChat(aca)?.espias !== 1 ? "El juego de espías está apagado acá: un admin lo prende con *.espias on*." : "",
      ].filter(Boolean);
      return { hecho, despues: despues.map((l) => `\n\n${l}`).join(""), avisos: r.pueblo?.avisos || [], registro: `todo lo de ${origen} pasó a ${aca}` };
    },
  },
};

// Each group's name, by the list of the ones the bot is in (and whether it still is), asked once: a name for each
// would be one query per group. Without WhatsApp, what the bot has at hand, and nothing said of whether it's in them.
async function nombrar(client, grupos) {
  let participando = null;
  try {
    const pedida = Date.now();
    participando = await client.groupFetchAllParticipating();
    guardarVarios(client, participando, pedida);
  } catch (e) {
    console.error("[importstats] no pude pedir los grupos:", e?.message || e);
  }
  return grupos.map((g) => ({
    ...g,
    nombre: participando?.[g.chat]?.subject || client.chats?.[g.chat]?.subject || ultimaCopia(g.chat)?.subject || null,
    fuera: Boolean(participando) && !participando[g.chat],
  }));
}

const lineaDe = (tipo, g, i, ahora) => {
  const nombre = g.nombre ? `*${g.nombre}*` : g.chat;
  const fuera = g.fuera ? " (ya no estoy ahí)" : "";
  const ultimo = g.ultimo ? ` · último mensaje ${haceCuanto(mediodiaDe(g.ultimo), ahora)}` : "";
  return `${i + 1}. ${nombre}${fuera} · ${tipo.detalle(g)}${ultimo}`;
};

// viejos: the groups the bot left, instead of the ones it's in. With none it's in, the ones it left go right away.
async function listar(m, client, tipo, { viejos = false } = {}) {
  const ahora = _dep.ahora();
  const todos = tipo.grupos(m.chat);
  if (!todos.length) return client.sendText(m.chat, `${tipo.emoji} No hay otro grupo con ${tipo.tienen} para traer acá.`, m);
  const conNombre = await nombrar(client, todos);
  const dejados = conNombre.filter((g) => g.fuera);
  if (viejos && !dejados.length) return client.sendText(m.chat, `${tipo.emoji} No hay grupos con ${tipo.tienen} de los que me haya ido.`, m);
  const actuales = conNombre.filter((g) => !g.fuera);
  const grupos = viejos || !actuales.length ? dejados : actuales;
  const aca = await nombreDeGrupo(client, m.chat);
  const aparte = grupos === actuales && dejados.length ? `\n\n${dejados.length === 1 ? "Hay 1 más donde ya no estoy: te lo paso" : `Hay ${dejados.length} más donde ya no estoy: te los paso`} con *.${tipo.cmd} viejos*.` : "";
  const texto = `${tipo.emoji} *Grupos con ${tipo.tienen}*, para traer a *${aca}*:\n\n${grupos.map((g, i) => lineaDe(tipo, g, i, ahora)).join("\n")}\n\nEn el grupo, elegí uno con *.${tipo.cmd} <número>*: antes de traer nada te digo qué cambiaría.${aparte}`;
  try {
    // In private, by sendMessage: the names go as they are, an "@" and digits in one tag nobody.
    await client.sendMessage(m.senderJid || m.sender, { text: texto });
  } catch (e) {
    console.error(`[${tipo.cmd}] no pude mandar la lista por privado:`, e?.message || e);
    return client.sendText(m.chat, "No te pude mandar por privado la lista de grupos. Probá de nuevo en un rato.", m);
  }
  listas.set(clave(tipo, m), { quien: idsDe(m), grupos: grupos.map(({ chat, nombre, fuera }) => ({ chat, nombre, fuera })), en: ahora });
  const cuantos = grupos.length === 1 ? `el grupo que tiene ${tipo.tienen}` : `los ${grupos.length} grupos que tienen ${tipo.tienen}`;
  return client.sendText(m.chat, `${tipo.emoji} Te mandé por privado ${cuantos}. Elegí uno con *.${tipo.cmd} <número>*.`, m);
}

async function mostrar(m, client, numero, tipo) {
  const lista = listas.get(clave(tipo, m));
  if (!esDe(lista, m, IMPORTAR.LISTA_MS)) return client.sendText(m.chat, `${tipo.emoji} Primero pedí la lista con *.${tipo.cmd}* (te la mando por privado), y después elegí el número.`, m);
  const g = lista.grupos[numero - 1];
  if (!g) return client.sendText(m.chat, `${tipo.emoji} Ese número no está en la lista: elegí uno del 1 al ${lista.grupos.length}.`, m);
  // Named in the group without "@" and digits: sendText would tag whoever they are.
  const nombre = sinMenciones(g.nombre || g.chat);
  const vista = tipo.vista(g, nombre, m.chat);
  if (!vista) return client.sendText(m.chat, tipo.nada?.(nombre, g, m.chat) || `${tipo.emoji} *${nombre}* ya no tiene ${tipo.tienen}: no hay nada para traer.`, m);
  pendientes.set(clave(tipo, m), { quien: idsDe(m), origen: g.chat, nombre, en: _dep.ahora() });
  return client.sendText(m.chat, `${vista}\n\nAntes hago una copia de la base. Para hacerlo, confirmá en los próximos ${minutos()} minutos: *.${tipo.cmd} confirmar*`, m);
}

async function confirmar(m, client, tipo) {
  const pendiente = pendientes.get(clave(tipo, m));
  if (!esDe(pendiente, m, IMPORTAR.CONFIRMAR_MS)) return client.sendText(m.chat, `${tipo.emoji} No hay nada para confirmar: elegí primero el grupo con *.${tipo.cmd} <número>*, y confirmá dentro de los ${minutos()} minutos.`, m);
  // Taken before the copy: a second confirmar meanwhile finds nothing to do.
  pendientes.delete(clave(tipo, m));
  let respaldo;
  try {
    respaldo = await respaldarAntesDe(tipo.cmd);
  } catch (e) {
    console.error(`[${tipo.cmd}] no pude copiar la base:`, e);
    return client.sendText(m.chat, `❌ No pude hacer la copia de la base, así que no traje nada: ${e?.message || e}`, m);
  }
  let hecho;
  try {
    hecho = await tipo.hacer(pendiente.origen, m.chat, pendiente.nombre, client);
  } catch (e) {
    console.error(`[${tipo.cmd}] no pude traer ${tipo.lo}:`, e);
    return client.sendText(m.chat, `❌ No pude traer ${tipo.lo}, así que no cambió nada: ${e?.message || e}`, m);
  }
  listas.delete(clave(tipo, m));
  console.log(`${tipo.emoji} ${tipo.cmd}: ${hecho.registro}; la copia de antes es ${respaldo}`);
  await client.sendText(m.chat, `✅ Listo: ${hecho.hecho}. La copia de la base de antes quedó en ${respaldo}.${hecho.despues}`, m);
  for (const aviso of hecho.avisos) await client.sendMessage(m.chat, { text: aviso.texto, mentions: aviso.mentions });
}

plugin.run = async (m, { client, args, command }) => {
  const tipo = TIPOS[String(command || "").toLowerCase()] || TIPOS.importstats;
  const orden = String(args?.[0] || "").toLowerCase();
  if (!orden) return listar(m, client, tipo);
  if (orden === "viejos" && !args[1]) return listar(m, client, tipo, { viejos: true });
  if (orden === "confirmar") return confirmar(m, client, tipo);
  if (/^\d+$/.test(orden) && !args[1]) return mostrar(m, client, Number(orden), tipo);
  return client.sendText(m.chat, `${tipo.emoji} Va así: *.${tipo.cmd}* (te mando por privado los grupos que tienen ${tipo.tienen}), *.${tipo.cmd} viejos* (los de los que ya me fui), *.${tipo.cmd} <número>* (qué traería) y *.${tipo.cmd} confirmar* (lo hace).`, m);
};

// For the tests: as when the process starts.
export function _olvidar() {
  listas.clear();
  pendientes.clear();
}

export default plugin;
