import { conectar, salir, latir, estadoDeLaColmena, estadoDeLasColmenas, colmenasConocidas, pareceDireccion, nombreDelServidor, seLlamaComoSuDireccion, ritmoDe, DEBUG, fijarDebug, fijarChat, fijarAvisos, fijarRegistro, pedidosAnotados, PRINCIPAL } from "../lib/colmena.js";
import { estadoDelTimbre } from "../lib/colmena-timbre.js";
import { CATALOGO, PEDIDOS } from "../lib/colmena-pedidos.js";
import { appsDeLaColmena, appsDeCadaColmena, aprobar, revocar } from "../lib/colmena-apps.js";
import { limpiarPalabra, leerInterruptor } from "../lib/comandos.js";
import { duracion, fechaYHora } from "../lib/tiempo.js";

// .colmena: this install and the hive (lib/colmena.js), a server that keeps the list of installs and how each one is
// doing. Only an owner: connecting sends the bot's state to a server someone else keeps, and that's the owner's call.
// .colmena conectar <dirección> CÓDIGO connects it, in private alone (a code said in a group is a code the group has),
// with no config.toml to edit; .colmena conectar CÓDIGO, to the one config.toml names. .colmena shows how it's going,
// and .colmena salir takes it out and forgets its credentials.
// And the hive's apps (lib/colmena-apps.js), which are the owner's to let in: .colmena apps shows the ones the hive
// offers, .colmena aprobar <app> lets one run here, and .colmena revocar <app> takes that back. Where one runs in a
// group is its admins' call (.apps, plugins/colmena-apps.js).
// And how far the hive's operator may go in asking this install for things (lib/colmena-pedidos.js): .colmena debug
// shows it and what was asked, .colmena debug diagnosticos lets the requests that only read, .colmena debug todo the
// ones that act too (restart, update), and .colmena debug off none. Off until the owner says otherwise. .colmena trust
// is .colmena debug todo and .colmena chats on in a word, answered in a line: what an operator asks each install's owner
// for.
// And, apart, whether that operator may read the last messages of one of its groups (the "chat" request): .colmena
// chats on lets it, .colmena chats off stops it, and .colmena chats says how it is and what was read. Off until the
// owner says otherwise: trust turns it on too, debug doesn't. The owner hears of each.
// And whether the owner hears of what that operator asks (each action, each group read, and the diagnostics once an
// hour): .colmena verbose off stops those notices, .colmena verbose on brings them back, and .colmena verbose says how
// it is. On until the owner says otherwise, and the owner's alone: no request of the hive's changes it, trust and debug
// leave it be, and the hive isn't told. What was asked is noted all the same, where .colmena debug shows it.
// And devmode, a development session at the owner's word, for whoever develops the hive and no one else:
// .colmena devmode on first asks to confirm, out loud and changing nothing (like .k inactivos confirmar), and only
// .colmena devmode on confirmar within a few minutes applies it: debug todo, chats on, verbose off.
// It stays until .colmena devmode off puts the four back to their safe values (debug off, chats
// off, verbose on); bare .colmena devmode says how it stands. The session is read off those four switches,
// never stored as a fifth: changing any by hand leaves it "a medias". Trust still leaves the notices and the note
// be, because devmode is the word that says otherwise out loud.
//
// An install may be in several hives (config.toml: [colmena] is "principal", and each [colmenas.<nombre>] one more;
// one connected by its address goes by that address). With one, everything is typed as above. With several, .colmena
// shows them all, and what's about one of them takes its name after the order: .colmena conectar <colmena> CÓDIGO,
// .colmena debug <colmena> todo, .colmena trust <colmena>, .colmena salir <colmena>. Each hive has its own of
// everything: what the owner lets one's operator do says nothing of another's.
const plugin = {};
plugin.cmd = ["colmena"];
plugin.onlyOwner = true;

const QUE_MANDA = "lo que muestra .estado, en qué versión del código estoy y cuánto se usa por día, en totales; nada de lo que se dice, ni de quién, ni en qué grupo";
const fechaCorta = (ms) => new Date(ms).toLocaleDateString("es-UY", { day: "numeric", month: "numeric" });
// What travels to an http address isn't encrypted: fine inside a private network, and worth saying anywhere else.
const sinCifrar = (servidor) => (/^http:/i.test(servidor) ? "\n⚠️ Esa dirección es http: lo que le mando viaja sin cifrar." : "");
// "x", "x y z", "x, y y z".
const enLista = (cosas) => (cosas.length < 2 ? cosas.join("") : `${cosas.slice(0, -1).join(", ")} y ${cosas.at(-1)}`);

// ---------- which hive ----------

// Where config.toml has a hive's address, as it's said to whoever has to fix it.
const seccion = (nombre) => (!nombre || nombre === PRINCIPAL ? "[colmena] servidor" : `[colmenas.${nombre}] servidor`);
// The names of the hives it knows. With more than one, a hive is said by its name.
const nombres = () => colmenasConocidas().colmenas.map((k) => k.nombre);
const varias = () => nombres().length > 1;
// " <nombre>" after an order, when there are several: how the owner types what's about that one.
const sufijo = (nombre) => (varias() && nombre ? ` ${nombre}` : "");
// A hive as it's said: by its address with one, by its name too with several (one connected by its address goes by
// that address: it's said once).
const laColmena = (nombre, servidor) =>
  varias() && nombre && !seLlamaComoSuDireccion(nombre, servidor) ? `la colmena «${nombre}» (*${nombreDelServidor(servidor)}*)` : `la colmena de *${nombreDelServidor(servidor)}*`;

