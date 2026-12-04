import { test, before } from "node:test";
import assert from "node:assert/strict";
import { prepararBase } from "./helpers.mjs";

// The town of test/banco-simulacion.test.mjs, normal, with a boss for every kind of company there is (scripts/
// simular-banco.mjs, empresas): 24 companies billing every day, hiring Claudia's own, paying services, buying their
// goods and taking money out. A file of its own, as the heir's: alone it takes what it takes, and the other runs keep
// their dice. That the economy still holds with more companies: nobody under zero, the rate and the prices within the
// town's bounds, the deposits' interest small, no debt running away; and that no kind of company is a printing press
// next to the others.
let simular, E, P;
before(async () => {
  await prepararBase("banco-simulacion-empresas");
  ({ simular } = await import("../scripts/simular-banco.mjs"));
  E = await import("../lib/empresas.js");
  P = await import("../lib/pueblo.js");
});

test("simulación normal con un patrón de cada empresa: la economía aguanta diez semanas y ninguna empresa se dispara", async () => {
  const tipos = Object.keys(E.EMPRESAS);
  const r = await simular({ semanas: 10, escenario: "normal", empresas: tipos });
  assert.deepEqual(r.problemas, []);
  assert.ok(r.final.minimo >= 0);
  assert.ok(r.final.interesesSobreIngresos < 2, `intereses: ${r.final.interesesSobreIngresos} % de lo ganado`);
  // The most prices can go up is the town's: prosperity at the top and the inflation's cap, together.
  const tope = (1 + P.PUEBLO.SUELDO_PROSPERIDAD) * (1 + P.PUEBLO.PRECIOS_INFLACION_MAX / 100);
  for (const s of r.semanas) {
    assert.ok(s.precios >= 0.9 && s.precios <= tope + 0.01, `precios x${s.precios}`);
    assert.ok(s.deuda <= 6000, `deuda con el banco ${s.deuda}`);
  }
  // Every one of them grew: past the bottom category, with more goods than the one it started with.
  assert.equal(r.final.empresas.length, tipos.length);
  for (const x of r.final.empresas) {
    assert.notEqual(x.categoria, "Changarín", x.tipo);
    assert.ok(x.bienes >= 2, `${x.tipo}: ${x.bienes} bienes`);
  }
  // And none bills much more than another: the same bands, so what differs is the town's events.
  const facturas = r.final.empresas.map((x) => x.facturado);
  assert.ok(Math.max(...facturas) / Math.min(...facturas) < 1.4, `de ${Math.min(...facturas)} a ${Math.max(...facturas)}`);
});
