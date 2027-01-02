import { apostarRuleta, textoMesaRuleta, textoLimitesCasino, CASINO } from "../lib/casino.js";
import { leerEntero } from "../lib/comandos.js";

const plugin = {};
plugin.cmd = ["ruleta"];
plugin.economia = true;
plugin.juego = true;
plugin.casino = true; // .casino off and the .horariojuegos schedule stop these
plugin.onlyGroup = true;
plugin.menu = { tema: "casino", uso: ".ruleta 20 rojo", emoji: "🎡", hace: "La primera apuesta abre la mesa; apuestan todos y la bola sale una vez para todas." };

// .ruleta <amount> <bet>: the first bet opens the table; for a few seconds everyone bets, and then the ball drops
// once for every bet. .ruleta with nothing shows the open table or the help.
plugin.run = async (m, { client, args, chat }) => {
  // The amount as people write it here (lib/comandos.js): "1.000" is a thousand, and parseInt read it as 1.
  const cantidad = leerEntero(args[0]);
  if (cantidad === null) {
    const mesa = textoMesaRuleta(m.chat);
    if (mesa) return client.sendMessage(m.chat, { text: mesa.texto, mentions: mesa.mentions }, { quoted: m });
    return client.sendText(
      m.chat,
      `🎡 *Ruleta* — uso: .ruleta <cantidad> <apuesta>\n\n▸ rojo, negro, par, impar, 1-18, 19-36 → x2\n▸ docenas (1-12, 13-24, 25-36) y columnas (columna 1, 2 o 3) → x3\n▸ seisena, seis seguidos (16-17-18-19-20-21) → x6\n▸ cuadro, la esquina de cuatro (17-18-20-21) → x9\n▸ calle, tres seguidos (16-17-18) → x12\n▸ caballo, dos vecinos (17-18 o 17-20) → x18\n▸ pleno, un número del 0 al 36 (al 0 también como verde o cero) → x36\n\nLa primera apuesta abre la mesa y la bola sale a los ${CASINO.RULETA_SEGUNDOS} segundos, para todas las apuestas juntas. Hasta ${CASINO.RULETA_MAX_APUESTAS_POR_PERSONA} apuestas por persona por giro.\n${textoLimitesCasino("apuesta")}\nEj: .ruleta 20 rojo`,
      m,
    );
  }
  const r = apostarRuleta(m.chat, m.sender, cantidad, args.slice(1).join(" "), (resultado) => client.sendMessage(m.chat, { text: resultado.texto, mentions: resultado.mentions }));
  if (!r.ok) return client.sendText(m.chat, `❌ ${r.error}`, m);
  await client.sendMessage(m.chat, { text: r.mensaje, mentions: r.mentions }, { quoted: m });
};

export default plugin;
