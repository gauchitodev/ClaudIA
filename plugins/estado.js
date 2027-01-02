import { tamano } from "../lib/backup.js";
import { duracion, textoFecha } from "../lib/tiempo.js";
import { estadoBateria } from "../lib/bateria.js";
import { REENVIOS } from "../lib/reenvios.js";
import { lineaDeBaileys } from "../lib/version-baileys.js";
import { leerEstadoDelBot } from "../lib/estado-del-bot.js";

// .estado: how the bot is doing, for whoever keeps it. What it reads is lib/estado-del-bot.js's, which the hive's
// heartbeat sends too (lib/colmena.js); here it's written out.
const plugin = {};
plugin.cmd = ["estado", "status"];
plugin.onlyMod = true;
plugin.conElBotApagado = true; // handle-message.js lets it through with the bot switched off (.claudia off)
plugin.menu = { tema: "admins", uso: ".estado", emoji: "🤖", hace: "Estado del bot: conexión, IA, descargas, backups, batería." };

plugin.run = async (m, { client }) => {
  const e = await leerEstadoDelBot(client);
  const conectada = e.conectadaMs != null ? duracion(e.conectadaMs) : "?";

  const enPausa = e.ia.enPausa.map((p) => `${p.modelo} (vuelve en ${duracion(p.faltaMs)})`);
  const ia = `${e.ia.modelo || "todavía no respondió ninguno"}${enPausa.length ? ` · en pausa por cuota: ${enPausa.join(", ")}` : ""}`;

  const descargas = `${e.descargas.enCurso ? "1 en curso" : "ninguna en curso"}, ${e.descargas.enCola} en espera`;

  const nombres = { recordatorio: "recordatorios", reintento_descarga: "reintentos de descarga", cerrar_mercado: "cierres de mercado", anular_mercado: "anulaciones de mercado" };
  const pendientes = e.pendientes.map((p) => `${p.total} ${nombres[p.tipo] || p.tipo}`).join(", ") || "ninguno";

  const backup = e.backup ? `${textoFecha(e.backup.fecha)} (${tamano(e.backup.bytes)})` : "todavía ninguno";
  const base = e.baseBytes != null ? tamano(e.baseBytes) : "?";
  // "?" when WhatsApp didn't answer how many.
  const grupos = e.grupos ?? "?";

  const c = e.cache;
  const cache = `${c.grupos} ${c.grupos === 1 ? "grupo" : "grupos"} · ${c.aciertos} aciertos, ${c.pedidos} pedidos${c.enfriamientoMs > 0 ? ` · enfriamiento ${duracion(c.enfriamientoMs)}` : ""}`;

  // The messages of the bot's someone asked for again when Baileys no longer had them to send (lib/reenvios.js): for
  // whoever asked, that message stays as "Esperando el mensaje". The line is here to tell whether keeping what the bot
  // sends is worth it (issue #5).
  const r = e.reenvios;
  const [, mes, dia] = (r.desde || "").split("-").map(Number);
  // And, when there were any, why they were missing, which is what says what would have had them: see causaDe there.
  const porQue = [`${r.antesDeArrancar} de antes de arrancar`, `${r.tarde} de más de ${REENVIOS.EN_BAILEYS_MS / 60000} min`, `${r.reciente} ${r.reciente === 1 ? "reciente" : "recientes"}`];
  if (r.sinClasificar) porQue.push(`${r.sinClasificar} sin clasificar`);
  // And, on a line under it, what asked for them, with the most devices of each kind that asked in one day: that tells
  // many people missing a message from a few devices asking for a lot, and what Baileys would do with one handed over
  // (quienPide there). "Distintos por día" is said once, with the first kind that has any.
  const quienes = [
    [r.deTelefono, r.telefonos, "teléfonos"],
    [r.deVinculado, r.vinculados, "dispositivos vinculados"],
    [r.dePropio, r.propios, "mi propio número"],
  ];
  const primero = quienes.findIndex(([pedidos]) => pedidos);
  const porQuien = quienes.map(([pedidos, dispositivos, nombre], i) => {
    if (!pedidos) return `0 desde ${nombre}`;
    return `${pedidos} desde ${nombre} (hasta ${dispositivos}${i === primero ? ` ${dispositivos === 1 ? "distinto" : "distintos"} por día` : ""})`;
  });
  if (r.sinQuien) porQuien.push(`${r.sinQuien} de antes de contar quién`);
  const reenvios = `hoy ${r.hoy} · 7 días: ${r.semana}${r.desde ? ` (cuento desde el ${dia}/${mes})` : ""}${r.semana ? ` · ${porQue.join(", ")}\n   └ Me los pidieron: ${porQuien.join(", ")}` : ""}`;

  // What client.chats holds: this line sits next to the memory to tell whether it needs a ceiling.
  const enMemoria = `${e.enMemoria.chats} chats y contactos (${e.enMemoria.grupos} grupos) · ${e.enMemoria.mensajes} mensajes`;

  const pila = e.bateria;
  const bateria = pila ? [`${pila.porcentaje}%`, estadoBateria(pila.estado), Number.isFinite(pila.temperatura) ? `${pila.temperatura.toFixed(1)} °C` : ""].filter(Boolean).join(" · ") : "no la pude leer (falta Termux:API)";

  const texto = [
    `🤖 *Claudia ${e.version}* · Node ${e.node} · ${e.zona}`,
    lineaDeBaileys(e.baileys.version),
    `⏱️ Encendida: ${duracion(e.encendidaMs)} · conectada: ${conectada}`,
    `🧠 IA: ${ia}`,
    `📥 Descargas: ${descargas}`,
    `⏰ Pendientes: ${pendientes}`,
    `🗄️ Último backup: ${backup} · base: ${base}`,
    `👥 Grupos: ${grupos} · usuarios: ${e.usuarios} · plugins: ${e.plugins}`,
    `🗂️ Caché de grupos: ${cache}`,
    `📨 Reenvíos que no pude hacer: ${reenvios}`,
    `🗃️ En memoria: ${enMemoria}`,
    `💾 Memoria: ${tamano(e.memoriaBytes)} · carga: ${e.carga.toFixed(2)}`,
    `🔋 Batería: ${bateria}`,
  ].join("\n");
  await client.sendText(m.chat, texto, m);
};

export default plugin;
