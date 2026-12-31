// The bot's menu. .menu alone is a short index that fits on one screen: what this group uses most (counted, see
// lib/usos.js), the topics and the other menus. .menu <tema> shows one topic, and .menu todo all of them. It used to be
// a single message of 233 lines and 179 commands, with some 70 lines of marketplace, admin and settings before anything
// a member could use.
//
// Format: each topic's lines are one template string with a "▸" line per main command, written right against the ▸:
// that's the command the blacklist mode's 🔒 marks, and test/menus.test.mjs checks that every command named on a "▸"
// line exists. Keep them that way: as separate array elements each line would start with a backtick, and the test would
// stop seeing them without failing.
import { getTotalUsers, usosPorComando, getChatBlacklist } from "../database-functions.js";
import { ordenarPorParecido, palabrasDe, parecidoDeNombre, CONSULTA } from "./parecidos.js";
import { ultimosDias } from "./actividad.js";
import { COINS, PREMIOS_POR_DIA } from "./urucoins.js";
import { AURA, miles } from "./aura.js";
import { USOS } from "./usos.js";
import { juegoApagadoPara, comandosApagados } from "./juegos-apagados.js";
import { POKER } from "./poker.js";
import { limiteEnPalabras } from "./antiflood.js";
import { limpiarNombre, nombresDelComando } from "./comandos.js";
import { configuracion } from "./configuracion.js";
import { cargados } from "./plugins-cargados.js";
import { MUNDO } from "./mundo.js";
import { ELECCION } from "./elecciones.js";

export const MENU = {
  MAS_USADOS: 6,
  MINIMO_GRUPO: 20, // countable uses a group needs over the window for its own ranking
  MINIMO_GENERAL: 50, // the same, for every group together
  POR_DEFECTO: ["audio", "s", "trivia", "bal", "clima", "recordame"], // while there's no data yet
  TEMAS_POR_FILA: 4,
  PARECIDOS: 5, // lines .buscarcomando shows, and .menu with a word that isn't a topic
  PARECIDOS_SI_NO_EXISTE: 3, // lines the answer to a command that doesn't exist suggests
};

// Counted aliases with no line of their own in a plugin that has more than one line: dl-youtube's .videoya would
// otherwise land on its first line, .audio, and .mifamilia on whichever of .familia and .familias came first.
export const ALIAS_DE_LINEA = { play: "audio", playya: "audio", videoya: "video", playrdmya: "playrdm", mifamilia: "familia" };

const SEPARADOR = "┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈┈";
const TITULO_RANKING = { grupo: "Lo más usado en este grupo", general: "Lo más usado", fijo: "Para arrancar" };

