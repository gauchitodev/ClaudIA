// The bot's menu. .menu alone is a short index that fits on one screen: what this group uses most (counted, see
// lib/usos.js), the topics and the other menus. .menu <tema> shows one topic, and .menu todo all of them. It used to be
// a single message of 233 lines and 179 commands, with some 70 lines of marketplace, admin and settings before anything
// a member could use.
//
// Each command's line is in its own plugin (plugin.menu, core/menu.js): here are the topics they go in, and how they're
// shown. A plugin that doesn't load takes its lines with it, and a new command brings its own: nothing here changes.
import { temasDelMenu } from "#core";
import { getTotalUsers, usosPorComando, getChatBlacklist } from "../database-functions.js";
import { ordenarPorParecido, palabrasDe, parecidoDeNombre, CONSULTA } from "./parecidos.js";
import { ultimosDias } from "./actividad.js";
import { COINS, PREMIOS_POR_DIA } from "./urucoins.js";
import { USOS } from "./usos.js";
import { juegoApagadoPara, comandosApagados } from "./juegos-apagados.js";
import { POKER } from "./poker.js";
import { limpiarNombre, nombresDelComando } from "./comandos.js";
import { configuracion } from "./configuracion.js";
import { cargados } from "./plugins-cargados.js";
import { INTERRUPTORES } from "./interruptores.js";

export const MENU = {
  MAS_USADOS: 6,
  MINIMO_GRUPO: 20, // countable uses a group needs over the window for its own ranking
  MINIMO_GENERAL: 50, // the same, for every group together
  POR_DEFECTO: ["audio", "s", "trivia", "bal", "clima", "recordame"], // while there's no data yet
  TEMAS_POR_FILA: 4,
  PARECIDOS: 5, // lines .buscarcomando shows, and .menu with a word that isn't a topic
  PARECIDOS_SI_NO_EXISTE: 3, // lines the answer to a command that doesn't exist suggests
};

const SEPARADOR = "┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈";
const TITULO_RANKING = { grupo: "Lo más usado en este grupo", general: "Lo más usado", fijo: "Para arrancar" };

