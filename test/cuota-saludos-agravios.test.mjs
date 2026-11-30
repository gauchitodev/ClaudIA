import { test } from "node:test";
import assert from "node:assert/strict";
import { cuotaDeHoy, cuotaLlena, CUOTA, _dep as dc, _vaciarCache } from "../lib/cuota.js";
import { tocaSaludar, SALUDOS, _dep as ds, _reiniciarSaludos } from "../lib/saludos.js";
import { tieneAgravio } from "../lib/agravios.js";
import { puedeMirar } from "../lib/tacto.js";

const G = "123@g.us";

test("la cuota cuenta lo de ella contra lo de la gente y frena pasado el umbral", () => {
  const antes = { ...dc };
  try {
    let cuentas = { bot: 100, gente: 900 };
    dc.contar = () => cuentas;
    dc.ahora = () => 1_000_000;
    _vaciarCache();
    assert.equal(cuotaDeHoy(G).parte, 0.1);
    assert.equal(cuotaLlena(G), false);
    cuentas = { bot: 300, gente: 900 };
    assert.equal(cuotaLlena(G), false, "la cuenta se guarda un minuto");
    dc.ahora = () => 1_000_000 + CUOTA.CACHE_MS + 1;
    assert.equal(cuotaLlena(G), true);
    cuentas = { bot: 50, gente: 100 };
    _vaciarCache();
    assert.equal(cuotaLlena(G), false, "con poca gente no se juzga");
    assert.equal(cuotaLlena("598@s.whatsapp.net"), false, "solo grupos");
    dc.contar = () => { throw new Error("sin base"); };
    _vaciarCache();
    assert.equal(cuotaLlena(G), false, "sin base, sin freno");
  } finally {
    Object.assign(dc, antes);
    _vaciarCache();
  }
});

test("saluda solo un hola que corta un silencio, cada tanto y con cuota", () => {
  const antes = { ...ds };
  try {
    let llena = false;
    ds.cuotaLlena = () => llena;
    _reiniciarSaludos();
    let t = 10_000_000;
    assert.equal(tocaSaludar(G, "jaja", t), false);
    t += 60_000;
    assert.equal(tocaSaludar(G, "buenas", t), false, "en plena charla no saluda");
    t += SALUDOS.SILENCIO_MS + 1;
    assert.equal(tocaSaludar(G, "jaja", t), false, "lo que no es saludo no se saluda");
    t += SALUDOS.SILENCIO_MS + 1;
    assert.equal(tocaSaludar(G, "Buenas gente", t), true);
    assert.equal(tocaSaludar("otro@g.us", "hola", t), true, "en un grupo que no oyó nada, saluda");
    t += SALUDOS.SILENCIO_MS + 1;
    assert.equal(tocaSaludar(G, "hola", t), false, "no otra vez antes de las horas");
    t += SALUDOS.ENTRE_MS;
    llena = true;
    assert.equal(tocaSaludar(G, "hola", t), false, "con la cuota llena no saluda");
    llena = false;
    t += SALUDOS.SILENCIO_MS + 1;
    assert.equal(tocaSaludar(G, "hola", t), true);
  } finally {
    Object.assign(ds, antes);
    _reiniciarSaludos();
  }
});

test("encuentra groserías y deja pasar lo común", () => {
  for (const t of ["Claudia puta", "claudia buenota", "CLAUDIA ESTÁS RICA", "mostrá las tetas claudia", "claudia chupala", "callate claudia", "Claudia sos una inútil"]) assert.equal(tieneAgravio(t), true, t);
  for (const t of ["claudia poné un tema", "claudia qué hora es", "claudia computadora", "claudia de qué es el pastel", "claudia cultura general", "hola claudia"]) assert.equal(tieneAgravio(t), false, t);
});

test("con la cuota llena no mira el chat, salvo forzado", () => {
  const base = { fila: { iniciativa: 1 }, hayApiKey: true, forzado: false, ahora: new Date(2026, 10, 29, 15).getTime(), nuevos: [{ texto: "hola", fecha: 1 }], llamadasHoy: 0, vistazosHoy: 0 };
  const r = puedeMirar({ ...base, cuotaLlena: true });
  assert.equal(r.ok, false);
  assert.match(r.motivo, /parte/);
  assert.equal(puedeMirar({ ...base, cuotaLlena: true, forzado: true }).ok, true);
});
