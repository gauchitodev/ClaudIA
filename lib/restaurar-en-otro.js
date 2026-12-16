// A group's backup, loaded into a group that isn't the one it was made of (.restaurargrupo en,
// plugins/grupo-restaurar.js): a group that moved to a new one, or one that takes on what another had. Whoever runs
// the group it goes into asks for it, as with any backup of theirs, and nobody's leave is needed: until now, what a
// group had only got to another one by the bot's owner (.importartodo).
//
// Into its own group a file brings everything back (lib/restaurar-grupo.js). Into another one it brings what moving a
// group brings, which is what .importartodo moves between two groups of this bot (lib/importar-todo.js), part by part
// and by the same rules, taken from where each import keeps them:
// - people's stats, the town with its bank, companies and elections, the record, the settings and what Claudia knows
//   come over what the group had, each only if the file has something of it;
// - what each one chose for themselves is added, and what they chose in the group stays;
// - what was in play, the activity, the diary, the marketplace's posts and the stickers stay in the file: they're
//   about the other group's messages and days.
// Four things a file doesn't do that an import by the bot's owner does:
// - It doesn't touch what the bot's owner set in the group (QUEDAN and QUEDAN_DEL_CHAT, lib/restaurar-grupo.js).
// - It signs nobody up as a spy: that's each one's own asking, with where to write to them in private.
// - It silences nobody who couldn't be by the command, and switches on no app of the hive's this bot doesn't have.
// - Its rows are a stranger's: every one is written under this group's id with ids the bot gives right then, above any
//   it ever gave, and what the file's rows pointed at follows (repartirIds). None keeps the number it came with.
// And one it does: the time between the file and now is, for what was running in its town and for people's streaks,
// time the bot wasn't there (reanudarPlazos, lib/apagado.js), as when a file goes back into its own group. In a group
// the bot is off in, that's up to when it went off there, which may be before the file was made (atrasarPlazos).
import { db } from "../database-functions.js";
import { atrasarPlazos, reanudarPlazos } from "./apagado.js";
import { conexion } from "./conexion.js";
import { eleccionEnCurso } from "./elecciones.js";
import { lidDe } from "./identidad.js";
import { CAMPOS_ANTECEDENTES, CAMPOS_MEMORIA, INTERRUPTORES, TABLAS_ANTECEDENTES, TABLAS_CONFIG, TABLAS_MEMORIA, TEXTOS, cambiosEntre, conCampos, conElecciones, filasComoTexto, hayAntecedentes, hayCambios, haySuma, resumenAntecedentes, rolesDe, sabeAlgo } from "./importar-grupo.js";
import { ESPERAN, TABLAS_PUEBLO, resumenPueblo, terminarLoDeAca } from "./importar-pueblo.js";
import { TABLAS_STATS, conStats, personasDe, tieneStats } from "./importar-stats.js";
import {
  QUEDAN,
  QUEDAN_DEL_CHAT,
  SOLO_LAS_APPS_DE_ACA,
  _dep,
  conElArchivo,
  escritorDeGente,
  esGrupo,
  espaciar,
  genteDelArchivo,
  lasQueCuentanIds,
  ponerFilaDelGrupo,
  repartirIds,
  ruta,
  sacarAlBotDeLaListaNegra,
  sacarFilas,
  subirContadores,
  tramoSinBot,
  traerFilas,
} from "./restaurar-grupo.js";
import { mediodiaDe } from "./tiempo.js";

// ---------- what comes ----------

// The settings' tables a file brings: not the commands the bot's owner blocked in the group.
export const tablasDeConfig = () => TABLAS_CONFIG.map(([tabla]) => tabla).filter((tabla) => !(tabla in QUEDAN));
// And of the group's own row, the columns it brings as they are: the ones an import brings, but for the bot's owner's.
export const columnasDeConfig = () => [...Object.keys(INTERRUPTORES), ...Object.keys(TEXTOS)].filter((c) => !(c in QUEDAN_DEL_CHAT));
// A championship's market stays in the file, with its bets: the town's event is decided without one.
const FIJAS = Object.fromEntries(TABLAS_PUEBLO.filter((def) => def.fijas).map((def) => [def.tabla, def.fijas]));

