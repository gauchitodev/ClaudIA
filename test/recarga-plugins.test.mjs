import { test, before } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import { fileURLToPath, pathToFileURL } from "url";
import { prepararBase } from "./helpers.mjs";
import { estadoDe } from "../lib/estado-de-plugins.js";
import { cargados } from "../lib/plugins-cargados.js";

// watchPlugins (load-functions.js) loads a plugin again when its file changes, without restarting the bot. It used to
// drop the version that worked before loading the new one: a file saved halfway, or with a typo, took the command away
// until the next restart. Here with a plugin of its own, in a temp folder.

let L, carpeta;
before(async () => {
  await prepararBase("recarga-plugins");
  L = await import("../load-functions.js");
  carpeta = `${path.resolve("plugins-de-prueba")}/`;
  fs.mkdirSync(carpeta);
  // ES modules, like everything under the bot's package.json: without it, an empty file would load as CommonJS.
  fs.writeFileSync(path.join(carpeta, "package.json"), JSON.stringify({ type: "module" }));
  cargados.plugins = {};
});

test("recarga: un plugin que no carga deja andando la versión que andaba", async () => {
  const archivo = path.join(carpeta, "eco.js");
  const errorReal = console.error;
  const logReal = console.log;
  const errores = [];
  console.error = (...partes) => errores.push(partes.join(" "));
  console.log = () => {};
  const guardar = async (contenido, evento = "change") => {
    fs.writeFileSync(archivo, contenido);
    await L.recargarPlugin("eco.js", evento, carpeta);
    return cargados.plugins.eco?.version;
  };
  try {
    assert.equal(await guardar(`export default { cmd: ["eco"], version: 1 };`, "rename"), 1);
    assert.equal(await guardar(`export default { cmd: ["eco"], version: 2 ;`), 1, "guardado a medias, sigue la que andaba");
    assert.match(errores.at(-1), /eco\.js \(sigue andando la versión anterior\)/);
    assert.equal(await guardar(""), 1, "ni vacío, como queda un instante mientras se escribe");
    assert.equal(await guardar(`export default { cmd: ["eco"], version: 3 };`), 3, "y cuando carga bien, la nueva");
    assert.equal(await guardar(`export default { cmd: ["eco"], version: 4 };`), 4, "otra vez enseguida, también");

    fs.rmSync(archivo);
    await L.recargarPlugin("eco.js", "rename", carpeta);
    assert.equal("eco" in cargados.plugins, false, "un archivo borrado se va");
  } finally {
    console.error = errorReal;
    console.log = logReal;
  }
});

// What a plugin keeps in a lib/ module (a challenge in lib/duelos.js, say) outlives the plugin being reloaded: a
// reloaded plugin is a new module, and the lib/ module it imports is the one there was, with what it had. Kept in the
// plugin's own module instead, saving the plugin drops it: every game of it in play, say.
test("recarga: el plugin recargado ve el estado de lib/ que había, con lo que tenía adentro", async () => {
  const D = await import("../lib/duelos.js");
  const archivo = path.join(carpeta, "pendientes.js");
  const logReal = console.log;
  console.log = () => {};
  D.duelos.set("recarga@g.us|b@lid", { chat: "recarga@g.us" });
  try {
    for (const version of [1, 2]) {
      fs.writeFileSync(archivo, `import { duelos } from ${JSON.stringify(new URL("../lib/duelos.js", import.meta.url).href)};\nexport default { cmd: ["pendientes"], version: ${version}, duelos };\n`);
      await L.recargarPlugin("pendientes.js", version === 1 ? "rename" : "change", carpeta);
      assert.equal(cargados.plugins.pendientes?.version, version);
      assert.equal(cargados.plugins.pendientes.duelos, D.duelos, `la versión ${version} ve el mismo registro`);
      assert.ok(cargados.plugins.pendientes.duelos.has("recarga@g.us|b@lid"), "con el desafío que estaba pendiente");
    }
  } finally {
    console.log = logReal;
    D.duelos.delete("recarga@g.us|b@lid");
    fs.rmSync(archivo, { force: true });
    await L.recargarPlugin("pendientes.js", "rename", carpeta);
  }
});

