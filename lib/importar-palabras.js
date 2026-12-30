// What one group has, as it's told before it's brought into another: the words that are the same whoever brings it,
// the bot's owner from another group (plugins/owner-importstats.js) or a group's creator from a backup of theirs
// (plugins/grupo-restaurar.js). What says where each thing is ("acá", "allá", "en el backup") is each command's own.
export const cuenta = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
export const personas = (n) => cuenta(n, "persona", "personas");
export const enumerar = (partes) => (partes.length > 1 ? `${partes.slice(0, -1).join(", ")} y ${partes.at(-1)}` : partes[0]);
// What people's stats are (lib/importar-stats.js).
export const QUE_SE_TRAE = "mensajes, rango, UruCoins, aura, ranking del mes, rachas, trivia, laburos, inventario y cumpleaños";

// What a group's town has (lib/importar-pueblo.js, resumenPueblo): "su banco (3 plazos fijos y 1 préstamo), 2
// empresas, sus elecciones y los 4 números de El Eco".
export function loQueTiene(r) {
  const banco = [r.plazos && cuenta(r.plazos, "plazo fijo", "plazos fijos"), r.prestamos && cuenta(r.prestamos, "préstamo", "préstamos")].filter(Boolean);
  return enumerar([
    `su banco${banco.length ? ` (${banco.join(" y ")})` : ""}`,
    ...(r.empresas ? [cuenta(r.empresas, "empresa", "empresas")] : []),
    "sus elecciones",
    ...(r.diarios ? [r.diarios === 1 ? "el número de *El Eco*" : `los ${r.diarios} números de *El Eco*`] : []),
  ]);
}

// A group's record (lib/importar-grupo.js, resumenAntecedentes): "12 advertencias anotadas, 3 personas con
// advertencias vigentes, 1 persona silenciada y 4 en la lista negra".
export const antecedentesEnPalabras = (r) =>
  enumerar(
    [
      r.anotadas && cuenta(r.anotadas, "advertencia anotada", "advertencias anotadas"),
      r.vigentes && `${personas(r.vigentes)} con advertencias vigentes`,
      r.silenciados && cuenta(r.silenciados, "persona silenciada", "personas silenciadas"),
      r.listaNegra && `${r.listaNegra} en la lista negra`,
    ].filter(Boolean),
  );
// The bot's roles in a group ({ admin, mod }): "2 admins y 3 moderadores", or "nadie".
export const rolesEnPalabras = (r) => enumerar([r.admin && cuenta(r.admin, "admin", "admins"), r.mod && cuenta(r.mod, "moderador", "moderadores")].filter(Boolean)) || "nadie";
// What was added of each one's choices (queSumariaPreferencias): "2 personas fuera de los llamados a todos, las redes de
// 1 persona y 3 alertas de compraventa".
export const preferenciasEnPalabras = (c) =>
  enumerar(
    [
      c.sinTagall && `${personas(c.sinTagall)} fuera de los llamados a todos`,
      c.sinAura && `${personas(c.sinAura)} fuera de las batallas de aura`,
      c.redes && `las redes de ${personas(c.redes)}`,
      c.alertas && `${cuenta(c.alertas, "alerta", "alertas")} de compraventa`,
      c.espias && cuenta(c.espias, "espía", "espías"),
    ].filter(Boolean),
  ) || "nada nuevo";
// Each one's choices: a line for each that comes (queSumariaPreferencias).
export const lineasDePreferencias = (c) =>
  [
    c.sinTagall && `• ${personas(c.sinTagall)} fuera de los llamados a todos (.notagall)`,
    c.sinAura && `• ${personas(c.sinAura)} fuera de las batallas de aura (.noaura)`,
    c.redes && `• Las redes de ${personas(c.redes)} (.misredes)`,
    c.alertas && `• ${cuenta(c.alertas, "alerta", "alertas")} de compraventa, de ${personas(c.conAlertas)} (.avisame)`,
    c.espias && `• ${cuenta(c.espias, "espía", "espías")}, con el mismo disfraz que allá (.espia)`,
  ].filter(Boolean);
