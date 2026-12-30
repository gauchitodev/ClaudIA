// The database's tables, and the migrations that bring an older file up to them: what loadDatabase
// (database-functions.js) does to the file each start, right after opening it. It was a third of that file, and apart
// from the rest of it: this runs once a start, and the rest there on every message.
import { limpiarNombre } from "./lib/comandos.js";

// The question the AI is asked about a sticker's sound (PROMPT_SONIDO, lib/stickers-grupo.js), by number. It goes up
// when a new one tells sounds better: what an older one got is dropped as the bot starts, and heard again.
export const PREGUNTA_DEL_SONIDO = 2;

export function ponerAlDia(db) {
  // What's erased or written over (a .notas olvidame, a post taken down, each rewrite of someone's data in a group)
  // is overwritten with zeros right away. SQLite only marks that space as free (its docs: secure_delete), and the text
  // stayed in the file, and in the backups that copy it whole, until something happened to write over it. It costs
  // nothing noticeable: each write's time goes into saving it to disk.
  db.exec(`PRAGMA secure_delete = ON`);

  // Create the users table
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      lid TEXT PRIMARY KEY,
      jid TEXT,
      pushName TEXT,
      banned BOOLEAN DEFAULT 0,
      couple TEXT DEFAULT "",
      coupleTime INTEGER DEFAULT -1,
      couplesHistory TEXT DEFAULT "[]",
      commandAttempts INTEGER DEFAULT 0,
      inGroup TEXT DEFAULT "{}",
      lastmining INTEGER DEFAULT 0,
      married TEXT DEFAULT "",
      marriedTime INTEGER DEFAULT -1,
      mute BOOLEAN DEFAULT 0,
      warn INTEGER DEFAULT 0, -- obsoleta: las advertencias son por grupo y viven en inGroup[chat].warn
      memoria TEXT DEFAULT "",
      timestamp INTEGER,
      apodo TEXT DEFAULT "",
      genero TEXT DEFAULT "", -- "hombre", "mujer" or nothing, as .genero sets it (lib/genero.js)
      sinMusicaHasta INTEGER DEFAULT 0 -- off the music until then, for asking too often (plugins/dl-youtube.js)
    )
  `);

  // Migration: if the users table already existed without the "memoria" column, add it.
  const columnasUsers = db.prepare(`PRAGMA table_info(users)`).all();
  if (!columnasUsers.some((c) => c.name === "memoria")) {
    db.exec(`ALTER TABLE users ADD COLUMN memoria TEXT DEFAULT ""`);
    console.log("🟢 Migración: columna 'memoria' agregada a la tabla users");
  }
  if (!columnasUsers.some((c) => c.name === "genero")) {
    db.exec(`ALTER TABLE users ADD COLUMN genero TEXT DEFAULT ""`);
    console.log("🟢 Migración: columna 'genero' agregada a la tabla users");
  }
  if (!columnasUsers.some((c) => c.name === "sinMusicaHasta")) {
    db.exec(`ALTER TABLE users ADD COLUMN sinMusicaHasta INTEGER DEFAULT 0`);
    console.log("🟢 Migración: columna 'sinMusicaHasta' agregada a la tabla users");
  }
  // Looking someone up by number (users.jid) used to scan the whole table, and a few things do it for each member of a
  // group (lib/identidad.js, .inactivos).
  db.exec(`CREATE INDEX IF NOT EXISTS idx_users_jid ON users (jid)`);
  // users.memoria held what Claudia learned of each person before 3.4: one memory for the whole bot, with what people
  // told her in private. Since then it's kept per group (lib/memoria-persona.js) and nothing reads or writes this
  // column, so what's left in it is erased, once. secure_delete (on since the database was opened, above) zeroes the
  // values as they're erased; VACUUM rebuilds the file without the older versions left behind each time a memory was
  // rewritten, back when erasing only marked the space as free, and the daily copies and the one sent to the owner
  // carry the file whole. If VACUUM can't run (it needs room for a copy of the file, and Android may kill the bot
  // halfway), the bot starts anyway, and it's owed until it works: mantenimiento_pendiente keeps it from one start to
  // the next, since the column is already empty by then.
  db.exec(`CREATE TABLE IF NOT EXISTS mantenimiento_pendiente (tarea TEXT PRIMARY KEY)`);
  const conMemoriaVieja = db.prepare(`SELECT COUNT(*) AS n FROM users WHERE memoria != ''`).get().n;
  if (conMemoriaVieja > 0) {
    // Erased and owed together, or neither: as two writes, a bot killed in between was left with the column empty and
    // nothing owed, and never compacted.
    db.transaction(() => {
      db.prepare(`UPDATE users SET memoria = '' WHERE memoria != ''`).run();
      db.prepare(`INSERT OR IGNORE INTO mantenimiento_pendiente (tarea) VALUES ('vacuum-memoria-vieja')`).run();
    })();
  }
  if (db.prepare(`SELECT 1 FROM mantenimiento_pendiente WHERE tarea = 'vacuum-memoria-vieja'`).get()) {
    const inicio = Date.now();
    const que = conMemoriaVieja > 0 ? `borrada la memoria vieja de ${conMemoriaVieja} persona(s) (users.memoria)` : "borrada la memoria vieja (users.memoria) en un arranque anterior";
    try {
      db.exec(`VACUUM`);
      // After VACUUM, and not before: if the bot dies in between, the next start compacts once more.
      db.prepare(`DELETE FROM mantenimiento_pendiente WHERE tarea = 'vacuum-memoria-vieja'`).run();
      console.log(`🟢 Migración: ${que}, y compactada la base, en ${Date.now() - inicio} ms`);
    } catch (e) {
      console.error(`🟠 Migración: ${que}, pero no pude compactar la base (${e.message}): versiones viejas siguen en el archivo, lo vuelvo a intentar en el próximo arranque`);
    }
  }

  // Create the chats table
  db.exec(`
    CREATE TABLE IF NOT EXISTS chats (
      remoteJid TEXT PRIMARY KEY,
      adminMode BOOLEAN DEFAULT 0,
      adultMode BOOLEAN DEFAULT 0,
      antiStatus BOOLEAN DEFAULT 0,
      antiGroups BOOLEAN DEFAULT 1,
      antiChannels BOOLEAN DEFAULT 1,
      antiInstagram BOOLEAN DEFAULT 0,
      antiTiktok BOOLEAN DEFAULT 0,
      antiTelegram BOOLEAN DEFAULT 0,
      allAntiLinks BOOLEAN DEFAULT 0,
      linksReglas TEXT DEFAULT "", -- the domains the group's anti-links let through, the ones they never do, and who may send any link, as JSON (.antilink, lib/antilink.js)
      detect BOOLEAN DEFAULT 1,
      antiDelete BOOLEAN DEFAULT 0,
      games BOOLEAN DEFAULT 1,
      isBanned BOOLEAN DEFAULT 0,
      mentions BOOLEAN DEFAULT 1,
      reactions BOOLEAN DEFAULT 0,
      welcome BOOLEAN DEFAULT 0,
      blacklistMode BOOLEAN DEFAULT 0,
      preguntaDia BOOLEAN DEFAULT 0,
      triviaRelampago BOOLEAN DEFAULT 0,
      changas BOOLEAN DEFAULT 0,
      espias BOOLEAN DEFAULT 0,
      encargos BOOLEAN DEFAULT 0,
      pueblo BOOLEAN DEFAULT 0,
      eco BOOLEAN DEFAULT 1, -- whether the town's Sunday paper goes out in the group (.eco, lib/pueblo-diario.js)
      recapSemanal BOOLEAN DEFAULT 1,
      horarioJuegos TEXT DEFAULT "",
      charla BOOLEAN DEFAULT 1,
      saludos BOOLEAN DEFAULT 1,
      saludoCumple BOOLEAN DEFAULT 1, -- whether Claudia greets whoever noted their birthday (.saludocumple, lib/cumpleanos.js)
      monedas BOOLEAN DEFAULT 1,
      casino BOOLEAN DEFAULT 1,
      ascensos BOOLEAN DEFAULT 1,
      diversion BOOLEAN DEFAULT 1, -- whether the fun commands run in the group (plugin.diversion; .diversion, .modo compraventa turns it off)
      convertidores BOOLEAN DEFAULT 1, -- whether the stickers and converters run in the group (plugin.convertidores; .convertidores, the same)
      compraventa BOOLEAN DEFAULT 1, -- whether the marketplace runs in the group: its commands (plugin.compraventa), #vendo and the loose sales (plugins/_compraventa.js); .compraventa, .modo amigos turns it off and .modo compraventa on
      tags BOOLEAN DEFAULT 1, -- whether people put tags on themselves in the group and look each other up by them (.tag, .tags; .tags off, lib/tags.js)
      tagsSoloAdmins BOOLEAN DEFAULT 0, -- whether only the admins put them on (.tags soloadmins)
      tagsSacarse BOOLEAN DEFAULT 1, -- whether each one can take their own off (.tags sacarse)
      playCorto BOOLEAN DEFAULT 0, -- whether .play and .video answer with one message at most and then the song (.playcorto, plugins/dl-youtube.js)
      mostrarCanal BOOLEAN DEFAULT 0, -- whether what answers a command and the files carry the bot's channel in the group (.mostrarcanal, an admin's or the owner's; lib/canal.js)
      canalReenviado BOOLEAN DEFAULT 0, -- how: as forwarded from the channel («Forwarded»), or else its link at their foot (.canalreenviado)
      canalVeces INTEGER DEFAULT 4, -- how many times a day at most (.mostrarcanal 6), or -1 for every time (.mostrarcanal siempre; lib/canal.js, MOSTRAR_CANAL)
      canalCada INTEGER DEFAULT 0, -- once every so many commands instead (.mostrarcanal cada 3), or 0 for by the day (canalVeces)
      canalFaltan INTEGER DEFAULT 0, -- and how many commands are left until it goes out again: at 0, the next answer that can carry it does
      canalEtiqueta TEXT DEFAULT "", -- what shows on top of it as forwarded, in place of the channel's name ("": the bot's, or the name; .setcanaltag)
      reglas TEXT DEFAULT "",
      plantilla TEXT DEFAULT "",
      horarioGrupo TEXT DEFAULT "",
      grupoCerradoPorHorario BOOLEAN DEFAULT 0,
      iniciativa BOOLEAN DEFAULT 0,
      horarioGrupoFalla INTEGER DEFAULT 0,
      antiLiveLocation BOOLEAN DEFAULT 0,
      antiViewOnce BOOLEAN DEFAULT 0, -- whether a view-once from whoever isn't a mod or above is deleted (.antivistaunica)
      antiStickerSonido BOOLEAN DEFAULT 0, -- whether a sticker with sound from whoever isn't a mod or above is deleted, and the bot's own go out mute (.antistickersonido)
      antiFlood BOOLEAN DEFAULT 0, -- whether whoever isn't a mod or above is told, and then warned, for too many messages in a row (.antiflood, lib/antiflood.js)
      redes TEXT DEFAULT "{}", -- the group's social links by network, as .redes loads them (lib/redes.js)
      voz TEXT DEFAULT "", -- when Claudia answers with a voice note: "", "audios" or "siempre" (.voz, lib/voz.js)
      stickersAuto BOOLEAN DEFAULT 1, -- whether she sends the group's stickers unasked (.respuestastickers, lib/stickers-grupo.js)
      juegosApagados TEXT DEFAULT "[]", -- the games switched off one by one, as a JSON list of keys (.juego, lib/juegos-apagados.js)
      catalogoAuto BOOLEAN DEFAULT 1, -- whether a buy-and-sell group gets its catalogue unasked (.catalogoauto, lib/compraventa.js)
      catalogoMostrado INTEGER DEFAULT 0, -- when that catalogue last went out
      catalogoMensaje TEXT DEFAULT "", -- and its message's id: it's deleted when the next one goes out
      mercadosSolos BOOLEAN DEFAULT 0, -- whether the bot opens the markets of Peñarol's and Nacional's matches, off until an admin turns it on (.mercadosauto, lib/partidos.js)
      mercadosEnHorario BOOLEAN DEFAULT 0, -- whether the betting markets keep to the games' hours too (.horariojuegos mercados)
      diarioDesde INTEGER DEFAULT 0, -- since when Claudia keeps a diary of the group, in ms; 0 while it's off (.diario, lib/diario.js)
      apagadoDesde INTEGER DEFAULT 0, -- since when the bot is switched off in the group, in ms; 0 while it's on (.claudia, lib/apagado.js)
      apagadoPor TEXT DEFAULT "", -- who switched it off
      mensajesDesde INTEGER DEFAULT 0, -- since when the bot is silent in the group (reads and keeps, sends and does nothing), in ms; 0 while it talks (.claudia mensajes, lib/apagado.js)
      mensajesPor TEXT DEFAULT "", -- who last switched its messages on or off there
      mensajesOnDesde INTEGER DEFAULT 0 -- since when the bot's owner explicitly turned its messages on there: wins over mensajesDesde and over the default in config.toml
    )
  `);

  // Migration: activity switches (daily question, lightning trivia, weekly recap), game hours, the marketplace mode
  // switches (chat, greetings, coins, promotions), Claudia's initiative, since when the group hours can't be kept
  // (lib/horario-grupo.js), whether a live location is deleted (.antiubicacion), and a view-once (.antivistaunica), and
  // a sticker with sound (.antistickersonido), whether a flood gets a notice and then a warning (.antiflood), the
  // catalogue a buy-and-sell group gets unasked (its switch, when it last went out and as which message), the markets
  // the bot opens on its own (.mercadosauto, off until an admin turns it on: see below), whether the markets keep to
  // the games' hours (.horariojuegos mercados), since when she keeps a diary of the group (.diario), whether she posts
  // group changas on her own (.changas), whether the secret missions are played there (.espias), whether she hands out
  // urgent errands (.encargos), whether the group is a town (.pueblo), whether its paper goes out (.eco), since when
  // and by whom the bot is switched off there (.claudia off), and whether and how it shows the bot's channel
  // (.mostrarcanal, .canalreenviado, .setcanaltag), and whether its people's tags are on and whose they are to put on
  // and take off (.tags), and whether .play answers short (.playcorto), and what its anti-links let through and what
  // they never do (.antilink), on databases that already exist.
  const columnasChats = db.prepare(`PRAGMA table_info(chats)`).all().map((c) => c.name);
  for (const [columna, definicion] of [["preguntaDia", "BOOLEAN DEFAULT 0"], ["triviaRelampago", "BOOLEAN DEFAULT 0"], ["recapSemanal", "BOOLEAN DEFAULT 1"], ["horarioJuegos", 'TEXT DEFAULT ""'], ["charla", "BOOLEAN DEFAULT 1"], ["saludos", "BOOLEAN DEFAULT 1"], ["monedas", "BOOLEAN DEFAULT 1"], ["ascensos", "BOOLEAN DEFAULT 1"], ["reglas", 'TEXT DEFAULT ""'], ["plantilla", 'TEXT DEFAULT ""'], ["horarioGrupo", 'TEXT DEFAULT ""'], ["grupoCerradoPorHorario", "BOOLEAN DEFAULT 0"], ["casino", "BOOLEAN DEFAULT 1"], ["iniciativa", "BOOLEAN DEFAULT 0"], ["horarioGrupoFalla", "INTEGER DEFAULT 0"], ["antiLiveLocation", "BOOLEAN DEFAULT 0"], ["antiViewOnce", "BOOLEAN DEFAULT 0"], ["antiStickerSonido", "BOOLEAN DEFAULT 0"], ["antiFlood", "BOOLEAN DEFAULT 0"], ["redes", 'TEXT DEFAULT "{}"'], ["voz", 'TEXT DEFAULT ""'], ["stickersAuto", "BOOLEAN DEFAULT 1"], ["juegosApagados", 'TEXT DEFAULT "[]"'], ["catalogoAuto", "BOOLEAN DEFAULT 1"], ["catalogoMostrado", "INTEGER DEFAULT 0"], ["catalogoMensaje", 'TEXT DEFAULT ""'], ["mercadosSolos", "BOOLEAN DEFAULT 0"], ["mercadosEnHorario", "BOOLEAN DEFAULT 0"], ["diarioDesde", "INTEGER DEFAULT 0"], ["changas", "BOOLEAN DEFAULT 0"], ["espias", "BOOLEAN DEFAULT 0"], ["encargos", "BOOLEAN DEFAULT 0"], ["pueblo", "BOOLEAN DEFAULT 0"], ["eco", "BOOLEAN DEFAULT 1"], ["apagadoDesde", "INTEGER DEFAULT 0"], ["apagadoPor", 'TEXT DEFAULT ""'], ["mensajesDesde", "INTEGER DEFAULT 0"], ["mensajesPor", 'TEXT DEFAULT ""'], ["mensajesOnDesde", "INTEGER DEFAULT 0"], ["compraventa", "BOOLEAN DEFAULT 1"], ["mostrarCanal", "BOOLEAN DEFAULT 0"], ["canalReenviado", "BOOLEAN DEFAULT 0"], ["canalEtiqueta", 'TEXT DEFAULT ""'], ["canalVeces", "INTEGER DEFAULT 4"], ["canalCada", "INTEGER DEFAULT 0"], ["canalFaltan", "INTEGER DEFAULT 0"], ["tags", "BOOLEAN DEFAULT 1"], ["tagsSoloAdmins", "BOOLEAN DEFAULT 0"], ["tagsSacarse", "BOOLEAN DEFAULT 1"], ["playCorto", "BOOLEAN DEFAULT 0"], ["linksReglas", 'TEXT DEFAULT ""']]) {
    if (!columnasChats.includes(columna)) {
      db.exec(`ALTER TABLE chats ADD COLUMN ${columna} ${definicion}`);
      console.log(`🟢 Migración: columna '${columna}' agregada a la tabla chats`);
    }
  }
  // The fun commands' switch (.diversion), off from the start where the group is a buy-and-sell one already (the games
  // and the coins off: esGrupoDeVentas, lib/modo.js), which .modo compraventa turns it off for: those groups don't have
  // to run it again for .orsi or .pareja to stop. The column and the groups at once: a start cut short in between left
  // the column there and those groups with it on, for good.
  if (!columnasChats.includes("diversion")) {
    db.transaction(() => {
      db.exec(`ALTER TABLE chats ADD COLUMN diversion BOOLEAN DEFAULT 1`);
      const apagada = db.prepare(`UPDATE chats SET diversion = 0 WHERE games = 0 AND monedas = 0`).run().changes;
      console.log(`🟢 Migración: columna 'diversion' agregada a la tabla chats${apagada ? `, apagada en ${apagada} grupo(s) de compraventa` : ""}`);
    })();
  }
  // The stickers' and converters' switch (.convertidores), the same way and for the same groups: .modo compraventa turns
  // it off too.
  if (!columnasChats.includes("convertidores")) {
    db.transaction(() => {
      db.exec(`ALTER TABLE chats ADD COLUMN convertidores BOOLEAN DEFAULT 1`);
      const apagados = db.prepare(`UPDATE chats SET convertidores = 0 WHERE games = 0 AND monedas = 0`).run().changes;
      console.log(`🟢 Migración: columna 'convertidores' agregada a la tabla chats${apagados ? `, apagada en ${apagados} grupo(s) de compraventa` : ""}`);
    })();
  }
  // The birthdays' greeting, a switch of its own (.saludocumple): it went with .saludos, so each group starts with what
  // its .saludos says, and none greets or stops greeting from one day to the next. The same way as the two above.
  if (!columnasChats.includes("saludoCumple")) {
    db.transaction(() => {
      db.exec(`ALTER TABLE chats ADD COLUMN saludoCumple BOOLEAN DEFAULT 1`);
      const apagado = db.prepare(`UPDATE chats SET saludoCumple = 0 WHERE saludos = 0`).run().changes;
      console.log(`🟢 Migración: columna 'saludoCumple' agregada a la tabla chats${apagado ? `, apagada en ${apagado} grupo(s) con .saludos off` : ""}`);
    })();
  }

  // Create the per-chat blocked commands table (blacklist mode)
  db.exec(`
    CREATE TABLE IF NOT EXISTS chat_blacklist (
      remoteJid TEXT NOT NULL,
      command TEXT NOT NULL,
      PRIMARY KEY (remoteJid, command)
    )
  `);

  // Create the settings table
  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      botJid TEXT PRIMARY KEY,
      autoRead BOOLEAN DEFAULT 1,
      antiPrivate BOOLEAN DEFAULT 0,
      spamTime INTEGER DEFAULT -1
    )
  `);

  // Per-group blacklist. chat = "*" is the all-groups list (the owner manages it from a private chat).
  // jid holds the best identifier known for the person (their number; the LID when the number isn't known) and lid
  // holds their LID when it is known: in newer groups WhatsApp identifies people by LID and often doesn't send the
  // number, so without the stored LID there is no way to recognize them among the participants or to remove them.
  db.exec(`
    CREATE TABLE IF NOT EXISTS lista_negra (
      chat TEXT NOT NULL,
      jid TEXT NOT NULL,
      lid TEXT,
      reason TEXT,
      dateAdded INTEGER,
      addedBy TEXT,
      PRIMARY KEY (chat, jid)
    )
  `);
  // Migration: lid column on blacklists that already exist.
  if (!db.prepare(`PRAGMA table_info(lista_negra)`).all().some((c) => c.name === "lid")) {
    db.exec(`ALTER TABLE lista_negra ADD COLUMN lid TEXT`);
    console.log("🟢 Migración: columna 'lid' agregada a la lista negra");
  }
  // Migration: the old blacklist was a single list for every group;
  // its entries move to "*" and the old table is dropped.
  if (db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'blacklist'`).get()) {
    db.transaction(() => {
      db.exec(`INSERT OR IGNORE INTO lista_negra (chat, jid, reason, dateAdded, addedBy) SELECT '*', jid, reason, dateAdded, addedBy FROM blacklist`);
      db.exec(`DROP TABLE blacklist`);
    })();
    console.log("🟢 Migración: lista negra pasada al formato por grupo");
  }

  // Create the hashtag entries table (random stories, etc.)
  db.exec(`
    CREATE TABLE IF NOT EXISTS hashtag_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chat TEXT NOT NULL,
      hashtag TEXT NOT NULL,
      usuario TEXT NOT NULL,
      contenido TEXT,
      messageId TEXT,
      semana TEXT NOT NULL,
      fecha INTEGER NOT NULL,
      reacciones INTEGER DEFAULT 0
    )
  `);

  // Create the monthly interactions table (points for reacting / being reacted to)
  db.exec(`
    CREATE TABLE IF NOT EXISTS interacciones_mensuales (
      mes TEXT NOT NULL,
      chat TEXT NOT NULL,
      usuario TEXT NOT NULL,
      recibidas INTEGER DEFAULT 0,
      emitidas INTEGER DEFAULT 0,
      PRIMARY KEY (mes, chat, usuario)
    )
  `);

  // The aura duels' results (lib/aura.js), by month: the aura each one won and the duels won and lost. The ballot and
  // its votes live in memory and aren't kept. ultima_victoria (ms) breaks ties in the ranking: whoever got there first.
  db.exec(`
    CREATE TABLE IF NOT EXISTS aura_mensual (
      mes TEXT NOT NULL,
      chat TEXT NOT NULL,
      usuario TEXT NOT NULL,
      aura INTEGER DEFAULT 0,
      ganados INTEGER DEFAULT 0,
      perdidos INTEGER DEFAULT 0,
      ultima_victoria INTEGER DEFAULT 0,
      PRIMARY KEY (mes, chat, usuario)
    )
  `);

  // Migration: the batalla naval (2026-10-23 to 2026-11-05, taken out before anyone played it) kept its games in a
  // table of its own. A file from those weeks still has it, empty: it goes, so nothing of the game is left behind.
  if (db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'naval'`).get()) {
    db.exec(`DROP TABLE naval`);
    console.log("🟢 Migración: tabla 'naval' borrada (la batalla naval se sacó)");
  }

  // Migration: .audios (chats.audios) and .anticall (settings.antiCall) saved an option nothing ever read. Their
  // switches went on 2026-11-07, and so do their columns, so nothing of them is left behind. A file that never had
  // them is left as it is.
  for (const [tabla, columna] of [["chats", "audios"], ["settings", "antiCall"]]) {
    if (db.prepare(`PRAGMA table_info(${tabla})`).all().some((c) => c.name === columna)) {
      db.exec(`ALTER TABLE ${tabla} DROP COLUMN ${columna}`);
      console.log(`🟢 Migración: columna '${columna}' de '${tabla}' borrada (su interruptor se sacó)`);
    }
  }

  // Migration: the markets the bot opens on its own for Peñarol's and Nacional's matches came on in every group
  // (chats.mercadosAuto, DEFAULT 1), and a betting card nobody asked for, the same day in many groups at once, is what
  // gets a number marked as spam. They're off now until an admin turns them on (.mercadosauto on), in the groups that
  // already were too. SQLite can't change an existing column's default, so the switch moved to mercadosSolos (DEFAULT 0,
  // added above, so every group starts with it off) and the old column goes. A group that had turned them on before
  // gets them off as well: on purpose, nobody chose them knowing they went out alone.
  if (db.prepare(`PRAGMA table_info(chats)`).all().some((c) => c.name === "mercadosAuto")) {
    db.exec(`ALTER TABLE chats DROP COLUMN mercadosAuto`);
    console.log("🟢 Migración: columna 'mercadosAuto' de 'chats' borrada (los mercados solos pasan a mercadosSolos, apagados)");
  }

  // UruCoins: balance per person and per group (each group has its own economy)
  db.exec(`
    CREATE TABLE IF NOT EXISTS urucoins (
      chat TEXT NOT NULL,
      usuario TEXT NOT NULL,
      saldo INTEGER DEFAULT 0,
      PRIMARY KEY (chat, usuario)
    )
  `);

  // UruCoins: a log of every movement (for auditing, and for the daily caps)
  db.exec(`
    CREATE TABLE IF NOT EXISTS urucoins_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chat TEXT NOT NULL,
      usuario TEXT NOT NULL,
      cantidad INTEGER NOT NULL,
      motivo TEXT NOT NULL,
      fecha INTEGER NOT NULL
    )
  `);

  // Indexes: the movement log grows without bound and is queried on every reaction and every bet (daily caps)
  db.exec(`CREATE INDEX IF NOT EXISTS idx_urucoins_log_persona ON urucoins_log (chat, usuario, fecha)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_urucoins_log_chat_fecha ON urucoins_log (chat, fecha)`);

  // Periods already closed (monthly winners / story of the week announcements), so they aren't repeated
  db.exec(`
    CREATE TABLE IF NOT EXISTS periodos_cerrados (
      chat TEXT NOT NULL,
      tipo TEXT NOT NULL,
      periodo TEXT NOT NULL,
      PRIMARY KEY (chat, tipo, periodo)
    )
  `);

  // Migration: reaction counter on hashtag entries (for the story of the week)
  const columnasHashtag = db.prepare(`PRAGMA table_info(hashtag_entries)`).all();
  if (!columnasHashtag.some((c) => c.name === "reacciones")) {
    db.exec(`ALTER TABLE hashtag_entries ADD COLUMN reacciones INTEGER DEFAULT 0`);
    console.log("🟢 Migración: columna 'reacciones' agregada a hashtag_entries");
  }

  // UruCoins shop inventory (items per person and per group)
  db.exec(`
    CREATE TABLE IF NOT EXISTS inventario (
      chat TEXT NOT NULL,
      usuario TEXT NOT NULL,
      item TEXT NOT NULL,
      cantidad INTEGER DEFAULT 0,
      extra TEXT DEFAULT "",
      fecha INTEGER NOT NULL,
      PRIMARY KEY (chat, usuario, item)
    )
  `);

  // Each one's trade in each group (.laburos, lib/laburos.js): it used to be created there, the first time it was used.
  db.exec(`
    CREATE TABLE IF NOT EXISTS laburos (
      chat TEXT NOT NULL,
      usuario TEXT NOT NULL,
      laburo TEXT NOT NULL,
      desde INTEGER NOT NULL,
      ultimo_cobro TEXT DEFAULT '',
      cobros INTEGER DEFAULT 0,
      PRIMARY KEY (chat, usuario)
    )
  `);

  // The companies of "modo patrón" (lib/empresas.js): whoever reaches the top level of a trade founds one. Each has its
  // own cash box (caja), apart from its owner's pocket, what it has billed since it was founded (facturado, which
  // with what the company is worth sets its category) and the news its owner hasn't read yet (novedades). visto is
  // when the owner last showed up. categoria is the category its owner was last told of (-1: not known yet, for a
  // company older than the column) and categoria_max the highest it ever had, so the paper hears of each one once.
  db.exec(`
    CREATE TABLE IF NOT EXISTS empresas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chat TEXT NOT NULL,
      patron TEXT NOT NULL,
      tipo TEXT NOT NULL, -- the trade it comes from: a key of EMPRESAS in lib/empresas.js
      nombre TEXT NOT NULL,
      caja INTEGER DEFAULT 0,
      facturado INTEGER DEFAULT 0,
      fundada INTEGER NOT NULL,
      visto INTEGER NOT NULL,
      ultima_jornada TEXT DEFAULT '', -- the day its owner last worked in it
      novedades TEXT DEFAULT '',
      categoria INTEGER DEFAULT -1,
      categoria_max INTEGER DEFAULT -1,
      UNIQUE (chat, patron)
    )
  `);
  const columnasEmpresas = db.prepare(`PRAGMA table_info(empresas)`).all().map((c) => c.name);
  for (const [columna, definicion] of [["categoria", "INTEGER DEFAULT -1"], ["categoria_max", "INTEGER DEFAULT -1"]]) {
    if (!columnasEmpresas.includes(columna)) db.exec(`ALTER TABLE empresas ADD COLUMN ${columna} ${definicion}`);
  }
  // What was put into a company's caja from a pocket, and when: it counts for what the company is worth only some days
  // later (EMPRESA.DEPOSITO_DIAS), so a category isn't bought with money that comes in and goes right back out.
  db.exec(`
    CREATE TABLE IF NOT EXISTS empresas_depositos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      empresa INTEGER NOT NULL,
      monto INTEGER NOT NULL,
      fecha INTEGER NOT NULL
    )
  `);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_empresas_depositos ON empresas_depositos (empresa, fecha)`);
  // What a company owns: estado goes from 100 down with each use, and a service brings it back; usado is the last
  // day it was worked with (one shift a day each).
  db.exec(`
    CREATE TABLE IF NOT EXISTS empresas_bienes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      empresa INTEGER NOT NULL,
      bien TEXT NOT NULL,
      estado INTEGER DEFAULT 100,
      roto INTEGER DEFAULT 0,
      usado TEXT DEFAULT '',
      comprado INTEGER NOT NULL
    )
  `);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_empresas_bienes ON empresas_bienes (empresa)`);

  // A company's staff: people of the group (usuario) or Claudia's own (usuario '' and a made-up nombre). cobros is
  // the shifts worked in this company, for the severance pay, and ultimo_cobro the last day worked (for Claudia's
  // own, the last day settled).
  db.exec(`
    CREATE TABLE IF NOT EXISTS empresas_empleados (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      empresa INTEGER NOT NULL,
      usuario TEXT DEFAULT '',
      nombre TEXT DEFAULT '',
      puesto TEXT NOT NULL,
      sueldo INTEGER NOT NULL,
      desde INTEGER NOT NULL,
      ultimo_cobro TEXT DEFAULT '',
      cobros INTEGER DEFAULT 0
    )
  `);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_empresas_empleados ON empresas_empleados (empresa)`);
  // A job offer on the table: turno says whose move it is, 'empleado' (the owner offered) or 'patron' (the other
  // one asked for more).
  db.exec(`
    CREATE TABLE IF NOT EXISTS empresas_ofertas (
      empresa INTEGER NOT NULL,
      usuario TEXT NOT NULL,
      puesto TEXT NOT NULL,
      sueldo INTEGER NOT NULL,
      turno TEXT NOT NULL,
      fecha INTEGER NOT NULL,
      PRIMARY KEY (empresa, usuario)
    )
  `);
  // What someone worked in each post, in a group, until 3.22: since then a post is a trade and its experience is the
  // trade's (laburos_experiencia, below). Left as it was, read by nobody, as a copy of what the migration took.
  db.exec(`
    CREATE TABLE IF NOT EXISTS empresas_experiencia (
      chat TEXT NOT NULL,
      usuario TEXT NOT NULL,
      puesto TEXT NOT NULL,
      cobros INTEGER DEFAULT 0,
      ultimo_cobro TEXT DEFAULT '',
      PRIMARY KEY (chat, usuario, puesto)
    )
  `);
  // vino_de: the trade someone had when they were hired ('' with none). Whoever comes from the post's trade, or from a
  // kindred one, yields more in it (lib/empresas.js).
  if (!db.prepare(`PRAGMA table_info(empresas_empleados)`).all().some((c) => c.name === "vino_de")) db.exec(`ALTER TABLE empresas_empleados ADD COLUMN vino_de TEXT DEFAULT ''`);
  // What someone worked in the trades of a group they're not in now (lib/laburos.js): coming back to one is coming back
  // to its level. The current trade's is laburos.cobros, as always.
  // The table and what's moved into it, in one transaction: the table is the mark that the move was made, and a start
  // cut short in between (Android dropping the process, the power going) left it made and the move undone, for good.
  db.transaction(() => {
    const habiaExperiencia = db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'laburos_experiencia'`).get();
    db.exec(`
      CREATE TABLE IF NOT EXISTS laburos_experiencia (
        chat TEXT NOT NULL,
        usuario TEXT NOT NULL,
        oficio TEXT NOT NULL,
        cobros INTEGER DEFAULT 0,
        PRIMARY KEY (chat, usuario, oficio)
      )
    `);
    if (!habiaExperiencia) unificarExperiencia(db);
  })();

  // The payday scenes (lib/escenas.js). laburos_fama is each one's fame in a group, moved by what they choose in the
  // scenes: picaro (+ pícaro, − honesto) and valiente (+ valiente, − cagón); ultima is the last scene they got, so it
  // isn't dealt twice in a row. laburos_escenas is the scene someone has open: jornal is the day's wage at stake,
  // before the option's multiplier, and vence when it resolves on its own.
  db.exec(`
    CREATE TABLE IF NOT EXISTS laburos_fama (
      chat TEXT NOT NULL,
      usuario TEXT NOT NULL,
      picaro INTEGER DEFAULT 0,
      valiente INTEGER DEFAULT 0,
      escenas INTEGER DEFAULT 0,
      ultima TEXT DEFAULT '',
      PRIMARY KEY (chat, usuario)
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS laburos_escenas (
      chat TEXT NOT NULL,
      usuario TEXT NOT NULL,
      escena TEXT NOT NULL,
      jornal REAL NOT NULL,
      mensaje_id TEXT DEFAULT '',
      vence INTEGER NOT NULL,
      PRIMARY KEY (chat, usuario)
    )
  `);

  // The group changas (lib/changas.js): a job that needs a team, posted by Claudia (creador '') or by someone who pays
  // for it. clave is the one of her bank it is ('' for a person's), paga what each member gets, mensaje_id the message
  // it went out as (reacting to it is joining) and estado 'abierta', 'hecha' or 'vencida'.
  db.exec(`
    CREATE TABLE IF NOT EXISTS changas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chat TEXT NOT NULL,
      creador TEXT DEFAULT '',
      clave TEXT DEFAULT '',
      titulo TEXT NOT NULL,
      cupos INTEGER NOT NULL,
      paga INTEGER NOT NULL,
      mensaje_id TEXT DEFAULT '',
      vence INTEGER NOT NULL,
      estado TEXT DEFAULT 'abierta',
      creada INTEGER NOT NULL
    )
  `);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_changas_chat ON changas (chat, estado)`);
  db.exec(`
    CREATE TABLE IF NOT EXISTS changas_anotados (
      changa INTEGER NOT NULL,
      usuario TEXT NOT NULL,
      PRIMARY KEY (changa, usuario)
    )
  `);

  // The job board (lib/bolsa.js). bolsa_disponibles: who put themselves down as looking for work in a group (.disponible),
  // with a line of their own (nota), since when (it lapses after some days unless renewed). bolsa_changas: the one-day
  // jobs a boss posts (.ofrecerchanga): what it is, what it pays, whether it comes from the company's caja (empresa, its
  // id) or from the boss's pocket (empresa 0), the message it went out as (answering it is taking it), until when it
  // stands, and estado 'abierta', 'tomada' (by tomador, at tomada) or 'vencida' (the money went back).
  db.exec(`
    CREATE TABLE IF NOT EXISTS bolsa_disponibles (
      chat TEXT NOT NULL,
      usuario TEXT NOT NULL,
      nota TEXT DEFAULT '',
      desde INTEGER NOT NULL,
      PRIMARY KEY (chat, usuario)
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS bolsa_changas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chat TEXT NOT NULL,
      patron TEXT NOT NULL,
      empresa INTEGER DEFAULT 0,
      titulo TEXT NOT NULL,
      paga INTEGER NOT NULL,
      mensaje_id TEXT DEFAULT '',
      creada INTEGER NOT NULL,
      vence INTEGER NOT NULL,
      estado TEXT DEFAULT 'abierta',
      tomador TEXT DEFAULT '',
      tomada INTEGER DEFAULT 0
    )
  `);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_bolsa_changas ON bolsa_changas (chat, estado)`);

  // The secret missions (lib/espias.js). espias_agentes: who signed up in each group, in private, and the secret emoji
  // they go by there (one of each per group); usuario is the id the group knows them by, their LID when there is one,
  // and jid their number, when known. espias_misiones: each envelope posted to a group: whose it is (agente, and the
  // emoji it was posted under, which changes once it's revealed), the kind ('palabra', or 'vender'/'comprar' for the
  // hard one), the word, the target by both ids, when it was posted, when its owner opened it (0 until then), its
  // deadline, and estado 'abierta', 'cumplida', 'vencida', 'denunciada' or 'anulada'. espias_denuncias: who has
  // already reported someone for an envelope, one go each.
  db.exec(`
    CREATE TABLE IF NOT EXISTS espias_agentes (
      chat TEXT NOT NULL,
      usuario TEXT NOT NULL,
      jid TEXT DEFAULT '',
      emoji TEXT NOT NULL,
      desde INTEGER NOT NULL,
      PRIMARY KEY (chat, usuario),
      UNIQUE (chat, emoji)
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS espias_misiones (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chat TEXT NOT NULL,
      agente TEXT NOT NULL,
      agente_jid TEXT DEFAULT '',
      emoji TEXT NOT NULL,
      tipo TEXT NOT NULL,
      palabra TEXT DEFAULT '',
      objetivo TEXT NOT NULL,
      objetivo_jid TEXT DEFAULT '',
      premio INTEGER NOT NULL,
      mensaje_id TEXT DEFAULT '',
      publicada INTEGER NOT NULL,
      abierta INTEGER DEFAULT 0,
      vence INTEGER NOT NULL,
      estado TEXT DEFAULT 'abierta'
    )
  `);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_espias_misiones_chat ON espias_misiones (chat, estado)`);
  db.exec(`
    CREATE TABLE IF NOT EXISTS espias_denuncias (
      mision INTEGER NOT NULL,
      denunciante TEXT NOT NULL,
      PRIMARY KEY (mision, denunciante)
    )
  `);

  // The urgent errands (lib/encargos.js). encargos: each errand handed to someone in a group: whose it is (usuario is
  // the id the group knows them by, their LID when there is one, and usuario_jid their number, when known), which one
  // of the bank (clave, "camionero/sobre-a-rivera"), the way they chose (camino, 1-based; 0 until they choose), the
  // betting market that goes with it (mercado, a row of mercados; 0 with the casino off), the message it went out as,
  // its deadline, and estado 'abierto', 'cumplido', 'fallido' or 'anulado'; chance and premio are what it was rolled
  // at and what it paid, once it's over. encargos_aportes: who put coins in to help or to sabotage, one side each.
  // encargos_usos: how many times each errand of the bank has gone out, in any group, for the owner's monthly
  // reminder to renew the worn ones.
  db.exec(`
    CREATE TABLE IF NOT EXISTS encargos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chat TEXT NOT NULL,
      usuario TEXT NOT NULL,
      usuario_jid TEXT DEFAULT '',
      clave TEXT NOT NULL,
      camino INTEGER DEFAULT 0,
      mercado INTEGER DEFAULT 0,
      mensaje_id TEXT DEFAULT '',
      creada INTEGER NOT NULL,
      vence INTEGER NOT NULL,
      estado TEXT DEFAULT 'abierto',
      chance INTEGER DEFAULT 0,
      premio INTEGER DEFAULT 0
    )
  `);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_encargos_chat ON encargos (chat, estado)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_encargos_usuario ON encargos (usuario)`);
  db.exec(`
    CREATE TABLE IF NOT EXISTS encargos_aportes (
      encargo INTEGER NOT NULL,
      usuario TEXT NOT NULL,
      tipo TEXT NOT NULL,
      cantidad INTEGER NOT NULL,
      PRIMARY KEY (encargo, usuario)
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS encargos_usos (
      clave TEXT PRIMARY KEY,
      veces INTEGER NOT NULL DEFAULT 0,
      ultima INTEGER NOT NULL DEFAULT 0
    )
  `);

  // The town of each group (lib/pueblo.js, lib/pueblo-diario.js). pueblos: one per group that switched it on, with
  // its name, the made-up year it was founded (anio) and when it was born in the group (fundado), its numbers from 0 to
  // 100 (prosperidad, seguridad, humor), the municipal tax (impuesto, % of what the companies bill) and when it was
  // last set, the coffers the tax fills (arcas), the intendente when a person is one (their id; '' while the town's
  // own is), the names its characters drew (npcs) and its places (lugares), both JSON, and the last day it lived
  // (dia, "2026-11-26"). pueblo_hechos: what the modules registered that's news, for the Sunday paper, with how much
  // (peso). pueblo_eventos: the events, running ('activo') or over, with the betting market of a championship.
  // pueblo_memoria: what the characters remember of each person (the comisario, his regulars). pueblo_diarios: each
  // Sunday's paper, its headlines in JSON, which Claudia can quote, the whole edition as it went out (datos, JSON) and
  // the last one's front page (imagen, a PNG: the older ones' are let go), for whoever asks for it in private (.eco).
  // pueblo_ilustraciones: the paper's illustrations asked of Gemini each month, against the cap in config.toml.
  db.exec(`
    CREATE TABLE IF NOT EXISTS pueblos (
      chat TEXT PRIMARY KEY,
      nombre TEXT NOT NULL,
      anio INTEGER NOT NULL,
      fundado INTEGER NOT NULL,
      prosperidad REAL NOT NULL DEFAULT 50,
      seguridad REAL NOT NULL DEFAULT 60,
      humor REAL NOT NULL DEFAULT 50,
      impuesto INTEGER NOT NULL DEFAULT 10,
      impuesto_fijado INTEGER DEFAULT 0,
      arcas INTEGER NOT NULL DEFAULT 0,
      intendente TEXT DEFAULT '',
      intendente_desde INTEGER DEFAULT 0,
      npcs TEXT DEFAULT '{}',
      lugares TEXT DEFAULT '{}',
      dia TEXT DEFAULT '',
      inflacion REAL DEFAULT 0,
      bienvenida INTEGER DEFAULT 0
    )
  `);
  // What the bank measures of the town (inflacion, the week's, lib/banco.js), which the prices follow, and when the
  // world was introduced to the group (bienvenida, lib/novedades.js), on databases that already exist.
  const columnasPueblos = db.prepare(`PRAGMA table_info(pueblos)`).all().map((c) => c.name);
  for (const [columna, definicion] of [["inflacion", "REAL DEFAULT 0"], ["bienvenida", "INTEGER DEFAULT 0"]]) {
    if (!columnasPueblos.includes(columna)) db.exec(`ALTER TABLE pueblos ADD COLUMN ${columna} ${definicion}`);
  }
  // The elections (lib/elecciones.js): how many terms in a row the intendente has served (mandatos; reelection is
  // allowed once in a row) and who was removed by a juicio político and can't run in the next one (inhabilitado). An
  // intendente from before the elections (the político of the highest level, back then) stays until the first one,
  // and counts as having served one term.
  if (!columnasPueblos.includes("mandatos")) {
    db.exec(`ALTER TABLE pueblos ADD COLUMN mandatos INTEGER DEFAULT 0`);
    db.exec(`UPDATE pueblos SET mandatos = 1 WHERE intendente != ''`);
  }
  if (!columnasPueblos.includes("inhabilitado")) db.exec(`ALTER TABLE pueblos ADD COLUMN inhabilitado TEXT DEFAULT ''`);
  db.exec(`
    CREATE TABLE IF NOT EXISTS pueblo_hechos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chat TEXT NOT NULL,
      tipo TEXT NOT NULL,
      usuario TEXT DEFAULT '',
      datos TEXT DEFAULT '{}',
      peso INTEGER DEFAULT 0,
      fecha INTEGER NOT NULL
    )
  `);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_pueblo_hechos ON pueblo_hechos (chat, fecha)`);
  db.exec(`
    CREATE TABLE IF NOT EXISTS pueblo_eventos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chat TEXT NOT NULL,
      clave TEXT NOT NULL,
      desde INTEGER NOT NULL,
      hasta INTEGER NOT NULL,
      mercado INTEGER DEFAULT 0,
      estado TEXT DEFAULT 'activo'
    )
  `);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_pueblo_eventos ON pueblo_eventos (chat, estado)`);
  db.exec(`
    CREATE TABLE IF NOT EXISTS pueblo_memoria (
      chat TEXT NOT NULL,
      npc TEXT NOT NULL,
      usuario TEXT NOT NULL,
      motivo TEXT DEFAULT '',
      veces INTEGER NOT NULL DEFAULT 0,
      ultima INTEGER DEFAULT 0,
      PRIMARY KEY (chat, npc, usuario)
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS pueblo_diarios (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chat TEXT NOT NULL,
      semana TEXT NOT NULL,
      numero INTEGER NOT NULL,
      titulares TEXT NOT NULL,
      fecha INTEGER NOT NULL,
      ilustrada INTEGER DEFAULT 0,
      datos TEXT DEFAULT '',
      imagen BLOB,
      UNIQUE (chat, semana)
    )
  `);
  // The edition as it went out and its front page (.eco in private), on databases that already exist.
  const columnasDiarios = db.prepare(`PRAGMA table_info(pueblo_diarios)`).all().map((c) => c.name);
  for (const [columna, definicion] of [["datos", "TEXT DEFAULT ''"], ["imagen", "BLOB"]]) {
    if (!columnasDiarios.includes(columna)) db.exec(`ALTER TABLE pueblo_diarios ADD COLUMN ${columna} ${definicion}`);
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS pueblo_ilustraciones (
      mes TEXT PRIMARY KEY,
      usadas INTEGER NOT NULL DEFAULT 0
    )
  `);

  // The town's elections (lib/elecciones.js). elecciones: one a month per town (mes, "2026-12"), with when it was
  // announced, when signing up closes and when voting does, estado 'campana', 'votacion', 'cerrada' or 'anulada' (the
  // town went to sleep), and once counted the winner ('' for the town's own) and the count (resultado, JSON).
  // elecciones_candidatos: who runs, their number on the ballot, their slogan, their votes (a tally: the ballot box
  // keeps who voted, never for whom) and estado 'activo', 'baja' (stood down) or 'descalificado' (a bribe came out).
  // elecciones_votos: who voted in each one, without what. elecciones_promesas: the bribes (.prometer), the money held
  // until the count: 'pendiente', 'pagada', 'devuelta' or 'decomisada'. elecciones_juicios: the juicios políticos
  // against an intendente, with the signatures they need and until when; elecciones_firmas: who signed.
  db.exec(`
    CREATE TABLE IF NOT EXISTS elecciones (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chat TEXT NOT NULL,
      mes TEXT NOT NULL,
      anuncio INTEGER NOT NULL,
      cierra_inscripcion INTEGER NOT NULL,
      cierra_votacion INTEGER NOT NULL,
      estado TEXT NOT NULL DEFAULT 'campana',
      ganador TEXT DEFAULT '',
      resultado TEXT DEFAULT '{}',
      cerrada INTEGER DEFAULT 0,
      UNIQUE (chat, mes)
    )
  `);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_elecciones_estado ON elecciones (chat, estado)`);
  db.exec(`
    CREATE TABLE IF NOT EXISTS elecciones_candidatos (
      eleccion INTEGER NOT NULL,
      usuario TEXT NOT NULL,
      numero INTEGER NOT NULL,
      frase TEXT DEFAULT '',
      votos INTEGER NOT NULL DEFAULT 0,
      estado TEXT NOT NULL DEFAULT 'activo',
      desde INTEGER NOT NULL,
      PRIMARY KEY (eleccion, usuario)
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS elecciones_votos (
      eleccion INTEGER NOT NULL,
      votante TEXT NOT NULL,
      fecha INTEGER NOT NULL,
      PRIMARY KEY (eleccion, votante)
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS elecciones_promesas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      eleccion INTEGER NOT NULL,
      chat TEXT NOT NULL,
      candidato TEXT NOT NULL,
      votante TEXT NOT NULL,
      monto INTEGER NOT NULL,
      fecha INTEGER NOT NULL,
      estado TEXT NOT NULL DEFAULT 'pendiente',
      UNIQUE (eleccion, candidato, votante)
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS elecciones_juicios (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chat TEXT NOT NULL,
      intendente TEXT NOT NULL,
      desde INTEGER NOT NULL,
      hasta INTEGER NOT NULL,
      necesarias INTEGER NOT NULL,
      estado TEXT NOT NULL DEFAULT 'abierto'
    )
  `);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_elecciones_juicios ON elecciones_juicios (chat, estado)`);
  db.exec(`
    CREATE TABLE IF NOT EXISTS elecciones_firmas (
      juicio INTEGER NOT NULL,
      usuario TEXT NOT NULL,
      fecha INTEGER NOT NULL,
      PRIMARY KEY (juicio, usuario)
    )
  `);

  // Services between players (lib/servicios.js). servicios: each deal, with who needs it (cliente), the kind of need
  // (tipo, "bien" or "herido") and what it's about (ref, JSON: the company and the good), the options offered
  // (opciones, JSON), who was picked (proveedor; '' for the town's own) and their price, estado 'opciones', 'esperando'
  // (a price), 'precio' (one given), 'hecho', 'vencido' or 'anulado', whether it went well (resultado) and when.
  // servicios_resenas: the stars each job got. pueblo_heridos: who got hurt in an errand and isn't seen to yet.
  db.exec(`
    CREATE TABLE IF NOT EXISTS servicios (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chat TEXT NOT NULL,
      cliente TEXT NOT NULL,
      tipo TEXT NOT NULL,
      ref TEXT DEFAULT '{}',
      opciones TEXT DEFAULT '[]',
      estado TEXT DEFAULT 'opciones',
      proveedor TEXT DEFAULT '',
      precio INTEGER DEFAULT 0,
      resultado INTEGER DEFAULT 0,
      vence INTEGER NOT NULL,
      creado INTEGER NOT NULL,
      hecho INTEGER DEFAULT 0
    )
  `);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_servicios_chat ON servicios (chat, estado)`);
  db.exec(`
    CREATE TABLE IF NOT EXISTS servicios_resenas (
      servicio INTEGER PRIMARY KEY,
      chat TEXT NOT NULL,
      proveedor TEXT NOT NULL,
      cliente TEXT NOT NULL,
      estrellas INTEGER NOT NULL,
      fecha INTEGER NOT NULL
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS pueblo_heridos (
      chat TEXT NOT NULL,
      usuario TEXT NOT NULL,
      desde INTEGER NOT NULL,
      PRIMARY KEY (chat, usuario)
    )
  `);

  // The status the shop sells (lib/tienda.js); the rest of it (the signature reaction, the grand entrance, the lawyer,
  // the bodyguard, the house, the car and the pet) lives in inventario. tienda_avisos: the paid notices and gossip for
  // the town's Sunday paper, 'pendiente' until the edition that prints them ('publicado'), 'vetado' by an admin, or
  // 'devuelto' when the paper was switched off (.eco off).
  // tienda_estatuas: who put up the statue in the plaza, for how much, and when it was knocked down (derribada, 0 while
  // it stands). tienda_pistas: the informant's tip each person got for an envelope of the secret missions.
  db.exec(`
    CREATE TABLE IF NOT EXISTS tienda_avisos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chat TEXT NOT NULL,
      usuario TEXT NOT NULL,
      tipo TEXT NOT NULL,
      texto TEXT NOT NULL,
      precio INTEGER NOT NULL DEFAULT 0,
      fecha INTEGER NOT NULL,
      estado TEXT NOT NULL DEFAULT 'pendiente',
      edicion INTEGER DEFAULT 0
    )
  `);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_tienda_avisos_chat ON tienda_avisos (chat, estado)`);
  db.exec(`
    CREATE TABLE IF NOT EXISTS tienda_estatuas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chat TEXT NOT NULL,
      usuario TEXT NOT NULL,
      monto INTEGER NOT NULL,
      fecha INTEGER NOT NULL,
      derribada INTEGER DEFAULT 0
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS tienda_pistas (
      mision INTEGER NOT NULL,
      usuario TEXT NOT NULL,
      pista TEXT NOT NULL,
      fecha INTEGER NOT NULL,
      PRIMARY KEY (mision, usuario)
    )
  `);

  // The Banco Central of each town (lib/banco.js). banco: the reference rate (tasa, a yearly %), the last one told to
  // the group, the week's inflation as last measured (NULL until there are days enough) and the one the town is used
  // to (esperada, NULL until there are weeks enough), the day the rate last moved,
  // the intendente's pressure (presion, signed points, until presion_hasta; ultima_presion, when it was last asked
  // for), the market's backlash (until rebote_hasta), and what the bank has lent, collected, paid in deposit interest
  // and written off since it opened. banco_historia: the money in the street each day, which inflation is measured
  // from. banco_depositos: the fixed-term deposits, each with the rate it was taken at and the interest it pays; estado
  // 'abierto', 'cobrado', 'roto' (taken out early, with no interest) or 'embargado'.
  // banco_prestamos: every loan, the bank's (acreedor '') and the ones between people: what was lent (monto), what is
  // paid back in all (total), what's left (saldo) and how much of it is overdue (vencido), the instalment and how many
  // there are, the misses in a row (fallas), whether it ever missed (manchado), whether a good was seized for it
  // (embargado), the surcharges it took, where the instalments come from ('bolsillo' or 'caja'), the rate, when the
  // next payment is due (for an offer, when it lapses), and estado 'oferta', 'activo', 'pagado' or 'incobrable'.
  // banco_clientes: each one's standing in the clearing ('al_dia', 'atrasado' or 'moroso'), until when the stain lasts
  // (0 while there's something overdue) and the loans paid with no miss. banco_remates: a seized good up for auction:
  // whose it was, for which loan, where it comes from (origen 'empresa' or 'tienda'), which good (clave) and its data
  // (ref, JSON), what it's worth and its floor price, when it closes, and who took it for how much; estado 'abierto',
  // 'vendido' or 'chatarra'. banco_pujas: each one's best bid in an auction.
  db.exec(`
    CREATE TABLE IF NOT EXISTS banco (
      chat TEXT PRIMARY KEY,
      tasa REAL NOT NULL,
      tasa_anunciada REAL NOT NULL,
      inflacion REAL,
      esperada REAL,
      dia TEXT DEFAULT '',
      presion INTEGER DEFAULT 0,
      presion_hasta INTEGER DEFAULT 0,
      ultima_presion INTEGER DEFAULT 0,
      rebote_hasta INTEGER DEFAULT 0,
      prestado INTEGER DEFAULT 0,
      cobrado INTEGER DEFAULT 0,
      intereses INTEGER DEFAULT 0,
      incobrable INTEGER DEFAULT 0
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS banco_historia (
      chat TEXT NOT NULL,
      dia TEXT NOT NULL,
      fecha INTEGER NOT NULL,
      circulante INTEGER NOT NULL,
      personas INTEGER NOT NULL,
      tasa REAL NOT NULL,
      PRIMARY KEY (chat, dia)
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS banco_depositos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chat TEXT NOT NULL,
      usuario TEXT NOT NULL,
      monto INTEGER NOT NULL,
      tna REAL NOT NULL,
      dias INTEGER NOT NULL,
      interes INTEGER NOT NULL,
      creado INTEGER NOT NULL,
      vence INTEGER NOT NULL,
      estado TEXT DEFAULT 'abierto'
    )
  `);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_banco_depositos ON banco_depositos (chat, estado)`);
  db.exec(`
    CREATE TABLE IF NOT EXISTS banco_prestamos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chat TEXT NOT NULL,
      deudor TEXT NOT NULL,
      acreedor TEXT DEFAULT '',
      monto INTEGER NOT NULL,
      total INTEGER NOT NULL,
      saldo INTEGER NOT NULL,
      vencido INTEGER DEFAULT 0,
      cuota INTEGER NOT NULL,
      cuotas INTEGER NOT NULL,
      fallas INTEGER DEFAULT 0,
      manchado INTEGER DEFAULT 0,
      embargado INTEGER DEFAULT 0,
      recargos INTEGER DEFAULT 0,
      destino TEXT DEFAULT 'bolsillo',
      tna REAL DEFAULT 0,
      dias INTEGER DEFAULT 0,
      proxima INTEGER DEFAULT 0,
      creado INTEGER NOT NULL,
      estado TEXT DEFAULT 'activo'
    )
  `);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_banco_prestamos ON banco_prestamos (chat, estado)`);
  db.exec(`
    CREATE TABLE IF NOT EXISTS banco_clientes (
      chat TEXT NOT NULL,
      usuario TEXT NOT NULL,
      estado TEXT DEFAULT 'al_dia',
      hasta INTEGER DEFAULT 0,
      limpios INTEGER DEFAULT 0,
      PRIMARY KEY (chat, usuario)
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS banco_remates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chat TEXT NOT NULL,
      prestamo INTEGER NOT NULL,
      deudor TEXT NOT NULL,
      origen TEXT NOT NULL,
      clave TEXT NOT NULL,
      ref TEXT DEFAULT '{}',
      nombre TEXT NOT NULL,
      valor INTEGER NOT NULL,
      base INTEGER NOT NULL,
      cierra INTEGER NOT NULL,
      comprador TEXT DEFAULT '',
      precio INTEGER DEFAULT 0,
      estado TEXT DEFAULT 'abierto'
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS banco_pujas (
      remate INTEGER NOT NULL,
      usuario TEXT NOT NULL,
      monto INTEGER NOT NULL,
      fecha INTEGER NOT NULL,
      PRIMARY KEY (remate, usuario)
    )
  `);

  // The news a big update brings, told once to each group that is a town (lib/novedades.js): which ones it was told.
  db.exec(`
    CREATE TABLE IF NOT EXISTS novedades_vistas (
      chat TEXT NOT NULL,
      clave TEXT NOT NULL,
      fecha INTEGER NOT NULL,
      PRIMARY KEY (chat, clave)
    )
  `);

  // Pending work: things the bot has to do later (for now, retrying failed downloads)
  db.exec(`
    CREATE TABLE IF NOT EXISTS pendientes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chat TEXT NOT NULL,
      usuario TEXT NOT NULL,
      tipo TEXT NOT NULL,
      datos TEXT NOT NULL,
      ejecutar_en INTEGER NOT NULL,
      estado TEXT DEFAULT "pendiente",
      creado INTEGER NOT NULL,
      intentos INTEGER DEFAULT 0
    )
  `);
  // Migration: failed attempts, for pending tables that already exist (lib/pendientes.js retries a few times).
  if (!db.prepare(`PRAGMA table_info(pendientes)`).all().some((c) => c.name === "intentos")) {
    db.exec(`ALTER TABLE pendientes ADD COLUMN intentos INTEGER DEFAULT 0`);
    console.log("🟢 Migración: columna 'intentos' agregada a pendientes");
  }

  db.exec(`CREATE INDEX IF NOT EXISTS idx_pendientes_estado ON pendientes (estado, ejecutar_en)`);

  // Weekly lottery: tickets bought per person and week
  db.exec(`
    CREATE TABLE IF NOT EXISTS loteria_boletos (
      chat TEXT NOT NULL,
      semana TEXT NOT NULL,
      usuario TEXT NOT NULL,
      cantidad INTEGER DEFAULT 0,
      fecha INTEGER NOT NULL,
      PRIMARY KEY (chat, semana, usuario)
    )
  `);

  // Betting markets on real events (opened by an admin) and each person's bets
  db.exec(`
    CREATE TABLE IF NOT EXISTS mercados (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chat TEXT NOT NULL,
      titulo TEXT NOT NULL,
      opciones TEXT NOT NULL,
      cierra_en INTEGER NOT NULL,
      estado TEXT DEFAULT "abierto",
      ganadora INTEGER,
      creado_por TEXT NOT NULL,
      creado INTEGER NOT NULL,
      partido INTEGER,
      tipo TEXT,
      avisado INTEGER DEFAULT 0,
      recordado INTEGER DEFAULT 0
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS apuestas_mercado (
      mercado_id INTEGER NOT NULL,
      usuario TEXT NOT NULL,
      opcion INTEGER NOT NULL,
      cantidad INTEGER NOT NULL,
      fecha INTEGER NOT NULL,
      PRIMARY KEY (mercado_id, usuario)
    )
  `);
  // Each card belongs to one market. Replies still find it after a restart, without trusting the quoted text.
  db.exec(`
    CREATE TABLE IF NOT EXISTS mensajes_mercado (
      chat TEXT NOT NULL,
      mensaje_id TEXT NOT NULL,
      mercado_id INTEGER NOT NULL,
      PRIMARY KEY (chat, mensaje_id)
    )
  `);
  // A market on a match the bot follows (lib/partidos.js): which one (partido), what it's about ("90": the result at
  // 90 minutes, "pasa": who goes through) and whether the admins were told the bot has no result for it (avisado).
  // The bot resolves those on its own; the rest, an admin with .resolver. And of any market, whether its last call
  // before the bets close went out (recordado, lib/ultimo-llamado.js). Added here to the databases from before.
  const columnasMercados = db.prepare(`PRAGMA table_info(mercados)`).all().map((c) => c.name);
  for (const [columna, definicion] of [["partido", "INTEGER"], ["tipo", "TEXT"], ["avisado", "INTEGER DEFAULT 0"], ["recordado", "INTEGER DEFAULT 0"]]) {
    if (!columnasMercados.includes(columna)) {
      db.exec(`ALTER TABLE mercados ADD COLUMN ${columna} ${definicion}`);
      console.log(`🟢 Migración: columna '${columna}' agregada a la tabla mercados`);
    }
  }
  // The matches the bot follows, as the results source gives them (lib/partidos.js, lib/espn.js): the competitions it
  // looks at, from yesterday to a week ahead. Global: they're the same for every group. id is the number .partidos
  // shows; clave, the source's own ("espn:401933238"). vuelta: 1 or 2 in a two-legged tie, 0 otherwise. resultado:
  // what's known of how it ended, as JSON.
  db.exec(`
    CREATE TABLE IF NOT EXISTS partidos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clave TEXT NOT NULL UNIQUE,
      competencia TEXT NOT NULL,
      fase TEXT DEFAULT "",
      vuelta INTEGER DEFAULT 0,
      local TEXT NOT NULL,
      visitante TEXT NOT NULL,
      local_id TEXT NOT NULL,
      visitante_id TEXT NOT NULL,
      inicio INTEGER NOT NULL,
      estado TEXT NOT NULL,
      detalle TEXT DEFAULT "",
      resultado TEXT DEFAULT "",
      actualizado INTEGER NOT NULL
    )
  `);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_partidos_inicio ON partidos (inicio)`);

  // Birthdays: day, month and year per person and group (Claudia says happy birthday in the group they signed up in,
  // and how many they turn)
  db.exec(`
    CREATE TABLE IF NOT EXISTS cumpleanos (
      chat TEXT NOT NULL,
      usuario TEXT NOT NULL,
      dia INTEGER NOT NULL,
      mes INTEGER NOT NULL,
      fecha INTEGER NOT NULL,
      anio INTEGER,
      PRIMARY KEY (chat, usuario)
    )
  `);
  // Migration: the year, on birthday tables that already exist. .cumple asks for it now; the ones noted before have
  // none (null), and they're still greeted, without saying how many they turn, until they note it again with it.
  if (!db.prepare(`PRAGMA table_info(cumpleanos)`).all().some((c) => c.name === "anio")) {
    db.exec(`ALTER TABLE cumpleanos ADD COLUMN anio INTEGER`);
    console.log("🟢 Migración: columna 'anio' agregada a cumpleanos");
  }

  // Activity: messages per person and day (daily streak and recap), streaks, and each group's daily question
  db.exec(`
    CREATE TABLE IF NOT EXISTS actividad_diaria (
      chat TEXT NOT NULL,
      usuario TEXT NOT NULL,
      fecha TEXT NOT NULL,
      mensajes INTEGER DEFAULT 0,
      PRIMARY KEY (chat, usuario, fecha)
    )
  `);
  // Group activity by hour: how much the group talks and when. Unlike actividad_diaria, which only counts
  // conversation per person for the streak, this counts every message people send —commands, stickers, one-word
  // replies— because "how many messages were there yesterday" means all of them. 24 rows per day and group.
  db.exec(`
    CREATE TABLE IF NOT EXISTS actividad_horaria (
      chat TEXT NOT NULL,
      fecha TEXT NOT NULL,
      hora INTEGER NOT NULL,
      mensajes INTEGER DEFAULT 0,
      PRIMARY KEY (chat, fecha, hora)
    )
  `);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_actividad_horaria_fecha ON actividad_horaria (fecha)`); // so .podar doesn't scan the whole table
  // What the AI costs (lib/consumo-ia.js, .consumo): every answer Gemini or the backup provider gives comes with the
  // tokens it took, added up here by day, provider and model. sin_cuota counts the times a model said it had none left.
  db.exec(`
    CREATE TABLE IF NOT EXISTS consumo_ia (
      fecha TEXT NOT NULL,
      proveedor TEXT NOT NULL,
      modelo TEXT NOT NULL,
      llamadas INTEGER DEFAULT 0,
      entrada INTEGER DEFAULT 0,
      salida INTEGER DEFAULT 0,
      pensado INTEGER DEFAULT 0,
      cacheada INTEGER DEFAULT 0,
      sin_cuota INTEGER DEFAULT 0,
      PRIMARY KEY (fecha, proveedor, modelo)
    )
  `);
  // What the bot itself sends (lib/envios.js), by chat, day, hour and kind. Private chats share a single "privado" row.
  db.exec(`
    CREATE TABLE IF NOT EXISTS envios_bot (
      chat TEXT NOT NULL,
      fecha TEXT NOT NULL,
      hora INTEGER NOT NULL,
      tipo TEXT NOT NULL,
      mensajes INTEGER DEFAULT 0,
      PRIMARY KEY (chat, fecha, hora, tipo)
    )
  `);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_envios_bot_fecha ON envios_bot (fecha)`);
  // Each stretch connected to WhatsApp, stretched every minute while it lasts, with how it ended, and the times WhatsApp
  // turned the bot down: what .salud is made of (lib/salud.js).
  db.exec(`CREATE TABLE IF NOT EXISTS conexion_tramos (id INTEGER PRIMARY KEY AUTOINCREMENT, desde INTEGER NOT NULL, hasta INTEGER NOT NULL, fin TEXT DEFAULT '')`);
  db.exec(`CREATE TABLE IF NOT EXISTS conexion_rechazos (cuando INTEGER NOT NULL, codigo INTEGER NOT NULL)`);
  // The commands people use (lib/usos.js), by chat, day and command as typed: what the menu's "lo más usado" and .usos
  // are built from. Private chats share a single "privado" row, like envios_bot.
  db.exec(`
    CREATE TABLE IF NOT EXISTS usos_comandos (
      chat TEXT NOT NULL,
      fecha TEXT NOT NULL,
      comando TEXT NOT NULL,
      usos INTEGER DEFAULT 0,
      PRIMARY KEY (chat, fecha, comando)
    )
  `);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_usos_comandos_fecha ON usos_comandos (fecha)`);
  db.exec(`
    CREATE TABLE IF NOT EXISTS rachas (
      chat TEXT NOT NULL,
      usuario TEXT NOT NULL,
      dias INTEGER DEFAULT 0,
      ultimoDia TEXT,
      mejor INTEGER DEFAULT 0,
      PRIMARY KEY (chat, usuario)
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS preguntas_dia (
      chat TEXT NOT NULL,
      fecha TEXT NOT NULL,
      pregunta TEXT NOT NULL,
      messageId TEXT,
      PRIMARY KEY (chat, fecha)
    )
  `);

  // The trivia (lib/trivia.js): the latest questions asked in each group, so they aren't repeated, and the AI's ration
  // of the day, how many it wrote and when the last one. In memory, an update (which restarts main.js) forgot them: a
  // group could get again the questions it had just answered, and the AI's ones of the day started over.
  db.exec(`
    CREATE TABLE IF NOT EXISTS trivia_hechas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chat TEXT NOT NULL,
      pregunta TEXT NOT NULL
    )
  `);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_trivia_hechas_chat ON trivia_hechas (chat, id)`);
  db.exec(`
    CREATE TABLE IF NOT EXISTS trivia_ia (
      chat TEXT PRIMARY KEY,
      dia TEXT NOT NULL,
      usadas INTEGER NOT NULL,
      ultima INTEGER NOT NULL
    )
  `);
  // And what each person answered in a group's trivias (.toptrivia, lib/top-trivia.js), a row per person and day: how
  // many, and how many right. By day, so a month's ranking and the whole one are both a sum of it.
  db.exec(`
    CREATE TABLE IF NOT EXISTS trivia_diaria (
      chat TEXT NOT NULL,
      usuario TEXT NOT NULL,
      fecha TEXT NOT NULL,
      respuestas INTEGER NOT NULL DEFAULT 0,
      aciertos INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (chat, usuario, fecha)
    )
  `);
  // The riddles (lib/acertijos.js): the latest ones asked in each group, by their question, so they aren't repeated. In
  // memory, every update forgot them; and kept by their place in the bank, a riddle added or taken out with an update
  // would have moved them onto others.
  db.exec(`
    CREATE TABLE IF NOT EXISTS acertijos_hechos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chat TEXT NOT NULL,
      pregunta TEXT NOT NULL
    )
  `);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_acertijos_hechos_chat ON acertijos_hechos (chat, id)`);
  // The owner's notices (lib/avisos.js): when each kind last went out, for its throttle. In memory, an update forgot
  // it, and a notice held back for six hours could come again right after one.
  db.exec(`CREATE TABLE IF NOT EXISTS avisos_owner (clave TEXT PRIMARY KEY, ultimo INTEGER NOT NULL)`);
  // The bot's WhatsApp channel as the owner chose it with .setcanal <link> (lib/canal.js): one row at most, with its
  // link, the id and name WhatsApp gave for it then, and since when; .rmcanal deletes it. Without it, config.toml's
  // [canal] is the bot's.
  db.exec(`CREATE TABLE IF NOT EXISTS canal_bot (id INTEGER PRIMARY KEY CHECK (id = 1), enlace TEXT NOT NULL, jid TEXT NOT NULL, nombre TEXT NOT NULL, desde INTEGER NOT NULL)`);
  // What shows on top of what goes out as forwarded from that channel in place of its name, as the owner wrote it with
  // .setcanaltag <text> by private (lib/canal.js), for the groups that didn't choose their own (chats.canalEtiqueta):
  // one row at most, apart from the channel, so it holds through .setcanal and .rmcanal; .setcanaltag alone by private
  // deletes it, and the channel's name is back.
  db.exec(`CREATE TABLE IF NOT EXISTS canal_etiqueta (id INTEGER PRIMARY KEY CHECK (id = 1), texto TEXT NOT NULL)`);
  // The quick rounds' cap (lib/tope-juegos.js): when each person started each of their rounds in a group, the ones
  // still inside its window, and until when they were told they're resting. In memory, every restart forgave
  // everyone: on a day the bot restarted twice, the flags trivia went on as if there were no cap.
  db.exec(`CREATE TABLE IF NOT EXISTS tope_rondas (chat TEXT NOT NULL, persona TEXT NOT NULL, momento INTEGER NOT NULL)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_tope_rondas ON tope_rondas (chat, persona, momento)`);
  db.exec(`CREATE TABLE IF NOT EXISTS tope_avisos (chat TEXT NOT NULL, persona TEXT NOT NULL, hasta INTEGER NOT NULL, PRIMARY KEY (chat, persona))`);
  // The hive's apps (lib/colmena-apps.js): commands the bot runs on the hive's server instead of in its own code.
  // colmena_apps: the ones this install's owner approved, each with the server that offered it (an approval is for
  // that hive's app, and says nothing of another hive's with the same name) and its commands as they were when it was
  // approved, as JSON: a command the app got later doesn't run until the owner approves again.
  // colmena_apps_grupos: the groups where an admin switched one on. Off wherever nobody did.
  // An install in several hives keeps the apps of all of them here. An app's id is one hive's alone among the approved
  // ones (lib/colmena-apps.js turns down another hive's with the same id), which is why the id is the key by itself.
  db.exec(`
    CREATE TABLE IF NOT EXISTS colmena_apps (
      app TEXT PRIMARY KEY,
      servidor TEXT NOT NULL,
      nombre TEXT NOT NULL,
      descripcion TEXT NOT NULL DEFAULT '',
      comandos TEXT NOT NULL,
      aprobada INTEGER NOT NULL
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS colmena_apps_grupos (
      chat TEXT NOT NULL,
      app TEXT NOT NULL,
      desde INTEGER NOT NULL,
      PRIMARY KEY (chat, app)
    )
  `);
  // The resends the bot couldn't make (lib/reenvios.js), by day: someone couldn't read one of its messages and asked
  // for it again when Baileys no longer had it to send. Only how many, neither which message nor who asked: all of them
  // (mensajes), by why it was missing, one column each (causaDe in lib/reenvios.js), and by what asked for it, two each
  // (quienPide there): the ones it asked for (de_telefono, de_vinculado, de_propio) and how many of them asked that day
  // (telefonos, vinculados, propios). It's born with the row of the day it's made, at 0: that's since when they're
  // counted, which .estado says while it's been less than the week it adds up.
  const habiaReenvios = db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'reenvios_perdidos'`).get();
  db.exec(`
    CREATE TABLE IF NOT EXISTS reenvios_perdidos (
      fecha TEXT PRIMARY KEY,
      mensajes INTEGER NOT NULL DEFAULT 0,
      antes_de_arrancar INTEGER NOT NULL DEFAULT 0,
      tarde INTEGER NOT NULL DEFAULT 0,
      reciente INTEGER NOT NULL DEFAULT 0,
      de_telefono INTEGER NOT NULL DEFAULT 0,
      de_vinculado INTEGER NOT NULL DEFAULT 0,
      de_propio INTEGER NOT NULL DEFAULT 0,
      telefonos INTEGER NOT NULL DEFAULT 0,
      vinculados INTEGER NOT NULL DEFAULT 0,
      propios INTEGER NOT NULL DEFAULT 0
    )
  `);
  // Migration: why each one was missing, on the table from before it was told (2026-11-20), and what asked for it, on
  // the one from before that was (2026-11-23). What it had counted stays, with no why or with nothing said of who:
  // .estado shows those apart.
  const columnasReenvios = db.prepare(`PRAGMA table_info(reenvios_perdidos)`).all().map((c) => c.name);
  for (const columna of ["antes_de_arrancar", "tarde", "reciente", "de_telefono", "de_vinculado", "de_propio", "telefonos", "vinculados", "propios"]) {
    if (!columnasReenvios.includes(columna)) {
      db.exec(`ALTER TABLE reenvios_perdidos ADD COLUMN ${columna} INTEGER NOT NULL DEFAULT 0`);
      console.log(`🟢 Migración: columna '${columna}' agregada a reenvios_perdidos`);
    }
  }
  if (!habiaReenvios) {
    const hoy = new Date();
    const dos = (n) => String(n).padStart(2, "0");
    db.prepare(`INSERT INTO reenvios_perdidos (fecha, mensajes) VALUES (?, 0)`).run(`${hoy.getFullYear()}-${dos(hoy.getMonth() + 1)}-${dos(hoy.getDate())}`);
  }

  // Group memory: facts and inside jokes the group tells Claudia to remember with .recordá que
  db.exec(`
    CREATE TABLE IF NOT EXISTS memoria_grupo (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chat TEXT NOT NULL,
      texto TEXT NOT NULL,
      autor TEXT NOT NULL,
      fecha INTEGER NOT NULL
    )
  `);

  // Claudia's initiative (lib/iniciativa.js): per group, how far she has read, when she glances next, whether she was
  // told to be quiet, and the day's counters. intervenciones is what she said or did in a group: her replies when
  // named ("charla"), the times she was named and reacted instead ("reaccion-charla") or let it go by ("silencio",
  // plugins/_auto-ia.js), and what she did on her own (reactions, quoted replies, comments), with whether anyone
  // answered.
  db.exec(`
    CREATE TABLE IF NOT EXISTS iniciativa_estado (
      chat TEXT PRIMARY KEY,
      ultimoVistazo INTEGER DEFAULT 0,
      proximoVistazo INTEGER DEFAULT 0,
      motivoProximo TEXT DEFAULT "",
      silencioHasta INTEGER DEFAULT 0,
      silencioMotivo TEXT DEFAULT "",
      dia TEXT DEFAULT "",
      vistazos INTEGER DEFAULT 0,
      llamadas INTEGER DEFAULT 0
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS intervenciones (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chat TEXT NOT NULL,
      fecha INTEGER NOT NULL,
      tipo TEXT NOT NULL,
      mensajeId TEXT,
      objetivoId TEXT,
      objetivoUsuario TEXT,
      texto TEXT DEFAULT "",
      motivo TEXT DEFAULT "",
      respondida INTEGER DEFAULT 0,
      reaccionada INTEGER DEFAULT 0
    )
  `);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_intervenciones_chat_fecha ON intervenciones (chat, fecha)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_intervenciones_mensaje ON intervenciones (chat, mensajeId)`);

  // Per-group bot roles (.adminbot / .moderador): a person holds at most one role per group
  db.exec(`
    CREATE TABLE IF NOT EXISTS roles_grupo (
      chat TEXT NOT NULL,
      usuario TEXT NOT NULL,
      rol TEXT NOT NULL,
      dadoPor TEXT DEFAULT "",
      fecha INTEGER NOT NULL,
      PRIMARY KEY (chat, usuario)
    )
  `);

  // Each person's record in a group (.antecedentes): every warning .adv gave, with its reason, who gave it and when;
  // who took it away with .unwarn and when; and whether it was the one that got them removed (expulso). The count that
  // removes them stays in users.inGroup (warn): this tells what happened. With a type (tipo), for other sanctions to
  // come in without another migration.
  db.exec(`
    CREATE TABLE IF NOT EXISTS antecedentes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chat TEXT NOT NULL,
      usuario TEXT NOT NULL,
      tipo TEXT NOT NULL,
      motivo TEXT DEFAULT "",
      dadoPor TEXT DEFAULT "",
      fecha INTEGER NOT NULL,
      quitadaPor TEXT,
      quitadaEn INTEGER,
      expulso INTEGER DEFAULT 0
    )
  `);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_antecedentes_persona ON antecedentes (chat, usuario, id)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_antecedentes_usuario ON antecedentes (usuario)`);

  // Marketplace: posts (#vendo / #compro) numbered per group, keyword alerts and ratings between people
  db.exec(`
    CREATE TABLE IF NOT EXISTS publicaciones (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chat TEXT NOT NULL,
      numero INTEGER NOT NULL,
      usuario TEXT NOT NULL,
      tipo TEXT NOT NULL,
      texto TEXT NOT NULL,
      precio TEXT DEFAULT "",
      messageId TEXT,
      mensajeBot TEXT,
      estado TEXT DEFAULT "activa",
      creada INTEGER NOT NULL,
      actualizada INTEGER NOT NULL,
      aviso INTEGER DEFAULT 0,
      mensajeAviso TEXT,
      motivo TEXT,
      UNIQUE (chat, numero)
    )
  `);
  // messageId is the person's message (the photo, or the one carrying #vendo) and mensajeBot the confirmation:
  // quoting either one identifies the post, with no need to remember its number.
  if (!db.prepare(`PRAGMA table_info(publicaciones)`).all().some((c) => c.name === "mensajeBot")) {
    db.exec(`ALTER TABLE publicaciones ADD COLUMN mensajeBot TEXT`);
    console.log("🟢 Migración: columna 'mensajeBot' agregada a publicaciones");
  }
  // mensajeAviso is the bot's last message about the post's life: the "¿sigue en pie?" or the take-down for lack of an
  // answer, each of which may name several posts. Replying to it with one word ("sigue") is about the ones it names.
  if (!db.prepare(`PRAGMA table_info(publicaciones)`).all().some((c) => c.name === "mensajeAviso")) {
    db.exec(`ALTER TABLE publicaciones ADD COLUMN mensajeAviso TEXT`);
    console.log("🟢 Migración: columna 'mensajeAviso' agregada a publicaciones");
  }
  // motivo is why a moderator took the post down (estado 'retirada'), as they gave it: its author is told then, and
  // again when they try to bring it back.
  if (!db.prepare(`PRAGMA table_info(publicaciones)`).all().some((c) => c.name === "motivo")) {
    db.exec(`ALTER TABLE publicaciones ADD COLUMN motivo TEXT`);
    console.log("🟢 Migración: columna 'motivo' agregada a publicaciones");
  }
  db.exec(`CREATE INDEX IF NOT EXISTS idx_publicaciones_chat_estado ON publicaciones (chat, estado)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_publicaciones_mensajes ON publicaciones (chat, messageId, mensajeBot)`);
  db.exec(`
    CREATE TABLE IF NOT EXISTS alertas_compraventa (
      chat TEXT NOT NULL,
      usuario TEXT NOT NULL,
      palabra TEXT NOT NULL,
      creada INTEGER NOT NULL,
      PRIMARY KEY (chat, usuario, palabra)
    )
  `);
  // Each one's tags in a group (.tag, lib/tags.js): "tag" is what it's found by, "nombre" how it's
  // shown.
  db.exec(`
    CREATE TABLE IF NOT EXISTS tags_personas (
      chat TEXT NOT NULL,
      usuario TEXT NOT NULL,
      tag TEXT NOT NULL,
      nombre TEXT NOT NULL,
      creado INTEGER NOT NULL,
      PRIMARY KEY (chat, usuario, tag)
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS calificaciones (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chat TEXT NOT NULL,
      de TEXT NOT NULL,
      para TEXT NOT NULL,
      estrellas INTEGER NOT NULL,
      comentario TEXT DEFAULT "",
      fecha INTEGER NOT NULL
    )
  `);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_calificaciones_para ON calificaciones (para, fecha)`);

  // Couples: one row per couple, with who proposed and since when they've been married. Unanswered requests go in
  // solicitudes_pareja and ended relationships in exparejas. This all used to live in each user's couple/married
  // columns, where "being in a couple" depended on both records pointing at each other: an unanswered request looked
  // just like a couple. The old columns remain, but are no longer used.
  // The tables and what's moved into them, in one transaction, like laburos_experiencia's above: parejas is the mark.
  db.transaction(() => {
    const habiaParejas = !!db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'parejas'`).get();
    db.exec(`
      CREATE TABLE IF NOT EXISTS parejas (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        a TEXT NOT NULL UNIQUE,
        b TEXT NOT NULL UNIQUE,
        desde INTEGER NOT NULL,
        casados_desde INTEGER DEFAULT 0,
        propuso_casamiento TEXT DEFAULT "",
        ultimo_beso INTEGER DEFAULT 0,
        enojo_hasta INTEGER DEFAULT 0,
        enojo_por TEXT DEFAULT "",
        enojada TEXT DEFAULT ""
      )
    `);
    // Migration: a couple's spats and last kiss (databases that already had the parejas table without those columns)
    const columnasParejas = db.prepare(`PRAGMA table_info(parejas)`).all().map((c) => c.name);
    for (const [columna, definicion] of [["ultimo_beso", "INTEGER DEFAULT 0"], ["enojo_hasta", "INTEGER DEFAULT 0"], ["enojo_por", "TEXT DEFAULT \"\""], ["enojada", "TEXT DEFAULT \"\""]]) {
      if (!columnasParejas.includes(columna)) db.exec(`ALTER TABLE parejas ADD COLUMN ${columna} ${definicion}`);
    }
    db.exec(`
      CREATE TABLE IF NOT EXISTS solicitudes_pareja (
        de TEXT PRIMARY KEY,
        para TEXT NOT NULL,
        chat TEXT DEFAULT "",
        fecha INTEGER NOT NULL
      )
    `);
    db.exec(`
      CREATE TABLE IF NOT EXISTS exparejas (
        a TEXT NOT NULL,
        b TEXT NOT NULL,
        desde INTEGER DEFAULT 0,
        hasta INTEGER DEFAULT 0,
        PRIMARY KEY (a, b, hasta)
      )
    `);
    db.exec(`CREATE INDEX IF NOT EXISTS idx_exparejas_b ON exparejas (b)`);
    if (!habiaParejas) migrarParejasViejas(db);
  })();

  // Families: each adoption is a row with the child and their two parents (the married couple who adopted them); the
  // rest of the tree is derived. Unanswered adoption requests live apart and expire on their own. Surnames are per
  // person.
  db.exec(`
    CREATE TABLE IF NOT EXISTS familia_hijos (
      hijo TEXT PRIMARY KEY,
      padre_a TEXT NOT NULL,
      padre_b TEXT NOT NULL,
      desde INTEGER NOT NULL
    )
  `);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_familia_padre_a ON familia_hijos (padre_a)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_familia_padre_b ON familia_hijos (padre_b)`);
  db.exec(`
    CREATE TABLE IF NOT EXISTS solicitudes_adopcion (
      hijo TEXT PRIMARY KEY,
      padre_a TEXT NOT NULL,
      padre_b TEXT NOT NULL,
      chat TEXT DEFAULT "",
      costo INTEGER DEFAULT 0,
      fecha INTEGER NOT NULL
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS apellidos (
      lid TEXT PRIMARY KEY,
      apellido TEXT NOT NULL,
      desde INTEGER NOT NULL
    )
  `);
  // Presence in each group, for .inactivos (lib/inactivos.js): when someone came in, their last message of any kind
  // and when .inactivos warned them (null once they write again). By any id the person may come under, like the
  // roles: a join may bring only the number and a message only the LID. actividad_diaria can't tell when someone last
  // wrote: it only counts conversation (two words or more), and only since 2/9. Under a number, whose the warning is
  // (aviso_de): the LID it went along with, or "" when it went there alone (avisoSuyo, database-functions.js).
  db.exec(`
    CREATE TABLE IF NOT EXISTS presencia_grupo (
      chat TEXT NOT NULL,
      usuario TEXT NOT NULL,
      ingreso INTEGER,
      ultimo_mensaje INTEGER,
      avisado INTEGER,
      aviso_de TEXT,
      PRIMARY KEY (chat, usuario)
    )
  `);
  // Migration: aviso_de on presence tables that already exist. Their warnings are left without it (null), and under a
  // number those count only for whoever the bot knows by nothing else.
  if (!db.prepare(`PRAGMA table_info(presencia_grupo)`).all().some((c) => c.name === "aviso_de")) {
    db.exec(`ALTER TABLE presencia_grupo ADD COLUMN aviso_de TEXT`);
    console.log("🟢 Migración: columna 'aviso_de' agregada a presencia_grupo");
  }
  // Since when the bot keeps track of who writes in each group: the first message or join it noted there. Before that,
  // nobody can be told apart from someone silent, so lib/inactivos.js counts everyone as seen that day at the latest.
  // .inactivos used to go by the first time the bot had seen someone write: whoever sent only stickers, audios or
  // one-word messages came out silent for months right after the update. The warnings it gave then are dropped, once.
  const habiaInicio = db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'presencia_inicio'`).get();
  db.exec(`CREATE TABLE IF NOT EXISTS presencia_inicio (chat TEXT PRIMARY KEY, desde INTEGER NOT NULL)`);
  if (!habiaInicio) db.prepare(`UPDATE presencia_grupo SET avisado = NULL WHERE avisado IS NOT NULL`).run();
  // When each group was closed (only the admins write), from when to when, in ms; hasta is null while it still is. That
  // time doesn't count for .inactivos, since nobody else could write then (lib/inactivos.js).
  db.exec(`CREATE TABLE IF NOT EXISTS cierres_grupo (chat TEXT NOT NULL, desde INTEGER NOT NULL, hasta INTEGER)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_cierres_grupo_chat ON cierres_grupo (chat)`);
  // The stickers people send in each group, which Claudia sends back at random (lib/stickers-grupo.js). The file lives
  // in database/stickers/<sha>.webp, once even if several groups have it; here, who has it, how many times it came and
  // when she last used it. sacado: an admin took it out (.sacarsticker), and it isn't kept again if it comes back.
  // sonido: the sound it came with, by the name of its own file (database/stickers/<sonido>.sonido), or null when it
  // has only come mute. It's each group's: what someone made a sticker say in one doesn't go out in another.
  db.exec(`
    CREATE TABLE IF NOT EXISTS stickers_grupo (
      chat TEXT NOT NULL,
      sha TEXT NOT NULL,
      autor TEXT,
      veces INTEGER NOT NULL DEFAULT 1,
      primero INTEGER NOT NULL,
      ultimo INTEGER NOT NULL,
      usado INTEGER NOT NULL DEFAULT 0,
      sacado INTEGER NOT NULL DEFAULT 0,
      sonido TEXT,
      PRIMARY KEY (chat, sha)
    )
  `);
  if (!db.prepare(`PRAGMA table_info(stickers_grupo)`).all().some((c) => c.name === "sonido")) {
    db.exec(`ALTER TABLE stickers_grupo ADD COLUMN sonido TEXT`);
    console.log("🟢 Migración: columna 'sonido' agregada a stickers_grupo");
  }
  // What each sticker shows and what it's for, as the AI saw it once (lib/stickers-grupo.js): one row per file, whatever
  // groups have it. descripcion is null until it's seen; intentos and ultimo_intento space out the retries, and a
  // sticker the AI refuses to look at stays without one.
  db.exec(`
    CREATE TABLE IF NOT EXISTS stickers_descripcion (
      sha TEXT PRIMARY KEY,
      descripcion TEXT,
      intentos INTEGER NOT NULL DEFAULT 0,
      ultimo_intento INTEGER NOT NULL DEFAULT 0
    )
  `);
  // And what's heard in a sticker's sound, the same way: one row per sound, by the name of its file. pregunta: the
  // number of the question it was heard with (PREGUNTA_DEL_SONIDO, above).
  db.exec(`
    CREATE TABLE IF NOT EXISTS stickers_sonido (
      sha TEXT PRIMARY KEY,
      descripcion TEXT,
      intentos INTEGER NOT NULL DEFAULT 0,
      ultimo_intento INTEGER NOT NULL DEFAULT 0,
      pregunta INTEGER NOT NULL DEFAULT 1
    )
  `);
  if (!db.prepare(`PRAGMA table_info(stickers_sonido)`).all().some((c) => c.name === "pregunta")) {
    db.exec(`ALTER TABLE stickers_sonido ADD COLUMN pregunta INTEGER NOT NULL DEFAULT 1`);
    console.log("🟢 Migración: columna 'pregunta' agregada a stickers_sonido");
  }
  const porOirDeNuevo = db.prepare(`DELETE FROM stickers_sonido WHERE pregunta < ?`).run(PREGUNTA_DEL_SONIDO).changes;
  if (porOirDeNuevo) console.log(`🟢 Migración: ${porOirDeNuevo} sonido(s) de stickers para escuchar de nuevo, con una pregunta mejor`);

  // Claudia's diary of each group that turned it on (.diario, lib/diario.js): a row per group and day, with a few lines
  // on what was talked about, nobody named. It's the one place where something of what people say is written to
  // disk, and it goes on its own after DIARIO.DIAS days. texto: the lines, one per line break, or "" for a day she
  // went over and found nothing worth noting; hasta: up to when the group's messages are in it, in ms.
  db.exec(`
    CREATE TABLE IF NOT EXISTS diario_grupo (
      chat TEXT NOT NULL,
      dia TEXT NOT NULL,
      texto TEXT NOT NULL,
      hasta INTEGER NOT NULL,
      PRIMARY KEY (chat, dia)
    )
  `);

  // Who gets a group's backup every week without asking for it again (.backupgrupo semanal, lib/copias-grupo.js):
  // whoever asked, by the ids their message brought (usuario; jid, their number, if it came with one), since when,
  // when the next one is due, and how many tries in a row didn't go out. Not where it goes: that's the chat of whoever
  // the group lists them as on the day, a number kept here may be someone else's by then.
  // The bot's own list, not something of the group's people: it isn't in the group's backup, and loading one doesn't
  // touch it.
  db.exec(`
    CREATE TABLE IF NOT EXISTS backups_semanales (
      chat TEXT NOT NULL,
      usuario TEXT NOT NULL,
      jid TEXT NOT NULL DEFAULT '',
      desde INTEGER NOT NULL,
      proximo INTEGER NOT NULL,
      fallos INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (chat, usuario)
    )
  `);

  // Migration: the nickname Claudia uses for each person (bought in the shop)
  if (!columnasUsers.some((c) => c.name === "apodo")) {
    db.exec(`ALTER TABLE users ADD COLUMN apodo TEXT DEFAULT ""`);
    console.log("🟢 Migración: columna 'apodo' agregada a la tabla users");
  }

  // Migration: warnings used to be a single count across every group (users.warn), so two warnings in one group and
  // one in another ended up kicking the person from the second. They move to inGroup[chat].warn, copied to every group
  // the person is in: that's where the old counter already applied, so nobody ends up closer to a kick than before.
  const conAdvertencias = db.prepare(`SELECT lid, warn, inGroup FROM users WHERE warn > 0`).all();
  if (conAdvertencias.length) {
    db.transaction(() => {
      for (const u of conAdvertencias) {
        let grupos;
        try {
          grupos = JSON.parse(u.inGroup || "{}");
        } catch {
          grupos = {};
        }
        for (const chat of Object.keys(grupos)) grupos[chat] = { ...grupos[chat], warn: u.warn };
        db.prepare(`UPDATE users SET inGroup = ?, warn = 0 WHERE lid = ?`).run(JSON.stringify(grupos), u.lid);
      }
    })();
    console.log(`🟢 Migración: advertencias de ${conAdvertencias.length} usuario(s) pasadas al formato por grupo`);
  }

  // Migration: command names are read without their accents now (lib/comandos.js), so the ones kept with them stop
  // matching: a ".bladd póker" stopped blocking the poker, and the uses of ".menú" counted apart from ".menu". They go
  // to their plain name: a blocked one that had its twin already is one row, and the uses add up with their twin's.
  const conTilde = (filas, campo) => filas.filter((f) => limpiarNombre(f[campo]) !== f[campo]);
  const bloqueados = conTilde(db.prepare(`SELECT remoteJid, command FROM chat_blacklist`).all(), "command");
  const usados = conTilde(db.prepare(`SELECT chat, fecha, comando, usos FROM usos_comandos`).all(), "comando");
  if (bloqueados.length || usados.length) {
    db.transaction(() => {
      for (const b of bloqueados) {
        db.prepare(`INSERT OR IGNORE INTO chat_blacklist (remoteJid, command) VALUES (?, ?)`).run(b.remoteJid, limpiarNombre(b.command));
        db.prepare(`DELETE FROM chat_blacklist WHERE remoteJid = ? AND command = ?`).run(b.remoteJid, b.command);
      }
      for (const u of usados) {
        db.prepare(`INSERT INTO usos_comandos (chat, fecha, comando, usos) VALUES (?, ?, ?, ?) ON CONFLICT(chat, fecha, comando) DO UPDATE SET usos = usos + excluded.usos`).run(u.chat, u.fecha, limpiarNombre(u.comando), u.usos);
        db.prepare(`DELETE FROM usos_comandos WHERE chat = ? AND fecha = ? AND comando = ?`).run(u.chat, u.fecha, u.comando);
      }
    })();
    console.log(`🟢 Migración: nombres de comandos sin tildes (${bloqueados.length} de la lista negra, ${usados.length} de los usos)`);
  }
}

