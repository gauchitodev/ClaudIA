// A bot's connection, in one place: the socket, how it's doing, and who the bot is by it. conectar.js makes a new
// socket on each reconnect, so whoever needs it asks here each time and doesn't keep one: one kept from before a
// reconnect is closed.
//
// No imports and nothing done on load: whatever keeps the bot's data asks here who the bot is, and it has to be able to
// without bringing the rest of WhatsApp's side along.
export function crearConexion() {
  const conexion = {
    // The socket (wa-socket.js): the one made last.
    client: null,
    // Whether the connection is open.
    botConectado: false,
    // When it last opened, and when it went down, while it's down.
    horaConexion: 0,
    horaCaida: 0,
    // The WhatsApp Web version the bot says it is, [2, 3000, …], once it's known (version-wa.js).
    versionWA: null,
  };

  // Who the bot is, by its connection: its two ids (wa-socket.js takes the device out of them), its LID and its name.
  const idsDelBot = (client = conexion.client) => [client?.user?.lid, client?.user?.jid].filter(Boolean);
  const lidDelBot = (client = conexion.client) => client?.user?.lid;
  const nombreDelBot = (client = conexion.client) => client?.user?.name;
  return { conexion, idsDelBot, lidDelBot, nombreDelBot };
}