const contar = (tabla, chat, de = "main") => db.prepare(`SELECT COUNT(*) AS n FROM ${de}."${tabla}" WHERE chat = ?`).get(chat).n;
const enLista = (cosas) => cosas.map((c) => `'${c}'`).join(", ");

// What loading the attached file (lista), of the group `origen`, into `destino` would do, changing nothing: what's
// told before it's loaded, and what the loading goes by.
// - partes: each part as its own import tells it, or null when the file has nothing of it: stats ({ traidas, pierden }),
//   pueblo ({ alla, aca }, resumenPueblo of each), antecedentes ({ alla, aca }, resumenAntecedentes of each), config
//   (cambiosDeConfig's, without what the bot's owner blocked), memoria ({ personas, notas, personasAca, pierden,
//   notasAca }) and preferencias ({ sinTagall, sinAura, redes, alertas, conAlertas }); and puebloPrendido, whether the
//   file's town is on when here it isn't the same (it stays as it is), or null.
// - gente: what each person's data of destino becomes, [{ lid, datos }], for the ones it changes for.
// - alertas: the marketplace alerts to add, as the file has them.
//   suya, viva: the group's own row (chats) in the file and in the bot's database.
function planear(origen, destino, { suya, viva, participantes, client }) {
  // ----- the people: what the file has of each, and what the group has -----
  const alla = new Map();
  const comoVienen = new Map();
  for (const { suya, datos } of genteDelArchivo(origen, participantes, client)) alla.set(suya, JSON.parse(datos));
  for (const { lid } of db.prepare(`SELECT lid FROM lista.users`).all()) {
    const suya = lidDe(lid, participantes);
    comoVienen.set(suya, [...(comoVienen.get(suya) || []), lid]);
  }
  const aca = new Map(
    db
      .prepare(`SELECT lid, json_extract(inGroup, ?) AS datos FROM main.users WHERE CASE WHEN json_valid(inGroup) THEN json_type(inGroup, ?) END = 'object'`)
      .all(ruta(destino), ruta(destino))
      .map((p) => [p.lid, JSON.parse(p.datos)]),
  );

  // ----- each part, as its import tells it -----
  const conStatsAlla = new Set([...alla].filter(([, datos]) => tieneStats(datos)).map(([lid]) => lid));
  for (const tabla of TABLAS_STATS) for (const { usuario } of db.prepare(`SELECT DISTINCT usuario FROM lista."${tabla}" WHERE chat = ?`).all(origen)) conStatsAlla.add(usuario);
  const stats = conStatsAlla.size ? { traidas: conStatsAlla.size, pierden: [...personasDe(destino)].filter((p) => !conStatsAlla.has(p)).length } : null;

  const puebloAlla = resumenPueblo(origen, "lista");
  const pueblo = puebloAlla.pueblo ? { alla: puebloAlla, aca: resumenPueblo(destino) } : null;

  const antecedentesAlla = {
    anotadas: contar("antecedentes", origen, "lista"),
    vigentes: [...alla.values()].filter((d) => d.warn > 0).length,
    silenciados: [...alla.values()].filter((d) => d.mute).length,
    listaNegra: contar("lista_negra", origen, "lista"),
  };
  const antecedentes = hayAntecedentes(antecedentesAlla) ? { alla: antecedentesAlla, aca: resumenAntecedentes(destino) } : null;

  // The settings: a group the file has no row of has none to bring.
  let cambios = null;
  if (suya) {
    const distintas = (tabla, solo) => filasComoTexto(tabla, "chat", origen, { de: "lista", solo }) !== filasComoTexto(tabla, "chat", destino);
    const apps = db.prepare(`SELECT COUNT(*) AS n FROM lista.colmena_apps_grupos x WHERE chat = ? AND ${SOLO_LAS_APPS_DE_ACA}`).get(origen).n;
    cambios = {
      ...cambiosEntre(suya, viva, { sin: Object.keys(QUEDAN_DEL_CHAT) }),
      roles: distintas("roles_grupo") ? { alla: rolesDe(origen, "lista"), aca: rolesDe(destino) } : null,
      bloqueados: null,
      apps: distintas("colmena_apps_grupos", `app IN (SELECT app FROM main.colmena_apps)`) ? { alla: apps, aca: contar("colmena_apps_grupos", destino) } : null,
    };
  }
  const config = hayCambios(cambios) ? cambios : null;

  const sabeDe = (gente) => new Set([...gente].filter(([, datos]) => sabeAlgo(datos)).map(([lid]) => lid));
  const [conocidosAlla, conocidosAca] = [sabeDe(alla), sabeDe(aca)];
  const notas = contar("memoria_grupo", origen, "lista");
  const memoria = conocidosAlla.size || notas ? { personas: conocidosAlla.size, notas, personasAca: conocidosAca.size, pierden: [...conocidosAca].filter((p) => !conocidosAlla.has(p)).length, notasAca: contar("memoria_grupo", destino) } : null;

  // What each one chose: added, each thing only for whoever didn't choose it here. The alerts, of whoever has none here,
  // people told apart as the alerts tell them (lib/compraventa.js): an id kept under the number is whoever has it now.
  const suma = { sinTagall: 0, sinAura: 0, redes: 0, alertas: 0, conAlertas: 0, espias: 0, sinDisfraz: 0 };
  for (const [lid, datos] of alla) for (const clave of conElecciones(aca.get(lid), datos).sumo) suma[clave]++;
  const persona = (id) => lidDe(id, participantes);
  const conAlertasAca = new Set(
    db
      .prepare(`SELECT DISTINCT usuario FROM main.alertas_compraventa WHERE chat = ?`)
      .all(destino)
      .map((a) => persona(a.usuario)),
  );
  const alertas = db
    .prepare(`SELECT usuario, palabra, creada FROM lista.alertas_compraventa WHERE chat = ? ORDER BY creada, rowid`)
    .all(origen)
    .filter((a) => !conAlertasAca.has(persona(a.usuario)));
  suma.alertas = alertas.length;
  suma.conAlertas = new Set(alertas.map((a) => persona(a.usuario))).size;
  const preferencias = haySuma(suma) ? suma : null;

  // ----- what each person's data here becomes -----
  // Since when someone has been in the file's group, for a row from before the ranks: their first day with activity
  // there, under whichever id the file has them.
  const desdeDe = (lid) => {
    const ids = comoVienen.get(lid) || [lid];
    const primera = db.prepare(`SELECT MIN(fecha) AS fecha FROM lista.actividad_diaria WHERE chat = ? AND usuario IN (SELECT value FROM json_each(?))`).get(origen, JSON.stringify(ids))?.fecha;
    return primera ? mediodiaDe(primera) : null;
  };
  const gente = [];
  for (const lid of new Set([...alla.keys(), ...aca.keys()])) {
    const tenia = aca.get(lid);
    const tiene = alla.get(lid);
    let queda = tenia;
    if (stats) queda = conStats(queda, tiene, () => desdeDe(lid));
    if (antecedentes) queda = conCampos(queda, tiene, CAMPOS_ANTECEDENTES);
    if (memoria) queda = conCampos(queda, tiene, CAMPOS_MEMORIA);
    if (preferencias) queda = conElecciones(queda, tiene).suyo;
    // Nothing of theirs comes and they had nothing here: they get no data of this group, as before.
    if (queda === tenia || (tenia === undefined && Object.keys(queda).length === 0)) continue;
    gente.push({ lid, datos: queda });
  }

  return { partes: { stats, pueblo, antecedentes, config, memoria, preferencias, puebloPrendido: cambios ? cambios.pueblo : null }, gente, alertas };
}

