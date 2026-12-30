import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import { partidasMines } from "../lib/mines.js";
import { fechaYHora, haceCuanto } from "../lib/tiempo.js";
import {
  A,
  AHORA,
  ANA,
  B,
  BETO,
  C,
  CACHE,
  CARO,
  CON_OTRO,
  DE_ANA,
  DE_BETO,
  DIA,
  F,
  MINUTO,
  NUMERO_ANA,
  NUMERO_BETO,
  OWNER,
  RESPALDO,
  SIGUE,
  SUYOS,
  VENTAS,
  archivoDe,
  callarErrores,
  carpeta,
  clienteDeGrupos,
  conArchivo,
  copiasDeLaBase,
  diaDe,
  enLaCarpeta,
  enPiezas,
  enganchadas,
  foto,
  ins,
  limpiar,
  mudanza,
  porPrivado,
  preparar,
  pronto,
  sinElGrupo,
  textos,
} from "./helpers-backup-grupo.mjs";

// .restaurargrupo en: a group's backup, loaded into another group of whoever asks (plugins/grupo-restaurar.js). What
// the file's own group gets is in test/grupo-restaurar.test.mjs, and what goes into the other one, row by row, in
// test/restaurar-en-otro.test.mjs.

let P, plugin;
// The clock the command goes by: WhatsApp is asked again for a group only once a few seconds have passed.
let reloj;
const pasan = (ms) => (reloj += ms);

before(async () => {
  await preparar("grupo-restaurar-en-otro");
  P = await import("../plugins/grupo-restaurar.js");
  plugin = P.default;
});
beforeEach(() => {
  limpiar();
  P._olvidar();
  reloj = AHORA;
  P._dep.ahora = () => reloj;
  P._dep.bajar = async (documento) => enPiezas(documento.bytes);
  partidasMines.clear();
});

// Ana created the old group, the new one and a third; Beto is an admin of the three, and Caro is in them.
const NUEVO = "Los de siempre 2";
const LOS_DOS = { ...VENTAS, [B]: { subject: NUEVO, participants: SUYOS } };
const LOS_TRES = { ...LOS_DOS, [C]: { subject: "Asado", participants: SUYOS } };
// A client of those groups that keeps what's asked of a group's settings (closed, open).
function cliente(grupos = LOS_DOS) {
  const client = clienteDeGrupos(grupos);
  client.ajustes = [];
  client.groupSettingUpdate = async (chat, ajuste) => client.ajustes.push([chat, ajuste]);
  return client;
}
const correr = (m, client, ...args) => plugin.run(m, { client, args });
const saldo = (chat, usuario, n) => F.db.prepare(`INSERT INTO urucoins (chat, usuario, saldo) VALUES (?, ?, ?) ON CONFLICT (chat, usuario) DO UPDATE SET saldo = excluded.saldo`).run(chat, usuario, n);
const saldoDe = (chat, usuario) => F.db.prepare(`SELECT saldo FROM urucoins WHERE chat = ? AND usuario = ?`).get(chat, usuario)?.saldo;
const DE_ANTES = AHORA - 3 * DIA;
const cuando = () => `${fechaYHora(DE_ANTES)} (${haceCuanto(DE_ANTES, AHORA)})`;
// The old group's backup of three days ago, as it comes down, with whatever `cambio` then does to it by hand.
function backupDelViejo(t, cambio = null) {
  const bytes = fs.readFileSync(archivoDe(t, cambio, { ahora: DE_ANTES }));
  fs.rmSync(carpeta(), { recursive: true, force: true });
  return bytes;
}
// The old group with Ana at 100 and its backup of then; she has 7 in the new one. Since the file, 900 in the old one.
function grupoChico(t) {
  for (const chat of [A, B]) F.db.prepare(`INSERT OR IGNORE INTO chats (remoteJid) VALUES (?)`).run(chat);
  saldo(A, ANA, 100);
  saldo(B, ANA, 7);
  const bytes = backupDelViejo(t);
  saldo(A, ANA, 900);
  return bytes;
}

const COMO =
  "🗄️ Va así: por privado, respondé con *.restaurargrupo* al archivo que te mandé con .backupgrupo (o mandámelo con eso escrito). Te digo qué trae y qué pasaría, y recién lo cargo con *.restaurargrupo confirmar*. Para cargarlo en otro grupo tuyo, *.restaurargrupo en* te los lista.";
const POR_PRIVADO = "🗄️ Eso va por privado: el archivo tiene datos de toda la gente del grupo. Escribime ahí y respondé con *.restaurargrupo* al archivo del backup.";
const NADA = "🗄️ No hay nada para confirmar: respondé con *.restaurargrupo* al archivo del backup, y confirmá dentro de los 5 minutos.";
const SIN_ARCHIVO = "🗄️ No tengo ningún archivo tuyo esperando: respondé con *.restaurargrupo* al archivo del backup, y después elegí el grupo.";
const SIN_DESTINO = "🗄️ Decime primero en qué grupo lo cargo: *.restaurargrupo en* te los lista, y con *.restaurargrupo en <número>* te digo qué pasaría.";
const QUE_SE_MUDA = "las stats, el pueblo, los antecedentes, la configuración, lo que sé y lo que cada uno eligió";
const CONFIRMAR = "Para cargarlo, mandame *.restaurargrupo confirmar* en los próximos 5 minutos. Con *.restaurargrupo cancelar* lo descarto.";
const TAMBIEN_EN_OTRO = "También lo podés cargar en otro grupo tuyo, donde entra lo que se muda de un grupo a otro y no todo: *.restaurargrupo en* te los lista.";
const NO_VIENE = "⚠️ No viene lo que estaba en juego (apuestas, lotería, changas, encargos y sobres de espías), ni la actividad, el diario, las publicaciones, los tags y los stickers: eso es del grupo del backup.";
const encabezado = (titulo, trae) => [`🗄️ *${titulo}*`, `Es del ${cuando()}, hecho con la versión v9.9.9.`, "", trae].join("\n");
// What loading the small group's file into another one would do: its stats, and nothing else.
const SOLO_STATS = (destino) =>
  [
    encabezado(`Backup de Ventas del barrio, para cargar en ${destino}`, "Trae 2 datos del grupo, lo de 0 personas y 0 stickers."),
    `*${destino}* es otro grupo, así que no vuelve todo: entra lo que se muda de un grupo a otro. Traería:`,
    "📊 Las stats de 1 persona (mensajes, rango, UruCoins, aura, ranking del mes, rachas, trivia, laburos, inventario y cumpleaños), en lugar de las de ese grupo.",
    `${NO_VIENE} En *${destino}* queda como está todo lo demás, y también si estoy prendida o apagada, si el pueblo está prendido, lo que el dueño del bot configuró ahí y quiénes pidieron ser espías.`,
    `Antes te mando un backup de cómo está *${destino}* ahora, por si querés volver. ${CONFIRMAR}`,
  ].join("\n\n");
const EN_EL_SUYO = [
  encabezado("Backup de Ventas del barrio", "Trae 2 datos del grupo, lo de 0 personas y 0 stickers."),
  "Si lo cargo, *todo lo que guardo hoy de ese grupo se reemplaza por lo del archivo*: las monedas, el pueblo, los rangos, las advertencias, la configuración, lo que sé de cada uno y los stickers quedan como estaban ese día, y lo que pasó desde entonces se pierde. Antes te mando un backup de cómo está ahora, por si querés volver.",
  "Queda como está: si estoy prendida o apagada en el grupo, lo que el dueño del bot configuró ahí y quiénes pidieron ser espías. Los recordatorios que ya pasaron no salen.",
  CONFIRMAR,
  TAMBIEN_EN_OTRO,
].join("\n\n");
const cargueStats = (origen = ", *Ventas del barrio*", quien = "@11111111") => `♻️ Cargué acá el backup de otro grupo${origen}, a pedido de ${quien}: traje las stats de 1 persona. Eso reemplazó a lo que había acá, y lo demás quedó como estaba.`;
const listoStats = (destino) => `✅ Listo: cargué en *${destino}* el backup de *Ventas del barrio* del ${cuando()}: traje las stats de 1 persona. Arriba te dejé el backup de cómo estaba *${destino}* hasta recién.`;