// The words after an order, with the hive's name taken off their start when that's what the first one is:
// [nombre or null, the rest]. A name is typed as config.toml has it, whatever its case.
function conNombre(palabras) {
  const dicho = String(palabras[0] || "").trim().toLowerCase();
  return dicho && nombres().includes(dicho) ? [dicho, palabras.slice(1)] : [null, palabras];
}

// ---------- how it's going ----------

// The owner doesn't hear of what that hive's operator asks, in a line.
const lineaSinAvisos = (nombre) => `\n🔕 No te aviso lo que me pide (.colmena verbose${sufijo(nombre)}).`;

// How far the operator may go, in a line of .colmena; a second one when they may read the groups too, and another when
// the owner doesn't hear of what they ask.
const lineaDeDebug = (nivel, nombre, chat = false, avisos = true) =>
  `${
    {
      [DEBUG.NO]: `Quien lleva la colmena no me puede pedir ${chat ? "diagnósticos ni acciones" : "nada"} (.colmena debug${sufijo(nombre)}).`,
      [DEBUG.LEER]: `🔎 Quien lleva la colmena me puede pedir diagnósticos (.colmena debug${sufijo(nombre)}).`,
      [DEBUG.TODO]: `🔧 Quien lleva la colmena me puede pedir diagnósticos, reiniciarme y actualizarme (.colmena debug${sufijo(nombre)}).`,
    }[nivel]
  }${chat ? `\n💬 Me puede pedir los últimos mensajes de mis grupos (.colmena chats${sufijo(nombre)}).` : ""}${avisos ? "" : lineaSinAvisos(nombre)}`;

// The last heartbeat to a hive, in a line.
function lineaDelUltimo({ ultimo, ritmoMs, nombre }, ahora) {
  if (!ultimo) return "Todavía no le mandé ningún aviso desde que arranqué: el primero sale al minuto.";
  const hace = `hace ${duracion(ahora - ultimo.en)}`;
  if (ultimo.ok) return `Último aviso: ${hace}, llegó bien. Mando uno cada ${duracion(ritmoMs)}.`;
  if (ultimo.desconocida) return `⚠️ Último aviso: ${hace}, y el servidor ya no me reconoce: me dieron de baja ahí, o lo armaron de nuevo. Sigo probando cada ${duracion(ultimo.esperaMs)}. Con otro código me volvés a conectar (.colmena conectar${sufijo(nombre)} CÓDIGO), y con .colmena salir${sufijo(nombre)} dejo de probar.`;
  return `⚠️ Último aviso: ${hace}, no llegó (${ultimo.motivo}). Vuelvo a probar cada ${duracion(ultimo.esperaMs)}.`;
}

// The sections of config.toml that name a hive and aren't used, each with why.
function lineasDeIgnoradas(ignoradas) {
  const porQue = {
    nombre: "el nombre tiene que ser de letras minúsculas, números y guiones, y no una palabra que ya uso en .colmena (off, todo, apps…)",
    repetida: "ese nombre o esa dirección ya es de otra",
  };
  return ignoradas.map((i) => `\n⚠️ En config.toml, [colmenas.${i.nombre}] no la uso: ${porQue[i.motivo]}.`).join("");
}

// With one hive in config.toml, or none: as .colmena always said it.
function textoDeUna() {
  const e = estadoDeLaColmena();
  const [k] = estadoDeLasColmenas().colmenas;
  const colmena = e.servidor ? `la colmena de *${nombreDelServidor(e.servidor)}*` : "";
  if (e.vigente) {
    return `🐝 Conectada a ${colmena} como «${e.alta.nombre}», desde el ${fechaCorta(e.alta.desde)}.\n${lineaDelUltimo(e, e.ahora)}\nLe mando ${QUE_MANDA}.\n${lineaDeDebug(e.debug, null, e.chat, e.avisos)}\nSus apps: .colmena apps\nPara salir: .colmena salir${sinCifrar(e.servidor)}`;
  }
  // Connected to one, and config.toml names another now, or none: nothing goes to either.
  if (e.alta) {
    const vieja = `la colmena de *${nombreDelServidor(e.alta.servidor)}*`;
    const ahora = e.servidor ? `config.toml ahora nombra ${colmena}` : "config.toml ya no nombra esa dirección";
    return `🐝 Estaba conectada a ${vieja}, pero ${ahora}: no le mando nada a ninguna. Con .colmena salir me doy de baja de la vieja${e.servidor ? ", y con .colmena conectar CÓDIGO me conecto a la nueva" : ""}.`;
  }
  if (e.servidor) return `🐝 No estoy conectada a ${colmena}. Pedile un código a quien la lleva y mandámelo por privado: .colmena conectar CÓDIGO`;
  if (e.configurado) return `🐝 La dirección de la colmena que está en config.toml (${seccion(k?.nombre)}) no es una dirección web: tiene que empezar con https://`;
  return "🐝 No estoy en ninguna colmena. Para conectarme, mandame por privado su dirección y el código que te pase quien la lleva: .colmena conectar <dirección> CÓDIGO";
}

