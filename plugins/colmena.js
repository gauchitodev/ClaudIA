import { conectar, salir, latir, estadoDeLaColmena, nombreDelServidor, DEBUG, fijarDebug, pedidosAnotados } from "../lib/colmena.js";
import { CATALOGO } from "../lib/colmena-pedidos.js";
import { appsDeLaColmena, aprobar, revocar } from "../lib/colmena-apps.js";
import { limpiarPalabra } from "../lib/comandos.js";
import { duracion, fechaYHora } from "../lib/tiempo.js";

// .colmena: this install and the hive (lib/colmena.js), a server that keeps the list of installs and how each one is
// doing. Only an owner: connecting sends the bot's state to a server someone else keeps, and that's the owner's call.
// .colmena conectar CÓDIGO connects it, in private alone (a code said in a group is a code the group has), .colmena
// shows how it's going, and .colmena salir takes it out and forgets its credentials.
// And the hive's apps (lib/colmena-apps.js), which are the owner's to let in: .colmena apps shows the ones the hive
// offers, .colmena aprobar <app> lets one run here, and .colmena revocar <app> takes that back. Where one runs in a
// group is its admins' call (.apps, plugins/colmena-apps.js).
// And how far the hive's operator may go in asking this install for things (lib/colmena-pedidos.js): .colmena debug
// shows it and what was asked, .colmena debug diagnosticos lets the requests that only read, .colmena debug todo the
// ones that act too (restart, update), and .colmena debug off none. Off until the owner says otherwise.
const plugin = {};
plugin.cmd = ["colmena"];
plugin.onlyOwner = true;

const QUE_MANDA = "lo que muestra .estado, en qué versión del código estoy y cuánto se usa por día, en totales; nada de lo que se dice, ni de quién, ni en qué grupo";
const fechaCorta = (ms) => new Date(ms).toLocaleDateString("es-UY", { day: "numeric", month: "numeric" });
// What travels to an http address isn't encrypted: fine inside a private network, and worth saying anywhere else.
const sinCifrar = (servidor) => (/^http:/i.test(servidor) ? "\n⚠️ Esa dirección es http: lo que le mando viaja sin cifrar." : "");

// How far the operator may go, in a line of .colmena.
const LINEA_DE_DEBUG = {
  [DEBUG.NO]: "Quien lleva la colmena no me puede pedir nada (.colmena debug).",
  [DEBUG.LEER]: "🔎 Quien lleva la colmena me puede pedir diagnósticos (.colmena debug).",
  [DEBUG.TODO]: "🔧 Quien lleva la colmena me puede pedir diagnósticos, reiniciarme y actualizarme (.colmena debug).",
};

// The last heartbeat, in a line.
function lineaDelUltimo({ ultimo, ritmoMs, ahora }) {
  if (!ultimo) return "Todavía no le mandé ningún aviso desde que arranqué: el primero sale al minuto.";
  const hace = `hace ${duracion(ahora - ultimo.en)}`;
  if (ultimo.ok) return `Último aviso: ${hace}, llegó bien. Mando uno cada ${duracion(ritmoMs)}.`;
  if (ultimo.desconocida) return `⚠️ Último aviso: ${hace}, y el servidor ya no me reconoce: me dieron de baja ahí, o lo armaron de nuevo. Sigo probando cada ${duracion(ultimo.esperaMs)}. Con otro código me volvés a conectar (.colmena conectar CÓDIGO), y con .colmena salir dejo de probar.`;
  return `⚠️ Último aviso: ${hace}, no llegó (${ultimo.motivo}). Vuelvo a probar cada ${duracion(ultimo.esperaMs)}.`;
}

