# claudia-core

El motor de ClaudIA: recibe un mensaje, ve qué comando es, quién puede usarlo y qué plugins lo atienden. No sabe nada de WhatsApp, de la base de datos ni de ninguna función de ClaudIA: todo eso se lo pasa el bot que se arma encima.

Vive en esta carpeta, pero ya es un paquete: tiene su `package.json`, sus pruebas y una sola puerta (`index.js`). ClaudIA lo usa por su nombre, `#core`, como si viniera de afuera.

## Armar un bot

```js
import { crearRegistro, crearCargador, crearDespachador } from "claudia-core";

const registro = crearRegistro();
await crearCargador({ registro }).loadPlugins("./plugins/");

const client = { sendText: async (chat, texto) => console.log(texto) };
const atender = crearDespachador({
  registro,
  quienEs: ({ m }) => ({ isAdmin: m.sender === "ana" }),
  textos: { onlyAdmin: "Eso es solo para los admins." },
});

await atender(client, { chat: "sala", sender: "ana", isGroup: true, text: ".hola gente" });
```

Todo lo que recibe `crearDespachador` está explicado arriba de la función, en `despachador.js`. Si le llega un nombre que no conoce, no arranca: una etapa mal escrita dejaría afuera, sin avisar, los pasos que callan a un silenciado o a un baneado.

## Escribir un plugin

```js
// plugins/hola.js
const plugin = { cmd: ["hola", "saludar"], onlyGroup: true };
plugin.run = async (m, { client, text }) => client.sendText(m.chat, `¡Hola, ${text}!`, m);
export default plugin;
```

| Campo | Para qué |
|---|---|
| `cmd` | Los nombres del comando, en minúscula y sin acentos. |
| `comandos` | Cuáles de esos nombres son un mismo comando, si el plugin atiende varios. |
| `run(m, c)` | Lo que hace el comando. `c` trae `client`, `command`, `text`, `args` y lo que devuelven `datosDe` y `quienEs`. |
| `before(m, c)` | Un hook: ve los mensajes, sean comandos o no. |
| `onlyOwner`, `onlyGroup`, `botAdmin`, `onlyAdmin`, `onlyMod` | Quién puede usarlo y dónde. |
| `moderacion`, `trasModeracion`, `jugadas`, `alFinal` | Cuándo le toca a su `before` (`hooksEnOrden`, en `registro.js`). |

## Reglas de la carpeta

- Nada de acá importa algo de afuera, salvo los módulos de Node.
- El resto del repo entra solo por `#core`.

Las dos las controla el lint (`eslint.config.js`).

## Pasarlo a su propio repo

Ensayado el 1/1/2027 con la suite entera: en ClaudIA cambian `package.json` y el lock, y ningún archivo de código.

1. En ClaudIA, `git subtree split --prefix=core -b core-solo` deja la carpeta con su historia en una rama. En el repo nuevo, vacío: `git pull <ruta a ClaudIA> core-solo`.
2. Sacarle `"private": true` a su `package.json` y publicarlo en npm.
3. En ClaudIA, borrar `core/`, cambiar `"#core": "./core/index.js"` por `"#core": "claudia-core"`, sumar `claudia-core` a las dependencias con su versión exacta y quitar `core/test/*.test.mjs` de `test` y `test:ci`. Las reglas de `core/` en `eslint.config.js` y su prueba en `test/frontera.test.mjs` quedan de más.

Tiene que ser por npm. Con npm 12, una dependencia por git o por URL no se instala y `.actualizar` falla (el bot sigue en la versión que tenía); con un submódulo de git, `.actualizar` deja al bot sin el core y no vuelve a arrancar.
