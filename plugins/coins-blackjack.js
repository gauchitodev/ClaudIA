import { repartir, pedir, plantarse, doblar, dividir, seguro, estadoMano, BLACKJACK } from "../lib/blackjack.js";
import { textoLimitesCasino } from "../lib/casino.js";
import { leerEntero } from "../lib/comandos.js";

const plugin = {};
// .rendirse and .rendirme are plugins/fun-rendirse.js's, shared with the 4 en línea: it sends them to lib/blackjack.js.
plugin.cmd = ["blackjack", "bj", "pedir", "plantarse", "plantarme", "doblar", "dividir", "seguro"];
plugin.comandos = [["blackjack", "bj"], ["pedir"], ["plantarse", "plantarme"], ["doblar"], ["dividir"], ["seguro"]];
plugin.economia = true;
plugin.juego = true;
plugin.casino = true; // .casino off and the .horariojuegos schedule stop these
plugin.onlyGroup = true;
plugin.menu = { tema: "casino", uso: ".blackjack 20", emoji: "🃏", hace: "Contra la banca: .pedir, .plantarse, .doblar, .dividir, .seguro o .rendirse." };

const ACCIONES = { pedir, plantarse, plantarme: plantarse, doblar, dividir, seguro };

plugin.run = async (m, { client, args, command, chat }) => {

  let r;
  if (ACCIONES[command]) r = ACCIONES[command](m.chat, m.sender);
  else {
    // The amount as people write it here (lib/comandos.js): "1.000" is a thousand, and parseInt read it as 1.
    const cantidad = leerEntero(args[0]);
    if (cantidad === null) {
      const enJuego = estadoMano(m.chat, m.sender);
      if (enJuego) return client.sendText(m.chat, enJuego, m);
      return client.sendText(
        m.chat,
        `🃏 *Blackjack* — uso: .blackjack <cantidad>\n\nJugás contra la banca: te reparte dos cartas y una a la vista de ella. La banca pide hasta 17 y se planta. Ganar paga x2, blackjack natural x2.5, empate devuelve.\n\n▸ .pedir / .plantarse\n▸ .doblar — con las dos primeras cartas: otra apuesta igual, una carta y te plantás\n▸ .dividir — con dos cartas del mismo valor: dos manos con otra apuesta igual (los ases reciben una carta cada uno)\n▸ .seguro — si la banca muestra un as: cuesta la mitad y paga 2 a 1 si tiene blackjack\n▸ .rendirse — con las dos primeras cartas: recuperás la mitad\n\nSi no decidís en ${BLACKJACK.SEGUNDOS_DECISION} segundos, te plantás solo. ${textoLimitesCasino("mano")}\nEj: .blackjack 20`,
        m,
      );
    }
    r = repartir(m.chat, m.sender, cantidad, (vencida) => client.sendMessage(m.chat, { text: vencida.mensaje, mentions: vencida.mentions }));
  }
  await client.sendText(m.chat, r.ok ? r.mensaje : `❌ ${r.error}`, m);
};

export default plugin;
