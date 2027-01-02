import { updateChat, addManyToChatBlacklist, removeManyFromChatBlacklist, getChatBlacklist, getChat } from "../database-functions.js";
import { getComandosDeSeccion, getNombresSecciones } from "../lib/secciones.js";
import { normalizarComando, nombresDelComando } from "../lib/comandos.js";
import { estadoDe } from "../lib/estado-de-plugins.js";

const plugin = {};
plugin.cmd = ["blgrupos", "blsecciones", "blon", "bloff", "bladd", "bldel", "blrm", "blremove", "bllist"];
// .blrm and .blremove are .bldel; each of the others is a command of its own (lib/comandos.js).
plugin.comandos = [["blgrupos"], ["blsecciones"], ["blon"], ["bloff"], ["bladd"], ["bldel", "blrm", "blremove"], ["bllist"]];
plugin.onlyOwner = true;
plugin.menu = { tema: "owner", uso: ".bladd <comando>", emoji: "🔒", hace: "Lista negra de comandos del grupo: .blon la activa y .bloff la apaga, .bladd mines bloquea uno, con todos sus nombres (o una sección entera, .bladd +juegos; .blsecciones las lista), .bldel (o .blrm, .blremove) lo saca y .bllist la muestra. Desde privado, con el número del grupo en .blgrupos." };

// Temporary in-memory map: it keeps the last numbered group listing each owner saw, through a reload of this file
// (lib/estado-de-plugins.js).
const listasMostradas = estadoDe("owner-blacklist-grupo", () => new Map());

