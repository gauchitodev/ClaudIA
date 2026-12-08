import { test } from "node:test";
import assert from "node:assert/strict";
import { anonimizar, sinQuienEsQuien, ANONIMO } from "../lib/anonimizar.js";

// A chat's messages without who's who (lib/anonimizar.js), as the hive's operator gets a group's last messages when they
// ask for them anonymous. The messages are as lib/contexto-chat.js keeps them: the author by the name the bot had for
// them, and a mention as "@" and that name (lib/menciones.js).
const ANA = { usuario: "100@lid", participant: "100@lid" };
const BETO = { usuario: "200@lid", participant: "200@lid" };
const dijo = (quien, nombre, texto, fecha = 0) => ({ nombre, texto, esBot: false, fecha, id: null, ...quien });
const ella = (texto) => ({ nombre: "Claudia", texto, esBot: true, fecha: 0, id: null, usuario: null, participant: null });
const textos = (lista, opciones) => anonimizar(lista, opciones).map((x) => `${x.quien}: ${x.texto}`);

test("anonimizar: cada autor es «Persona N» en el orden en que aparece, ella es «Claudia», y la fecha queda", () => {
  const lista = [dijo(BETO, "Beto", "buenas", 5), ella("hola"), dijo(ANA, "Ana", "qué tal", 6), dijo(BETO, "Beto", "bien", 7)];
  assert.deepEqual(anonimizar(lista), [
    { fecha: 5, quien: "Persona 1", texto: "buenas" },
    { fecha: 0, quien: "Claudia", texto: "hola" },
    { fecha: 6, quien: "Persona 2", texto: "qué tal" },
    { fecha: 7, quien: "Persona 1", texto: "bien" },
  ]);
  // Without the ids someone wrote with, their name tells them apart: still nobody's name goes.
  assert.deepEqual(textos([dijo({}, "Ana", "uno"), dijo({}, "Beto", "dos"), dijo({}, "Ana", "tres")]), ["Persona 1: uno", "Persona 2: dos", "Persona 1: tres"]);
});

test("anonimizar: una mención de quien escribió es su etiqueta, y la de cualquier otro, «alguien»", () => {
  const todos = [dijo({ usuario: "300@lid" }, "Carla", "me voy del grupo"), dijo(ANA, "Ana", "@Beto venís?"), dijo(BETO, "Beto", "sí @Ana, y aviso a @Carla y a @Dani")];
  const lista = todos.slice(1);
  // Carla wrote, but not among what goes; Dani is someone else the bot knows; Eva, one of the group.
  const miembros = [{ ids: ["400@lid"], nombres: ["Eva"] }];
  assert.deepEqual(textos(lista, { todos, miembros, conocidos: ["Dani"] }), ["Persona 1: @Persona 2 venís?", "Persona 2: sí @Persona 1, y aviso a @alguien y a @alguien"]);
  assert.deepEqual(textos([dijo(ANA, "Ana", "@Eva y @eva")], { miembros }), ["Persona 1: @alguien y @alguien"], "sin importar las mayúsculas");
  // "@Claudia" is hers, and stays; "alguien" is nobody's name.
  assert.deepEqual(textos([dijo(ANA, "Ana", "@Claudia ruleta, y @alguien")], { conocidos: ["Claudia", "alguien"] }), ["Persona 1: @Claudia ruleta, y @alguien"]);
});

test("anonimizar: el nombre más largo que entra, solo donde la palabra no sigue, y una etiqueta puesta no se vuelve a leer", () => {
  const lista = [dijo(ANA, "Ana", "@Ana Laura, @Anabel, @Ana. y @Ana"), dijo(BETO, "Ana Laura", "@Persona, hola")];
  // "Persona" is someone's name too: the label put in for Ana isn't taken for it.
  assert.deepEqual(textos(lista, { conocidos: ["Persona"] }), ["Persona 1: @Persona 2, @Anabel, @Persona 1. y @Persona 1", "Persona 2: @alguien, hola"]);
});

