// Leaves config.toml as it comes, but for the bot's number, the owners and the AI keys (lib/restaurar-config.js):
// npm run restaurar-config. It says what changes and asks first; with -- --si it doesn't ask. The values are never
// shown, only which settings they are: what a console says ends up pasted in a chat.
import path from "path";
import readline from "readline";
import { planEn, escribirConfig } from "../lib/restaurar-config.js";

const CARPETA = path.join(import.meta.dirname, "..");

// Closed without an answer (Ctrl+C, Ctrl+D) is a no.
const preguntar = (texto) =>
  new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.once("close", () => resolve(""));
    rl.question(texto, (respuesta) => {
      resolve(respuesta);
      rl.close();
    });
  });

async function restaurar() {
  const opciones = process.argv.slice(2);
  const rara = opciones.find((o) => o !== "--si");
  if (rara) throw new Error(`no conozco «${rara}»: la única opción es --si, para que no pregunte`);
  const plan = planEn(CARPETA);
  if (plan.igual) return console.log("✅ config.toml ya está por default: no hay nada que cambiar.");

  if (plan.rota) console.log("⚠️ config.toml tiene un error y no se puede leer entero. Rescato lo que puedo, y todo lo demás vuelve al default.");
  console.log(`Se conserva: ${plan.conservadas.join(", ") || "nada (no hay número, owners ni claves puestos)"}`);
  if (plan.perdidas.length) console.log(`⚠️ No pude leer, y hay que ponerlo de nuevo a mano: ${plan.perdidas.join(", ")}`);
  if (!plan.rota) console.log(`Vuelve al default: ${plan.vuelven.join(", ") || "nada, solo cambia el texto del archivo"}`);
  if (plan.vuelven.includes("mensajes")) console.log("⚠️ Sin «mensajes», Claudia habla en los grupos donde nadie eligió con .claudia mensajes on|off.");
  if (plan.vuelven.some((clave) => /^colmenas?\./.test(clave))) console.log("⚠️ Deja de hablar con las colmenas que estaban en config.toml.");

  if (!opciones.includes("--si")) {
    if (!process.stdin.isTTY) throw new Error("no hay una consola donde preguntar: para hacerlo sin confirmar, npm run restaurar-config -- --si");
    const respuesta = await preguntar("\n¿Restauro config.toml? (s/N) ");
    if (!/^s[ií]?$/i.test(respuesta.trim())) return console.log("No toqué nada.");
  }
  const copia = escribirConfig(CARPETA, plan.texto);
  console.log(`✅ config.toml quedó por default.${copia ? ` El anterior está en ${copia}: tiene tus claves, no lo compartas.` : ""}`);
  console.log("Si el bot está corriendo, la toma al reiniciarlo (.reiniciar).");
}

try {
  await restaurar();
} catch (e) {
  console.error(`❌ No toqué config.toml: ${e.message}`);
  process.exitCode = 1;
}