test(".restaurargrupo en: lista los grupos en los que quien lo pide puede cargar un backup, el del archivo primero y el resto por nombre; va por privado y con un archivo leído, y un número que no está en la lista no elige nada", async (t) => {
  const bytes = grupoChico(t);
  // A fourth group: by their names, the others are neither in the order WhatsApp gives them nor in its reverse.
  const client = cliente({ ...LOS_TRES, "120363000000000004@g.us": { subject: "Mate y bizcochos", participants: SUYOS } });
  // In a group, and by private with no file read.
  for (const args of [["en"], ["en", "2"]]) await plugin.run({ ...porPrivado(DE_ANA), chat: A, isGroup: true }, { client, args });
  await correr(porPrivado(DE_ANA), client, "en");
  await correr(porPrivado(DE_ANA), client, "en", "2");
  assert.deepEqual(textos(), [
    [A, POR_PRIVADO],
    [A, POR_PRIVADO],
    [NUMERO_ANA, SIN_ARCHIVO],
    [NUMERO_ANA, SIN_ARCHIVO],
  ]);
  assert.deepEqual([client.listas, client.pedidas], [0, []]);

  // With one: what loading it into its own group would do, and that there are others.
  globalThis.enviados.length = 0;
  await correr(conArchivo(DE_ANA, bytes), client);
  assert.deepEqual(textos(), [[NUMERO_ANA, EN_EL_SUYO]]);
  const antes = foto();
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_ANA), client, "en");
  await correr(porPrivado(DE_ANA), client, "EN");
  const lista = [
    "🗄️ Ese backup lo podés cargar en:",
    "1. *Ventas del barrio* (el del backup)",
    "2. *Asado*",
    `3. *${NUEVO}*`,
    "4. *Mate y bizcochos*",
    "",
    `En el grupo del backup vuelve todo como estaba. En otro entra lo que se muda de un grupo a otro: ${QUE_SE_MUDA}. Elegí con *.restaurargrupo en <número>* y te digo qué pasaría.`,
  ].join("\n");
  assert.deepEqual(textos(), [
    [NUMERO_ANA, lista],
    [NUMERO_ANA, lista],
  ]);
  // A number that isn't on it, and what isn't a number.
  globalThis.enviados.length = 0;
  for (const args of [
    ["en", "0"],
    ["en", "5"],
    ["en", "dos"],
    ["en", "-1"],
    ["en", "2", "3"],
    ["en", "12345"],
  ]) {
    await correr(porPrivado(DE_ANA), client, ...args);
  }
  const FUERA = "🗄️ Ese número no está en la lista: elegí uno del 1 al 4.";
  assert.deepEqual(
    textos().map(([, texto]) => texto),
    [FUERA, FUERA, COMO, COMO, COMO, COMO],
  );
  // None of it asked WhatsApp for anything, changed anything, or moved where the file is loaded: its own group.
  assert.deepEqual([client.listas, client.pedidas, client.archivos, foto(), enLaCarpeta().length], [1, [A], [], antes, 1]);
  pasan(MINUTO);
  await correr(porPrivado(DE_ANA), client, "confirmar");
  assert.deepEqual([saldoDe(A, ANA), saldoDe(B, ANA)], [100, 7]);
});

test(".restaurargrupo en <número>: dice qué pasaría en ese grupo sin cambiar nada, y confirmar lo carga ahí: antes va el backup de ese grupo, y se avisa en él", async (t) => {
  mudanza(DE_ANTES);
  const bytes = backupDelViejo(t);
  const client = cliente();
  await correr(conArchivo(DE_ANA, bytes), client);
  const antes = foto();
  pasan(MINUTO);
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_ANA), client, "en", "2");
  assert.deepEqual(textos(), [
    [
      NUMERO_ANA,
      [
        encabezado(`Backup de Ventas del barrio, para cargar en ${NUEVO}`, "Trae 65 datos del grupo, lo de 2 personas y 0 stickers."),
        `*${NUEVO}* es otro grupo, así que no vuelve todo: entra lo que se muda de un grupo a otro. Traería:`,
        "📊 Las stats de 2 personas (mensajes, rango, UruCoins, aura, ranking del mes, rachas, trivia, laburos, inventario y cumpleaños), en lugar de las de ese grupo: 1 persona que tiene stats ahí y no en el backup queda en cero.",
        "🏘️ El pueblo *Villa Vieja* (fundado en 1900), con su banco (1 plazo fijo y 2 préstamos), 2 empresas, sus elecciones y el número de *El Eco*. Reemplaza al pueblo de ese grupo, *Villa Nueva*, con su banco, 1 empresa y sus elecciones.",
        "📋 Los antecedentes: 2 advertencias anotadas, 1 persona con advertencias vigentes y 1 en la lista negra. Reemplazan a los de ese grupo: 1 advertencia anotada, 1 persona con advertencias vigentes y 1 en la lista negra. Quien esté en la lista negra no puede entrar ahí, y si ya está, sale cuando escriba.",
        [
          "⚙️ La configuración (modo *amigos*). Cambiaría:",
          "• Prende .antiflood, .iniciativa y .diario",
          "• Apaga .casino",
          "• Trae como están en el backup las reglas (.reglas) y el horario del grupo (.horariogrupo)",
          "• Admins y moderadores del bot (.adminbot, .moderador): en el backup 1 moderador, en ese grupo 1 admin",
          "• Apps de la colmena (.apps): en el backup 1, en ese grupo ninguna",
        ].join("\n"),
        "🧠 Lo que sé: lo que aprendí de 1 persona y las 2 notas del grupo (.notas). Reemplaza a lo de ese grupo: lo que sé de 1 persona y 1 nota. De 1 persona que conozco ahí y no en el backup me olvido.",
        ["🙋 Lo que cada uno eligió, sumado sin tocar lo que eligió en ese grupo:", "• 1 persona fuera de los llamados a todos (.notagall)", "• Las redes de 1 persona (.misredes)", "• 2 alertas de compraventa, de 1 persona (.avisame)"].join("\n"),
        `${NO_VIENE} En *${NUEVO}* queda como está todo lo demás, y también si estoy prendida o apagada, si el pueblo está prendido (en el backup está prendido y ahí no: lo prende *.pueblo on*), lo que el dueño del bot configuró ahí y quiénes pidieron ser espías. Los plazos del pueblo siguen desde donde iban el día del backup.`,
        `Antes te mando un backup de cómo está *${NUEVO}* ahora, por si querés volver. ${CONFIRMAR}`,
      ].join("\n\n"),
    ],
  ]);
  // Shown, and nothing else: WhatsApp was asked who's who in that group, and nothing changed or went out.
  assert.deepEqual([foto(), client.pedidas, client.archivos, client.ajustes, copiasDeLaBase(), enLaCarpeta().length], [antes, [A, B], [], [], [], 1]);

  pasan(MINUTO);
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_ANA), client, "confirmar");
  // First, the new group as it was up to now, to whoever asked; and the whole database's copy, for whoever hosts the bot.
  assert.equal(client.archivos.length, 1);
  const [deAntes] = client.archivos;
  assert.deepEqual([deAntes.chat, deAntes.nombre, deAntes.opciones], [NUMERO_ANA, `backup-Los-de-siempre-2-${diaDe(reloj)}.db`, { asDocument: true }]);
  assert.deepEqual(deAntes.saldos, [
    { chat: B, usuario: BETO, saldo: 40 },
    { chat: B, usuario: CARO, saldo: 90 },
  ]);
  assert.ok(deAntes.caption.startsWith(`🗄️ Backup de *${NUEVO}* como está ahora, antes de cargarle el otro (`), deAntes.caption);
  assert.equal(copiasDeLaBase().length, 1);
  // What moves came: the stats, with what the town that was there gave back on top (Beto's bribe, Ana's bet), and the
  // town. Whoever had stats there and not in the file has none.
  assert.deepEqual([saldoDe(B, ANA), saldoDe(B, BETO), saldoDe(B, CARO)], [515, 220, undefined]);
  assert.equal(F.db.prepare(`SELECT nombre FROM pueblos WHERE chat = ?`).get(B).nombre, "Villa Vieja");
  // The group it came from, and every other, are as they were.
  assert.deepEqual(sinElGrupo(B, foto()), sinElGrupo(B, antes));
  // The file has no hours for the group, and the new one was closed by its own: it's opened.
  assert.deepEqual([F.getChat(B).horarioGrupo, client.ajustes], ["", [[B, "not_announcement"]]]);
  // The new group is told, with what the town that was there gave back, and whoever asked.
  const entro = "traje las stats de 2 personas, el pueblo *Villa Vieja*, los antecedentes, la configuración y lo que sé, y sumé lo que cada uno eligió (1 persona fuera de los llamados a todos, las redes de 1 persona y 2 alertas de compraventa)";
  const sigueApagado = "El pueblo sigue apagado (en el backup estaba prendido): un admin lo prende con *.pueblo on*.";
  assert.deepEqual(textos(), [
    [B, [`♻️ Cargué acá el backup de otro grupo, *Ventas del barrio*, a pedido de @11111111: ${entro}. Eso reemplazó a lo que había acá, y lo demás quedó como estaba.`, "La elección que corría acá quedó anulada, y cada coima volvió a quien la prometió.", sigueApagado].join("\n\n")],
    [B, "📊 *Mercado #2 anulado: ¿Villa Nueva sale campeón?*\nLlegó el pueblo de otro grupo, y el campeonato de acá quedó sin resultado. Se devolvieron 15 UruCoins a 1 persona."],
    [
      NUMERO_ANA,
      [`✅ Listo: cargué en *${NUEVO}* el backup de *Ventas del barrio* del ${cuando()}: ${entro}. Arriba te dejé el backup de cómo estaba *${NUEVO}* hasta recién.`, "La elección que corría ahí quedó anulada, y cada coima volvió a quien la prometió.", sigueApagado].join("\n\n"),
    ],
  ]);
  // Whoever asked is tagged in the group as who they are.
  assert.deepEqual(globalThis.enviados.find((e) => e.chat === B).msg.mentions, [ANA]);
  // Who's who was asked of WhatsApp again, of the group it went into, and nothing of the file is left.
  assert.deepEqual([client.pedidas, enLaCarpeta(), enganchadas()], [[A, B, B], [], ["main"]]);

  // Loaded once: there's nothing left to confirm, or to choose a group for.
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_ANA), client, "confirmar");
  await correr(porPrivado(DE_ANA), client, "en", "2");
  assert.deepEqual(textos(), [
    [NUMERO_ANA, NADA],
    [NUMERO_ANA, SIN_ARCHIVO],
  ]);
  assert.equal(client.archivos.length, 1);
});

