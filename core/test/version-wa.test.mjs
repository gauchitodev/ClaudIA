import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { versionDeWhatsApp, _dep } from "../whatsapp/version-wa.js";

// The version the bot connects with: WhatsApp's own first. Baileys's number alone got every pairing a 405 the day
// WhatsApp stopped taking it (2026-12-01).
const reales = { ..._dep };
afterEach(() => Object.assign(_dep, reales));
const DE_BAILEYS = async () => ({ version: [2, 3000, 1], isLatest: true });

test("usa la versión que dice WhatsApp, y no la de Baileys", async () => {
  _dep.deWhatsApp = async (opciones) => {
    assert.ok(opciones.signal instanceof AbortSignal, "con un plazo");
    return { version: [2, 3000, 9], isLatest: true };
  };
  _dep.deBaileys = async () => assert.fail("no hacía falta preguntarle a Baileys");
  assert.deepEqual(await versionDeWhatsApp(), { version: [2, 3000, 9], de: "whatsapp" });
});

test("si WhatsApp no contesta o no la dice, queda la de Baileys", async () => {
  _dep.deBaileys = DE_BAILEYS;
  // What fetchLatestWaWebVersion answers when it fails: the bundled number, with isLatest false.
  _dep.deWhatsApp = async () => ({ version: [2, 3000, 0], isLatest: false, error: new Error("sin red") });
  assert.deepEqual(await versionDeWhatsApp(), { version: [2, 3000, 1], de: "baileys" });
  _dep.deWhatsApp = async () => { throw new Error("se cortó"); };
  assert.deepEqual(await versionDeWhatsApp(), { version: [2, 3000, 1], de: "baileys" });
});