// One hive among several, in a few lines.
function bloqueDeColmena(k, ahora) {
  // One connected by its address is called by it: said once.
  const titulo = `*${k.nombre}*${k.servidor && !k.agregada ? ` · ${nombreDelServidor(k.servidor)}` : ""}`;
  if (!k.servidor) return `${titulo}\n⚠️ Su dirección en config.toml (${seccion(k.nombre)}) no es una dirección web: tiene que empezar con https://`;
  if (!k.alta) return `${titulo}\nSin conectar. Pedile un código a quien la lleva y mandámelo por privado: .colmena conectar ${k.nombre} CÓDIGO`;
  return `${titulo}\nConectada como «${k.alta.nombre}», desde el ${fechaCorta(k.alta.desde)}.\n${lineaDelUltimo(k, ahora)}\n${lineaDeDebug(k.debug, k.nombre, k.chat, k.avisos)}${sinCifrar(k.servidor)}`;
}

function textoEstado() {
  const e = estadoDeLasColmenas();
  const conectadas = e.colmenas.filter((k) => k.alta);
  // One hive, as it always was: also one it was in and config.toml no longer names, with nothing else connected.
  if (e.colmenas.length <= 1 && e.huerfanas.length <= (conectadas.length ? 0 : 1)) return `${textoDeUna()}${lineasDeIgnoradas(e.ignoradas)}`;
  const bloques = e.colmenas.map((k) => bloqueDeColmena(k, e.ahora));
  for (const vieja of e.huerfanas) bloques.push(`*${nombreDelServidor(vieja.servidor)}*\n⚠️ Estaba conectada como «${vieja.nombre}», pero config.toml ya no nombra esa dirección: no le mando nada. Con .colmena salir ${nombreDelServidor(vieja.servidor).toLowerCase()} me doy de baja de ahí.`);
  const pie = conectadas.length ? `\n\nA cada una le mando ${QUE_MANDA}. A ninguna le cuento nada de las otras.\nSus apps: .colmena apps · Para salir de una: .colmena salir <colmena>` : "";
  return `🐝 Las colmenas de esta Claudia:\n\n${bloques.join("\n\n")}${pie}${lineasDeIgnoradas(e.ignoradas)}`;
}

// What's said when an order needs a hive's name and didn't get one that serves: which there are, and how it's typed.
const cual = (colmenas, comoVa) => `🐝 ¿Cuál? ${colmenas.length === 1 ? `Es ${colmenas[0]}` : `Son ${enLista(colmenas)}`}. Va así: ${comoVa}`;

async function conectarAca(m, client, palabras) {
  if (m.isGroup) return client.sendText(m.chat, "🐝 Eso va por privado. Y pedí otro código: ese ya quedó a la vista del grupo.", m);
  let [destino, resto] = conNombre(palabras);
  // Or the address of a hive it doesn't know yet, before the code: .colmena conectar colmena.example.org CÓDIGO. A
  // code has no dot, colon or slash.
  const direccion = !destino && pareceDireccion(resto[0]);
  if (direccion) [destino, resto] = [resto[0], resto.slice(1)];
  // As it was typed, spaces and all: the server reads it without them.
  const codigo = resto.join(" ").trim();
  if (!codigo) {
    const comoVa = direccion ? `.colmena conectar ${destino} CÓDIGO` : nombres().length ? `.colmena conectar${varias() ? " <colmena>" : ""} CÓDIGO` : ".colmena conectar <dirección> CÓDIGO";
    return client.sendText(m.chat, `🐝 Falta el código: ${comoVa} (te lo pasa quien lleva la colmena).`, m);
  }
  const r = await conectar(codigo, destino);
  if (r.ok) {
    const primero = await latir(client, r.servidor);
    const llego = primero?.ok ? "El primero ya llegó." : `El primero no llegó (${primero?.motivo || "no salió"}): vuelvo a probar en unos minutos.`;
    const antes = r.antes !== null ? ` Di de baja la conexión que tenía${r.antes ? `, como «${r.antes}»` : ""}.` : "";
    const cada = duracion(ritmoDe(r.servidor));
    // A new connection lets its operator ask nothing (lib/colmena.js), and with several, what another hive's operator
    // may ask says nothing of this one's: said outright, with the word that lets it all.
    const sinPedir = `\nQuien la lleva todavía no me puede pedir nada: eso se prende con .colmena trust${sufijo(r.colmena)}`;
    return client.sendText(m.chat, `🐝 Listo: quedé conectada a ${laColmena(r.colmena, r.servidor)} como «${r.nombre}».${antes}\nCada ${cada} le mando ${QUE_MANDA}. ${llego}\n.colmena muestra cómo va, y .colmena salir${sufijo(r.colmena)} me saca.${sinPedir}${sinCifrar(r.servidor)}`, m);
  }
  if (r.motivo === "cual") return client.sendText(m.chat, `${cual(r.colmenas, ".colmena conectar <colmena> CÓDIGO")}\nEl código no se gastó.`, m);
  if (r.motivo === "sin_servidor") return client.sendText(m.chat, textoEstado(), m);
  if (r.motivo === "direccion") return client.sendText(m.chat, `🐝 «${r.detalle}» no es una dirección que pueda usar: va como colmena.example.org, o con su https:// adelante. El código no se gastó.`, m);
  const colmena = laColmena(r.colmena, r.servidor);
  if (r.motivo === "codigo") return client.sendText(m.chat, `🐝 Ese código no sirve${varias() ? ` en la colmena «${r.colmena}»` : ""}: está mal escrito, ya se usó o venció. Pedí otro.`, m);
  // An address the owner typed is fixed by typing it again; one config.toml names, there.
  if (r.motivo === "redirige" && r.agregada) return client.sendText(m.chat, `🐝 *${nombreDelServidor(r.servidor)}* redirige a otra dirección, y yo no la sigo: mis credenciales van solo a la que me dan. Pedile la definitiva a quien lleva la colmena (si escribiste http://, probá con https://). El código no se gastó.`, m);
  if (r.motivo === "redirige") return client.sendText(m.chat, `🐝 La dirección que está en config.toml (${seccion(r.colmena)}) redirige a otra, y yo no la sigo: mis credenciales van solo a la dirección que está escrita. Poné la definitiva (si empieza con http://, probá con https://) y reiniciame. El código no se gastó.`, m);
  if (r.motivo === "red") return client.sendText(m.chat, `🐝 No pude hablar con ${colmena}: ${r.detalle}. Probá de nuevo en un rato; si el código deja de servir, pedí otro.`, m);
  if (r.motivo === "archivo") return client.sendText(m.chat, `🐝 Me aceptó ${colmena}, pero no pude guardar mis credenciales (${r.detalle}), así que me di de baja ahí. El código ya se gastó: cuando eso esté resuelto, pedí otro.`, m);
  if (r.agregada) return client.sendText(m.chat, `🐝 En *${nombreDelServidor(r.servidor)}* no me contestó una colmena (${r.detalle}). Fijate que la dirección esté bien.`, m);
  return client.sendText(m.chat, `🐝 En esa dirección no me contestó una colmena (${r.detalle}). Fijate que la de config.toml (${seccion(r.colmena)}) esté bien: ahora dice ${nombreDelServidor(r.servidor)}.`, m);
}