function textoEstado() {
  const e = estadoDeLaColmena();
  const colmena = e.servidor ? `la colmena de *${nombreDelServidor(e.servidor)}*` : "";
  if (e.vigente) {
    return `🐝 Conectada a ${colmena} como «${e.alta.nombre}», desde el ${fechaCorta(e.alta.desde)}.\n${lineaDelUltimo(e)}\nLe mando ${QUE_MANDA}.\n${LINEA_DE_DEBUG[e.debug]}\nSus apps: .colmena apps\nPara salir: .colmena salir${sinCifrar(e.servidor)}`;
  }
  // Connected to one, and config.toml names another now, or none: nothing goes to either.
  if (e.alta) {
    const vieja = `la colmena de *${nombreDelServidor(e.alta.servidor)}*`;
    const ahora = e.servidor ? `config.toml ahora nombra ${colmena}` : "config.toml ya no nombra esa dirección";
    return `🐝 Estaba conectada a ${vieja}, pero ${ahora}: no le mando nada a ninguna. Con .colmena salir me doy de baja de la vieja${e.servidor ? ", y con .colmena conectar CÓDIGO me conecto a la nueva" : ""}.`;
  }
  if (e.servidor) return `🐝 No estoy conectada a ${colmena}. Pedile un código a quien la lleva y mandámelo por privado: .colmena conectar CÓDIGO`;
  if (e.configurado) return "🐝 La dirección de la colmena que está en config.toml ([colmena] servidor) no es una dirección web: tiene que empezar con https://";
  return "🐝 No hay ninguna colmena configurada. Su dirección va en config.toml, en [colmena] servidor. Después reiniciame y mandame por privado .colmena conectar CÓDIGO, con el código que te pase quien la lleva.";
}

async function conectarAca(m, client, palabras) {
  if (m.isGroup) return client.sendText(m.chat, "🐝 Eso va por privado. Y pedí otro código: ese ya quedó a la vista del grupo.", m);
  // As it was typed, spaces and all: the server reads it without them.
  const codigo = palabras.join(" ").trim();
  if (!codigo) return client.sendText(m.chat, "🐝 Falta el código: .colmena conectar CÓDIGO (te lo pasa quien lleva la colmena).", m);
  const r = await conectar(codigo);
  if (r.ok) {
    const primero = await latir(client);
    const llego = primero?.ok ? "El primero ya llegó." : `El primero no llegó (${primero?.motivo || "no salió"}): vuelvo a probar en unos minutos.`;
    const antes = r.antes !== null ? ` Di de baja la conexión que tenía${r.antes ? `, como «${r.antes}»` : ""}.` : "";
    const cada = duracion(estadoDeLaColmena().ritmoMs);
    return client.sendText(m.chat, `🐝 Listo: quedé conectada a la colmena de *${nombreDelServidor(r.servidor)}* como «${r.nombre}».${antes}\nCada ${cada} le mando ${QUE_MANDA}. ${llego}\n.colmena muestra cómo va, y .colmena salir me saca.${sinCifrar(r.servidor)}`, m);
  }
  if (r.motivo === "sin_servidor") return client.sendText(m.chat, textoEstado(), m);
  const colmena = `la colmena de *${nombreDelServidor(r.servidor)}*`;
  if (r.motivo === "codigo") return client.sendText(m.chat, "🐝 Ese código no sirve: está mal escrito, ya se usó o venció. Pedí otro.", m);
  if (r.motivo === "redirige") return client.sendText(m.chat, "🐝 La dirección que está en config.toml ([colmena] servidor) redirige a otra, y yo no la sigo: mis credenciales van solo a la dirección que está escrita. Poné la definitiva (si empieza con http://, probá con https://) y reiniciame. El código no se gastó.", m);
  if (r.motivo === "red") return client.sendText(m.chat, `🐝 No pude hablar con ${colmena}: ${r.detalle}. Probá de nuevo en un rato; si el código deja de servir, pedí otro.`, m);
  if (r.motivo === "archivo") return client.sendText(m.chat, `🐝 Me aceptó ${colmena}, pero no pude guardar mis credenciales (${r.detalle}), así que me di de baja ahí. El código ya se gastó: cuando eso esté resuelto, pedí otro.`, m);
  return client.sendText(m.chat, `🐝 En esa dirección no me contestó una colmena (${r.detalle}). Fijate que la de config.toml ([colmena] servidor) esté bien: ahora dice ${nombreDelServidor(r.servidor)}.`, m);
}

async function salirDeAca(m, client) {
  const r = await salir();
  if (!r.ok) return client.sendText(m.chat, "🐝 No estoy en ninguna colmena.", m);
  const aviso = r.avisado ? "" : ` No le pude avisar al servidor (${r.motivo}): ahí voy a figurar sin señal hasta que me den de baja.`;
  return client.sendText(m.chat, `🐝 Listo: salí de la colmena de *${nombreDelServidor(r.servidor)}* y borré mis credenciales. No le mando nada más.${aviso}`, m);
}

// ---------- what the hive's operator may ask ----------

