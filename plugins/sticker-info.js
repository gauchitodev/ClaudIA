import { examinarSticker } from "../lib/stickers-grupo.js";
import { shaDelArchivo } from "../lib/adjuntos.js";
import { sinMenciones } from "../lib/menciones.js";

// .infosticker, answering a sticker: what Claudia wrote down when she looked at it and heard it, which is what she and
// .stickerazar pick it by (lib/stickers-grupo.js), and how many times the group sent it. One she hasn't looked at yet,
// she looks at on the spot, or says why she can't. For the admins: that takes a request to the AI.
const plugin = {};
plugin.cmd = ["infosticker"];
plugin.onlyGroup = true;
plugin.onlyAdmin = true;
plugin.menu = { tema: "admins", uso: ".infosticker", emoji: "🔍", hace: "Solo admins: respondiendo a un sticker, qué vio y qué escuchó Claudia en él, y cuántas veces lo mandaron en el grupo." };

function ficha({ estado, veces, muestra, conSonido, suena, ver, oir, recien }, usedPrefix) {
  const lineas = [muestra ? `👁️ *Vi:* ${muestra}` : `👁️ No lo pude mirar porque ${ver}.`];
  // The sound is the one she kept with it in this group: a quote may come without it.
  if (conSonido) lineas.push(suena ? `👂 *Escuché:* ${suena}` : `👂 Tiene sonido, pero no lo pude escuchar porque ${oir}.`);
  else if (estado === "guardado") lineas.push("🔇 Lo guardé sin sonido: si al tocarlo suena, mandalo de nuevo.");
  if (estado === "guardado") lineas.push(`📦 Lo mandaron ${veces} ${veces === 1 ? "vez" : "veces"} en este grupo.`);
  else if (estado === "sacado") lineas.push(`🚫 Un admin lo sacó con ${usedPrefix}sacarsticker: acá no lo mando.`);
  else lineas.push("📦 No lo tengo guardado en este grupo: acá no lo mando, ni sé si tiene sonido.");
  if (recien) lineas.push("🆕 Lo miré recién.");
  return lineas.join("\n");
}

plugin.run = async (m, { client, usedPrefix, command }) => {
  const q = m.quoted;
  if (!/sticker/i.test(q?.mediaType || q?.mtype || "")) return client.sendText(m.chat, `Respondé a un sticker con ${usedPrefix}${command} y te digo qué vi y qué escuché en él.`, m);
  const info = await examinarSticker(m.chat, {
    sha: shaDelArchivo(q.mediaMessage?.[q.mediaType]),
    bajar: async () => q.download?.().catch(() => null),
    alMirar: () => client.sendPresenceUpdate("composing", m.chat).catch(() => {}),
  });
  // The AI copies what the sticker has written, and an "@" with a number after it would tag someone.
  return client.sendText(m.chat, info ? sinMenciones(ficha(info, usedPrefix)) : "No pude bajar ese sticker, probá de nuevo.", m);
};

export default plugin;
