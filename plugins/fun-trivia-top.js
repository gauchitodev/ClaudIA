import { textoTopTrivia } from "../lib/top-trivia.js";
import { limpiarPalabra } from "../lib/comandos.js";
import { modoDeNombre, nombrandoPor } from "../lib/menciones.js";

// .toptrivia: who got the most trivias right in the group this month, with how many each one answered
// (lib/top-trivia.js); .toptrivia total, since they're counted. It goes with the games (.juegos off), but it isn't
// one: where only the trivia is off (.juego trivia off), what was played still shows. Names and no mentions, as
// .baltop. With "nombres" or "numeros", everyone by their WhatsApp name or by their number (lib/menciones.js).
const TOTAL = new Set(["total", "siempre", "historico", "general"]);

const plugin = {};
plugin.cmd = ["toptrivia", "toptrivias"];
plugin.juego = true;
plugin.onlyGroup = true;
plugin.menu = { tema: "juegos", uso: ".toptrivia", emoji: "🧠", hace: "Ranking de la trivia: quiénes acertaron más este mes en el grupo, y con qué porcentaje (con nombres o numeros al final, por nombre de WhatsApp o por número). .toptrivia total, desde que se cuentan." };

plugin.run = async (m, { client, text, participants }) => {
  const { modo, texto: pedido } = modoDeNombre(text);
  const total = pedido.split(/\s+/).some((palabra) => TOTAL.has(limpiarPalabra(palabra)));
  const texto = nombrandoPor(modo, () => textoTopTrivia(m.chat, participants, m.sender, { total }));
  await client.sendText(m.chat, texto, m);
};

export default plugin;
