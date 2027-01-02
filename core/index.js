// The core's door: what a bot takes from it. What isn't here is the core's own, and may change from one version to the
// next.
export { crearRegistro, losQueAtienden, todosLlevan, hooksEnOrden } from "./registro.js";
export { crearCargador, RECARGA } from "./cargador.js";
export { crearDespachador, CORTAR, cortarTras, VIEJO_S } from "./despachador.js";
export { crearMenu, temasDelMenu } from "./menu.js";
export { PREFIJOS, limpiarNombre, limpiarPalabra, leerInterruptor, leerEntero, parsearComando, pareceComando, comandoDeclarado, comandosDelPlugin, nombresDelComando, agruparPor, esComando, normalizarComando } from "./comandos.js";
