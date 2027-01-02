import { puebloActivo, ecoPrendido, nombreDelPueblo } from "../lib/pueblo.js";
import { publicarDiario, edicionesDe, ultimosNumerosPedidos, mandarUltimosNumeros } from "../lib/pueblo-diario.js";
import { devolverAvisos } from "../lib/tienda.js";
import { updateChat } from "../database-functions.js";
import { idsDe } from "../lib/identidad.js";
import { leerInterruptor } from "../lib/comandos.js";
import txt from "../lib/strings.js";

// .eco: the town's Sunday paper (lib/pueblo-diario.js). The real one goes out on Sunday night, on its own, half an hour
// after the recap. In a group, .eco shows how the week's front page is coming along (drawn, never Gemini's, and not
// kept as an edition) and the last edition's headlines, once every ESPERA_MS per group: drawing a page takes the bot a
// second. .eco on|off (admins) switches the paper there: switched off, the notices waiting for it are paid back, and
// the shop doesn't sell them (lib/tienda.js). In private, the last edition of each town the person is in, with their
// names instead of @: what asking Claudia for it there sends too (plugins/_auto-ia.js).
// The switch isn't one more of config-on-off.js: with no word, those flip, and .eco alone is the front page.
const plugin = {};
plugin.cmd = ["eco", "diariodelpueblo"];
plugin.economia = true;
plugin.menu = { tema: "coins", uso: ".eco", emoji: "📰", hace: "El Eco, el diario del pueblo: los domingos a la noche sale aparte de la recap, con tapa dibujada y los titulares de la semana (quién fundó empresa, quién se fundió en la timba, espías descubiertos, encargos épicos, apodos nuevos, eventos, el intendente). .eco muestra cómo viene la tapa de esta semana y los titulares del último número; un admin lo apaga con .eco off y lo prende con .eco on. Por privado, .eco te manda el último número de cada pueblo donde estás." };

export const ESPERA_MS = 10 * 60 * 1000;
const ultimaVez = new Map();
const fechaCorta = (ms) => new Date(ms).toLocaleDateString("es-UY", { day: "numeric", month: "numeric" });
const mencion = (lid) => `@${lid.split("@")[0]}`;

plugin.run = async (m, { client, args = [], isAdmin, isOwner }) => {
  try {
    if (!m.isGroup) {
      const pedido = await ultimosNumerosPedidos(client, idsDe([m.sender, m.senderJid].filter(Boolean), { conSuNumero: true }));
      if (pedido.texto) return client.sendText(m.chat, pedido.texto, m);
      return mandarUltimosNumeros(client, m.chat, pedido, m);
    }
    if (!puebloActivo(m.chat)) return client.sendText(m.chat, `📰 Sin pueblo no hay diario. Un admin lo funda con .pueblo on, y los domingos a la noche sale El Eco${nombreDelPueblo(m.chat) ? ` de ${nombreDelPueblo(m.chat)}` : ""}.`, m);
    const nombre = `El Eco de ${nombreDelPueblo(m.chat)}`;

    const prender = args.length === 1 ? leerInterruptor(args[0]) : null;
    if (prender !== null) {
      if (!isAdmin && !isOwner) return client.sendText(m.chat, txt.onlyAdmin, m);
      if (prender === ecoPrendido(m.chat)) return client.sendText(m.chat, prender ? `📰 ${nombre} ya salía los domingos. .eco muestra cómo viene la tapa.` : `📰 ${nombre} ya estaba apagado. Con .eco on vuelve.`, m);
      updateChat(m.chat, { eco: prender ? 1 : 0 });
      if (prender) return client.sendText(m.chat, `📰 Listo: ${nombre} vuelve a salir los domingos a la noche, aparte de la recap. Y se pueden comprar avisos de nuevo (.tienda pueblo).`, m);
      const devueltos = devolverAvisos(m.chat);
      const plata = devueltos.length ? ` Les devolví la plata de sus avisos a ${[...new Set(devueltos.map((d) => mencion(d.usuario)))].join(", ")}.` : "";
      return client.sendText(m.chat, `📰 Listo: ${nombre} deja de salir en este grupo, y no se venden más avisos para él. La recap de los domingos sigue como siempre; con .eco on vuelve.${plata}`, m, devueltos.length ? { mentions: [...new Set(devueltos.map((d) => d.usuario))] } : {});
    }

    if (!ecoPrendido(m.chat)) return client.sendText(m.chat, `📰 En este grupo ${nombre} está apagado: un admin lo prende con .eco on.`, m);
    const [ultima] = edicionesDe(m.chat, 1);
    const anterior = ultima ? `\n\n🗞️ El último número (N.º ${ultima.numero}, del ${fechaCorta(ultima.fecha)}): ${ultima.titulares.map((t) => `«${t.titulo}»`).join(" · ")}` : "";
    const espera = (ultimaVez.get(m.chat) || 0) + ESPERA_MS - Date.now();
    if (espera > 0) return client.sendText(m.chat, `📰 La imprenta está caliente: la tapa se vuelve a imprimir en ${Math.ceil(espera / 60000)} min.${anterior}`, m);
    ultimaVez.set(m.chat, Date.now());
    const r = await publicarDiario(m.chat, Date.now(), { conIlustracion: false });
    if (!r) return;
    await client.sendMessage(m.chat, { image: r.imagen, caption: `${r.texto}\n\n_Así viene la tapa de esta semana: el número de verdad sale el domingo a la noche._${anterior}`, mentions: r.mentions });
  } catch (e) {
    console.error("[eco] ERROR:", e);
  }
};

export default plugin;
