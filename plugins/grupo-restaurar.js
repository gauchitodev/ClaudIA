import fs from "fs";
import { downloadContentFromMessage } from "#core/whatsapp/baileys";
import { getChat } from "../database-functions.js";
import { respaldarAntesDe, tamano } from "../lib/backup.js";
import { enviarBackup, quienPuede } from "../lib/backup-grupo.js";
import { guardarVarios, metadataAlDia } from "../lib/cache-grupos.js";
import { devolverLoQueEstaEnJuego } from "../lib/cierre.js";
import { hayAntecedentes, sacarHorario } from "../lib/importar-grupo.js";
import { QUE_SE_TRAE, antecedentesEnPalabras, cuenta, enumerar, lineasDePreferencias, loQueTiene, personas, preferenciasEnPalabras, rolesEnPalabras } from "../lib/importar-palabras.js";
import { sinMenciones } from "../lib/menciones.js";
import { NadaQueTraer, hayAlgoQueTraer, queTraeriaEnOtro, restaurarEnOtro } from "../lib/restaurar-en-otro.js";
import { ArchivoInvalido, RESTAURAR, enMedioDeAlgo, guardarRecibido, leerAparte, queTrae, restaurar } from "../lib/restaurar-grupo.js";
import { fechaYHora, haceCuanto } from "../lib/tiempo.js";

// .restaurargrupo: a group's backup (.backupgrupo), loaded back over what the bot keeps of that group
// (lib/restaurar-grupo.js), or into another group of whoever asks (lib/restaurar-en-otro.js). By private, where the
// file came: it has something of everyone in the group.
//   Replying to the file (or with the file itself): reads it and says what it is and what loading it would do.
//   .restaurargrupo en: the groups it can be loaded into, numbered, the file's own first.
//   .restaurargrupo en <número>: what loading it into that one would do. Into the file's own group everything comes
//     back; into another one, what moving a group brings (what .importartodo moves between two groups).
//   .restaurargrupo confirmar: loads it where it was last shown for. First whoever asked gets a backup of that group
//     as it is now.
//   .restaurargrupo cancelar: forgets the file that was read.
// Like the backup, it's the group's creator's, by what WhatsApp says of the group, and with the creator gone, any of
// its admins' (quienPuede): asked of WhatsApp when the file is read, when a group is chosen and again when it's
// loaded, always of the group it's loaded into. The bot's owner isn't asked, and can't load one for being the owner.
// A file of a group that isn't theirs, or that the bot isn't in, is theirs to load into a group that is: what a file
// says it's of is whatever its maker wrote, and what goes into a group is for whoever runs it to say.
// The file is anyone's (whoever makes a group with the bot in it can hand one in), so it's read apart and nothing in
// it is taken on its word (lib/leer-backup.js), and the brakes below are the bot's own, the same for everyone: a file
// read at a time, a few an hour each, shown for a group a few times, and a group loaded a few times a day.
const plugin = {};
plugin.cmd = ["restaurargrupo"];
// By private, as .backupgrupo: it isn't the bot's owner's to close for whoever runs a group (handle-message.js).
plugin.deQuienManejaUnGrupo = true;
plugin.menu = { tema: "admins", uso: ".restaurargrupo", emoji: "♻️", hace: "De quien puede pedir el backup, y por privado: respondiendo con esto al archivo de .backupgrupo, te dice qué trae y, con .restaurargrupo confirmar, deja todo lo del grupo como estaba ese día. Con .restaurargrupo en lo carga en otro grupo tuyo, al que pasa lo que se muda de un grupo a otro. Antes te manda un backup de cómo está ahora el grupo en el que lo carga." };

