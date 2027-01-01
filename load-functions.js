import { existsSync, mkdirSync } from "fs";
import { writeFile } from "fs/promises";
import { crearCargador } from "#core";
import { cargados } from "./lib/plugins-cargados.js";

// ClaudIA's plugins, out of ./plugins/ into lib/plugins-cargados.js, and again as their files change (core/cargador.js).
export const { loadPlugins, watchPlugins, recargarPlugin, _dep } = crearCargador({ registro: cargados });
export { RECARGA, hooksEnOrden } from "#core";

// yt-dlp: the binary is downloaded to ./bin (git-ignored) if missing.
// It used to live in node_modules/gs, and every npm ci wiped it.
const BIN = "./bin";
export const RUTA_YT_DLP = `${BIN}/${process.platform === "win32" ? "yt-dlp.exe" : "yt-dlp"}`;

export async function installYtDlp() {
  if (existsSync(RUTA_YT_DLP)) return;
  mkdirSync(BIN, { recursive: true });
  const url = `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${process.platform === "win32" ? "yt-dlp.exe" : "yt-dlp"}`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(120_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status} al bajar yt-dlp`);
    await writeFile(RUTA_YT_DLP, Buffer.from(await res.arrayBuffer()), { mode: 0o755 });
    console.log(`⬇️ yt-dlp descargado en ${RUTA_YT_DLP}`);
  } catch (e) {
    console.error("Error con instalacion de Youtube", e);
  }
}
