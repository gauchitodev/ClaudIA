import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { prepararBase, G, ultimoEnviado } from "./helpers.mjs";
import { conexion } from "../lib/conexion.js";

// What a group does with links: what counts as one (lib/enlaces.js), the domains it allows and forbids and the people
// who may send any (lib/antilink.js, .antilink), and the three anti-link hooks, which go by that.
let F, A, E, P, Hooks;
const L = (n) => `${n}@lid`;
const [ANA, BETO, CARO, MODERA, SE_FUE] = [801, 802, 803, 804, 805].map(L);
const N_ANA = "59899000801@s.whatsapp.net";
const participants = [
  { id: ANA, phoneNumber: N_ANA, admin: null },
  { id: BETO, admin: "admin" },
  { id: CARO, admin: null },
  { id: MODERA, admin: null },
  { id: "bot@lid", admin: "admin" },
];
const INVITACION = "https://chat.whatsapp.com/SPAM98765432";
const PROPIA = "https://chat.whatsapp.com/PROPIO123456";

before(async () => {
  ({ F } = await prepararBase("antilink"));
  A = await import("../lib/antilink.js");
  E = await import("../lib/enlaces.js");
  P = (await import("../plugins/antilink.js")).default;
  Hooks = [];
  for (const h of ["_all-anti-links", "_anti-Link-grupos-canales", "_anti-link-plus"]) Hooks.push((await import(`../plugins/${h}.js`)).default);
  for (const [lid, pushName] of [[ANA, "Ana"], [BETO, "Beto"], [CARO, "Caro"], [MODERA, "Mica"], [SE_FUE, "Elio"]]) F.initDataDB({ chat: G, sender: lid, senderJid: lid === ANA ? N_ANA : "", pushName });
  F.setRolGrupo(G, MODERA, "mod");
});
beforeEach(() => {
  F.updateChat(G, { allAntiLinks: 0, antiGroups: 1, antiChannels: 1, antiInstagram: 0, antiTiktok: 0, antiTelegram: 0, antiDelete: 0, linksReglas: "" });
});

const listas = () => A.listasDe(F.getChat(G));
// .antilink as someone writes it: what it answers, and whom it tags.
async function correr(texto, { quien = BETO, isAdmin = true, isBotAdmin = true, mencion = null, citado = null, command = "antilink" } = {}) {
  globalThis.enviados = [];
  const args = texto.split(/\s+/).filter(Boolean);
  const m = { chat: G, sender: quien, senderJid: "", text: `.${command} ${texto}`, mentionedJid: [mencion || []].flat(), quoted: citado && { sender: citado }, isGroup: true };
  await P.run(m, { client: conexion.client, text: args.join(" "), args, command, participants, chat: F.getChat(G), isAdmin, isOwner: false, isBotAdmin });
  assert.equal(globalThis.enviados.length, 1);
  return ultimoEnviado().msg.text;
}
// A message through the hooks: whether it's deleted, who's removed and what's said.
async function mandar(message, { quien = ANA, hooks = Hooks } = {}) {
  globalThis.enviados = [];
  const sacados = [];
  let borrado = 0;
  const client = { ...conexion.client, groupInviteCode: async () => "PROPIO123456", groupParticipantsUpdate: async (chat, ids) => (sacados.push(...ids), ids.map((jid) => ({ status: "200", jid }))) };
  const m = { chat: G, sender: quien, senderJid: "", isGroup: true, text: typeof message === "string" ? message : "", message: typeof message === "string" ? { conversation: message } : message, delete: async () => void borrado++ };
  for (const h of hooks) await h.before(m, { client, participants, isMod: false, isOwner: false, isBotAdmin: true, chat: F.getChat(G), user: F.getUser(quien) });
  return { borrado: borrado > 0, sacados, dijo: globalThis.enviados.map((e) => e.msg.text) };
}
const pasa = async (message, opciones) => !(await mandar(message, opciones)).borrado;

