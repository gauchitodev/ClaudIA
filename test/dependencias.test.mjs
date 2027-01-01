import { test } from "node:test";
import assert from "node:assert/strict";

// Baileys builds a preview of every link in a message the bot sends whenever it can import link-preview-js: the tablet
// would fetch the page and download its picture, outside lib/descarga-segura.js. It's an optional peer of Baileys that
// nothing installs, and so it has to stay: like jimp, a grep doesn't show it, since Baileys asks for it on its own. That
// the connection doesn't ask for previews is the core's (core/test/conectar.test.mjs).
test("link-preview-js no está instalado: con él, la tablet baja cada link que manda el bot", async () => {
  await assert.rejects(import("link-preview-js"), { code: "ERR_MODULE_NOT_FOUND" });
});
