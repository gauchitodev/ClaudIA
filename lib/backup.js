// Automatic database backup: one copy a day after 4:00 (the last 7 are kept) and, once a week, the day's copy is
// sent to the owner's private chat; once a month, that message also reminds them to renew the urgent errands that
// have gone out the most (lib/encargos.js). It uses better-sqlite3's hot copy, which is consistent even while the bot is
// writing. The folder sits inside database/, which git already ignores.
import fs from "fs";
import path from "path";
import Database from "better-sqlite3";
import { semanaDe } from "./hashtags.js";
import { periodoCerrado, marcarPeriodoCerrado, db } from "../database-functions.js";
import { avisarOwner, jidOwner } from "./avisos.js";
import { conexion } from "./conexion.js";
import { recordatorioDeEncargos } from "./encargos.js";

// ANTES_DE: how many of the copies made before an import (respaldarAntesDe) are kept, of each kind.
export const BACKUP = { CARPETA: "./database/backups", HORA: 4, CONSERVAR: 7, ANTES_DE: 3, REINTENTO_ENVIO_MS: 60 * 60 * 1000 };

const pad = (n) => String(n).padStart(2, "0");
const claveDia = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const archivoDe = (clave) => path.join(BACKUP.CARPETA, `database-${clave}.db`);
const esBackup = (f) => /^database-\d{4}-\d{2}-\d{2}\.db$/.test(f);

export const tamano = (bytes) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`);

export async function hacerBackup() {
  const destino = archivoDe(claveDia());
  await copiarVerificada(destino);
  rotar();
  return destino;
}

// A copy made right before something that overwrites data in one go (.importstats, lib/importar-stats.js). Not
// hacerBackup's: that one is named by the day, so the next copy that same day (a later import's, or the daily one)
// would take its place, and the state from before the import with it. The last BACKUP.ANTES_DE of each motivo are
// kept, and the daily ones are left as they are.
export async function respaldarAntesDe(motivo, ahora = new Date()) {
  const hora = `${pad(ahora.getHours())}${pad(ahora.getMinutes())}${pad(ahora.getSeconds())}`;
  const prefijo = `antes-de-${motivo}-`;
  const destino = path.join(BACKUP.CARPETA, `${prefijo}${claveDia(ahora)}-${hora}.db`);
  await copiarVerificada(destino);
  const suyas = fs.readdirSync(BACKUP.CARPETA).filter((f) => f.startsWith(prefijo) && f.endsWith(".db")).sort();
  while (suyas.length > BACKUP.ANTES_DE) fs.unlinkSync(path.join(BACKUP.CARPETA, suyas.shift()));
  return destino;
}

// The database copied to destino, checked before it takes that name: whatever was there stays unless the copy is good.
async function copiarVerificada(destino) {
  fs.mkdirSync(BACKUP.CARPETA, { recursive: true });
  const temporal = `${destino}.tmp`;
  await db.backup(temporal);
  // Opened and checked before it takes its name and the oldest goes: a damaged database was copied seven days running
  // and pushed every good copy out, and nobody ever opened one to see. quick_check reads every page (not the indexes'
  // agreement with their tables, which integrity_check adds), in a second or two once a day.
  const dano = danoDe(temporal);
  if (dano) {
    fs.rmSync(temporal, { force: true });
    throw new Error(`la copia salió dañada (${dano}): puede ser la base misma. Las copias anteriores quedan como estaban.`);
  }
  fs.renameSync(temporal, destino); // this way a half-written copy never ends up under the final name
}

// What's wrong with the database in `archivo`, or null when SQLite finds nothing.
function danoDe(archivo) {
  let copia;
  try {
    copia = new Database(archivo, { readonly: true, fileMustExist: true });
    const filas = copia.pragma("quick_check").map((f) => Object.values(f)[0]);
    return filas.length === 1 && filas[0] === "ok" ? null : filas.slice(0, 3).join("; ");
  } catch (e) {
    return e.message;
  } finally {
    copia?.close();
  }
}

function rotar() {
  const archivos = fs.readdirSync(BACKUP.CARPETA).filter(esBackup).sort();
  while (archivos.length > BACKUP.CONSERVAR) fs.unlinkSync(path.join(BACKUP.CARPETA, archivos.shift()));
}

export function ultimoBackup() {
  if (!fs.existsSync(BACKUP.CARPETA)) return null;
  const archivos = fs.readdirSync(BACKUP.CARPETA).filter(esBackup).sort();
  if (archivos.length === 0) return null;
  const archivo = path.join(BACKUP.CARPETA, archivos[archivos.length - 1]);
  const st = fs.statSync(archivo);
  return { archivo, fecha: st.mtimeMs, bytes: st.size };
}

// extra: a line to go under the caption, for what the owner is told along with the backup.
export async function enviarBackupAlOwner(archivo, extra = "") {
  const jid = jidOwner();
  if (!jid || !conexion.client?.user || !conexion.botConectado) return false;
  const bytes = fs.statSync(archivo).size;
  await conexion.client.sendFile(jid, archivo, path.basename(archivo), `🗄️ Backup de la base de Claudia (${tamano(bytes)}). Guardalo en algún lado por las dudas.${extra ? `\n\n${extra}` : ""}`, null, false, { asDocument: true });
  return true;
}

// Runs every 5 minutes from tareas-programadas.js
export async function chequearBackupProgramado() {
  if (new Date().getHours() < BACKUP.HORA) return;
  let destino = archivoDe(claveDia());
  if (!fs.existsSync(destino)) {
    try {
      destino = await hacerBackup();
      console.log(`[backup] copia diaria hecha: ${destino}`);
    } catch (e) {
      console.error("[backup] falló la copia diaria:", e);
      await avisarOwner(`❌ Falló el backup diario de la base: ${e.message}`, "backup-fallo", 6 * 60 * 60 * 1000);
      return;
    }
  }
  const semana = semanaDe(Date.now());
  // A send that failed (a big file, the connection) is tried again an hour later, not on every pass: each one read the
  // whole file into memory again, every 5 minutes.
  if (!periodoCerrado("backup", "semanal", semana) && Date.now() >= envioSemanal.reintentarDesde) {
    try {
      // The month's reminder about the urgent errands rides on this message: it's marked done only if it went out.
      const recordatorio = recordatorioDeEncargos();
      if (await enviarBackupAlOwner(destino, recordatorio.texto)) {
        marcarPeriodoCerrado("backup", "semanal", semana);
        recordatorio.enviado();
      }
    } catch (e) {
      envioSemanal.reintentarDesde = Date.now() + BACKUP.REINTENTO_ENVIO_MS;
      console.error("[backup] no se pudo mandar la copia al owner:", e.message);
    }
  }
}

// When the weekly copy's send may be tried again, after one that failed.
export const envioSemanal = { reintentarDesde: 0 };
