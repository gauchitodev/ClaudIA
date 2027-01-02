import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { crearCargador, crearDespachador, crearMenu, crearRegistro, temasDelMenu } from "../index.js";

// The menu, put together out of what each plugin says of its own commands (plugin.menu).

// What a menu shows: its topics, each with its lines as text.
const deTemas = (plugins, opciones) => temasDelMenu(plugins, opciones).map(({ titulo, renglones }) => [titulo, ...renglones.map(({ texto }) => texto)]);
const nombres = (plugins, opciones) => temasDelMenu(plugins, opciones).flatMap(({ renglones }) => renglones.map(({ nombre }) => nombre));
const con = (uso, extra = {}) => ({ menu: { tema: "juegos", uso: `.${uso}`, ...extra } });

test("menú: cada renglón, con cómo se usa, su emoji y qué hace, y con el prefijo con que lo pidieron", () => {
  const plugins = {
    dado: { cmd: ["dado"], menu: { tema: "juegos", uso: ".dado [caras]", emoji: "🎲", hace: "Tira un dado; .dado 20, de veinte." } },
    fotos: { cmd: ["unavez", "uv"], menu: [{ tema: "grupo", uso: ".únavez / .uv on|off", hace: (prefijo) => `Con ${prefijo}uv off vuelven.` }, { tema: "grupo", uso: ".18 on|off", emoji: "🔞" }] },
    quejas: { before() {}, menu: { tema: "grupo", uso: "#queja", emoji: "😤", hace: "Anota tu queja." } },
    callado: { cmd: ["callado"] },
  };
  assert.deepEqual(deTemas(plugins), [
    ["Juegos", "▸ .dado [caras] 🎲 – `Tira un dado; .dado 20, de veinte.`"],
    ["Grupo", "▸ .únavez / .uv on|off – `Con .uv off vuelven.`", "▸ .18 on|off 🔞", "▸ #queja 😤 – `Anota tu queja.`"],
  ]);
  // Any prefix, as it is, the one a replacement would read as something else too.
  for (const prefijo of ["/", "$&"]) {
    assert.deepEqual(deTemas(plugins, { prefijo }), [
      ["Juegos", `▸ ${prefijo}dado [caras] 🎲 – \`Tira un dado; .dado 20, de veinte.\``],
      ["Grupo", `▸ ${prefijo}únavez / ${prefijo}uv on|off – \`Con ${prefijo}uv off vuelven.\``, `▸ ${prefijo}18 on|off 🔞`, "▸ #queja 😤 – `Anota tu queja.`"],
    ]);
  }
  // Each line says which command it's about, as the dispatcher has it, and whose it is; and the bot's own, untouched.
  const [juegos, grupo] = temasDelMenu({ ...plugins, dado: { ...plugins.dado, menu: { ...plugins.dado.menu, alias: ["cubo"] } } });
  assert.deepEqual([juegos.renglones[0].comando, juegos.renglones[0].plugin.cmd, juegos.renglones[0].alias], ["dado", ["dado"], ["cubo"]]);
  assert.deepEqual(grupo.renglones.map(({ comando, nombre }) => [comando, nombre]), [["unavez", "unavez"], ["18", "18"], [null, "#queja"]]);
});

test("menú: los temas, en el orden del bot, con su nota; uno que no dijo sale al final y uno sin renglones no sale", () => {
  const temas = [
    { clave: "grupo", titulo: "El grupo", para: "admins", nota: (prefijo) => `Con ${prefijo}on y ${prefijo}off.` },
    { clave: "vacio", titulo: "Nada" },
    { clave: "juegos", nota: "Para pasar el rato." },
  ];
  const plugins = { otro: { menu: { tema: "ética", uso: ".otro" } }, suelto: { menu: { uso: ".suelto" } }, ttt: con("ttt"), cerrar: { menu: { tema: "grupo", uso: ".cerrar" } } };
  assert.deepEqual(
    temasDelMenu(plugins, { temas, prefijo: "/" }).map(({ clave, titulo, nota, para }) => [clave, titulo, nota, para]),
    [
      ["grupo", "El grupo", "Con /on y /off.", "admins"],
      ["juegos", "Juegos", "Para pasar el rato.", undefined],
      ["ética", "Ética", "", undefined],
      ["comandos", "Comandos", "", undefined],
    ],
  );
  assert.deepEqual(temasDelMenu({}, { temas }), []);
});

