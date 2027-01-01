// WhatsApp's half of the core, put together: everything a bot needs of it, from one call. Each piece is in its own file
// too ("claudia-core/whatsapp/identidad"), for what a plugin takes on its own, and for a bot that puts them together
// its own way: this file is how.
import fs from "node:fs";
import path from "node:path";
import { soloConocidos } from "../conocidos.js";
import { crearCacheDeGrupos } from "./cache-grupos.js";
import { conectar } from "./conectar.js";
import { crearConexion } from "./conexion.js";
import { crearEnvios } from "./envios.js";
import { crearIdentidad } from "./identidad.js";
import { tomarCandado } from "./instancia.js";
import { crearLibreta } from "./libreta.js";
import { crearOwners } from "./owners.js";
import { crearReenvios } from "./reenvios.js";
import { SESION } from "./sesion.js";
import { crearTransporte } from "./transporte.js";
import { crearSocket } from "./wa-socket.js";

const OPCIONES = ["numero", "owners", "libreta", "carpeta", "carpetaTmp", "callado", "envolver", "pieDeArchivo", "alGuardarGrupo", "alFaltarReenvio", "baileys", "salir"];

// A bot's WhatsApp. None of these has to be given:
//   numero            the bot's, to pair it with a code. Without one, with a QR.
//   owners            its owners' numbers, for a bot with no libreta of its own.
//   libreta           what it knows of people, from its database (libreta.js). Without one, it's kept in memory.
//   carpeta           the session's folder, to keep to oneself: what's in there is the account.
//   carpetaTmp        for the files on their way out. Emptying it is the bot's to do.
//   callado, envolver what it does with each thing it sends (crearEnvios, envios.js).
//   pieDeArchivo      what it adds under a file (crearSocket, wa-socket.js).
//   alGuardarGrupo    told of each group's copy (crearCacheDeGrupos, cache-grupos.js).
//   alFaltarReenvio   told of what it couldn't send again (crearReenvios, reenvios.js).
//   baileys, salir    as conectar takes them (conectar.js).
// It gives transporte and quienEs, for the dispatcher (crearDespachador); conectar(al), which connects it, al being
// conectar's; and its pieces: conexion, grupos, identidad, owners, envios, libreta.
export function crearWhatsApp(opciones = {}) {
  const { numero, owners: numeros, carpeta = SESION.CARPETA, carpetaTmp = "tmp", callado, envolver, pieDeArchivo, alGuardarGrupo, alFaltarReenvio, baileys, salir = (codigo) => process.exit(codigo) } = opciones;
  soloConocidos("crearWhatsApp", "sus opciones", opciones, OPCIONES);
  // Whoever gives both may think these owners count.
  if (opciones.libreta && numeros) throw new Error("crearWhatsApp recibe «owners» o «libreta», no las dos: los owners de una libreta propia los dice ella.");

  const enMemoria = opciones.libreta ? null : crearLibreta({ owners: numeros });
  const libreta = opciones.libreta || enMemoria;
  const { conexion, idsDelBot, lidDelBot, nombreDelBot } = crearConexion();
  const grupos = crearCacheDeGrupos({ alGuardar: alGuardarGrupo });
  const identidad = crearIdentidad({ conexion, idsDelBot, libreta });
  const owners = crearOwners({ conexion, libreta });
  const reenvios = crearReenvios({ idsDelBot, alFaltar: alFaltarReenvio });
  const envios = crearEnvios({ callado, envolver, anotarEnviado: reenvios.anotarEnviado });
  const makeWASocket = crearSocket({ envolverEnvios: envios.envolverEnvios, grupos, carpeta: carpetaTmp, pieDeArchivo });
  const { transporte, quienEs } = crearTransporte({ grupos, identidad, owners });

  // The one in memory knows who it was told about: whoever writes. A bot with its own writes them down itself.
  if (enMemoria) {
    const { normalizar } = transporte;
    transporte.normalizar = (client, crudo) => {
      const m = normalizar(client, crudo);
      enMemoria.anotar(m);
      return m;
    };
  }

  return {
    conexion, idsDelBot, lidDelBot, nombreDelBot, grupos, identidad, owners, envios, libreta, transporte, quienEs,
    async conectar(al = {}) {
      for (const cual of [carpeta, carpetaTmp]) fs.mkdirSync(cual, { recursive: true });
      // Two with one session take it from each other for ever (instancia.js). Ended with 1, whoever started this one
      // starts it again later, and it takes over once the other is gone.
      const candado = await tomarCandado(path.join(carpeta, ".instancia.sock"));
      if (!candado.ok) {
        console.error(`🔒 Ya hay otro bot corriendo con esta sesión${candado.pid ? ` (pid ${candado.pid})` : ""}: no me conecto, porque dos con la misma se echan entre sí.`);
        return salir(1);
      }
      if (candado.sinCandado) console.error(`⚠️ No pude fijarme si hay otro bot con esta sesión (${candado.sinCandado.code || candado.sinCandado.message}): arranco igual.`);
      return conectar({ conexion, makeWASocket, grupos, owners, reenvios, carpeta, numero, baileys, al, salir });
    },
  };
}

export { crearLibreta };