// Moves the couple/coupleTime/married/marriedTime/couplesHistory columns from users into the new tables. Runs once,
// when the parejas table is first created. Mutual pointers are couples; one-sided ones are pending requests.
function migrarParejasViejas(db) {
  const usuarios = db.prepare(`SELECT lid, jid, couple, coupleTime, couplesHistory, married, marriedTime FROM users WHERE couple != '' OR (couplesHistory != '' AND couplesHistory != '[]')`).all();
  if (!usuarios.length) return;
  const lidPorJid = new Map(db.prepare(`SELECT lid, jid FROM users WHERE jid != ''`).all().map((u) => [u.jid, u.lid]));
  const porLid = new Map(usuarios.map((u) => [u.lid, u]));
  const primeraFecha = (...ts) => {
    const validas = ts.filter((t) => t > 0);
    return validas.length ? Math.min(...validas) : 0;
  };
  let parejas = 0;
  let pedidos = 0;
  let ex = 0;
  db.transaction(() => {
    for (const u of usuarios) {
      if (u.couple) {
        const otroLid = lidPorJid.get(u.couple);
        const otro = otroLid ? porLid.get(otroLid) : null;
        if (otro && otro.couple === u.jid) {
          if (u.lid < otro.lid) {
            const desde = primeraFecha(u.coupleTime, otro.coupleTime) || Date.now();
            const casados = !!u.married && u.married === otro.jid && otro.married === u.jid;
            const casadosDesde = casados ? primeraFecha(u.marriedTime, otro.marriedTime) || desde : 0;
            const propuso = casados ? "" : u.married === otro.jid ? u.lid : otro.married === u.jid ? otro.lid : "";
            if (db.prepare(`INSERT OR IGNORE INTO parejas (a, b, desde, casados_desde, propuso_casamiento) VALUES (?, ?, ?, ?, ?)`).run(u.lid, otro.lid, desde, casadosDesde, propuso).changes) parejas++;
          }
        } else if (otroLid && otroLid !== u.lid) {
          db.prepare(`INSERT OR IGNORE INTO solicitudes_pareja (de, para, chat, fecha) VALUES (?, ?, '', ?)`).run(u.lid, otroLid, Date.now());
          pedidos++;
        }
      }
      let historial = [];
      try {
        historial = JSON.parse(u.couplesHistory || "[]");
      } catch {}
      for (const jid of Array.isArray(historial) ? historial : []) {
        const exLid = lidPorJid.get(jid);
        if (!exLid || exLid === u.lid) continue;
        const [a, b] = [u.lid, exLid].sort();
        if (db.prepare(`INSERT OR IGNORE INTO exparejas (a, b, desde, hasta) VALUES (?, ?, 0, 0)`).run(a, b).changes) ex++;
      }
    }
  })();
  console.log(`🟢 Migración: parejas pasadas a tablas propias (${parejas} parejas, ${pedidos} pedidos pendientes, ${ex} ex)`);
}

