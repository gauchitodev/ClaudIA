import * as core from "#core";
import { cargados } from "./plugins-cargados.js";

// What a command is, read from a message's text, the same way everywhere (core/comandos.js), with ClaudIA's own plugins
// to tell which ones exist. handle-message.js runs it, the hooks that take plain text leave it alone (the games'
// answers, the hashtags, the sales), and Claudia and her memory tell it apart from chat (esComando, fueComando).
//
// Every name the plugins declare is already clean, in a single form (test/menus.test.mjs), and every plugin that tells
// its names apart says which are one command (test/mismo-comando.test.mjs). The names the database kept from before went
// through limpiarNombre once (database-schema.js).
export { PREFIJOS, limpiarNombre, limpiarPalabra, leerInterruptor, pareceComando, comandosDelPlugin, agruparPor, leerEntero, normalizarComando } from "#core";

export const parsearComando = (texto, prefijos = core.PREFIJOS) => core.parsearComando(texto, { prefijos, plugins: cargados.plugins });
export const comandoDeclarado = (nombre, plugins = cargados.plugins) => core.comandoDeclarado(nombre, plugins);
// The blocks of .bladd (database-functions.js) and their 🔒 in the menu ask by any of them.
export const nombresDelComando = (nombre, plugins = cargados.plugins) => core.nombresDelComando(nombre, plugins);
export const esComando = (texto) => core.esComando(texto, { plugins: cargados.plugins });

// Whether a message of Claudia's memory (lib/contexto-chat.js) was a bot command or what the bot sent that isn't her
// chat (an answer to a command, a game, a notice: lib/envios.js marks those), for .resumen and the glances to leave it
// out. A command is told as it came, by its text as typed (plugins/_memoria-corta.js marks it): the stored text carries
// its mentions as names, and "@Sol ¿venís?" read as "@" and the command .sol, so whatever someone said to Sol dropped
// out of both. What carries no mark (a message kept by a version from before the marks) goes by its text.
// Here and not with the memory: start-process.js loads that one, and has to start with no package installed.
export const fueComando = (entrada) => entrada.comando ?? esComando(entrada.texto);
