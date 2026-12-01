// The last lines the bot wrote to its console, kept in memory: what the owner sees in Termux, for whoever can't look at
// that screen. The hive's operator asks for them, when this install's owner lets the hive ask (lib/colmena-pedidos.js).
// Nothing is written to disk, and what's kept goes when the process does.
//
// A line is cleaned as it's kept, so what could be a secret never gets here, whoever asks later: an object is written
// one level deep and without what its keys call a key or a token, a buffer without its bytes, and from the text go
// this install's own API keys, what follows "Bearer", any long run of letters and digits (a key, a token, a hash) and
// all but the last three digits of a long number (a phone, a LID). libsignal, under Baileys, prints whole sessions,
// keys and all; lib/reconexion.js keeps the ones it knows of off the console, and this is for the ones it doesn't.
// It's a net, not a proof: a message someone wrote, logged whole, would still be here.
import { inspect, format } from "node:util";
import { configuracion } from "./configuracion.js";

export const REGISTRO = { LINEAS: 300, LARGO: 400 };

const lineas = [];
let instalado = null;

const dos = (n) => String(n).padStart(2, "0");
const hora = (d) => `${dos(d.getDate())}/${dos(d.getMonth() + 1)} ${dos(d.getHours())}:${dos(d.getMinutes())}:${dos(d.getSeconds())}`;
// The colours a terminal is told to paint with: not part of what was said.
const SIN_COLOR = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*[A-Za-z]`, "g");

export const OCULTO = "[oculto]";
// A key of an object that holds something to keep: its value isn't written, whatever it is.
const CLAVE_SECRETA = /key|token|secret|clave|password|contrase|credential|creds|authorization|cookie|signature|firma|session|sesion|registration|identity/i;
// A setting of config.toml that is a secret, by its name.
const AJUSTE_SECRETO = /key|token|secret|clave|password/i;
const BUFFER = /<Buffer[^>]*>|Uint8Array\(\d+\) \[[^\]]*\]/g;
const BEARER = /\b(Bearer|Basic)\s+[^\s"',]+/gi;
// 24 or more of what a key is written with, holding a letter and a digit: base64, hex, a token. A word isn't one.
const CORRIDA = /[A-Za-z0-9+/_=-]{24,}/g;
const pareceSecreto = (t) => /[A-Za-z]/.test(t) && /\d/.test(t);
// A phone number or a LID: all of it but its last three digits, enough to tell two apart.
const NUMERO = /\d{8,}/g;

// This install's own secrets, as config.toml has them: asked each time, the settings can change (.addowner writes).
function secretosDeLaConfiguracion() {
  const secretos = [];
  const mirar = (objeto, nivel) => {
    for (const [clave, valor] of Object.entries(objeto || {})) {
      if (typeof valor === "string" && valor.length >= 8 && AJUSTE_SECRETO.test(clave)) secretos.push(valor);
      else if (valor && typeof valor === "object" && nivel < 2) mirar(valor, nivel + 1);
    }
  };
  mirar(configuracion, 0);
  return secretos;
}

// An object as it's written: one level deep, and without the values its keys say are secrets.
function sinSecretos(objeto) {
  if (Array.isArray(objeto)) return objeto;
  const limpio = {};
  for (const [clave, valor] of Object.entries(objeto)) limpio[clave] = CLAVE_SECRETA.test(clave) ? OCULTO : valor;
  return limpio;
}

function escribir(arg) {
  if (typeof arg === "string") return arg;
  if (arg instanceof Error) return String(arg.stack || arg.message).split("\n").slice(0, 6).join("\n");
  if (arg && typeof arg === "object") {
    if (ArrayBuffer.isView(arg) || arg instanceof ArrayBuffer) return `<${arg.constructor.name} de ${arg.byteLength} bytes>`;
    return inspect(sinSecretos(arg), { depth: 1, breakLength: Infinity, maxArrayLength: 10, maxStringLength: 200 });
  }
  return String(arg);
}

// A text with what could be a secret taken out.
export function limpiarParaElRegistro(texto) {
  let t = String(texto).replace(SIN_COLOR, "");
  for (const secreto of secretosDeLaConfiguracion()) t = t.split(secreto).join(OCULTO);
  return t
    .replace(BUFFER, "<Buffer>")
    .replace(BEARER, `$1 ${OCULTO}`)
    .replace(CORRIDA, (corrida) => (pareceSecreto(corrida) ? OCULTO : corrida))
    .replace(NUMERO, (numero) => `…${numero.slice(-3)}`);
}

// One thing said: each of its lines kept apart, with when and how (W for a warning, E for an error), cleaned and cut
// at LARGO.
export function anotarEnRegistro(nivel, args, ahora = new Date()) {
  let texto;
  try {
    // As console writes it, "%s" and the like filled in, with each thing already written the way it's kept.
    const escritos = args.map(escribir);
    texto = limpiarParaElRegistro(/%[sdifjoOc%]/.test(escritos[0] ?? "") ? format(...escritos) : escritos.join(" "));
  } catch {
    texto = "(no se pudo escribir)";
  }
  for (const linea of texto.split("\n")) {
    if (!linea.trim()) continue;
    lineas.push(`${hora(ahora)} ${nivel} ${linea.length > REGISTRO.LARGO ? `${linea.slice(0, REGISTRO.LARGO)}…` : linea}`);
  }
  if (lineas.length > REGISTRO.LINEAS) lineas.splice(0, lineas.length - REGISTRO.LINEAS);
}

// Keeps what console.log, console.warn and console.error say from now on, and lets it through as always. Once: a
// second call leaves things as they are. consola is only swapped in the tests.
export function instalarRegistro(consola = console) {
  if (instalado) return;
  instalado = { consola, log: consola.log, warn: consola.warn, error: consola.error };
  for (const [metodo, nivel] of [["log", " "], ["warn", "W"], ["error", "E"]]) {
    const original = consola[metodo];
    consola[metodo] = (...args) => {
      anotarEnRegistro(nivel, args);
      return original.apply(consola, args);
    };
  }
}

// The last n lines, the oldest first.
export const ultimasLineas = (n = REGISTRO.LINEAS) => lineas.slice(-n);

// For the tests: as when the process starts.
export function _olvidar() {
  if (instalado) Object.assign(instalado.consola, { log: instalado.log, warn: instalado.warn, error: instalado.error });
  instalado = null;
  lineas.length = 0;
}