// Read word by word, a link stuck to anything went through: "👉https://…", in bold, or after a colon. And the domain
// is the one it goes to: a text with "youtube.com" somewhere isn't YouTube.
test("enlacesDe: ve los links pegados a algo, y de cada uno el dominio al que va de verdad", () => {
  const hosts = (texto) => E.enlacesDe(texto).filter((l) => l.seguro).map((l) => l.host);
  for (const texto of ["https://spam.com/x", "👉https://spam.com", "mirá:https://spam.com", "*https://spam.com*", "_https://spam.com_", "~https://spam.com~", "`https://spam.com`", "-https://spam.com", "(https://spam.com).", "https://spam.com👈", "👉www.spam.com", "spam.com👈", "*spam.com*", "HTTPS://SPAM.COM", "spam.com:8080/x", "spam.com?x=1", "linkhttps://spam.com"]) {
    assert.deepEqual(hosts(texto), ["spam.com"], texto);
  }
  for (const [texto, ...cuales] of [
    ["youtu.be/abc", "youtu.be"],
    ["malo.club/x", "malo.club"],
    ["wa.me/598", "wa.me"],
    ["t.me/abcde", "t.me"],
    ["tienda.com.pe", "tienda.com.pe"],
    ["58.com", "58.com"],
    ["https://a.com/x,https://b.com/y", "a.com", "b.com"],
    ["a.com, b.net y c.org.", "a.com", "b.net", "c.org"],
    ["https://youtube.com@malo.xyz/x", "malo.xyz"],
    ["https://youtube.com.malo.xyz", "youtube.com.malo.xyz"],
    ["https://malo.xyz/?v=youtube.com", "malo.xyz"],
    ["https://youtube.com/redirect?q=https://malo.xyz", "youtube.com", "malo.xyz"],
    ["hola...instagram.com/x", "instagram.com"],
    ["http://1.2.3.4/x", "1.2.3.4"],
  ]) {
    assert.deepEqual(hosts(texto), cuales, texto);
  }
  for (const texto of ["no.se", "si.no", "bueno.al", "voy a 4.to año", "1.ro/2.do", "factura.pdf", "juan@gmail.com", "ventas.uy@gmail.com", "ana@mail.empresa.com", "seguime en @mitienda.uy", "15.000.000", "hola...que tal", "EE.UU.", "node.js", "", null]) {
    assert.deepEqual(hosts(texto), [], String(texto));
  }
  // With anything after it, any ending was a link: a trip to "Bs.As/Rosario" was deleted.
  for (const texto of ["voy a Bs.As/Rosario", "bs.as/rosario", "mdeo-bs.as/bs.as-mdeo", "CC.EE/Derecho", "rr.ss/marketing", "M.City/Arsenal", "R.Madrid/Barcelona", "decime.si/no", "no.se?porque", "es re.vip?jajaja", "1.link del zoom", "2.casa/apartamento", "cobran 150.mil/semana"]) {
    assert.deepEqual(hosts(texto), [], texto);
  }
});

// Each of these took seconds while it was being written, with the bot stopped in every group.
test("enlacesDe: un texto larguísimo hecho a propósito no traba al bot", () => {
  for (const texto of [".".repeat(60000), "a%+".repeat(20000), `https://a.com/${".".repeat(60000)}x`, `https://a.com/${"👈".repeat(30000)}x`, "a.".repeat(30000), "https://".repeat(7500), "www.".repeat(15000), "a.co ".repeat(12000)]) {
    const inicio = performance.now();
    E.enlacesDe(texto);
    assert.ok(performance.now() - inicio < 500, texto.slice(0, 20));
  }
});

// What only m.text said was looked at: a PDF's caption, a poll and an event carried links the group had forbidden.
test("los links de un PDF, una encuesta o un evento también se borran", async () => {
  F.updateChat(G, { allAntiLinks: 1 });
  const encuesta = (name, ...opciones) => ({ name, options: opciones.map((optionName) => ({ optionName })) });
  for (const [que, message] of Object.entries({
    "el epígrafe de un PDF": { documentWithCaptionMessage: { message: { documentMessage: { caption: "miren https://spam.com", fileName: "a.pdf" } } } },
    "la pregunta de una encuesta": { pollCreationMessageV3: encuesta("¿Entran a https://spam.com?", "sí", "no") },
    "una opción de una encuesta": { pollCreationMessage: encuesta("¿Cuál?", "ninguna", "spam.com") },
    "las encuestas nuevas": { pollCreationMessageV5: encuesta("spam.com", "sí") },
    "y las que vienen": { pollCreationMessageV6: encuesta("spam.com", "sí") },
    "una encuesta envuelta": { pollCreationMessageV4: { message: { pollCreationMessage: encuesta("spam.com", "sí") } } },
    "un evento": { eventMessage: { name: "Reunión", description: "entren a spam.com" } },
  })) {
    assert.equal(await pasa(message), false, que);
  }
  assert.equal(await pasa({ pollCreationMessageV3: encuesta("¿Asado o pizza?", "asado", "pizza") }), true);
  assert.equal(await pasa({ documentWithCaptionMessage: { message: { documentMessage: { caption: "el parcial", fileName: "a.pdf" } } } }), true);
});

