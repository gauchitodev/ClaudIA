import { updateChat } from "../database-functions.js";
import { leerInterruptor } from "../lib/comandos.js";
import { lidsMencionadosActual, conCitadoSi, esElBot, mismaPersona, estaEnGrupo, conIndice, filaDe } from "../lib/identidad.js";
import { modoDeNombre } from "../lib/menciones.js";
import { ponerTags, asignarTags, sacarTags, sacarTagsA, permisosDeTags, SOLO_ADMINS, textoTagsDe, textoTagsDelGrupo, buscarPorTags, borrarTagDelGrupo, TAGS_APAGADOS } from "../lib/tags.js";
import txt from "../lib/strings.js";

// The tags each one puts on themselves in the group, to find who to work with (lib/tags.js).
// .tag #backend #node puts them on · .tag shows one's own and .tag @persona someone else's · .tag borrar #node (or
// "todo") takes them off · with one or more @persona, an admin puts them on those people or takes them off.
// .tags lists the group's · .tags #a #b, #a o #b, #a -#b, who has them: by their WhatsApp name, and with "--alias" or
// "--numero" by their nickname or number (lib/menciones.js); "--nametag", an admin's, tags them · .tags borrar #a, an
// admin's, takes it off everyone · .tags on|off, an admin's, is the group's switch: off, nothing here runs but it, and
// what each one had stays · .tags soloadmins on|off, whether only the admins put them on (off, as it comes) · .tags
// sacarse on|off, whether each one can take their own off (on, as it comes).
const plugin = {};
plugin.cmd = ["tag", "tags"];
plugin.comandos = [["tag"], ["tags"]];
plugin.onlyGroup = true;
plugin.menu = [
  { tema: "extras", uso: ".tag #backend #node", emoji: "🔖", hace: "Ponete tags en este grupo, hasta 10, para que te encuentren; .tag muestra los tuyos, .tag @mención los de otro y .tag borrar #node saca uno (.tag borrar todo, todos). Un admin se los pone a otros con .tag #backend @mención, de a varios también." },
  { tema: "extras", uso: ".tags #backend #node", emoji: "🔖", hace: "Quiénes del grupo tienen los dos tags; #backend o #frontend, alguno; #backend -#php, el primero sin el segundo. Van por nombre y sin arrobar; con --alias, por apodo; con --numero, por número; con --nametag (admins), arrobados. Sin nada, los tags que hay y cuánta gente tiene cada uno." },
  { tema: "config", uso: ".tags on|off", emoji: "🔖", hace: "Los tags de .tag. Vienen prendidos; apagarlos no borra los que hay. Con .tags soloadmins on los ponen solo los admins, y con .tags sacarse off nadie más se saca los suyos. .tag #tag @mención se lo pone a esa persona (o a varias), .tag borrar #tag @mención se lo saca y .tags borrar #tag, a todo el grupo." },
];

const BORRAR = /^(borrar|quitar|sacar)(?=\s|$)\s*/i;
// The dashes as modoDeNombre takes them: the iPhone turns "--" into one long one.
const NAMETAG = /(^|\s)(?:-{1,2}|[—–])?nametags?(?=\s|$)/i;

// The two rules, each with what it says off and on.
const REGLAS = {
  soloadmins: { columna: "tagsSoloAdmins", nombre: "soloadmins", textos: ["En este grupo cada uno se pone sus tags, y los admins también se los ponen a otros.", "En este grupo los tags los ponen solo los admins. Los que ya había quedan."] },
  sacarse: { columna: "tagsSacarse", nombre: "sacarse", textos: ["En este grupo los tags los sacan solo los admins.", "En este grupo cada uno se puede sacar sus tags, también los que le puso un admin."] },
};

