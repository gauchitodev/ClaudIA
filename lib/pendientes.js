// Pending work: what Claudia commits to doing later. For now, a single kind: retrying a download that failed.
// On a short leash: only downloads the person already asked for with the command, one retry per request, and a
// daily cap per group.
import { encolarDescarga } from "./cola-descargas.js";
import { ejecutarRecordatorio } from "./recordatorios.js";
import { crearPendiente, hayPendiente, contarPendientesHoy, tomarPendientesVencidos, cerrarPendiente, reprogramarPendiente, recuperarPendientesColgados } from "../database-functions.js";
import { conexion } from "./conexion.js";
import { fueraDelGrupo, silenciosaEn } from "./apagado.js";
import { enDifusion } from "./difusion.js";

export const REINTENTO = {
  ESPERA_MIN: 30, // minutes until the retry
  VENTANA_FALLO_MS: 2 * 60 * 60 * 1000, // only a failure from the last 2 hours can be retried
  TOPE_DIA_POR_GRUPO: 10,
};

// A pending item that fails is tried again a few times, waiting twice as long each time, before it's given up on
// ("error"). It used to be given up on at the first failure: a reminder the person had been promised was lost for good
// to a single send that failed (the connection dropping in the middle of the pass, say).
export const PENDIENTES = {
  INTENTOS_MAX: 6,
  ESPERA_TRAS_FALLO_MS: 60 * 1000, // after the first failure: 1, 2, 4, 8 and 16 minutes, about half an hour in all
};

// The last download failure per person and chat (in RAM): it's the only thing that can be retried.
const fallosDescarga = new Map();
const claveFallo = (chat, usuario) => `${chat}|${usuario}`;

export function registrarFalloDescarga(chat, usuario, texto, tipo) {
  fallosDescarga.set(claveFallo(chat, usuario), { texto, tipo, fecha: Date.now() });
}

function horaLegible(ms) {
  return new Date(ms).toLocaleTimeString("es-UY", { hour: "2-digit", minute: "2-digit", hour12: false });
}

// Schedules the retry of that person's last failure. Returns { ok, mensaje } or { ok: false, error }.
export function programarReintento(chat, usuario) {
  const fallo = fallosDescarga.get(claveFallo(chat, usuario));
  if (!fallo || Date.now() - fallo.fecha > REINTENTO.VENTANA_FALLO_MS) {
    return { ok: false, error: "No tengo ninguna descarga tuya que haya fallado hace poco. Pedila con .play o .video, y si falla, ahí sí mandá .reintentar" };
  }
  if (hayPendiente(chat, usuario, "reintento_descarga")) {
    return { ok: false, error: "Ya tenés un reintento agendado, esperá a que salga ese." };
  }
  if (contarPendientesHoy(chat, "reintento_descarga") >= REINTENTO.TOPE_DIA_POR_GRUPO) {
    return { ok: false, error: "Por hoy ya agendé todos los reintentos que puedo en este grupo. Mañana de nuevo." };
  }

  const ejecutarEn = Date.now() + REINTENTO.ESPERA_MIN * 60 * 1000;
  crearPendiente(chat, usuario, "reintento_descarga", { texto: fallo.texto, tipo: fallo.tipo }, ejecutarEn);
  fallosDescarga.delete(claveFallo(chat, usuario));
  return { ok: true, mensaje: `🔁 Anotado. A las ${horaLegible(ejecutarEn)} vuelvo a intentar con *${fallo.texto}* y te aviso acá.` };
}

// ---------- Execution (main.js calls it every minute) ----------

let procesando = false;

