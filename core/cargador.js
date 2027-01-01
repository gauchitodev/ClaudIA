import { existsSync, readdirSync, watch } from "node:fs";
import { execFile } from "node:child_process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

const ejecutar = promisify(execFile);

// How long the folder has to stay quiet before what changed in it is loaded again.
export const RECARGA = { ESPERA_MS: 2000 };

const corto = (commit) => String(commit).slice(0, 7);
// A plugin's file as import() takes it from any module: a relative path would be read from this one's folder.
const direccion = (carpeta, archivo) => pathToFileURL(resolve(carpeta, archivo)).href;

// What loads a bot's plugins from a folder into its registry, and loads one again as its file changes:
// { loadPlugins, watchPlugins, recargarPlugin, _dep }. _dep is git, the folder's watch and the timers, for the tests.
export function crearCargador({ registro }) {
  const _dep = {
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

  // The commit the plugins were loaded from, for watchPlugins: null without git.
  let commitAlCargar = null;

  // Every plugin of the folder, into the registry, from scratch: one that doesn't load is left out without taking the
  // others with it.
  async function loadPlugins(carpeta = "./plugins/") {
    registro.plugins = {};
    commitAlCargar = await _dep.commit();
    for (const file of readdirSync(carpeta).filter((f) => f.endsWith(".js"))) {
      try {
        const module = await import(direccion(carpeta, file));
        registro.plugins[file.replace(".js", "")] = module.default || module;
      } catch (error) {
        console.error(`❌ Error al cargar el plugin ${file}:`, error);
      }
    }
  }

  // The plugins again as their files change, without restarting the bot. A save, and git writing a file, bring several
  // events: they're gathered until the folder stays quiet for RECARGA.ESPERA_MS, and each file is loaded once.
  // Not when the code came with git (an update, a pull by hand): a plugin is loaded again, but not what it imports,
  // since ES modules are kept, so the new plugin would run on the old code. With a commit other than the one the
  // plugins were loaded from, nothing is loaded until the restart that comes with the update, and it says so once. A
  // file edited by hand, with no new commit, still loads.
  function watchPlugins(carpeta = "./plugins/") {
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
  // halfway, or with a typo, doesn't leave the command missing. Each reload imports a URL of its own: one already
  // loaded comes back from the cache as it was then, and a save can bring two events in the same millisecond.
  let recargas = 0;
  async function recargarPlugin(filename, eventType, carpeta = "./plugins/") {
    const pluginName = filename.replace(".js", "");
    if (!existsSync(resolve(carpeta, filename))) {
      delete registro.plugins[pluginName];
      console.log(`🗑️ Plugin eliminado: ${filename}`);
      return;
    }
    const isNewPlugin = !(pluginName in registro.plugins);
    try {
      const module = await import(`${direccion(carpeta, filename)}?update=${Date.now()}-${++recargas}`);
      // A file caught empty while it's being written loads without errors, and without a plugin.
      if (!module.default) throw new Error("el archivo no exporta ningún plugin (¿se estaba guardando?)");
      registro.plugins[pluginName] = module.default;
      if (eventType === "rename" && isNewPlugin) {
        console.log(`✅ Plugin añadido: ${filename}`);
      } else if (!isNewPlugin) {
        console.log(`♻️ Plugin actualizado: ${filename}`);
      }
    } catch (error) {
      console.error(`❌ Error al recargar el plugin ${filename}${isNewPlugin ? "" : " (sigue andando la versión anterior)"}:`, error);
    }
  }

  return { loadPlugins, watchPlugins, recargarPlugin, _dep };
}