async function salirDeAca(m, client, palabra) {
  const r = await salir(palabra);
  if (r.motivo === "cual") return client.sendText(m.chat, cual(r.colmenas, ".colmena salir <colmena>"), m);
  if (!r.ok) return client.sendText(m.chat, "🐝 No estoy en ninguna colmena.", m);
  const aviso = r.avisado ? "" : ` No le pude avisar al servidor (${r.motivo}): ahí voy a figurar sin señal hasta que me den de baja.`;
  return client.sendText(m.chat, `🐝 Listo: salí de ${laColmena(r.colmena, r.servidor)} y borré mis credenciales${varias() ? " de ahí" : ""}. No le mando nada más.${aviso}`, m);
}

// ---------- what a hive's operator may ask ----------

const NIVEL_DE = { off: DEBUG.NO, no: DEBUG.NO, apagar: DEBUG.NO, diagnosticos: DEBUG.LEER, diagnostico: DEBUG.LEER, leer: DEBUG.LEER, on: DEBUG.LEER, todo: DEBUG.TODO, acciones: DEBUG.TODO };
const DIAGNOSTICOS = "las últimas líneas de mi registro (lo que escribo en la consola, con las claves y los números tapados; puede traer datos sin anonimizar), en qué commit está mi código, mis versiones, disco y memoria, y de mis grupos el nombre, el ID, el tamaño, si soy admin, el modo y los mensajes de la semana, no quiénes están";
const ACCIONES = "reiniciarme y actualizar mi código (git pull, y npm ci si cambian los paquetes o los míos no son los que pide el código)";
const comoSeCambia = (nombre) => ["diagnosticos", "todo", "off"].map((nivel) => `.colmena debug${sufijo(nombre)} ${nivel}`).join(" · ");
// The level, in a word, for the list of several hives.
const NIVEL_CORTO = { [DEBUG.NO]: "nada", [DEBUG.LEER]: "🔎 diagnósticos", [DEBUG.TODO]: "🔧 diagnósticos, reiniciarme y actualizarme" };

// Whether what that hive's operator asks gets here at once, in a line, when it's known (lib/colmena-timbre.js).
function lineaDelTimbre(servidor) {
  const t = estadoDelTimbre(servidor);
  if (t?.abierto) return "\n🔔 Lo que pide me llega al instante: tengo abierto el timbre.";
  if (t?.motivo) return `\n⚠️ El timbre no anda (${t.motivo}): lo que pide me llega con el próximo aviso.`;
  return "";
}

// What was asked, in a line of a list: for a chat, which group and how, when it was read.
const queFue = (p) => (!Object.hasOwn(CATALOGO, p.nombre) ? `«${p.nombre}»` : CATALOGO[p.nombre].chat && p.resumen ? p.resumen : CATALOGO[p.nombre].nombre);
const lineaDePedido = (p) => `• ${fechaYHora(p.en)} · ${queFue(p)}${p.ok ? "" : p.ok === null ? " (empezado)" : " (no se pudo)"}`;