test("encaja: el * es cualquier cosa, y ningún patrón tarda", () => {
  for (const [patron, texto, si] of [["*casino*", "supercasino.vip", true], ["*casino*", "casin.com", false], ["*.xyz", "malo.xyz", true], ["*.xyz", "xyz.com", false], ["a*b*c", "aXbYc", true], ["a*b*c", "aXbY", false], ["*", "", true], ["", "a", false], ["a", "a", true], ["*a", "ba", true], ["a**", "a", true]]) {
    assert.equal(A.encaja(patron, texto), si, `${patron} en ${texto}`);
  }
  const inicio = performance.now();
  A.encaja("*a".repeat(60), `${"a".repeat(20000)}b`);
  assert.ok(performance.now() - inicio < 500);
});

test("coincide: el dominio y los que cuelgan de él, la página y las que cuelgan de ella, y los otros dominios del mismo sitio", () => {
  const caso = (patron, texto, si) => assert.equal(A.coincide(patron, E.leerEnlace(texto)), si, `${patron} y ${texto}`);
  caso("youtube.com", "https://m.youtube.com/watch?v=1", true);
  caso("youtube.com", "https://youtu.be/abc", true);
  caso("youtu.be", "https://youtube.com/abc", false);
  for (const ajeno of ["https://noesyoutube.com", "https://youtube.com.malo.xyz", "https://youtube.com@malo.xyz", "https://malo.xyz/youtube.com"]) caso("youtube.com", ajeno, false);
  for (const suya of ["instagram.com/mitienda", "https://www.instagram.com/MiTienda/", "instagram.com/mitienda?igsh=x", "instagram.com/mitienda/reel/1"]) caso("instagram.com/mitienda", suya, true);
  for (const otra of ["instagram.com/mitiendafalsa", "instagram.com/otra", "https://instagram.com"]) caso("instagram.com/mitienda", otra, false);
  caso("facebook.com/groups", "https://m.facebook.com/groups/123", true);
  caso("facebook.com/groups", "https://fb.watch/groups", true);
  caso("*casino*", "https://t.me/casinouy", true);
  caso("*casino*", "https://mi.supercasino.vip/x", true);
  caso("*.xyz", "https://spam.com/foto.xyz", false);
  caso("*.gub.uy", "https://www.bps.gub.uy/x", true);
});

test("leerPatron: un dominio o un link pegado queda en lo que vale, y lo que abriría de más no se permite", () => {
  const leer = (palabra, permitir = false) => A.leerPatron(palabra, { permitir });
  for (const [escrito, patron] of [
    ["youtube.com", "youtube.com"],
    ["YouTube.com/", "youtube.com"],
    ["*.youtube.com", "youtube.com"],
    ["https://www.instagram.com/MiTienda/?igsh=MTIz&utm_source=x", "instagram.com/MiTienda"],
    ["https://www.youtube.com/watch?v=abc&si=xyz", "youtube.com/watch?v=abc"],
    ["`spam.com`,", "spam.com"],
    [`${String.fromCharCode(0x200e)}spam.com${String.fromCharCode(0x2069)}`, "spam.com"],
    [".gub.uy", "*.gub.uy"],
    [`${INVITACION}?mode=ac_t`, "chat.whatsapp.com/SPAM98765432"],
  ]) {
    assert.deepEqual([leer(escrito), leer(escrito, true)], [{ patron }, { patron }], escrito);
  }
  for (const [escrito, patron] of [["*Casino*", "*casino*"], ["casino*.com", "casino*.com"], ["facebook.com/groups/*", "facebook.com/groups"], ["facebook.com/casino*", "facebook.com/casino*"], ["chat.whatsapp.com", "chat.whatsapp.com"]]) {
    assert.deepEqual(leer(escrito), { patron }, escrito);
    if (escrito !== "facebook.com/groups/*") assert.ok(leer(escrito, true).error, `${escrito} no se permite`);
  }
  assert.match(leer("*youtube.com", true).error, /^Para permitir, el \* va solo adelante y con un punto/);
  assert.match(leer("chat.whatsapp.com", true).error, /se permiten de a una/);
  assert.match(leer("*").error, /\.antilink on/);
  assert.match(leer("*", true).error, /\.antilink off/);
  for (const malo of ["youtube", "casino", "*casino", "*.casno", "*a*", "*.*", "..", "@mitienda", "", `spam.com/${"x".repeat(130)}`]) assert.ok(leer(malo).error, malo);
});

