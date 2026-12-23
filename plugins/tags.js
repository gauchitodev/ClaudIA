import { updateChat } from "../database-functions.js";
import { leerInterruptor } from "../lib/comandos.js";
import { lidMencionadoActual, conCitadoSi, esElBot, mismaPersona } from "../lib/identidad.js";
import { modoDeNombre } from "../lib/menciones.js";
import { ponerTags, sacarTags, textoTagsDe, textoTagsDelGrupo, buscarPorTags, borrarTagDelGrupo, TAGS_APAGADOS } from "../lib/tags.js";
import txt from "../lib/strings.js";

// The tags each one puts on themselves in the group, to find who to work with (lib/tags.js).
// .tag #backend #node puts them on · .tag shows one's own and .tag @persona someone else's · .tag borrar #node (or
// "todo") takes them off, and from an admin, with @persona after it, off that person.
// .tags lists the group's · .tags #a #b, #a o #b, #a -#b, who has them: by their WhatsApp name, and with "--alias" or
// "--numero" by their nickname or number (lib/menciones.js); "--nametag", an admin's, tags them · .tags borrar #a, an
// admin's, takes it off everyone · .tags on|off, an admin's, is the group's switch: off, nothing here runs but it, and
// what each one had stays.
const plugin = {};
plugin.cmd = ["tag", "tags"];
plugin.comandos = [["tag"], ["tags"]];
plugin.onlyGroup = true;

const BORRAR = /^(borrar|quitar|sacar)(?=\s|$)\s*/i;
// The dashes as modoDeNombre takes them: the iPhone turns "--" into one long one.
const NAMETAG = /(^|\s)(?:-{1,2}|[—–])?nametags?(?=\s|$)/i;

plugin.run = async (m, { client, text = "", command, participants, chat = {}, isAdmin, isOwner }) => {
  const responder = (r) => client.sendText(m.chat, typeof r === "string" ? r : r.ok ? r.mensaje : `❌ ${r.error}`, m);
  const esAdmin = Boolean(isAdmin || isOwner);
  const pedido = String(text).trim();

  // The switch, by either name: it's the only thing that runs with the tags off. "#on" is a tag.
  const interruptor = pedido && !/\s/.test(pedido) && !pedido.startsWith("#") ? leerInterruptor(pedido) : null;
  if (interruptor !== null) {
    if (!esAdmin) return responder(txt.onlyAdmin);
    const estaba = chat.tags !== 0;
    if (interruptor !== estaba) updateChat(m.chat, { tags: interruptor ? 1 : 0 });
    if (interruptor === estaba) return responder(`🔖 Los tags ya estaban ${estaba ? "prendidos" : "apagados"} en este grupo.`);
    return responder(interruptor ? "🔖 Tags prendidos: cada uno se pone los suyos con .tag #backend, y .tags muestra quién tiene cuáles." : "🔖 Tags apagados en este grupo. Lo que cada uno se puso queda guardado, y vuelve con .tags on.");
  }
  if (chat.tags === 0) return responder(TAGS_APAGADOS);

  if (command === "tags") {
    if (!pedido) return responder(textoTagsDelGrupo(m.chat, participants));
    if (BORRAR.test(pedido)) {
      if (!esAdmin) return responder("🔖 Sacarle un tag a todo el grupo es de los admins. Para sacarte uno a vos: .tag borrar #tag");
      return responder(borrarTagDelGrupo(m.chat, pedido.replace(BORRAR, "")));
    }
    const etiquetar = NAMETAG.test(pedido);
    if (etiquetar && !esAdmin) return responder("🔖 Arrobar a la gente con --nametag es de los admins. Sin eso, la lista va por nombre.");
    if (etiquetar && !chat.mentions && !isOwner) return responder(txt.mentionsDisabled);
    const { modo, texto } = modoDeNombre(pedido.replace(NAMETAG, " "), { porDefecto: "nombres" });
    const r = buscarPorTags(m.chat, texto, { participants, modo, etiquetar });
    return client.sendText(m.chat, r.texto, m, r.mentions.length ? { mentions: r.mentions } : undefined);
  }

  // The words, the mention's digits aside. Answering someone's message with .tag alone shows theirs; putting one on or
  // taking one off is one's own unless the person is named.
  const palabras = pedido.replace(/@\d{3,}/g, " ").replace(/\s+/g, " ").trim();
  const mencionado = await lidMencionadoActual(client, conCitadoSi(m, !palabras, client), text, participants);
  const otro = mencionado && !mismaPersona([m.sender, m.senderJid].filter(Boolean), [mencionado]) ? mencionado : null;
  const borrar = BORRAR.test(palabras);
  const resto = palabras.replace(BORRAR, "");
  if (otro) {
    if (esElBot([otro], client)) return responder("🔖 Esa soy yo, y no uso tags.");
    if (borrar) return responder(esAdmin ? sacarTags(m.chat, otro, resto, { ajeno: true }) : "🔖 Los tags de otra persona se los saca un admin. Los tuyos, con .tag borrar #tag");
    if (palabras) return responder("🔖 Los tags se los pone cada uno: esa persona, con .tag #backend. Un admin se los puede sacar con .tag borrar #tag @persona");
    return responder(textoTagsDe(m.chat, otro));
  }
  if (borrar) return responder(sacarTags(m.chat, m.sender, resto));
  if (!palabras) return responder(textoTagsDe(m.chat, m.sender, { esPropio: true }));
  return responder(ponerTags(m.chat, m.sender, palabras, participants));
};

export default plugin;
