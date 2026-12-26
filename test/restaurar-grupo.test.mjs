import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import {
  A,
  AHORA,
  ANA,
  APP,
  B,
  BETO,
  CARO,
  DIA,
  F,
  GENTE,
  HORA,
  L,
  NUMERO_ANA,
  NUMERO_BETO,
  QUEDAN,
  QUEDAN_DEL_CHAT,
  R,
  RESPALDO,
  VIENEN_DEL_CHAT,
  aMano,
  archivoDe,
  cargar,
  carpeta,
  columnaDelGrupo,
  columnasDe,
  dados,
  deLaPersona,
  diaDe,
  enganchadas,
  fila,
  filas,
  foto,
  leer,
  limpiar,
  llenar,
  persona,
  preparar,
  shaDe,
  sinElGrupo,
  sinNumeros,
  todoLleno,
  webp,
  ogg,
} from "./helpers-backup-grupo.mjs";

before(() => preparar("restaurar-grupo"));
beforeEach(limpiar);

// ---------- what's whose ----------

test("cada tabla de un grupo viene con el archivo o queda como está, y la que queda dice por qué", () => {
  const delGrupo = [...RESPALDO.DEL_GRUPO.chat, ...RESPALDO.DEL_GRUPO.remoteJid];
  assert.deepEqual(Object.keys(R.QUEDAN).sort(), [...QUEDAN].sort());
  for (const [tabla, porQue] of Object.entries(R.QUEDAN)) {
    assert.ok(delGrupo.includes(tabla), `${tabla} es de un grupo`);
    assert.ok(typeof porQue === "string" && porQue.length > 10, `${tabla} dice por qué`);
  }
  // The rest come, each one once: the ones with a column for the group, then the ones that hang from those.
  assert.deepEqual([...R.tablasDelGrupo(), "chats", ...QUEDAN].sort(), [...delGrupo].sort());
  assert.deepEqual([...R.tablasPorSusFilas(), ...R.DEL_BOT_POR_REFERENCIA].sort(), Object.keys(RESPALDO.POR_SUS_FILAS).sort());
  assert.deepEqual(R.DEL_BOT_POR_REFERENCIA, ["stickers_descripcion", "stickers_sonido", "partidos"]);
  // And what the reader is told is those, with the matches a market names, which are only read.
  const o = R.opcionesDeLectura();
  assert.deepEqual([...o.delGrupo.chat, ...o.delGrupo.remoteJid].sort(), [...R.tablasDelGrupo(), "chats"].sort());
  assert.deepEqual(Object.keys(o.porSusFilas).sort(), [...R.tablasPorSusFilas(), "partidos"].sort());
});

test("cada columna de la fila del grupo viene con el archivo, queda como está o se pone como la pone su comando", () => {
  const todas = columnasDe("chats").map((c) => c.name);
  assert.deepEqual(Object.keys(R.QUEDAN_DEL_CHAT).sort(), [...QUEDAN_DEL_CHAT].sort());
  for (const [columna, porQue] of Object.entries(R.QUEDAN_DEL_CHAT)) assert.ok(typeof porQue === "string" && porQue.length > 5, `${columna} dice por qué`);
  assert.deepEqual(R.COMO_SUS_COMANDOS, ["horarioGrupo", "iniciativa", "diarioDesde"]);
  const dichas = [...QUEDAN_DEL_CHAT, ...R.COMO_SUS_COMANDOS, ...VIENEN_DEL_CHAT];
  // The ones this list doesn't name are the newest, which the test below pins by what they do; here, that none is
  // named twice and none is gone.
  assert.equal(new Set(dichas).size, dichas.length);
  for (const columna of dichas) assert.ok(todas.includes(columna), `chats.${columna} existe`);
});

test("cada tipo de tarea pendiente dice cuántas pueden volver, y de qué tabla es el id de las que tienen uno", () => {
  const tipos = [...F.PENDIENTES_QUE_TERMINAN, ...F.PENDIENTES_QUE_EMPIEZAN, ...F.PENDIENTES_A_SU_HORA];
  const { tipos: dichos } = R.opcionesDeLectura().pendientes;
  assert.deepEqual(Object.keys(dichos).sort(), [...tipos].sort());
  const conId = { cerrar_mercado: "mercados", anular_mercado: "mercados", changa_vence: "changas", bolsa_changa_vence: "bolsa_changas", espia_vence: "espias_misiones", encargo_vence: "encargos", pueblo_evento_fin: "pueblo_eventos", servicio_vence: "servicios", banco_remate: "banco_remates" };
  assert.deepEqual(R.PENDIENTES_CON_ID, conId);
  for (const [tipo, dicho] of Object.entries(dichos)) {
    assert.equal(dicho.conId, tipo in conId, tipo);
    assert.equal(dicho.porPersona, tipo === "recordatorio", tipo);
    // What's to start something is one a day or so; what ends something, one for each thing going on.
    const esperado = R.PENDIENTES_MAX[tipo] ?? (F.PENDIENTES_QUE_EMPIEZAN.includes(tipo) ? 3 : 50);
    assert.equal(dicho.maximo, esperado, tipo);
  }
  assert.deepEqual(R.PENDIENTES_MAX, { escena_laburo: 150, recordatorio: 100, cerrar_mercado: 30, anular_mercado: 30, robo_auto: 20, reintento_descarga: 0 });
});

test("lo que apunta a otra tabla: cada columna existe, apunta a una tabla del grupo que cuenta sus ids, y las que cuelgan de otra están todas", () => {
  const conContador = new Set(
    F.db
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND sql LIKE '%AUTOINCREMENT%'`)
      .all()
      .map((x) => x.name),
  );
  const vienen = [...R.tablasDelGrupo(), ...R.tablasPorSusFilas()];
  const tiene = (tabla, columna) => columnasDe(tabla).some((c) => c.name === columna);
  for (const [tabla, columna, apunta] of R.APUNTAN) {
    assert.ok(vienen.includes(tabla) && tiene(tabla, columna), `${tabla}.${columna}`);
    assert.ok(vienen.includes(apunta) && conContador.has(apunta), `${apunta} cuenta sus ids`);
  }
  for (const [tabla, columna, camino, apunta, donde] of R.APUNTAN_EN_JSON) {
    assert.ok(vienen.includes(tabla) && tiene(tabla, columna), `${tabla}.${columna}`);
    assert.ok(vienen.includes(apunta) && conContador.has(apunta), `${apunta} cuenta sus ids`);
    assert.match(camino, /^\$\.\w+$/);
    F.db.prepare(`SELECT 1 FROM "${tabla}" WHERE ${donde}`).all(); // the condition is one of that table's
  }
  for (const apunta of Object.values(R.PENDIENTES_CON_ID)) assert.ok(vienen.includes(apunta) && conContador.has(apunta), `${apunta} cuenta sus ids`);
  // A table that's a group's through another's rows points at it: all of them are there, by that same column.
  for (const tabla of R.tablasPorSusFilas()) {
    const [columna, suTabla] = RESPALDO.POR_SUS_FILAS[tabla];
    assert.ok(
      R.APUNTAN.some(([t, c, a]) => t === tabla && c === columna && a === suTabla),
      `${tabla}.${columna}`,
    );
  }
});

// What keeps a group's rows from ever landing on another group's: a file that was read has only its own group's rows,
// but a key without the group in it could still be taken, in the bot's database, by a row of another one.
test("ninguna fila que viene puede chocar con la de otro grupo: cada clave de sus tablas lleva el grupo, o es un número que la carga da, o cuelga de una fila que lo tiene", () => {
  const clavesDe = (tabla) => {
    const propia = columnasDe(tabla)
      .filter((c) => c.pk)
      .sort((a, b) => a.pk - b.pk)
      .map((c) => c.name);
    const unicas = F.db
      .prepare(`PRAGMA index_list("${tabla}")`)
      .all()
      .filter((i) => i.unique && i.origin !== "pk")
      .map((i) =>
        F.db
          .prepare(`PRAGMA index_info("${i.name}")`)
          .all()
          .map((c) => c.name),
      );
    return [...(propia.length ? [propia] : []), ...unicas];
  };
  const cuentaSusIds = (tabla) => Boolean(F.db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ? AND sql LIKE '%AUTOINCREMENT%'`).get(tabla));
  // A number the load gives: the table's own counted id, or the id of the row it hangs from.
  const dado = (tabla, columna) => (columna === "id" && cuentaSusIds(tabla)) || R.APUNTAN.some(([suya, suColumna, apuntada]) => suya === tabla && suColumna === columna && cuentaSusIds(apuntada));
  const vistas = [];
  for (const [columna, tablas] of Object.entries(RESPALDO.DEL_GRUPO)) {
    for (const tabla of tablas) {
      if (tabla in R.QUEDAN) continue;
      vistas.push(tabla);
      for (const clave of clavesDe(tabla)) assert.ok(clave.includes(columna) || clave.some((c) => dado(tabla, c)), `${tabla}: (${clave.join(", ")})`);
    }
  }
  for (const [tabla, [columna]] of Object.entries(RESPALDO.POR_SUS_FILAS)) {
    if (R.DEL_BOT_POR_REFERENCIA.includes(tabla)) continue;
    vistas.push(tabla);
    for (const clave of clavesDe(tabla)) assert.ok(clave.includes(columna) || clave.some((c) => dado(tabla, c)), `${tabla}: (${clave.join(", ")})`);
  }
  // And it does look at something: tables with a key of each kind.
  for (const tabla of ["urucoins", "mercados", "apuestas_mercado", "servicios_resenas", "chats"]) assert.ok(vistas.includes(tabla), tabla);
  assert.deepEqual(clavesDe("urucoins"), [["chat", "usuario"]]);
  assert.deepEqual(clavesDe("servicios_resenas"), [["servicio"]]);
  assert.equal(dado("servicios_resenas", "servicio"), true);
  assert.equal(dado("urucoins", "usuario"), false);
});

