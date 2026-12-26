// Which Baileys the bot runs on, as the installed package says it: .estado shows it (plugins/estado.js), the hive gets
// it (lib/colmena.js, lib/colmena-pedidos.js) and main.js writes it in the log at every start. That's how to tell, on a
// tablet seen through WhatsApp, that an update took.
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

// The installed package's folder: wherever this file's own import of it would come from.
const carpetaDeBaileys = () => fileURLToPath(new URL("..", import.meta.resolve("@whiskeysockets/baileys")));

// Read off the disk each time. null when there's no package there, or it doesn't say.
export function versionDeBaileys(carpeta) {
  try {
    return JSON.parse(fs.readFileSync(path.join(carpeta ?? carpetaDeBaileys(), "package.json"), "utf8")).version || null;
  } catch {
    return null;
  }
}

export const lineaDeBaileys = (version = versionDeBaileys()) => `🧩 Baileys ${version || "?"}`;