// Or in lib/estado-de-plugins.js, as .antiubicacion's notice keeps who was told when, one notice every so often for
// each person: in a variable of the plugin, saving its file started it over, and the next share brought the notice
// again. The real plugin, loaded as watchPlugins loads it.
test("recarga: el aviso de la ubicación en tiempo real no se repite por recargar el plugin", async () => {
  const plugins = `${path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "plugins")}/`;
  const avisos = [];
  const client = { sendText: async (chat, texto) => (avisos.push(texto), {}) };
  const opciones = { client, isOwner: false, isMod: false, isBotAdmin: true, user: {}, chat: { antiLiveLocation: true, antiDelete: false } };
  const compartir = () => cargados.plugins["_chatbot-events"].before({ isGroup: true, mtype: "liveLocationMessage", chat: "recarga@g.us", sender: "300000000000005@lid", delete: async () => {} }, opciones);
  const logReal = console.log;
  console.log = () => {};
  try {
    await L.recargarPlugin("_chatbot-events.js", "rename", plugins);
    const antes = cargados.plugins["_chatbot-events"];
    await compartir();
    await L.recargarPlugin("_chatbot-events.js", "change", plugins); // the file was saved
    assert.notEqual(cargados.plugins["_chatbot-events"], antes, "es el plugin vuelto a cargar");
    await compartir();
    assert.equal(avisos.length, 1);
  } finally {
    console.log = logReal;
    delete cargados.plugins["_chatbot-events"];
    estadoDe("_chatbot-events", () => new Map()).clear();
  }
});

// And so the anti-flood: what each person sent in the last seconds, and whether they were already told, is in
// lib/antiflood.js. In the plugin's own module, saving its file in the middle of a burst started the count over, and
// whoever had already been told got the notice again in place of the warning.
test("recarga: guardar el plugin del anti-flood en medio de una ráfaga no le reinicia la cuenta", async () => {
  const plugins = `${path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "plugins")}/`;
  const A = await import("../lib/antiflood.js");
  const avisos = [];
  const client = { user: { lid: "200000000000001@lid" }, sendText: async (chat, texto) => (avisos.push(texto), {}) };
  const opciones = { client, participants: [], isOwner: false, isMod: false, isBotAdmin: true, chat: { antiFlood: 1 } };
  let n = 0;
  const escribir = async () => {
    const plugin = cargados.plugins["_antiflood"];
    await plugin.before({ isGroup: true, chat: "recarga-flood@g.us", sender: "300000000000006@lid", senderJid: "", mtype: "conversation", message: { conversation: "hola" }, key: { id: `RECARGA${++n}` }, messageTimestamp: 1_800_000_000 }, opciones);
    await plugin.enCurso;
  };
  const logReal = console.log;
  console.log = () => {};
  A.reiniciarAntiflood();
  try {
    await L.recargarPlugin("_antiflood.js", "rename", plugins);
    const antes = cargados.plugins["_antiflood"];
    for (let i = 0; i < 5; i++) await escribir();
    await L.recargarPlugin("_antiflood.js", "change", plugins); // the file was saved
    assert.notEqual(cargados.plugins["_antiflood"], antes, "es el plugin vuelto a cargar");
    for (let i = 0; i < 2; i++) await escribir();
    assert.deepEqual(avisos, [], "cinco de antes y dos de después son siete");
    await escribir();
    assert.equal(avisos.length, 1, "el octavo, contando los de antes de recargar");
    assert.match(avisos[0], /^🌊 @300000000000006, aflojá un poco: mandaste 8 mensajes en 10 segundos/);
  } finally {
    console.log = logReal;
    delete cargados.plugins["_antiflood"];
    A.reiniciarAntiflood();
  }
});

// watchPlugins: what fs.watch says, gathered. A save brings several events, and git writing a file too: each file is
// loaded once, when the folder has been quiet a while. And with a commit other than the one the plugins were loaded
// from (an update: .actualizar, a hive's, a git pull by hand), nothing is loaded until the restart that comes with it:
// a plugin loaded again runs on the lib/ there was, and one that asks it for something new doesn't load. Updating to
// 3.25, fun-ttt.js said «does not provide an export named 'barrerSalas'», three times. Here with git, the watch and the
// timers swapped (L._dep), each test in a folder of its own.
const COMMIT_DE_ANTES = "6150baa".padEnd(40, "0");
const COMMIT_NUEVO = "c609f83".padEnd(40, "1");
async function vigilada(t, nombre, commits) {
  const dir = `${path.resolve(nombre)}/`;
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ type: "module" }));
  const real = { ...L._dep };
  const [logReal, errorReal, antes] = [console.log, console.error, cargados.plugins];
  const dichos = [];
  const errores = [];
  const esperas = new Map();
  let n = 0;
  let alCambiar = null;
  console.log = (...partes) => dichos.push(partes.join(" "));
  console.error = (...partes) => errores.push(partes.join(" "));
  Object.assign(L._dep, {
    // What git says each time it's asked, the last one from then on: the first is the plugins' load.
    commit: async () => (commits.length > 1 ? commits.shift() : commits[0]),
    vigilar: (carpeta, hacer) => {
      assert.equal(carpeta, dir);
      alCambiar = hacer;
      return { close() {} };
    },
    programar: (hacer, ms) => (esperas.set(++n, { hacer, ms }), n),
    cancelar: (id) => esperas.delete(id),
  });
  t.after(() => {
    Object.assign(L._dep, real);
    console.log = logReal;
    console.error = errorReal;
    cargados.plugins = antes;
  });
  return {
    dir,
    dichos,
    errores,
    esperas,
    escribir: (archivo, contenido) => fs.writeFileSync(path.join(dir, archivo), contenido),
    empezar: async () => {
      await L.loadPlugins(dir);
      L.watchPlugins(dir);
    },
    // What fs.watch says about a file.
    cambio: (archivo, evento = "change") => alCambiar(evento, archivo),
    // The folder stayed quiet: what was waiting runs.
    quieta: async () => {
      const pendientes = [...esperas.values()];
      esperas.clear();
      for (const e of pendientes) await e.hacer();
    },
  };
}

