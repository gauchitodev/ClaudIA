import { test } from "node:test";
import assert from "node:assert/strict";
import { anotarUso, anotarSinCuota, costo, textoConsumo, diaDe, _dep } from "../lib/consumo-ia.js";

function conTabla(fn) {
  const filas = new Map();
  const antes = { ..._dep };
  _dep.sumar = (fecha, proveedor, modelo, d) => {
    const k = `${fecha}|${proveedor}|${modelo}`;
    const f = filas.get(k) || { fecha, proveedor, modelo, llamadas: 0, entrada: 0, salida: 0, pensado: 0, cacheada: 0, sinCuota: 0 };
    for (const c of ["llamadas", "entrada", "salida", "pensado", "cacheada", "sinCuota"]) f[c] += d[c] || 0;
    filas.set(k, f);
  };
  _dep.filas = (desde) => [...filas.values()].filter((f) => f.fecha >= desde);
  _dep.primerDia = () => [...filas.values()].map((f) => f.fecha).sort()[0] || null;
  try {
    return fn(filas);
  } finally {
    Object.assign(_dep, antes);
  }
}

test("anota los tokens de Gemini y los del respaldo, con el razonamiento aparte", () =>
  conTabla((filas) => {
    _dep.ahora = () => new Date("2026-12-01T12:00").getTime();
    anotarUso("gemini", "gemini-3.6-flash", { promptTokenCount: 1000, candidatesTokenCount: 50, thoughtsTokenCount: 30, cachedContentTokenCount: 200 });
    anotarUso("gemini", "gemini-3.6-flash", { promptTokenCount: 500, candidatesTokenCount: 10 });
    anotarUso("groq", "llama", { prompt_tokens: 100, completion_tokens: 40, completion_tokens_details: { reasoning_tokens: 15 } });
    anotarUso("gemini", "gemini-3.6-flash", null);
    anotarSinCuota("gemini", "gemini-3.5-flash");
    const g = filas.get("2026-12-01|gemini|gemini-3.6-flash");
    assert.deepEqual([g.llamadas, g.entrada, g.salida, g.pensado, g.cacheada], [2, 1500, 60, 30, 200]);
    const r = filas.get("2026-12-01|groq|llama");
    assert.deepEqual([r.salida, r.pensado], [25, 15]);
    assert.equal(filas.get("2026-12-01|gemini|gemini-3.5-flash").sinCuota, 1);
  }));

test("el costo descuenta lo cacheado y cobra el razonamiento como salida; sin precio, null", () => {
  const c = costo({ modelo: "gemini-3.6-flash", entrada: 1_000_000, salida: 100_000, pensado: 100_000, cacheada: 200_000 });
  assert.ok(Math.abs(c - (0.8 * 0.75 + 0.2 * 0.075 + 0.2 * 3.75)) < 1e-9);
  assert.equal(costo({ modelo: "otro", entrada: 10 }), null);
});

test(".consumo sin nada anotado lo dice, y con datos da total, modelos y el mes", () =>
  conTabla(() => {
    _dep.ahora = () => new Date("2026-12-03T12:00").getTime();
    assert.match(textoConsumo(), /Todavía no tengo/);
    _dep.sumar("2026-12-01", "gemini", "gemini-3.6-flash", { llamadas: 10, entrada: 1_000_000, salida: 0 });
    _dep.sumar("2026-12-03", "gemini", "gemini-3.5-flash", { llamadas: 2, entrada: 100, sinCuota: 1 });
    const t = textoConsumo(30);
    assert.match(t, /últimos 3 días/);
    assert.match(t, /gemini-3\.6-flash\*: 10 consulta\(s\).*US\$ 0,75/);
    assert.match(t, /gemini-3\.5-flash\*: 2 consulta\(s\).*sin precio cargado/);
    assert.match(t, /Al mes, a este ritmo: unos \*US\$ 7,50\*/);
    assert.match(t, /Cuento desde el 01\/12\/2026/);
  }));

test("diaDe da la fecha local", () => {
  assert.equal(diaDe(new Date("2026-12-01T23:30").getTime()), "2026-12-01");
});
