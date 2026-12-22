import fs from "fs";
import path from "path";

// Whether the packages installed are the ones package-lock.json asks for. Code brought without npm ci keeps the packages
// it had: on 2026-12-10 an install ran code from after 3.21 with the Baileys of before (7.0.0-rc14), which doesn't ack
// the <status> stanza the code no longer acked itself, and WhatsApp closed its connection every 50 minutes. Neither
// update installed them: both look at whether the lock changes, and it already asked for 7.0.1. Now the bot says so as
// it starts, in the log (main.js) and to the owner (lib/actualizar.js), and an update installs them, new code or not
// (lib/colmena-pedidos.js). When it can't even start, for want of one, start-process.js says it.
// Only Node's own modules: start-process.js loads this, and it has to run with no package installed.
//
// Each package the lock puts in a node_modules, by the version its own package.json says. Not the dev ones (eslint and
// the like): the bot doesn't load them, and an install may leave them out. Nor an optional or a peer one that isn't
// there: sharp's binaries for other systems, which npm ci doesn't install either.

// The version a package in place says it is: null when it isn't there, or its package.json can't be read.
async function versionInstalada(lugar) {
  try {
    return JSON.parse(await fs.promises.readFile(path.join(lugar, "package.json"), "utf8")).version ?? null;
  } catch {
    return null;
  }
}

// The ones that aren't what the lock asks for, [{ nombre, instalado, pide }] (instalado null: it isn't there), the bot's
// own dependencies first. null when the lock can't be read, or has no list of packages (npm's of before version 7):
// there's no telling.
export async function paquetesDesparejos(carpeta = ".") {
  let paquetes;
  try {
    paquetes = JSON.parse(await fs.promises.readFile(path.join(carpeta, "package-lock.json"), "utf8")).packages;
  } catch {
    return null;
  }
  if (!paquetes || typeof paquetes !== "object") return null;
  const propios = new Set(Object.keys(paquetes[""]?.dependencies || {}));
  const revisados = await Promise.all(
    Object.entries(paquetes)
      .filter(([lugar, p]) => lugar.startsWith("node_modules/") && typeof p?.version === "string" && !p.dev)
      .map(async ([lugar, p]) => {
        const instalado = await versionInstalada(path.join(carpeta, lugar));
        if (instalado === p.version || (instalado === null && (p.optional || p.devOptional || p.peer))) return null;
        const nombre = lugar.slice(lugar.lastIndexOf("node_modules/") + "node_modules/".length);
        return { nombre, instalado, pide: p.version, propio: lugar === `node_modules/${nombre}` && propios.has(nombre) };
      }),
  );
  return revisados
    .filter(Boolean)
    .sort((a, b) => b.propio - a.propio || (a.nombre < b.nombre ? -1 : a.nombre > b.nombre ? 1 : 0))
    .map(({ nombre, instalado, pide }) => ({ nombre, instalado, pide }));
}

// Which they are, said: the first few, each with what's installed and what the lock asks for, and how many more. It reads
// the same before installing them and after.
export function cualesNoCoinciden(desparejos, cuantos = 3) {
  const dichos = desparejos.slice(0, cuantos).map(({ nombre, instalado, pide }) => (instalado ? `${nombre} ${instalado} en vez de ${pide}` : `${nombre} ${pide} sin instalar`));
  const resto = desparejos.length - dichos.length;
  if (resto > 0) return `${dichos.join(", ")} y ${resto} más`;
  return dichos.length > 1 ? `${dichos.slice(0, -1).join(", ")} y ${dichos.at(-1)}` : (dichos[0] ?? "");
}

// What the log and the owner are told when they don't match.
export const avisoDePaquetes = (desparejos) =>
  `Mis paquetes no son los que pide package-lock.json: ${cualesNoCoinciden(desparejos)}. Pasa cuando el código se actualiza sin npm ci: con .actualizar los instalo, y a mano es npm ci (README, «Actualizar»).`;

// Termux, and what npm needs there to compile better-sqlite3, which has no binary for Android: without it npm ci stops
// with an error about android_ndk_path (see the README).
export const enTermux = (env = process.env) => process.platform === "android" || /com\.termux/.test(env.PREFIX || "");
export const GYP_DEFINES_DE_TERMUX = "android_ndk_path=''";

// What the terminal is told when they don't match and main.js dies as it starts: the commands that install them, since
// there's no bot to read .actualizar. And that npm ci empties node_modules before it installs, so one that fails leaves
// none: the bot then stops at the first package it imports, which looks like that one alone is missing.
export const avisoDeCaida = (desparejos, carpeta, termux = enTermux()) =>
  [
    `El bot se cae al arrancar, y los paquetes instalados no son los que pide package-lock.json: ${cualesNoCoinciden(desparejos)}. Se instalan con:`,
    "",
    `  cd "${carpeta}"`,
    ...(termux ? [`  export GYP_DEFINES="${GYP_DEFINES_DE_TERMUX}"`] : []),
    "  npm ci",
    "",
    "Cuando termine (en Termux tarda unos minutos), el bot arranca solo en el próximo intento, o con npm start si lo cortaste. Si npm ci da un error, no quedó ninguno instalado: hay que resolver ese error y correrlo de nuevo.",
  ].join("\n");

// Says it in the console when they don't match, as `aviso` puts it. Never throws.
async function revisar(carpeta, aviso) {
  try {
    const desparejos = await paquetesDesparejos(carpeta);
    if (desparejos?.length) console.warn(`⚠️ ${aviso(desparejos)}`);
    return desparejos;
  } catch (e) {
    console.error("[paquetes] no pude revisarlos:", e.message);
    return null;
  }
}

// main.js, as the process starts: said in the log, before WhatsApp, which with other packages may not even connect.
export const revisarAlArrancar = (carpeta = ".") => revisar(carpeta, avisoDePaquetes);

// start-process.js, when main.js died as it started. Its own check doesn't get to say it then: a package its imports
// need stops it before any of its code runs, and one that handle-message.js needs, before the check is done. After the
// fall and not ahead of the launch, because the bot runs without some: those only a plugin uses.
export const revisarTrasCaida = (carpeta) => revisar(carpeta, (desparejos) => avisoDeCaida(desparejos, carpeta));