// ---------- loading one ----------

test("restaurar: cargado enseguida, el archivo deja todo como estaba: lo del grupo, lo de los demás y lo del bot", (t) => {
  todoLleno();
  const antes = foto();
  const hecho = cargar(t, archivoDe(t));
  assert.deepEqual(sinNumeros(foto()), sinNumeros(antes));
  assert.deepEqual(hecho.afuera, {});
  // Every row kept its number, but what's left to do, which never does.
  assert.deepEqual([hecho.quitarHorario, hecho.apagada, hecho.numeros], [false, false, ["pendientes"]]);
  assert.deepEqual(enganchadas(), ["main"]);
});

test("restaurar: lo que cambió en el grupo después del archivo vuelve a como estaba en él, y de otro grupo no se toca nada", (t) => {
  const { deA, deB } = todoLleno();
  const recibido = archivoDe(t);
  const enElArchivo = foto();
  // Since then, in the group: a balance that moved, a streak that's gone, a balance and a market that weren't there, a
  // market with another title, other rules.
  F.db.prepare(`UPDATE urucoins SET saldo = saldo + 1000 WHERE chat = ?`).run(A);
  F.db.prepare(`DELETE FROM rachas WHERE chat = ?`).run(A);
  fila("urucoins", { chat: A });
  const nuevo = fila("mercados", { chat: A });
  fila("apuestas_mercado", { mercado_id: nuevo.id });
  F.db.prepare(`UPDATE mercados SET titulo = 'otro' WHERE id = ?`).run(deA.mercados.id);
  F.db.prepare(`UPDATE chats SET reglas = 'otras', welcome = 0, games = 0 WHERE remoteJid = ?`).run(A);
  // And in the other one, which stays as it is now.
  F.db.prepare(`UPDATE urucoins SET saldo = saldo + 1000 WHERE chat = ?`).run(B);
  F.db.prepare(`UPDATE chats SET reglas = 'las de B' WHERE remoteJid = ?`).run(B);
  const otro = fila("mercados", { chat: B });
  const ahora = foto();

  const hecho = cargar(t, recibido);
  const despues = foto();
  assert.deepEqual(sinNumeros(sinElGrupo(B, despues)), sinNumeros(sinElGrupo(B, enElArchivo)));
  assert.deepEqual(sinElGrupo(A, despues), sinElGrupo(A, ahora));
  assert.deepEqual(hecho.numeros, ["pendientes"]);
  // The market made since is gone with its bets, and the next one doesn't get its number.
  assert.equal(F.db.prepare(`SELECT COUNT(*) AS n FROM apuestas_mercado WHERE mercado_id = ?`).get(nuevo.id).n, 0);
  const siguiente = F.db.prepare(`INSERT INTO mercados (chat, titulo, opciones, cierra_en, creado_por, creado) VALUES (?, 'otro más', '[]', 1, ?, 1)`).run(A, ANA).lastInsertRowid;
  assert.ok(siguiente > otro.id && otro.id > nuevo.id && deB.mercados.id !== deA.mercados.id);
});

test("restaurar: lo que no viene con el archivo queda como está: lo que puso el dueño del bot, lo que cuentan sus frenos y quién pidió ser espía", (t) => {
  todoLleno();
  const recibido = archivoDe(t);
  // Since the file, all of it changed: what's there now is what stays.
  for (const tabla of QUEDAN) {
    F.db.prepare(`DELETE FROM "${tabla}" WHERE "${columnaDelGrupo(tabla)}" = ?`).run(A);
    fila(tabla, { [columnaDelGrupo(tabla)]: A });
  }
  const deAhora = { isBanned: 1, mentions: 0, blacklistMode: 1, mensajesDesde: 111, mensajesPor: "el dueño", mensajesOnDesde: 222, apagadoPor: "alguien", grupoCerradoPorHorario: 1, horarioGrupoFalla: 333, catalogoMostrado: 444, catalogoMensaje: "MSG9" };
  F.db.prepare(`UPDATE chats SET ${Object.keys(deAhora).map((c) => `"${c}" = @${c}`).join(", ")} WHERE remoteJid = @chat`).run({ ...deAhora, chat: A });
  const ahora = foto();
  cargar(t, recibido);
  const despues = foto();
  for (const tabla of QUEDAN) assert.deepEqual(despues[tabla], ahora[tabla], tabla);
  const suya = despues.chats.find((c) => c.remoteJid === A);
  for (const [columna, valor] of Object.entries(deAhora)) assert.equal(suya[columna], valor, columna);
  // Every other column of the group's row is the file's: the ones named here, and any that comes later.
  const delArchivo = ahora.chats.find((c) => c.remoteJid === A);
  for (const columna of Object.keys(suya)) if (!QUEDAN_DEL_CHAT.includes(columna)) assert.deepEqual(suya[columna], delArchivo[columna], columna);
});

