import { updateChat } from "../database-functions.js";
import { ANTILINK, USO, avisos, cambiarDominios, cambiarPersona, textoEstado } from "../lib/antilink.js";
import { leerInterruptor, limpiarPalabra } from "../lib/comandos.js";
import { destinatarioActual, esElBot } from "../lib/identidad.js";
import { rango } from "../lib/roles.js";
import txt from "../lib/strings.js";

// .antilink, what's done with the links in the group, for anyone · .antilink on|off, whether any link is deleted ·
// .antilink permitir youtube.com, or @persona · .antilink prohibir *casino* · .antilink quitar, off the lists. The
// changes are the admins' (lib/antilink.js). It was .antilink2, a switch that alone flipped: whoever typed it to look
// turned it on or off.
const plugin = {};
plugin.cmd = ["antilink", "antilink2", "allantilink"];
plugin.onlyGroup = true;
plugin.menu = [
  { tema: "extras", uso: ".antilink", emoji: "🔗", hace: "Qué links se pueden mandar en el grupo, cuáles se borran y quién puede mandar cualquiera." },
  { tema: "config", uso: ".antilink on|off", emoji: "🔗", hace: "Elimina cualquier link que no esté permitido, de quien no es admin ni moderador. .antilink permitir youtube.com deja pasar los links de un sitio, o de una página (instagram.com/mitienda), con cualquier filtro prendido; con @mención, esa persona puede mandar cualquiera, también de otros grupos. .antilink prohibir spam.com los elimina siempre, y .antilink quitar los saca de las listas. Viene apagado, y sin nada dice cómo está todo." },
];

// Alone, or asking for what's in it: ".antilink permitidos" wants to see them.
const ESTADO = new Set(["", "estado", "status", "ver", "lista", "listas", "permitidos", "prohibidos"]);
const ACCIONES = [["permitir", /^(permit|habilit)/], ["prohibir", /^(prohib|bloque)/], ["quitar", /^(quit|sac|borr|elimin|des(permit|habilit|prohib|bloque))/]];
// Someone named among the words: a mention, or a number typed by hand. "tiktok.com/@59899…" is a page.
const GENTE = /(?<=^|[\s,])(?:@\d{3,}|\+\d[\d\s-]*)(?=[\s,]|$)/g;
// What goes around the domains when it's said in full: "los links de youtube.com, instagram.com y el sitio x.com".
const RELLENO = new Set(["a", "al", "de", "del", "e", "el", "enlace", "enlaces", "la", "las", "link", "links", "los", "o", "pagina", "paginas", "sitio", "sitios", "solo", "tambien", "y"]);

plugin.run = async (m, { client, text = "", args = [], participants, isAdmin, isOwner, isBotAdmin, chat = {} }) => {
  const decir = (texto, mentions = null) => client.sendText(m.chat, texto, m, mentions ? { mentions } : undefined);
  const pedido = limpiarPalabra(args[0]);
  const esAdmin = Boolean(isAdmin || isOwner);
  if (ESTADO.has(pedido)) return decir(textoEstado(chat, { participants, isBotAdmin, esAdmin }));
  if (!esAdmin) return decir(txt.onlyAdmin);

  const prender = leerInterruptor(pedido);
  if (prender !== null) {
    const estaba = Boolean(chat.allAntiLinks);
    if (prender !== estaba) updateChat(m.chat, { allAntiLinks: prender });
    const que = prender ? "borro cualquier link de quien no es admin ni moderador, menos los permitidos" : "ya no borro cualquier link, solo los que digan los otros filtros y los prohibidos";
    return decir([`🔗 Antilink *${prender ? "prendido" : "apagado"}*${prender === estaba ? " (ya estaba así)" : ""}: ${que}. Cómo está todo: .antilink`, ...(prender ? avisos(chat, isBotAdmin) : [])].join("\n\n"));
  }

  const accion = ACCIONES.find(([, palabra]) => palabra.test(pedido))?.[0];
  if (!accion) return decir(`❌ No entendí «${String(args[0]).slice(0, 40)}».\n\n${USO}`);
  const resto = String(text).trim().replace(/^\S+\s*/, "");
  const gente = resto.match(GENTE) || [];
  // With someone named, the rest is how it's said ("a @Ana", "que @Ana mande links"), unless there's a domain in it.
  const palabras = resto.replace(GENTE, " ").split(/[\s,;]+/).filter(Boolean);
  const dominios = palabras.filter((p) => (gente.length ? /[.*]/.test(p) : !RELLENO.has(limpiarPalabra(p))));
  if (gente.length > 1) return decir("❌ De a una persona por vez.");
  // "permitir @Ana youtube.com" reads as Ana's leave for YouTube alone, which there isn't.
  if (gente.length && dominios.length) return decir("❌ De a uno: un dominio vale para todos, y una persona permitida manda cualquier link.");
  if (dominios.length) {
    const r = cambiarDominios(m.chat, accion, dominios);
    return decir(r.ok ? [r.mensaje, ...(accion === "prohibir" ? avisos(chat, isBotAdmin) : [])].join("\n\n") : `❌ ${r.error}`);
  }

  // The person: named, or whoever wrote the message this one answers.
  const { mencionado, filas, lid, jid, participante } = await destinatarioActual(client, m, resto, participants);
  if (!mencionado || esElBot([lid, jid], client)) return decir(`❌ ¿Qué querés ${accion}?\n\n${USO}`);
  if (accion === "prohibir") return decir("❌ Prohibir va con dominios. Para que alguien no mande nada está .silenciar.");
  const permitir = accion === "permitir";
  if (permitir && participants?.length && !participante) return decir("❌ Esa persona no está en el grupo.");
  const id = participante?.id || lid || jid;
  const persona = `@${id.split("@")[0]}`;
  if (permitir && rango(m.chat, { lid, jid, esAdminWhatsApp: Boolean(participante?.admin) }, participants) > 0) return decir(`🔗 ${persona} ya manda los links que quiera, por su rol en el grupo.`, [id]);
  // By the ids of their rows, which is how the bot knows whoever writes; someone who never wrote has none yet.
  const como = cambiarPersona(m.chat, filas.length ? filas : [lid || id], permitir);
  if (como === "lleno") return decir(`❌ Entran hasta ${ANTILINK.MAX_POR_LISTA} personas. Sacá a alguien con .antilink quitar @persona.`);
  if (como === "ya") return decir(`🔗 ${persona} ${permitir ? "ya podía" : "no tenía permiso para"} mandar cualquier link.`, [id]);
  return decir(permitir ? `🔗 Listo: ${persona} puede mandar cualquier link acá, también de otros grupos. Si sale del grupo, lo pierde.` : `🔗 Listo: con los links de ${persona} vuelve a correr lo de todos.`, [id]);
};

export default plugin;
