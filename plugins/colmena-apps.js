import { appsEn, prender } from "../lib/colmena-apps.js";
import { limpiarPalabra, leerInterruptor } from "../lib/comandos.js";
import txt from "../lib/strings.js";

// .apps: the hive's apps in this chat (lib/colmena-apps.js): commands that run on the hive's server, among the ones
// this install's owner approved (.colmena aprobar, plugins/colmena.js). Anyone sees which there are and how each is
// typed. In a group each one is off until an admin switches it on there (.apps <app> on), and off again with off; in
// private they all run. Not one more of config-on-off.js: which apps there are isn't the bot's to know beforehand.
const plugin = {};
plugin.cmd = ["apps"];
plugin.menu = { tema: "extras", uso: ".apps", emoji: "🐝", hace: "Las apps de la colmena que tiene esta Claudia, si está en una: comandos que corren en el servidor de la colmena. En un grupo, un admin prende o apaga cada una con .apps <app> on|off." };

// How an app's commands are typed: its example when it has one, its name when not.
const comoSeUsa = (app) => app.comandos.map((c) => `.${c.uso || c.nombre}`).join(" · ");
const lasQueHay = (apps) => (apps.length ? ` Las que hay: ${apps.join(", ")}.` : "");

function lista(apps, enGrupo) {
  if (!apps.length) return "🐝 Esta Claudia no tiene apps de la colmena.";
  const bloques = apps.map((app) => {
    const marca = enGrupo ? `${app.prendida ? "✅" : "❌"} ` : "";
    return `${marca}*${app.nombre}* (${app.app}): ${comoSeUsa(app)}${app.descripcion ? `\n${app.descripcion}` : ""}`;
  });
  if (!enGrupo) return `🐝 Apps de la colmena (por privado andan todas):\n\n${bloques.join("\n\n")}`;
  return `🐝 Apps de la colmena en este grupo:\n\n${bloques.join("\n\n")}\n\nUn admin prende o apaga una con .apps <app> on|off`;
}

plugin.run = async (m, { client, args = [], isAdmin, isOwner }) => {
  try {
    const apps = appsEn(m.chat);
    if (!args.length) return await client.sendText(m.chat, lista(apps, m.isGroup), m);
    if (!m.isGroup) return await client.sendText(m.chat, "🐝 Por privado andan todas: el interruptor es de cada grupo.", m);
    if (!isAdmin && !isOwner) return await client.sendText(m.chat, txt.onlyAdmin, m);
    const id = limpiarPalabra(args[0]);
    const si = leerInterruptor(args[1]);
    const ids = apps.map((a) => a.app);
    if (si === null) return await client.sendText(m.chat, `🐝 Es así: .apps <app> on|off.${lasQueHay(ids)}`, m);
    const r = prender(m.chat, id, si);
    if (!r.ok) return await client.sendText(m.chat, `🐝 No hay ninguna app «${id}».${lasQueHay(r.apps)}`, m);
    const nombre = `*${r.app.nombre}*`;
    if (!r.cambio) return await client.sendText(m.chat, `🐝 ${nombre} ya estaba ${si ? "prendida" : "apagada"} en este grupo.`, m);
    return await client.sendText(m.chat, si ? `🐝 Listo: ${nombre} anda en este grupo: ${comoSeUsa(r.app)}` : `🐝 Listo: ${nombre} queda apagada en este grupo.`, m);
  } catch (e) {
    console.error("[apps] ERROR:", e);
    return client.sendText(m.chat, "🐝 Algo falló con las apps de la colmena. Mirá el log.", m);
  }
};

export default plugin;