test(".restaurargrupo en <número>: se carga donde se mostró por última vez, que puede volver a ser el grupo del archivo", async (t) => {
  const bytes = grupoChico(t);
  const client = cliente();
  await correr(conArchivo(DE_ANA, bytes), client);
  pasan(MINUTO);
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_ANA), client, "en", "2");
  pasan(MINUTO);
  await correr(porPrivado(DE_ANA), client, "en", "1");
  assert.deepEqual(textos(), [
    [NUMERO_ANA, SOLO_STATS(NUEVO)],
    [NUMERO_ANA, EN_EL_SUYO],
  ]);
  assert.deepEqual(client.pedidas, [A, B, A]);
  pasan(MINUTO);
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_ANA), client, "confirmar");
  // Into its own group, as a backup goes back: everything, and the other one isn't touched.
  assert.deepEqual([saldoDe(A, ANA), saldoDe(B, ANA)], [100, 7]);
  assert.match(textos()[0][1], /^♻️ Cargué un backup de este grupo, a pedido de @11111111: /);
  assert.deepEqual(client.archivos[0].saldos, [{ chat: A, usuario: ANA, saldo: 900 }]);

  // And the other way round: shown for its own group when it was read, then for the other one.
  await correr(conArchivo(DE_ANA, bytes), client);
  pasan(MINUTO);
  await correr(porPrivado(DE_ANA), client, "en", "2");
  pasan(MINUTO);
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_ANA), client, "confirmar");
  assert.deepEqual([saldoDe(A, ANA), saldoDe(B, ANA)], [100, 100]);
  assert.deepEqual(textos(), [
    [B, cargueStats()],
    [NUMERO_ANA, listoStats(NUEVO)],
  ]);
  assert.deepEqual(client.archivos[1].saldos, [{ chat: B, usuario: ANA, saldo: 7 }]);
});

test(".restaurargrupo en: el backup de un grupo que no es de quien lo pide, o en el que el bot ya no está, se carga en uno que sí lo es; el dueño del bot no carga ninguno por serlo", async (t) => {
  const bytes = grupoChico(t);
  // Beto is an admin of the file's group, with whoever created it there, and he created another one.
  const client = cliente(CON_OTRO);
  await correr(conArchivo(DE_BETO, bytes), client);
  await correr(porPrivado(DE_BETO), client, "en");
  assert.deepEqual(textos()[1], [NUMERO_BETO, ["🗄️ Ese backup lo podés cargar en:", "1. *Otro*", "", `En otro grupo entra lo que se muda de un grupo a otro: ${QUE_SE_MUDA}. Elegí con *.restaurargrupo en <número>* y te digo qué pasaría.`].join("\n")]);
  pasan(MINUTO);
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_BETO), client, "en", "1");
  assert.deepEqual(textos(), [[NUMERO_BETO, SOLO_STATS("Otro")]]);
  pasan(MINUTO);
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_BETO), client, "confirmar");
  assert.deepEqual(textos(), [
    [B, cargueStats(", *Ventas del barrio*", "@22222222")],
    [NUMERO_BETO, listoStats("Otro")],
  ]);
  // His group has what the file had, and the group it was made of is as it was.
  assert.deepEqual([saldoDe(B, ANA), saldoDe(A, ANA), client.archivos.map((a) => a.chat)], [100, 900, [NUMERO_BETO]]);

  // The bot's owner is an admin of both, with their creators there: nothing to choose from, and nothing kept.
  P._olvidar();
  CACHE.vaciar();
  globalThis.enviados.length = 0;
  await plugin.run(conArchivo(OWNER, bytes), { client, args: [], isOwner: true, isAdmin: true, isWaAdmin: true });
  await plugin.run(porPrivado(OWNER), { client, args: ["en", "1"], isOwner: true, isAdmin: true, isWaAdmin: true });
  assert.deepEqual(
    textos().map(([, texto]) => texto),
    ["🗄️ No estoy en ningún grupo que hayas creado. El backup de un grupo lo carga quien lo creó o, si ya no está en el grupo, cualquiera de sus admins de WhatsApp.", SIN_ARCHIVO],
  );
  assert.deepEqual(enLaCarpeta(), []);

  // The bot is no longer in the file's group, and Ana created a new one: it's where it can go, and what the file
  // says its group was called is all there is to call it by.
  P._olvidar();
  CACHE.vaciar();
  saldo(B, ANA, 7);
  const sinElViejo = cliente({ [B]: { subject: NUEVO, participants: SUYOS } });
  globalThis.enviados.length = 0;
  await correr(conArchivo(DE_ANA, bytes), sinElViejo);
  assert.deepEqual(textos(), [
    [
      NUMERO_ANA,
      [
        encabezado("Backup de Ventas del barrio", "Trae 2 datos del grupo, lo de 0 personas y 0 stickers."),
        `Es de un grupo en el que no estoy, o WhatsApp no me contestó por él. Lo podés cargar en:\n1. *${NUEVO}*`,
        `En otro grupo no vuelve todo: entra lo que se muda de un grupo a otro (${QUE_SE_MUDA}). Elegí con *.restaurargrupo en <número>* en los próximos 5 minutos y te digo qué pasaría. Con *.restaurargrupo cancelar* lo descarto.`,
      ].join("\n\n"),
    ],
  ]);
  pasan(MINUTO);
  await correr(porPrivado(DE_ANA), sinElViejo, "en", "1");
  pasan(MINUTO);
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_ANA), sinElViejo, "confirmar");
  assert.deepEqual(textos(), [
    [B, cargueStats()],
    [NUMERO_ANA, listoStats(NUEVO)],
  ]);
  assert.deepEqual([saldoDe(B, ANA), saldoDe(A, ANA), sinElViejo.pedidas], [100, 900, [A, B, B]]);
});

