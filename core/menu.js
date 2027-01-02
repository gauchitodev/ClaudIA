import { limpiarNombre, limpiarPalabra } from "./comandos.js";
import { soloConocidos } from "./conocidos.js";

// A bot's menu, out of what each of its plugins says of its own commands (plugin.menu). It's put together when someone
// asks: a plugin that didn't load isn't in it, a new one is without touching anything else, and one loaded again as its
// file changed says what it says now.
//
// plugin.menu is a line, or a list of them:
//   tema    the topic it goes in, by its key; "comandos" without it.
//   uso     how it's written, with a dot for the prefix: ".clima <ciudad>". What isn't a command has none ("#queja").
//   emoji   what goes after it, if anything.
//   hace    what it does: a text, or a function that writes it each time, given the prefix.
//   tras    the command it goes right after. Without it, at the end of its topic.
// Whatever else a line carries is the bot's own, and comes out with it.

const decir = (texto, prefijo) => String((typeof texto === "function" ? texto(prefijo) : texto) ?? "");

// Every command in how a line is used takes the prefix it's asked with (".unavez / .uv"). In what it does they stay as
// they're written: with that prefix too, it's a function.
const COMANDOS_DEL_USO = /(^|\s)\.(?=[\p{L}\p{N}])/gu;

// A plugin's lines: each as it's shown (texto) and in parts, with its plugin, the command it's about (null when it isn't
// one) and the name the order goes by (that command, or the first word as it is). One that can't be read leaves its
// plugin out, and not everyone without a menu.
function renglonesDe(archivo, plugin, prefijo) {
  try {
    return [plugin?.menu ?? []].flat().map((renglon) => {
      const primera = renglon.uso.split(/\s/)[0];
      const comando = primera.startsWith(".") ? limpiarNombre(primera.slice(1)) : null;
      const uso = renglon.uso.replace(COMANDOS_DEL_USO, (_, antes) => `${antes}${prefijo}`);
      const hace = decir(renglon.hace, prefijo);
      const texto = `▸ ${[uso, renglon.emoji].filter(Boolean).join(" ")}${hace && ` – \`${hace}\``}`;
      return { tema: "comandos", ...renglon, plugin, comando, nombre: comando ?? primera, uso, hace, texto };
    });
  } catch (e) {
    console.error(`[menu] No se entienden los renglones del plugin ${archivo}, y quedan afuera:`, e);
    return [];
  }
}

// A topic's lines in their order: the ones it gives a place to (orden) and then the rest, as they were loaded, each
// followed by the ones that say they go after it (tras). One that goes after a line that isn't there is one of the rest.
function enOrden(renglones, orden = []) {
  const puestos = new Set();
  const poner = (renglon) => {
    if (puestos.has(renglon)) return;
    puestos.add(renglon);
    renglones.filter((otro) => otro.tras === renglon.nombre).forEach(poner);
  };
  for (const nombre of orden) renglones.filter((renglon) => renglon.nombre === nombre).forEach(poner);
  const nombres = new Set(renglones.map(({ nombre }) => nombre));
  renglones.filter(({ tras }) => !nombres.has(tras)).forEach(poner);
  // Left: the ones that go after each other, in a circle.
  renglones.forEach(poner);
  return [...puestos];
}

// The topics with their lines (renglones): the ones the bot has (temas), in its order, and then any other the lines
// name. One without lines isn't there. Of each:
//   clave    what the lines name it by.
//   titulo   its title; without it, the key.
//   nota     what goes under the title: a text, or a function, as what a line does.
//   orden    the commands with a place of their own in it, from the first on.
// What else the bot keeps in one comes out with it.
export function temasDelMenu(plugins, { temas = [], prefijo = "." } = {}) {
  const renglones = Object.entries(plugins || {}).flatMap(([archivo, plugin]) => renglonesDe(archivo, plugin, prefijo));
  const porTema = Map.groupBy(renglones, ({ tema }) => tema);
  const sueltos = [...porTema.keys()].filter((clave) => !temas.some((tema) => tema.clave === clave)).map((clave) => ({ clave }));
  return [...temas, ...sueltos]
    .filter(({ clave }) => porTema.has(clave))
    .map((tema) => ({ titulo: String(tema.clave).replace(/^./u, (letra) => letra.toUpperCase()), ...tema, nota: decir(tema.nota, prefijo), renglones: enOrden(porTema.get(tema.clave), tema.orden) }));
}

// A .menu for a bot that has none of its own, to put among its plugins: every topic, or the one asked for (".menu
// juegos"). The commands that ask for a role come out only for whoever has it, as the dispatcher lets them run. A
// group's come out in private too: it's where people ask how they're used. A bot with more to say in its menu makes one
// of its own out of temasDelMenu.
//   registro   its plugins (crearRegistro).
//   titulo     what it opens with.
//   temas      its topics, as temasDelMenu takes them. With none, the ones the lines name.
//   cmd        the names it answers to.
export function crearMenu(opciones) {
  const { registro, titulo = "📖 *Menú*", temas = [], cmd = ["menu", "ayuda"] } = opciones;
  soloConocidos("crearMenu", "sus opciones", opciones, ["registro", "titulo", "temas", "cmd"]);
  const textoDe = (tema) => [[tema.emoji, `*${tema.titulo}*`].filter(Boolean).join(" "), tema.nota, ...tema.renglones.map(({ texto }) => texto)].filter(Boolean).join("\n");

  return {
    cmd,
    run(m, { client, args = [], usedPrefix, isOwner, isAdmin, isMod }) {
      const leFaltaRol = ({ plugin }) => (plugin.onlyOwner && !isOwner) || (plugin.onlyAdmin && !isAdmin) || (plugin.onlyMod && !isMod);
      const visibles = temasDelMenu(registro.plugins, { temas, prefijo: usedPrefix })
        .map((tema) => ({ ...tema, renglones: tema.renglones.filter((renglon) => !leFaltaRol(renglon)) }))
        .filter((tema) => tema.renglones.length);
      if (!visibles.length) return client.sendText(m.chat, "Todavía no hay nada en el menú.", m);
      const pedido = limpiarPalabra(args.join(" "));
      const elegidos = pedido ? visibles.filter((tema) => limpiarPalabra(tema.clave) === pedido) : visibles;
      const texto = elegidos.length ? [titulo, ...elegidos.map(textoDe)].join("\n\n") : `Ese tema no lo tengo. Los que hay: ${visibles.map(({ clave }) => clave).join(", ")}.`;
      return client.sendText(m.chat, texto, m);
    },
  };
}
