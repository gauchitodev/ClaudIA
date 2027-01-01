// What the tests of the core's WhatsApp half share.
import { EventEmitter } from "node:events";
import os from "node:os";
import { crearCacheDeGrupos } from "../whatsapp/cache-grupos.js";
import { _dep, crearSocket } from "../whatsapp/wa-socket.js";

export const G = "grupo@g.us";
export const BOT = { id: "59800000001:5@s.whatsapp.net", jid: "59800000001@s.whatsapp.net", lid: "200000000000001@lid", name: "Bot" };

// A client as crearSocket makes it, around a socket that never connects. socket: what that one brings of its own; the
// rest, crearSocket's own options.
export function clienteDelCore({ grupos = crearCacheDeGrupos(), envolverEnvios = () => {}, carpeta = os.tmpdir(), pieDeArchivo, user = { ...BOT }, socket = {} } = {}) {
  const real = _dep.crearSocket;
  _dep.crearSocket = () => ({ user, ev: new EventEmitter(), ...socket });
  try {
    return crearSocket({ envolverEnvios, grupos, carpeta, pieDeArchivo })({});
  } finally {
    _dep.crearSocket = real;
  }
}
