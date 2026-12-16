import fs from "fs";
import { downloadContentFromMessage } from "@whiskeysockets/baileys";
import { respaldarAntesDe, tamano } from "../lib/backup.js";
import { enviarBackup, quienPuede } from "../lib/backup-grupo.js";
import { guardarVarios, metadataAlDia } from "../lib/cache-grupos.js";
import { devolverLoQueEstaEnJuego } from "../lib/cierre.js";
import { sacarHorario } from "../lib/importar-grupo.js";
import { sinMenciones } from "../lib/menciones.js";
import { ArchivoInvalido, RESTAURAR, enMedioDeAlgo, guardarRecibido, leerAparte, queTrae, restaurar } from "../lib/restaurar-grupo.js";
import { fechaYHora, haceCuanto } from "../lib/tiempo.js";

// .restaurargrupo: a group's backup (.backupgrupo), loaded back over what the bot keeps of that group
// (lib/restaurar-grupo.js). By private, where the file came: it has something of everyone in the group.
//   Replying to the file (or with the file itself): reads it and says what it is and what loading it would do.
//   .restaurargrupo confirmar: loads it. First whoever asked gets a backup of the group as it is now.
//   .restaurargrupo cancelar: forgets the file that was read.
// Like the backup, it's the group's creator's, by what WhatsApp says of the group, and with the creator gone, any of
// its admins' (quienPuede): asked of WhatsApp when the file is read and again when it's loaded. The bot's owner isn't
// asked, and can't load one for being the owner. Which group is the file's own to say, and no other: it's loaded where
// it was made.
// The file is anyone's (whoever makes a group with the bot in it can hand one in), so it's read apart and nothing in
// it is taken on its word (lib/leer-backup.js), and the brakes below are the bot's own, the same for everyone: a file
// read at a time, a few an hour each, and a group loaded a few times a day.
const plugin = {};
plugin.cmd = ["restaurargrupo"];

export const RESTAURAR_GRUPO = {
  CONFIRMAR_MS: 5 * 60 * 1000, // how long a file that was read waits to be confirmed
  ESPERANDO: 5, // files waiting to be confirmed, in the whole bot: past that, the one that waited longest goes
  LECTURAS: 6, // files one person has read
  LECTURAS_MS: 60 * 60 * 1000, // in this long
  CARGAS: 3, // backups loaded over one group
  CARGAS_MS: 24 * 60 * 60 * 1000, // in this long
};

// Where a document comes down from: { mediaKey, directPath, host }. The message is whoever sent it's to write, a quoted
// one all of it, and Baileys fetches from whatever host its `url` names (downloadContentFromMessage, Utils/
// messages-media.js): a made-up one had the bot asking any address for a file, one inside the network it's on
// included. So only a path on one of WhatsApp's hosts, and with none named, Baileys' own.
export function deDonde(documento) {
  const { mediaKey, directPath, url } = documento || {};
  if (typeof directPath !== "string" || !directPath.startsWith("/")) throw new Error("el documento no dice de dónde bajarlo");
  let host;
  try {
    const { protocol, hostname, port, username, password } = new URL(url);
    if (protocol === "https:" && !port && !username && !password && /^(?:[a-z0-9-]+\.)+whatsapp\.net$/.test(hostname) && hostname !== "a.whatsapp.net") host = hostname;
  } catch {}
  return { mediaKey, directPath, host };
}

// The clock, and a document's bytes as they come down, a piece at a time (never the whole file in memory): swappable
// by the tests.
export const _dep = {
  ahora: () => Date.now(),
  bajar(documento) {
    const { host, ...medio } = deDonde(documento);
    return downloadContentFromMessage(medio, "document", { host });
  },
};

