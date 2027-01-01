// Maps the menu sections to the actual commands each one covers.
// Used by the blacklist: when the owner writes "+sectionName", all of these commands are blocked/unblocked at once.
// The keys (section names) are ALWAYS lowercase and without the "+". One name of a command is enough: it's blocked by
// all its names (lib/comandos.js), so .sortear here holds .sortear3 too. Every name has to be a plugin's
// (test/mismo-comando.test.mjs): the poker's moves kept their old names here after they changed (.paso, .pago…),
// and the section left the new ones open.

export const secciones = {
  juegos: ["ttt", "delttt", "4enlinea", "del4enlinea", "rendirse", "rendirme", "culpade", "aura", "ahorcado", "ahorcador", "acertijo", "acertijos", "trivia", "toptrivia", "ordenapalabra", "ordenarpalabra", "ordenar", "adivinabandera", "bandera", "banderas", "topgays", "topsucios", "topotakus", "toppajer@s", "toplindos", "toplind@s", "topput@s", "topchupadores", "topmamadores", "topchupapijas", "topchupavergas", "topparejas", "top5parejas", "topdowns", "formarpareja", "siono", "kiss", "beso", "besar"],

  casino: ["ruleta", "tragamonedas", "slot", "slots", "loteria", "boleto", "boletos", "blackjack", "bj", "mines", "minas", "destapar", "abrir", "retirar", "pedir", "plantarse", "plantarme", "doblar", "dividir", "seguro", "rendirse", "rendirme", "carrera", "caballos", "duelo", "pelea", "acepto", "rechazo", "golpe", "patada", "cubrirse", "curar", "evento", "apostar", "apuestas", "jugar", "mercados", "mercado", "partidos", "resolver", "poker", "pcheck", "pcall", "praise", "allin", "pfold", "levantarme", "pleave", "mesa", "cartas", "delpoker"],

  convertidores: ["s", "sticker", "stiker", "ttp", "ttp2", "attp2", "emojimix", "wm", "tourl", "upload", "stickerazar", "stickerrandom", "tts", "vn", "ptt", "qr", "morse", "tmorse", "traducirmorse"],

  canvas: ["gay", "trans", "transexual", "bisexual", "bi", "simp", "hornycard", "licenciahot", "hotlicense", "hotlicencia", "carcel", "preso", "presa"],

  descargas: ["play", "audio", "video", "tt", "tiktok", "dltiktok", "instagram", "igdl", "imagen", "foto", "ss"],

  ia: ["gemini", "ia", "ai", "bot", "iniciativa", "diario", "historial"],

  pareja: ["pareja", "aceptar", "rechazar", "mipareja", "terminar", "ex", "miex", "exs", "casarse", "casarme", "boda", "matrimonio", "casar", "si", "no", "adoptar", "familia", "mifamilia", "familias", "apellido", "emancipar", "emanciparse", "emanciparme", "desheredar", "parentesco", "pariente", "listaparejas", "listadeparejas"],

  audio: ["bass", "blown", "deep", "earrape", "fast", "fat", "nightcore", "reverse", "robot", "slow", "smooth", "tupai"],

  biblia: ["versiculo", "biblia", "salmo", "salmos"],

  aero: ["metar", "taf", "sigmet", "claro", "claros", "cruzado", "reciproco", "opuesto", "factorcarga", "factordecarga", "sol", "zulu", "reloj", "utc", "dtg", "menuaero", "aero"],

  extras: ["ping", "redes", "sociales", "misredes", "tag", "tags", "x", "twitter", "threads", "bluesky", "bsky", "mastodon", "facebook", "fb", "youtube", "yt", "twitch", "spotify", "github", "steam", "linkedin", "telegram", "tg", "orsi", "say", "decir", "sortear", "res", "clima", "tiempo", "traducir", "translate", "horoscopo", "ig", "rae", "definicion", "afk", "links", "discord", "faggi", "recordame", "recordar", "recordatorio", "recordatorios", "olvidar", "cumple", "cumples", "cumpleanos", "agedist", "distedad", "edades", "resumen", "quemeperdi", "recap", "nota", "notas", "recorda"],
};

// Returns a section's list of commands, or null if the section doesn't exist.
export function getComandosDeSeccion(nombre) {
  const clave = nombre.toLowerCase().trim();
  return secciones[clave] || null;
}

// Returns the names of every available section.
export function getNombresSecciones() {
  return Object.keys(secciones);
}
