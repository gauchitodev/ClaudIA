import { textoTienda } from "../lib/tienda.js";
import { COINS } from "../lib/urucoins.js";

// .tienda: the shop's shelves (lib/tienda.js); .tienda bienes (or estatus, pueblo, servicios, juego) shows one.
const plugin = {};
plugin.cmd = ["tienda", "shop"];
plugin.economia = true;
plugin.onlyGroup = true;
plugin.menu = { tema: "coins", uso: ".tienda", emoji: "🛒", hace: `Por góndolas (.tienda bienes, estatus, pueblo, servicios o juego): escudo, racha doble, voto doble, pase rápido (la mitad de espera en la música) y apodo; la reacción firma (te reacciono con tu emoji), la insignia (arranco cada respuesta a vos con tu símbolo) y la entrada triunfal (te recibo con tu frase); el aviso o el chisme en El Eco, la estatua en la plaza; el informante, el abogado y el guardaespaldas; casa, auto y mascota con nombre. Se compran con .comprar escudo, y .inventario [@mención] muestra lo tuyo o lo de otra persona. .playya y .videoya saltan la espera de la música por ${COINS.SALTAR_COOLDOWN}, que se devuelven si la descarga falla.` };

plugin.run = async (m, { client, args = [] }) => {
  await client.sendText(m.chat, textoTienda(m.chat, args.join(" ")), m);
};

export default plugin;
