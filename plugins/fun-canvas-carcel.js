import { superponer } from "../lib/canvas.js";
import { obtenerFotoPerfil } from "../lib/foto-perfil.js";
import { elegirAlAzar } from "../lib/azar.js";
import { destinatarioActual } from "../lib/identidad.js";
import { generoDe, concordar } from "../lib/genero.js";
import txt from "../lib/strings.js";

const plugin = {};
plugin.cmd = ["carcel", "preso", "presa"];
plugin.juego = true;
plugin.ronda = true; // a quick round: counts for the per-person cap (lib/tope-juegos.js)
plugin.botAdmin = true;

plugin.run = async (m, { client, text, usedPrefix, command, participants }) => {
  // It used to build "<digits>@lid" from whatever was typed: with a phone number, that is a LID which doesn't exist.
  const { objetivo: who, mencionado } = await destinatarioActual(client, m, text, participants);
  if (!mencionado) return client.sendText(m.chat, txt.defaultWho(usedPrefix, command), m);

  const pp = await obtenerFotoPerfil(client, who);
  // Without a photo the bot can see there's nothing to put the effect on: it used to go on a grey generic avatar.
  if (!pp) return client.sendText(m.chat, txt.defaultNoPP, m);
  m.react("⏳");
  try {
    const years = elegirAlAzar(["2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "14", "15", "16", "17", "18", "19", "20", "21", "22", "23", "24", "25", "26", "27", "28", "29", "30"]);
    const razon = elegirAlAzar(["SER TAN PUTA", "SER TAN LIND@😍", "SER TAN IMBECIL🙄", "SER TAN PAJER@🤣", "ACOSADOR🤢", "INFIEL", "GAY🏳️‍🌈🌈", "TROLA", "CARGAR TANTA BELLEZA😍", "SER TAN FE@🤮", "COMER TANTAS VERGAS🍆"]);
    const imagen = await superponer(pp, "https://i.ibb.co/1tKmnxRy/5856a83e4f6ae202fedf276d.png", { opacidad: 0.8 });
    // "LINDA", "ACOSADORA" in the prisoner's gender when set (.genero, lib/genero.js).
    await client.sendFile(m.chat, imagen, `${Date.now()}.jpg`, concordar(txt.carcelMsg(years, razon), generoDe(who)), m);
  } catch (e) {
    // If their photo or the layer doesn't come down, or the image doesn't go, that's said: it used to be just the ⏳.
    console.error(`[${command}] no pude armar la foto:`, e?.message || e);
    return client.sendText(m.chat, "No pude armar la foto; probá de nuevo en un rato.", m);
  }
};

export default plugin;
