// AI fallback for when Gemini doesn't answer: free providers with an OpenAI-compatible API.
// They're tried in order; each one only if its API key is in config.toml.
import { PERSONALIDAD } from "./gemini.js";
import { configuracion } from "./configuracion.js";
import { anotarUso, anotarSinCuota } from "./consumo-ia.js";

// Tried in this order, and each only if its key is in config.toml. If a model no longer exists it simply falls
// through to the next: the free tiers rotate often, so these names get updated here.
const PROVEEDORES = [
  {
    // Groq: free tier with no card, limited only by requests per minute. The llama 3.x models were retired on
    // 2026-08-16; these are the replacements their docs recommend (checked 2026-09-23 in the docs: listing the models
    // takes a key).
    nombre: "groq",
    url: "https://api.groq.com/openai/v1/chat/completions",
    key: () => configuracion.groqApiKey,
    modelos: ["openai/gpt-oss-120b", "qwen/qwen3.6-27b", "openai/gpt-oss-20b"],
  },
  {
    // OpenRouter: models ending in ":free" cost nothing. Capped at 20 requests a minute and ~200 a day.
    // The free list rotates often: check it without a key at https://openrouter.ai/api/v1/models (checked 2026-11-05:
    // nemotron-3-super and glm-5.2 stopped being free and answered 404).
    nombre: "openrouter",
    url: "https://openrouter.ai/api/v1/chat/completions",
    key: () => configuracion.openrouterApiKey,
    modelos: ["google/gemma-4-31b-it:free", "google/gemma-4-26b-a4b-it:free", "nvidia/nemotron-3.5-super-vl:free"],
  },
  {
    // NVIDIA NIM: free with a developer programme account, ~40 requests a minute.
    // The catalogue can be checked without a key at https://integrate.api.nvidia.com/v1/models (checked 2026-09-23).
    nombre: "nvidia",
    url: "https://integrate.api.nvidia.com/v1/chat/completions",
    key: () => configuracion.nvidiaApiKey,
    modelos: ["google/gemma-4-31b-it", "nvidia/nemotron-3-super-120b-a12b", "openai/gpt-oss-20b"],
  },
  {
    // Cerebras closed its free tier on 2026-08-17: with no credit loaded it returns 402. It stays last in case it gets
    // topped up. Its models can be checked without a key at https://api.cerebras.ai/public/v1/models: gemma-4-31b is
    // gone from it, and qwen-3.8-27b took its place (checked 2026-09-23).
    nombre: "cerebras",
    url: "https://api.cerebras.ai/v1/chat/completions",
    key: () => configuracion.cerebrasApiKey,
    modelos: ["gpt-oss-120b", "qwen-3.8-27b"],
  },
];

const TIMEOUT_MS = 20000;

// The reply without the reasoning a model may have left in it. Qwen on Groq, by default, starts its reply with its
// thinking between <think> tags (except in JSON mode), and Cerebras doesn't document what its Qwen does: that thinking
// would reach the group as part of Claudia's answer. "" when nothing but thinking is left, which is what a thought
// cut off by max_tokens looks like.
export function sinRazonamiento(texto) {
  if (typeof texto !== "string") return "";
  const limpio = texto.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  return /^<think>/i.test(limpio) ? "" : limpio;
}

// The JSON object in a reply, as text: the reply itself, without a code fence, or what goes from its first "{" to its
// last "}" when the model wrapped it in a sentence ("¡Dale! {...}"). null when there's no object to parse.
export function objetoJson(texto) {
  const limpio = String(texto).replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  for (const candidato of [limpio, limpio.slice(limpio.indexOf("{"), limpio.lastIndexOf("}") + 1)]) {
    try {
      const valor = JSON.parse(candidato);
      if (valor && typeof valor === "object" && !Array.isArray(valor)) return candidato;
    } catch {}
  }
  return null;
}

