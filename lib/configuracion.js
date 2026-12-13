import fs from "fs";
import toml from "@iarna/toml";

// The bot's settings, in one place: what config.toml says (the bot's number, the AI keys, the owners, the
// voice, the channel, the group's card and the hive) and the version in package.json. They used to be globals that
// arranque.js put on globalThis and some twenty files read off it: a test had to set up each one a file read, and one
// it forgot was undefined with no complaint.
//
// Nothing is read on import: main.js loads them before anything else (arranque.js calls cargarConfiguracion), and the
// tests, which never read a config.toml nor its keys, set here the ones they need. .addowner changes the owners here
// as well as in config.toml.

// The settings out of a parsed config.toml: without a key, what the bot does with it unset (no AI, no card).
function desde(config) {
  return {
    // Without "+", spaces or dashes. Empty to pair with a QR code.
    numberBot: config.numberBot || "",
    geminiApiKey: config.geminiApiKey || "",
    groqApiKey: config.groqApiKey || "",
    cerebrasApiKey: config.cerebrasApiKey || "",
    openrouterApiKey: config.openrouterApiKey || "",
    nvidiaApiKey: config.nvidiaApiKey || "",
    // The Gemini models to try, in order ([gemini] modelos). Empty = the defaults in lib/gemini.js. On a paid key every
    // token costs, so an owner can keep the bot on Flash Lite without touching the code.
    gemini: { modelos: Array.isArray(config.gemini?.modelos) ? config.gemini.modelos.filter((m) => typeof m === "string" && m.trim()) : [] },
    // The Sunday paper's picture ([pueblo]: ilustraciones, ilustraciones_mes, modelo_imagen), as config.toml has it:
    // lib/pueblo-diario.js reads it, off unless ilustraciones = true.
    pueblo: config.pueblo || {},
    // The hive this install may be connected to ([colmena] servidor): the address of its server, as config.toml has
    // it. Empty = none: lib/colmena.js reads it, and sends nothing until the owner connects (.colmena conectar).
    colmena: { servidor: config.colmena?.servidor || "" },
    // More hives, each in a section with its name ([colmenas.<nombre>] servidor): { nombre: { servidor } }, as
    // config.toml has them. lib/colmena.js checks the names and the addresses.
    colmenas: Object.fromEntries(
      Object.entries(config.colmenas && typeof config.colmenas === "object" ? config.colmenas : {})
        .filter(([, suya]) => suya && typeof suya === "object")
        .map(([nombre, suya]) => [nombre, { servidor: typeof suya.servidor === "string" ? suya.servidor : "" }]),
    ),
    // What .faggi answers.
    textoFaggi: config.textofaggi || "",
    // Claudia's voice for the voice notes (.voz) and .tts: the edge-tts voice, rate and pitch (lib/voz.js, [voz]).
    vozConfig: config.voz || {},
    // The owners' numbers, without "+", spaces or dashes.
    owners: config.owners || [""],
    // The default for groups with no explicit .claudia mensajes decision of their own: "off" leaves every
    // group silent until the bot's owner turns its messages on there, "on" talking. "" (no key) is that same
    // talking default, from the group itself: an owner's on/off there always wins over this (lib/apagado.js).
    mensajes: config.mensajes === "off" || config.mensajes === "on" ? config.mensajes : "",
    // The WhatsApp channel for the link at the foot of what the bot sends (lib/canal.js): [canal], with enlace =
    // "https://whatsapp.com/channel/..." and, optionally, nombre = "..." to show a name other than its own. main.js
    // asks WhatsApp for the channel's ID on connect and keeps it in lib/conexion.js (canal).
    canalConfig: { enlace: config.canal?.enlace || "", nombre: config.canal?.nombre || "" },
    // The group's link at the foot of the photos, videos and documents the bot sends, [tarjetaGrupo], at most once every
    // 10 minutes in each chat (lib/canal.js, tocaElLink): without "enlace" they go out without it. It replaced the fake
    // channel attribution SawBot shipped with, whose ID was its author's.
    tarjetaGrupo: {
      titulo: config.tarjetaGrupo?.titulo || "ClaudIA :)",
      cuerpo: config.tarjetaGrupo?.cuerpo || "Unite al grupo",
      enlace: config.tarjetaGrupo?.enlace || "",
    },
    // "v" and package.json's version (cargarConfiguracion), so there aren't two different numbers around.
    botVersion: "",
  };
}

export const configuracion = desde({});

// config.toml and package.json, from the folder the bot runs in (where .addowner writes config.toml), into
// configuracion. Without config.toml, or with one that doesn't parse, it says so and the bot runs with nothing set.
export function cargarConfiguracion() {
  let config = {};
  try {
    config = toml.parse(fs.readFileSync("config.toml", "utf8"));
  } catch (error) {
    console.error("Error al cargar config.toml:", error.message);
  }
  if (config.mensajes !== undefined && config.mensajes !== "on" && config.mensajes !== "off")
    console.error(`[config] mensajes = ${JSON.stringify(config.mensajes)} no vale: va "on", "off" o ninguna; se ignora.`);
  let version = "3.0.0";
  try {
    version = JSON.parse(fs.readFileSync("package.json", "utf8")).version || version;
  } catch (error) {
    console.error("No se pudo leer la versión de package.json:", error.message);
  }
  return Object.assign(configuracion, desde(config), { botVersion: `v${version}` });
}
