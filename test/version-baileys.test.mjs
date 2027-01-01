import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import { nodosQue } from "./helpers.mjs";

// A restart or an update leaves written in the log which Baileys the bot came back with. A main.js that found another
// one in its folder ends there, and start-process.js tries again: it isn't running with any Baileys, so it says
// nothing. And the line is one per process, not one per reconnect.
test("main.js dice qué Baileys tiene una vez por arranque: con la carpeta ya tomada y antes de abrir la sesión", async () => {
  const main = fs.readFileSync(new URL("../main.js", import.meta.url), "utf8");
  const dicho = await nodosQue('Program > ExpressionStatement > CallExpression[callee.object.name="console"][callee.property.name="log"] > CallExpression[callee.name="lineaDeBaileys"]', main);
  assert.equal(dicho.length, 1, "main.js lo dice una vez, suelto, al cargar");
  assert.equal((await nodosQue('CallExpression[callee.name="lineaDeBaileys"]', main)).length, 1, "y en ningún otro lado");
  assert.equal(dicho[0].arguments.length, 0, "sin decirle qué versión: la lee del paquete instalado");
  const linea = dicho[0].loc.start.line;

  const sinCarpeta = await nodosQue('Program > IfStatement[test.operator="!"][test.argument.object.name="candado"][test.argument.property.name="ok"]', main);
  assert.equal(sinCarpeta.length, 1, "main.js ya no corta donde hay otra Claudia en la carpeta");
  assert.ok((await nodosQue('CallExpression[callee.object.name="process"][callee.property.name="exit"]', main)).some((n) => n.loc.start.line > sinCarpeta[0].loc.start.line && n.loc.end.line < sinCarpeta[0].loc.end.line), "ese corte ya no termina el proceso");
  assert.ok(sinCarpeta[0].loc.end.line < linea, "lo dice antes de saber si la carpeta es suya");

  for (const despues of ['CallExpression[callee.name="abrirSesion"]', 'CallExpression[callee.name="conectar"]']) {
    const lineas = (await nodosQue(despues, main)).map((n) => n.loc.start.line);
    assert.ok(lineas.length > 0, `main.js ya no tiene ${despues}`);
    assert.ok(linea < Math.min(...lineas), `${despues} corre antes de que lo diga`);
  }
});