test(".restaurargrupo en: a WhatsApp se le pregunta de nuevo al elegir y al confirmar, por el grupo en el que se carga; quien ya no puede ahí no carga nada, y si WhatsApp no contesta el archivo espera", async (t) => {
  const bytes = grupoChico(t);
  const vistos = callarErrores(t);
  const client = cliente();
  // In the new group, by then, someone else is its creator; or it has none, and she isn't one of its admins.
  const deOtro = cliente({ ...VENTAS, [B]: { subject: NUEVO, participants: [{ id: BETO, admin: "superadmin" }, { id: ANA, admin: "admin" }] } });
  const sinCreador = cliente({ ...VENTAS, [B]: { subject: NUEVO, participants: [{ id: BETO, admin: "admin" }, { id: ANA, admin: null }] } });
  const mudo = cliente({});
  const EN_OTRO = {
    sinGrupo: "🗄️ No estoy en ese grupo, o WhatsApp no me contestó por él: si estoy, probá de nuevo en un rato.",
    soloCreador: "🗄️ En ese grupo, un backup lo carga quien lo creó.",
    soloAdmins: "🗄️ En ese grupo, un backup lo carga cualquiera de sus admins de WhatsApp.",
  };
  await correr(conArchivo(DE_ANA, bytes), client);

  // When choosing: it isn't shown, and with nothing shown there's nowhere to confirm, not even the group it was
  // shown for when it was read.
  globalThis.enviados.length = 0;
  for (const [con, motivo] of [
    [deOtro, "soloCreador"],
    [sinCreador, "soloAdmins"],
    [mudo, "sinGrupo"],
  ]) {
    pasan(MINUTO);
    await correr(porPrivado(DE_ANA), con, "en", "2");
    await correr(porPrivado(DE_ANA), con, "confirmar");
    assert.deepEqual(textos().slice(-2), [
      [NUMERO_ANA, EN_OTRO[motivo]],
      [NUMERO_ANA, SIN_DESTINO],
    ]);
    assert.deepEqual(con.pedidas, [B], motivo);
  }
  assert.deepEqual([saldoDe(A, ANA), saldoDe(B, ANA), enLaCarpeta().length], [900, 7, 1]);

  // When confirming, WhatsApp doesn't answer: nothing is loaded, and the file waits for when it does.
  pasan(MINUTO);
  await correr(porPrivado(DE_ANA), client, "en", "2");
  pasan(MINUTO);
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_ANA), mudo, "confirmar");
  assert.deepEqual(textos(), [[NUMERO_ANA, EN_OTRO.sinGrupo]]);
  assert.deepEqual([saldoDe(B, ANA), mudo.archivos, copiasDeLaBase(), enLaCarpeta().length], [7, [], [], 1]);
  // And she's no longer who created it: nothing is loaded there, and the file waits for another group to be chosen.
  pasan(MINUTO);
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_ANA), deOtro, "confirmar");
  await correr(porPrivado(DE_ANA), deOtro, "confirmar");
  assert.deepEqual(textos(), [
    [NUMERO_ANA, EN_OTRO.soloCreador],
    [NUMERO_ANA, SIN_DESTINO],
  ]);
  assert.deepEqual([saldoDe(B, ANA), deOtro.archivos, copiasDeLaBase(), enLaCarpeta().length], [7, [], [], 1]);
  // Her own is still hers.
  pasan(MINUTO);
  await correr(porPrivado(DE_ANA), deOtro, "en", "1");
  pasan(MINUTO);
  await correr(porPrivado(DE_ANA), deOtro, "confirmar");
  assert.deepEqual([saldoDe(A, ANA), saldoDe(B, ANA), enLaCarpeta()], [100, 7, []]);
  // What was logged: each time WhatsApp didn't answer for the group.
  assert.equal(vistos.length, 2);
});

test(".restaurargrupo en: un archivo que no trae nada de lo que se muda no se carga en otro grupo, ni al elegirlo ni si dejó de traerlo antes de confirmar", async (t) => {
  // The old group has what stays in it: its diary, its stickers' use, its activity. And one setting of its own.
  for (const chat of [A, B]) F.db.prepare(`INSERT OR IGNORE INTO chats (remoteJid) VALUES (?)`).run(chat);
  ins("diario_grupo", { chat: A, dia: "2026-12-10", texto: "Un día tranquilo", hasta: 5 });
  ins("actividad_diaria", { chat: A, usuario: ANA, fecha: "2026-12-10", mensajes: 4 });
  const sinNada = backupDelViejo(t);
  F.updateChat(A, { casino: 0 });
  const conCasino = backupDelViejo(t);
  const client = cliente();
  const antes = foto();

  await correr(conArchivo(DE_ANA, sinNada), client);
  pasan(MINUTO);
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_ANA), client, "en", "2");
  await correr(porPrivado(DE_ANA), client, "confirmar");
  assert.deepEqual(textos(), [
    [NUMERO_ANA, `🗄️ Ese backup no trae nada para *${NUEVO}*: de lo que se muda de un grupo a otro (${QUE_SE_MUDA}), lo que tiene ya está igual ahí.`],
    [NUMERO_ANA, SIN_DESTINO],
  ]);

  // It did bring something when it was shown, and by the time it's confirmed the group already has it.
  await correr(conArchivo(DE_ANA, conCasino), client);
  pasan(MINUTO);
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_ANA), client, "en", "2");
  assert.match(textos()[0][1], /⚙️ La configuración \(modo \*amigos\*\)\. Cambiaría:\n• Apaga \.casino\n\n⚠️/);
  F.updateChat(B, { casino: 0 });
  const yaEsta = foto();
  pasan(MINUTO);
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_ANA), client, "confirmar");
  assert.deepEqual(textos(), [[NUMERO_ANA, `🗄️ Ese backup ya no trae nada para *${NUEVO}*: lo que tiene de lo que se muda ya está igual ahí. No cargué nada.`]]);
  // Nothing went out for it or was copied, and nothing changed.
  assert.deepEqual([client.archivos, copiasDeLaBase(), foto()], [[], [], yaEsta]);
  assert.deepEqual(sinElGrupo(B, yaEsta), sinElGrupo(B, antes));
  // The file still waits: it can go into its own group.
  pasan(MINUTO);
  await correr(porPrivado(DE_ANA), client, "en", "1");
  pasan(MINUTO);
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_ANA), client, "confirmar");
  assert.match(textos()[0][1], /^♻️ Cargué un backup de este grupo, a pedido de @11111111: /);

  // And if the group came to have it while its own backup was going out, it's by the time of loading that there's
  // nothing left to bring: said the same way, as nothing went wrong, and with nothing changed.
  F.updateChat(B, { casino: 1 });
  await correr(conArchivo(DE_ANA, conCasino), client);
  pasan(MINUTO);
  await correr(porPrivado(DE_ANA), client, "en", "2");
  const mandar = client.sendFile;
  client.sendFile = async (...suyos) => {
    F.updateChat(B, { casino: 0 });
    return mandar(...suyos);
  };
  const [mandados, igual] = [client.archivos.length, foto()];
  pasan(MINUTO);
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_ANA), client, "confirmar");
  assert.deepEqual(textos(), [[NUMERO_ANA, `🗄️ Ese backup ya no trae nada para *${NUEVO}*: lo que tiene de lo que se muda ya está igual ahí. No cargué nada.`]]);
  assert.equal(client.archivos.length, mandados + 1);
  assert.deepEqual(sinElGrupo(B, foto()), sinElGrupo(B, igual));
  assert.equal(F.getChat(B).casino, 0);
  // The file went: its copy of the group and the database's were made for it.
  assert.deepEqual(enLaCarpeta(), []);
  await correr(porPrivado(DE_ANA), client, "confirmar");
  assert.deepEqual(textos().at(-1), [NUMERO_ANA, NADA]);
});

