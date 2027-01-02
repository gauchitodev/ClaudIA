// A bot on the core alone, from connecting to being thrown out: crearWhatsApp and the dispatcher, with Baileys's own
// socket connected to a server on this machine (servidor-falso.mjs). Run by bot-entero.test.mjs in a process of its
// own, which a socket leaves timers in: given an empty folder, it prints what happened as one line of JSON and ends.
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { messageSecretCrypto, proto } from "@whiskeysockets/baileys";
import { crearDespachador, crearMenu, crearRegistro } from "../index.js";
import { crearWhatsApp } from "../whatsapp/index.js";
import { _dep as RED, RECONEXION } from "../whatsapp/reconexion.js";
import { abrirSesion, faltaVincular } from "../whatsapp/sesion.js";
import { RITMO } from "../whatsapp/ritmo.js";
import { _dep as VERSION } from "../whatsapp/version-wa.js";
import { claves, hasta, hijo, levantarServidor } from "./servidor-falso.mjs";

const dichos = [];
for (const nivel of ["log", "info", "warn", "error"]) console[nivel] = (...partes) => void dichos.push(partes.map(String).join(" "));
setTimeout(() => {
  process.stderr.write(`bot-entero.mjs: pasó un minuto sin terminar\n${dichos.join("\n")}\n`);
  process.exit(2);
}, 60_000).unref();

// Nothing of the network but the server here, and no waits worth their time.
VERSION.deWhatsApp = async () => ({ version: [2, 3000, 1], isLatest: true });
RED.lookup = async () => "127.0.0.1";
RECONEXION.PASO_MS = 50;
RITMO.MIN_ENTRE_MENSAJES_MS = 1;

const [carpeta] = process.argv.slice(2);
const sesion = path.join(carpeta, "sesion");
const GRUPO = "120363000000000001@g.us";
const BOT = { id: "59800000001:5@s.whatsapp.net", lid: "100000000000001:5@lid" };
// The owner, whose messages in the group bring their LID alone; an admin of the group's; and someone else.
const DUENIA = { lid: "200000000000001@lid", pn: "59899000001@s.whatsapp.net" };
const ADMIN = { lid: "200000000000002@lid", pn: "59899000002@s.whatsapp.net", type: "admin" };
const OTRA = { lid: "200000000000003@lid", pn: "59899000003@s.whatsapp.net" };
const GENTE = [DUENIA, ADMIN, OTRA];

// ---- WhatsApp --------------------------------------------------------------------------------------------------
const pedidos = []; // what the bot asked, by its xmlns
let mandados = 0; // the messages it sent
function respuestaA(nodo) {
  if (nodo.tag === "message") mandados++;
  if (nodo.tag !== "iq") return null;
  const { xmlns, type, to } = nodo.attrs;
  pedidos.push(`${xmlns} ${type}`);
  const respuesta = (...content) => ({ tag: "iq", attrs: { type: "result", id: nodo.attrs.id, from: to }, content });
  if (xmlns === "usync") {
    const lista = hijo(hijo(nodo, "usync"), "list").content.map((usuario) => {
      // By its id, or by the number written inside (lidSegunWhatsApp).
      const jid = usuario.attrs.jid || `${String(hijo(usuario, "contact")?.content || "").replace(/\D/g, "")}@s.whatsapp.net`;
      const quien = GENTE.find((g) => [g.lid, g.pn].includes(jid));
      return { tag: "user", attrs: { jid }, content: [{ tag: "devices", attrs: {}, content: [{ tag: "device-list", attrs: {}, content: [{ tag: "device", attrs: { id: "0", "key-index": "0" } }] }] }, { tag: "lid", attrs: { val: quien?.lid || jid } }] };
    });
    return respuesta({ tag: "usync", attrs: {}, content: [{ tag: "list", attrs: {}, content: lista }] });
  }
  if (xmlns === "encrypt" && type === "get" && hijo(nodo, "key")) return respuesta({ tag: "list", attrs: {}, content: hijo(nodo, "key").content.map((u) => claves(u.attrs.jid)) });
  if (xmlns === "encrypt" && type === "get") return respuesta({ tag: "count", attrs: { value: "100" } });
  if (xmlns === "w:g2" && type === "get") {
    const group = { tag: "group", attrs: { id: GRUPO.split("@")[0], subject: "Familia", creation: "1700000000", s_t: "1700000000", addressing_mode: "lid" }, content: GENTE.map(({ lid, pn, type: admin }) => ({ tag: "participant", attrs: { jid: lid, phone_number: pn, ...(admin && { type: admin }) } })) };
    return respuesta(to === "@g.us" ? { tag: "groups", attrs: {}, content: [group] } : group);
  }
  return respuesta();
}

