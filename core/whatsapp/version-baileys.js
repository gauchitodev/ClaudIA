// Which Baileys the bot runs on, as the installed package says it: written in the log at every start, or shown by a
// command, it's how to tell that an update took on a machine seen through WhatsApp alone.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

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
