# Comandos de Claudia

_Generado con `npm run comandos` desde el renglón que trae cada plugin (`plugin.menu`), `lib/menu.js` y `lib/menu-ventas.js`: no se edita a mano, y un test (`test/guia-comandos.test.mjs`) avisa si quedó viejo._

Los comandos van con un punto adelante (`.menu`), pegado o con un espacio (`. menu`), y con o sin tildes (`.menú`); también andan `/` y `@`. En un grupo, `.menu` muestra lo más usado ahí y los temas; `.menu <tema>` abre uno y `.menu todo` los trae todos. Con una palabra que no es un tema, `.menu` busca los comandos parecidos, como `.buscarcomando <palabra>`: por el nombre, aunque esté mal escrito, o por lo que hacen; y a un comando que no existe, Claudia le contesta con los más parecidos. No se ofrece lo que el grupo tiene apagado (`.juegos`, `.casino`, `.monedas`, o un juego solo con `.juego`), lo que necesita que Claudia sea admin cuando no lo es, ni lo que el rol de quien pregunta no puede usar. En la charla, Claudia también explica sus comandos si se le pregunta.

## Temas

| Tema | Para quién |
|---|---|
| [🗳️ Temáticas y ranking](#tematicas) | para todos |
| [🪙 UruCoins](#coins) | para todos |
| [🎰 Casino y apuestas](#casino) | para todos |
| [🎧 Descargas](#descargas) | para todos |
| [🤖 Hablar con la IA](#ia) | para todos |
| [🔄 Stickers y convertidores](#convertidores) | para todos |
| [🖼️ Canvas con fotos](#canvas) | para todos |
| [🎮 Juegos](#juegos) | para todos |
| [💞 Pareja y casamiento](#pareja) | para todos |
| [👨‍👩‍👧 Familia](#familia) | para todos |
| [🎚️ Efectos de audio](#audio) | para todos |
| [🙏 Biblia](#biblia) | para todos |
| [✨ Extras](#extras) | para todos |
| [🛡️ Admins y moderadores](#admins) | para moderadores y admins |
| [⚙️ Configuración](#config) | para moderadores y admins |
| [🥷 Solo el owner](#owner) | solo para el owner del bot |
| [📂 Otros menús](#menus) | para todos |
| [🏷️ Modo compraventa](#compraventa) | para todos, con `.menuventas` |

<a id="tematicas"></a>
## 🗳️ Temáticas y ranking

_Para todos. Se abre con `.menu temáticas`, `.menu ranking`, `.menu grupo`._

| Comando | Qué hace |
|---|---|
| `#quejadelunes` 😤 | Registra tu queja de la semana. |
| `#historiasrandom` 🎲 | Registra una historia random. |
| `#recomendado` ⭐ | Registra una recomendación. |
| `.quejas` 😤 | Lista de quejas de la semana. |
| `.historias` 🎲 | Lista de historias random de la semana. |
| `.recomendados` ⭐ | Lista de recomendaciones de la semana. |
| `.ranking` 🏆 | Ranking del mes por reacciones. Con nombres o numeros al final, cada uno por su nombre de WhatsApp o por su número. |

<a id="coins"></a>
## 🪙 UruCoins

_Para todos. Se abre con `.menu coins`, `.menu urucoins`, `.menu monedas`, `.menu economia`, `.menu saldo`, `.menu tienda`, `.menu laburos`, `.menu laburo`, `.menu empresas`, `.menu patron`, `.menu banco`, `.menu prestamos`, `.menu bolsa`, `.menu trabajo`._

> _Se ganan reaccionando (+1) y cuando te reaccionan (+2), ganando juegos (+10; hasta 20 premios por día en cada uno y 5 en el ahorcado), con las temáticas (+5, hasta 3 entradas por semana en cada una; la más votada de cada una, +25), ganando el ranking del mes (+50) y poniendo música con .play (+10, hasta 5 temas por día)._
> _También con la racha (+3 a +10), el sueldo de .cobrar, al subir de rango y, donde las prendieron, con la pregunta del día (+3) y la trivia relámpago (+15), y al volver a escribir después de un aviso de .inactivos (+10, una vez cada 30 días)._

| Comando | Qué hace |
|---|---|
| `.bal [@mención]` 🪙 | Tu saldo de UruCoins, o el de otra persona; .baltop, los más ricos del grupo (con nombres o numeros al final, por nombre de WhatsApp o por número). |
| `.regalar @mención 20` 🎁 | Le pasás coins a alguien (también .dar, .transferir y .pay). |
| `.tienda` 🛒 | Por góndolas (.tienda bienes, estatus, pueblo, servicios o juego): escudo, racha doble, voto doble, pase rápido (la mitad de espera en la música) y apodo; la reacción firma (te reacciono con tu emoji), la insignia (arranco cada respuesta a vos con tu símbolo) y la entrada triunfal (te recibo con tu frase); el aviso o el chisme en El Eco, la estatua en la plaza; el informante, el abogado y el guardaespaldas; casa, auto y mascota con nombre. Se compran con .comprar escudo, y .inventario [@mención] muestra lo tuyo o lo de otra persona. .playya y .videoya saltan la espera de la música por 15, que se devuelven si la descarga falla. |
| `.avisos` 📢 | Los avisos y chismes pagos que salen el domingo en El Eco; un admin saca uno con .vetar &lt;número&gt;, y se le devuelve la plata a quien lo pagó. |
| `.laburos` 💼 | Los 25 oficios por rubro y cuánto paga hoy cada uno; .laburos campo (o ruta, barrio, noche, oficina, vocacion) cuenta los de un rubro y la empresa que funda cada uno. .laburo &lt;oficio&gt; agarra uno, .cobrar cobra el sueldo del día y .renunciar lo deja; lo que aprendiste en cada oficio queda guardado para cuando vuelvas. Con el pueblo prendido, algunos cobros vienen con una escena del oficio: se contesta con el número (o .elegir 2), y lo que elegís paga más o menos y te hace fama, y un apodo. |
| `.empresa [@mención]` 🏭 | El tablero de tu empresa, o el de otra persona: con nivel 10 de tu oficio fundás la suya con .fundar &lt;nombre&gt; (cada oficio tiene la suya, menos el político; .fundar solo te dice cuál). .bienes muestra qué comprar (.comprar semi), .service arregla lo gastado, .caja depositar 100 y .caja retirar 100 mueven la plata, .puestos explica a quién contratar y .empresas lista las del grupo. |
| `.contratar @mención camionero 40` 🤝 | El patrón ofrece un puesto y un sueldo por día: la otra persona firma con .firmar, regatea con .contraoferta 50 o la baja con .rechazaroferta (.ofertas muestra las que hay). Cada puesto es un oficio: al firmar pasa a ser el suyo y sube de nivel en eso, y rinde más quien viene del oficio (+15 %) o de uno afín (+5 %). Su .cobrar pasa a pagarlo la caja de la empresa, y su jornada le factura. .contratar claudia camionero trae un empleado mío, más caro y que rinde menos; .sueldo muestra lo que paga cada patrón y .sueldo @mención 60 cambia un sueldo (bajarlo lo firma el empleado, que con .sueldo 60 pide aumento); .despedir @mención paga indemnización, y .renunciar deja el puesto. |
| `.gente` 👥 | La bolsa de trabajo: la gente del grupo con su oficio y nivel, y si busca laburo, está libre, labura (y dónde) o es patrón. .disponible [lo que buscás] te anota como que buscás laburo (los patrones te ven en .puestos y .empresas, con el .contratar listo para copiar y lo que rendís en cada puesto; te digo en qué empresas rinde más tu oficio y te aviso de las changas de un día) y .nodisponible te saca. |
| `.ofrecerchanga 50 Descargar el camión` 🧰 | Para patrones: una changa de un día, que paga la caja de la empresa (con bolsillo después de la paga, la pagás vos), de 10 a 100. La agarra el primero que conteste .agarrar y cobra en el momento; si nadie la agarra en 8 horas, la plata vuelve. |
| `.changa` 🧰 | La changa abierta del grupo: un laburo que necesita equipo. Se anotan con .anotarme o reaccionando al mensaje; si se junta la gente en 30 minutos cobran todos, y si no, nadie. .changa 3 50 Mudanza de la abuela publica una pagándola de tu bolsillo (3 personas, 50 a cada una), y un admin prende las que publico yo cada tanto con .changas on. |
| `.espias` 🕵️ | La misión secreta: el que quiera jugar me escribe por privado .espia y le doy un emoji secreto. Cada tanto aviso en el grupo que llegó un sobre para un emoji: a su dueño le mando la misión por privado, con el horario, y es lograr que alguien del grupo diga una palabra antes de cierta hora, sin decírsela. Si sospechan quién es, .denunciar @mención: acertar paga y errar cuesta. Un admin la prende con .espias on. |
| `.encargos` 🚨 | El encargo urgente: cada tanto etiqueto a alguien que esté charlando y le tiro un encargo de su oficio, con una hora de plazo y 2 o 3 caminos, cada uno con su chance y su premio; elige con el número o con .ruta 2, y si no elige va por el peor. Mientras corre, los demás pueden apostar a que llega o no (.apuesto si 50, .apuesto no 50), darle una mano (.ayudo 30 le sube la chance) o complicársela (.saboteo 30 se la baja, y si se descubre toca multa). Un admin los prende con .encargos on. |
| `.pueblo` 🏘️ | El pueblo del grupo: un mundo común donde los oficios, las empresas, las changas, los encargos, los espías y la timba se afectan entre sí. Tiene prosperidad, seguridad, humor, clima, intendente (lo elige el grupo una vez por mes, .elecciones; .intendente dice quién es, y él fija el impuesto con .impuesto 12) y personajes que se acuerdan de todo; cada tanto pasa algo grande (temporal, fiesta, paro…), y los domingos sale El Eco del pueblo con tapa (.eco). Un admin lo prende con .pueblo on y le pone nombre con .pueblo nombre &lt;nombre&gt;. |
| `.elecciones` 🗳️ | Las elecciones del pueblo: una vez por mes eligen intendente. Arranca el 1 con la campaña (3 días): los políticos de nivel 3 o más se anotan con .candidato y una frase (.candidato baja para bajarse). Después se vota 2 días, secreto, por privado: me escribís .votar y te paso la boleta (votan los que tienen oficio y cobraron alguna vez). El escrutinio sale en el grupo y en El Eco; si nadie se presenta, sigue el del pueblo. Reelección una sola vez seguida, y la gestión del que va por la reelección le suma o le resta unos votos. Coimas: .prometer @mención 50 (si te las prometen, .denunciarcoima). Y .juiciopolitico junta firmas para voltear al intendente antes de tiempo. El dueño del bot las apura un paso por vez con .elecciones forzar (abre la campaña, cierra las listas o cuenta). |
| `.eco` 📰 | El Eco, el diario del pueblo: los domingos a la noche sale aparte de la recap, con tapa dibujada y los titulares de la semana (quién fundó empresa, quién se fundió en la timba, espías descubiertos, encargos épicos, apodos nuevos, eventos, el intendente). .eco muestra cómo viene la tapa de esta semana y los titulares del último número; un admin lo apaga con .eco off y lo prende con .eco on. Por privado, .eco te manda el último número de cada pueblo donde estás. |
| `.servicio` 🔧 | Los servicios entre vecinos, en los grupos con pueblo: si se te rompe algo de la empresa o volvés lastimado de un encargo, te ofrezco a la gente del grupo con el oficio (mecánico, enfermero…), con su nivel, apodo y reseñas, y al del pueblo. Elegís con .servicio 2, el elegido pide precio con .cobro 80 (o .cobro no), y vos .trato (trato hecho) o .regateo 60; después, .reseña 1 a 5. |
| `.banco` 🏦 | El Banco Central del Pueblo, en los grupos con pueblo: la tasa anual (se mueve sola con la inflación, la prosperidad y los eventos del pueblo; el intendente la aprieta con .tasa baja o .tasa sube), tus plazos fijos, tus deudas y tu calificación. .plazofijo 500 90 (a 30, 90 o 180 días: más plazo, más tasa; .romperplazo lo saca antes, sin intereses); .prestamo te dice cuánto te presto y .prestamo 500 4 (o .prestamo 500 4 caja, a la caja de tu empresa) lo pide en cuotas semanales que se descuentan solas; .pagar adelanta. |
| `.prestar @mención 200 10 14` 🤝 | Préstamo entre vecinos: le prestás 200 y te devuelve 10 % más a los 14 días. Firma con .firmarprestamo (o .rechazarprestamo) y lo cobro yo al vencer; .pagar @mención lo adelanta. El que no paga entra al clearing (.clearing) y sale en el diario, y al que no le paga al banco le embargan un bien y se remata en el grupo (.remate, .ofertar 300). |
| `.racha [@mención]` 🔥 | Tu racha diaria: 3 mensajes de dos palabras o más por día, y el premio sube con los días seguidos. |
| `.mitimba [@mención]` 🎲 | Cuánto apostaste en cada juego y cómo te fue; .timba, los que más apuestan en el grupo. |

<a id="casino"></a>
## 🎰 Casino y apuestas

_Para todos. Se abre con `.menu casino`, `.menu apuestas`, `.menu apostar`, `.menu loteria`, `.menu mercados`, `.menu poker`, `.menu holdem`._

> _.ruleta, .tragamonedas, .blackjack, .mines, .carrera y .poker, escritos solos, explican cómo se juega y cuánto pagan (el póker, si hay mesa abierta, la muestra; .poker ayuda explica igual). Se apuesta de 5 a 100 UruCoins, o hasta el 20 % de tu saldo si es más; en el póker la entrada es fija, de 50 a 100._

| Comando | Qué hace |
|---|---|
| `.ruleta 20 rojo` 🎡 | La primera apuesta abre la mesa; apuestan todos y la bola sale una vez para todas. |
| `.tragamonedas 20` 🍒 | Tres rodillos y cinco líneas de pago. |
| `.blackjack 20` 🃏 | Contra la banca: .pedir, .plantarse, .doblar, .dividir, .seguro o .rendirse. |
| `.mines 20 3` 💣 | Grilla con minas: .destapar B3 sube el multiplicador y .retirar cobra; con una mina perdés. |
| `.poker 100` 🃏 | Texas Hold'em entre los del grupo, de 2 a 6, con las cartas por privado (.cartas): el que abre la mesa la arranca con .poker empezar; en la mesa, .pcheck, .pcall, .praise 20, .allin y .pfold; .levantarme o .pleave te retira con tus fichas, y un admin cierra la mesa con .delpoker (cada uno recupera lo suyo); .poker ayuda, cómo se juega y qué jugada gana. |
| `.duelo @mención 20` ⚔️ | Uno contra uno, a dado, carta o pelea (.pelea @mención 20, con .golpe, .patada, .cubrirse y .curar); el otro responde .acepto o .rechazo. |
| `.carrera 20 3` 🏇 | La primera apuesta abre la carrera: cinco caballos, con cuotas que cambian en cada una. |
| `.loteria` 🎟️ | El pozo de la semana; .loteria 2 compra boletos (10 cada uno, hasta 5 por semana). Se sortea al empezar la semana. |
| `.apuestas` 📊 | Las apuestas disponibles: elegí una con .apuestas 7 y respondé a su tarjeta con .apostar Nacional 20. Los avisos de los partidos también se pueden responder. Cada tarjeta dice si es el resultado a los 90 minutos o quién clasifica. Unas tres horas antes del cierre vuelvo a mostrar cada apuesta, con su pozo. |
| `.apostar Nacional 20` 📊 | Respondiendo a la tarjeta de una apuesta: elegí equipo u opción y cantidad. Sin responder: .apostar 7 Nacional 20. Las cuotas cambian hasta el cierre y el cobro incluye lo apostado; el pozo se reparte entre quienes aciertan, según cuánto pusieron. Si nadie acierta, se devuelve todo. También siguen andando .jugar 7 Nacional 20, .mercados y .mercado 7. |
| `.partidos` ⚽ | Los partidos de la semana del Uruguayo, la Libertadores, la Sudamericana y la selección, con el número para abrirles apuestas; .partidos libertadores (o uruguayo, sudamericana, seleccion) muestra todos los de esa. |

<a id="descargas"></a>
## 🎧 Descargas

_Para todos. Se abre con `.menu descargas`, `.menu descarga`, `.menu musica`, `.menu videos`._

| Comando | Qué hace |
|---|---|
| `.audio <artista y título>` 🎵 | Reproduce música de YouTube. |
| `.playrdm` 🎲 | Reproduce una canción al azar, sin repetir hasta que salieron todas. |
| `.video <nombre>` 🎥 | Busca un video de YouTube. |
| `.imagen <texto>` 📷 | Busca una imagen en Google. |
| `.tt <link de un video de TikTok>` 📷 | Descarga el video. Con un usuario o el link de un perfil (.tt @usuario) manda ese perfil de TikTok al grupo; con @mención, el de esa persona si lo cargó con .misredes, y solo, el tuyo. |
| `.igdl <enlace de Instagram>` 📷 | Descarga la foto o el video. Con un usuario (.igdl @usuario), una @mención o solo, manda el perfil de Instagram, como .ig. |
| `.reintentar` 🔁 | Vuelve a intentar tu último .play o .video que no se pudo bajar. |

<a id="ia"></a>
## 🤖 Hablar con la IA

_Para todos. Se abre con `.menu ia`, `.menu inteligencia`._

> _O nombrame en el chat: "claudia, …"_

| Comando | Qué hace |
|---|---|
| `.ia <texto>` 🤖 | Pregunta a la IA (también .ai y .gemini). |

<a id="convertidores"></a>
## 🔄 Stickers y convertidores

_Para todos. Se abre con `.menu convertidores`, `.menu stickers`, `.menu sticker`, `.menu convertir`._

| Comando | Qué hace |
|---|---|
| `.s` 🃏 | Convierte una imagen o un video en sticker; si el video tiene sonido, el sticker también. |
| `.ttp <texto>` ✏️ | Convierte texto en sticker. |
| `.ttp2 <texto>` 🔖 | Convierte texto en sticker RGB. |
| `.emojimix <emoji>+<emoji>` 🧑‍🍳 | Mezcla dos emojis en un sticker: .emojimix 😎+🔥. |
| `.qr <texto o link>` 📱 | Lo convierte en un código QR (o respondé a un mensaje). |
| `.morse <texto>` 📡 | Lo pasa a código morse, y el morse a texto (o respondé a un mensaje). |
| `.wm pack\|autor` 🏷️ | Cambia el nombre del pack y el autor del sticker que respondés. |
| `.img` | Convierte un sticker en imagen; de uno animado, el primer cuadro. |
| `.stickerazar [tema]` 🎲 | Uno de los stickers que mandó el grupo, al azar o de un tema (risa, perro, enojo). |
| `.tts <texto>` 🔖 | Convierte texto a audio, con la voz de Claudia si está instalada (edge-tts); .tts -en para otro idioma. |
| `.tomp3` 🔖 | Convierte un video o nota de voz a audio MP3. |
| `.vn` 🎙️ | Convierte el audio o video que respondés en nota de voz. |
| `.res 500` 📐 | Cambia el tamaño de la imagen que respondés: .res 500 o .res 300x600. |
| `.tourl` 🔗 | Sube la imagen o el video que respondés a tmpfiles.org y devuelve el link (lo abre cualquiera que lo tenga). |

<a id="canvas"></a>
## 🖼️ Canvas con fotos

_Para todos. Se abre con `.menu canvas`, `.menu fotos`._

| Comando | Qué hace |
|---|---|
| `.gay @mención` 🌈 | Su foto de perfil con un filtro. También .trans, .bi, .simp, .licenciahot y .cárcel. |

<a id="juegos"></a>
## 🎮 Juegos

_Para todos. Se abre con `.menu juegos`, `.menu juego`._

| Comando | Qué hace |
|---|---|
| `.trivia` ❔ | Pregunta con cuatro opciones; respondé con la letra. |
| `.toptrivia` 🧠 | Ranking de la trivia: quiénes acertaron más este mes en el grupo, y con qué porcentaje (con nombres o numeros al final, por nombre de WhatsApp o por número). .toptrivia total, desde que se cuentan. |
| `.ahorcado` 💬 | Adivina la palabra en 8 intentos, letra por letra o entera con .ahorcador &lt;palabra&gt;. |
| `.acertijo` ❔ | Un acertijo, 30 segundos y 3 intentos cada uno; la respuesta vale con o sin artículo (pez o un pez). |
| `.ordenar` 🔠 | Ordená la palabra. |
| `.bandera` 🌍 | ¿De qué país es la bandera? Al terminar, también su capital. |
| `.ttt` 🕹️ | TaTeTi; .delttt borra la sala. |
| `.4enlinea` 🔴 | 4 en línea entre dos; se juega mandando el número de la columna. Con .4enlinea 100, por UruCoins. .rendirse abandona y .del4enlinea borra la mesa. |
| `.formarpareja` 👩‍❤️‍💋‍👨 | Forma pareja al azar entre dos participantes. |
| `.culpade` 🫵 | ¿De quién es la culpa? De alguien del grupo, al azar. |
| `.aura @mención` ✨ | Batalla de aura: si acepta (.aura si), el grupo vota con 🔵 o 🔴 y el que gana suma 1.000 de aura del mes. .aura sola muestra el ranking (con nombres o numeros al final, por nombre de WhatsApp o por número); .noaura te saca de las batallas y .siaura te vuelve a poner. |
| `.besar @mención` 💋 | Un beso para alguien del grupo. |
| `.siono <pregunta>` | ✅ o ❌. |
| `.topgays` 🌈 | Un top al azar del grupo. También .toplindos, .topotakus, .topsucios, .topparejas y otros. |
| `.love @mención` 💘 | Porcentajes en joda (.love, .gay2, .puto, .infiel y otros), de alguien mencionado o tuyos. |

<a id="pareja"></a>
## 💞 Pareja y casamiento

_Para todos. Se abre con `.menu pareja`, `.menu parejas`, `.menu casamiento`, `.menu novios`._

| Comando | Qué hace |
|---|---|
| `.pareja @mención` ❤‍🔥 | Pedile a alguien que sea tu pareja en el grupo. |
| `.aceptar @mención` ✅ | Acepta su petición de pareja. También respondiendo a esa petición con .aceptar. |
| `.rechazar @mención` ❌ | Rechaza su petición de pareja. También respondiendo a esa petición con .rechazar. |
| `.mipareja` 👩‍❤️‍💋‍👨 | Mira el estado de tu pareja actual. |
| `.casarse` 💍 | Pedile casamiento a tu pareja, que responde con .si o .no. |
| `.terminar` 😔 | Termina con tu pareja actual. |
| `.ex` 🔙 | Mira tus parejas anteriores. Con nombres o numeros al final, por nombre de WhatsApp o por número. |
| `.listaparejas` 💑 | Las parejas del grupo, las casadas primero. |

<a id="familia"></a>
## 👨‍👩‍👧 Familia

_Para todos. Se abre con `.menu familia`, `.menu familias`, `.menu parentesco`, `.menu parientes`, `.menu arbol`._

> _Los pedidos de adopción y de casamiento se responden con .si o .no._

| Comando | Qué hace |
|---|---|
| `.familia [@mención]` 🌳 | El árbol: padres, hijos, hermanos, abuelos, tíos, primos, suegros… Con nombres o numeros al final, por nombre de WhatsApp o por número. |
| `.parentesco @mención` 🧬 | Qué es esa persona tuya; con dos menciones, qué es una de la otra. |
| `.familias` 🏠 | Las familias del grupo, cada una con su árbol. Con nombres o numeros al final, por nombre de WhatsApp o por número. |
| `.adoptar @mención` 🍼 | Un matrimonio adopta a alguien, que responde con .si o .no. |
| `.apellido <apellido>` 📜 | El matrimonio elige apellido y los hijos lo heredan. |
| `.emancipar` 🧳 | Te vas de tu familia; .desheredar @mención saca a un hijo. |

<a id="audio"></a>
## 🎚️ Efectos de audio

_Para todos. Se abre con `.menu audio`, `.menu efectos`, `.menu audios`._

> _Respondé a un audio o nota de voz con el efecto._

| Comando | Qué hace |
|---|---|
| `.robot` 🤖 | Voz de robot. Y también .tupai .slow .smooth .bass .blown |
| `.deep` 🎚️ | Voz grave. Y también .earrape .fast .fat .nightcore .reverse |

<a id="biblia"></a>
## 🙏 Biblia

_Para todos. Se abre con `.menu biblia`, `.menu versiculo`._

> `Acá seguimos al señor` 🙇‍♂️

| Comando | Qué hace |
|---|---|
| `.versiculo [Libro cap:vers]` 📖 | Un versículo al azar, o el que pidas: .versiculo Levítico 18:22, Juan 3:16-17, Salmos 23 (el capítulo) o Proverbios (uno de ese libro). .salmo 23 es ese salmo; .salmos, uno al azar. |

<a id="extras"></a>
## ✨ Extras

_Para todos. Se abre con `.menu extras`, `.menu varios`, `.menu herramientas`._

| Comando | Qué hace |
|---|---|
| `.ping` 🏓 | ¿Está Claudia? Contesta Pong, lo que tarda WhatsApp en responderle y desde cuándo está prendida. |
| `.apps` 🐝 | Las apps de la colmena que tiene esta Claudia, si está en una: comandos que corren en el servidor de la colmena. En un grupo, un admin prende o apaga cada una con .apps &lt;app&gt; on\|off. |
| `.clima [ciudad]` 🌦️ | Clima de ahora y de mañana; sin ciudad, Montevideo. |
| `.satinf` 🛰️ | Video del satélite GOES-19 con las últimas 8 horas de la región, en infrarrojo; .satvis en luz visible (de día). Como sticker, .ssatinf y .ssatvis. |
| `.recordame <cuándo> <texto>` ⏰ | Ej: .recordame en 2h sacar la pizza · .recordatorios · .olvidar &lt;n&gt; |
| `.cumple 08/10/1997` 🎂 | Anotá tu cumple, con el año (también .setcumple); .cumple @mención muestra el de otro, y un admin se lo anota con .cumple @mención 08/10/1997. Con .cumples (o .cumpleaños) ves los del grupo y cuántos cumple cada uno, por nombre de WhatsApp y sin arrobar; con alias o numero al final, por apodo o por número. |
| `.agedist [n]` 📊 | Cómo se reparten las edades del grupo según los cumples anotados, en tramos de 5 años (o de n: .agedist 2) y por generación. También .distedad y .edades. |
| `.genero mujer` 🚻 | Hombre o mujer, para que Claudia te trate así y tu perfil lo diga; .genero borrar lo saca. Un admin se lo pone a otro con .genero @mención mujer. También .setgenero. |
| `.resumen [tiempo]` 📝 | Resumen con IA de lo que se habló: sin nada, los últimos 15 min; .resumen 2h o .resumen 30m, hasta 6 h. |
| `.recap` 📅 | Resumen de la semana en curso; el domingo a la noche sale solo, si el grupo no lo apagó. |
| `.perfil @mención` 👤 | Tu ficha en el grupo: rango y rol, antigüedad, coins, laburo, racha, ranking, duelos, pareja y familia, cumple, redes, reputación, publicaciones, ítems y apodo; con @mención, la de otra persona. |
| `.misredes instagram @usuario` 🔗 | Tus redes en tu perfil de este grupo (Instagram, X, TikTok, Threads, Bluesky, Mastodon, Discord…), por usuario o por link; .misredes las muestra, .misredes @mención las de otro y .misredes borrar instagram la saca. |
| `.tag #backend #node` 🔖 | Ponete tags en este grupo, hasta 10, para que te encuentren; .tag muestra los tuyos, .tag @mención los de otro y .tag borrar #node saca uno (.tag borrar todo, todos). Un admin se los pone a otros con .tag #backend @mención, de a varios también. |
| `.tags #backend #node` 🔖 | Quiénes del grupo tienen los dos tags; #backend o #frontend, alguno; #backend -#php, el primero sin el segundo. Van por nombre y sin arrobar; con --alias, por apodo; con --numero, por número; con --nametag (admins), arrobados. Sin nada, los tags que hay y cuánta gente tiene cada uno. |
| `.rango` 🎖️ | Tu rango por antigüedad y actividad; .rangos muestra la escalera y .toprangos, los de rango más alto del grupo con sus días y mensajes (con nombres o numeros al final, por nombre de WhatsApp o por número). |
| `.conteo` 🏆 | Los 10 que más hablan en el grupo y, abajo, los que más hablaron de los que ya no están: por apodo y sin arrobar; con nombres o numeros al final, por nombre de WhatsApp o por número. Si lo pide un admin o moderador sin nada más, arroba a los que están (con alias, no). |
| `.nota <algo>` 🧠 | Anotale a Claudia un dato o chiste del grupo (también .recordá que &lt;algo&gt;); .notas las lista y .notas borrar &lt;número&gt; saca una. |
| `.notas yo` 🧠 | Lo que Claudia anotó de vos charlando en este grupo, con hace cuánto; .notas olvidame lo borra todo y, con su número (olvidame 2), una sola cosa. |
| `.traducir <texto>` 🌐 | Lo traduce al castellano (o respondé a un mensaje). |
| `.rae <palabra>` 📚 | Definición de la RAE (ej: .rae mal de ojo). |
| `.horoscopo <signo>` 🔮 | Tu horóscopo del día. |
| `.afk <motivo>` 💤 | Avisás que vas a estar inactivo. |
| `.notagall` 🔕 | Los .tagall y .ht no te arroban en este grupo; .sitagall para volver. |
| `.antecedentes` 📋 | Tus advertencias en este grupo, con fecha, hora, motivo y quién te la dio. Con nombres o numeros al final, por nombre de WhatsApp o por número. |
| `.ig @usuario` 🤳 | Compartí tu Instagram con el grupo, con el link; con @mención, el de esa persona si lo cargó con .misredes, y solo, el tuyo. |
| `.x @usuario` 🐦 | Lo mismo con X; y .threads, .bluesky, .mastodon, .facebook, .youtube, .twitch, .spotify, .github, .steam, .linkedin y .telegram, cada uno con su red. |
| `.sortear <premio>` 🏆 | Sortea el premio entre los del grupo; .sortear3 &lt;premio&gt; saca 3 ganadores (hasta .sortear10, y alguien puede salir dos veces). |
| `.orsi` 🎙️ | Una respuesta al estilo Orsi. |
| `.reglas` 📋 | Reglas del grupo; .plantilla, el formato para publicar. |
| `.reportar` 🛑 | Respondé al mensaje que querés reportar a los admins. |
| `.redes` 🔗 | Las redes y links del grupo (Instagram, Discord, el canal…); .redes instagram muestra una sola. .links y .discord siguen andando. |
| `.link` 🔗 | El link de invitación del grupo (también .enlace). |
| `.antilink` 🔗 | Qué links se pueden mandar en el grupo, cuáles se borran y quién puede mandar cualquiera. |
| `.encuesta pregunta - opción - opción` 📊 | Arma una encuesta: la pregunta y de 2 a 12 opciones, separadas con guiones. |
| `.calc <cuenta>` 🧮 | Calculadora: + - x ÷, ^ para potencias, porcentajes (1500 + 10%, 20% de 1500) y paréntesis; los decimales van con punto. |
| `.serie [género]` 🎬 | Recomienda una serie (o una película, con .pelicula) del género que digas, o una cualquiera con random. |
| `.ss <url>` 🖥️ | Captura de pantalla de una página web. |
| `.r` 👁️ | Reenvía la foto o el video de ver una vez que respondés; los de otra persona, solo admins. |
| `.suicidarse` 💀 | Te expulsa del grupo a vos (sí, de verdad). |

<a id="admins"></a>
## 🛡️ Admins y moderadores

_Para moderadores y admins. Se abre con `.menu admins`, `.menu admin`, `.menu moderacion`, `.menu mods`, `.menu moderadores`._

| Comando | Qué hace |
|---|---|
| `.g` 🚪 | Abre o cierra el chat del grupo. |
| `.kick @mención` ❌ | Expulsa a un participante. También .k y .rifle |
| `.inactivos [días]` 💤 | Etiqueta a los que no escriben hace 15 días (o los que digas, de 7 a 365) y les da 3 para volver. |
| `.k inactivos` ☠️ | Solo admins: saca a los avisados que siguieron callados. Primero te dice por privado quiénes, y con tu confirmación saca solo a esos. |
| `.p @mención` 🎫 | Dar admin al participante. |
| `.d @mención` 🎫 | Quitar admin al participante. |
| `.del` 🗑️ | Elimina un mensaje. |
| `.pin [24h\|7d\|30d]` 📌 | Respondiendo a un mensaje, lo fija para todos (7 días si no decís). .unpin lo saca. |
| `.tagall` 👈 | Mención a todos, menos a quienes usaron .notagall. Con -f (solo admins) les llega igual. |
| `.tagall2` 👈 | Envía el tagall pero x10 veces seguidas. |
| `.ht` 👈 | Mención oculta a todos, menos a quienes usaron .notagall. |
| `.ht2` 👈 | Igual que ".ht" pero x10 veces seguidas. |
| `.silenciar @mención` 🔇 | Silencia un participante. También .mute |
| `.desilenciar @mención` 🔇 | Desilencia un participante. También .unmute |
| `.advertir @mención <motivo>` 🤚 | Advertir a un participante. Un admin o el dueño del bot se puede advertir a sí mismo, con la misma regla: a la tercera, afuera. |
| `.unwarn @mención` 🤚 | Quitar advertencia a un participante. Un admin se saca las que se puso él; el creador del grupo y el dueño del bot, cualquiera de las suyas. |
| `.listaadv` 📋 | Quiénes tienen advertencias en el grupo y cuántas lleva cada uno, sin arrobar, por nombre de WhatsApp; con alias o numero al final, por apodo o por número. |
| `.antecedentes @mención` 📋 | Las últimas 30 advertencias de alguien acá: fecha y hora, motivo, quién la dio y cuáles siguen vigentes. Con nombres o numeros al final, por nombre de WhatsApp o por número. |
| `.clearantecedentes @mención` 🧹 | Solo admins: borra los antecedentes de alguien y sus advertencias vigentes. |
| `.unbanuser @mención` ☑️ | Solo admins: le levanta el ban del bot (vale en todos los grupos) y le devuelve la música si se quedó sin ella por pedirla muchas veces. |
| `.setpp` 📸 | Cambia la foto del grupo; .removepp la saca. |
| `.setname <nombre>` ✏️ | Cambia el nombre del grupo. |
| `.getpp` 📸 | Obtiene la foto de perfil actual del grupo. |
| `.gpu` 📸 | Obtiene la foto de perfil de un participante. |
| `.id @mención` 🆔 | Número, nombre y LID de alguien del grupo, y el id del chat. |
| `.llamar @mención` 🤚 | Menciona 10 veces a un usuario; .cancelar lo corta. |
| `.rl` ♻️ | Restaurar enlace del grupo. |
| `.ap` ☑️ | Aprueba los pedidos pendientes para entrar, de a uno; .ap 5 aprueba solo los primeros 5, y .pendientes los lista. |
| `.ruletadelban` ☠️ | Elimina un participante al azar. |
| `.config` ⚙️ | Ver la configuración actual del bot en el grupo |
| `.adminbot @mención` 🛡️ | Admin del bot solo en este grupo: configura, economía, juegos y modera. Con "quitar" se saca. |
| `.moderador @mención` 🧹 | Moderador del bot en este grupo: advertir, silenciar, expulsar, fijar, borrar mensajes, inactivos, antecedentes de otros, tagall y ht. Con "quitar" se saca. |
| `.roles` 📋 | Quiénes tienen rol del bot en este grupo. |
| `.backupgrupo` 🗄️ | Solo quien creó el grupo (si ya no está, cualquiera de sus admins): te manda por privado un archivo con todo lo que el bot guarda de este grupo, y nada de ningún otro. Por privado, uno por cada grupo tuyo. Con .backupgrupo semanal on te lo manda solo todas las semanas, y con off deja de hacerlo. |
| `.restaurargrupo` ♻️ | De quien puede pedir el backup, y por privado: respondiendo con esto al archivo de .backupgrupo, te dice qué trae y, con .restaurargrupo confirmar, deja todo lo del grupo como estaba ese día. Con .restaurargrupo en lo carga en otro grupo tuyo, al que pasa lo que se muda de un grupo a otro. Antes te manda un backup de cómo está ahora el grupo en el que lo carga. |
| `.horariogrupo 8:00-22:00` 🌙 | Cierra el grupo fuera de ese horario y lo abre solo. "off" lo saca. |
| `.reglas set <texto>` 📋 | Carga las reglas del grupo; se mandan al que entra. .plantilla set &lt;texto&gt; hace lo mismo con el formato. |
| `.redes instagram <link>` 🔗 | Solo admins: carga una red del grupo (instagram, facebook, x, tiktok, youtube, twitch, spotify, discord, telegram, canal, grupo, web); .redes borrar instagram la saca. |
| `.calificaciones @mención` ⭐ | Lista numerada; con "borrar N" o "editar N 4 comentario" corregís una maliciosa. |
| `.cumple @mención 08/10/1997` 🎂 | Solo admins: anota o corrige el cumple de alguien, con el año. Respondiendo un mensaje suyo, .setcumple 08/10/1997. |
| `.delcumple @mención` 🗑️ | Solo admins: borra el cumple de alguien. Con su número (+598 99 123 456), el de quien ya no está. |
| `.actividad` 📊 | Cuánto se habla en el grupo y a qué hora, de los últimos 7 días. |
| `.enviados` 🤖 | Solo admins: cuánto mandé yo en este grupo en los últimos 7 días, por día, hora y tipo. |
| `.usos` 📈 | Qué comandos se usan más en el grupo, en los últimos 30 días. |
| `.consumo` 🧮 | Solo admins: cuánto costó la IA del bot en los últimos 30 días, por modelo y con lo que daría el mes; .consumo 7 para otro período. |
| `.estado` 🤖 | Estado del bot: conexión, IA, descargas, backups, batería. |
| `.salud` 🩺 | Qué tan estable vengo y qué tan en riesgo está mi número, cada cosa de 0 a 100. |
| `.bat` 🔋 | Solo admins: batería del teléfono o la tablet donde corre el bot (necesita Termux:API). |
| `.economia [días]` 🪙 | Panel de UruCoins: circulación, entradas y salidas por rubro. |
| `.evento <título> \| <opciones> \| <cierre>` 📊 | Solo admins: abre un mercado de apuestas. Ej: .evento Peñarol vs Nacional \| Peñarol \| Empate \| Nacional \| 20:30. Para un partido de .partidos: .evento partido 12 (el resultado a los 90 minutos) o .evento partido 12 pasa (quién pasa de fase), y el resultado lo cargo yo. |
| `.resolver 7 Nacional` 📊 | Solo admins: carga el resultado de un mercado en el que no apostaste; con "anulado", devuelve todo. |
| `.ln @mención <motivo>` 🚫 | Lista negra del grupo: no puede entrar acá (a admins no). .ln 3 &lt;motivo&gt; le cambia el motivo al 3 de .vln. |
| `.ln2 @mención` ☑️ | Sacar de la lista negra del grupo (o .ln2 y su número en .vln). |
| `.vln` 📋 | Ver la lista negra del grupo. Con nombres o numeros al final, por nombre de WhatsApp o por número. |
| `.admins <mensaje>` 🪧 | Llama a los admins con un mensaje. |
| `.say <texto>` 🗣️ | El bot lo repite como propio. |
| `.fr @mención <texto>` 💬 | Manda un mensaje citando uno inventado de esa persona; parece real, por eso es de moderadores. |
| `.sacarsticker` 🃏 | Solo admins: respondiendo a un sticker, Claudia no lo manda más en el grupo. |
| `.infosticker` 🔍 | Solo admins: respondiendo a un sticker, qué vio y qué escuchó Claudia en él, y cuántas veces lo mandaron en el grupo. |
| `.ad` 🔽 | Te sacás a vos mismo el admin de WhatsApp. |

<a id="config"></a>
## ⚙️ Configuración

_Para moderadores y admins. Se abre con `.menu config`, `.menu configuracion`, `.menu ajustes`._

> _Las de on|off se prenden con on y se apagan con off: .charla on, .charla off. Sin nada, se invierten; .claudia, .antilink, .juego, .iniciativa, .diario, .voz, .horariojuegos y .modo, solos, muestran cómo están. .config muestra cómo está cada una._

| Comando | Qué hace |
|---|---|
| `.claudia on\|off` 💤 | Solo los admins del grupo y el dueño: con off apaga el bot del todo en el grupo, sin leer, contestar ni moderar (la lista negra no saca a nadie), hasta .claudia on, que saca a quien haya entrado de la lista negra. Mientras tanto solo andan .claudia, .estado y .enviados. Con .claudia mensajes off queda silenciosa en el grupo: lee y guarda todo, pero no manda nada, no modera ni corre comandos, hasta .claudia mensajes on. Prender y apagar sus mensajes es solo del dueño del bot; con mensajes = "off" en config.toml todos los grupos nacen silenciosos. |
| `.modoadmin on\|off` 🛡️ | Bot únicamente para admins y moderadores, menos .notagall, .sitagall, .noaura y .siaura. |
| `.antigrupos on\|off` 🔗 | Elimina links de otros grupos de WhatsApp y saca del grupo a quien los manda. |
| `.anticanales on\|off` 🔗 | Elimina links de canales de WhatsApp. |
| `.antilink on\|off` 🔗 | Elimina cualquier link que no esté permitido, de quien no es admin ni moderador. .antilink permitir youtube.com deja pasar los links de un sitio, o de una página (instagram.com/mitienda), con cualquier filtro prendido; con @mención, esa persona puede mandar cualquiera, también de otros grupos. .antilink prohibir spam.com los elimina siempre, y .antilink quitar los saca de las listas. Viene apagado, y sin nada dice cómo está todo. |
| `.antitiktok on\|off` 🔗 | Elimina links de TikTok. |
| `.antiinstagram on\|off` 🔗 | Elimina links de Instagram. |
| `.antitelegram on\|off` 🔗 | Elimina links de Telegram. |
| `.antiubicacion on\|off` 📍 | Borra la ubicación en tiempo real que comparte quien no es admin ni moderador. |
| `.antivistaunica / .avu on\|off` 👁️ | Borra las fotos, los videos y los audios de ver una vez que manda quien no es admin ni moderador. |
| `.antistickersonido on\|off` 🔇 | Borra los stickers con sonido que manda quien no es admin ni moderador (los mudos, no) y hace que los de Claudia salgan mudos. |
| `.antiflood on\|off` 🌊 | A quien manda 8 mensajes en 10 segundos sin ser admin ni moderador le pide que afloje y, si sigue, le pone una advertencia (a la tercera, afuera). No borra nada. |
| `.antiestados on\|off` 📵 | Avisa y expulsa a quien menciona al grupo en un estado (si Claudia es admin; a mods y admins no). |
| `.welcome on\|off` 👋 | Da la bienvenida a nuevos participantes. |
| `.detect on\|off` 👀 | Avisa cuando hay nuevos admins, o se hacen cambios en el grupo. |
| `.antieliminar on\|off` 🗑️ | Reenvía mensajes eliminados en el chat. |
| `.18 on\|off` 🔞 | Búsquedas +18 en .imagen. |
| `.juegos on\|off` 🎮 | Prende o apaga todos los juegos; con el nombre de uno, solo ese: .juegos mines off. |
| `.juego mines off` ⛔ | Apaga un solo juego en el grupo (o lo prende con on); sin nada, cómo está cada uno. |
| `.casino on\|off` 🎰 | El casino y las apuestas, aparte del resto de los juegos. |
| `.diversion on\|off` 🎈 | Los comandos para divertirse: parejas y familias, frases (.orsi, .say), horóscopo, versículos, las temáticas (#quejadelunes y sus listas) y el ranking del mes (.ranking y su anuncio). |
| `.convertidores on\|off` 🔄 | Los stickers y los convertidores: .s, .ttp, .emojimix, .img, .tts, .vn, .tomp3, .qr y los demás, y los efectos de audio. |
| `.respuestastickers on\|off` 🃏 | Que Claudia mande stickers sola (al contestar y cuando mira el grupo). |
| `.playcorto on\|off` 🎵 | Respuesta corta de .play y .video: si hay descargas antes que la tuya te digo cuántas, y después va la canción (o el video), sin la vista previa ni el mensaje del final. Viene apagada. |
| `.horariojuegos 20:00-23:00` 🕒 | El casino, el ta-te-ti y el 4 en línea solo en ese horario (por grupo); los mercados de apuestas, a cualquier hora, salvo con .horariojuegos mercados on. En ese horario, los juegos de preguntas no esperan aunque el grupo esté charlando. Con "off" se saca. |
| `.charla on\|off` 💬 | Charla automática de Claudia cuando la nombran. |
| `.iniciativa on\|off` 🙋 | Claudia participa sola de vez en cuando (reacciona o comenta). Sin nada, muestra cómo viene. |
| `.diario on\|off` 📔 | Claudia lleva un diario del grupo: pocas líneas por día de qué se habló, sin nombrar a nadie, guardadas 14 días. Sin nada, lo muestra (a cualquiera); con "borrar", lo borra entero. |
| `.voz on\|aveces\|siempre\|off` 🎙️ | Claudia contesta con nota de voz: on, cuando le hablan por nota de voz; aveces, eso y alguna respuesta corta de vez en cuando; siempre, todo lo que dice (las respuestas largas van por texto). Sin nada, muestra cómo viene. |
| `.vistazo [prueba]` 👀 | Claudia mira el grupo ya y te cuenta por privado qué decidió; con "prueba" no hace nada. |
| `.saludos on\|off` 👋 | Saludo automático cuando alguien dice hola. |
| `.saludocumple on\|off` 🎂 | Claudia saluda el día de su cumpleaños a quien lo anotó con .cumple. |
| `.monedas on\|off` 🪙 | Economía de UruCoins del grupo. |
| `.ascensos on\|off` 🎖️ | Avisos de ascenso de rango. |
| `.compraventa on\|off` 🏷️ | Publicar y buscar ventas (.vendo, #vendo, .catalogo, .avisame…) y calificar a quien te vendió (.calificar, .reputacion). Viene prendida; .modo amigos la apaga y .modo compraventa la prende. |
| `.tags on\|off` 🔖 | Los tags de .tag. Vienen prendidos; apagarlos no borra los que hay. Con .tags soloadmins on los ponen solo los admins, y con .tags sacarse off nadie más se saca los suyos. .tag #tag @mención se lo pone a esa persona (o a varias), .tag borrar #tag @mención se lo saca y .tags borrar #tag, a todo el grupo. |
| `.modo compraventa\|amigos` ⚙️ | Apaga o prende todo eso de una, según el tipo de grupo. |
| `.catalogoauto on\|off` 🛒 | En modo compraventa, el catálogo con los teléfonos sale solo cada 4 horas, de 11 a 21, si el grupo estuvo escribiendo. |
| `.mercadosauto on\|off` ⚽ | Los mercados que abro sola un día antes de cada partido de Peñarol o Nacional; vienen apagados. |
| `.reacciones on\|off` 💚 | El bot reacciona a mensajes. |
| `.preguntadeldia on\|off` 💬 | Pregunta del día para arrancar charla. |
| `.triviarelampago on\|off` ⚡ | Trivias sorpresa con premio. |
| `.recapsemanal on\|off` 📅 | Resumen automático los domingos. |
| `.mostrarcanal on\|off\|<número>\|cada <número>\|siempre` 📣 | Que en el grupo lo que contesto a un comando y las fotos, videos y documentos que mando lleven abajo el link del canal del bot, a lo sumo cuatro veces por día (a la mañana, al mediodía, a la tarde y a la noche), o salgan como reenviados desde él, con .canalreenviado; lo que charlo, no. Con un número, como .mostrarcanal 6, elegís cuántas veces por día; con .mostrarcanal cada 10, sale una vez cada diez comandos, en lo que les contesto; con .mostrarcanal siempre, sale en todo. Viene apagado, y sin nada dice cómo está. |
| `.canalreenviado on\|off` 📣 | Cómo se ve el canal del bot donde está .mostrarcanal: con on, lo que contesto a un comando y los archivos (audios incluidos) salen como reenviados desde el canal, con «Forwarded»; con off, como viene, su link abajo. De las dos formas, tan seguido como diga .mostrarcanal. |
| `.setcanaltag [texto]` 📣 | Lo que sale arriba de lo reenviado desde el canal en el grupo (donde está .canalreenviado on), en lugar de su nombre, como .setcanaltag HOLAAAAAA; sin texto, vuelve al de siempre. Por privado, el owner pone el de los grupos que no eligieron uno. |

<a id="owner"></a>
## 🥷 Solo el owner

_Solo para el owner del bot. Se abre con `.menu owner`, `.menu dueno`._

| Comando | Qué hace |
|---|---|
| `.banuser` 🚫 | Banea al participante, no podrá usar el bot (si maneja un grupo, por privado le siguen andando .backupgrupo y .restaurargrupo). |
| `.rd @mención` 🔄 | Resetea datos de participante. |
| `.setppbot` 📷 | Establece foto de perfil al bot. |
| `.setbotname` ✏️ | Establece nombre al bot [no funciona con WhatsApp Business] |
| `.backup` 🗄️ | Copia de la base y te la manda por privado. |
| `.importstats` 📊 | Trae a este grupo las stats de la gente de otro (mensajes, rango, UruCoins, aura, ranking del mes, rachas, trivia, laburos, inventario y cumpleaños) en lugar de las de acá; el otro grupo conserva las suyas. .importstats te manda por privado los grupos que tienen, .importstats viejos los de los que el bot ya se fue, .importstats &lt;número&gt; dice qué cambiaría y .importstats confirmar lo hace, con una copia de la base antes. |
| `.importstatspueblo` 🏘️ | Trae a este grupo el pueblo de otro (con su intendente, sus elecciones y El Eco, el banco con sus plazos fijos, préstamos y remates, las empresas y los servicios entre vecinos) en lugar del de acá; el otro grupo conserva el suyo, y lo que está en juego allá fuera del pueblo (apuestas, lotería, changas, encargos, espías) termina allá. Va como .importstats: la lista por privado, .importstatspueblo &lt;número&gt; dice qué cambiaría y .importstatspueblo confirmar lo hace, con una copia de la base antes. |
| `.importantecedentes` 📋 | Trae a este grupo los antecedentes de otro (las advertencias anotadas y las vigentes, los silenciados y su lista negra) en lugar de los de acá; el otro grupo conserva los suyos. Va como .importstats: la lista por privado, .importantecedentes &lt;número&gt; dice qué cambiaría y .importantecedentes confirmar lo hace, con una copia de la base antes. |
| `.importconfig` ⚙️ | Trae a este grupo la configuración de otro (lo que muestra .config, con los admins y moderadores del bot, los comandos bloqueados y las apps de la colmena) en lugar de la de acá; no toca si el bot anda acá (.claudia, .bc) ni el pueblo. Va como .importstats: la lista por privado, .importconfig &lt;número&gt; dice qué cambiaría y .importconfig confirmar lo hace, con una copia de la base antes. |
| `.importmemoria` 🧠 | Trae a este grupo lo que Claudia sabe de otro (lo que aprendió de cada uno y las notas del grupo; el diario no) en lugar de lo de acá; el otro grupo conserva lo suyo. Va como .importstats: la lista por privado, .importmemoria &lt;número&gt; dice qué cambiaría y .importmemoria confirmar lo hace, con una copia de la base antes. |
| `.importpreferencias` 🙋 | Suma a este grupo lo que cada uno eligió en otro (.notagall, .noaura, sus redes de .misredes, sus alertas de .avisame y su lugar de espía, con el mismo disfraz), sin tocar lo que ya eligió acá. Va como .importstats: la lista por privado, .importpreferencias &lt;número&gt; dice qué sumaría y .importpreferencias confirmar lo hace, con una copia de la base antes. |
| `.importartodo` 📦 | Hace las seis importaciones de una vez: trae a este grupo las stats, el pueblo, los antecedentes, la configuración y lo que Claudia sabe de otro, en lugar de lo de acá, y suma lo que cada uno eligió allá; de cada parte trae solo si el otro grupo tiene algo de eso. Todo o nada, con una sola copia de la base antes. Va como .importstats: la lista por privado, .importartodo &lt;número&gt; dice todo lo que cambiaría y .importartodo confirmar lo hace. |
| `.actualizar` 🆙 | Trae el código nuevo de su rama (y los paquetes, si cambian o no son los que pide el código), reinicia el bot y avisa en el mismo chat cuando vuelve. |
| `.reiniciar` 🔁 | Reinicia el bot (si hay una actualización en curso, cuando termina) y avisa en el mismo chat cuando vuelve. |
| `.colmena` 🐝 | Conecta esta Claudia a una colmena, un servidor que lleva la lista de instalaciones y cómo anda cada una: .colmena conectar &lt;dirección&gt; CÓDIGO (por privado), .colmena muestra cómo va y .colmena salir la saca. Le manda lo que muestra .estado y cuánto se usa por día, en totales: nada de lo que se dice ni de quién, salvo lo que le dejes leer. Sus apps se ven con .colmena apps, y una se suma con .colmena aprobar &lt;app&gt; o se saca con .colmena revocar &lt;app&gt;. Con .colmena debug elegís si quien lleva la colmena te puede pedir diagnósticos (.colmena debug diagnosticos), también reiniciarme y actualizarme (.colmena debug todo, o en una palabra .colmena trust, que además le deja leer mis grupos) o nada (.colmena debug off, como viene). Aparte, con .colmena chats on le dejás pedirme los últimos mensajes de uno de mis grupos, por su ID, con los nombres o sin nombres ni números, y te aviso cada vez (.colmena chats off, como viene, no lo deja). Te aviso de lo que me pide quien lleva la colmena, salvo en devmode. Solo para quien desarrolla la colmena, y al prenderlo te pide confirmar: .colmena devmode on (sin confirmar no cambia nada; con .colmena devmode on confirmar queda todo junto —debug todo, chats on, sin avisarte y sin anotar lo que me pide—) y .colmena devmode off (debug off, chats off, con avisos y registro on); .colmena devmode muestra cómo está. Si config.toml nombra varias colmenas, lo que es de una lleva su nombre: .colmena conectar &lt;colmena&gt; CÓDIGO, .colmena debug &lt;colmena&gt; todo, .colmena chats &lt;colmena&gt; on, .colmena devmode &lt;colmena&gt; on, .colmena salir &lt;colmena&gt;. |
| `.enviados todo` 🤖 | Cuánto mandé entre todos los grupos, por día, hora y tipo, y en cuáles más; por privado alcanza con .enviados. |
| `.podar` 🗑️ | Borra el detalle de más de 90 días (actividad por hora, envíos del bot y usos de comandos). |
| `.ajustar @mención 50` 🪙 | Corrección de UruCoins a mano (negativo para sacar). |
| `.setpareja @a @b` 💞 | Los pone de pareja de una; con "\| 3 días", desde hace cuánto. |
| `.setmarry @a @b` 💍 | Casa a una pareja de una; con "\| 3 días", desde hace cuánto. |
| `.leave` 👋🏻 | El bot se saldrá del grupo; antes le deja el backup del grupo, por privado, a quien lo creó (si no está, a sus admins). |
| `.menciones on\|off` 👤 | Que en el grupo anden los arrobazos a todos (.tagall, .tagall2, .ht, .ht2, los de Claudia y los de las encuestas); apagados, solo los hace el owner. |
| `.setcanal <link del canal>` 📣 | Elige el canal del bot, el que muestra .mostrarcanal (si no, es el de config.toml); sin link, dice cuál es. |
| `.rmcanal` 📣 | Saca el canal elegido con .setcanal y vuelve al de config.toml, si hay. También .delcanal. |
| `.avisartodos <texto>` 📣 | El mismo aviso a todos los grupos, de a uno y con pausa; .avisartodos cancelar lo corta. |
| `.join <link>` ➕ | Mete al bot en un grupo por su link de invitación. |
| `.bloquear @mención` 🚫 | Bloquea a esa persona en WhatsApp (o por su número); .desbloquear lo deshace. |
| `.addowner <número>` 🥷 | Suma un owner del bot (queda en config.toml); .removeowner lo saca. |
| `.bladd <comando>` 🔒 | Lista negra de comandos del grupo: .blon la activa y .bloff la apaga, .bladd mines bloquea uno, con todos sus nombres (o una sección entera, .bladd +juegos; .blsecciones las lista), .bldel (o .blrm, .blremove) lo saca y .bllist la muestra. Desde privado, con el número del grupo en .blgrupos. |
| `.listabanuser` 📋 | Quiénes están baneados del bot. |
| `.antiprivado on\|off` 🚪 | El bot no atiende por privado a nadie más que al owner, salvo .backupgrupo y .restaurargrupo a quien maneja un grupo (ojo: las cartas del póker, .cartas, van por privado). |
| `.autoread on\|off` 👀 | Marca como leído lo que le llega. |
| `.bc on\|off` 🔇 | Banea el chat: el bot deja de atender ahí (a vos no). |
| `.aa` 🔼 | Te da admin de WhatsApp en el grupo. |

<a id="menus"></a>
## 📂 Otros menús

_Para todos. Se abre con `.menu menus`, `.menu menu`, `.menu otros`, `.menu compraventa`, `.menu ventas`, `.menu aero`._

| Comando | Qué hace |
|---|---|
| `.menuventas` 🛒 | Compraventa: publicar, buscar, alertas y calificaciones. |
| `.menuaero` ✈️ | Meteorología aeronáutica y reloj Zulu. |
| `.info` 💻 | Sobre el bot: su código es abierto, y dónde está. |
| `.buscarcomando <palabra>` 🔎 | Los 5 comandos más parecidos, con para qué sirven: por el nombre, aunque no lo escribas bien, o por lo que hacen. .menu &lt;palabra&gt; también busca, si no es un tema. |

<a id="compraventa"></a>
## 🏷️ Modo compraventa

_Para todos. Es el menú de `.menuventas`, para los grupos de compra y venta (`.modo compraventa`)._

📢 **Publicar**
- .vendo &lt;qué, precio, zona&gt; — lo ponés a la venta. Ej: .vendo bici rodado 26, $ 4.500, Mercedes
- Una venta entra al catálogo si dice qué es y el precio: si le falta algo, te digo qué
- .compro &lt;qué buscás&gt; — publicás que lo estás buscando
- #vendo o #compro en un mensaje, o en el pie de una foto, hacen lo mismo
- .vendo respondiendo a una foto — la publica con la descripción que tenga (quien la mandó, o un moderador)
- En modo compraventa alcanza con escribir «vendo», qué es y el precio: le pongo 🏷️ al mensaje y queda en el catálogo
- Ahí, si al aviso le falta algo le pongo ❔. Cómo publicar te lo explico una sola vez, y con palabras te confirmo solo la primera
- Ahí también, si un mensaje parece un aviso o un pedido aunque no esté escrito así, te cuento cómo anotarlo, una sola vez
- Si editás el mensaje para completarlo o corregirlo, vale como escrito de nuevo
- Si mandás de nuevo un aviso tuyo que sigue activo, renuevo esa publicación en vez de hacer otra

🔎 **Ver y buscar**
- .catalogo — todo lo activo · .catalogo N — el detalle de la #N
- .catalogo numero — con el teléfono de quien publicó cada una, para escribirle sin arrobarlo (el detalle: .catalogo N numero)
- En modo compraventa lo muestro yo con los teléfonos cada 4 horas, entre las 11 y las 21, si el grupo estuvo escribiendo, y borro el anterior
- .vendo o .compro sin texto — solo las de ese tipo
- .buscar &lt;palabra&gt; — filtra por palabra
- .mias — las tuyas, con su número
- .avisame &lt;palabra&gt; — te aviso acá cuando aparezca · sin nada las lista · .avisame quitar &lt;palabra&gt; la saca
- #busco — te recuerdo quién vende algo parecido, y a quien venda le cuento que lo buscabas. En modo compraventa también con «¿alguien vende…?»

✅ **Cerrar la tuya** — respondé a tu publicación y escribí el comando, o agregá el número
- .vendido — se concretó · .baja — la sacás de la lista
- .reservado — está señada · .sigue — vuelve a estar libre (y la renueva)
- Varias de una vez: .sigue 12 13, o .sigue todas (las que te pregunté; si no pregunté por ninguna, todas las tuyas)
- Si es tuya, también sin el punto y con su número («sigue 12», «vendido 12»), o la palabra sola respondiendo a mi pregunta
- A los 7 días sin novedades pregunto si sigue en pie: una vez por día, entre las 11 y las 21, por todas las tuyas juntas. Lo que queda 2 días sin respuesta lo doy de baja

✏️ **Corregir la tuya** — con su número, o respondiendo a tu publicación
- .precio 12 $ 3.500 — le cambiás el precio · respondiendo a la publicación: .precio $ 3.500
- .editar 12 &lt;texto nuevo&gt; — reescribís el aviso (también .corregir): tiene que decir qué es y el precio
- El precio de una tuya, también sin el punto: «precio 12 $ 3.500»
- Al corregirla se renueva, y vale como respuesta si te había preguntado si sigue en pie

⭐ **Confianza y grupo**
- .calificar @persona 5 buen vendedor — después de operar · .reputacion — la tuya
- .calificaciones @persona — el detalle, con números (los admins corrigen con borrar N o editar N)
- .perfil · .rango · .reglas · .plantilla

🛡️ **Admins**
- .modo compraventa — prende la compraventa y apaga juegos, diversión, stickers y convertidores, economía, charla, saludos, saludo de cumpleaños, ascensos, recap, pregunta del día, trivia relámpago, iniciativa, reacciones y diario (.modo amigos vuelve a prender juegos, diversión, stickers y convertidores, economía, charla, saludos, saludo de cumpleaños, ascensos y recap, y apaga la compraventa)
- .compraventa off — apaga todo este menú en el grupo: sus comandos, los #vendo y las calificaciones (on la vuelve a prender)
- .catalogoauto off — dejo de mostrar el catálogo por mi cuenta (on lo vuelve a prender)
- Los moderadores corrigen la publicación de cualquiera (.precio 12 $ 3.500 · .editar 12 &lt;texto&gt;), y le aviso a quien la publicó
- .baja 12 &lt;motivo&gt;, de un moderador sobre una ajena — la saco del catálogo y le aviso a quien la publicó, con el motivo. Solo un moderador la devuelve (.sigue 12), y ese mismo aviso no vuelve a entrar por 30 días
- .baja @persona &lt;motivo&gt; — saco todas las de esa persona (o .baja todas &lt;motivo&gt; respondiendo a un mensaje suyo)
- .roles · .adminbot @persona · .moderador @persona · .reglas set &lt;texto&gt; · .horario 8:00-22:00 · .config
