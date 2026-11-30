import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { clienteFalso } from "./helpers.mjs";
import plugin, { _dep, direccionParaCaptura } from "../plugins/tools-screenshot-web.js";

// .ss <url> (plugins/tools-screenshot-web.js): the address goes to image.thum.io with its http(s)://. People write it
// without one, and the service answers that with a 404 and a line of text ("Invalid url in thumbnail request.", as it
// did on 2026-11-29), which went out as the capture. The service is a fake here.
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const SERVICIO = "https://image.thum.io/get/fullpage/";
const fetchReal = _dep.fetch;
const logReal = console.log;
let pedidos;
let respuesta;
const imagen = () => ({ ok: true, status: 200, headers: new Headers({ "content-type": "image/png" }), arrayBuffer: async () => PNG });

beforeEach(() => {
  pedidos = [];
  respuesta = imagen;
  _dep.fetch = async (url) => {
    pedidos.push(url);
    return respuesta();
  };
  console.log = () => {}; // the plugin says what the service answered when it fails
});
after(() => {
  _dep.fetch = fetchReal;
  console.log = logReal;
});

const ss = async (...args) => {
  const client = clienteFalso();
  await plugin.run({ chat: "ss@g.us", isGroup: true }, { client, args });
  return globalThis.enviados;
};

test("ss: una dirección sin https:// va con https://, y la de siempre como venía", () => {
  assert.equal(direccionParaCaptura("google.com"), "https://google.com/");
  assert.equal(direccionParaCaptura("www.example.com/precios?moneda=uyu"), "https://www.example.com/precios?moneda=uyu");
  assert.equal(direccionParaCaptura("https://example.com/a"), "https://example.com/a");
  assert.equal(direccionParaCaptura("http://example.com"), "http://example.com/");
  assert.equal(direccionParaCaptura("HTTPS://Example.COM"), "https://example.com/", "como la escribe URL");
  assert.equal(direccionParaCaptura("<example.com>"), "https://example.com/");
  assert.equal(direccionParaCaptura("ñandú.com.uy"), "https://xn--and-6ma2c.com.uy/");
  assert.equal(direccionParaCaptura("192.168.0.1"), "https://192.168.0.1/");
});

test("ss: lo que no es una dirección web no se pide", () => {
  for (const texto of ["hola", "", "ftp://example.com", "javascript:alert(1)", "https://user:clave@example.com", "localhost", "example.invalidtld"]) {
    assert.equal(direccionParaCaptura(texto), null, texto);
  }
});

test("ss: pide la captura con https:// y manda la imagen", async () => {
  const enviados = await ss("google.com");
  assert.deepEqual(pedidos, [`${SERVICIO}https://google.com/`]);
  assert.equal(enviados.length, 1);
  assert.deepEqual(enviados[0].archivo, PNG);
});

test("ss: sin dirección, o con algo que no lo es, contesta sin pedir nada", async () => {
  assert.deepEqual((await ss()).map((e) => e.msg.text), ["*[❕]* Ingrese un enlace"]);
  assert.deepEqual((await ss("hola")).map((e) => e.msg.text), ["Eso no parece una dirección web. Probá así: .ss google.com"]);
  assert.deepEqual(pedidos, []);
});

// What the service answers when it can't take it: its line of text went out as the capture.
test("ss: si el servicio no devuelve una imagen, no la manda: dice que no pudo", async () => {
  const noPudo = "No pude sacar la captura de esa página.";
  respuesta = () => ({ ok: false, status: 404, headers: new Headers({}), arrayBuffer: async () => Buffer.from("Invalid url in thumbnail request.\r\n") });
  assert.deepEqual((await ss("google.com")).map((e) => e.msg?.text ?? "archivo"), [noPudo]);
  respuesta = () => ({ ok: false, status: 500, headers: new Headers({ "content-type": "image/png" }), arrayBuffer: async () => PNG });
  assert.deepEqual((await ss("google.com")).map((e) => e.msg?.text ?? "archivo"), [noPudo], "un error, aunque traiga una imagen");
  respuesta = () => ({ ok: true, status: 200, headers: new Headers({ "content-type": "text/html" }), arrayBuffer: async () => Buffer.from("<html></html>") });
  assert.deepEqual((await ss("google.com")).map((e) => e.msg?.text ?? "archivo"), [noPudo]);
  respuesta = () => {
    throw new Error("sin red");
  };
  assert.deepEqual((await ss("google.com")).map((e) => e.msg?.text ?? "archivo"), [noPudo]);
});
