import { elegirAlAzar } from "../lib/azar.js";
import { mandarConImagen } from "../lib/con-imagen.js";
import txt from "../lib/strings.js";

const plugin = {};
plugin.cmd = ["serie", "pelicula"];
plugin.comandos = plugin.cmd.map((nombre) => [nombre]);
plugin.diversion = true;
plugin.botAdmin = true;
plugin.menu = { tema: "extras", uso: ".serie [género]", emoji: "🎬", hace: "Recomienda una serie (o una película, con .pelicula) del género que digas, o una cualquiera con random." };

const generosDisponibles = ["acción", "accion", "comedia", "comedy", "aventura", "adventure", "animación", "animacion", "kids", "ciencia ficción", "ciencia ficcion", "sci-fi", "misterio", "terror", "drama", "romance", "bélica", "belica", "crimen", "familia", "family", "suspenso", "suspense", "documental", "historia", "history", "horror"];

plugin.run = async (m, { client, text, usedPrefix, command }) => {
  if (!text) return client.sendText(m.chat, txt.queVerNull(usedPrefix, command), m);

  let genero = text.toLowerCase();

  if (genero === "random") {
    genero = elegirAlAzar(generosDisponibles);
  }

  if (!generosDisponibles.includes(genero)) {
    return client.sendText(m.chat, "[❗] Categoría no válida", m);
  }

  const esSerie = command === "serie";

  const endpoint = esSerie ? `https://streaming-recommendation-api.vercel.app/api/serie?genre=${genero}` : `https://streaming-recommendation-api.vercel.app/api/movie?genre=${genero}`;

  m.react("🍿");

  let data;
  try {
    const res = await fetch(endpoint);
    data = await res.json();
  } catch (e) {
    console.error(e);
    return client.sendText(m.chat, "[❗] Error al conectar con la API.", m);
  }

  if (!data?.success || !data?.recommendation) return client.sendText(m.chat, "[❗] No se encontró recomendación.", m);

  const reco = data.recommendation;

  // Some come without a poster: the recommendation goes as text then, and also when the picture doesn't come down.
  const poster = reco.urlImage ? `https://image.tmdb.org/t/p/w500${reco.urlImage}` : null;

  let caption = `🍿 \`${reco.name}\` 🍿

📌 Género: ${reco.genres}
⭐ Puntuación: ${reco.vote}
📆 Estreno: ${reco.date}

📝 Sinopsis: ${reco.overview}`;

  if (esSerie) {
    caption = `🍿 \`${reco.name}\` 🍿

📌 Género: ${reco.genres}
⭐ Puntuación: ${reco.vote}
📆 Estreno: ${reco.date}

Total de episodios: ${reco.number_of_episodes}
Total de temporadas: ${reco.number_of_seasons}

📝 Sinopsis: ${reco.overview}`;
  }

  await mandarConImagen(client, m.chat, poster, caption, m, "cine");
};

export default plugin;