test(".restaurargrupo en: cada vez que se muestra para un grupo el archivo espera otros 5 minutos, y se muestra una cantidad de veces y no más", async (t) => {
  const bytes = grupoChico(t);
  const client = cliente();
  const tope = P.RESTAURAR_GRUPO.VISTAS;
  t.after(() => (P.RESTAURAR_GRUPO.VISTAS = tope));
  assert.equal(tope, 12);

  // Read, and shown for the other group four minutes later: four minutes after that it's still there to confirm.
  await correr(conArchivo(DE_ANA, bytes), client);
  pasan(4 * MINUTO);
  await correr(porPrivado(DE_ANA), client, "en", "2");
  pasan(4 * MINUTO);
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_ANA), client, "confirmar");
  assert.deepEqual(textos()[1], [NUMERO_ANA, listoStats(NUEVO)]);
  // Five minutes after it was last shown, it isn't. The list doesn't count as shown.
  saldo(B, ANA, 7);
  await correr(conArchivo(DE_ANA, bytes), client);
  pasan(4 * MINUTO);
  await correr(porPrivado(DE_ANA), client, "en", "2");
  pasan(4 * MINUTO);
  await correr(porPrivado(DE_ANA), client, "en");
  pasan(MINUTO + 1);
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_ANA), client, "confirmar");
  assert.deepEqual(textos(), [[NUMERO_ANA, NADA]]);
  assert.deepEqual([saldoDe(B, ANA), enLaCarpeta()], [7, []]);

  // Shown twice, and no more: each time asks WhatsApp and reads the file. The list and a wrong number aren't that.
  P.RESTAURAR_GRUPO.VISTAS = 2;
  await correr(conArchivo(DE_ANA, bytes), client);
  client.pedidas.length = 0;
  globalThis.enviados.length = 0;
  for (const args of [["en"], ["en", "9"], ["en", "2"], ["en"], ["en", "1"], ["en", "2"], ["en", "1"]]) {
    pasan(MINUTO / 2);
    await correr(porPrivado(DE_ANA), client, ...args);
  }
  const YA = "🗄️ Ya te mostré varias veces qué pasaría con ese archivo. Si lo querés cargar en otro grupo, respondé de nuevo con *.restaurargrupo* al archivo.";
  assert.deepEqual(
    textos()
      .slice(2)
      .map(([, texto]) => texto),
    [SOLO_STATS(NUEVO), textos()[0][1], EN_EL_SUYO, YA, YA],
  );
  assert.deepEqual(client.pedidas, [B, A]);
  // Where it was last shown for is still where it's loaded.
  pasan(MINUTO);
  await correr(porPrivado(DE_ANA), client, "confirmar");
  assert.deepEqual([saldoDe(A, ANA), saldoDe(B, ANA)], [100, 7]);
});

test(".restaurargrupo en: a un archivo que se sigue mostrando no se lo lleva la limpieza de la carpeta, que saca lo que nadie tocó en una hora", async (t) => {
  const bytes = grupoChico(t);
  const client = cliente();
  await correr(conArchivo(DE_ANA, bytes), client);
  // Shown every few minutes, as many times as it can be: by the last one, over an hour has passed since it was read.
  for (let i = 0; i < P.RESTAURAR_GRUPO.VISTAS; i++) {
    pasan(4.9 * MINUTO);
    await correr(porPrivado(DE_ANA), client, "en", "2");
  }
  pasan(4.9 * MINUTO);
  assert.ok(reloj - AHORA > RESPALDO.BACKUP_GRUPO.VIEJO_MS);
  // Someone makes a backup meanwhile, which clears the folder of what's old: the file that waits isn't.
  RESPALDO.barrer(carpeta(), reloj);
  assert.equal(enLaCarpeta().length, 1);
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_ANA), client, "confirmar");
  assert.deepEqual(textos().at(-1), [NUMERO_ANA, `✅ Listo: cargué en *${NUEVO}* el backup de *Ventas del barrio* del ${fechaYHora(DE_ANTES)} (${haceCuanto(DE_ANTES, reloj)}): traje las stats de 1 persona. Arriba te dejé el backup de cómo estaba *${NUEVO}* hasta recién.`]);
  assert.equal(saldoDe(B, ANA), 100);
  // One that nobody came back for does go: read, and left there for over an hour.
  await correr(conArchivo(DE_ANA, bytes), client);
  assert.equal(enLaCarpeta().length, 1);
  RESPALDO.barrer(carpeta(), reloj + RESPALDO.BACKUP_GRUPO.VIEJO_MS + 1);
  assert.deepEqual(enLaCarpeta(), []);
});

test(".restaurargrupo en: mientras se elige un grupo no hay dónde confirmar, y si después se eligió otro vale el último", async (t) => {
  const bytes = grupoChico(t);
  const client = cliente();
  await correr(conArchivo(DE_ANA, bytes), client);
  // WhatsApp takes its time to say who's who in a group: each ask waits for its gate to be opened.
  const puertas = [];
  const contesta = client.groupMetadata;
  client.groupMetadata = (chat) => new Promise((abrir) => puertas.push(() => abrir(contesta(chat))));
  const unMomento = () => new Promise((seguir) => setImmediate(seguir));

  // The other group is chosen, and before it's shown a confirmar arrives: the file was shown for its own group when
  // it was read, and it isn't loaded there.
  pasan(MINUTO);
  globalThis.enviados.length = 0;
  const eligiendo = correr(porPrivado(DE_ANA), client, "en", "2");
  await unMomento();
  assert.equal(puertas.length, 1);
  await correr(porPrivado(DE_ANA), client, "confirmar");
  assert.deepEqual(textos(), [[NUMERO_ANA, SIN_DESTINO]]);
  assert.deepEqual([saldoDe(A, ANA), saldoDe(B, ANA), client.archivos], [900, 7, []]);
  puertas.shift()();
  assert.notEqual(await pronto(eligiendo), SIGUE);
  assert.deepEqual(textos()[1], [NUMERO_ANA, SOLO_STATS(NUEVO)]);

  // The other group, and right after it the file's own: the first one is answered first, and it's the second that
  // counts. Nothing is said for the first, and a confirmar between the two loads nowhere.
  pasan(MINUTO);
  globalThis.enviados.length = 0;
  const primero = correr(porPrivado(DE_ANA), client, "en", "2");
  await unMomento();
  const segundo = correr(porPrivado(DE_ANA), client, "en", "1");
  await unMomento();
  assert.equal(puertas.length, 2);
  puertas.shift()();
  assert.notEqual(await pronto(primero), SIGUE);
  await correr(porPrivado(DE_ANA), client, "confirmar");
  assert.deepEqual(textos(), [[NUMERO_ANA, SIN_DESTINO]]);
  puertas.shift()();
  assert.notEqual(await pronto(segundo), SIGUE);
  assert.deepEqual(textos()[1], [NUMERO_ANA, EN_EL_SUYO]);
  assert.deepEqual([saldoDe(A, ANA), saldoDe(B, ANA), client.archivos], [900, 7, []]);
  // And it's loaded where the second one said.
  client.groupMetadata = contesta;
  pasan(MINUTO);
  await correr(porPrivado(DE_ANA), client, "confirmar");
  assert.deepEqual([saldoDe(A, ANA), saldoDe(B, ANA)], [100, 7]);

  // Cancelled while a group is being chosen: there's no file left to show anything of.
  await correr(conArchivo(DE_ANA, bytes), client);
  client.groupMetadata = (chat) => new Promise((abrir) => puertas.push(() => abrir(contesta(chat))));
  pasan(MINUTO);
  globalThis.enviados.length = 0;
  const tarde = correr(porPrivado(DE_ANA), client, "en", "2");
  await unMomento();
  await correr(porPrivado(DE_ANA), client, "cancelar");
  puertas.shift()();
  assert.notEqual(await pronto(tarde), SIGUE);
  assert.deepEqual(textos(), [
    [NUMERO_ANA, "🗄️ Listo, descarté ese archivo: no cargué nada."],
    [NUMERO_ANA, SIN_ARCHIVO],
  ]);
  assert.deepEqual(enLaCarpeta(), []);
});