test("restaurar: un id que el grupo ya no tiene no vuelve: sus filas reciben números nuevos, por encima de todos los que se dieron, y lo que apuntaba a ellas las sigue", (t) => {
  todoLleno();
  const recibido = archivoDe(t);
  const enElArchivo = foto();
  // Since then the group lost everything and has other rows, and the other group made more: no number of the file's
  // is the group's now.
  for (const tabla of [...RESPALDO.DEL_GRUPO.chat, ...RESPALDO.DEL_GRUPO.remoteJid, ...R.tablasPorSusFilas()].reverse()) {
    const columna = columnaDelGrupo(tabla);
    if (columna) F.db.prepare(`DELETE FROM "${tabla}" WHERE "${columna}" = ?`).run(A);
    else {
      const [suya, suTabla, suColumna] = RESPALDO.POR_SUS_FILAS[tabla];
      F.db.prepare(`DELETE FROM "${tabla}" WHERE "${suya}" IN (SELECT "${suColumna}" FROM "${suTabla}" WHERE "${columnaDelGrupo(suTabla)}" = ?)`).run(A);
    }
  }
  llenar(A);
  for (const tabla of ["mercados", "empresas", "memoria_grupo"]) fila(tabla, { chat: B });
  // And the last market and the last note the bot made are gone: their numbers were given all the same.
  for (const tabla of ["mercados", "memoria_grupo"]) F.db.prepare(`DELETE FROM "${tabla}" WHERE id = ?`).run(fila(tabla, { chat: B }).id);
  const ahora = foto();
  const ultimos = dados();

  const hecho = cargar(t, recibido);
  const despues = foto();
  assert.deepEqual(sinElGrupo(A, despues), sinElGrupo(A, ahora));
  // What the file had, each row under the number after the last its table gave, and pointing at the new ones.
  const conNumero = Object.keys(ultimos).filter((tabla) => [...R.tablasDelGrupo(), ...R.tablasPorSusFilas()].includes(tabla));
  const numero = (tabla) => ultimos[tabla] + 1;
  const esperado = sinElGrupo(B, enElArchivo);
  for (const tabla of conNumero) for (const f of esperado[tabla]) f.id = numero(tabla);
  for (const [tabla, columna, apunta] of R.APUNTAN) for (const f of esperado[tabla]) f[columna] = numero(apunta);
  const suyo = sinElGrupo(B, despues);
  for (const tabla of [...R.tablasDelGrupo(), ...R.tablasPorSusFilas()]) assert.deepEqual(suyo[tabla], esperado[tabla], tabla);
  assert.deepEqual([...hecho.numeros].sort(), [...conNumero].sort());
  // And none of them is given again.
  const siguientes = dados();
  for (const tabla of conNumero) assert.equal(siguientes[tabla], numero(tabla), tabla);
});

test("restaurar: un archivo que trae los números de las filas de otro grupo no las toca ni queda apuntando a ellas", (t) => {
  // The other group's: a market with a bet and its close waiting, a company with a thing, a loan.
  const mercado = fila("mercados", { chat: B });
  const apuesta = fila("apuestas_mercado", { mercado_id: mercado.id });
  const otroMercado = fila("mercados", { chat: B });
  const empresa = fila("empresas", { chat: B });
  const bien = fila("empresas_bienes", { empresa: empresa.id });
  const prestamo = fila("banco_prestamos", { chat: B });
  const cierre = fila("pendientes", { chat: B, tipo: "cerrar_mercado", datos: JSON.stringify({ id: mercado.id }), estado: "pendiente", ejecutar_en: AHORA + HORA });
  const ahora = foto();
  const ultimos = dados();
  const recibido = aMano(t, (b) => {
    // A market under the other group's number, with a bet of its own.
    fila("mercados", { chat: A, id: mercado.id, titulo: "el mío" }, b);
    fila("apuestas_mercado", { mercado_id: mercado.id, usuario: ANA }, b);
    // And what points at rows the file doesn't have: the other group's.
    fila("pueblo_eventos", { chat: A, mercado: otroMercado.id }, b);
    fila("encargos", { chat: A, mercado: otroMercado.id }, b);
    fila("bolsa_changas", { chat: A, empresa: empresa.id }, b);
    fila("banco_remates", { chat: A, prestamo: prestamo.id, origen: "empresa", ref: JSON.stringify({ id: bien.id, nombre: "el camión" }) }, b);
    fila("servicios", { chat: A, tipo: "bien", ref: JSON.stringify({ empresa: empresa.id, bien: bien.id }) }, b);
    fila("pendientes", { chat: A, tipo: "cerrar_mercado", datos: JSON.stringify({ id: otroMercado.id }), estado: "pendiente", ejecutar_en: AHORA + HORA }, b);
    fila("pendientes", { chat: A, tipo: "cerrar_mercado", datos: JSON.stringify({ id: mercado.id }), estado: "pendiente", ejecutar_en: AHORA + HORA }, b);
  });
  cargar(t, recibido);
  const despues = foto();
  // The other group's rows, every one as it was.
  assert.deepEqual(sinElGrupo(A, despues), sinElGrupo(A, ahora));
  assert.deepEqual([despues.mercados.find((m) => m.id === mercado.id).chat, despues.apuestas_mercado.find((a) => a.usuario === apuesta.usuario).mercado_id], [B, mercado.id]);
  assert.deepEqual(JSON.parse(despues.pendientes.find((p) => p.chat === B).datos), { id: mercado.id });
  assert.equal(despues.pendientes.find((p) => p.chat === B).id, cierre.id);
  // The group's market got a number of its own, and its bet and its close follow it.
  const suyo = despues.mercados.find((m) => m.chat === A);
  assert.equal(suyo.id, ultimos.mercados + 1);
  assert.equal(despues.apuestas_mercado.find((a) => a.usuario === ANA).mercado_id, suyo.id);
  const cierres = despues.pendientes.filter((p) => p.chat === A).map((p) => JSON.parse(p.datos).id);
  // What pointed at a row the file doesn't have points at a number that's nobody's, and that nobody will get.
  const deNadie = (tabla, id) => {
    assert.ok(id > ultimos[tabla], `${tabla}: ${id} es nuevo`);
    assert.equal(F.db.prepare(`SELECT COUNT(*) AS n FROM "${tabla}" WHERE id = ?`).get(id).n, 0, `${tabla}: ${id} no es de nadie`);
    assert.ok(dados()[tabla] >= id, `${tabla}: ${id} no se vuelve a dar`);
  };
  const evento = despues.pueblo_eventos.find((e) => e.chat === A);
  const encargo = despues.encargos.find((e) => e.chat === A);
  deNadie("mercados", evento.mercado);
  // The same row, pointed at from two places, is still one.
  assert.equal(encargo.mercado, evento.mercado);
  assert.deepEqual([...cierres].sort(), [suyo.id, evento.mercado].sort());
  deNadie("empresas", despues.bolsa_changas.find((c) => c.chat === A).empresa);
  const remate = despues.banco_remates.find((r) => r.chat === A);
  deNadie("banco_prestamos", remate.prestamo);
  deNadie("empresas_bienes", JSON.parse(remate.ref).id);
  assert.equal(JSON.parse(remate.ref).nombre, "el camión");
  const servicio = JSON.parse(despues.servicios.find((x) => x.chat === A).ref);
  deNadie("empresas", servicio.empresa);
  assert.equal(servicio.empresa, despues.bolsa_changas.find((c) => c.chat === A).empresa);
  assert.equal(servicio.bien, JSON.parse(remate.ref).id);
  assert.notEqual(servicio.bien, bien.id);
});

test("restaurar: lo que apunta a una fila que el archivo no trae, de una tabla en la que el bot nunca tuvo ninguna, recibe un número que no se le da a nadie más", (t) => {
  const recibido = aMano(t, (b) => fila("pueblo_eventos", { chat: A, mercado: 77 }, b));
  assert.equal(dados().mercados, undefined);
  cargar(t, recibido);
  assert.deepEqual(F.db.prepare(`SELECT mercado FROM pueblo_eventos WHERE chat = ?`).all(A), [{ mercado: 1 }]);
  // The first market the bot makes is the one after.
  assert.equal(dados().mercados, 1);
});

test("restaurar: lo que apunta a otra tabla dentro de un texto solo se cambia donde lo es: un servicio de otro tipo, o un remate de otro origen, quedan como vinieron", (t) => {
  const recibido = aMano(t, (b) => {
    fila("servicios", { chat: A, tipo: "arreglo", ref: JSON.stringify({ empresa: 7, bien: "el camión" }) }, b);
    fila("servicios", { chat: A, tipo: "bien", ref: JSON.stringify({ empresa: "la mía", bien: 2.5 }) }, b);
    fila("servicios", { chat: A, tipo: "bien", ref: "" }, b);
    fila("banco_remates", { chat: A, origen: "prestamo", ref: JSON.stringify({ id: 7 }), prestamo: 0 }, b);
  });
  cargar(t, recibido);
  assert.deepEqual(
    F.db
      .prepare(`SELECT ref FROM servicios WHERE chat = ? ORDER BY id`)
      .all(A)
      .map((x) => x.ref),
    [JSON.stringify({ empresa: 7, bien: "el camión" }), JSON.stringify({ empresa: "la mía", bien: 2.5 }), ""],
  );
  const remate = F.db.prepare(`SELECT ref, prestamo FROM banco_remates WHERE chat = ?`).get(A);
  assert.deepEqual([JSON.parse(remate.ref), remate.prestamo], [{ id: 7 }, 0]);
});

