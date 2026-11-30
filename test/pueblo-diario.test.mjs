import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { prepararBase, clienteFalso, fijarSaldo } from "./helpers.mjs";
import { conexion } from "../lib/conexion.js";
import { configuracion } from "../lib/configuracion.js";

// The Sunday paper (lib/pueblo-diario.js, lib/tapa.js, plugins/pueblo-eco.js): the week's headlines out of what the
// town registered and the timba, the quiet week that fills itself, the edition kept for Claudia to quote, the front
// page drawn by code, Gemini's optional picture (off unless asked, with its cap, and the drawn one when it fails), its
// own message on Sunday night, apart from the recap, its switch (.eco on|off) with the shop's notices, and the last
// edition for whoever asks for it in private.
let F, P, D, T, R, A, Ti, Eco, client, dibujarReal;
const ANA = "300000000000071@lid";
const BETO = "300000000000072@lid";
const CARLA = "300000000000073@lid";
const DIA = 24 * 60 * 60 * 1000;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

before(async () => {
  ({ F } = await prepararBase("pueblo-diario"));
  P = await import("../lib/pueblo.js");
  D = await import("../lib/pueblo-diario.js");
  T = await import("../lib/tapa.js");
  R = await import("../lib/recap.js");
  A = await import("../lib/actividad.js");
  Ti = await import("../lib/tienda.js");
  Eco = (await import("../plugins/pueblo-eco.js")).default;
  dibujarReal = D._dep.dibujar;
});
beforeEach(() => {
  client = clienteFalso();
  conexion.client = client;
  P._dep.azar = () => 0;
  D._dep.azar = () => 0;
  configuracion.geminiApiKey = "";
  configuracion.pueblo = {};
  D._dep.fetch = async () => {
    throw new Error("sin red en las pruebas");
  };
  D._dep.dibujar = dibujarReal;
});
// Where the page itself isn't what's tested: one that comes out at once, a different one each time it's drawn.
let dibujadas = 0;
const sinDibujar = () => {
  D._dep.dibujar = async () => Buffer.concat([PNG, Buffer.from(` tapa ${++dibujadas}`)]);
};

function grupo(chat, { conPueblo = true } = {}) {
  for (const [quien, nombre] of [[ANA, "Ana"], [BETO, "Beto"], [CARLA, "Carla"]]) F.initDataDB({ chat, sender: quien, senderJid: "", pushName: nombre });
  if (conPueblo) {
    P.nacer(chat, "Villa Prueba");
    F.updateChat(chat, { pueblo: 1 });
  }
}
const dimensiones = (png) => ({ ancho: png.readUInt32BE(16), alto: png.readUInt32BE(20) });
// The Sunday the week's paper goes out on, at hh:mm: today if it's Sunday and that time hasn't come, or the coming one.
function domingoA(hora, minuto) {
  const d = new Date();
  d.setHours(hora, minuto, 0, 0);
  d.setDate(d.getDate() + ((7 - d.getDay()) % 7));
  if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 7);
  return d;
}
const enviadosA = (chat) => globalThis.enviados.filter((e) => e.chat === chat);

test("eco: sin pueblo no hay diario", () => {
  const chat = "sin@g.us";
  grupo(chat, { conPueblo: false });
  assert.equal(D.armarDiario(chat), null);
});

