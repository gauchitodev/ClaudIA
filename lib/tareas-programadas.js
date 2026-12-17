// Tasks that run on their own every 5 minutes while the bot is connected: daily and weekly backup, the groups' weekly
// backups, birthday greetings, the marketplace's round and its catalogue, yt-dlp updates, the low battery notice, the
// football matches, the betting markets' last call, Claudia's diary of the groups that keep one, the weekly recap and
// each town's paper.
// Each one decides for itself whether it's due (time of day, already done today, etc.).
import { chequearBackupProgramado } from "./backup.js";
import { chequearCopiasSemanales } from "./copias-grupo.js";
import { chequearCumpleanos } from "./cumpleanos.js";
import { chequearPreguntaDelDia } from "./pregunta-dia.js";
import { programarTriviasDelDia } from "./trivia-relampago.js";
import { programarChangasDelDia } from "./changas.js";
import { programarSobresDelDia } from "./espias.js";
import { programarEncargosDelDia } from "./encargos.js";
import { chequearPueblos } from "./pueblo.js";
import { chequearRobosDeAutos } from "./tienda.js";
import { chequearBanco } from "./banco.js";
import { chequearElecciones } from "./elecciones.js";
import { chequearNovedades } from "./novedades.js";
import { chequearRecapSemanal } from "./recap.js";
import { chequearDiarioSemanal } from "./pueblo-diario.js";
import { chequearHorariosGrupo } from "./horario-grupo.js";
import { chequearPublicaciones, mostrarCatalogos } from "./compraventa.js";
import { chequearActualizacionYtDlp } from "./ytdlp.js";
import { iniciarClaros } from "./claros.js";
import { iniciarVistazos } from "./vistazos.js";
import { chequearBateriaBaja } from "./bateria.js";
import { chequearPartidos } from "./partidos.js";
import { chequearUltimosLlamados } from "./ultimo-llamado.js";
import { podarMemoria } from "./contexto-chat.js";
import { podarCharla } from "./charla-grupo.js";
import { chequearDiario } from "./diario.js";
import { conexion } from "./conexion.js";
import { enDifusion } from "./difusion.js";

// The checks still going from an earlier pass, by name. A pass with announcements for some ten groups takes longer than
// its 5 minutes (each broadcast waits 15 to 40 s its turn in each group), and the next one started on top of it: the
// elections counted twice, with two results that contradicted each other and a fine charged twice, and the weekly
// backup could go out twice. A check still going sits the pass out. It's started right away, as it always was: the
// diary reads what it needs before the memory is pruned, a few lines below.
const enCurso = new Set();
export function unaALaVez(nombre, chequeo) {
  if (enCurso.has(nombre)) return Promise.resolve(false);
  enCurso.add(nombre);
  let corriendo;
  try {
    corriendo = Promise.resolve(chequeo());
  } catch (e) {
    corriendo = Promise.reject(e);
  }
  return corriendo.finally(() => enCurso.delete(nombre));
}