test("restaurar: lo que está por hacerse vuelve con su número cambiado y solo lo que espera cambia a qué apunta", (t) => {
  const mercado = fila("mercados", { chat: A });
  fila("pendientes", { chat: A, tipo: "cerrar_mercado", datos: JSON.stringify({ id: mercado.id }), estado: "pendiente", ejecutar_en: AHORA + HORA });
  fila("pendientes", { chat: A, tipo: "anular_mercado", datos: JSON.stringify({ id: 424242 }), estado: "hecho", ejecutar_en: AHORA - HORA });
  fila("pendientes", { chat: A, tipo: "recordatorio", usuario: ANA, datos: JSON.stringify({ texto: "comprar pan", id: 9 }), estado: "pendiente", ejecutar_en: AHORA + HORA });
  const deOtro = fila("pendientes", { chat: B, tipo: "recordatorio", usuario: ANA, datos: JSON.stringify({ texto: "en B" }), estado: "pendiente", ejecutar_en: AHORA + HORA });
  const ultimo = dados().pendientes ?? F.db.prepare(`SELECT MAX(id) AS n FROM pendientes`).get().n;
  cargar(t, archivoDe(t));
  const suyos = F.db.prepare(`SELECT id, tipo, datos, estado FROM pendientes WHERE chat = ? ORDER BY id`).all(A);
  assert.deepEqual(
    suyos.map((p) => [p.tipo, JSON.parse(p.datos), p.estado]),
    [
      ["cerrar_mercado", { id: mercado.id }, "pendiente"],
      // Done: nothing runs it again, and it's told as it was.
      ["anular_mercado", { id: 424242 }, "hecho"],
      // An id in a reminder is no row's.
      ["recordatorio", { texto: "comprar pan", id: 9 }, "pendiente"],
    ],
  );
  assert.ok(suyos.every((p) => p.id > ultimo));
  assert.deepEqual(F.db.prepare(`SELECT id, datos FROM pendientes WHERE chat = ?`).all(B), [{ id: deOtro.id, datos: deOtro.datos }]);
});

// ---------- loading one: the people ----------

test("restaurar: de la gente vuelve lo que cada uno tenía en el grupo; lo que tiene en otros, su nombre y lo demás de su fila quedan como están", (t) => {
  persona(ANA, NUMERO_ANA, "Ana", { [A]: { warn: 1, messageCount: 40 }, [B]: { warn: 2 } });
  persona(BETO, NUMERO_BETO, "Beto", { [A]: { warn: 4 } });
  F.db.prepare(`INSERT OR IGNORE INTO chats (remoteJid) VALUES (?)`).run(A);
  const recibido = archivoDe(t);
  // Since the file: Ana has more warnings here and there, another name and a nickname; someone new wrote; Beto's row
  // is gone.
  F.db.prepare(`UPDATE users SET inGroup = ?, pushName = 'Ana María', apodo = 'Anita', banned = 1 WHERE lid = ?`).run(JSON.stringify({ [B]: { warn: 6 }, [A]: { warn: 3, messageCount: 90, afk: 5 } }), ANA);
  persona(CARO, "", "Caro", { [A]: { warn: 9 }, [B]: { messageCount: 7 } });
  F.db.prepare(`DELETE FROM users WHERE lid = ?`).run(BETO);
  cargar(t, recibido);
  const ana = deLaPersona(ANA);
  assert.deepEqual(ana.inGroup, { [B]: { warn: 6 }, [A]: { warn: 1, messageCount: 40 } });
  assert.deepEqual([ana.jid, ana.pushName, ana.apodo, ana.banned], [NUMERO_ANA, "Ana María", "Anita", 1]);
  // Who had nothing in the group when the file was made has nothing there now.
  assert.deepEqual(deLaPersona(CARO).inGroup, { [B]: { messageCount: 7 } });
  // Who the bot doesn't know gets a row as their first message would make it: with no number, and no name, which a
  // group's file doesn't give anyone.
  const { inGroup, ...resto } = deLaPersona(BETO);
  assert.deepEqual(inGroup, { [A]: { warn: 4 } });
  assert.deepEqual(resto, { lid: BETO, jid: "", pushName: "", banned: 0, couple: "", coupleTime: -1, couplesHistory: "[]", commandAttempts: 0, lastmining: 0, married: "", marriedTime: -1, mute: 0, warn: 0, memoria: "", timestamp: null, apodo: "", genero: "", sinMusicaHasta: 0 });
});

test("restaurar: lo de quien el archivo trae por su número va a la fila que hoy es de ese número, y lo que trae por su id es lo que queda", (t) => {
  const NUMERO_CARO = "59899000003@s.whatsapp.net";
  const NUMERO_DANI = "59899000004@s.whatsapp.net";
  // Ana has her row by her id; Beto only an old one by his number; Caro, both; Dani, none.
  persona(ANA, NUMERO_ANA, "Ana", { [B]: { warn: 2 } });
  persona(NUMERO_BETO, NUMERO_BETO, "Beto", {});
  persona(CARO, NUMERO_CARO, "Caro", {});
  persona(NUMERO_CARO, NUMERO_CARO, "Caro", { [B]: { warn: 8 } });
  const recibido = aMano(t, (b) => {
    const poner = (clave, enA) => b.prepare(`INSERT INTO users (lid, pushName, inGroup) VALUES (?, 'x', ?)`).run(clave, JSON.stringify({ [A]: enA }));
    poner(NUMERO_ANA, { warn: 1 });
    poner(CARO, { warn: 5 });
    poner(NUMERO_BETO, { warn: 3 });
    poner(NUMERO_CARO, { warn: 6 });
    poner(NUMERO_DANI, { warn: 7 });
  });
  cargar(t, recibido);
  assert.deepEqual(deLaPersona(ANA).inGroup, { [B]: { warn: 2 }, [A]: { warn: 1 } });
  assert.deepEqual(deLaPersona(NUMERO_BETO).inGroup, { [A]: { warn: 3 } });
  // By her id, what her id brought; her old row has nothing of the group, and what it had elsewhere.
  assert.deepEqual(deLaPersona(CARO).inGroup, { [A]: { warn: 5 } });
  assert.deepEqual(deLaPersona(NUMERO_CARO).inGroup, { [B]: { warn: 8 } });
  const dani = deLaPersona(NUMERO_DANI);
  assert.deepEqual([dani.jid, dani.pushName, dani.inGroup], [NUMERO_DANI, "", { [A]: { warn: 7 } }]);
  assert.equal(F.db.prepare(`SELECT COUNT(*) AS n FROM users`).get().n, 5);
});

test("restaurar: un número que cambió de manos lleva lo suyo a quien el grupo dice que lo tiene hoy, y no a quien la base conoce por él", (t) => {
  const NUMERO = "59899000009@s.whatsapp.net";
  const NUEVA = "44444444@lid";
  // The database knows Beto by that number, from when it was his.
  persona(BETO, NUMERO, "Beto", { [B]: { warn: 2 } });
  const recibido = () => aMano(t, (b) => b.prepare(`INSERT INTO users (lid, pushName, inGroup) VALUES (?, 'x', ?)`).run(NUMERO, JSON.stringify({ [A]: { warn: 4 } })));
  // The group lists it as someone else's, and Beto with another one.
  const deBeto = { id: BETO, phoneNumber: NUMERO_BETO, admin: null };
  cargar(t, recibido(), { participantes: [{ id: NUEVA, phoneNumber: NUMERO, admin: null }, deBeto] });
  assert.deepEqual(deLaPersona(BETO).inGroup, { [B]: { warn: 2 } });
  const nueva = deLaPersona(NUEVA);
  assert.deepEqual([nueva.jid, nueva.pushName, nueva.inGroup], ["", "", { [A]: { warn: 4 } }]);
  // With nobody in the group under that number, and Beto there with another: it isn't his any more, and what the file
  // brings by it stays under the number.
  F.db.prepare(`DELETE FROM users WHERE lid = ?`).run(NUEVA);
  cargar(t, recibido(), { participantes: [deBeto] });
  assert.deepEqual(deLaPersona(BETO).inGroup, { [B]: { warn: 2 } });
  const delNumero = deLaPersona(NUMERO);
  assert.deepEqual([delNumero.jid, delNumero.pushName, delNumero.inGroup], [NUMERO, "", { [A]: { warn: 4 } }]);
  // And with the group saying nothing of either, the database's word is all there is: it's Beto's.
  F.db.prepare(`DELETE FROM users WHERE lid = ?`).run(NUMERO);
  cargar(t, recibido(), { participantes: [] });
  assert.deepEqual(deLaPersona(BETO).inGroup, { [B]: { warn: 2 }, [A]: { warn: 4 } });
  assert.equal(F.db.prepare(`SELECT COUNT(*) AS n FROM users`).get().n, 1);
});