test("eco: los titulares salen de lo que pasó, lo más jugoso primero y uno de cada cosa", () => {
  const chat = "titulares@g.us";
  grupo(chat);
  P.registrarHecho(chat, "coima", { usuario: BETO });
  P.registrarHecho(chat, "coima", { usuario: CARLA });
  P.registrarHecho(chat, "apodo", { usuario: CARLA, apodo: "el Coimero de la Ruta 5" });
  P.registrarHecho(chat, "empresa_fundada", { usuario: ANA, nombre: "Fletes Ana", tipo: "camionero" });
  P.registrarHecho(chat, "espia_descubierto", { usuario: BETO, emoji: "🦊", denunciante: CARLA });
  const d = D.armarDiario(chat);
  assert.equal(d.nombre, "El Eco de Villa Prueba");
  assert.deepEqual(d.titulares.map((t) => t.tipo), ["empresa_fundada", "espia_descubierto", "apodo", "coima"]);
  assert.equal(d.titulares[0].titulo, "Abre Fletes Ana: Ana ya tiene empresa propia");
  assert.equal(d.titulares[0].caption.titulo, "Abre Fletes Ana: @300000000000071 ya tiene empresa propia");
  assert.match(d.titulares[3].titulo, /Ola de coimas en el pueblo: 2 en la semana/);
  assert.deepEqual(new Set(d.mentions), new Set([ANA, BETO, CARLA]));
  const texto = D.textoDelDiario(d);
  assert.match(texto, /^📰 \*EL ECO DE VILLA PRUEBA\* · N\.º 1/);
  assert.match(texto, /Cae un espía \(🦊\): era @300000000000072/);
  assert.match(texto, /💬 «/);
  // What's older than the week isn't news.
  assert.equal(D.noticiasDeLaSemana(chat, Date.now() + 1000).length, 0);
});

test("eco: una semana tranquila se llena sola, y el que se fundió en la timba es noticia", () => {
  const chat = "tranquilo@g.us";
  grupo(chat);
  const d = D.armarDiario(chat);
  assert.equal(d.titulares.length, D.DIARIO.TITULARES_MIN);
  assert.ok(d.titulares.every((t) => t.tipo === "relleno"));
  fijarSaldo(F, chat, BETO, 1000);
  F.moverCoins(chat, BETO, -600, "casino_ruleta");
  F.moverCoins(chat, BETO, 50, "casino_ruleta_premio");
  const con = D.armarDiario(chat);
  assert.equal(con.titulares[0].tipo, "fundido");
  assert.equal(con.titulares[0].titulo, "Beto se fundió en la timba: perdió 550 UruCoins");
});

test("eco: la tapa se dibuja por código, en PNG y del tamaño de siempre, aunque los textos traigan emojis o sean largos", async () => {
  const chat = "tapa@g.us";
  grupo(chat);
  P.registrarHecho(chat, "evento", { clave: "temporal", nombre: "Temporal", emoji: "⛈️" });
  for (const tipo of ["robo_empresa", "obra", "changa_vacia"]) P.registrarHecho(chat, tipo, { usuario: ANA, nombre: "Una empresa con un nombre larguísimo que no entra 🚛🚛", monto: 100, que: "puso luminarias", costo: 400, titulo: "Mudanza" });
  const r = await D.publicarDiario(chat, Date.now(), { conIlustracion: false });
  assert.deepEqual(r.imagen.subarray(0, 4), PNG);
  assert.deepEqual(dimensiones(r.imagen), { ancho: T.TAPA.ANCHO, alto: T.TAPA.ALTO });
  assert.equal(r.ilustrada, false);
  // What the font can't draw is left out of the page.
  const { loadFont } = await import("jimp");
  const font = await loadFont(`${import.meta.dirname}/../resources/tapa/serif-30.fnt`);
  assert.equal(T.paraLaFuente("Cae un espía (🦊): era Beto 🚛", font), "Cae un espía: era Beto");
  assert.equal(T.paraLaFuente("Ñandú, «año» — 1.500 €", font), "Ñandú, «año» — 1.500 €");
});

