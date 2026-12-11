// .importstats (the owner, in the group that gets them): brings here another group's people's stats, over this
// group's; lib/importar-stats.js says which ones. In three steps, like .k inactivos:
// - .importstats sends the owner, in private, the groups that have stats, numbered: the bot's other groups are none of
//   this one's business. The ones it left are there too, by their id: their stats are still in the database.
// - .importstats <número> says here what it would bring and what this group would lose, and changes nothing.
// - .importstats confirmar does it, from the same owner and within a few minutes, after a copy of the database.
import { gruposConStats, queHariaImportar, copiarStats } from "../lib/importar-stats.js";
import { respaldarAntesDe } from "../lib/backup.js";
import { guardarVarios, nombreDeGrupo, ultimaCopia } from "../lib/cache-grupos.js";
import { sinMenciones } from "../lib/menciones.js";
import { haceCuanto, mediodiaDe } from "../lib/tiempo.js";

// How long the list sent stands for picking from it, and an import shown for its confirmar.
export const IMPORTAR = { LISTA_MS: 30 * 60 * 1000, CONFIRMAR_MS: 5 * 60 * 1000 };
export const _dep = { ahora: () => Date.now() };

const plugin = {};
plugin.cmd = ["importstats"];
plugin.onlyOwner = true;
plugin.onlyGroup = true;

// By group: the last list sent ({ quien, grupos: [{ chat, nombre, fuera }], en }), and the import shown and not
// confirmed yet ({ quien, origen, nombre, en }). In memory: a restart asks for them again.
const listas = new Map();
const pendientes = new Map();

// The ids the message comes with: whoever confirms has to be whoever was shown.
const idsDe = (m) => [m.sender, m.senderJid].filter(Boolean);
const esDe = (guardado, m, plazo) => guardado && _dep.ahora() - guardado.en <= plazo && guardado.quien.some((id) => idsDe(m).includes(id));

const COMO = "Va así: *.importstats* (te mando por privado los grupos que tienen stats), *.importstats <número>* (qué traería) y *.importstats confirmar* (lo hace).";
const QUE_SE_TRAE = "mensajes, rango, UruCoins, aura, ranking del mes, rachas, laburos, inventario y cumpleaños";
const personas = (n) => `${n} ${n === 1 ? "persona" : "personas"}`;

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

const lineaDe = (g, i, ahora) => {
  const nombre = g.nombre ? `*${g.nombre}*` : g.chat;
  const fuera = g.fuera ? " (ya no estoy ahí)" : "";
  const ultimo = g.ultimo ? ` · último mensaje ${haceCuanto(mediodiaDe(g.ultimo), ahora)}` : "";
  return `${i + 1}. ${nombre}${fuera} · ${personas(g.personas)}${ultimo}`;
};

async function listar(m, client) {
  const ahora = _dep.ahora();
  const grupos = gruposConStats(m.chat);
  if (!grupos.length) return client.sendText(m.chat, "📊 No hay otro grupo con stats para traer acá.", m);
  const nombrados = await nombrar(client, grupos);
  const aca = await nombreDeGrupo(client, m.chat);
  const texto = `📊 *Grupos con stats*, para traer a *${aca}*:\n\n${nombrados.map((g, i) => lineaDe(g, i, ahora)).join("\n")}\n\nEn el grupo, elegí uno con *.importstats <número>*: antes de traer nada te digo qué cambiaría.`;
  try {
    // In private, by sendMessage: the names go as they are, an "@" and digits in one tag nobody.
    await client.sendMessage(m.senderJid || m.sender, { text: texto });
  } catch (e) {
    console.error("[importstats] no pude mandar la lista por privado:", e?.message || e);
    return client.sendText(m.chat, "No te pude mandar por privado la lista de grupos. Probá de nuevo en un rato.", m);
  }
  listas.set(m.chat, { quien: idsDe(m), grupos: nombrados.map(({ chat, nombre, fuera }) => ({ chat, nombre, fuera })), en: ahora });
  const cuantos = grupos.length === 1 ? "el grupo que tiene stats" : `los ${grupos.length} grupos que tienen stats`;
  return client.sendText(m.chat, `📊 Te mandé por privado ${cuantos}. Elegí uno con *.importstats <número>*.`, m);
}

