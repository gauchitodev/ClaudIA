import { cargados } from "./plugins-cargados.js";

// What a command is, read from a message's text, the same way everywhere: handle-message.js runs it, the hooks that
// take plain text leave it alone (the games' answers, the hashtags, the sales), and Claudia and her memory tell it
// apart from chat (lib/contexto-chat.js, esComando). There used to be four ways: "...pero bueno" was the command
// "..pero" for the dispatcher, which answered that it doesn't exist, and "@Ana c" a command for the trivia.
//
// Nothing done on load, and no imports but lib/plugins-cargados.js, which has none: lib/contexto-chat.js imports this,
// and start-process.js loads that one too. The plugins are read on each call: hot reloading swaps them.

// The prefixes a command starts with. They were a global that arranque.js set, and every test set up again; nothing
// changes them.
export const PREFIJOS = Object.freeze([".", "/", "@"]);

// Characters a keyboard or WhatsApp slips in without showing them, and the punctuation that stays glued to a command
// (".menu?", ".ttt!"): neither is part of its name.
const INVISIBLES = /[​-‍⁠﻿]/g;
const PUNTUACION_FINAL = /[?!.,;:¿¡…]+$/u;

// A command's name as the plugins declare it: no invisibles, no punctuation at the end, no accents, lowercase. With
// the accents out, ".póker", ".menú" and ".recordá" are .poker, .menu and .recorda, and each plugin declares a single
// form (test/menus.test.mjs keeps every declared name already like this): twenty of them declared every name twice,
// and the copies went on into the sections and the games' catalogue. The ñ goes with them (.cumpleaños, .cumpleanos).
// Also for names read from a text that a person wrote (the menu's lines, lib/menu.js) and for the ones kept in the
// database (database-schema.js puts the old ones through it once).
export const limpiarNombre = (nombre) =>
  String(nombre)
    .replace(INVISIBLES, "")
    .replace(PUNTUACION_FINAL, "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

// What comes after a command, a word or a few (a roulette bet, a horse, a cell, a market's option, .poker salir), read
// the way its name is: ".ruleta 20 rojo!" bets on "rojo" as ".ruleta!" is .ruleta. Each game used to lower the case
// and take the accents out on its own, and a sign at the end left "rojo." unknown, or a "carta." duel at dice.
export const limpiarPalabra = (texto) => limpiarNombre(String(texto ?? "").trim()).trim();

// The word of a switch (.juegos, .iniciativa, .juego mines off and the rest): true to turn it on, false to turn it off,
// null for anything else. Read as the command's name is: ".juegos off." and ".iniciativa Sí!" said nothing they knew,
// as ".juegos!" runs .juegos. Each switch used to keep its own copy of these words.
const PRENDER = new Set(["on", "prender", "activar", "si"]);
const APAGAR = new Set(["off", "apagar", "desactivar", "no"]);
export function leerInterruptor(palabra) {
  const p = limpiarPalabra(palabra);
  return PRENDER.has(p) ? true : APAGAR.has(p) ? false : null;
}

// A message's text as a command: { prefijo, comando, args, texto, textoCompleto }, or null when it isn't one. The
// prefix goes first (" .menu" isn't one), and the name against it or after spaces: ". actividad" reads exactly as
// ".actividad", as it did before the parser was one. With spaces, though, only a command some plugin declares:
// ". hola" is someone talking, and used to get "ese comando no existe". A line break or another prefix after it is
// always talking (".\nhola", "...pero bueno"). "args" and "texto" are what the plugins always got: the words, and them
// joined by single spaces. "textoCompleto" is what follows the name as it was typed, line breaks included, trimmed at
// the ends: for the commands that send or keep free text (.reglas set, .avisartodos, .say).
export function parsearComando(texto, prefijos = PREFIJOS) {
  const crudo = String(texto ?? "");
  const prefijo = prefijos.find((p) => p && crudo.startsWith(p));
  if (!prefijo) return null;
  const resto = crudo.slice(prefijo.length);
  const pegado = resto.match(/^(\S+)([\s\S]*)$/);
  // Spaces or tabs, not a line break: a lone "." and then a paragraph is talking.
  const separado = pegado ? null : resto.match(/^[^\S\r\n]+(\S+)([\s\S]*)$/);
  const partes = pegado || separado;
  if (!partes || prefijos.some((p) => p && partes[1].startsWith(p))) return null;
  const comando = limpiarNombre(partes[1]);
  if (!comando || (separado && !comandoDeclarado(comando))) return null;
  const textoCompleto = partes[2].trim();
  const args = textoCompleto ? textoCompleto.split(/\s+/) : [];
  return { prefijo, comando, args, texto: args.join(" "), textoCompleto };
}

// Whether a name looks like a command: letters, digits or "@" only, and some letter. ".5 kilos", ".foo_bar" or
// ".jaja😂" don't, so nobody is told those commands don't exist. Declared names that don't (.18) still run.
export const pareceComando = (nombre) => /^[\p{L}\p{N}@]+$/u.test(nombre) && /\p{L}/u.test(nombre);

// Whether some plugin answers to the command.
export const comandoDeclarado = (nombre, plugins = cargados.plugins) => Object.values(plugins || {}).some((plugin) => Array.isArray(plugin?.cmd) && plugin.cmd.includes(nombre));

// The commands a plugin answers to, each as the list of its names. A plugin whose names all do the same thing (an
// alias, a plural or a gendered form, the same thing with an option written into the name: .sortear3, .playya,
// .salmo) is one command and says nothing. One that answers several under one run declares how its names split
// (plugin.comandos): another move of the same game (.pedir, .plantarse), undoing what the other does (.desilenciar),
// another effect, network or top. A name that also does another's job with some words after it goes with it (.pin
// quitar unpins, .nota borrar is .notas borrar): otherwise blocking one leaves the job to the other. A list shown when
// nothing is given (.vendo alone shows the sales) doesn't make two commands one. test/mismo-comando.test.mjs makes
// every plugin that tells its names apart declare it, each name in one command of its own plugin.
export const comandosDelPlugin = (plugin) => (!Array.isArray(plugin?.cmd) ? [] : Array.isArray(plugin.comandos) ? plugin.comandos : [plugin.cmd]);

// Every name of the command a name belongs to, as its plugin orders them: what's kept per command is asked by any of
// them (the blocks of .bladd, database-functions.js, and their 🔒 in the menu), so a block kept as .genero holds
// .setgenero, an alias that came later, and one kept as .rifle holds .kick. A name more than one plugin answers to
// brings the names of each; one no plugin declares (an app of the hive, a name that's gone) is only itself.
export function nombresDelComando(nombre, plugins = cargados.plugins) {
  const nombres = [];
  for (const plugin of Object.values(plugins || {})) {
    if (!Array.isArray(plugin?.cmd) || !plugin.cmd.includes(nombre)) continue;
    for (const grupo of comandosDelPlugin(plugin)) if (grupo.includes(nombre)) nombres.push(...grupo);
  }
  return nombres.length ? [...new Set(nombres)] : [nombre];
}

// Names grouped by what a plugin makes of each one (the switch it turns, the network whose card it shows): the ones
// that come to the same thing are one command, in the order they're declared. For plugin.comandos.
export function agruparPor(nombres, clave) {
  const grupos = new Map();
  for (const nombre of nombres) {
    const k = clave(nombre);
    grupos.set(k, [...(grupos.get(k) || []), nombre]);
  }
  return [...grupos.values()];
}

// Whether a text is a command: one a plugin declares, or, after "." or "/", a name that looks like one (it gets the "no
// such command" answer). "@" is also a prefix, but a message that starts by mentioning someone ("@59899… vení") is
// chat: with "@" it only counts when a plugin declares the word after it.
export function esComando(texto) {
  const pedido = parsearComando(texto);
  if (!pedido) return false;
  return comandoDeclarado(pedido.comando) || (pedido.prefijo !== "@" && pareceComando(pedido.comando));
}

// A whole number as people write it here: "1000", or with dots for the thousands ("1.000", "10.000.000"). A decimal,
// a comma, letters glued to it or a dot out of place give null: "1,000", "2.5", "100coins", "1k", "1.0000". It used to
// be parseInt, which read "1.000" as 1. A minus sign only where it means something (negativos: .ajustar). The sign
// glued at the end goes, as on a command's name: ".ruleta 20." asked how much, and ".poker 100." showed the help.
export function leerEntero(texto, { negativos = false } = {}) {
  const t = String(texto ?? "").replace(INVISIBLES, "").trim().replace(PUNTUACION_FINAL, "");
  const m = t.match(/^(-?)(\d+|\d{1,3}(?:\.\d{3})+)$/);
  if (!m || (m[1] && !negativos)) return null;
  const n = Number(`${m[1]}${m[2].replaceAll(".", "")}`);
  return Number.isSafeInteger(n) ? n : null;
}

// A command written down to keep it (.bladd, .bldel): with or without its prefix, cleaned like a typed one, so the one
// kept is the one the dispatcher compares.
export function normalizarComando(texto, prefijos = PREFIJOS) {
  let nombre = String(texto ?? "").trim();
  const prefijo = prefijos.find((p) => p && nombre.startsWith(p));
  if (prefijo) nombre = nombre.slice(prefijo.length);
  return limpiarNombre(nombre);
}
