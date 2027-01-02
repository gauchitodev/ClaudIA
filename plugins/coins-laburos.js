import { textoLaburos, textoRubro, buscarOficio, buscarRubro, tomarLaburo, renunciar } from "../lib/laburos.js";
import { cobrarConEscena, anotarMensajeDeEscena, elegirEnEscena } from "../lib/escenas.js";
import { marcarMensajeDeJuego } from "../lib/mensajes-de-juego.js";
import { jornadaDelPatron, cobrarComoEmpleado, renunciarAlPuesto, EMPRESAS } from "../lib/empresas.js";

const plugin = {};
plugin.cmd = ["laburos", "laburo", "trabajo", "trabajos", "cobrar", "renunciar", "elegir"];
// .laburos <oficio> takes it as .laburo does, and either alone lists them: one command (lib/comandos.js).
plugin.comandos = [["laburos", "laburo", "trabajo", "trabajos"], ["cobrar"], ["renunciar"], ["elegir"]];
plugin.economia = true;
plugin.onlyGroup = true;
plugin.menu = { tema: "coins", uso: ".laburos", emoji: "💼", hace: "Los 25 oficios por rubro y cuánto paga hoy cada uno; .laburos campo (o ruta, barrio, noche, oficina, vocacion) cuenta los de un rubro y la empresa que funda cada uno. .laburo <oficio> agarra uno, .cobrar cobra el sueldo del día y .renunciar lo deja; lo que aprendiste en cada oficio queda guardado para cuando vuelvas. Con el pueblo prendido, algunos cobros vienen con una escena del oficio: se contesta con el número (o .elegir 2), y lo que elegís paga más o menos y te hace fama, y un apodo." };

plugin.run = async (m, { client, command, args }) => {
  const cmd = command.toLowerCase();

  // .elegir 2: the answer to the scene a payday came with, for whoever would rather not send a bare number.
  if (cmd === "elegir") {
    const r = elegirEnEscena(m.chat, m.sender, Number(args[0]));
    if (!r) return client.sendText(m.chat, "No tenés ninguna escena para resolver. Aparecen a veces al cobrar el sueldo (.cobrar).", m);
    return client.sendText(m.chat, r.ok ? r.texto : `❌ ${r.error}`, m);
  }

  if (cmd === "cobrar") {
    // Whoever works in a company (lib/empresas.js) is paid by it, from its cash box, and their shift bills for it.
    // With no money there for the wage, they collect their trade's wage as always, after the notice to the owner.
    const empleado = cobrarComoEmpleado(m.chat, m.sender);
    if (empleado && !empleado.sinCaja) return client.sendText(m.chat, empleado.ok ? empleado.mensaje : `❌ ${empleado.error}`, m, empleado.mentions ? { mentions: empleado.mentions } : {});
    // One pay a day: paid as an employee and then out of the company (they quit, or were fired), the trade's waits,
    // since the employee's pay is noted in their trade's row (the post's trade is theirs: lib/empresas.js).
    // The trade's own payday: the day's event or, some days, a scene to answer (lib/escenas.js).
    const r = cobrarConEscena(m.chat, m.sender);
    const propio = r.ok ? r.mensaje : `❌ ${r.error}`;
    let texto = propio;
    let mentions = empleado?.mentions || [];
    if (empleado) texto = `${empleado.aviso}\n\n${propio}`;
    else {
      // A company owner (lib/empresas.js) also works their day's shift for it, with or without a wage of their own.
      // A good that breaks down comes with the town's mechanics to pick from (lib/servicios.js): they're tagged.
      const jornada = jornadaDelPatron(m.chat, m.sender);
      if (jornada?.ok) {
        texto = `${r.ok ? `${r.mensaje}\n\n` : ""}${jornada.mensaje}`;
        mentions = jornada.mentions || [];
      }
    }
    const enviado = await client.sendText(m.chat, texto, m, mentions.length ? { mentions } : {});
    // The message a scene went out as is noted: a number quoting it answers it, whatever else is being played.
    if (r.escena) {
      anotarMensajeDeEscena(m.chat, m.sender, enviado?.key?.id);
      marcarMensajeDeJuego(enviado?.key?.id, null, { juego: "escena" });
    }
    return;
  }

  if (cmd === "renunciar") {
    // With a post in a company, that's what they leave: the trade stays, and a second .renunciar leaves it.
    const puesto = renunciarAlPuesto(m.chat, m.sender);
    if (puesto) return client.sendText(m.chat, puesto.mensaje, m, { mentions: puesto.mentions });
    const r = renunciar(m.chat, m.sender);
    return client.sendText(m.chat, r.ok ? r.mensaje : `❌ ${r.error}`, m);
  }

  // .laburos / .laburo with no name → the list; .laburos <rubro> → that rubro's trades; .laburo <name> → take it. A
  // word that is both ("oficina") is the rubro with .laburos and the trade with .laburo.
  const clave = buscarOficio(args.join(" "));
  const rubro = buscarRubro(args.join(" "));
  if (rubro && (!clave || ["laburos", "trabajos"].includes(cmd))) return client.sendText(m.chat, textoRubro(m.chat, m.sender, rubro, (k) => EMPRESAS[k] || null), m);
  if (!clave) {
    if (args.length > 0) return client.sendText(m.chat, "Ese laburo no existe. Mirá la lista con .laburos", m);
    return client.sendText(m.chat, textoLaburos(m.chat, m.sender), m);
  }
  const r = tomarLaburo(m.chat, m.sender, clave);
  await client.sendText(m.chat, r.ok ? r.mensaje : `❌ ${r.error}`, m);
};

export default plugin;