const servidor = await levantarServidor({ respuestaA, socket: () => whatsapp.conexion.client });
const nodo = (tag, attrs, content) => whatsapp.conexion.client.ws.emit(`CB:${tag}`, { tag, attrs, content });
const ahora = () => String(Math.floor(Date.now() / 1000));
let proximo = 1;
// Someone sends something in the group, as a group listed by LID brings it: without their number. Gives its id.
const manda = ({ lid }, mensaje, attrs = {}) => {
  const id = `M${proximo++}`;
  nodo("message", { from: GRUPO, id, participant: lid, addressing_mode: "lid", t: ahora(), type: "text", ...attrs }, [{ tag: "plaintext", attrs: {}, content: proto.Message.encode(proto.Message.create(mensaje)).finish() }]);
  return id;
};
const escribe = (quien, texto) => manda(quien, { conversation: texto });
// And edits it, the way phones do: encrypted with the secret the message brought.
const conSecreto = (texto, messageSecret) => ({ conversation: texto, messageContextInfo: { messageSecret } });
const edicionCifrada = ({ lid }, id, texto, secreto) => {
  const key = { remoteJid: GRUPO, fromMe: true, id };
  const nota = proto.Message.encode(proto.Message.create({ protocolMessage: { key, type: 14, editedMessage: { conversation: texto } } })).finish();
  const encIv = randomBytes(12);
  const encPayload = messageSecretCrypto.encryptAddon(nota, secreto, encIv, id, { originalSender: lid, addonSender: lid }, "Message Edit");
  return { secretEncryptedMessage: { targetMessageKey: { ...key, participant: lid }, encPayload, encIv, secretEncType: 2 } };
};

// ---- The bot ---------------------------------------------------------------------------------------------------
// Paired already: WhatsApp gave it its account.
fs.mkdirSync(sesion, { recursive: true });
const { state, saveCreds } = abrirSesion(sesion);
Object.assign(state.creds, { me: { ...BOT, name: "Bot" }, account: { details: Buffer.from("x") }, registered: true });
await saveCreds();

const eventos = [];
const salidas = [];
const opciones = { owners: ["+598 99 000 001"], carpeta: sesion, carpetaTmp: path.join(carpeta, "tmp"), salir: (codigo) => void salidas.push(codigo) };
// What it says, once it's out.
const contestados = [];
const envolver = async ({ contenido }, mandar) => {
  const enviado = await mandar(contenido);
  if (enviado) contestados.push(contenido.text);
  return enviado;
};
const whatsapp = crearWhatsApp({ ...opciones, envolver, baileys: { waWebSocketUrl: servidor.url, connectTimeoutMs: 30_000, defaultQueryTimeoutMs: 5000 } });
const registro = crearRegistro();
const plugin = (nombre, bandera) => (registro.plugins[nombre] = { cmd: [nombre], ...(bandera && { [bandera]: true }), menu: { uso: `.${nombre}` }, run: (m, { client }) => client.sendText(m.chat, `${nombre}, @${m.sender.split("@")[0]}`, m) });
plugin("hola");
plugin("cerrar", "onlyAdmin");
plugin("respaldo", "onlyOwner");
registro.plugins.menu = crearMenu({ registro, titulo: "Mi bot" });
// What it reads of what others write that isn't a command: each message, and each edit by the message it rewrites.
const leidos = [];
registro.plugins.lee = {
  before: async (m) => {
    const nota = m.message?.protocolMessage;
    if (nota?.type === 14) leidos.push([`${nota.key.id} dice ahora`, nota.editedMessage.conversation]);
    else if (m.text && !m.fromMe && !m.text.startsWith(".")) leidos.push([m.key.id, m.text]);
  },
};
const atender = crearDespachador({ registro, transporte: whatsapp.transporte, quienEs: whatsapp.quienEs, textos: { onlyAdmin: "solo los admins", onlyOwner: "solo el dueño" } });

