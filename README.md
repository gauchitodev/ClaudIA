# ClaudIA 🇺🇾

![Bender entrando por una puerta, con el texto «ClaudIA llegando al grupo»](assets/banner.jpg)

[![CI](https://github.com/gauchitodev/ClaudIA/actions/workflows/ci.yml/badge.svg)](https://github.com/gauchitodev/ClaudIA/actions/workflows/ci.yml)

Bot de WhatsApp con personalidad propia, desarrollado a medida para un grupo de amigos de Uruguay. Es mi primer proyecto de programación ([@gauchitodev](https://github.com/gauchitodev)), en el cual me ayudaron [@carlosplanchon](https://github.com/carlosplanchon) y [@nicolasgutierrezdev](https://github.com/nicolasgutierrezdev). Tomé como punto de partida [SawBot-MD](https://github.com/martinezanthony/SawBot-MD), de [@martinezanthony](https://github.com/martinezanthony) (quien también ayudó).

A su vez, [SawBot-MD](https://github.com/martinezanthony/SawBot-MD) está basado en [GataBot-MD](https://github.com/GataNina-Li/GataBot-MD).

## ¿Qué hace?

La lista completa de comandos, con lo que hace cada uno, está en [docs/comandos.md](docs/comandos.md): se genera desde el menú del bot, así que es la misma que muestra `.menu`. En resumen:

**Charla**

- **Personalidad propia**: habla en rioplatense, con «vos», sin caricaturizar el acento, calibrada a pulso con el feedback de un grupo real.
- **Contesta con IA** cuando la nombran, la arroban o le responden, siguiendo la charla del grupo, con varios modelos de Gemini en cascada y respaldo en Groq, OpenRouter, NVIDIA y Cerebras. Los pedidos (música, arrobar al grupo) van por salida JSON, no adivinando texto libre, y no se mete en las respuestas a los juegos.
- **Escucha** solo los audios que son para ella (una nota de voz que le responde, o un audio citado nombrándola), **mira** solo las fotos que son para ella (con su nombre en el pie, respondiéndole, o citadas al hablarle; nunca una de ver una vez), a cada sticker nuevo del grupo lo mira una vez, y lo escucha si tiene sonido, y **verifica** con búsqueda de Google lo que le preguntan si es cierto, con las fuentes si se las piden; los chismes del grupo no los busca. La búsqueda necesita el plan pago de Gemini.
- **Iniciativa** (`.iniciativa on`): unas pocas veces por día mira el grupo por su cuenta y, si viene al caso, reacciona o comenta; y cuando escribe alguien que le había contado algo que le iba a pasar, mira a los pocos minutos y puede preguntarle cómo le fue. Las reglas de tacto van en código: nunca de noche, ni en temas serios, juegos abiertos o charlas mano a mano, y no insiste si la ignoran.
- **Memoria** por grupo de lo que aprende de cada uno charlando, con la fecha de cada cosa y el día de lo que le va a pasar a alguien, para preguntarle cómo le fue cuando vuelve a hablarle (`.notas yo` lo muestra, `.notas olvidame` lo borra todo y `.notas olvidame 2`, una sola), sin nada de lo que le cuentan por privado ni en otro grupo; notas del grupo con `.nota` (se ven con `.notas`) y resumen del grupo con IA (`.resumen`, hasta 6 horas).
- **Diario del grupo** (`.diario on`, viene apagado): un par de veces por día anota en pocas líneas de qué se habló, sin nombrar a nadie, y lo tiene presente los días siguientes. Cada día se guarda 14 días; `.diario` lo muestra y un admin lo borra con `.diario borrar`.
- **Voz**: con `.voz` contesta con notas de voz (edge-tts, voz rioplatense) y `.tts` lee un texto.

**Juegos y casino**

- **Juegos**: trivia (y trivias relámpago que salen solas; `.toptrivia` muestra quiénes acertaron más en el mes y con qué porcentaje), acertijos, banderas, ordenar palabras, ahorcado, ta-te-ti, 4 en línea (aporte de [@gabriel10lg200](https://github.com/gabriel10lg200)) y la batalla de aura (`.aura @persona`: el grupo vota cinco minutos y el que gana suma aura del mes, que no son UruCoins). Los de ingenio dan premio en UruCoins, con tope por día. Los de preguntas (trivia, banderas, acertijos y ordenar palabras) esperan unos minutos entre ronda y ronda mientras el grupo charla, según lo que charla ese mismo grupo, salvo en su horario de juegos.
- **Casino** con UruCoins: ruleta europea, tragamonedas, blackjack, mines, póker Texas Hold'em entre los del grupo (las cartas se piden por privado con `.cartas`), carrera de caballos, duelos y peleas por turnos, lotería semanal y mercados de apuestas sobre eventos reales. Sigue partidos del Uruguayo, la Libertadores, la Sudamericana y la selección (`.partidos`): abre sola los mercados de los de Peñarol y Nacional en los grupos donde un admin lo prende (`.mercadosauto on`; viene apagado), un admin abre el de cualquier otro (`.evento partido N`), y los resuelve sola cuando terminan, a los 90 minutos o según quién pasa. `.apuestas` muestra las disponibles; `.apuestas 7` trae una tarjeta, y se apuesta respondiéndola con `.apostar Nacional 20`. Los avisos de apertura y recordatorio también se pueden responder: cada apuesta tiene su propia tarjeta, con «Resultado a los 90 minutos» o «Quién clasifica». Sin responder, `.apostar 7 Nacional 20` usa el número de la apuesta; `.jugar`, `.mercados` y `.mercado` siguen funcionando. Las cuotas cambian hasta el cierre y el cobro incluye lo apostado. Unas tres horas antes de que cierren las apuestas de cualquier mercado, lo vuelve a mostrar en el grupo con el pozo y lo que paga cada opción. Topes por jugada, y si el bot se apaga o se reinicia devuelve lo que estaba en juego (salvo que Android lo mate de golpe). La idea inicial fue de [@libeelula](https://github.com/libeelula).
- **Interruptores por grupo**: `.juegos` y `.casino` apagan todo, `.horariojuegos` les pone horario (también al ta-te-ti y al 4 en línea; los mercados de apuestas andan a cualquier hora, salvo con `.horariojuegos mercados on`), y `.juego mines off` (o `.juegos mines off`) apaga un juego solo sin cortar las partidas en curso. `.diversion off` apaga los comandos para divertirse: parejas y familias, frases como `.orsi`, horóscopo, versículos, las temáticas y el ranking del mes; `.convertidores off`, los stickers, los convertidores (`.s`, `.tts`, `.qr`…) y los efectos de audio; y `.saludocumple off`, el saludo de cumpleaños, aparte de `.saludos` (la respuesta a un «hola»). `.compraventa off` apaga la compraventa del grupo (sus comandos, `#vendo`, las ventas sueltas y las calificaciones), que viene prendida. `.modo compraventa` apaga todo eso de una y prende la compraventa, y `.modo amigos` vuelve a prender lo demás y apaga la compraventa.

**Economía (UruCoins)**

- Monedas por reaccionar, participar y poner música (`.play`, hasta 5 temas por día), 25 oficios en seis rubros (`.laburos`, y `.laburos campo` cuenta los de uno) con sueldo diario y niveles que cada oficio guarda aunque cambies, donde, con el pueblo prendido, algunos cobros vienen con una escena a resolver que da fama y apodos, empresas para quien llega a nivel 10 de su oficio (`.fundar`: cada oficio tiene la suya menos el político, cuyo camino es la intendencia; caja propia, bienes que se gastan, empleados del grupo o de Claudia, y cada puesto es un oficio: quien lo ocupa crece en ese oficio, y rinde más quien viene de él o de uno afín; y una categoría que es la más alta entre la de lo facturado y la de lo que vale la empresa, con lo depositado contando a los 3 días; los umbrales están en `CATEGORIAS`, arriba de `lib/empresas.js`), una bolsa de trabajo (`.gente`: quién tiene qué oficio y nivel y si busca laburo, está libre, labura o es patrón; `.disponible` para anotarse, que los patrones ven en `.puestos` y `.empresas` con el `.contratar` listo para copiar; y changas de un día que publica un patrón con `.ofrecerchanga` y agarra el primero que contesta `.agarrar`; sus números, en `lib/bolsa.js`), changas grupales que necesitan equipo (`.changa`, `.anotarme`; Claudia publica las suyas donde un admin puso `.changas on`), la misión secreta de los espías (`.espias on`: quien se anota por privado con `.espia` recibe un emoji secreto, y cuando llega un sobre para ese emoji pide la misión con `.sobre`: lograr que alguien del grupo diga una palabra sin decírsela; los demás pueden `.denunciar`), el encargo urgente (`.encargos on`: Claudia etiqueta a alguien que está charlando y le tira un encargo de su oficio con una hora de plazo y dos o tres caminos, que elige con `.ruta 2`; los demás apuestan con `.apuesto si 50`, ayudan con `.ayudo 30` o sabotean con `.saboteo 30`; los encargos están en `lib/encargos-banco.js`), el pueblo de cada grupo (`.pueblo on`: un mundo común con intendente electo, comisario y almacenera, prosperidad, seguridad, eventos de varios días e impuesto municipal, que conecta oficios, empresas, changas, encargos, espías y timba; los vecinos se arreglan las cosas entre ellos con `.servicio`, y los domingos a la noche sale *El Eco*, el diario del pueblo, aparte de la recap, con tapa dibujada por código y, si el owner lo prende en `config.toml`, ilustrada por Gemini (un admin lo apaga con `.eco off`, y por privado `.eco` manda el último número de cada pueblo donde está uno); al nacer, Claudia da la bienvenida a *Nuevo Mundo* en tres mensajes), elecciones de intendente una vez por mes en cada pueblo (`.elecciones`: campaña desde el 1 con `.candidato` para los políticos de nivel 3 o más, voto secreto por privado con `.votar` solo de los que juegan, escrutinio en el grupo y en *El Eco*, reelección una sola vez seguida con la gestión sumando o restando unos votos, coimas con `.prometer` que se denuncian con `.denunciarcoima` y juicio político con `.juiciopolitico`; los números están arriba de `lib/elecciones.js`), el *Banco Central del Pueblo* de cada pueblo (`.banco`: una tasa anual que se mueve sola con la inflación, la prosperidad y los eventos, y que el intendente aprieta con `.tasa baja`; plazos fijos a 30, 90 o 180 días con `.plazofijo`, préstamos según tu nivel, lo que tenés y cómo pagaste con `.prestamo`, en cuotas semanales que se cobran solas, con recargo, clearing, embargo y remate en el grupo para el que no paga, y préstamos entre vecinos con `.prestar`; los números están arriba de `lib/banco.js`, los nombres del mundo y del banco en `lib/mundo.js`, y `node scripts/simular-banco.mjs` simula semanas de un pueblo para ver que la economía aguanta, también con un patrón de cada empresa: `node scripts/simular-banco.mjs 10 normal empresas`), rangos por antigüedad y mensajes, racha diaria, pregunta del día y una tienda por góndolas (`.tienda`): escudo, racha doble, voto doble y apodo, y estatus que se nota en lo que hace Claudia, porque WhatsApp no deja poner nada al lado del nombre: reacción firma con tu emoji, entrada triunfal con tu frase, aviso o chisme pago en *El Eco* (un admin lo veta con `.vetar`), la estatua de la plaza para el que más pone, informante de la misión secreta, abogado, guardaespaldas, y casa, auto y mascota con nombre, que salen en las escenas, los encargos y el diario (y el auto te lo pueden robar si la seguridad del pueblo está baja); los precios están arriba de `lib/tienda.js`. `.mitimba` y `.timba` cuentan cómo le fue a cada uno en el casino. Si la gente se muda a otro grupo, el owner les lleva las stats con `.importstats` (mensajes, rango, UruCoins, aura, ranking del mes, rachas, trivia, laburos, inventario y cumpleaños) y el pueblo con `.importstatspueblo` (con sus elecciones, *El Eco*, el banco, las empresas y los servicios entre vecinos), en lugar de lo que había ahí; lo que está en juego fuera del pueblo (apuestas, lotería, changas, encargos, espías) termina en el grupo viejo, que conserva todo lo suyo. Lo demás del grupo va con `.importantecedentes` (las advertencias anotadas y las vigentes, los silenciados y la lista negra), `.importconfig` (lo que muestra `.config`, con los admins y moderadores del bot, los comandos bloqueados y las apps de la colmena; no toca si el bot anda ahí ni el pueblo) e `.importmemoria` (lo que Claudia aprendió de cada uno y las notas del grupo; el diario no, porque cada uno lo lee desde que entró). Lo que eligió cada uno (`.notagall`, `.noaura`, sus redes de `.misredes`, sus alertas de `.avisame` y su lugar de espía en `.espia`, con el mismo disfraz) se suma con `.importpreferencias`, que no reemplaza: lo que alguien ya eligió acá queda, y de allá viene solo lo que acá no eligió. Para mudar todo de una vez está `.importartodo`: un solo mensaje con lo que haría cada una de las seis, una sola copia de la base y todas juntas, todo o nada; de cada parte trae solo si el grupo viejo tiene algo de eso, así que lo que allá no hay queda como estaba acá.

**Grupo y moderación**

- **Permisos reales**, no solo declarados: además de los admins de WhatsApp hay roles del bot por grupo (`.adminbot`, `.moderador`), y se modera solo hacia abajo.
- **Advertencias** con antecedentes (`.antecedentes`; a la tercera, afuera; un admin los borra con `.clearantecedentes`), lista negra por grupo y global, silenciados, mensajes fijados con `.pin`, horario del grupo, bienvenida con las reglas, anti-links (`.antilink` muestra cómo están; un admin permite sitios, páginas o personas y prohíbe otros, con `*` para cualquier cosa: `.antilink prohibir *casino*`), `.antiubicacion`, `.antivistaunica` (borra los mensajes de ver una vez), `.antistickersonido` (borra los stickers con sonido, y los que manda Claudia ahí salen mudos) y `.antiflood` (a quien manda 8 mensajes en 10 segundos le avisa y, si sigue, lo advierte). Lo que borra la moderación no se contesta, no se guarda y no cuenta para nada.
- **Interruptor maestro**: `.claudia off`, de los admins de WhatsApp o el dueño, apaga el bot del todo en un grupo: no lee, no contesta, no modera ni hace nada por su cuenta, cancela lo que esté en juego devolviendo lo apostado y deja quietos los plazos (préstamos, elecciones, publicaciones, encargos…). `.claudia on` lo prende, los plazos siguen desde donde estaban y saca a quien haya entrado de la lista negra. Mientras tanto solo andan `.claudia`, `.estado` y `.enviados`. `.banchat`, del dueño, ahora también frena la moderación y las tareas programadas.
- **Silenciosa**: `.claudia mensajes off`, **solo del dueño del bot** (no de los admins del grupo), deja al bot leyendo y guardando todo en ese grupo pero sin participar en nada: no manda mensajes de ningún tipo (ni texto, reacciones o borrados), no modera, no corre comandos de nadie más ni tareas programadas, y solo responde en el grupo a `.claudia mensajes on` para reactivarlo (por privado sigue respondiéndole a su dueño). Los pedidos de la colmena sí la pueden leer de ahí, como de cualquier grupo prendido. Con `mensajes = "off"` en `config.toml`, todos los grupos nacen silenciosos hasta que el dueño los prende ahí con `.claudia mensajes on`; sin esa clave, cada grupo lo maneja como quiera el dueño desde el grupo mismo.
- **El canal del bot**: `.mostrarcanal on`, de los admins de cada grupo (y del dueño del bot), hace que lo que el bot contesta a un comando y las fotos, videos y documentos que manda en ese grupo lleven abajo el link de su canal de WhatsApp, con su vista previa; con `.canalreenviado on`, en cambio, lo que contesta a un comando y los archivos (audios incluidos) salen como reenviados desde el canal, con «Forwarded». De las dos formas, a lo sumo cuatro veces por día (a la mañana, al mediodía, a la tarde y a la noche) en cada grupo, o las que elijan con `.mostrarcanal <número>`, o una vez cada tantos comandos con `.mostrarcanal cada <número>` (solo en lo que contesta a un comando, a cualquier hora), o en todo con `.mostrarcanal siempre` (las horas están en `MOSTRAR_CANAL`, en `lib/canal.js`). Lo que Claudia charla sale sin eso. El canal lo elige el dueño con `.setcanal <link del canal>` y lo saca con `.rmcanal` (o `.delcanal`); sin uno elegido, es el de `[canal]` en `config.toml`. Lo que sale arriba de lo reenviado, en lugar del nombre del canal, lo eligen en cada grupo sus admins (y el dueño) con `.setcanaltag <texto>` (por ejemplo `.setcanaltag HOLAAAAAA`); por privado, el dueño pone el de los grupos que no eligieron uno. `.setcanaltag` sin texto lo saca, y sigue aunque cambie de canal. `.mostrarcanal` y `.canalreenviado` vienen apagados en todos los grupos.
- **El backup de cada grupo**: `.backupgrupo`, de quien creó el grupo (si ya no está en él, de cualquiera de sus admins de WhatsApp), le manda por privado un archivo con todo lo que el bot guarda de ese grupo y nada de ningún otro, sin pasar por el dueño del bot. Con `.backupgrupo semanal on` se lo manda solo una vez por semana, y cuando el bot se va de un grupo (con `.leave`, o porque lo sacan) se lo deja antes por privado. Por privado, los dos comandos le andan a quien maneja un grupo aunque el dueño del bot haya cerrado los privados (`.antiprivado`) o lo haya baneado. Con `.restaurargrupo`, respondiendo a ese archivo por privado, esa misma persona deja todo lo del grupo como estaba ese día: el bot le dice qué trae, le manda antes un backup de cómo está ahora y lo carga con `.restaurargrupo confirmar`. Con `.restaurargrupo en` lo carga en otro grupo suyo (uno nuevo al que el grupo se mudó, por ejemplo), al que pasa lo que se muda de un grupo a otro: las stats, el pueblo, los antecedentes, la configuración, lo que el bot sabe y lo que cada uno eligió. Qué lleva está en [Privacidad](#privacidad).
- **Inactivos**: `.inactivos [días]` etiqueta a los que no escriben hace 15 días (o los que se digan, de 7 a 365, sin contar admins, roles, recién llegados ni a quien está con `.afk`) y les da 3 días para volver; `.k inactivos` saca a los que siguieron callados, con confirmación del admin por privado. En un grupo cerrado no etiqueta ni saca a nadie, y ese tiempo no cuenta como silencio.
- **Pedidos para entrar**: `.ap` los aprueba de a uno, con unos segundos entre cada uno; `.ap 5` aprueba solo los primeros 5, y a quien está en la lista negra lo rechaza. `.pendientes` los lista.
- **Llamados y listas**: `.tagall` y `.ht` arroban a todos menos a quien pidió `.notagall` (`.sitagall` para volver). Las listas (`.familias`, `.baltop`, `.ranking`, `.aura`, `.listaadv`, `.antecedentes`, `.cumples`…) nombran a la gente sin arrobarla, y con `nombres`, `alias` o `numeros` al final, por su nombre de WhatsApp, por su apodo o por su número.
- **Los números cambian de dueño**: cuando se nombra a alguien por su número, los comandos van a quien el grupo muestra con ese número y, si el grupo no lo dice, le preguntan a WhatsApp; la lista negra y los roles del bot siguen a la persona.

**Herramientas y más**

- **Música y video**: descarga de YouTube (con cookies, reintentos y varios candidatos; si ninguno sale, prueba SoundCloud y deja `.reintentar`), una canción al azar con `.playrdm`, TikTok e Instagram. Con `.playcorto on`, `.play` y `.video` contestan en ese grupo con un solo aviso (cuántas descargas hay antes, si hay) y la canción, sin la vista previa ni el mensaje del final.
- **Útiles**: clima, traductor, RAE, stickers (`.s`, de una foto o de un video, con el sonido del video si lo tiene; y los del grupo: los junta, los mira una vez, escucha los que tienen sonido y los manda con criterio y con su sonido, con `.stickerazar` o contestando), códigos QR (`.qr`) y morse (`.morse`), calculadora con porcentajes (`.calc`), recordatorios, versículos de la Biblia (`.versiculo Levítico 18:22`), `.ping` para saber si está prendida, y la batería del teléfono con `.bat`, con aviso al owner por privado cuando se queda sin carga (aporte de [@Daniel-Nalerio](https://github.com/Daniel-Nalerio); necesita Termux:API).
- **Aviación**: METAR, TAF y SIGMET decodificados en español, los claros horarios de Inumet, viento cruzado y hora Zulu.
- **Temáticas y ranking**: hashtags semanales (`#historiasrandom`, `#quejadelunes`, `#recomendado`) con sus listas, y el ranking mensual por reacciones, con el aura de las batallas y la corona 👑 para el primero.
- **Parejas y familia**: parejas, casamientos y adopciones dentro del grupo; `.parentesco` dice qué es alguien tuyo y `.familias` muestra cada familia con su árbol. **Redes**: las del grupo (`.redes`, que Claudia también pasa en la charla) y las de cada uno en su perfil (`.misredes`). **Tags**: cada uno se pone los suyos en el grupo (`.tag #backend #node`, hasta 10) y `.tags #backend #node` dice quiénes tienen los dos, `.tags #backend o #frontend` quiénes alguno y `.tags #backend -#php` quiénes uno sin el otro; por nombre, o con `--alias`, `--numero` o, los admins, `--nametag`, que arroba. Un admin se los pone o saca a otros (`.tag #backend @persona`), deja que los pongan solo los admins con `.tags soloadmins on` y que nadie más se saque los suyos con `.tags sacarse off`; `.tags off` los apaga en el grupo sin borrarlos.
- **Compraventa**: un modo para grupos de compra y venta, con publicaciones por `#vendo` o `#compro`, catálogo, búsqueda, avisos, reputación y calificaciones (`.menuventas`). Viene prendida en todos los grupos; `.compraventa off` o `.modo amigos` la apagan.

**Cómo se cuida**

- **Ritmo humano**: WhatsApp ya bloqueó el número una vez por volumen, así que deja al menos un segundo y medio entre mensajes en cada chat, muestra «escribiendo…» y charla como mucho una vez cada 20 segundos por grupo (lo que le dicen mientras tanto lo contesta junto cuando termina la pausa, y a un «Claudia» solo le da unos segundos para que llegue la pregunta); `.avisartodos` sale de a un grupo por vez y se puede cortar. `.enviados` muestra cuánto manda.
- **Menú a medida**: `.menu` muestra arriba lo más usado en ese grupo y ofrece solo lo que ahí anda y lo que cada rol puede usar; los moderadores ven qué se usa con `.usos`. Para encontrar un comando, `.buscarcomando <palabra>` trae los 5 más parecidos por su nombre, aunque esté mal escrito, o por lo que hacen; `.menu <palabra>` busca igual cuando la palabra no es un tema, y a un comando que no existe se le contesta con los más parecidos.

## Privacidad

Claudia lee los grupos donde está, así que conviene saber qué hace con lo que lee.

- **Qué le llega a la IA**: cuando le hablan, el mensaje, el día y la hora, los últimos 14 mensajes de la charla y, entre ellos, los últimos 6 comandos con lo que contestó el bot (cada uno con hace cuánto fue y a quién le respondía), lo que sabe de esa persona en ese grupo (eso mismo le llega también, sin nada de la charla, cuando junta diez cosas de alguien y las repasa para quedarse con menos), quién es ahí (si es owner, admin o moderador, hace cuánto escribe en el grupo, su rango, su cumpleaños si cae esa semana y si hacía más de una semana que no le hablaba), su género si lo anotó con `.genero`, las notas de `.nota` y las redes del grupo (`.redes`), más el audio o la foto si son para ella. La foto es la que le mandan con su nombre en el pie o respondiendo a un mensaje suyo, o la que le citan al hablarle: una por respuesta, nunca una de ver una vez, y no se guarda en ningún lado. Del resto de lo que no es texto va solo una marca («foto», «audio», «archivo» con su nombre), nunca la imagen ni el archivo; de un sticker, si tiene sonido y lo que ya anotó de él al mirarlo y escucharlo, y de una foto que miró, la línea que le quedó de ella. Eso lo anota una vez por sticker: cada uno nuevo que mandan en un grupo va a la IA solo, la imagen y aparte su sonido si lo tiene, sin decir quién lo mandó ni dónde (hasta 40 por día entre todos los grupos, más los que todavía no miró y un admin consulta con `.infosticker`). También va así el que le mandan respondiendo a un mensaje suyo, con ese mensaje, para elegir con cuál contestar. Con los mensajes de otros que le llegan (en la charla, en `.ia`, en `.resumen`, en el recap y en la iniciativa) va también el género de quienes aparecen en ellos y lo anotaron, para que los trate bien. También lo hablado en el tiempo que pide `.resumen` (hasta 6 horas), hasta 150 mensajes de la semana para el recap del domingo, el nombre, los años que cumple y lo que sabe de alguien para saludarlo en su cumpleaños y, en los grupos que prendieron la iniciativa, lo reciente del grupo unas pocas veces por día. En los grupos que prendieron el diario, para anotar cada día va lo dicho desde la anotación anterior (hasta cuatro veces por día, y solo si hubo charla), con un número en lugar del nombre de cada uno; y lo anotado de los últimos días va cuando le hablan y en los vistazos. La trivia y la pregunta del día no llevan nada del grupo.
- **A qué proveedor**: todo va primero a Gemini y, si falla, a los respaldos que tengan key (Groq, OpenRouter, NVIDIA, Cerebras), salvo los audios, las fotos, los stickers, la búsqueda de «¿Es verdad?», la iniciativa, el diario, el repaso de lo que sabe de cada uno y `.ia`, que son solo de Gemini (si contesta un respaldo, contesta sin haber escuchado el audio ni visto la foto, y lo sabe). Cada proveedor tiene sus condiciones. En el plan gratis de Gemini, Google usa lo que se le manda para mejorar sus productos, y en el pago no ([precios de la API](https://ai.google.dev/gemini-api/docs/pricing)). En OpenRouter, la configuración de privacidad de la cuenta permite no mandar nada a proveedores que entrenan con los datos, con un ajuste para los modelos gratis y otro para los pagos; si un modelo se queda sin proveedor, el respaldo sigue con el siguiente.
- **Otros servicios**: algunos comandos le mandan a un servicio de afuera lo que se les pide. `.tourl` sube el archivo a tmpfiles.org, con un link que puede abrir cualquiera que lo tenga; `.traducir` manda el texto a Google, y `.tts` y las notas de voz de `.voz` le mandan el texto a Microsoft (edge-tts) para sintetizarlo; sin edge-tts, `.tts` sigue con Google. `.emojimix` le pide a Google (gstatic.com) la imagen de esa mezcla, y el bot baja de GitHub el catálogo de mezclas, a lo sumo cada dos semanas y sin mandar nada de los grupos; ese catálogo lo mantiene la comunidad, no Google. `.satinf`, `.satvis` y sus stickers bajan de la NOAA la animación del satélite, también sin mandar nada de los grupos. Los que buscan algo (`.play`, `.clima`, `.metar`, `.rae` y otros) mandan solo lo que se busca. Para los partidos, el bot le pide a ESPN la lista de cada competencia por día y el resumen de los que terminan en alargue: no manda nada de los grupos. Esa fuente no es oficial ni publica condiciones; si deja de andar, los mercados se resuelven a mano con `.resolver`.
- **Qué queda en memoria**: lo de las últimas 6 horas de cada chat, y al menos sus últimos 200 mensajes, queda solo en memoria, nunca en el disco (salvo lo que anota el diario, en los grupos que lo prendieron: ver abajo): en la del bot y en la de `start-process.js`, que lo relanza. Es lo que se dice, lo que se manda que no es texto (una marca, «foto» o «sticker», con el pie si lo tiene; nunca el archivo) y lo que manda el propio bot. De un audio o una foto que eran para ella queda además una línea con lo que decía o mostraba. Así no se pierde al actualizar (cortar `main.js`), solo si se reinicia la tablet o Termux, o se vuelve a correr `npm start`. Lo que se dice en un grupo mientras el bot está caído entra cuando vuelve, menos lo que la moderación habría borrado (que no se borra, pero tampoco queda). Ahí, lo que alguien borra se olvida, también en la copia (en los grupos con el anti-borrado prendido, el bot lo vuelve a mostrar, y eso tampoco queda), y lo que edita queda como lo dejó.
- **Qué va a la base**: lo que aprende de cada uno (por grupo, salvo que el owner lo pase a otro con `.importmemoria`, cada cosa con su fecha, y con su día lo que le va a pasar, hasta 10 por persona, y se borra con `.notas olvidame`) y cuándo le habló cada uno por última vez (solo el momento, que se borra igual); en los grupos donde un admin prendió el diario (`.diario on`), hasta tres líneas por día sobre de qué se habló desde entonces, sin nombres, que es lo único de la charla que se escribe en el disco: cada día se borra solo a los 14 días, un admin lo borra antes con `.diario borrar`, y `.diario` se lo muestra a cualquiera del grupo, desde el día siguiente al que entró; lo que se manda a propósito (las notas de `.nota`, las redes del grupo de `.redes` y las que cada uno carga en su perfil con `.misredes` (por grupo, salvo que el owner las sume a otro con `.importpreferencias`), los tags de `.tag` (por grupo, puestos por cada uno o por un admin; cada uno se saca los suyos, salvo con `.tags sacarse off`, y un admin, los de cualquiera), los recordatorios, el cumpleaños de `.cumple` (con el año, o el que le anota un admin con `.cumple @persona`; un admin lo borra con `.delcumple`), el apodo que se compra en la tienda, el género de `.genero`, el apellido de `.apellido`, las entradas de los hashtags, las publicaciones de compraventa y las calificaciones), que se queda aunque después se borre el mensaje; por grupo, los stickers que manda la gente, con su sonido si lo tienen (hasta 200, los archivos en `database/stickers/`; un admin saca uno con `.sacarsticker`), quién mandó cada uno primero, y lo que la IA anotó de cada imagen y de cada sonido (un admin lo ve respondiendo al sticker con `.infosticker`); por grupo, cuántos mensajes manda cada uno, qué días charla y, para `.inactivos`, cuándo entró, cuándo escribió por última vez y si lo avisó, que tampoco se borra; por grupo y por mes, el aura que gana cada uno en las batallas de aura y cuántos ganó y perdió (los votos no se guardan, solo el resultado), y quién pidió `.noaura`; y, durante 90 días, lo que dice Claudia en cada grupo: sus respuestas, las veces que la nombraron y reaccionó o lo dejó pasar, y lo que hace por iniciativa, con a quién le reaccionó o respondió y el motivo que dio la IA, que puede resumir lo que se habló. La base pisa con ceros lo que se borra, así que no queda escondido en el archivo. El motivo de cada vistazo de la iniciativa también va al log (`~/claudia.log`, si se arranca como dice abajo).
- **Backups**: todos los días, después de las 4, el bot guarda una copia de la base en `database/backups/` (quedan las últimas 7), y una vez por semana se la manda al owner por privado. Tienen todo lo de arriba, salvo los archivos de los stickers, y lo que se borra de la base sigue en las copias anteriores hasta que se borra la última que lo tiene: quedan 7 copias, no 7 días, así que si algún día el bot no anduvo, dura más (y en la que le llegó al owner, mientras la guarde). Antes de cada importación (`.importstats`, `.importstatspueblo`, `.importantecedentes`, `.importconfig`, `.importmemoria`, `.importpreferencias` o `.importartodo`) hace además una copia aparte (`antes-de-importstats-…`, `antes-de-importconfig-…` y así, quedan las últimas 3 de cada una), por si hay que volver atrás. La sesión de WhatsApp no va en ellas: está en su propio archivo (`botSession/sesion.db`). Cuidalas como a `botSession/`.
- **El backup de un grupo**: quien creó un grupo le pide al bot con `.backupgrupo` un archivo con todo lo que guarda de ese grupo, y le llega por privado; si quien lo creó ya no está en el grupo, o si lo creó la cuenta del bot, lo puede pedir cualquiera de sus admins de WhatsApp. No pasa por el owner del bot: no lo aprueba, y no lo puede pedir por ser el owner. Es una base SQLite con las mismas tablas que la del bot y solo las filas de ese grupo: de lo de arriba, lo que es por grupo (lo que aprendió de cada uno ahí, las notas, el diario, las advertencias y la lista negra, la economía, el pueblo, la compraventa, la actividad, la configuración) y los stickers que el grupo tiene, con el archivo de cada uno y el de su sonido. No lleva nada de otro grupo ni lo que es de todo el bot (parejas, familias, apodos, géneros, apellidos, calificaciones), ni la lista de qué número tiene cada persona; los números anotados en lo del grupo (la lista negra, los espías, los encargos) van como están. Lo que después se borra de la base sigue en el archivo que ya se mandó, que queda en manos de quien lo pidió, y vuelve a la base si lo carga. Ese archivo sale también sin que nadie lo pida en el momento. Con `.backupgrupo semanal on`, quien puede pedirlo lo recibe por privado una vez por semana (en el grupo, el de ese grupo; por privado, el de cada grupo suyo) hasta que lo saca con `.backupgrupo semanal off`, deja de poder pedirlo (el bot se lo pregunta a WhatsApp cada vez, y le avisa) o el bot sale del grupo; de eso queda anotado en la base quién lo pidió (su id y, si el mensaje lo traía, su número), de qué grupo y cuándo le toca, y esa lista es del bot: no va en el backup de ningún grupo. Y cuando el bot se va de un grupo, porque su owner lo saca con `.leave` o porque lo sacan del grupo, le deja el archivo por privado a quien lo creó o, si no está, a cada uno de sus admins de WhatsApp, a lo sumo una vez por día por grupo y solo si alguien llegó a escribir ahí; si lo sacaron mientras estaba desconectado no se lo deja a nadie, porque ya no puede saber quién maneja el grupo (si vuelve a entrar, se pide con `.backupgrupo`). Las dos copias salen aunque el bot esté apagado, en silencio o baneado en ese grupo, y van siempre al chat que WhatsApp da ese día para esa persona, nunca a un número que quedó anotado. Por privado, `.backupgrupo` y `.restaurargrupo` le andan a quien maneja algún grupo en el que está el bot aunque el owner haya cerrado los privados (`.antiprivado`), lo haya baneado del bot (`.banuser`) o haya baneado su chat: lo que el bot guarda de un grupo es de quienes lo manejan, y esos interruptores no se lo cierran. El único freno es del bot y es igual para todos: atiende `.backupgrupo` hasta 6 veces por hora a cada persona. Lo que sigue en manos del owner es su cuenta de WhatsApp y su equipo: si bloquea a alguien en WhatsApp (`.bloquear`) o apaga el bot, no hay comando que lo salte. Por privado, `.backupgrupo` manda uno por cada grupo de esa persona en el que está el bot. Quien puede pedirlo lo vuelve a cargar con `.restaurargrupo`, por privado y en el grupo del que se hizo: todo lo que el bot guarda de ese grupo queda como estaba ese día, y lo que pasó desde entonces se pierde, salvo en el backup de cómo estaba que el bot le manda antes de cargarlo y en la copia de toda la base que hace en ese momento (`antes-de-restaurargrupo-…`, quedan las últimas 3). Con `.restaurargrupo en` lo carga en otro grupo: uno que creó o, si quien lo creó ya no está, del que es admin de WhatsApp, aunque el archivo sea de un grupo que no es suyo o en el que el bot ya no está. Ahí no entra todo, sino lo que se muda de un grupo a otro: las stats, el pueblo, las advertencias y la lista negra, la configuración, las notas y lo que el bot aprendió de cada uno, en lugar de lo que ese grupo tenía, y lo que cada uno eligió, sumado. O sea que lo que el bot guarda de la gente de un grupo puede pasar a otro por decisión de quien tiene el archivo y maneja el grupo al que llega, sin que lo apruebe el owner del bot. El archivo lo puede haber escrito cualquiera, así que el bot lo lee aparte y no toma nada de él por bueno: lo que no es como lo que él guarda queda afuera, y nada de lo que trae toca a otro grupo. No cambia si el bot está prendido o apagado en el grupo, lo que su owner configuró ahí ni quiénes pidieron ser espías.

## Stack

Node.js 22 o más nuevo · [Baileys](https://github.com/WhiskeySockets/Baileys) · better-sqlite3 · Gemini, con respaldo en Groq, OpenRouter, NVIDIA y Cerebras · yt-dlp · ffmpeg

## Instalación

### Qué hace falta

- **Node.js 22 o más nuevo** y npm.
- **git**, para clonar y para actualizar.
- **Python 3**: lo usa yt-dlp, y en Termux también hace falta para compilar better-sqlite3.
- **edge-tts** (opcional): la voz de Claudia para `.voz` y `.tts` (es-AR-ElenaNeural). Sin él, `.tts` usa Google y `.voz` queda en texto.
- **ffmpeg**: stickers, efectos de audio, `.toimg` y la conversión de la música.
- Un **número de WhatsApp para el bot**. Conviene que sea uno aparte y no el personal: si WhatsApp lo bloquea, se pierde ese número.
- Una **API key de Gemini** (gratis en [Google AI Studio](https://aistudio.google.com/apikey)). Sin ella el bot anda, pero no charla. Con la gratis anda todo menos la búsqueda de «¿Es verdad?», y Google usa lo que se le manda para mejorar sus productos (ver [Privacidad](#privacidad)).

yt-dlp no se instala a mano: el bot lo baja solo a `bin/` la primera vez que arranca y lo actualiza todos los días a las 5 de la mañana.

### 1. Paquetes del sistema

En Termux (Android):

```sh
pkg update && pkg upgrade
pkg install nodejs git python build-essential ffmpeg
pip install edge-tts   # opcional: la voz de Claudia (.voz y .tts)
```

En Linux (Arch, por ejemplo):

```sh
sudo pacman -S nodejs npm git python ffmpeg
pipx install edge-tts   # opcional: la voz de Claudia (.voz y .tts)
```

### 2. Clonar e instalar dependencias

```sh
git clone https://github.com/gauchitodev/ClaudIA.git
cd ClaudIA
```

En Termux, better-sqlite3 no trae binario precompilado para Android, así que npm lo compila al instalar, y node-gyp necesita una variable que Termux no define:

```sh
export GYP_DEFINES="android_ndk_path=''"
npm ci
```

Sin esa variable la instalación corta con un error de `android_ndk_path`, y un `npm ci` que falla no deja ningún paquete instalado, tampoco los que había. La variable dura lo que la sesión de Termux: en una nueva hay que definirla otra vez. En Linux alcanza con `npm ci`. La compilación en Termux tarda unos minutos.

better-sqlite3 va en la 13, que en Termux compila con esta misma receta. Como usa N-API, lo compilado sigue andando aunque un `pkg upgrade` cambie la versión de Node. Si algún día se cambia de versión, probar primero en Termux: cada tablet la vuelve a compilar al actualizar.

Baileys 7.3 dice aceptar better-sqlite3 solo hasta la 12, y lo usa nada más para una forma de guardar la sesión que el bot no usa. Con la 13 sus propias pruebas pasan igual, y ya está aceptado que la admita, en una versión que todavía no salió ([#3217](https://github.com/WhiskeySockets/Baileys/issues/3217)). Mientras tanto, `package.json` le indica a npm que Baileys use la del bot (`overrides`): sin eso npm se niega a instalar.

### 3. Configuración

```sh
cp config.example.toml config.toml
nano config.toml
```

Lo mínimo:

- `numberBot`: el número del bot con código de país, sin `+`, espacios ni guiones (por ejemplo `598991234567`). Si lo dejás vacío, el bot vincula con QR en vez de con código.
- `owners`: tu número (y el de quien quieras), en el mismo formato. Los owners tienen todos los permisos. El bot los reconoce por ese número: cuando un mensaje llega sin él, solo con la LID (el id con el que WhatsApp nombra a cada uno sin mostrar su número), los poderes van a la LID que WhatsApp confirma que tiene el número. Se lo pregunta al conectarse y cada 6 horas.
- `geminiApiKey`: la key de Gemini, que es la que usa la charla.

Las de Groq, OpenRouter, NVIDIA y Cerebras son el respaldo de la IA, y cada proveedor se usa solo si tiene su key. El resto es opcional y está explicado en el mismo archivo. `config.toml` está en `.gitignore` y nunca se sube.

Para dejarlo otra vez como viene, desde la consola (no hay un comando de WhatsApp que lo haga):

```sh
npm run restaurar-config
```

Conserva el número, los owners y las claves de IA, y vuelve al default todo lo demás: los modelos, la voz, el canal, la tarjeta del grupo, las colmenas, `mensajes` y el texto de `.faggi`. Antes dice qué cambia y pregunta (con `npm run restaurar-config -- --si`, no pregunta). El archivo anterior queda al lado, como `config.toml.anterior-<fecha>`, con las claves adentro: no lo compartas. También sirve si `config.toml` quedó con un error y no se puede leer: rescata lo que puede y dice qué falta. No toca lo que cada grupo tiene en `.config`. Si el bot está corriendo, hay que reiniciarlo para que la tome.

Los horarios del bot (la trivia, la pregunta del día, los cumpleaños, los cierres) van con la hora de Uruguay (`America/Montevideo`). Para usar otra zona, definí `TZ` en el entorno antes de arrancarlo; `.estado` muestra la que está usando.

### 4. Primer arranque y vinculación

```sh
npm start
```

- **Con `numberBot` completo**, a los pocos segundos aparece `🔑 CÓDIGO DE VINCULACIÓN: XXXX-XXXX`. En el teléfono del bot: WhatsApp → Dispositivos vinculados → Vincular un dispositivo → *Vincular con el número de teléfono* y escribís el código.
- **Con `numberBot` vacío**, aparece un QR en la terminal y se escanea desde el mismo menú. El primero dura un minuto y después va cambiando cada 20 segundos: se escanea el que esté en pantalla.

La sesión queda guardada en `botSession/sesion.db` y no hay que volver a vincular. Si se cierra la sesión desde el teléfono, el bot vacía esa carpeta y en el próximo arranque pide vincular de nuevo. **`botSession/` da acceso completo a la cuenta de WhatsApp: no la compartas ni la subas.** Por eso no va en los backups de la base. Para llevar el bot a otro lado se copia la carpeta entera, con el bot apagado: sus claves cambian con cada mensaje, y una copia de hace días ya no es la sesión que conoce WhatsApp.

La base de datos se crea sola en `database/database.db`.

### 5. Cookies de YouTube (opcional, pero recomendado)

YouTube suele bloquear las descargas de servidores y teléfonos sin sesión. Con un `cookies.txt` de una cuenta real en la raíz del proyecto, `.play`, `.video` e Instagram andan mucho mejor. Se exporta desde el navegador con una extensión tipo *Get cookies.txt LOCALLY*, en formato Netscape, estando logueado en YouTube (y en Instagram, si se quiere). Mejor usar una cuenta secundaria: esas cookies equivalen a la contraseña de la sesión. Está en `.gitignore`.

### 6. Dejarlo andando en segundo plano (Termux)

Android duerme a Termux si no se le avisa. Lo que usamos en la tablet:

1. `termux-wake-lock` para que no lo duerma, y en los ajustes de Android sacar a Termux de la optimización de batería.
2. Arrancarlo con `nohup` para que siga aunque se cierre la sesión:

   ```sh
   nohup npm start >> ~/claudia.log 2>&1 &
   ```

3. Para que arranque solo al prender el teléfono, instalar la app **Termux:Boot** (de F-Droid, igual que Termux), abrirla una vez y crear `~/.termux/boot/arrancar`:

   ```sh
   #!/data/data/com.termux/files/usr/bin/sh
   termux-wake-lock
   sleep 60   # que se conecte el wifi antes que WhatsApp
   cd ~/ClaudIA && nohup npm start >> ~/claudia.log 2>&1 &
   ```

   y darle permiso de ejecución con `chmod +x ~/.termux/boot/arrancar`.

4. Opcional, para ver la batería con `.bat` y en `.estado`, y para que el bot te avise por privado cuando le queda menos del 10 % sin cargar, o cargando pero bajando igual porque el cargador no da abasto (y de nuevo con menos del 5 %): `pkg install termux-api` y la app **Termux:API**, también de F-Droid (cada fuente firma sus versiones distinto, así que tiene que venir del mismo lugar que Termux).

`npm start` corre `start-process.js`, que relanza el bot solo si se cae. Si se cae apenas arranca (por ejemplo, si el código nuevo usa un paquete que no está instalado porque faltó el `npm ci`), espera cada vez más entre intentos, hasta 5 minutos, para no llenar el log. Y si los paquetes instalados no son los que pide `package-lock.json`, dice cuáles y con qué comandos se instalan. Ojo con el log: tiene volcados de las claves de la sesión de Baileys, así que no lo compartas entero.

### Actualizar

```sh
cd ~/ClaudIA
git pull --ff-only
npm ci   # si cambió package-lock.json (en Termux, con el GYP_DEFINES de arriba)
```

y reiniciar el bot: cortar el proceso de `main.js` alcanza, `start-process.js` lo vuelve a levantar con el código nuevo. Si los paquetes instalados no son los que pide `package-lock.json`, porque faltó el `npm ci`, el bot lo dice al arrancar, en el log y al owner por privado.

O desde WhatsApp: un owner le escribe `.actualizar` y el bot hace lo mismo que cuando lo pide una colmena (ver [Colmena](#colmena-opcional)). Trae el código nuevo solo si es un avance limpio y no hay archivos del código cambiados a mano (`git status` dice cuáles), y si cambian los paquetes, antes los instala con `npm ci` en una carpeta aparte: si eso falla, sigue como estaba. Los instala igual, aunque no haya código nuevo, si los que tiene no son los que pide `package-lock.json`, que es lo que pasa cuando el código se actualiza sin `npm ci`. Después se reinicia, y cuando vuelve avisa en ese mismo chat en qué versión quedó. Para reiniciarlo sin actualizar, un owner le escribe `.reiniciar`: si hay una actualización en curso, espera a que termine, y también avisa cuando vuelve.

### Si el bot no lee a alguna gente

Hasta la 7.2.4, Baileys le abría una sesión nueva al teléfono de una persona cuando volvía a pedirle a WhatsApp sus dispositivos, que al enviar es cada cinco minutos ([#2901](https://github.com/WhiskeySockets/Baileys/issues/2901), [#3219](https://github.com/WhiskeySockets/Baileys/issues/3219)). Las sesiones se apilan y se dañan: a esa gente los mensajes del bot le pueden quedar en «Esperando el mensaje», y el bot puede dejar de leer lo que mandan (`Bad MAC` en el log). La 7.3.1, la que usa el bot, solo lo hace la primera vez que asocia el número de alguien con su LID, o cuando esa LID cambia. Así sale contra un servidor de prueba (`test/sesiones-de-baileys.mjs`); contra WhatsApp mismo no se probó. `.estado` dice qué Baileys hay, y el log lo dice cada vez que el bot arranca.

Las sesiones que ya quedaron rotas no se arreglan al actualizar. Si el bot sigue sin leer a alguna gente, hay que volver a vincular: cerrar la sesión desde el teléfono (Dispositivos vinculados) y arrancar de nuevo. Los datos del bot no se pierden.

## Colmena (opcional)

Una colmena es un servidor que lleva la lista de instalaciones de Claudia y cómo anda cada una, para quien ayuda a mantener varias. Cada Claudia sigue andando sola: conectarla es decisión de su owner, y viene apagada.

Para conectarla, mandale al bot por privado la dirección de la colmena y el código que te pase quien la lleva: `.colmena conectar colmena.example.org ABCD-EFGH-JKMN`. El código sirve una sola vez. La dirección va sin `https://` o con él, y con `http://` solo si no hay otra (entonces lo que le manda viaja sin cifrar, y lo avisa). No hace falta tocar `config.toml` ni reiniciar: la colmena queda guardada con sus credenciales.

La dirección también puede ir en `config.toml`, y entonces alcanza con `.colmena conectar ABCD-EFGH-JKMN`:

```toml
[colmena]
servidor = "https://colmena.example.org"
```

Conectada, cada cinco minutos le manda a ese servidor lo que muestra `.estado` (versión, Baileys, cuánto hace que está encendida y conectada, cuántos grupos, usuarios y plugins, batería, reenvíos que no pudo hacer, memoria) y en qué commit está el código. También cuánto se usó en cada uno de los últimos siete días: cuántos mensajes hubo en sus grupos, cuántos mandó ella y de qué tipo, cuántos comandos se corrieron y cuáles fueron los diez más usados. Son totales de toda la instalación. No manda nada de lo que se dice ni de quién: ni nombres, ni números, ni mensajes, ni qué grupos son. El servidor solo contesta, y lo único que le dice al bot es cada cuánto avisar (y, si el owner lo prende, los pedidos de abajo).

`.colmena` muestra a cuál está conectada y cómo le fue al último aviso, y `.colmena salir` la saca y borra sus credenciales, que están en `database/colmena.json`, fuera de la base y de sus backups.

Una colmena puede ofrecer apps: comandos que corren en su servidor en vez de en el bot, así que una nueva llega sin actualizar nada. Tampoco entran solas:

1. El owner mira las que hay con `.colmena apps` y aprueba la que quiera con `.colmena aprobar <app>`. Aprobada, ya anda por privado. `.colmena revocar <app>` la saca.
2. En cada grupo, un admin la prende con `.apps <app> on` y la apaga con `off`. `.apps` muestra las que hay y cómo se usan.

Cuando alguien usa un comando de una app, al servidor le llega el comando y lo que escribió después, sin las menciones, y nada más: ni quién fue ni en qué chat. La respuesta sale como texto, sin mencionar a nadie. Un comando propio de Claudia siempre gana: una app que use un nombre que ya existe no se puede aprobar.

Una Claudia puede estar en más de una colmena, cada una llevada por otra persona. La de `[colmena]` se llama `principal`, y cada una de más va en su sección, con el nombre que después se escribe en los comandos (minúsculas, números y guiones):

```toml
[colmenas.trabajo]
servidor = "https://otra.example.net"
```

Otra colmena también se suma con su dirección, sin tocar `config.toml`: `.colmena conectar otra.example.net CÓDIGO`. Esa se nombra por su dirección.

Con una sola, todo se escribe como arriba. Con varias, `.colmena` las muestra todas, y lo que es de una lleva su nombre después de la orden: `.colmena conectar trabajo CÓDIGO`, `.colmena debug trabajo todo`, `.colmena trust trabajo`, `.colmena chats trabajo on`, `.colmena devmode trabajo on`, `.colmena salir trabajo` (o `.colmena trust otra.example.net`, para una conectada por su dirección). Cada colmena tiene lo suyo por separado:

- Su token va solo a ella, y a cada una se le avisa a su ritmo. A ninguna se le cuenta nada de las otras: ni que existen, ni sus apps (tampoco entre los comandos más usados).
- Lo que el owner le deja pedir a quien lleva una no vale para las demás: una colmena nueva arranca con `debug` y `chats` apagados, y nunca se prenden para todas a la vez. Lo mismo con los avisos de lo que pide: callar los de una no calla los de las otras. Las acciones corren de a una, las pida quien las pida, y si dos piden reiniciar al mismo tiempo se reinicia una sola vez.
- `.colmena apps` muestra las de todas, y `.colmena aprobar <app>` aprueba la de la colmena que la ofrece; si la ofrecen dos, hay que decir de cuál: `.colmena aprobar trabajo <app>`. Como los comandos de todas se escriben igual, entre las aprobadas no puede haber dos apps con el mismo nombre ni con un mismo comando: queda la que se aprobó primero, y para cambiarla hay que sacarla con `.colmena revocar`. Cada comando va a la colmena de su app, y a ninguna otra.

Quien lleva la colmena también le puede pedir cosas a una Claudia, para ver qué le pasa sin pedirle capturas a su owner. Viene apagado, y el owner decide hasta dónde:

- `.colmena debug diagnosticos` deja pedirle diagnósticos, que solo leen: su registro (lo que escribe en la consola, que se guarda en memoria y limpio: sin lo que parezca una clave o un token, sin los bytes de un buffer, y de un número largo, como un teléfono, solo los últimos tres dígitos; puede traer datos sin anonimizar), en qué commit está el código y qué archivos tiene cambiados, sus versiones, disco y memoria, y de cada grupo en el que está, su nombre y su ID de WhatsApp, cuántos participantes tiene, si ella es admin, si la apagaron ahí o en qué modo está, y cuántos mensajes hubo en la semana (no quiénes están).
- `.colmena debug todo` deja pedirle además dos acciones: reiniciarla y actualizarla. Actualizar es traer el código nuevo de su rama y reiniciar, y solo lo hace si es un avance limpio (`--ff-only`) y no hay archivos del código cambiados a mano. Si la actualización cambia los paquetes (no alcanza con el número de versión de `package-lock.json`, que cambia en cada versión), o si los que tiene instalados no son los que pide `package-lock.json` (y en ese caso aunque no haya código nuevo), antes los instala con `npm ci` en una carpeta aparte, `actualizacion.tmp`, y recién cuando terminan los pone en lugar de los de antes: si la instalación falla, el bot sigue como estaba. En Termux eso tarda unos minutos, y usa el `GYP_DEFINES` de arriba.
- `.colmena trust` es `.colmena debug todo` en una palabra, y además prende los chats (abajo) y vuelve a prender los avisos y el registro local si estaban apagados; contesta solo «Trusted.».
- `.colmena devmode on` comando para desarrolladores de la colmena. Acceso de confianza, pide confirmación (NO usar sin entender).
- `.colmena debug off` lo apaga, y `.colmena debug` muestra cómo está y lo último que le pidieron.

Aparte, y solo si el owner lo prende, quien lleva la colmena le puede pedir los últimos mensajes de uno de sus grupos (los que pida; 10 si no dice cuántos), para ver qué pasó ahí:

- `.colmena chats on` lo deja, y `.colmena chats off` lo apaga, como viene. `.colmena trust` y `.colmena devmode on` también lo prenden; `.colmena debug`, no. `.colmena chats` muestra cómo está y los últimos grupos que leyó.
- El grupo se pide por su ID de WhatsApp, el que da el diagnóstico de los grupos, y tiene que ser uno en el que ella está. La cantidad la dice la colmena en el mismo pedido (`count`), sin tope de Claudia más allá de lo que tenga en memoria en ese chat; si no dice una que sirva (un entero positivo), van 10. De uno donde la apagaron o que el owner baneó no guarda lo que se dice, así que no hay nada para leer.
- Llegan como los tiene en su memoria de los chats: cada uno con la fecha, quién lo escribió (con el nombre que ella tiene) y el texto, con las menciones como nombres. De una foto, un audio o un sticker va solo la marca, nunca el archivo.
- Si se piden anónimos, van sin nombres ni números. Cada persona es «Persona 1», «Persona 2», en el orden en que aparecen, y ella es «Claudia». Una mención de alguien que no escribió ninguno de esos mensajes es «alguien», y los números largos y los correos van tapados. Lo que alguien escriba de otro con palabras queda como lo escribió.
- Si el pedido trae `numbers` (y no va anónimo), cada autor va además con el número y el JID/LID que ella tiene de él, del grupo o de cuando escribió; si de alguien solo tiene el LID, va solo el LID. El aviso al owner y la nota dicen «con nombres y números».
- De cada grupo que lee, el owner recibe un aviso por privado que dice cuál fue y cómo, salvo en devmode (abajo).

Son pedidos de una lista fija que está escrita en el bot (`lib/colmena-pedidos.js`): por la colmena viaja solo el nombre del pedido (y en uno de los chats, el ID del grupo, si va anónimo y cuántos), así que no hay forma de mandarle un comando propio. El pedido llega en la respuesta a su aviso, y cada uno se revisa contra lo que el owner permite en el momento en que llega. Para que no espere al próximo aviso (hasta cinco minutos), mientras el owner deja pedirle algo Claudia tiene abierto el timbre de esa colmena: una conexión que ella abre y el servidor deja abierta para decirle, apenas le piden algo, que hay un pedido. Entonces avisa en ese momento; por el timbre no llega nada más. Si no anda (un servidor que todavía no lo tiene, una red que corta la conexión), el pedido espera el próximo aviso, y `.colmena debug` dice por qué. La colmena lo repite con cada aviso hasta saber qué salió, porque una respuesta se puede perder: una acción que llega de nuevo no se hace otra vez (queda anotada en `database/colmena.json` antes de empezarla), solo se vuelve a contestar. De cada acción y de cada chat que lee, el owner recibe un aviso por privado; de los diagnósticos, como mucho uno por hora. Conectarse a otra colmena deja apagados de nuevo los diagnósticos, las acciones y los chats, y prendidos los avisos.

Esos avisos vienen prendidos y no hay un comando aparte para callarlos: `.colmena trust` los prende, `.colmena devmode on` los apaga junto con el resto de la sesión y `.colmena devmode off` los vuelve a prender; mientras están callados `.colmena debug` y `.colmena chats` lo dicen también. Callados, los pedidos se hacen igual, según lo que permitan `debug` y `chats`, pero con `devmode` prendido no queda anotado ningún pedido nuevo (fuera de devmode, quedan donde los muestran `.colmena debug` y `.colmena chats`). Los cambia solo el owner, por `trust`/`devmode`: `.colmena debug` no los toca, ningún pedido de la colmena puede cambiarlos, y la colmena no se entera cuando cambian ni va en el estado que Claudia le manda. El «Arranqué» que manda Claudia al reiniciarse no es de la colmena y sigue llegando.

El registro va entero: lo último que escribió en la consola, hasta 500 KB (unas miles de líneas), con líneas de hasta 4000 caracteres y la traza entera de cada error. Sobrevive a sus reinicios como la memoria de los chats, porque `start-process.js` guarda una copia: lo de antes de reiniciarse, actualizarse o caerse sigue ahí, con una línea que dice cómo terminó el proceso y, si se cayó, el error que lo tiró. Nunca va al disco, así que un reinicio de la tablet o de Termux, o volver a correr `npm start`, lo vacía.

## Tests y lint

`npm test` corre la suite con el test runner de Node contra una base SQLite temporal, y `npm run lint` corre ESLint. Las dos cosas corren solas en GitHub Actions, en Node 22, 24 y 26, en cada push a `main` y en cada pull request.

Lo que dice `.menu` de cada comando está en su plugin (`plugin.menu`, explicado en [core/README.md](core/README.md#el-menú)), así que uno nuevo entra al menú con su propio archivo. Los temas, sus notas y su orden están en `lib/menu.js`, y el menú de compraventa, en `lib/menu-ventas.js`.

`npm run comandos` vuelve a generar [docs/comandos.md](docs/comandos.md) desde ahí. Si se toca una línea del menú y no se regenera la guía, un test lo avisa.

## El core

`core/` es el núcleo del bot: la conexión con WhatsApp y el motor (comandos, permisos, hooks y plugins). Está armado para poder irse a un repo propio: no importa nada de ClaudIA, y ClaudIA lo usa por su nombre, `#core`. Cómo se arma un bot con él y cómo se separa está en [core/README.md](core/README.md).

## Entrenar el detector de intención

En un grupo en modo compraventa, lo que las reglas no leen como un aviso ni como un pedido lo mira un clasificador chico (`lib/intencion.js`): una sola capa sobre las palabras y los pedazos de palabras del mensaje, que dice si parece una venta, un pedido o nada. Corre en JavaScript puro, sin dependencias, y sus pesos son `lib/intencion-modelo.json` (64 KB). No publica nada: cuando está seguro (0,9 o más), el bot le cuenta a quien escribió cómo publicarlo o cómo dejarlo anotado, una sola vez por persona.

Para volver a entrenarlo hacen falta mensajes etiquetados a mano, en un JSON así:

```json
[{ "texto": "$ 300", "clase": "vender", "autor": 12, "fecha": "2026-10-03T22:30:00" }]
```

- `clase`: `vender` (ofrece algo concreto, o es el precio de lo que muestra una foto), `comprar` (pregunta quién vende, tiene o hace algo, o dice que lo busca) o `nada` (todo lo demás: las condiciones de una venta sin la cosa, una pregunta a un vendedor, una respuesta a alguien, la charla).
- `autor`: cualquier cosa que distinga a una persona de otra (un número alcanza). Sirve para medir con gente que el modelo no vio, y para no darle peso a lo que escribió una sola persona.
- `fecha`: opcional. Con ella también mide sobre el último tercio de los mensajes, entrenando con los anteriores.

```bash
npm run intencion -- ruta/mensajes.json           # mide, entrena con todos y escribe los pesos
npm run intencion -- ruta/mensajes.json --medir   # solo mide
```

Ese archivo de mensajes no va al repo: es lo que escribió la gente de un grupo. Al repo van solo los pesos. Después de entrenar, `npm test` avisa si el modelo nuevo dejó de leer lo más claro (`test/intencion.test.mjs`), y hay que reiniciar el bot, que lee los pesos una sola vez.

## Claudia:

<p align="center">
  <img src="assets/claudia-solaire.jpg" height="250" alt="Bender como Solaire de Dark Souls, con los brazos en alto al sol">
  <img src="assets/claudia-leyendo.jpg" height="250" alt="Bender leyendo un papel frente a una multitud">
  <img src="assets/claudia-sagrado-corazon.jpg" height="250" alt="Bender como la estampa del Sagrado Corazón">
</p>

<p align="center"><sub>Imágenes por <a href="https://github.com/TheShrekMaster">@TheShrekMaster</a>.</sub></p>

Esta es la foto de perfil que usamos para Claudia en WhatsApp:

<p align="center">
  <img src="assets/profile_picture_claudia.jpg" height="250" alt="Retrato de una mujer de pelo corto hecha de código verde brillante, estilo Matrix, dentro de un círculo sobre un fondo de caracteres que caen">
</p>

## Related Projects

- [ClaudIA-CS1.6](https://github.com/NicolasBentancur/ClaudIA-CS1.6), de [@NicolasBentancur](https://github.com/NicolasBentancur): plugin de Counter-Strike 1.6 (AMX Mod X) basado conceptualmente en este proyecto. Lleva a Claudia al chat del juego, con IA, economía en URU Coins, casino y ajedrez en la ventana MOTD.
- [ClaudIA-Minecraft](https://github.com/gauchitodev/ClaudIA-Minecraft), de [@gauchitodev](https://github.com/gauchitodev): plugin de Paper más un servicio en Node que importa la personalidad, la IA, la trivia, el clima y la RAE de este repo. Lleva a Claudia al chat de un server de Minecraft Java, con música de YouTube que suena para todos sin mods, UruCoins propias y un lobby para elegir mapas.

## Foto de perfil alternativa

Otra opción de foto de perfil, por si la querés usar en tu instalación. Es la que lleva la Claudia de staging, donde probamos las funciones nuevas:

<p align="center">
  <img src="assets/profile_picture_claudia_anime.jpg" height="120" alt="Claudia en versión anime, con cuernos, vincha con moño y las manos en los cachetes, hecha de luz y código verde brillante, dentro de un círculo sobre un fondo de caracteres que caen">
</p>

<p align="center"><sub>Imagen por <a href="https://github.com/Cristian-Sarazola">@Cristian-Sarazola</a>.</sub></p>

<p align="center">
  <img src="assets/claudia-onichan.png" width="250" alt="Mensaje de WhatsApp de Agustina Finocchietti, a las 02:13: «ay mira una claudia onichan»">
</p>

<p align="center"><sub>Agustina Finocchietti (<a href="https://github.com/iN1cB4rb">@iN1cB4rb</a>)</sub></p>

## Nota

Es un proyecto personal, hecho a medida de un grupo en particular, así que no pretende ser una plantilla genérica. Si llegaste hasta el código, bienvenido/a: cualquier sugerencia suma.

Las imágenes de `assets/` en las que aparece Bender, de *Futurama*, incluido el banner, las hizo [@TheShrekMaster](https://github.com/TheShrekMaster). No están cubiertas por la licencia MIT del código: los derechos de las imágenes son de su autor y los del personaje, de sus respectivos propietarios.

Lo mismo vale para la foto de perfil en versión anime (`assets/profile_picture_claudia_anime.jpg`), que hizo [@Cristian-Sarazola](https://github.com/Cristian-Sarazola) y está inspirada en Kanna Kamui, de *Miss Kobayashi's Dragon Maid*.
