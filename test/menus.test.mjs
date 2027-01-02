import { test, before } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import { fileURLToPath, pathToFileURL } from "url";
import { limpiarNombre } from "../lib/comandos.js";
import { configuracion } from "../lib/configuracion.js";
import { conexion } from "../lib/conexion.js";
import { cargados } from "../lib/plugins-cargados.js";

// What the menus say is written by hand and the plugin.cmd lists change on their own: this keeps them from drifting
// apart. Until now the discipline was manual (the comment in lib/menu-ventas.js), and nothing warned when a menu ended
// up naming a command that no longer exists: the only one who found out was whoever typed it and got "no such command".
//
// Each plugin brings the general menu's lines about its own commands (plugin.menu, core/menu.js), and lib/menu.js has
// the topics they go in. Every command a line names, as how it's used or in what it does, has to really exist.
const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const CARPETA = path.join(RAIZ, "plugins");

// The commands are read from the loaded plugin and not from the file's text: that's what handle-message.js sees, and a
// list built at load time (a getter, a spread) would escape a regex over the source.
const comandos = new Map();
const comandosDe = new Map(); // plugin file -> its commands
const declarados = new Map(); // plugin file -> its commands exactly as declared, for the check on how they're written
const renglones = []; // { archivo, plugin, renglon }: every line of the general menu, as its plugin has it

before(async () => {
  conexion.client = { user: { lid: "999000@lid", id: "59899000000@s.whatsapp.net", jid: "59899000000@s.whatsapp.net" } };
  configuracion.owners = ["59899111222"];

  for (const archivo of fs.readdirSync(CARPETA).filter((f) => f.endsWith(".js"))) {
    const mod = await import(pathToFileURL(path.join(CARPETA, archivo)).href);
    comandosDe.set(archivo, ((mod.default || mod).cmd || []).map((c) => String(c).toLowerCase()));
    declarados.set(archivo, ((mod.default || mod).cmd || []).map(String));
    cargados.plugins[archivo] = mod.default || mod;
    for (const renglon of [(mod.default || mod).menu ?? []].flat()) renglones.push({ archivo, plugin: mod.default || mod, renglon });
    for (const cmd of (mod.default || mod).cmd || []) {
      const nombre = String(cmd).toLowerCase();
      if (!comandos.has(nombre)) comandos.set(nombre, []);
      comandos.get(nombre).push(archivo);
    }
  }
  assert.ok(comandos.size > 100, `se cargaron muy pocos comandos (${comandos.size}): algo falló al importar los plugins`);
});

