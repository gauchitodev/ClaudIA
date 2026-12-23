import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { prepararBase, G, ultimoEnviado } from "./helpers.mjs";
import { conexion } from "../lib/conexion.js";

// The tags each one puts on themselves in a group, and who has them (lib/tags.js, plugins/tags.js).
let F, T, P;
const L = (n) => `${n}@lid`;
const [ANA, BETO, CARO, DANI, SE_FUE] = [701, 702, 703, 704, 705].map(L);
const participants = [
  { id: ANA, phoneNumber: "59899000701@s.whatsapp.net", admin: null },
  { id: BETO, admin: "admin" },
  { id: CARO, admin: null },
  { id: DANI, admin: null },
];
before(async () => {
  ({ F } = await prepararBase("tags"));
  T = await import("../lib/tags.js");
  P = (await import("../plugins/tags.js")).default;
  for (const [lid, pushName] of [[ANA, "Ana"], [BETO, "Beto"], [CARO, "Caro"], [DANI, "Dani"], [SE_FUE, "Elio"]]) F.initDataDB({ chat: G, sender: lid, senderJid: "", pushName });
  F.updateUser(ANA, { apodo: "Anita" });
});
beforeEach(() => {
  F.db.exec(`DELETE FROM tags_personas`);
  F.updateChat(G, { tags: 1, mentions: 1 });
});
async function correr(sender, command, text = "", { quien = null, citado = null, isAdmin = false, isOwner = false } = {}) {
  globalThis.enviados = [];
  const m = { chat: G, sender, senderJid: "", text, mentionedJid: quien ? [quien] : [], quoted: citado && { sender: citado }, isGroup: true };
  await P.run(m, { client: conexion.client, text, command, participants, chat: F.getChat(G), isAdmin, isOwner });
  assert.equal(globalThis.enviados.length, 1);
  return ultimoEnviado().msg;
}
const tagsDe = (lid, chat = G) => F.tagsDeUsuario(chat, lid).map((t) => t.nombre);
const gente = (texto) => texto.split("\n").filter((l) => l.startsWith("• ")).map((l) => l.slice(2)).sort();
function repartir() {
  T.ponerTags(G, ANA, "#backend #node");
  T.ponerTags(G, BETO, "#backend #php");
  T.ponerTags(G, CARO, "#frontend");
  T.ponerTags(G, DANI, "#frontend #php");
  T.ponerTags(G, SE_FUE, "#backend #node #cobol");
}

test("leerTag: mayúsculas, tildes, guiones y puntos no hacen otro tag; c, c++ y c# son tres", () => {
  for (const [escrito, tag, nombre] of [["#Back-End", "backend", "back-end"], ["back_end", "backend", "back_end"], ["#Node.js", "nodejs", "node.js"], ["#Diseño", "diseno", "diseño"], ["#c++", "c++", "c++"], ["#C#", "c#", "c#"], ["#c", "c", "c"], ["#backend.", "backend", "backend"]]) {
    assert.deepEqual(T.leerTag(escrito), { tag, nombre }, escrito);
  }
  for (const malo of ["#", "#17", "#🎉", "#a@59899", "#a*b", "#a`b", "##", "x".repeat(26)]) assert.ok(T.leerTag(malo).error, malo);
});

