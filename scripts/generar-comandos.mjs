// Writes docs/comandos.md from the menus (lib/guia-comandos.js): npm run comandos. Run it after changing a plugin's
// line (plugin.menu), lib/menu.js or lib/menu-ventas.js, and commit the result; test/guia-comandos.test.mjs fails until
// then.
import fs from "fs";
import path from "path";
import { fileURLToPath, pathToFileURL } from "url";
import { textoGuiaComandos } from "../lib/guia-comandos.js";
import { cargados } from "../lib/plugins-cargados.js";

const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
// Loaded here and not as the bot does (load-functions.js), which goes on without the one that fails: its commands would
// drop out of the guide without a word.
const carpeta = path.join(raiz, "plugins");
for (const archivo of fs.readdirSync(carpeta).filter((f) => f.endsWith(".js"))) cargados.plugins[archivo.replace(".js", "")] = (await import(pathToFileURL(path.join(carpeta, archivo)).href)).default;

const destino = path.join(raiz, "docs", "comandos.md");
const texto = textoGuiaComandos();
fs.mkdirSync(path.dirname(destino), { recursive: true });
const igual = fs.existsSync(destino) && fs.readFileSync(destino, "utf8") === texto;
if (!igual) fs.writeFileSync(destino, texto);
const temas = (texto.match(/^## /gm) || []).length - 1; // minus the index's own heading
const comandos = (texto.match(/^\| `/gm) || []).length;
console.log(`docs/comandos.md: ${temas} temas, ${comandos} comandos${igual ? " (ya estaba al día)" : ""}`);