test("eco: cada semana se guarda una vez, y Claudia se acuerda de los titulares", async () => {
  const chat = "guardado@g.us";
  grupo(chat);
  assert.equal(D.diarioParaPrompt(chat), "");
  P.registrarHecho(chat, "empresa_fundada", { usuario: ANA, nombre: "Tambo La Porfiada", tipo: "tambero" });
  const r = await D.publicarDiario(chat, Date.now(), { semana: "2026-11-23", conIlustracion: false });
  assert.equal(r.diario.numero, 1);
  const otra = await D.publicarDiario(chat, Date.now(), { semana: "2026-11-23", conIlustracion: false });
  assert.equal(otra.diario.numero, 1, "rehecha, es el mismo número");
  assert.equal(D.edicionesDe(chat).length, 1);
  assert.match(D.diarioParaPrompt(chat), /El Eco de Villa Prueba.*«Abre Tambo La Porfiada: Ana ya tiene empresa propia»/);
  const siguiente = await D.publicarDiario(chat, Date.now() + 7 * DIA, { semana: "2026-11-30", conIlustracion: false });
  assert.equal(siguiente.diario.numero, 2);
});

test("eco: la ilustración de Gemini viene apagada; prendida, respeta el tope del mes y si falla sale la dibujada", async () => {
  const chat = "gemini@g.us";
  grupo(chat);
  const tapaChica = await T.dibujarTapa(D.armarDiario(chat));
  let pedidos = 0;
  let cuerpo = null;
  D._dep.fetch = async (url, opciones) => {
    pedidos++;
    cuerpo = JSON.parse(opciones.body);
    return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: "listo" }, { inlineData: { mimeType: "image/png", data: tapaChica.toString("base64") } }] } }] }) };
  };
  // Off by default, even with a key.
  configuracion.geminiApiKey = "clave";
  assert.equal(await D.ilustrar({ titulo: "Algo", bajada: "Pasó" }, "Villa Prueba"), null);
  assert.equal(pedidos, 0);
  // On: it asks for an image, and what comes counts towards the month.
  configuracion.pueblo = { ilustraciones: true, ilustraciones_mes: 1 };
  const r = await D.publicarDiario(chat, Date.now(), { conIlustracion: true });
  assert.equal(r.ilustrada, true);
  assert.equal(pedidos, 1);
  assert.deepEqual(cuerpo.generationConfig.responseModalities, ["TEXT", "IMAGE"]);
  assert.equal(D.ilustracionesDelMes(), 1);
  // The month's cap is used up: no more asking, and the page is the drawn one.
  const otra = await D.publicarDiario(chat, Date.now(), { conIlustracion: true });
  assert.equal(otra.ilustrada, false);
  assert.equal(pedidos, 1);
  // A failure is the drawn page too.
  configuracion.pueblo.ilustraciones_mes = 10;
  D._dep.fetch = async () => ({ ok: false, status: 429, json: async () => ({}) });
  const fallida = await D.publicarDiario(chat, Date.now(), { conIlustracion: true });
  assert.equal(fallida.ilustrada, false);
  assert.deepEqual(fallida.imagen.subarray(0, 4), PNG);
});

// The recap went with the paper for a while, at the end of its caption, and where the recap was off there was no
// paper. Each goes on its own now: the recap as it always was, and the paper half an hour later.
test("eco: la recap sale sola, en texto como siempre, también donde el grupo es un pueblo", async () => {
  const chat = "recap@g.us";
  grupo(chat);
  F.updateChat(chat, { recapSemanal: 1 });
  for (const quien of [ANA, BETO]) F.sumarMensajeDiario(chat, quien, A.claveDia(new Date()));
  P.registrarHecho(chat, "apodo", { usuario: BETO, apodo: "la Leyenda del Tambo" });
  const { DIA_RECAP, HORA_RECAP } = A.ACTIVIDAD;
  Object.assign(A.ACTIVIDAD, { DIA_RECAP: new Date().getDay(), HORA_RECAP: 0 });
  try {
    await R.chequearRecapSemanal();
  } finally {
    Object.assign(A.ACTIVIDAD, { DIA_RECAP, HORA_RECAP });
  }
  const aca = enviadosA(chat);
  assert.equal(aca.length, 1);
  assert.match(aca[0].msg.text, /^📅 \*RECAP DE LA SEMANA\*/);
  assert.equal(aca[0].msg.image, undefined, "sin la tapa");
  assert.equal(D.edicionesDe(chat).length, 0, "el diario no sale con ella");
});

