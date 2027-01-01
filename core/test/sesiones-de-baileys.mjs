// How many sessions the installed Baileys opens with someone's phone when it asks for their devices again. Run by
// sesiones-de-baileys.test.mjs in a process of its own, since a socket leaves timers going: it prints one line of JSON
// and exits. The socket is Baileys's own, connected to a server on this machine (servidor-falso.mjs), which answers
// what it asks: a devices query (usync), and a request for someone's keys (encrypt), which is what opening a session
// takes.
import pino from "pino";
import makeWASocket, { initAuthCreds } from "@whiskeysockets/baileys";
import { claves, hasta, hijo, levantarServidor } from "./servidor-falso.mjs";

// libsignal prints every session it retires, keys and all.
for (const nivel of ["info", "warn", "error"]) console[nivel] = () => {};

// Whatever goes wrong, it ends: nothing here waits on anyone's answer for long, but a socket is a socket.
setTimeout(() => {
  process.stderr.write("sesiones-de-baileys.mjs: pasó un minuto y medio sin terminar\n");
  process.exit(2);
}, 90_000).unref();

const GENTE = [1, 2, 3].map((i) => ({ pn: `5989900000${i}@s.whatsapp.net`, lid: `20000000000000${i}@lid` }));
const lidDe = new Map(GENTE.map((g) => [g.pn, g.lid]));
const GRUPO = "120363000000000001@g.us";
// Each person's phone (device 0) and a linked device of theirs.
const VINCULADO = 12;

// ---- The server ------------------------------------------------------------------------------------------------
const visto = { consultas: 0, claves: 0, forzadas: 0, mensajes: 0 };

function respuestaA(nodo) {
  if (nodo.tag === "message") visto.mensajes++;
  if (nodo.tag !== "iq") return null;
  const base = { tag: "iq", attrs: { type: "result", id: nodo.attrs.id, from: "s.whatsapp.net" } };
  if (nodo.attrs.xmlns === "usync") {
    visto.consultas++;
    // Each one's phone and linked device, and their LID: whether asked about by number or by LID, which is when
    // Baileys forced a session with every phone in a group, up to 7.2.4.
    const lista = hijo(hijo(nodo, "usync"), "list").content.map(({ attrs: { jid } }) => ({
      tag: "user",
      attrs: { jid },
      content: [
        { tag: "devices", attrs: {}, content: [{ tag: "device-list", attrs: {}, content: [{ tag: "device", attrs: { id: "0", "key-index": "0" } }, { tag: "device", attrs: { id: String(VINCULADO), "key-index": "3" } }] }] },
        { tag: "lid", attrs: { val: lidDe.get(jid) || jid } },
      ],
    }));
    return { ...base, content: [{ tag: "usync", attrs: {}, content: [{ tag: "list", attrs: {}, content: lista }] }] };
  }
  if (nodo.attrs.xmlns === "encrypt" && nodo.attrs.type === "get") {
    const pedidas = hijo(nodo, "key").content;
    visto.claves += pedidas.length;
    // Baileys says why it asks when it does it over a session it already has.
    visto.forzadas += pedidas.filter((u) => u.attrs.reason === "identity").length;
    return { ...base, content: [{ tag: "list", attrs: {}, content: pedidas.map((u) => claves(u.attrs.jid)) }] };
  }
  return { ...base, content: [] };
}

// The socket has only asked to connect by the time there's one to hand an answer to.
const servidor = await levantarServidor({ respuestaA, socket: () => sock });

// ---- The bot's side --------------------------------------------------------------------------------------------
const guardado = new Map();
const keys = {
  get: async (tipo, ids) => Object.fromEntries(ids.filter((id) => guardado.has(`${tipo}-${id}`)).map((id) => [id, guardado.get(`${tipo}-${id}`)])),
  set: async (datos) => {
    for (const tipo in datos) {
      for (const id in datos[tipo]) {
        if (datos[tipo][id] === null || datos[tipo][id] === undefined) guardado.delete(`${tipo}-${id}`);
        else guardado.set(`${tipo}-${id}`, datos[tipo][id]);
      }
    }
  },
};
const creds = initAuthCreds();
creds.me = { id: "59800000001:5@s.whatsapp.net", lid: "100000000000001:5@lid", name: "bot" };
// Baileys's list of each person's devices, which it keeps five minutes: here it's emptied by hand.
const lista = new Map();
const dispositivos = { get: (clave) => lista.get(clave), set: (clave, valor) => void lista.set(clave, valor), del: (clave) => void lista.delete(clave) };
const pasanCincoMinutos = () => lista.clear();

const sock = makeWASocket({
  auth: { creds, keys },
  waWebSocketUrl: servidor.url,
  logger: pino({ level: "silent" }),
  connectTimeoutMs: 120000,
  defaultQueryTimeoutMs: 5000,
  userDevicesCache: dispositivos,
  cachedGroupMetadata: async () => ({ id: GRUPO, subject: "prueba", addressingMode: "lid", participants: GENTE.map((g) => ({ id: g.lid, admin: null })) }),
  getMessage: async () => undefined,
  syncFullHistory: false,
  markOnlineOnConnect: false,
});
if (!(await hasta(() => sock.ws.isOpen, 5000))) throw new Error("el socket no llegó a abrirse contra el servidor de acá");

const sesiones = (lid, dispositivo) => Object.keys(guardado.get(`session-${lid.split("@")[0]}_1.${dispositivo}`)?._sessions || {}).length;
const corte = () => {
  const hasta_aca = { ...visto };
  for (const cual in visto) visto[cual] = 0;
  return hasta_aca;
};

// By number, as in a private chat: three times over, the list of devices gone each time.
const porNumero = { sesiones: [] };
for (let i = 0; i < 3; i++) {
  pasanCincoMinutos();
  await sock.getUSyncDevices([GENTE[0].pn], true, false);
  porNumero.sesiones.push(sesiones(GENTE[0].lid, 0));
}
Object.assign(porNumero, corte());

// A group of three, by LID: three messages, the list of devices gone each time.
for (let i = 1; i <= 3; i++) {
  pasanCincoMinutos();
  await sock.sendMessage(GRUPO, { text: `mensaje ${i}` });
}
await hasta(() => visto.mensajes === 3, 3000);
const grupo = { telefonos: GENTE.map((g) => sesiones(g.lid, 0)), vinculados: GENTE.map((g) => sesiones(g.lid, VINCULADO)), ...corte() };

process.stdout.write(`${JSON.stringify({ porNumero, grupo })}\n`);
process.exit(0);