test(".antilink: solo, cómo está todo, para cualquiera; con .antilink2 también, que antes lo daba vuelta", async () => {
  for (const command of ["antilink", "antilink2", "allantilink"]) {
    const texto = await correr("", { quien: ANA, isAdmin: false, command });
    assert.match(texto, /^🔗 \*Links en este grupo\*\n\nLo que borro:\n❌ Cualquier link \(\.antilink\)\n✅ Invitaciones a otros grupos, y saco a quien las manda \(\.antigrupos\)\n✅ Canales/);
    assert.match(texto, /\*Permitidos:\* ninguno\n\*Prohibidos siempre:\* ninguno\n\*Pueden mandar cualquiera:\* admins y moderadores\n\nLo cambia un admin\.$/);
  }
  assert.equal(F.getChat(G).allAntiLinks, 0);
  assert.equal(await correr("estado"), await correr(""));
  await correr("permitir youtube.com");
  await correr("prohibir *casino* spam.com");
  await correr("permitir @801", { mencion: ANA });
  const texto = await correr("", { isBotAdmin: false });
  // In monospace: outside it, "*casino*" is WhatsApp's bold.
  assert.match(texto, /\*Permitidos:\* `youtube\.com`\n\*Prohibidos siempre:\* `\*casino\*` y `spam\.com`\n\*Pueden mandar cualquiera:\* admins, moderadores y Ana\n\n⚠️ No soy admin del grupo/);
  assert.match(texto, /• \.antilink quitar /, "a un admin, cómo se cambia");
});

test(".antilink: lo cambian los admins; on y off lo dejan así, y dice si no va a poder borrar", async () => {
  for (const texto of ["on", "permitir youtube.com", "prohibir spam.com", "quitar spam.com", "permitir @803"]) {
    assert.match(await correr(texto, { quien: ANA, isAdmin: false, mencion: texto.includes("@") ? CARO : null }), /solo para admins/, texto);
  }
  assert.deepEqual([F.getChat(G).allAntiLinks, F.getChat(G).linksReglas], [0, ""]);
  assert.match(await correr("on"), /^🔗 Antilink \*prendido\*: /);
  assert.match(await correr("on"), /^🔗 Antilink \*prendido\* \(ya estaba así\): /);
  assert.equal(F.getChat(G).allAntiLinks, 1);
  assert.match(await correr("off", { command: "antilink2" }), /^🔗 Antilink \*apagado\*: /);
  assert.equal(F.getChat(G).allAntiLinks, 0);
  for (const texto of ["on", "prohibir spam.com"]) assert.match(await correr(texto, { isBotAdmin: false }), /\n\n⚠️ No soy admin del grupo/, texto);
  assert.match(await correr("dale"), /^❌ No entendí «dale»\./);
});

