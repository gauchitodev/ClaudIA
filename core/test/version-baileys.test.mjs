import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { versionDeBaileys, lineaDeBaileys } from "../whatsapp/version-baileys.js";

test("la versión es la del package.json del paquete, y sin él o sin versión no hay ninguna", (t) => {
  const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), "claudia-baileys-"));
  t.after(() => fs.rmSync(carpeta, { recursive: true, force: true }));
  assert.equal(versionDeBaileys(carpeta), null, "sin package.json");
  fs.writeFileSync(path.join(carpeta, "package.json"), "{}");
  assert.equal(versionDeBaileys(carpeta), null, "sin versión");
  fs.writeFileSync(path.join(carpeta, "package.json"), '{ "version": "7.1.0" }');
  assert.equal(versionDeBaileys(carpeta), "7.1.0");
  assert.match(versionDeBaileys(), /^\d+\.\d+\.\d+/, "sin decirle una carpeta, el instalado");
});

test("la línea de .estado y del log dice qué Baileys tiene el bot", () => {
  assert.equal(lineaDeBaileys("7.0.0-rc14"), "🧩 Baileys 7.0.0-rc14");
  assert.equal(lineaDeBaileys(null), "🧩 Baileys ?");
  assert.equal(lineaDeBaileys(), `🧩 Baileys ${versionDeBaileys()}`, "el instalado");
});