test("eco: sale aparte el domingo a la noche, media hora después de la recap, una vez por semana y donde está prendido", async () => {
  sinDibujar();
  const domingo = domingoA(21, 31);
  const [chat, apagado, callado, sinPueblo] = ["eco-domingo@g.us", "eco-apagado@g.us", "eco-callado@g.us", "eco-sinpueblo@g.us"];
  for (const c of [chat, apagado, callado]) grupo(c);
  grupo(sinPueblo, { conPueblo: false });
  F.updateChat(apagado, { eco: 0 });
  F.updateChat(chat, { recapSemanal: 0 }); // the recap off doesn't keep the paper from going out
  for (const c of [chat, apagado, sinPueblo]) for (const quien of [ANA, BETO]) F.sumarMensajeDiario(c, quien, A.claveDia(domingo));
  P.registrarHecho(chat, "apodo", { usuario: BETO, apodo: "la Leyenda del Tambo" }, domingo.getTime() - 60 * 60 * 1000);
  const { DIA_RECAP, HORA_RECAP } = A.ACTIVIDAD;
  Object.assign(A.ACTIVIDAD, { DIA_RECAP: 0, HORA_RECAP: 21 });
  try {
    assert.equal(await D.chequearDiarioSemanal(client, new Date(domingo.getTime() - 24 * 60 * 60 * 1000)), 0, "el sábado de esa semana, nada");
    assert.equal(await D.chequearDiarioSemanal(client, new Date(domingo.getTime() - 2 * 60 * 1000)), 0, "a las 21:29 todavía no");
    // The other tests' towns may have a paper that week too: what it counts is what went out.
    assert.equal(await D.chequearDiarioSemanal(client, domingo), globalThis.enviados.length);
    const aca = enviadosA(chat);
    assert.equal(aca.length, 1, "un mensaje propio");
    assert.deepEqual(aca[0].msg.image.subarray(0, 4), PNG);
    assert.match(aca[0].msg.caption, /^📰 \*EL ECO DE VILLA PRUEBA\* · N\.º 1/);
    assert.match(aca[0].msg.caption, /@300000000000072/);
    assert.doesNotMatch(aca[0].msg.caption, /RECAP/);
    assert.ok(aca[0].msg.mentions.includes(BETO));
    for (const c of [apagado, callado, sinPueblo]) assert.deepEqual(enviadosA(c), [], `nada en ${c}: ni apagado, ni en una semana sin mensajes, ni sin pueblo`);
    assert.equal(await D.chequearDiarioSemanal(client, new Date(domingo.getTime() + 60 * 60 * 1000)), 0, "una vez por semana");
  } finally {
    Object.assign(A.ACTIVIDAD, { DIA_RECAP, HORA_RECAP });
  }
  // Kept as it went out, its front page too, for whoever asks for it in private.
  const [edicion] = D.edicionesDe(chat, 1, { conImagen: true });
  assert.deepEqual(edicion.imagen.subarray(0, 4), PNG);
  assert.equal(JSON.parse(edicion.datos).numero, 1);
});