test(".antilink: se entiende dicho entero, «permitir a @Ana» o «los links de youtube.com»", async () => {
  for (const texto of ["permitir a @801", "permitir que @801 mande links"]) {
    F.updateChat(G, { linksReglas: "" });
    assert.match(await correr(texto, { mencion: ANA }), /^🔗 Listo: @801 puede mandar cualquier link/, texto);
  }
  assert.match(await correr("quitarle el permiso a @801", { mencion: ANA }), /vuelve a correr lo de todos/);
  assert.match(await correr("permitir a @801 los de youtube.com", { mencion: ANA }), /^❌ De a uno/);
  assert.equal(F.getChat(G).linksReglas, "");
  await correr("permitir los links de youtube.com, el sitio x.com y también instagram.com");
  await correr("prohibir los de tiktok.com");
  assert.deepEqual(listas(), { permitidos: ["youtube.com", "x.com", "instagram.com"], prohibidos: ["tiktok.com"], personas: [] });
  assert.match(await correr("desbloquear tiktok.com"), /^🔗 Listo, saqué `tiktok\.com`/);
  for (const texto of ["permitidos", "prohibidos", "status"]) assert.match(await correr(texto, { quien: ANA, isAdmin: false }), /^🔗 \*Links en este grupo\*/, texto);
});

test(".antilink permitir, prohibir y quitar: los dominios, en una sola lista y todos o ninguno", async () => {
  assert.match(await correr("permitir youtube.com, https://www.instagram.com/mitienda/?igsh=x y *.gub.uy"), /^🔗 Listo: acá pasan los links de `youtube\.com`, `instagram\.com\/mitienda` y `\*\.gub\.uy` \(también `youtu\.be`\)\.\n\nDe ese sitio pasa solo esa página; .*\n\nPara que borre los que no estén permitidos: \.antilink on$/);
  assert.deepEqual(listas().permitidos, ["youtube.com", "instagram.com/mitienda", "*.gub.uy"]);
  assert.match(await correr("permitir YOUTUBE.com"), /^🔗 Ya lo tenía anotado: `youtube\.com`\.$/);
  assert.match(await correr("prohibir youtube.com"), /^🚫 Listo: borro siempre/);
  assert.deepEqual([listas().permitidos, listas().prohibidos], [["instagram.com/mitienda", "*.gub.uy"], ["youtube.com"]], "pasa de una lista a la otra");
  assert.match(await correr("prohibir instagram.com"), /⚠️ `instagram\.com\/mitienda` está permitido y no pasa igual: lo tapa `instagram\.com`/);
  assert.match(await correr("permitir spam.com youtube"), /^❌ No entiendo «youtube»/);
  assert.ok(!listas().permitidos.includes("spam.com"), "ninguno, si uno no se entiende");
  assert.equal(await correr("quitar instagram.com otro.com"), "🔗 Listo, saqué `instagram.com` de las listas. `otro.com` no estaba.");
  assert.match(await correr("quitar otro.com"), /^❌ No tengo anotado `otro\.com`/);
  assert.match(await correr("permitir whatsapp.com"), /Las invitaciones a otros grupos no entran en eso/);
  assert.match(await correr("permitir"), /^❌ ¿Qué querés permitir\?/);

  F.updateChat(G, { linksReglas: JSON.stringify({ prohibidos: Array.from({ length: A.ANTILINK.MAX_POR_LISTA }, (_, i) => `spam${i}.com`) }) });
  assert.match(await correr("prohibir otro.com"), /^❌ Entran hasta 50 prohibidos/);
  assert.equal(listas().prohibidos.length, A.ANTILINK.MAX_POR_LISTA);
});

test(".antilink permitir @persona: por mención o respondiéndole; ni el bot, ni quien no está, ni quien ya puede", async () => {
  assert.equal(await correr("permitir @801", { mencion: ANA }), "🔗 Listo: @801 puede mandar cualquier link acá, también de otros grupos. Si sale del grupo, lo pierde.");
  assert.deepEqual(ultimoEnviado().msg.mentions, [ANA]);
  assert.match(await correr("permitir @801", { mencion: ANA }), /ya podía/);
  assert.match(await correr("permitir", { citado: CARO }), /^🔗 Listo: @803 /);
  assert.deepEqual(listas().personas, [ANA, CARO]);
  assert.match(await correr("permitir @801 youtube.com", { mencion: ANA }), /^❌ De a uno/);
  assert.match(await correr("permitir @801 y @803", { mencion: [ANA, CARO] }), /^❌ De a una persona/);
  assert.match(await correr("permitir @804", { mencion: MODERA }), /por su rol/);
  assert.match(await correr("permitir @802", { mencion: BETO }), /por su rol/);
  assert.match(await correr("permitir @805", { mencion: SE_FUE }), /no está en el grupo/);
  assert.match(await correr("permitir", { citado: "bot@lid" }), /^❌ ¿Qué querés permitir\?/);
  assert.match(await correr("prohibir @801", { mencion: ANA }), /\.silenciar/);
  assert.match(await correr("quitar @801", { mencion: ANA }), /vuelve a correr lo de todos/);
  assert.match(await correr("quitar @801", { mencion: ANA }), /no tenía permiso/);
  assert.deepEqual(listas().personas, [CARO]);
  assert.match(await correr("permitir +598 99 000 801"), /^🔗 Listo: @801 /, "por su número, escrito a mano");
  assert.deepEqual(listas().personas, [CARO, ANA]);
});

