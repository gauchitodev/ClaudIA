import os from "os";
import fs from "fs";
import { contarPendientesPorTipo, getTotalUsers } from "../database-functions.js";
import { ultimoBackup } from "./backup.js";
import { modelosEnPausa } from "./gemini.js";
import { modeloActivo } from "./ia.js";
import { estadisticas, guardarVarios, gruposConocidos } from "./cache-grupos.js";
import { leerBateria } from "./bateria.js";
import { reenviosPerdidos } from "./reenvios.js";
import { colaDescargas } from "./cola-descargas.js";
import { configuracion } from "./configuracion.js";
import { conexion } from "./conexion.js";
import { cargados } from "./plugins-cargados.js";
import { versionDeBaileys, estadoDelParche } from "./parche-baileys.js";

// How the bot is doing, as data: what .estado writes out (plugins/estado.js) and what an install connected to the hive
// tells it every few minutes (lib/colmena.js). One reading for both, so they can't tell different things. It used to
// be put together inside .estado, already as text.
//
// liviano is for whoever asks every few minutes: it doesn't ask WhatsApp for the groups, and gives how many the last
// whole load brought (gruposConocidos, lib/cache-grupos.js: one on each connection, and each .estado); nor Termux:API
// for the battery while that's on pause (lib/bateria.js). Asked for by a person, .estado asks both.
//
// The times are milliseconds, and "ahora" is the moment they're measured against.
export async function leerEstadoDelBot(client, { liviano = false } = {}) {
  // Started first so its wait (up to 8 s without Termux:API) overlaps the groups query below instead of adding to it.
  const leyendoBateria = leerBateria({ respetarPausa: liviano });
  const ahora = Date.now();
  const conectadaMs = conexion.horaConexion ? ahora - conexion.horaConexion : null;
  const ia = { modelo: modeloActivo() || null, enPausa: modelosEnPausa(ahora).map((p) => ({ modelo: p.modelo, faltaMs: p.faltaMs })) };
  const descargas = { enCurso: colaDescargas.procesando ? 1 : 0, enCola: colaDescargas.tareas.length };
  const pendientes = contarPendientesPorTipo();
  const b = ultimoBackup();
  const baseBytes = fs.existsSync("./database/database.db") ? fs.statSync("./database/database.db").size : null;

  let grupos = liviano ? gruposConocidos() : null;
  if (!liviano) {
    try {
      const pedida = Date.now();
      const todos = await client.groupFetchAllParticipating();
      grupos = Object.keys(todos).length;
      guardarVarios(client, todos, pedida); // the query is already paid for: it may as well fill the cache
    } catch {}
  }

  // If "pedidos" climbs with every message the bot sends, the cache isn't plugged into Baileys.
  // See lib/cache-grupos.js.
  const cache = estadisticas();
  // The messages of the bot's someone asked for again when Baileys no longer had them to send (lib/reenvios.js).
  const reenvios = reenviosPerdidos(new Date(ahora));
  // What client.chats holds (lib/wa-socket.js, pushMessage): an entry per chat and per person who writes, and up to 40
  // recent messages in each chat and in each person someone quoted. Only a restart empties it.
  const chats = Object.entries(client?.chats || {});
  const enMemoria = {
    chats: chats.length,
    grupos: chats.filter(([id]) => id.endsWith("@g.us")).length,
    mensajes: chats.reduce((total, [, chat]) => total + Object.keys(chat?.messages || {}).length, 0),
  };
  const bateria = await leyendoBateria;

  return {
    ahora,
    version: configuracion.botVersion,
    node: process.version,
    zona: Intl.DateTimeFormat().resolvedOptions().timeZone,
    // Which Baileys it runs on, and whether the fix for the sessions is on it (lib/parche-baileys.js).
    baileys: { version: versionDeBaileys(), parche: estadoDelParche() },
    encendidaMs: process.uptime() * 1000,
    // Whether WhatsApp is connected now, and since when it last was (which stays as it was while it's down).
    conectado: conexion.botConectado,
    conectadaMs,
    ia,
    descargas,
    pendientes,
    backup: b ? { fecha: b.fecha, bytes: b.bytes } : null,
    baseBytes,
    grupos,
    usuarios: getTotalUsers(),
    plugins: Object.keys(cargados.plugins || {}).length,
    cache,
    reenvios,
    enMemoria,
    memoriaBytes: process.memoryUsage().rss,
    carga: os.loadavg()[0],
    bateria,
  };
}
