# claudia-core

El núcleo de ClaudIA, para armar un bot de WhatsApp encima. Se conecta y vuelve solo cuando se corta, espacia lo que manda para no parecerle spam a WhatsApp, sabe quién es quién, y le da cada mensaje a los plugins que corresponden, según quién puede usar cada comando.

No sabe nada de ClaudIA: ni de su base de datos ni de ninguna de sus funciones. Todo lo propio de un bot se lo pasa ese bot.

Vive en esta carpeta, pero ya es un paquete: tiene su `package.json`, sus pruebas y sus reglas de lint. ClaudIA lo usa por su nombre, `#core`, como si viniera de afuera.

## Armar un bot

```json
{
  "name": "mi-bot",
  "private": true,
  "type": "module",
  "dependencies": { "claudia-core": "0.1.0" },
  "overrides": { "@whiskeysockets/baileys": { "better-sqlite3": "^13.0.3" } },
  "allowScripts": { "better-sqlite3": true }
}
```

`overrides` y `allowScripts` van en el `package.json` del bot, que es el único del que npm los lee. Con `overrides`, Baileys usa el mismo better-sqlite3 que el core, en lugar de instalar otro. `allowScripts` hace falta en Termux: better-sqlite3 no trae binario para Android, así que se compila al instalar, y npm 12 no lo permite sin eso.

En Termux, además, después del primer `npm install` hay que correr `npm ci`, porque npm lo compila solo cuando instala desde `package-lock.json`:

```sh
export GYP_DEFINES="android_ndk_path=''"
npm ci
```

```js
// bot.js
import { crearCargador, crearDespachador, crearMenu, crearRegistro } from "claudia-core";
import { crearWhatsApp } from "claudia-core/whatsapp";

const whatsapp = crearWhatsApp({ owners: ["59899111222"] });

const registro = crearRegistro();
const cargador = crearCargador({ registro });
await cargador.loadPlugins("./plugins/");
cargador.watchPlugins("./plugins/");
registro.plugins.menu = crearMenu({ registro }); // .menu, con lo que dice cada plugin

const atender = crearDespachador({
  registro,
  transporte: whatsapp.transporte,
  quienEs: whatsapp.quienEs,
  textos: {
    onlyOwner: "Eso es solo para mi dueño.",
    onlyAdmin: "Eso es solo para los admins.",
    onlyGroup: "Eso es para los grupos.",
    botAdmin: "Para eso me tienen que hacer admin.",
  },
});

await whatsapp.conectar({ mensaje: atender });
```

La primera vez muestra un QR para escanear o, si se le pasa `numero`, un código para escribir en el teléfono. La sesión queda en `botSession/`: esa carpeta es la cuenta, y no se comparte ni se sube a ningún lado.

El bot termina con 1 cuando hay que volver a arrancarlo, y con 0 cuando no: WhatsApp cerró la sesión, o lo rechazó varias veces seguidas. En una terminal alcanza con `until node bot.js; do sleep 5; done`.

Los audios necesitan FFmpeg instalado. Lo que pasa por `tmp/` lo vacía el bot, cuando le convenga.

Todo lo que reciben `crearWhatsApp`, `crearDespachador` y `crearMenu` está explicado arriba de cada función (`whatsapp/index.js`, `despachador.js`, `menu.js`). Si les llega un nombre que no conocen, el bot no arranca: una etapa mal escrita dejaría afuera, sin avisar, los pasos que callan a un silenciado o a un baneado.

## Escribir un plugin

```js
// plugins/hola.js
const plugin = { cmd: ["hola", "saludar"], onlyGroup: true };
plugin.menu = { tema: "charla", uso: ".hola [nombre]", emoji: "👋", hace: "Saluda a alguien, o a todos." };
plugin.run = async (m, { client, text }) => client.sendText(m.chat, `¡Hola, ${text || "gente"}!`, m);
export default plugin;
```

| Campo | Para qué |
|---|---|
| `cmd` | Los nombres del comando, en minúscula y sin acentos. |
| `comandos` | Cuáles de esos nombres son un mismo comando, si el plugin atiende varios. |
| `run(m, c)` | Lo que hace el comando. `c` trae `client`, `command`, `text`, `args` y lo que devuelven `datosDe` y `quienEs`. |
| `before(m, c)` | Un hook: ve los mensajes, sean comandos o no. |
| `onlyOwner`, `onlyGroup`, `botAdmin`, `onlyAdmin`, `onlyMod` | Quién puede usarlo y dónde. |
| `estado` | Lo que recuerda de un mensaje a otro: una función que lo arma la primera vez. |
| `menu` | Lo que dice el menú de sus comandos: un renglón, o una lista. |
| `moderacion`, `trasModeracion`, `jugadas`, `alFinal` | Cuándo le toca a su `before` (`hooksEnOrden`, en `registro.js`). |