export function iniciarTareasProgramadas() {
  const correr = () => {
    if (!conexion.botConectado) return;
    unaALaVez("backup", chequearBackupProgramado).catch((e) => console.error("[backup]", e));
    // Each group's backup to whoever asked for it every week, by private (lib/copias-grupo.js).
    unaALaVez("backup de los grupos", () => chequearCopiasSemanales(conexion.client)).catch((e) => console.error("[backup semanal]", e));
    unaALaVez("cumpleaños", chequearCumpleanos).catch((e) => console.error("[cumpleaños]", e));
    unaALaVez("pregunta del día", chequearPreguntaDelDia).catch((e) => console.error("[pregunta del día]", e));
    try {
      programarTriviasDelDia();
    } catch (e) {
      console.error("[trivia relámpago]", e);
    }
    // The day's group changas, in the groups that asked for them (lib/changas.js).
    try {
      programarChangasDelDia();
    } catch (e) {
      console.error("[changas]", e);
    }
    // The day's secret-mission envelope, in the groups that play (lib/espias.js).
    try {
      programarSobresDelDia();
    } catch (e) {
      console.error("[espias]", e);
    }
    // The day's urgent errands, in the groups that asked for them (lib/encargos.js).
    try {
      programarEncargosDelDia();
    } catch (e) {
      console.error("[encargos]", e);
    }
    // Each town's day and its event, in the groups that are one (lib/pueblo.js).
    try {
      chequearPueblos();
    } catch (e) {
      console.error("[pueblo]", e);
    }
    // And, where safety is low, the car somebody bought in the shop may be stolen (lib/tienda.js).
    try {
      chequearRobosDeAutos();
    } catch (e) {
      console.error("[tienda]", e);
    }
    // Each town's Banco Central: its rate, the deposits that are up, the instalments and contracts due (lib/banco.js).
    unaALaVez("banco", () => chequearBanco(conexion.client)).catch((e) => console.error("[banco]", e));
    // Each town's elections: the campaign from the 1st, the voting, the count, the juicios that ran out (lib/elecciones.js).
    unaALaVez("elecciones", () => chequearElecciones(conexion.client)).catch((e) => console.error("[elecciones]", e));
    // The news of a big update, once to each town that hadn't heard (lib/novedades.js).
    unaALaVez("novedades", () => chequearNovedades(conexion.client)).catch((e) => console.error("[novedades]", e));
    unaALaVez("recap", chequearRecapSemanal).catch((e) => console.error("[recap]", e));
    // Each town's Sunday paper, half an hour after the recap, on its own (lib/pueblo-diario.js).
    unaALaVez("eco", () => chequearDiarioSemanal(conexion.client)).catch((e) => console.error("[eco]", e));
    unaALaVez("horario del grupo", chequearHorariosGrupo).catch((e) => console.error("[horario del grupo]", e));
    // The catalogue after the day's round, whatever came of it: it's the list its take-downs leave.
    unaALaVez("compraventa", () =>
      chequearPublicaciones()
        .catch((e) => console.error("[compraventa]", e))
        .then(() => mostrarCatalogos())
        .catch((e) => console.error("[catálogo]", e)),
    );
    unaALaVez("yt-dlp", chequearActualizacionYtDlp).catch((e) => console.error("[yt-dlp]", e));
    unaALaVez("batería", chequearBateriaBaja).catch((e) => console.error("[batería]", e));
    // The football matches: the ones ahead, the markets that wait for a result, Peñarol's and Nacional's
    // (lib/partidos.js).
    unaALaVez("partidos", chequearPartidos).catch((e) => console.error("[partidos]", e));
    // The betting markets whose bets close in about three hours, shown again (lib/ultimo-llamado.js).
    unaALaVez("último llamado", chequearUltimosLlamados).catch((e) => console.error("[último llamado]", e));
    // Her diary of the groups that keep one (lib/diario.js): what was said in the stretch of the day that just closed.
    // Before the memory lets go of what's older than 6 hours, right below: it reads what it needs as it starts.
    unaALaVez("diario", chequearDiario).catch((e) => console.error("[diario]", e));
    // Claudia's memory keeps the last 6 hours, also in a chat that went quiet after a burst (lib/contexto-chat.js).
    try {
      podarMemoria();
      podarCharla();
    } catch (e) {
      console.error("[memoria corta]", e);
    }
  };
  // All of it is what the bot says on its own, to many groups at once: a broadcast (lib/difusion.js), spaced between
  // groups. The two clocks started here carry the mark into their timers: the claros send nothing today, and her
  // glances speak in a group nobody asked her to.
  setInterval(() => enDifusion(correr), 5 * 60 * 1000);
  enDifusion(() => {
    iniciarClaros(); // Inumet's claros are read ten past each hour, on their own clock
    iniciarVistazos(); // Claudia's glances (her initiative) check every minute whether one is due
  });
  setTimeout(() => enDifusion(correr), 60 * 1000); // primera pasada al minuto de arrancar
}
