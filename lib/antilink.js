// What a group lets through its anti-links and what it never does (.antilink, plugins/antilink.js): the domains it
// allows, the ones it forbids, and the people who may send any link. They go before the switches (.antilink on,
// .antigrupos, .antiinstagram…), which say what's deleted of the rest: a group with Instagram's links off can still
// allow its own shop's page. The three anti-link hooks ask revisar.
//
// They're domains, with "*" for anything, and not regular expressions: one for URLs copied all over the web takes 17
// seconds on a text of 38 letters, with the bot stopped in every group, and one that allows "youtube\.com" lets
// "youtube.com.malo.xyz" through. What's compared is the domain a link goes to (lib/enlaces.js), not its text.
import { getChat, updateChat } from "../database-functions.js";
import { PALABRA, codigosDeGrupo, enlacesDe, leerEnlace, sinEnlaces, textoConLinks } from "./enlaces.js";
import { conIndice, estaEnGrupo } from "./identidad.js";
import { enumerar } from "./importar-palabras.js";
import { nombreDe } from "./menciones.js";
import { idsAlSalir } from "./roles.js";

const MAX_POR_LISTA = 50;
const MAX_LARGO = 120; // a domain's letters, or a page's
// MAX_GUARDADO: the letters the three lists take when they're full, which a group's backup lets through
// (lib/restaurar-grupo.js).
export const ANTILINK = { MAX_POR_LISTA, MAX_LARGO, MAX_GUARDADO: 3 * MAX_POR_LISTA * (MAX_LARGO + 3) + 60 };

const INVITACIONES = "chat.whatsapp.com";
const VACIAS = { permitidos: [], prohibidos: [], personas: [] };

