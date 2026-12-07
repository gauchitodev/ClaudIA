// A hive, for the tests of the bot's side (lib/colmena.js, lib/colmena-apps.js): a fetch that speaks the protocol of the
// real server (the colmena repo, whose README has it): a code that works once, a token for each install, 401 for one it
// doesn't know, and the apps it offers. It keeps every request it got.
export const CODIGO = "BUEN-C0D1-G0S1";

// An app as the hive describes one, with what it answers: run(command, text) gives the text of the reply.
export const appFalsa = (id, { nombre = `App ${id}`, comandos = [id], run = (comando, texto) => `${comando}: ${texto}` } = {}) => ({
  id,
  name: nombre,
  description: `La app ${id}.`,
  commands: comandos.map((c) => ({ name: c, description: `Lo que hace ${c}.`, usage: `${c} algo` })),
  run,
});

// sello: what tells this hive's tokens and ids from another's, for the tests with more than one.
export function servidorFalso(sello = "") {
  const s = {
    pedidos: [],
    codigos: new Map([[CODIGO, "Tablet de Gabriel"]]),
    nodos: new Map(),
    latidoSegundos: 300,
    // The apps it offers (appFalsa), and, when set, what GET /v1/apps answers instead of them, as it is.
    apps: [],
    lista: null,
    // What the operator asked of whichever install reports next ([{ id, name }]): handed over once, as the real one
    // does. And what came back of each: { id, token, ok, text }.
    pendientes: [],
    resultados: [],
    // antigua: how many characters of a result's text a hive from before the log went whole took (16000 the last one),
    // with a body of 64 KiB: past them it answered 422 and 413. What it turned away: { id, status }.
    antigua: null,
    rechazados: [],
    falla: null,
    responde: null,
    espera: null,
    // The doorbells opened on it, the newest last: { token, decir(texto), cerrar(), cerrado }. decir sends the text
    // down it, as the server's events; cerrar ends it as the server does. sinTimbre: a server older than the doorbell.
    timbres: [],
    sinTimbre: false,
  };
  let altas = 0;
  const respuesta = (status, datos) => ({
    status,
    ok: status >= 200 && status < 300,
    json: async () => {
      if (datos === undefined) throw new SyntaxError("Unexpected end of JSON input");
      return datos;
    },
  });
  s.fetch = async (url, opciones = {}) => {
    const { pathname } = new URL(url);
    const cuerpo = opciones.body === undefined ? undefined : JSON.parse(opciones.body);
    const token = /^Bearer (.+)$/.exec(opciones.headers?.authorization || "")?.[1] ?? null;
    s.pedidos.push({ url, metodo: opciones.method, token, cuerpo, tipo: opciones.headers?.["content-type"], ...(opciones.headers?.accept ? { acepta: opciones.headers.accept } : {}), redirect: opciones.redirect, conTope: opciones.signal instanceof AbortSignal });
    // falla: what fetch throws, or a function that says it for each path.
    const falla = typeof s.falla === "function" ? s.falla(pathname) : s.falla;
    if (falla) throw falla;
    // espera: for a request that's held at the server until the test lets it go. Aborted meanwhile, it fails as fetch
    // does.
    const espera = s.espera?.(pathname, token);
    if (espera) {
      const { signal } = opciones;
      signal?.throwIfAborted();
      let alAbortar;
      try {
        await Promise.race([espera, new Promise((_, rechazar) => signal?.addEventListener("abort", (alAbortar = () => rechazar(signal.reason)), { once: true }))]);
      } finally {
        signal?.removeEventListener("abort", alAbortar);
      }
    }
    if (s.responde) return respuesta(...s.responde);
    if (pathname.endsWith("/v1/nodes/enroll")) {
      const limpio = String(cuerpo.code).toUpperCase().replace(/[^0-9A-Z]/g, "");
      const codigo = [...s.codigos.keys()].find((c) => c.replaceAll("-", "") === limpio);
      if (!codigo) return respuesta(403, { detail: "invalid_code" });
      const nombre = s.codigos.get(codigo);
      s.codigos.delete(codigo);
      const nuevo = `token-${sello}${++altas}-de-cuarenta-y-tres-caracteres-o-mas`;
      s.nodos.set(nuevo, { id: `nodo-${sello}${altas}`, nombre, estado: null });
      return respuesta(200, { node_id: `nodo-${sello}${altas}`, token: nuevo, name: nombre, heartbeat_seconds: s.latidoSegundos });
    }
    const nodo = s.nodos.get(token);
    if (!nodo) return respuesta(401, { detail: "unknown_node" });
    if (pathname.endsWith("/v1/nodes/heartbeat")) {
      nodo.estado = cuerpo;
      const requests = s.pendientes.splice(0);
      return respuesta(200, { ok: true, heartbeat_seconds: s.latidoSegundos, ...(requests.length ? { requests } : {}) });
    }
    if (pathname.endsWith("/v1/nodes/events") && opciones.method === "GET") {
      if (s.sinTimbre) return respuesta(404, { detail: "Not Found" });
      return timbre(token, opciones.signal);
    }
    const resultado = /\/v1\/nodes\/requests\/([^/]+)\/result$/.exec(pathname);
    if (resultado && opciones.method === "POST") {
      const id = decodeURIComponent(resultado[1]);
      const status = s.antigua === null ? 204 : Buffer.byteLength(opciones.body) > 64 * 1024 ? 413 : [...cuerpo.text].length > s.antigua ? 422 : 204;
      if (status !== 204) {
        s.rechazados.push({ id, status });
        return respuesta(status, { detail: status === 413 ? "Request Entity Too Large" : [{ type: "string_too_long" }] });
      }
      s.resultados.push({ id, token, ok: cuerpo.ok, text: cuerpo.text });
      return respuesta(204);
    }
    if (pathname.endsWith("/v1/nodes/me") && opciones.method === "DELETE") {
      s.nodos.delete(token);
      return respuesta(204);
    }
    if (pathname.endsWith("/v1/apps") && opciones.method === "GET") {
      return respuesta(200, s.lista ?? { apps: s.apps.map(({ run, ...manifiesto }) => manifiesto) });
    }
    const invocada = /\/v1\/apps\/([^/]+)\/invoke$/.exec(pathname);
    if (invocada && opciones.method === "POST") {
      const app = s.apps.find((a) => a.id === decodeURIComponent(invocada[1]));
      if (!app) return respuesta(404, { detail: "unknown_app" });
      if (!app.commands.some((c) => c.name === cuerpo.command)) return respuesta(404, { detail: "unknown_command" });
      return respuesta(200, { text: app.run(cuerpo.command, cuerpo.text) });
    }
    return respuesta(404, { detail: "Not Found" });
  };
  // A doorbell as the real server opens one: a body that stays open, with a comment first. Whoever opened it aborting
  // it ends it with an error, as fetch does.
  const timbre = (token, signal) => {
    let cola;
    const t = { token, cerrado: false };
    const cuerpo = new ReadableStream({ start: (c) => (cola = c) });
    t.decir = (texto) => t.cerrado || cola.enqueue(new TextEncoder().encode(texto));
    t.cerrar = () => {
      if (!t.cerrado) cola.close();
      t.cerrado = true;
    };
    signal?.addEventListener(
      "abort",
      () => {
        if (!t.cerrado) cola.error(signal.reason);
        t.cerrado = true;
      },
      { once: true },
    );
    s.timbres.push(t);
    t.decir(": abierto\n\n");
    return new Response(cuerpo, { status: 200, headers: { "content-type": "text/event-stream; charset=utf-8" } });
  };
  return s;
}

// What fetch throws when nothing answers: "fetch failed", with the reason in its cause.
export const sinRespuesta = (code, message = code) => Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error(message), { code }) });
