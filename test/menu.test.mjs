import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import { fileURLToPath, pathToFileURL } from "url";
import { prepararBase, ultimoEnviado } from "./helpers.mjs";
import { configuracion } from "../lib/configuracion.js";
import { conexion } from "../lib/conexion.js";
import { cargados } from "../lib/plugins-cargados.js";

// .menu (lib/menu.js): a short index with what the group uses most (counted by lib/usos.js), one topic per .menu <tema>
// and everything with .menu todo. It used to be a single message of 233 lines, with the admin and settings commands
// before anything a member could use.

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
let F, M, A, Menu;
const DIA = 24 * 3600e3;
const AHORA = new Date(2031, 0, 15, 15, 30); // a fixed afternoon, so neither the clock nor the time zone gets in the way
const dia = (n) => new Date(AHORA.getTime() - n * DIA);
const G = "menu@g.us";
const ABIERTO = { games: 1, casino: 1, monedas: 1, charla: 1 };

before(async () => {
  ({ F } = await prepararBase("menu"));
  configuracion.botVersion = "v3.3.0";
  // The real plugins, as the bot loads them: the ranking reads their commands and flags.
  const plugins = {};
  for (const archivo of fs.readdirSync(path.join(RAIZ, "plugins")).filter((f) => f.endsWith(".js"))) {
    const mod = await import(pathToFileURL(path.join(RAIZ, "plugins", archivo)).href);
    plugins[archivo.replace(".js", "")] = mod.default || mod;
  }
  cargados.plugins = plugins;
  M = await import("../lib/menu.js");
  A = await import("../lib/actividad.js");
  Menu = plugins.menu;
});
beforeEach(() => db.exec("DELETE FROM usos_comandos"));

// "veces" uses of a command in a chat, "n" days before AHORA.
const usar = (chat, cmd, veces, n = 0) =>
  db.prepare(`INSERT INTO usos_comandos (chat, fecha, comando, usos) VALUES (?, ?, ?, ?) ON CONFLICT(chat, fecha, comando) DO UPDATE SET usos = usos + excluded.usos`).run(chat, A.claveDia(dia(n)), cmd, veces);
const menu = (opciones = {}) => M.textoMenu({ usedPrefix: ".", nombre: "Ana", chatId: G, isGroup: true, datosChat: ABIERTO, ahora: AHORA, ...opciones });
const masUsados = (opciones = {}) => M.lineasMasUsadas({ usedPrefix: ".", chatId: G, isGroup: true, datosChat: ABIERTO, ahora: AHORA, ...opciones });
const comandos = (r) => r.lineas.map((l) => M.comandoDeLinea(l));
const MIEMBRO = {};
const MOD = { isMod: true };
const OWNER = { isMod: true, isOwner: true };

test("menú: el índice entra en una pantalla, sin el «Leer más» forzado", () => {
  // The worst case: the owner, who sees every topic, with the six longest lines as the most used.
  for (const e of M.entradasDelMenu(".").filter((x) => x.seccion.para === "todos")) usar(G, e.cmd, e.linea.length);
  const texto = menu(OWNER);
  assert.ok(texto.split("\n").length <= 24, `el índice tiene ${texto.split("\n").length} líneas`);
  assert.doesNotMatch(texto, /\u200e/, "sin los caracteres invisibles que forzaban el «Leer más»");
  assert.match(texto, /^👋 \*Hola, Ana\* — soy Claudia \(v3\.3\.0 · \d+ usuarios\)\n\n⭐ \*Lo más usado en este grupo\*\n▸ \./);
});

test("menú: cada uno ve los temas que puede usar", () => {
  const temas = (rango) => menu(rango).split("📂")[1];
  assert.match(temas(MIEMBRO), /🎮 juegos/);
  assert.doesNotMatch(temas(MIEMBRO), /admins|config|owner/);
  assert.match(temas(MOD), /🛡️ admins/);
  assert.match(temas(MOD), /⚙️ config/);
  assert.doesNotMatch(temas(MOD), /owner/);
  assert.match(temas(OWNER), /🥷 owner/);
  assert.equal(menu({ pedido: "admins" }), "🛡️ Ese tema es para admins y moderadores del grupo.");
  assert.equal(menu({ pedido: "owner", ...MOD }), "🥷 Ese tema es solo del owner del bot.");
  assert.match(menu({ pedido: "config", ...MOD }), /^⚙️ \*Configuración\*\n_Las de on\|off se prenden con on y se apagan con off: [^\n]+\n▸ \.claudia on\|off /);
  // In private: no group rank, and the menus that only work in groups aren't offered.
  const privado = menu({ isGroup: false, chatId: "59899111222@s.whatsapp.net", datosChat: null });
  assert.doesNotMatch(privado, /admins/);
  assert.match(privado, /🗂️ \*Otros menús:\* \.menuaero · \.info · \.buscarcomando$/);
});

