import { join } from "path";
import { setupPrimary, fork } from "cluster";
import { revisarTrasCaida } from "./lib/paquetes.js";
import { proximoReinicio } from "./lib/reinicio.js";
import { crearCopiaDeMemoria } from "./lib/relevo-memoria.js";
import { crearCopiaDelRegistro } from "./lib/relevo-registro.js";

// main.js's clock (arranque.js): the line this writes in the log when main.js ends goes among main.js's own.
process.env.TZ ||= "America/Montevideo";

// Quick crashes in a row: a bot that dies as it starts waits longer each time before the next attempt
// (lib/reinicio.js).
let fallosSeguidos = 0;

// The copies of Claudia's short-term memory (lib/relevo-memoria.js) and of her log (lib/relevo-registro.js): they
// outlive each main.js, so cutting it to update loses neither what the groups said nor what the bot wrote.
const copiaDeMemoria = crearCopiaDeMemoria();
const copiaDelRegistro = crearCopiaDelRegistro();
const avisarFallo = (e) => {
  if (e) console.error("[relevo] no se pudo contestar a main.js:", e.message || e);
};

function start(file) {
  const args = [join(import.meta.dirname, file), ...process.argv.slice(2)];
  setupPrimary({ exec: args[0], args: args.slice(1) });
  const inicio = Date.now();
  const p = fork();
  const memoria = copiaDeMemoria.trabajadorNuevo();
  const registro = copiaDelRegistro.trabajadorNuevo();
  const responder = (respuesta) => {
    try {
      p.send(respuesta, avisarFallo);
    } catch (e) {
      avisarFallo(e);
    }
  };
  p.on("message", (mensaje) => {
    memoria.atender(mensaje, responder);
    registro.atender(mensaje, responder);
  });
  // Unheard, an "error" from the worker (a reply to one that had just died) would take the supervisor down.
  p.on("error", (e) => console.error("[relevo]", e?.message || e));
  p.on("exit", (code, signal) => {
    memoria.termino(Date.now() - inicio);
    if (code === 0) return;
    const { fallos, espera } = proximoReinicio(fallosSeguidos, Date.now() - inicio);
    fallosSeguidos = fallos;
    registro.termino({ codigo: code, senal: signal, esperaMs: espera });
    if (espera === 0) {
      console.log(`Reiniciando proceso...`);
      start(file);
      return;
    }
    console.log(`Reiniciando proceso en ${Math.round(espera / 1000)} s (se cayó al arrancar ${fallos} ${fallos === 1 ? "vez" : "veces"} seguidas)...`);
    setTimeout(() => start(file), espera);
    // If it's for want of a package, which one and how to install them. The next attempt doesn't wait for it.
    revisarTrasCaida(import.meta.dirname);
  });
}
start("main.js");