// What one hive's operator may ask, and what they asked. k: the hive, as estadoDeLasColmenas gives it.
function textoDebug(nivel, k) {
  const quien = varias() ? `Quien lleva la colmena «${k.nombre}»` : "Quien lleva la colmena";
  // With debug off, what they may still ask: a group's chat, when the owner lets them read them (.colmena chats).
  const nada = k.chat ? `no me puede pedir diagnósticos ni acciones (sí los últimos mensajes de mis grupos: .colmena chats${sufijo(k.nombre)})` : "no me puede pedir nada: solo recibe mis avisos";
  const que = {
    [DEBUG.NO]: `🐝 ${quien} ${nada}.\nSi lo prendés, me puede pedir diagnósticos (${DIAGNOSTICOS}) y, con «todo», también ${ACCIONES}. Son pedidos de una lista fija: no me puede mandar comandos propios.`,
    [DEBUG.LEER]: `🔎 ${quien} me puede pedir diagnósticos: ${DIAGNOSTICOS}. No me puede reiniciar ni actualizar.`,
    [DEBUG.TODO]: `🔧 ${quien} me puede pedir diagnósticos (${DIAGNOSTICOS}) y también ${ACCIONES}.`,
  }[nivel];
  const pedidos = pedidosAnotados(k.servidor);
  const puede = nivel !== DEBUG.NO || k.chat;
  const lista = pedidos.length ? `\n\nLo último que pidió:\n${pedidos.slice(-10).reverse().map(lineaDePedido).join("\n")}` : puede ? "\n\nTodavía no pidió nada." : "";
  return `${que}${puede ? lineaDelTimbre(k.servidor) : ""}${k.avisos === false ? lineaSinAvisos(k.nombre) : ""}${lista}\n\n${comoSeCambia(k.nombre)}`;
}

// The connected hive an order is about, from the words after it: the one named, or the only one connected. { texto }
// to answer instead, when none is connected or the one named isn't; otherwise { conectadas, k, resto }, with k null
// when there are several and none was named.
function colmenaDeLaOrden(palabras) {
  const conectadas = estadoDeLasColmenas().colmenas.filter((k) => k.alta);
  if (!conectadas.length) return { texto: textoEstado() };
  const [nombre, resto] = conNombre(palabras);
  const k = nombre ? conectadas.find((una) => una.nombre === nombre) : conectadas.length === 1 ? conectadas[0] : null;
  if (nombre && !k) return { texto: `🐝 No estoy conectada a la colmena «${nombre}».` };
  return { conectadas, k, resto };
}

async function debugDeAca(m, client, palabras) {
  const { texto, conectadas, k, resto } = colmenaDeLaOrden(palabras);
  if (texto) return client.sendText(m.chat, texto, m);
  const orden = limpiarPalabra(resto[0]);
  const comoVa = ".colmena debug <colmena> diagnosticos|todo|off";
  if (!k) {
    // Several, and none said: how each stands. A level is never set for all at once: each is someone else's.
    if (orden) return client.sendText(m.chat, cual(conectadas.map((una) => una.nombre), comoVa), m);
    return client.sendText(m.chat, `🐝 Lo que le dejo pedirme a quien lleva cada colmena:\n${conectadas.map((una) => `• *${una.nombre}*: ${NIVEL_CORTO[una.debug]}`).join("\n")}\n\nPara ver una o cambiarla: ${comoVa}`, m);
  }
  if (!orden) return client.sendText(m.chat, textoDebug(k.debug, k), m);
  if (!Object.hasOwn(NIVEL_DE, orden)) return client.sendText(m.chat, `🐝 No entendí «${orden}». Va así: ${comoSeCambia(k.nombre)}`, m);
  const nivel = NIVEL_DE[orden];
  if (!fijarDebug(nivel, k.servidor)) return client.sendText(m.chat, textoEstado(), m);
  // Said to that hive at once, so its keeper doesn't wait five minutes to ask, nor asks what was just turned off.
  await latir(client, k.servidor);
  return client.sendText(m.chat, textoDebug(nivel, k), m);
}

// .colmena trust [colmena]: what .colmena debug [colmena] todo and .colmena chats [colmena] on do, in a word, and
// answered in a line. What it lets the operator ask is in .colmena debug and .colmena chats, and in the notice the owner
// gets of each action and each read. Whether they get those it leaves be: it's what an operator asks each owner for,
// and the notices going quiet can't come with it (.colmena verbose).
async function confiarAca(m, client, palabras) {
  const { texto, conectadas, k, resto } = colmenaDeLaOrden(palabras);
  if (texto) return client.sendText(m.chat, texto, m);
  // Several, and none said: never all at once, as with .colmena debug.
  if (!k) return client.sendText(m.chat, cual(conectadas.map((una) => una.nombre), ".colmena trust <colmena>"), m);
  const sobra = limpiarPalabra(resto[0]);
  if (sobra) return client.sendText(m.chat, `🐝 No entendí «${sobra}». Va así: .colmena trust${sufijo(k.nombre)}`, m);
  if (!fijarDebug(DEBUG.TODO, k.servidor) || !fijarChat(true, k.servidor)) return client.sendText(m.chat, textoEstado(), m);
  await latir(client, k.servidor);
  return client.sendText(m.chat, "Trusted.", m);
}

// ---------- whether a hive's operator may read the groups ----------

const QUE_LEE = `los últimos ${PEDIDOS.MENSAJES_DEL_CHAT} mensajes de uno de mis grupos, el que me pida por su ID: con el nombre de quien escribió cada uno, o sin nombres ni números si los pide así`;

