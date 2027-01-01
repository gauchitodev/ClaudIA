import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import Database from "better-sqlite3";
import { abrirSesion, borrarSesion, SESION } from "#core/whatsapp/sesion";
import { nodosQue, prepararBase } from "./helpers.mjs";

// WhatsApp's session is the core's (core/whatsapp/sesion.js, tested there). Here, what ClaudIA does around it.

// main.js can't run here (it connects to WhatsApp): read as code (nodosQue). That every connection asks for it, saves
// each change and deletes it when WhatsApp closes it is the core's (core/test/conectar.test.mjs).
test("main.js abre la sesión al arrancar: si falla traer los archivos de antes, el bot para ahí", async () => {
  const main = fs.readFileSync(new URL("../main.js", import.meta.url), "utf8");
  assert.equal((await nodosQue('Program > ExpressionStatement > CallExpression[callee.name="abrirSesion"]', main)).length, 1);
});

// Why the session isn't a table of database.db: the backups copy that file whole, and one a week goes to the owner over
// WhatsApp (lib/backup.js). The folder is the one .gitignore and the README name.
test("la sesión va a botSession/, en su propio archivo: los backups de la base no la llevan", async () => {
  await prepararBase("sesion");
  const { hacerBackup } = await import("../lib/backup.js");
  const { state, saveCreds } = abrirSesion();
  state.creds.advSecretKey = "NO-VA-EN-EL-BACKUP";
  await saveCreds();
  await state.keys.set({ session: { "200000000000001_1.0": Buffer.from("TAMPOCO-ESTA-CLAVE") } });
  const deLaSesion = new Database(path.join("botSession", SESION.ARCHIVO), { readonly: true });
  assert.match(deLaSesion.prepare(`SELECT valor FROM sesion WHERE clave = 'creds'`).get().valor, /NO-VA-EN-EL-BACKUP/, "está en botSession/sesion.db");
  deLaSesion.close();
  assert.match(fs.readFileSync(new URL("../.gitignore", import.meta.url), "utf8"), /^botSession\/$/m, "que git no sube");

  const copia = await hacerBackup();
  const bytes = fs.readFileSync(copia);
  for (const marca of ["NO-VA-EN-EL-BACKUP", Buffer.from("TAMPOCO-ESTA-CLAVE").toString("base64")]) assert.equal(bytes.includes(marca), false, marca);
  const base = new Database(copia, { readonly: true });
  assert.equal(base.prepare(`SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'sesion'`).get().n, 0);
  base.close();
  assert.equal(fs.readdirSync("database").some((archivo) => archivo.includes("sesion")), false, "ni está al lado de la base");
  borrarSesion();
  assert.deepEqual(fs.readdirSync("botSession"), []);
});
