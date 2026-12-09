import { juegoTerminado } from "../lib/urucoins.js";
import { elegirAlAzar } from "../lib/azar.js";
import { marcarMensajeDeJuego, citaOtroJuego } from "../lib/mensajes-de-juego.js";
import { esComando } from "../lib/comandos.js";
import txt from "../lib/strings.js";
import { estadoDe } from "../lib/estado-de-plugins.js";
import { insigniaDe } from "../lib/tienda.js";

// One board per game, edited in place: it used to go out again with every letter, the whole of it, so a game was a
// dozen of Claudia's messages and someone playing a few in a row filled the group. Now each letter gets a reaction
// (✅ it's in the word, ❌ it isn't, ❗ already tried) and the board changes where it is. Only when it was left far up,
// under AHORCADO.TAPADO_TRAS messages of the chat (the letters count), it goes out again, as a new message, and that
// one is edited from then on. A game is the board and its ending, and now and then a board more. The letter that ends
// it shows on the board too: an ended game's board is still edited, where it is, but never sent again.
export const AHORCADO = {
  INTENTOS: 8,
  TIEMPO_MS: 3 * 60 * 1000, // to finish the word
  TAPADO_TRAS: 12, // messages in the chat after the board, past which it goes out again instead of being edited
};
const plugin = {};
plugin.cmd = ["ahorcado"];
plugin.juego = true;
plugin.ronda = true; // a quick round: counts for the per-person cap (lib/tope-juegos.js)
plugin.botAdmin = true;
// Its guesses are plain letters: taken before any other game sees them (hooksEnOrden, load-functions.js).
plugin.jugadas = true;

// Word list for hangman
const palabras = ["solido", "camino", "flores", "arboles", "ciudad", "puente", "montaña", "valle", "playas", "nubes", "viento", "lluvia", "trueno", "rayos", "nieve", "bosque", "selva", "desierto", "oasis", "lunas", "estrellas", "planeta", "galaxia", "cometa", "orbita", "satelite", "cohete", "avion", "barco", "trenes", "carros", "motos", "bicicleta", "camion", "ruedas", "motor", "frenos", "luces", "ventana", "puerta", "techo", "piso", "muros", "ladrillo", "cemento", "arena", "piedra", "madera", "vidrio", "metal", "plata", "oro", "bronce", "hierro", "acero", "cobre", "alambre", "clavos", "tornillo", "martillo", "sierra", "taladro", "pintura", "brocha", "lienzo", "cuadro", "pincel", "colores", "tinta", "papel", "libro", "hojas", "pluma", "lapiz", "borrador", "cuaderno", "escuela", "maestro", "alumnos", "clase", "leccion", "tarea", "examen", "nota", "grado", "titulo", "fiesta", "musica", "baile", "canto", "guitarra", "piano", "tambor", "flauta", "sonido", "ritmo", "melodia", "armonia", "silencio", "fuente", "laguna", "cascada", "cerros", "prados", "campos", "granja", "animal", "perros", "gatos", "peces", "tigre", "leones", "osos", "lobos", "zorros", "ciervo", "caballo", "burro", "vacas", "ovejas", "gallina", "patos", "cerdo", "conejo", "hormiga", "abeja", "mosca", "grillo", "saltamontes", "mariposa", "escarabajo", "araña", "serpiente", "lagarto", "rana", "sapo", "tortuga", "cocodrilo", "ballena", "pulpo", "medusa", "coral", "ostra", "cangrejo", "islas", "costas", "olas", "mareas", "arena", "roca", "faro", "puerto", "nave", "velero", "remo", "ancla", "buzos", "tesoro", "mapas", "reloj", "hora", "minuto", "semana", "meses", "año", "siglo", "pasado", "futuro", "ayer", "hoy", "mañana", "noche", "dawn", "tarde", "sol", "calor", "hielo", "fuego", "ceniza", "humo", "sombra", "luz", "rayo", "tormenta", "niebla", "charco", "pozo", "riego", "cosecha"];

// sender -> their game, kept where a reload of this file doesn't lose it (lib/estado-de-plugins.js)
const ahorcado = estadoDe("fun-ahorcado", () => ({}));

plugin.run = async (m, { client, chat }) => {
  if (ahorcado[m.sender]) return client.sendText(m.chat, txt.gameAlready, m);

  const palabra = elegirAlAzar(palabras);
  const juego = (ahorcado[m.sender] = {
    chat: m.chat,
    jugador: m.sender,
    palabra,
    oculta: [...palabra].map(() => "_"),
    intentos: AHORCADO.INTENTOS,
    letrasProbadas: [],
    tablero: null, // the key of the board on show, once it's out
    citar: m, // what a board that goes out again quotes: the last letter
    tapadoPor: 0, // messages in the chat since that board went out
    cambios: false, // the board changed since its last send or edit
    mandando: null, // the send or the edits under way
    terminado: false, // over (terminar): its board is only edited from then on
    timeout: setTimeout(() => {
      if (ahorcado[m.sender] !== juego) return;
      terminar(juego);
      const resumen = juegoTerminado(m.chat, null, { nombre: "ahorcado" });
      client.sendText(m.chat, `*[⏳] ¡Tiempo agotado!*\n\nLa palabra era: *${palabra}*${resumen}`, m).catch(console.error);
    }, AHORCADO.TIEMPO_MS),
  });
  actualizarTablero(client, juego);
};

