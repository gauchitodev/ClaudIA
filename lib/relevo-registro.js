// Claudia's log (lib/registro.js) outlives a restart of main.js, as her memory does (lib/relevo-memoria.js) and over
// the same channel: main.js sends start-process.js each line as it keeps it, and the main.js that comes next asks for
// the earlier ones and puts them before its own. Between the two goes a line of the supervisor's that says how the one
// before ended: its exit code, or the signal that killed it. The error that takes main.js down, which Node writes past
// the console, lib/registro.js keeps and sends as the process goes. So a restart from the hive, an update or a crash
// leaves the log whole, and what came before it there to read; a full restart (the tablet, Termux, a new npm start)
// still empties it. Nothing goes to disk.
// Only node:cluster: start-process.js loads this, and the less it carries the less can take it down.
import cluster from "node:cluster";

export const RELEVO_REGISTRO = {
  // How much of the log is kept, here and in main.js: the newest lines that weigh this much as they travel to the hive
  // (pesoDeLinea), which takes that much in one answer. Thousands of lines.
  BYTES: 500 * 1000,
  // How long main.js listens for the copy: a slow tablet, or a supervisor from before this, which never answers.
  ESPERA_MS: 5000,
};

// The channel to the supervisor, or null when there's none: the tests, or main.js run by hand.
export function canalDelProceso() {
  if (!cluster.isWorker || typeof process.send !== "function") return null;
  return {
    // With a callback: without one, a send on a closed channel raises an "error" on process, which takes main.js down.
    enviar: (mensaje) => {
      try {
        if (process.connected) process.send(mensaje, () => {});
      } catch {
        // the supervisor is gone: nothing to tell
      }
    },
    escuchar: (fn) => process.on("message", fn),
    dejar: (fn) => process.off("message", fn),
  };
}

const dos = (n) => String(n).padStart(2, "0");
// When a line was written, as each one starts: day/month hour:minute:second, in the process's time zone (TZ, which
// arranque.js and start-process.js default alike).
export const hora = (d) => `${dos(d.getDate())}/${dos(d.getMonth() + 1)} ${dos(d.getHours())}:${dos(d.getMinutes())}:${dos(d.getSeconds())}`;

// What a line weighs as the hive gets it: its bytes in the JSON of the answer, and the line break that joins it to the
// next, which there takes two (\n), as many as the two quotes stringify adds. So the weights of the lines add up to the
// bytes of the whole log's text in that JSON, its quotes included.
export const pesoDeLinea = (linea) => Buffer.byteLength(JSON.stringify(linea));

// start-process.js's copy: the lines of each main.js apart, in the order they were forked, the newest that weigh
// BYTES. A main.js that's gone may still have lines on their way (the error that took it down is sent as it dies):
// they go with its own, before the next one's, and before the supervisor's line about how it ended. trabajadorNuevo()
// for each fork: what hears that main.js, and what tells how it ended. Nothing a main.js sends, however broken, takes
// the supervisor down.
export function crearCopiaDelRegistro() {
  // [{ lineas, cierre }], the oldest first. cierre: the supervisor's line about how it ended, null while it runs.
  const vidas = [];
  let peso = 0;
  const recortar = () => {
    while (peso > RELEVO_REGISTRO.BYTES && vidas.length) {
      const vida = vidas[0];
      if (vida.lineas.length) peso -= pesoDeLinea(vida.lineas.shift());
      else if (vida.cierre !== null) {
        peso -= pesoDeLinea(vida.cierre);
        vida.cierre = null;
      } else vidas.shift();
    }
  };
  // Every line kept of the ones forked before that one (all of them, for null), each with how it ended.
  const anteriores = (vida) => {
    const hasta = vida === null ? vidas.length : Math.max(0, vidas.indexOf(vida));
    return vidas.slice(0, hasta).flatMap((v) => (v.cierre === null ? v.lineas : [...v.lineas, v.cierre]));
  };
  return {
    // For the tests: all it keeps, in order.
    lineas: () => anteriores(null),
    trabajadorNuevo() {
      const vida = { lineas: [], cierre: null };
      vidas.push(vida);
      let fallos = 0;
      return {
        atender(mensaje, responder) {
          try {
            if (!mensaje || typeof mensaje !== "object") return;
            if (mensaje.tipo === "registro:lineas") {
              // One whose lines were all dropped, for being the oldest, has nowhere to put more.
              if (!Array.isArray(mensaje.lineas) || !vidas.includes(vida)) return;
              for (const linea of mensaje.lineas) {
                if (typeof linea !== "string") continue;
                vida.lineas.push(linea);
                peso += pesoDeLinea(linea);
              }
              recortar();
            } else if (mensaje.tipo === "registro:pido") {
              responder({ tipo: "registro:copia", lineas: anteriores(vida) });
            }
          } catch (e) {
            if (fallos++ === 0) console.error("[registro] el supervisor no pudo atender a main.js:", e?.message || e);
          }
        },
        // It ended, with that code or killed by that signal, and is launched again after esperaMs.
        termino({ codigo, senal, esperaMs = 0 }, ahora = new Date()) {
          if (!vidas.includes(vida)) return;
          const como = senal ? `por ${senal}` : `con el código ${codigo}`;
          vida.cierre = `${hora(ahora)} W [start-process] main.js terminó ${como}: lo relanzo${esperaMs > 0 ? ` en ${Math.round(esperaMs / 1000)} s` : ""}.`;
          peso += pesoDeLinea(vida.cierre);
          recortar();
        },
      };
    },
  };
}