test("restaurar: una fila que no se lee como lo que el bot guarda vuelve a servir, con lo del grupo y nada más", (t) => {
  persona(ANA, NUMERO_ANA, "Ana", `{"${B}": {`);
  persona(BETO, NUMERO_BETO, "Beto", "[1, 2]");
  persona(CARO, "", "Caro", `{"${A}": {`);
  const recibido = aMano(t, (b) => {
    for (const lid of [ANA, BETO]) b.prepare(`INSERT INTO users (lid, pushName, inGroup) VALUES (?, 'x', ?)`).run(lid, JSON.stringify({ [A]: { warn: 1 } }));
  });
  cargar(t, recibido);
  assert.deepEqual(deLaPersona(ANA).inGroup, { [A]: { warn: 1 } });
  assert.deepEqual(deLaPersona(BETO).inGroup, { [A]: { warn: 1 } });
  // One the file says nothing of is left as it is.
  assert.equal(F.db.prepare(`SELECT inGroup FROM users WHERE lid = ?`).get(CARO).inGroup, `{"${A}": {`);
});

test("restaurar: nadie queda silenciado por un archivo si no podría estarlo por el comando: ni el bot, ni sus dueños, ni los admins del grupo", (t) => {
  const OWNER = "99999999@lid";
  const BOT = "88888888@lid";
  const client = { user: { lid: BOT, jid: "59899000009@s.whatsapp.net" } };
  persona(OWNER, "59899111222@s.whatsapp.net", "La dueña", {});
  persona(BOT, "59899000009@s.whatsapp.net", "Claudia", {});
  for (const [lid, numero] of [[ANA, NUMERO_ANA], [BETO, NUMERO_BETO], [CARO, ""]]) persona(lid, numero, "x", {});
  const recibido = aMano(t, (b) => {
    for (const lid of [ANA, BETO, CARO, OWNER, BOT, "77777777@lid"]) b.prepare(`INSERT INTO users (lid, pushName, inGroup) VALUES (?, 'x', ?)`).run(lid, JSON.stringify({ [A]: { mute: true, warn: 2 } }));
  });
  cargar(t, recibido, { client, participantes: [...GENTE, { id: NUMERO_BETO, admin: "superadmin" }].filter((p) => p.id !== BETO) });
  const silenciado = (lid) => deLaPersona(lid).inGroup[A];
  assert.deepEqual(silenciado(ANA), { mute: true, warn: 2 });
  // An admin the group lists by number, one it lists by id, the owner and the bot itself.
  for (const lid of [BETO, CARO, OWNER, BOT]) assert.deepEqual(silenciado(lid), { mute: false, warn: 2 }, lid);
  assert.deepEqual(silenciado("77777777@lid"), { mute: true, warn: 2 });
});

test("restaurar: tampoco queda silenciado un dueño del bot que el archivo trae por su número y el bot todavía no vio", (t) => {
  const NUMERO = "59899111222@s.whatsapp.net";
  const recibido = aMano(t, (b) => b.prepare(`INSERT INTO users (lid, pushName, inGroup) VALUES (?, 'x', ?)`).run(NUMERO, JSON.stringify({ [A]: { mute: true, warn: 2 } })));
  // The group says which id has the number now: what's theirs goes there, and it's still an owner's.
  cargar(t, recibido, { participantes: [...GENTE, { id: "99999999@lid", phoneNumber: NUMERO, admin: null }] });
  assert.deepEqual(deLaPersona("99999999@lid").inGroup[A], { mute: false, warn: 2 });
});

test("restaurar: la lista negra del grupo vuelve, sin el bot", (t) => {
  const client = { user: { lid: "88888888@lid", jid: "59899000009@s.whatsapp.net" } };
  const recibido = aMano(t, (b) => {
    fila("lista_negra", { chat: A, jid: NUMERO_ANA, lid: ANA }, b);
    fila("lista_negra", { chat: A, jid: "59899000009@s.whatsapp.net", lid: "" }, b);
    fila("lista_negra", { chat: A, jid: "otro", lid: "88888888@lid" }, b);
  });
  fila("lista_negra", { chat: B, jid: "59899000009@s.whatsapp.net" });
  cargar(t, recibido, { client });
  assert.deepEqual(
    F.db
      .prepare(`SELECT chat, jid FROM lista_negra ORDER BY chat, jid`)
      .all()
      .map((n) => [n.chat, n.jid]),
    [
      [A, NUMERO_ANA],
      [B, "59899000009@s.whatsapp.net"],
    ],
  );
});

// ---------- loading one: what was left to do, and the time since ----------

test("restaurar: de los recordatorios vuelven los que todavía son para alguien del grupo: no los que ya pasaron, ni los de quien se fue, ni más de los que una persona puede tener", (t) => {
  for (const [lid, numero] of [[ANA, NUMERO_ANA], [BETO, NUMERO_BETO], ["44444444@lid", ""]]) persona(lid, numero, "x", {});
  const recordatorio = (usuario, cuando, texto, chat = A) => fila("pendientes", { chat, usuario, tipo: "recordatorio", datos: JSON.stringify({ texto }), estado: "pendiente", ejecutar_en: cuando });
  recordatorio(ANA, AHORA - DIA + HORA, "ya pasó");
  recordatorio(ANA, AHORA, "justo ahora");
  for (let i = 1; i <= 9; i++) recordatorio(ANA, AHORA + i * HORA, `el ${i}`);
  recordatorio(BETO, AHORA + HORA, "de Beto");
  recordatorio("44444444@lid", AHORA + HORA, "de quien se fue");
  const recibido = archivoDe(t, null, { ahora: AHORA - DIA });
  // Since the file, Ana left herself three in another group: of the ten she can have, seven are left for this one.
  for (let i = 1; i <= 3; i++) recordatorio(ANA, AHORA + i * HORA, `en B ${i}`, B);
  cargar(t, recibido);
  const quedan = (usuario, chat = A) =>
    F.db
      .prepare(`SELECT datos, ejecutar_en FROM pendientes WHERE chat = ? AND usuario = ? AND tipo = 'recordatorio' AND estado = 'pendiente' ORDER BY ejecutar_en`)
      .all(chat, usuario)
      .map((p) => [JSON.parse(p.datos).texto, p.ejecutar_en]);
  // The earliest ones, at their own hour: a reminder doesn't move with the time the bot was away.
  assert.deepEqual(
    quedan(ANA),
    [1, 2, 3, 4, 5, 6, 7].map((i) => [`el ${i}`, AHORA + i * HORA]),
  );
  assert.deepEqual(quedan(BETO), [["de Beto", AHORA + HORA]]);
  assert.deepEqual(quedan("44444444@lid"), []);
  assert.equal(quedan(ANA, B).length, 3);
});

