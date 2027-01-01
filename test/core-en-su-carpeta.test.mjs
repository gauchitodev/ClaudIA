import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ESLint } from "eslint";

// The core while it's a folder of this repo (core/): what only holds as long as it's here. With the core in a repo of
// its own, this file goes.
const RAIZ = path.join(import.meta.dirname, "..");
const leer = (archivo) => JSON.parse(fs.readFileSync(path.join(RAIZ, archivo), "utf8"));

// What it runs with is what ClaudIA's package.json installs.
test("los paquetes que pide el core son los de ClaudIA, en la misma versión", () => {
  const { dependencies, devDependencies } = leer("package.json");
  const core = leer("core/package.json");
  const deAca = (cuales, de) => Object.fromEntries(Object.keys(cuales).map((nombre) => [nombre, de[nombre]]));
  assert.deepEqual(core.dependencies, deAca(core.dependencies, dependencies));
  assert.deepEqual(core.devDependencies, deAca(core.devDependencies, devDependencies));
});

// ESLint goes by the configuration nearest to each file: npm run lint, from here, checks core/ by the core's own.
test("el lint de ClaudIA revisa el core con las reglas del core", async () => {
  const eslint = new ESLint({ cwd: RAIZ });
  assert.equal(await eslint.findConfigFile(path.join(RAIZ, "core/whatsapp/identidad.js")), path.join(RAIZ, "core/eslint.config.mjs"));
  const [{ messages }] = await eslint.lintText('import { x } from "../lib/menu.js";\nx();\n', { filePath: path.join(RAIZ, "core/despachador.js") });
  assert.deepEqual(messages.map((m) => m.ruleId), ["no-restricted-imports"]);
});