// The group's own row (chats) in the attached file and in the bot's database: { suya, viva }.
const filasDelGrupo = (origen, destino) => ({
  suya: db.prepare(`SELECT * FROM lista.chats WHERE remoteJid = ?`).get(origen) || null,
  viva: db.prepare(`SELECT * FROM main.chats WHERE remoteJid = ?`).get(destino) || {},
});

// Whether a file brings anything into another group (queTraeriaEnOtro's).
export const hayAlgoQueTraer = (q) => Boolean(q.stats || q.pueblo || q.antecedentes || q.config || q.memoria || q.preferencias);
// What restaurarEnOtro fails with when it doesn't: nothing went wrong, and nothing changed.
export class NadaQueTraer extends Error {
  constructor() {
    super("no hay nada que traer de ese archivo");
    this.name = "NadaQueTraer";
  }
}

// Runs `hacer` with the database at `archivo` (leerAparte's) attached, a backup of a group that isn't `destino`, and
// hands it what the file says it is. Returns what `hacer` does.
function conElDeOtro(archivo, destino, hacer) {
  if (!esGrupo(destino)) throw new Error("se restaura un grupo");
  return conElArchivo(archivo, (info) => {
    if (!esGrupo(info.grupo)) throw new Error("el archivo no dice de qué grupo es");
    if (info.grupo === destino) throw new Error("el archivo es de este mismo grupo");
    return hacer(info);
  });
}