test("recarga: los avisos de un guardado se juntan, y cada archivo se carga una vez, con la carpeta quieta", async (t) => {
  const v = await vigilada(t, "plugins-vigilados", [COMMIT_DE_ANTES]);
  v.escribir("uno.js", `export default { cmd: ["uno"], version: 1 };`);
  await v.empezar();
  assert.equal(cargados.plugins.uno.version, 1);

  v.escribir("uno.js", `export default { cmd: ["uno"], version: 2 };`);
  for (const evento of ["change", "change", "rename"]) v.cambio("uno.js", evento);
  v.cambio("notas.txt");
  assert.deepEqual([...v.esperas.values()].map((e) => e.ms), [L.RECARGA.ESPERA_MS], "una sola espera, desde el último aviso");
  assert.equal(cargados.plugins.uno.version, 1, "nada hasta que la carpeta queda quieta");
  await v.quieta();
  assert.equal(cargados.plugins.uno.version, 2);
  assert.deepEqual(v.dichos, ["♻️ Plugin actualizado: uno.js"], "una vez, no tres");

  // A new one, as an editor writes it: created, then written.
  v.escribir("dos.js", `export default { cmd: ["dos"] };`);
  v.cambio("dos.js", "rename");
  v.cambio("dos.js", "change");
  await v.quieta();
  assert.deepEqual(cargados.plugins.dos?.cmd, ["dos"]);
  assert.deepEqual(v.dichos, ["♻️ Plugin actualizado: uno.js", "✅ Plugin añadido: dos.js"], "y uno.js no otra vez");
  assert.deepEqual(v.errores, []);
});

// git can take its time on a tablet: a batch that comes while the one before waits for it goes after it, and the two
// never load the same plugin at once (an older load finishing last would put the older version back).
test("recarga: una tanda espera a que termine la anterior, aunque esa esté esperando a git", async (t) => {
  const v = await vigilada(t, "plugins-en-fila", [COMMIT_DE_ANTES]);
  v.escribir("cuatro.js", `export default { cmd: ["cuatro"], version: 1 };`);
  await v.empezar();
  let abrir;
  const compuerta = new Promise((resolve) => (abrir = resolve));
  let preguntas = 0;
  L._dep.commit = () => (++preguntas === 1 ? compuerta.then(() => COMMIT_DE_ANTES) : Promise.resolve(COMMIT_DE_ANTES));
  const tanda = (version) => {
    v.escribir("cuatro.js", `export default { cmd: ["cuatro"], version: ${version} };`);
    v.cambio("cuatro.js");
    const [espera] = v.esperas.values();
    v.esperas.clear();
    return espera.hacer();
  };
  try {
    tanda(2);
    const segunda = tanda(3);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(preguntas, 1, "la segunda no arranca mientras la primera espera");
    assert.equal(cargados.plugins.cuatro.version, 1);
    abrir();
    const fin = await Promise.race([segunda.then(() => "terminó"), new Promise((resolve) => setTimeout(resolve, 5000, "colgada").unref())]);
    assert.equal(fin, "terminó");
  } finally {
    abrir();
  }
  assert.equal(preguntas, 2);
  assert.equal(cargados.plugins.cuatro.version, 3);
  assert.deepEqual(v.dichos, ["♻️ Plugin actualizado: cuatro.js", "♻️ Plugin actualizado: cuatro.js"]);
});

