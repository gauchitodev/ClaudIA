// What WhatsApp sends that Baileys (7.0.0-rc14) doesn't attend to. Since the WhatsApp Web version of 01/12 the
// connection closed every 3000 s exactly, with a stream error that names an ack nobody sent:
//   Stream Errored (ack) · <ack class="status" type="media" id="…">
// Baileys only acks the stanzas it has a handler for (message, receipt, notification, call): a <status> stanza that
// arrives on connect is never acked, and fifty minutes later WhatsApp gives up and closes the stream. WhatsApp Web acks
// every stanza with an id, the same way (stanza-ack.js in Baileys mirrors it): so these get acked here, and any other
// stanza with no handler is logged, once per tag and type, so the next one shows up before it closes anything.
import { conexion } from "./conexion.js";

// The tags Baileys attends to (Socket/*.js, "CB:…"), and the ones that are answers to what the bot asked.
const ATENDIDAS = new Set(["message", "receipt", "notification", "call", "ack", "iq", "presence", "chatstate", "ib", "success", "failure", "stream:error", "xmlstreamend"]);
// Unattended stanzas that get acked here.
const A_CONFIRMAR = new Set(["status"]);

const vistos = new Set();

// The ack WhatsApp Web sends for a stanza: its id back, to whoever sent it, class = its tag, and its type if it has one.
export function acuseDe(nodo) {
  const { tag, attrs = {} } = nodo;
  const acuse = { tag: "ack", attrs: { id: attrs.id, to: attrs.from, class: tag } };
  if (attrs.participant) acuse.attrs.participant = attrs.participant;
  if (attrs.recipient) acuse.attrs.recipient = attrs.recipient;
  if (attrs.type) acuse.attrs.type = attrs.type;
  return acuse;
}

// What to do with a stanza that came in: "confirmar" (ack it), "anotar" (unattended, logged), or nothing.
export function queHacer(nodo) {
  if (!nodo?.tag || ATENDIDAS.has(nodo.tag)) return null;
  if (A_CONFIRMAR.has(nodo.tag) && nodo.attrs?.id && nodo.attrs?.from) return "confirmar";
  return "anotar";
}

// Hooked on each new socket (main.js).
export function vigilarSinAtender(client = conexion.client) {
  client.ws.on("frame", (nodo) => {
    const accion = queHacer(nodo);
    if (!accion) return;
    const clave = `${nodo.tag}/${nodo.attrs?.type || ""}`;
    if (!vistos.has(clave)) {
      vistos.add(clave);
      console.log(`[acuses] WhatsApp mandó <${nodo.tag}> sin quien lo atienda: ${JSON.stringify(nodo.attrs || {})}${accion === "confirmar" ? " (lo confirmo)" : ""}`);
    }
    if (accion === "confirmar") {
      client.sendNode(acuseDe(nodo)).catch((e) => console.error(`[acuses] no pude confirmar <${nodo.tag}> ${nodo.attrs?.id}: ${e.message}`));
    }
  });
}
