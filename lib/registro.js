// The last lines the bot wrote to its console, kept in memory: what the owner sees in Termux, for whoever can't look at
// that screen. The hive's operator asks for them, when this install's owner lets the hive ask (lib/colmena-pedidos.js).
// Nothing is written to disk, and what's kept goes when the process does.
import { format } from "node:util";

export const REGISTRO = { LINEAS: 300, LARGO: 400 };

const lineas = [];
let instalado = null;

const dos = (n) => String(n).padStart(2, "0");
const hora = (d) => `${dos(d.getDate())}/${dos(d.getMonth() + 1)} ${dos(d.getHours())}:${dos(d.getMinutes())}:${dos(d.getSeconds())}`;
// The colours a terminal is told to paint with: not part of what was said.
const SIN_COLOR = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*[A-Za-z]`, "g");

// One thing said: each of its lines kept apart, with when and how (W for a warning, E for an error), cut at LARGO.
export function anotarEnRegistro(nivel, args, ahora = new Date()) {
  let texto;
  try {
    texto = format(...args);
  } catch {
    texto = "(no se pudo escribir)";
  }
  for (const linea of texto.replace(SIN_COLOR, "").split("\n")) {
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
