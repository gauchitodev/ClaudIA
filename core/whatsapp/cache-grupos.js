// The group metadata cache: who is in each group, who is an admin there, what the group is called.
//
// Why this exists as a module. Baileys asks WhatsApp for a group's participant list on EVERY message the bot sends
// to that group, unless the socket is handed a "cachedGroupMetadata" callback — its own documentation flags that as
// a way to get rate-limited or banned. The bot already kept a copy in client.chats[jid].metadata, but it was
// written from four different places, Baileys never saw it, and nothing ever expired it: a promote that got lost on
// the way left that person as a non-admin forever.
//
// So this is now the only door to group metadata. It keeps writing client.chats[jid] for whoever reads it straight from
// there, but that is a copy, not the source.
import { soloConocidos } from "../conocidos.js";

export const CACHE_GRUPOS = {
  VIDA_MS: 5 * 60 * 1000, // how long a copy is trusted; the same number the Baileys docs use in their example
  REFRESCO_MIN_MS: 3000, // two forced refreshes closer than this share one query (a join fires two events);
  // it doubles as how long a failed query is remembered before trying again
  ESPERA_MAX_MS: 3000, // how long a read waits for a forced refresh before settling for the copy at hand
  // How long before it arrives a copy that comes through groups.update may have been asked for: Baileys gives a query
  // up to 60 s (defaultQueryTimeoutMs, Defaults/index.js) and holds events back up to 30 s while it buffers
  // (Utils/event-buffer.js).
  RETENIDA_MAX_MS: 90 * 1000,
  RATE_LIMIT_INICIAL_MS: 3000,
  RATE_LIMIT_MAX_MS: 15 * 60 * 1000,
};

const esGrupo = (chat) => typeof chat === "string" && chat.endsWith("@g.us");

// The promise's answer, or "siNoLlega" if it takes longer than ms.
function conTope(promesa, ms, siNoLlega) {
  let reloj;
  const tope = new Promise((resolve) => {
    reloj = setTimeout(() => resolve(siNoLlega), ms);
  });
  return Promise.race([promesa, tope]).finally(() => clearTimeout(reloj));
}

function valoresDeError(error) {
  const textos = [];
  const codigos = [];
  const vistos = new Set();
  const recolectar = (valor, profundidad) => {
    if (valor == null || profundidad > 4) return;
    if (typeof valor === "string") {
      textos.push(valor);
      if (/^\d+$/.test(valor)) codigos.push(Number(valor));
      return;
    }
    if (typeof valor === "number") {
      codigos.push(valor);
      return;
    }
    if (typeof valor !== "object" || vistos.has(valor)) return;
    vistos.add(valor);
    for (const campo of ["message", "code", "status", "statusCode", "status_code", "error", "text", "attrs", "data", "output", "payload", "cause", "headers"]) {
      if (campo in valor) recolectar(valor[campo], profundidad + 1);
    }
  };
  recolectar(error, 0);
  return { textos, codigos };
}

export function esRateLimit(error) {
  if (!error) return false;
  const { textos, codigos } = valoresDeError(error);
  return codigos.includes(429) || textos.some((t) => /rate-overlimit|rate[-_ ]?limit|too many requests|(^|\D)429(\D|$)/i.test(t));
}