// The topics, in the menu's order.
//   alias   what else .menu opens it with.
//   para    who sees it: "todos"; "mods" (moderators, bot admins, WhatsApp admins and the owner); "owner".
//   nota    what goes under its title.
//   orden   its commands, in the order they're shown. A new one has no need to be here: its line goes at the end of the
//           topic, or after the one it says (tras).
export const TEMAS = [
  // It was "grupo", with Uruguay's flag, from when Claudia was one group's bot. "grupo" still leads here, and the key
  // is typed with or without the accent (buscarTema).
  {
    clave: "temáticas",
    alias: ["ranking", "grupo"],
    emoji: "🗳️",
    titulo: "Temáticas y ranking",
    para: "todos",
    orden: ["#quejadelunes", "#historiasrandom", "#recomendado", "quejas", "historias", "recomendados", "ranking"],
  },
  // The economy and the casino were .menuuru, a menu apart written by hand for one group: .menu todo didn't show
  // them, "lo más usado" couldn't count them, and the jobs were in no menu at all. The numbers come from
  // lib/urucoins.js, so they follow it.
  {
    clave: "coins",
    alias: ["urucoins", "monedas", "economia", "saldo", "tienda", "laburos", "laburo", "empresas", "patron", "banco", "prestamos", "bolsa", "trabajo"],
    emoji: "🪙",
    titulo: "UruCoins",
    para: "todos",
    nota: (prefijo) => [
      `_Se ganan reaccionando (+${COINS.REACCION_EMITIDA}) y cuando te reaccionan (+${COINS.REACCION_RECIBIDA}), ganando juegos (+${COINS.JUEGO_GANADO}; hasta ${PREMIOS_POR_DIA.trivia.partidas} premios por día en cada uno y ${PREMIOS_POR_DIA.ahorcado.partidas} en el ahorcado), con las temáticas (+${COINS.HASHTAG}, hasta ${COINS.TOPE_HASHTAG_SEMANA} entradas por semana en cada una; la más votada de cada una, +${COINS.HISTORIA_SEMANA}), ganando el ranking del mes (+${COINS.GANADOR_MES}) y poniendo música con ${prefijo}play (+${COINS.MUSICA}, hasta ${COINS.MUSICA_POR_DIA} temas por día)._`,
      `_También con la racha (+${COINS.RACHA_BASE} a +${COINS.RACHA_MAX}), el sueldo de ${prefijo}cobrar, al subir de rango y, donde las prendieron, con la pregunta del día (+${COINS.PREGUNTA_DIA}) y la trivia relámpago (+${COINS.TRIVIA_RELAMPAGO}), y al volver a escribir después de un aviso de ${prefijo}inactivos (+${COINS.REGRESO}, una vez cada 30 días)._`,
    ].join("\n"),
    orden: ["bal", "regalar", "tienda", "avisos", "laburos", "empresa", "contratar", "gente", "ofrecerchanga", "changa", "espias", "encargos", "pueblo", "elecciones", "eco", "servicio", "banco", "prestar", "racha", "mitimba"],
  },
  {
    clave: "casino",
    alias: ["apuestas", "apostar", "loteria", "mercados", "poker", "holdem"],
    emoji: "🎰",
    titulo: "Casino y apuestas",
    para: "todos",
    nota: `_.ruleta, .tragamonedas, .blackjack, .mines, .carrera y .poker, escritos solos, explican cómo se juega y cuánto pagan (el póker, si hay mesa abierta, la muestra; .poker ayuda explica igual). Se apuesta de ${COINS.APUESTA_MIN} a ${COINS.CASINO_APUESTA_MAX} UruCoins, o hasta el ${COINS.APUESTA_MAX_PORCENTAJE} % de tu saldo si es más; en el póker la entrada es fija, de ${POKER.ENTRADA_MIN} a ${POKER.ENTRADA_MAX}._`,
    orden: ["ruleta", "tragamonedas", "blackjack", "mines", "poker", "duelo", "carrera", "loteria", "apuestas", "apostar", "partidos"],
  },
  {
    clave: "descargas",
    alias: ["descarga", "musica", "videos"],
    emoji: "🎧",
    titulo: "Descargas",
    para: "todos",
    orden: ["audio", "playrdm", "video", "imagen", "tt", "igdl", "reintentar"],
  },
  {
    clave: "ia",
    alias: ["inteligencia"],
    emoji: "🤖",
    titulo: "Hablar con la IA",
    para: "todos",
    nota: `_O nombrame en el chat: "claudia, …"_`,
    orden: ["ia"],
  },
  {
    clave: "convertidores",
    alias: ["stickers", "sticker", "convertir"],
    emoji: "🔄",
    titulo: "Stickers y convertidores",
    para: "todos",
    orden: ["s", "ttp", "ttp2", "emojimix", "qr", "morse", "wm", "img", "stickerazar", "tts", "tomp3", "vn", "res", "tourl"],
  },
  {
    clave: "canvas",
    alias: ["fotos"],
    emoji: "🖼️",
    titulo: "Canvas con fotos",
    para: "todos",
    orden: ["gay"],
  },
  {
    clave: "juegos",
    alias: ["juego"],
    emoji: "🎮",
    titulo: "Juegos",
    para: "todos",
    orden: ["trivia", "toptrivia", "ahorcado", "acertijo", "ordenar", "bandera", "ttt", "4enlinea", "formarpareja", "culpade", "aura", "besar", "siono", "topgays", "love"],
  },
  {
    clave: "pareja",
    alias: ["parejas", "casamiento", "novios"],
    emoji: "💞",
    titulo: "Pareja y casamiento",
    para: "todos",
    orden: ["pareja", "aceptar", "rechazar", "mipareja", "casarse", "terminar", "ex", "listaparejas"],
  },
  {
    clave: "familia",
    alias: ["familias", "parentesco", "parientes", "arbol"],
    emoji: "👨‍👩‍👧",
    titulo: "Familia",
    para: "todos",
    nota: "_Los pedidos de adopción y de casamiento se responden con .si o .no._",
    orden: ["familia", "parentesco", "familias", "adoptar", "apellido", "emancipar"],
  },
  {
    clave: "audio",
    alias: ["efectos", "audios"],
    emoji: "🎚️",
    titulo: "Efectos de audio",
    para: "todos",
    nota: "_Respondé a un audio o nota de voz con el efecto._",
    orden: ["robot", "deep"],
  },
  {
    clave: "biblia",
    alias: ["versiculo"],
    emoji: "🙏",
    titulo: "Biblia",
    para: "todos",
    nota: "`Acá seguimos al señor` 🙇‍♂️",
    orden: ["versiculo"],
  },
  {
    clave: "extras",
    alias: ["varios", "herramientas"],
    emoji: "✨",
    titulo: "Extras",
    para: "todos",
    orden: ["ping", "apps", "clima", "satinf", "recordame", "cumple", "agedist", "genero", "resumen", "recap", "perfil", "misredes", "tag", "tags", "rango", "conteo", "nota", "notas", "traducir", "rae", "horoscopo", "afk", "notagall", "antecedentes", "ig", "x", "sortear", "orsi", "reglas", "reportar", "redes", "link", "antilink", "encuesta", "calc", "serie", "ss", "r", "suicidarse"],
  },
  {
    clave: "admins",
    alias: ["admin", "moderacion", "mods", "moderadores"],
    emoji: "🛡️",
    titulo: "Admins y moderadores",
    para: "mods",
    orden: ["g", "kick", "inactivos", "k", "p", "d", "del", "pin", "tagall", "tagall2", "ht", "ht2", "silenciar", "desilenciar", "advertir", "unwarn", "listaadv", "antecedentes", "clearantecedentes", "unbanuser", "setpp", "setname", "getpp", "gpu", "id", "llamar", "rl", "ap", "ruletadelban", "config", "adminbot", "moderador", "roles", "backupgrupo", "restaurargrupo", "horariogrupo", "reglas", "redes", "calificaciones", "cumple", "delcumple", "actividad", "enviados", "usos", "consumo", "estado", "salud", "bat", "economia", "evento", "resolver", "ln", "ln2", "vln", "admins", "say", "fr", "sacarsticker", "infosticker", "ad"],
  },
  // Each switch's line says how it's used, with on|off right after the command, here and in the owner's topic: only
  // .iniciativa, .diario and .voz had it, so ".charla" read as a command used alone (test/menu.test.mjs).
  {
    clave: "config",
    alias: ["configuracion", "ajustes"],
    emoji: "⚙️",
    titulo: "Configuración",
    para: "mods",
    nota: "_Las de on|off se prenden con on y se apagan con off: .charla on, .charla off. Sin nada, se invierten; .claudia, .antilink, .juego, .iniciativa, .diario, .voz, .horariojuegos y .modo, solos, muestran cómo están. .config muestra cómo está cada una._",
    orden: ["claudia", "modoadmin", "antigrupos", "anticanales", "antilink", "antitiktok", "antiinstagram", "antitelegram", "antiubicacion", "antivistaunica", "antistickersonido", "antiflood", "antiestados", "welcome", "detect", "antieliminar", "18", "juegos", "juego", "casino", "diversion", "convertidores", "respuestastickers", "playcorto", "horariojuegos", "charla", "iniciativa", "diario", "voz", "vistazo", "saludos", "saludocumple", "monedas", "ascensos", "compraventa", "tags", "modo", "catalogoauto", "mercadosauto", "reacciones", "preguntadeldia", "triviarelampago", "recapsemanal", "mostrarcanal", "canalreenviado", "setcanaltag"],
  },
  {
    clave: "owner",
    alias: ["dueno"],
    emoji: "🥷",
    titulo: "Solo el owner",
    para: "owner",
    orden: ["banuser", "rd", "setppbot", "setbotname", "backup", "importstats", "importstatspueblo", "importantecedentes", "importconfig", "importmemoria", "importpreferencias", "importartodo", "actualizar", "reiniciar", "colmena", "enviados", "podar", "ajustar", "setpareja", "setmarry", "leave", "menciones", "setcanal", "rmcanal", "avisartodos", "join", "bloquear", "addowner", "bladd", "listabanuser", "antiprivado", "autoread", "bc", "aa"],
  },
  {
    // The other menus: the index's footer, not one more topic in its list.
    clave: "menus",
    alias: ["menu", "otros", "compraventa", "ventas", "aero"],
    emoji: "📂",
    titulo: "Otros menús",
    para: "todos",
    orden: ["menuventas", "menuaero", "info", "buscarcomando"],
  },
];