// Migration (3.22): every post of a company is a trade, and someone's level in a post is their level in that trade.
// Runs once, when laburos_experiencia is first created. Three posts take their trade's key (the transportista's chofer
// is a camionero, the tambo's ordeñador a tambero, the boliche's DJ residente a dj), in the staff and in the offers on
// the table. What each one worked in a post (empresas_experiencia) goes to that trade: added to what they had in it as
// their trade, since those were other days (a day paid by a company wasn't paid by the trade), or kept for when they
// take it. And whoever works in a company has the post's trade as theirs from now on, with what they had in the one
// before kept, and noted as where they came from (vino_de). Nobody loses a payday.
function unificarExperiencia(db) {
  const RENOMBRADOS = [["camionero", "chofer"], ["tambero", "ordenador"], ["dj", "residente"]];
  const oficioDe = (puesto) => RENOMBRADOS.find(([, viejo]) => viejo === puesto)?.[0] || puesto;
  const fila = (chat, usuario) => db.prepare(`SELECT laburo, cobros, ultimo_cobro FROM laburos WHERE chat = ? AND usuario = ?`).get(chat, usuario);
  const guardar = (chat, usuario, oficio, cobros) => db.prepare(`INSERT INTO laburos_experiencia (chat, usuario, oficio, cobros) VALUES (?, ?, ?, ?) ON CONFLICT(chat, usuario, oficio) DO UPDATE SET cobros = cobros + excluded.cobros`).run(chat, usuario, oficio, cobros);
  let sumadas = 0;
  let pasados = 0;
  db.transaction(() => {
    for (const [tipo, viejo] of RENOMBRADOS) {
      for (const tabla of ["empresas_empleados", "empresas_ofertas"]) db.prepare(`UPDATE ${tabla} SET puesto = ? WHERE puesto = ? AND empresa IN (SELECT id FROM empresas WHERE tipo = ?)`).run(tipo, viejo, tipo);
    }
    for (const x of db.prepare(`SELECT chat, usuario, puesto, cobros FROM empresas_experiencia WHERE cobros > 0`).all()) {
      const oficio = oficioDe(x.puesto);
      if (fila(x.chat, x.usuario)?.laburo === oficio) db.prepare(`UPDATE laburos SET cobros = cobros + ? WHERE chat = ? AND usuario = ?`).run(x.cobros, x.chat, x.usuario);
      else guardar(x.chat, x.usuario, oficio, x.cobros);
      sumadas++;
    }
    const empleados = db.prepare(`SELECT e.chat, emp.id, emp.usuario, emp.puesto, emp.desde FROM empresas_empleados emp JOIN empresas e ON e.id = emp.empresa WHERE emp.usuario != ''`).all();
    for (const x of empleados) {
      const antes = fila(x.chat, x.usuario);
      db.prepare(`UPDATE empresas_empleados SET vino_de = ? WHERE id = ?`).run(antes?.laburo || "", x.id);
      if (antes?.laburo === x.puesto) continue;
      if (antes?.laburo && antes.cobros > 0) guardar(x.chat, x.usuario, antes.laburo, antes.cobros);
      const traia = db.prepare(`SELECT cobros FROM laburos_experiencia WHERE chat = ? AND usuario = ? AND oficio = ?`).get(x.chat, x.usuario, x.puesto)?.cobros || 0;
      db.prepare(`DELETE FROM laburos_experiencia WHERE chat = ? AND usuario = ? AND oficio = ?`).run(x.chat, x.usuario, x.puesto);
      // The last day they were paid as an employee goes with them: the day's pay is one.
      const pagado = db.prepare(`SELECT MAX(ultimo_cobro) AS dia FROM empresas_experiencia WHERE chat = ? AND usuario = ?`).get(x.chat, x.usuario)?.dia || "";
      if (antes) db.prepare(`UPDATE laburos SET laburo = ?, cobros = ?, ultimo_cobro = MAX(ultimo_cobro, ?) WHERE chat = ? AND usuario = ?`).run(x.puesto, traia, pagado, x.chat, x.usuario);
      else db.prepare(`INSERT INTO laburos (chat, usuario, laburo, desde, ultimo_cobro, cobros) VALUES (?, ?, ?, ?, ?, ?)`).run(x.chat, x.usuario, x.puesto, x.desde, pagado, traia);
      pasados++;
    }
  })();
  if (sumadas || pasados) console.log(`🟢 Migración: la experiencia de los puestos pasó a sus oficios (${sumadas} puesto(s) con experiencia, ${pasados} empleado(s) con el oficio de su puesto)`);
}