test("el filtro: lo permitido pasa, lo prohibido se borra aunque esté apagado, y lo prohibido le gana a lo permitido", async () => {
  await correr("permitir youtube.com instagram.com/mitienda");
  await correr("prohibir *casino* youtube.com/shorts");
  // Off: only what's forbidden.
  assert.equal(await pasa("https://spam.com"), true);
  const { borrado, dijo } = await mandar("entren a supercasino.vip");
  assert.equal(borrado, true);
  assert.match(dijo[0], /@801\n\*\[📎\]Enlace de:\* supercasino$/, "sin la terminación, que haría un link");
  assert.equal(await pasa("https://youtube.com/shorts/x"), false);

  F.updateChat(G, { allAntiLinks: 1, antiInstagram: 1 });
  for (const texto of ["https://youtu.be/abc", "👉 https://youtube.com/watch?v=1", "instagram.com/mitienda", "👉🏽instagram.com/mitienda👈🏽", "«instagram.com/mitienda»…", "instagram.com/mitienda❤️", "instagram.com/mitienda🇺🇾", `instagram.com/mitienda${String.fromCharCode(0x2069)}`, "hola, no.se qué decir"]) assert.equal(await pasa(texto), true, texto);
  for (const texto of ["https://spam.com", "no.se, mirá https://spam.com", "instagram.com/mitiendafalsa", "https://instagram.com/mitienda/../otra", "https://youtu.be/abc y https://spam.com", "https://youtube.com.malo.xyz", "https://youtube.com@malo.xyz"]) assert.equal(await pasa(texto), false, texto);

});

// One in five messages with "casino." and another sentence after it, without a space, had a domain in it: casino.no,
// casino.la, casino.me. With "*casino*" forbidden, as .antilink's own help shows, they were deleted.
test("el filtro: con *, lo prohibido son links, y no dos frases sin espacio después del punto", async () => {
  await correr("prohibir *casino* *.es");
  for (const texto of ["perdí todo en el casino.no vuelvo más", "vamos al casino.soy malísimo", "el casino.Me fundí", "qué bueno.es que no sabía"]) assert.equal(await pasa(texto), true, texto);
  for (const texto of ["https://casino.no", "casino.no/registro", "entren a supercasino.vip", "BetCasino.Vip", "https://tienda.es"]) assert.equal(await pasa(texto), false, texto);
  await correr("prohibir ruleta.me");
  assert.equal(await pasa("jueguen en ruleta.me"), false, "ese dominio, nombrado entero");
});

test("el filtro: la invitación a otro grupo pasa solo si se permitió esa, y a quien se permite no se lo saca", async () => {
  await correr("permitir whatsapp.com");
  assert.equal(await pasa("https://whatsapp.com/channel/SPAM98765432"), true, "el canal sí");
  assert.deepEqual((await mandar(INVITACION)).sacados, [ANA], "el grupo no");
  await correr(`permitir ${INVITACION}`);
  assert.deepEqual([await pasa(`sumate 👉${INVITACION}?mode=ac_t`), await pasa("chat.whatsapp.com/spam98765432")], [true, false], "ese mismo código");
  for (const otra of [" https://chat.whatsapp.com/OTRO98765432", "?x=chat.whatsapp.com/OTRO98765432"]) assert.deepEqual((await mandar(INVITACION + otra)).sacados, [ANA], `con otra al lado, no: ${otra}`);

  F.updateChat(G, { allAntiLinks: 1, linksReglas: "" });
  await correr("prohibir *casino*");
  await correr("permitir @801", { mencion: ANA });
  for (const texto of [INVITACION, "https://spam.com", "supercasino.vip"]) assert.deepEqual(await mandar(texto), { borrado: false, sacados: [], dijo: [] }, texto);
  assert.equal(await pasa("https://spam.com", { quien: CARO }), false, "a los demás, sí");
});

