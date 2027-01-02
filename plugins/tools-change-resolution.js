import { redimensionar, dimensionesImagen } from "../lib/canvas.js";
import { puedeRecuperarCitado } from "../lib/vista-unica.js";
import { excedeTope, TOPES_MEDIA } from "../lib/tamano-media.js";
import txt from "../lib/strings.js";

// jimp works synchronously, with the whole bot waiting. So both the picture that comes in (a file of a few KB can be a
// PNG thousands of pixels a side) and the one that goes out (4096 a side held it for 7 s) have a ceiling, and the
// picture is decoded once. 13 megapixels is the biggest photo WhatsApp sends (4096 x 3072, in HD), about a second:
// with 25 and the picture decoded twice, a 16-megapixel one froze the bot 8 s and took the memory to 860 MB, and past
// 20 jpeg-js gave up halfway, with no answer.
const MAX_MEGAPIXELES = 13;
const MAX_LADO = 2048;

const plugin = {};
plugin.cmd = ["res"];
plugin.convertidores = true;
plugin.botAdmin = true;
plugin.menu = { tema: "convertidores", uso: ".res 500", emoji: "📐", hace: "Cambia el tamaño de la imagen que respondés: .res 500 o .res 300x600." };

// .res 500 (height, keeping the aspect ratio) or .res 300x600, replying to an image
plugin.run = async (m, { client, text, usedPrefix, command, isAdmin, isOwner }) => {
  // Resizing someone else's view-once would hand it back to the group (see lib/vista-unica.js).
  if (!puedeRecuperarCitado(m, { isAdmin, isOwner })) return client.sendText(m.chat, txt.recoveryOnceRestrict, m);
  const q = m.quoted ? m.quoted : m;
  const mime = (q.msg || q).mimetype || "";
  if (!/image\/(png|jpe?g)/.test(mime)) return client.sendText(m.chat, txt.defaultImage, m);
  // What's asked is read before anything is downloaded: ".res abc" downloaded and decoded the picture first.
  const pedido = String(text || "");
  const [anchoPedido, newHeight] = pedido.includes("x") ? pedido.split("x").map((v) => parseInt(v)) : [null, parseInt(pedido)];
  if (isNaN(newHeight) || (anchoPedido !== null && isNaN(anchoPedido))) return client.sendText(m.chat, txt.changeResolutionNumbers(usedPrefix, command), m);
  // Size cap: without it ".res 20000x20000" reserves gigabytes of RAM and takes the tablet down. A width that keeps the
  // proportions is known once the picture is read (redimensionar).
  const tamanoInvalido = `Tamaño inválido: cada lado tiene que estar entre 1 y ${MAX_LADO} píxeles.`;
  if ([anchoPedido ?? 1, newHeight].some((lado) => lado < 1 || lado > MAX_LADO)) return client.sendText(m.chat, tamanoInvalido, m);
  const tope = excedeTope(q, TOPES_MEDIA.imagen);
  if (tope) return client.sendText(m.chat, tope, m);

  const media = await q.download();
  const dimensiones = dimensionesImagen(media);
  if (!dimensiones) return client.sendText(m.chat, "No pude leer esa imagen.", m);
  if (dimensiones.ancho * dimensiones.alto > MAX_MEGAPIXELES * 1e6) return client.sendText(m.chat, `Esa imagen es de ${dimensiones.ancho} x ${dimensiones.alto}: como mucho ${MAX_MEGAPIXELES} megapíxeles.`, m);

  let hecha;
  try {
    hecha = await redimensionar(media, anchoPedido, newHeight, { maxLado: MAX_LADO });
  } catch (e) {
    console.error("[res] no pude cambiar el tamaño:", e?.message || e);
    return client.sendText(m.chat, "No pude cambiarle el tamaño a esa imagen.", m);
  }
  if (!hecha.buffer) return client.sendText(m.chat, tamanoInvalido, m);
  const caption = `_*NUEVA RESOLUCIÓN :*_ ${hecha.ancho} x ${hecha.alto}
> Ancho : ${hecha.ancho}
> Altura : ${hecha.alto}`;
  await client.sendFile(m.chat, hecha.buffer, null, caption, m);
};

export default plugin;
