// The tags each one puts on themselves in a group (.tag #backend), and the lists of who has them, by one or by several
// (.tags #backend #node), so that people find each other to work together (plugins/tags.js). By group, as the birthdays
// are, in tags_personas. Only the command puts one on: a "#" in the talk is a sale's (#vendo) or a weekly entry's
// (#recomendado). An admin takes one off someone or off everyone, and puts none on anybody.
import { tagsDeUsuario, tagsDelChat, agregarTags, quitarTags, quitarTagDelChat } from "../database-functions.js";
import { estaEnGrupo, conIndice, participanteDe, idsDelGrupo } from "./identidad.js";
import { nombreDe, nombrandoPor } from "./menciones.js";
import { noRecibeLlamados } from "./menciones-generales.js";
import { distancia, sinTildes } from "./parecidos.js";

// MAX_LISTA: how many different tags .tags names, the ones most people have.
export const TAGS = { MAX_POR_PERSONA: 10, MAX_LARGO: 25, MAX_LISTA: 60 };

export const TAGS_APAGADOS = "🔖 Los tags están apagados en este grupo. Un admin los prende con .tags on";

const plural = (n) => `${n} ${n === 1 ? "persona" : "personas"}`;
const conNumeral = (nombres) => nombres.map((n) => `#${n}`).join(" ");

