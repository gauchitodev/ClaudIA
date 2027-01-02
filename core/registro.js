// The plugins a bot has loaded, by name, and what the engine asks of them: what each keeps, which answer to a command,
// and the order their hooks run in. No imports and nothing done on load.

// A bot's plugins. An object that holds them, and not the plugins themselves: hot reloading swaps them.
export function crearRegistro() {
  const estados = new Map();
  return {
    plugins: {},
    // What's kept under a name while the bot runs, made with crear() the first time it's asked for: the same object
    // every time. What a plugin declares (plugin.estado) is here under the name it's loaded by, and the dispatcher hands
    // it over with each message (despachador.js). A plugin's file is imported again as a new module when it changes
    // (cargador.js), and a variable of its own starts over: an open round was lost that way, with its timer running on.
    estadoDe(nombre, crear) {
      if (!estados.has(nombre)) estados.set(nombre, crear());
      return estados.get(nombre);
    },
  };
}

// The plugins that answer to a command.
export const losQueAtienden = (comando, plugins) => Object.values(plugins || {}).filter((plugin) => plugin?.cmd && plugin.cmd.includes(comando));

// Whether every plugin that answers to a command carries a flag: one that shares the command and doesn't carry it isn't
// let through along with the rest.
export function todosLlevan(bandera, comando, plugins) {
  const suyos = losQueAtienden(comando, plugins);
  return suyos.length > 0 && suyos.every((plugin) => plugin[bandera]);
}

// The order the hooks (plugin.before) run in. The moderation ones (plugin.moderacion) go first, so what they delete
// reaches no other hook; right after them, what has to see each message as soon as it's known to stay
// (plugin.trasModeracion); then the games played with plain messages (plugin.jugadas), which take their moves and mark
// them before any other sees them: one message, one game. What has to know all that (plugin.alFinal) goes last. The
// rest keep the order they were loaded in, which hot reloading changes.
export function hooksEnOrden(plugins) {
  const hooks = Object.values(plugins || {}).filter((plugin) => typeof plugin?.before === "function");
  const moderacion = hooks.filter((plugin) => plugin.moderacion);
  const trasModeracion = hooks.filter((plugin) => plugin.trasModeracion && !moderacion.includes(plugin));
  const tomados = new Set([...moderacion, ...trasModeracion]);
  const jugadas = hooks.filter((plugin) => plugin.jugadas && !tomados.has(plugin));
  for (const plugin of jugadas) tomados.add(plugin);
  const alFinal = hooks.filter((plugin) => plugin.alFinal && !tomados.has(plugin));
  for (const plugin of alFinal) tomados.add(plugin);
  const resto = hooks.filter((plugin) => !tomados.has(plugin));
  return [...moderacion, ...trasModeracion, ...jugadas, ...resto, ...alFinal];
}
