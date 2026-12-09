// .actualizar (plugins/owner-actualizar.js): an owner updates the bot from WhatsApp, the same update the hive's operator
// can ask for (lib/colmena-pedidos.js): the code its branch follows, only as a clean fast-forward and with nothing
// changed by hand, and first its packages when they change, installed apart. It takes its turn with the hive's
// actions, so the two never run git over the checkout at once.
//
// Then the bot restarts, and coming back it says so in the chat .actualizar was typed in. Before going it leaves a
// note on disk: start-process.js relaunches main.js, and nothing in memory makes it across. main.js reads it the first
// time the connection opens (avisarAlArrancar). By private with the owner who gets the notices (lib/avisos.js),
// «Volví» is the notice of the start; anywhere else, that owner also hears that it started, and that it was an update.
import fs from "fs";
import path from "path";
import { configuracion } from "./configuracion.js";
import { conexion } from "./conexion.js";
import { avisarOwner, jidOwner } from "./avisos.js";
import { mismaPersona } from "./identidad.js";
import { commitDelCodigo } from "./colmena.js";
import { actualizarPorElDueno, salirParaReiniciar } from "./colmena-pedidos.js";

export const ACTUALIZAR = {
  // Where the note waits for the process that comes back: with the database, out of git and of tmp/'s cleanup.
  ARCHIVO: "./database/actualizar.json",
  // A note older than this isn't told: by then «Volví» would be news of something else.
  VIGENCIA_MS: 24 * 60 * 60 * 1000,
};

// The clock, the owner's notices and the commit this process loaded, here so the tests can swap them.
export const _dep = {
  ahora: () => Date.now(),
  avisar: (...a) => avisarOwner(...a),
  commit: () => commitDelCodigo(),
};

const corto = (commit) => String(commit).slice(0, 7);

// Whether a chat is where the owner's notices go: by private, with the first owner (lib/avisos.js), under their number
// or the LID the database knows for it. A group is never them.
export function esElDeLosAvisos(m) {
  const owner = jidOwner();
  return Boolean(owner) && mismaPersona(m.chat, owner);
}

// The note for the way back, on disk before the bot goes. Whether it was written: without it, «Volví» isn't promised.
function anotarLaVuelta(nota) {
  try {
    fs.mkdirSync(path.dirname(ACTUALIZAR.ARCHIVO), { recursive: true });
    fs.writeFileSync(ACTUALIZAR.ARCHIVO, `${JSON.stringify({ ...nota, momento: _dep.ahora() })}\n`, { mode: 0o600 });
    return true;
  } catch (e) {
    console.error("[actualizar] no pude anotar el aviso de la vuelta:", e.message);
    return false;
  }
}

// The note the process before left, taken off the disk so it's told once: null when there's none, it can't be read or
// it's too old.
function tomarLaVuelta() {
  let nota = null;
  try {
    nota = JSON.parse(fs.readFileSync(ACTUALIZAR.ARCHIVO, "utf8"));
  } catch {
    // None, or half written: there's nothing to tell.
  }
  try {
    fs.rmSync(ACTUALIZAR.ARCHIVO, { force: true });
  } catch (e) {
    console.error("[actualizar] no pude borrar el aviso de la vuelta:", e.message);
  }
  const edad = _dep.ahora() - nota?.momento;
  return typeof nota?.chat === "string" && nota.chat && edad < ACTUALIZAR.VIGENCIA_MS ? nota : null;
}

// .actualizar, typed in m's chat by an owner: the update, and what came of it said there. One that brought code leaves
// the note for the way back, says so, and restarts the bot.
export async function actualizarDesde(m, client) {
  m.react?.("⏳")?.catch?.(() => {});
  const alInstalar = () => client.sendText(m.chat, "📦 La actualización trae paquetes nuevos: los instalo primero (npm ci), y eso puede tardar unos minutos.", m);
  const r = await actualizarPorElDueno({ alInstalar });
  if (!r.ok) return client.sendText(m.chat, `❌ No pude actualizarme:\n${r.texto}`, m);
  if (!r.reiniciar) return client.sendText(m.chat, `✅ ${r.texto}`, m);
  const anotada = anotarLaVuelta({ chat: m.chat, avisos: esElDeLosAvisos(m), antes: r.antes, nuevo: r.nuevo });
  try {
    await client.sendText(m.chat, `🔄 ${r.hecho}. Me reinicio ahora${anotada ? " y te aviso acá cuando vuelva" : ""}.`, m);
  } catch (e) {
    console.error("[actualizar] no pude contestar:", e.message);
  }
  console.log(`🔄 Me reinicio: me actualicé con .actualizar (${corto(r.antes)} → ${corto(r.nuevo)}).`);
  await salirParaReiniciar();
}

// main.js, the first time the connection opens in a process: to the owner, that the bot started; after .actualizar,
// «Volví» where it was typed, and to the owner too unless that was their notices' chat and it got there.
export async function avisarAlArrancar(client = conexion.client) {
  const version = `${configuracion.botVersion}, Node ${process.version}`;
  const nota = tomarLaVuelta();
  if (!nota) return _dep.avisar(`Arranqué (${version}). Si no me reiniciaste vos, me reinicié sola.`, "arranque");
  const commit = await _dep.commit();
  let dicho = false;
  try {
    await client.sendMessage(nota.chat, { text: `✅ Volví: estoy en ${configuracion.botVersion}${commit ? ` (${corto(commit)})` : ""}.` });
    dicho = true;
  } catch (e) {
    console.error("[actualizar] no pude avisar que volví:", e.message);
  }
  if (dicho && nota.avisos === true) return true;
  const de = nota.antes && nota.nuevo ? ` de ${corto(nota.antes)} a ${corto(nota.nuevo)}` : "";
  return _dep.avisar(`Arranqué (${version}), después de actualizarme${de} con .actualizar.`, "arranque");
}
