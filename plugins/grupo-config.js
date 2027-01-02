import { rolesPorPersona } from "../lib/roles.js";
import { apagadosDe } from "../lib/juegos-apagados.js";
import { MODOS_VOZ } from "../lib/voz.js";
import { limiteEnPalabras } from "../lib/antiflood.js";
import { MOSTRAR_CANAL, cuanto, etiquetaDelCanal } from "../lib/canal.js";

const plugin = {};
plugin.cmd = ["config"];
plugin.onlyGroup = true;
plugin.botAdmin = true;
plugin.onlyAdmin = true;
plugin.menu = { tema: "admins", uso: ".config", emoji: "⚙️", hace: "Ver la configuración actual del bot en el grupo" };

plugin.run = async (m, { client, groupMetadata, chat }) => {
  const { isBanned, adminMode, adultMode, antiGroups, antiChannels, allAntiLinks, antiInstagram, antiTiktok, antiTelegram, antiLiveLocation, antiViewOnce, antiStickerSonido, antiFlood, games, welcome, detect, antiDelete: del, reactions, mentions, mostrarCanal, canalVeces, canalCada, canalReenviado, canalEtiqueta, preguntaDia, triviaRelampago, changas, espias, encargos, pueblo, eco, recapSemanal, horarioJuegos, casino, diversion, convertidores, compraventa, charla, saludos, saludoCumple, monedas, ascensos, horarioGrupo, horarioGrupoFalla, reglas, iniciativa, antiStatus, stickersAuto, voz, catalogoAuto, mercadosSolos, mercadosEnHorario, tags, tagsSoloAdmins, tagsSacarse, playCorto } = chat;
  // Once per person, as .roles: someone with a role under each of their ids came out twice. And as the group lists
  // them: a role under a number that moved on named whoever had it before.
  const roles = rolesPorPersona(m.chat, groupMetadata?.participants);
  const conRol = (rol) => [...roles].filter(([, r]) => r === rol).map(([id]) => `@${id.split("@")[0]}`);
  const admins = conRol("admin");
  const mods = conRol("mod");
  // What carries the bot's channel and how often, where it's on, as .mostrarcanal chose it: once every so many commands,
  // and then only what answers one, or by the day.
  const canalPorDia = canalVeces === MOSTRAR_CANAL.SIEMPRE ? "siempre" : `hasta ${canalVeces} ${canalVeces === 1 ? "vez" : "veces"} por día`;
  const delCanal = mostrarCanal && canalCada ? `lo que contesto a comandos, ${cuanto(m.chat)}` : `lo que contesto a comandos y en los archivos${mostrarCanal ? `, ${canalPorDia}` : ""}`;

  // Each ✅/❌ names the command that switches it, and the line under the heading says how: some fifteen named none,
  // so "❌ Bot reacciona" gave no way to know it was .reacciones (test/modo.test.mjs).
  const text = `
[⚙️] 𝙲𝙾𝙽𝙵𝙸𝙶 𝙳𝙴 𝙶𝚁𝚄𝙿𝙾 [⚙️]
  
*Nombre:* ${groupMetadata.subject}
  
${groupMetadata.id}
  
*Configuración de grupo:*
_Las de ✅ y ❌ se prenden con on y se apagan con off: .charla on, .charla off._
✅ Claudia prendida en el grupo; con off, un admin la apaga del todo (.claudia)
${isBanned ? "✅" : "❌"} BanChat (.bc, solo el owner)
${adminMode ? "✅" : "❌"} Solo admins (.modoadmin)
${adultMode ? "✅" : "❌"} Modo adulto (.18)
${antiGroups ? "✅" : "❌"} AntiLinks grupos WhatsApp (.antigrupos)
${antiChannels ? "✅" : "❌"} AntiLinks canales WhatsApp (.anticanales)
${allAntiLinks ? "✅" : "❌"} Anti cualquier link (.antilink)
${antiInstagram ? "✅" : "❌"} Anti links Instagram (.antiinstagram)
${antiTiktok ? "✅" : "❌"} Anti links TikTok (.antitiktok)
${antiTelegram ? "✅" : "❌"} Anti links Telegram (.antitelegram)
${antiLiveLocation ? "✅" : "❌"} Anti ubicación en tiempo real (.antiubicacion)
${antiViewOnce ? "✅" : "❌"} Anti mensajes de ver una vez (.antivistaunica)
${antiStickerSonido ? "✅" : "❌"} Anti stickers con sonido (.antistickersonido)
${antiFlood ? "✅" : "❌"} Anti flood: ${limiteEnPalabras()} (.antiflood)
${games ? "✅" : "❌"} Uso de juegos (.juegos)
${casino ? "✅" : "❌"} Casino y apuestas (.casino)
${diversion === 0 ? "❌" : "✅"} Diversión: parejas, familias, frases, horóscopo, temáticas, ranking (.diversion)
${convertidores === 0 ? "❌" : "✅"} Stickers y convertidores: .s, .ttp, .tts, .qr, efectos de audio (.convertidores)
🎮 Juegos apagados de a uno: ${apagadosDe(chat).join(", ") || "ninguno"} (.juego)
${antiStatus ? "✅" : "❌"} Anti menciones del grupo en estados (.antiestados)
${stickersAuto ? "✅" : "❌"} Stickers por su cuenta (.respuestastickers)
🎙️ Voz: ${MODOS_VOZ[voz || ""] || voz} (.voz)
${playCorto ? "✅" : "❌"} Respuesta corta de .play y .video: un solo aviso, sin la vista previa (.playcorto)
🕒 Horario de juegos: ${horarioJuegos ? `${horarioJuegos.replace("-", " a ")}; los mercados, ${mercadosEnHorario ? "también (.horariojuegos mercados off)" : "a cualquier hora (.horariojuegos mercados on)"}` : "sin horario (.horariojuegos)"}
🌙 Horario del grupo: ${horarioGrupo ? `${horarioGrupo.replace("-", " a ")} (se cierra solo fuera de eso)${horarioGrupoFalla ? " ⚠️ no lo puedo cumplir: ¿sigo siendo admin?" : ""}` : "sin horario (.horariogrupo)"}
📋 Reglas: ${reglas ? "cargadas (.reglas)" : "sin cargar (.reglas set <texto>)"}
${welcome ? "✅" : "❌"} Welcome - Bye (.welcome)
${detect ? "✅" : "❌"} Alertas de grupo (.detect)
${mentions ? "✅" : "❌"} Uso de .tagall y ht (.menciones, solo el owner)
${mostrarCanal ? "✅" : "❌"} El canal del bot en ${delCanal} (.mostrarcanal)
${canalReenviado ? "✅" : "❌"} El canal como reenviado, con «Forwarded», en vez de su link (.canalreenviado)
📣 Arriba de lo reenviado desde el canal: ${canalEtiqueta ? `«${canalEtiqueta}»` : etiquetaDelCanal() ? `«${etiquetaDelCanal()}», el de todos los grupos` : "su nombre"} (.setcanaltag)
${del ? "✅" : "❌"} Anti Eliminar Mensajes (.antieliminar)
${reactions ? "✅" : "❌"} Bot reacciona (.reacciones)
${preguntaDia ? "✅" : "❌"} Pregunta del día (.preguntadeldia)
${triviaRelampago ? "✅" : "❌"} Trivia relámpago (.triviarelampago)
${changas ? "✅" : "❌"} Changas grupales por mi cuenta (.changas)
${espias ? "✅" : "❌"} Misión secreta (.espias)
${encargos ? "✅" : "❌"} Encargos urgentes (.encargos)
${pueblo ? "✅" : "❌"} El pueblo (.pueblo)
${eco === 0 ? "❌" : "✅"} El Eco, el diario del pueblo, los domingos (.eco)
${recapSemanal ? "✅" : "❌"} Recap semanal (.recapsemanal)
${charla ? "✅" : "❌"} Charla automática de Claudia (.charla)
${iniciativa ? "✅" : "❌"} Iniciativa de Claudia (.iniciativa)
${saludos ? "✅" : "❌"} Saludo automático (.saludos)
${saludoCumple === 0 ? "❌" : "✅"} Saludo de cumpleaños (.saludocumple)
${monedas ? "✅" : "❌"} Economía de UruCoins (.monedas)
${ascensos ? "✅" : "❌"} Avisos de ascenso de rango (.ascensos)
${tags === 0 ? "❌" : "✅"} Tags, para encontrar gente por lo que hace (.tags)
🔖 Los tags los pone ${tagsSoloAdmins ? "solo un admin" : "cada uno"} (.tags soloadmins) y los saca ${tagsSacarse === 0 ? "solo un admin" : "cada uno"} (.tags sacarse)
${compraventa === 0 ? "❌" : "✅"} Compraventa: .vendo, #vendo, .catalogo, .avisame, .calificar (.compraventa)
${catalogoAuto ? "✅" : "❌"} Catálogo cada tanto, en modo compraventa (.catalogoauto)
${mercadosSolos === 1 ? "✅" : "❌"} Mercados de los partidos de Peñarol y Nacional (.mercadosauto)
🛡️ Admins del bot: ${admins.join(", ") || "nadie"} (.adminbot)
🧹 Moderadores: ${mods.join(", ") || "nadie"} (.moderador)`.trim();

  await client.sendText(m.chat, text, m, { mentions: [...roles.keys()] });
};

export default plugin;