test(".tag: se ponen, se ven y se sacan los propios, por grupo", async () => {
  assert.match((await correr(ANA, "tag")).text, /^🔖 No tenés tags en este grupo\./);
  assert.equal((await correr(ANA, "tag", "#backend,#node #Backend")).text, "🔖 Listo. Tus tags en este grupo: #backend #node");
  assert.equal((await correr(ANA, "tag", "docker")).text, "🔖 Listo. Tus tags en este grupo: #backend #node #docker");
  assert.equal((await correr(ANA, "tag", "#BACK-END")).text, "🔖 Ya lo tenías. Tus tags en este grupo: #backend #node #docker");
  assert.deepEqual(tagsDe(ANA, "otro@g.us"), []);
  assert.match((await correr(ANA, "tag", "soy de backend")).text, /^❌ Poné cada tag con su #/);
  assert.equal((await correr(ANA, "tag", "borrar #node")).text, "🔖 Listo, te saqué #node. Tus tags en este grupo: #backend #docker");
  assert.match((await correr(ANA, "tag", "borrar #node")).text, /^❌ Ese tag no lo tenés\./);
  assert.match((await correr(ANA, "tag", "borrar")).text, /^❌ ¿Cuál saco\?/);
  assert.equal((await correr(ANA, "tag", "borrar todo")).text, "🔖 Listo, te saqué #backend #docker. No te queda ningún tag en este grupo.");
});

test(".tag: hasta diez por persona, y si no entran todos no entra ninguno", async () => {
  await correr(ANA, "tag", Array.from({ length: 9 }, (_, i) => `#tema${i}x`).join(" "));
  assert.match((await correr(ANA, "tag", "#uno #dos")).text, /^❌ Son hasta 10 tags por persona, y tenés 9\./);
  assert.equal(tagsDe(ANA).length, 9);
});

test(".tag: uno nuevo que se parece a otro del grupo entra y lo avisa; el que ya está toma el nombre que tenía", async () => {
  await correr(ANA, "tag", "#back-end");
  assert.equal((await correr(BETO, "tag", "#back")).text, "🔖 Listo. Tus tags en este grupo: #back\n\n👀 #back es nuevo acá, y ya hay #back-end (1 persona). Si es lo mismo, conviene usar ese: .tag borrar #back y .tag #back-end");
  assert.match((await correr(CARO, "tag", "#bakcend")).text, /ya hay #back-end/);
  assert.equal((await correr(DANI, "tag", "#backend")).text, "🔖 Listo. Tus tags en este grupo: #back-end");
  assert.doesNotMatch((await correr(DANI, "tag", "#php")).text, /👀/);
});

test(".tag con otra persona: se ven sus tags, nadie se los pone, y solo un admin se los saca, nombrándola", async () => {
  await correr(ANA, "tag", "#backend #node");
  const aAna = { quien: ANA };
  assert.deepEqual(await correr(CARO, "tag", "@701", aAna), { text: "🔖 Los tags de Anita: #backend #node" });
  assert.equal((await correr(CARO, "tag", "", { citado: ANA })).text, "🔖 Los tags de Anita: #backend #node");
  assert.match((await correr(BETO, "tag", "@701 #php", { ...aAna, isAdmin: true })).text, /^🔖 Los tags se los pone cada uno/);
  assert.match((await correr(CARO, "tag", "borrar #node @701", aAna)).text, /se los saca un admin/);
  // answering her message, it's one's own
  assert.match((await correr(BETO, "tag", "borrar #node", { citado: ANA, isAdmin: true })).text, /^❌ Ese tag no lo tenés/);
  assert.deepEqual(tagsDe(ANA), ["backend", "node"]);
  assert.equal((await correr(BETO, "tag", "borrar #node @701", { ...aAna, isAdmin: true })).text, "🔖 Listo: le saqué #node a Anita.");
  assert.deepEqual(tagsDe(ANA), ["backend"]);
});

test(".tags: los del grupo con cuántos, sin los de quien se fue, que los recupera si vuelve", async () => {
  assert.match((await correr(ANA, "tags")).text, /^🔖 Todavía nadie se puso tags/);
  repartir();
  assert.deepEqual((await correr(ANA, "tags")).text.split("\n").filter((l) => l.startsWith("• ")), ["• #backend — 2", "• #frontend — 2", "• #php — 2", "• #node — 1"]);
  assert.deepEqual(gente(T.buscarPorTags(G, "#cobol", { participants: [...participants, { id: SE_FUE }] }).texto), ["Elio"]);
});

test(".tags con tags: los dos, alguno, uno sin otro, y las mezclas", async () => {
  repartir();
  for (const [pedido, titulo, quienes] of [
    ["#backend", "#backend", ["Ana (Anita)", "Beto"]],
    ["#backend #node", "#backend y #node", ["Ana (Anita)"]],
    ["backend y NODE", "#backend y #node", ["Ana (Anita)"]],
    ["#backend o #frontend", "#backend o #frontend", ["Ana (Anita)", "Beto", "Caro", "Dani"]],
    ["#backend -#php", "#backend, sin #php", ["Ana (Anita)"]],
    ["#backend o #frontend sin #php", "#backend o #frontend, sin #php", ["Ana (Anita)", "Caro"]],
    ["#backend #node o #frontend #php", "#backend y #node o #frontend y #php", ["Ana (Anita)", "Dani"]],
  ]) {
    const { text, mentions } = await correr(CARO, "tags", pedido);
    assert.equal(text.split("\n")[0], `🔖 *${titulo}* (${quienes.length} ${quienes.length === 1 ? "persona" : "personas"})`, pedido);
    assert.deepEqual(gente(text), quienes, pedido);
    assert.equal(mentions, undefined, "sin arrobar");
  }
  assert.equal((await correr(CARO, "tags", "#node #php")).text, "🔖 No hay nadie con #node y #php.");
  assert.equal((await correr(CARO, "tags", "#rust")).text, "🔖 No hay nadie con #rust. Nadie del grupo tiene #rust: con .tags ves los que hay.");
  assert.match((await correr(CARO, "tags", "-#php")).text, /^❌ Decime al menos un tag/);
});

test(".tags: --alias, --numero (el que muestra el grupo) y --nametag, de los admins, que respeta .notagall y .menciones off", async () => {
  repartir();
  assert.deepEqual(gente((await correr(CARO, "tags", "#backend --alias")).text), ["Anita", "Beto"]);
  assert.deepEqual(gente((await correr(CARO, "tags", "—numero #backend")).text), ["+59899000701 (Anita)", "Beto (sin número)"]);
  const negado = await correr(CARO, "tags", "#backend --nametag");
  assert.match(negado.text, /es de los admins/);
  assert.equal(negado.mentions, undefined);
  for (const palabra of ["--nametag", "—nametag", "nametag"]) {
    const r = await correr(BETO, "tags", `#backend ${palabra}`, { isAdmin: true });
    assert.deepEqual([gente(r.text), r.mentions], [["@701", "@702"], [ANA, BETO]], palabra);
  }
  F.updateUserInGroup(ANA, G, { sinTagall: true });
  const r = await correr(BETO, "tags", "#backend --nametag", { isAdmin: true });
  assert.deepEqual([gente(r.text), r.mentions], [["@702", "Ana (Anita)"], [BETO]]);
  assert.match(r.text, /🔕 A 1 persona no la arrobo: pidieron \.notagall\.$/);
  F.updateUserInGroup(ANA, G, { sinTagall: false });
  F.updateChat(G, { mentions: 0 });
  assert.equal((await correr(BETO, "tags", "#backend --nametag", { isAdmin: true })).mentions, undefined);
  assert.equal((await correr(BETO, "tags", "#backend --nametag", { isOwner: true })).mentions.length, 2);
});

test(".tags borrar: un admin, confirmando, le saca un tag a todo el grupo", async () => {
  repartir();
  assert.match((await correr(ANA, "tags", "borrar #backend confirmar")).text, /es de los admins/);
  assert.match((await correr(BETO, "tags", "borrar #backend", { isAdmin: true })).text, /^⚠️ Esto le saca #backend a todo el grupo \(3 personas\)/);
  assert.deepEqual(tagsDe(ANA), ["backend", "node"]);
  assert.equal((await correr(BETO, "tags", "borrar #backend confirmar", { isAdmin: true })).text, "🔖 Listo: le saqué #backend a 3 personas.");
  assert.deepEqual([tagsDe(ANA), tagsDe(BETO), tagsDe(SE_FUE)], [["node"], ["php"], ["node", "cobol"]]);
});

test(".tags on|off: de los admins; apagados no anda nada más, el perfil no los muestra, y al volver están", async () => {
  const { textoPerfil } = await import("../lib/perfil.js");
  repartir();
  assert.match(textoPerfil(G, ANA, F.getUser(ANA)).texto, /\n🔖 #backend #node/);
  await correr(ANA, "tags", "off");
  assert.equal(F.getChat(G).tags, 1, "quien no es admin no los apaga");
  assert.match((await correr(BETO, "tags", "off", { isAdmin: true })).text, /^🔖 Tags apagados/);
  for (const [comando, texto] of [["tag", "#rust"], ["tag", ""], ["tags", ""], ["tags", "#backend"]]) assert.equal((await correr(ANA, comando, texto)).text, T.TAGS_APAGADOS);
  assert.doesNotMatch(textoPerfil(G, ANA, F.getUser(ANA)).texto, /🔖/);
  assert.match((await correr(BETO, "tags", "on", { isAdmin: true })).text, /^🔖 Tags prendidos/);
  assert.deepEqual(tagsDe(ANA), ["backend", "node"]);
});