plugin.run = async (m, { client, text = "", command, participants, chat = {}, isAdmin, isOwner }) => {
  const responder = (r) => client.sendText(m.chat, typeof r === "string" ? r : r.ok ? r.mensaje : `❌ ${r.error}`, m, r.mentions?.length ? { mentions: r.mentions } : undefined);
  const esAdmin = Boolean(isAdmin || isOwner);
  const pedido = String(text).trim();
  const permisos = permisosDeTags(chat, esAdmin);

  // The switch, by either name: it's the only thing that runs with the tags off. "#on" is a tag.
  const interruptor = pedido && !/\s/.test(pedido) && !pedido.startsWith("#") ? leerInterruptor(pedido) : null;
  if (interruptor !== null) {
    if (!esAdmin) return responder(txt.onlyAdmin);
    const estaba = chat.tags !== 0;
    if (interruptor !== estaba) updateChat(m.chat, { tags: interruptor ? 1 : 0 });
    if (interruptor === estaba) return responder(`🔖 Los tags ya estaban ${estaba ? "prendidos" : "apagados"} en este grupo.`);
    return responder(interruptor ? "🔖 Tags prendidos: se ponen con .tag #backend, y .tags muestra quién tiene cuáles." : "🔖 Tags apagados en este grupo. Los que hay quedan guardados, y vuelven con .tags on.");
  }
  // Whose they are to put on and to take off. Set with the tags off too, for when they're back.
  const regla = command === "tags" ? pedido.match(/^(solo\s?admins?|sacarse)(?:\s+(\S+))?$/i) : null;
  if (regla) {
    const { columna, nombre, textos } = REGLAS[/^solo/i.test(regla[1]) ? "soloadmins" : "sacarse"];
    const estaba = Boolean(chat[columna] ?? columna === "tagsSacarse");
    if (!regla[2]) return responder(`🔖 ${textos[Number(estaba)]} Un admin lo cambia con .tags ${nombre} ${estaba ? "off" : "on"}.`);
    if (!esAdmin) return responder(txt.onlyAdmin);
    const prender = leerInterruptor(regla[2]);
    if (prender === null) return responder(`Usá .tags ${nombre} on o .tags ${nombre} off.`);
    if (prender !== estaba) updateChat(m.chat, { [columna]: prender ? 1 : 0 });
    return responder(`🔖 ${prender === estaba ? "Ya estaba así" : "Listo"}. ${textos[Number(prender)]}`);
  }
  if (chat.tags === 0) return responder(TAGS_APAGADOS);

  if (command === "tags") {
    if (!pedido) return responder(textoTagsDelGrupo(m.chat, participants, permisos));
    if (BORRAR.test(pedido)) {
      if (!esAdmin) return responder(`🔖 Sacarle un tag a todo el grupo es de los admins.${permisos.sacar ? " Para sacarte uno a vos: .tag borrar #tag" : ""}`);
      return responder(borrarTagDelGrupo(m.chat, pedido.replace(BORRAR, "")));
    }
    const etiquetar = NAMETAG.test(pedido);
    if (etiquetar && !esAdmin) return responder("🔖 Arrobar a la gente con --nametag es de los admins. Sin eso, la lista va por nombre.");
    if (etiquetar && !chat.mentions && !isOwner) return responder(txt.mentionsDisabled);
    const { modo, texto } = modoDeNombre(pedido.replace(NAMETAG, " "), { porDefecto: "nombres" });
    const r = buscarPorTags(m.chat, texto, { participants, modo, etiquetar });
    return client.sendText(m.chat, r.texto, m, r.mentions.length ? { mentions: r.mentions } : undefined);
  }

  // The words, the mentions' digits aside. Answering someone's message with .tag alone shows theirs; putting one on or
  // taking one off is one's own unless the people are named.
  const palabras = pedido.replace(/@\d{3,}/g, " ").replace(/\s+/g, " ").trim();
  const nombrados = await lidsMencionadosActual(client, conCitadoSi(m, !palabras, client), text, participants);
  const borrar = BORRAR.test(palabras);
  const resto = palabras.replace(BORRAR, "");
  const soyYo = (lid) => mismaPersona([m.sender, m.senderJid].filter(Boolean), [lid]);

  if (nombrados.some((lid) => !soyYo(lid))) {
    if (nombrados.some((lid) => esElBot([lid], client))) return responder("🔖 Esa soy yo, y no uso tags.");
    if (!palabras) return responder(textoTagsDe(m.chat, nombrados.find((lid) => !soyYo(lid))));
    if (!esAdmin) return responder(`🔖 Los tags de otra persona los ${borrar ? "saca" : "pone"} un admin.${permisos[borrar ? "sacar" : "poner"] ? ` Los tuyos, con .tag ${borrar ? "borrar " : ""}#tag` : ""}`);
    if (borrar) return responder(sacarTagsA(m.chat, nombrados, resto));
    // Only on who is in the group: an "@" with digits typed by hand may be nobody. With no list at hand, on whoever
    // the bot knows.
    const esta = participants?.length ? estaEnGrupo(conIndice(participants)) : (lid) => Boolean(filaDe(lid));
    if (!nombrados.every(esta)) return responder({ ok: false, error: "Alguien de los que nombraste no está en el grupo: elegí a cada persona de la lista que aparece al escribir @." });
    return responder(asignarTags(m.chat, nombrados, palabras, participants));
  }
  if (!palabras) return responder(textoTagsDe(m.chat, m.sender, { esPropio: true, permisos }));
  if (borrar) return responder(permisos.sacar ? sacarTags(m.chat, m.sender, resto) : SOLO_ADMINS.sacar);
  return responder(permisos.poner ? ponerTags(m.chat, m.sender, palabras, participants, permisos) : SOLO_ADMINS.poner);
};

export default plugin;
