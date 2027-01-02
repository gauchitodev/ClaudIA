import { crearMercadoDesdeTexto, resolver, enviarTarjetaMercado } from "../lib/mercados.js";
import { abrirDesdeLista } from "../lib/partidos.js";
import { limpiarPalabra } from "../lib/comandos.js";
import { getMercado } from "../database-functions.js";

const plugin = {};
plugin.cmd = ["evento", "resolver"];
plugin.comandos = plugin.cmd.map((nombre) => [nombre]);
plugin.economia = true;
plugin.juego = true;
plugin.casino = true; // .casino off stops these
plugin.aCualquierHora = true; // and the .horariojuegos schedule doesn't, unless .horariojuegos mercados on (handle-message.js)
plugin.onlyGroup = true;
plugin.onlyAdmin = true;
plugin.menu = [
  { tema: "admins", uso: ".evento <título> | <opciones> | <cierre>", emoji: "📊", hace: "Solo admins: abre un mercado de apuestas. Ej: .evento Peñarol vs Nacional | Peñarol | Empate | Nacional | 20:30. Para un partido de .partidos: .evento partido 12 (el resultado a los 90 minutos) o .evento partido 12 pasa (quién pasa de fase), y el resultado lo cargo yo." },
  { tema: "admins", uso: ".resolver 7 Nacional", emoji: "📊", hace: 'Solo admins: carga el resultado de un mercado en el que no apostaste; con "anulado", devuelve todo.' },
];

plugin.run = async (m, { client, text, args, command, chat, isOwner }) => {

  if (command === "evento") {
    // .evento partido 12 [pasa]: the market of a match from .partidos, which the bot resolves on its own.
    const r = limpiarPalabra(args[0]) === "partido" ? abrirDesdeLista(m.chat, m.sender, Number(args[1]), args.slice(2).join(" ")) : crearMercadoDesdeTexto(m.chat, m.sender, text);
    if (!r.ok) return client.sendText(m.chat, `❌ ${r.error}`, m);
    return enviarTarjetaMercado(client, getMercado(r.id), { quoted: m });
  }

  // .resolver <id> <winning option | anulado>
  const id = parseInt(args[0], 10);
  if (Number.isNaN(id) || !args[1]) return client.sendText(m.chat, "Uso: .resolver <número de mercado> <opción que ganó>, o .resolver <número> anulado para devolver todo.", m);
  const r = resolver(m.chat, m.sender, id, args.slice(1).join(" "), { esOwner: isOwner });
  if (!r.ok) return client.sendText(m.chat, `❌ ${r.error}`, m);
  await client.sendMessage(m.chat, { text: r.texto, mentions: r.mentions }, { quoted: m });
};

export default plugin;
