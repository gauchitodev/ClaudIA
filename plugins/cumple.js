import { registrarCumple, anotarCumpleDe, verCumpleDe, textoCumples } from "../lib/cumpleanos.js";
import { lidMencionadoActual, conCitadoSi, filaDe, esElBot, mismaPersona, estaEnGrupo, conIndice } from "../lib/identidad.js";
import { modoDeNombre, nombrandoPor } from "../lib/menciones.js";

const plugin = {};
plugin.cmd = ["cumple", "setcumple", "cumples", "cumpleanos"];
plugin.comandos = [["cumple", "setcumple"], ["cumples", "cumpleanos"]];
plugin.onlyGroup = true;
plugin.menu = [
  { tema: "extras", uso: ".cumple 08/10/1997", emoji: "🎂", hace: "Anotá tu cumple, con el año (también .setcumple); .cumple @mención muestra el de otro, y un admin se lo anota con .cumple @mención 08/10/1997. Con .cumples (o .cumpleaños) ves los del grupo y cuántos cumple cada uno, por nombre de WhatsApp y sin arrobar; con alias o numero al final, por apodo o por número." },
  { tema: "admins", uso: ".cumple @mención 08/10/1997", emoji: "🎂", hace: "Solo admins: anota o corrige el cumple de alguien, con el año. Respondiendo un mensaje suyo, .setcumple 08/10/1997." },
];

// .cumple 08/10/1997 records yours, with the year · .cumple shows it · .cumple borrar · .cumple @persona shows someone
// else's, and with the date after it an admin notes it or changes it, as .genero does with the gender (.delcumple
// deletes it, and so does "borrar" in place of the date) · .cumples (or .cumpleaños) lists the group's, with whoever
// isn't in it anymore apart. With no list of the group at hand (empty), nobody is set apart: they'd all be. The list
// names everyone without tagging them, by their WhatsApp name; with "alias" at the end, by their nickname, and with
// "numero", by their number (lib/menciones.js).
// .setcumple is .cumple, by the name the others that set something have. They differ in one thing: from an admin who
// answers someone's message, .setcumple 08/10/1997 is for whoever wrote it, and .cumple 08/10/1997 is still one's own.
// "Anoten sus cumples" gets answered with .cumple, and an admin's would land on whoever asked.
plugin.run = async (m, { client, text, command, participants, isAdmin, isOwner }) => {
  if (command === "cumples" || command === "cumpleanos") {
    const { modo } = modoDeNombre(text, { porDefecto: "nombres" });
    const r = nombrandoPor(modo, () => textoCumples(m.chat, new Date(), participants?.length ? estaEnGrupo(conIndice(participants)) : null));
    return client.sendMessage(m.chat, { text: r.texto, mentions: r.mentions }, { quoted: m });
  }
  const responder = (r) => client.sendText(m.chat, r.ok ? r.mensaje : `❌ ${r.error}`, m, r.mentions ? { mentions: r.mentions } : undefined);

  const puedeAnotar = Boolean(isAdmin || isOwner);
  const mencionado = await lidMencionadoActual(client, conCitadoSi(m, command === "setcumple" && puedeAnotar, client), text, participants);
  // An "@" that names nobody is a name typed by hand, not picked from WhatsApp's list.
  if (!mencionado && String(text || "").includes("@")) return responder({ error: "¿De quién? Elegí a la persona de la lista que aparece al escribir @: .cumple @persona 08/10/1997" });
  const otro = mencionado && !mismaPersona([m.sender, m.senderJid].filter(Boolean), [mencionado]) ? mencionado : null;
  // The date is what's left once the mentions are stripped, as .adv's reason, so it goes before or after them.
  const fecha = String(text || "").replace(/@\d{3,}/g, "").trim();

  if (!otro) return responder(registrarCumple(m.chat, m.sender, fecha));
  if (esElBot([otro], client)) return responder({ error: "Esa soy yo: mencioná a la persona." });
  if (fecha && !puedeAnotar) return responder({ error: "El cumple de otra persona lo anota o lo borra un admin. El tuyo lo anotás vos: .cumple 08/10/1997" });
  // Only someone the bot knows, as .perfil and .regalar: an "@" with digits typed by hand that match nobody makes up an
  // id (lidDeDigitos), and a birthday under it would greet no one.
  if (!filaDe(otro, participants)) return responder({ error: `No tengo datos de esa persona todavía${puedeAnotar ? ": cuando escriba algo en el grupo, se lo podés anotar" : ""}.` });
  return responder(fecha ? anotarCumpleDe(m.chat, otro, fecha) : verCumpleDe(m.chat, otro, { puedeAnotar }));
};

export default plugin;