// para: who sees the topic. "todos"; "mods" (moderators, bot admins, WhatsApp admins and the owner); "owner".
export function seccionesDelMenu(usedPrefix = ".") {
  return [
    // It was "grupo", with Uruguay's flag, from when Claudia was one group's bot. "grupo" still leads here, and the key
    // is typed with or without the accent (buscarTema).
    {
      clave: "temáticas",
      alias: ["ranking", "grupo"],
      emoji: "🗳️",
      titulo: "Temáticas y ranking",
      para: "todos",
      nota: "",
      lineas: `
▸ #quejadelunes 😤 – \`Registra tu queja de la semana.\`
▸ #historiasrandom 🎲 – \`Registra una historia random.\`
▸ #recomendado ⭐ – \`Registra una recomendación.\`
▸ ${usedPrefix}quejas 😤 – \`Lista de quejas de la semana.\`
▸ ${usedPrefix}historias 🎲 – \`Lista de historias random de la semana.\`
▸ ${usedPrefix}recomendados ⭐ – \`Lista de recomendaciones de la semana.\`
▸ ${usedPrefix}ranking 🏆 – \`Ranking del mes por reacciones. Con nombres o numeros al final, cada uno por su nombre de WhatsApp o por su número.\`
`,
    },
    // The economy and the casino were .menuuru, a menu apart written by hand for one group: .menu todo didn't show
    // them, "lo más usado" couldn't count them, and the jobs were in no menu at all. The numbers come from
    // lib/urucoins.js, so they follow it.
    {
      clave: "coins",
      alias: ["urucoins", "monedas", "economia", "saldo", "tienda", "laburos", "laburo", "empresas", "patron", "banco", "prestamos", "bolsa", "trabajo"],
      emoji: "🪙",
      titulo: "UruCoins",
      para: "todos",
      nota: [
        `_Se ganan reaccionando (+${COINS.REACCION_EMITIDA}) y cuando te reaccionan (+${COINS.REACCION_RECIBIDA}), ganando juegos (+${COINS.JUEGO_GANADO}; hasta ${PREMIOS_POR_DIA.trivia.partidas} premios por día en cada uno y ${PREMIOS_POR_DIA.ahorcado.partidas} en el ahorcado), con las temáticas (+${COINS.HASHTAG}, hasta ${COINS.TOPE_HASHTAG_SEMANA} entradas por semana en cada una; la más votada de cada una, +${COINS.HISTORIA_SEMANA}), ganando el ranking del mes (+${COINS.GANADOR_MES}) y poniendo música con ${usedPrefix}play (+${COINS.MUSICA}, hasta ${COINS.MUSICA_POR_DIA} temas por día)._`,
        `_También con la racha (+${COINS.RACHA_BASE} a +${COINS.RACHA_MAX}), el sueldo de ${usedPrefix}cobrar, al subir de rango y, donde las prendieron, con la pregunta del día (+${COINS.PREGUNTA_DIA}) y la trivia relámpago (+${COINS.TRIVIA_RELAMPAGO}), y al volver a escribir después de un aviso de ${usedPrefix}inactivos (+${COINS.REGRESO}, una vez cada 30 días)._`,
      ].join("\n"),
      lineas: `
▸ ${usedPrefix}bal [@mención] 🪙 – \`Tu saldo de UruCoins, o el de otra persona; .baltop, los más ricos del grupo (con nombres o numeros al final, por nombre de WhatsApp o por número).\`
▸ ${usedPrefix}regalar @mención 20 🎁 – \`Le pasás coins a alguien (también .dar, .transferir y .pay).\`
▸ ${usedPrefix}tienda 🛒 – \`Por góndolas (.tienda bienes, estatus, pueblo, servicios o juego): escudo, racha doble, voto doble, pase rápido (la mitad de espera en la música) y apodo; la reacción firma (te reacciono con tu emoji), la insignia (arranco cada respuesta a vos con tu símbolo) y la entrada triunfal (te recibo con tu frase); el aviso o el chisme en El Eco, la estatua en la plaza; el informante, el abogado y el guardaespaldas; casa, auto y mascota con nombre. Se compran con .comprar escudo, y .inventario [@mención] muestra lo tuyo o lo de otra persona. .playya y .videoya saltan la espera de la música por ${COINS.SALTAR_COOLDOWN}, que se devuelven si la descarga falla.\`
▸ ${usedPrefix}avisos 📢 – \`Los avisos y chismes pagos que salen el domingo en El Eco; un admin saca uno con .vetar <número>, y se le devuelve la plata a quien lo pagó.\`
▸ ${usedPrefix}laburos 💼 – \`Los 25 oficios por rubro y cuánto paga hoy cada uno; .laburos campo (o ruta, barrio, noche, oficina, vocacion) cuenta los de un rubro y la empresa que funda cada uno. .laburo <oficio> agarra uno, .cobrar cobra el sueldo del día y .renunciar lo deja; lo que aprendiste en cada oficio queda guardado para cuando vuelvas. Con el pueblo prendido, algunos cobros vienen con una escena del oficio: se contesta con el número (o .elegir 2), y lo que elegís paga más o menos y te hace fama, y un apodo.\`
▸ ${usedPrefix}empresa [@mención] 🏭 – \`El tablero de tu empresa, o el de otra persona: con nivel 10 de tu oficio fundás la suya con .fundar <nombre> (cada oficio tiene la suya, menos el político; .fundar solo te dice cuál). .bienes muestra qué comprar (.comprar semi), .service arregla lo gastado, .caja depositar 100 y .caja retirar 100 mueven la plata, .puestos explica a quién contratar y .empresas lista las del grupo.\`
▸ ${usedPrefix}contratar @mención camionero 40 🤝 – \`El patrón ofrece un puesto y un sueldo por día: la otra persona firma con .firmar, regatea con .contraoferta 50 o la baja con .rechazaroferta (.ofertas muestra las que hay). Cada puesto es un oficio: al firmar pasa a ser el suyo y sube de nivel en eso, y rinde más quien viene del oficio (+15 %) o de uno afín (+5 %). Su .cobrar pasa a pagarlo la caja de la empresa, y su jornada le factura. .contratar claudia camionero trae un empleado mío, más caro y que rinde menos; .sueldo muestra lo que paga cada patrón y .sueldo @mención 60 cambia un sueldo (bajarlo lo firma el empleado, que con .sueldo 60 pide aumento); .despedir @mención paga indemnización, y .renunciar deja el puesto.\`
▸ ${usedPrefix}gente 👥 – \`La bolsa de trabajo: la gente del grupo con su oficio y nivel, y si busca laburo, está libre, labura (y dónde) o es patrón. .disponible [lo que buscás] te anota como que buscás laburo (los patrones te ven en .puestos y .empresas, con el .contratar listo para copiar y lo que rendís en cada puesto; te digo en qué empresas rinde más tu oficio y te aviso de las changas de un día) y .nodisponible te saca.\`
▸ ${usedPrefix}ofrecerchanga 50 Descargar el camión 🧰 – \`Para patrones: una changa de un día, que paga la caja de la empresa (con bolsillo después de la paga, la pagás vos), de 10 a 100. La agarra el primero que conteste .agarrar y cobra en el momento; si nadie la agarra en 8 horas, la plata vuelve.\`
▸ ${usedPrefix}changa 🧰 – \`La changa abierta del grupo: un laburo que necesita equipo. Se anotan con .anotarme o reaccionando al mensaje; si se junta la gente en 30 minutos cobran todos, y si no, nadie. .changa 3 50 Mudanza de la abuela publica una pagándola de tu bolsillo (3 personas, 50 a cada una), y un admin prende las que publico yo cada tanto con .changas on.\`
▸ ${usedPrefix}espias 🕵️ – \`La misión secreta: el que quiera jugar me escribe por privado .espia y le doy un emoji secreto. Cada tanto aviso en el grupo que llegó un sobre para un emoji: a su dueño le mando la misión por privado, con el horario, y es lograr que alguien del grupo diga una palabra antes de cierta hora, sin decírsela. Si sospechan quién es, .denunciar @mención: acertar paga y errar cuesta. Un admin la prende con .espias on.\`
▸ ${usedPrefix}encargos 🚨 – \`El encargo urgente: cada tanto etiqueto a alguien que esté charlando y le tiro un encargo de su oficio, con una hora de plazo y 2 o 3 caminos, cada uno con su chance y su premio; elige con el número o con .ruta 2, y si no elige va por el peor. Mientras corre, los demás pueden apostar a que llega o no (.apuesto si 50, .apuesto no 50), darle una mano (.ayudo 30 le sube la chance) o complicársela (.saboteo 30 se la baja, y si se descubre toca multa). Un admin los prende con .encargos on.\`
▸ ${usedPrefix}pueblo 🏘️ – \`El pueblo del grupo: un mundo común donde los oficios, las empresas, las changas, los encargos, los espías y la timba se afectan entre sí. Tiene prosperidad, seguridad, humor, clima, intendente (lo elige el grupo una vez por mes, .elecciones; .intendente dice quién es, y él fija el impuesto con .impuesto 12) y personajes que se acuerdan de todo; cada tanto pasa algo grande (temporal, fiesta, paro…), y los domingos sale El Eco del pueblo con tapa (.eco). Un admin lo prende con .pueblo on y le pone nombre con .pueblo nombre <nombre>.\`
▸ ${usedPrefix}elecciones 🗳️ – \`Las elecciones del pueblo: una vez por mes eligen intendente. Arranca el 1 con la campaña (${ELECCION.CAMPANA_DIAS} días): los políticos de nivel ${ELECCION.CANDIDATO_NIVEL} o más se anotan con .candidato y una frase (.candidato baja para bajarse). Después se vota ${ELECCION.VOTACION_DIAS} días, secreto, por privado: me escribís .votar y te paso la boleta (votan los que tienen oficio y cobraron alguna vez). El escrutinio sale en el grupo y en El Eco; si nadie se presenta, sigue el del pueblo. Reelección una sola vez seguida, y la gestión del que va por la reelección le suma o le resta unos votos. Coimas: .prometer @mención 50 (si te las prometen, .denunciarcoima). Y .juiciopolitico junta firmas para voltear al intendente antes de tiempo. El dueño del bot las apura un paso por vez con .elecciones forzar (abre la campaña, cierra las listas o cuenta).\`
▸ ${usedPrefix}eco 📰 – \`El Eco, el diario del pueblo: los domingos a la noche sale aparte de la recap, con tapa dibujada y los titulares de la semana (quién fundó empresa, quién se fundió en la timba, espías descubiertos, encargos épicos, apodos nuevos, eventos, el intendente). .eco muestra cómo viene la tapa de esta semana y los titulares del último número; un admin lo apaga con .eco off y lo prende con .eco on. Por privado, .eco te manda el último número de cada pueblo donde estás.\`
▸ ${usedPrefix}servicio 🔧 – \`Los servicios entre vecinos, en los grupos con pueblo: si se te rompe algo de la empresa o volvés lastimado de un encargo, te ofrezco a la gente del grupo con el oficio (mecánico, enfermero…), con su nivel, apodo y reseñas, y al del pueblo. Elegís con .servicio 2, el elegido pide precio con .cobro 80 (o .cobro no), y vos .trato (trato hecho) o .regateo 60; después, .reseña 1 a 5.\`
▸ ${usedPrefix}banco 🏦 – \`El ${MUNDO.BANCO}, en los grupos con pueblo: la tasa anual (se mueve sola con la inflación, la prosperidad y los eventos del pueblo; el intendente la aprieta con .tasa baja o .tasa sube), tus plazos fijos, tus deudas y tu calificación. .plazofijo 500 90 (a 30, 90 o 180 días: más plazo, más tasa; .romperplazo lo saca antes, sin intereses); .prestamo te dice cuánto te presto y .prestamo 500 4 (o .prestamo 500 4 caja, a la caja de tu empresa) lo pide en cuotas semanales que se descuentan solas; .pagar adelanta.\`
▸ ${usedPrefix}prestar @mención 200 10 14 🤝 – \`Préstamo entre vecinos: le prestás 200 y te devuelve 10 % más a los 14 días. Firma con .firmarprestamo (o .rechazarprestamo) y lo cobro yo al vencer; .pagar @mención lo adelanta. El que no paga entra al clearing (.clearing) y sale en el diario, y al que no le paga al banco le embargan un bien y se remata en el grupo (.remate, .ofertar 300).\`
▸ ${usedPrefix}racha [@mención] 🔥 – \`Tu racha diaria: ${COINS.RACHA_MENSAJES_DIA} mensajes de dos palabras o más por día, y el premio sube con los días seguidos.\`
▸ ${usedPrefix}mitimba [@mención] 🎲 – \`Cuánto apostaste en cada juego y cómo te fue; .timba, los que más apuestan en el grupo.\`
`,
    },
    {
      clave: "casino",
      alias: ["apuestas", "apostar", "loteria", "mercados", "poker", "holdem"],
      emoji: "🎰",
      titulo: "Casino y apuestas",
      para: "todos",
      nota: `_.ruleta, .tragamonedas, .blackjack, .mines, .carrera y .poker, escritos solos, explican cómo se juega y cuánto pagan (el póker, si hay mesa abierta, la muestra; .poker ayuda explica igual). Se apuesta de ${COINS.APUESTA_MIN} a ${COINS.CASINO_APUESTA_MAX} UruCoins, o hasta el ${COINS.APUESTA_MAX_PORCENTAJE} % de tu saldo si es más; en el póker la entrada es fija, de ${POKER.ENTRADA_MIN} a ${POKER.ENTRADA_MAX}._`,
      lineas: `
▸ ${usedPrefix}ruleta 20 rojo 🎡 – \`La primera apuesta abre la mesa; apuestan todos y la bola sale una vez para todas.\`
▸ ${usedPrefix}tragamonedas 20 🍒 – \`Tres rodillos y cinco líneas de pago.\`
▸ ${usedPrefix}blackjack 20 🃏 – \`Contra la banca: .pedir, .plantarse, .doblar, .dividir, .seguro o .rendirse.\`
▸ ${usedPrefix}mines 20 3 💣 – \`Grilla con minas: .destapar B3 sube el multiplicador y .retirar cobra; con una mina perdés.\`
▸ ${usedPrefix}poker 100 🃏 – \`Texas Hold'em entre los del grupo, de 2 a 6, con las cartas por privado (.cartas): el que abre la mesa la arranca con .poker empezar; en la mesa, .pcheck, .pcall, .praise 20, .allin y .pfold; .levantarme o .pleave te retira con tus fichas, y un admin cierra la mesa con .delpoker (cada uno recupera lo suyo); .poker ayuda, cómo se juega y qué jugada gana.\`
▸ ${usedPrefix}duelo @mención 20 ⚔️ – \`Uno contra uno, a dado, carta o pelea (.pelea @mención 20, con .golpe, .patada, .cubrirse y .curar); el otro responde .acepto o .rechazo.\`
▸ ${usedPrefix}carrera 20 3 🏇 – \`La primera apuesta abre la carrera: cinco caballos, con cuotas que cambian en cada una.\`
▸ ${usedPrefix}loteria 🎟️ – \`El pozo de la semana; .loteria 2 compra boletos (${COINS.LOTERIA_PRECIO} cada uno, hasta ${COINS.LOTERIA_MAX_BOLETOS} por semana). Se sortea al empezar la semana.\`
▸ ${usedPrefix}apuestas 📊 – \`Las apuestas disponibles: elegí una con .apuestas 7 y respondé a su tarjeta con .apostar Nacional 20. Los avisos de los partidos también se pueden responder. Cada tarjeta dice si es el resultado a los 90 minutos o quién clasifica. Unas tres horas antes del cierre vuelvo a mostrar cada apuesta, con su pozo.\`
▸ ${usedPrefix}apostar Nacional 20 📊 – \`Respondiendo a la tarjeta de una apuesta: elegí equipo u opción y cantidad. Sin responder: .apostar 7 Nacional 20. Las cuotas cambian hasta el cierre y el cobro incluye lo apostado; el pozo se reparte entre quienes aciertan, según cuánto pusieron. Si nadie acierta, se devuelve todo. También siguen andando .jugar 7 Nacional 20, .mercados y .mercado 7.\`
▸ ${usedPrefix}partidos ⚽ – \`Los partidos de la semana del Uruguayo, la Libertadores, la Sudamericana y la selección, con el número para abrirles apuestas; .partidos libertadores (o uruguayo, sudamericana, seleccion) muestra todos los de esa.\`
`,
    },
    {
      clave: "descargas",
      alias: ["descarga", "musica", "videos"],
      emoji: "🎧",
      titulo: "Descargas",
      para: "todos",
      nota: "",
      lineas: `
▸ ${usedPrefix}audio <artista y título> 🎵 – \`Reproduce música de YouTube.\`
▸ ${usedPrefix}playrdm 🎲 – \`Reproduce una canción al azar, sin repetir hasta que salieron todas.\`
▸ ${usedPrefix}video <nombre> 🎥 – \`Busca un video de YouTube.\`
▸ ${usedPrefix}imagen <texto> 📷 – \`Busca una imagen en Google.\`
▸ ${usedPrefix}tt <link de un video de TikTok> 📷 – \`Descarga el video. Con un usuario o el link de un perfil (.tt @usuario) manda ese perfil de TikTok al grupo; con @mención, el de esa persona si lo cargó con .misredes, y solo, el tuyo.\`
▸ ${usedPrefix}igdl <enlace de Instagram> 📷 – \`Descarga la foto o el video. Con un usuario (.igdl @usuario), una @mención o solo, manda el perfil de Instagram, como .ig.\`
▸ ${usedPrefix}reintentar 🔁 – \`Vuelve a intentar tu último .play o .video que no se pudo bajar.\`
`,
    },
    {
      clave: "ia",
      alias: ["inteligencia"],
      emoji: "🤖",
      titulo: "Hablar con la IA",
      para: "todos",
      nota: `_O nombrame en el chat: "claudia, …"_`,
      lineas: `
▸ ${usedPrefix}ia <texto> 🤖 – \`Pregunta a la IA (también .ai y .gemini).\`
`,
    },
    {
      clave: "convertidores",
      alias: ["stickers", "sticker", "convertir"],
      emoji: "🔄",
      titulo: "Stickers y convertidores",
      para: "todos",
      nota: "",
      lineas: `
▸ ${usedPrefix}s 🃏 – \`Convierte una imagen o un video en sticker; si el video tiene sonido, el sticker también.\`
▸ ${usedPrefix}ttp <texto> ✏️ – \`Convierte texto en sticker.\`
▸ ${usedPrefix}ttp2 <texto> 🔖 – \`Convierte texto en sticker RGB.\`
▸ ${usedPrefix}emojimix <emoji>+<emoji> 🧑‍🍳 – \`Mezcla dos emojis en un sticker: .emojimix 😎+🔥.\`
▸ ${usedPrefix}qr <texto o link> 📱 – \`Lo convierte en un código QR (o respondé a un mensaje).\`
▸ ${usedPrefix}morse <texto> 📡 – \`Lo pasa a código morse, y el morse a texto (o respondé a un mensaje).\`
▸ ${usedPrefix}wm pack|autor 🏷️ – \`Cambia el nombre del pack y el autor del sticker que respondés.\`
▸ ${usedPrefix}img – \`Convierte un sticker en imagen; de uno animado, el primer cuadro.\`
▸ ${usedPrefix}stickerazar [tema] 🎲 – \`Uno de los stickers que mandó el grupo, al azar o de un tema (risa, perro, enojo).\`
▸ ${usedPrefix}tts <texto> 🔖 – \`Convierte texto a audio, con la voz de Claudia si está instalada (edge-tts); .tts -en para otro idioma.\`
▸ ${usedPrefix}tomp3 🔖 – \`Convierte un video o nota de voz a audio MP3.\`
▸ ${usedPrefix}vn 🎙️ – \`Convierte el audio o video que respondés en nota de voz.\`
▸ ${usedPrefix}res 500 📐 – \`Cambia el tamaño de la imagen que respondés: .res 500 o .res 300x600.\`
▸ ${usedPrefix}tourl 🔗 – \`Sube la imagen o el video que respondés a tmpfiles.org y devuelve el link (lo abre cualquiera que lo tenga).\`
`,
    },
    {
      clave: "canvas",
      alias: ["fotos"],
      emoji: "🖼️",
      titulo: "Canvas con fotos",
      para: "todos",
      nota: "",
      lineas: `
▸ ${usedPrefix}gay @mención 🌈 – \`Su foto de perfil con un filtro. También .trans, .bi, .simp, .licenciahot y .cárcel.\`
`,
    },
    {
      clave: "juegos",
      alias: ["juego"],
      emoji: "🎮",
      titulo: "Juegos",
      para: "todos",
      nota: "",
      lineas: `
▸ ${usedPrefix}trivia ❔ – \`Pregunta con cuatro opciones; respondé con la letra.\`
▸ ${usedPrefix}toptrivia 🧠 – \`Ranking de la trivia: quiénes acertaron más este mes en el grupo, y con qué porcentaje (con nombres o numeros al final, por nombre de WhatsApp o por número). .toptrivia total, desde que se cuentan.\`
▸ ${usedPrefix}ahorcado 💬 – \`Adivina la palabra en 8 intentos.\`
▸ ${usedPrefix}acertijo ❔ – \`Un acertijo, 30 segundos y 3 intentos cada uno; la respuesta vale con o sin artículo (pez o un pez).\`
▸ ${usedPrefix}ordenar 🔠 – \`Ordená la palabra.\`
▸ ${usedPrefix}bandera 🌍 – \`¿De qué país es la bandera? Al terminar, también su capital.\`
▸ ${usedPrefix}ttt 🕹️ – \`TaTeTi; .delttt borra la sala.\`
▸ ${usedPrefix}4enlinea 🔴 – \`4 en línea entre dos; se juega mandando el número de la columna. Con .4enlinea 100, por UruCoins. .rendirse abandona y .del4enlinea borra la mesa.\`
▸ ${usedPrefix}formarpareja 👩‍❤️‍💋‍👨 – \`Forma pareja al azar entre dos participantes.\`
▸ ${usedPrefix}culpade 🫵 – \`¿De quién es la culpa? De alguien del grupo, al azar.\`
▸ ${usedPrefix}aura @mención ✨ – \`Batalla de aura: si acepta (.aura si), el grupo vota con 🔵 o 🔴 y el que gana suma ${miles(AURA.PREMIO)} de aura del mes. .aura sola muestra el ranking (con nombres o numeros al final, por nombre de WhatsApp o por número); .noaura te saca de las batallas y .siaura te vuelve a poner.\`
▸ ${usedPrefix}besar @mención 💋 – \`Un beso para alguien del grupo.\`
▸ ${usedPrefix}siono <pregunta> – \`✅ o ❌.\`
▸ ${usedPrefix}topgays 🌈 – \`Un top al azar del grupo. También .toplindos, .topotakus, .topsucios, .topparejas y otros.\`
▸ ${usedPrefix}love @mención 💘 – \`Porcentajes en joda (.love, .gay2, .puto, .infiel y otros), de alguien mencionado o tuyos.\`
`,
    },
    {
      clave: "pareja",
      alias: ["parejas", "casamiento", "novios"],
      emoji: "💞",
      titulo: "Pareja y casamiento",
      para: "todos",
      nota: "",
      lineas: `
▸ ${usedPrefix}pareja @mención ❤‍🔥 – \`Pedile a alguien que sea tu pareja en el grupo.\`
▸ ${usedPrefix}aceptar @mención ✅ – \`Acepta su petición de pareja. También respondiendo a esa petición con .aceptar.\`
▸ ${usedPrefix}rechazar @mención ❌ – \`Rechaza su petición de pareja. También respondiendo a esa petición con .rechazar.\`
▸ ${usedPrefix}mipareja 👩‍❤️‍💋‍👨 – \`Mira el estado de tu pareja actual.\`
▸ ${usedPrefix}casarse 💍 – \`Pedile casamiento a tu pareja, que responde con .si o .no.\`
▸ ${usedPrefix}terminar 😔 – \`Termina con tu pareja actual.\`
▸ ${usedPrefix}ex 🔙 – \`Mira tus parejas anteriores. Con nombres o numeros al final, por nombre de WhatsApp o por número.\`
▸ ${usedPrefix}listaparejas 💑 – \`Las parejas del grupo, las casadas primero.\`
`,
    },
    {
      clave: "familia",
      alias: ["familias", "parentesco", "parientes", "arbol"],
      emoji: "👨‍👩‍👧",
      titulo: "Familia",
      para: "todos",
      nota: "_Los pedidos de adopción y de casamiento se responden con .si o .no._",
      lineas: `
▸ ${usedPrefix}familia [@mención] 🌳 – \`El árbol: padres, hijos, hermanos, abuelos, tíos, primos, suegros… Con nombres o numeros al final, por nombre de WhatsApp o por número.\`
▸ ${usedPrefix}parentesco @mención 🧬 – \`Qué es esa persona tuya; con dos menciones, qué es una de la otra.\`
▸ ${usedPrefix}familias 🏠 – \`Las familias del grupo, cada una con su árbol. Con nombres o numeros al final, por nombre de WhatsApp o por número.\`
▸ ${usedPrefix}adoptar @mención 🍼 – \`Un matrimonio adopta a alguien, que responde con .si o .no.\`
▸ ${usedPrefix}apellido <apellido> 📜 – \`El matrimonio elige apellido y los hijos lo heredan.\`
▸ ${usedPrefix}emancipar 🧳 – \`Te vas de tu familia; .desheredar @mención saca a un hijo.\`
`,
    },
    {
      clave: "audio",
      alias: ["efectos", "audios"],
      emoji: "🎚️",
      titulo: "Efectos de audio",
      para: "todos",
      nota: "_Respondé a un audio o nota de voz con el efecto._",
      lineas: `
▸ ${usedPrefix}robot 🤖 – \`Voz de robot. Y también .tupai .slow .smooth .bass .blown\`
▸ ${usedPrefix}deep 🎚️ – \`Voz grave. Y también .earrape .fast .fat .nightcore .reverse\`
`,
    },
    {
      clave: "biblia",
      alias: ["versiculo"],
      emoji: "🙏",
      titulo: "Biblia",
      para: "todos",
      nota: "`Acá seguimos al señor` 🙇‍♂️",
      lineas: `
▸ ${usedPrefix}versiculo [Libro cap:vers] 📖 – \`Un versículo al azar, o el que pidas: .versiculo Levítico 18:22, Juan 3:16-17, Salmos 23 (el capítulo) o Proverbios (uno de ese libro). .salmo 23 es ese salmo; .salmos, uno al azar.\`
`,
    },
    {
      clave: "extras",
      alias: ["varios", "herramientas"],
      emoji: "✨",
      titulo: "Extras",
      para: "todos",
      nota: "",
      lineas: `
▸ ${usedPrefix}ping 🏓 – \`¿Está Claudia? Contesta Pong, lo que tarda WhatsApp en responderle y desde cuándo está prendida.\`
▸ ${usedPrefix}apps 🐝 – \`Las apps de la colmena que tiene esta Claudia, si está en una: comandos que corren en el servidor de la colmena. En un grupo, un admin prende o apaga cada una con .apps <app> on|off.\`
▸ ${usedPrefix}clima [ciudad] 🌦️ – \`Clima de ahora y de mañana; sin ciudad, Montevideo.\`
▸ ${usedPrefix}satinf 🛰️ – \`Video del satélite GOES-19 con las últimas 8 horas de la región, en infrarrojo; .satvis en luz visible (de día). Como sticker, .ssatinf y .ssatvis.\`
▸ ${usedPrefix}recordame <cuándo> <texto> ⏰ – \`Ej: .recordame en 2h sacar la pizza · .recordatorios · .olvidar <n>\`
▸ ${usedPrefix}cumple 08/10/1997 🎂 – \`Anotá tu cumple, con el año (también .setcumple); .cumple @mención muestra el de otro, y un admin se lo anota con .cumple @mención 08/10/1997. Con .cumples (o .cumpleaños) ves los del grupo y cuántos cumple cada uno, por nombre de WhatsApp y sin arrobar; con alias o numero al final, por apodo o por número.\`
▸ ${usedPrefix}agedist [n] 📊 – \`Cómo se reparten las edades del grupo según los cumples anotados, en tramos de 5 años (o de n: .agedist 2) y por generación. También .distedad y .edades.\`
▸ ${usedPrefix}genero mujer 🚻 – \`Hombre o mujer, para que Claudia te trate así y tu perfil lo diga; .genero borrar lo saca. Un admin se lo pone a otro con .genero @mención mujer. También .setgenero.\`
▸ ${usedPrefix}resumen [tiempo] 📝 – \`Resumen con IA de lo que se habló: sin nada, los últimos 15 min; .resumen 2h o .resumen 30m, hasta 6 h.\`
▸ ${usedPrefix}recap 📅 – \`Resumen de la semana en curso; el domingo a la noche sale solo, si el grupo no lo apagó.\`
▸ ${usedPrefix}perfil @mención 👤 – \`Tu ficha en el grupo: rango y rol, antigüedad, coins, laburo, racha, ranking, duelos, pareja y familia, cumple, redes, reputación, publicaciones, ítems y apodo; con @mención, la de otra persona.\`
▸ ${usedPrefix}misredes instagram @usuario 🔗 – \`Tus redes en tu perfil de este grupo (Instagram, X, TikTok, Threads, Bluesky, Mastodon, Discord…), por usuario o por link; .misredes las muestra, .misredes @mención las de otro y .misredes borrar instagram la saca.\`
▸ ${usedPrefix}tag #backend #node 🔖 – \`Ponete tags en este grupo, hasta 10, para que te encuentren; .tag muestra los tuyos, .tag @mención los de otro y .tag borrar #node saca uno (.tag borrar todo, todos). Un admin se los pone a otros con .tag #backend @mención, de a varios también.\`
▸ ${usedPrefix}tags #backend #node 🔖 – \`Quiénes del grupo tienen los dos tags; #backend o #frontend, alguno; #backend -#php, el primero sin el segundo. Van por nombre y sin arrobar; con --alias, por apodo; con --numero, por número; con --nametag (admins), arrobados. Sin nada, los tags que hay y cuánta gente tiene cada uno.\`
▸ ${usedPrefix}rango 🎖️ – \`Tu rango por antigüedad y actividad; .rangos muestra la escalera y .toprangos, los de rango más alto del grupo con sus días y mensajes (con nombres o numeros al final, por nombre de WhatsApp o por número).\`
▸ ${usedPrefix}conteo 🏆 – \`Los 10 que más hablan en el grupo y, abajo, los que más hablaron de los que ya no están: por apodo y sin arrobar; con nombres o numeros al final, por nombre de WhatsApp o por número. Si lo pide un admin o moderador sin nada más, arroba a los que están (con alias, no).\`
▸ ${usedPrefix}nota <algo> 🧠 – \`Anotale a Claudia un dato o chiste del grupo (también .recordá que <algo>); .notas las lista y .notas borrar <número> saca una.\`
▸ ${usedPrefix}notas yo 🧠 – \`Lo que Claudia anotó de vos charlando en este grupo, con hace cuánto; .notas olvidame lo borra todo y, con su número (olvidame 2), una sola cosa.\`
▸ ${usedPrefix}traducir <texto> 🌐 – \`Lo traduce al castellano (o respondé a un mensaje).\`
▸ ${usedPrefix}rae <palabra> 📚 – \`Definición de la RAE (ej: .rae mal de ojo).\`
▸ ${usedPrefix}horoscopo <signo> 🔮 – \`Tu horóscopo del día.\`
▸ ${usedPrefix}afk <motivo> 💤 – \`Avisás que vas a estar inactivo.\`
▸ ${usedPrefix}notagall 🔕 – \`Los .tagall y .ht no te arroban en este grupo; .sitagall para volver.\`
▸ ${usedPrefix}antecedentes 📋 – \`Tus advertencias en este grupo, con fecha, hora, motivo y quién te la dio. Con nombres o numeros al final, por nombre de WhatsApp o por número.\`
▸ ${usedPrefix}ig @usuario 🤳 – \`Compartí tu Instagram con el grupo, con el link; con @mención, el de esa persona si lo cargó con .misredes, y solo, el tuyo.\`
▸ ${usedPrefix}x @usuario 🐦 – \`Lo mismo con X; y .threads, .bluesky, .mastodon, .facebook, .youtube, .twitch, .spotify, .github, .steam, .linkedin y .telegram, cada uno con su red.\`
▸ ${usedPrefix}sortear <premio> 🏆 – \`Sortea el premio entre los del grupo; .sortear3 <premio> saca 3 ganadores (hasta .sortear10, y alguien puede salir dos veces).\`
▸ ${usedPrefix}orsi 🎙️ – \`Una respuesta al estilo Orsi.\`
▸ ${usedPrefix}reglas 📋 – \`Reglas del grupo; .plantilla, el formato para publicar.\`
▸ ${usedPrefix}reportar 🛑 – \`Respondé al mensaje que querés reportar a los admins.\`
▸ ${usedPrefix}redes 🔗 – \`Las redes y links del grupo (Instagram, Discord, el canal…); .redes instagram muestra una sola. .links y .discord siguen andando.\`
▸ ${usedPrefix}link 🔗 – \`El link de invitación del grupo (también .enlace).\`
▸ ${usedPrefix}antilink 🔗 – \`Qué links se pueden mandar en el grupo, cuáles se borran y quién puede mandar cualquiera.\`
▸ ${usedPrefix}encuesta pregunta - opción - opción 📊 – \`Arma una encuesta: la pregunta y de 2 a 12 opciones, separadas con guiones.\`
▸ ${usedPrefix}calc <cuenta> 🧮 – \`Calculadora: + - x ÷, ^ para potencias, porcentajes (1500 + 10%, 20% de 1500) y paréntesis; los decimales van con punto.\`
▸ ${usedPrefix}serie [género] 🎬 – \`Recomienda una serie (o una película, con .pelicula) del género que digas, o una cualquiera con random.\`
▸ ${usedPrefix}ss <url> 🖥️ – \`Captura de pantalla de una página web.\`
▸ ${usedPrefix}r 👁️ – \`Reenvía la foto o el video de ver una vez que respondés; los de otra persona, solo admins.\`
▸ ${usedPrefix}suicidarse 💀 – \`Te expulsa del grupo a vos (sí, de verdad).\`
`,
    },
    {
      clave: "admins",
      alias: ["admin", "moderacion", "mods", "moderadores"],
      emoji: "🛡️",
      titulo: "Admins y moderadores",
      para: "mods",
      nota: "",
      lineas: `
▸ ${usedPrefix}g 🚪 – \`Abre o cierra el chat del grupo.\`
▸ ${usedPrefix}kick @mención ❌ – \`Expulsa a un participante. También .k y .rifle\`
▸ ${usedPrefix}inactivos [días] 💤 – \`Etiqueta a los que no escriben hace 15 días (o los que digas, de 7 a 365) y les da 3 para volver.\`
▸ ${usedPrefix}k inactivos ☠️ – \`Solo admins: saca a los avisados que siguieron callados. Primero te dice por privado quiénes, y con tu confirmación saca solo a esos.\`
▸ ${usedPrefix}p @mención 🎫 – \`Dar admin al participante.\`
▸ ${usedPrefix}d @mención 🎫 – \`Quitar admin al participante.\`
▸ ${usedPrefix}del 🗑️ – \`Elimina un mensaje.\`
▸ ${usedPrefix}pin [24h|7d|30d] 📌 – \`Respondiendo a un mensaje, lo fija para todos (7 días si no decís). .unpin lo saca.\`
▸ ${usedPrefix}tagall 👈 – \`Mención a todos, menos a quienes usaron .notagall. Con -f (solo admins) les llega igual.\`
▸ ${usedPrefix}tagall2 👈 – \`Envía el tagall pero x10 veces seguidas.\`
▸ ${usedPrefix}ht 👈 – \`Mención oculta a todos, menos a quienes usaron .notagall.\`
▸ ${usedPrefix}ht2 👈 – \`Igual que ".ht" pero x10 veces seguidas.\`
▸ ${usedPrefix}silenciar @mención 🔇 – \`Silencia un participante. También .mute\`
▸ ${usedPrefix}desilenciar @mención 🔇 – \`Desilencia un participante. También .unmute\`
▸ ${usedPrefix}advertir @mención <motivo> 🤚 – \`Advertir a un participante. Un admin o el dueño del bot se puede advertir a sí mismo, con la misma regla: a la tercera, afuera.\`
▸ ${usedPrefix}unwarn @mención 🤚 – \`Quitar advertencia a un participante. Un admin se saca las que se puso él; el creador del grupo y el dueño del bot, cualquiera de las suyas.\`
▸ ${usedPrefix}listaadv 📋 – \`Quiénes tienen advertencias en el grupo y cuántas lleva cada uno, sin arrobar, por nombre de WhatsApp; con alias o numero al final, por apodo o por número.\`
▸ ${usedPrefix}antecedentes @mención 📋 – \`Las últimas 30 advertencias de alguien acá: fecha y hora, motivo, quién la dio y cuáles siguen vigentes. Con nombres o numeros al final, por nombre de WhatsApp o por número.\`
▸ ${usedPrefix}clearantecedentes @mención 🧹 – \`Solo admins: borra los antecedentes de alguien y sus advertencias vigentes.\`
▸ ${usedPrefix}unbanuser @mención ☑️ – \`Solo admins: le levanta el ban del bot (vale en todos los grupos) y le devuelve la música si se quedó sin ella por pedirla muchas veces.\`
▸ ${usedPrefix}setpp 📸 – \`Cambia la foto del grupo; .removepp la saca.\`
▸ ${usedPrefix}setname <nombre> ✏️ – \`Cambia el nombre del grupo.\`
▸ ${usedPrefix}getpp 📸 – \`Obtiene la foto de perfil actual del grupo.\`
▸ ${usedPrefix}gpu 📸 – \`Obtiene la foto de perfil de un participante.\`
▸ ${usedPrefix}id @mención 🆔 – \`Número, nombre y LID de alguien del grupo, y el id del chat.\`
▸ ${usedPrefix}llamar @mención 🤚 – \`Menciona 10 veces a un usuario; .cancelar lo corta.\`
▸ ${usedPrefix}rl ♻️ – \`Restaurar enlace del grupo.\`
▸ ${usedPrefix}ap ☑️ – \`Aprueba los pedidos pendientes para entrar, de a uno; .ap 5 aprueba solo los primeros 5, y .pendientes los lista.\`
▸ ${usedPrefix}ruletadelban ☠️ – \`Elimina un participante al azar.\`
▸ ${usedPrefix}config ⚙️ – \`Ver la configuración actual del bot en el grupo\`
▸ ${usedPrefix}adminbot @mención 🛡️ – \`Admin del bot solo en este grupo: configura, economía, juegos y modera. Con "quitar" se saca.\`
▸ ${usedPrefix}moderador @mención 🧹 – \`Moderador del bot en este grupo: advertir, silenciar, expulsar, fijar, borrar mensajes, inactivos, antecedentes de otros, tagall y ht. Con "quitar" se saca.\`
▸ ${usedPrefix}roles 📋 – \`Quiénes tienen rol del bot en este grupo.\`
▸ ${usedPrefix}backupgrupo 🗄️ – \`Solo quien creó el grupo (si ya no está, cualquiera de sus admins): te manda por privado un archivo con todo lo que el bot guarda de este grupo, y nada de ningún otro. Por privado, uno por cada grupo tuyo. Con .backupgrupo semanal on te lo manda solo todas las semanas, y con off deja de hacerlo.\`
▸ ${usedPrefix}restaurargrupo ♻️ – \`De quien puede pedir el backup, y por privado: respondiendo con esto al archivo de .backupgrupo, te dice qué trae y, con .restaurargrupo confirmar, deja todo lo del grupo como estaba ese día. Con .restaurargrupo en lo carga en otro grupo tuyo, al que pasa lo que se muda de un grupo a otro. Antes te manda un backup de cómo está ahora el grupo en el que lo carga.\`
▸ ${usedPrefix}horariogrupo 8:00-22:00 🌙 – \`Cierra el grupo fuera de ese horario y lo abre solo. "off" lo saca.\`
▸ ${usedPrefix}reglas set <texto> 📋 – \`Carga las reglas del grupo; se mandan al que entra. .plantilla set <texto> hace lo mismo con el formato.\`
▸ ${usedPrefix}redes instagram <link> 🔗 – \`Solo admins: carga una red del grupo (instagram, facebook, x, tiktok, youtube, twitch, spotify, discord, telegram, canal, grupo, web); .redes borrar instagram la saca.\`
▸ ${usedPrefix}calificaciones @mención ⭐ – \`Lista numerada; con "borrar N" o "editar N 4 comentario" corregís una maliciosa.\`
▸ ${usedPrefix}cumple @mención 08/10/1997 🎂 – \`Solo admins: anota o corrige el cumple de alguien, con el año. Respondiendo un mensaje suyo, .setcumple 08/10/1997.\`
▸ ${usedPrefix}delcumple @mención 🗑️ – \`Solo admins: borra el cumple de alguien. Con su número (+598 99 123 456), el de quien ya no está.\`
▸ ${usedPrefix}actividad 📊 – \`Cuánto se habla en el grupo y a qué hora, de los últimos 7 días.\`
▸ ${usedPrefix}enviados 🤖 – \`Solo admins: cuánto mandé yo en este grupo en los últimos 7 días, por día, hora y tipo.\`
▸ ${usedPrefix}usos 📈 – \`Qué comandos se usan más en el grupo, en los últimos 30 días.\`
▸ ${usedPrefix}consumo 🧮 – \`Solo admins: cuánto costó la IA del bot en los últimos 30 días, por modelo y con lo que daría el mes; .consumo 7 para otro período.\`
▸ ${usedPrefix}estado 🤖 – \`Estado del bot: conexión, IA, descargas, backups, batería.\`
▸ ${usedPrefix}salud 🩺 – \`Qué tan estable vengo y qué tan en riesgo está mi número, cada cosa de 0 a 100.\`
▸ ${usedPrefix}bat 🔋 – \`Solo admins: batería del teléfono o la tablet donde corre el bot (necesita Termux:API).\`
▸ ${usedPrefix}economia [días] 🪙 – \`Panel de UruCoins: circulación, entradas y salidas por rubro.\`
▸ ${usedPrefix}evento <título> | <opciones> | <cierre> 📊 – \`Solo admins: abre un mercado de apuestas. Ej: .evento Peñarol vs Nacional | Peñarol | Empate | Nacional | 20:30. Para un partido de .partidos: .evento partido 12 (el resultado a los 90 minutos) o .evento partido 12 pasa (quién pasa de fase), y el resultado lo cargo yo.\`
▸ ${usedPrefix}resolver 7 Nacional 📊 – \`Solo admins: carga el resultado de un mercado en el que no apostaste; con "anulado", devuelve todo.\`
▸ ${usedPrefix}ln @mención <motivo> 🚫 – \`Lista negra del grupo: no puede entrar acá (a admins no). .ln 3 <motivo> le cambia el motivo al 3 de .vln.\`
▸ ${usedPrefix}ln2 @mención ☑️ – \`Sacar de la lista negra del grupo (o .ln2 y su número en .vln).\`
▸ ${usedPrefix}vln 📋 – \`Ver la lista negra del grupo. Con nombres o numeros al final, por nombre de WhatsApp o por número.\`
▸ ${usedPrefix}admins <mensaje> 🪧 – \`Llama a los admins con un mensaje.\`
▸ ${usedPrefix}say <texto> 🗣️ – \`El bot lo repite como propio.\`
▸ ${usedPrefix}fr @mención <texto> 💬 – \`Manda un mensaje citando uno inventado de esa persona; parece real, por eso es de moderadores.\`
▸ ${usedPrefix}sacarsticker 🃏 – \`Solo admins: respondiendo a un sticker, Claudia no lo manda más en el grupo.\`
▸ ${usedPrefix}infosticker 🔍 – \`Solo admins: respondiendo a un sticker, qué vio y qué escuchó Claudia en él, y cuántas veces lo mandaron en el grupo.\`
▸ ${usedPrefix}ad 🔽 – \`Te sacás a vos mismo el admin de WhatsApp.\`
`,
    },
    // Each switch's line says how it's used, with on|off right after the command, here and in the owner's topic: only
    // .iniciativa, .diario and .voz had it, so ".charla" read as a command used alone (test/menu.test.mjs).
    {
      clave: "config",
      alias: ["configuracion", "ajustes"],
      emoji: "⚙️",
      titulo: "Configuración",
      para: "mods",
      nota: "_Las de on|off se prenden con on y se apagan con off: .charla on, .charla off. Sin nada, se invierten; .claudia, .antilink, .juego, .iniciativa, .diario, .voz, .horariojuegos y .modo, solos, muestran cómo están. .config muestra cómo está cada una._",
      lineas: `
▸ ${usedPrefix}claudia on|off 💤 – \`Solo los admins del grupo y el dueño: con off apaga el bot del todo en el grupo, sin leer, contestar ni moderar (la lista negra no saca a nadie), hasta .claudia on, que saca a quien haya entrado de la lista negra. Mientras tanto solo andan .claudia, .estado y .enviados. Con ${usedPrefix}claudia mensajes off queda silenciosa en el grupo: lee y guarda todo, pero no manda nada, no modera ni corre comandos, hasta ${usedPrefix}claudia mensajes on. Prender y apagar sus mensajes es solo del dueño del bot; con mensajes = "off" en config.toml todos los grupos nacen silenciosos.\`
▸ ${usedPrefix}modoadmin on|off 🛡️ – \`Bot únicamente para admins y moderadores, menos .notagall, .sitagall, .noaura y .siaura.\`
▸ ${usedPrefix}antigrupos on|off 🔗 – \`Elimina links de otros grupos de WhatsApp y saca del grupo a quien los manda.\`
▸ ${usedPrefix}anticanales on|off 🔗 – \`Elimina links de canales de WhatsApp.\`
▸ ${usedPrefix}antilink on|off 🔗 – \`Elimina cualquier link que no esté permitido, de quien no es admin ni moderador. .antilink permitir youtube.com deja pasar los links de un sitio, o de una página (instagram.com/mitienda), con cualquier filtro prendido; con @mención, esa persona puede mandar cualquiera, también de otros grupos. .antilink prohibir spam.com los elimina siempre, y .antilink quitar los saca de las listas. Viene apagado, y sin nada dice cómo está todo.\`
▸ ${usedPrefix}antitiktok on|off 🔗 – \`Elimina links de TikTok.\`
▸ ${usedPrefix}antiinstagram on|off 🔗 – \`Elimina links de Instagram.\`
▸ ${usedPrefix}antitelegram on|off 🔗 – \`Elimina links de Telegram.\`
▸ ${usedPrefix}antiubicacion on|off 📍 – \`Borra la ubicación en tiempo real que comparte quien no es admin ni moderador.\`
▸ ${usedPrefix}antivistaunica / ${usedPrefix}avu on|off 👁️ – \`Borra las fotos, los videos y los audios de ver una vez que manda quien no es admin ni moderador.\`
▸ ${usedPrefix}antistickersonido on|off 🔇 – \`Borra los stickers con sonido que manda quien no es admin ni moderador (los mudos, no) y hace que los de Claudia salgan mudos.\`
▸ ${usedPrefix}antiflood on|off 🌊 – \`A quien manda ${limiteEnPalabras()} sin ser admin ni moderador le pide que afloje y, si sigue, le pone una advertencia (a la tercera, afuera). No borra nada.\`
▸ ${usedPrefix}antiestados on|off 📵 – \`Avisa y expulsa a quien menciona al grupo en un estado (si Claudia es admin; a mods y admins no).\`
▸ ${usedPrefix}welcome on|off 👋 – \`Da la bienvenida a nuevos participantes.\`
▸ ${usedPrefix}detect on|off 👀 – \`Avisa cuando hay nuevos admins, o se hacen cambios en el grupo.\`
▸ ${usedPrefix}antieliminar on|off 🗑️ – \`Reenvía mensajes eliminados en el chat.\`
▸ ${usedPrefix}18 on|off 🔞 – \`Búsquedas +18 en .imagen.\`
▸ ${usedPrefix}juegos on|off 🎮 – \`Prende o apaga todos los juegos; con el nombre de uno, solo ese: .juegos mines off.\`
▸ ${usedPrefix}juego mines off ⛔ – \`Apaga un solo juego en el grupo (o lo prende con on); sin nada, cómo está cada uno.\`
▸ ${usedPrefix}casino on|off 🎰 – \`El casino y las apuestas, aparte del resto de los juegos.\`
▸ ${usedPrefix}diversion on|off 🎈 – \`Los comandos para divertirse: parejas y familias, frases (.orsi, .say), horóscopo, versículos, las temáticas (#quejadelunes y sus listas) y el ranking del mes (.ranking y su anuncio).\`
▸ ${usedPrefix}convertidores on|off 🔄 – \`Los stickers y los convertidores: .s, .ttp, .emojimix, .img, .tts, .vn, .tomp3, .qr y los demás, y los efectos de audio.\`
▸ ${usedPrefix}respuestastickers on|off 🃏 – \`Que Claudia mande stickers sola (al contestar y cuando mira el grupo).\`
▸ ${usedPrefix}playcorto on|off 🎵 – \`Respuesta corta de .play y .video: si hay descargas antes que la tuya te digo cuántas, y después va la canción (o el video), sin la vista previa ni el mensaje del final. Viene apagada.\`
▸ ${usedPrefix}horariojuegos 20:00-23:00 🕒 – \`El casino, el ta-te-ti y el 4 en línea solo en ese horario (por grupo); los mercados de apuestas, a cualquier hora, salvo con .horariojuegos mercados on. En ese horario, los juegos de preguntas no esperan aunque el grupo esté charlando. Con "off" se saca.\`
▸ ${usedPrefix}charla on|off 💬 – \`Charla automática de Claudia cuando la nombran.\`
▸ ${usedPrefix}iniciativa on|off 🙋 – \`Claudia participa sola de vez en cuando (reacciona o comenta). Sin nada, muestra cómo viene.\`
▸ ${usedPrefix}diario on|off 📔 – \`Claudia lleva un diario del grupo: pocas líneas por día de qué se habló, sin nombrar a nadie, guardadas 14 días. Sin nada, lo muestra (a cualquiera); con "borrar", lo borra entero.\`
▸ ${usedPrefix}voz on|aveces|siempre|off 🎙️ – \`Claudia contesta con nota de voz: on, cuando le hablan por nota de voz; aveces, eso y alguna respuesta corta de vez en cuando; siempre, todo lo que dice (las respuestas largas van por texto). Sin nada, muestra cómo viene.\`
▸ ${usedPrefix}vistazo [prueba] 👀 – \`Claudia mira el grupo ya y te cuenta por privado qué decidió; con "prueba" no hace nada.\`
▸ ${usedPrefix}saludos on|off 👋 – \`Saludo automático cuando alguien dice hola.\`
▸ ${usedPrefix}saludocumple on|off 🎂 – \`Claudia saluda el día de su cumpleaños a quien lo anotó con .cumple.\`
▸ ${usedPrefix}monedas on|off 🪙 – \`Economía de UruCoins del grupo.\`
▸ ${usedPrefix}ascensos on|off 🎖️ – \`Avisos de ascenso de rango.\`
▸ ${usedPrefix}compraventa on|off 🏷️ – \`Publicar y buscar ventas (.vendo, #vendo, .catalogo, .avisame…) y calificar a quien te vendió (.calificar, .reputacion). Viene prendida; .modo amigos la apaga y .modo compraventa la prende.\`
▸ ${usedPrefix}tags on|off 🔖 – \`Los tags de .tag. Vienen prendidos; apagarlos no borra los que hay. Con .tags soloadmins on los ponen solo los admins, y con .tags sacarse off nadie más se saca los suyos. .tag #tag @mención se lo pone a esa persona (o a varias), .tag borrar #tag @mención se lo saca y .tags borrar #tag, a todo el grupo.\`
▸ ${usedPrefix}modo compraventa|amigos ⚙️ – \`Apaga o prende todo eso de una, según el tipo de grupo.\`
▸ ${usedPrefix}catalogoauto on|off 🛒 – \`En modo compraventa, el catálogo con los teléfonos sale solo cada 4 horas, de 11 a 21, si el grupo estuvo escribiendo.\`
▸ ${usedPrefix}mercadosauto on|off ⚽ – \`Los mercados que abro sola un día antes de cada partido de Peñarol o Nacional; vienen apagados.\`
▸ ${usedPrefix}reacciones on|off 💚 – \`El bot reacciona a mensajes.\`
▸ ${usedPrefix}preguntadeldia on|off 💬 – \`Pregunta del día para arrancar charla.\`
▸ ${usedPrefix}triviarelampago on|off ⚡ – \`Trivias sorpresa con premio.\`
▸ ${usedPrefix}recapsemanal on|off 📅 – \`Resumen automático los domingos.\`
▸ ${usedPrefix}mostrarcanal on|off|<número>|cada <número>|siempre 📣 – \`Que en el grupo lo que contesto a un comando y las fotos, videos y documentos que mando lleven abajo el link del canal del bot, a lo sumo cuatro veces por día (a la mañana, al mediodía, a la tarde y a la noche), o salgan como reenviados desde él, con .canalreenviado; lo que charlo, no. Con un número, como .mostrarcanal 6, elegís cuántas veces por día; con .mostrarcanal cada 10, sale una vez cada diez comandos, en lo que les contesto; con .mostrarcanal siempre, sale en todo. Viene apagado, y sin nada dice cómo está.\`
▸ ${usedPrefix}canalreenviado on|off 📣 – \`Cómo se ve el canal del bot donde está .mostrarcanal: con on, lo que contesto a un comando y los archivos (audios incluidos) salen como reenviados desde el canal, con «Forwarded»; con off, como viene, su link abajo. De las dos formas, tan seguido como diga .mostrarcanal.\`
▸ ${usedPrefix}setcanaltag [texto] 📣 – \`Lo que sale arriba de lo reenviado desde el canal en el grupo (donde está .canalreenviado on), en lugar de su nombre, como .setcanaltag HOLAAAAAA; sin texto, vuelve al de siempre. Por privado, el owner pone el de los grupos que no eligieron uno.\`
`,
    },
    {
      clave: "owner",
      alias: ["dueno"],
      emoji: "🥷",
      titulo: "Solo el owner",
      para: "owner",
      nota: "",
      lineas: `
▸ ${usedPrefix}banuser 🚫 – \`Banea al participante, no podrá usar el bot (si maneja un grupo, por privado le siguen andando .backupgrupo y .restaurargrupo).\`
▸ ${usedPrefix}rd @mención 🔄 – \`Resetea datos de participante.\`
▸ ${usedPrefix}setppbot 📷 – \`Establece foto de perfil al bot.\`
▸ ${usedPrefix}setbotname ✏️ – \`Establece nombre al bot [no funciona con WhatsApp Business]\`
▸ ${usedPrefix}backup 🗄️ – \`Copia de la base y te la manda por privado.\`
▸ ${usedPrefix}importstats 📊 – \`Trae a este grupo las stats de la gente de otro (mensajes, rango, UruCoins, aura, ranking del mes, rachas, trivia, laburos, inventario y cumpleaños) en lugar de las de acá; el otro grupo conserva las suyas. .importstats te manda por privado los grupos que tienen, .importstats viejos los de los que el bot ya se fue, .importstats <número> dice qué cambiaría y .importstats confirmar lo hace, con una copia de la base antes.\`
▸ ${usedPrefix}importstatspueblo 🏘️ – \`Trae a este grupo el pueblo de otro (con su intendente, sus elecciones y El Eco, el banco con sus plazos fijos, préstamos y remates, las empresas y los servicios entre vecinos) en lugar del de acá; el otro grupo conserva el suyo, y lo que está en juego allá fuera del pueblo (apuestas, lotería, changas, encargos, espías) termina allá. Va como .importstats: la lista por privado, .importstatspueblo <número> dice qué cambiaría y .importstatspueblo confirmar lo hace, con una copia de la base antes.\`
▸ ${usedPrefix}importantecedentes 📋 – \`Trae a este grupo los antecedentes de otro (las advertencias anotadas y las vigentes, los silenciados y su lista negra) en lugar de los de acá; el otro grupo conserva los suyos. Va como .importstats: la lista por privado, .importantecedentes <número> dice qué cambiaría y .importantecedentes confirmar lo hace, con una copia de la base antes.\`
▸ ${usedPrefix}importconfig ⚙️ – \`Trae a este grupo la configuración de otro (lo que muestra .config, con los admins y moderadores del bot, los comandos bloqueados y las apps de la colmena) en lugar de la de acá; no toca si el bot anda acá (.claudia, .bc) ni el pueblo. Va como .importstats: la lista por privado, .importconfig <número> dice qué cambiaría y .importconfig confirmar lo hace, con una copia de la base antes.\`
▸ ${usedPrefix}importmemoria 🧠 – \`Trae a este grupo lo que Claudia sabe de otro (lo que aprendió de cada uno y las notas del grupo; el diario no) en lugar de lo de acá; el otro grupo conserva lo suyo. Va como .importstats: la lista por privado, .importmemoria <número> dice qué cambiaría y .importmemoria confirmar lo hace, con una copia de la base antes.\`
▸ ${usedPrefix}importpreferencias 🙋 – \`Suma a este grupo lo que cada uno eligió en otro (.notagall, .noaura, sus redes de .misredes, sus alertas de .avisame y su lugar de espía, con el mismo disfraz), sin tocar lo que ya eligió acá. Va como .importstats: la lista por privado, .importpreferencias <número> dice qué sumaría y .importpreferencias confirmar lo hace, con una copia de la base antes.\`
▸ ${usedPrefix}importartodo 📦 – \`Hace las seis importaciones de una vez: trae a este grupo las stats, el pueblo, los antecedentes, la configuración y lo que Claudia sabe de otro, en lugar de lo de acá, y suma lo que cada uno eligió allá; de cada parte trae solo si el otro grupo tiene algo de eso. Todo o nada, con una sola copia de la base antes. Va como .importstats: la lista por privado, .importartodo <número> dice todo lo que cambiaría y .importartodo confirmar lo hace.\`
▸ ${usedPrefix}actualizar 🆙 – \`Trae el código nuevo de su rama (y los paquetes, si cambian o no son los que pide el código), reinicia el bot y avisa en el mismo chat cuando vuelve.\`
▸ ${usedPrefix}reiniciar 🔁 – \`Reinicia el bot (si hay una actualización en curso, cuando termina) y avisa en el mismo chat cuando vuelve.\`
▸ ${usedPrefix}colmena 🐝 – \`Conecta esta Claudia a una colmena, un servidor que lleva la lista de instalaciones y cómo anda cada una: .colmena conectar <dirección> CÓDIGO (por privado), .colmena muestra cómo va y .colmena salir la saca. Le manda lo que muestra .estado y cuánto se usa por día, en totales: nada de lo que se dice ni de quién, salvo lo que le dejes leer. Sus apps se ven con .colmena apps, y una se suma con .colmena aprobar <app> o se saca con .colmena revocar <app>. Con .colmena debug elegís si quien lleva la colmena te puede pedir diagnósticos (.colmena debug diagnosticos), también reiniciarme y actualizarme (.colmena debug todo, o en una palabra .colmena trust, que además le deja leer mis grupos) o nada (.colmena debug off, como viene). Aparte, con .colmena chats on le dejás pedirme los últimos mensajes de uno de mis grupos, por su ID, con los nombres o sin nombres ni números, y te aviso cada vez (.colmena chats off, como viene, no lo deja). Te aviso de lo que me pide quien lleva la colmena, salvo en devmode. Solo para quien desarrolla la colmena, y al prenderlo te pide confirmar: .colmena devmode on (sin confirmar no cambia nada; con .colmena devmode on confirmar queda todo junto —debug todo, chats on, sin avisarte y sin anotar lo que me pide—) y .colmena devmode off (debug off, chats off, con avisos y registro on); .colmena devmode muestra cómo está. Si config.toml nombra varias colmenas, lo que es de una lleva su nombre: .colmena conectar <colmena> CÓDIGO, .colmena debug <colmena> todo, .colmena chats <colmena> on, .colmena devmode <colmena> on, .colmena salir <colmena>.\`
▸ ${usedPrefix}enviados todo 🤖 – \`Cuánto mandé entre todos los grupos, por día, hora y tipo, y en cuáles más; por privado alcanza con .enviados.\`
▸ ${usedPrefix}podar 🗑️ – \`Borra el detalle de más de 90 días (actividad por hora, envíos del bot y usos de comandos).\`
▸ ${usedPrefix}ajustar @mención 50 🪙 – \`Corrección de UruCoins a mano (negativo para sacar).\`
▸ ${usedPrefix}setpareja @a @b 💞 – \`Los pone de pareja de una; con "| 3 días", desde hace cuánto.\`
▸ ${usedPrefix}setmarry @a @b 💍 – \`Casa a una pareja de una; con "| 3 días", desde hace cuánto.\`
▸ ${usedPrefix}leave 👋🏻 – \`El bot se saldrá del grupo; antes le deja el backup del grupo, por privado, a quien lo creó (si no está, a sus admins).\`
▸ ${usedPrefix}menciones on|off 👤 – \`Que en el grupo anden los arrobazos a todos (.tagall, .tagall2, .ht, .ht2, los de Claudia y los de las encuestas); apagados, solo los hace el owner.\`
▸ ${usedPrefix}setcanal <link del canal> 📣 – \`Elige el canal del bot, el que muestra .mostrarcanal (si no, es el de config.toml); sin link, dice cuál es.\`
▸ ${usedPrefix}rmcanal 📣 – \`Saca el canal elegido con .setcanal y vuelve al de config.toml, si hay. También .delcanal.\`
▸ ${usedPrefix}avisartodos <texto> 📣 – \`El mismo aviso a todos los grupos, de a uno y con pausa; .avisartodos cancelar lo corta.\`
▸ ${usedPrefix}join <link> ➕ – \`Mete al bot en un grupo por su link de invitación.\`
▸ ${usedPrefix}bloquear @mención 🚫 – \`Bloquea a esa persona en WhatsApp (o por su número); .desbloquear lo deshace.\`
▸ ${usedPrefix}addowner <número> 🥷 – \`Suma un owner del bot (queda en config.toml); .removeowner lo saca.\`
▸ ${usedPrefix}bladd <comando> 🔒 – \`Lista negra de comandos del grupo: .blon la activa y .bloff la apaga, .bladd mines bloquea uno, con todos sus nombres (o una sección entera, .bladd +juegos; .blsecciones las lista), .bldel (o .blrm, .blremove) lo saca y .bllist la muestra. Desde privado, con el número del grupo en .blgrupos.\`
▸ ${usedPrefix}listabanuser 📋 – \`Quiénes están baneados del bot.\`
▸ ${usedPrefix}antiprivado on|off 🚪 – \`El bot no atiende por privado a nadie más que al owner, salvo .backupgrupo y .restaurargrupo a quien maneja un grupo (ojo: las cartas del póker, .cartas, van por privado).\`
▸ ${usedPrefix}autoread on|off 👀 – \`Marca como leído lo que le llega.\`
▸ ${usedPrefix}bc on|off 🔇 – \`Banea el chat: el bot deja de atender ahí (a vos no).\`
▸ ${usedPrefix}aa 🔼 – \`Te da admin de WhatsApp en el grupo.\`
`,
    },
    {
      // The other menus: the index's footer, not one more topic in its list.
      clave: "menus",
      alias: ["menu", "otros", "compraventa", "ventas", "aero"],
      emoji: "📂",
      titulo: "Otros menús",
      para: "todos",
      nota: "",
      lineas: `
▸ ${usedPrefix}menuventas 🛒 – \`Compraventa: publicar, buscar, alertas y calificaciones.\`
▸ ${usedPrefix}menuaero ✈️ – \`Meteorología aeronáutica y reloj Zulu.\`
▸ ${usedPrefix}info 💻 – \`Sobre el bot: su código es abierto, y dónde está.\`
▸ ${usedPrefix}buscarcomando <palabra> 🔎 – \`Los 5 comandos más parecidos, con para qué sirven: por el nombre, aunque no lo escribas bien, o por lo que hacen. .menu <palabra> también busca, si no es un tema.\`
`,
    },
  ];
}