test(".restaurargrupo en: lo que está en camino todavía no se mostró: se confirma recién cuando llegó, y si mientras tanto se eligió otro grupo, vale ese", async (t) => {
  const bytes = grupoChico(t);
  const client = cliente(LOS_TRES);
  await correr(conArchivo(DE_ANA, bytes), client);
  // What's said of a group it was chosen for takes its time to go out: each one waits for its gate to be opened.
  const puertas = [];
  const mandar = client.sendText;
  client.sendText = (chat, texto, ...resto) => (texto.includes(", para cargar en ") ? new Promise((abrir) => puertas.push(() => abrir(mandar(chat, texto, ...resto)))) : mandar(chat, texto, ...resto));
  const unRato = async () => {
    for (let i = 0; i < 3; i++) await new Promise((seguir) => setImmediate(seguir));
  };
  const saldos = () => [A, B, C].map((chat) => saldoDe(chat, ANA));
  const titulos = () => textos().map(([, texto]) => texto.split("\n")[0]);

  // On its way, it hasn't been shown: a confirmar loads nowhere, and not where the file was shown for when it was read.
  pasan(MINUTO);
  globalThis.enviados.length = 0;
  const primero = correr(porPrivado(DE_ANA), client, "en", "2");
  await unRato();
  assert.equal(puertas.length, 1);
  await correr(porPrivado(DE_ANA), client, "confirmar");
  assert.deepEqual(textos(), [[NUMERO_ANA, SIN_DESTINO]]);
  // Another group is chosen before the first one got there: once it's there, it isn't where the file is loaded.
  const segundo = correr(porPrivado(DE_ANA), client, "en", "3");
  await unRato();
  assert.equal(puertas.length, 2);
  puertas.shift()();
  assert.notEqual(await pronto(primero), SIGUE);
  await correr(porPrivado(DE_ANA), client, "confirmar");
  assert.deepEqual(titulos(), [SIN_DESTINO, "🗄️ *Backup de Ventas del barrio, para cargar en Asado*", SIN_DESTINO]);
  assert.deepEqual([saldos(), client.archivos], [[900, 7, undefined], []]);
  // The second one gets there, and that's where it goes.
  puertas.shift()();
  assert.notEqual(await pronto(segundo), SIGUE);
  assert.equal(titulos().at(-1), `🗄️ *Backup de Ventas del barrio, para cargar en ${NUEVO}*`);
  pasan(MINUTO);
  await correr(porPrivado(DE_ANA), client, "confirmar");
  assert.deepEqual(saldos(), [900, 100, undefined]);
});

test(".restaurargrupo: del grupo del archivo vale lo que WhatsApp dice al preguntarle de nuevo: si quien lo pide ya no puede ahí, no se le ofrece; si no contesta, se le ofrece para probar otra vez", async (t) => {
  const bytes = grupoChico(t);
  const client = cliente();
  const contesta = client.groupMetadata;
  const vistos = callarErrores(t);
  // While a file comes down and is read, the clock moves on: the list of groups asked for before it isn't an answer
  // any more, and WhatsApp is asked about the file's own.
  const leyendo = async (m) => {
    P._dep.ahora = () => (reloj += 10_000);
    try {
      return await correr(m, client);
    } finally {
      P._dep.ahora = () => reloj;
    }
  };
  const sinElSuyo = (porQue, ...lista) =>
    [
      encabezado("Backup de Ventas del barrio", "Trae 2 datos del grupo, lo de 0 personas y 0 stickers."),
      "",
      `${porQue} Lo podés cargar en:`,
      ...lista,
      "",
      `En otro grupo no vuelve todo: entra lo que se muda de un grupo a otro (${QUE_SE_MUDA}). Elegí con *.restaurargrupo en <número>* en los próximos 5 minutos y te digo qué pasaría. Con *.restaurargrupo cancelar* lo descarto.`,
    ].join("\n");

  // By the list, Ana created both groups. Asked again, the old one is Beto's by now: it isn't one she can load into.
  client.groupMetadata = async (chat) => {
    if (chat !== A) return contesta(chat);
    client.pedidas.push(chat);
    return { id: A, subject: "Ventas del barrio", participants: [{ id: BETO, admin: "superadmin" }, { id: ANA, admin: null }] };
  };
  await leyendo(conArchivo(DE_ANA, bytes));
  await correr(porPrivado(DE_ANA), client, "en");
  await correr(porPrivado(DE_ANA), client, "confirmar");
  assert.deepEqual(textos(), [
    [NUMERO_ANA, sinElSuyo("En su grupo lo carga quien lo creó.", `1. *${NUEVO}*`)],
    [NUMERO_ANA, ["🗄️ Ese backup lo podés cargar en:", `1. *${NUEVO}*`, "", `En otro grupo entra lo que se muda de un grupo a otro: ${QUE_SE_MUDA}. Elegí con *.restaurargrupo en <número>* y te digo qué pasaría.`].join("\n")],
    [NUMERO_ANA, SIN_DESTINO],
  ]);
  assert.deepEqual([client.listas, client.pedidas], [1, [A]]);

  // WhatsApp doesn't answer for it: it's on the list, to try again, and nothing is loaded there meanwhile.
  client.groupMetadata = async (chat) => {
    if (chat !== A) return contesta(chat);
    throw new Error("timed out");
  };
  globalThis.enviados.length = 0;
  await leyendo(conArchivo(DE_ANA, bytes));
  await correr(porPrivado(DE_ANA), client, "confirmar");
  assert.deepEqual(textos(), [
    [NUMERO_ANA, sinElSuyo("Es de un grupo en el que no estoy, o WhatsApp no me contestó por él.", "1. *Ventas del barrio* (el del backup)", `2. *${NUEVO}*`)],
    [NUMERO_ANA, SIN_DESTINO],
  ]);
  assert.ok(vistos.length > 0);
  assert.deepEqual([saldoDe(A, ANA), saldoDe(B, ANA), client.archivos], [900, 7, []]);
  // Once it answers, it's chosen by its number as any other, and loaded as its own.
  client.groupMetadata = contesta;
  pasan(MINUTO);
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_ANA), client, "en", "1");
  assert.deepEqual(textos(), [[NUMERO_ANA, EN_EL_SUYO]]);
  pasan(MINUTO);
  await correr(porPrivado(DE_ANA), client, "confirmar");
  assert.deepEqual([saldoDe(A, ANA), saldoDe(B, ANA)], [100, 7]);
});