export function textoTablero(juego) {
  const usadas = juego.letrasProbadas.length ? `Letras usadas: ${juego.letrasProbadas.join(", ")}` : "Escribí una letra para adivinar.";
  return `*[🪢] AHORCADO:*\n\n${juego.oculta.join(" ")}\n\nIntentos restantes: *${juego.intentos}*\n${usadas}`;
}

// The board as the game is now, on the board on show or, the first time and when it was left far up, as a new message.
// One send at a time per game: the letters that come meanwhile go together in the next edit. Once the game is over,
// the board is only edited where it is, however far up, to show what it still lacks: the letter that ended it, or one
// that came while an edit was under way. Never awaited by whoever calls it: the pace of the sends (lib/ritmo.js)
// doesn't hold up the hooks.
function actualizarTablero(client, juego) {
  juego.cambios = true;
  if (juego.mandando) return juego.mandando;
  const mandando = (async () => {
    try {
      while (juego.cambios) {
        juego.cambios = false;
        const texto = textoTablero(juego);
        if (juego.tablero && (juego.terminado || juego.tapadoPor < AHORCADO.TAPADO_TRAS)) {
          // The badge the player bought opens Claudia's replies to them (lib/envios.js puts it on a new message, not
          // on an edit): the board keeps it.
          const marca = insigniaDe(juego.chat, juego.jugador);
          try {
            await client.sendMessage(juego.chat, { text: marca ? `${marca} ${texto}` : texto, edit: juego.tablero });
          } catch (e) {
            // An edit WhatsApp didn't take: the board goes out again as a new message, and the game goes on there. Not
            // once it's over: its ending says how it went.
            console.error("[ahorcado] no se pudo editar el tablero:", e?.message || e);
            juego.tablero = null;
            juego.cambios = true;
          }
        } else if (!juego.terminado) {
          const enviado = await client.sendText(juego.chat, texto, juego.citar);
          juego.tapadoPor = 0;
          juego.tablero = enviado?.key || null;
          marcarMensajeDeJuego(enviado?.key?.id, juego.chat, { juego: "ahorcado" });
        }
      }
    } catch (e) {
      console.error("[ahorcado] no se pudo mostrar el tablero:", e?.message || e);
    } finally {
      // In the same turn as the loop's last look at juego.cambios: a letter that came after it starts a send of its
      // own, instead of finding this one about to end and being left off the board.
      juego.mandando = null;
    }
  })();
  juego.mandando = mandando;
  return mandando;
}

// The game is over, by its last letter or by time: out of the list, its timer stopped, and its board only edited from
// now on (actualizarTablero).
function terminar(juego) {
  clearTimeout(juego.timeout);
  delete ahorcado[juego.jugador];
  juego.terminado = true;
}

plugin.before = async (m, { client }) => {
  // Whatever anyone writes in the chat pushes its boards up.
  for (const otro of Object.values(ahorcado)) if (otro.chat === m.chat) otro.tapadoPor++;
  if (!ahorcado[m.sender]) return;
  const juego = ahorcado[m.sender];
  // The game lives in one chat: whatever the player writes in other groups or in private doesn't count.
  if (m.chat !== juego.chat) return;
  // let commands (.play, etc.) and text-less messages through
  // A command isn't a letter, told the dispatcher's way (lib/comandos.js).
  if (!m.text || esComando(m.text)) return;
  // One message, one game: a reply quoting another game's message (a letter quoting the trivia, an answer to a riddle)
  // is that game's, not a guess.
  if (citaOtroJuego(m, "ahorcado")) return;

  const letra = m.text.toLowerCase().trim();
  // Long messages (ordinary chat) are ignored; it only speaks up if they sent a single non-letter character. A digit
  // is a move of the tic-tac-toe or the 4 en línea, played at the same time: it got "una letra" as well.
  if (letra.length !== 1 || /^\d$/.test(letra)) return;
  if (!/^[a-záéíóúüñ]$/.test(letra)) return client.sendText(m.chat, txt.ahorcadoLetra, m);
  // A guess is the hangman's: the trivia doesn't take an "a", and Claudia doesn't chat back.
  m.respuestaDeJuego = true;
  if (juego.letrasProbadas.includes(letra)) return m.react("❗");

  juego.letrasProbadas.push(letra);
  let encontrada = false;

  for (let i = 0; i < juego.palabra.length; i++) {
    if (juego.palabra[i] === letra) {
      juego.oculta[i] = letra;
      encontrada = true;
    }
  }

  if (!encontrada) juego.intentos--;
  Promise.resolve(m.react?.(encontrada ? "✅" : "❌")).catch(() => {});

  // The letter goes on the board, the one that ends the game too: asked before the ending, it goes out first unless
  // an edit is under way.
  const perdio = juego.intentos <= 0;
  const gano = !juego.oculta.includes("_");
  if (perdio || gano) terminar(juego);
  juego.citar = m;
  actualizarTablero(client, juego);

  if (perdio) {
    const resumen = juegoTerminado(m.chat, null, { nombre: "ahorcado" });
    client.sendText(m.chat, `*[💀] ¡PERDISTE!*\n\nLa palabra era: *${juego.palabra}*${resumen}`, m);
  } else if (gano) {
    const resumen = juegoTerminado(m.chat, m.sender, { nombre: "ahorcado" });
    client.sendText(m.chat, txt.gameSuccess + resumen, m);
  }
};

export default plugin;