// What loading the database at `archivo` (leerAparte's) into `destino` would do, changing nothing: planear's partes,
// with what the file says it is ({ info }).
//   participantes: destino's, as WhatsApp gives them now.
export function queTraeriaEnOtro(archivo, destino, { participantes = [], client = conexion.client } = {}) {
  return conElDeOtro(archivo, destino, (info) => ({ ...planear(info.grupo, destino, { ...filasDelGrupo(info.grupo, destino), participantes, client }).partes, info: { ...info, fecha: Number(info.fecha) } }));
}

// ---------- loading it ----------

// Loads the database at `archivo` (leerAparte's), a backup of another group, into `destino`: all of it or nothing.
// What's at the top says what comes and how. Nothing is awaited: no message is handled halfway through.
//   participantes: destino's, as WhatsApp gives them now.
// Returns queTraeriaEnOtro's parts as they were when it was loaded (null for the ones that didn't come), and:
// anulada, whether an election running in destino was voided; avisos, what to tell the group about a championship's
// bets that went back ([{ texto, mentions }]); quitarHorario, whether destino's hours are to be taken away (the file
// has none; it's WhatsApp's to do, lib/importar-grupo.js sacarHorario); and apagada, whether the bot is switched off
// there. With nothing to bring, it fails (NadaQueTraer) and changes nothing.
export function restaurarEnOtro(destino, archivo, { participantes = [], ahora = _dep.ahora(), client = conexion.client } = {}) {
  return conElDeOtro(archivo, destino, (info) => {
    const fecha = Math.min(Number(info.fecha) || ahora, ahora);
    return db.transaction(() => cargar(info.grupo, destino, { fecha, ahora, participantes, client }))();
  });
}

