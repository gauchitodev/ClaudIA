import { ofrecer, contratarNPC, firmar, contraofertar, rechazarOferta, despedir, textoOfertas, textoSueldos, cambiarSueldo, pedirAumento, empresaDe } from "../lib/empresas.js";
import { lidMencionadoActual, esElBot } from "../lib/identidad.js";
import { leerEntero } from "../lib/comandos.js";

// The staff of "modo patrón" (lib/empresas.js). An owner offers a post with .contratar @persona camionero 40 and the
// other one answers: .firmar takes it, .contraoferta 50 asks for another wage (the owner takes that with
// .firmar @persona) and .rechazaroferta turns it down. .contratar claudia chofer brings one of Claudia's own.
// .despedir @persona (or .despedir 2, the number on the board) fires with severance pay; .ofertas lists what's on
// the table. .sueldo shows the wages; .sueldo @persona 60 changes one, and .sueldo 60 is an employee asking for a raise.
// .aceptar and .rechazar are the couples'. Each post is a trade (lib/laburos.js).
const plugin = {};
plugin.cmd = ["contratar", "despedir", "firmar", "contraoferta", "rechazaroferta", "ofertas", "sueldo", "sueldos"];
plugin.comandos = [["contratar"], ["despedir"], ["firmar"], ["contraoferta"], ["rechazaroferta"], ["ofertas"], ["sueldo", "sueldos"]];
plugin.economia = true;
plugin.onlyGroup = true;
plugin.menu = { tema: "coins", uso: ".contratar @mención camionero 40", emoji: "🤝", hace: "El patrón ofrece un puesto y un sueldo por día: la otra persona firma con .firmar, regatea con .contraoferta 50 o la baja con .rechazaroferta (.ofertas muestra las que hay). Cada puesto es un oficio: al firmar pasa a ser el suyo y sube de nivel en eso, y rinde más quien viene del oficio (+15 %) o de uno afín (+5 %). Su .cobrar pasa a pagarlo la caja de la empresa, y su jornada le factura. .contratar claudia camionero trae un empleado mío, más caro y que rinde menos; .sueldo muestra lo que paga cada patrón y .sueldo @mención 60 cambia un sueldo (bajarlo lo firma el empleado, que con .sueldo 60 pide aumento); .despedir @mención paga indemnización, y .renunciar deja el puesto." };

const DE_CLAUDIA = ["claudia", "npc", "bot"];
const sinAcentos = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

plugin.run = async (m, { client, command, args = [], text, participants }) => {
  const cmd = command.toLowerCase();
  const responder = (r) => client.sendText(m.chat, r.ok ? r.mensaje : `❌ ${r.error}`, m, r.mentions?.length ? { mentions: r.mentions } : {});
  if (cmd === "ofertas") return client.sendText(m.chat, textoOfertas(m.chat, m.sender), m);

  const who = await lidMencionadoActual(client, m, text, participants);
  // What's written besides the mention: the words (the post) and the first amount (the wage).
  const palabras = args.filter((a) => !a.startsWith("@"));
  const monto = palabras.map((a) => leerEntero(a)).find((n) => n !== null) ?? null;
  const letras = palabras.filter((a) => leerEntero(a) === null);

  if (cmd === "contratar") {
    // One of Claudia's own: by the word, or by naming her.
    const deClaudia = DE_CLAUDIA.includes(sinAcentos(letras[0])) || (who && esElBot(who, client));
    if (deClaudia) return responder(contratarNPC(m.chat, m.sender, letras.filter((a) => !DE_CLAUDIA.includes(sinAcentos(a))).join(" ")));
    if (!who) return client.sendText(m.chat, "Uso: .contratar @persona camionero 40 (puesto y sueldo por día: cada puesto es un oficio), o .contratar claudia camionero para uno de los míos. Los puestos de tu empresa están en .puestos", m);
    return responder(ofrecer(m.chat, m.sender, who, letras.join(" "), monto));
  }

  if (cmd === "despedir") {
    // With a mention, that person; with a number alone, whoever has it on the board.
    return responder(despedir(m.chat, m.sender, who && !esElBot(who, client) ? { usuario: who } : { numero: monto }));
  }

  if (cmd === "sueldo" || cmd === "sueldos") {
    const numeros = palabras.map((a) => leerEntero(a)).filter((n) => n !== null);
    if (!who && !numeros.length) return client.sendText(m.chat, textoSueldos(m.chat, m.sender), m);
    if (who && who !== m.sender && !esElBot(who, client)) return responder(cambiarSueldo(m.chat, m.sender, { usuario: who }, monto));
    // With no one named: an owner says who by the number on the board and how much; an employee, how much they ask for.
    if (empresaDe(m.chat, m.sender)) return responder(cambiarSueldo(m.chat, m.sender, { numero: numeros.length > 1 ? numeros[0] : null }, numeros[1] ?? null));
    return responder(pedirAumento(m.chat, m.sender, monto));
  }

  const otro = who && !esElBot(who, client) && who !== m.sender ? who : null;
  if (cmd === "firmar") return responder(firmar(m.chat, m.sender, otro));
  if (cmd === "contraoferta") return responder(contraofertar(m.chat, m.sender, monto, otro));
  return responder(rechazarOferta(m.chat, m.sender, otro));
};

export default plugin;