// A tag as it was typed, with or without its "#": { tag, nombre } or { error }. "tag" is what it's found by, with no
// capitals, accents, dashes or dots, so #Back-End, #back_end and #backend are one; "nombre" is how it's shown. "+" and
// "#" stay: #c, #c++ and #c# are three.
export function leerTag(palabra) {
  const nombre = String(palabra ?? "").normalize("NFC").replace(/^#+/, "").replace(/[.\-_!?:]+$/, "").toLowerCase();
  if (!/^[\p{L}\p{N}][\p{L}\p{N}+#._-]*$/u.test(nombre) || !/\p{L}/u.test(nombre)) return { error: `«${String(palabra).slice(0, 30)}» no sirve de tag: van letras y números, sin espacios, como #backend o #diseño-web.` };
  if (nombre.length > TAGS.MAX_LARGO) return { error: `Muy largo: un tag tiene como mucho ${TAGS.MAX_LARGO} caracteres.` };
  return { tag: sinTildes(nombre).replace(/[._-]/g, ""), nombre };
}

// A text's words, by spaces and commas, with "#backend#node" as two.
const palabrasDe = (texto) =>
  String(texto || "")
    .split(/[\s,;]+/)
    .flatMap((p) => p.split(/(?<=[^#])(?=#[\p{L}\p{N}])/u))
    .filter(Boolean);

// The tags to put on or take off: { tags } or { error }. A lone word may go without its "#"; among several, each one
// needs it: ".tag soy de backend" put on #soy and #de.
export function leerTags(texto) {
  const palabras = palabrasDe(texto);
  const suelta = palabras.length > 1 && palabras.find((p) => !p.startsWith("#"));
  if (suelta) return { error: `Poné cada tag con su #, como .tag #backend #node («${suelta.slice(0, 30)}» no lo tiene).` };
  const tags = new Map();
  for (const palabra of palabras) {
    const t = leerTag(palabra);
    if (t.error) return t;
    if (!tags.has(t.tag)) tags.set(t.tag, t);
  }
  return { tags: [...tags.values()] };
}

// ---------- one's own ----------

// The group's tags as { tag → { nombre, usuarios } }, only of who is in it (participants; with no list at hand, of
// everyone). Each goes by the name it was first given.
function tagsVigentes(chat, participants) {
  const esta = participants?.length ? estaEnGrupo(conIndice(participants)) : () => true;
  const presentes = new Map();
  const tags = new Map();
  for (const { usuario, tag, nombre } of tagsDelChat(chat)) {
    if (!presentes.has(usuario)) presentes.set(usuario, esta(usuario));
    if (!presentes.get(usuario)) continue;
    if (!tags.has(tag)) tags.set(tag, { nombre, usuarios: new Set() });
    tags.get(tag).usuarios.add(usuario);
  }
  return tags;
}

// Whether two tags may be the same thing said twice: one begins as the other (#back, #backend), or they're a slip away.
function seParecen(a, b) {
  const [corto, largo] = a.length <= b.length ? [a, b] : [b, a];
  if (corto.length >= 4 && largo.startsWith(corto)) return true;
  return corto.length >= 5 && distancia(a, b, { transposiciones: true }) <= (corto.length >= 9 ? 2 : 1);
}

// .tag #backend #node: puts them on, all or none. One nobody in the group had says which ones there look like it: it
// goes on anyway, since #java and #javascript look alike too.
export function ponerTags(chat, usuario, texto, participants = null) {
  const leidos = leerTags(texto);
  if (leidos.error) return { ok: false, error: leidos.error };
  const mios = new Set(tagsDeUsuario(chat, usuario).map((t) => t.tag));
  const nuevos = leidos.tags.filter((t) => !mios.has(t.tag));
  if (!nuevos.length) return { ok: true, mensaje: `🔖 Ya lo tenías. ${misTags(chat, usuario)}` };
  if (mios.size + nuevos.length > TAGS.MAX_POR_PERSONA) {
    return { ok: false, error: `Son hasta ${TAGS.MAX_POR_PERSONA} tags por persona, y tenés ${mios.size}. Sacate alguno con .tag borrar #tag.` };
  }
  const delGrupo = tagsVigentes(chat, participants);
  agregarTags(chat, usuario, nuevos);
  const avisos = [];
  for (const { tag, nombre } of nuevos) {
    if (delGrupo.has(tag)) continue;
    const parecidos = [...delGrupo].filter(([otro]) => seParecen(tag, otro)).sort((a, b) => b[1].usuarios.size - a[1].usuarios.size).slice(0, 3);
    if (!parecidos.length) continue;
    const cuales = parecidos.map(([, t]) => `#${t.nombre} (${plural(t.usuarios.size)})`).join(", ");
    avisos.push(`👀 #${nombre} es nuevo acá, y ya hay ${cuales}. Si es lo mismo, conviene usar ese: .tag borrar #${nombre} y .tag #${parecidos[0][1].nombre}`);
  }
  return { ok: true, mensaje: [`🔖 Listo. ${misTags(chat, usuario)}`, ...avisos].join("\n\n") };
}

const misTags = (chat, usuario) => {
  const tags = tagsDeUsuario(chat, usuario);
  return tags.length ? `Tus tags en este grupo: ${conNumeral(tags.map((t) => t.nombre))}` : "No te queda ningún tag en este grupo.";
};

// .tag borrar #node, or "todo" for all of them ("#todo" is a tag). ajeno: an admin takes them off someone else.
export function sacarTags(chat, usuario, texto, { ajeno = false } = {}) {
  const tenia = tagsDeUsuario(chat, usuario);
  const comando = `.tag borrar #tag${ajeno ? " @persona" : ""}`;
  if (!String(texto || "").trim()) return { ok: false, error: `¿Cuál saco? ${comando}, o .tag borrar todo${ajeno ? " @persona" : ""}.` };
  let sacar = tenia;
  if (!/^todos?$/i.test(texto.trim())) {
    const leidos = leerTags(texto);
    if (leidos.error) return { ok: false, error: leidos.error };
    const pedidos = new Set(leidos.tags.map((t) => t.tag));
    sacar = tenia.filter((t) => pedidos.has(t.tag));
  }
  if (!sacar.length) return { ok: false, error: ajeno ? `${nombreDe(usuario)} no tiene ese tag.` : `Ese tag no lo tenés. ${misTags(chat, usuario)}` };
  quitarTags(chat, usuario, sacar.map((t) => t.tag));
  const cuales = conNumeral(sacar.map((t) => t.nombre));
  return { ok: true, mensaje: ajeno ? `🔖 Listo: le saqué ${cuales} a ${nombreDe(usuario)}.` : `🔖 Listo, te saqué ${cuales}. ${misTags(chat, usuario)}` };
}

// .tag alone, one's own (esPropio); .tag @persona, someone else's, named and not tagged.
export function textoTagsDe(chat, usuario, { esPropio = false } = {}) {
  const tags = tagsDeUsuario(chat, usuario);
  if (esPropio) {
    const ayuda = "Ponete con .tag #backend #node, sacate con .tag borrar #node, y mirá quién tiene cuáles con .tags.";
    return tags.length ? `🔖 ${misTags(chat, usuario)}\n\n${ayuda}` : `🔖 No tenés tags en este grupo. ${ayuda}`;
  }
  return tags.length ? `🔖 Los tags de ${nombreDe(usuario)}: ${conNumeral(tags.map((t) => t.nombre))}` : `🔖 ${nombreDe(usuario)} no tiene tags en este grupo.`;
}

// For .perfil: "🔖 #backend #node", or nothing.
export const lineaDeTags = (chat, usuario) => {
  const tags = tagsDeUsuario(chat, usuario);
  return tags.length ? `🔖 ${conNumeral(tags.map((t) => t.nombre))}` : "";
};

// ---------- the group's ----------

// .tags: every tag with how many have it, the most used first.
export function textoTagsDelGrupo(chat, participants = null) {
  const tags = [...tagsVigentes(chat, participants).values()].sort((a, b) => b.usuarios.size - a.usuarios.size || a.nombre.localeCompare(b.nombre));
  if (!tags.length) return "🔖 Todavía nadie se puso tags en este grupo. Ponete los tuyos con .tag #backend #node, y después se busca con .tags #backend.";
  const lineas = tags.slice(0, TAGS.MAX_LISTA).map((t) => `• #${t.nombre} — ${t.usuarios.size}`);
  const mas = tags.length > TAGS.MAX_LISTA ? `\n…y ${tags.length - TAGS.MAX_LISTA} más.` : "";
  return `🔖 *TAGS DEL GRUPO*\n\n${lineas.join("\n")}${mas}\n\n.tags #uno #otro: quienes tienen los dos · .tags #uno o #otro: alguno · .tags #uno -#otro: el primero sin el segundo\nLos tuyos: .tag #backend`;
}

const O = new Set(["o", "u", "or", "|", "||"]);
const Y = new Set(["y", "e", "and", "+", "&", "&&"]);
const SIN = new Set(["sin", "no", "not", "-", "–", "—"]);

// What .tags is asked for: { grupos, sin } or { error }. "#a #b o #c" is whoever has a and b, or c: [[a, b], [c]].
// What's left out ("-#d", "sin #d") is left out of all of it, wherever it's written: in "#a o #b -#d", of a's people
// too. Looking makes no tag, so the words may go without their "#".
export function leerConsulta(texto) {
  const grupos = [[]];
  const sin = [];
  let excluir = false;
  for (let palabra of palabrasDe(texto)) {
    const suelta = sinTildes(palabra);
    if (O.has(suelta)) {
      if (grupos.at(-1).length) grupos.push([]);
      continue;
    }
    if (Y.has(suelta)) continue;
    if (SIN.has(suelta)) {
      excluir = true;
      continue;
    }
    if (/^[-–—]/.test(palabra)) {
      excluir = true;
      palabra = palabra.replace(/^[-–—]+/, "");
    }
    const t = leerTag(palabra);
    if (t.error) return t;
    (excluir ? sin : grupos.at(-1)).push(t);
    excluir = false;
  }
  const conAlgo = grupos.filter((g) => g.length);
  if (!conAlgo.length) return { error: "Decime al menos un tag que tengan, como .tags #backend -#php." };
  return { grupos: conAlgo, sin };
}

// .tags #backend #node: who has them, { texto, mentions }. modo: how each is named (lib/menciones.js): "nombres",
// "apodo", or "numeros", which is only the number the group shows. etiquetar: tagged, for an admin (--nametag), except
// whoever asked for no calls (.notagall), who's named.
export function buscarPorTags(chat, texto, { participants = null, modo = "nombres", etiquetar = false } = {}) {
  const consulta = leerConsulta(texto);
  if (consulta.error) return { texto: `❌ ${consulta.error}`, mentions: [] };
  const { grupos, sin } = consulta;
  const tags = tagsVigentes(chat, participants);
  const como = (t) => `#${tags.get(t.tag)?.nombre ?? t.nombre}`;
  const titulo = `${grupos.map((g) => g.map(como).join(" y ")).join(" o ")}${sin.length ? `, sin ${sin.map(como).join(" ni ")}` : ""}`;

  const tiene = (usuario, t) => Boolean(tags.get(t.tag)?.usuarios.has(usuario));
  const candidatos = new Set(grupos.flatMap(([primero]) => [...(tags.get(primero.tag)?.usuarios || [])]));
  const gente = [...candidatos].filter((u) => grupos.some((g) => g.every((t) => tiene(u, t))) && !sin.some((t) => tiene(u, t)));
  if (!gente.length) {
    const faltan = [...new Set(grupos.flat().filter((t) => !tags.has(t.tag)).map(como))];
    const porque = faltan.length ? ` Nadie del grupo tiene ${faltan.join(" ni ")}: con .tags ves los que hay.` : "";
    return { texto: `🔖 No hay nadie con ${titulo}.${porque}`, mentions: [] };
  }

  const mentions = [];
  let fuera = 0;
  const participante = etiquetar ? participanteDe(conIndice(participants || [])) : null;
  const linea = (usuario) => {
    if (!etiquetar) return nombreDe(usuario);
    const p = participante(usuario);
    if (noRecibeLlamados(chat, [usuario, ...(p ? idsDelGrupo(p) : [])])) {
      fuera++;
      return nombreDe(usuario);
    }
    const id = p?.id || usuario;
    mentions.push(id);
    return `@${id.split("@")[0]}`;
  };
  const lineas = nombrandoPor(modo, () => gente.map((u) => `• ${linea(u)}`), { grupo: participants || [] });
  const pie = fuera ? `\n\n🔕 A ${plural(fuera)} no ${fuera === 1 ? "la" : "las"} arrobo: pidieron .notagall.` : "";
  return { texto: `🔖 *${titulo}* (${plural(gente.length)})\n\n${lineas.join("\n")}${pie}`, mentions };
}

// .tags borrar #x: an admin takes a tag off everyone who has it, the ones who left too. It's one letter away from .tag
// borrar, which is one's own, so it says how many it is and asks for the "confirmar".
export function borrarTagDelGrupo(chat, texto) {
  const confirmado = /(^|\s)confirmar$/i.test(String(texto || "").trim());
  const resto = String(texto || "").trim().replace(/(^|\s)confirmar$/i, "").trim();
  const leidos = leerTags(resto);
  if (leidos.error || leidos.tags.length !== 1) return { ok: false, error: leidos.error || "Decime cuál, de a uno: .tags borrar #tag. Para sacarte uno a vos es .tag borrar #tag." };
  const [{ tag }] = leidos.tags;
  const filas = tagsDelChat(chat).filter((f) => f.tag === tag);
  if (!filas.length) return { ok: false, error: `Nadie tiene #${leidos.tags[0].nombre}: con .tags ves los que hay.` };
  const { nombre } = filas[0];
  if (!confirmado) return { ok: true, mensaje: `⚠️ Esto le saca #${nombre} a todo el grupo (${plural(filas.length)}). Si es eso, .tags borrar #${nombre} confirmar. Para sacártelo solo a vos, .tag borrar #${nombre}.` };
  quitarTagDelChat(chat, tag);
  return { ok: true, mensaje: `🔖 Listo: le saqué #${nombre} a ${plural(filas.length)}.` };
}
