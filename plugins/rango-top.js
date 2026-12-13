import { textoTopRangos } from "../lib/rangos.js";
import { modoDeNombre, nombrandoPor } from "../lib/menciones.js";

const plugin = {};
plugin.cmd = ["toprangos"];
plugin.onlyGroup = true;

// The group's highest ranks, with each one's days and messages (lib/rangos.js): only who is in the group now, and
// neither the bot nor its owners. Names and no mentions, as .baltop. With "nombres" or "numeros", everyone by their
// WhatsApp name or by their number (lib/menciones.js).
plugin.run = async (m, { client, text, participants }) => {
  const { modo } = modoDeNombre(text);
  const texto = nombrandoPor(modo, () => textoTopRangos(m.chat, participants, m.sender, { client }));
  await client.sendText(m.chat, texto, m);
};

export default plugin;