function retryAfterMs(error, ahora = Date.now()) {
  const campos = [];
  const vistos = new Set();
  const recolectar = (valor, profundidad) => {
    if (valor == null || profundidad > 4 || typeof valor !== "object" || vistos.has(valor)) return;
    vistos.add(valor);
    for (const campo of ["retryAfterMs", "retryAfterMS", "retryAfter", "retryAfterSeconds", "retry_after", "retry-after", "data", "output", "payload", "cause", "attrs"]) {
      if (campo in valor) campos.push([campo, valor[campo]]);
    }
    const headers = valor.headers;
    if (headers && typeof headers === "object") {
      const directo = headers["retry-after"] ?? headers["Retry-After"];
      if (directo !== undefined) campos.push(["retryAfter", directo]);
      if (typeof headers.get === "function") {
        try {
          const buscado = headers.get("retry-after");
          if (buscado != null) campos.push(["retryAfter", buscado]);
        } catch {}
      }
    }
    for (const campo of ["data", "output", "payload", "cause", "attrs"]) {
      if (campo in valor) recolectar(valor[campo], profundidad + 1);
    }
  };
  recolectar(error, 0);
  const numero = (valor, esMs) => {
    const n = Number(valor);
    if (!Number.isFinite(n) || n <= 0) return null;
    return esMs ? n : n * 1000;
  };
  for (const [campo, valor] of campos) {
    if (typeof valor === "string") {
      const fecha = Date.parse(valor);
      if (Number.isFinite(fecha) && /[A-Za-z]{3},/.test(valor)) {
        const diferencia = fecha - ahora;
        if (diferencia > 0) return diferencia;
        continue;
      }
    }
    const ms = numero(valor, /ms$/i.test(campo));
    if (ms !== null) return ms;
  }
  const mensaje = error?.message || (typeof error === "string" ? error : "");
  const coincidencia = String(mensaje).match(/retry-after(?:\s*[:=]\s*|\s+)(\d+)\s*(ms|m?s(?:ec(?:onds?)?)?)?/i);
  if (coincidencia) return coincidencia[2]?.toLowerCase() === "ms" ? Number(coincidencia[1]) : Number(coincidencia[1]) * 1000;
  return null;
}

function errorDeEnfriamiento(restante) {
  const error = new Error(`WhatsApp me está limitando (rate-overlimit): probá de nuevo en ${Math.ceil(restante / 1000)} s.`);
  error.enfriamientoMs = restante;
  error.retryAfterMs = restante;
  error.statusCode = 429;
  return error;
}