// Made again for the same week (a send that failed), the edition was made anew: the notices printed the first time were
// left out, and Gemini's picture was asked for again. It's the one kept now, and only the last one keeps its page.
test("eco: rehecho para la misma semana es el número guardado, con sus avisos, y la tapa vieja no se guarda", async () => {
  sinDibujar();
  const chat = "eco-rehecho@g.us";
  grupo(chat);
  fijarSaldo(F, chat, ANA, 100);
  assert.ok(Ti.comprar(chat, ANA, "aviso", "Vendo bicicleta con una rueda sola").ok);
  const primero = await D.publicarDiario(chat, Date.now(), { semana: "2026-11-23", conIlustracion: false });
  assert.match(primero.texto, /Clasificado:_ Vendo bicicleta con una rueda sola — @300000000000071/);
  P.registrarHecho(chat, "apodo", { usuario: BETO, apodo: "la Leyenda del Tambo" });
  const otra = await D.publicarDiario(chat, Date.now(), { semana: "2026-11-23", conIlustracion: false });
  assert.equal(otra.texto, primero.texto, "el mismo número, con su aviso");
  assert.ok(otra.imagen.equals(primero.imagen));
  assert.equal(otra.diario.numero, 1);
  const siguiente = await D.publicarDiario(chat, Date.now() + 7 * DIA, { semana: "2026-11-30", conIlustracion: false });
  assert.equal(siguiente.diario.numero, 2);
  const [nueva, vieja] = D.edicionesDe(chat, 2, { conImagen: true });
  assert.deepEqual(nueva.imagen.subarray(0, 4), PNG);
  assert.equal(vieja.imagen, null, "la tapa vieja no se guarda");
  assert.equal(D.edicionesDe(chat, 1)[0].imagen, undefined, "sin pedirla, no se lee");
});

test("eco: .eco off y .eco on son de los admins; apagado no se venden avisos, y se devuelven los que esperaban", async () => {
  const chat = "eco-interruptor@g.us";
  grupo(chat);
  fijarSaldo(F, chat, ANA, 100);
  assert.ok(Ti.comprar(chat, ANA, "aviso", "Vendo bicicleta con una rueda sola").ok);
  const m = { chat, sender: BETO, senderJid: "", text: ".eco off", isGroup: true, message: {} };
  const eco = (args, permisos = {}) => Eco.run(m, { client, command: "eco", args, isAdmin: false, ...permisos });
  await eco(["off"]);
  assert.equal(globalThis.enviados.at(-1).msg.text, "*[⛔]* `Este comando es solo para admins.`");
  assert.equal(F.getChat(chat).eco, 1);
  await eco(["off"], { isAdmin: true });
  const apagado = globalThis.enviados.at(-1).msg;
  assert.match(apagado.text, /^📰 Listo: El Eco de Villa Prueba deja de salir en este grupo[^]* Les devolví la plata de sus avisos a @300000000000071\.$/);
  assert.deepEqual(apagado.mentions, [ANA]);
  assert.equal(F.getChat(chat).eco, 0);
  assert.equal(F.getSaldoCoins(chat, ANA), 100);
  assert.deepEqual(Ti.avisosPendientes(chat), []);
  // Off: no notices for it, and the shop, .avisos and .eco say how to switch it on.
  assert.match(Ti.comprar(chat, ANA, "chisme", "dicen que el intendente baila cumbia").error, /en este grupo El Eco no sale[^]*\.eco on$/);
  assert.match(Ti.textoTienda(chat, "pueblo"), /\*Clasificado en El Eco\* — 40 coins _\(El Eco está apagado: \.eco on\)_/);
  assert.match(Ti.textoAvisos(chat).texto, /El Eco está apagado/);
  await eco([]);
  assert.match(globalThis.enviados.at(-1).msg.text, /está apagado: un admin lo prende con \.eco on/);
  await eco(["off"], { isAdmin: true });
  assert.match(globalThis.enviados.at(-1).msg.text, /ya estaba apagado/);
  // And on again.
  await eco(["on"], { isAdmin: true });
  assert.match(globalThis.enviados.at(-1).msg.text, /vuelve a salir los domingos a la noche/);
  assert.equal(F.getChat(chat).eco, 1);
  assert.ok(Ti.comprar(chat, ANA, "aviso", "Vendo bicicleta con una rueda sola").ok);
});

