// A server on this machine for Baileys's own socket to connect to in place of WhatsApp, for what's run for real:
// nothing goes to WhatsApp. It never answers the hello, so the connection stays where a node goes out as it is,
// unencrypted: what Baileys says can be read, and what WhatsApp would say is handed straight to the socket.
import { createRequire } from "node:module";
import { Curve, decodeBinaryNode, NOISE_WA_HEADER, signedKeyPair } from "@whiskeysockets/baileys";

// ws is Baileys's dependency, not the core's: asked for from where Baileys would find it.
const { WebSocketServer } = createRequire(import.meta.resolve("@whiskeysockets/baileys"))("ws");

export const hijo = (nodo, tag) => (Array.isArray(nodo?.content) ? nodo.content.find((c) => c.tag === tag) : undefined);

const tres = (n) => Buffer.from([(n >> 16) & 255, (n >> 8) & 255, n & 255]);
const identidades = new Map();
let proximaClave = 1;
// Someone's keys, as WhatsApp hands them over: signed for real, since libsignal checks the signature.
export function claves(jid) {
  if (!identidades.has(jid)) identidades.set(jid, Curve.generateKeyPair());
  const identidad = identidades.get(jid);
  const firmada = signedKeyPair(identidad, proximaClave++);
  return {
    tag: "user",
    attrs: { jid },
    content: [
      { tag: "registration", attrs: {}, content: Buffer.from([0, 0, 0, 77]) },
      { tag: "type", attrs: {}, content: Buffer.from([5]) },
      { tag: "identity", attrs: {}, content: Buffer.from(identidad.public) },
      { tag: "skey", attrs: {}, content: [{ tag: "id", attrs: {}, content: tres(firmada.keyId) }, { tag: "value", attrs: {}, content: Buffer.from(firmada.keyPair.public) }, { tag: "signature", attrs: {}, content: Buffer.from(firmada.signature) }] },
      { tag: "key", attrs: {}, content: [{ tag: "id", attrs: {}, content: tres(proximaClave++) }, { tag: "value", attrs: {}, content: Buffer.from(Curve.generateKeyPair().public) }] },
    ],
  };
}

// respuestaA(nodo): what WhatsApp would answer to each node, or null. socket(): the one it's handed to, which may be a
// newer one than the last time. Gives its address, and a way to cut every connection there is.
export async function levantarServidor({ respuestaA, socket }) {
  const servidor = new WebSocketServer({ port: 0, host: "127.0.0.1" });
  await new Promise((listo) => servidor.once("listening", listo));
  servidor.on("connection", (conexion) => {
    let saludo = true;
    conexion.on("message", async (dato) => {
      // The first one has Baileys's header in front, and is the hello, which is no node. Each of the rest is one node,
      // behind its length in three bytes.
      let resto = Buffer.from(dato).subarray(saludo ? NOISE_WA_HEADER.length : 0);
      while (resto.length >= 3) {
        const largo = resto.readUIntBE(0, 3);
        const cuerpo = Buffer.from(resto.subarray(3, 3 + largo));
        resto = resto.subarray(3 + largo);
        if (saludo) {
          saludo = false;
          continue;
        }
        const nodo = await decodeBinaryNode(cuerpo);
        const respuesta = respuestaA(nodo);
        if (respuesta) setImmediate(() => socket().ws.emit(`TAG:${nodo.attrs.id}`, respuesta));
      }
    });
  });
  return { url: `ws://127.0.0.1:${servidor.address().port}`, cortar: () => servidor.clients.forEach((c) => c.terminate()) };
}

export const hasta = async (condicion, ms) => {
  for (const fin = Date.now() + ms; Date.now() < fin && !condicion(); ) await new Promise((sigue) => setTimeout(sigue, 10));
  return condicion();
};