// The tables of a group's backup file (lib/backup-grupo.js), on a database just made: the bot's own, as ponerAlDia
// leaves a new one, so that a later version reads the file by bringing it up to date as it does its own, and two the
// file alone has. backup_info: what it's a copy of, clave by clave. backup_stickers: the group's sticker files, which
// the database only names (lib/stickers-grupo.js), the sounds of the ones that have one among them.
// With nothing in them: ponerAlDia leaves a row of the bot's in a new database (the day its count of resends starts).
// And without the indexes, which are all there to make reading faster (a table's keys make their own, and those
// stay): they were half of a big group's file, and ponerAlDia makes them again on a file it brings up to date.
export function tablasDeBackup(db) {
  ponerAlDia(db);
  const propias = (tipo) => db.prepare(`SELECT name FROM sqlite_master WHERE type = ? AND name NOT LIKE 'sqlite_%' AND sql IS NOT NULL`).all(tipo);
  for (const { name } of propias("table")) db.exec(`DELETE FROM "${name}"`);
  for (const { name } of propias("index")) db.exec(`DROP INDEX "${name}"`);
  db.exec(`CREATE TABLE backup_info (clave TEXT PRIMARY KEY, valor TEXT NOT NULL)`);
  db.exec(`CREATE TABLE backup_stickers (sha TEXT PRIMARY KEY, webp BLOB NOT NULL)`);
}

