// What main.js does when the WhatsApp connection closes (anything but a logout).
//
// It used to try 5 times, 5 to 25 s apart, and then quit so start-process.js would relaunch it: 75 s in all. On the
// tablet the connection drops now and then for a minute or three (a 428, then 408s: the socket can't get through), so
// most of those drops ended in a whole restart, which reloads plugins, the database and the memory for nothing, and
// then failed again on its first tries. Now it keeps trying, 5 s more each time up to a minute, and only after
// RECONEXION.MAX_INTENTOS (about a quarter of an hour) does it quit, in case it's this process that's stuck.
//
// Each drop is logged with the time and with whether the tablet could resolve WhatsApp's address right then, so the
// log tells a network that's gone from WhatsApp closing on us.
import { lookup } from "dns/promises";

export const RECONEXION = {
  PASO_MS: 5000, // the wait grows this much per attempt
  ESPERA_MAX_MS: 60 * 1000,
  MAX_INTENTOS: 20, // 5+10+…+60 s: around 15 minutes before giving up on this process
  HOST: "web.whatsapp.com",
  DNS_MS: 4000,
};

// The wait before attempt number `intento` (from 1).
export function esperaReconexion(intento) {
  return Math.min(intento * RECONEXION.PASO_MS, RECONEXION.ESPERA_MAX_MS);
}

export const seRinde = (intento) => intento > RECONEXION.MAX_INTENTOS;

// 440 (Baileys' connectionReplaced): WhatsApp gave the session to another connection with the same credentials, a copy
// of the bot in another folder or on another machine (one in this folder is kept out by lib/instancia.js). Coming
// back at once took the session back, the other one did the same, and each connection that got through started its
// count again: a tug of war every few seconds, for ever, the kind of thing that gets a number banned. After a 440 it
// waits a few minutes.
export const REEMPLAZADA = 440;
RECONEXION.REEMPLAZADA_MS = 5 * 60 * 1000;
export const esperaTrasCierre = (intento, codigo) => (codigo === REEMPLAZADA ? Math.max(RECONEXION.REEMPLAZADA_MS, esperaReconexion(intento)) : esperaReconexion(intento));

// A close that is WhatsApp turning us down, not the network failing: 405 (it won't take this client, as with a Web
// version too old) and 403 (the number is barred). Trying again doesn't fix those, and on the 30/11 night the bot
// tried once a minute for nine and a half hours, which only makes a number look worse to WhatsApp. So after
// RECONEXION.MAX_RECHAZOS of them in a row main.js stops for good (exit 0, which start-process.js doesn't relaunch)
// and someone starts it again by hand once the cause is fixed.
export const RECHAZOS = new Set([403, 405]);
RECONEXION.MAX_RECHAZOS = 5; // about 75 s of trying

// How many rejections in a row after a close with `codigo`: one more if it is one, back to 0 if it isn't.
export const contarRechazo = (seguidos, codigo) => (RECHAZOS.has(codigo) ? seguidos + 1 : 0);
export const frenaPorRechazo = (seguidos) => seguidos >= RECONEXION.MAX_RECHAZOS;

export const _dep = { lookup: (host) => lookup(host) };

// Whether the tablet resolves WhatsApp's address right now: "sí", "no (CODE)" or "no (tardó)". Never throws.
export async function hayRed() {
  let reloj;
  const tarde = new Promise((r) => (reloj = setTimeout(() => r("no (tardó)"), RECONEXION.DNS_MS)));
  const prueba = _dep
    .lookup(RECONEXION.HOST)
    .then(() => "sí")
    .catch((e) => `no (${e?.code || "error"})`);
  try {
    return await Promise.race([prueba, tarde]);
  } finally {
    clearTimeout(reloj);
  }
}

export const horaCorta = (ms = Date.now()) => new Date(ms).toLocaleTimeString("es-UY", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });

// libsignal (under Baileys) prints a whole session, keys and all, every time it opens or closes one: a few thousand
// times a day, a good part of what made claudia-fondo.log weigh 76 MB. Those lines go; everything else still prints.
const RUIDO_SIGNAL = ["Closing session", "Opening session", "Removing old closed session", "Migrating session to", "Decrypted message with closed session"];
export const esRuidoSignal = (primero) => typeof primero === "string" && RUIDO_SIGNAL.some((r) => primero.startsWith(r));

const callados = new WeakSet();
export function callarRuidoSignal(consola = console) {
  if (callados.has(consola)) return;
  callados.add(consola);
  for (const nivel of ["info", "warn"]) {
    const original = consola[nivel].bind(consola);
    consola[nivel] = (...args) => {
      if (!esRuidoSignal(args[0])) original(...args);
    };
  }
}