// A group's lists, from its row: { permitidos, prohibidos, personas }. What isn't one of them, or no command would have
// written, as in a backup edited by hand, isn't there.
export function listasDe(fila) {
  if (!fila?.linksReglas) return VACIAS;
  let guardado;
  try {
    guardado = JSON.parse(fila.linksReglas);
  } catch {
    return VACIAS;
  }
  const vale = (x) => typeof x === "string" && x.length <= MAX_LARGO && /^[^\s`]+$/.test(x);
  const lista = (cual) => (Array.isArray(guardado?.[cual]) ? guardado[cual].filter(vale).slice(0, MAX_POR_LISTA) : []);
  return { permitidos: lista("permitidos"), prohibidos: lista("prohibidos"), personas: lista("personas") };
}
const guardar = (chat, listas) => updateChat(chat, { linksReglas: Object.values(listas).some((l) => l.length) ? JSON.stringify(listas) : "" });

// ---------- whether a link fits ----------

// A site's other domains, which its own app gives when sharing: with youtube.com allowed and every youtu.be deleted,
// next to nothing people send would have been. Only the ones that lead to the site and nowhere else: t.co (X) or
// lnkd.in (LinkedIn) take to any page.
const TAMBIEN = new Map([
  ["youtube.com", ["youtu.be"]],
  ["facebook.com", ["fb.com", "fb.watch"]],
  ["google.com", ["maps.app.goo.gl"]],
  ["maps.google.com", ["maps.app.goo.gl"]],
  ["mercadolibre.com.uy", ["mercadolibre.com"]],
  ["telegram.org", ["t.me", "telegram.me"]],
  ["threads.com", ["threads.net"]],
  ["threads.net", ["threads.com"]],
  ["twitter.com", ["x.com"]],
  ["x.com", ["twitter.com"]],
  ["whatsapp.com", ["wa.me"]],
]);

// Whether a text fits a pattern, "*" being any run of characters. By hand: on a letter that doesn't fit it goes back
// to the last "*" and no further, so no pattern takes long.
export function encaja(patron, texto) {
  let [p, t, estrella, desde] = [0, 0, -1, 0];
  while (t < texto.length) {
    if (patron[p] === "*") [estrella, desde] = [p++, t];
    else if (patron[p] === texto[t]) [p, t] = [p + 1, t + 1];
    else if (estrella < 0) return false;
    else [p, t] = [estrella + 1, ++desde];
  }
  while (patron[p] === "*") p++;
  return p === patron.length;
}

// A pattern's domain, and the page after it, if it names one.
const partes = (patron) => {
  const [, host, ruta] = patron.match(/^([^/?#]*)(.*)$/s);
  return { host, ruta };
};

// Whether a link (leerEnlace) goes where a pattern says: to that domain or one under it, and to that page or one
// under it, if it names one: "instagram.com/mitienda" isn't "instagram.com/mitiendafalsa". A domain left open at its
// end takes the page too: "*casino*" is t.me/casinouy as well.
export function coincide(patron, link) {
  const { host, ruta } = partes(patron);
  const suya = link.ruta.toLowerCase();
  if (host.includes("*")) {
    const donde = !ruta && host.endsWith("*") ? link.host + suya : link.host;
    if (!encaja(host, donde) && !encaja(`*.${host}`, donde)) return false;
  } else if (![host, ...(TAMBIEN.get(host) || [])].some((h) => link.host === h || link.host.endsWith(`.${h}`))) return false;
  if (!ruta) return true;
  const pedida = ruta.toLowerCase();
  return encaja(pedida, suya) || ["/", "?", "#", "&"].some((sigue) => encaja(`${pedida}${sigue}*`, suya));
}

// Whether the group allows a link. An invitation to another group, only with that same one allowed: it's what
// .antigrupos removes people for, and allowing whatsapp.com isn't allowing every group. And with a page allowed, not
// one that climbs out of it ("instagram.com/mitienda/../otra" opens the other one).
function loPermite(permitidos, link) {
  const codigos = codigosDeGrupo(link.texto);
  if (codigos.length) return link.host === INVITACIONES && codigos.every((codigo) => permitidos.some((p) => codigosDeGrupo(p).includes(codigo)));
  const sube = /[/\\](?:\.|%2e){2}/i.test(link.ruta);
  return permitidos.some((p) => coincide(p, link) && !(sube && partes(p).ruta));
}

// Whether the group forbids it. With a "*", not what may be two sentences without a space after the dot: "perdí todo en
// el casino.no vuelvo más" has casino.no in it, and "*casino*" deleted one in five messages like that one; nor "*.es",
// "qué bueno.es que…". A link for sure is forbidden all the same, and so is the very domain the group named.
const loProhibe = (prohibidos, link) => prohibidos.some((p) => coincide(p, link) && (link.seguro || !p.includes("*") || !PALABRA.test(link.host)));

// What a message has for the anti-links to look at: { texto, prohibido }. texto is what it says (textoConLinks) without
// the links the group allows, or "" from someone who may send any; prohibido, the first link in it that the group
// forbids, allowed too or not, or null.
//   user: the row of whoever wrote it, as handle-message.js reads it: found by either of their ids.
export function revisar(m, fila, user = null) {
  const texto = textoConLinks(m);
  const { permitidos, prohibidos, personas } = listasDe(fila);
  if (!texto || [user?.lid, m.sender, m.senderJid].some((id) => personas.includes(id))) return { texto: "", prohibido: null };
  return {
    texto: permitidos.length ? sinEnlaces(texto, (link) => loPermite(permitidos, link)) : texto,
    prohibido: (prohibidos.length && enlacesDe(texto).find((link) => loProhibe(prohibidos, link))) || null,
  };
}

// ---------- the domains ----------

// In WhatsApp's monospace: outside it, the "*" of "*casino*" would be its bold, and a domain a link.
const literal = (patron) => `\`${patron}\``;
const literales = (patrones) => enumerar(patrones.map(literal));

// What the apps add to a link when it's shared, different every time: with it, only the very link someone pasted would
// fit.
const AL_COMPARTIR = /^(?:utm_\w+|igsh(?:id)?|si|feature|mibextid|fbclid|gclid|mode|_[tr])=/i;
function limpiarRuta(ruta) {
  const [, pagina, consulta = ""] = ruta.match(/^([^?#]*)(?:\?([^#]*))?/);
  const queda = consulta.split("&").filter((dato) => dato && !AL_COMPARTIR.test(dato));
  return pagina.replace(/\/+$/, "") + (queda.length ? `?${queda.join("&")}` : "");
}

// The domain of a pattern, or null when no link could have it: "youtube", or "*.casno". "*.youtube.com" is youtube.com,
// which has the ones under it already; "*.uy" has no domain of its own, and stays.
function leerHost(escrito) {
  const suelto = escrito.replace(/^\*\./, "");
  const link = suelto.includes("*") ? null : leerEnlace(`https://${suelto}`);
  if (link) return link.host;
  if (!/^[\p{L}\p{N}*._-]*\*[\p{L}\p{N}*._-]*$/u.test(escrito) || escrito.replace(/[*._-]/g, "").length < 2) return null;
  return escrito.endsWith("*") || leerEnlace(`https://${escrito.replace(/\*/g, "x")}`) ? escrito.toLowerCase() : null;
}

// A domain as an admin writes it, or a link they pasted: { patron } or { error }.
// "https://www.instagram.com/mitienda/?igsh=…" is instagram.com/mitienda, and ".uy", "*.uy". To allow, a "*" goes at
// the beginning alone, before a dot: "youtube.*" would let youtube.malo.xyz through, and "*youtube.com",
// noesyoutube.com.
export function leerPatron(palabra, { permitir = false } = {}) {
  const escrito = String(palabra || "")
    .replace(/\p{Cf}/gu, "") // the invisible ones a copied link may bring
    .replace(/^[<("'`«]+|[>)"'`»,;.:!?]+$/g, "")
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .replace(/^\.(?=[^.])/, "*.")
    .replace(/\*+/g, "*")
    .replace(/\/\*?$/, "");
  const { host: suyo, ruta } = partes(escrito);
  if (suyo === "*") return { error: permitir ? "Para dejar pasar cualquier link está .antilink off." : "Para borrar cualquier link está .antilink on." };

  const host = leerHost(suyo);
  if (!host || /[\s`"'<>\\]/.test(ruta)) {
    return { error: `No entiendo «${String(palabra).slice(0, 40)}». Va un dominio con su terminación, como ${literal("youtube.com")}, o una página, como ${literal("instagram.com/mitienda")}; el * es cualquier cosa, como en ${literal(permitir ? "*.gub.uy" : "*casino*")}.${permitir ? " A una persona, mencionala con @." : ""}` };
  }
  if (host === INVITACIONES) {
    const [codigo] = codigosDeGrupo(escrito);
    if (codigo) return { patron: `${INVITACIONES}/${codigo}` };
    if (permitir) return { error: "Las invitaciones a otros grupos se permiten de a una: pasame el link entero. Para dejar pasar todas está .antigrupos off." };
  }
  const patron = host + limpiarRuta(ruta);
  if (permitir && patron.replace(/^\*\./, "").includes("*")) return { error: `Para permitir, el * va solo adelante y con un punto, como ${literal("*.gub.uy")}: con ${literal(patron.slice(0, MAX_LARGO))} pasarían links de cualquiera.` };
  if (patron.length > MAX_LARGO) return { error: `Es muy largo: van hasta ${MAX_LARGO} letras. Probá con el dominio solo, ${literal(host.slice(0, MAX_LARGO))}.` };
  return { patron };
}

const esIgual = (a) => (b) => a.toLowerCase() === b.toLowerCase();
const LISTA_DE = { permitir: "permitidos", prohibir: "prohibidos" };

// .antilink permitir, prohibir and quitar (accion) with domains, all of them or none: { ok: true, mensaje } or
// { ok: false, error }. A domain is on one list at most.
export function cambiarDominios(chat, accion, palabras) {
  const pedidos = [];
  for (const palabra of palabras) {
    const { patron, error } = leerPatron(palabra, { permitir: accion === "permitir" });
    if (error) return { ok: false, error };
    if (!pedidos.some(esIgual(patron))) pedidos.push(patron);
  }
  const fila = getChat(chat);
  const listas = listasDe(fila);
  const cual = LISTA_DE[accion];
  const esPedido = (p) => pedidos.some(esIgual(p));
  const estaban = pedidos.filter((p) => (cual ? listas[cual] : [...listas.permitidos, ...listas.prohibidos]).some(esIgual(p)));
  if (cual && estaban.length === pedidos.length) return { ok: true, mensaje: `🔗 Ya lo tenía anotado: ${literales(pedidos)}.` };
  if (!cual && !estaban.length) return { ok: false, error: `No tengo anotado ${literales(pedidos)}. Lo que hay se ve con .antilink.` };

  const nuevas = { ...listas, permitidos: listas.permitidos.filter((p) => !esPedido(p)), prohibidos: listas.prohibidos.filter((p) => !esPedido(p)) };
  if (cual) nuevas[cual].push(...pedidos);
  if (cual && nuevas[cual].length > MAX_POR_LISTA) return { ok: false, error: `Entran hasta ${MAX_POR_LISTA} ${cual}, y ya hay ${listas[cual].length}. Sacá alguno con .antilink quitar.` };
  if (!guardar(chat, nuevas)) return { ok: false, error: "No pude guardarlo. Probá de nuevo en un rato." };

  if (accion === "quitar") {
    const faltan = pedidos.filter((p) => !estaban.includes(p));
    return { ok: true, mensaje: `🔗 Listo, saqué ${literales(estaban)} de las listas.${faltan.length ? ` ${literales(faltan)} no estaba${faltan.length > 1 ? "n" : ""}.` : ""}` };
  }
  const tambien = pedidos.flatMap((p) => (partes(p).ruta ? [] : TAMBIEN.get(p) || [])).filter((d) => !esPedido(d));
  const cuales = literales(pedidos) + (tambien.length ? ` (también ${literales(tambien)})` : "");
  const tapa = (p) => nuevas.prohibidos.find((q) => coincide(q, partes(p)));
  const notas = nuevas.permitidos.filter((p) => tapa(p) && (esPedido(p) || esPedido(tapa(p)))).map((p) => `⚠️ ${literal(p)} está permitido y no pasa igual: lo tapa ${literal(tapa(p))}, y lo prohibido le gana a lo permitido.`);
  if (accion === "prohibir") return { ok: true, mensaje: [`🚫 Listo: borro siempre los links de ${cuales}, se puedan mandar los demás o no.`, ...notas].join("\n\n") };

  const pagina = pedidos.find((p) => partes(p).ruta && partes(p).host !== INVITACIONES);
  if (pagina) notas.push(`De ese sitio pasa solo esa página; para que pase entero: .antilink permitir ${literal(partes(pagina).host)}`);
  if (pedidos.some((p) => coincide(p, { host: INVITACIONES, ruta: "" }))) notas.push("Las invitaciones a otros grupos no entran en eso: se permiten de a una, con el link entero.");
  if (!fila?.allAntiLinks && pedidos.some((p) => partes(p).host !== INVITACIONES)) notas.push("Para que borre los que no estén permitidos: .antilink on");
  return { ok: true, mensaje: [`🔗 Listo: acá pasan los links de ${cuales}.`, ...notas].join("\n\n") };
}

// ---------- the people ----------

// Whoever may send any link in the group, or no longer: "listo", "ya" (it was so already) or "lleno". ids: the ones
// the bot keeps them under (destinatarioActual's filas).
export function cambiarPersona(chat, ids, permitir) {
  const listas = listasDe(getChat(chat));
  if (ids.some((id) => listas.personas.includes(id)) === permitir) return "ya";
  const personas = permitir ? [...listas.personas, ...ids] : listas.personas.filter((id) => !ids.includes(id));
  if (personas.length > MAX_POR_LISTA) return "lleno";
  guardar(chat, { ...listas, personas });
  return "listo";
}

// Whoever leaves the group, or is removed, loses it, as they lose their role (limpiarRolesAlSalir, lib/roles.js, with
// the same event's participants and group): back in, they'd send any link again.
export function olvidarAlSalir(chat, participantes, participants = null) {
  const listas = listasDe(getChat(chat));
  if (!listas.personas.length) return;
  const seFueron = new Set((participantes || []).flatMap((p) => idsAlSalir(p, participants)));
  const personas = listas.personas.filter((id) => !seFueron.has(id));
  if (personas.length < listas.personas.length) guardar(chat, { ...listas, personas });
}

// ---------- how it stands ----------

const TIPOS = [
  ["allAntiLinks", "Cualquier link", ".antilink"],
  ["antiGroups", "Invitaciones a otros grupos, y saco a quien las manda", ".antigrupos"],
  ["antiChannels", "Canales de WhatsApp", ".anticanales"],
  ["antiInstagram", "Instagram", ".antiinstagram"],
  ["antiTiktok", "TikTok", ".antitiktok"],
  ["antiTelegram", "Telegram", ".antitelegram"],
];

export const USO = [
  "• .antilink on borra cualquier link que no esté permitido; .antilink off, no.",
  `• .antilink permitir ${literal("youtube.com")} deja pasar un sitio, o una página (${literal("instagram.com/mitienda")}). Con @persona, le deja mandar cualquier link.`,
  `• .antilink prohibir ${literal("*casino*")} borra esos siempre.`,
  `• .antilink quitar ${literal("youtube.com")}, o @persona, lo saca de las listas.`,
].join("\n");

// Why nothing would be deleted all the same, as the hooks have it: a line for each, or none.
export const avisos = (fila, isBotAdmin) =>
  [!isBotAdmin && "⚠️ No soy admin del grupo: hasta que me hagan admin no puedo borrar nada.", fila?.antiDelete && "⚠️ Está prendido .antieliminar: así aviso del link, pero no lo borro."].filter(Boolean);

// .antilink alone.
export function textoEstado(fila, { participants = null, isBotAdmin = true, esAdmin = false } = {}) {
  const { permitidos, prohibidos, personas } = listasDe(fila);
  const esta = participants?.length ? estaEnGrupo(conIndice(participants)) : () => true;
  const nombres = personas.filter(esta).map((id) => nombreDe(id));
  return [
    "🔗 *Links en este grupo*",
    ["Lo que borro:", ...TIPOS.map(([columna, que, comando]) => `${fila?.[columna] ? "✅" : "❌"} ${que} (${comando})`)].join("\n"),
    [`*Permitidos:* ${permitidos.length ? literales(permitidos) : "ninguno"}`, `*Prohibidos siempre:* ${prohibidos.length ? literales(prohibidos) : "ninguno"}`, `*Pueden mandar cualquiera:* ${enumerar(["admins", "moderadores", ...nombres])}`].join("\n"),
    ...avisos(fila, isBotAdmin),
    esAdmin ? USO : "Lo cambia un admin.",
  ].join("\n\n");
}