test("restaurar: el tiempo entre el archivo y ahora es, para los plazos del grupo, tiempo que el bot no estuvo: lo que corría sigue desde donde iba", (t) => {
  const DE_ANTES = AHORA - 3 * DIA;
  const changa = fila("changas", { chat: A, vence: DE_ANTES + 2 * HORA });
  const vencida = fila("changas", { chat: A, vence: DE_ANTES - HORA });
  fila("banco_prestamos", { chat: A, proxima: DE_ANTES + DIA });
  fila("rachas", { chat: A, usuario: ANA, ultimoDia: diaDe(DE_ANTES, 1) });
  fila("rachas", { chat: A, usuario: BETO, ultimoDia: diaDe(DE_ANTES, 2) });
  const pendiente = (tipo, cuando, datos = {}) => fila("pendientes", { chat: A, usuario: "bot", tipo, datos: JSON.stringify(datos), estado: "pendiente", ejecutar_en: cuando });
  pendiente("changa_vence", DE_ANTES + 2 * HORA, { id: changa.id });
  pendiente("trivia_relampago", DE_ANTES + HORA);
  pendiente("trivia_relampago", AHORA + HORA);
  const mercado = fila("mercados", { chat: A, cierra_en: DE_ANTES + HORA });
  pendiente("cerrar_mercado", DE_ANTES + HORA, { id: mercado.id });
  pendiente("anular_mercado", DE_ANTES + 2 * HORA, { id: mercado.id });
  pendiente("changa_vence", DE_ANTES - HORA, { id: vencida.id });
  fila("urucoins", { chat: B });
  fila("changas", { chat: B, vence: DE_ANTES + 2 * HORA });
  const recibido = archivoDe(t, null, { ahora: DE_ANTES });
  const hecho = cargar(t, recibido);
  assert.equal(hecho.apagada, false);
  const enA = (tabla, columna) =>
    F.db
      .prepare(`SELECT "${columna}" AS v FROM "${tabla}" WHERE chat = ? ORDER BY "${columna}"`)
      .all(A)
      .map((f) => f.v);
  // What was still running then has as long to go now; what had run out then, hasn't any more now.
  assert.deepEqual(enA("changas", "vence"), [DE_ANTES - HORA, AHORA + 2 * HORA]);
  assert.deepEqual(enA("banco_prestamos", "proxima"), [AHORA + DIA]);
  assert.deepEqual(enA("mercados", "cierra_en"), [DE_ANTES + HORA]);
  // A streak alive when the file was made (its last day was that day or the one before) is alive: its last day is
  // yesterday's. One that was already cut then, still is.
  assert.deepEqual(enA("rachas", "ultimoDia"), [diaDe(DE_ANTES, 2), diaDe(AHORA, 1)]);
  const pendientes = F.db.prepare(`SELECT tipo, estado, ejecutar_en FROM pendientes WHERE chat = ? ORDER BY ejecutar_en, tipo`).all(A);
  assert.deepEqual(
    pendientes.map((p) => [p.tipo, p.estado, p.ejecutar_en - AHORA]),
    [
      // What was to start something while the bot was away is dropped: they'd all come at once.
      ["trivia_relampago", "cancelado", DE_ANTES + HORA - AHORA],
      // What was already due, or came due at its own hour meanwhile, one after the other and not all together.
      ["changa_vence", "pendiente", 20_000],
      ["cerrar_mercado", "pendiente", 40_000],
      ["anular_mercado", "pendiente", 60_000],
      ["trivia_relampago", "pendiente", HORA],
      ["changa_vence", "pendiente", 2 * HORA],
    ],
  );
  // For .inactivos, a stretch nobody could write in.
  assert.deepEqual(F.db.prepare(`SELECT chat, desde, hasta FROM cierres_grupo`).all(), [{ chat: A, desde: DE_ANTES, hasta: AHORA }]);
  assert.deepEqual(F.db.prepare(`SELECT vence FROM changas WHERE chat = ?`).all(B), [{ vence: DE_ANTES + 2 * HORA }]);
});

test("restaurar: un archivo hecho con el bot apagado en el grupo cuenta sus plazos desde que se apagó", (t) => {
  const DE_ANTES = AHORA - 3 * DIA;
  const APAGADA = AHORA - 5 * DIA;
  F.db.prepare(`INSERT INTO chats (remoteJid, apagadoDesde) VALUES (?, ?)`).run(A, APAGADA);
  fila("changas", { chat: A, vence: APAGADA + 2 * HORA });
  const recibido = archivoDe(t, null, { ahora: DE_ANTES });
  // Since then it was switched on.
  F.db.prepare(`UPDATE chats SET apagadoDesde = 0 WHERE remoteJid = ?`).run(A);
  const hecho = cargar(t, recibido);
  assert.equal(hecho.apagada, false);
  assert.deepEqual(F.db.prepare(`SELECT vence FROM changas WHERE chat = ?`).all(A), [{ vence: AHORA + 2 * HORA }]);
  assert.equal(F.getChat(A).apagadoDesde, 0);
  // One that says it went off after it was made isn't believed: from when it was made.
  F.db.prepare(`UPDATE changas SET vence = ? WHERE chat = ?`).run(DE_ANTES + 2 * HORA, A);
  const raro = archivoDe(t, (b) => b.prepare(`UPDATE chats SET apagadoDesde = ? WHERE remoteJid = ?`).run(AHORA + DIA, A), { ahora: DE_ANTES });
  cargar(t, raro);
  assert.deepEqual(F.db.prepare(`SELECT vence FROM changas WHERE chat = ?`).all(A), [{ vence: AHORA + 2 * HORA }]);
});

test("restaurar: con el bot apagado en el grupo sigue apagado desde cuando lo estaba, y los plazos del archivo corren hasta ahí: .claudia on los corre el resto", async (t) => {
  const DE_ANTES = AHORA - 3 * DIA;
  const APAGADA = AHORA - DIA;
  F.db.prepare(`INSERT INTO chats (remoteJid) VALUES (?)`).run(A);
  const changa = fila("changas", { chat: A, vence: DE_ANTES + 2 * HORA });
  fila("pendientes", { chat: A, usuario: "bot", tipo: "changa_vence", datos: JSON.stringify({ id: changa.id }), estado: "pendiente", ejecutar_en: DE_ANTES + 2 * HORA });
  fila("pendientes", { chat: A, usuario: "bot", tipo: "cerrar_mercado", datos: JSON.stringify({ id: 1 }), estado: "pendiente", ejecutar_en: DE_ANTES - HORA });
  const recibido = archivoDe(t, null, { ahora: DE_ANTES });
  F.db.prepare(`UPDATE chats SET apagadoDesde = ?, apagadoPor = ? WHERE remoteJid = ?`).run(APAGADA, ANA, A);
  const hecho = cargar(t, recibido);
  assert.equal(hecho.apagada, true);
  assert.deepEqual([F.getChat(A).apagadoDesde, F.getChat(A).apagadoPor], [APAGADA, ANA]);
  assert.deepEqual(F.db.prepare(`SELECT vence FROM changas WHERE chat = ?`).all(A), [{ vence: APAGADA + 2 * HORA }]);
  // What was due isn't spaced out: nothing of the group runs while it's off.
  assert.deepEqual(
    F.db
      .prepare(`SELECT ejecutar_en FROM pendientes WHERE chat = ? ORDER BY ejecutar_en`)
      .all(A)
      .map((p) => p.ejecutar_en),
    [DE_ANTES - HORA, APAGADA + 2 * HORA],
  );
  assert.deepEqual(F.db.prepare(`SELECT desde, hasta FROM cierres_grupo`).all(), [{ desde: DE_ANTES, hasta: APAGADA }]);
  // Back on, as .claudia on does it.
  const { reanudarPlazos } = await import("../lib/apagado.js");
  reanudarPlazos(A, APAGADA, AHORA);
  assert.deepEqual(F.db.prepare(`SELECT vence FROM changas WHERE chat = ?`).all(A), [{ vence: AHORA + 2 * HORA }]);
});