// A bot's cache. alGuardar(chat, metadata, pedidaEn) is told of each copy stored, and when it was asked for: what the
// bot notes of its groups goes by that. Whatever it throws stays there: a copy is kept all the same.
export function crearCacheDeGrupos(opciones = {}) {
  const { alGuardar = () => {} } = opciones;
  soloConocidos("crearCacheDeGrupos", "sus opciones", opciones, ["alGuardar"]);

  const cache = new Map(); // chat -> { metadata, pedidaEn, forzada }
  const enVuelo = new Map(); // chat -> { promesa, forzada }, so several asks at once turn into a single query
  const fallos = new Map(); // chat -> when the last query failed, so a failing group isn't asked about forever
  const cuenta = { aciertos: 0, pedidos: 0, misses: 0, deduplicadas: 0, rateLimits: 0, evitadasPorEnfriamiento: 0, cargas: 0 };
  let enfriamientoHasta = 0;
  let rateSeguidos = 0;
  const enfriamientoPorChat = new Map(); // chat -> { hasta, seguidos }
  let ultimaConsultaExitosa = null;
  let generacion = 0;
  let todosEnVuelo = null;
  // chat -> the last copy stored, however old, kept through vaciar() and invalidar() (ultimaCopia).
  const ultimas = new Map();
  // The groups a copy was stored of since the bot last connected, and chat -> when a refresh asked for because the
  // group changed didn't bring one: the copy there is from before that change (copiaDeEstaConexion).
  const deEstaConexion = new Set();
  const cambioSinVer = new Map();
  // How many groups the last whole load brought (guardarVarios): the groups the bot was in as of then. null until one
  // arrives.
  let gruposDeLaUltimaCarga = null;

  function enfriamientoRestante(ahora = Date.now(), chat = null) {
    let hasta = enfriamientoHasta;
    if (chat) hasta = Math.max(hasta, enfriamientoPorChat.get(chat)?.hasta || 0);
    else for (const entrada of enfriamientoPorChat.values()) hasta = Math.max(hasta, entrada.hasta);
    return Math.max(0, hasta - ahora);
  }

  function enfriamientoGlobalRestante(ahora) {
    return Math.max(0, enfriamientoHasta - ahora);
  }

  function registrarConsultaExitosa(ahora, chat = null) {
    ultimaConsultaExitosa = ahora;
    if (chat) enfriamientoPorChat.delete(chat);
    else {
      rateSeguidos = 0;
      for (const [c, entrada] of enfriamientoPorChat) {
        if (entrada.hasta <= ahora) enfriamientoPorChat.delete(c);
      }
    }
  }

  function registrarRateLimit(error, ahora, chat = null) {
    cuenta.rateLimits++;
    const antes = chat ? enfriamientoPorChat.get(chat) : { hasta: enfriamientoHasta, seguidos: rateSeguidos };
    const seguidos = !antes?.seguidos || ahora >= antes.hasta + CACHE_GRUPOS.RATE_LIMIT_MAX_MS ? 1 : ahora < antes.hasta ? antes.seguidos : antes.seguidos + 1;
    const base = Math.min(CACHE_GRUPOS.RATE_LIMIT_MAX_MS, CACHE_GRUPOS.RATE_LIMIT_INICIAL_MS * 2 ** (seguidos - 1));
    const conJitter = Math.round(base * (0.5 + Math.random() * 0.5));
    const retry = retryAfterMs(error, ahora);
    const espera = retry ? Math.max(conJitter, retry) : conJitter;
    const hasta = Math.max(antes?.hasta || 0, ahora + espera);
    if (chat) enfriamientoPorChat.set(chat, { hasta, seguidos });
    else {
      enfriamientoHasta = hasta;
      rateSeguidos = seguidos;
    }
    return espera;
  }

  // Stores the copy, and mirrors it into client.chats for whoever still reads it from there. Returns the copy that
  // ended up stored, which is not the one passed in when a newer one was already there. "ahora" is when the copy was
  // ASKED for, not when it arrived: that is what says which of two copies is older.
  function guardar(client, chat, metadata, { ahora = Date.now(), forzada = false } = {}) {
    if (!esGrupo(chat) || !metadata) return null;
    const existente = cache.get(chat);
    // A forced refresh answers something that just changed (a join, a promote), so a copy asked for before it can only
    // be older. A routine query or a bulk load already under way when the change arrived would otherwise finish later
    // and put the old list back.
    if (existente?.forzada && existente.pedidaEn > ahora) return existente.metadata;
    cache.set(chat, { metadata, pedidaEn: ahora, forzada });
    ultimas.set(chat, metadata);
    deEstaConexion.add(chat);
    // A copy asked for before a change that went unseen is still from before it.
    if (ahora >= (cambioSinVer.get(chat) ?? -Infinity)) cambioSinVer.delete(chat);
    fallos.delete(chat);
    // What the bot notes of its groups, as of when the copy was asked for: the group's own notice of a change (that
    // only the admins write there now, say) may never reach the bot, and on reconnecting it gets every group like this.
    try {
      alGuardar(chat, metadata, ahora);
    } catch (e) {
      console.error("[grupos] no pude anotar lo que el bot lleva de un grupo:", e?.message || e);
    }
    if (client?.chats) {
      // The entry is edited in place, never replaced: pushMessage holds a reference to it while it files the chat's
      // last messages, and swapping the object underneath would send those messages to an orphan.
      const entrada = client.chats[chat] || (client.chats[chat] = { id: chat });
      entrada.id = chat;
      entrada.subject = metadata.subject;
      entrada.isChats = true;
      entrada.metadata = metadata;
    }
    return metadata;
  }

  // For what groupFetchAllParticipating() returns: every group at once, for free. "ahora" is when the bulk load was
  // asked for, so a forced refresh that came in while it was under way isn't undone by it. A load that failed (null)
  // stores nothing, and leaves how many groups there are as it was (gruposConocidos).
  function guardarVarios(client, grupos, ahora = Date.now()) {
    if (grupos) gruposDeLaUltimaCarga = Object.keys(grupos).length;
    let guardados = 0;
    for (const chat in grupos || {}) {
      if (guardar(client, chat, grupos[chat], { ahora })) guardados++;
    }
    return guardados;
  }

  async function gruposParticipando(client, { ahora = Date.now() } = {}) {
    if (typeof client?.groupFetchAllParticipating !== "function") throw new Error("groupFetchAllParticipating no está disponible en este cliente.");
    if (todosEnVuelo) {
      cuenta.deduplicadas++;
      return todosEnVuelo.promesa;
    }
    const restante = enfriamientoGlobalRestante(ahora);
    if (restante > 0) {
      cuenta.evitadasPorEnfriamiento++;
      throw errorDeEnfriamiento(restante);
    }
    const gen = generacion;
    const promesa = (async () => {
      cuenta.cargas++;
      const todos = await client.groupFetchAllParticipating();
      if (gen === generacion) {
        registrarConsultaExitosa(ahora);
        guardarVarios(client, todos, ahora);
      }
      return todos || {};
    })()
      .catch((e) => {
        if (gen === generacion && esRateLimit(e)) registrarRateLimit(e, ahora);
        throw e;
      })
      .finally(() => {
        if (todosEnVuelo?.promesa === promesa) todosEnVuelo = null;
      });
    todosEnVuelo = { promesa, gen };
    return promesa;
  }

  // The copy, only if it's still within its lifetime. Synchronous: it never asks WhatsApp.
  function enCache(chat, ahora = Date.now(), maxMs = CACHE_GRUPOS.VIDA_MS) {
    const guardada = cache.get(chat);
    return guardada && ahora - guardada.pedidaEn < maxMs ? guardada.metadata : null;
  }

  // Every group with a copy still within its lifetime, as enCache gives each. Synchronous: it never asks WhatsApp.
  function copiasVigentes(ahora = Date.now()) {
    return [...cache.values()].filter((guardada) => ahora - guardada.pedidaEn < CACHE_GRUPOS.VIDA_MS).map((guardada) => guardada.metadata);
  }

  // The last copy of the group the bot had, however old, and still there after reconnecting (vaciar): only as context,
  // for who the group lists with which number (identidad.js), never for who is an admin there. Without it, a message
  // that came with a number alone counted for the LID the database has for that number, which may be whoever had it
  // before, though the group listed them with another one: the messages that arrive late after reconnecting come ahead
  // of any new copy, and a late one from whoever has the number now lifted the warning of whoever had it. Synchronous:
  // it never asks WhatsApp.
  const ultimaCopia = (chat) => ultimas.get(chat) || null;

  // The last copy of the group, only if it's the group as of its last change: stored since the bot last connected, and
  // with no refresh asked for since that didn't bring one. While connected, every change of who's in the group or who's
  // an admin there is to ask for a new one (metadataDe, fresca); from before connecting, the bot may have missed any
  // number of them. For what's decided with nobody left to ask, once the bot is out of the group. It never asks
  // WhatsApp. With one of those refreshes on its way, the copy at hand is from before the change it was asked for: it
  // waits for that one, and for no other. Whether there is one is looked at before anything waits: called as the bot
  // hears it's out of a group, that's ahead of the refresh that same notice asks for, which finds nobody to ask.
  async function copiaDeEstaConexion(chat) {
    const pendiente = enVuelo.get(chat);
    if (pendiente?.forzada) await pendiente.promesa;
    return deEstaConexion.has(chat) && !cambioSinVer.has(chat) ? ultimas.get(chat) || null : null;
  }

  function invalidar(client, chat) {
    cache.delete(chat);
    if (client?.chats?.[chat]) delete client.chats[chat].metadata;
  }

  // What to do with one entry of a "groups.update" event. Two different things arrive through it:
  // groupFetchAllParticipating() emits it with the WHOLE metadata of every group (Baileys' Socket/groups.js:56), and
  // so does the refresh WhatsApp asks for with "CB:ib,,dirty" — that is metadata already paid for, so it gets kept.
  // A settings change (open/closed, name, description) arrives as a partial object with no participants, and that one
  // only invalidates. Until they were told apart, every insertAllGroup() wiped the cache it had just filled.
  function aplicarCambioDeGrupo(client, cambio) {
    if (!cambio?.id) return null;
    if (!Array.isArray(cambio.participants)) {
      invalidar(client, cambio.id);
      return null;
    }
    // Whole metadata only fills a gap, never replaces a copy that is still current: Baileys holds groups.update back
    // for up to 30 s while it buffers (Utils/event-buffer.js), and group-participants.update isn't buffered, so this
    // may be older than a refresh that already happened. For the same reason it's kept as asked for as long before as
    // it can be (RETENIDA_MAX_MS), and whether the group is closed is noted as of then: noted as of when it arrived, a
    // copy from before a closing the bot had noted ended that closing; not noted, a closing nothing else told the bot
    // of (its notice lost while it was off, and found this way on reconnecting) went unnoted, and its days counted as
    // silence.
    return enCache(cambio.id) ? null : guardar(client, cambio.id, cambio, { ahora: Date.now() - CACHE_GRUPOS.RETENIDA_MAX_MS });
  }

  // What to do with one entry of a "chats.update" event. Turning disappearing messages on or off in a group doesn't
  // arrive as a group event: Baileys turns the notification into a protocol message (Socket/messages-recv.js) and
  // reports it here, as ephemeralExpiration on the chat (Utils/process-message.js). The cached metadata carries
  // ephemeralDuration, which Baileys reads to put an expiry on every message the bot sends to the group
  // (Socket/messages-send.js): without this, for up to VIDA_MS they went out with the old setting. chats.update also
  // fires for every ordinary message, which carries no ephemeralExpiration and is left alone.
  function aplicarCambioDeChat(client, cambio) {
    if (!esGrupo(cambio?.id) || !("ephemeralExpiration" in cambio)) return false;
    invalidar(client, cambio.id);
    return true;
  }

  // Dropped on reconnect: events may have been missed while the bot was down. The counters go with it, so what
  // estadisticas gives is always "since this connection". The last copy of each group stays, for ultimaCopia alone.
  function vaciar() {
    generacion++;
    cache.clear();
    fallos.clear();
    enVuelo.clear();
    todosEnVuelo = null;
    deEstaConexion.clear();
    cambioSinVer.clear();
    cuenta.aciertos = 0;
    cuenta.pedidos = 0;
    cuenta.misses = 0;
    cuenta.deduplicadas = 0;
    cuenta.rateLimits = 0;
    cuenta.evitadasPorEnfriamiento = 0;
    cuenta.cargas = 0;
    enfriamientoHasta = 0;
    rateSeguidos = 0;
    enfriamientoPorChat.clear();
    ultimaConsultaExitosa = null;
  }

  function estadisticas({ ahora = Date.now() } = {}) {
    return {
      grupos: cache.size,
      aciertos: cuenta.aciertos,
      pedidos: cuenta.pedidos,
      misses: cuenta.misses,
      deduplicadas: cuenta.deduplicadas,
      rateLimits: cuenta.rateLimits,
      evitadasPorEnfriamiento: cuenta.evitadasPorEnfriamiento,
      cargas: cuenta.cargas,
      enfriamientoMs: enfriamientoRestante(ahora),
      ultimaConsultaExitosa,
    };
  }

  // How many groups the bot is in, as of the last time it asked WhatsApp for all of them (on connecting, and whenever
  // something else does), or null if it hasn't yet: for whoever wants the number without asking again. Not cache.size,
  // which is the groups with a copy at hand: a group whose settings changed is out of it until someone asks. It stays
  // through vaciar(): reconnecting asks again.
  const gruposConocidos = () => gruposDeLaUltimaCarga;

  // The only way to get a group's metadata. "fresca" is for the events that change it (someone joined, was promoted,
  // the group was opened): it skips the lifetime and asks WhatsApp, unless another forced refresh just did.
  //
  // It never rejects: it resolves to the metadata, or to null when there is nothing to give. That matters because one
  // of its callers is the cachedGroupMetadata callback, which Baileys awaits in the middle of sending a message: a
  // rejection there would take the message down with it.
  async function metadataDe(client, chat, { fresca = false, ahora = Date.now() } = {}) {
    if (!esGrupo(chat)) return null;
    const pendiente = enVuelo.get(chat);
    // A forced refresh on its way means the stored copy is known to be old: everyone waits for the new one. Otherwise a
    // command sent right after a demote would still be checked against the list from before it.
    //
    // But not for long. Baileys gives a query up to 60 s (defaultQueryTimeoutMs), and a slow answer held up every
    // message of the group, the bot's own sends included, with a copy from a minute ago at hand: past ESPERA_MAX_MS
    // that copy will do. A message sent in that window may leave out whoever just joined; their phone then asks for it
    // again, and Baileys resends it from its recent-message cache without going through the group list
    // (Socket/messages-recv.js, sendMessagesAgain). With no copy at all there's nothing better, so it waits.
    if (pendiente?.forzada) {
      cuenta.deduplicadas++;
      const guardada = cache.get(chat);
      return guardada ? conTope(pendiente.promesa, CACHE_GRUPOS.ESPERA_MAX_MS, guardada.metadata) : pendiente.promesa;
    }

    const guardada = cache.get(chat);
    const edad = guardada ? ahora - guardada.pedidaEn : Infinity;
    // A forced refresh only settles for another forced one from the last REFRESCO_MIN_MS: a join arrives twice (the
    // group notice through processMessageStubType, and group-participants.update) and one query covers both. A routine
    // copy won't do however recent it is, because it may have been asked for a second before the change.
    const sirve = fresca ? guardada?.forzada && edad < CACHE_GRUPOS.REFRESCO_MIN_MS : edad < CACHE_GRUPOS.VIDA_MS;
    if (guardada && sirve) {
      cuenta.aciertos++;
      return guardada.metadata;
    }
    cuenta.misses++;
    if (pendiente && !fresca) {
      cuenta.deduplicadas++;
      return pendiente.promesa;
    }
    if (enfriamientoRestante(ahora, chat) > 0) {
      cuenta.evitadasPorEnfriamiento++;
      if (fresca) cambioSinVer.set(chat, ahora);
      return guardada?.metadata || null;
    }
    if (ahora - (fallos.get(chat) || 0) < CACHE_GRUPOS.REFRESCO_MIN_MS) {
      if (fresca) cambioSinVer.set(chat, ahora);
      return guardada?.metadata || null;
    }

    const gen = generacion;
    const promesa = (async () => {
      cuenta.pedidos++;
      const metadata = await client.groupMetadata(chat);
      if (gen !== generacion) return metadata;
      registrarConsultaExitosa(ahora, chat);
      return guardar(client, chat, metadata, { ahora, forzada: fresca });
    })()
      .catch((e) => {
        console.error("[grupos] no se pudo pedir la metadata de", chat, e?.message || e);
        if (gen !== generacion) return null;
        fallos.set(chat, ahora);
        if (esRateLimit(e)) registrarRateLimit(e, ahora, chat);
        if (fresca) cambioSinVer.set(chat, ahora);
        return cache.get(chat)?.metadata || null;
      })
      // A forced refresh may have taken this query's place in enVuelo: only its own entry is removed.
      .finally(() => {
        if (enVuelo.get(chat)?.promesa === promesa) enVuelo.delete(chat);
      });

    enVuelo.set(chat, { promesa, forzada: fresca });
    return promesa;
  }

  // The group's metadata as WhatsApp gives it now: for this very ask, or as asked of it within the last
  // REFRESCO_MIN_MS, by whoever (every copy here is dated by when it was asked for). null otherwise, where metadataDe
  // settles for the copy at hand: WhatsApp didn't answer, or a refresh already on its way takes long, and that copy may
  // be from before whoever asks stopped being an admin. For whoever decides by it something that can't be taken back,
  // as who gets everything the bot keeps of a group.
  async function metadataAlDia(client, chat, { ahora = Date.now() } = {}) {
    await metadataDe(client, chat, { fresca: true, ahora });
    // What's stored and not what came back: a whole load that landed meanwhile may have taken its place, as new.
    const guardada = cache.get(chat);
    return guardada && ahora - guardada.pedidaEn < CACHE_GRUPOS.REFRESCO_MIN_MS ? guardada.metadata : null;
  }

  // Just the group's name. It settles for an expired copy: a name doesn't go stale the way an admin list does.
  async function nombreDeGrupo(client, chat) {
    if (!esGrupo(chat)) return chat;
    const guardado = client?.chats?.[chat]?.subject || cache.get(chat)?.metadata?.subject;
    if (guardado) return guardado;
    return (await metadataDe(client, chat))?.subject || chat;
  }

  return { enfriamientoRestante, guardar, guardarVarios, gruposParticipando, enCache, copiasVigentes, ultimaCopia, copiaDeEstaConexion, invalidar, aplicarCambioDeGrupo, aplicarCambioDeChat, vaciar, estadisticas, gruposConocidos, metadataDe, metadataAlDia, nombreDeGrupo };
}
