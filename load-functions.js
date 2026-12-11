import { existsSync, mkdirSync, readdirSync, watch } from "fs";
import { writeFile } from "fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { cargados } from "./lib/plugins-cargados.js";

const ejecutar = promisify(execFile);

// git, the folder's watch and the timers, here so the tests can swap them.
export const _dep = {
  // The commit the checkout is at; null without git (not installed, or a copy that isn't a clone).
  commit: async () => {
    try {
      return String((await ejecutar("git", ["rev-parse", "HEAD"], { timeout: 10000 })).stdout).trim() || null;
    } catch {
      return null;
    }
  },
  vigilar: (carpeta, alCambiar) => watch(carpeta, { recursive: true }, alCambiar),
  programar: (hacer, ms) => setTimeout(hacer, ms),
  cancelar: (id) => clearTimeout(id),
};

// yt-dlp: the binary is downloaded to ./bin (git-ignored) if missing.
// It used to live in node_modules/gs, and every npm ci wiped it.
const BIN = "./bin";
export const RUTA_YT_DLP = `${BIN}/${process.platform === "win32" ? "yt-dlp.exe" : "yt-dlp"}`;

export async function installYtDlp() {
  if (existsSync(RUTA_YT_DLP)) return;
  mkdirSync(BIN, { recursive: true });
  const url = `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${process.platform === "win32" ? "yt-dlp.exe" : "yt-dlp"}`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(120_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status} al bajar yt-dlp`);
    await writeFile(RUTA_YT_DLP, Buffer.from(await res.arrayBuffer()), { mode: 0o755 });
    console.log(`⬇️ yt-dlp descargado en ${RUTA_YT_DLP}`);
  } catch (e) {
    console.error("Error con instalacion de Youtube", e);
  }
}

// The commit the plugins were loaded from, for watchPlugins: null without git.
let commitAlCargar = null;

// Every plugin of the folder, into lib/plugins-cargados.js, from scratch. The folder as recargarPlugin takes it: the
// bot's own, or a whole path (the tests).
export async function loadPlugins(carpeta = "./plugins/") {
  cargados.plugins = {};
  commitAlCargar = await _dep.commit();
  const pluginFiles = readdirSync(carpeta).filter((file) => file.endsWith(".js"));

  for (const file of pluginFiles) {
    try {
      const module = await import(`${carpeta}${file}`);
      const plugin = module.default || module;
      const pluginName = file.replace(".js", "");
      cargados.plugins[pluginName] = plugin;
    } catch (error) {
      console.error(`❌ Error al cargar el plugin ${file}:`, error);
    }
  }
}

// The order handle-message.js runs the hooks (plugin.before) in. The moderation ones (plugin.moderacion: the
// anti-links, the blacklist, the mass mentions) go first, so what they delete reaches no other hook (handle-message.js
// skips the rest for it, all but the short-term memory); right after them,
// what has to see each message as soon as it's known to stay (plugin.trasModeracion: Claudia's short-term memory, so a
// message gets there in the order it came and not after the sends of the hooks before it); then the games played with
// plain messages (plugin.jugadas: the tic-tac-toe, the 4 en línea, the hangman), which take their moves and mark them
// (m.respuestaDeJuego) before any other game sees them: one message, one game. Claudia's chat (plugin.alFinal) goes
// last, so she knows what was deleted and what a game took as an answer. The rest keep the order they were loaded
// in, which hot reloading changes. It used to be the folder's alphabetical order alone: a trivia answer that named
// Claudia waited for her to think and type while a later one took the prize, a blacklisted person got her answer
// before being removed, #vendo published a post the anti-link had just deleted, and a "7" was a column of the 4 en
// línea and an answer to the trivia at once.
export function hooksEnOrden(plugins) {
  const hooks = Object.values(plugins || {}).filter((plugin) => typeof plugin?.before === "function");
  const moderacion = hooks.filter((plugin) => plugin.moderacion);
  const trasModeracion = hooks.filter((plugin) => plugin.trasModeracion && !moderacion.includes(plugin));
  const tomados = new Set([...moderacion, ...trasModeracion]);
  const jugadas = hooks.filter((plugin) => plugin.jugadas && !tomados.has(plugin));
  for (const plugin of jugadas) tomados.add(plugin);
  const alFinal = hooks.filter((plugin) => plugin.alFinal && !tomados.has(plugin));
  for (const plugin of alFinal) tomados.add(plugin);
  const resto = hooks.filter((plugin) => !tomados.has(plugin));
  return [...moderacion, ...trasModeracion, ...jugadas, ...resto, ...alFinal];
}

// The plugins again as their files change, without restarting the bot (main.js starts this once). A save, and git
// writing a file, bring several events: they're gathered until the folder stays quiet for RECARGA.ESPERA_MS, and each
// file is loaded once (the same failure used to come three times in a row).
// Not when the code came with git (.actualizar, a hive's update, a git pull by hand): a plugin is loaded again, but not
// what it imports, since lib/ and the rest stay as they were loaded (ES modules are kept), so the new plugin ran on the
// old lib/, and one that asked lib/ for something new didn't load: «does not provide an export named 'barrerSalas'»,
// updating to 3.25 on 2026-12-11. With a commit other than the one the plugins were loaded from, nothing is loaded
// until the restart that comes with the update (by hand, the README's), and it says so once. A file edited by hand,
// with no new commit, still loads as before.
export const RECARGA = { ESPERA_MS: 2000 };
const corto = (commit) => String(commit).slice(0, 7);

export function watchPlugins(carpeta = "./plugins/") {
  // Each file changed, with its event: "rename" once one says so, which is what tells a new plugin from a saved one.
  const cambiados = new Map();
  let espera = null;
  // One batch after another, never two at once over the same plugins.
  let cola = Promise.resolve();
  // The new commit already told about.
  let avisado = null;
  const recargar = async (lote) => {
    const ahora = commitAlCargar && (await _dep.commit());
    if (ahora && ahora !== commitAlCargar) {
      if (avisado !== ahora) {
        avisado = ahora;
        console.log(`🔄 Llegó código nuevo (${corto(commitAlCargar)} → ${corto(ahora)}): no recargo los plugins de a uno, que mezclarían código nuevo y viejo. Se cargan todos al reiniciar.`);
      }
      return;
    }
    for (const [filename, eventType] of lote) await recargarPlugin(filename, eventType, carpeta);
  };
  return _dep.vigilar(carpeta, (eventType, filename) => {
    if (!filename || !filename.endsWith(".js")) return;
    cambiados.set(filename, cambiados.get(filename) === "rename" ? "rename" : eventType);
    if (espera) _dep.cancelar(espera);
    espera = _dep.programar(() => {
      espera = null;
      const lote = [...cambiados];
      cambiados.clear();
      cola = cola.then(() => recargar(lote)).catch((e) => console.error("❌ Error al recargar los plugins:", e));
      return cola;
    }, RECARGA.ESPERA_MS);
  });
}

// One plugin again, after its file changed. The version that works stays until the new one loads, so a file saved
// halfway, or with a typo, doesn't leave the command missing. Each reload imports a URL of its own: one already loaded
// comes back from the cache as it was then, and a save can bring two events in the same millisecond.
let recargas = 0;
export async function recargarPlugin(filename, eventType, carpeta = "./plugins/") {
  const pluginName = filename.replace(".js", "");
  const pluginPath = `${carpeta}${filename}`;

  if (!existsSync(pluginPath)) {
    delete cargados.plugins[pluginName];
    console.log(`🗑️ Plugin eliminado: ${filename}`);
    return;
  }

  const isNewPlugin = !(pluginName in cargados.plugins);
  try {
    const module = await import(`${pluginPath}?update=${Date.now()}-${++recargas}`);
    // A file caught empty while it's being written loads without errors, and without a plugin.
    if (!module.default) throw new Error("el archivo no exporta ningún plugin (¿se estaba guardando?)");
    cargados.plugins[pluginName] = module.default;

    if (eventType === "rename" && isNewPlugin) {
      console.log(`✅ Plugin añadido: ${filename}`);
    } else if (!isNewPlugin) {
      console.log(`♻️ Plugin actualizado: ${filename}`);
    }
  } catch (error) {
    console.error(`❌ Error al recargar el plugin ${filename}${isNewPlugin ? "" : " (sigue andando la versión anterior)"}:`, error);
  }
}
