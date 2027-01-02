// The client and the messages as the bot and its plugins use them: Baileys's own, with more to them. The client sends a
// file, a text with its mentions or a forward, and remembers each chat's last messages; a message says who wrote it,
// where, what it quotes, and can be answered, downloaded, deleted or reacted to.
import fs from "node:fs";
import path from "node:path";
import { fileTypeFromBuffer } from "file-type";
import { makeWASocket as _makeWaSocket, proto, BufferJSON, downloadContentFromMessage, jidDecode, areJidsSameUser, generateForwardMessageContent, generateWAMessageFromContent, WAMessageStubType, extractMessageContent } from "@whiskeysockets/baileys";
import { soloConocidos } from "../conocidos.js";
import { adjuntoEn, borradoDe, edicionDe, piezaDe } from "./contenido.js";
import { crearFfmpeg } from "./ffmpeg.js";

// Protos as Baileys 7 leaves them: only create(), encode() and decode() stay, create() in place of fromObject(), and
// toObject() and toJSON() go too (docs/migration/to-v7.0.0.md). A message is copied through its bytes, the way Baileys
// copies the one it forwards. A copy kept as JSON goes through BufferJSON, as that guide asks: without the protos'
// toJSON(), a media key would come back as {type, data}, and Baileys could neither download it nor send it again.
const copiaProto = (Tipo, mensaje) => Tipo.decode(Tipo.encode(mensaje).finish());
const copiaJSON = (valor) => JSON.parse(JSON.stringify(valor, BufferJSON.replacer), BufferJSON.reviver);

// Why what getFile brought can't be sent, or null if it can: a link that didn't answer with the file (a 404 page, say,
// went out as a ".bin" with the error page inside) or nothing at all.
export function motivoSinArchivo({ res, data } = {}) {
  if (res && !res.ok) return `no se pudo bajar el archivo (HTTP ${res.status})`;
  if (!data?.length) return "no hay archivo para mandar";
  return null;
}

// Swappable from the tests: the bot's wrapper around a socket that never connects.
export const _dep = { crearSocket: _makeWaSocket };