test("menú: los temas se encuentran por alias, sin importar acentos, + ni mayúsculas", () => {
  assert.match(menu({ pedido: "Stickers" }), /^🔄 \*Stickers y convertidores\*\n▸ \.s 🃏/);
  assert.match(menu({ pedido: "+juegos" }), /^🎮 \*Juegos\*/);
  assert.match(menu({ pedido: "configuración", ...MOD }), /^⚙️ \*Configuración\*/);
  assert.match(menu({ pedido: "DUEÑO", ...OWNER }), /^🥷 \*Solo el owner\*/);
  assert.match(menu({ pedido: "casino" }), /^🎰 \*Casino y apuestas\*/, "las secciones de .bladd también son temas");
  assert.match(menu({ pedido: "compraventa" }), /^📂 \*Otros menús\*\n[\s\S]*▸ \.menuventas/);
  assert.match(menu({ pedido: "juegos" }), /┈\n\.menu para volver · \.menu todo para verlo todo$/);
  assert.match(menu({ pedido: "xyz" }), /^🤔 No tengo el tema \*xyz\*\. Los temas son:\n🗳️ temáticas/);
});

test("menú: .menu todo trae todo lo que esa persona puede ver, sin repetir", () => {
  const miembro = menu({ pedido: "todo" });
  const mod = menu({ pedido: "TODO", ...MOD });
  assert.doesNotMatch(miembro, /Configuración|Admins y moderadores/);
  assert.match(mod, /⚙️ \*Configuración\*\n_Las de on\|off se prenden con on y se apagan con off: /);
  assert.doesNotMatch(mod, /viceversa/, "el título viejo, de antes de que los interruptores aceptaran on y off");
  assert.doesNotMatch(mod, /▸ \.vendo/, "la compraventa está en .menuventas");
  const principales = (texto) => texto.split("\n").map((l) => M.comandoDeLinea(l)).filter(Boolean);
  const repetidos = (texto) => principales(texto).filter((c, i, todos) => todos.indexOf(c) !== i);
  assert.deepEqual(repetidos(miembro), []);
  assert.deepEqual(
    repetidos(menu({ pedido: "todo", ...OWNER })),
    ["antecedentes", "reglas", "redes", "cumple", "antilink", "tags", "enviados"],
    "solo .antecedentes, .reglas, .redes, .cumple, .antilink y .tags, que están para todos y como .antecedentes @mención, .reglas set, .redes instagram <link> .cumple @mención, .antilink on|off y .tags on|off para admins, y .enviados, que está para admins y como .enviados todo para el owner",
  );
});

// The switches said how they're used on three lines of the config topic: .iniciativa, .diario and .voz had their
// on|off, so ".charla" read as a command used alone, and the note took on and off as known ("las opciones de on u
// off, sin nada, se invierten"). Every switch of plugins/config-on-off.js has it right after the command now, in the
// config topic and in the owner's, and the note says it with an example.
test("menú: cada interruptor dice cómo se usa, con on|off pegado al comando, y la nota lo explica", () => {
  const interruptores = new Set(cargados.plugins["config-on-off"].cmd);
  const lineas = M.entradasDelMenu(".").filter((e) => interruptores.has(e.cmd));
  assert.ok(lineas.length >= 30, `muy pocas líneas de interruptores (${lineas.length})`);
  assert.deepEqual(
    lineas.filter((e) => !/^▸ \.\w+(?: \/ \.\w+)? on\|off /.test(e.linea)).map((e) => e.linea),
    [],
  );
  assert.ok(lineas.some((e) => e.seccion.clave === "owner"), "los del owner también");
  const { nota } = M.seccionesDelMenu(".").find((s) => s.clave === "config");
  assert.match(nota, /^_Las de on\|off se prenden con on y se apagan con off: \.charla on, \.charla off\. Sin nada, se invierten; \.claudia, \.antilink, \.juego, \.iniciativa, \.diario, \.voz, \.horariojuegos y \.modo, solos, muestran cómo están\. \.config muestra cómo está cada una\._$/);
});

