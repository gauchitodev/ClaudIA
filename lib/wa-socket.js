import { crearSocket } from "#core/whatsapp/wa-socket";
import { gruposParticipando, metadataDe } from "./cache-grupos.js";
import { muestraCanalEn, tocaMostrar } from "./canal.js";
import { configuracion } from "./configuracion.js";
import { envolverEnvios } from "./envios.js";
import { CARPETA_TMP } from "./ffmpeg.js";

// ClaudIA's client and messages: the core's (core/whatsapp/wa-socket.js), with her sends (lib/envios.js) and her groups
// (lib/cache-grupos.js).
export { _dep, desenvolverStickerConSonido, mensajeGuardado, motivoSinArchivo, serialize, smsg } from "#core/whatsapp/wa-socket";

// The group's link ([tarjetaGrupo]) at the foot of a file with a caption, a few times a day in each chat, on the
// channel's count (lib/canal.js, tocaMostrar). It was an "externalAdReply" card, and WhatsApp doesn't deliver a message
// with one (lib/canal.js, conCanal). Where the bot's channel shows, that one goes instead (lib/envios.js): a message
// carries one link.
function pieDeArchivo({ jid, tipo, caption }) {
  const tarjeta = configuracion.tarjetaGrupo;
  if (!tarjeta?.enlace || !["image", "video", "document"].includes(tipo) || muestraCanalEn(jid) || !tocaMostrar(jid)) return caption;
  return [caption, `${tarjeta.cuerpo || tarjeta.titulo}: ${tarjeta.enlace}`].filter(Boolean).join("\n\n");
}

export const makeWASocket = crearSocket({ envolverEnvios, grupos: { gruposParticipando, metadataDe }, carpeta: CARPETA_TMP, pieDeArchivo });