const NIVEL_DE = { off: DEBUG.NO, no: DEBUG.NO, apagar: DEBUG.NO, diagnosticos: DEBUG.LEER, diagnostico: DEBUG.LEER, leer: DEBUG.LEER, on: DEBUG.LEER, todo: DEBUG.TODO, acciones: DEBUG.TODO };
const DIAGNOSTICOS = "las últimas líneas de mi registro (lo que escribo en la consola, con las claves y los números tapados; puede traer nombres), en qué commit está mi código, mis versiones, y disco y memoria";
const ACCIONES = "reiniciarme y actualizar mi código (git pull, solo si no hay que instalar paquetes)";
const COMO_SE_CAMBIA = ".colmena debug diagnosticos · .colmena debug todo · .colmena debug off";

function textoDebug(nivel) {
  const que = {
    [DEBUG.NO]: `🐝 Quien lleva la colmena no me puede pedir nada: solo recibe mis avisos.\nSi lo prendés, me puede pedir diagnósticos (${DIAGNOSTICOS}) y, con «todo», también ${ACCIONES}. Son pedidos de una lista fija: no me puede mandar comandos propios.`,
    [DEBUG.LEER]: `🔎 Quien lleva la colmena me puede pedir diagnósticos: ${DIAGNOSTICOS}. No me puede reiniciar ni actualizar.`,
    [DEBUG.TODO]: `🔧 Quien lleva la colmena me puede pedir diagnósticos (${DIAGNOSTICOS}) y también ${ACCIONES}.`,
  }[nivel];
  const pedidos = pedidosAnotados();
  const lista = pedidos.length
    ? `\n\nLo último que pidió:\n${pedidos
        .slice(-10)
        .reverse()
        .map((p) => `• ${fechaYHora(p.en)} · ${Object.hasOwn(CATALOGO, p.nombre) ? CATALOGO[p.nombre].nombre : `«${p.nombre}»`}${p.ok ? "" : p.ok === null ? " (empezado)" : " (no se pudo)"}`)
        .join("\n")}`
    : nivel === DEBUG.NO
      ? ""
      : "\n\nTodavía no pidió nada.";
  return `${que}${lista}\n\n${COMO_SE_CAMBIA}`;
}

async function debugDeAca(m, client, palabra) {
  const e = estadoDeLaColmena();
  if (!e.vigente) return client.sendText(m.chat, textoEstado(), m);
  const orden = limpiarPalabra(palabra);
  if (!orden) return client.sendText(m.chat, textoDebug(e.debug), m);
  if (!Object.hasOwn(NIVEL_DE, orden)) return client.sendText(m.chat, `🐝 No entendí «${orden}». Va así: ${COMO_SE_CAMBIA}`, m);
  const nivel = NIVEL_DE[orden];
  if (!fijarDebug(nivel)) return client.sendText(m.chat, textoEstado(), m);
  // Said to the hive at once, so its keeper doesn't wait five minutes to ask, nor asks what was just turned off.
  await latir(client);
  return client.sendText(m.chat, textoDebug(nivel), m);
}

// ---------- the hive's apps ----------

const comandosDe = (app) => app.comandos.map((c) => `.${c.nombre}`).join(", ");
const enCuantos = (n) => `${n} ${n === 1 ? "grupo" : "grupos"}`;
// "x", "x y z", "x, y y z".
const enLista = (cosas) => (cosas.length < 2 ? cosas.join("") : `${cosas.slice(0, -1).join(", ")} y ${cosas.at(-1)}`);

// Why the hive couldn't be asked about its apps.
function sinApps(r) {
  if (r.motivo === "sin_colmena") return textoEstado();
  if (r.motivo === "red") return `🐝 No pude hablar con la colmena: ${r.detalle}. Probá de nuevo en un rato.`;
  if (r.motivo === "desconocida") return "🐝 La colmena ya no reconoce a esta Claudia. Con otro código la volvés a conectar: .colmena conectar CÓDIGO";
  return `🐝 La colmena contestó algo que no entiendo (${r.detalle}).`;
}