### Qué trae un mensaje

| De `m` | Qué es |
|---|---|
| `text`, `sender`, `chat`, `isGroup` | Qué dice, quién lo mandó y dónde. |
| `quoted` | El mensaje al que responde. |
| `adjunto` | Lo que trae además del texto: `{ tipo, contenido, unaVez, bytes, segundos }`. El tipo es `foto`, `video`, `gif`, `audio`, `sticker`, `archivo`, `ubicacion`, `contacto` o `encuesta`. El tamaño y la duración son los que dice quien lo mandó. |
| `edicion` | Si corrige otro mensaje: `{ id, contenido, texto }`, el `id` de ese mensaje y lo que dice ahora. |
| `borrado` | Si borra otro mensaje: `{ id }`. |
| `pieza` | Si es parte de otro, como cada foto de un álbum: `{ de, album }`. |

Lo que no corresponde es `null`. Una edición y un borrado llegan a `before` como cualquier mensaje, pero con `m.text` vacío. Antes de darle valor a una edición conviene mirar que `m.sender` sea quien escribió el original: eso lo cuida el WhatsApp de cada uno, no el core.

Una foto de «ver una vez» le llega al bot sin nada adentro. Solo la ve cuando alguien la cita, en `m.quoted.adjunto`, con `unaVez` en `true`. Quién puede recuperarla lo decide cada bot:

```js
if (m.quoted?.adjunto?.unaVez && !isAdmin) return client.sendText(m.chat, "Esa foto era para ver una sola vez.", m);
```

### Lo que recuerda un plugin

Cada vez que se guarda el archivo de un plugin, `watchPlugins` lo carga de nuevo y sus variables empiezan de cero. Lo que tiene que seguir, como una partida a medias, va en `estado`:

```js
// plugins/turno.js
const plugin = { cmd: ["turno"], onlyGroup: true, estado: () => new Map() };
plugin.run = async (m, { client, estado }) => {
  const turno = (estado.get(m.chat) || 0) + 1;
  estado.set(m.chat, turno);
  return client.sendText(m.chat, `Tenés el turno ${turno}.`, m);
};
export default plugin;
```

`run` y `before` reciben siempre el mismo, aunque se recargue el archivo. Dura hasta que se reinicia el bot: lo que tenga que durar más va en una base de datos. Y si el plugin pasa a guardar otra cosa, hay que reiniciar, porque sigue recibiendo lo que ya había.

El resto del bot lo encuentra por el nombre del archivo, con `registro.estadoDe("turno", () => new Map())`.

### El menú

El menú se arma con lo que trae cada plugin, cuando alguien lo pide. Un comando nuevo aparece con solo agregar su archivo, y uno que no cargó no aparece.

| De un renglón | Qué es |
|---|---|
| `tema` | En qué tema va. Sin él, en «Comandos». |
| `uso` | Cómo se escribe, con el punto adelante: `.clima <ciudad>`. |
| `emoji` | El que va al lado. |
| `hace` | Para qué sirve: un texto, o una función que lo arma cada vez y recibe el prefijo. |
| `tras` | El comando que va justo antes en el tema. Sin él, al final. |

`crearMenu` arma el `.menu`: muestra todo, o un tema solo (`.menu juegos`), y a cada uno lo que su rol le deja usar. Los temas salen de los renglones. Para darles orden, título, emoji o una nota se le pasan en `temas`:

```js
crearMenu({
  registro,
  titulo: "🤖 *Mi bot*",
  temas: [{ clave: "juegos", titulo: "Para jugar", emoji: "🎮", nota: "De a uno por vez.", orden: ["ttt", "dado"] }],
});
```

Un bot que quiera un menú a su manera, como ClaudIA, lo arma con `temasDelMenu(registro.plugins, { temas, prefijo })`, que devuelve los temas con sus renglones.

## Las piezas

