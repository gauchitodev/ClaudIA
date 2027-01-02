import { apostarCarrera, textoCarrera, CARRERA } from "../lib/carrera.js";
import { textoLimitesCasino } from "../lib/casino.js";
import { pausa } from "../lib/pausas.js";
import { leerEntero } from "../lib/comandos.js";

const plugin = {};
plugin.cmd = ["carrera", "caballos"];
plugin.economia = true;
plugin.juego = true;
plugin.casino = true; // .casino off and the .horariojuegos schedule stop these
plugin.onlyGroup = true;
plugin.menu = { tema: "casino", uso: ".carrera 20 3", emoji: "🏇", hace: "La primera apuesta abre la carrera: cinco caballos, con cuotas que cambian en cada una." };

// .carrera <amount> <number or name>: the first bet opens the race; 45 s later it runs for everyone.
plugin.run = async (m, { client, args, chat }) => {
  // The amount as people write it here (lib/comandos.js): "1.000" is a thousand, and parseInt read it as 1.
  const cantidad = leerEntero(args[0]);
  if (cantidad === null) {
    const abierta = textoCarrera(m.chat);
    if (abierta) return client.sendMessage(m.chat, { text: abierta.texto, mentions: abierta.mentions }, { quoted: m });
    return client.sendText(
      m.chat,
      `🏇 *Carrera de caballos* — uso: .carrera <cantidad> <número o nombre del caballo>\n\nLa primera apuesta abre la carrera y muestra los cinco caballos con sus cuotas, que cambian en cada carrera. Se puede apostar hasta ${CARRERA.MAX_APUESTAS_POR_PERSONA} veces por persona, a distintos caballos si querés. A los ${CARRERA.SEGUNDOS} segundos largan y se corre para todos; el que acierta cobra su apuesta por la cuota.\n${textoLimitesCasino("apuesta")}\nEj: .carrera 20 3`,
      m,
    );
  }
  const r = apostarCarrera(m.chat, m.sender, cantidad, args.slice(1).join(" "), async ({ cuadros, resultado }) => {
    for (const cuadro of cuadros) {
      await client.sendMessage(m.chat, { text: cuadro });
      await pausa(2500);
    }
    await client.sendMessage(m.chat, { text: resultado.texto, mentions: resultado.mentions });
  });
  if (!r.ok) return client.sendText(m.chat, `❌ ${r.error}`, m);
  await client.sendMessage(m.chat, { text: r.mensaje, mentions: r.mentions }, { quoted: m });
};

export default plugin;
