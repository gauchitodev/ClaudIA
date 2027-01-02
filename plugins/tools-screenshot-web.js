import { parse } from "tldts";
import txt from "../lib/strings.js";

// .ss <url>: a screenshot of a web page, the whole of it, asked of image.thum.io. The address goes with its http(s)://,
// which people leave out (".ss google.com"): without it the service answers 404 with a line of text ("Invalid url in
// thumbnail request."), and that line went out as the capture. And only an image goes out: whatever else the service
// answers is a capture it couldn't take.
const plugin = {};
plugin.cmd = ["ss"];
plugin.botAdmin = true;
plugin.menu = { tema: "extras", uso: ".ss <url>", emoji: "🖥️", hace: "Captura de pantalla de una página web." };

// The network, here so the tests can load it.
export const _dep = { fetch: (...a) => fetch(...a) };

// The address as the service takes it, with https:// when it came without one, written as URL writes it (the scheme
// and the domain in lower case, a domain with an ñ in punycode), or null when it isn't a web address: a name and a
// password in it, or a name that's neither a domain nor an IP ("hola"). Another scheme is one of those: "ftp://x.com"
// goes as https://ftp://x.com, whose domain is "ftp".
export function direccionParaCaptura(texto) {
  const t = String(texto || "")
    .trim()
    .replace(/^<(.*)>$/, "$1");
  const conEsquema = /^https?:\/\//i.test(t) ? t : `https://${t}`;
  try {
    const url = new URL(conEsquema);
    if (url.username || url.password) return null;
    const { isIcann, isIp, domain } = parse(url.hostname);
    return (isIcann && domain) || isIp ? url.href : null;
  } catch {
    return null;
  }
}

plugin.run = async (m, { client, args = [] }) => {
  if (!args[0]) return client.sendText(m.chat, txt.sswebNull, m);
  const direccion = direccionParaCaptura(args[0]);
  if (!direccion) return client.sendText(m.chat, "Eso no parece una dirección web. Probá así: .ss google.com", m);
  try {
    const res = await _dep.fetch(`https://image.thum.io/get/fullpage/${direccion}`);
    const tipo = res.headers?.get?.("content-type") || "";
    if (!res.ok || !tipo.startsWith("image/")) throw new Error(`respondió ${res.status}${tipo ? ` (${tipo})` : ""}`);
    const ss = Buffer.from(await res.arrayBuffer());
    await client.sendFile(m.chat, ss, "", "", m);
  } catch (e) {
    console.log("[ss]", e.message);
    await client.sendText(m.chat, "No pude sacar la captura de esa página.", m);
  }
};

export default plugin;