// ---------- the lines ----------

// The topics with their lines (renglones), written with the prefix they're asked with. What a plugin says in each line is
// in core/menu.js, and ClaudIA's have two things more:
//   alias              the names that count as this line in "lo más usado", in a plugin with several: dl-youtube's
//                      .videoya would otherwise land on its first one, .audio.
//   paraTodosEnParte   it's in a topic for admins, but anyone can use it for part of what it does: .roles lists who
//                      holds a role, .voz with nothing says how it's set, .del deletes a message of your own.
// A topic that isn't in TEMAS, from a plugin that only one install has, comes last and for everyone.
export const seccionesDelMenu = (usedPrefix = ".", plugins = cargados.plugins) => temasDelMenu(plugins, { temas: TEMAS, prefijo: usedPrefix }).map((tema) => ({ alias: [], emoji: "📁", para: "todos", ...tema }));

// Commands named in a line's text (".baltop", ".unpin", ".4enlinea"): the same shape test/menus.test.mjs looks for.
// The lines write them as people do (".cárcel"), and they're read as the parser reads a typed one (lib/comandos.js).
const NOMBRADOS = /(?:^|[\s·(/])\.(\d*[a-záéíóúñ][\wáéíóúñ]*)/g;

// The main command of a "▸" line, the one right against the ▸, as the plugins declare it ("▸ .recordá que…" is
// .recorda); null for what isn't one.
export function comandoDeLinea(linea, usedPrefix = ".") {
  const prefijo = usedPrefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = String(linea).match(new RegExp(`^▸\\s*${prefijo}([\\wáéíóúñ@]+)`, "i"));
  return m ? limpiarNombre(m[1]) : null;
}

// Every line about a command: { seccion, renglon, linea, cmd, nombrados, orden }. Not the hashtags'.
export function entradasDelMenu(usedPrefix = ".", secciones = seccionesDelMenu(usedPrefix)) {
  const entradas = [];
  for (const seccion of secciones) {
    for (const renglon of seccion.renglones) {
      if (renglon.comando) entradas.push({ seccion, renglon, linea: renglon.texto, cmd: renglon.comando, nombrados: [...renglon.texto.matchAll(NOMBRADOS)].map((x) => limpiarNombre(x[1])), orden: entradas.length });
    }
  }
  return entradas;
}

// Adds the 🔒 to the commands blocked in this group (blacklist mode, .bladd) and the ⛔ to the games switched off one
// by one (.juego, lib/juegos-apagados.js); a line can carry both.
export function marcarBloqueados(texto, usedPrefix, bloqueados, apagados = new Set()) {
  if (!bloqueados?.size && !apagados?.size) return texto;
  return texto
    .split("\n")
    .map((linea) => {
      const cmd = comandoDeLinea(linea, usedPrefix);
      return `${linea}${apagados?.has(cmd) ? " ⛔" : ""}${bloqueados?.has(cmd) ? " 🔒" : ""}`;
    })
    .join("\n");
}

// ---------- who sees what, and what can run where ----------

export const puedeVer = (seccion, { isMod = false, isOwner = false } = {}) => seccion.para === "todos" || (seccion.para === "mods" && (isMod || isOwner)) || (seccion.para === "owner" && isOwner);

// The plugins that answer to a command, read on every call: hot reloading swaps the plugin objects.
const duenosDe = (cmd, plugins) => Object.values(plugins || {}).filter((p) => Array.isArray(p?.cmd) && p.cmd.includes(cmd));

// Whether the command would run here: the same switches the dispatcher checks before running a plugin
// (lib/interruptores.js), the game switched off one by one included (.juego). With no plugin (it didn't load) it
// can't. isBotAdmin: whether Claudia is admin in the group; without it, the index recommended commands the dispatcher
// then refused.
export function puedeCorrerAca(cmd, { isGroup = false, datosChat = null, isBotAdmin = true, plugins = cargados.plugins } = {}) {
  return duenosDe(cmd, plugins).some(
    (p) => !(p.onlyGroup && !isGroup) && !(p.botAdmin && isGroup && !isBotAdmin) && !INTERRUPTORES.some(({ apaga }) => apaga(p, { isGroup, datosChat })) && !(isGroup && (p.juego || p.casino) && juegoApagadoPara(datosChat, cmd)),
  );
}

// The switches that stop a command here, when they stop every plugin that answers to it; empty if it runs, or if no
// plugin answers to it: a plugin that didn't load isn't the group's doing.
function apagadoPor(cmd, contexto) {
  const porDueno = duenosDe(cmd, contexto.plugins).map((p) => INTERRUPTORES.filter(({ apaga }) => apaga(p, contexto)).map(({ nombre }) => nombre));
  return porDueno.every((nombres) => nombres.length) ? porDueno.flat() : [];
}

// The switches that stop every command of a topic here, in .config's order; empty while one of them runs. Only the
// switches: Claudia not being admin hides nothing (the index says so instead, and most topics would go), and in
// private every topic is still shown, as before.
function interruptoresQueApagan(seccion, contexto) {
  const porComando = seccion.renglones.filter(({ comando }) => comando).map(({ comando }) => apagadoPor(comando, contexto));
  if (porComando.some((nombres) => !nombres.length)) return [];
  return INTERRUPTORES.map(({ nombre }) => nombre).filter((nombre) => porComando.some((nombres) => nombres.includes(nombre)));
}

// A topic is offered unless the group's switches stop all of it: with the economy or the casino off (.modo compraventa
// stops both, turning off the games and the economy), the index used to offer them anyway.
const seOfrece = (seccion, contexto) => !interruptoresQueApagan(seccion, contexto).length;

const conY = (partes) => (partes.length > 1 ? `${partes.slice(0, -1).join(", ")} y ${partes.at(-1)}` : partes.join(""));

// What a topic asked for answers when the switches stop all of it: which ones turn it back on. They're for admins
// (plugins/config-on-off.js).
function textoApagado(seccion, contexto, usedPrefix) {
  const nombres = interruptoresQueApagan(seccion, contexto).map((nombre) => `${usedPrefix}${nombre} on`);
  return `${seccion.emoji} Ese tema está apagado en este grupo: un admin lo prende con ${conY(nombres)}.`;
}

// Commands only some people can run (.say, .admins): they don't go in a list for everyone.
const conPermiso = (cmd, plugins) => {
  const duenos = duenosDe(cmd, plugins);
  return duenos.length > 0 && duenos.every((p) => p.onlyOwner || p.onlyAdmin || p.onlyMod);
};

// Whether a plugin asks for a role whoever asks lacks (onlyOwner, onlyAdmin, onlyMod), as handle-message.js checks them,
// with isAdmin and isMod as permisosDe gives them.
const leFaltaRol = (p, { isOwner = false, isAdmin = false, isMod = false }) => (p.onlyOwner && !isOwner) || (p.onlyAdmin && !isAdmin && !isOwner) || (p.onlyMod && !isMod && !isOwner);

// The commands a text names (".tagall", ".4enlinea") that whoever asks can't use. Either it's the main command of a
// topic they don't get to see (the admins' and moderators', the owner's) and no topic they see names it, or every
// plugin that answers to it asks for a role they don't have (onlyMod, onlyAdmin, onlyOwner, as handle-message.js
// checks them, with isAdmin and isMod as permisosDe gives them). For Claudia's manual (plugins/_auto-ia.js): she
// recommended the admins' commands to anyone who asked her how to do something.
export function sinPermisoEn(texto, { isOwner = false, isAdmin = false, isMod = false, plugins = cargados.plugins } = {}) {
  const entradas = entradasDelMenu(".", seccionesDelMenu(".", plugins));
  const quien = { isMod, isOwner };
  const visibles = new Set(entradas.flatMap((e) => (puedeVer(e.seccion, quien) ? [e.cmd, ...e.nombrados] : e.renglon.paraTodosEnParte ? [e.cmd] : [])));
  const ocultos = new Set(entradas.filter((e) => !puedeVer(e.seccion, quien)).map((e) => e.cmd));
  const leFalta = (p) => leFaltaRol(p, { isOwner, isAdmin, isMod });
  const nombrados = [...new Set([...String(texto || "").matchAll(NOMBRADOS)].map((x) => x[1].toLowerCase()))];
  return nombrados.filter((cmd) => {
    const duenos = duenosDe(cmd, plugins);
    return (ocultos.has(cmd) && !visibles.has(cmd)) || (duenos.length > 0 && duenos.every(leFalta));
  });
}

// ---------- "lo más usado" ----------

// Which menu line a counted command belongs to, so its aliases add up on one line (.s and .sticker). In order: its own
// line; the one that has it as an alias; a line that names it in its text (.baltop, .unpin); the first command of its
// plugin that has a line, or is named in one (the bot's number, which talks to the AI by mention, lands on .ia). Lines
// for everyone win, so .reglas goes to the members' line and not to .reglas set. null when nothing fits: .usos still
// shows it.
function indiceDeLineas(entradas, plugins) {
  const publicasPrimero = [...entradas].sort((a, b) => (a.seccion.para === "todos" ? 0 : 1) - (b.seccion.para === "todos" ? 0 : 1));
  const propia = new Map();
  const suAlias = new Map();
  const nombrada = new Map();
  for (const e of publicasPrimero) {
    if (!propia.has(e.cmd)) propia.set(e.cmd, e);
    for (const a of e.renglon.alias || []) if (!suAlias.has(a)) suAlias.set(a, e);
    for (const n of e.nombrados) if (!nombrada.has(n)) nombrada.set(n, e);
  }
  return (comando) => {
    const cmd = String(comando).toLowerCase();
    if (propia.has(cmd)) return propia.get(cmd);
    if (suAlias.has(cmd)) return suAlias.get(cmd);
    if (nombrada.has(cmd)) return nombrada.get(cmd);
    const alias = duenosDe(cmd, plugins).flatMap((p) => p.cmd);
    for (const a of alias) if (propia.has(a)) return propia.get(a);
    for (const a of alias) if (nombrada.has(a)) return nombrada.get(a);
    return null;
  };
}

// Adds up a level's counts per line, among the lines that can be shown: { total, orden }, most used first and ties in
// menu order.
function rankingDe(filas, lineaDe, elegible) {
  const porLinea = new Map();
  for (const { comando, total } of filas) {
    const e = lineaDe(comando);
    if (e && elegible(e)) porLinea.set(e, (porLinea.get(e) || 0) + total);
  }
  const total = [...porLinea.values()].reduce((a, b) => a + b, 0);
  const orden = [...porLinea.entries()].sort((a, b) => b[1] - a[1] || a[0].orden - b[0].orden).map(([e]) => e);
  return { total, orden };
}

// The index's "lo más usado": the group's ranking over the last USOS.DIAS days when it has enough uses, then every
// group together, then MENU.POR_DEFECTO, filling the places left without repeats. Only lines for everyone that can run
// here: no menus, nothing that needs a rank, nothing switched off or blocked in this group. Returns { lineas, fuente }.
export function lineasMasUsadas({ usedPrefix = ".", chatId = null, isGroup = false, datosChat = null, isBotAdmin = true, bloqueados = new Set(), plugins = cargados.plugins, ahora = new Date() } = {}) {
  const entradas = entradasDelMenu(usedPrefix, seccionesDelMenu(usedPrefix, plugins));
  const lineaDe = indiceDeLineas(entradas, plugins);
  const elegible = (e) => e.seccion.para === "todos" && e.seccion.clave !== "menus" && !bloqueados.has(e.cmd) && !conPermiso(e.cmd, plugins) && puedeCorrerAca(e.cmd, { isGroup, datosChat, isBotAdmin, plugins });
  const dias = ultimosDias(ahora, USOS.DIAS);
  const niveles = [];
  if (isGroup && chatId) niveles.push({ fuente: "grupo", minimo: MENU.MINIMO_GRUPO, filas: usosPorComando(chatId, dias) });
  niveles.push({ fuente: "general", minimo: MENU.MINIMO_GENERAL, filas: usosPorComando(null, dias) });

  const elegidas = [];
  let fuente = null;
  const sumar = (lista) => {
    for (const e of lista) if (elegidas.length < MENU.MAS_USADOS && !elegidas.includes(e)) elegidas.push(e);
  };
  for (const nivel of niveles) {
    const { total, orden } = rankingDe(nivel.filas, lineaDe, elegible);
    if (total < nivel.minimo) continue;
    fuente ??= nivel.fuente;
    sumar(orden);
  }
  sumar(MENU.POR_DEFECTO.map((cmd) => entradas.find((e) => e.cmd === cmd && e.seccion.para === "todos")).filter((e) => e && elegible(e)));
  return { lineas: elegidas.map((e) => e.linea), fuente: fuente || "fijo" };
}

// ---------- searching ----------

// The commands blocked in a group (blacklist mode, .bladd): none outside that mode, and none in private. Each by all
// its names (lib/comandos.js), as the dispatcher blocks it: a block kept as .rifle locks the line of .kick.
export const bloqueadosEn = (chatId, { isGroup = false, datosChat = null } = {}) => (isGroup && datosChat?.blacklistMode ? new Set(getChatBlacklist(chatId).flatMap((c) => nombresDelComando(c))) : new Set());

// The menu lines whose command looks like what someone typed, best first: for .buscarcomando, .menu with a word that
// isn't a topic, and the answer to a command that doesn't exist (handle-message.js). By a name (the line's, its
// plugin's aliases, or one the line tells about: .satvis is on .satinf's), though misspelled ("stikcer" is .s) or only
// begun ("stick"), and by what they do, in the words of the line and of its topic ("musica", "descargar"); how much
// each counts is lib/parecidos.js's. Only what whoever asks can use here, as the menu offers it: a topic for their role,
// or a command anyone uses in part (paraTodosEnParte); no plugin that asks for a role they lack; and in a group,
// nothing its switches stop, nothing that needs Claudia to be admin when she isn't, nothing blocked there (.bladd). In
// private the group's commands come out too: it's where people ask how they're used.
export function comandosParecidos(texto, { usedPrefix = ".", isGroup = false, datosChat = null, isBotAdmin = true, isOwner = false, isAdmin = false, isMod = false, bloqueados = new Set(), plugins = cargados.plugins, cuantos = MENU.PARECIDOS } = {}) {
  const entradas = entradasDelMenu(usedPrefix, seccionesDelMenu(usedPrefix, plugins));
  const lineaDe = indiceDeLineas(entradas, plugins);
  const nombres = new Map(entradas.map((e) => [e, new Set([e.cmd])]));
  for (const p of Object.values(plugins || {})) for (const cmd of Array.isArray(p?.cmd) ? p.cmd : []) nombres.get(lineaDe(cmd))?.add(cmd);
  const candidatos = entradas.map((e) => {
    const { uso, hace } = e.renglon;
    const tema = [e.seccion.clave, ...(e.seccion.alias || []), e.seccion.titulo].join(" ");
    // What a command does weighs more than the examples of how it's written (".ofrecerchanga 50 Descargar el camión")
    // and than its topic's name and aliases, which every line of the topic shares.
    const textos = [
      { palabras: palabrasDe(hace), peso: 1 },
      { palabras: palabrasDe(uso.split(/\s+/).slice(1).join(" ")), peso: 0.6 },
      { palabras: palabrasDe(tema), peso: 0.6 },
    ];
    return { e, nombres: [...nombres.get(e)], textos };
  });
  const quien = { isOwner, isAdmin, isMod };
  const usable = ({ e }) => {
    const duenos = duenosDe(e.cmd, plugins);
    if (!duenos.length || duenos.every((p) => leFaltaRol(p, quien))) return false;
    if (!puedeVer(e.seccion, quien) && !e.renglon.paraTodosEnParte) return false;
    return !isGroup || (!bloqueados.has(e.cmd) && puedeCorrerAca(e.cmd, { isGroup, datosChat, isBotAdmin, plugins }));
  };
  return ordenarPorParecido(texto, candidatos)
    .map((r) => r.candidato)
    .filter(usable)
    .slice(0, cuantos)
    .map((c) => c.e.linea);
}

// The topic whose key or alias looks most like what was typed ("juego" or "jeugos" for juegos, "descargar" for
// descargas), as a command's name would (parecidoDeNombre), among the ones whoever asks sees and the group offers; null
// when none is close.
function temaParecido(pedido, contexto, usedPrefix) {
  // Its first letters, as a search reads them (lib/parecidos.js): a pasted text compared whole held the bot up.
  const tecleado = String(pedido || "").slice(0, CONSULTA.LETRAS).replace(/\s+/g, "");
  let mejor = null;
  let puntos = 0;
  for (const s of seccionesDelMenu(usedPrefix, contexto.plugins)) {
    if (s.clave === "menus" || !puedeVer(s, contexto) || !seOfrece(s, contexto)) continue;
    for (const nombre of [s.clave, ...s.alias]) {
      const parecido = parecidoDeNombre(tecleado, nombre);
      if (parecido > puntos) [mejor, puntos] = [s, parecido];
    }
  }
  return puntos >= 0.75 ? mejor : null;
}

// What .buscarcomando answers: the lines most like what was asked, or that none is; with nothing asked, how it's used.
// A topic's name ("juegos", "casino") is in too many lines to find any one of them, and it's the topic that's wanted:
// the one like it is pointed to, when whoever asks gets to see it here. The context is comandosParecidos's.
export function textoBuscarComando(texto, contexto = {}) {
  const p = contexto.usedPrefix || ".";
  const pedido = String(texto || "").trim();
  if (!pedido) return `🔎 Decime qué buscás: ${p}buscarcomando sticker, o el nombre de un comando aunque no sepas bien cómo se escribe.`;
  const dicho = pedido.slice(0, 30);
  const lineas = comandosParecidos(pedido, contexto);
  const tema = temaParecido(pedido, { ...contexto, plugins: contexto.plugins || cargados.plugins }, p);
  const alTema = tema && `${tema.emoji} ${p}menu ${tema.clave}`;
  if (!lineas.length) return alTema ? `🔎 Para «${dicho}» hay un tema en el menú: ${alTema}` : `🤔 No encontré ningún comando parecido a «${dicho}». Probá con otra palabra, o mirá ${p}menu.`;
  return [`🔎 *Lo más parecido a «${dicho}»*`, ...lineas, ...(alTema ? [`📂 También hay un tema: ${alTema}`] : []), SEPARADOR, `${p}menu para ver los temas`].join("\n");
}

// ---------- the replies ----------

const normalizar = (t) =>
  String(t || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .replace(/^[+.]+/, "");

const TODO = new Set(["todo", "todos", "completo", "all"]);

// The topic someone asked for, by its key or an alias: lowercase, accents and a leading "+" or "." don't matter.
export function buscarTema(pedido, secciones = seccionesDelMenu()) {
  const t = normalizar(pedido);
  if (!t) return null;
  return secciones.find((s) => normalizar(s.clave) === t || s.alias.some((a) => normalizar(a) === t)) || null;
}

const textoSeccion = (seccion) => [`${seccion.emoji} *${seccion.titulo}*`, seccion.nota, ...seccion.renglones.map(({ texto }) => texto)].filter(Boolean).join("\n");

const cabecera = (nombre) => `👋 *Hola${nombre ? `, ${nombre}` : ""}* — soy Claudia (${[configuracion.botVersion, `${getTotalUsers()} usuarios`].filter(Boolean).join(" · ")})`;

function filasDeTemas(temas) {
  const filas = [];
  for (let i = 0; i < temas.length; i += MENU.TEMAS_POR_FILA) {
    filas.push(
      temas
        .slice(i, i + MENU.TEMAS_POR_FILA)
        .map((s) => `${s.emoji} ${s.clave}`)
        .join(" · "),
    );
  }
  return filas;
}

// .menu: who, what's used most, the topics this person can see and the other menus, on one screen.
function indice({ secciones, usedPrefix, nombre, contexto, ranking }) {
  const temas = secciones.filter((s) => s.clave !== "menus" && puedeVer(s, contexto) && seOfrece(s, contexto));
  const lineas = [cabecera(nombre), "", `⭐ *${TITULO_RANKING[ranking.fuente]}*`, ...ranking.lineas];
  if (configuracion.geminiApiKey && contexto.datosChat?.charla !== 0) lineas.push(`💬 Y a mí hablame nombrándome: "claudia, …"`);
  if (contexto.isGroup && !contexto.isBotAdmin) lineas.push("⚠️ Acá no soy admin: muchos comandos no andan hasta que me hagan admin del grupo.");
  lineas.push("", `📂 *Temas* — escribí ${usedPrefix}menu y el tema:`, ...filasDeTemas(temas), "", `📜 *Todo junto:* ${usedPrefix}menu todo`);
  // The other menus that work here: .menuventas only in groups.
  const menus = secciones.filter((s) => s.clave === "menus");
  const otros = entradasDelMenu(usedPrefix, menus)
    .map((e) => e.cmd)
    .filter((cmd) => puedeCorrerAca(cmd, contexto));
  if (otros.length) lineas.push(`🗂️ *Otros menús:* ${otros.map((cmd) => `${usedPrefix}${cmd}`).join(" · ")}`);
  return lineas.join("\n");
}

// What .menu answers: the index with nothing after it, one topic, or everything with "todo". None of them offers a
// topic the group's switches stop. The 🔒 marks go on any of them. "bloqueados" are the commands blocked in this group
// (empty outside blacklist mode). A word that isn't a topic gets the topic and the commands like it (temaParecido,
// comandosParecidos), and with neither, the topics.
export function textoMenu({ pedido = "", usedPrefix = ".", nombre = "", chatId = null, isGroup = false, datosChat = null, isBotAdmin = true, isMod = false, isAdmin = false, isOwner = false, bloqueados = new Set(), plugins = cargados.plugins, ahora = new Date() } = {}) {
  const secciones = seccionesDelMenu(usedPrefix, plugins);
  const contexto = { isGroup, datosChat, isBotAdmin, isMod, isOwner, plugins };
  const tema = String(pedido || "").trim().split(/\s+/)[0];
  const visibles = secciones.filter((s) => puedeVer(s, contexto) && seOfrece(s, contexto));
  const pie = `${SEPARADOR}\n${usedPrefix}menu para volver · ${usedPrefix}menu todo para verlo todo`;
  let texto;

  if (!normalizar(tema)) {
    const ranking = lineasMasUsadas({ usedPrefix, chatId, isGroup, datosChat, isBotAdmin, bloqueados, plugins, ahora });
    texto = indice({ secciones, usedPrefix, nombre, contexto, ranking });
  } else if (TODO.has(normalizar(tema))) {
    texto = [cabecera(nombre), ...visibles.map(textoSeccion)].join(`\n${SEPARADOR}\n`);
  } else {
    const seccion = buscarTema(tema, secciones);
    if (!seccion) {
      const parecido = temaParecido(pedido, contexto, usedPrefix);
      const parecidos = comandosParecidos(pedido, { usedPrefix, isGroup, datosChat, isBotAdmin, isOwner, isAdmin, isMod, bloqueados, plugins });
      const temas = visibles.filter((s) => s.clave !== "menus");
      if (parecido || parecidos.length) {
        const buscabas = parecido ? ` ¿Buscabas ${parecido.emoji} ${usedPrefix}menu ${parecido.clave}?` : "";
        texto = [`🔎 No tengo el tema *${String(pedido).trim().slice(0, 30)}*.${buscabas}`, ...(parecidos.length ? ["Estos comandos se le parecen:", ...parecidos] : []), pie].join("\n");
      } else {
        texto = `🤔 No tengo el tema *${tema.slice(0, 30)}*. Los temas son:\n${filasDeTemas(temas).join("\n")}\n\n${usedPrefix}menu todo para verlo todo.`;
      }
    } else if (!puedeVer(seccion, contexto)) {
      texto = seccion.para === "owner" ? "🥷 Ese tema es solo del owner del bot." : "🛡️ Ese tema es para admins y moderadores del grupo.";
    } else if (!seOfrece(seccion, contexto)) {
      texto = textoApagado(seccion, contexto, usedPrefix);
    } else {
      texto = `${textoSeccion(seccion)}\n${pie}`;
    }
  }
  // The games switched off one by one in this group (.juego) get their mark too; in private there are none.
  return marcarBloqueados(texto, usedPrefix, bloqueados, isGroup ? comandosApagados(datosChat) : new Set());
}