// What makes each of the bot's sockets, one per connection: makeWASocket(Baileys's options).
//   envolverEnvios  the bot's sends (crearEnvios, envios.js).
//   grupos          its groups (crearCacheDeGrupos, cache-grupos.js).
//   carpeta         its temp folder: what sendFile sends goes through it. The bot makes it and empties it.
//   pieDeArchivo    ({ jid, tipo, caption }) => the caption a file goes out with, for a bot that adds something to them.
//                   tipo is "image", "video", "audio", "sticker" or "document".
export function crearSocket(opciones) {
  const { envolverEnvios, grupos, carpeta, pieDeArchivo = ({ caption }) => caption } = opciones;
  soloConocidos("crearSocket", "sus opciones", opciones, ["envolverEnvios", "grupos", "carpeta", "pieDeArchivo"]);
  const { gruposParticipando, metadataDe } = grupos;
  const { toAudio } = crearFfmpeg({ carpeta });

  return function makeWASocket(connectionOptions, options = {}) {
    const client = _dep.crearSocket(connectionOptions);
    // Everything the bot sends goes through client.sendMessage: from here on it waits its turn. See envios.js.
    envolverEnvios(client);

    const sock = Object.defineProperties(client, {
      chats: {
        value: { ...(options.chats || {}) },
        writable: true,
      },
      decodeJid: {
        value(jid) {
          if (!jid || typeof jid !== "string") return (!nullish(jid) && jid) || null;
          return decodeJid(jid);
        },
      },
      getFile: {
        async value(PATH, saveToFile = false) {
          let res, filename;
          const data = Buffer.isBuffer(PATH) ? PATH : PATH instanceof ArrayBuffer ? Buffer.from(new Uint8Array(PATH)) : /^data:.*?\/.*?;base64,/i.test(PATH) ? Buffer.from(PATH.split(",")[1], "base64") : /^https?:\/\//.test(PATH) ? Buffer.from(await (res = await fetch(PATH)).arrayBuffer()) : fs.existsSync(PATH) ? ((filename = PATH), fs.readFileSync(PATH)) : typeof PATH === "string" ? PATH : Buffer.alloc(0);
          if (!Buffer.isBuffer(data)) throw new TypeError("Result is not a buffer");
          const type = (await fileTypeFromBuffer(data)) || {
            mime: "application/octet-stream",
            ext: ".bin",
          };
          if (data && saveToFile && !filename) ((filename = path.join(carpeta, `${Date.now()}.${type.ext}`)), await fs.promises.writeFile(filename, data));
          return {
            res,
            filename,
            ...type,
            data,
            deleteFile() {
              return filename && fs.promises.unlink(filename);
            },
          };
        },
        enumerable: true,
      },
      relayWAMessage: {
        async value(pesanfull) {
          if (pesanfull.message.audioMessage) {
            await client.sendPresenceUpdate("recording", pesanfull.key.remoteJid);
          } else {
            await client.sendPresenceUpdate("composing", pesanfull.key.remoteJid);
          }
          const mekirim = await client.relayMessage(pesanfull.key.remoteJid, pesanfull.message, { messageId: pesanfull.key.id });
          client.ev.emit("messages.upsert", { messages: [pesanfull], type: "append" });
          return mekirim;
        },
      },
      sendFile: {
        async value(jid, path, filename = "", caption = "", quoted, ptt = false, options = {}) {
          // A step that failed upstream has nothing to send: sticker() hands back its Error, or undefined, and that
          // used to go out as an empty ".bin" document. The caller hears about it instead.
          if (path instanceof Error) throw path;
          const type = await client.getFile(path, true);
          let { data: file, filename: pathFile } = type;
          const motivo = motivoSinArchivo(type);
          if (motivo) {
            Promise.resolve(type.deleteFile()).catch(() => {});
            throw new Error(motivo);
          }
          if (file.length <= 65536) {
            try {
              throw { json: JSON.parse(file.toString()) };
            } catch (e) {
              if (e.json) throw e.json;
            }
          }
          const opt = {};
          if (quoted) opt.quoted = quoted;
          // opt.ephemeralExpiration = 86400;
          // opt.disappearingMessagesInChat = 86400;
          if (!type) options.asDocument = true;
          let mtype,
            mimetype = options.mimetype || type.mime,
            convert;
          if (/webp/.test(type.mime) || (/image/.test(type.mime) && options.asSticker)) mtype = "sticker";
          else if (/image/.test(type.mime) || (/webp/.test(type.mime) && options.asImage)) mtype = "image";
          else if (/video/.test(type.mime)) mtype = "video";
          else if (/audio/.test(type.mime)) ((convert = await toAudio(file, type.ext)), (file = convert.data), (pathFile = convert.filename), (mtype = "audio"), (mimetype = options.mimetype || "audio/ogg; codecs=opus"));
          else mtype = "document";
          if (options.asDocument) mtype = "document";

          delete options.asSticker;
          delete options.asLocation;
          delete options.asVideo;
          delete options.asDocument;
          delete options.asImage;

          const textMentions = caption ? await client.parseMention(caption) : [];
          const extraMentions = options?.mentions || [];
          const mentionedJid = [...textMentions, ...extraMentions];

          const contextInfo = { mentionedJid };
          caption = pieDeArchivo({ jid, tipo: mtype, caption });

          const message = {
            ...options,
            caption,
            ptt,
            [mtype]: { url: pathFile },
            mimetype,
            fileName: filename || pathFile.split("/").pop(),
            contextInfo,
          };

          let m;
          try {
            m = await client.sendMessage(jid, message, { ...opt, ...options });
          } catch (e) {
            console.error(e);
            m = null;
          }
          // If sending by path failed, the buffer is sent directly.
          if (!m) m = await client.sendMessage(jid, { ...message, [mtype]: file }, { ...opt, ...options });
          return m;
        },
        enumerable: true,
      },
      sendText: {
        async value(jid, text = "", quoted, options = {}) {
          // No wait here: client.sendMessage already waits its turn (envios.js), and waiting here too would double it.
          // parseMention isn't awaited either: it's synchronous, and the extra tick let a later send take the turn
          // first. The "@<digits>" of an id handed in mentions is that id: parsed from the text, it came out as
          // "<digits>@lid", and for someone the bot knows by their number alone that's nobody's, and WhatsApp tagged
          // nobody.
          const extraMentions = options?.mentions || [];
          const digitosDe = (id) => String(id).split("@")[0];
          const textMentions = client.parseMention(text).filter((id) => !extraMentions.some((dada) => digitosDe(dada) === digitosDe(id)));
          const mentionedJid = [...textMentions, ...extraMentions];

          const contextInfo = { mentionedJid };

          const opt = {};
          if (quoted) opt.quoted = quoted;
          // opt.ephemeralExpiration = 86400;
          // opt.disappearingMessagesInChat = 86400;

          const messageOptions = {
            ...options,
            text,
            contextInfo,
          };

          return client.sendMessage(jid, messageOptions, { ...opt, ...options });
        },
      },
      cMod: {
        value(jid, message, text = "", sender = client.user.jid, options = {}) {
          if (options.mentions && !Array.isArray(options.mentions)) options.mentions = [options.mentions];
          const copy = copiaProto(proto.WebMessageInfo, message);
          delete copy.message.messageContextInfo;
          delete copy.message.senderKeyDistributionMessage;
          const mtype = Object.keys(copy.message)[0];
          const msg = copy.message;
          const content = msg[mtype];
          if (typeof content === "string") msg[mtype] = text || content;
          else if (content.caption) content.caption = text || content.caption;
          else if (content.text) content.text = text || content.text;
          if (typeof content !== "string") {
            msg[mtype] = { ...content, ...options };
            msg[mtype].contextInfo = {
              ...(content.contextInfo || {}),
              mentionedJid: options.mentions || content.contextInfo?.mentionedJid || [],
            };
          }
          if (copy.participant) sender = copy.participant = sender || copy.participant;
          else if (copy.key.participant) sender = copy.key.participant = sender || copy.key.participant;
          if (copy.key.remoteJid.includes("@s.whatsapp.net")) sender = sender || copy.key.remoteJid;
          else if (copy.key.remoteJid.includes("@broadcast")) sender = sender || copy.key.remoteJid;
          copy.key.remoteJid = jid;
          copy.key.fromMe = areJidsSameUser(sender, client.user.id) || false;
          return copy;
        },
        enumerable: true,
      },
      copyNForward: {
        async value(jid, message, forwardingScore = true, options = {}) {
          if (options.readViewOnce && message.message.viewOnceMessage?.message) {
            const vtype = Object.keys(message.message.viewOnceMessage.message)[0];
            delete message.message.viewOnceMessage.message[vtype].viewOnce;
            // The wrapper holds nothing but the message, whose context (mentions, the quote) comes inside it: copying
            // the wrapper's context over, once the wrapper was gone, threw every time.
            message.message = copiaProto(proto.Message, message.message.viewOnceMessage.message);
          }
          const mtype = Object.keys(message.message)[0];
          let m = generateForwardMessageContent(message, !!forwardingScore);
          const ctype = Object.keys(m)[0];
          if (forwardingScore && typeof forwardingScore === "number" && forwardingScore > 1) m[ctype].contextInfo.forwardingScore += forwardingScore;
          m[ctype].contextInfo = {
            ...(message.message[mtype].contextInfo || {}),
            ...(m[ctype].contextInfo || {}),
          };
          m = generateWAMessageFromContent(jid, m, {
            ...options,
            userJid: client.user.jid,
          });
          await client.relayMessage(jid, m.message, { messageId: m.key.id, additionalAttributes: { ...options } });
          return m;
        },
        enumerable: true,
      },
      downloadM: {
        async value(m, type, saveToFile) {
          let filename;
          if (!m || !(m.url || m.directPath)) return Buffer.alloc(0);
          // The pieces are joined once at the end: joining each new one to everything so far copied the file over and
          // over, and 32 MB took 5 s instead of 0.1.
          const buffer = Buffer.concat(await Array.fromAsync(await downloadContentFromMessage(m, type)));
          if (saveToFile) ({ filename } = await client.getFile(buffer, true));
          return saveToFile && fs.existsSync(filename) ? filename : buffer;
        },
        enumerable: true,
      },
      parseMention: {
        value(text = "") {
          return [...text.matchAll(/@([0-9]{5,16}|0)/g)].map((v) => (v[1] === "0" ? "0@s.whatsapp.net" : `${v[1]}@lid`));
        },
        enumerable: true,
      },
      getName: {
        value(jid = "", withoutContact = false) {
          jid = client.decodeJid(jid);
          withoutContact = client.withoutContact || withoutContact;
          let v;
          if (jid?.endsWith("@g.us"))
            return (async () => {
              v = client.chats[jid] || {};
              if (!(v.name || v.subject)) v = (await metadataDe(client, jid)) || {};
              return v.name || v.subject || jid;
            })();
          else
            v =
              jid === "0@s.whatsapp.net"
                ? {
                    jid,
                    vname: "WhatsApp",
                  }
                : areJidsSameUser(jid, client.user.id)
                  ? client.user
                  : client.chats[jid] || {};
          return (withoutContact ? "" : v.name) || v.subject || v.vname || v.notify || v.verifiedName;
        },
        enumerable: true,
      },
      loadMessage: {
        value(messageID, chat = null) {
          return mensajeGuardado(client.chats, messageID, chat);
        },
        enumerable: true,
      },
      processMessageStubType: {
        async value(m) {
          if (!m.messageStubType) return;
          const chat = client.decodeJid(m.key.remoteJid || m.message?.senderKeyDistributionMessage?.groupId || "");
          if (!chat || chat === "status@broadcast") return;
          const emitGroupUpdate = (update) => {
            client.ev.emit("groups.update", [{ id: chat, ...update }]);
          };
          switch (m.messageStubType) {
            case WAMessageStubType.REVOKE:
            case WAMessageStubType.GROUP_CHANGE_INVITE_LINK:
              emitGroupUpdate({ revoke: m.messageStubParameters?.[0] });
              break;
            case WAMessageStubType.GROUP_CHANGE_ICON:
              emitGroupUpdate({ icon: m.messageStubParameters?.[0] });
              break;
            default: {
              break;
            }
          }
          const isGroup = chat.endsWith("@g.us");
          if (!isGroup) return;
          let chats = client.chats[chat];
          if (!chats) chats = client.chats[chat] = { id: chat };
          chats.isChats = true;
          // A group notice means the group changed, so this asks for fresh metadata. Whatever reacts to the same join
          // through group-participants.update may ask too: the cache turns both into one query.
          await metadataDe(client, chat, { fresca: true });
        },
      },
      insertAllGroup: {
        async value() {
          const pedida = Date.now(); // when it was asked for, so a refresh that lands meanwhile isn't undone
          // A query that fails is null, not {}: that one would say the bot is in no group (gruposConocidos).
          await gruposParticipando(client, { ahora: pedida }).catch(() => null);
          return client.chats;
        },
      },
      pushMessage: {
        async value(m) {
          if (!m) return;
          const message = m;
          try {
            if (!message) return;
            if (message.messageStubType && Number(message.messageStubType) !== WAMessageStubType.CIPHERTEXT) client.processMessageStubType(message).catch(console.error);
            const _mtype = Object.keys(message.message || {});
            const mtype = (!["senderKeyDistributionMessage", "messageContextInfo"].includes(_mtype[0]) && _mtype[0]) || (_mtype.length >= 3 && _mtype[1] !== "messageContextInfo" && _mtype[1]) || _mtype[_mtype.length - 1];
            const chat = client.decodeJid(message.key.remoteJid || message.message?.senderKeyDistributionMessage?.groupId || "");
            if (message.message?.[mtype]?.contextInfo?.quotedMessage) {
              const context = message.message[mtype].contextInfo;
              let participant = client.decodeJid(context.participant);
              const remoteJid = client.decodeJid(context.remoteJid || participant);
              if (remoteJid && remoteJid !== "status@broadcast") {
                // A copy to keep: the message itself goes on to smsg and the plugins, where m.quoted brings the quoted
                // message as it came, with its own mentions (.ttp and .tts name them).
                const quoted = copiaJSON(context.quotedMessage);
                let qMtype = Object.keys(quoted)[0];
                if (qMtype === "conversation") {
                  quoted.extendedTextMessage = { text: quoted[qMtype] };
                  delete quoted.conversation;
                  qMtype = "extendedTextMessage";
                }
                if (!quoted[qMtype].contextInfo) quoted[qMtype].contextInfo = {};
                if (!quoted[qMtype].contextInfo.mentionedJid) quoted[qMtype].contextInfo.mentionedJid = [];
                const isGroup = remoteJid.endsWith("g.us");
                if (isGroup && !participant) participant = remoteJid;
                const qM = {
                  key: {
                    remoteJid,
                    fromMe: areJidsSameUser(client.user.jid, remoteJid),
                    id: context.stanzaId,
                    participant,
                  },
                  message: quoted,
                  ...(isGroup ? { participant } : {}),
                };
                let qChats = client.chats[participant];
                if (!qChats) qChats = client.chats[participant] = { id: participant, isChats: !isGroup };
                if (!qChats.messages) qChats.messages = {};
                if (!qChats.messages[context.stanzaId] && !qM.key.fromMe) qChats.messages[context.stanzaId] = qM;
                let qChatsMessages;
                if ((qChatsMessages = Object.entries(qChats.messages)).length > 40) qChats.messages = Object.fromEntries(qChatsMessages.slice(30, qChatsMessages.length));
              }
            }
            if (!chat || chat === "status@broadcast") return;
            const isGroup = chat.endsWith("@g.us");
            let chats = client.chats[chat];
            if (!chats) {
              if (isGroup) await client.insertAllGroup().catch(console.error);
              chats = client.chats[chat] = { id: chat, isChats: true, ...(client.chats[chat] || {}) };
            }
            let sender;
            if (isGroup) {
              // metadataDe fills client.chats[chat] itself (in place, so the reference held above stays valid).
              if (!chats.subject || !chats.metadata) await metadataDe(client, chat);
              sender = client.decodeJid((message.key?.fromMe && client.user.id) || message.participant || message.key?.participant || chat || "");
              if (sender !== chat) {
                let chats = client.chats[sender];
                if (!chats) chats = client.chats[sender] = { id: sender };
                if (!chats.name) chats.name = message.pushName || chats.name || "";
              }
            } else if (!chats.name) chats.name = message.pushName || chats.name || "";
            if (["senderKeyDistributionMessage", "messageContextInfo"].includes(mtype)) return;
            chats.isChats = true;
            if (!chats.messages) chats.messages = {};
            const fromMe = message.key.fromMe || areJidsSameUser(sender || chat, client.user.id);
            if (!["protocolMessage"].includes(mtype) && !fromMe && Number(message.messageStubType) !== WAMessageStubType.CIPHERTEXT && message.message) {
              delete message.message.messageContextInfo;
              delete message.message.senderKeyDistributionMessage;
              chats.messages[message.key.id] = copiaJSON(message);
              let chatsMessages;
              if ((chatsMessages = Object.entries(chats.messages)).length > 40) chats.messages = Object.fromEntries(chatsMessages.slice(30, chatsMessages.length));
            }
          } catch (e) {
            console.error(e);
          }
        },
      },
      serializeM: {
        value(m) {
          return smsg(client, m);
        },
      },
    });
    function bind(client) {
      if (!client.chats) client.chats = {};
    }

    // Who the bot is, as the rest of the bot reads it: client.user.jid, its number without the device, and .lid, its
    // LID the same way (what the bot keeps of itself goes under it). Baileys's own is its credentials' "me", which
    // since 7.2 client.user gives live (Socket/index.js), with this device in the LID ("…:5@lid") once the server says
    // it at each connection. So a view of it on every read, never written back: "me" is Baileys's own, and goes to the
    // session (sesion.js). It used to be written over, which with a live "me" left the LID without its device in the
    // credentials until the server sent it again.
    const credenciales = sock.authState?.creds;
    if (credenciales) {
      Object.defineProperty(sock, "user", {
        configurable: true,
        enumerable: true,
        get() {
          const me = credenciales.me;
          return me && { ...me, jid: cleanId(me.id), lid: cleanId(me.lid) };
        },
      });
    }
    bind(sock);
    return sock;
  };
}