// The economy and the casino were .menuuru, a menu apart written by hand for one group: .menu todo didn't show them,
// "lo más usado" couldn't count them and the jobs were in no menu. They're two topics now, and .menuuru is gone.
test("menú: la economía y el casino son temas, y ya no hay .menuuru", async () => {
  const coins = menu({ pedido: "coins" });
  assert.match(coins, /^🪙 \*UruCoins\*\n_Se ganan reaccionando \(\+1\) y cuando te reaccionan \(\+2\), ganando juegos \(\+10; hasta 20 premios/);
  for (const cmd of ["bal", "regalar", "tienda", "laburos", "racha", "mitimba"]) assert.match(coins, new RegExp(`\n▸ \\.${cmd} `), `.${cmd}`);
  assert.match(menu({ pedido: "Lotería" }), /^🎰 \*Casino y apuestas\*\n_\.ruleta, \.tragamonedas, \.blackjack, \.mines, \.carrera y \.poker, escritos solos/);
  assert.match(menu({ pedido: "admins", ...MOD }), /\n▸ \.evento <título> \| <opciones> \| <cierre> 📊 – `Solo admins: [^\n]+\n▸ \.resolver 7 Nacional/);
  assert.match(menu({ pedido: "extras" }), /\n▸ \.recap 📅/);
  assert.match(menu({ pedido: "casino", bloqueados: new Set(["ruleta"]) }), /\n▸ \.ruleta .+ 🔒\n/);
  // What the old menu said and the lines didn't: how the markets pay, the refund of .playya, and someone else's items.
  // And the markets' last call (lib/ultimo-llamado.js).
  assert.match(menu({ pedido: "casino" }), /\n▸ \.apuestas [^\n]+respondé a su tarjeta con \.apostar Nacional 20/);
  assert.match(menu({ pedido: "casino" }), /\n▸ \.apostar Nacional 20 [^\n]+Las cuotas cambian hasta el cierre/);
  assert.match(coins, /\n▸ \.tienda [^\n]+\.inventario \[@mención\] muestra lo tuyo o lo de otra persona\. \.playya y \.videoya saltan la espera de la música por 15, que se devuelven si la descarga falla\.`\n/);

  // The themes and the ranking, which were "grupo" with Uruguay's flag, have a topic of their own. .menuuru, .juegosuru
  // and .menu uru are gone: they get what any command or topic that doesn't exist gets.
  for (const pedido of ["temáticas", "tematicas", "grupo", "ranking"]) assert.match(menu({ pedido }), /^🗳️ \*Temáticas y ranking\*\n▸ #quejadelunes/, pedido);
  assert.match(menu({ pedido: "uru" }), /^🤔 No tengo el tema \*uru\*/);
  const deUru = Object.entries(cargados.plugins).filter(([, p]) => p.cmd?.some((c) => ["menuuru", "juegosuru"].includes(c)));
  assert.deepEqual(deUru, []);

  // The note gives one cap for every game but the hangman: true while lib/urucoins.js keeps it so.
  const { PREMIOS_POR_DIA } = await import("../lib/urucoins.js");
  const topes = Object.entries(PREMIOS_POR_DIA).filter(([juego]) => juego !== "ahorcado").map(([, tope]) => tope.partidas);
  assert.deepEqual([...new Set(topes)], [PREMIOS_POR_DIA.trivia.partidas]);
});

test("menú: cada plugin de la economía y del casino tiene una línea", () => {
  const nombrados = new Set(M.entradasDelMenu(".").flatMap((e) => [e.cmd, ...e.nombrados]));
  const plugins = Object.entries(cargados.plugins).filter(([, p]) => (p.economia || p.casino) && Array.isArray(p.cmd));
  assert.ok(plugins.length > 15, `muy pocos plugins de la economía (${plugins.length})`);
  assert.deepEqual(plugins.filter(([, p]) => !p.cmd.some((c) => nombrados.has(c))).map(([archivo]) => archivo), []);
});

// .modo compraventa turns off the games, the economy, the fun and the converters; .casino, the casino alone. The index
// offered their topics anyway.
test("menú: no ofrece lo que los interruptores del grupo apagan, y si se lo piden dice cómo se prende", () => {
  const temas = (opciones) => menu(opciones).split("📂")[1].split("📜")[0];
  const COMPRAVENTA = { ...ABIERTO, games: 0, monedas: 0, diversion: 0, convertidores: 0 };
  assert.match(temas({}), /🗳️ temáticas · 🪙 coins · 🎰 casino/);
  const enVentas = temas({ datosChat: COMPRAVENTA });
  // The games' topic went too, now that .besar and .siono are games: they were the two that kept it there.
  // And the hashtags' and ranking's topic, all of it the fun's now that .ranking is.
  for (const fuera of ["coins", "casino", "canvas", "juegos", "pareja", "familia", "biblia", "convertidores", "audio", "temáticas"]) assert.doesNotMatch(enVentas, new RegExp(fuera), fuera);
  for (const queda of ["descargas", "ia", "extras"]) assert.match(enVentas, new RegExp(queda), queda);
  assert.doesNotMatch(menu({ pedido: "todo", datosChat: COMPRAVENTA }), /UruCoins\*|Casino y apuestas|\.ruleta|\.laburos/);
  assert.doesNotMatch(menu({ pedido: "todo", datosChat: COMPRAVENTA }), /🗳️ \*Temáticas y ranking\*/);
  assert.equal(menu({ pedido: "temáticas", datosChat: COMPRAVENTA }), "🗳️ Ese tema está apagado en este grupo: un admin lo prende con .diversion on.");
  assert.match(menu({ pedido: "admins", datosChat: COMPRAVENTA, ...MOD }), /\n▸ \.evento /, "el tema tiene otros comandos que andan");
  assert.equal(menu({ pedido: "casino", datosChat: COMPRAVENTA }), "🎰 Ese tema está apagado en este grupo: un admin lo prende con .juegos on y .monedas on.");
  assert.equal(menu({ pedido: "monedas", datosChat: COMPRAVENTA }), "🪙 Ese tema está apagado en este grupo: un admin lo prende con .monedas on.");
  assert.equal(menu({ pedido: "canvas", datosChat: COMPRAVENTA }), "🖼️ Ese tema está apagado en este grupo: un admin lo prende con .juegos on.");
  assert.equal(menu({ pedido: "juegos", datosChat: COMPRAVENTA }), "🎮 Ese tema está apagado en este grupo: un admin lo prende con .juegos on.");
  assert.equal(menu({ pedido: "pareja", datosChat: COMPRAVENTA }), "💞 Ese tema está apagado en este grupo: un admin lo prende con .diversion on.");
  assert.equal(menu({ pedido: "familia", datosChat: COMPRAVENTA }), "👨‍👩‍👧 Ese tema está apagado en este grupo: un admin lo prende con .diversion on.");
  assert.equal(menu({ pedido: "biblia", datosChat: COMPRAVENTA }), "🙏 Ese tema está apagado en este grupo: un admin lo prende con .diversion on.");
  // The converters' topic goes whole: the admins' tools that were in it (.sacarsticker, .respuestastickers, .r) went to
  // their own topics, and they kept it there.
  assert.equal(menu({ pedido: "convertidores", datosChat: COMPRAVENTA }), "🔄 Ese tema está apagado en este grupo: un admin lo prende con .convertidores on.");
  assert.equal(menu({ pedido: "audio", datosChat: COMPRAVENTA }), "🎚️ Ese tema está apagado en este grupo: un admin lo prende con .convertidores on.");
  assert.match(menu({ pedido: "extras", datosChat: COMPRAVENTA }), /\n▸ \.r 👁️ /);
  assert.match(menu({ pedido: "admins", datosChat: COMPRAVENTA, ...MOD }), /\n▸ \.sacarsticker 🃏 [^\n]+\n▸ \.infosticker 🔍 /);
  assert.match(menu({ pedido: "config", datosChat: COMPRAVENTA, ...MOD }), /\n▸ \.respuestastickers on\|off 🃏 /);
  // The fun alone off, in a group of friends: its topics go, the games stay.
  const SIN_DIVERSION = { ...ABIERTO, diversion: 0 };
  assert.match(temas({ datosChat: SIN_DIVERSION }), /🎮 juegos/);
  for (const fuera of ["pareja", "familia", "biblia"]) assert.doesNotMatch(temas({ datosChat: SIN_DIVERSION }), new RegExp(fuera), fuera);
  assert.match(temas({ isGroup: false, chatId: "59899111222@s.whatsapp.net", datosChat: SIN_DIVERSION }), /💞 pareja/, "en privado no hay interruptores");
  // And the converters alone off: their two topics go, the fun stays.
  const SIN_CONVERTIDORES = { ...ABIERTO, convertidores: 0 };
  assert.match(temas({ datosChat: SIN_CONVERTIDORES }), /💞 pareja/);
  for (const fuera of ["convertidores", "audio"]) assert.doesNotMatch(temas({ datosChat: SIN_CONVERTIDORES }), new RegExp(fuera), fuera);
  assert.match(temas({ isGroup: false, chatId: "59899111222@s.whatsapp.net", datosChat: SIN_CONVERTIDORES }), /🔄 convertidores/, "en privado tampoco");
  assert.match(menu({ pedido: "xyz", datosChat: COMPRAVENTA }), /Los temas son:\n🎧 descargas · 🤖 ia/);

  // With only the casino off, the economy stays.
  const SIN_CASINO = { ...ABIERTO, casino: 0 };
  assert.match(temas({ datosChat: SIN_CASINO }), /🗳️ temáticas · 🪙 coins · 🎧 descargas/);
  assert.equal(menu({ pedido: "casino", datosChat: SIN_CASINO }), "🎰 Ese tema está apagado en este grupo: un admin lo prende con .casino on.");
  // A command two plugins answer to runs when one of them does, as in puedeCorrerAca: handle-message runs both.
  const conOtro = { ...cargados.plugins, otro: { cmd: ["ruleta"] } };
  assert.match(menu({ pedido: "casino", datosChat: SIN_CASINO, plugins: conOtro }), /^🎰 \*Casino y apuestas\*\n/);
  // A topic for admins is still theirs to ask for: the role answers first.
  assert.equal(menu({ pedido: "admins", datosChat: COMPRAVENTA }), "🛡️ Ese tema es para admins y moderadores del grupo.");

  // Claudia not being admin hides nothing (the index warns instead), and in private there are no switches.
  assert.equal(temas({ isBotAdmin: false, datosChat: COMPRAVENTA }), enVentas);
  assert.equal(temas({ isBotAdmin: false }), temas({}));
  assert.match(temas({ isGroup: false, chatId: "59899111222@s.whatsapp.net", datosChat: null }), /🗳️ temáticas · 🪙 coins · 🎰 casino/);

  // The marketplace off (.compraventa off, .modo amigos): .menuventas leaves the other menus, and its commands the
  // ranking. In buy-and-sell mode it's offered, as before.
  const otros = (opciones) => menu(opciones).match(/🗂️ \*Otros menús:\* (.*)$/m)?.[1] ?? "";
  assert.match(otros({}), /^\.menuventas · /);
  assert.match(otros({ datosChat: { ...COMPRAVENTA, compraventa: 1 } }), /^\.menuventas · /);
  assert.doesNotMatch(otros({ datosChat: { ...ABIERTO, compraventa: 0 } }), /menuventas/);
  assert.equal(M.puedeCorrerAca("vendo", { isGroup: true, datosChat: { ...ABIERTO, compraventa: 0 } }), false);
  assert.equal(M.puedeCorrerAca("calificar", { isGroup: true, datosChat: { ...ABIERTO, compraventa: 0 } }), false);
  assert.equal(M.puedeCorrerAca("vendo", { isGroup: true, datosChat: ABIERTO }), true);
});

// A switch stops only what's marked for it, so whatever is marked nothing runs in a buy-and-sell group: .orsi, .tts,
// .cartas and the couples did, until .diversion. Every plugin of the fun-, pareja- and familia- files carries one now,
// but for two that run everywhere on purpose.
test("diversión: los comandos para divertirse llevan un interruptor, y los temas de pareja, familia y biblia son todos suyos", () => {
  const plugins = Object.entries(cargados.plugins).filter(([, p]) => Array.isArray(p?.cmd));
  const sinInterruptor = plugins.filter(([archivo, p]) => /^(fun|pareja|familia)-/.test(archivo) && !(p.juego || p.casino || p.economia || p.diversion)).map(([archivo]) => archivo);
  // .delttt clears a tic-tac-toe room already open; .noaura and .siaura are about oneself (plugins/fun-noaura.js).
  assert.deepEqual(sinInterruptor.sort(), ["fun-noaura", "fun-ttt-del"]);
  const deDiversion = new Set(plugins.filter(([, p]) => p.diversion).map(([archivo]) => archivo));
  for (const archivo of ["fun-orsi", "fun-say", "fun-fake-reply", "fun-ruleta-del-ban", "fun-suicidarse", "faggi", "horoscopo", "versiculos-biblia", "queja-del-lunes", "historias-random", "recomendado-del-dia", "recomendar-cine", "lista-parejas", "ranking-mensual"]) {
    assert.ok(deDiversion.has(archivo), archivo);
  }
  for (const archivo of ["fun-besar", "fun-si-o-no", "coins-poker-cartas"]) assert.equal(cargados.plugins[archivo].juego, true, `${archivo} va con los juegos`);
  // The stickers and converters, .tts among them: a converter, not fun.
  const deConvertidores = plugins.filter(([, p]) => p.convertidores).map(([archivo]) => archivo).sort();
  assert.deepEqual(deConvertidores, ["audio-effects", "convert-sticker-to-img", "convert-text-to-ptt", "convert-to-mp3", "convert-to-ptt", "convert-to-url", "sticker", "sticker-azar", "sticker-emojimix", "sticker-ttp", "sticker-ttp2", "sticker-wm", "tools-change-resolution", "tools-morse", "tools-qr"]);
  // A plugin of the fun or of the converters carries that switch alone.
  const interruptores = (p) => ["juego", "casino", "economia", "diversion", "convertidores"].filter((marca) => p[marca]);
  assert.deepEqual(plugins.filter(([, p]) => (p.diversion || p.convertidores) && interruptores(p).length > 1).map(([archivo]) => archivo), [], "nada es dos cosas a la vez");
  // The menu's topics that are fun through and through: each command in them, by every plugin that answers to it.
  for (const [marca, claves, minimo] of [["diversion", ["pareja", "familia", "biblia", "temáticas"], 18], ["convertidores", ["convertidores", "audio"], 15]]) {
    const enTemas = M.entradasDelMenu(".").filter((e) => claves.includes(e.seccion.clave));
    assert.ok(enTemas.length >= minimo, `pocas líneas de ${marca} (${enTemas.length})`);
    for (const e of enTemas) {
      const duenos = plugins.filter(([, p]) => p.cmd.includes(e.cmd));
      assert.ok(duenos.length && duenos.every(([, p]) => p[marca]), `.${e.cmd} (${e.seccion.clave})`);
    }
  }
});

test("menú: el 🔒 va en todas las respuestas, y lo bloqueado no entra en lo más usado", () => {
  usar(G, "trivia", 100);
  const bloqueados = new Set(["trivia"]);
  assert.match(menu({ pedido: "juegos", bloqueados }), /▸ \.trivia ❔ – `Pregunta con cuatro opciones; respondé con la letra\.` 🔒/);
  assert.match(menu({ pedido: "todo", bloqueados }), /▸ \.trivia .+ 🔒/);
  assert.ok(!comandos(masUsados({ bloqueados })).includes("trivia"));
  assert.equal(comandos(masUsados())[0], "trivia");
});

test("menú: un juego apagado con .juego lleva ⛔, no entra en lo más usado, y el tema config ofrece .juego", () => {
  const SIN = { ...ABIERTO, juegosApagados: '["mines","trivia"]' };
  assert.match(menu({ pedido: "casino", datosChat: SIN }), /\n▸ \.mines .+ ⛔\n/);
  assert.match(menu({ pedido: "juegos", datosChat: SIN }), /\n▸ \.trivia .+ ⛔\n/);
  assert.doesNotMatch(menu({ pedido: "juegos", datosChat: SIN }), /▸ \.ahorcado .+ ⛔/);
  assert.match(menu({ pedido: "todo", datosChat: SIN }), /▸ \.mines .+ ⛔\n/);
  assert.match(menu({ pedido: "juegos", datosChat: SIN, bloqueados: new Set(["trivia"]) }), /▸ \.trivia .+ ⛔ 🔒\n/, "las dos marcas");
  assert.doesNotMatch(menu({ pedido: "casino" }), /⛔/, "sin nada apagado, sin marcas");
  usar(G, "trivia", 100);
  usar(G, "mines", 90);
  usar(G, "clima", 10);
  const cmds = comandos(masUsados({ datosChat: SIN }));
  assert.ok(!cmds.includes("trivia") && !cmds.includes("mines") && cmds.includes("clima"), cmds.join(","));
  assert.deepEqual(comandos(masUsados()).slice(0, 2), ["trivia", "mines"]);
  assert.match(menu({ pedido: "config", ...MOD }), /\n▸ \.juego mines off ⛔ – `Apaga un solo juego/);
  // in private there is no group to switch anything off in
  assert.doesNotMatch(menu({ pedido: "juegos", isGroup: false, chatId: "59899111222@s.whatsapp.net", datosChat: SIN }), /⛔/);
});

// The lines write a name as people do (".recordá que…" in .nota's, ".cárcel" in .gay's) and read it as the parser reads
// a typed one, without its accents (lib/comandos.js): that's how the uses are counted and the plugins declare it.
// No line of the menu opens with an accented command since .nota took .recordá's: that part goes on a line of its own.
test("lo más usado: un comando escrito con tilde cuenta los usos del comando sin tilde, y su línea lleva el 🔒", () => {
  const conTilde = "▸ .recordá que <algo> 🧠 – `x`";
  assert.equal(M.comandoDeLinea(conTilde), "recorda");
  assert.equal(M.marcarBloqueados(conTilde, ".", new Set(["recorda"])), `${conTilde} 🔒`);
  usar(G, "recorda", 50); // named in .nota's line, as .recordá
  usar(G, "carcel", 40); // named in .gay's line, as .cárcel
  assert.deepEqual(comandos(masUsados()).slice(0, 2), ["nota", "gay"]);
  assert.match(menu({ pedido: "extras", bloqueados: new Set(["nota"]) }), /\n▸ \.nota <algo> .+ 🔒\n/);
});

test("lo más usado: lo del grupo, con los alias de cada línea juntos", () => {
  usar(G, "sticker", 15);
  usar(G, "s", 10); // .s and .sticker are the same line: 25
  usar(G, "play", 12); // dl-youtube: .play is the .audio line
  usar(G, "videoya", 11); // and .videoya the .video line, not .audio's
  usar(G, "gemini", 9); // .gemini lands on .ia
  const r = masUsados();
  assert.equal(r.fuente, "grupo");
  assert.deepEqual(comandos(r).slice(0, 4), ["s", "audio", "video", "ia"]);
  assert.equal(r.lineas.length, 6, "lo que falta lo completa la lista fija");
});

test("lo más usado: sin menús, sin lo que pide rango y sin lo que el grupo tiene apagado", () => {
  usar(G, "menu", 100);
  usar(G, "say", 50); // only for moderators
  usar(G, "usos", 40); // the admins' topic
  usar(G, "trivia", 30); // a game, with the games off
  usar(G, "bal", 30); // UruCoins, with the economy off
  usar(G, "clima", 25);
  const r = masUsados({ datosChat: { ...ABIERTO, games: 0, monedas: 0 } });
  const cmds = comandos(r);
  assert.equal(cmds[0], "clima");
  for (const fuera of ["menu", "say", "usos", "trivia", "bal"]) assert.ok(!cmds.includes(fuera), `.${fuera} no tendría que estar`);
});

test("lo más usado: cuenta el casino y los laburos, que no tenían línea", () => {
  usar(G, "ruleta", 40);
  usar(G, "cobrar", 30); // .laburos's line
  usar(G, "pedir", 20); // a move of the blackjack: its line
  usar(G, "clima", 10);
  assert.deepEqual(comandos(masUsados()).slice(0, 4), ["ruleta", "laburos", "blackjack", "clima"]);
  assert.deepEqual(comandos(masUsados({ datosChat: { ...ABIERTO, casino: 0 } })).slice(0, 2), ["laburos", "clima"], "sin el casino, quedan los laburos");
});

test("lo más usado: mira los últimos 30 días", () => {
  usar(G, "clima", 25, 29);
  usar(G, "audio", 100, 30);
  const r = masUsados();
  assert.equal(r.fuente, "grupo");
  assert.equal(comandos(r)[0], "clima", "el día 30 ya quedó afuera");
});

test("lo más usado: con pocos usos en el grupo, lo de todos los grupos; sin datos, la lista fija", () => {
  usar(G, "clima", 5); // too few for the group's own ranking
  usar("otro@g.us", "tts", 60);
  usar("privado", "ig", 500); // private chats don't count for the general ranking
  const general = masUsados();
  assert.equal(general.fuente, "general");
  assert.deepEqual(comandos(general).slice(0, 2), ["tts", "clima"]);
  assert.ok(!comandos(general).includes("ig"));

  const fijo = masUsados({ ahora: new Date(2040, 5, 1, 15, 0) });
  assert.equal(fijo.fuente, "fijo");
  assert.deepEqual(comandos(fijo), M.MENU.POR_DEFECTO);
  assert.match(menu({ ahora: new Date(2040, 5, 1, 15, 0) }), /⭐ \*Para arrancar\*/);

  // In private there's no group level, and .bal only works in groups.
  const privado = masUsados({ isGroup: false, chatId: "59899111222@s.whatsapp.net", datosChat: null, ahora: new Date(2040, 5, 1, 15, 0) });
  assert.deepEqual(comandos(privado), M.MENU.POR_DEFECTO.filter((c) => c !== "bal"));
});

// Where Claudia isn't admin, the dispatcher refuses every plugin.botAdmin: the index used to recommend them anyway.
test("lo más usado: donde Claudia no es admin, no recomienda lo que necesita que lo sea, y lo avisa", () => {
  const sinAdmin = comandos(masUsados({ isBotAdmin: false, ahora: new Date(2040, 5, 1, 15, 0) }));
  const necesitanAdmin = M.MENU.POR_DEFECTO.filter((cmd) => Object.values(cargados.plugins).some((p) => p.cmd?.includes(cmd) && p.botAdmin));
  assert.ok(necesitanAdmin.length > 0, "la lista fija tiene comandos que piden admin");
  for (const cmd of necesitanAdmin) assert.ok(!sinAdmin.includes(cmd), `.${cmd} necesita admin`);
  assert.match(menu({ isBotAdmin: false }), /⚠️ Acá no soy admin: muchos comandos no andan hasta que me hagan admin del grupo\./);
  assert.doesNotMatch(menu(), /no soy admin/);
  assert.doesNotMatch(menu({ isBotAdmin: false, isGroup: false }), /no soy admin/, "en privado no aplica");
});

test("lo más usado: cada comando de la lista fija tiene su línea para todos", () => {
  const publicas = M.entradasDelMenu(".").filter((e) => e.seccion.para === "todos");
  for (const cmd of M.MENU.POR_DEFECTO) assert.ok(publicas.some((e) => e.cmd === cmd), `.${cmd} no tiene línea`);
});

test(".menu: manda el índice citando y reacciona; con el modo blacklist marca lo bloqueado", async () => {
  F.initDataDB({ chat: G, sender: "111@lid", senderJid: "", pushName: "Ana" });
  const m = { chat: G, isGroup: true, pushName: "Ana", key: { id: "PEDIDO" } };
  await Menu.run(m, { client: conexion.client, usedPrefix: ".", args: [], chat: F.getChat(G), isMod: false, isOwner: false });
  const [indice, reaccion] = globalThis.enviados.slice(-2);
  assert.match(indice.msg.text, /^👋 \*Hola, Ana\*/);
  assert.equal(reaccion.msg.react.text, "📚");
  F.addToChatBlacklist(G, "trivia");
  await Menu.run(m, { client: conexion.client, usedPrefix: ".", args: ["juegos"], chat: { ...F.getChat(G), blacklistMode: 1 }, isMod: false, isOwner: false });
  assert.match(globalThis.enviados.at(-2).msg.text, /▸ \.trivia .+ 🔒/);
  assert.ok(ultimoEnviado().msg.react);
});

// Each line is its plugin's (plugin.menu): a command added with its file alone is in the menu, in the search and in what
// Claudia tells people to use, and one whose plugin didn't load is in none, where it used to be offered all the same.
test("menú: un plugin nuevo trae su renglón, con solo su archivo, y el de uno que no cargó no está", () => {
  const { "fun-aura": aura, ...sinAura } = cargados.plugins;
  assert.ok(aura);
  const nuevo = { cmd: ["ajedrez"], juego: true, menu: { tema: "juegos", uso: ".ajedrez @mención", emoji: "♟️", hace: "Una partida de ajedrez.", tras: "trivia" }, run() {} };
  const deOwner = { cmd: ["reinicioduro"], onlyOwner: true, menu: { tema: "owner", uso: ".reinicioduro", hace: "Reinicia todo." }, run() {} };
  // In a topic only some see, and its plugin doesn't ask for the role.
  const deAdmins = { cmd: ["avisar"], menu: { tema: "admins", uso: ".avisar", hace: "Avisa a los demás admins." }, run() {} };
  const plugins = { ...sinAura, ajedrez: nuevo, duro: deOwner, avisar: deAdmins };
  const linea = "▸ .ajedrez @mención ♟️ – `Una partida de ajedrez.`";
  const juegos = (opciones) => menu({ pedido: "juegos", ...opciones }).split("\n");
  const conNuevo = juegos({ plugins });
  assert.equal(conNuevo[conNuevo.indexOf(linea) - 1], juegos().find((l) => l.startsWith("▸ .trivia ")));
  assert.deepEqual(conNuevo.filter((l) => l !== linea), juegos().filter((l) => !l.startsWith("▸ .aura ")), "lo demás, igual");
  assert.deepEqual(M.comandosParecidos("ajedres", { ...MIEMBRO, isGroup: true, datosChat: ABIERTO, plugins }), [linea]);
  usar(G, "ajedrez", 30);
  assert.equal(masUsados({ plugins }).lineas[0], linea, "en lo más usado, como cualquiera");
  // At the end of its topic when it says no place, and for who sees the topic.
  assert.equal(menu({ pedido: "owner", ...OWNER, plugins }).split("\n").at(-3), "▸ .reinicioduro – `Reinicia todo.`");
  assert.deepEqual(M.sinPermisoEn("Probá .ajedrez, .avisar o .reinicioduro.", { plugins }), ["avisar", "reinicioduro"]);
  assert.deepEqual(M.sinPermisoEn("Probá .ajedrez, .avisar o .reinicioduro.", { ...MOD, plugins }), ["reinicioduro"]);
  // A topic no one has here, of a plugin that only one install has: one more, the last, for everyone.
  const liga = { ...plugins, liga: { cmd: ["fixture"], menu: { tema: "liga", uso: ".fixture", emoji: "⚽", hace: "Los partidos del domingo." }, run() {} } };
  assert.match(menu({ pedido: "liga", plugins: liga }), /^📁 \*Liga\*\n▸ \.fixture ⚽ – `Los partidos del domingo\.`\n┈/);
  assert.match(menu({ plugins: liga }), / · 📁 liga\n/);
  assert.match(menu({ pedido: "lgia", plugins: liga }), /📁 \.menu liga/, "también mal escrito");
});

// .info tells that the bot's code is open, and where (plugins/info-bot.js); its line still said "Cómo instalar el bot".
test("menú: la línea de .info dice lo que cuenta .info", () => {
  const linea = M.entradasDelMenu(".").find((e) => e.cmd === "info").linea;
  assert.match(linea, /código es abierto/);
  assert.doesNotMatch(linea, /instalar/);
});

test("consistencia: lo que un interruptor apaga no corre en el despachador ni se ofrece en el menú", async () => {
  const { INTERRUPTORES } = await import("../lib/interruptores.js");
  const { POLITICAS } = await import("../lib/politicas.js");
  const apagados = { juegos: { games: 0 }, casino: { casino: 0 }, monedas: { monedas: 0 }, diversion: { diversion: 0 }, convertidores: { convertidores: 0 }, compraventa: { compraventa: 0 } };
  const banderas = { juegos: "juego", casino: "casino", monedas: "economia", diversion: "diversion", convertidores: "convertidores", compraventa: "compraventa" };
  assert.deepEqual(INTERRUPTORES.map((i) => i.nombre), Object.keys(apagados));
  for (const [nombre, apagado] of Object.entries(apagados)) {
    const plugin = { cmd: ["x"], [banderas[nombre]]: true };
    for (const [datosChat, corre] of [[{ ...ABIERTO }, true], [{ ...ABIERTO, ...apagado }, false]]) {
      const c = { m: { chat: "g@g.us", isGroup: true, sender: "1@lid" }, chat: datosChat, command: "x", args: [], isOwner: true };
      assert.equal(POLITICAS.every((politica) => !politica(plugin, c)), corre, `${nombre}: el despachador`);
      assert.equal(M.puedeCorrerAca("x", { isGroup: true, datosChat, plugins: { plugin } }), corre, `${nombre}: el menú`);
    }
  }
});

// Claudia's manual names every command, the admins' included: those that whoever asks can't use aren't recommended to
// them (plugins/_auto-ia.js). Out of reach is what's in a topic they don't see, unless another topic they see names it,
// and what a plugin keeps for a role they don't have; a few anyone can use in part (.roles lists, .iniciativa says how
// it's going) stay in.
test("sinPermisoEn: lo que nombra un texto y no puede usar quien pregunta, según su rol", () => {
  // .reglas and .antecedentes head lines of the admins' topic (.reglas set, .antecedentes @persona), and a topic for
  // everyone has them too.
  // .voz alone tells anyone how the voice is set, as .iniciativa does: an admin switches it.
  const texto = "Probá .tagall, .notagall, .kick, .horariojuegos, .casino, .adminbot, .roles, .calificaciones, .iniciativa, .voz, .reglas, .antecedentes, .4enlinea, .addowner o .menu.";
  assert.deepEqual(M.sinPermisoEn(texto, {}), ["tagall", "kick", "horariojuegos", "casino", "adminbot", "addowner"]);
  // A moderator has the moderators' commands, not the ones a plugin keeps for admins or for the owner.
  const deModeracion = "Probá .tagall, .kick, .horariojuegos, .llamar o .addowner.";
  assert.deepEqual(M.sinPermisoEn(deModeracion, { isMod: true }), ["horariojuegos", "llamar", "addowner"]);
  assert.deepEqual(M.sinPermisoEn(deModeracion, { isMod: true, isAdmin: true }), ["addowner"]);
  assert.deepEqual(M.sinPermisoEn(`${texto} ${deModeracion}`, { isMod: true, isAdmin: true, isOwner: true }), []);
});

// .link and .enlace (plugins/grupo-link.js) were the admins' alone, and .redes gave that same link to whoever asked:
// now they're anyone's. The line goes next to .redes, in a topic everybody sees; a search finds it for someone with no
// role, where Claudia is an admin (the plugin still asks for that); and she can recommend it to them. Making a new
// link (.rl) stays the admins'.
test("menú: .link es para cualquiera, al lado de .redes, y .rl sigue siendo de los admins", () => {
  const extras = menu({ pedido: "extras" }).split("\n");
  assert.equal(extras[extras.findIndex((l) => l.startsWith("▸ .redes ")) + 1], "▸ .link 🔗 – `El link de invitación del grupo (también .enlace).`");
  const admins = menu({ pedido: "admins", ...MOD, isAdmin: true });
  assert.doesNotMatch(admins, /▸ \.link /);
  assert.match(admins, /\n▸ \.rl ♻️ – `Restaurar enlace del grupo\.`\n/);
  const GRUPO = { isGroup: true, datosChat: ABIERTO };
  const encontrados = (contexto) => M.comandosParecidos("enlace", contexto).map((l) => M.comandoDeLinea(l));
  assert.deepEqual(encontrados(GRUPO), ["link"]);
  assert.deepEqual(encontrados({ ...GRUPO, isBotAdmin: false }), [], "donde Claudia no es admin no lo puede dar");
  assert.deepEqual(M.sinPermisoEn("Probá .link, .enlace o .rl.", {}), ["rl"]);
});