const COMO = "🗄️ Va así: por privado, respondé con *.restaurargrupo* al archivo que te mandé con .backupgrupo (o mandámelo con eso escrito). Te digo qué trae y qué pasaría, y recién lo cargo con *.restaurargrupo confirmar*.";
const POR_PRIVADO = "🗄️ Eso va por privado: el archivo tiene datos de toda la gente del grupo. Escribime ahí y respondé con *.restaurargrupo* al archivo del backup.";
const SOLO_CREADOR = "🗄️ El backup de ese grupo lo carga quien lo creó.";
const SOLO_ADMINS = "🗄️ El backup de ese grupo lo carga cualquiera de sus admins de WhatsApp.";
const SIN_GRUPO = "🗄️ Ese backup es de un grupo en el que no estoy, o WhatsApp no me contestó por él. Un backup se carga en el grupo del que se hizo, y tengo que estar ahí: si estoy, probá de nuevo en un rato.";
const NINGUNO = "🗄️ No estoy en ningún grupo que hayas creado. El backup de un grupo lo carga quien lo creó o, si ya no está en el grupo, cualquiera de sus admins de WhatsApp.";
const SIN_GRUPOS = "❌ No pude pedirle a WhatsApp los grupos en los que estoy. Probá de nuevo en un rato.";
const minutos = () => Math.round(RESTAURAR_GRUPO.CONFIRMAR_MS / 60000);
const nada = () => `🗄️ No hay nada para confirmar: respondé con *.restaurargrupo* al archivo del backup, y confirmá dentro de los ${minutos()} minutos.`;

// The file each person had read and may confirm: sender → { archivo, chat, info, en }. One each: reading another
// forgets the one before.
const esperando = new Map();
// What's being read and what's being loaded: one of each at a time, in the whole bot.
let leyendo = false;
let cargando = false;
// When each person read a file, and when each group had one loaded: key → [times].
const lecturas = new Map();
const cargas = new Map();

// How many times `clave` did it in the last `ms`. Whatever is older than that is forgotten, of everyone.
function recientes(veces, clave, ms, ahora) {
  for (const [de, cuando] of veces) {
    const quedan = cuando.filter((t) => ahora - t < ms);
    if (quedan.length) veces.set(de, quedan);
    else veces.delete(de);
  }
  return veces.get(clave)?.length || 0;
}
const anotar = (veces, clave, ahora) => veces.set(clave, [...(veces.get(clave) || []), ahora]);

function olvidar(quien) {
  const espera = esperando.get(quien);
  if (!espera) return false;
  esperando.delete(quien);
  fs.rmSync(espera.archivo, { force: true });
  return true;
}
// The files nobody confirmed in time go, and so do the ones that waited longest when there are too many: each is a
// copy of a group on the disk.
function barrerEsperas(ahora) {
  for (const [quien, espera] of esperando) if (ahora - espera.en > RESTAURAR_GRUPO.CONFIRMAR_MS) olvidar(quien);
  while (esperando.size > RESTAURAR_GRUPO.ESPERANDO) olvidar(esperando.keys().next().value);
}

const cuantos = (n, uno, varios) => `${n.toLocaleString("es-UY")} ${n === 1 ? uno : varios}`;
// As the message brings them (quienPuede).
const quienEs = (m) => ({ lid: m.sender, jid: m.senderJid || null });

// Whether whoever wrote may load a backup in some group the bot is in, asked of WhatsApp: null if it doesn't answer.
// Before bringing a file down: someone who can't has nothing to load, and the bot would be fetching and reading up to
// RESTAURAR.MAX_BYTES for whoever writes to it.
async function tieneAlgunGrupo(m, client) {
  let todos = null;
  try {
    const pedida = _dep.ahora();
    todos = await client.groupFetchAllParticipating();
    guardarVarios(client, todos, pedida);
  } catch (e) {
    console.error("[restaurargrupo] no pude pedir los grupos:", e?.message || e);
  }
  if (!todos) return null;
  return Object.values(todos).some((grupo) => quienPuede(grupo?.participants, quienEs(m), client).puede);
}

// Whether whoever wrote may load a backup of the group, by what WhatsApp says of it right now and never by the list
// the bot had at hand: { participantes, nombre }, or { error, pasajero }, what to answer them and whether trying again
// may go otherwise.
async function permiso(m, client, chat) {
  const metadata = await metadataAlDia(client, chat, { ahora: _dep.ahora() });
  if (!metadata?.participants?.length) return { error: SIN_GRUPO, pasajero: true };
  const { puede, hayCreador } = quienPuede(metadata.participants, quienEs(m), client);
  if (!puede) return { error: hayCreador ? SOLO_CREADOR : SOLO_ADMINS, pasajero: false };
  return { participantes: metadata.participants, nombre: metadata.subject || "" };
}