// restaurarEnOtro's one transaction.
function cargar(origen, destino, { fecha, ahora, participantes, client }) {
  const { suya, viva } = filasDelGrupo(origen, destino);
  const { partes: q, gente, alertas } = planear(origen, destino, { suya, viva, participantes, client });
  if (!hayAlgoQueTraer(q)) throw new NadaQueTraer();

  // ----- the people -----
  // Written as soon as it's worked out, with nothing in between: no copy of anyone's data gets old.
  const escribir = escritorDeGente(destino);
  for (const { lid, datos } of gente) escribir(lid, JSON.stringify(datos));

  // ----- the time since the file -----
  // Moved on in the file itself, which is thrown away, before any of its rows is loaded: what comes is already where
  // it goes on from, and nothing this group had running is moved with it. With the bot off here since before the
  // file's deadlines stopped counting, they go back instead: .claudia on moves on all this group has by all the time
  // it was off here, which is longer than the file's rows stood still for.
  const { desde, hasta, apagada } = tramoSinBot(suya, viva, fecha, ahora);
  const apagadaDesde = Number(viva.apagadoDesde) || 0;
  if (apagada && apagadaDesde < desde) atrasarPlazos(origen, desde, apagadaDesde, { esquema: "lista" });
  else reanudarPlazos(origen, desde, hasta, { esquema: "lista" });

  const donde = { grupo: destino, fecha };
  // A part's tables, the file's rows in place of the group's: the ids first, then out with what there is and in with
  // what the file has. Nothing is written in those tables in between, so no number given there is taken twice.
  const reemplazar = (tablas, opciones = {}) => {
    const conId = lasQueCuentanIds(tablas);
    repartirIds(conId, destino, () => false);
    for (const tabla of [...tablas].reverse()) if (!(tabla in (opciones.sumadas || {}))) sacarFilas(tabla, destino);
    for (const tabla of tablas) traerFilas(tabla, conId, donde, { fijas: FIJAS[tabla], ...(opciones.sumadas?.[tabla] || {}), ...(opciones.solo?.[tabla] ? { solo: opciones.solo[tabla] } : {}) });
    subirContadores();
    return conId;
  };

  // ----- the stats, before the town: what the town that was here gives back lands on the balances that stay -----
  if (q.stats) reemplazar(TABLAS_STATS);

  // ----- the town -----
  let anulada = false;
  let avisos = [];
  if (q.pueblo) {
    anulada = Boolean(eleccionEnCurso(destino));
    avisos = terminarLoDeAca(destino);
    // What waits for its moment (an auction's closing, an event's end, a service's deadline) waits here for the
    // file's rows, and not for the ones that go. Of the file's, the ones still waiting for a row that comes.
    db.prepare(`UPDATE main.pendientes SET estado = 'cancelado' WHERE chat = ? AND estado = 'pendiente' AND tipo IN (${enLista(Object.keys(ESPERAN))})`).run(destino);
    const esperanAlgo = Object.entries(ESPERAN)
      .map(([tipo, tabla]) => `(tipo = '${tipo}' AND json_extract(datos, '$.id') IN (SELECT id FROM lista."${tabla}"))`)
      .join(" OR ");
    db.exec(`DELETE FROM lista.pendientes WHERE id NOT IN (SELECT id FROM lista.pendientes WHERE estado = 'pendiente' AND (${esperanAlgo}))`);
    const conId = reemplazar([...TABLAS_PUEBLO.map((def) => def.tabla), "pendientes", "novedades_vistas"], {
      // The pending ones and the town's news already told are added to the group's: the first are new ones here,
      // made now and never tried, and the second count as told here too, so that the town that comes doesn't hear
      // them all again.
      sumadas: { pendientes: { fijas: { creado: ahora, intentos: 0 } }, novedades_vistas: { siChoca: "IGNORE" } },
    });
    // What was already due when the file was made isn't moved by the time since, and would all come at once.
    if (!apagada && conId.has("pendientes")) {
      const vencidos = db.prepare(`SELECT id FROM main.pendientes WHERE chat = ? AND estado = 'pendiente' AND ejecutar_en <= ? AND id IN (SELECT nuevo FROM lista.restaurar_ids WHERE tabla = 'pendientes') ORDER BY ejecutar_en, id`).all(destino, ahora);
      espaciar(
        vencidos.map((p) => p.id),
        ahora,
      );
    }
  }

  // ----- the record, the settings' tables and the group's notes -----
  if (q.antecedentes) {
    reemplazar(TABLAS_ANTECEDENTES);
    sacarAlBotDeLaListaNegra(destino, client);
  }
  let quitarHorario = false;
  if (q.config) {
    reemplazar(tablasDeConfig(), { solo: { colmena_apps_grupos: SOLO_LAS_APPS_DE_ACA } });
    quitarHorario = ponerFilaDelGrupo(destino, suya, viva, columnasDeConfig(), ahora);
  }
  if (q.memoria) reemplazar(TABLAS_MEMORIA);

  // ----- the alerts of what each one chose -----
  if (q.preferencias) {
    const sumar = db.prepare(`INSERT OR IGNORE INTO main.alertas_compraventa (chat, usuario, palabra, creada) VALUES (?, ?, ?, ?)`);
    for (const a of alertas) sumar.run(destino, a.usuario, a.palabra, a.creada);
  }

  return { ...q, anulada, avisos, quitarHorario, apagada };
}