test(".restaurargrupo en: lo que está en juego en el grupo en el que se carga se devuelve antes si el archivo le cambia los saldos, y si no, sigue; lo del grupo del archivo no se toca", async (t) => {
  const bytes = grupoChico(t);
  const client = cliente();
  const mano = (chat, apuesta) => partidasMines.set(`${chat}|${ANA}`, { chat, usuario: ANA, apuesta, timeout: null });
  mano(A, 50);
  mano(B, 30);
  await correr(conArchivo(DE_ANA, bytes), client);
  pasan(MINUTO);
  await correr(porPrivado(DE_ANA), client, "en", "2");
  assert.equal(partidasMines.size, 2);
  pasan(MINUTO);
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_ANA), client, "confirmar");
  // The new group's bet went back before the copy of how it was: it's in it. Then the balance is the file's. The old
  // group's hand goes on.
  assert.deepEqual([...partidasMines.keys()], [`${A}|${ANA}`]);
  assert.deepEqual(client.archivos[0].saldos, [{ chat: B, usuario: ANA, saldo: 37 }]);
  assert.deepEqual([saldoDe(A, ANA), saldoDe(B, ANA)], [900, 100]);
  const devolvi = "Cancelé lo que estaba en juego y devolví 1 apuesta (30 UruCoins) antes de cargarlo.";
  assert.deepEqual(textos(), [
    [B, `${cargueStats()}\n\n${devolvi}`],
    [NUMERO_ANA, `${listoStats(NUEVO)}\n\n${devolvi}`],
  ]);

  // A file that brings no stats leaves the balances there, and the games with them.
  F.db.exec(`DELETE FROM urucoins`);
  F.updateChat(A, { casino: 0 });
  const sinStats = backupDelViejo(t);
  saldo(B, ANA, 7);
  mano(B, 30);
  await correr(conArchivo(DE_ANA, sinStats), client);
  pasan(MINUTO);
  await correr(porPrivado(DE_ANA), client, "en", "2");
  pasan(MINUTO);
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_ANA), client, "confirmar");
  assert.deepEqual([[...partidasMines.keys()].sort(), saldoDe(B, ANA), F.getChat(B).casino], [[`${A}|${ANA}`, `${B}|${ANA}`], 7, 0]);
  assert.deepEqual(textos(), [
    [B, "♻️ Cargué acá el backup de otro grupo, *Ventas del barrio*, a pedido de @11111111: traje la configuración. Eso reemplazó a lo que había acá, y lo demás quedó como estaba."],
    [NUMERO_ANA, `✅ Listo: cargué en *${NUEVO}* el backup de *Ventas del barrio* del ${cuando()}: traje la configuración. Arriba te dejé el backup de cómo estaba *${NUEVO}* hasta recién.`],
  ]);
});

test(".restaurargrupo en: si no puede mandar el backup del grupo en el que carga, o la carga falla, no cambia nada ahí; lo que ya había devuelto se le dice al grupo", async (t) => {
  const bytes = grupoChico(t);
  const client = cliente();
  const vistos = callarErrores(t);
  await correr(conArchivo(DE_ANA, bytes), client);
  pasan(MINUTO);
  await correr(porPrivado(DE_ANA), client, "en", "2");
  // It can't send the new group as it is now. There was a hand of Mines going on there: it went back, and the group
  // is told why.
  partidasMines.set(`${B}|${ANA}`, { chat: B, usuario: ANA, apuesta: 30, timeout: null });
  const mandar = client.sendFile;
  client.sendFile = async () => {
    throw new Error("sin conexión");
  };
  pasan(MINUTO);
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_ANA), client, "confirmar");
  assert.deepEqual(textos(), [
    [B, "♻️ Cancelé lo que estaba en juego acá y devolví 1 apuesta (30 UruCoins): iba a cargar un backup acá, y al final no lo cargué."],
    [NUMERO_ANA, "❌ No pude mandarte el backup de cómo está el grupo ahora, así que no cargué nada. Probá de nuevo en un rato.\n\nLo que estaba en juego en el grupo ya lo había cancelado: devolví 1 apuesta (30 UruCoins)."],
  ]);
  assert.deepEqual([saldoDe(B, ANA), partidasMines.size, copiasDeLaBase(), enLaCarpeta().length], [37, 0, [], 1]);
  client.sendFile = mandar;

  // Halfway through something of that group's; the file's own being so doesn't matter.
  const enCurso = ins("pendientes", { chat: B, usuario: "", tipo: "cerrar_mercado", datos: "{}", ejecutar_en: 1, estado: "ejecutando", creado: 1 });
  const elDelViejo = ins("pendientes", { chat: A, usuario: "", tipo: "cerrar_mercado", datos: "{}", ejecutar_en: 1, estado: "ejecutando", creado: 1 });
  pasan(MINUTO);
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_ANA), client, "confirmar");
  assert.deepEqual(textos(), [[NUMERO_ANA, "🗄️ Justo estoy en medio de algo en ese grupo. Probá de nuevo en un minuto."]]);
  F.db.prepare(`DELETE FROM pendientes WHERE id = ?`).run(enCurso);

  // The load itself fails: nothing changed there, it's said, and that file isn't confirmed again.
  F.db.exec(`CREATE TRIGGER falla BEFORE INSERT ON urucoins BEGIN SELECT RAISE(ABORT, 'se rompió'); END`);
  t.after(() => F.db.exec(`DROP TRIGGER IF EXISTS falla`));
  const antes = foto();
  pasan(MINUTO);
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_ANA), client, "confirmar");
  F.db.exec(`DROP TRIGGER falla`);
  await correr(porPrivado(DE_ANA), client, "confirmar");
  assert.deepEqual(textos(), [
    [NUMERO_ANA, "❌ No pude cargar ese backup, así que no cambió nada."],
    [NUMERO_ANA, NADA],
  ]);
  assert.deepEqual([foto(), client.archivos.length, copiasDeLaBase().length, enLaCarpeta(), enganchadas()], [antes, 1, 1, [], ["main"]]);
  F.db.prepare(`DELETE FROM pendientes WHERE id = ?`).run(elDelViejo);
  // What was logged: the copy that didn't go out, and the load that failed.
  assert.equal(vistos.length, 2);
});