// A message the bot keeps (pushMessage: each chat's last ones under that chat, and the quoted ones under their
// author, with no record of the group they came from), by id. With "chat", only that chat's own: the anti-delete used
// to look in every chat, so a forged deletion in one group could bring out a message from another.
export function mensajeGuardado(chats, messageID, chat = null) {
  if (chat) return chats?.[chat]?.messages?.[messageID];
  return Object.entries(chats || {})
    .filter(([_, { messages }]) => typeof messages === "object")
    .find(([_, { messages }]) => Object.entries(messages).find(([k, v]) => k === messageID || v.key?.id === messageID))?.[1].messages?.[messageID];
}

// A sticker with sound comes wrapped, { audioStickerMessage: { message: { stickerMessage } } } (Baileys 7.2.1 on), its
// sound being the sticker's audioMessage. Its type (m.mtype) was the wrapper's and m.msg the wrapper, which carries no
// contextInfo: to every hook it was no sticker, and it answered nobody. Taken out, it's a sticker with its sound
// inside, and a forward wraps it again (Baileys' generateWAMessageContent), the anti-delete's too. In place, on what
// Baileys handed over, ahead of everything that keeps or reads it (transporte.js).
export function desenvolverStickerConSonido(message) {
  const sticker = message?.audioStickerMessage?.message?.stickerMessage;
  if (!sticker) return;
  delete message.audioStickerMessage;
  message.stickerMessage = sticker;
}