// What .bladd and .bldel were asked for: commands, and sections with "+" in front (lib/secciones.js). A command is
// cleaned as the dispatcher cleans a typed one (lib/comandos.js), or it's never the one compared: "@sticker" kept its
// "@", and ".menu?" its "?". A "!" or "#" in front, as other bots take, goes too.
function leerPedido(entrada) {
  const nombres = [];
  const seccionesOk = [];
  const seccionesMal = [];
  for (const parte of entrada.split(/\s+/)) {
    if (parte.startsWith("+")) {
      const nombreSeccion = parte.slice(1);
      const comandos = getComandosDeSeccion(nombreSeccion);
      if (!comandos) seccionesMal.push(nombreSeccion);
      else {
        nombres.push(...comandos);
        seccionesOk.push(nombreSeccion);
      }
    } else {
      const comando = normalizarComando(parte.replace(/^[!#]/, ""));
      if (comando) nombres.push(comando);
    }
  }
  return { nombres, seccionesOk, seccionesMal };
}

// Names by command (lib/comandos.js): each command once, by the first of its names given, with its other names.
function porComando(nombres) {
  const vistos = new Set();
  const comandos = [];
  for (const nombre of nombres) {
    if (vistos.has(nombre)) continue;
    const todos = nombresDelComando(nombre);
    for (const n of [nombre, ...todos]) vistos.add(n);
    comandos.push({ nombre, otros: todos.filter((n) => n !== nombre) });
  }
  return comandos;
}

const enumerar = (partes) => (partes.length > 1 ? `${partes.slice(0, -1).join(", ")} y ${partes.at(-1)}` : partes[0]);

plugin.run = async (m, { client, text, chat, usedPrefix, command }) => {
  // blsecciones: show the list of available sections
  if (command === "blsecciones") {
    const nombres = getNombresSecciones();
    const lista = nombres.map((n, i) => `${i + 1}. +${n}`).join("\n");
    return client.sendText(m.chat, `*Secciones disponibles:*\n${lista}\n\nPara bloquear una sección entera, usá el "+" adelante.\nEjemplo: ${usedPrefix}bladd 1 +juegos`, m);
  }

  // blgrupos: list every group the bot is in, numbered
  if (command === "blgrupos") {
    await client.insertAllGroup();
    const groupIds = Object.keys(client.chats).filter((id) => id.endsWith("@g.us"));

    if (groupIds.length === 0) return client.sendText(m.chat, "El bot no está en ningún grupo todavía.", m);

    const lista = groupIds.map((id) => ({ id, subject: client.chats[id]?.subject || client.chats[id]?.metadata?.subject || id }));
    listasMostradas.set(m.senderJid, lista);

    const texto = lista.map((g, i) => `${i + 1}. ${g.subject}`).join("\n");
    return client.sendText(m.chat, `*Grupos donde está el bot:*\n${texto}\n\nUsá el número junto al comando. Ejemplo: ${usedPrefix}blon 1`, m);
  }

  // For the rest: in a group, that group is the target. In private, the first argument is the number.
  let targetChat = m.chat;
  let restText = text;

  if (!m.isGroup) {
    const args = text.trim().split(/\s+/);
    const num = parseInt(args[0], 10);
    const lista = listasMostradas.get(m.senderJid);

    if (!lista) return client.sendText(m.chat, `Primero pedí la lista de grupos con *${usedPrefix}blgrupos*.`, m);
    if (!num || !lista[num - 1]) return client.sendText(m.chat, `Número de grupo inválido. Pedí la lista de nuevo con *${usedPrefix}blgrupos*.`, m);

    targetChat = lista[num - 1].id;
    restText = args.slice(1).join(" ");
  }

  const targetChatData = m.isGroup ? chat : getChat(targetChat);
  const nombreGrupo = client.chats[targetChat]?.subject || targetChat;

  switch (command) {
    case "blon": {
      updateChat(targetChat, { blacklistMode: true });
      return client.sendText(m.chat, `✅ Modo blacklist activado en *${nombreGrupo}*. Se bloquearán los comandos que agregues con *${usedPrefix}bladd*. Todo lo demás funciona normal.`, m);
    }

    case "bloff": {
      updateChat(targetChat, { blacklistMode: false });
      return client.sendText(m.chat, `☑️ Modo blacklist desactivado en *${nombreGrupo}*. Todos los comandos vuelven a funcionar.`, m);
    }

    case "bladd": {
      const entrada = restText?.trim().toLowerCase();
      if (!entrada) return client.sendText(m.chat, `Indicá qué bloquear. Para un comando: ${usedPrefix}bladd${m.isGroup ? "" : " 1"} sticker\nPara una sección: ${usedPrefix}bladd${m.isGroup ? "" : " 1"} +juegos\nVarios a la vez: ${usedPrefix}bladd${m.isGroup ? "" : " 1"} +juegos +canvas sticker`, m);

      const { nombres, seccionesOk, seccionesMal } = leerPedido(entrada);
      const comandos = porComando(nombres);

      if (comandos.length === 0) {
        return client.sendText(m.chat, `No se pudo bloquear nada.${seccionesMal.length ? ` Secciones inexistentes: ${seccionesMal.join(", ")}. Mirá las disponibles con ${usedPrefix}blsecciones.` : ""}`, m);
      }

      // One row per command, under the name it was asked by: the dispatcher asks by all its names
      // (database-functions.js), so .bladd kick holds .k and .rifle too, and a command already blocked by another
      // of its names isn't kept twice.
      const yaBloqueados = new Set(getChatBlacklist(targetChat).flatMap((c) => nombresDelComando(c)));
      addManyToChatBlacklist(targetChat, comandos.filter((c) => !yaBloqueados.has(c.nombre)).map((c) => c.nombre));

      const [solo] = comandos;
      let msg =
        comandos.length === 1 && !seccionesOk.length
          ? `🚫 Bloqueado en *${nombreGrupo}*: ${usedPrefix}${solo.nombre}${solo.otros.length ? ` (también se escribe ${enumerar(solo.otros.map((n) => `${usedPrefix}${n}`))})` : ""}.`
          : `🚫 Bloqueado en *${nombreGrupo}* (${comandos.length} ${comandos.length === 1 ? "comando" : "comandos"} en total, cada uno con todos sus nombres).`;
      if (seccionesOk.length) msg += `\nSecciones: ${seccionesOk.map((s) => `+${s}`).join(", ")}`;
      if (seccionesMal.length) msg += `\n⚠️ No existen: ${seccionesMal.join(", ")}`;
      return client.sendText(m.chat, msg, m);
    }

    case "bldel":
    case "blrm":
    case "blremove": {
      const entrada = restText?.trim().toLowerCase();
      if (!entrada) return client.sendText(m.chat, `Indicá qué desbloquear. Para un comando: ${usedPrefix}bldel${m.isGroup ? "" : " 1"} sticker\nPara una sección: ${usedPrefix}bldel${m.isGroup ? "" : " 1"} +juegos\nVarios a la vez: ${usedPrefix}bldel${m.isGroup ? "" : " 1"} +juegos +canvas sticker`, m);

      const { nombres, seccionesOk, seccionesMal } = leerPedido(entrada);

      if (nombres.length === 0) {
        return client.sendText(m.chat, `No se pudo desbloquear nada.${seccionesMal.length ? ` Secciones inexistentes: ${seccionesMal.join(", ")}. Mirá las disponibles con ${usedPrefix}blsecciones.` : ""}`, m);
      }

      // Every name of each command: a block kept under another of its names goes too (.bldel setgenero takes the one
      // kept as .genero), or it said it was unblocked and stayed.
      removeManyFromChatBlacklist(targetChat, [...new Set(nombres.flatMap((n) => nombresDelComando(n)))]);

      let msg = `✅ Desbloqueado en *${nombreGrupo}*.`;
      if (seccionesOk.length) msg += `\nSecciones: ${seccionesOk.map((s) => `+${s}`).join(", ")}`;
      if (seccionesMal.length) msg += `\n⚠️ No existen: ${seccionesMal.join(", ")}`;
      return client.sendText(m.chat, msg, m);
    }

    case "bllist": {
      const list = getChatBlacklist(targetChat);
      const estado = targetChatData?.blacklistMode ? "🟢 Activado" : "🔴 Desactivado";

      if (list.length === 0) {
        return client.sendText(m.chat, `*Grupo:* ${nombreGrupo}\n*Modo blacklist:* ${estado}\n\nNo hay comandos bloqueados. Agregá con *${usedPrefix}bladd${m.isGroup ? "" : " <número>"} <comando o +sección>*.`, m);
      }

      // A command once, by the name it was blocked with, and the others it's blocked by: a section kept several of one.
      const comandos = porComando(list);
      const lista = comandos.map((c, i) => `${i + 1}. ${c.nombre}${c.otros.length ? ` (también ${c.otros.join(", ")})` : ""}`).join("\n");
      return client.sendText(m.chat, `*Grupo:* ${nombreGrupo}\n*Modo blacklist:* ${estado}\n\n*Comandos bloqueados (${comandos.length}):*\n${lista}`, m);
    }
  }
};

export default plugin;