test("anonimizar: un nombre que comparten dos del grupo es «alguien», y uno que repite alguien de afuera no tapa al de adentro", () => {
  const miembros = [
    { ids: ["100@lid"], nombres: ["Ana"] },
    { ids: ["500@lid"], nombres: ["Ana", "Ani"] },
  ];
  // Two Anas in the group: a mention put on the wrong one would be worse than one put on nobody.
  assert.deepEqual(textos([dijo(ANA, "Ana", "hola"), dijo(BETO, "Beto", "chau @Ana y @Ani")], { miembros }), ["Persona 1: hola", "Persona 2: chau @alguien y @alguien"]);
  // An Ana the bot knows from somewhere else: the one who wrote here is still hers.
  assert.deepEqual(textos([dijo(ANA, "Ana", "hola"), dijo(BETO, "Beto", "chau @Ana")], { conocidos: ["Ana"] }), ["Persona 1: hola", "Persona 2: chau @Persona 1"]);
});

test("anonimizar: quien escribió con su LID y con su número es una persona sola, si el grupo lo dice", () => {
  const miembros = [{ ids: ["100@lid", "59899000100@s.whatsapp.net"], nombres: ["Ana", "Anita"] }];
  const lista = [dijo(ANA, "Ana", "uno"), dijo(BETO, "Beto", "dos @Anita"), dijo({ usuario: "59899000100@s.whatsapp.net", participant: "59899000100@s.whatsapp.net" }, "Ana", "tres")];
  assert.deepEqual(textos(lista, { miembros }), ["Persona 1: uno", "Persona 2: dos @Persona 1", "Persona 1: tres"]);
});

test("anonimizar: los números largos y los correos van tapados; la hora, un precio o un número corto no", () => {
  // Eight digits are a landline's; seven, a price.
  assert.equal(
    sinQuienEsQuien("llamame al 099 123 456, al fijo 2901 2345 o al +598 (99) 765-432, o a ana.perez+grupo@mail.com.uy; nos vemos a las 10:30, son $ 1.500 (el premio, $ 2.500.000), mesa 12, el 1/12"),
    "llamame al [número], al fijo [número] o al [número], o a [correo]; nos vemos a las 10:30, son $ 1.500 (el premio, $ 2.500.000), mesa 12, el 1/12",
  );
  // Before the mentions: an address isn't read as "@" and a name.
  assert.equal(sinQuienEsQuien("escribile a juan@beto.com o a @Beto", [["Beto", "Persona 1"], ["beto.com", "alguien"]]), "escribile a [correo] o a @Persona 1");
  assert.equal(ANONIMO.NUMERO, "[número]");
});

test("anonimizar: un nombre que lib/menciones.js escribe sin «@» se encuentra igual, si tiene letras", () => {
  // conNombres leaves the "@" out of a name with five digits or a 0 in front: sendText would read it as a mention.
  const nombres = [["12345 Juan", "Persona 1"], ["0Ana", "alguien"], ["0", "alguien"], ["00000", "alguien"]];
  assert.equal(sinQuienEsQuien("hola 12345 Juan, y 0Ana; tengo 0 pesos y 00000 de saldo, x12345 Juan", nombres), "hola @Persona 1, y @alguien; tengo 0 pesos y 00000 de saldo, x12345 Juan");
});

test("anonimizar: con las decenas de miles de nombres que puede tener una instalación tarda un momento, no segundos", () => {
  // An expression with every name in it took seconds to build with ten thousand; on a tablet, more.
  const conocidos = Array.from({ length: 40000 }, (_, i) => `Persona de afuera número ${i} ${"x".repeat(i % 30)}`);
  const lista = Array.from({ length: 10 }, (_, i) => dijo(i % 2 ? ANA : BETO, i % 2 ? "Ana" : "Beto", `@${conocidos[i * 999]}, @Ana y @Beto ${"bla ".repeat(40)}`));
  const desde = performance.now();
  const hechos = anonimizar(lista, { conocidos });
  const tardo = performance.now() - desde;
  assert.match(hechos[1].texto, /^@alguien, @Persona 2 y @Persona 1 bla/);
  assert.ok(tardo < 5000, `${Math.round(tardo)} ms`);
});