async function mostrar(m, client, numero) {
  const lista = listas.get(m.chat);
  if (!esDe(lista, m, IMPORTAR.LISTA_MS)) return client.sendText(m.chat, "📊 Primero pedí la lista con *.importstats* (te la mando por privado), y después elegí el número.", m);
  const g = lista.grupos[numero - 1];
  if (!g) return client.sendText(m.chat, `📊 Ese número no está en la lista: elegí uno del 1 al ${lista.grupos.length}.`, m);
  // Named in the group without "@" and digits: sendText would tag whoever they are.
  const nombre = sinMenciones(g.nombre || g.chat);
  const { traidas, pierden } = queHariaImportar(g.chat, m.chat);
  if (!traidas) return client.sendText(m.chat, `📊 *${nombre}* ya no tiene stats: no hay nada para traer.`, m);
  pendientes.set(m.chat, { quien: idsDe(m), origen: g.chat, nombre, en: _dep.ahora() });
  const quedan = pierden ? `: ${pierden === 1 ? "1 persona que tiene stats acá y no allá queda" : `${pierden} personas que tienen stats acá y no allá quedan`} en cero` : "";
  const minutos = Math.round(IMPORTAR.CONFIRMAR_MS / 60000);
  return client.sendText(
    m.chat,
    `📊 Traería acá las stats de *${nombre}*: ${personas(traidas)} (${QUE_SE_TRAE}).\n\n⚠️ Reemplazan a las de este grupo${quedan}. El resto del grupo (pueblo, banco, empresas, configuración) queda como está, y *${nombre}* conserva las suyas.\n\nAntes hago una copia de la base. Para hacerlo, confirmá en los próximos ${minutos} minutos: *.importstats confirmar*`,
    m,
  );
}

async function confirmar(m, client) {
  const pendiente = pendientes.get(m.chat);
  if (!esDe(pendiente, m, IMPORTAR.CONFIRMAR_MS)) return client.sendText(m.chat, `📊 No hay nada para confirmar: elegí primero el grupo con *.importstats <número>*, y confirmá dentro de los ${Math.round(IMPORTAR.CONFIRMAR_MS / 60000)} minutos.`, m);
  // Taken before the copy: a second confirmar meanwhile finds nothing to do.
  pendientes.delete(m.chat);
  let respaldo;
  try {
    respaldo = await respaldarAntesDe("importstats");
  } catch (e) {
    console.error("[importstats] no pude copiar la base:", e);
    return client.sendText(m.chat, `❌ No pude hacer la copia de la base, así que no traje nada: ${e?.message || e}`, m);
  }
  let hecho;
  try {
    hecho = copiarStats(pendiente.origen, m.chat);
  } catch (e) {
    console.error("[importstats] no pude copiar las stats:", e);
    return client.sendText(m.chat, `❌ No pude traer las stats, así que no cambió nada: ${e?.message || e}`, m);
  }
  listas.delete(m.chat);
  console.log(`📊 importstats: las stats de ${pendiente.origen} pasaron a ${m.chat} (${personas(hecho.personas)}); la copia de antes es ${respaldo}`);
  return client.sendText(m.chat, `✅ Listo: traje las stats de *${pendiente.nombre}* (${personas(hecho.personas)}). La copia de la base de antes quedó en ${respaldo}.`, m);
}

plugin.run = async (m, { client, args }) => {
  const orden = String(args?.[0] || "").toLowerCase();
  if (!orden) return listar(m, client);
  if (orden === "confirmar") return confirmar(m, client);
  if (/^\d+$/.test(orden) && !args[1]) return mostrar(m, client, Number(orden));
  return client.sendText(m.chat, `📊 ${COMO}`, m);
};

// For the tests: as when the process starts.
export function _olvidar() {
  listas.clear();
  pendientes.clear();
}

export default plugin;