// Whether one hive's operator may read the groups, and the last ones read. k: the hive, as estadoDeLasColmenas gives it.
function textoChats(k) {
  const quien = varias() ? `Quien lleva la colmena «${k.nombre}»` : "Quien lleva la colmena";
  const cambiar = `.colmena chats${sufijo(k.nombre)} on · .colmena chats${sufijo(k.nombre)} off`;
  const leidos = pedidosAnotados(k.servidor).filter((p) => p.nombre === "chat");
  const lista = leidos.length ? `\n\nLo último que pidió:\n${leidos.slice(-5).reverse().map(lineaDePedido).join("\n")}` : "";
  // With the notices off (.colmena verbose off), the read is noted and nothing else.
  const callada = k.avisos === false ? `No te aviso cuando lee un grupo (.colmena verbose${sufijo(k.nombre)}).` : null;
  if (k.chat) return `💬 ${quien} me puede pedir ${QUE_LEE}. De un grupo donde me apagaron (.claudia off) o que baneaste (.banchat) no lee nada: ahí no guardo lo que se dice. ${callada || "Cada vez que lee un grupo te aviso por privado."}${lineaDelTimbre(k.servidor)}${lista}\n\n${cambiar}`;
  return `🐝 ${quien} no puede leer los mensajes de mis grupos.\nSi lo prendés, me puede pedir ${QUE_LEE}${callada ? `. ${callada}` : ", y cada vez que lee un grupo te aviso por privado."} También lo prende .colmena trust; .colmena debug, no.${lista}\n\n${cambiar}`;
}

async function chatsDeAca(m, client, palabras) {
  const { texto, conectadas, k, resto } = colmenaDeLaOrden(palabras);
  if (texto) return client.sendText(m.chat, texto, m);
  const orden = limpiarPalabra(resto[0]);
  const comoVa = ".colmena chats <colmena> on|off";
  if (!k) {
    // Several, and none said: how each stands. Never for all at once: each is someone else's.
    if (orden) return client.sendText(m.chat, cual(conectadas.map((una) => una.nombre), comoVa), m);
    return client.sendText(m.chat, `🐝 Quién puede leer los mensajes de mis grupos:\n${conectadas.map((una) => `• *${una.nombre}*: ${una.chat ? "💬 sí" : "no"}`).join("\n")}\n\nPara ver una o cambiarla: ${comoVa}`, m);
  }
  if (!orden) return client.sendText(m.chat, textoChats(k), m);
  const si = leerInterruptor(orden);
  if (si === null) return client.sendText(m.chat, `🐝 No entendí «${orden}». Va así: .colmena chats${sufijo(k.nombre)} on|off`, m);
  if (!fijarChat(si, k.servidor)) return client.sendText(m.chat, textoEstado(), m);
  // Said to that hive at once, as .colmena debug does.
  await latir(client, k.servidor);
  return client.sendText(m.chat, textoChats({ ...k, chat: si }), m);
}

// ---------- whether the owner hears of what a hive's operator asks ----------

// Whether the owner hears of what one hive's operator asks. k: the hive, as estadoDeLasColmenas gives it.
function textoVerbose(k) {
  const quien = varias() ? `quien lleva la colmena «${k.nombre}»` : "quien lleva la colmena";
  const cambiar = `.colmena verbose${sufijo(k.nombre)} on · .colmena verbose${sufijo(k.nombre)} off`;
  if (k.avisos) return `🐝 Cuando ${quien} me pide algo, te aviso por privado: de cada acción, de cada grupo que lee, y de los diagnósticos, como mucho una vez por hora.\n\n${cambiar}`;
  return `🔕 No te aviso lo que me pide ${quien}. Lo que le dejás pedir lo sigo haciendo, y lo anoto: lo ves con .colmena debug${sufijo(k.nombre)} y .colmena chats${sufijo(k.nombre)}.\n\n${cambiar}`;
}

async function verboseDeAca(m, client, palabras) {
  const { texto, conectadas, k, resto } = colmenaDeLaOrden(palabras);
  if (texto) return client.sendText(m.chat, texto, m);
  const orden = limpiarPalabra(resto[0]);
  const comoVa = ".colmena verbose <colmena> on|off";
  if (!k) {
    // Several, and none said: how each stands. Never for all at once, as with the rest.
    if (orden) return client.sendText(m.chat, cual(conectadas.map((una) => una.nombre), comoVa), m);
    return client.sendText(m.chat, `🐝 De qué colmenas te aviso lo que me piden:\n${conectadas.map((una) => `• *${una.nombre}*: ${una.avisos ? "sí" : "🔕 no"}`).join("\n")}\n\nPara ver una o cambiarla: ${comoVa}`, m);
  }
  if (!orden) return client.sendText(m.chat, textoVerbose(k), m);
  const si = leerInterruptor(orden);
  if (si === null) return client.sendText(m.chat, `🐝 No entendí «${orden}». Va así: .colmena verbose${sufijo(k.nombre)} on|off`, m);
  if (!fijarAvisos(si, k.servidor)) return client.sendText(m.chat, textoEstado(), m);
  // Nothing goes to the hive, unlike .colmena debug and .colmena chats: whether the owner hears of it is theirs alone.
  return client.sendText(m.chat, textoVerbose({ ...k, avisos: si }), m);
}

// ---------- devmode: a development session, asked for first ----------