export async function procesarPendientes(client) {
  // If the bot is disconnected the send would fail and use up an attempt: better to wait for the next pass.
  if (procesando || !client?.user || !conexion.botConectado) return;
  procesando = true;
  try {
    const vencidos = tomarPendientesVencidos();
    for (const [i, p] of vencidos.entries()) {
      // The connection checked above may drop halfway through the pass: what's left goes back to waiting without
      // counting as an attempt, instead of going out over a dead socket.
      if (!conexion.botConectado) {
        for (const resto of vencidos.slice(i)) reprogramarPendiente(resto.id, resto.ejecutar_en, { contarIntento: false });
        break;
      }
      // With the bot out of its group or silent in it (lib/apagado.js), it waits there, without counting as an
      // attempt: it's done once the bot takes part again.
      if (fueraDelGrupo(p.chat) || silenciosaEn(p.chat)) {
        reprogramarPendiente(p.id, p.ejecutar_en, { contarIntento: false });
        continue;
      }
      try {
        if (p.tipo === "reintento_descarga") await ejecutarReintentoDescarga(client, p);
        else if (p.tipo === "cerrar_mercado" || p.tipo === "anular_mercado") await ejecutarPendienteMercado(client, p);
        else if (p.tipo === "recordatorio") await ejecutarRecordatorio(client, p);
        else if (p.tipo === "trivia_relampago") await (await import("./trivia-relampago.js")).lanzarTriviaRelampago(client, p.chat, new Date(), p.datos);
        else if (p.tipo === "escena_laburo") await ejecutarEscenaVencida(client, p);
        else if (p.tipo === "changa_grupal") await (await import("./changas.js")).lanzarChangaDeClaudia(client, p.chat);
        else if (p.tipo === "changa_vence") await ejecutarChangaVencida(client, p);
        else if (p.tipo === "bolsa_changa_vence") await ejecutarChangaDelDiaVencida(client, p);
        else if (p.tipo === "espia_sobre") await (await import("./espias.js")).lanzarSobre(client, p.chat);
        else if (p.tipo === "espia_vence") await ejecutarMisionVencida(client, p);
        else if (p.tipo === "encargo_urgente") await (await import("./encargos.js")).lanzarEncargo(client, p.chat, new Date(), p.datos);
        else if (p.tipo === "encargo_vence") await ejecutarEncargoVencido(client, p);
        else if (p.tipo === "pueblo_evento") await (await import("./pueblo.js")).lanzarEvento(client, p.chat);
        else if (p.tipo === "pueblo_evento_fin") await ejecutarFinDeEvento(client, p);
        else if (p.tipo === "servicio_vence") await ejecutarServicioVencido(client, p);
        else if (p.tipo === "robo_auto") await ejecutarRoboDeAuto(client, p);
        else if (p.tipo === "banco_remate") await ejecutarCierreDeRemate(client, p);
        cerrarPendiente(p.id, "hecho");
      } catch (e) {
        const intentos = (p.intentos || 0) + 1;
        if (intentos >= PENDIENTES.INTENTOS_MAX) {
          console.error(`[pendientes] #${p.id} (${p.tipo}) falló ${intentos} veces, lo dejo:`, e);
          cerrarPendiente(p.id, "error");
          continue;
        }
        const espera = PENDIENTES.ESPERA_TRAS_FALLO_MS * 2 ** (intentos - 1);
        console.error(`[pendientes] #${p.id} (${p.tipo}) falló, lo reintento en ${Math.round(espera / 60000)} min:`, e?.message || e);
        reprogramarPendiente(p.id, Date.now() + espera);
      }
    }
  } finally {
    procesando = false;
  }
}

async function ejecutarReintentoDescarga(client, p) {
  // late import to avoid a cycle (dl-youtube imports this library)
  const { descargarMultimedia } = await import("../plugins/dl-youtube.js");
  const numero = p.usuario.split("@")[0];
  await client.sendMessage(p.chat, { text: `🔁 @${numero}, como te prometí, vuelvo a intentar con *${p.datos.texto}*.`, mentions: [p.usuario] });
  // it goes through the same queue as normal downloads, so it doesn't collide with one in progress
  encolarDescarga(() =>
    descargarMultimedia({
      client,
      chat: p.chat,
      usuario: p.usuario,
      texto: p.datos.texto,
      tipo: p.datos.tipo,
      quoted: null,
      isOwner: false,
      esReintento: true,
    }),
  );
}

// Betting markets: at closing time the bets are closed; a week later, if nobody entered the outcome, it's voided
// and everything refunded. Late import to avoid a cycle with lib/mercados.js.
async function ejecutarPendienteMercado(client, p) {
  const { cerrarMercadoPorTiempo, anularMercadoVencido } = await import("./mercados.js");
  const r = p.tipo === "cerrar_mercado" ? cerrarMercadoPorTiempo(p.datos.id) : anularMercadoVencido(p.datos.id);
  if (r) await client.sendMessage(p.chat, { text: r.texto, mentions: r.mentions || [] });
}

