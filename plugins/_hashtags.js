import { agregarEntradaHashtag, contarEntradasUsuarioSemana, ganarCoins } from "../database-functions.js";
import { HASHTAGS_CONFIG, semanaDe } from "../lib/hashtags.js";
import { COINS, monedasActivas } from "../lib/urucoins.js";
import { esComando } from "../lib/comandos.js";

const plugin = (m) => m;
plugin.menu = [
  { tema: "temáticas", uso: "#quejadelunes", emoji: "😤", hace: "Registra tu queja de la semana." },
  { tema: "temáticas", uso: "#historiasrandom", emoji: "🎲", hace: "Registra una historia random." },
  { tema: "temáticas", uso: "#recomendado", emoji: "⭐", hace: "Registra una recomendación." },
];

plugin.before = async (m, { client, chat }) => {
  try {
    // A command with a hashtag in it isn't an entry (lib/comandos.js).
    if (!m.isGroup || !m.text || esComando(m.text)) return;
    // With the fun off (.diversion off, .modo compraventa), the weekly hashtags go with their lists (.quejas, .historias,
    // .recomendados): otherwise a sale written with "#recomendado" in a buy-and-sell group gets "⭐ Recomendación #3
    // registrada".
    if (chat?.diversion === 0) return;
    if (m.fromMe || m.isBaileys) return;
    if (m.moderado) return; // deleted by the moderation: it isn't an entry

    // Each hashtag once, however many times it's written, and one answer for all of them: "#recomendado" repeated a
    // thousand times in a message was a thousand entries and a thousand answers, hours of the bot's messages queued in
    // the group, with whatever else it had to say there behind them.
    const hashtagsEncontrados = [...new Set([...m.text.matchAll(/#(\w+)/gi)].map((match) => match[1].toLowerCase()))].filter((tag) => HASHTAGS_CONFIG[tag]);
    if (hashtagsEncontrados.length === 0) return;

    const semana = semanaDe(Date.now());
    const lineas = [];
    for (const tag of hashtagsEncontrados) {
      const config = HASHTAGS_CONFIG[tag];
      const numero = agregarEntradaHashtag({
        chat: m.chat,
        hashtag: tag,
        usuario: m.sender,
        contenido: m.text,
        messageId: m.key?.id || null,
        semana,
      });

      // a UruCoins prize, up to a cap of entries per hashtag per week
      let premio = "";
      if (monedasActivas(m.chat) && contarEntradasUsuarioSemana(m.chat, tag, m.sender, semana) <= COINS.TOPE_HASHTAG_SEMANA) {
        ganarCoins(m.chat, m.sender, COINS.HASHTAG, `hashtag_${tag}`);
        premio = ` 🪙 +${COINS.HASHTAG}`;
      }

      lineas.push(`${config.emoji} *${config.nombre} #${numero}* registrada.${premio}`);
    }
    await client.sendText(m.chat, lineas.join("\n"), m);
  } catch (e) {
    console.error("[hashtags] ERROR:", e);
  }
  return;
};

export default plugin;
