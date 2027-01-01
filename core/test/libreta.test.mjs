import { test } from "node:test";
import assert from "node:assert/strict";
import { crearLibreta, revisarLibreta } from "../whatsapp/libreta.js";

// What a bot without a database knows of people (libreta.js): who wrote, since it started.
const [ANA, BETO] = ["300000000000001@lid", "300000000000002@lid"];
const [NUMERO, OTRO] = ["59899000001@s.whatsapp.net", "59899000002@s.whatsapp.net"];

test("libreta: cada uno con su LID y su número, por cualquiera de los dos", () => {
  const l = crearLibreta();
  assert.deepEqual([l.getUser(ANA), l.lidDeNumero(NUMERO), l.jidDeLid(ANA)], [null, null, null], "a nadie, al arrancar");
  l.anotar({ sender: ANA, senderJid: NUMERO });
  assert.deepEqual(l.getUser(ANA), { lid: ANA, jid: NUMERO });
  assert.deepEqual(l.getUser(NUMERO), { lid: ANA, jid: NUMERO });
  assert.deepEqual([l.lidDeNumero(NUMERO), l.jidDeLid(ANA)], [ANA, NUMERO]);
  l.anotar({ sender: ANA, senderJid: "" });
  assert.equal(l.jidDeLid(ANA), NUMERO, "un mensaje con la LID sola no le saca el número");
});

// A number moves on: recycled, or left by its owner for another.
test("libreta: un número es del último que escribió con él, y quien cambia de número deja el de antes", () => {
  const l = crearLibreta();
  l.anotar({ sender: ANA, senderJid: NUMERO });
  l.anotar({ sender: BETO, senderJid: NUMERO });
  assert.deepEqual([l.lidDeNumero(NUMERO), l.jidDeLid(BETO), l.jidDeLid(ANA)], [BETO, NUMERO, null]);
  assert.deepEqual(l.getUser(ANA), { lid: ANA, jid: null }, "a ella se la sigue conociendo, sin número");
  l.anotar({ sender: BETO, senderJid: OTRO });
  assert.deepEqual([l.lidDeNumero(NUMERO), l.lidDeNumero(OTRO), l.jidDeLid(BETO)], [null, BETO, OTRO]);
});

test("libreta: a quien se conoce solo por el número se lo encuentra por él, hasta que aparece su LID", () => {
  const l = crearLibreta();
  l.anotar({ sender: NUMERO, senderJid: NUMERO });
  assert.deepEqual([l.lidDeNumero(NUMERO), l.getUser(NUMERO)], [NUMERO, { lid: NUMERO, jid: NUMERO }]);
  l.anotar({ sender: ANA, senderJid: NUMERO });
  assert.deepEqual([l.lidDeNumero(NUMERO), l.getUser(NUMERO)], [ANA, { lid: ANA, jid: NUMERO }]);
  l.anotar({ sender: NUMERO });
  assert.equal(l.lidDeNumero(NUMERO), ANA, "y con el número solo sigue siendo ella");
});

test("libreta: no anota a quien no es una LID ni un número", () => {
  const l = crearLibreta();
  for (const m of [{}, { sender: "" }, { sender: "1234@bot" }, { sender: null, senderJid: null }]) l.anotar(m);
  l.anotar();
  assert.deepEqual(["1234@bot", "", undefined, null].map(l.getUser), [null, null, null, null]);
});

test("libreta: los owners son los de sus números, escritos como sea, con la LID que tengan", () => {
  const l = crearLibreta({ owners: ["+598 99 000 001", 59899000002, ""] });
  assert.deepEqual(l.numerosDeOwners(), [NUMERO, OTRO]);
  assert.deepEqual([...l.idsDeOwners()], [NUMERO, OTRO]);
  l.anotar({ sender: ANA, senderJid: NUMERO });
  assert.deepEqual([...l.idsDeOwners()], [NUMERO, ANA, OTRO]);
  assert.deepEqual([NUMERO, ANA, BETO].map(l.esOwner), [true, true, false]);
  assert.deepEqual(crearLibreta().numerosDeOwners(), []);
});

test("libreta: a una que le falta algo, el bot no arranca y dice qué", () => {
  const entera = crearLibreta();
  assert.equal(revisarLibreta(entera), entera);
  assert.throws(() => revisarLibreta({ ...entera, jidDeLid: undefined, esOwner: true }), /A la libreta le falta «jidDeLid», «esOwner»\. Lo que tiene que traer: getUser, lidDeNumero, jidDeLid, numerosDeOwners, esOwner, idsDeOwners\./);
  assert.throws(() => revisarLibreta(undefined), /A la libreta le falta «getUser»/);
});