// In private, whoever asks gets the last edition of each town they're in: the groups where they are now, as each one
// lists them, with El Eco on there. With their names instead of @, which in a private chat say nothing.
test("eco: por privado, .eco manda el último número de cada pueblo donde está la persona, con nombres en vez de @", async () => {
  sinDibujar();
  const [uno, otro, ajeno, apagado] = ["eco-priv-1@g.us", "eco-priv-2@g.us", "eco-priv-ajeno@g.us", "eco-priv-apagado@g.us"];
  for (const c of [uno, otro, ajeno, apagado]) grupo(c);
  F.updateChat(apagado, { eco: 0 });
  P.registrarHecho(uno, "apodo", { usuario: BETO, apodo: "la Leyenda del Tambo" });
  // Only the first has a number: if the others weren't left out, they'd show as not having one yet.
  fijarSaldo(F, uno, ANA, 100);
  assert.ok(Ti.comprar(uno, ANA, "aviso", "Vendo bicicleta con una rueda sola").ok);
  await D.publicarDiario(uno, Date.now(), { semana: "2026-11-23", conIlustracion: false });
  const miembros = { [uno]: [ANA, BETO], [otro]: [ANA], [ajeno]: [BETO], [apagado]: [ANA] };
  client.groupMetadata = async (chat) => ({ id: chat, subject: `Grupo ${chat.split("@")[0]}`, participants: (miembros[chat] || []).map((id) => ({ id, admin: null })) });
  const privado = { chat: "59899000071@s.whatsapp.net", sender: ANA, senderJid: "59899000071@s.whatsapp.net", text: ".eco", isGroup: false, message: {} };
  await Eco.run(privado, { client, command: "eco", args: [] });
  const [tapa, todavia, ...mas] = enviadosA(privado.chat);
  assert.deepEqual(mas, [], "lo de su pueblo, y que en el otro todavía no salió");
  assert.deepEqual(tapa.msg.image.subarray(0, 4), PNG);
  assert.match(tapa.msg.caption, /^📰 \*EL ECO DE VILLA PRUEBA\* · N\.º 1/);
  assert.match(tapa.msg.caption, /Beto/);
  assert.match(tapa.msg.caption, /Clasificado:_ Vendo bicicleta con una rueda sola — Ana\n/);
  assert.doesNotMatch(tapa.msg.caption, /@\d/, "con nombres, sin @");
  assert.equal(tapa.msg.mentions, undefined);
  assert.match(tapa.msg.caption, /\n\n_🏘️ De Grupo eco-priv-1\._$/);
  assert.equal(todavia.msg.text, "📰 En *Grupo eco-priv-2* todavía no salió ningún número de El Eco: sale el domingo a la noche.");
  // Again right away: it went a moment ago.
  await Eco.run(privado, { client, command: "eco", args: [] });
  assert.match(globalThis.enviados.at(-1).msg.text, /^📰 Te lo mandé hace un rato: está más arriba en este chat\. Pedímelo de nuevo en \d+ min\.$/);
  // Someone in none of them.
  const carla = { ...privado, chat: "59899000073@s.whatsapp.net", sender: CARLA, senderJid: "59899000073@s.whatsapp.net" };
  await Eco.run(carla, { client, command: "eco", args: [] });
  assert.match(globalThis.enviados.at(-1).msg.text, /^📰 No estás en ningún grupo donde salga El Eco/);
});

