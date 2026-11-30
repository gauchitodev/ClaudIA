// Insults and lewd remarks thrown at Claudia ("claudia puta", "claudia buenota", "mostrá las tetas"). She answered every
// one of them, because whoever names her or mentions her always got words (plugins/_auto-ia.js): one more message of
// hers for each, and the last word in a game nobody wins. A person lets those go by.
//
// This only finds the candidates, by their words; it doesn't decide. A message that has one is offered "nada" too, and
// the AI is told (FORMA_AGRAVIO) to keep quiet when the message is only that, and to answer as always when there's
// also something asked of her ("la puta madre, claudia, no anda el play"), or when it's a joke between friends that
// isn't aimed at her. So a list that catches a bit too much costs nothing but the choice.
import { normalizar } from "./iniciativa.js";

const PALABRAS = [
  // insults
  "puta", "putita", "puton", "trola", "trolita", "prostituta", "zorra", "perra", "forra", "conchuda", "pelotuda",
  "idiota", "estupida", "tarada", "imbecil", "mogolica", "retrasada", "inutil", "basura", "chupala", "chupame",
  "chupamela", "mamala", "mamamela", "hdp", "lpm", "lpqtp", "ctm", "concha", "sorete", "garca", "gorda", "fea",
  "callate", "cerra el orto", "anda a cagar", "la concha de tu madre", "hija de puta", "te odio",
  // lewd
  "buenota", "buenisima", "rica", "riquisima", "mamita", "mamasita", "sexy", "tetas", "tetona", "culo", "culona", "orto",
  "nalgas", "pack", "nudes", "desnuda", "en bolas", "coger", "cogerte", "te cojo", "garchar", "garcharte", "te garcho",
  "te parto", "petera", "pete", "chupar", "mamar", "calentona", "caliente", "trola", "pajera", "bombacha", "tanga",
];

const PATRON = new RegExp(`(^|[^a-z0-9])(${PALABRAS.map((p) => p.replace(/ /g, "\\s+")).join("|")})(?=$|[^a-z0-9])`);

// Whether a message has an insult or a lewd remark in it.
export const tieneAgravio = (texto) => PATRON.test(normalizar(texto));

export const FORMA_AGRAVIO = `(También solo para vos: en ese mensaje hay una grosería. Decí en "forma" cómo seguís. Si el mensaje es solo un insulto para vos, o un comentario sexual o de cómo estás buena, sin pedirte ni preguntarte nada, poné "nada" y dejá "respuesta" vacía: a eso no se le contesta, ni con chiste. Si además te preguntan o te piden algo de verdad, o la grosería es una exclamación o una joda entre ellos que no va contra vos, poné "texto" y contestá eso como siempre, sin darle bola a la grosería.)`;
