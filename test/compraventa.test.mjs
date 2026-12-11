import { test, before } from "node:test";
import assert from "node:assert/strict";
import { prepararBase, G, ultimoEnviado, esperar } from "./helpers.mjs";
import txt from "../lib/strings.js";
import { conexion } from "../lib/conexion.js";

let F, C, Reg, HG, Pf, Hook, Cmd, Cal;
const DIA = 24 * 3600e3;
// The questions and the take-downs go out in a round a day, from 11 to 21 local time: today at this hour, whatever the
// time the tests run at. Today and not a date of its own: a pass goes over every group, and seen from a far day every
// other test's posts would be due. "Today" is the day the file started on, should midnight come halfway.
const INICIO = Date.now();
const hoyALas = (hora, minutos = 0) => new Date(INICIO).setHours(hora, minutos, 0, 0);
before(async () => {
  ({ F } = await prepararBase("compraventa"));
  C = await import("../lib/compraventa.js");
  Reg = await import("../lib/reglas.js");
  HG = await import("../lib/horario-grupo.js");
  Pf = await import("../lib/perfil.js");
  Hook = (await import("../plugins/_compraventa.js")).default;
  Cmd = (await import("../plugins/compraventa.js")).default;
  Cal = (await import("../plugins/calificar.js")).default;
  // Named like their ids, so the lists read "— 111" (someone without a name is "alguien").
  for (const n of [111, 222, 333, 444, 555]) F.initDataDB({ chat: G, sender: `${n}@lid`, senderJid: `${n}@s.whatsapp.net`, pushName: String(n) });
});
let k = 0;
// A test that numbers or counts what's published goes in a group of its own (chat), and one that counts someone's
// ratings, with someone of its own: the posts are numbered per group and the ratings are the person's in every group,
// and run in another order (node --test --test-randomize), a test found what another left, or nothing.
const msg = (sender, text, quoted = null, chat = G) => ({ chat, sender, text, isGroup: true, key: { id: `K${++k}` }, quoted });
// A quoted message as lib/wa-socket.js builds it: its id, who sent it and its text (the caption, if it's a photo).
const cita = (sender, text, extra = {}) => ({ id: `Q${++k}`, sender, text, fromMe: false, isBaileys: false, ...extra });
const cliente = () => conexion.client;
const ultimo = () => ultimoEnviado().msg.text;
const correr = (sender, command, text = "", { quoted = null, chat = G, ...extra } = {}) =>
  Cmd.run(msg(sender, text, quoted, chat), { client: cliente(), command, args: text.trim() ? text.trim().split(/\s+/) : [], text, isMod: false, ...extra });

test("compraventa: detección de hashtag y precio", () => {
  assert.deepEqual(C.detectarPublicacion("#vendo bici rodado 26 $ 4.000 Pocitos"), { tipo: "vendo", texto: "bici rodado 26 $ 4.000 Pocitos" });
  assert.deepEqual(C.detectarPublicacion("Hola! #busco heladera chica"), { tipo: "compro", texto: "Hola! heladera chica" });
  assert.equal(C.detectarPublicacion("vendo sin numeral"), null);
  assert.equal(C.detectarPublicacion("#vendox"), null);
  assert.equal(C.detectarPrecio("bici $ 4.000 Pocitos"), "$ 4.000");
  assert.equal(C.detectarPrecio("celular USD 200 usado"), "USD 200");
  assert.equal(C.detectarPrecio("mesa 1500 pesos"), "1500 pesos");
  assert.equal(C.detectarPrecio("tele u$s 350"), "u$s 350");
  assert.equal(C.detectarPrecio("ropero de pino, $ 3.000, Malvín"), "$ 3.000", "la coma de la oración no es parte del precio");
  assert.equal(C.detectarPrecio("regalo perro"), "");
});

// A hashtag is put on purpose: an accent on any of its vowels doesn't make it another, as with a command's name.
test("compraventa: un hashtag con un tilde de más es el mismo", () => {
  assert.deepEqual(C.detectarPublicacion("#Vendó bici rodado 26 $ 4.000"), { tipo: "vendo", texto: "bici rodado 26 $ 4.000" });
  assert.deepEqual(C.detectarPublicacion("#ventá mesa de luz $ 800"), { tipo: "vendo", texto: "mesa de luz $ 800" });
  assert.deepEqual(C.detectarPublicacion("Hola! #búsco heladera chica"), { tipo: "compro", texto: "Hola! heladera chica" });
  assert.deepEqual(C.detectarPublicacion("#necesíto monitor"), { tipo: "compro", texto: "monitor" });
  assert.deepEqual(C.detectarPublicacion("#Compró bici"), { tipo: "compro", texto: "bici" });
  assert.equal(C.detectarPublicacion("#vendóx"), null);
});