// An edition kept before the whole of it was, its headlines alone (the towns that had a paper already): in private,
// those headlines as the text.
test("eco: por privado, un número guardado antes, con sus titulares solos, va como texto", async () => {
  const chat = "eco-viejo@g.us";
  const DANI = "300000000000074@lid"; // in this group alone
  grupo(chat);
  F.initDataDB({ chat, sender: DANI, senderJid: "", pushName: "Dani" });
  db.prepare(`INSERT INTO pueblo_diarios (chat, semana, numero, titulares, fecha) VALUES (?, ?, ?, ?, ?)`).run(chat, "2026-11-23", 4, JSON.stringify([{ titulo: "Abre Fletes Ana", bajada: "Ana ya tiene empresa propia" }]), Date.now());
  client.groupMetadata = async (c) => ({ id: c, subject: "El viejo", participants: c === chat ? [{ id: DANI, admin: null }] : [] });
  const privado = { chat: "59899000074@s.whatsapp.net", sender: DANI, senderJid: "59899000074@s.whatsapp.net", text: ".eco", isGroup: false, message: {} };
  await Eco.run(privado, { client, command: "eco", args: [] });
  const [texto, ...mas] = enviadosA(privado.chat);
  assert.match(texto.msg.text, /^📰 \*EL ECO DE VILLA PRUEBA\* · N\.º 4 · del \d+ de \p{L}+\n\n🗞️ \*Abre Fletes Ana\*\n_Ana ya tiene empresa propia_\n\n_🏘️ De El viejo\._$/u);
  assert.deepEqual(mas, []);
});

test("eco: .eco muestra la tapa de la semana y no se puede pedir de nuevo enseguida", async () => {
  const chat = "comando@g.us";
  grupo(chat);
  const m = { chat, sender: ANA, senderJid: "", text: ".eco", isGroup: true, message: {} };
  await Eco.run(m, { client, command: "eco", args: [] });
  const enviado = globalThis.enviados.at(-1);
  assert.deepEqual(enviado.msg.image.subarray(0, 4), PNG);
  assert.match(enviado.msg.caption, /el número de verdad sale el domingo/);
  assert.equal(D.edicionesDe(chat).length, 0, "la vista previa no es un número");
  await Eco.run(m, { client, command: "eco", args: [] });
  assert.match(globalThis.enviados.at(-1).msg.text, /La imprenta está caliente/);
  const sin = "ecosinpueblo@g.us";
  grupo(sin, { conPueblo: false });
  await Eco.run({ ...m, chat: sin }, { client, command: "eco", args: [] });
  assert.match(globalThis.enviados.at(-1).msg.text, /Sin pueblo no hay diario/);
});

test("eco: cada tipo de hecho que es noticia tiene su titular", () => {
  for (const [tipo, def] of Object.entries(P.HECHOS)) {
    const peso = typeof def.titular === "function" ? 1 : def.titular;
    if (peso > 0) assert.ok(D.TITULARES[tipo], tipo);
  }
  for (const clave of Object.keys(P.EVENTOS)) assert.ok(D.TITULARES.evento({ clave }, (u) => u, P.estadoDe("titulares@g.us")).titulo, clave);
});

test("eco: el que asumió y se fue en la misma semana es un solo titular, que dice cuánto duró", () => {
  const chat = "acefalo@g.us";
  grupo(chat);
  const ahora = Date.now();
  P.registrarHecho(chat, "intendente", { usuario: BETO, antes: "" }, ahora - 3 * DIA);
  P.registrarHecho(chat, "intendente_se_fue", { usuario: BETO }, ahora - DIA);
  const titulos = D.armarDiario(chat, ahora).titulares.map((t) => t.titulo);
  assert.ok(titulos.includes("Beto duró 2 días de intendente y se fue del pueblo"), titulos.join(" | "));
  assert.ok(!titulos.some((t) => /asume/.test(t)), titulos.join(" | "));
  // Someone else's taking of the seat stays a headline of its own.
  const otro = "otro@g.us";
  grupo(otro);
  P.registrarHecho(otro, "intendente_se_fue", { usuario: BETO }, ahora - 3 * DIA);
  P.registrarHecho(otro, "intendente", { usuario: CARLA, antes: "" }, ahora - DIA);
  const otros = D.armarDiario(otro, ahora).titulares.map((t) => t.titulo);
  assert.ok(otros.includes("Beto se fue del pueblo y deja la intendencia acéfala"), otros.join(" | "));
  assert.ok(otros.includes("Carla asume la intendencia"), otros.join(" | "));
});
