import { test, before } from "node:test";
import assert from "node:assert/strict";
import { prepararBase } from "./helpers.mjs";

// The towns of test/banco-simulacion.test.mjs with an heir who founds a company with a fortune (lib/empresas.js: the
// category is the higher of what was billed and what the company is worth). The economy still holds; what he deposited
// counted only once its days were up, and taking it out took the category down, unless the billing had earned it by
// then (a boom bills fast). A file of their own: on Node 22 the CI's 30 s are a whole file's, and the six runs together
// went past them on a slow runner.
let simular, E;
before(async () => {
  await prepararBase("banco-simulacion-heredero");
  ({ simular } = await import("../scripts/simular-banco.mjs"));
  E = await import("../lib/empresas.js");
});

for (const escenario of ["normal", "boom", "recesion"]) {
  test(`simulación ${escenario} con un heredero: la economía aguanta y la categoría por valor no se compra de pasada`, async () => {
    const r = await simular({ semanas: 10, escenario, heredero: true });
    assert.deepEqual(r.problemas, []);
    assert.ok(r.final.minimo >= 0);
    assert.ok(r.final.interesesSobreIngresos < 2, `intereses: ${r.final.interesesSobreIngresos} % de lo ganado`);
    for (const s of r.semanas) {
      assert.ok(s.precios >= 0.9 && s.precios <= 1.25, `precios x${s.precios}`);
      assert.ok(s.deuda <= 6000, `deuda con el banco ${s.deuda}`);
    }
    assert.equal(r.final.herederoSubio, E.EMPRESA.DEPOSITO_DIAS, "subió por lo que vale el día que la plata cumplió sus días, no antes");
    assert.equal(r.final.herederoBajo, escenario !== "boom", "sacó la plata y bajó, salvo donde ya lo había facturado");
    assert.ok(r.semanas.every((s) => s.heredero !== "Changarín"), "con los camiones que compró, nunca vuelve al fondo");
  });
}
