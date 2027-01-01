// A name the core doesn't know stops the bot as it starts. Let through, one with a typo, or with the name it had in
// another version of the core, would leave out without a word what it was for: the steps that keep the muted and the
// banned quiet, or what keeps the bot from talking where it's switched off.
//   quien     who takes them ("crearDespachador"), and donde, in what ("sus opciones", "pasos").
//   dado      what it was given, and conocidos, the names it takes.
export function soloConocidos(quien, donde, dado, conocidos) {
  const raros = Object.keys(dado || {}).filter((nombre) => !conocidos.includes(nombre));
  if (raros.length) throw new Error(`${quien} no conoce ${raros.map((nombre) => `«${nombre}»`).join(", ")} en ${donde}. Lo que recibe: ${conocidos.join(", ")}.`);
}
