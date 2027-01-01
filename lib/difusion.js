// What the bot sends to several groups on its own, spaced among them: the core's (core/whatsapp/difusion.js).
//
// Who runs as one: the scheduled tasks' pass (lib/tareas-programadas.js) and the clocks it starts (lib/claros.js,
// lib/vistazos.js), and the pending work's pass (lib/pendientes.js). Whatever is started from there and then answers
// people, as a game's own timer, leaves it with fueraDeDifusion.
export { enDifusion, esDifusion, fueraDeDifusion } from "#core/whatsapp/difusion";
