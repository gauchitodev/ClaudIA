import { getUser } from "../database-functions.js";
import { mencionadoActual, estaEnGrupo } from "../lib/identidad.js";
import { calificar, textoReputacion, textoCalificaciones, borrarCalificacion, editarCalificacion } from "../lib/reputacion.js";

const plugin = {};
plugin.cmd = ["calificar", "reputacion", "calificaciones"];
plugin.comandos = plugin.cmd.map((nombre) => [nombre]);
plugin.onlyGroup = true;
// Off with the group's marketplace (.compraventa off, .modo amigos: handle-message.js).
plugin.compraventa = true;
plugin.menu = { tema: "admins", uso: ".calificaciones @mención", emoji: "⭐", hace: 'Lista numerada; con "borrar N" o "editar N 4 comentario" corregís una maliciosa.', paraTodosEnParte: true };

// .calificar @persona 5 <comentario> (o respondiendo a un mensaje suyo) · .reputacion [@persona] ·
// .calificaciones [@person] lists them numbered · .calificaciones borrar N · .calificaciones editar N <stars> [comment]
// (deleting and editing: admins of the group it was made in, the owner, and deleting also whoever made it)
plugin.run = async (m, { client, command, args, text, isAdmin, isOwner, participants }) => {
  const enviar = (r) => client.sendMessage(m.chat, { text: r.ok === false ? `❌ ${r.error}` : r.texto ?? r.mensaje, mentions: r.mentions || [] }, { quoted: m });
  const sub = command === "calificaciones" ? (args[0] || "").toLowerCase() : "";
  const quien = { lid: m.sender, chat: m.chat, isAdmin, isOwner };
  if (/^(borrar|quitar|sacar)$/.test(sub)) return enviar(borrarCalificacion(parseInt(args[1], 10), quien));
  if (/^(editar|cambiar|corregir)$/.test(sub)) return enviar(editarCalificacion(parseInt(args[1], 10), parseInt(args[2], 10), args.slice(3).join(" "), quien));

  // Whom it's about, only past those two, which go by the rating's number: worked out first, ".calificaciones borrar 3"
  // replying to the list in a group that lists people by number alone waited on WhatsApp for whoever wrote it.
  const { lid, deWhatsApp } = await mencionadoActual(client, m, text, participants);
  if (command === "calificaciones") {
    const objetivo = lid || m.sender;
    return enviar(textoCalificaciones(objetivo, m.chat, objetivo === m.sender));
  }

  if (command !== "calificar") {
    const objetivo = lid || m.sender;
    return enviar(textoReputacion(objetivo, objetivo === m.sender));
  }

  if (lid && !getUser(lid)) return client.sendText(m.chat, "❌ No conozco a esa persona todavía.", m);
  // Only someone of this group: reputation is seen in every group, and from a group the person isn't in, a typed
  // number was enough to leave a one-star "estafador" that the admins of the person's own group couldn't remove.
  if (lid && !estaEnGrupo(participants, deWhatsApp)(lid)) return client.sendText(m.chat, "❌ Solo podés calificar a alguien de este grupo.", m);
  const sinMencion = args.filter((a) => !a.startsWith("@"));
  const puntos = parseInt(sinMencion.find((a) => /^[1-5]$/.test(a)), 10);
  const comentario = sinMencion.filter((a) => !/^[1-5]$/.test(a)).join(" ");
  return enviar(calificar(m.chat, m.sender, lid, puntos, comentario));
};

export default plugin;
