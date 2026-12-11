// .actualizar and .reiniciar (plugins/owner-actualizar.js, plugins/owner-reiniciar.js): an owner updates or restarts
// the bot from WhatsApp, as the hive's operator can (lib/colmena-pedidos.js). The update is the hive's own: the code its
// branch follows, only as a clean fast-forward and with nothing changed by hand, and first its packages, installed
// apart, when they change or the installed ones aren't the ones the code asks for (lib/paquetes.js). Both take their
// turn with the hive's actions: two git over the checkout at once never run, and a restart doesn't cut an update in half.
//
// Then the bot restarts, and coming back it says so in the chat it was asked in. Before going it leaves a note on disk:
// start-process.js relaunches main.js, and nothing in memory makes it across. main.js reads it the first time the
// connection opens (avisarAlArrancar). By private with the owner who gets the notices (lib/avisos.js), «Volví» is the
// notice of the start; anywhere else, that owner also hears that it started, and why.
import fs from "fs";
import path from "path";
import { configuracion } from "./configuracion.js";
import { conexion } from "./conexion.js";
import { avisarOwner, jidOwner } from "./avisos.js";
import { mismaPersona } from "./identidad.js";
import { commitDelCodigo } from "./colmena.js";
import { actualizarPorElDueno, reiniciarPorElDueno, salirParaReiniciar } from "./colmena-pedidos.js";
import { paquetesDesparejos, cualesNoCoinciden, avisoDePaquetes } from "./paquetes.js";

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

// The way out, from m's chat: the note for the way back, what was done said there (with «Volví» promised only when the
// note is there), and the restart. `nota` says why; `hecho`, what comes before "Me reinicio ahora".
async function irseYVolver(m, client, nota, hecho, porQue) {
  const anotada = anotarLaVuelta({ ...nota, chat: m.chat, avisos: esElDeLosAvisos(m) });
  try {
    await client.sendText(m.chat, `🔄 ${hecho}Me reinicio ahora${anotada ? " y te aviso acá cuando vuelva" : ""}.`, m);
  } catch (e) {
    console.error("[actualizar] no pude contestar:", e.message);
  }
  console.log(`🔄 Me reinicio: ${porQue}`);
  await salirParaReiniciar();
}

// .actualizar, typed in m's chat by an owner: the update, and what came of it said there. One that brought code, or
// installed the packages the code asks for, restarts the bot.
export async function actualizarDesde(m, client) {
  m.react?.("⏳")?.catch?.(() => {});
  // desparejos: the installed ones that aren't the lock's, when that's why npm runs (lib/colmena-pedidos.js).
  const alInstalar = (desparejos = []) =>
    client.sendText(m.chat, desparejos.length ? `📦 Mis paquetes no son los que pide package-lock.json (${cualesNoCoinciden(desparejos)}): los instalo (npm ci), y eso puede tardar unos minutos.` : "📦 La actualización trae paquetes nuevos: los instalo primero (npm ci), y eso puede tardar unos minutos.", m);
  const r = await actualizarPorElDueno({ alInstalar });
  if (!r.ok) return client.sendText(m.chat, `❌ No pude actualizarme:\n${r.texto}`, m);
  if (!r.reiniciar) return client.sendText(m.chat, `✅ ${r.texto}`, m);
  const porQue = r.antes === r.nuevo ? `instalé mis paquetes con .actualizar (${corto(r.antes)}).` : `me actualicé con .actualizar (${corto(r.antes)} → ${corto(r.nuevo)}).`;
  await irseYVolver(m, client, { por: "actualizar", antes: r.antes, nuevo: r.nuevo }, `${r.hecho}. `, porQue);
}

// .reiniciar, typed in m's chat by an owner: the bot restarts once whatever action a hive is having done is over, and
// says so there when it's back.
export async function reiniciarDesde(m, client) {
  m.react?.("⏳")?.catch?.(() => {});
  const r = await reiniciarPorElDueno();
  if (!r.reiniciar) return client.sendText(m.chat, `🔄 ${r.texto}`, m);
  await irseYVolver(m, client, { por: "reiniciar" }, "", "me lo pidieron con .reiniciar.");
}

// main.js, the first time the connection opens in a process: to the owner, that the bot started; after .actualizar or
// .reiniciar, «Volví» where it was asked, and to the owner too unless that was their notices' chat and it got there.
// Then, if the installed packages aren't the ones the code asks for, the owner hears that too, every start until they
// are (lib/paquetes.js).
export async function avisarAlArrancar(client = conexion.client) {
  const dicho = await avisarElArranque(client);
  const desparejos = await paquetesDesparejos();
  if (desparejos?.length) await _dep.avisar(`⚠️ ${avisoDePaquetes(desparejos)}`, "paquetes");
  return dicho;
}

async function avisarElArranque(client) {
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
  if (nota.por === "reiniciar") return _dep.avisar(`Arranqué (${version}), después de reiniciarme con .reiniciar.`, "arranque");
  // .actualizar's, also from before .reiniciar, when its notes didn't say why. One with no new code installed the
  // packages.
  if (nota.antes && nota.antes === nota.nuevo) return _dep.avisar(`Arranqué (${version}), después de instalar mis paquetes con .actualizar.`, "arranque");
  const de = nota.antes && nota.nuevo ? ` de ${corto(nota.antes)} a ${corto(nota.nuevo)}` : "";
  return _dep.avisar(`Arranqué (${version}), después de actualizarme${de} con .actualizar.`, "arranque");
}