export const RESTAURAR_GRUPO = {
  CONFIRMAR_MS: 5 * 60 * 1000, // how long a file that was read waits to be confirmed
  ESPERANDO: 5, // files waiting to be confirmed, in the whole bot: past that, the one that waited longest goes
  LECTURAS: 6, // files one person has read
  LECTURAS_MS: 60 * 60 * 1000, // in this long
  VISTAS: 12, // times a file that was read is shown for a group it was chosen for: each asks WhatsApp and reads it
  CARGAS: 3, // backups loaded into one group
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

const COMO =
  "🗄️ Va así: por privado, respondé con *.restaurargrupo* al archivo que te mandé con .backupgrupo (o mandámelo con eso escrito). Te digo qué trae y qué pasaría, y recién lo cargo con *.restaurargrupo confirmar*. Para cargarlo en otro grupo tuyo, *.restaurargrupo en* te los lista.";
const POR_PRIVADO = "🗄️ Eso va por privado: el archivo tiene datos de toda la gente del grupo. Escribime ahí y respondé con *.restaurargrupo* al archivo del backup.";
// Why a backup isn't loaded into a group for whoever asks, by what permiso found. Said of the file's own group, alone…
const EN_EL_SUYO = {
  sinGrupo: "🗄️ Ese backup es de un grupo en el que no estoy, o WhatsApp no me contestó por él: si estoy, probá de nuevo en un rato.",
  soloCreador: "🗄️ El backup de ese grupo lo carga quien lo creó.",
  soloAdmins: "🗄️ El backup de ese grupo lo carga cualquiera de sus admins de WhatsApp.",
};
// …of the file's own group when there are others to load it into, before they're listed…
const EN_EL_SUYO_NO = {
  sinGrupo: "Es de un grupo en el que no estoy, o WhatsApp no me contestó por él.",
  soloCreador: "En su grupo lo carga quien lo creó.",
  soloAdmins: "En su grupo lo carga cualquiera de sus admins de WhatsApp.",
};
// …and of another one, chosen from the list.
const EN_OTRO = {
  sinGrupo: "🗄️ No estoy en ese grupo, o WhatsApp no me contestó por él: si estoy, probá de nuevo en un rato.",
  soloCreador: "🗄️ En ese grupo, un backup lo carga quien lo creó.",
  soloAdmins: "🗄️ En ese grupo, un backup lo carga cualquiera de sus admins de WhatsApp.",
};
const NINGUNO = "🗄️ No estoy en ningún grupo que hayas creado. El backup de un grupo lo carga quien lo creó o, si ya no está en el grupo, cualquiera de sus admins de WhatsApp.";
const SIN_GRUPOS = "❌ No pude pedirle a WhatsApp los grupos en los que estoy. Probá de nuevo en un rato.";
const QUE_SE_MUDA = "las stats, el pueblo, los antecedentes, la configuración, lo que sé y lo que cada uno eligió";
const minutos = () => Math.round(RESTAURAR_GRUPO.CONFIRMAR_MS / 60000);
const nada = () => `🗄️ No hay nada para confirmar: respondé con *.restaurargrupo* al archivo del backup, y confirmá dentro de los ${minutos()} minutos.`;
const SIN_ARCHIVO = "🗄️ No tengo ningún archivo tuyo esperando: respondé con *.restaurargrupo* al archivo del backup, y después elegí el grupo.";
const SIN_DESTINO = "🗄️ Decime primero en qué grupo lo cargo: *.restaurargrupo en* te los lista, y con *.restaurargrupo en <número>* te digo qué pasaría.";

// The file each person had read and may confirm: sender → { archivo, chat, info, afuera, grupos, destino, vistas, en }.
// chat: the group the file says it's of. grupos: the ones whoever read it may load a backup into, as WhatsApp said
// when it was read ([{ chat, nombre }], the file's own first), which is what a number picks from. destino: the one it
// was last shown for, which is where confirmar loads it, or null when it wasn't shown for any. One file each: reading
// another forgets the one before.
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

// A file that waits is dated by when it was last shown: whatever clears the folder of what a bot that went down left
// in it goes by that date (barrer, lib/backup-grupo.js), and a file shown again and again waits longer than it lets
// one be.
function tocar(archivo, ahora) {
  try {
    fs.utimesSync(archivo, new Date(ahora), new Date(ahora));
  } catch {}
}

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
// A group's name as it's told: without what sendText would turn into a mention (a group can be called "@59899…").
const nombrar = (nombre, chat) => sinMenciones(nombre || "") || chat;

// The groups the bot is in where whoever wrote may load a backup, asked of WhatsApp: [{ chat, nombre }], or null if it
// doesn't answer. Before bringing a file down: someone who can't in any has nothing to load, and the bot would be
// fetching and reading up to RESTAURAR.MAX_BYTES for whoever writes to it.
async function gruposDe(m, client) {
  let todos = null;
  try {
    const pedida = _dep.ahora();
    todos = await client.groupFetchAllParticipating();
    guardarVarios(client, todos, pedida);
  } catch (e) {
    console.error("[restaurargrupo] no pude pedir los grupos:", e?.message || e);
  }
  if (!todos) return null;
  return Object.entries(todos)
    .filter(([, grupo]) => quienPuede(grupo?.participants, quienEs(m), client).puede)
    .map(([chat, grupo]) => ({ chat, nombre: nombrar(grupo?.subject, chat) }));
}
// Groups in the order they're listed and picked by number: by their names.
const enOrden = (grupos) => [...grupos].sort((a, b) => a.nombre.localeCompare(b.nombre, "es") || a.chat.localeCompare(b.chat));

// Whether whoever wrote may load a backup into the group, by what WhatsApp says of it right now and never by the list
// the bot had at hand: { participantes, nombre }, or { motivo, pasajero }, why not (EN_EL_SUYO's keys) and whether
// trying again may go otherwise.
async function permiso(m, client, chat) {
  const metadata = await metadataAlDia(client, chat, { ahora: _dep.ahora() });
  if (!metadata?.participants?.length) return { motivo: "sinGrupo", pasajero: true };
  const { puede, hayCreador } = quienPuede(metadata.participants, quienEs(m), client);
  if (!puede) return { motivo: hayCreador ? "soloCreador" : "soloAdmins", pasajero: false };
  return { participantes: metadata.participants, nombre: metadata.subject || "" };
}

// ---------- what's told before it's loaded ----------

// What a file that was read is and brings, whatever is done with it: the lines every preview starts with.
function encabezado(titulo, { info, afuera }, trae, ahora) {
  const fuera = Object.entries(afuera).sort((a, b) => b[1] - a[1]);
  const lineas = [
    `🗄️ *${titulo}*`,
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
  return lineas;
}
const comoConfirmar = () => `Para cargarlo, mandame *.restaurargrupo confirmar* en los próximos ${minutos()} minutos. Con *.restaurargrupo cancelar* lo descarto.`;

// What loading it over its own group would do. otros: whether there are other groups it can be loaded into.
function vistaPrevia(nombre, leido, trae, ahora, { otros = false } = {}) {
  return [
    ...encabezado(`Backup de ${nombrar(nombre, leido.info.grupo)}`, leido, trae, ahora),
    "",
    "Si lo cargo, *todo lo que guardo hoy de ese grupo se reemplaza por lo del archivo*: las monedas, el pueblo, los rangos, las advertencias, la configuración, lo que sé de cada uno y los stickers quedan como estaban ese día, y lo que pasó desde entonces se pierde. Antes te mando un backup de cómo está ahora, por si querés volver.",
    "",
    "Queda como está: si estoy prendida o apagada en el grupo, lo que el dueño del bot configuró ahí y quiénes pidieron ser espías. Los recordatorios que ya pasaron no salen.",
    "",
    comoConfirmar(),
    ...(otros ? ["", "También lo podés cargar en otro grupo tuyo, donde entra lo que se muda de un grupo a otro y no todo: *.restaurargrupo en* te los lista."] : []),
  ].join("\n");
}

// The groups a file that was read can be loaded into, numbered as *.restaurargrupo en <número>* picks them.
const numerados = (espera) => espera.grupos.map((g, i) => `${i + 1}. *${g.nombre}*${g.chat === espera.chat ? " (el del backup)" : ""}`);
function listaDeGrupos(espera) {
  const elSuyo = espera.grupos.some((g) => g.chat === espera.chat);
  return [
    "🗄️ Ese backup lo podés cargar en:",
    ...numerados(espera),
    "",
    `${elSuyo ? "En el grupo del backup vuelve todo como estaba. En otro" : "En otro grupo"} entra lo que se muda de un grupo a otro: ${QUE_SE_MUDA}. Elegí con *.restaurargrupo en <número>* y te digo qué pasaría.`,
  ].join("\n");
}
// What's said of a file whose own group it can't be loaded into for whoever asked, with others it can.
function vistaSinElSuyo(leido, trae, ahora, espera, motivo) {
  return [
    ...encabezado(`Backup de ${nombrar(leido.info.nombre, leido.info.grupo)}`, leido, trae, ahora),
    "",
    `${EN_EL_SUYO_NO[motivo]} Lo podés cargar en:`,
    ...numerados(espera),
    "",
    `En otro grupo no vuelve todo: entra lo que se muda de un grupo a otro (${QUE_SE_MUDA}). Elegí con *.restaurargrupo en <número>* en los próximos ${minutos()} minutos y te digo qué pasaría. Con *.restaurargrupo cancelar* lo descarto.`,
  ].join("\n");
}

// What each part says of what it replaces in the group it goes into, as .importartodo says it of its own
// (plugins/owner-importstats.js), told here in private: the group is "ese grupo", and what comes is the backup's.
const quedanEnCero = (pierden) => (pierden ? `: ${pierden === 1 ? "1 persona que tiene stats ahí y no en el backup queda" : `${pierden} personas que tienen stats ahí y no en el backup quedan`} en cero` : "");
const reemplazaPueblo = (r) =>
  r.pueblo ? `Reemplaza al pueblo de ese grupo, *${sinMenciones(r.pueblo.nombre)}*, con ${loQueTiene(r)}.` : r.empresas ? `Reemplaza ${r.empresas === 1 ? "a la empresa" : `a las ${r.empresas} empresas`} de ese grupo.` : "";
const avisoAntecedentes = (alla, aca) =>
  [hayAntecedentes(aca) ? `Reemplazan a los de ese grupo: ${antecedentesEnPalabras(aca)}.` : "", alla.listaNegra ? "Quien esté en la lista negra no puede entrar ahí, y si ya está, sale cuando escriba." : ""].filter(Boolean).join(" ");
const lineasDeConfig = (c) =>
  [
    c.prende.length && `• Prende ${enumerar(c.prende)}`,
    c.apaga.length && `• Apaga ${enumerar(c.apaga)}`,
    c.cambia.length && `• Trae como están en el backup ${enumerar(c.cambia)}`,
    c.roles && `• Admins y moderadores del bot (.adminbot, .moderador): en el backup ${rolesEnPalabras(c.roles.alla)}, en ese grupo ${rolesEnPalabras(c.roles.aca)}`,
    c.apps && `• Apps de la colmena (.apps): en el backup ${c.apps.alla || "ninguna"}, en ese grupo ${c.apps.aca || "ninguna"}`,
  ].filter(Boolean);
const puebloQueQueda = (pueblo) => (pueblo === null ? "" : pueblo ? " (en el backup está prendido y ahí no: lo prende *.pueblo on*)" : " (en el backup está apagado y ahí no: lo apaga *.pueblo off*)");
const memoriaEnPalabras = (conocidas, notas) => enumerar([conocidas && `lo que aprendí de ${personas(conocidas)}`, notas && (notas === 1 ? "la nota del grupo" : `las ${notas} notas del grupo`)].filter(Boolean));
function avisoMemoria(q) {
  const ahiSe = enumerar([q.personasAca && `lo que sé de ${personas(q.personasAca)}`, q.notasAca && cuenta(q.notasAca, "nota", "notas")].filter(Boolean));
  if (!ahiSe) return "";
  return `Reemplaza a lo de ese grupo: ${ahiSe}.${q.pierden ? ` De ${personas(q.pierden)} que conozco ahí y no en el backup me olvido.` : ""}`;
}
// What loading it into another group would do (queTraeriaEnOtro), part by part.
function vistaEnOtro(destino, leido, trae, q, ahora) {
  const partes = [
    q.stats && `📊 Las stats de ${personas(q.stats.traidas)} (${QUE_SE_TRAE}), en lugar de las de ese grupo${quedanEnCero(q.stats.pierden)}.`,
    q.pueblo && `🏘️ El pueblo *${sinMenciones(q.pueblo.alla.pueblo.nombre)}* (fundado en ${q.pueblo.alla.pueblo.anio}), con ${loQueTiene(q.pueblo.alla)}. ${reemplazaPueblo(q.pueblo.aca)}`,
    q.antecedentes && `📋 Los antecedentes: ${antecedentesEnPalabras(q.antecedentes.alla)}. ${avisoAntecedentes(q.antecedentes.alla, q.antecedentes.aca)}`,
    q.config && `⚙️ La configuración (modo *${q.config.modo}*). Cambiaría:\n${lineasDeConfig(q.config).join("\n")}`,
    q.memoria && `🧠 Lo que sé: ${memoriaEnPalabras(q.memoria.personas, q.memoria.notas)} (.notas). ${avisoMemoria(q.memoria)}`,
    q.preferencias && `🙋 Lo que cada uno eligió, sumado sin tocar lo que eligió en ese grupo:\n${lineasDePreferencias(q.preferencias).join("\n")}`,
  ]
    .filter(Boolean)
    .map((parte) => parte.trim());
  return [
    encabezado(`Backup de ${nombrar(leido.info.nombre, leido.info.grupo)}, para cargar en ${destino}`, leido, trae, ahora).join("\n"),
    `*${destino}* es otro grupo, así que no vuelve todo: entra lo que se muda de un grupo a otro. Traería:`,
    ...partes,
    `⚠️ No viene lo que estaba en juego (apuestas, lotería, changas, encargos y sobres de espías), ni la actividad, el diario, las publicaciones, los tags y los stickers: eso es del grupo del backup. En *${destino}* queda como está todo lo demás, y también si estoy prendida o apagada, si el pueblo está prendido${puebloQueQueda(q.puebloPrendido)}, lo que el dueño del bot configuró ahí y quiénes pidieron ser espías.${q.pueblo ? " Los plazos del pueblo siguen desde donde iban el día del backup." : ""}`,
    `Antes te mando un backup de cómo está *${destino}* ahora, por si querés volver. ${comoConfirmar()}`,
  ].join("\n\n");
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
  let grupos;
  try {
    anotar(lecturas, m.sender, ahora);
    olvidar(m.sender);
    grupos = await gruposDe(m, client);
    if (!grupos?.length) return await responder(grupos ? NINGUNO : SIN_GRUPOS);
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
    // The groups it can be loaded into, as they're numbered: the file's own first, if whoever asked may load one there
    // (or might, WhatsApp not having answered for it just now), then the others they may in.
    const elSuyo = !suyo.motivo ? [{ chat, nombre: nombrar(suyo.nombre || leido.info.nombre, chat) }] : suyo.pasajero ? grupos.filter((g) => g.chat === chat) : [];
    const otros = enOrden(grupos.filter((g) => g.chat !== chat));
    if (suyo.motivo && !otros.length) return await responder(EN_EL_SUYO[suyo.motivo]);
    const espera = { archivo: leido.archivo, chat, info: leido.info, afuera: leido.afuera, grupos: [...elSuyo, ...otros], destino: suyo.motivo ? null : chat, vistas: 0, en: 0 };
    const trae = queTrae(leido.archivo);
    // Waiting only once they were told what it is: nothing is confirmed that wasn't seen.
    const enviado = await responder(suyo.motivo ? vistaSinElSuyo(leido, trae, ahora, espera, suyo.motivo) : vistaPrevia(suyo.nombre || leido.info.nombre, leido, trae, ahora, { otros: otros.length > 0 }));
    olvidar(m.sender);
    esperando.set(m.sender, { ...espera, en: _dep.ahora() });
    tocar(espera.archivo, _dep.ahora());
    leido = null;
    barrerEsperas(_dep.ahora());
    return enviado;
  } finally {
    if (leido) fs.rmSync(leido.archivo, { force: true });
  }
}

// .restaurargrupo en: the groups the file that was read can be loaded into; with a number, what loading it into that
// one would do, which is then what confirmar does.
async function elegir(m, client, responder, numero) {
  const espera = esperando.get(m.sender);
  if (!espera) return responder(SIN_ARCHIVO);
  if (numero === null) return responder(listaDeGrupos(espera));
  const elegido = espera.grupos[numero - 1];
  if (!elegido) return responder(`🗄️ Ese número no está en la lista: elegí uno del 1 al ${espera.grupos.length}.`);
  if (espera.vistas >= RESTAURAR_GRUPO.VISTAS) return responder("🗄️ Ya te mostré varias veces qué pasaría con ese archivo. Si lo querés cargar en otro grupo, respondé de nuevo con *.restaurargrupo* al archivo.");
  const vista = ++espera.vistas;
  // Nothing is confirmed from here until it's shown again: a confirmar on its way loads nowhere, and not where the
  // file was shown for before. Nor does a choice made before this one fix where, if it's shown after it.
  espera.destino = null;
  const sigueEsperando = () => esperando.get(m.sender) === espera && espera.vistas === vista;
  const propio = elegido.chat === espera.chat;
  const suyo = await permiso(m, client, elegido.chat);
  // The file went meanwhile (cancelled, read again, loaded), or another group was chosen after this one: that one's
  // answer is the one that counts.
  if (esperando.get(m.sender) !== espera) return responder(SIN_ARCHIVO);
  if (!sigueEsperando()) return null;
  if (suyo.motivo) return responder((propio ? EN_EL_SUYO : EN_OTRO)[suyo.motivo]);
  const ahora = _dep.ahora();
  const leido = { info: espera.info, afuera: espera.afuera };
  let texto;
  try {
    if (propio) texto = vistaPrevia(suyo.nombre || espera.info.nombre, leido, queTrae(espera.archivo), ahora, { otros: espera.grupos.some((g) => g.chat !== espera.chat) });
    else {
      const destino = nombrar(suyo.nombre, elegido.chat);
      const q = queTraeriaEnOtro(espera.archivo, elegido.chat, { participantes: suyo.participantes, client });
      if (!hayAlgoQueTraer(q)) return await responder(`🗄️ Ese backup no trae nada para *${destino}*: de lo que se muda de un grupo a otro (${QUE_SE_MUDA}), lo que tiene ya está igual ahí.`);
      texto = vistaEnOtro(destino, leido, queTrae(espera.archivo), q, ahora);
    }
  } catch (e) {
    console.error("[restaurargrupo] no pude ver qué traería el archivo de", m.sender, "en", elegido.chat, e);
    return responder("❌ No pude ver qué traería ese backup ahí. Probá de nuevo en un rato.");
  }
  const enviado = await responder(texto);
  // It waits again from when it was shown, where it was shown for.
  if (sigueEsperando()) {
    espera.destino = elegido.chat;
    espera.en = _dep.ahora();
    tocar(espera.archivo, espera.en);
  }
  return enviado;
}

// The tables whose rows people call by their number, as they're told.
const CON_NUMERO = { mercados: "apuestas", banco_remates: "remates", changas: "changas", memoria_grupo: "notas", tienda_avisos: "avisos", empresas: "empresas" };

// What was loaded into another group (restaurarEnOtro's), in a few words: "traje las stats de 12 personas, el pueblo
// *Villa Vieja* y los antecedentes, y sumé lo que cada uno eligió (2 personas fuera de los llamados a todos)".
function loQueEntro(hecho) {
  const traidas = [
    hecho.stats && `las stats de ${personas(hecho.stats.traidas)}`,
    hecho.pueblo && `el pueblo *${sinMenciones(hecho.pueblo.alla.pueblo.nombre)}*`,
    hecho.antecedentes && "los antecedentes",
    hecho.config && "la configuración",
    hecho.memoria && "lo que sé",
  ].filter(Boolean);
  const sumadas = hecho.preferencias ? `sumé lo que cada uno eligió (${preferenciasEnPalabras(hecho.preferencias)})` : "";
  return [traidas.length ? `traje ${enumerar(traidas)}` : "", sumadas].filter(Boolean).join(", y ");
}

async function confirmar(m, client, responder) {
  const espera = esperando.get(m.sender);
  const ahora = _dep.ahora();
  if (!espera) return responder(nada());
  if (!espera.destino) return responder(SIN_DESTINO);
  // chat: the group it's loaded into, which is the file's own or another one.
  const { archivo, info, destino: chat } = espera;
  const enOtro = chat !== espera.chat;
  const noPuede = enOtro ? EN_OTRO : EN_EL_SUYO;
  if (cargando) return responder("🗄️ Estoy cargando otro backup. Probá de nuevo en un momento.");
  if (enMedioDeAlgo(chat)) return responder("🗄️ Justo estoy en medio de algo en ese grupo. Probá de nuevo en un minuto.");
  if (recientes(cargas, chat, RESTAURAR_GRUPO.CARGAS_MS, ahora) >= RESTAURAR_GRUPO.CARGAS) return responder(`🗄️ Ese grupo ya tuvo ${RESTAURAR_GRUPO.CARGAS} backups cargados en las últimas 24 horas. Probá de nuevo más adelante.`);
  // Taken before anything is waited for: a second confirmar meanwhile finds nothing. It goes back to wait if it wasn't
  // loaded and it still could be.
  esperando.delete(m.sender);
  cargando = true;
  let sigue = true;
  // What's in play there goes back before anything else: it was charged up front, and the balances are about to be
  // the file's. Not when they stay: a file that brings no stats into another group leaves its games alone.
  let cambianLosSaldos = true;
  const devuelto = { apuestas: 0, monedas: 0 };
  const devolver = () => {
    if (!cambianLosSaldos) return;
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
      await client.sendText(chat, `♻️ Cancelé lo que estaba en juego acá y ${devolvi()}: iba a cargar un backup ${enOtro ? "acá" : "de este grupo"}, y al final no lo cargué.`);
    } catch (e) {
      console.error("[restaurargrupo] no pude avisar en", chat, e?.message || e);
    }
    return responder(`${texto}\n\nLo que estaba en juego en el grupo ya lo había cancelado: ${devolvi()}.`);
  };
  try {
    const suyo = await permiso(m, client, chat);
    if (suyo.motivo) {
      // Not there, and not by trying again: the file waits only if there's another group to choose for it.
      sigue = suyo.pasajero || espera.grupos.some((g) => g.chat !== chat);
      if (!suyo.pasajero) espera.destino = null;
      return await responder(noPuede[suyo.motivo]);
    }
    const grupo = nombrar(suyo.nombre || (enOtro ? "" : info.nombre), chat);
    const yaNoTrae = `🗄️ Ese backup ya no trae nada para *${grupo}*: lo que tiene de lo que se muda ya está igual ahí. No cargué nada.`;
    // Before anything is given back or copied for it: a file with nothing left to bring there loads nothing.
    if (enOtro) {
      let q;
      try {
        q = queTraeriaEnOtro(archivo, chat, { participantes: suyo.participantes, client });
      } catch (e) {
        console.error("[restaurargrupo] no pude ver qué traería el archivo de", m.sender, "en", chat, e);
        return await responder("❌ No pude leer ese backup, así que no cargué nada. Probá de nuevo en un rato.");
      }
      if (!hayAlgoQueTraer(q)) return await responder(yaNoTrae);
      // Whether a file has stats is the file's alone to say: it's the same when it's loaded.
      cambianLosSaldos = Boolean(q.stats);
    }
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
      hecho = (enOtro ? restaurarEnOtro : restaurar)(chat, archivo, { participantes: suyo.participantes, ahora: _dep.ahora(), client });
    } catch (e) {
      // It won't load the next time either, and it counts: the group's copy and the database's were made for it.
      sigue = false;
      anotar(cargas, chat, ahora);
      if (e instanceof NadaQueTraer) return await noCargue(yaNoTrae);
      console.error("[restaurargrupo] no pude cargar el backup en", chat, e);
      return await noCargue("❌ No pude cargar ese backup, así que no cambió nada.");
    }
    sigue = false;
    anotar(cargas, chat, ahora);
    const fecha = `${fechaYHora(info.fecha)} (${haceCuanto(info.fecha, ahora)})`;
    const cuando = `el ${fecha}`;
    const horario = hecho.quitarHorario ? await sacarHorario(chat, client) : null;
    const yaDevuelto = devuelto.apuestas ? `Cancelé lo que estaba en juego y ${devolvi()} antes de cargarlo.` : "";
    const sigoApagada = hecho.apagada ? "Sigo apagada en ese grupo: con .claudia on vuelvo, y los plazos siguen desde donde estaban." : "";
    // Said when it didn't go as it should: the hours are still there, or they're gone and the group is still closed.
    const sinHorario = !horario
      ? ""
      : !horario.ok
        ? "🌙 No pude sacarle el horario a ese grupo: sacalo ahí con *.horariogrupo off*."
        : horario.cerrado
          ? "🌙 Le saqué el horario a ese grupo, pero quedó cerrado porque no pude abrirlo (no soy admin ahí): abrilo a mano."
          : "";
    // Dropped on its way if the bot is off or silent there (lib/envios.js).
    const avisar = async (texto, mentions) => {
      try {
        await client.sendText(chat, texto, null, { mentions });
      } catch (e) {
        console.error("[restaurargrupo] no pude avisar en", chat, e?.message || e);
      }
    };
    const pidio = `@${m.sender.split("@")[0]}`;
    if (enOtro) {
      const origen = nombrar(info.nombre, "");
      console.log(`🗄️ restaurargrupo: en ${chat} entró lo de ${espera.chat} como estaba el ${fechaYHora(info.fecha)}, a pedido de ${m.sender}; la copia de la base de antes es ${respaldo}`);
      const entro = loQueEntro(hecho);
      // The town's switch stays as it was: said if it's off there and there's a town to turn on, or the file's is otherwise.
      const prendido = getChat(chat)?.pueblo === 1;
      const pueblo =
        !prendido && (hecho.puebloPrendido === true || hecho.pueblo)
          ? `El pueblo sigue apagado${hecho.puebloPrendido === true ? " (en el backup estaba prendido)" : ""}: un admin lo prende con *.pueblo on*.`
          : prendido && hecho.puebloPrendido === false
            ? "El pueblo sigue prendido (en el backup estaba apagado): un admin lo apaga con *.pueblo off*."
            : "";
      // For the group ("acá") and for whoever asked ("ahí").
      const paraTodos = (donde) => [yaDevuelto, hecho.anulada ? `La elección que corría ${donde} quedó anulada, y cada coima volvió a quien la prometió.` : "", pueblo].filter(Boolean);
      const reemplazo = hecho.stats || hecho.pueblo || hecho.antecedentes || hecho.config || hecho.memoria ? "Eso reemplazó a lo que había acá, y lo demás quedó como estaba." : "Lo que cada uno ya había elegido acá quedó como estaba.";
      await avisar([`♻️ Cargué acá el backup de otro grupo${origen ? `, *${origen}*` : ""}, a pedido de ${pidio}: ${entro}. ${reemplazo}`, ...paraTodos("acá")].join("\n\n"), [m.sender]);
      // What the town that was there gave back: told to whoever it went back to.
      for (const aviso of hecho.avisos) await avisar(aviso.texto, aviso.mentions);
      const listo = `✅ Listo: cargué en *${grupo}* el backup${origen ? ` de *${origen}*` : ""} del ${fecha}: ${entro}. Arriba te dejé el backup de cómo estaba *${grupo}* hasta recién.`;
      return await responder([listo, ...paraTodos("ahí"), sigoApagada, sinHorario].filter(Boolean).join("\n\n"));
    }
    console.log(`🗄️ restaurargrupo: ${chat} quedó como estaba el ${fechaYHora(info.fecha)}, a pedido de ${m.sender}; la copia de la base de antes es ${respaldo}`);
    const conNumero = hecho.numeros.filter((tabla) => tabla in CON_NUMERO).map((tabla) => CON_NUMERO[tabla]);
    // For the group and for whoever asked.
    const paraTodos = [yaDevuelto, conNumero.length ? `Cambiaron los números de ${conNumero.join(", ")}: fijate en sus listas antes de usar uno de memoria.` : ""].filter(Boolean);
    await avisar([`♻️ Cargué un backup de este grupo, a pedido de ${pidio}: todo lo que guardo de acá quedó como estaba ${cuando}. Lo que pasó desde entonces no está.`, ...paraTodos].join("\n\n"), [m.sender]);
    return await responder([`✅ Listo: *${grupo}* quedó como estaba ${cuando}. Arriba te dejé el backup de cómo estaba hasta recién.`, ...paraTodos, sigoApagada, sinHorario].filter(Boolean).join("\n\n"));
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
  if (orden === "en" && !args[1]) return elegir(m, client, responder, null);
  if (orden === "en" && /^\d{1,4}$/.test(args[1]) && !args[2]) return elegir(m, client, responder, Number(args[1]));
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
