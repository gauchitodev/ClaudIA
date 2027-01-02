import { parsearComando, pareceComando, esComando, PREFIJOS } from "./comandos.js";
import { soloConocidos } from "./conocidos.js";
import { hooksEnOrden, losQueAtienden } from "./registro.js";

// The engine: a message in; out of it, the hooks that see it and the command it runs. It knows nothing of WhatsApp, of
// a database nor of any feature. Where the messages come from, who whoever wrote is, the switches and every notice come
// from the bot built on it.

// What a step returns to stop the message there.
export const CORTAR = Symbol("cortar");
// The same, once what it sent is out.
export const cortarTras = (promesa) => Promise.resolve(promesa).then(() => CORTAR);

// A message that got to the bot more than this after it was sent is dropped: the bot was offline, or the connection
// stalled.
export const VIEJO_S = 60;

const esPromesa = (x) => typeof x?.then === "function";

// Who may run a plugin, and where, by its flags and in this order. textos says what to answer to each.
const PERMISOS = [
  ["onlyOwner", (c) => c.isOwner],
  ["onlyGroup", (c) => c.m.isGroup],
  // What's known of the group may be stale: before turning it down, it's asked again, and the answer stays for the
  // plugins that come after.
  ["botAdmin", (c, transporte) => c.isBotAdmin || Promise.resolve(transporte.botEsAdmin?.(c)).then((loEs) => (c.isBotAdmin = Boolean(loEs)))],
  ["onlyAdmin", (c) => c.isAdmin],
  ["onlyMod", (c) => c.isMod],
];

const OPCIONES = ["registro", "prefijos", "transporte", "datosDe", "quienEs", "pasos", "hooksDe", "buscarAfuera", "pluginsPara", "politicas", "textos", "al", "envolver"];
const TRANSPORTE = ["recibir", "normalizar", "atraso", "deAntes", "esAviso", "botEsAdmin"];
const ETAPAS = ["alLlegar", "conDatos", "conPermisos", "trasModeracion", "antesDelComando", "conComando"];
const AL = ["descartar", "noExiste", "correr"];