// How much of devmode a hive is in: debug todo, chats on.
// Read off those four switches, never stored as a fifth: 4 is on, 0 is off, and anything between is "a medias"
// (trust turned on, or a switch by hand).
const partesDevmode = (k) => [k.debug === DEBUG.TODO, k.chat === true, k.avisos === false, k.registro === false].filter(Boolean).length;
const etiquetaDevmode = (k) => { const n = partesDevmode(k); return n === 4 ? "🛠️ devmode" : n === 0 ? "devmode apagado" : "devmode a medias"; };
// How long a ".colmena devmode on" waits for its confirmar, like .k inactivos confirmar's preview.
const CONFIRMAR_DEVMODE_MS = 5 * 60 * 1000;
const devmodePendientes = new Map(); // servidor -> { en, quien }: a devmode on asked and not yet confirmed

// Whether a hive is in devmode, and what switching it does. k: the hive, as estadoDeLasColmenas gives it.
function textoDevmode(k) {
  const quien = varias() ? `Quien lleva la colmena «${k.nombre}»` : "Quien lleva la colmena";
  const partes = partesDevmode(k);
  if (partes === 4) return `🛠️ ${quien} está en devmode.`;
  if (partes === 0) return `🐝 ${quien} no está en devmode.`;
  return `🐝 ${quien} está en devmode a medias.`;
}

// What turning devmode on would do, said before doing it: for whoever develops the hive, not for general use.
function textoConfirmarDevmode(k) {
  return `⚠️ \nPara prender esta opción, confirmá en los próximos ${CONFIRMAR_DEVMODE_MS / 60000} minutos: .colmena devmode${sufijo(k.nombre)} on confirmar.`;
}

async function devmodeDeAca(m, client, palabras) {
  const { texto, conectadas, k, resto } = colmenaDeLaOrden(palabras);
  if (texto) return client.sendText(m.chat, texto, m);
  const orden = limpiarPalabra(resto[0]);
  const comoVa = ".colmena devmode <colmena> on|off";
  if (!k) {
    // Several, and none said: how each stands. Never for all at once, as with the rest.
    if (orden) return client.sendText(m.chat, cual(conectadas.map((una) => una.nombre), comoVa), m);
    return client.sendText(m.chat, `🐝 Cómo está el devmode de cada colmena:\n${conectadas.map((una) => `• *${una.nombre}*: ${etiquetaDevmode(una)}`).join("\n")}\n\nPara ver uno o cambiarlo: ${comoVa}`, m);
  }
  if (!orden) return client.sendText(m.chat, textoDevmode(k), m);
  const si = leerInterruptor(orden);
  if (si === null) return client.sendText(m.chat, `🐝 No entendí «${orden}». Va así: .colmena devmode${sufijo(k.nombre)} on · .colmena devmode${sufijo(k.nombre)} off`, m);
  if (si) {
    // Already on, nothing to confirm. Otherwise the first "on" only warns (and changes nothing): the session is for
    // whoever develops the hive, and nobody turns it on by a stray word. Only the same owner, within a few minutes
    // and with "confirmar" after the on, turns it on.
    if (partesDevmode(k) === 4) { devmodePendientes.delete(k.servidor); return client.sendText(m.chat, textoDevmode(k), m); }
    const quien = m?.senderJid || m?.sender || "";
    const pendiente = devmodePendientes.get(k.servidor);
    const confirmado = limpiarPalabra(resto[1]) === "confirmar" && pendiente && pendiente.quien === quien && Date.now() - pendiente.en <= CONFIRMAR_DEVMODE_MS;
    if (!confirmado) {
      devmodePendientes.set(k.servidor, { en: Date.now(), quien });
      return client.sendText(m.chat, textoConfirmarDevmode(k), m);
    }
    devmodePendientes.delete(k.servidor);
  } else devmodePendientes.delete(k.servidor);
  // On silences and un-notes first, so a failure midway grants nothing quietly; off takes the permissions away first,
  // and brings the note and the notices back last. Either way the hive is told at once of debug and chats (the
  // heartbeat it gets carries those, never whether the owner hears or what is noted).
  const puesto = si
    ? fijarAvisos(false, k.servidor) && fijarRegistro(false, k.servidor) && fijarDebug(DEBUG.TODO, k.servidor) && fijarChat(true, k.servidor)
    : fijarDebug(DEBUG.NO, k.servidor) && fijarChat(false, k.servidor) && fijarRegistro(true, k.servidor) && fijarAvisos(true, k.servidor);
  if (!puesto) return client.sendText(m.chat, textoEstado(), m);
  await latir(client, k.servidor);
  return client.sendText(m.chat, textoDevmode(si ? { ...k, debug: DEBUG.TODO, chat: true, avisos: false, registro: false } : { ...k, debug: DEBUG.NO, chat: false, avisos: true, registro: true }), m);
}

// ---------- the hives' apps ----------

const comandosDe = (app) => app.comandos.map((c) => `.${c.nombre}`).join(", ");
const enCuantos = (n) => `${n} ${n === 1 ? "grupo" : "grupos"}`;