// Devuelve { ok, texto } o { ok: false, sinCuota, modeloInexistente, jsonNoSoportado }
async function llamarModelo(prov, modelo, texto, schema, usarJsonMode) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    let contenido = texto;
    if (schema) {
      // Unlike Gemini, here the model doesn't get the schema on its own: it has to be told.
      contenido += `\n\nRespondé ÚNICAMENTE con un objeto JSON válido (sin texto antes ni después, sin comillas de código) que cumpla exactamente este esquema:\n${JSON.stringify(schema)}`;
    }

    const body = {
      model: modelo,
      messages: [
        { role: "system", content: PERSONALIDAD },
        { role: "user", content: contenido },
      ],
      temperature: 0.9,
      max_tokens: 800,
    };
    if (schema && usarJsonMode) body.response_format = { type: "json_object" };
    // gpt-oss "thinks" before answering; at low effort it spends fewer tokens and replies faster.
    // The id may carry a provider prefix ("openai/gpt-oss-20b"), so the name is matched, not the start of the string.
    if (/(^|\/)gpt-oss/.test(modelo)) body.reasoning_effort = "low";

    const res = await fetch(prov.url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${prov.key()}` },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    // 429 = over the request limit; 402 = the account has no credit. In both cases retrying that model is pointless.
    if (res.status === 429 || res.status === 402) {
      anotarSinCuota(prov.nombre, modelo);
      return { ok: false, sinCuota: true };
    }
    if (!res.ok) {
      const detalle = (await res.text().catch(() => "")).slice(0, 300);
      console.log(`[${prov.nombre}] ${modelo} respondió ${res.status}: ${detalle}`);
      const esDeModelo = res.status === 404 || /model/i.test(detalle);
      const esDeJson = usarJsonMode && /response_format|json/i.test(detalle);
      return { ok: false, sinCuota: false, modeloInexistente: esDeModelo && !esDeJson, jsonNoSoportado: esDeJson };
    }

    const data = await res.json();
    anotarUso(prov.nombre, modelo, data?.usage); // for .consumo (lib/consumo-ia.js)
    let respuesta = sinRazonamiento(data?.choices?.[0]?.message?.content);
    if (!respuesta) return { ok: false, sinCuota: false }; // no reply, or only thinking: the next model gets a go
    if (schema) {
      respuesta = objetoJson(respuesta);
      // No object in it: the next model gets a go. The first non-empty reply used to be taken, and one that wasn't JSON
      // ended the chain and reached the chat as "se me trabó".
      if (!respuesta) {
        console.log(`[${prov.nombre}] ${modelo} no devolvió un objeto JSON, probando el siguiente...`);
        return { ok: false, sinCuota: false };
      }
    }
    return { ok: true, texto: respuesta };
  } catch (e) {
    console.log(`[${prov.nombre}] ${modelo} ${e.name === "AbortError" ? `no respondió en ${TIMEOUT_MS / 1000}s` : `excepción: ${e.message}`}`);
    return { ok: false, sinCuota: false };
  } finally {
    clearTimeout(timeoutId);
  }
}

// Devuelve { ok: true, texto, modelo } o { ok: false, texto: null, modelo: null, sinCuota }
export async function preguntarRespaldo(texto, opciones = {}) {
  const { schema = null } = opciones;
  let algunoSinCuota = false;

  for (const prov of PROVEEDORES) {
    if (!prov.key()) continue;

    for (const modelo of prov.modelos) {
      let r = await llamarModelo(prov, modelo, texto, schema, true);
      if (!r.ok && r.jsonNoSoportado) r = await llamarModelo(prov, modelo, texto, schema, false);
      if (r.ok) return { ok: true, texto: r.texto, modelo: `${prov.nombre}:${modelo}` };

      if (r.sinCuota) {
        algunoSinCuota = true;
        console.log(`[${prov.nombre}] ${modelo} sin cuota, probando el siguiente...`);
      } else if (r.modeloInexistente) {
        console.log(`[${prov.nombre}] ${modelo} ya no está disponible, probando el siguiente...`);
      }
    }
  }

  return { ok: false, texto: null, modelo: null, sinCuota: algunoSinCuota };
}
