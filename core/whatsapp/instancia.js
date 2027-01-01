// One bot per folder. Two processes with the same session (an old one left running, and the start run again by hand or
// by the watchdog) took the session from each other: WhatsApp gives it to the last one to connect and closes the other
// (440), which reconnected 5 s later and closed the first, for ever, with both answering the same messages and running
// the same scheduled tasks (announcements and payments twice) on the same database.
//
// The lock is a unix socket in a folder of the bot's, listened on while the bot runs: the system lets go of it when the
// process ends, however it ends (a kill -9 or Android dropping it included), and a file left behind by one that died is
// told apart because nobody answers there. Whoever answers says its pid. When the lock can't be had for any other
// reason (the system doesn't allow the socket, the path is too long), the bot starts all the same, with a warning: a
// lock that kept it from starting would be worse than the risk it covers.
import net from "node:net";
import fs from "node:fs";

export const _dep = { pid: () => process.pid };

// Resolves to { ok: true, soltar } when it's ours, { ok: false, pid } when another process holds it (with its pid, or
// null if it didn't say), or { ok: true, sinCandado: error } when it couldn't be taken nor checked.
export function tomarCandado(ruta) {
  return new Promise((resolve) => {
    const escuchar = (reintento) => {
      const servidor = net.createServer((socket) => socket.end(`${_dep.pid()}\n`));
      servidor.once("listening", () => {
        servidor.unref(); // it doesn't keep the process alive by itself
        resolve({ ok: true, soltar: () => new Promise((listo) => servidor.close(() => listo())) });
      });
      servidor.once("error", (e) => {
        if (e.code !== "EADDRINUSE" || reintento) return resolve({ ok: true, sinCandado: e });
        preguntar(ruta).then((pid) => {
          if (pid !== undefined) return resolve({ ok: false, pid });
          // Nobody there: a file left by a process that died. Out of the way, and listened on.
          try {
            fs.unlinkSync(ruta);
          } catch (error) {
            return resolve({ ok: true, sinCandado: error });
          }
          escuchar(true);
        });
      });
      servidor.listen(ruta);
    };
    escuchar(false);
  });
}

// Who's at `ruta`: its pid (null if it said nothing readable), or undefined when nobody answers.
function preguntar(ruta) {
  return new Promise((resolve) => {
    let dicho = "";
    const socket = net.connect(ruta);
    const corte = setTimeout(() => socket.destroy(), 2000);
    socket.on("data", (d) => (dicho += d));
    socket.once("error", () => {
      clearTimeout(corte);
      resolve(undefined);
    });
    socket.once("close", (conError) => {
      clearTimeout(corte);
      if (conError) return;
      const pid = Number.parseInt(dicho, 10);
      resolve(Number.isInteger(pid) ? pid : null);
    });
  });
}