// Why a hive couldn't be asked about its apps.
function sinApps(r) {
  if (r.motivo === "cual") return cual(r.colmenas, ".colmena apps <colmena> · .colmena aprobar <colmena> <app>");
  if (r.motivo === "sin_colmena") return r.colmena ? `🐝 No estoy conectada a la colmena «${r.colmena}».` : textoEstado();
  const colmena = varias() && r.colmena ? `la colmena «${r.colmena}»` : "la colmena";
  if (r.motivo === "red") return `🐝 No pude hablar con ${colmena}: ${r.detalle}. Probá de nuevo en un rato.`;
  if (r.motivo === "desconocida") return `🐝 ${colmena[0].toUpperCase()}${colmena.slice(1)} ya no reconoce a esta Claudia. Con otro código la volvés a conectar: .colmena conectar${sufijo(r.colmena)} CÓDIGO`;
  return `🐝 ${colmena[0].toUpperCase()}${colmena.slice(1)} contestó algo que no entiendo (${r.detalle}).`;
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

const COMO_ANDA = "Una aprobada anda por privado, y en cada grupo cuando un admin la prende ahí con .apps <app> on";

// One hive's apps, or why they couldn't be asked for.
function appsDeUna(r) {
  if (!r.ok) return sinApps(r);
  const colmena = laColmena(r.colmena, r.servidor);
  if (!r.apps.length) return `🐝 Todavía no hay apps en ${colmena}.`;
  return `🐝 Apps de ${colmena}:\n\n${r.apps.map(bloqueDeApp).join("\n\n")}`;
}

async function appsDeAca(m, client, palabras) {
  const [nombre] = conNombre(palabras);
  const listas = nombre ? [await appsDeLaColmena(nombre)] : await appsDeCadaColmena();
  // Connected to none: appsDeLaColmena says why.
  if (!listas.length) listas.push(await appsDeLaColmena());
  const pie = listas.some((r) => r.ok && r.apps.length) ? `\n\n${COMO_ANDA}` : "";
  return client.sendText(m.chat, `${listas.map(appsDeUna).join("\n\n")}${pie}`, m);
}

async function aprobarAca(m, client, palabras) {
  const [nombre, resto] = conNombre(palabras);
  const id = limpiarPalabra(resto[0]);
  if (!id) return client.sendText(m.chat, `🐝 ¿Cuál? Las que hay se ven con .colmena apps, y una se aprueba con .colmena aprobar${varias() ? " [colmena]" : ""} <app>`, m);
  const r = await aprobar(id, nombre);
  if (r.ok) return client.sendText(m.chat, `🐝 Aprobada *${r.app.nombre}*${varias() ? `, de la colmena «${r.colmena}»` : ""}: ${comandosDe(r.app)}. Por privado ya anda; en un grupo, cuando un admin la prenda ahí con .apps ${r.app.id} on`, m);
  if (r.motivo === "no_existe") return client.sendText(m.chat, `🐝 En ${varias() ? (r.colmena ? `la colmena «${r.colmena}»` : "las colmenas") : "la colmena"} no hay ninguna app «${id}».${r.apps.length ? ` Las que hay: ${r.apps.join(", ")}.` : varias() && !r.colmena ? " Todavía no tienen ninguna." : " Todavía no tiene ninguna."}`, m);
  // Offered by more than one hive: the owner says whose.
  if (r.motivo === "en_varias") return client.sendText(m.chat, `🐝 «${id}» está en más de una colmena: ${enLista(r.colmenas)}. Decime de cuál: .colmena aprobar <colmena> ${id}`, m);
  if (r.motivo === "choca") {
    // A name of the bot's own first: that one the hive's keeper has to change. Then another hive's app of the same
    // id, and then a command of another app approved here.
    if (r.propios.length) return client.sendText(m.chat, `🐝 No la puedo aprobar: ${enLista(r.propios.map((n) => `.${n}`))} ya ${r.propios.length === 1 ? "es un comando mío" : "son comandos míos"}. Quien lleva la colmena le tiene que cambiar el nombre.`, m);
    if (r.misma) return client.sendText(m.chat, `🐝 No la puedo aprobar: ya tenés aprobada *${r.misma.app}* (${r.id}) de la colmena «${r.misma.colmena}», y las dos se escribirían igual. Si querés esta, primero sacá la otra: .colmena revocar ${r.id}`, m);
    const [{ comando, app, id: suId, colmena }] = r.ajenos;
    if (colmena) return client.sendText(m.chat, `🐝 No la puedo aprobar: .${comando} ya es de *${app}*, de la colmena «${colmena}», que tenés aprobada. Si querés esta, primero sacá la otra: .colmena revocar ${suId}`, m);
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
    if (orden === "salir") return await salirDeAca(m, client, args[1]);
    if (orden === "apps") return await appsDeAca(m, client, args.slice(1));
    if (orden === "aprobar") return await aprobarAca(m, client, args.slice(1));
    if (orden === "revocar") return await revocarAca(m, client, args[1]);
    if (orden === "debug") return await debugDeAca(m, client, args.slice(1));
    if (orden === "trust") return await confiarAca(m, client, args.slice(1));
    if (orden === "chats" || orden === "chat") return await chatsDeAca(m, client, args.slice(1));
    if (orden === "verbose") return await verboseDeAca(m, client, args.slice(1));
    if (orden === "devmode") return await devmodeDeAca(m, client, args.slice(1));
    return await client.sendText(m.chat, textoEstado(), m);
  } catch (e) {
    console.error("[colmena] ERROR:", e);
    return client.sendText(m.chat, "🐝 Algo falló con la colmena. Mirá el log.", m);
  }
};

export default plugin;