test(".restaurargrupo en: un grupo recibe hasta tres backups por día, vengan de donde vengan, y cada grupo lleva su cuenta", async (t) => {
  const bytes = grupoChico(t);
  const client = cliente(LOS_TRES);
  assert.deepEqual([P.RESTAURAR_GRUPO.CARGAS, P.RESTAURAR_GRUPO.LECTURAS], [3, 6]);
  const confirmar = async () => {
    globalThis.enviados.length = 0;
    await correr(porPrivado(DE_ANA), client, "confirmar");
    return textos().at(-1)[1];
  };
  const cargarEn = async (numero) => {
    pasan(MINUTO);
    await correr(conArchivo(DE_ANA, bytes), client);
    pasan(MINUTO);
    await correr(porPrivado(DE_ANA), client, "en", String(numero));
    pasan(MINUTO);
    return confirmar();
  };
  // The new one is the third on the list: three times, and the fourth it isn't loaded.
  const cargas = [];
  for (let i = 0; i < 3; i++) {
    assert.equal(await cargarEn(3), listoStats(NUEVO), `carga ${i + 1}`);
    cargas.push(reloj);
  }
  saldo(B, ANA, 7);
  assert.equal(await cargarEn(3), "🗄️ Ese grupo ya tuvo 3 backups cargados en las últimas 24 horas. Probá de nuevo más adelante.");
  assert.deepEqual([saldoDe(B, ANA), client.archivos.length], [7, 3]);
  // The file waits: the third group, and the file's own, have had none.
  pasan(MINUTO);
  await correr(porPrivado(DE_ANA), client, "en", "2");
  pasan(MINUTO);
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_ANA), client, "confirmar");
  assert.deepEqual(textos().at(-1), [NUMERO_ANA, listoStats("Asado")]);
  assert.equal(saldoDe(C, ANA), 100);
  assert.match(await cargarEn(1), /^✅ Listo: \*Ventas del barrio\* quedó como estaba /);
  // The new group takes another one a day after the first: not a moment before.
  reloj = cargas[0] + DIA - 3 * MINUTO;
  await correr(conArchivo(DE_ANA, bytes), client);
  pasan(MINUTO);
  await correr(porPrivado(DE_ANA), client, "en", "3");
  reloj = cargas[0] + DIA - 1;
  assert.equal(await confirmar(), "🗄️ Ese grupo ya tuvo 3 backups cargados en las últimas 24 horas. Probá de nuevo más adelante.");
  reloj = cargas[0] + DIA;
  assert.match(await confirmar(), /^✅ Listo: cargué en /);
  assert.equal(saldoDe(B, ANA), 100);
});

test(".restaurargrupo en: con el bot apagado en el grupo se carga igual y sigue apagado; el pueblo queda prendido o apagado como estaba, y un horario que no se puede sacar se dice", async (t) => {
  // The old group: a town, switched off, and no hours. The new one: no town, the switch on, hours, and the bot off.
  for (const chat of [A, B]) F.db.prepare(`INSERT OR IGNORE INTO chats (remoteJid) VALUES (?)`).run(chat);
  ins("pueblos", { chat: A, nombre: "Villa @59899000001", anio: 1900, fundado: 1 });
  F.updateChat(A, { pueblo: 0 });
  F.updateChat(B, { pueblo: 1, horarioGrupo: "08:00-23:00", grupoCerradoPorHorario: 1, apagadoDesde: AHORA - DIA });
  const bytes = backupDelViejo(t);
  // WhatsApp doesn't let the bot open the group: it isn't an admin there.
  const client = cliente();
  client.groupSettingUpdate = async () => {
    throw new Error("not-authorized");
  };
  callarErrores(t);
  await correr(conArchivo(DE_ANA, bytes), client);
  pasan(MINUTO);
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_ANA), client, "en", "2");
  // A town's name is told without what would tag someone.
  assert.match(textos()[0][1], /\n\n🏘️ El pueblo \*Villa 59899000001\* \(fundado en 1900\), con /);
  assert.match(textos()[0][1], /si el pueblo está prendido \(en el backup está apagado y ahí no: lo apaga \*\.pueblo off\*\), lo que el dueño del bot configuró ahí/);
  pasan(MINUTO);
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_ANA), client, "confirmar");
  const chat = F.getChat(B);
  assert.deepEqual([chat.apagadoDesde, chat.pueblo, chat.horarioGrupo], [AHORA - DIA, 1, ""]);
  assert.equal(F.db.prepare(`SELECT nombre FROM pueblos WHERE chat = ?`).get(B).nombre, "Villa @59899000001");
  assert.deepEqual(textos().at(-1), [
    NUMERO_ANA,
    [
      `✅ Listo: cargué en *${NUEVO}* el backup de *Ventas del barrio* del ${cuando()}: traje el pueblo *Villa 59899000001* y la configuración. Arriba te dejé el backup de cómo estaba *${NUEVO}* hasta recién.`,
      "El pueblo sigue prendido (en el backup estaba apagado): un admin lo apaga con *.pueblo off*.",
      "Sigo apagada en ese grupo: con .claudia on vuelvo, y los plazos siguen desde donde estaban.",
      "🌙 Le saqué el horario a ese grupo, pero quedó cerrado porque no pude abrirlo (no soy admin ahí): abrilo a mano.",
    ].join("\n\n"),
  ]);

  // And hours that couldn't be taken away at all are still there: that's said too, with how to do it by hand.
  F.updateChat(B, { horarioGrupo: "08:00-23:00" });
  F.db.exec(`CREATE TRIGGER sin_horario BEFORE UPDATE OF horarioGrupo ON chats BEGIN SELECT RAISE(ABORT, 'no se puede'); END`);
  t.after(() => F.db.exec(`DROP TRIGGER IF EXISTS sin_horario`));
  await correr(conArchivo(DE_ANA, bytes), client);
  pasan(MINUTO);
  await correr(porPrivado(DE_ANA), client, "en", "2");
  pasan(MINUTO);
  globalThis.enviados.length = 0;
  await correr(porPrivado(DE_ANA), client, "confirmar");
  assert.equal(F.getChat(B).horarioGrupo, "08:00-23:00");
  assert.match(textos().at(-1)[1], /^✅ Listo: cargué en /);
  assert.equal(textos().at(-1)[1].split("\n\n").at(-1), "🌙 No pude sacarle el horario a ese grupo: sacalo ahí con *.horariogrupo off*.");
});

test(".restaurargrupo en: lo que se le dice al grupo es lo que entró: un pueblo que llega a un grupo que lo tiene apagado, y lo que cada uno eligió cuando es lo único que viene", async (t) => {
  for (const chat of [A, B]) F.db.prepare(`INSERT OR IGNORE INTO chats (remoteJid) VALUES (?)`).run(chat);
  // A town, with its switch off in both groups.
  ins("pueblos", { chat: A, nombre: "Villa Vieja", anio: 1900, fundado: 1 });
  const conPueblo = backupDelViejo(t);
  F.db.exec(`DELETE FROM pueblos`);
  // And only what someone chose.
  ins("alertas_compraventa", { chat: A, usuario: ANA, palabra: "bici", creada: 5 });
  const conAlertas = backupDelViejo(t);
  const client = cliente();
  const cargar = async (bytes) => {
    await correr(conArchivo(DE_ANA, bytes), client);
    pasan(MINUTO);
    await correr(porPrivado(DE_ANA), client, "en", "2");
    pasan(MINUTO);
    globalThis.enviados.length = 0;
    await correr(porPrivado(DE_ANA), client, "confirmar");
    return textos();
  };
  const apagado = "El pueblo sigue apagado: un admin lo prende con *.pueblo on*.";
  assert.deepEqual(await cargar(conPueblo), [
    [B, `♻️ Cargué acá el backup de otro grupo, *Ventas del barrio*, a pedido de @11111111: traje el pueblo *Villa Vieja*. Eso reemplazó a lo que había acá, y lo demás quedó como estaba.\n\n${apagado}`],
    [NUMERO_ANA, `✅ Listo: cargué en *${NUEVO}* el backup de *Ventas del barrio* del ${cuando()}: traje el pueblo *Villa Vieja*. Arriba te dejé el backup de cómo estaba *${NUEVO}* hasta recién.\n\n${apagado}`],
  ]);
  const sumo = "sumé lo que cada uno eligió (1 alerta de compraventa)";
  assert.deepEqual(await cargar(conAlertas), [
    [B, `♻️ Cargué acá el backup de otro grupo, *Ventas del barrio*, a pedido de @11111111: ${sumo}. Lo que cada uno ya había elegido acá quedó como estaba.`],
    [NUMERO_ANA, `✅ Listo: cargué en *${NUEVO}* el backup de *Ventas del barrio* del ${cuando()}: ${sumo}. Arriba te dejé el backup de cómo estaba *${NUEVO}* hasta recién.`],
  ]);
  // The town that came the first time is still there: the second file had none, and took none away.
  assert.equal(F.db.prepare(`SELECT nombre FROM pueblos WHERE chat = ?`).get(B).nombre, "Villa Vieja");
});