test("menú: los que tienen lugar van primero, los demás al final, y cada uno con los que dicen ir tras él", () => {
  const juegos = (...orden) => ({ temas: [{ clave: "juegos", orden }] });
  const abc = { a: con("a"), b: con("b"), c: con("c") };
  assert.deepEqual(nombres(abc, juegos("c", "a")), ["c", "a", "b"]);
  // A new one says its place from its own file, next to one that has it, to another new one, or to one that doesn't.
  assert.deepEqual(nombres({ nuevo: con("nuevo", { tras: "c" }), otro: con("otro", { tras: "nuevo" }), ...abc, ultimo: con("ultimo", { tras: "b" }) }, juegos("c", "a")), ["c", "nuevo", "otro", "a", "b", "ultimo"]);
  assert.deepEqual(nombres({ uno: con("uno", { tras: "c" }), dos: con("dos", { tras: "c" }), ...abc }, juegos("c", "a")), ["c", "uno", "dos", "a", "b"], "dos tras el mismo, como se cargaron");
  // The one it goes after may be gone, be in another topic, or go after it in turn: it still comes out, once.
  const { c, ...sinC } = abc;
  assert.ok(c);
  assert.deepEqual(nombres({ nuevo: con("nuevo", { tras: "c" }), ...sinC }, juegos("c", "a")), ["a", "nuevo", "b"]);
  assert.deepEqual(nombres({ nuevo: { menu: { tema: "grupo", uso: ".nuevo", tras: "c" } }, ...abc }, juegos("c", "a")), ["c", "a", "b", "nuevo"]);
  assert.deepEqual(nombres({ x: con("x", { tras: "y" }), y: con("y", { tras: "x" }), ...abc }, juegos("c", "a")), ["c", "a", "b", "x", "y"]);
});

test("menú: un plugin con un renglón que no se entiende queda afuera él solo, y lo dice", () => {
  const dicho = [];
  const error = console.error;
  console.error = (...partes) => void dicho.push(partes.join(" "));
  try {
    const falla = () => {
      throw new Error("sin datos");
    };
    assert.deepEqual(nombres({ sinUso: { menu: { tema: "juegos", hace: "Algo." } }, roto: con("roto", { hace: falla }), bien: con("bien") }), ["bien"]);
  } finally {
    console.error = error;
  }
  assert.equal(dicho.length, 2);
  assert.match(dicho[0], /plugin sinUso/);
  assert.match(dicho[1], /plugin roto.*sin datos/);
});

// The one a bot takes ready-made, run by its dispatcher.
function bot({ plugins = {}, quien = {}, ...opciones } = {}) {
  const registro = Object.assign(crearRegistro(), { plugins });
  registro.plugins.menu = crearMenu({ registro, ...opciones });
  const dicho = [];
  const client = { sendText: async (chat, texto) => void dicho.push(texto) };
  const atender = crearDespachador({ registro, quienEs: () => quien });
  return async (text, extra = {}) => {
    dicho.length = 0;
    await atender(client, { chat: "sala", sender: "ana", isGroup: true, text, ...extra });
    return dicho.join("\n");
  };
}

