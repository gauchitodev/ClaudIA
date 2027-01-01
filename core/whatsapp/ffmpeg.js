import { promises } from "node:fs";
import { join } from "node:path";
import { spawn } from "node:child_process";

// FFmpeg over a file in memory. carpeta: where it leaves what goes in and what comes out, the bot's own temp folder,
// which the bot makes and empties.
export function crearFfmpeg({ carpeta }) {
  async function ffmpeg(buffer, args = [], ext = "", ext2 = "") {
    const tmp = join(carpeta, `${Date.now()}.${ext}`);
    const out = `${tmp}.${ext2}`;
    await promises.writeFile(tmp, buffer);
    return new Promise((resolve, reject) => {
      spawn("ffmpeg", ["-y", "-i", tmp, ...args, out])
        .on("error", reject)
        .on("close", async (code) => {
          try {
            await promises.unlink(tmp);
            if (code !== 0) return reject(code);
            resolve({
              data: await promises.readFile(out),
              filename: out,
              delete() {
                return promises.unlink(out);
              },
            });
          } catch (e) {
            reject(e);
          }
        });
    });
  }

  function toPTT(buffer, ext) {
    return ffmpeg(buffer, ["-vn", "-c:a", "libopus", "-b:a", "128k", "-vbr", "on"], ext, "ogg");
  }

  function toAudio(buffer, ext) {
    return ffmpeg(buffer, ["-vn", "-c:a", "libopus", "-b:a", "128k", "-vbr", "on", "-compression_level", "10"], ext, "opus");
  }

  function toVideo(buffer, ext) {
    return ffmpeg(buffer, ["-c:v", "libx264", "-c:a", "aac", "-ab", "128k", "-ar", "44100", "-crf", "32", "-preset", "slow"], ext, "mp4");
  }

  return { toAudio, toPTT, toVideo, ffmpeg };
}
