// The hangman: .ahorcado starts a game (plugins/fun-ahorcado.js, whose hook takes the letters), and .ahorcador says the
// whole word (plugins/fun-ahorcado-resolver.js). Here, the words, the games going on and their boards.
//
// One board per game, edited in place: it used to go out again with every letter, the whole of it, so a game was a
// dozen of Claudia's messages and someone playing a few in a row filled the group. Now each guess gets a reaction
// (✅ it's right, ❌ it isn't, ❗ already tried) and the board changes where it is. Only when it was left far up, under
// AHORCADO.TAPADO_TRAS messages of the chat (the guesses count), it goes out again, as a new message, and that one is
// edited from then on. A game is the board and its ending, and now and then a board more. The guess that ends it shows
// on the board too: an ended game's board is still edited, where it is, but never sent again.
import { juegoTerminado } from "./urucoins.js";
import { elegirAlAzar } from "./azar.js";
import { marcarMensajeDeJuego } from "./mensajes-de-juego.js";
import { limpiarRespuesta } from "./juego-rapido.js";
import { insigniaDe } from "./tienda.js";
import { paraEditar } from "./envios.js";
import { NO_SON_MENSAJES } from "./inactivos.js";
import txt from "./strings.js";

export const AHORCADO = {
  INTENTOS: 8,
  TIEMPO_MS: 3 * 60 * 1000, // to finish the word
  TAPADO_TRAS: 12, // messages in the chat after the board, past which it goes out again instead of being edited
};

// The words, spelled as they're written: the guesses are compared without accents.
export const PALABRAS = ["sólido", "camino", "flores", "árboles", "ciudad", "puente", "montaña", "valle", "playas", "nubes", "viento", "lluvia", "trueno", "rayos", "nieve", "bosque", "selva", "desierto", "oasis", "lunas", "estrellas", "planeta", "galaxia", "cometa", "órbita", "satélite", "cohete", "avión", "barco", "trenes", "carros", "motos", "bicicleta", "camión", "ruedas", "motor", "frenos", "luces", "ventana", "puerta", "techo", "piso", "muros", "ladrillo", "cemento", "arena", "piedra", "madera", "vidrio", "metal", "plata", "oro", "bronce", "hierro", "acero", "cobre", "alambre", "clavos", "tornillo", "martillo", "sierra", "taladro", "pintura", "brocha", "lienzo", "cuadro", "pincel", "colores", "tinta", "papel", "libro", "hojas", "pluma", "lápiz", "borrador", "cuaderno", "escuela", "maestro", "alumnos", "clase", "lección", "tarea", "examen", "nota", "grado", "título", "fiesta", "música", "baile", "canto", "guitarra", "piano", "tambor", "flauta", "sonido", "ritmo", "melodía", "armonía", "silencio", "fuente", "laguna", "cascada", "cerros", "prados", "campos", "granja", "animal", "perros", "gatos", "peces", "tigre", "leones", "osos", "lobos", "zorros", "ciervo", "caballo", "burro", "vacas", "ovejas", "gallina", "patos", "cerdo", "conejo", "hormiga", "abeja", "mosca", "grillo", "saltamontes", "mariposa", "escarabajo", "araña", "serpiente", "lagarto", "rana", "sapo", "tortuga", "cocodrilo", "ballena", "pulpo", "medusa", "coral", "ostra", "cangrejo", "islas", "costas", "olas", "mareas", "roca", "faro", "puerto", "nave", "velero", "remo", "ancla", "buzos", "tesoro", "mapas", "reloj", "hora", "minuto", "semana", "meses", "año", "siglo", "pasado", "futuro", "ayer", "hoy", "mañana", "noche", "alba", "tarde", "sol", "calor", "hielo", "fuego", "ceniza", "humo", "sombra", "luz", "rayo", "tormenta", "niebla", "charco", "pozo", "riego", "cosecha"];

// "chat person" -> the game they have going there. One in each chat: it was one for all of them, and whoever had a game
// going somewhere else was told there was one already in a chat with none.
export const partidas = new Map();
const claveDe = (chat, persona) => `${chat} ${persona}`;
export const partidaDe = (chat, persona) => partidas.get(claveDe(chat, persona)) || null;

// A letter as it's compared, the one someone wrote or one of the word's: lowercase and without its accent. "á" for
// "árboles" was a miss and cost a try, and the board shows it as the word has it. Not the ñ, a letter of its own.
export const letraDe = (texto) => {
  const letra = texto.trim().toLowerCase().normalize("NFC");
  return letra === "ñ" ? letra : letra.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
};

// Starts a game for whoever asked, its board on the way. False, and nothing sent, if they have one going in this chat.
export function empezarPartida(m, client) {
  const clave = claveDe(m.chat, m.sender);
  if (partidas.has(clave)) return false;
  const palabra = elegirAlAzar(PALABRAS);
  const juego = {
    chat: m.chat,
    jugador: m.sender,
    palabra,
    oculta: [...palabra].map(() => "_"),
    intentos: AHORCADO.INTENTOS,
    letrasProbadas: [],
    palabrasProbadas: [], // the whole words said that weren't it
    tablero: null, // the key of the board on show, once it's out
    citar: m, // what a board that goes out again quotes: the last guess
    tapadoPor: 0, // messages in the chat since that board went out
    cambios: false, // the board changed since its last send or edit
    mandando: null, // the send or the edits under way
    terminado: false, // over (terminar): its board is only edited from then on
    timeout: setTimeout(() => {
      if (partidas.get(clave) !== juego) return;
      terminar(juego);
      const resumen = juegoTerminado(m.chat, null, { nombre: "ahorcado" });
      client.sendText(m.chat, `*[⏳] ¡Tiempo agotado!*\n\nLa palabra era: *${palabra}*${resumen}`, m).catch(console.error);
    }, AHORCADO.TIEMPO_MS),
  };
  partidas.set(clave, juego);
  actualizarTablero(client, juego);
  return true;
}