test("restaurar: un tramo en que el grupo estaba cerrado al hacerse el archivo terminó entonces, y si el grupo está cerrado ahora lo sigue estando", (t) => {
  const DE_ANTES = AHORA - 3 * DIA;
  F.db.prepare(`INSERT INTO chats (remoteJid) VALUES (?)`).run(A);
  F.db.prepare(`INSERT INTO cierres_grupo (chat, desde, hasta) VALUES (?, ?, ?), (?, ?, NULL)`).run(A, 1000, 2000, A, DE_ANTES - HORA);
  const recibido = archivoDe(t, null, { ahora: DE_ANTES });
  const cierres = () => F.db.prepare(`SELECT desde, hasta FROM cierres_grupo WHERE chat = ? ORDER BY desde`).all(A);
  // Open now.
  F.db.prepare(`UPDATE cierres_grupo SET hasta = ? WHERE chat = ? AND hasta IS NULL`).run(DE_ANTES + HORA, A);
  cargar(t, recibido);
  assert.deepEqual(cierres(), [
    { desde: 1000, hasta: 2000 },
    { desde: DE_ANTES - HORA, hasta: DE_ANTES },
    { desde: DE_ANTES, hasta: AHORA },
  ]);
  // Closed now.
  F.db.prepare(`DELETE FROM cierres_grupo`).run();
  F.db.prepare(`INSERT INTO cierres_grupo (chat, desde, hasta) VALUES (?, ?, NULL)`).run(A, AHORA - HORA);
  cargar(t, archivoDe(t, (b) => b.exec(`DELETE FROM cierres_grupo`), { ahora: DE_ANTES }));
  assert.deepEqual(cierres(), [
    { desde: DE_ANTES, hasta: AHORA },
    { desde: AHORA, hasta: null },
  ]);
  // A file that says it's from tomorrow isn't believed: the stretch open in it ended now, and not then.
  const deManana = archivoDe(t, (b) => b.prepare(`UPDATE backup_info SET valor = ? WHERE clave = 'fecha'`).run(String(AHORA + DIA)));
  F.db.prepare(`DELETE FROM cierres_grupo`).run();
  cargar(t, deManana);
  assert.deepEqual(cierres(), [
    { desde: DE_ANTES, hasta: AHORA },
    { desde: AHORA, hasta: AHORA },
  ]);
});

// ---------- loading one: the group's own row, its stickers, and the rest ----------

test("restaurar: el horario del grupo, la iniciativa y el diario se ponen como los ponen sus comandos, y no como un valor", (t) => {
  const fila_ = () => F.getChat(A);
  const estado = () => F.db.prepare(`SELECT proximoVistazo FROM iniciativa_estado WHERE chat = ?`).get(A)?.proximoVistazo || 0;
  // The file's: hours, initiative and a diary. The group has none of the three now.
  F.db.prepare(`INSERT INTO chats (remoteJid, horarioGrupo, iniciativa, diarioDesde, horarioGrupoFalla) VALUES (?, '08:00-22:00', 1, ?, 555)`).run(A, AHORA - 9 * DIA);
  const conTodo = archivoDe(t);
  F.db.prepare(`UPDATE chats SET horarioGrupo = '', iniciativa = 0, diarioDesde = 0, horarioGrupoFalla = 777 WHERE remoteJid = ?`).run(A);
  const sinNada = archivoDe(t);
  const hecho = cargar(t, conTodo);
  assert.equal(hecho.quitarHorario, false);
  // The hours, set again: what kept it from keeping them is forgotten, as when .horariogrupo is sent again.
  assert.deepEqual([fila_().horarioGrupo, fila_().horarioGrupoFalla], ["08:00-22:00", 0]);
  // Switched on now: her next glance is drawn, and the diary is kept from now on.
  assert.equal(fila_().iniciativa, 1);
  assert.ok(estado() > AHORA);
  assert.equal(fila_().diarioDesde, AHORA);
  // With all three on on both sides, nothing is set again: the diary goes on from when it was, and what keeps the bot
  // from keeping the hours stays noted.
  F.db.prepare(`UPDATE chats SET horarioGrupoFalla = 888 WHERE remoteJid = ?`).run(A);
  const proximo = estado();
  cargar(t, archivoDe(t), { ahora: AHORA + HORA });
  assert.deepEqual([fila_().horarioGrupo, fila_().horarioGrupoFalla, fila_().iniciativa, fila_().diarioDesde, estado()], ["08:00-22:00", 888, 1, AHORA, proximo]);
  // The file has none: the initiative and the diary go off, and the hours are for whoever called to take away, which
  // is WhatsApp's to do (it opens the group).
  const sin = cargar(t, sinNada);
  assert.equal(sin.quitarHorario, true);
  assert.deepEqual([fila_().horarioGrupo, fila_().iniciativa, fila_().diarioDesde, estado()], ["08:00-22:00", 0, 0, 0]);
  // Hours the bot can't read aren't hours: the group keeps the ones it has.
  const raro = cargar(
    t,
    archivoDe(t, (b) => b.prepare(`UPDATE chats SET horarioGrupo = 'a cualquier hora' WHERE remoteJid = ?`).run(A)),
  );
  assert.equal(raro.quitarHorario, false);
  assert.equal(fila_().horarioGrupo, "08:00-22:00");
});

// A sticker as the bot keeps it (lib/stickers-grupo.js): its row, and its file under the name its bytes add up to, and
// its sound's too, if it has one.
function sticker(chat, n, { conArchivo = true, sonido = null } = {}) {
  const bytes = webp(n);
  F.db.prepare(`INSERT INTO stickers_grupo (chat, sha, autor, veces, primero, ultimo, sacado, sonido) VALUES (?, ?, ?, 1, 1, 1, 0, ?)`).run(chat, shaDe(bytes), ANA, sonido && shaDe(sonido));
  if (conArchivo) {
    fs.mkdirSync("database/stickers", { recursive: true });
    fs.writeFileSync(`database/stickers/${shaDe(bytes)}.webp`, bytes);
    if (sonido) fs.writeFileSync(`database/stickers/${shaDe(sonido)}.sonido`, sonido);
  }
  return shaDe(bytes);
}
const enDisco = () => (fs.existsSync("database/stickers") ? fs.readdirSync("database/stickers").sort() : []);

test("restaurar: los archivos de los stickers del backup vuelven a su carpeta, y los de los que ya ningún grupo tiene se van", (t) => {
  F.db.prepare(`INSERT INTO chats (remoteJid) VALUES (?)`).run(A);
  const [perdido, compartido, suyo] = [1, 2, 3].map((n) => sticker(A, n));
  F.db.prepare(`INSERT INTO stickers_grupo (chat, sha, autor, veces, primero, ultimo, sacado) VALUES (?, ?, ?, 1, 1, 1, 0)`).run(B, compartido, ANA);
  F.db.prepare(`INSERT INTO stickers_descripcion (sha, descripcion) VALUES (?, 'un gato')`).run(suyo);
  const recibido = archivoDe(t);
  // Since the file: one of them is gone, file and all; the group keeps two new ones, one of them the other group's too.
  F.db.prepare(`DELETE FROM stickers_grupo WHERE chat = ? AND sha = ?`).run(A, perdido);
  fs.rmSync(`database/stickers/${perdido}.webp`);
  const nuevo = sticker(A, 4);
  const deLosDos = sticker(A, 5);
  F.db.prepare(`INSERT INTO stickers_grupo (chat, sha, autor, veces, primero, ultimo, sacado) VALUES (?, ?, ?, 1, 1, 1, 0)`).run(B, deLosDos, ANA);
  cargar(t, recibido);
  assert.deepEqual(
    F.db
      .prepare(`SELECT sha FROM stickers_grupo WHERE chat = ? ORDER BY sha`)
      .all(A)
      .map((f) => f.sha),
    [perdido, compartido, suyo].sort(),
  );
  assert.deepEqual(enDisco(), [perdido, compartido, suyo, deLosDos].map((sha) => `${sha}.webp`).sort());
  assert.deepEqual(fs.readFileSync(`database/stickers/${perdido}.webp`), webp(1));
  assert.ok(!enDisco().includes(`${nuevo}.webp`));
  // What the AI saw in each is the bot's, and stays.
  assert.deepEqual(F.db.prepare(`SELECT sha, descripcion FROM stickers_descripcion`).all(), [{ sha: suyo, descripcion: "un gato" }]);
});