// ---------- reading the lines ----------

const lineasDe = (seccion) =>
  seccion.lineas
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

// Commands named in a line's text (".baltop", ".unpin", ".4enlinea"): the same shape test/menus.test.mjs looks for.
// The lines write them as people do (".cárcel"), and they're read as the parser reads a typed one (lib/comandos.js).
const NOMBRADOS = /(?:^|[\s·(/])\.(\d*[a-záéíóúñ][\wáéíóúñ]*)/g;

// The main command of a "▸" line, the one right against the ▸, as the plugins declare it ("▸ .recordá que…" is
// .recorda); null for the hashtag lines.
export function comandoDeLinea(linea, usedPrefix = ".") {
  const prefijo = usedPrefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = String(linea).match(new RegExp(`^▸\\s*${prefijo}([\\wáéíóúñ@]+)`, "i"));
  return m ? limpiarNombre(m[1]) : null;
}

// "▸ .bal [@mención] 🪙 – `Tu saldo…`" → { comando: ".bal [@mención]", emoji: "🪙", descripcion: "Tu saldo…" }. The emoji
// is the last word before the dash when it carries no letter or digit; a line without one leaves it empty. For the
// command guide (lib/guia-comandos.js) and for the search, which reads what each command does.
export function leerLinea(linea) {
  const sinPunta = String(linea).replace(/^▸\s*/, "");
  const corte = sinPunta.indexOf(" – ");
  const izquierda = (corte < 0 ? sinPunta : sinPunta.slice(0, corte)).trim();
  const descripcion = (corte < 0 ? "" : sinPunta.slice(corte + 3)).trim().replace(/^`|`$/g, "");
  const partes = izquierda.split(/\s+/);
  const emoji = partes.length > 1 && !/[\p{L}\p{N}]/u.test(partes.at(-1)) ? partes.pop() : "";
  return { comando: partes.join(" "), emoji, descripcion };
}

// Every "▸" line with a main command: { seccion, linea, cmd, nombrados, orden }.
export function entradasDelMenu(usedPrefix = ".", secciones = seccionesDelMenu(usedPrefix)) {
  const entradas = [];
  for (const seccion of secciones) {
    for (const linea of lineasDe(seccion)) {
      const cmd = comandoDeLinea(linea, usedPrefix);
      if (cmd) entradas.push({ seccion, linea, cmd, nombrados: [...linea.matchAll(NOMBRADOS)].map((x) => limpiarNombre(x[1])), orden: entradas.length });
    }
  }
  return entradas;
}

// Adds the 🔒 to the commands blocked in this group (blacklist mode, .bladd) and the ⛔ to the games switched off one
// by one (.juego, lib/juegos-apagados.js); a line can carry both.
export function marcarBloqueados(texto, usedPrefix, bloqueados, apagados = new Set()) {
  if (!bloqueados?.size && !apagados?.size) return texto;
  return texto
    .split("\n")
    .map((linea) => {
      const cmd = comandoDeLinea(linea, usedPrefix);
      return `${linea}${apagados?.has(cmd) ? " ⛔" : ""}${bloqueados?.has(cmd) ? " 🔒" : ""}`;
    })
    .join("\n");
}

// ---------- who sees what, and what can run where ----------

export const puedeVer = (seccion, { isMod = false, isOwner = false } = {}) => seccion.para === "todos" || (seccion.para === "mods" && (isMod || isOwner)) || (seccion.para === "owner" && isOwner);

// The plugins that answer to a command, read on every call: hot reloading swaps the plugin objects.
const duenosDe = (cmd, plugins) => Object.values(plugins || {}).filter((p) => Array.isArray(p?.cmd) && p.cmd.includes(cmd));

// The group's switches that stop a plugin, as handle-message.js checks them, each with the command that turns it back
// on: .juegos (plugin.juego), .casino (plugin.casino), .monedas (plugin.economia), .diversion (plugin.diversion),
// .convertidores (plugin.convertidores) and .compraventa (plugin.compraventa). .modo compraventa turns off all but the
// casino, which goes with the games, and the marketplace, which it turns on: .modo amigos turns that one off.
const INTERRUPTORES = [
  ["juegos", (p, { datosChat }) => p.juego && datosChat && !datosChat.games],
  ["casino", (p, { isGroup, datosChat }) => p.casino && isGroup && datosChat?.casino === 0],
  ["monedas", (p, { isGroup, datosChat }) => p.economia && isGroup && datosChat?.monedas === 0],
  ["diversion", (p, { isGroup, datosChat }) => p.diversion && isGroup && datosChat?.diversion === 0],
  ["convertidores", (p, { isGroup, datosChat }) => p.convertidores && isGroup && datosChat?.convertidores === 0],
  ["compraventa", (p, { isGroup, datosChat }) => p.compraventa && isGroup && datosChat?.compraventa === 0],
];

// Whether the command would run here: the same flag checks handle-message.js makes before running a plugin (a test
// keeps the two in step), the game switched off one by one included (.juego). With no plugin (it didn't load) it
// can't. isBotAdmin: whether Claudia is admin in the group; without it, the index recommended commands the dispatcher
// then refused.
export function puedeCorrerAca(cmd, { isGroup = false, datosChat = null, isBotAdmin = true, plugins = cargados.plugins } = {}) {
  return duenosDe(cmd, plugins).some(
    (p) => !(p.onlyGroup && !isGroup) && !(p.botAdmin && isGroup && !isBotAdmin) && !INTERRUPTORES.some(([, apaga]) => apaga(p, { isGroup, datosChat })) && !(isGroup && (p.juego || p.casino) && juegoApagadoPara(datosChat, cmd)),
  );
}

// The switches that stop a command here, when they stop every plugin that answers to it; empty if it runs, or if no
// plugin answers to it: a plugin that didn't load isn't the group's doing.
function apagadoPor(cmd, contexto) {
  const porDueno = duenosDe(cmd, contexto.plugins).map((p) => INTERRUPTORES.filter(([, apaga]) => apaga(p, contexto)).map(([nombre]) => nombre));
  return porDueno.every((nombres) => nombres.length) ? porDueno.flat() : [];
}

// The switches that stop every command of a topic here, in .config's order; empty while one of them runs. Only the
// switches: Claudia not being admin hides nothing (the index says so instead, and most topics would go), and in
// private every topic is still shown, as before.
function interruptoresQueApagan(seccion, contexto, usedPrefix) {
  const porComando = lineasDe(seccion)
    .map((l) => comandoDeLinea(l, usedPrefix))
    .filter(Boolean)
    .map((cmd) => apagadoPor(cmd, contexto));
  if (porComando.some((nombres) => !nombres.length)) return [];
  return INTERRUPTORES.map(([nombre]) => nombre).filter((nombre) => porComando.some((nombres) => nombres.includes(nombre)));
}

// A topic is offered unless the group's switches stop all of it: with the economy or the casino off (.modo compraventa
// stops both, turning off the games and the economy), the index used to offer them anyway.
const seOfrece = (seccion, contexto, usedPrefix) => !interruptoresQueApagan(seccion, contexto, usedPrefix).length;

const conY = (partes) => (partes.length > 1 ? `${partes.slice(0, -1).join(", ")} y ${partes.at(-1)}` : partes.join(""));

// What a topic asked for answers when the switches stop all of it: which ones turn it back on. They're for admins
// (plugins/config-on-off.js).
function textoApagado(seccion, contexto, usedPrefix) {
  const nombres = interruptoresQueApagan(seccion, contexto, usedPrefix).map((nombre) => `${usedPrefix}${nombre} on`);
  return `${seccion.emoji} Ese tema está apagado en este grupo: un admin lo prende con ${conY(nombres)}.`;
}

// Commands only some people can run (.say, .admins): they don't go in a list for everyone.
const conPermiso = (cmd, plugins) => {
  const duenos = duenosDe(cmd, plugins);
  return duenos.length > 0 && duenos.every((p) => p.onlyOwner || p.onlyAdmin || p.onlyMod);
};

// In a topic for admins, but anyone can use them for part of what they do: .roles lists who holds a role and
// .calificaciones someone's ratings (the admins grant roles and correct ratings), .iniciativa and .voz with nothing
// say how they're set (an admin switches them), .diario with nothing shows the group's diary (an admin turns it on
// and erases it), and .del deletes a message of your own (a role, anyone's).
const EN_PARTE_PARA_TODOS = new Set(["roles", "calificaciones", "iniciativa", "diario", "voz", "del"]);

// Whether a plugin asks for a role whoever asks lacks (onlyOwner, onlyAdmin, onlyMod), as handle-message.js checks them,
// with isAdmin and isMod as permisosDe gives them.
const leFaltaRol = (p, { isOwner = false, isAdmin = false, isMod = false }) => (p.onlyOwner && !isOwner) || (p.onlyAdmin && !isAdmin && !isOwner) || (p.onlyMod && !isMod && !isOwner);

// The commands a text names (".tagall", ".4enlinea") that whoever asks can't use. Either it's the main command of a
// topic they don't get to see (the admins' and moderators', the owner's) and no topic they see names it, or every
// plugin that answers to it asks for a role they don't have (onlyMod, onlyAdmin, onlyOwner, as handle-message.js
// checks them, with isAdmin and isMod as permisosDe gives them). For Claudia's manual (plugins/_auto-ia.js): she
// recommended the admins' commands to anyone who asked her how to do something.
export function sinPermisoEn(texto, { isOwner = false, isAdmin = false, isMod = false, plugins = cargados.plugins } = {}) {
  const entradas = entradasDelMenu(".");
  const quien = { isMod, isOwner };
  const visibles = new Set([...EN_PARTE_PARA_TODOS, ...entradas.filter((e) => puedeVer(e.seccion, quien)).flatMap((e) => [e.cmd, ...e.nombrados])]);
  const ocultos = new Set(entradas.filter((e) => !puedeVer(e.seccion, quien)).map((e) => e.cmd));
  const leFalta = (p) => leFaltaRol(p, { isOwner, isAdmin, isMod });
  const nombrados = [...new Set([...String(texto || "").matchAll(NOMBRADOS)].map((x) => x[1].toLowerCase()))];
  return nombrados.filter((cmd) => {
    const duenos = duenosDe(cmd, plugins);
    return (ocultos.has(cmd) && !visibles.has(cmd)) || (duenos.length > 0 && duenos.every(leFalta));
  });
}

// ---------- "lo más usado" ----------

// Which menu line a counted command belongs to, so its aliases add up on one line (.s and .sticker). In order: its own
// line; ALIAS_DE_LINEA; a line that names it in its text (.baltop, .unpin); the first command of its plugin that has a
// line, or is named in one (the bot's number, which talks to the AI by mention, lands on .ia). Lines for everyone win,
// so .reglas goes to the members' line and not to .reglas set. null when nothing fits: .usos still shows it.
function indiceDeLineas(entradas, plugins) {
  const publicasPrimero = [...entradas].sort((a, b) => (a.seccion.para === "todos" ? 0 : 1) - (b.seccion.para === "todos" ? 0 : 1));
  const propia = new Map();
  const nombrada = new Map();
  for (const e of publicasPrimero) {
    if (!propia.has(e.cmd)) propia.set(e.cmd, e);
    for (const n of e.nombrados) if (!nombrada.has(n)) nombrada.set(n, e);
  }
  return (comando) => {
    const cmd = String(comando).toLowerCase();
    if (propia.has(cmd)) return propia.get(cmd);
    if (propia.has(ALIAS_DE_LINEA[cmd])) return propia.get(ALIAS_DE_LINEA[cmd]);
    if (nombrada.has(cmd)) return nombrada.get(cmd);
    const alias = duenosDe(cmd, plugins).flatMap((p) => p.cmd);
    for (const a of alias) if (propia.has(a)) return propia.get(a);
    for (const a of alias) if (nombrada.has(a)) return nombrada.get(a);
    return null;
  };
}

// Adds up a level's counts per line, among the lines that can be shown: { total, orden }, most used first and ties in
// menu order.
function rankingDe(filas, lineaDe, elegible) {
  const porLinea = new Map();
  for (const { comando, total } of filas) {
    const e = lineaDe(comando);
    if (e && elegible(e)) porLinea.set(e, (porLinea.get(e) || 0) + total);
  }
  const total = [...porLinea.values()].reduce((a, b) => a + b, 0);
  const orden = [...porLinea.entries()].sort((a, b) => b[1] - a[1] || a[0].orden - b[0].orden).map(([e]) => e);
  return { total, orden };
}

// The index's "lo más usado": the group's ranking over the last USOS.DIAS days when it has enough uses, then every
// group together, then MENU.POR_DEFECTO, filling the places left without repeats. Only lines for everyone that can run
// here: no menus, nothing that needs a rank, nothing switched off or blocked in this group. Returns { lineas, fuente }.
export function lineasMasUsadas({ usedPrefix = ".", chatId = null, isGroup = false, datosChat = null, isBotAdmin = true, bloqueados = new Set(), plugins = cargados.plugins, ahora = new Date() } = {}) {
  const entradas = entradasDelMenu(usedPrefix);
  const lineaDe = indiceDeLineas(entradas, plugins);
  const elegible = (e) => e.seccion.para === "todos" && e.seccion.clave !== "menus" && !bloqueados.has(e.cmd) && !conPermiso(e.cmd, plugins) && puedeCorrerAca(e.cmd, { isGroup, datosChat, isBotAdmin, plugins });
  const dias = ultimosDias(ahora, USOS.DIAS);
  const niveles = [];
  if (isGroup && chatId) niveles.push({ fuente: "grupo", minimo: MENU.MINIMO_GRUPO, filas: usosPorComando(chatId, dias) });
  niveles.push({ fuente: "general", minimo: MENU.MINIMO_GENERAL, filas: usosPorComando(null, dias) });

  const elegidas = [];
  let fuente = null;
  const sumar = (lista) => {
    for (const e of lista) if (elegidas.length < MENU.MAS_USADOS && !elegidas.includes(e)) elegidas.push(e);
  };
  for (const nivel of niveles) {
    const { total, orden } = rankingDe(nivel.filas, lineaDe, elegible);
    if (total < nivel.minimo) continue;
    fuente ??= nivel.fuente;
    sumar(orden);
  }
  sumar(MENU.POR_DEFECTO.map((cmd) => entradas.find((e) => e.cmd === cmd && e.seccion.para === "todos")).filter((e) => e && elegible(e)));
  return { lineas: elegidas.map((e) => e.linea), fuente: fuente || "fijo" };
}

// ---------- searching ----------

// The commands blocked in a group (blacklist mode, .bladd): none outside that mode, and none in private. Each by all
// its names (lib/comandos.js), as the dispatcher blocks it: a block kept as .rifle locks the line of .kick.
export const bloqueadosEn = (chatId, { isGroup = false, datosChat = null } = {}) => (isGroup && datosChat?.blacklistMode ? new Set(getChatBlacklist(chatId).flatMap((c) => nombresDelComando(c))) : new Set());

// The menu lines whose command looks like what someone typed, best first: for .buscarcomando, .menu with a word that
// isn't a topic, and the answer to a command that doesn't exist (handle-message.js). By a name (the line's, its
// plugin's aliases, or one the line tells about: .satvis is on .satinf's), though misspelled ("stikcer" is .s) or only
// begun ("stick"), and by what they do, in the words of the line and of its topic ("musica", "descargar"); how much
// each counts is lib/parecidos.js's. Only what whoever asks can use here, as the menu offers it: a topic for their role,
// or a command anyone uses in part (EN_PARTE_PARA_TODOS); no plugin that asks for a role they lack; and in a group,
// nothing its switches stop, nothing that needs Claudia to be admin when she isn't, nothing blocked there (.bladd). In
// private the group's commands come out too: it's where people ask how they're used.
export function comandosParecidos(texto, { usedPrefix = ".", isGroup = false, datosChat = null, isBotAdmin = true, isOwner = false, isAdmin = false, isMod = false, bloqueados = new Set(), plugins = cargados.plugins, cuantos = MENU.PARECIDOS } = {}) {
  const entradas = entradasDelMenu(usedPrefix);
  const lineaDe = indiceDeLineas(entradas, plugins);
  const nombres = new Map(entradas.map((e) => [e, new Set([e.cmd])]));
  for (const p of Object.values(plugins || {})) for (const cmd of Array.isArray(p?.cmd) ? p.cmd : []) nombres.get(lineaDe(cmd))?.add(cmd);
  const candidatos = entradas.map((e) => {
    const { comando, descripcion } = leerLinea(e.linea);
    const tema = [e.seccion.clave, ...(e.seccion.alias || []), e.seccion.titulo].join(" ");
    // What a command does weighs more than the examples of how it's written (".ofrecerchanga 50 Descargar el camión")
    // and than its topic's name and aliases, which every line of the topic shares.
    const textos = [
      { palabras: palabrasDe(descripcion), peso: 1 },
      { palabras: palabrasDe(comando.split(/\s+/).slice(1).join(" ")), peso: 0.6 },
      { palabras: palabrasDe(tema), peso: 0.6 },
    ];
    return { e, nombres: [...nombres.get(e)], textos };
  });
  const quien = { isOwner, isAdmin, isMod };
  const usable = ({ e }) => {
    const duenos = duenosDe(e.cmd, plugins);
    if (!duenos.length || duenos.every((p) => leFaltaRol(p, quien))) return false;
    if (!puedeVer(e.seccion, quien) && !EN_PARTE_PARA_TODOS.has(e.cmd)) return false;
    return !isGroup || (!bloqueados.has(e.cmd) && puedeCorrerAca(e.cmd, { isGroup, datosChat, isBotAdmin, plugins }));
  };
  return ordenarPorParecido(texto, candidatos)
    .map((r) => r.candidato)
    .filter(usable)
    .slice(0, cuantos)
    .map((c) => c.e.linea);
}

// The topic whose key or alias looks most like what was typed ("juego" or "jeugos" for juegos, "descargar" for
// descargas), as a command's name would (parecidoDeNombre), among the ones whoever asks sees and the group offers; null
// when none is close.
function temaParecido(pedido, contexto, usedPrefix) {
  // Its first letters, as a search reads them (lib/parecidos.js): a pasted text compared whole held the bot up.
  const tecleado = String(pedido || "").slice(0, CONSULTA.LETRAS).replace(/\s+/g, "");
  let mejor = null;
  let puntos = 0;
  for (const s of seccionesDelMenu(usedPrefix)) {
    if (s.clave === "menus" || !puedeVer(s, contexto) || !seOfrece(s, contexto, usedPrefix)) continue;
    for (const nombre of [s.clave, ...s.alias]) {
      const parecido = parecidoDeNombre(tecleado, nombre);
      if (parecido > puntos) [mejor, puntos] = [s, parecido];
    }
  }
  return puntos >= 0.75 ? mejor : null;
}

// What .buscarcomando answers: the lines most like what was asked, or that none is; with nothing asked, how it's used.
// A topic's name ("juegos", "casino") is in too many lines to find any one of them, and it's the topic that's wanted:
// the one like it is pointed to, when whoever asks gets to see it here. The context is comandosParecidos's.
export function textoBuscarComando(texto, contexto = {}) {
  const p = contexto.usedPrefix || ".";
  const pedido = String(texto || "").trim();
  if (!pedido) return `🔎 Decime qué buscás: ${p}buscarcomando sticker, o el nombre de un comando aunque no sepas bien cómo se escribe.`;
  const dicho = pedido.slice(0, 30);
  const lineas = comandosParecidos(pedido, contexto);
  const tema = temaParecido(pedido, { ...contexto, plugins: contexto.plugins || cargados.plugins }, p);
  const alTema = tema && `${tema.emoji} ${p}menu ${tema.clave}`;
  if (!lineas.length) return alTema ? `🔎 Para «${dicho}» hay un tema en el menú: ${alTema}` : `🤔 No encontré ningún comando parecido a «${dicho}». Probá con otra palabra, o mirá ${p}menu.`;
  return [`🔎 *Lo más parecido a «${dicho}»*`, ...lineas, ...(alTema ? [`📂 También hay un tema: ${alTema}`] : []), SEPARADOR, `${p}menu para ver los temas`].join("\n");
}

// ---------- the replies ----------

const normalizar = (t) =>
  String(t || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .replace(/^[+.]+/, "");

const TODO = new Set(["todo", "todos", "completo", "all"]);

// The topic someone asked for, by its key or an alias: lowercase, accents and a leading "+" or "." don't matter.
export function buscarTema(pedido, secciones = seccionesDelMenu()) {
  const t = normalizar(pedido);
  if (!t) return null;
  return secciones.find((s) => normalizar(s.clave) === t || s.alias.some((a) => normalizar(a) === t)) || null;
}

const textoSeccion = (seccion) => [`${seccion.emoji} *${seccion.titulo}*`, seccion.nota, ...lineasDe(seccion)].filter(Boolean).join("\n");

const cabecera = (nombre) => `👋 *Hola${nombre ? `, ${nombre}` : ""}* — soy Claudia (${[configuracion.botVersion, `${getTotalUsers()} usuarios`].filter(Boolean).join(" · ")})`;

function filasDeTemas(temas) {
  const filas = [];
  for (let i = 0; i < temas.length; i += MENU.TEMAS_POR_FILA) {
    filas.push(
      temas
        .slice(i, i + MENU.TEMAS_POR_FILA)
        .map((s) => `${s.emoji} ${s.clave}`)
        .join(" · "),
    );
  }
  return filas;
}

// .menu: who, what's used most, the topics this person can see and the other menus, on one screen.
function indice({ secciones, usedPrefix, nombre, contexto, ranking }) {
  const temas = secciones.filter((s) => s.clave !== "menus" && puedeVer(s, contexto) && seOfrece(s, contexto, usedPrefix));
  const lineas = [cabecera(nombre), "", `⭐ *${TITULO_RANKING[ranking.fuente]}*`, ...ranking.lineas];
  if (configuracion.geminiApiKey && contexto.datosChat?.charla !== 0) lineas.push(`💬 Y a mí hablame nombrándome: "claudia, …"`);
  if (contexto.isGroup && !contexto.isBotAdmin) lineas.push("⚠️ Acá no soy admin: muchos comandos no andan hasta que me hagan admin del grupo.");
  lineas.push("", `📂 *Temas* — escribí ${usedPrefix}menu y el tema:`, ...filasDeTemas(temas), "", `📜 *Todo junto:* ${usedPrefix}menu todo`);
  // The other menus that work here: .menuventas only in groups.
  const menus = secciones.find((s) => s.clave === "menus");
  const otros = entradasDelMenu(usedPrefix, [menus])
    .map((e) => e.cmd)
    .filter((cmd) => puedeCorrerAca(cmd, contexto));
  if (otros.length) lineas.push(`🗂️ *Otros menús:* ${otros.map((cmd) => `${usedPrefix}${cmd}`).join(" · ")}`);
  return lineas.join("\n");
}

// What .menu answers: the index with nothing after it, one topic, or everything with "todo". None of them offers a
// topic the group's switches stop. The 🔒 marks go on any of them. "bloqueados" are the commands blocked in this group
// (empty outside blacklist mode). A word that isn't a topic gets the topic and the commands like it (temaParecido,
// comandosParecidos), and with neither, the topics.
export function textoMenu({ pedido = "", usedPrefix = ".", nombre = "", chatId = null, isGroup = false, datosChat = null, isBotAdmin = true, isMod = false, isAdmin = false, isOwner = false, bloqueados = new Set(), plugins = cargados.plugins, ahora = new Date() } = {}) {
  const secciones = seccionesDelMenu(usedPrefix);
  const contexto = { isGroup, datosChat, isBotAdmin, isMod, isOwner, plugins };
  const tema = String(pedido || "").trim().split(/\s+/)[0];
  const visibles = secciones.filter((s) => puedeVer(s, contexto) && seOfrece(s, contexto, usedPrefix));
  const pie = `${SEPARADOR}\n${usedPrefix}menu para volver · ${usedPrefix}menu todo para verlo todo`;
  let texto;

  if (!normalizar(tema)) {
    const ranking = lineasMasUsadas({ usedPrefix, chatId, isGroup, datosChat, isBotAdmin, bloqueados, plugins, ahora });
    texto = indice({ secciones, usedPrefix, nombre, contexto, ranking });
  } else if (TODO.has(normalizar(tema))) {
    texto = [cabecera(nombre), ...visibles.map(textoSeccion)].join(`\n${SEPARADOR}\n`);
  } else {
    const seccion = buscarTema(tema, secciones);
    if (!seccion) {
      const parecido = temaParecido(pedido, contexto, usedPrefix);
      const parecidos = comandosParecidos(pedido, { usedPrefix, isGroup, datosChat, isBotAdmin, isOwner, isAdmin, isMod, bloqueados, plugins });
      const temas = visibles.filter((s) => s.clave !== "menus");
      if (parecido || parecidos.length) {
        const buscabas = parecido ? ` ¿Buscabas ${parecido.emoji} ${usedPrefix}menu ${parecido.clave}?` : "";
        texto = [`🔎 No tengo el tema *${String(pedido).trim().slice(0, 30)}*.${buscabas}`, ...(parecidos.length ? ["Estos comandos se le parecen:", ...parecidos] : []), pie].join("\n");
      } else {
        texto = `🤔 No tengo el tema *${tema.slice(0, 30)}*. Los temas son:\n${filasDeTemas(temas).join("\n")}\n\n${usedPrefix}menu todo para verlo todo.`;
      }
    } else if (!puedeVer(seccion, contexto)) {
      texto = seccion.para === "owner" ? "🥷 Ese tema es solo del owner del bot." : "🛡️ Ese tema es para admins y moderadores del grupo.";
    } else if (!seOfrece(seccion, contexto, usedPrefix)) {
      texto = textoApagado(seccion, contexto, usedPrefix);
    } else {
      texto = `${textoSeccion(seccion)}\n${pie}`;
    }
  }
  // The games switched off one by one in this group (.juego) get their mark too; in private there are none.
  return marcarBloqueados(texto, usedPrefix, bloqueados, isGroup ? comandosApagados(datosChat) : new Set());
}