export function textoTablero(juego) {
  const lineas = [`Intentos restantes: *${juego.intentos}*`];
  if (juego.letrasProbadas.length) lineas.push(`Letras usadas: ${juego.letrasProbadas.join(", ")}`);
  if (juego.palabrasProbadas.length) lineas.push(`Palabras probadas: ${juego.palabrasProbadas.join(", ")}`);
  // How it's played, until the first guess; not on the board of a game won by its first one.
  if (lineas.length === 1 && !juego.terminado) lineas.push("Escribí una letra para adivinar, o la palabra entera con .ahorcador <palabra>.");
  return `*[🪢] AHORCADO:*\n\n${juego.oculta.join(" ")}\n\n${lineas.join("\n")}`;
}

// The board as the game is now, on the board on show or, the first time and when it was left far up, as a new message.
// One send at a time per game: the guesses that come meanwhile go together in the next edit. Once the game is over,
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
          const enviado = await paraEditar(() => client.sendText(juego.chat, texto, juego.citar));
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

// The game is over, by its last guess or by time: out of the list, its timer stopped, and its board only edited from
// now on (actualizarTablero).
function terminar(juego) {
  clearTimeout(juego.timeout);
  partidas.delete(claveDe(juego.chat, juego.jugador));
  juego.terminado = true;
}

// What takes no room in the chat: a reaction, a deletion, a vote or an edit, the encrypted ones too, which the ranks and
// the antiflood still count as messages.
const NO_TAPAN = new Set([...NO_SON_MENSAJES, "secretEncryptedMessage"]);

// Whatever anyone writes in a chat pushes its boards up. Not what takes no room in it: with three people reacting to
// each letter, the board was out again by the fourth.
export function anotarMensaje(m) {
  if (NO_TAPAN.has(m.mtype)) return;
  for (const juego of partidas.values()) if (juego.chat === m.chat) juego.tapadoPor++;
}

// Not awaited, as every send from here on: each one waits its turn (lib/envios.js), and when several guesses come at
// once, the ones behind this one waited for it too.
const reaccionar = (m, emoji) => void Promise.resolve(m.react?.(emoji)).catch(() => {});

// A letter, checked to be one by the hook.
export function probarLetra(m, client, juego, letra) {
  if (juego.letrasProbadas.includes(letra)) return reaccionar(m, "❗");
  juego.letrasProbadas.push(letra);
  let encontrada = false;
  for (let i = 0; i < juego.palabra.length; i++) {
    if (letraDe(juego.palabra[i]) === letra) {
      juego.oculta[i] = juego.palabra[i];
      encontrada = true;
    }
  }
  anotarIntento(m, client, juego, encontrada);
}

// The whole word (.ahorcador), compared as the other games compare one (lib/juego-rapido.js): without accents or signs,
// "montana" for "montaña" too, since whoever writes it knows the word. A miss costs one try, as a letter's does. What
// can't be the word costs nothing: several words, or one with more or fewer letters than the board has; nor does one
// already said. Returns what's wrong with the text, to be told, or null when it was taken.
export function probarPalabra(m, client, juego, texto) {
  const dicha = limpiarRespuesta(texto);
  if (!/^[a-z]+$/.test(dicha)) return "Poné una sola palabra: .ahorcador <palabra>. Si no es, perdés un intento.";
  const letras = juego.palabra.length;
  if (dicha.length !== letras) return `La palabra tiene ${letras} letras y esa tiene ${dicha.length}: no perdés el intento.`;
  if (juego.palabrasProbadas.some((p) => limpiarRespuesta(p) === dicha)) {
    reaccionar(m, "❗");
    return null;
  }
  const acerto = dicha === limpiarRespuesta(juego.palabra);
  if (acerto) juego.oculta = [...juego.palabra];
  else juego.palabrasProbadas.push(texto.toLowerCase().normalize("NFC").replace(/[^\p{L}]/gu, ""));
  anotarIntento(m, client, juego, acerto);
  return null;
}

// What a guess does once it's known to be right or not: its reaction, a try less if it isn't, the board and, when it
// ends the game, the ending.
function anotarIntento(m, client, juego, acerto) {
  if (!acerto) juego.intentos--;
  reaccionar(m, acerto ? "✅" : "❌");

  // The guess goes on the board, the one that ends the game too: asked before the ending, it goes out first unless an
  // edit is under way.
  const perdio = juego.intentos <= 0;
  const gano = !juego.oculta.includes("_");
  if (perdio || gano) terminar(juego);
  juego.citar = m;
  actualizarTablero(client, juego);

  if (perdio) {
    const resumen = juegoTerminado(m.chat, null, { nombre: "ahorcado" });
    client.sendText(m.chat, `*[💀] ¡PERDISTE!*\n\nLa palabra era: *${juego.palabra}*${resumen}`, m).catch(console.error);
  } else if (gano) {
    const resumen = juegoTerminado(m.chat, m.sender, { nombre: "ahorcado" });
    client.sendText(m.chat, txt.gameSuccess + resumen, m).catch(console.error);
  }
}
