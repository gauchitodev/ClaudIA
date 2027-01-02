import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { crearCargador, crearDespachador, crearRegistro } from "../index.js";

// The loader, with a folder of plugins of its own.

// A folder with its plugins, a loader over it, and what it said, kept off the console.
function carpetaCon(t, archivos) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "core-plugins-"));
  const escribir = (archivo, contenido) => fs.writeFileSync(path.join(dir, archivo), contenido);
  escribir("package.json", JSON.stringify({ type: "module" }));
  for (const [archivo, contenido] of Object.entries(archivos)) escribir(archivo, contenido);
  const registro = crearRegistro();
  const dicho = [];
  const [log, error] = [console.log, console.error];
  console.log = console.error = (...partes) => dicho.push(partes.join(" "));
  t.after(() => {
    Object.assign(console, { log, error });
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return { dir, escribir, registro, dicho, cargador: crearCargador({ registro }) };
}
const version = (n) => `export default { cmd: ["uno"], version: ${n} };`;

test("cargador: cada plugin de la carpeta, y uno roto no se lleva a los demás", async (t) => {
  const { dir, registro, dicho, cargador } = carpetaCon(t, { "uno.js": version(1), "roto.js": `export default { cmd: [;`, "nota.txt": "no es un plugin" });
  await cargador.loadPlugins(dir);
  assert.deepEqual(Object.keys(registro.plugins), ["uno"]);
  assert.deepEqual(dicho.length, 1);
  assert.match(dicho[0], /roto\.js/);
});

test("cargador: un archivo guardado a medias deja andando la versión que andaba, y uno borrado se va", async (t) => {
  const { dir, escribir, registro, cargador } = carpetaCon(t, { "uno.js": version(1) });
  await cargador.loadPlugins(dir);
  for (const [contenido, queda] of [[`export default { cmd: ["uno" ;`, 1], ["", 1], [version(2), 2]]) {
    escribir("uno.js", contenido);
    await cargador.recargarPlugin("uno.js", "change", dir);
    assert.equal(registro.plugins.uno.version, queda);
  }
  fs.rmSync(path.join(dir, "uno.js"));
  await cargador.recargarPlugin("uno.js", "rename", dir);
  assert.deepEqual(registro.plugins, {});
});

// Its file imported again is a new module, with its variables starting over: what a plugin declares goes on.
test("cargador: al recargar un plugin sigue lo que declaró guardar, y sus variables empiezan de nuevo", async (t) => {
  const contador = (dice) => `let suelta = 0;
export default { cmd: ["cuenta"], estado: () => ({ veces: 0 }), run: async (m, { client, estado }) => client.sendText(m.chat, "${dice} " + ++estado.veces + " " + ++suelta) };`;
  const { dir, escribir, registro, cargador } = carpetaCon(t, { "cuenta.js": contador("van") });
  const dichos = [];
  const atender = crearDespachador({ registro });
  const contar = () => atender({ sendText: async (chat, texto) => void dichos.push(texto) }, { chat: "sala", sender: "ana", text: ".cuenta" });
  await cargador.loadPlugins(dir);
  await contar();
  await contar();
  escribir("cuenta.js", contador("ya van"));
  await cargador.recargarPlugin("cuenta.js", "change", dir);
  await contar();
  // Some editors save by taking the file away and putting another in its place.
  fs.rmSync(path.join(dir, "cuenta.js"));
  await cargador.recargarPlugin("cuenta.js", "rename", dir);
  await contar();
  escribir("cuenta.js", contador("otra vez:"));
  await cargador.recargarPlugin("cuenta.js", "rename", dir);
  await contar();
  assert.deepEqual(dichos, ["van 1 1", "van 2 2", "ya van 3 1", "otra vez: 4 1"]);
});

// The folder's real watch (fs.watch), with a short wait.
test("cargador: al guardar un plugin lo carga de nuevo; si llegó código nuevo por git, espera al reinicio", async (t) => {
  const { dir, escribir, registro, dicho, cargador } = carpetaCon(t, { "uno.js": version(1) });
  let commit = "a".repeat(40);
  let terminar;
  cargador._dep.commit = async () => commit;
  cargador._dep.programar = (hacer) => setTimeout(() => Promise.resolve(hacer()).then(() => terminar?.()), 50);
  const guardar = async (contenido) => {
    const listo = new Promise((resolve) => (terminar = resolve));
    escribir("uno.js", contenido);
    await listo;
  };
  await cargador.loadPlugins(dir);
  const vigia = cargador.watchPlugins(dir);
  t.after(() => vigia.close());
  await guardar(version(2));
  assert.equal(registro.plugins.uno.version, 2);
  commit = "b".repeat(40);
  await guardar(version(3));
  assert.equal(registro.plugins.uno.version, 2, "el código nuevo entra entero, al reiniciar");
  assert.match(dicho.at(-1), /Llegó código nuevo \(aaaaaaa → bbbbbbb\)/);
});