// A bot's dispatcher: atender(client, message).
//   registro    its plugins (crearRegistro), and what each keeps (plugin.estado).
//   transporte  { recibir, normalizar, atraso, deAntes, esAviso, botEsAdmin }: the messages as their network brings them.
//   datosDe     what's kept of who wrote and where, for the steps and the plugins: whatever it returns gets to them.
//   quienEs     what they are there: { isOwner, isAdmin, isMod, isBotAdmin… }, the same way.
//   pasos       what the bot does between one stage and the next, each a list of steps (c) => CORTAR or nothing:
//               alLlegar, conDatos, conPermisos, trasModeracion, antesDelComando, conComando.
//   hooksDe     the hooks a message gets to, out of all of them in order.
//   buscarAfuera, pluginsPara   a command that no plugin declares, and which of the ones that answer may.
//   politicas   what keeps a plugin from running besides who asks: (plugin, c) => nothing, or the function that says why.
//   textos      what's answered to whoever lacks each permission, by its flag. One that isn't there isn't answered.
//   al          { descartar, noExiste, correr }: told of a message dropped, a command nobody has, one about to run.
//   envolver    around what a command sends.
// Any of them may answer with a promise, as one that asks a slow database does, and one that fails stops the message
// there and goes to the log: atender never rejects. Only transporte's have to answer at once, but for botEsAdmin.
// What has nothing to wait for answers at once and the message goes on in the same turn: awaiting each would let another
// chat's message in between.
export function crearDespachador(opciones) {
  const {
    registro,
    prefijos = PREFIJOS,
    transporte = {},
    datosDe = () => ({}),
    quienEs = () => ({}),
    pasos = {},
    hooksDe = (c, hooks) => hooks,
    buscarAfuera = () => null,
    pluginsPara = (c, plugins) => plugins,
    politicas = [],
    textos = {},
    al = {},
    envolver = (c, hacer) => hacer(),
  } = opciones;
  soloConocidos("crearDespachador", "sus opciones", opciones, OPCIONES);
  soloConocidos("crearDespachador", "transporte", transporte, TRANSPORTE);
  soloConocidos("crearDespachador", "pasos", pasos, ETAPAS);
  soloConocidos("crearDespachador", "al", al, AL);
  const leer = () => ({ prefijos, plugins: registro.plugins });

  // The steps of a stage, one after another: true once one stops the message (or a promise of it), false otherwise.
  const seCorta = (etapa, c, desde = 0) => {
    const lista = pasos[etapa] || [];
    for (let i = desde; i < lista.length; i++) {
      const dicho = lista[i](c);
      if (esPromesa(dicho)) return dicho.then((x) => x === CORTAR || seCorta(etapa, c, i + 1));
      if (dicho === CORTAR) return true;
    }
    return false;
  };

  // The name of each plugin that keeps something (plugin.estado), noted as they're listed: one loaded again halfway
  // through a message isn't in the registry any more by its turn. One from outside (buscarAfuera) keeps nothing here.
  const nombres = new WeakMap();
  const anotados = (lista) => {
    for (const plugin of lista) if (plugin.estado) nombres.set(plugin, Object.keys(registro.plugins).find((nombre) => registro.plugins[nombre] === plugin));
    return lista;
  };

  // What a plugin gets along with the message: a copy of its own of everything known by then, and what it keeps.
  const paraPlugin = (plugin, { m, ...resto }) => (nombres.has(plugin) ? { ...resto, estado: registro.estadoDe(nombres.get(plugin), plugin.estado) } : resto);

  // A hook that throws takes only itself down.
  const correrHook = async (plugin, c) => {
    try {
      await plugin.before(c.m, paraPlugin(plugin, c));
    } catch (e) {
      console.error("[hooks] ERROR:", e);
    }
  };

  // What keeps a plugin from running: nothing, or the function that says why.
  const loFrena = async (plugin, c) => {
    for (const [bandera, loTiene] of PERMISOS) {
      if (!plugin[bandera]) continue;
      const tiene = loTiene(c, transporte);
      if (!(esPromesa(tiene) ? await tiene : tiene)) return () => (textos[bandera] ? c.client.sendText(c.m.chat, textos[bandera], c.m) : undefined);
    }
    for (const politica of politicas) {
      const dicho = politica(plugin, c);
      const aviso = esPromesa(dicho) ? await dicho : dicho;
      if (aviso) return aviso;
    }
    return null;
  };

  return async function atender(client, crudo) {
    if (!crudo) return;
    let m = crudo;
    try {
      transporte.recibir?.(client, crudo);
      m = transporte.normalizar?.(client, crudo) || m;
      const c = { client, m };

      let fin = seCorta("alLlegar", c);
      if (fin && (await fin)) return;

      // Too old, or a command from while the bot was offline. Returned without the await, here and in noExiste, what
      // fails would get past the catch below.
      if (transporte.atraso?.(m) > VIEJO_S) return await al.descartar?.(c);
      if (transporte.deAntes?.(m) && esComando(m.text, leer())) return await al.descartar?.(c);
      // Nobody to answer to, and not a notice of the group's either.
      if (!m.sender && !transporte.esAviso?.(m)) return;

      const datos = datosDe(c);
      Object.assign(c, esPromesa(datos) ? await datos : datos);
      fin = seCorta("conDatos", c);
      if (fin && (await fin)) return;

      Object.assign(c, await quienEs(c));
      fin = seCorta("conPermisos", c);
      if (fin && (await fin)) return;

      c.text = m.text || "";
      c.args = c.text.trim().split(/\s+/);

      // The hooks, the moderation first. What it deleted (m.moderado) reaches no other, but for the ones that ask for
      // it (plugin.trasModeracion), and doesn't run as a command.
      const losQueVen = hooksDe(c, anotados(hooksEnOrden(registro.plugins)));
      const hooks = esPromesa(losQueVen) ? await losQueVen : losQueVen;
      for (const plugin of hooks.filter((p) => p.moderacion)) await correrHook(plugin, c);
      fin = seCorta("trasModeracion", c);
      if (fin && (await fin)) return;
      for (const plugin of hooks.filter((p) => !p.moderacion)) {
        if (m.moderado && !plugin.trasModeracion) continue;
        await correrHook(plugin, c);
      }
      if (m.moderado) return;
      fin = seCorta("antesDelComando", c);
      if (fin && (await fin)) return;

      // The command. What isn't one is someone talking.
      const pedido = parsearComando(m.text, leer());
      if (!pedido) return;
      Object.assign(c, { usedPrefix: pedido.prefijo, command: pedido.comando, args: pedido.args, text: pedido.texto, textoCompleto: pedido.textoCompleto });
      let candidatos = anotados(losQueAtienden(c.command, registro.plugins));
      // Not after "@": that's a mention, unless a plugin declares the word.
      if (!candidatos.length && c.usedPrefix !== "@") {
        const buscado = buscarAfuera(c);
        const deAfuera = esPromesa(buscado) ? await buscado : buscado;
        if (deAfuera) candidatos = [deAfuera];
      }
      const losQuePueden = pluginsPara(c, candidatos);
      candidatos = esPromesa(losQuePueden) ? await losQuePueden : losQuePueden;
      if (!candidatos.length && (c.usedPrefix === "@" || !pareceComando(c.command))) return;

      fin = seCorta("conComando", c);
      if (fin && (await fin)) return;
      if (!candidatos.length) return await al.noExiste?.(c);

      // Every plugin that answers to it. What one lacks stops only that one, and why is told once, at the end, and only
      // if none got to run: two that share a command neither hide each other nor send two notices.
      let corrioAlguno = false;
      let avisar = null;
      for (const plugin of candidatos) {
        if (!plugin.run) continue;
        const aviso = await loFrena(plugin, c);
        if (aviso) {
          avisar ??= aviso;
          continue;
        }
        // Before running: a command that then fails was still asked for. Once, however many plugins answer.
        const contado = corrioAlguno ? null : al.correr?.(c);
        if (esPromesa(contado)) await contado;
        corrioAlguno = true;
        await envolver(c, () => plugin.run(m, paraPlugin(plugin, c)));
      }
      if (!corrioAlguno && avisar) await envolver(c, avisar);
    } catch (e) {
      console.error(e);
    }
  };
}