// With .antilink on and .antiinstagram too, one link was deleted twice and warned about twice. A link to another group
// still gets its author removed, whichever hook goes first: a hot reload changes their order.
test("el filtro: un link que miran dos filtros tiene un solo aviso, en cualquier orden, y el de otro grupo saca igual", async () => {
  F.updateChat(G, { allAntiLinks: 1, antiInstagram: 1 });
  for (const hooks of [Hooks, [...Hooks].reverse()]) {
    assert.equal((await mandar("instagram.com/alguien", { hooks })).dijo.length, 1);
    assert.equal((await mandar("whatsapp.com/channel/SPAM98765432", { hooks })).dijo.length, 1);
    assert.deepEqual((await mandar(INVITACION, { hooks })).sacados, [ANA]);
    const propia = await mandar(PROPIA, { hooks });
    assert.deepEqual([propia.borrado, propia.sacados, propia.dijo.length], [true, [], 1], "el del propio grupo se borra como cualquiera, sin decir además que es de este");
  }
});

// What came while the bot was down, and an edited post, go by what the anti-links would have taken.
test("lo atrasado y lo editado también respetan lo permitido", async () => {
  const { loHabriaBorrado } = await import("../lib/memoria-corta.js");
  const deAna = (text) => loHabriaBorrado({ chat: G, sender: ANA, senderJid: "", key: {}, text });
  assert.equal(deAna("mitienda.com/bici $ 3.000"), true);
  await correr("permitir mitienda.com");
  assert.deepEqual([deAna("mitienda.com/bici $ 3.000"), deAna("https://spam.com")], [false, true]);
  await correr("prohibir mitienda.com/bici");
  assert.equal(deAna("mitienda.com/bici $ 3.000"), true);
});

test("quien sale del grupo pierde el permiso, llegue con la id que llegue, y los demás lo conservan", async () => {
  const { alCambiarParticipantes } = await import("../lib/participantes.js");
  conexion.client.groupMetadata = async (id) => ({ id, subject: "Grupo", announce: false, participants: participants.filter((p) => p.id !== ANA) });
  for (const seVa of [{ id: ANA, phoneNumber: N_ANA }, ANA, { id: N_ANA }]) {
    await correr("permitir @801", { mencion: ANA });
    await correr("permitir @803", { mencion: CARO });
    await alCambiarParticipantes(conexion.client, { id: G, action: "remove", participants: [seVa] });
    assert.deepEqual(listas().personas, [CARO], JSON.stringify(seVa));
  }
});

// A group's row may come from a backup edited by hand (.restaurargrupo).
test("listasDe: lo que ningún comando habría escrito no está, y no rompe nada", async () => {
  for (const linksReglas of ["", null, "{", "null", "[]", "3", JSON.stringify({ permitidos: "youtube.com", prohibidos: {}, personas: 3 })]) {
    assert.deepEqual(A.listasDe({ linksReglas }), { permitidos: [], prohibidos: [], personas: [] }, String(linksReglas));
  }
  const raro = JSON.stringify({ permitidos: [1, null, "con espacio", "con`comilla", "x".repeat(200), "constructor", "youtube.com"], prohibidos: Array(200).fill("a.com") });
  assert.deepEqual(A.listasDe({ linksReglas: raro }).permitidos, ["constructor", "youtube.com"]);
  assert.equal(A.listasDe({ linksReglas: raro }).prohibidos.length, A.ANTILINK.MAX_POR_LISTA);
  F.updateChat(G, { allAntiLinks: 1, linksReglas: raro });
  assert.deepEqual([await pasa("https://youtube.com/x"), await pasa("https://spam.com")], [true, false]);
});