// The tables of a backup someone handed in (lib/leer-backup.js), made again on a database of the bot's own from
// what each one's columns are, and never from the file's own text: [{ nombre, columnas: [{ nombre, tipo, noNulo,
// defecto, clave }], unicas: [[column]], contador }], clave being the column's place in the table's key (0, none) and
// contador whether its ids are never given twice (AUTOINCREMENT). Whoever calls has checked every name, type and
// default against what a table of the bot's may have: here they go into the statement as they come.
export function tablasRecibidas(db, tablas) {
  const entre = (nombres) => nombres.map((n) => `"${n}"`).join(", ");
  for (const t of tablas) {
    const clave = t.columnas.filter((c) => c.clave).sort((a, b) => a.clave - b.clave);
    const columnas = t.columnas.map((c) => `"${c.nombre}" ${c.tipo}${t.contador && c.clave ? " PRIMARY KEY AUTOINCREMENT" : ""}${c.noNulo ? " NOT NULL" : ""}${c.defecto === null ? "" : ` DEFAULT ${c.defecto}`}`);
    const restricciones = [...(clave.length && !t.contador ? [`PRIMARY KEY (${entre(clave.map((c) => c.nombre))})`] : []), ...t.unicas.map((u) => `UNIQUE (${entre(u)})`)];
    db.exec(`CREATE TABLE "${t.nombre}" (${[...columnas, ...restricciones].join(", ")})`);
  }
}

// Where a restore keeps, in the copy it reads from, the id each row and each pointer gets in the bot's database
// (lib/restaurar-grupo.js): by table, the one it had in the file and the one it gets.
export function tablaDeIds(db) {
  db.exec(`CREATE TABLE restaurar_ids (tabla TEXT NOT NULL, viejo INTEGER NOT NULL, nuevo INTEGER NOT NULL, PRIMARY KEY (tabla, viejo)) WITHOUT ROWID`);
}