// An app, as .colmena apps shows it: what it is, its commands, and how it stands here.
function bloqueDeApp(app) {
  const lineas = [`*${app.nombre}* (${app.id})`];
  if (app.descripcion) lineas.push(app.descripcion);
  lineas.push(`Comandos: ${comandosDe(app)}`);
  if (!app.enLaColmena) lineas.push(`🚫 Ya no está en la colmena. Sacala con .colmena revocar ${app.id}`);
  else if (!app.aprobada) lineas.push(`⏳ Sin aprobar: .colmena aprobar ${app.id}`);
  else lineas.push(`✅ Aprobada · ${app.grupos ? `prendida en ${enCuantos(app.grupos)}` : "todavía en ningún grupo"}`);
  if (app.nuevos.length) lineas.push(`🆕 Sumó ${enLista(app.nuevos.map((n) => `.${n}`))}: para que ande, aprobala de nuevo con .colmena aprobar ${app.id}`);
  if (app.pisados.length) lineas.push(`⚠️ ${enLista(app.pisados.map((n) => `.${n}`))} ya ${app.pisados.length === 1 ? "es un comando mío: el de la app no corre" : "son comandos míos: los de la app no corren"}.`);
  return lineas.join("\n");
}

async function appsDeAca(m, client) {
  const r = await appsDeLaColmena();
  if (!r.ok) return client.sendText(m.chat, sinApps(r), m);
  const colmena = `la colmena de *${nombreDelServidor(r.servidor)}*`;
  if (!r.apps.length) return client.sendText(m.chat, `🐝 Todavía no hay apps en ${colmena}.`, m);
  return client.sendText(m.chat, `🐝 Apps de ${colmena}:\n\n${r.apps.map(bloqueDeApp).join("\n\n")}\n\nUna aprobada anda por privado, y en cada grupo cuando un admin la prende ahí con .apps <app> on`, m);
}

async function aprobarAca(m, client, palabra) {
  const id = limpiarPalabra(palabra);
  if (!id) return client.sendText(m.chat, "🐝 ¿Cuál? Las que hay se ven con .colmena apps, y una se aprueba con .colmena aprobar <app>", m);
  const r = await aprobar(id);
  if (r.ok) return client.sendText(m.chat, `🐝 Aprobada *${r.app.nombre}*: ${comandosDe(r.app)}. Por privado ya anda; en un grupo, cuando un admin la prenda ahí con .apps ${r.app.id} on`, m);
  if (r.motivo === "no_existe") return client.sendText(m.chat, `🐝 En la colmena no hay ninguna app «${id}».${r.apps.length ? ` Las que hay: ${r.apps.join(", ")}.` : " Todavía no tiene ninguna."}`, m);
  if (r.motivo === "choca") {
    // A name of the bot's own first: that one the hive's keeper has to change. Then one of another app approved here.
    if (r.propios.length) return client.sendText(m.chat, `🐝 No la puedo aprobar: ${enLista(r.propios.map((n) => `.${n}`))} ya ${r.propios.length === 1 ? "es un comando mío" : "son comandos míos"}. Quien lleva la colmena le tiene que cambiar el nombre.`, m);
    const [{ comando, app }] = r.ajenos;
    return client.sendText(m.chat, `🐝 No la puedo aprobar: .${comando} ya es de *${app}*, que tenés aprobada. Con .colmena revocar sacás una de las dos.`, m);
  }
  return client.sendText(m.chat, sinApps(r), m);
}

async function revocarAca(m, client, palabra) {
  const id = limpiarPalabra(palabra);
  if (!id) return client.sendText(m.chat, "🐝 ¿Cuál? Las que tenés aprobadas se ven con .colmena apps", m);
  const r = revocar(id);
  if (!r.ok) return client.sendText(m.chat, `🐝 No tengo aprobada ninguna app «${id}».`, m);
  return client.sendText(m.chat, `🐝 Listo: *${r.app.nombre}* ya no anda en esta Claudia.${r.grupos ? ` Estaba prendida en ${enCuantos(r.grupos)}.` : ""}`, m);
}

plugin.run = async (m, { client, args = [] }) => {
  try {
    const orden = limpiarPalabra(args[0]);
    if (orden === "conectar") return await conectarAca(m, client, args.slice(1));
    if (orden === "salir") return await salirDeAca(m, client);
    if (orden === "apps") return await appsDeAca(m, client);
    if (orden === "aprobar") return await aprobarAca(m, client, args[1]);
    if (orden === "revocar") return await revocarAca(m, client, args[1]);
    if (orden === "debug") return await debugDeAca(m, client, args[1]);
    return await client.sendText(m.chat, textoEstado(), m);
  } catch (e) {
    console.error("[colmena] ERROR:", e);
    return client.sendText(m.chat, "🐝 Algo falló con la colmena. Mirá el log.", m);
  }
};

export default plugin;
