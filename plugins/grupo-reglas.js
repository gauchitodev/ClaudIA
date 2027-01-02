import { textoReglas, textoPlantilla, fijarReglas, fijarPlantilla } from "../lib/reglas.js";
import txt from "../lib/strings.js";

const plugin = {};
plugin.cmd = ["reglas", "plantilla"];
plugin.comandos = plugin.cmd.map((nombre) => [nombre]);
plugin.onlyGroup = true;
plugin.menu = [
  { tema: "extras", uso: ".reglas", emoji: "📋", hace: "Reglas del grupo; .plantilla, el formato para publicar." },
  { tema: "admins", uso: ".reglas set <texto>", emoji: "📋", hace: "Carga las reglas del grupo; se mandan al que entra. .plantilla set <texto> hace lo mismo con el formato." },
];

// .reglas / .plantilla show them (anyone) · .reglas set <text>, .reglas borrar (admins) · same for .plantilla
plugin.run = async (m, { client, command, args, text, textoCompleto, isAdmin }) => {
  const esReglas = command === "reglas";
  if (!args.length) return client.sendText(m.chat, esReglas ? textoReglas(m.chat) : textoPlantilla(m.chat), m);
  if (!isAdmin) return client.sendText(m.chat, txt.onlyAdmin, m);
  // What is kept goes as it was typed, line breaks included (textoCompleto, lib/comandos.js): rules written one per
  // line were saved in a single one.
  const cuerpo = /^(set|poner|cargar)$/i.test(args[0]) ? (textoCompleto ?? text).slice(args[0].length).trim() : text;
  const r = esReglas ? fijarReglas(m.chat, cuerpo) : fijarPlantilla(m.chat, cuerpo);
  return client.sendText(m.chat, r.ok ? r.mensaje : `❌ ${r.error}`, m);
};

export default plugin;
