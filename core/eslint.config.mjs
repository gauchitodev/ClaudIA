import { defineConfig } from "eslint/config";
import js from "@eslint/js";
import globals from "globals";
import fs from "node:fs";

// The core's own rules. ESLint goes by the configuration nearest to each file, so these are the ones for this folder
// wherever it is: inside a bot's repo, or in one of its own.

// What each part may import, besides Node's own modules: nothing of the bot's ever. What a bot is gets here through
// what it hands over.
const { dependencies } = JSON.parse(fs.readFileSync(new URL("./package.json", import.meta.url), "utf8"));
const PAQUETES = `(?:${Object.keys(dependencies).join("|")})(?:/|$)`;
const SOLO = (permitido, message) => ["error", { patterns: [{ regex: `^(?!node:|${permitido})`, message }] }];

const SIN_GLOBALTHIS = "The core keeps nothing on globalThis: two bots, or two versions of it, would share it. What a piece remembers goes inside what makes it (crear…).";

export default defineConfig([
  js.configs.recommended,

  {
    languageOptions: { globals: globals.node },
    rules: {
      "no-unused-vars": ["error", { args: "none", caughtErrors: "none", ignoreRestSiblings: true, varsIgnorePattern: "^_" }],
      "no-empty": ["error", { allowEmptyCatch: true }],
      // Always strict equality; "== null" is allowed because it covers null and undefined at once.
      eqeqeq: ["error", "always", { null: "ignore" }],
      "prefer-const": "error",
      "prefer-template": "error",
      "object-shorthand": "error",
      // The odd (zero-width) spaces people's keyboards put in, written in the regex that takes them out.
      "no-irregular-whitespace": ["error", { skipRegExps: true }],
    },
  },

  { files: ["*.js", "whatsapp/*.js"], rules: { "no-restricted-globals": ["error", { name: "globalThis", message: SIN_GLOBALTHIS }, { name: "global", message: SIN_GLOBALTHIS }] } },

  { files: ["*.js"], rules: { "no-restricted-imports": SOLO("\\./[a-z-]+\\.js$", "The engine imports only from itself and from Node: not WhatsApp's half of the core, nor a package, nor the bot.") } },
  {
    files: ["whatsapp/*.js"],
    rules: { "no-restricted-imports": SOLO(`\\./[a-z-]+\\.js$|\\.\\./conocidos\\.js$|${PAQUETES}`, "WhatsApp's half imports only from itself, ../conocidos.js, Node and the packages in package.json: not the engine, nor the bot.") },
  },
  { files: ["test/**"], rules: { "no-restricted-imports": SOLO(`\\.\\./(?:whatsapp/)?[a-z-]+\\.js$|\\./[a-z-]+\\.mjs$|${PAQUETES}|eslint$`, "The core's tests use the core and its packages, nothing of the bot's.") } },
]);