El motor (`claudia-core`) y la mitad de WhatsApp (`claudia-core/whatsapp`) no se importan entre sí: se puede usar uno sin la otra. `crearWhatsApp` arma la mitad de WhatsApp entera. Un bot que quiera armarla a su manera, como ClaudIA, toma cada pieza de `claudia-core/whatsapp/<pieza>`:

| Pieza | Qué hace |
|---|---|
| `conectar` | Abre la conexión, vincula el número, vuelve cuando se corta y entrega lo que llega. |
| `conexion` | El socket de ahora, cómo anda la conexión y quién es el bot. |
| `transporte` | Los mensajes de WhatsApp como los pide el despachador, y quién es cada uno en el grupo. |
| `wa-socket` | El cliente (`sendText`, `sendFile`…) y los mensajes (`m.text`, `m.quoted`, `m.download()`, `m.react()`…). |
| `contenido` | Qué trae un mensaje: su texto, su adjunto, qué corrige o borra y de qué es parte. |
| `envios`, `ritmo`, `difusion` | Lo que manda el bot: cuándo le toca salir y dónde se calla. |
| `cache-grupos` | Quién está en cada grupo y quién es admin, sin preguntarle a WhatsApp cada vez. |
| `identidad`, `owners`, `libreta` | Quién es quién, por su LID y por su número, y quiénes son los dueños. |
| `sesion`, `instancia` | La sesión guardada, y que no haya dos bots usándola. |
| `reconexion`, `reenvios`, `tandas`, `ediciones` | Cuánto esperar para volver, lo que piden mandar de nuevo, el orden de lo que llega junto y las ediciones que llegan cifradas. |
| `vista-unica`, `ffmpeg` | Cuáles son las fotos de «ver una vez», y los audios. |
| `version-wa`, `version-baileys`, `baileys` | Con qué versiones corre, y lo que un bot necesita de Baileys. |

Baileys se pide siempre por `claudia-core/whatsapp/baileys`, nunca directo: con dos copias, un mensaje hecho por una no le sirve a la otra.

### Con una base de datos propia

Sin otra cosa, el bot se acuerda de quién es quién mientras está prendido. Uno con base de datos le pasa a `crearWhatsApp` su propia `libreta`: seis funciones, explicadas en `whatsapp/libreta.js`. Si falta alguna, no arranca y dice cuál.

Esas seis contestan en el momento, sin promesas. Si la base tarda en contestar, como PostgreSQL o una API, conviene no pasarle una libreta, para que use la de memoria, y traer los datos en `datosDe`: lo que recibe `crearDespachador` puede contestar con una promesa, menos el `transporte`.

## Reglas de la carpeta

- El motor (`*.js`) importa solo lo suyo y los módulos de Node.
- La mitad de WhatsApp (`whatsapp/`) importa solo lo suyo, `conocidos.js`, los módulos de Node y los paquetes de este `package.json`.
- Ninguna de las dos importa nada de ClaudIA, ni guarda nada en `globalThis`.
- El resto del repo entra solo por `#core`.

Las controla el lint: las tres primeras, `eslint.config.mjs`; la última, el `eslint.config.js` de ClaudIA.

## Pasarlo a su propio repo

Ensayado el 1/1/2027 con las dos mitades y todas las pruebas: en ClaudIA cambian `package.json` y el lock, y ningún archivo de código.

1. En ClaudIA, `git subtree split --prefix=core -b core-solo` deja la carpeta con su historia en una rama. En el repo nuevo, vacío: `git pull <ruta a ClaudIA> core-solo`.
2. En su `package.json`, sacar `"private": true` y sumar el `overrides` y el `allowScripts` de arriba, que ahí también es la raíz. Después, publicarlo en npm.
3. En ClaudIA:
   - borrar `core/` y `test/core-en-su-carpeta.test.mjs`, que mira la carpeta;
   - en `imports`, `"#core": "claudia-core"`, `"#core/whatsapp": "claudia-core/whatsapp"` y `"#core/whatsapp/*": "claudia-core/whatsapp/*"`;
   - en las dependencias, sumar `claudia-core` con su versión exacta y sacar Baileys, pino y qrcode-terminal, que vienen con él;
   - quitar `core/test/*.test.mjs` de `test` y `test:ci`.

Tiene que ser por npm. Con npm 12, una dependencia por git o por URL no se instala y `.actualizar` falla (el bot sigue en la versión que tenía); con un submódulo de git, `.actualizar` deja al bot sin el core y no vuelve a arrancar.