const abiertas = () => eventos.filter(([que]) => que === "abrir").length;
await whatsapp.conectar({
  mensaje: atender,
  abrir: ({ primera }) => void eventos.push(["abrir", primera, whatsapp.conexion.botConectado]),
  cerrar: (codigo) => void eventos.push(["cerrar", codigo]),
});
const abrirse = async () => {
  const antes = abiertas();
  if (!(await hasta(() => whatsapp.conexion.client.ws.isOpen, 5000))) throw new Error("el socket no llegó a abrirse contra el servidor de acá");
  nodo("success", { lid: BOT.lid, t: ahora() });
  await hasta(() => abiertas() > antes, 5000);
};
// What the bot says back to someone, once it got to the server.
const contesta = async (quien, texto) => {
  const [antes, mandadosAntes] = [contestados.length, mandados];
  await escribe(quien, texto);
  await hasta(() => contestados.length > antes && mandados > mandadosAntes, 5000);
  return contestados.slice(antes).join(" / ");
};

const resultado = {};
await abrirse();
const { jid, lid } = whatsapp.conexion.client.user;
resultado.bot = { jid, lid };
// Who the owners are, asked as it opens.
await hasta(() => whatsapp.owners.ownersConfirmados.size === 1, 5000);
resultado.primera = { hola: await contesta(OTRA, ".hola"), cerrar: [await contesta(OTRA, ".cerrar"), await contesta(ADMIN, ".cerrar")], respaldo: [await contesta(ADMIN, ".respaldo"), await contesta(DUENIA, ".respaldo")] };
resultado.menu = [await contesta(OTRA, ".menu"), await contesta(ADMIN, ".menu"), await contesta(DUENIA, ".menu")];
resultado.grupo = whatsapp.grupos.enCache(GRUPO)?.subject;
resultado.consultasAlGrupo = pedidos.filter((p) => p === "w:g2 get").length;

// What was sent while the bot was away: it comes all at once when it's back, and Baileys holds it until WhatsApp says
// that was all.
const mientrasNoEstaba = async (mandar) => {
  const { ev } = whatsapp.conexion.client;
  ev.buffer();
  const id = mandar({ offline: "1" });
  await new Promise((sigue) => setTimeout(sigue, 200));
  ev.flush();
  return id;
};
// Someone writes and edits it, with the bot there and with the bot away.
const secreto = randomBytes(32);
const escrito = manda(OTRA, conSecreto("vendo bici", secreto));
await hasta(() => leidos.length === 1, 5000);
manda(OTRA, edicionCifrada(OTRA, escrito, "vendo bici a $ 3.500", secreto));
await hasta(() => leidos.length === 2, 5000);
const perdido = await mientrasNoEstaba((afuera) => {
  const id = manda(OTRA, conSecreto("vendo radio", secreto), afuera);
  manda(OTRA, edicionCifrada(OTRA, id, "vendo radio a $ 300", secreto), afuera);
  return id;
});
await hasta(() => leidos.length === 3, 5000);
resultado.ediciones = { leidos, escrito, perdido };

// Another one in this folder keeps out.
await crearWhatsApp(opciones).conectar();
resultado.otro = { salio: salidas.splice(0), dijo: dichos.some((d) => d.includes(`Ya hay otro bot corriendo con esta sesión (pid ${process.pid})`)) };

// The network goes, and comes back.
servidor.cortar();
await hasta(() => eventos.some(([que]) => que === "cerrar"), 5000);
const caido = whatsapp.conexion.client;
await hasta(() => whatsapp.conexion.client !== caido, 5000);
await abrirse();
resultado.vuelta = { hola: await contesta(OTRA, ".hola"), mismoSocket: whatsapp.conexion.client === caido };
// What had been written before, edited meanwhile: the new socket opens it all the same.
await mientrasNoEstaba((afuera) => manda(OTRA, edicionCifrada(OTRA, escrito, "vendo bici a $ 3.000", secreto), afuera));
await hasta(() => leidos.length === 4, 5000);

// WhatsApp closes the session: someone took the bot off the phone's linked devices.
nodo("stream:error", { code: "401" }, [{ tag: "conflict", attrs: { type: "device_removed" } }]);
await hasta(() => salidas.length, 10_000);
resultado.final = { salio: salidas, faltaVincular: faltaVincular(abrirSesion(sesion).state.creds) };

process.stdout.write(`${JSON.stringify({ ...resultado, eventos, mandados, dichos })}\n`);
process.exit(0);