// What a file that was read brings and what loading it would do, for whoever asked.
function vistaPrevia(nombre, { info, afuera }, trae, ahora) {
  const fuera = Object.entries(afuera).sort((a, b) => b[1] - a[1]);
  const lineas = [
    `🗄️ *Backup de ${sinMenciones(nombre) || info.grupo}*`,
    `Es del ${fechaYHora(info.fecha)} (${haceCuanto(info.fecha, ahora)}), hecho con la versión ${info.version}.`,
    "",
    `Trae ${cuantos(trae.datos, "dato", "datos")} del grupo, lo de ${cuantos(trae.personas, "persona", "personas")} y ${cuantos(trae.stickers, "sticker", "stickers")}.`,
  ];
  if (fuera.length) {
    const total = fuera.reduce((n, [, suyas]) => n + suyas, 0);
    const donde = fuera
      .slice(0, 4)
      .map(([tabla, suyas]) => `${tabla}: ${suyas}`)
      .join(", ");
    lineas.push(`⚠️ Dejé afuera ${cuantos(total, "fila que no es como las que guardo yo", "filas que no son como las que guardo yo")} (${donde}${fuera.length > 4 ? "…" : ""}): eso no se carga.`);
  }
  lineas.push(
    "",
    "Si lo cargo, *todo lo que guardo hoy de ese grupo se reemplaza por lo del archivo*: las monedas, el pueblo, los rangos, las advertencias, la configuración, lo que sé de cada uno y los stickers quedan como estaban ese día, y lo que pasó desde entonces se pierde. Antes te mando un backup de cómo está ahora, por si querés volver.",
    "",
    "Queda como está: si estoy prendida o apagada en el grupo, lo que el dueño del bot configuró ahí y quiénes pidieron ser espías. Los recordatorios que ya pasaron no salen.",
    "",
    `Para cargarlo, mandame *.restaurargrupo confirmar* en los próximos ${minutos()} minutos. Con *.restaurargrupo cancelar* lo descarto.`,
  );
  return lineas.join("\n");
}

async function leer(m, client, responder) {
  const conArchivo = [m.quoted, m].find((x) => x?.mediaType === "documentMessage");
  const documento = conArchivo?.mediaMessage?.documentMessage;
  if (!documento) return responder(COMO);
  // What the message says the file weighs is whatever its sender wrote, so it's only a way to say no sooner: the cap is
  // kept while the file comes down (guardarRecibido).
  if (Number(documento.fileLength) > RESTAURAR.MAX_BYTES) return responder(`🗄️ Ese archivo pesa ${tamano(Number(documento.fileLength))} y leo backups de hasta ${tamano(RESTAURAR.MAX_BYTES)}.`);
  const ahora = _dep.ahora();
  if (recientes(lecturas, m.sender, RESTAURAR_GRUPO.LECTURAS_MS, ahora) >= RESTAURAR_GRUPO.LECTURAS) return responder("🗄️ Ya leí varios archivos tuyos en la última hora. Probá de nuevo más tarde.");
  if (leyendo) return responder("🗄️ Estoy leyendo otro backup. Probá de nuevo en un momento.");
  leyendo = true;
  let leido;
  try {
    anotar(lecturas, m.sender, ahora);
    olvidar(m.sender);
    const alguno = await tieneAlgunGrupo(m, client);
    if (!alguno) return await responder(alguno === null ? SIN_GRUPOS : NINGUNO);
    let recibido = null;
    try {
      recibido = await guardarRecibido(await _dep.bajar(documento));
    } catch (e) {
      if (e instanceof ArchivoInvalido) throw e;
      // WhatsApp keeps a file for a while: one sent long ago may not be there to bring down any more.
      console.error("[restaurargrupo] no pude bajar el archivo de", m.sender, e?.message || e);
      return await responder("❌ No pude bajar ese archivo. Si hace mucho que te lo mandé, reenviámelo y respondé al reenviado.");
    }
    leido = await leerAparte(recibido);
  } catch (e) {
    if (e instanceof ArchivoInvalido) return responder(`🗄️ No puedo cargar ese archivo: ${e.motivo}.`);
    console.error("[restaurargrupo] no pude leer el archivo de", m.sender, e);
    return responder("❌ No pude leer ese archivo. Probá de nuevo en un rato.");
  } finally {
    leyendo = false;
  }
  try {
    const chat = leido.info.grupo;
    const suyo = await permiso(m, client, chat);
    if (suyo.error) return await responder(suyo.error);
    // Waiting only once they were told what it is: nothing is confirmed that wasn't seen.
    const enviado = await responder(vistaPrevia(suyo.nombre || leido.info.nombre, leido, queTrae(leido.archivo), ahora));
    olvidar(m.sender);
    esperando.set(m.sender, { archivo: leido.archivo, chat, info: leido.info, en: _dep.ahora() });
    leido = null;
    barrerEsperas(_dep.ahora());
    return enviado;
  } finally {
    if (leido) fs.rmSync(leido.archivo, { force: true });
  }
}