export function smsg(client, m) {
  if (!m) return m;
  const M = proto.WebMessageInfo;
  m = M.create(m);
  m.client = client;
  let protocolMessageKey;
  if (m.message) {
    if (m.mtype === "protocolMessage" && m.msg.key) {
      protocolMessageKey = m.msg.key;
      if (!protocolMessageKey.participant || protocolMessageKey.participant === "status_me") protocolMessageKey.participant = m.sender;
      protocolMessageKey.fromMe = client.decodeJid(protocolMessageKey.participant) === client.decodeJid(client.user.id);
      if (!protocolMessageKey.fromMe && protocolMessageKey.remoteJid === client.decodeJid(client.user.id)) protocolMessageKey.remoteJid = m.sender;
    }
    if (m.quoted) if (!m.quoted.mediaMessage) delete m.quoted.download;
  }
  if (!m.mediaMessage) delete m.download;
  try {
    if (protocolMessageKey && m.mtype === "protocolMessage") client.ev.emit("message.delete", protocolMessageKey);
  } catch (e) {
    console.error(e);
  }
  return m;
}

// Gives the messages all of the above: on the class Baileys makes them with, so it's done once in a process, however
// many times it's called.
let serializados = false;
export function serialize() {
  if (serializados) return proto.WebMessageInfo.prototype;
  serializados = true;
  const MediaType = ["imageMessage", "videoMessage", "audioMessage", "stickerMessage", "documentMessage"];
  // The media a message carries, alone under its type ({ stickerMessage: {...} }), or null. A group message can bring
  // the sender's key ahead of what it carries ({ senderKeyDistributionMessage, stickerMessage, messageContextInfo }:
  // the first one someone sends there after their key changes), and its first key taken as the type left a sticker
  // with no media in it: m.download() gave null, and the group's stickers hook broke on it.
  const soloMedia = (message) => {
    const tipo = message ? Object.keys(message).find((k) => !["senderKeyDistributionMessage", "messageContextInfo"].includes(k)) : null;
    return MediaType.includes(tipo) ? { [tipo]: message[tipo] } : null;
  };
  return Object.defineProperties(proto.WebMessageInfo.prototype, {
    client: {
      value: undefined,
      enumerable: false,
      writable: true,
    },
    id: {
      get() {
        return this.key?.id;
      },
    },
    isBaileys: {
      get() {
        return ((this?.fromMe || areJidsSameUser(this.client?.user.id, this.sender)) && this.id.startsWith("3EB0") && (this.id.length === 20 || this.id.length === 22 || this.id.length === 12)) || false;
      },
    },
    chat: {
      get() {
        const keys = [this.key?.remoteJid, this.key?.remoteJidAlt, this.key?.participant, this.key?.participantAlt].filter(Boolean);

        // 1. Prioridad: grupos
        const group = keys.find((j) => j.endsWith("@g.us"));
        if (group) return group;

        // 2. Prioridad: status
        const status = keys.find((j) => j === "status@broadcast");
        if (status) return status;

        // 3. NEW PRIORITY: LIDs before regular users
        const lid = keys.find((j) => j.endsWith("@lid"));
        if (lid) return lid;

        // 4. Now the regular users (@s.whatsapp.net), last
        const user = keys.find((j) => j.endsWith("@s.whatsapp.net"));
        if (user) return user;

        // If it finds nothing, it returns an empty string
        return "";
      },
      enumerable: true,
    },
    isGroup: {
      get() {
        return this.chat.endsWith("@g.us");
      },
      enumerable: true,
    },
    sender: {
      get() {
        const cleanBotJid = cleanId(this.client.user.id);
        const cleanBotLid = cleanId(this.client.user.lid);
        // Without the device ("…:12@lid"): Baileys takes it out of a message's key (Utils/process-message.js,
        // cleanMessage) but not out of a group notice's, and with it the person was someone else, with a row of their
        // own that could take their number away from the real one (syncUserInfo).
        const keys = [this.key?.remoteJid, this.key?.remoteJidAlt, this.key?.participant, this.key?.participantAlt].filter(Boolean).map(cleanId);
        const isFromMe = this.key?.fromMe || keys.some((k) => k === cleanBotJid || k === cleanBotLid);

        // If it's fromMe, return the user's clean lid
        if (isFromMe) {
          return cleanBotLid;
        }

        // 1. Prioridad: usuarios LID
        const lid = keys.find((j) => j.endsWith("@lid"));
        if (lid) return lid;

        // 2. Prioridad: usuarios jids
        const jid = keys.find((j) => j.endsWith("@s.whatsapp.net"));
        if (jid) return jid;

        return "";
      },
      enumerable: true,
    },
    senderJid: {
      get() {
        const cleanBotJid = cleanId(this.client.user.id);
        const cleanBotLid = cleanId(this.client.user.lid);
        const keys = [this.key?.remoteJid, this.key?.remoteJidAlt, this.key?.participant, this.key?.participantAlt].filter(Boolean).map(cleanId); // without the device, as sender
        const isFromMe = this.key?.fromMe || keys.some((k) => k === cleanBotJid || k === cleanBotLid);

        if (isFromMe) {
          return cleanBotJid;
        }

        const jid = keys.find((j) => j.endsWith("@s.whatsapp.net"));
        return jid || "";
      },
      enumerable: true,
    },
    fromMe: {
      get() {
        const cleanBotJid = cleanId(this.client.user.id);
        const cleanBotLid = cleanId(this.client.user.lid);
        return this.key?.fromMe || this.sender === cleanBotJid || this.sender === cleanBotLid || false;
      },
    },
    mtype: {
      get() {
        if (!this.message) return "";
        const type = Object.keys(this.message);
        return (!["senderKeyDistributionMessage", "messageContextInfo"].includes(type[0]) && type[0]) || (type.length >= 3 && type[1] !== "messageContextInfo" && type[1]) || type[type.length - 1];
      },
      enumerable: true,
    },
    msg: {
      get() {
        if (!this.message) return null;
        return this.message[this.mtype];
      },
    },
    mediaMessage: {
      get() {
        if (!this.message) return null;
        return soloMedia((this.msg?.url || this.msg?.directPath ? this.message : extractMessageContent(this.message)) || null);
      },
      enumerable: true,
    },
    mediaType: {
      get() {
        let message;
        if (!(message = this.mediaMessage)) return null;
        return Object.keys(message)[0];
      },
      enumerable: true,
    },
    quoted: {
      get() {
        const self = this;
        const msg = self.msg;
        const contextInfo = msg?.contextInfo;
        const quoted = contextInfo?.quotedMessage;
        if (!msg || !contextInfo || !quoted) return null;
        const type = Object.keys(quoted)[0];
        const q = quoted[type];
        const text = typeof q === "string" ? q : q.text;
        // Whether the quoted message is another chat's: a reply in private to a group's message or to a status, or a
        // remoteJid forged by whoever quotes. The chat's own address, in either of its formats, isn't another.
        const deOtroChat = () => {
          const suyo = contextInfo.remoteJid ? decodeJid(contextInfo.remoteJid) : "";
          return Boolean(suyo) && ![self.chat, self.key?.remoteJid, self.key?.remoteJidAlt].filter(Boolean).map(decodeJid).includes(suyo);
        };
        return Object.defineProperties(copiaJSON(typeof q === "string" ? { text: q } : q), {
          mtype: {
            get() {
              return type;
            },
            enumerable: true,
          },
          mediaMessage: {
            get() {
              return soloMedia((q.url || q.directPath ? quoted : extractMessageContent(quoted)) || null);
            },
            enumerable: true,
          },
          mediaType: {
            get() {
              let message;
              if (!(message = this.mediaMessage)) return null;
              return Object.keys(message)[0];
            },
            enumerable: true,
          },
          id: {
            get() {
              return contextInfo.stanzaId;
            },
            enumerable: true,
          },
          chat: {
            get() {
              return contextInfo.remoteJid || self.chat;
            },
            enumerable: true,
          },
          isBaileys: {
            get() {
              return ((this?.fromMe || areJidsSameUser(this.client?.user.id, this.sender)) && this.id.startsWith("3EB0") && (this.id.length === 20 || this.id.length === 22 || this.id.length === 12)) || false;
            },
            enumerable: true,
          },
          sender: {
            get() {
              return decodeJid(contextInfo.participant || this.chat || "");
            },
            enumerable: true,
          },
          fromMe: {
            get() {
              const cleanBotJid = cleanId(self.client.user.id);
              const cleanBotLid = cleanId(self.client.user.lid);
              return this.sender === cleanBotJid || this.sender === cleanBotLid || false;
            },
            enumerable: true,
          },
          text: {
            get() {
              return text || this.caption || this.contentText || this.selectedDisplayText || "";
            },
            enumerable: true,
          },
          name: {
            get() {
              const sender = this.sender;
              return sender ? self.client?.getName(sender) : null;
            },
            enumerable: true,
          },
          // What's attached to it, as m.adjunto.
          adjunto: {
            get() {
              return adjuntoEn(quoted);
            },
          },
          vM: {
            get() {
              return proto.WebMessageInfo.create({
                key: {
                  fromMe: this.fromMe,
                  remoteJid: this.chat,
                  id: this.id,
                },
                message: quoted,
                ...(self.isGroup ? { participant: this.sender } : {}),
              });
            },
          },
          fakeObj: {
            get() {
              return this.vM;
            },
          },
          download: {
            // Always a promise, like the message's own below: null when there's no media in it.
            async value(saveToFile = false) {
              const mediaMessage = this.mediaMessage;
              if (!mediaMessage) return null;
              const mtype = this.mediaType;
              return self.client?.downloadM(mediaMessage[mtype], mtype.replace(/message/i, ""), saveToFile);
            },
            enumerable: true,
            configurable: true,
          },
          sendText: {
            value(text, chatId, options) {
              return self.client?.sendText(chatId ? chatId : this.chat, text, this.vM, options);
            },
            enumerable: true,
          },
          copy: {
            value() {
              return smsg(self.client, copiaProto(proto.WebMessageInfo, this.vM));
            },
            enumerable: true,
          },
          forward: {
            value(jid, force = false, options) {
              return self.client?.sendMessage(
                jid,
                {
                  forward: this.vM,
                  force,
                  ...options,
                },
                { ...options },
              );
            },
            enumerable: true,
          },
          copyNForward: {
            value(jid, forceForward = false, options) {
              return self.client?.copyNForward(jid, this.vM, forceForward, options);
            },
            enumerable: true,
          },
          cMod: {
            value(jid, text = "", sender = this.sender, options = {}) {
              return self.client?.cMod(jid, this.vM, text, sender, options);
            },
            enumerable: true,
          },
          // Deleted or reacted to only in the chat of the message that quotes it. The quote's remoteJid is written by
          // whoever quotes: a forged one, naming a message of another group where the bot is an admin, made .del and
          // .kick delete it there, anyone's, from a group where the one asking was only a moderator.
          delete: {
            async value() {
              if (deOtroChat()) return null;
              return self.client?.sendMessage(self.chat, { delete: { remoteJid: self.chat, fromMe: false, id: contextInfo?.stanzaId, participant: contextInfo?.participant } });
            },
            enumerable: true,
          },
          react: {
            async value(text) {
              if (deOtroChat()) return null;
              return self.client?.sendMessage(self.chat, { react: { text, key: this.vM.key } });
            },
            enumerable: true,
          },
        });
      },
      enumerable: true,
    },
    _text: {
      value: null,
      writable: true,
    },
    text: {
      get() {
        const msg = this.msg;
        const text = (typeof msg === "string" ? msg : msg?.text) || msg?.caption || msg?.selectedButtonId || msg?.selectedId || ""; // the second-to-last is for buttons
        return typeof text === "string" ? text : "";
      },
      set(str) {
        this._text = str;
      },
      enumerable: true,
    },
    mentionedJid: {
      get() {
        return (this.msg?.contextInfo?.mentionedJid?.length && this.msg.contextInfo.mentionedJid) || [];
      },
      enumerable: true,
    },
    // What it brings besides its text (contenido.js), each null when it isn't one or brings none: { tipo, contenido,
    // unaVez, bytes, segundos }, { id, contenido, texto }, { id } and { de, album }.
    adjunto: {
      get() {
        return adjuntoEn(this.message);
      },
      enumerable: true,
    },
    edicion: {
      get() {
        return edicionDe(this.message);
      },
      enumerable: true,
    },
    borrado: {
      get() {
        return borradoDe(this.message);
      },
      enumerable: true,
    },
    // As it came in (_pieza, transporte.js), since pushMessage takes that part off the message.
    pieza: {
      get() {
        return this._pieza || piezaDe(this.message);
      },
      enumerable: true,
    },
    name: {
      get() {
        return (!nullish(this.pushName) && this.pushName) || this.client?.getName(this.sender);
      },
      enumerable: true,
    },
    download: {
      // Always a promise, null when there's no media in it: a bare null broke `m.download?.().catch(...)` with "Cannot
      // read properties of null (reading 'catch')".
      async value(saveToFile = false) {
        const mediaMessage = this.mediaMessage;
        if (!mediaMessage) return null;
        const mtype = this.mediaType;
        return this.client?.downloadM(mediaMessage[mtype], mtype.replace(/message/i, ""), saveToFile);
      },
      enumerable: true,
      configurable: true,
    },
    sendText: {
      value(text, chatId, options) {
        return this.client?.sendText(chatId ? chatId : this.chat, text, this, options);
      },
    },
    copy: {
      value() {
        return smsg(this.client, copiaProto(proto.WebMessageInfo, this));
      },
      enumerable: true,
    },
    forward: {
      value(jid, force = false, options = {}) {
        return this.client?.sendMessage(
          jid,
          {
            forward: this,
            force,
            ...options,
          },
          { ...options },
        );
      },
      enumerable: true,
    },
    copyNForward: {
      value(jid, forceForward = false, options = {}) {
        return this.client?.copyNForward(jid, this, forceForward, options);
      },
      enumerable: true,
    },
    cMod: {
      value(jid, text = "", sender = this.sender, options = {}) {
        return this.client?.cMod(jid, this, text, sender, options);
      },
      enumerable: true,
    },
    delete: {
      value() {
        return this.client?.sendMessage(this.chat, { delete: this.key });
      },
      enumerable: true,
    },
    react: {
      // opciones: the send's options, for the turn a reaction asks for (opciones.turno, envios.js).
      value(text, opciones) {
        const contenido = { react: { text, key: this.key } };
        return opciones ? this.client?.sendMessage(this.chat, contenido, opciones) : this.client?.sendMessage(this.chat, contenido);
      },
      enumerable: true,
    },
  });
}

// "123:4@lid" → "123@lid": strips the device suffix from the jid. It's what client.decodeJid and m.sender use.
function decodeJid(jid) {
  if (!/:\d+@/i.test(jid)) return jid.trim();
  const decode = jidDecode(jid) || {};
  return ((decode.user && decode.server && `${decode.user}@${decode.server}`) || jid).trim();
}

function nullish(args) {
  return !(args !== null && args !== undefined);
}

function cleanId(id) {
  if (/:\d+@/gi.test(id)) {
    const parts = id.split(":");
    return `${parts[0]}@${id.split("@")[1]}`.trim();
  }
  return id?.trim();
}