// A payday scene nobody answered in time (lib/escenas.js) resolves on its own, and the group is told how it went.
// Late import to avoid a cycle, as above.
async function ejecutarEscenaVencida(client, p) {
  const { vencerEscena } = await import("./escenas.js");
  const r = vencerEscena(p.chat, p.usuario);
  if (r) await client.sendMessage(p.chat, { text: r.texto, mentions: r.mentions });
}

// A group changa at its deadline (lib/changas.js): with no team, the group is told nobody gets paid.
async function ejecutarChangaVencida(client, p) {
  const { vencerChanga } = await import("./changas.js");
  const r = vencerChanga(p.datos.id);
  if (r) await client.sendMessage(p.chat, { text: r.texto, mentions: r.mentions });
}

// A boss's one-day job nobody took (lib/bolsa.js): the money goes back and the group is told.
async function ejecutarChangaDelDiaVencida(client, p) {
  const { vencerChangaDelDia } = await import("./bolsa.js");
  const r = vencerChangaDelDia(p.datos.id);
  if (r) await client.sendMessage(p.chat, { text: r.texto, mentions: r.mentions });
}

// A secret mission at its deadline (lib/espias.js): the group is told the spy failed.
async function ejecutarMisionVencida(client, p) {
  const { vencerMision } = await import("./espias.js");
  const r = vencerMision(p.datos.id);
  if (r) await client.sendMessage(p.chat, { text: r.texto, mentions: r.mentions });
}

// An urgent errand at its deadline (lib/encargos.js): the outcome is rolled and the group is told how it went.
async function ejecutarEncargoVencido(client, p) {
  const { vencerEncargo } = await import("./encargos.js");
  const r = vencerEncargo(p.datos.id);
  if (r) await client.sendMessage(p.chat, { text: r.texto, mentions: r.mentions });
}

// An event of the town at its end (lib/pueblo.js): the championship is decided and the group told; the rest end
// quietly.
async function ejecutarFinDeEvento(client, p) {
  const { terminarEvento } = await import("./pueblo.js");
  const r = await terminarEvento(p.datos.id);
  if (r) await client.sendMessage(p.chat, { text: r.texto, mentions: r.mentions });
}

// A deal between players nobody closed in time (lib/servicios.js): it goes to the town's own.
async function ejecutarServicioVencido(client, p) {
  const { vencerServicio } = await import("./servicios.js");
  const r = vencerServicio(p.datos.id);
  if (r) await client.sendMessage(p.chat, { text: r.texto, mentions: r.mentions });
}

// A car stolen in a town with little safety (lib/tienda.js), or the robbery a bodyguard stopped.
async function ejecutarRoboDeAuto(client, p) {
  const { robarAuto } = await import("./tienda.js");
  const r = robarAuto(p.chat, p.usuario);
  if (r) await client.sendMessage(p.chat, { text: r.texto, mentions: r.mentions });
}

// An auction of the bank closes (lib/banco.js): the seized good goes to the best bid, or to the scrap dealer.
async function ejecutarCierreDeRemate(client, p) {
  const { cerrarRemate } = await import("./banco.js");
  const r = cerrarRemate(p.datos.id);
  if (r) await client.sendMessage(r.chat, { text: r.texto, mentions: r.mentions });
}

// Asks lib/conexion.js for the socket on each pass, because it's recreated on reconnect. Each pass is a broadcast
// (lib/difusion.js): the markets that close, the trivias, changas and errands, the towns' events go out to many groups
// on their own, and are spaced between them. A reminder or a retried download waits its turn too: they were asked
// for, but at an hour, and a few seconds late they say the same.
export function iniciarPendientes() {
  const recuperados = recuperarPendientesColgados();
  if (recuperados > 0) console.log(`[pendientes] ${recuperados} pendiente(s) recuperado(s) tras el reinicio`);
  setInterval(() => enDifusion(() => procesarPendientes(conexion.client)).catch((e) => console.error("[pendientes]", e)), 60 * 1000);
}