// The tables whose rows people call by their number, as they're told.
const CON_NUMERO = { mercados: "apuestas", banco_remates: "remates", changas: "changas", memoria_grupo: "notas", tienda_avisos: "avisos", empresas: "empresas" };

async function confirmar(m, client, responder) {
  const espera = esperando.get(m.sender);
  const ahora = _dep.ahora();
  if (!espera) return responder(nada());
  const { archivo, chat, info } = espera;
  if (cargando) return responder("🗄️ Estoy cargando otro backup. Probá de nuevo en un momento.");
  if (enMedioDeAlgo(chat)) return responder("🗄️ Justo estoy en medio de algo en ese grupo. Probá de nuevo en un minuto.");
  if (recientes(cargas, chat, RESTAURAR_GRUPO.CARGAS_MS, ahora) >= RESTAURAR_GRUPO.CARGAS) return responder(`🗄️ Ese grupo ya tuvo ${RESTAURAR_GRUPO.CARGAS} backups cargados en las últimas 24 horas. Probá de nuevo más adelante.`);
  // Taken before anything is waited for: a second confirmar meanwhile finds nothing. It goes back to wait if it wasn't
  // loaded and it still could be.
  esperando.delete(m.sender);
  cargando = true;
  let sigue = true;
  // What's in play there goes back before anything else: it was charged up front, and the balances are about to be
  // the file's.
  const devuelto = { apuestas: 0, monedas: 0 };
  const devolver = () => {
    const d = devolverLoQueEstaEnJuego(chat);
    devuelto.apuestas += d.apuestas;
    devuelto.monedas += d.monedas;
  };
  const devolvi = () => `devolví ${cuantos(devuelto.apuestas, "apuesta", "apuestas")} (${devuelto.monedas} UruCoins)`;
  // What to answer when it didn't get loaded after all. If something in play had gone back by then, the group is
  // told why its games went.
  const noCargue = async (texto) => {
    if (!devuelto.apuestas) return responder(texto);
    try {
      await client.sendText(chat, `♻️ Cancelé lo que estaba en juego acá y ${devolvi()}: iba a cargar un backup de este grupo, y al final no lo cargué.`);
    } catch (e) {
      console.error("[restaurargrupo] no pude avisar en", chat, e?.message || e);
    }
    return responder(`${texto}\n\nLo que estaba en juego en el grupo ya lo había cancelado: ${devolvi()}.`);
  };
  try {
    const suyo = await permiso(m, client, chat);
    if (suyo.error) {
      sigue = suyo.pasajero;
      return await responder(suyo.error);
    }
    const grupo = sinMenciones(suyo.nombre || info.nombre) || chat;
    devolver();
    try {
      await enviarBackup(client, m.chat, chat, { nombre: suyo.nombre, pidio: m.sender, ahora: _dep.ahora(), deAntes: true });
    } catch (e) {
      console.error("[restaurargrupo] no pude mandar el backup de antes de", chat, e);
      return await noCargue("❌ No pude mandarte el backup de cómo está el grupo ahora, así que no cargué nada. Probá de nuevo en un rato.");
    }
    let respaldo = "";
    try {
      // And the whole database's, which stays with whoever hosts the bot: what's loaded is someone else's file.
      respaldo = await respaldarAntesDe("restaurargrupo");
    } catch (e) {
      console.error("[restaurargrupo] no pude copiar la base:", e);
      return await noCargue("❌ No pude hacer la copia de la base de antes, así que no cargué nada. Probá de nuevo en un rato.");
    }
    // From here on nothing is waited for until it's loaded. Whatever started meanwhile goes back too.
    if (enMedioDeAlgo(chat)) return await noCargue("🗄️ Justo estoy en medio de algo en ese grupo, así que no cargué nada. Probá de nuevo en un minuto.");
    devolver();
    let hecho;
    try {
      hecho = restaurar(chat, archivo, { participantes: suyo.participantes, ahora: _dep.ahora(), client });
    } catch (e) {
      // It won't load the next time either, and it counts: the group's copy and the database's were made for it.
      sigue = false;
      anotar(cargas, chat, ahora);
      console.error("[restaurargrupo] no pude cargar el backup de", chat, e);
      return await noCargue("❌ No pude cargar ese backup, así que no cambió nada.");
    }
    sigue = false;
    anotar(cargas, chat, ahora);
    console.log(`🗄️ restaurargrupo: ${chat} quedó como estaba el ${fechaYHora(info.fecha)}, a pedido de ${m.sender}; la copia de la base de antes es ${respaldo}`);
    const horario = hecho.quitarHorario ? await sacarHorario(chat, client) : null;
    const conNumero = hecho.numeros.filter((tabla) => tabla in CON_NUMERO).map((tabla) => CON_NUMERO[tabla]);
    // For the group and for whoever asked.
    const paraTodos = [
      devuelto.apuestas ? `Cancelé lo que estaba en juego y ${devolvi()} antes de cargarlo.` : "",
      conNumero.length ? `Cambiaron los números de ${conNumero.join(", ")}: fijate en sus listas antes de usar uno de memoria.` : "",
    ].filter(Boolean);
    const paraQuienPidio = [hecho.apagada ? "Sigo apagada en ese grupo: con .claudia on vuelvo, y los plazos siguen desde donde estaban." : "", horario && !horario.ok ? horario.mensaje : ""].filter(Boolean);
    const cuando = `el ${fechaYHora(info.fecha)} (${haceCuanto(info.fecha, ahora)})`;
    try {
      // Dropped on its way if the bot is off or silent there (lib/envios.js).
      const aviso = [`♻️ Cargué un backup de este grupo, a pedido de @${m.sender.split("@")[0]}: todo lo que guardo de acá quedó como estaba ${cuando}. Lo que pasó desde entonces no está.`, ...paraTodos].join("\n\n");
      await client.sendText(chat, aviso, null, { mentions: [m.sender] });
    } catch (e) {
      console.error("[restaurargrupo] no pude avisar en", chat, e?.message || e);
    }
    return await responder([`✅ Listo: *${grupo}* quedó como estaba ${cuando}. Arriba te dejé el backup de cómo estaba hasta recién.`, ...paraTodos, ...paraQuienPidio].join("\n\n"));
  } finally {
    cargando = false;
    // Unless they read another one meanwhile: that's the one that waits.
    if (sigue && !esperando.has(m.sender)) esperando.set(m.sender, espera);
    else fs.rmSync(archivo, { force: true });
  }
}

plugin.run = async (m, { client, args }) => {
  const responder = (texto) => client.sendText(m.chat, texto, m);
  if (m.isGroup) return responder(POR_PRIVADO);
  barrerEsperas(_dep.ahora());
  const orden = String(args?.[0] || "").toLowerCase();
  if (orden === "confirmar" && !args[1]) return confirmar(m, client, responder);
  if (orden === "cancelar" && !args[1]) return responder(olvidar(m.sender) ? "🗄️ Listo, descarté ese archivo: no cargué nada." : "🗄️ No tenía ningún archivo tuyo esperando.");
  if (orden) return responder(COMO);
  return leer(m, client, responder);
};

// For the tests: as when the process starts.
export function _olvidar() {
  for (const quien of [...esperando.keys()]) olvidar(quien);
  leyendo = false;
  cargando = false;
  lecturas.clear();
  cargas.clear();
}

export default plugin;
