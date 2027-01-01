import { join } from "path";
import { crearFfmpeg } from "#core/whatsapp/ffmpeg";

// The bot's temp folder: main.js makes it, and lib/limpieza-tmp.js empties it by age.
export const CARPETA_TMP = join(import.meta.dirname, "../tmp");

// FFmpeg over a file in memory (core/whatsapp/ffmpeg.js), leaving what it writes there.
export const { toAudio, toPTT, toVideo, ffmpeg } = crearFfmpeg({ carpeta: CARPETA_TMP });
