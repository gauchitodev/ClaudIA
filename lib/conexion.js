import { crearConexion } from "#core/whatsapp/conexion";

// ClaudIA's WhatsApp connection (crearConexion, core/whatsapp/conexion.js), in one place: the socket (conexion.client),
// how the connection is doing, and who the bot is by it. Nothing else is imported here: the database asks this file who
// the bot is, and so does lib/identidad.js, which the database can't ask (that one asks the database).
export const { conexion, idsDelBot, lidDelBot, nombreDelBot } = crearConexion();

// The channel of config.toml's [canal] as WhatsApp gives it on connect, { jid, nombre } (lib/canal.js's
// resolverCanalDeConfig): the bot's channel when the owner chose none with .setcanal.
conexion.canal = null;
