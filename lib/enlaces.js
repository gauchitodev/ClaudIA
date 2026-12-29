// What counts as a link, for the anti-links (plugins/_all-anti-links.js, _anti-Link-grupos-canales.js and
// _anti-link-plus.js, through what each group allows: lib/antilink.js) and for what reaches Claudia's memory late
// (lib/memoria-corta.js), in one place: what came while the bot was down, and a link would have deleted, can't slip
// past a narrower copy of the patterns.
import { parse } from "tldts";
import { adjuntoEn } from "./adjuntos.js";

// The endings that make a domain a link by itself, with no http, no www and no page after it. Every word with a dot
// used to be parsed as a domain, so "no.se" (Sweden), "si.no" (Norway) or "bueno.al" (Albania), written without a space
// after the dot, counted as links: the ones that are words, or their beginning, stay out.
const TERMINACIONES = /\.(com|net|org|io|co|app|gg|tv|xyz|info|dev|link|ly|to|uy|ar|cl|br|mx|tk|ml|lat|shop|store|site|online|website|bet|casino|com\.[a-z]{2})$/i;
// The endings that are also words a sentence starts with: "perdí todo en el casino.no vuelvo más", without a space
// after the dot, has one. Picked by how often they come up in Spanish subtitles.
export const PALABRA = /\.(?:al|date|de|es|ir|la|me|mil|ni|no|sale|se|si|so|soy|su|total|uno|va|ve|vi|viva|vivo)$/;
// A number and a word aren't a domain: "4.to año", "1.ro/2.do", "10.mil", or a list's "1.link del zoom".
const NUMERADO = /^(?:\d+\.(?:\p{L}{2}|mil)|\d{1,2}\.(?!com$|net$|org$)\p{L}+)$/u;
// Bs.As., and the plurals that double the letter: CC.EE., RR.SS.
const SIGLA = /(?:^|[-_.])(?:bs\.as|([a-z])\1\.(?:cc|ee|mm|ss|tt))$/;

