// What the bot wrote to its console, kept in memory: what the owner sees in Termux, for whoever can't look at that
// screen. The hive's operator asks for it, when this install's owner lets the hive ask (lib/colmena-pedidos.js), and
// all of it goes: the newest lines that weigh RELEVO_REGISTRO.BYTES, what the hive takes in one answer. start-process.js
// keeps a copy (lib/relevo-registro.js), so a restart of main.js leaves it whole, with the error that caused it if one
// did. Nothing is written to disk: a full restart (the tablet, Termux, a new npm start) empties it.
//
// A line is cleaned as it's kept, so what could be a secret never gets here, whoever asks later: an object is written
// one level deep and without what its keys call a key or a token, a buffer without its bytes, and from the text go
// this install's own API keys, what follows "Bearer", any long run of letters and digits (a key, a token, a hash) and
// all but the last three digits of a long number (a phone, a LID). libsignal, under Baileys, prints whole sessions,
// keys and all; lib/reconexion.js keeps the ones it knows of off the console, and this is for the ones it doesn't.
// It's a net, not a proof: a message someone wrote, logged whole, would still be here.
import { inspect, format } from "node:util";
import { configuracion } from "./configuracion.js";
import { RELEVO_REGISTRO, canalDelProceso, hora, pesoDeLinea } from "./relevo-registro.js";

// How long a line may be: past it, it's cut. An error goes with its whole stack, a line for each call in it.
export const REGISTRO = { LARGO: 4000 };

let lineas = [];
// What they weigh together, as the hive gets them (pesoDeLinea): RELEVO_REGISTRO.BYTES at most.
let peso = 0;
// To start-process.js, when it forked this main.js: each line goes there too.
let canal = null;
let instalado = null;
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
  if (arg instanceof Error) return String(arg.stack || arg.message);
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

// Lines into the log, after what's in it, or before it (what the main.js before this one wrote). Then the oldest go,
// as many as it takes to weigh no more than it may.
function guardar(nuevas, antes = false) {
  for (const linea of nuevas) peso += pesoDeLinea(linea);
  if (antes) lineas = nuevas.concat(lineas);
  else for (const linea of nuevas) lineas.push(linea);
  if (peso <= RELEVO_REGISTRO.BYTES) return;
  let fuera = 0;
  while (peso > RELEVO_REGISTRO.BYTES && fuera < lineas.length) peso -= pesoDeLinea(lineas[fuera++]);
  lineas.splice(0, fuera);
}

// One thing said: each of its lines kept apart, with when and how (W for a warning, E for an error), cleaned and cut
// at LARGO, and sent to start-process.js.
export function anotarEnRegistro(nivel, args, ahora = new Date()) {
  let texto;
  try {
    // As console writes it, "%s" and the like filled in, with each thing already written the way it's kept.
    const escritos = args.map(escribir);
    texto = limpiarParaElRegistro(/%[sdifjoOc%]/.test(escritos[0] ?? "") ? format(...escritos) : escritos.join(" "));
  } catch {
    texto = "(no se pudo escribir)";
  }
  const nuevas = [];
  for (const linea of texto.split("\n")) {
    if (!linea.trim()) continue;
    // Well formed: a cut through an emoji leaves half of it, which the hive couldn't store.
    nuevas.push(`${hora(ahora)} ${nivel} ${linea.length > REGISTRO.LARGO ? `${linea.slice(0, REGISTRO.LARGO)}…` : linea}`.toWellFormed());
  }
  if (!nuevas.length) return;
  guardar(nuevas);
  canal?.enviar({ tipo: "registro:lineas", lineas: nuevas });
}

// What the main.js before this one wrote, from start-process.js's copy, which goes before what this one has written
// since. Nobody waits for it: a supervisor from before this doesn't answer, and nothing is lost meanwhile. How many
// lines came back. este.soltar stops listening (the tests, when the log starts over).
function recuperar(alSupervisor, este) {
  return new Promise((resolve) => {
    let listo = false;
    const terminar = (n) => {
      if (listo) return;
      listo = true;
      clearTimeout(reloj);
      alSupervisor.dejar(oir);
      resolve(n);
    };
    const oir = (mensaje) => {
      if (mensaje?.tipo !== "registro:copia") return;
      const viejas = Array.isArray(mensaje.lineas) ? mensaje.lineas.filter((l) => typeof l === "string") : [];
      if (viejas.length) guardar(viejas, true);
      terminar(viejas.length);
    };
    const reloj = setTimeout(() => terminar(0), RELEVO_REGISTRO.ESPERA_MS);
    este.soltar = () => terminar(0);
    alSupervisor.escuchar(oir);
    alSupervisor.enviar({ tipo: "registro:pido" });
  });
}

// Keeps what console.log, console.warn and console.error say from now on, and lets it through as always; and the error
// that takes the process down, which Node writes past the console. In a main.js that start-process.js forked, each
// line goes to its copy too, and what the main.js before this one wrote comes back from it. Once: a second call leaves
// things as they are. Returns how many lines came back, when they do (0 with no supervisor, or one that doesn't
// answer). consola, canal and proceso are only swapped in the tests.
export function instalarRegistro(consola = console, { canal: alSupervisor = canalDelProceso(), proceso = process } = {}) {
  if (instalado) return instalado.recuperadas;
  // A listener of this event doesn't change what happens next: the process goes down all the same.
  const caida = (error, origen) => anotarEnRegistro("E", [origen === "unhandledRejection" ? "Una promesa rechazada que nadie atrapó tira el proceso:" : "Un error que nadie atrapó tira el proceso:", error]);
  instalado = { consola, log: consola.log, warn: consola.warn, error: consola.error, proceso, caida };
  for (const [metodo, nivel] of [["log", " "], ["warn", "W"], ["error", "E"]]) {
    const original = consola[metodo];
    consola[metodo] = (...args) => {
      anotarEnRegistro(nivel, args);
      return original.apply(consola, args);
    };
  }
  proceso.on("uncaughtExceptionMonitor", caida);
  canal = alSupervisor;
  instalado.recuperadas = canal ? recuperar(canal, instalado) : Promise.resolve(0);
  return instalado.recuperadas;
}

// The last n lines (all of them, with no n), the oldest first.
export const ultimasLineas = (n = Infinity) => (n >= lineas.length ? lineas.slice() : lineas.slice(-n));

// For the tests: as when the process starts.
export function _olvidar() {
  if (instalado) {
    Object.assign(instalado.consola, { log: instalado.log, warn: instalado.warn, error: instalado.error });
    instalado.proceso.off("uncaughtExceptionMonitor", instalado.caida);
    instalado.soltar?.();
  }
  instalado = null;
  canal = null;
  lineas = [];
  peso = 0;
}
