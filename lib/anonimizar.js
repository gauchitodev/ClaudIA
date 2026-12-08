// A chat's messages without who's who, for what leaves this install of what's said when it has to go without it (the
// hive's operator asking for a group's last messages anonymous, lib/colmena-pedidos.js). Each author is "Persona 1",
// "Persona 2", in the order they show up among the messages that go, and the bot is "Claudia"; a mention is its
// person's label, or "alguien" for whoever wrote none of them; a number written in a message is covered, and so is a
// mail address. Of a picture, an audio or a sticker goes the mark the memory keeps (lib/adjuntos.js), which never was
// the file. What someone types of someone else in plain words stays as typed: this covers who's who, not what's said.
//
// The memory keeps a mention as the name the bot had for whoever it was ("@Ana", lib/menciones.js), without the "@"
// when the name would read as one (five digits, or a 0), and the author of a message by the name it had for them. So a
// mention is told by the names it's given, whatever their capitals, the longest that fits first ("@Ana Laura" isn't
// "@Ana"), and only where a word doesn't go on ("@Anabel" isn't "@Ana" either), in one pass over the text: a label put
// in isn't read again as a name. A name two of the group's people share is "alguien": a mention put on the wrong one
// would be worse than one put on nobody. "@Claudia" is the bot's, and stays. Nothing done on load, and no imports: it
// only works on what it's given.
export const ANONIMO = { BOT: "Claudia", OTRO: "alguien", NUMERO: "[número]", CORREO: "[correo]" };

// A run that reads as a phone number or an id: eight digits or more, however they're spaced.
const NUMERO = /\+?\d(?:[\s().-]{0,2}\d){7,}/g;
const CORREO = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
// A name lib/menciones.js writes without its "@". Looked for bare only when it has a letter: one of digits alone is a
// number, covered as one when it's as long as a phone's, and "0" alone would take every zero in a text.
const SIN_ARROBA = /^(\d{5}|0)/;
const CON_LETRA = /\p{L}/u;
const LETRA_O_NUMERO = /[\p{L}\p{N}]/u;
const clave = (nombre) => nombre.toLowerCase();
const NO_SON_DE_NADIE = new Set([ANONIMO.OTRO, ANONIMO.BOT].map(clave));
// Whether a word goes on at that place of a text: a name doesn't end there, nor start bare after it.
const sigue = (texto, i) => i >= 0 && i < texto.length && LETRA_O_NUMERO.test(texto[i]);

// What covers the mentions of a text: of the names given ([[name, label]]), each where it's mentioned, as "@label".
// Looked up by length at each "@" (and at each digit, for the names written bare): a regular expression with every name
// in it took seconds to build with the thousands an install knows.
export function tapador(nombres) {
  const conArroba = new Map();
  const sueltos = new Map();
  for (const [nombre, etiqueta] of nombres) {
    if (typeof nombre !== "string" || !nombre) continue;
    conArroba.set(clave(nombre), etiqueta);
    if (SIN_ARROBA.test(nombre) && CON_LETRA.test(nombre)) sueltos.set(clave(nombre), etiqueta);
  }
  // The lengths there are, the longest first: at each place, the longest name that fits.
  const largos = [...new Set(nombres.map(([nombre]) => (typeof nombre === "string" ? nombre.length : 0)).filter(Boolean))].sort((a, b) => b - a);
  return (texto) => {
    let tapado = "";
    let hasta = 0;
    for (let i = 0; i < texto.length; i++) {
      const arroba = texto[i] === "@";
      if (!arroba && !(sueltos.size && /\d/.test(texto[i]) && !sigue(texto, i - 1) && texto[i - 1] !== "@")) continue;
      const desde = arroba ? i + 1 : i;
      for (const largo of largos) {
        if (desde + largo > texto.length || sigue(texto, desde + largo)) continue;
        const etiqueta = (arroba ? conArroba : sueltos).get(clave(texto.slice(desde, desde + largo)));
        if (etiqueta === undefined) continue;
        tapado += `${texto.slice(hasta, i)}@${etiqueta}`;
        hasta = desde + largo;
        i = hasta - 1;
        break;
      }
    }
    return tapado + texto.slice(hasta);
  };
}

const limpiar = (texto, tapar) => tapar(String(texto ?? "").replace(CORREO, ANONIMO.CORREO)).replace(NUMERO, ANONIMO.NUMERO);

// A text without who's who: each mention of the names given ([[name, label]]) as its label, and no number or mail
// address in it.
export const sinQuienEsQuien = (texto, nombres = []) => limpiar(texto, tapador(nombres));

// The messages that go (lista, as lib/contexto-chat.js keeps them, the oldest first), each as { fecha, quien, texto }
// without who's who. todos: every message the memory has of that chat, whose authors' names a mention may carry.
// miembros: the group's people, [{ ids, nombres }]: every id they may write with, so whoever wrote under two is one
// person, and every name a mention may carry of them. conocidos: the names of anyone else the bot knows, "alguien"
// unless one of the group's people has it too.
export function anonimizar(lista, { todos = lista, miembros = [], conocidos = [] } = {}) {
  const deMiembro = new Map();
  miembros.forEach(({ ids = [] }, i) => ids.forEach((id) => id && deMiembro.set(id, `miembro:${i}`)));
  // Who wrote it, as one thing to tell people apart by: never sent.
  const quien = (x) => deMiembro.get(x.usuario) || deMiembro.get(x.participant) || x.usuario || x.participant || `nombre:${x.nombre}`;
  const etiquetas = new Map();
  for (const x of lista) if (!x.esBot && !etiquetas.has(quien(x))) etiquetas.set(quien(x), `Persona ${etiquetas.size + 1}`);
  // Each name a mention may carry, its capitals aside, with which of the group's people carry it.
  const personas = new Map();
  const anotar = (crudo, alguien) => {
    const nombre = typeof crudo === "string" ? crudo.trim() : "";
    const k = clave(nombre);
    if (!nombre || NO_SON_DE_NADIE.has(k)) return;
    if (!personas.has(k)) personas.set(k, { nombre, quienes: new Set() });
    if (alguien) personas.get(k).quienes.add(alguien);
  };
  for (const x of todos) if (!x.esBot) anotar(x.nombre, quien(x));
  miembros.forEach(({ nombres = [] }, i) => nombres.forEach((nombre) => anotar(nombre, `miembro:${i}`)));
  for (const nombre of conocidos) anotar(nombre, null);
  const etiquetaDe = ({ quienes }) => (quienes.size === 1 ? (etiquetas.get([...quienes][0]) ?? ANONIMO.OTRO) : ANONIMO.OTRO);
  const tapar = tapador([...personas.values()].map((p) => [p.nombre, etiquetaDe(p)]));
  return lista.map((x) => ({ fecha: x.fecha, quien: x.esBot ? ANONIMO.BOT : etiquetas.get(quien(x)), texto: limpiar(x.texto, tapar) }));
}