test(".menu del core: todo, o el tema que le piden, escrito como sea", async () => {
  const plugins = { dado: con("dado", { emoji: "🎲", hace: "Tira un dado." }), clima: { menu: { tema: "útiles", uso: ".clima <ciudad>", hace: "El clima." } } };
  const decir = bot({ plugins, titulo: "🤖 *Mi bot*", temas: [{ clave: "útiles", titulo: "Cosas útiles", emoji: "🧰", nota: "De a una." }] });
  const utiles = "🧰 *Cosas útiles*\nDe a una.\n▸ .clima <ciudad> – `El clima.`";
  const juegos = "*Juegos*\n▸ .dado 🎲 – `Tira un dado.`";
  assert.equal(await decir(".menu"), `🤖 *Mi bot*\n\n${utiles}\n\n${juegos}`);
  assert.equal(await decir(".ayuda juegos"), `🤖 *Mi bot*\n\n${juegos}`);
  assert.equal(await decir("/menú ÚTILES!"), `🤖 *Mi bot*\n\n${utiles.replace(".clima", "/clima")}`);
  assert.equal(await decir(".menu recetas"), "Ese tema no lo tengo. Los que hay: útiles, juegos.");
  // With nothing said, its own title, and another name to answer to.
  assert.equal(await bot({ plugins: { dado: plugins.dado }, cmd: ["comandos"] })(".comandos"), "📖 *Menú*\n\n*Juegos*\n▸ .dado 🎲 – `Tira un dado.`");
  assert.equal(await bot()(".menu"), "Todavía no hay nada en el menú.");
  assert.throws(() => crearMenu({ registro: crearRegistro(), tema: [] }), /crearMenu no conoce «tema»/);
});

// What it shows to each one is what the dispatcher lets them run: by the same roles, whatever they have.
test(".menu del core: a cada uno, lo que el despachador le deja correr", async () => {
  const banderas = ["onlyOwner", "onlyAdmin", "onlyMod"];
  const correrX = (bandera) => ({ cmd: ["x"], [bandera]: true, menu: { uso: ".x" }, run: async (m, { client }) => client.sendText(m.chat, "corrió") });
  for (const bandera of [...banderas, "libre"]) {
    for (let roles = 0; roles < 8; roles++) {
      const quien = { isOwner: Boolean(roles & 1), isAdmin: Boolean(roles & 2), isMod: Boolean(roles & 4) };
      const decir = bot({ plugins: { x: correrX(bandera) }, quien });
      const corre = (await decir(".x")) === "corrió";
      // Its topic goes with it: with nothing else in it, not even the title.
      assert.equal(await decir(".menu"), corre ? "📖 *Menú*\n\n*Comandos*\n▸ .x" : "Todavía no hay nada en el menú.", `${bandera} ${JSON.stringify(quien)}`);
    }
  }
  // The group's are told in private too, where they don't run.
  const deGrupo = bot({ plugins: { cerrar: { cmd: ["cerrar"], onlyGroup: true, menu: { uso: ".cerrar" }, run() {} } } });
  assert.match(await deGrupo(".menu", { isGroup: false }), /▸ \.cerrar/);
});

// Without touching anything but the plugin's file: the folder's loader, and the menu asked for after each change.
test("menú: un plugin nuevo entra con su archivo, uno cambiado dice lo nuevo y uno que no carga, o se borró, no está", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "core-menu-"));
  const [log, error] = [console.log, console.error];
  console.log = console.error = () => {};
  t.after(() => {
    Object.assign(console, { log, error });
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const escribir = (archivo, contenido) => fs.writeFileSync(path.join(dir, archivo), contenido);
  const plugin = (nombre, hace) => `export default { cmd: ["${nombre}"], menu: { tema: "juegos", uso: ".${nombre}", hace: "${hace}" } };`;
  escribir("package.json", JSON.stringify({ type: "module" }));
  escribir("dado.js", plugin("dado", "Tira un dado."));
  escribir("roto.js", `${plugin("roto", "No carga.")}\nimport "./no-esta.js";`);
  const registro = crearRegistro();
  const { loadPlugins, recargarPlugin } = crearCargador({ registro });
  const menu = () => deTemas(registro.plugins);
  await loadPlugins(dir);
  assert.deepEqual(menu(), [["Juegos", "▸ .dado – `Tira un dado.`"]]);
  escribir("moneda.js", plugin("moneda", "Cara o cruz."));
  await recargarPlugin("moneda.js", "rename", dir);
  escribir("dado.js", plugin("dado", "Tira dos."));
  await recargarPlugin("dado.js", "change", dir);
  assert.deepEqual(menu(), [["Juegos", "▸ .dado – `Tira dos.`", "▸ .moneda – `Cara o cruz.`"]]);
  for (const archivo of ["dado.js", "moneda.js"]) {
    fs.rmSync(path.join(dir, archivo));
    await recargarPlugin(archivo, "rename", dir);
  }
  assert.deepEqual(menu(), []);
});
