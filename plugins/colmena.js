import { conectar, salir, latir, estadoDeLaColmena, nombreDelServidor } from "../lib/colmena.js";
import { limpiarPalabra } from "../lib/comandos.js";
import { duracion } from "../lib/tiempo.js";

// .colmena: this install and the hive (lib/colmena.js), a server that keeps the list of installs and how each one is
// doing. Only an owner: connecting sends the bot's state to a server someone else keeps, and that's the owner's call.
// .colmena conectar CÓDIGO connects it, in private alone (a code said in a group is a code the group has), .colmena
// shows how it's going, and .colmena salir takes it out and forgets its credentials.
const plugin = {};
plugin.cmd = ["colmena"];
plugin.onlyOwner = true;

const QUE_MANDA = "lo que muestra .estado y en qué versión del código estoy; nada de los grupos ni de la gente";
const fechaCorta = (ms) => new Date(ms).toLocaleDateString("es-UY", { day: "numeric", month: "numeric" });
// What travels to an http address isn't encrypted: fine inside a private network, and worth saying anywhere else.
const sinCifrar = (servidor) => (/^http:/i.test(servidor) ? "\n⚠️ Esa dirección es http: lo que le mando viaja sin cifrar." : "");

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
    return `🐝 Conectada a ${colmena} como «${e.alta.nombre}», desde el ${fechaCorta(e.alta.desde)}.\n${lineaDelUltimo(e)}\nLe mando ${QUE_MANDA}.\nPara salir: .colmena salir${sinCifrar(e.servidor)}`;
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

plugin.run = async (m, { client, args = [] }) => {
  try {
    const orden = limpiarPalabra(args[0]);
    if (orden === "conectar") return await conectarAca(m, client, args.slice(1));
    if (orden === "salir") return await salirDeAca(m, client);
    return await client.sendText(m.chat, textoEstado(), m);
  } catch (e) {
    console.error("[colmena] ERROR:", e);
    return client.sendText(m.chat, "🐝 Algo falló con la colmena. Mirá el log.", m);
  }
};

export default plugin;