// A command as a menu writes it: with its dot. It has to come after a space, a · or a parenthesis so a sentence's full
// stop isn't mistaken for one, and what follows has to bring a letter, after the digits if it starts with some
// (.4enlinea), so prices and decimals aren't swallowed ("$ 4.500").
const NOMBRADOS = /(?:^|[\s·(/])\.(\d*[a-záéíóúñ][\wáéíóúñ]*)/g;
const nombradosEn = (texto) => [...texto.matchAll(NOMBRADOS)].map(([, cmd]) => limpiarNombre(cmd));

test("todo comando nombrado en un menú existe en algún plugin", async () => {
  const M = await import("../lib/menu.js");
  const { SECCIONES_VENTAS } = await import("../lib/menu-ventas.js");
  assert.ok(renglones.length > 200, `el menú tiene muy pocos renglones (${renglones.length})`);
  const textos = [
    // By plugin, so what's wrong says where it is.
    ...Object.entries(cargados.plugins).flatMap(([archivo, plugin]) => M.seccionesDelMenu(".", { [archivo]: plugin }).flatMap((s) => s.renglones.map((r) => [`plugins/${archivo}`, r.texto]))),
    ...M.seccionesDelMenu(".").map((s) => [`lib/menu.js, la nota de ${s.clave}`, s.nota]),
    ...SECCIONES_VENTAS.split("\n").map((linea) => ["lib/menu-ventas.js", linea]),
  ];
  const faltan = textos.flatMap(([donde, texto]) => nombradosEn(texto).filter((cmd) => !comandos.has(cmd)).map((cmd) => `${donde} → .${cmd}`));
  assert.deepEqual(faltan, [], `el menú nombra comandos que no existen:\n${faltan.join("\n")}`);
});

// The other way around: a plugin none of whose commands a menu names is found only by whoever is told about it. One
// stays out on purpose: .faggi answers with a text each install sets in config.toml (textofaggi), and where nobody set
// it says it's missing. And a plugin with a line can still keep a command of its own out of sight among a hundred
// aliases: .removepp, .delpoker, .cancelar, the .sortear of several winners, .intendente and the other tops were in no
// menu.
test("todo plugin con comandos tiene alguno nombrado en un menú, y los que hacen algo propio también", async () => {
  const M = await import("../lib/menu.js");
  const { textoMenuVentas } = await import("../lib/menu-ventas.js");
  const textos = [...M.seccionesDelMenu(".").flatMap((s) => [...s.renglones.map((r) => r.texto), s.nota]), textoMenuVentas(true), textoMenuVentas(false)];
  const nombrados = new Set(textos.flatMap(nombradosEn));
  const fuera = [...comandosDe].filter(([, cmds]) => cmds.length && !cmds.some((c) => nombrados.has(c))).map(([archivo]) => archivo);
  assert.deepEqual(fuera, ["faggi.js"]);
  for (const cmd of ["removepp", "delpoker", "cancelar", "sortear3", "intendente", "toplindos", "topparejas"]) assert.ok(nombrados.has(cmd), `.${cmd} no está en ningún menú`);
});

// Claudia's manual is hand-written too, and what it says is what she tells people to type. The changelog (CAMBIOS)
// stays out: it may name commands that were removed since, like .apostar.
test("todo comando que nombra el manual de Claudia existe en algún plugin", async () => {
  const { RESUMEN, MANUAL } = await import("../lib/manual-claudia.js");
  const nombrados = nombradosEn(`${RESUMEN}\n${MANUAL}`);
  assert.ok(nombrados.length > 100, `el manual nombra muy pocos comandos (${nombrados.length}): ¿cambió el formato?`);
  const faltan = [...new Set(nombrados)].filter((cmd) => !comandos.has(cmd)).map((cmd) => `.${cmd}`);
  assert.deepEqual(faltan, [], `el manual de Claudia nombra comandos que no existen: ${faltan.join(", ")}`);
});

// Except the changelog's newest entry: it's what she tells when asked what's new, and it's written against today's
// commands.
test("la última entrada del historial de Claudia nombra solo comandos que existen", async () => {
  const { CAMBIOS } = await import("../lib/manual-claudia.js");
  const [ultima] = CAMBIOS;
  const nombrados = nombradosEn(`${ultima.titulo}\n${ultima.puntos.join("\n")}`);
  const faltan = [...new Set(nombrados)].filter((cmd) => !comandos.has(cmd)).map((cmd) => `.${cmd}`);
  assert.deepEqual(faltan, [], `la ${ultima.version} del historial nombra comandos que no existen: ${faltan.join(", ")}`);
});

// .4enlinea starts with a digit: the checks above have to see it, in the menus and in the manual, and still take no
// price or decimal for a command. lib/menu.js reads the commands a line names with the same shape.
test("los chequeos ven un comando que empieza con un número, y no un precio", async () => {
  const texto = "jugá con .4enlinea (o .del4enlinea), no por $ 4.500 ni por .5 más";
  assert.deepEqual(nombradosEn(texto), ["4enlinea", "del4enlinea"]);
  const M = await import("../lib/menu.js");
  const [entrada] = M.entradasDelMenu(".", M.seccionesDelMenu(".", { ttt: { cmd: ["ttt"], menu: { tema: "juegos", uso: ".ttt", hace: texto } } }));
  assert.deepEqual(entrada.nombrados, ["ttt", "4enlinea", "del4enlinea"]);
});

// Two plugins sharing a command both run (handle-message.js doesn't stop at the first): almost always an oversight.
// It happened once already, and was fixed in commit 2c0a874.
test("no hay dos plugins declarando el mismo comando", () => {
  const choques = [...comandos.entries()].filter(([, archivos]) => archivos.length > 1).map(([cmd, archivos]) => `.${cmd} → ${archivos.join(", ")}`);
  assert.deepEqual(choques, [], `comandos duplicados:\n${choques.join("\n")}`);
});

test("la versión que cuenta Claudia es la del menú y .estado, y el historial arranca por ella", async () => {
  // Claudia said 3.1 while the menu and .estado, which read package.json (lib/configuracion.js), still said v3.0.0. The
  // whole version counts, patch included; only a .0 patch is left out, the way the manual writes it (3.4 for 3.4.0).
  const { VERSION, CAMBIOS } = await import("../lib/manual-claudia.js");
  const paquete = JSON.parse(fs.readFileSync(path.join(RAIZ, "package.json"), "utf8"));
  assert.equal(paquete.version.replace(/\.0$/, ""), VERSION, "package.json y lib/manual-claudia.js tienen que ir juntos");
  assert.equal(CAMBIOS[0].version, VERSION, "la primera entrada del historial es la versión actual");
  // package-lock.json carries it too, twice: the same one, so there aren't two numbers around.
  const lock = JSON.parse(fs.readFileSync(path.join(RAIZ, "package-lock.json"), "utf8"));
  assert.deepEqual([lock.version, lock.packages[""].version], [paquete.version, paquete.version], "package-lock.json lleva la misma versión que package.json");
});

// ---------- the general menu (plugin.menu, lib/menu.js) ----------
// A line is only data: nothing says when one goes to a topic that isn't there, is about a command of another plugin or
// has a field nobody reads. These do.

test("menú: cada renglón es de un comando de su plugin, va en un tema que hay y trae lo que se lee", async () => {
  const { TEMAS } = await import("../lib/menu.js");
  const CAMPOS = ["tema", "uso", "alias", "emoji", "hace", "tras", "paraTodosEnParte"];
  const mal = renglones.flatMap(({ archivo, plugin, renglon }) => {
    const tema = TEMAS.find((t) => t.clave === renglon.tema);
    const [primera] = String(renglon.uso).split(" ");
    return [
      !tema && `no hay un tema «${renglon.tema}»`,
      // A hashtag's line is of the plugin that takes them, which declares no commands.
      !(primera.startsWith("#") ? plugin.before : primera.startsWith(".") && plugin.cmd?.includes(limpiarNombre(primera.slice(1)))) && `«${renglon.uso}» no empieza con un comando suyo`,
      !renglon.hace && "no dice qué hace",
      ...Object.keys(renglon).map((campo) => !CAMPOS.includes(campo) && `«${campo}» no es nada que se lea`),
      // Only in a topic that not everyone sees: in the others it'd say nothing.
      renglon.paraTodosEnParte && tema?.para === "todos" && "paraTodosEnParte en un tema para todos",
    ]
      .filter(Boolean)
      .map((que) => `${archivo} (${renglon.uso}): ${que}`);
  });
  assert.deepEqual(mal, []);
});

test("menú: el orden de cada tema nombra renglones que están, una vez cada uno, y «tras» también", async () => {
  const M = await import("../lib/menu.js");
  for (const { clave, orden = [], renglones: suyos } of M.seccionesDelMenu(".")) {
    const nombres = suyos.map((r) => r.nombre);
    assert.deepEqual(orden.filter((nombre) => !nombres.includes(nombre)), [], `${clave}: lib/menu.js le da lugar a un renglón que no está`);
    assert.deepEqual(orden.filter((nombre, i) => orden.indexOf(nombre) !== i), [], `${clave}: dos veces en el orden`);
    assert.deepEqual(nombres.filter((nombre, i) => nombres.indexOf(nombre) !== i), [], `${clave}: dos renglones del mismo comando`);
    assert.deepEqual(suyos.filter((r) => r.tras && (orden.includes(r.nombre) || !nombres.includes(r.tras))).map((r) => r.nombre), [], `${clave}: un «tras» que no dice nada`);
  }
  assert.deepEqual(M.seccionesDelMenu(".").map((s) => s.clave), M.TEMAS.map((t) => t.clave), "un tema sin renglones, o uno que no está en TEMAS");
});

test("menú: sin letras matemáticas de Unicode", async () => {
  // 𝚂𝙾𝙻𝙾 𝙰𝙳𝙼𝙸𝙽𝚂 and the like: can't be found with the chat's search and screen readers spell them out.
  const M = await import("../lib/menu.js");
  for (const s of M.seccionesDelMenu(".")) assert.doesNotMatch([s.titulo, s.nota, ...s.renglones.map((r) => r.texto)].join("\n"), /[\u{1D400}-\u{1D7FF}]/u, s.clave);
});

// The parser reads a typed name without its accents (lib/comandos.js), and every comparison after it is exact: a name
// declared or listed with an accent would never be the one compared. Twenty plugins declared each name twice, with and
// without it, and the copies went on into the sections, the games' catalogue and the menu's aliases.
test("los nombres declarados y los que se listan aparte van como los lee el parser: sin tildes, en minúscula", async () => {
  const { secciones } = await import("../lib/secciones.js");
  const { JUEGOS } = await import("../lib/juegos-apagados.js");
  const { TEMAS } = await import("../lib/menu.js");
  const listas = [
    ...declarados,
    ...Object.entries(secciones).map(([clave, cmds]) => [`lib/secciones.js (${clave})`, cmds]),
    ...JUEGOS.map((j) => [`lib/juegos-apagados.js (${j.clave})`, j.comandos]),
    ...renglones.map(({ archivo, renglon }) => [`${archivo} (menu)`, [...(renglon.alias || []), ...(renglon.tras ? [renglon.tras] : [])]]),
    ...TEMAS.map((t) => [`lib/menu.js (${t.clave})`, t.orden]),
  ];
  const mal = listas.flatMap(([donde, cmds]) => cmds.filter((c) => limpiarNombre(c) !== c).map((c) => `${donde}: ${c}`));
  assert.deepEqual(mal, [], "declaralos sin tilde: el parser ya entiende «.póker» como .poker");
});

test("menú: cada sección de .bladd es un tema de .menu", async () => {
  const { secciones } = await import("../lib/secciones.js");
  const M = await import("../lib/menu.js");
  for (const clave of Object.keys(secciones)) assert.ok(M.buscarTema(clave), `.menu ${clave} no lleva a ningún tema`);
});

test("menú: si un plugin tiene varias líneas para todos, cada alias sabe en cuál cuenta", async () => {
  // "lo más usado" adds an alias to its plugin's first line. With dl-youtube's .audio and .video both in the menu,
  // ".vídeo" would land on .audio: such aliases need their own line, a mention, or to be in a line's alias.
  const M = await import("../lib/menu.js");
  const entradas = M.entradasDelMenu(".");
  const publicas = entradas.filter((e) => e.seccion.para === "todos");
  const conAlias = new Map(publicas.flatMap((e) => (e.renglon.alias || []).map((alias) => [alias, e])));
  const sueltos = [];
  for (const [archivo, cmds] of comandosDe) {
    if (publicas.filter((e) => cmds.includes(e.cmd)).length < 2) continue;
    for (const alias of cmds) {
      const ubicado = entradas.some((e) => e.cmd === alias || e.nombrados.includes(alias)) || conAlias.has(alias);
      if (!ubicado) sueltos.push(`${archivo}: .${alias}`);
    }
  }
  assert.deepEqual(sueltos, []);
  // And an alias is another name of its plugin's, on a line for everyone.
  assert.deepEqual(renglones.flatMap(({ plugin, renglon }) => (renglon.alias || []).filter((alias) => !plugin.cmd.includes(alias) || !conAlias.has(alias))), []);
  assert.ok(conAlias.size >= 5, "los de dl-youtube y familia-familia");
});
