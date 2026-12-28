// Provedores de modelo do Pi (~/.pi/agent/models.json).
// O arquivo é a fonte de verdade: o Pi CLI lê os mesmos dados e o OPIN BOT só edita.
// A chave nunca volta para o cliente; só hasKey e os quatro últimos caracteres.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const NAME_RE = /^[a-z0-9][a-z0-9._-]{0,39}$/i;
// Nomes que colidem com provedores embutidos do Pi: o CLI ignora a entrada
// custom com esse nome, então recusamos com aviso em vez de aceitar em silêncio.
const RESERVED_NAMES = new Set([
  "nvidia", "openai", "anthropic", "google", "openrouter", "groq", "xai", "mistral", "deepseek", "azure"
]);
const API_KINDS = ["openai-completions", "openai-responses", "anthropic-messages", "google-generative-ai"];

const DEFAULT_SCHEMA = "https://raw.githubusercontent.com/badlogic/pi-mono/main/packages/coding-agent/src/config/models.json";

export function modelsFilePath(home = os.homedir()) {
  return path.join(home, ".pi", "agent", "models.json");
}

function readRaw(filePath) {
  let raw = {};
  try {
    raw = JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (err) {
    if (err.code !== "ENOENT") throw new Error("models.json ilegível: " + err.message);
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) raw = {};
  if (!raw.providers || typeof raw.providers !== "object" || Array.isArray(raw.providers)) raw.providers = {};
  if (!raw.$schema) raw.$schema = DEFAULT_SCHEMA;
  return raw;
}

function writeRaw(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n", "utf8");
  fs.renameSync(tmp, filePath);
}

function maskKey(apiKey) {
  const key = typeof apiKey === "string" ? apiKey : "";
  return { hasKey: key.length > 0, apiKeyLast4: key.length >= 4 ? key.slice(-4) : "" };
}

function clampInt(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

const RESERVED_MODEL_KEYS = new Set(["id", "name", "input", "contextWindow", "maxTokens", "reasoning", "cost"]);

function normalizeModel(raw) {
  const item = typeof raw === "string" ? { id: raw } : raw;
  if (!item || typeof item !== "object" || Array.isArray(item)) return null;
  const id = typeof item.id === "string" ? item.id.trim().slice(0, 160) : "";
  if (!id) return null;
  const out = {};
  for (const key of Object.keys(item)) {
    if (RESERVED_MODEL_KEYS.has(key) || key === "__proto__" || key === "prototype" || key === "constructor") continue;
    out[key] = item[key];
  }
  out.id = id;
  out.name = typeof item.name === "string" && item.name.trim() ? item.name.trim().slice(0, 120) : id;
  const input = Array.isArray(item.input)
    ? item.input.filter((v) => v === "text" || v === "image").filter((v, i, a) => a.indexOf(v) === i)
    : [];
  out.input = input.length ? input : ["text"];
  if (item.contextWindow != null) out.contextWindow = clampInt(item.contextWindow, 1, 100000000, 128000);
  if (item.maxTokens != null) out.maxTokens = clampInt(item.maxTokens, 1, 10000000, 16384);
  if (item.reasoning !== undefined) out.reasoning = item.reasoning === true;
  if (item.cost && typeof item.cost === "object" && !Array.isArray(item.cost)) {
    const cost = {};
    for (const key of Object.keys(item.cost)) {
      if (key === "__proto__" || key === "prototype" || key === "constructor") continue;
      cost[key] = item.cost[key];
    }
    for (const field of ["input", "output", "cacheRead", "cacheWrite"]) {
      if (item.cost[field] == null || item.cost[field] === "") {
        if (field in cost) delete cost[field];
        continue;
      }
      const n = Number(item.cost[field]);
      if (Number.isFinite(n) && n >= 0) cost[field] = n;
      else delete cost[field];
    }
    if (Object.keys(cost).length) out.cost = cost;
  }
  return out;
}

function normalizeProvider(name, raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const baseUrl = typeof raw.baseUrl === "string" ? raw.baseUrl.trim().slice(0, 400) : "";
  if (!/^https?:\/\//i.test(baseUrl)) return null;
  const api = API_KINDS.includes(raw.api) ? raw.api : "openai-completions";
  const models = Array.isArray(raw.models) ? raw.models.map(normalizeModel).filter(Boolean).slice(0, 100) : [];
  const out = { ...raw, baseUrl, api, models };
  if (typeof raw.apiKey !== "string") delete out.apiKey;
  return out;
}

function validateBaseUrl(input) {
  const raw = String(input || "").trim().slice(0, 400);
  if (!/^https?:\/\//i.test(raw)) {
    const err = new Error("baseUrl precisa começar com http:// ou https://");
    err.status = 400;
    throw err;
  }
  return raw.replace(/\/+$/, "");
}

function bad(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function publicProvider(name, raw) {
  const provider = normalizeProvider(name, raw);
  if (!provider) return null;
  const { apiKey, ...rest } = provider;
  return { name, ...rest, ...maskKey(apiKey) };
}

export function listProviders(filePath = modelsFilePath()) {
  const raw = readRaw(filePath);
  return Object.keys(raw.providers)
    .map((name) => publicProvider(name, raw.providers[name]))
    .filter(Boolean)
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function getProvider(filePath, name) {
  const raw = readRaw(filePath);
  if (!raw.providers[name]) return null;
  return publicProvider(name, raw.providers[name]);
}

export function addProvider(filePath, input = {}) {
  const name = String(input.name || "").trim();
  if (!NAME_RE.test(name)) throw bad("Nome de provedor inválido: use letras, números, ponto, hífen ou sublinhado");
  if (RESERVED_NAMES.has(name.toLowerCase())) {
    throw bad("Esse nome colide com um provedor embutido do Pi e seria ignorado. Use outro nome, como " + name + "_local.");
  }
  const raw = readRaw(filePath);
  if (raw.providers[name]) throw bad("Já existe um provedor com esse nome", 409);
  const baseUrl = validateBaseUrl(input.baseUrl);
  const models = Array.isArray(input.models) ? input.models.map(normalizeModel).filter(Boolean) : [];
  if (!models.length) throw bad("Informe pelo menos um modelo");
  const provider = {
    baseUrl,
    api: API_KINDS.includes(input.api) ? input.api : "openai-completions",
    models
  };
  if (typeof input.apiKey === "string" && input.apiKey.trim()) provider.apiKey = input.apiKey.trim();
  raw.providers[name] = provider;
  writeRaw(filePath, raw);
  return publicProvider(name, provider);
}

export function updateProvider(filePath, name, patch = {}) {
  const raw = readRaw(filePath);
  const existing = raw.providers[name];
  if (!existing) throw bad("Provedor não encontrado", 404);
  const next = { ...existing };
  if (patch.baseUrl !== undefined) next.baseUrl = validateBaseUrl(patch.baseUrl);
  if (patch.api !== undefined && API_KINDS.includes(patch.api)) next.api = patch.api;
  if (typeof patch.apiKey === "string" && patch.apiKey.trim()) next.apiKey = patch.apiKey.trim();
  if (patch.clearKey === true) delete next.apiKey;
  if (Array.isArray(patch.models)) next.models = patch.models.map(normalizeModel).filter(Boolean).slice(0, 100);
  const check = normalizeProvider(name, next);
  if (!check) throw bad("Provedor inválido depois da edição");
  raw.providers[name] = check;
  writeRaw(filePath, raw);
  return publicProvider(name, check);
}

export function deleteProvider(filePath, name) {
  const raw = readRaw(filePath);
  if (!raw.providers[name]) throw bad("Provedor não encontrado", 404);
  delete raw.providers[name];
  writeRaw(filePath, raw);
  return { ok: true, name };
}

export function modelKeyExists(filePath, provider, model) {
  const raw = readRaw(filePath);
  const entry = raw.providers[provider];
  if (!entry || !Array.isArray(entry.models)) return false;
  return entry.models.some((m) => m && m.id === model);
}
