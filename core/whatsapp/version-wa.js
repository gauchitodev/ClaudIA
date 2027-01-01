// The WhatsApp Web version the bot says it is when it connects. WhatsApp turns away one that got too old with a 405
// ("Connection Failure"): nobody can pair, and a paired bot can't get back in. fetchLatestBaileysVersion, despite its
// name, doesn't ask WhatsApp: it reads the number written in Baileys's repo, which lags behind (on 2026-12-01 WhatsApp
// stopped taking it, and every pairing answered 405; upstream #2943). So WhatsApp is asked first (its sw.js, which
// says the revision the web client is at), and Baileys's number is what's left when that fails.
import { fetchLatestWaWebVersion, fetchLatestBaileysVersion } from "@whiskeysockets/baileys";

export const VERSION_WA = { ESPERA_MS: 10 * 1000, RECHAZADA: 405 };
// Swappable in the tests.
export const _dep = { deWhatsApp: fetchLatestWaWebVersion, deBaileys: fetchLatestBaileysVersion };

// { version, de }: de says where it came from, "whatsapp" or "baileys", for the log.
export async function versionDeWhatsApp() {
  const web = await _dep.deWhatsApp({ signal: AbortSignal.timeout(VERSION_WA.ESPERA_MS) }).catch(() => null);
  if (web?.isLatest && Array.isArray(web.version)) return { version: web.version, de: "whatsapp" };
  const { version } = await _dep.deBaileys();
  return { version, de: "baileys" };
}