// Where a link may be: from an http(s):// or a www. on, whatever they're stuck to ("👉https://…", "*https://…*",
// "mirá:https://…"; read word by word, those went through), or words joined by dots, not in the middle of another one
// nor in an email. The domain goes apart from the page after it, so what's stuck to its end ("spam.com👈") isn't it.
// Whether it's an email is asked of 64 letters at most, an address's longest name: asked to the end of the text from
// each word, 60,000 dots took two seconds.
const CANDIDATO = /(?:https?:\/\/|www\.)[\p{L}\p{N}.:@%_-]+(?:[/?#][^\s<>"']*)?|(?<![\p{L}\p{N}@_-]\.?)(?=[\p{L}\p{N}_-])(?![\p{L}\p{N}._-]{1,64}@)[\p{L}\p{N}_-]+(?:\.(?!www\.)[\p{L}\p{N}_-]+)+(?::\d+)?(?:[/?#][^\s<>"']*)?/giu;

// What closes a sentence, a bracket or WhatsApp's bold after a link isn't part of it, nor an emoji stuck to it: a page
// the group allows, with one, wasn't that page. From where the run of them starts: tried again from each one, a page
// with thousands of dots in the middle took seconds.
const SUELTO = String.raw`[)\]}"'>»”’….,;:!?¡¿*_~\x60|\-\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\p{Variation_Selector}\p{Cf}]`;
const CIERRE = new RegExp(`^[_-]+|(?<!${SUELTO})${SUELTO}+$`, "gu");

// Whether the page after a domain makes it a link whatever its ending ("youtu.be/abc", "malo.club/x"), and isn't one of
// two words with a slash between them: "Bs.As/Rosario", "M.City/Arsenal" (a capital after the dot starts a word), or
// "decime.si/no", where the page would have to look like one. escrito: the domain as it was written.
function conPagina(escrito, hostname, ruta) {
  if (!/^\/./.test(ruta) || SIGLA.test(hostname) || /\.\p{Lu}\p{Ll}+$/u.test(escrito)) return false;
  return !PALABRA.test(hostname) || /^\/(?:[^/]{5}|.*\d)/.test(ruta);
}

// A piece of text as a link, or null when it isn't one: { texto, host, ruta, nombre, seguro }. host is the domain it
// really goes to, without its www. ("youtube.com@malo.xyz" goes to malo.xyz); ruta, what comes after it; nombre, the
// domain without its ending, to name it without making a link of it; and seguro, whether it's a link for sure, or a
// word with a dot that's one only for a group that forbids that domain (lib/antilink.js).
export function leerEnlace(trozo) {
  const texto = String(trozo || "").replace(CIERRE, "");
  const explicito = /^(?:https?:\/\/|www\.)/i.test(texto);
  const { hostname, domainWithoutSuffix, isIcann, isIp } = parse(texto);
  if (!hostname || !(isIp ? explicito : isIcann && domainWithoutSuffix) || (!explicito && NUMERADO.test(hostname))) return null;
  const [, escrito, ruta] = texto.replace(/^https?:\/\//i, "").match(/^([^/?#]*)(.*)$/s);
  const seguro = explicito || TERMINACIONES.test(hostname) || conPagina(escrito, hostname, ruta);
  return { texto, host: hostname.replace(/^www\./, ""), ruta, nombre: domainWithoutSuffix || hostname, seguro };
}

// Two links stuck together ("https://a.com/x,https://b.com") are two.
const separados = (texto) => String(texto || "").replace(/(?=https?:\/\/)/gi, " ");

// Every link in a text (leerEnlace), in order.
export const enlacesDe = (texto) => [...separados(texto).matchAll(CANDIDATO)].map(([trozo]) => leerEnlace(trozo)).filter(Boolean);
// The text without the links that `cuales` says.
export const sinEnlaces = (texto, cuales) =>
  separados(texto).replace(CANDIDATO, (trozo) => {
    const link = leerEnlace(trozo);
    return link && cuales(link) ? " " : trozo;
  });

// What a message says, where a link may be: its text or its caption (m.text, lib/wa-socket.js), and what that one
// doesn't read, a document's caption, what a poll asks and its options, and an event's name and description.
export function textoConLinks(m) {
  const { tipo, contenido } = adjuntoEn(m.message) || {};
  const { name, description } = m.message?.eventMessage || {};
  const encuesta = tipo === "encuesta" ? [contenido.name, ...(contenido.options || []).map((o) => o?.optionName)] : [];
  return [...new Set([m.text, contenido?.caption, ...encuesta, name, description])].filter((t) => t && typeof t === "string").join("\n");
}

// A real WhatsApp group or channel link (chat.whatsapp.com/CODE); writing "grupo de whatsapp" doesn't count.
export const LINK_GRUPO = /chat\.whatsapp\.com\/[A-Za-z0-9]{6,}/i;
export const LINK_CANAL = /whatsapp\.com\/channel\/[A-Za-z0-9]{6,}/i;

// The code of each group link in a text: chat.whatsapp.com/CODE, or the older chat.whatsapp.com/invite/CODE.
export const codigosDeGrupo = (texto) => [...String(texto || "").matchAll(/chat\.whatsapp\.com\/(?:invite\/)?([A-Za-z0-9]{6,})/gi)].map((link) => link[1]);

// Each one demands the full domain with the slash: "tiktok.com/..." yes, "hablemos de tiktok" no. (An older one had
// /t.me/ unescaped, which also caught "time", "tome", "tame"...) Without the "g" flag, which would make test() carry
// its position from one text to the next.
export const LINK_TIKTOK = /\b(?:www\.|vm\.|vt\.)?tiktok\.com\/\S+/i;
export const LINK_TELEGRAM = /\b(?:t\.me|telegram\.(?:me|org|dog))\/\S+/i;
export const LINK_INSTAGRAM = /\b(?:www\.)?instagram\.com\/\S+/i;

// Whether a text has anything any of the anti-links would take for a link, or something that starts like one (http,
// www) whatever its domain.
export function tieneEnlace(texto) {
  const t = String(texto || "");
  if ([/https?:\/\/|www\.\S/i, LINK_GRUPO, LINK_CANAL, LINK_TIKTOK, LINK_TELEGRAM, LINK_INSTAGRAM].some((patron) => patron.test(t))) return true;
  return enlacesDe(t).some((link) => link.seguro);
}