test("restaurar: los sonidos de los stickers vuelven con ellos, y se van los que ya ningún grupo tiene", (t) => {
  F.db.prepare(`INSERT INTO chats (remoteJid) VALUES (?)`).run(A);
  const suyo = sticker(A, 1, { sonido: ogg(1) });
  const mudo = sticker(A, 2);
  F.db.prepare(`INSERT INTO stickers_sonido (sha, descripcion) VALUES (?, 'un maullido')`).run(shaDe(ogg(1)));
  const recibido = archivoDe(t);
  // Since the file: the one with sound was lost, and the other came with one of its own.
  F.db.prepare(`DELETE FROM stickers_grupo WHERE chat = ? AND sha = ?`).run(A, suyo);
  for (const f of enDisco()) fs.rmSync(`database/stickers/${f}`);
  F.db.prepare(`UPDATE stickers_grupo SET sonido = ? WHERE sha = ?`).run(shaDe(ogg(2)), mudo);
  sticker(B, 3, { sonido: ogg(3) });
  fs.writeFileSync(`database/stickers/${shaDe(ogg(2))}.sonido`, ogg(2));
  cargar(t, recibido);
  assert.deepEqual(F.db.prepare(`SELECT sha, sonido FROM stickers_grupo WHERE chat = ? ORDER BY veces, sha`).all(A), [suyo, mudo].sort().map((sha) => ({ sha, sonido: sha === suyo ? shaDe(ogg(1)) : null })));
  assert.deepEqual(enDisco(), [`${suyo}.webp`, `${mudo}.webp`, `${shaDe(ogg(1))}.sonido`, `${shaDe(webp(3))}.webp`, `${shaDe(ogg(3))}.sonido`].sort());
  assert.deepEqual(fs.readFileSync(`database/stickers/${shaDe(ogg(1))}.sonido`), ogg(1));
  assert.deepEqual(F.db.prepare(`SELECT sha, descripcion FROM stickers_sonido`).all(), [{ sha: shaDe(ogg(1)), descripcion: "un maullido" }], "lo que la IA escuchó es del bot, y queda");
});

test("restaurar: si algo falla no cambia nada: ni una fila, ni un archivo de más, ni nada enganchado a la base", (t) => {
  todoLleno();
  const perdido = sticker(A, 7, { sonido: ogg(7) });
  const recibido = archivoDe(t);
  F.db.prepare(`UPDATE urucoins SET saldo = saldo + 1000 WHERE chat = ?`).run(A);
  F.db.prepare(`DELETE FROM stickers_grupo WHERE sha = ?`).run(perdido);
  for (const f of enDisco()) fs.rmSync(`database/stickers/${f}`);
  // Something that fails near the end, with almost everything already written.
  F.db.exec(`CREATE TRIGGER falla BEFORE INSERT ON urucoins_log BEGIN SELECT RAISE(ABORT, 'se rompió'); END`);
  t.after(() => F.db.exec(`DROP TRIGGER IF EXISTS falla`));
  const antes = foto();
  assert.throws(() => cargar(t, recibido), /se rompió/);
  assert.deepEqual(foto(), antes);
  assert.deepEqual(enDisco(), []);
  assert.deepEqual(enganchadas(), ["main"]);
  // And once it doesn't fail, it loads.
  F.db.exec(`DROP TRIGGER falla`);
  cargar(t, archivoDe(t, null, {}));
  assert.deepEqual(enganchadas(), ["main"]);
});

test("restaurar: una app de la colmena queda prendida en el grupo solo si este bot la tiene", (t) => {
  fila("colmena_apps", { app: APP });
  const recibido = aMano(t, (b) => {
    fila("colmena_apps_grupos", { chat: A, app: APP }, b);
    fila("colmena_apps_grupos", { chat: A, app: "la de otra colmena" }, b);
  });
  cargar(t, recibido);
  assert.deepEqual(
    F.db
      .prepare(`SELECT app FROM colmena_apps_grupos WHERE chat = ?`)
      .all(A)
      .map((f) => f.app),
    [APP],
  );
});

test("restaurar: una apuesta sobre un partido queda con el partido que el bot sigue, por su clave, o como una a mano si no lo sigue; de los partidos no se escribe nada", (t) => {
  const seguido = fila("partidos", { clave: "uy.1:777" });
  const partidos = filas("partidos");
  const recibido = aMano(t, (b) => {
    // The same match under another number, as another bot would have it, and one this bot doesn't follow.
    fila("partidos", { id: 41, clave: "uy.1:777", local: "Otro nombre" }, b);
    fila("partidos", { id: 42, clave: "uy.1:888" }, b);
    fila("mercados", { chat: A, titulo: "el que sigo", partido: 41, tipo: "resultado" }, b);
    fila("mercados", { chat: A, titulo: "el que no", partido: 42, tipo: "resultado" }, b);
    fila("mercados", { chat: A, titulo: "a mano", partido: null, tipo: null }, b);
    fila("mercados", { chat: A, titulo: "sin partido", partido: 43, tipo: "goles" }, b);
  });
  cargar(t, recibido);
  assert.deepEqual(
    F.db
      .prepare(`SELECT titulo, partido, tipo FROM mercados WHERE chat = ? ORDER BY id`)
      .all(A)
      .map((m) => [m.titulo, m.partido, m.tipo]),
    [
      ["el que sigo", seguido.id, "resultado"],
      ["el que no", null, null],
      ["a mano", null, null],
      ["sin partido", null, null],
    ],
  );
  assert.deepEqual(filas("partidos"), partidos);
});

test("restaurar: no carga el archivo de otro grupo, ni sobre lo que no es un grupo, y deja la base como estaba", (t) => {
  todoLleno();
  const antes = foto();
  const archivo = path.resolve(carpeta(), "de-a.db");
  L.leerBackup(archivoDe(t), archivo, R.opcionesDeLectura());
  t.after(() => fs.rmSync(archivo, { force: true }));
  assert.throws(() => R.restaurar(B, archivo, { participantes: GENTE, ahora: AHORA }), /otro grupo/);
  assert.throws(() => R.restaurar(NUMERO_ANA, archivo, { participantes: GENTE, ahora: AHORA }), /un grupo/);
  assert.throws(() => R.restaurar(`${A}" OR "1`, archivo, { participantes: GENTE, ahora: AHORA }), /un grupo/);
  assert.deepEqual(foto(), antes);
  assert.deepEqual(enganchadas(), ["main"]);
});

test("queTrae: cuántos datos, de cuánta gente y cuántos stickers trae un archivo leído; enMedioDeAlgo: si el bot está a medio hacer algo del grupo", (t) => {
  F.db.prepare(`INSERT INTO chats (remoteJid) VALUES (?)`).run(A);
  for (const usuario of [ANA, BETO]) fila("urucoins", { chat: A, usuario });
  const mercado = fila("mercados", { chat: A });
  fila("apuestas_mercado", { mercado_id: mercado.id });
  persona(ANA, NUMERO_ANA, "Ana", { [A]: { warn: 1 } });
  sticker(A, 1, { sonido: ogg(1) });
  const { archivo } = leer(t, archivoDe(t, null, { nombre: "Ventas del barrio" }));
  // The group's row, two balances, a market with a bet and the sticker's row.
  assert.deepEqual(R.queTrae(archivo), { info: { formato: "1", version: "v9.9.9", grupo: A, nombre: "Ventas del barrio", fecha: AHORA, pidio: ANA }, personas: 1, datos: 6, stickers: 1 });

  assert.equal(R.enMedioDeAlgo(A), false);
  fila("pendientes", { chat: B, estado: "ejecutando" });
  fila("pendientes", { chat: A, estado: "pendiente" });
  assert.equal(R.enMedioDeAlgo(A), false);
  fila("pendientes", { chat: A, estado: "ejecutando" });
  assert.equal(R.enMedioDeAlgo(A), true);
});