test("compraventa: publicar por hashtag, catálogo, búsqueda, detalle y alertas", async () => {
  const chat = "compraventa-publicar@g.us";
  const en = (sender, command, text = "") => correr(sender, command, text, { chat });
  const pasa = (sender, text) => Hook.before(msg(sender, text, null, chat), { client: cliente() });
  await en("333@lid", "avisame", "heladera");
  assert.match(ultimo(), /te menciono cuando alguien publique algo con "heladera"/);
  await pasa("111@lid", "#vendo bici rodado 26 $ 4.000 Pocitos");
  assert.match(ultimo(), /🏷️ \*Vendo #1\* registrada\. Precio: \$ 4\.000\./);
  const p1 = F.getPublicacion(chat, 1);
  assert.deepEqual([p1.tipo, p1.texto, p1.precio, p1.estado, p1.usuario], ["vendo", "bici rodado 26 $ 4.000 Pocitos", "$ 4.000", "activa", "111@lid"]);
  await pasa("222@lid", "#compro heladera chica que ande");
  const enviados = globalThis.enviados;
  assert.match(enviados[enviados.length - 2].msg.text, /🔎 \*Compro #2\* registrada\./);
  assert.match(ultimo(), /🔔 @333: apareció algo que buscabas\. Compro #2: heladera chica que ande/);
  assert.deepEqual(ultimoEnviado().msg.mentions, ["333@lid"]);
  // An ad for sale gets in with what it is and its price: without one, it's told what it lacks, and nothing is kept.
  await pasa("111@lid", "#vendo mesa de luz");
  assert.equal(ultimo(), "❌ Para entrar al catálogo, a tu aviso le falta el precio. Por ejemplo: #vendo bici rodado 26, $ 4.000, Pocitos");
  await pasa("111@lid", "#vendo $ 800");
  assert.equal(ultimo(), "❌ Para entrar al catálogo, a tu aviso le falta decir qué es. Por ejemplo: #vendo bici rodado 26, $ 4.000, Pocitos");
  await pasa("111@lid", "#vendo todo");
  assert.equal(ultimo(), "❌ Para entrar al catálogo, a tu aviso le falta decir qué es y el precio. Por ejemplo: #vendo bici rodado 26, $ 4.000, Pocitos");
  assert.equal(F.getPublicacion(chat, 3), null);
  await pasa("111@lid", "#vendo mesa de luz $ 800");
  assert.equal(ultimo(), "🏷️ *Vendo #3* registrada. Precio: $ 800. Se ve con .vendo. Cuando se concrete, respondé este mensaje con .vendido (o .baja para sacarla).");
  await pasa("111@lid", "che, alguien sabe algo?");
  assert.match(ultimo(), /Vendo #3\* registrada/, "sin hashtag no pasa nada");
  await en("111@lid", "vendo");
  assert.match(ultimo(), /🏷️ \*EN VENTA\* \(2\)\n\*#3\* mesa de luz \$ 800 — 111\n\*#1\* bici rodado 26 \$ 4\.000 Pocitos — 111/);
  assert.deepEqual(ultimoEnviado().msg.mentions, [], "el listado nombra, no etiqueta");
  await en("111@lid", "compro");
  assert.match(ultimo(), /🔎 \*SE BUSCA\* \(1\)\n\*#2\* heladera chica que ande — 222/);
  await en("111@lid", "catalogo");
  assert.match(ultimo(), /SE BUSCA[\s\S]*EN VENTA/, "lo que se busca va primero");
  await en("111@lid", "buscar", "Bici");
  assert.match(ultimo(), /Resultados para "Bici"\* \(1\)\n🏷️ \*#1\* bici/);
  await en("111@lid", "buscar", "lavarropas");
  assert.match(ultimo(), /Nada activo con "lavarropas"\. Con \.avisame lavarropas/);
  await en("111@lid", "catalogo", "1");
  assert.match(ultimo(), /🏷️ \*Vendo #1\* · activa\nbici rodado 26 \$ 4\.000 Pocitos\nPrecio: \$ 4\.000 · Publicó @111 hace/);
  await en("111@lid", "catalogo", "99");
  assert.match(ultimo(), /No hay ninguna publicación #99/);
  await en("222@lid", "vendo", "silla de oficina $ 2.500");
  assert.match(ultimo(), /Vendo #4\* registrada\. Precio: \$ 2\.500/);
  await en("222@lid", "mias");
  assert.match(ultimo(), /Tus publicaciones activas\* \(2\)/);
  await en("333@lid", "avisame");
  assert.match(ultimo(), /Tus alertas: heladera\./);
  await en("333@lid", "avisame", "quitar heladera");
  assert.match(ultimo(), /saqué la alerta "heladera"/);
  await en("333@lid", "avisame", "ab");
  assert.match(ultimo(), /al menos 3 letras/);
  for (const w of ["uno", "dos", "tres", "cuatro", "cinco"]) await en("333@lid", "avisame", w);
  await en("333@lid", "avisame", "seis");
  assert.match(ultimo(), /Ya tenés 5 alertas/);
});

test("compraventa: estados, permisos y vencimiento", async () => {
  const chat = "compraventa-estados@g.us";
  const en = (sender, command, text = "", extra = {}) => correr(sender, command, text, { chat, ...extra });
  // The posts of the test before, in a group of their own: #1 and #3 are 111's, #2 and #4 are 222's.
  for (const [quien, tipo, texto] of [["111@lid", "vendo", "bici rodado 26 $ 4.000 Pocitos"], ["222@lid", "compro", "heladera chica que ande"], ["111@lid", "vendo", "mesa de luz $ 800"], ["222@lid", "vendo", "silla de oficina $ 2.500"]]) C.publicar(chat, quien, tipo, texto);
  await en("222@lid", "vendido", "1");
  assert.match(ultimo(), /La #1 no es tuya/);
  await en("222@lid", "vendido", "1", { isMod: true });
  assert.match(ultimo(), /la #1 quedó como concretada/);
  assert.equal(F.getPublicacion(chat, 1).estado, "vendida");
  await en("111@lid", "reservado", "1");
  assert.match(ultimo(), /ya está ✅ concretada\. Con \.sigue 1 la volvés a activar/);
  await en("111@lid", "sigue", "1");
  assert.equal(F.getPublicacion(chat, 1).estado, "activa");
  await en("111@lid", "reservado", "1");
  assert.equal(F.getPublicacion(chat, 1).estado, "reservada");
  await en("111@lid", "vendo");
  assert.match(ultimo(), /🔒 \*#1\*/);
  await en("111@lid", "baja", "3");
  assert.equal(F.getPublicacion(chat, 3).estado, "cerrada");
  await en("111@lid", "baja", "x");
  assert.match(ultimo(), /¿Cuál\? Respondé a la publicación y escribí \.baja, o poné el número/);
  const ahora = hoyALas(13);
  F.actualizarPublicacion(chat, 4, { actualizada: ahora - 8 * DIA });
  // What each pass sends to this group: a pass goes over every group, and another test's posts may be due as well.
  const aEsteGrupo = () => globalThis.enviados.filter((e) => e.chat === chat).map((e) => e.msg.text);
  globalThis.enviados = [];
  await C.chequearPublicaciones(ahora);
  assert.equal(aEsteGrupo().length, 1);
  assert.equal(aEsteGrupo()[0], "❓ @222, ¿sigue en pie tu vendo #4 (silla de oficina $ 2.500)? Respondé *sigue 4* para mantenerla, o *vendido 4* / *baja 4*. Si no, en 2 días la doy de baja.");
  assert.ok(F.getPublicacion(chat, 4).aviso > 0);
  await C.chequearPublicaciones(ahora + DIA);
  assert.equal(aEsteGrupo().length, 1, "todavía no venció el plazo para contestar");
  await C.chequearPublicaciones(ahora + 3 * DIA);
  assert.equal(F.getPublicacion(chat, 4).estado, "vencida");
  assert.equal(aEsteGrupo().length, 2);
  assert.equal(aEsteGrupo()[1], "⌛ Di de baja la #4 de @222 por falta de respuesta. Si sigue en pie, *sigue 4* la vuelve a activar.");
  await en("222@lid", "sigue", "4");
  assert.deepEqual([F.getPublicacion(chat, 4).estado, F.getPublicacion(chat, 4).aviso], ["activa", 0]);
  for (let i = 0; i < 10; i++) await en("333@lid", "vendo", `silla ${i} $ 100`);
  await en("333@lid", "vendo", "mesa ratona $ 100");
  assert.match(ultimo(), /Ya tenés 10 publicaciones activas/);
});

test("compraventa: calificaciones y reputación", async () => {
  const miembros = [111, 222, 333, 444, 555].map((n) => ({ id: `${n}@lid`, admin: null }));
  const cal = (sender, text) => Cal.run(msg(sender, text), { client: cliente(), command: "calificar", args: text.split(/\s+/), text, participants: miembros });
  await cal("222@lid", "@111 5 buen vendedor, rápido");
  assert.match(ultimo(), /⭐⭐⭐⭐⭐ Calificaste a @111: "buen vendedor, rápido"\. Ahora tiene 5,0 de 5 \(1 calificación\)\./);
  await cal("333@lid", "@111 4");
  assert.match(ultimo(), /Ahora tiene 4,5 de 5 \(2 calificaciones\)/);
  await cal("333@lid", "@111 2 me arrepentí");
  assert.match(ultimo(), /Actualicé tu calificación de este mes para @111/);
  assert.deepEqual(F.reputacionDe("111@lid"), { promedio: 3.5, cantidad: 2 });
  await cal("111@lid", "@111 5");
  assert.match(ultimo(), /A vos mismo no/);
  await cal("111@lid", "@222 9");
  assert.match(ultimo(), /van de 1 a 5/);
  await cal("111@lid", "5 sin mencion");
  assert.match(ultimo(), /¿A quién\?/);
  await cal("111@lid", "@314159 5"); // nobody: another test makes 999
  assert.match(ultimo(), /No conozco a esa persona/);
  await Cal.run(msg("222@lid", "@111"), { client: cliente(), command: "reputacion", args: ["@111"], text: "@111" });
  assert.match(ultimo(), /⭐ Reputación de @111: \*3,5 de 5 \(2 calificaciones\)\*\n⭐⭐ "me arrepentí" — @333\n⭐⭐⭐⭐⭐ "buen vendedor, rápido" — @222/);
  await Cal.run(msg("333@lid", ""), { client: cliente(), command: "reputacion", args: [], text: "" });
  assert.match(ultimo(), /Tu reputación: todavía sin calificaciones/);
  // The profile, in a group where 111 has one post up: the reputation is the same in every group.
  const chat = "compraventa-reputacion@g.us";
  C.publicar(chat, "111@lid", "vendo", "bici rodado 26 $ 4.000 Pocitos");
  assert.match(Pf.textoPerfil(chat, "111@lid", F.getUser("111@lid")).texto, /⭐ Reputación: 3,5 de 5 \(2 calificaciones\)\n🏷️ 1 publicación activa/);
});

test("compraventa: reglas y plantilla", async () => {
  const Reglas = (await import("../plugins/grupo-reglas.js")).default;
  const run = (sender, command, text, isAdmin) => Reglas.run(msg(sender, text), { client: cliente(), command, args: text.trim() ? text.trim().split(/\s+/) : [], text, isAdmin });
  await run("111@lid", "reglas", "", false);
  assert.match(ultimo(), /no tiene reglas cargadas/);
  await run("111@lid", "reglas", "set no se aceptan reventas", false);
  assert.equal(ultimo(), txt.onlyAdmin);
  await run("111@lid", "reglas", "set 1. Publicá con precio y zona\n2. Nada de reventas", true);
  assert.match(ultimo(), /reglas cargadas/);
  await run("222@lid", "reglas", "", false);
  assert.match(ultimo(), /📋 \*Reglas del grupo\*\n\n1\. Publicá con precio y zona\n2\. Nada de reventas/);
  const aviso = Reg.avisoReglasParaNuevos(G, ["444@lid", { id: "555@s.whatsapp.net" }]);
  assert.match(aviso.texto, /Bienvenid@s @444 @555[\s\S]*1\. Publicá con precio y zona/);
  assert.deepEqual(aviso.mentions, ["444@lid", "555@s.whatsapp.net"]);
  await run("111@lid", "plantilla", "", false);
  assert.match(ultimo(), /📝 \*Para publicar, este formato:\*\n#vendo qué es · precio · zona/);
  await run("111@lid", "plantilla", "set #vendo artículo | precio | barrio | foto", true);
  await run("111@lid", "plantilla", "", false);
  assert.match(ultimo(), /#vendo artículo \| precio \| barrio \| foto/);
  await run("111@lid", "reglas", "borrar", true);
  assert.equal(Reg.avisoReglasParaNuevos(G, ["444@lid"]), null);
  await run("111@lid", "reglas", "", false);
  assert.match(ultimo(), /no tiene reglas cargadas/);
});

test("compraventa: el horario del grupo cierra y abre solo", async () => {
  const cambios = [];
  const cliente2 = { ...cliente(), groupSettingUpdate: async (jid, estado) => cambios.push([jid, estado]) };
  const HGp = (await import("../plugins/grupo-horario.js")).default;
  const en = (h, min = 0) => new Date(2026, 8, 5, h, min);
  await HGp.run(msg("111@lid", ""), { client: cliente2, text: "" });
  assert.match(ultimo(), /no tiene horario/);
  await HGp.run(msg("111@lid", "a la noche"), { client: cliente2, text: "a la noche" });
  assert.match(ultimo(), /No entendí el horario/);
  assert.ok(HG.fijarHorarioGrupo(G, "8:00-22:00").ok);
  assert.equal(F.getChat(G).horarioGrupo, "08:00-22:00");
  assert.equal(await HG.chequearHorariosGrupo(en(23), cliente2), 1);
  assert.deepEqual(cambios, [[G, "announcement"]]);
  assert.equal(F.getChat(G).grupoCerradoPorHorario, 1);
  assert.match(ultimo(), /🌙 Grupo cerrado hasta las 08:00/);
  assert.equal(await HG.chequearHorariosGrupo(en(23, 30), cliente2), 0, "no repite el cierre");
  assert.equal(await HG.chequearHorariosGrupo(en(9), cliente2), 1);
  assert.deepEqual(cambios.at(-1), [G, "not_announcement"]);
  assert.match(ultimo(), /☀️ Grupo abierto\. Horario: de 08:00 a 22:00/);
  assert.equal(F.getChat(G).grupoCerradoPorHorario, 0);
  assert.equal(await HG.chequearHorariosGrupo(en(12), cliente2), 0);
  await HG.chequearHorariosGrupo(en(2), cliente2);
  assert.equal(F.getChat(G).grupoCerradoPorHorario, 1);
  await HG.quitarHorarioGrupo(G, cliente2);
  assert.deepEqual(cambios.at(-1), [G, "not_announcement"]);
  assert.deepEqual([F.getChat(G).horarioGrupo, F.getChat(G).grupoCerradoPorHorario], ["", 0]);
  assert.match(HG.textoHorarioGrupo(G), /no tiene horario/);
});

test("compraventa: los admins corrigen calificaciones maliciosas", async () => {
  const run = (sender, text, extra = {}) => Cal.run(msg(sender, text), { client: cliente(), command: "calificaciones", args: text.trim() ? text.trim().split(/\s+/) : [], text, isAdmin: false, isOwner: false, ...extra });
  // 131 has two ratings from this group (from 222 and 333) and a third one made in another group: someone of its own,
  // as another test rates 111, and the ratings' numbers as they came out (they're numbered across every group).
  const PARA = "131@lid";
  F.initDataDB({ chat: G, sender: PARA, senderJid: "", pushName: "131" });
  F.guardarCalificacion(G, "222@lid", PARA, 5, "buen vendedor, rápido", 0);
  F.guardarCalificacion(G, "333@lid", PARA, 2, "me arrepentí", 0);
  const otra = F.guardarCalificacion("otro@g.us", "444@lid", PARA, 1, "estafador", 0);
  assert.equal(otra.actualizada, false);
  const [n1, n2, n3] = ["222@lid", "333@lid", "444@lid"].map((de) => db.prepare("SELECT id FROM calificaciones WHERE de = ? AND para = ?").get(de, PARA).id);
  await run("222@lid", "@131");
  const lista = ultimo();
  assert.match(lista, /⭐ Calificaciones de @131 \(3, promedio 2,7 de 5 \(3 calificaciones\)\):/);
  // whoever rated goes by name: tagging the whole list notified each of them every time someone looked
  assert.match(lista, new RegExp(`\\*#${n3}\\* ⭐ "estafador" — 444 · hace .* · en otro grupo`));
  assert.match(lista, new RegExp(`\\*#${n2}\\* ⭐⭐ "me arrepentí" — 333 · `));
  assert.deepEqual(ultimoEnviado().msg.mentions, [PARA], "solo se arroba a quien se consulta");
  assert.match(lista, /Admins: \.calificaciones borrar N/);
  // an ordinary person can't delete someone else's
  await run("222@lid", `borrar ${n2}`);
  assert.match(ultimo(), /Solo un admin del grupo, quien la hizo, o el owner puede borrar/);
  // an admin of this group can't touch one made in another group
  await run("222@lid", `borrar ${n3}`, { isAdmin: true });
  assert.match(ultimo(), new RegExp(`La #${n3} se hizo en otro grupo`));
  // ... but can edit and delete the ones from here
  await run("222@lid", `editar ${n2} 4 se arregló`, { isAdmin: true });
  assert.match(ultimo(), new RegExp(`✏️ La calificación #${n2} de @333 a @131 quedó en ⭐⭐⭐⭐ "se arregló"\\. @131 ahora tiene 3,3 de 5`));
  assert.deepEqual([F.getCalificacion(n2).estrellas, F.getCalificacion(n2).comentario], [4, "se arregló"]);
  await run("222@lid", `editar ${n2} 9`, { isAdmin: true });
  assert.match(ultimo(), /van de 1 a 5/);
  await run("222@lid", "borrar 99", { isAdmin: true });
  assert.match(ultimo(), /No hay ninguna calificación #99/);
  await run("222@lid", "borrar x", { isAdmin: true });
  assert.match(ultimo(), /¿Cuál\? Poné el número/);
  // the owner can handle one from another group
  await run("222@lid", `borrar ${n3}`, { isOwner: true });
  assert.match(ultimo(), new RegExp(`🗑️ Borré la calificación #${n3} \\(⭐ de @444 a @131\\)\\. @131 ahora tiene 4,5 de 5 \\(2 calificaciones\\)`));
  assert.equal(F.getCalificacion(n3), null);
  // whoever made it can delete their own
  await run("333@lid", `borrar ${n2}`);
  assert.match(ultimo(), new RegExp(`Borré la calificación #${n2}`));
  await run("333@lid", `borrar ${n1}`);
  assert.match(ultimo(), /Solo un admin del grupo/);
  await run(PARA, "");
  assert.match(ultimo(), /⭐ Tus calificaciones \(1, promedio 5,0 de 5/);
});

// In a group that lists people by number, a quoted message comes with its author's number: the post goes under the LID
// the database knows for it, as everything else of theirs.
test("compraventa: publicar respondiendo un mensaje que trae el número de su autor lo deja bajo su LID", async () => {
  F.initDataDB({ chat: G, sender: "778@lid", senderJid: "59899000778@s.whatsapp.net", pushName: "Vende" });
  await correr("778@lid", "vendo", "", { quoted: cita("59899000778@s.whatsapp.net", "bici rodado 26, $ 4.000") });
  assert.deepEqual([F.publicacionesDe(G, "778@lid").length, F.publicacionesDe(G, "59899000778@s.whatsapp.net").length], [1, 0]);
});

test("compraventa: publicar respondiendo a un mensaje", async () => {
  const chat = "compraventa-respondiendo@g.us";
  const en = (sender, command, text = "", extra = {}) => correr(sender, command, text, { chat, ...extra });
  // The case that started all this: a photo with the description in its caption, and its owner posts it by replying.
  const foto = cita("444@lid", "ropero de pino, $ 3.000, Malvín");
  await en("444@lid", "vendo", "", { quoted: foto });
  const suyas = F.publicacionesDe(chat, "444@lid");
  assert.equal(suyas.length, 1);
  assert.equal(suyas[0].texto, "ropero de pino, $ 3.000, Malvín");
  assert.equal(suyas[0].precio, "$ 3.000");
  assert.equal(suyas[0].messageId, foto.id, "la publicación apunta a la foto, no al mensaje del comando");

  // a mod posts someone else's photo: it's filed under their name, and the hashtag isn't repeated in the text
  await en("111@lid", "vendo", "", { quoted: cita("555@lid", "#vendo heladera Consul, $ 6.000"), isMod: true });
  const de555 = F.publicacionesDe(chat, "555@lid");
  assert.equal(de555.length, 1);
  assert.equal(de555[0].texto, "heladera Consul, $ 6.000");
  assert.match(ultimo(), /Queda a nombre de @555/);

  // an ordinary person can't post someone else's
  await en("222@lid", "vendo", "", { quoted: cita("555@lid", "mesa ratona $ 900") });
  assert.match(ultimo(), /solo quien lo mandó, o un moderador/);
  assert.equal(F.publicacionesDe(chat, "555@lid").length, 1, "no se creó nada");

  // a photo with no description can't be posted
  await en("444@lid", "vendo", "", { quoted: cita("444@lid", "") });
  assert.match(ultimo(), /no tiene descripción/);

  // replying to one of the bot's messages does NOT post: it shows the catalogue, which is what the person expected
  await en("444@lid", "vendo", "", { quoted: cita("bot@lid", "🏷️ *EN VENTA* (4)", { fromMe: true }) });
  assert.match(ultimo(), /EN VENTA/);

  // the same message isn't posted twice (it already went through the #vendo hook, or through another mod)
  await en("444@lid", "vendo", "", { quoted: foto });
  assert.match(ultimo(), /ya es la publicación/);

  // .vender, the way people say it, does the same as .vendo
  await en("666@lid", "vender", "", { quoted: cita("666@lid", "silla de pino $ 500") });
  const de666 = F.publicacionesDe(chat, "666@lid");
  assert.equal(de666.length, 1);
  assert.equal(de666[0].tipo, "vendo", "se publica como venta, no con un tipo nuevo");
  assert.equal(de666[0].texto, "silla de pino $ 500");

  // .compro too
  await en("555@lid", "compro", "", { quoted: cita("555@lid", "monitor 24 pulgadas") });
  assert.equal(F.publicacionesDe(chat, "555@lid").find((p) => p.tipo === "compro")?.texto, "monitor 24 pulgadas");

  // regression: replying to nothing and with no text still gives the catalogue
  await en("444@lid", "vendo");
  assert.match(ultimo(), /EN VENTA/);

  // regression: replying AND with text, it posts yours under your name (as always)
  await en("111@lid", "vendo", "silla gamer $ 5.000", { quoted: cita("555@lid", "cualquier cosa") });
  assert.ok(
    F.publicacionesDe(chat, "111@lid").some((p) => p.texto === "silla gamer $ 5.000"),
    "el texto tipeado manda sobre el citado",
  );
});

test("compraventa: cerrar respondiendo a la publicación", async () => {
  const foto = cita("444@lid", "bicicleta playera $ 2.000");
  await correr("444@lid", "vendo", "", { quoted: foto });
  const numero = F.publicacionesDe(G, "444@lid").find((p) => p.texto.startsWith("bicicleta")).numero;

  // replying to the original message, without giving the number
  await correr("444@lid", "vendido", "", { quoted: foto });
  assert.match(ultimo(), new RegExp(`la #${numero} quedó como concretada`));
  assert.equal(F.getPublicacion(G, numero).estado, "vendida");

  // replying to the bot's confirmation, which is what people actually answer
  const otra = cita("444@lid", "monopatín eléctrico $ 8.000");
  await correr("444@lid", "vendo", "", { quoted: otra });
  const n2 = F.publicacionesDe(G, "444@lid").find((p) => p.texto.startsWith("monopatín")).numero;
  const confirmacion = F.getPublicacion(G, n2).mensajeBot;
  assert.ok(confirmacion, "se guardó el id del mensaje de confirmación");
  await correr("444@lid", "baja", "", { quoted: cita("bot@lid", "…", { id: confirmacion, fromMe: true }) });
  assert.equal(F.getPublicacion(G, n2).estado, "cerrada");

  // regression: with the number it still works the same
  await correr("444@lid", "sigue", String(n2));
  assert.equal(F.getPublicacion(G, n2).estado, "activa");

  // replying to just any message isn't enough
  await correr("444@lid", "vendido", "", { quoted: cita("222@lid", "qué lindo día") });
  assert.match(ultimo(), /¿Cuál\? Respondé a la publicación/);

  // ni responder nada
  await correr("444@lid", "vendido");
  assert.match(ultimo(), /¿Cuál\? Respondé a la publicación/);
});

test("compraventa: .catalogo lista todo y muestra el detalle de una", async () => {
  const chat = "compraventa-catalogo@g.us";
  const en = (text = "") => correr("111@lid", "catalogo", text, { chat });
  C.publicar(chat, "111@lid", "vendo", "bici rodado 26 $ 4.000 Pocitos");
  C.publicar(chat, "222@lid", "compro", "heladera chica que ande");
  await en();
  assert.match(ultimo(), /SE BUSCA[\s\S]*EN VENTA/);
  assert.match(ultimo(), /Detalle: \.catalogo N/, "el pie ya no nombra .publicacion");
  await en("1");
  assert.match(ultimo(), /\*Vendo #1\*/);
  await en("99");
  assert.match(ultimo(), /No hay ninguna publicación #99/);
  await en("bici");
  assert.match(ultimo(), /EN VENTA/, "lo que no es un número muestra el catálogo entero");
});

// .catalogo numero: each post with the phone number of whoever posted it, so whoever wants it writes to them without
// tagging them. The number the group lists them with and no other: the one their row has may be one they had before,
// someone else's by now, and one the group doesn't show isn't the bot's to show.
test("compraventa: .catalogo numero lleva el teléfono de quien publicó, el que muestra el grupo, sin arrobar a nadie", async () => {
  const chat = "compraventa-telefonos@g.us";
  // Each one the way a group may list them: by LID with the number apart, by number with the LID apart, by LID alone.
  // 444 isn't in it. Their rows have other numbers ("111@s.whatsapp.net" and so on, from before()). And 777 posted
  // under their number, before the group listed people by LID: they're found by it.
  const PN = "59899000777@s.whatsapp.net";
  F.initDataDB({ chat, sender: PN, senderJid: PN, pushName: "777" });
  const participants = [
    { id: "111@lid", phoneNumber: "59899000111@s.whatsapp.net", admin: null },
    { id: "59899000222@s.whatsapp.net", lid: "222@lid", admin: null },
    { id: "333@lid", admin: null },
    { id: "777@lid", phoneNumber: PN, admin: null },
  ];
  const en = (text, extra = { participants }) => correr("555@lid", "catalogo", text, { chat, ...extra });
  C.publicar(chat, "111@lid", "vendo", "bici rodado 26 $ 4.000 Pocitos");
  C.publicar(chat, "222@lid", "vendo", "mesa de luz $ 800");
  C.publicar(chat, "333@lid", "compro", "heladera chica que ande");
  C.publicar(chat, "444@lid", "vendo", "silla de escritorio $ 1.500");
  C.publicar(chat, PN, "vendo", "lámpara de pie $ 900");

  await en("numero");
  assert.deepEqual(ultimoEnviado().msg, {
    text: [
      `${C.TIPOS.compro.emoji} *SE BUSCA* (1)`,
      "*#3* heladera chica que ande — 333 (sin número)",
      "",
      `${C.TIPOS.vendo.emoji} *EN VENTA* (4)`,
      "*#5* lámpara de pie $ 900 — +59899000777 (777)",
      "*#4* silla de escritorio $ 1.500 — 444 (sin número)",
      "*#2* mesa de luz $ 800 — +59899000222 (222)",
      "*#1* bici rodado 26 $ 4.000 Pocitos — +59899000111 (111)",
      "",
      "Detalle: .catalogo N numero · buscar: .buscar <palabra> · avisos: .avisame <palabra>",
    ].join("\n"),
    mentions: [],
  });
  // Its detail too, which otherwise tags them: with the word after the number or before it, accented or not.
  for (const pedido of ["1 numero", "Números 1"]) {
    await en(pedido);
    assert.match(ultimoEnviado().msg.text, /\nPrecio: \$ 4\.000 · Publicó \+59899000111 \(111\) hace /, pedido);
    assert.deepEqual(ultimoEnviado().msg.mentions, [], pedido);
  }
  // Without the group's list (it didn't come), nobody's: not the ones their rows have either.
  for (const sinLista of [{}, { participants: [] }]) {
    await en("numero", sinLista);
    assert.doesNotMatch(ultimoEnviado().msg.text, /\+\d/);
    assert.match(ultimoEnviado().msg.text, /— 111 \(sin número\)\n/);
  }

  // Without the word, as ever: by name, with the foot telling how to see the numbers, and the detail tags its author.
  await en("");
  assert.match(ultimoEnviado().msg.text, /\n\*#1\* bici rodado 26 \$ 4\.000 Pocitos — 111\n/);
  assert.match(ultimoEnviado().msg.text, /\nDetalle: \.catalogo N · teléfonos: \.catalogo numero · buscar: \.buscar <palabra> · avisos: \.avisame <palabra>$/);
  await en("1");
  assert.match(ultimoEnviado().msg.text, /· Publicó @111 hace /);
  assert.deepEqual(ultimoEnviado().msg.mentions, ["111@lid"]);
});

test("compraventa: quedaron solo los comandos que se usan, más .vender y .bajar como alias de .vendo y .baja", () => {
  // With the ones that correct a post: .precio, .editar and its other name, .corregir
  // (test/compraventa-corregir.test.mjs).
  assert.deepEqual(Cmd.cmd, ["vendo", "vender", "compro", "catalogo", "buscar", "vendido", "baja", "bajar", "reservado", "sigue", "precio", "editar", "corregir", "mias", "avisame"]);
  // The tests call Cmd.run with the command directly, never through plugin.cmd: without this check, half of
  // plugin.cmd could be deleted and the suite would stay green.
  for (const viejo of ["busco", "publicaciones", "publicacion", "publicación", "conseguido", "mispublicaciones", "alertas"]) {
    assert.ok(!Cmd.cmd.includes(viejo), `.${viejo} sigue declarado`);
  }
});

test("compraventa: un texto enorme no traba el bot (precio, publicación y búsqueda)", () => {
  // A 64.000-character "#vendo 1.1.1.1…" held the whole bot for 13 s: the price regex was quadratic, the text had no
  // ceiling, and .buscar normalised every post again for each word of the search.
  let antes = performance.now();
  assert.equal(C.detectarPrecio("1.".repeat(32000)), "");
  assert.ok(performance.now() - antes < 300, `el precio tardó ${Math.round(performance.now() - antes)} ms`);

  const r = C.publicar(G, "666@lid", "vendo", `bici rodado 26 $ 4.000 ${"impecable ".repeat(6000)}`);
  assert.ok(r.ok);
  assert.equal(F.getPublicacion(G, r.numero).texto.length, C.COMPRAVENTA.MAX_LARGO_TEXTO);
  assert.equal(r.precio, "$ 4.000", "el precio, que viene al principio, queda");
  assert.match(r.mensaje, /\nEra muy larga: guardé las primeras 1000 letras\.$/);

  antes = performance.now();
  const busqueda = C.textoBusqueda(G, "bici impecable ".repeat(5000));
  assert.ok(performance.now() - antes < 300, `la búsqueda tardó ${Math.round(performance.now() - antes)} ms`);
  assert.match(busqueda.texto, /^🔎 \*Resultados para "bici impecable bici impecable .{0,40}…"\*/, "repite la búsqueda recortada");
});

test("compraventa: el «¿sigue en pie?» se contesta renovando, también una reservada", async () => {
  // .sigue on an active post answered "ya está activa" and changed nothing: two days later it was taken down for lack
  // of an answer. A reserved one couldn't keep its reservation either (.sigue frees it, .reservado said "ya está").
  const V = "vigencia@g.us";
  const ahora = hoyALas(13);
  const preguntas = [];
  const cliente2 = { sendMessage: async (chat, mensaje) => (chat === V && preguntas.push(mensaje.text), { key: { id: "x" } }) };

  const activa = C.publicar(V, "777@lid", "vendo", "bici playera $ 2.000").numero;
  F.actualizarPublicacion(V, activa, { actualizada: ahora - 8 * DIA });
  await C.chequearPublicaciones(ahora, cliente2);
  assert.match(preguntas.at(-1), new RegExp(`Respondé \\*sigue ${activa}\\* para mantenerla, o \\*vendido`));
  assert.equal(C.cambiarEstado(V, activa, "777@lid", false, "sigue", ahora).mensaje, `👍 La #${activa} sigue activa. Te vuelvo a preguntar en ${C.COMPRAVENTA.DIAS_VIGENCIA} días.`);
  await C.chequearPublicaciones(ahora + 3 * DIA, cliente2);
  assert.equal(F.getPublicacion(V, activa).estado, "activa", "no la dio de baja");

  const reservada = C.publicar(V, "777@lid", "vendo", "mesa de luz $ 800").numero;
  C.cambiarEstado(V, reservada, "777@lid", false, "reservado", ahora);
  F.actualizarPublicacion(V, reservada, { actualizada: ahora - 8 * DIA });
  await C.chequearPublicaciones(ahora, cliente2);
  assert.match(preguntas.at(-1), new RegExp(`Respondé \\*reservado ${reservada}\\* para mantenerla reservada, \\*sigue ${reservada}\\* si vuelve a estar libre`));
  assert.equal(C.cambiarEstado(V, reservada, "777@lid", false, "reservado", ahora).mensaje, `🔒 La #${reservada} sigue reservada. Te vuelvo a preguntar en ${C.COMPRAVENTA.DIAS_VIGENCIA} días.`);
  assert.deepEqual([F.getPublicacion(V, reservada).estado, F.getPublicacion(V, reservada).aviso], ["reservada", 0]);
  assert.match(C.cambiarEstado(V, reservada, "777@lid", false, "sigue", ahora).mensaje, /sigue activa/, ".sigue la libera, como antes");
});

test("compraventa: reactivar una publicación respeta el tope de activas", () => {
  const V = "tope@g.us";
  // Someone of its own: initDataDB keeps the name a row already has, and another test makes 888 with another one.
  const NICO = "880@lid";
  F.initDataDB({ chat: V, sender: NICO, senderJid: "", pushName: "Nico" });
  const numeros = Array.from({ length: C.COMPRAVENTA.MAX_ACTIVAS_POR_PERSONA }, (_, i) => C.publicar(V, NICO, "vendo", `silla ${i} $ 100`).numero);
  assert.ok(C.cambiarEstado(V, numeros[0], NICO, false, "baja").ok);
  assert.ok(C.publicar(V, NICO, "vendo", "mesa ratona $ 100").ok, "con una menos, se puede publicar otra");
  assert.equal(C.cambiarEstado(V, numeros[0], NICO, false, "sigue").error, `La #${numeros[0]} no se puede reactivar: ya tenés ${C.COMPRAVENTA.MAX_ACTIVAS_POR_PERSONA} publicaciones activas. Cerrá alguna con .vendido N o .baja N.`);
  assert.match(C.cambiarEstado(V, numeros[0], "999@lid", true, "sigue").error, /Nico ya tiene 10 publicaciones activas/, "tampoco un moderador");
  assert.equal(F.getPublicacion(V, numeros[0]).estado, "cerrada");
  assert.equal(F.contarPublicacionesActivas(V, NICO), C.COMPRAVENTA.MAX_ACTIVAS_POR_PERSONA);
});

test("compraventa: solo se califica a alguien del grupo", async () => {
  // From a group the person isn't in, a typed number was enough to leave a one-star "estafador" on their reputation,
  // which the admins of the person's own group couldn't remove.
  F.initDataDB({ chat: "otro@g.us", sender: "999@lid", senderJid: "59899999999@s.whatsapp.net" });
  const calificar = (participants) => Cal.run(msg("222@lid", "@999 1 estafador"), { client: cliente(), command: "calificar", args: ["@999", "1", "estafador"], text: "@999 1 estafador", participants });
  await calificar([{ id: "111@lid" }, { id: "222@lid" }]);
  assert.equal(ultimo(), "❌ Solo podés calificar a alguien de este grupo.");
  await calificar([{ id: "222@lid" }, { id: "59899999999@s.whatsapp.net" }]);
  assert.match(ultimo(), /^⭐ Calificaste a @999: "estafador"/, "aunque el grupo lo liste por número");
});

// ---------- tanda 5b ----------

test("compraventa: un .vendo bloqueado con .bladd tampoco se publica con #vendo ni suelto", async () => {
  const B = "bloqueos@g.us";
  for (const n of [111, 222]) F.initDataDB({ chat: B, sender: `${n}@lid`, senderJid: "", pushName: `P${n}` });
  F.updateChat(B, { blacklistMode: 1, games: 0, monedas: 0 }); // a sales group, so the loose "vendo…" is read too
  F.addToChatBlacklist(B, "vendo");
  const reacciones = [];
  const pasar = (sender, text, extra = {}) => Hook.before({ ...msg(sender, text), chat: B, react: async (e) => reacciones.push(e) }, { client: cliente(), chat: F.getChat(B), user: {}, isOwner: false, isMod: false, ...extra });
  await pasar("111@lid", "#vendo bici rodado 26 $ 4.000");
  await pasar("111@lid", "vendo bici rodado 26 $ 4.000");
  assert.equal(F.publicacionesActivas(B).length, 0);
  assert.deepEqual(reacciones, ["🔒", "🔒"], "como cuando se escribe el comando bloqueado");
  await pasar("222@lid", "#busco bici");
  assert.equal(F.publicacionesActivas(B).length, 1, ".compro no está bloqueado");
  await pasar("111@lid", "#vendo bici rodado 26 $ 4.000", { isOwner: true });
  assert.equal(F.publicacionesActivas(B, "vendo").length, 1, "el owner sí");
});

// A pass that outlasted the 5 minutes left the next one listing the posts it hadn't reached yet: both asked the seller.
test("compraventa: dos pasadas superpuestas le preguntan una sola vez a cada uno", async () => {
  const P = "pasadas@g.us";
  const gente = ["111@lid", "222@lid", "333@lid"];
  for (const quien of gente) F.initDataDB({ chat: P, sender: quien, senderJid: "" });
  const ahora = hoyALas(13);
  for (const quien of gente) for (const cosa of ["mesa", "silla"]) F.actualizarPublicacion(P, C.publicar(P, quien, "vendo", `${cosa} de ${quien} $ 100`).numero, { actualizada: ahora - 8 * DIA });
  const preguntas = [];
  const lento = { sendMessage: async (chat, contenido) => (await esperar(20), chat === P && preguntas.push(contenido), { key: { id: "x" } }) };
  const primera = C.chequearPublicaciones(ahora, lento);
  await esperar(30); // the second one starts with the first halfway
  const segunda = C.chequearPublicaciones(ahora + 1, lento);
  assert.equal((await primera) + (await segunda), 6, "las seis publicaciones, una vez cada una");
  assert.deepEqual(preguntas.map((c) => c.mentions).sort(), gente.map((quien) => [quien]), "una pregunta por persona");
  assert.deepEqual(preguntas.flatMap((c) => c.text.match(/\*#\d+\*/g)).sort(), ["*#1*", "*#2*", "*#3*", "*#4*", "*#5*", "*#6*"]);
});

// It may have been taken down for showing a phone number or an address, and anyone could still read it, forever.
test("compraventa: el detalle de una dada de baja lo ven solo quien la publicó y los moderadores", async () => {
  const r = C.publicar(G, "444@lid", "vendo", "celular $ 2.000, llamame al 099 123 456, vivo en Rivera 1234");
  await correr("222@lid", "baja", String(r.numero), { isMod: true });
  await correr("555@lid", "catalogo", String(r.numero));
  assert.equal(ultimo(), `🏷️ *Vendo #${r.numero}* · 🚫 retirada por un moderador\nYa no está publicada.`);
  await correr("444@lid", "catalogo", String(r.numero));
  assert.match(ultimo(), /llamame al 099 123 456/, "quien la publicó, sí");
  await correr("222@lid", "catalogo", String(r.numero), { isMod: true });
  assert.match(ultimo(), /llamame al 099 123 456/, "un moderador, sí");
});

// sendText turns every "@digits" into a real mention: one inside a post mentioned that person each time it was shown
// or suggested, and an alert word with one mentioned them on the spot.
test("compraventa: un @número en una publicación o en una alerta no menciona a nadie", async () => {
  const lid = "123456789012345@lid";
  F.initDataDB({ chat: G, sender: lid, senderJid: "", pushName: "Tercero" });
  const r = C.publicar(G, "111@lid", "vendo", "monopatín eléctrico, preguntale a @123456789012345 $ 9.000");
  assert.equal(F.getPublicacion(G, r.numero).texto, "monopatín eléctrico, preguntale a Tercero $ 9.000");
  const pedido = C.publicar(G, "555@lid", "compro", "monopatín");
  assert.doesNotMatch(pedido.sugerencias.texto, /@123456789012345/);
  assert.match(C.gestionarAlerta(G, "222@lid", ["@123456789012345"]).error, /sin @/);
  assert.equal(F.alertasDe(G, "222@lid").length, 0);
  assert.doesNotMatch(C.gestionarAlerta(G, "222@lid", ["quitar", "@123456789012345"]).error, /@\d/);
});

test("compraventa: quien se va del grupo se lleva sus publicaciones y sus alertas", async () => {
  const S = "salidas@g.us";
  F.initDataDB({ chat: S, sender: "777@lid", senderJid: "59899777777@s.whatsapp.net", pushName: "Se va" });
  F.initDataDB({ chat: S, sender: "888@lid", senderJid: "", pushName: "Se queda" });
  const a = C.publicar(S, "777@lid", "vendo", "mesa de jardín $ 2.000").numero;
  C.publicar(S, "777@lid", "compro", "sillas");
  C.publicar(S, "888@lid", "vendo", "lámpara $ 500");
  assert.ok(C.gestionarAlerta(S, "777@lid", ["heladera"]).ok);
  // The event may bring the number instead of the LID: the database says whose it is.
  assert.equal(C.limpiarVentasAlSalir(S, [{ id: "59899777777@s.whatsapp.net" }]), 3);
  assert.deepEqual(F.publicacionesActivas(S).map((p) => p.usuario), ["888@lid"]);
  assert.equal(F.getPublicacion(S, a).estado, "cerrada");
  assert.deepEqual(F.alertasDe(S, "777@lid"), []);
});

// Without admin WhatsApp refuses the change: it was asked again every 5 minutes, forever, nobody heard about it, and
// .horariogrupo off itself needed the bot to be admin.
test("compraventa: el horario del grupo sin admin avisa una vez, reintenta cada hora y se puede sacar", async () => {
  const H = "horario-sin-admin@g.us";
  F.initDataDB({ chat: H, sender: "111@lid", senderJid: "" });
  let pedidos = 0;
  let admin = false;
  const avisos = [];
  const cliente2 = {
    ...cliente(),
    groupSettingUpdate: async () => {
      pedidos++;
      if (!admin) throw new Error("not-authorized");
    },
    sendMessage: async (chat, contenido) => (chat === H && avisos.push(contenido.text), { key: { id: "x" } }),
  };
  const errorReal = console.error;
  console.error = () => {};
  try {
    assert.ok(HG.fijarHorarioGrupo(H, "8:00-22:00").ok);
    const noche = new Date(2026, 8, 5, 23, 0).getTime();
    for (let i = 0; i < 12; i++) await HG.chequearHorariosGrupo(new Date(noche + i * 5 * 60 * 1000), cliente2); // an hour
    assert.equal(pedidos, 1, "una vez por hora, no cada 5 minutos");
    assert.equal(avisos.length, 1);
    assert.match(avisos[0], /^🌙 No pude cerrar el grupo como dice el horario: para eso necesito ser admin\./);
    assert.match(HG.textoHorarioGrupo(H, noche), /⚠️ Desde .+ no lo puedo cumplir/);
    await HG.chequearHorariosGrupo(new Date(noche + 61 * 60 * 1000), cliente2);
    assert.deepEqual([pedidos, avisos.length], [2, 1], "a la hora reintenta, sin volver a avisar");

    admin = true; // given admin back
    await HG.chequearHorariosGrupo(new Date(noche + 122 * 60 * 1000), cliente2);
    assert.equal(F.getChat(H).grupoCerradoPorHorario, 1);
    assert.match(avisos.at(-1), /🌙 Grupo cerrado hasta las 08:00/);
    assert.doesNotMatch(HG.textoHorarioGrupo(H, noche), /⚠️/);

    admin = false; // and taken away again: .horariogrupo off works anyway
    const HGp = (await import("../plugins/grupo-horario.js")).default;
    assert.ok(!HGp.botAdmin, "sin admin, sacar el horario es justo lo que hace falta");
    await HGp.run({ ...msg("111@lid", "off."), chat: H }, { client: cliente2, text: "off." }); // a sign at the end, too
    assert.match(ultimo(), /Lo dejé cerrado porque no pude abrirlo \(no soy admin\): abrilo a mano\./);
    assert.equal(F.getChat(H).horarioGrupo, "");
  } finally {
    console.error = errorReal;
    await HG.quitarHorarioGrupo(H, { groupSettingUpdate: async () => {} });
  }
});

// sinMenciones took every "@" before a digit out of a post: "3@500 pesos" was kept as "3500 pesos", and that was its
// price. One that does tag, "3@50000", goes with a space: taken out, the digits came together, at 350000.
test("compraventa: una @ antes de un número que no arroba queda en la publicación, y en el precio", () => {
  const chat = "compraventa-arroba@g.us";
  F.initDataDB({ chat, sender: "667@lid", senderJid: "", pushName: "Persona667" });
  let r = C.publicar(chat, "667@lid", "vendo", "Vendo medias 3@500 pesos, escribime a pepe@163.com");
  assert.deepEqual([F.getPublicacion(chat, r.numero).texto, r.precio], ["Vendo medias 3@500 pesos, escribime a pepe@163.com", "500 pesos"]);
  r = C.publicar(chat, "667@lid", "vendo", "Vendo medias 3@50000 pesos");
  assert.deepEqual([F.getPublicacion(chat, r.numero).texto, r.precio], ["Vendo medias 3 50000 pesos", "50000 pesos"]);
});

// One message may bring someone's number and the next their LID. Compared as they came, whoever replied to their own
// photo with .vendo heard "Ese mensaje no es tuyo", couldn't close their own post nor read it once closed, got it
// suggested back as someone else's, and their own alert went off for it.
test("compraventa: quien publicó se reconoce por cualquiera de sus dos identidades", async () => {
  const chat = "compraventa-identidad@g.us";
  const [LID, PN] = ["666@lid", "59899000666@s.whatsapp.net"];
  F.initDataDB({ chat, sender: LID, senderJid: PN, pushName: "Persona666" });
  const correrEn = (sender, command, text = "", quoted = null) => Cmd.run({ ...msg(sender, text, quoted), chat }, { client: cliente(), command, args: text.trim() ? text.trim().split(/\s+/) : [], text, isMod: false });
  const foto = cita(LID, "Vendo tostadora violeta, $ 900, Malvín");
  await correrEn(PN, "vendo", "", foto); // the reply came with only the number
  assert.match(ultimo(), /registrada/);
  assert.doesNotMatch(ultimo(), /Queda a nombre de/, "es suya");
  const { numero } = F.getPublicacionPorMensaje(chat, foto.id);
  await correrEn(PN, "vendido", String(numero));
  assert.equal(ultimo(), `✅ Listo, la #${numero} quedó como concretada. ¡Que la disfrute!`);
  await correrEn(PN, "catalogo", String(numero));
  assert.match(ultimo(), /tostadora violeta/, "la ve aunque ya no esté publicada");

  await correrEn(LID, "avisame", "licuadora");
  await correrEn(LID, "vendo", "licuadora roja, $ 1.200, Pocitos");
  globalThis.enviados = [];
  await correrEn(PN, "compro", "licuadora roja");
  assert.doesNotMatch(ultimo(), /recuerdo que/, "no le sugiere lo suyo");
  await correrEn(PN, "vendo", "licuadora verde, $ 1.000, Pocitos");
  assert.ok(!globalThis.enviados.some((e) => /🔔/.test(e.msg?.text || "")), "ni le salta su propia alerta");

  // At the cap of active posts, reactivating one says it's theirs that are too many.
  for (let i = F.contarPublicacionesActivas(chat, LID); i < C.COMPRAVENTA.MAX_ACTIVAS_POR_PERSONA; i++) C.publicar(chat, LID, "vendo", `silla ${i} $ 100`);
  assert.match(C.cambiarEstado(chat, numero, PN, false, "sigue").error, /no se puede reactivar: ya tenés 10 publicaciones activas/);
});

// Each person hears of a post once, by either identity: the suggestions named someone by their LID, and their alert,
// kept under the number, named them again; and two alerts of theirs, one under each, named them twice.
test("compraventa: a cada uno lo nombra una sola vez, aunque tenga cosas bajo la LID y bajo el número", () => {
  const chat = "compraventa-alerta@g.us";
  const [L, N] = ["668@lid", "59899000668@s.whatsapp.net"];
  F.initDataDB({ chat, sender: L, senderJid: N, pushName: "Persona668" });
  F.initDataDB({ chat, sender: "669@lid", senderJid: "", pushName: "Persona669" });
  assert.ok(C.publicar(chat, L, "compro", "bici rodado 26 en Pocitos").ok);
  assert.ok(C.gestionarAlerta(chat, N, ["bici"]).ok); // from a message that came with only the number
  const bici = C.publicar(chat, "669@lid", "vendo", "bici rodado 26, $ 4.000, Pocitos");
  assert.deepEqual([bici.sugerencias?.mentions, bici.avisos], [[L], null]);
  assert.ok(C.gestionarAlerta(chat, L, ["heladera"]).ok);
  assert.ok(C.gestionarAlerta(chat, N, ["heladera"]).ok);
  const avisados = C.publicar(chat, "669@lid", "vendo", "heladera chica, $ 9.000, Malvín").avisos?.mentions || [];
  assert.ok(avisados.length === 1 && [L, N].includes(avisados[0]), JSON.stringify(avisados));
});

// With a popular word in a big group, each alert was compared with every one already in, looking the number up each
// time: a hundred alerts held the whole bot for half a second. One lookup per alert at most, counted in queries.
test("compraventa: muchas alertas por la misma palabra cuestan una consulta cada una", () => {
  const chat = "compraventa-alertas-muchas@g.us";
  for (let i = 0; i < 100; i++) F.agregarAlerta(chat, i % 2 ? `6${i}@lid` : `5989900${String(i).padStart(4, "0")}@s.whatsapp.net`, "iphone");
  const prepare = globalThis.db.prepare;
  let consultas = 0;
  globalThis.db.prepare = function (...args) {
    consultas++;
    return prepare.apply(this, args);
  };
  let r;
  try {
    r = C.avisosPara(chat, "1@lid", 1, "vendo iphone 13", "vendo", []);
  } finally {
    globalThis.db.prepare = prepare;
  }
  assert.equal(r.mentions.length, 100);
  assert.ok(consultas <= 101, `${consultas} consultas`);
});