test("recarga: con otro commit que el del arranque (una actualización), no carga nada hasta reiniciar, y lo dice una vez", async (t) => {
  const v = await vigilada(t, "plugins-actualizados", [COMMIT_DE_ANTES, COMMIT_NUEVO]);
  // A lib/ of its own and a plugin that uses it, as fun-ttt.js uses lib/ttt.js.
  const lib = path.resolve("lib-vigilada.mjs");
  const desdeLib = JSON.stringify(pathToFileURL(lib).href);
  fs.writeFileSync(lib, `export const tablero = () => "viejo";`);
  v.escribir("ttt.js", `import { tablero } from ${desdeLib};\nexport default { cmd: ["ttt"], tablero };`);
  await v.empezar();
  assert.equal(cargados.plugins.ttt.tablero(), "viejo");

  // The update: the lib/ with something new, the plugin asking for it, and the commit moved.
  fs.writeFileSync(lib, `export const tablero = () => "nuevo";\nexport const barrerSalas = () => {};`);
  v.escribir("ttt.js", `import { tablero, barrerSalas } from ${desdeLib};\nexport default { cmd: ["ttt"], tablero, barrerSalas };`);
  for (let i = 0; i < 3; i++) v.cambio("ttt.js");
  await v.quieta();
  assert.equal(cargados.plugins.ttt.tablero(), "viejo", "sigue el que arrancó, entero");
  assert.deepEqual(v.errores, [], "sin «does not provide an export named 'barrerSalas'»");
  assert.deepEqual(v.dichos, ["🔄 Llegó código nuevo (6150baa → c609f83): no recargo los plugins de a uno, que mezclarían código nuevo y viejo. Se cargan todos al reiniciar."]);

  // More of the same update, a file it deletes included: still nothing, and not said again.
  fs.rmSync(path.join(v.dir, "ttt.js"));
  v.cambio("ttt.js", "rename");
  await v.quieta();
  assert.ok(cargados.plugins.ttt, "ni el borrado se va antes de reiniciar");
  assert.equal(v.dichos.length, 1);
});

test("recarga: sin git al arrancar, cada cambio se carga como antes", async (t) => {
  const v = await vigilada(t, "plugins-sin-git", [null, COMMIT_NUEVO]);
  v.escribir("tres.js", `export default { cmd: ["tres"], version: 1 };`);
  await v.empezar();
  v.escribir("tres.js", `export default { cmd: ["tres"], version: 2 };`);
  v.cambio("tres.js");
  await v.quieta();
  assert.equal(cargados.plugins.tres.version, 2, "sin el commit del arranque no hay con qué comparar");
  assert.deepEqual(v.dichos, ["♻️ Plugin actualizado: tres.js"]);
});

test("consistencia: watchPlugins vigila ./plugins/ entera con fs.watch, y main.js la arranca", () => {
  const fuente = fs.readFileSync(new URL("../load-functions.js", import.meta.url), "utf8");
  assert.match(fuente, /vigilar: \(carpeta, alCambiar\) => watch\(carpeta, \{ recursive: true \}, alCambiar\)/);
  assert.match(fuente, /export function watchPlugins\(carpeta = "\.\/plugins\/"\)/);
  assert.match(fs.readFileSync(new URL("../main.js", import.meta.url), "utf8"), /\n\s+watchPlugins\(\);\n/);
});

// As the bot starts (main.js, loadPlugins): every plugin of the folder goes to lib/plugins-cargados.js, from scratch,
// and one that doesn't load is left out without taking the others with it.
test("loadPlugins carga cada plugin de la carpeta en lib/plugins-cargados.js, desde cero", async () => {
  const otra = `${path.resolve("plugins-al-arrancar")}/`;
  fs.mkdirSync(otra);
  fs.writeFileSync(path.join(otra, "package.json"), JSON.stringify({ type: "module" }));
  fs.writeFileSync(path.join(otra, "uno.js"), `export default { cmd: ["uno"] };`);
  fs.writeFileSync(path.join(otra, "dos.js"), `const plugin = (m) => m;\nplugin.cmd = ["dos"];\nexport default plugin;`);
  fs.writeFileSync(path.join(otra, "roto.js"), `export default { cmd: ["roto"] ;`);
  fs.writeFileSync(path.join(otra, "nota.txt"), "no es un plugin");
  const antes = cargados.plugins;
  const errorReal = console.error;
  const errores = [];
  console.error = (...partes) => errores.push(partes.join(" "));
  try {
    cargados.plugins = { viejo: { cmd: ["viejo"] } };
    await L.loadPlugins(otra);
    assert.deepEqual(Object.keys(cargados.plugins).sort(), ["dos", "uno"]);
    assert.deepEqual([cargados.plugins.uno.cmd, cargados.plugins.dos.cmd], [["uno"], ["dos"]]);
    assert.equal(errores.length, 1);
    assert.match(errores[0], /roto\.js/);
  } finally {
    console.error = errorReal;
    cargados.plugins = antes;
  }
});
