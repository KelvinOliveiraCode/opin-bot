import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const DEFAULT_CONFIG = {
  server: { host: "127.0.0.1", port: 4780 },
  model: {
    chat: { provider: "nim", model: "nvidia/nemotron-3.5-lightning-30b-a3b" },
    background: { provider: "nim", model: "nvidia/nemotron-3.5-lightning-30b-a3b" },
    fallbacks: [],
    prices: {},
    dailyCapUsd: 0,
    effort: "medium"
  },
  news: {
    prompt: "principais notícias de tecnologia, inteligência artificial e Brasil hoje",
    interests: "inteligência artificial, programação, economia, tecnologia",
    sourceMode: "auto",
    at: "08:00",
    times: ["08:00", "12:00", "18:00"],
    enabled: true,
    limit: 12
  },
  briefing: { enabled: true, at: "08:00", times: ["08:00"] },
  proactivity: { level: "normal", quietHours: ["23:00", "07:00"], dailyCap: 5, active: true, intervalMinutes: 30 },
  browser: { profile: "main", relayUrl: "http://127.0.0.1:19989", attachUrl: "", groupTabs: false, approveSubmit: true },
  memory: { mode: "general+temp", autoUpdate: true, shared: true },
  persona: {
    name: "OPIN BOT",
    language: "português do Brasil",
    tone: "direto, útil e sem enrolação",
    guidelines: ""
  },
  sandbox: { researchEnabled: true, maxFetchBytes: 200000, timeoutMs: 8000, tools: true },
  mcp: {
    stdio: {
      enabled: false,
      allowedCommands: [],
      pinnedVersion: null,
      installTimeoutMs: 180000,
      handshakeTimeoutMs: 30000,
      idleTimeoutMs: 900000,
    }
  },
  remote: { enabled: false, token: "" },
  approval: { mode: "ask", away: false, unattendedExpireMs: 1800000, policy: { connectors: "some", web: "some" } },
  ui: { theme: "escuro", accent: "azul", mascot: "antena" }
};

export const UI_THEMES = ["claro", "escuro", "sistema", "meia-noite", "oceano", "floresta", "areia", "papel", "contraste"];
export const UI_ACCENTS = ["azul", "roxo", "violeta", "rosa", "laranja", "verde", "oliva", "branco", "vermelho", "ciano"];
export const UI_MASCOTS = ["antena", "foguete", "olho", "nucleo", "coroa", "brasa"];
export const PROACTIVITY_LEVELS = ["baixo", "normal", "alto"];
export const MODEL_EFFORTS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];
export const NEWS_SOURCE_MODES = ["auto", "custom"];

export function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function deepMerge(base, override) {
  if (!isPlainObject(override)) return override === undefined ? base : override;
  const out = isPlainObject(base) ? { ...base } : {};
  for (const [key, value] of Object.entries(override)) {
    if (value === undefined) continue;
    out[key] = isPlainObject(value) && isPlainObject(out[key]) ? deepMerge(out[key], value) : value;
  }
  return out;
}

function clampInt(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function clampText(value, max) {
  return typeof value === "string" ? value.trim().slice(0, max) : null;
}

export function generateRemoteToken() {
  return crypto.randomBytes(24).toString("hex");
}

export function clampConfig(input = {}) {
  const rawInput = isPlainObject(input) ? input : {};
  const rawNews = isPlainObject(rawInput.news) ? rawInput.news : {};
  const rawBriefing = isPlainObject(rawInput.briefing) ? rawInput.briefing : {};
  const cfg = deepMerge(DEFAULT_CONFIG, rawInput);
  const port = Number(cfg.server.port);
  cfg.server.port = Number.isFinite(port) && port > 0 && port < 65536 ? port : DEFAULT_CONFIG.server.port;
  cfg.server.host = "127.0.0.1";
  cfg.news.at = normalizeTime(cfg.news.at);
  cfg.briefing.at = normalizeTime(cfg.briefing.at);
  cfg.news.sourceMode = NEWS_SOURCE_MODES.includes(cfg.news.sourceMode) ? cfg.news.sourceMode : "auto";
  const newsTimes = Array.isArray(rawNews.times) && rawNews.times.length ? rawNews.times : [cfg.news.at];
  cfg.news.times = normalizeTimes(newsTimes, cfg.news.at);
  cfg.news.at = cfg.news.times[0];
  const briefTimes = Array.isArray(rawBriefing.times) && rawBriefing.times.length ? rawBriefing.times : [cfg.briefing.at];
  cfg.briefing.times = normalizeTimes(briefTimes, cfg.briefing.at);
  cfg.briefing.at = cfg.briefing.times[0];
  cfg.briefing.enabled = Boolean(cfg.briefing.enabled);
  cfg.news.limit = Math.min(30, Math.max(3, Number(cfg.news.limit) || 12));
  cfg.news.enabled = Boolean(cfg.news.enabled);
  cfg.model.dailyCapUsd = Math.max(0, Number(cfg.model.dailyCapUsd) || 0);
  if (!MODEL_EFFORTS.includes(cfg.model.effort)) cfg.model.effort = "medium";
  for (const role of ["chat", "background"]) {
    const m = cfg.model[role] || {};
    if (typeof m.provider !== "string") m.provider = DEFAULT_CONFIG.model[role].provider;
    if (typeof m.model !== "string") m.model = DEFAULT_CONFIG.model[role].model;
    cfg.model[role] = m;
  }
  const fallbacks = Array.isArray(cfg.model.fallbacks) ? cfg.model.fallbacks : [];
  cfg.model.fallbacks = fallbacks
    .filter((item) => item && typeof item.provider === "string" && item.provider.trim() && typeof item.model === "string" && item.model.trim())
    .slice(0, 5)
    .map((item) => ({ provider: item.provider.trim().slice(0, 80), model: item.model.trim().slice(0, 120) }));
  const prices = {};
  if (isPlainObject(cfg.model.prices)) {
    for (const [key, value] of Object.entries(cfg.model.prices)) {
      if (!key || !isPlainObject(value)) continue;
      prices[String(key).trim().slice(0, 160)] = {
        inputPer1M: Math.max(0, Number(value.inputPer1M) || 0),
        outputPer1M: Math.max(0, Number(value.outputPer1M) || 0)
      };
    }
  }
  cfg.model.prices = prices;

  const pro = { ...DEFAULT_CONFIG.proactivity, ...(cfg.proactivity || {}) };
  pro.level = PROACTIVITY_LEVELS.includes(pro.level) ? pro.level : "normal";
  pro.dailyCap = clampInt(pro.dailyCap, 0, 20, DEFAULT_CONFIG.proactivity.dailyCap);
  pro.active = pro.active !== false;
  pro.intervalMinutes = clampInt(pro.intervalMinutes, 1, 1440, DEFAULT_CONFIG.proactivity.intervalMinutes);
  const quiet = Array.isArray(pro.quietHours) ? pro.quietHours : [];
  pro.quietHours = [normalizeTime(quiet[0]), normalizeTime(quiet[1])];
  cfg.proactivity = pro;

  cfg.memory = { ...DEFAULT_CONFIG.memory, ...(cfg.memory || {}) };
  cfg.memory.autoUpdate = cfg.memory.autoUpdate !== false;
  cfg.memory.shared = cfg.memory.shared !== false;

  const persona = { ...DEFAULT_CONFIG.persona, ...(cfg.persona || {}) };
  persona.name = clampText(persona.name, 40) || DEFAULT_CONFIG.persona.name;
  persona.language = clampText(persona.language, 60) || DEFAULT_CONFIG.persona.language;
  persona.tone = clampText(persona.tone, 200) || DEFAULT_CONFIG.persona.tone;
  persona.guidelines = clampText(persona.guidelines, 2000) || "";
  cfg.persona = persona;

  cfg.sandbox = {
    researchEnabled: cfg.sandbox?.researchEnabled !== false,
    maxFetchBytes: clampInt(cfg.sandbox?.maxFetchBytes, 1000, 2000000, DEFAULT_CONFIG.sandbox.maxFetchBytes),
    timeoutMs: clampInt(cfg.sandbox?.timeoutMs, 1000, 30000, DEFAULT_CONFIG.sandbox.timeoutMs),
    tools: cfg.sandbox?.tools !== false,
    browser: cfg.sandbox?.browser === true,
    fileWrite: cfg.sandbox?.fileWrite === "workspace" || cfg.sandbox?.fileWrite === "unbounded" ? cfg.sandbox.fileWrite : "memory-only",
    allowPrivateHosts: cfg.sandbox?.allowPrivateHosts === true
  };

  const remote = { ...DEFAULT_CONFIG.remote, ...(cfg.remote || {}) };
  remote.enabled = Boolean(remote.enabled);
  remote.token = typeof remote.token === "string" ? remote.token.trim().slice(0, 200) : "";
  if (remote.enabled && remote.token.length < 16) remote.token = generateRemoteToken();
  cfg.remote = remote;

  const browser = { ...DEFAULT_CONFIG.browser, ...(cfg.browser || {}) };
  browser.profile = /^[a-zA-Z0-9_-]{1,40}$/.test(String(browser.profile || "")) ? browser.profile : "main";
  browser.relayUrl =
    typeof browser.relayUrl === "string" && /^https?:\/\//.test(browser.relayUrl.trim())
      ? browser.relayUrl.trim().slice(0, 200)
      : DEFAULT_CONFIG.browser.relayUrl;
  // Instalações antigas usavam 19988, que agora é a porta do browse: migra o
  // valor antigo para 19989 para os dois conviverem.
  if (browser.relayUrl === "http://127.0.0.1:19988") browser.relayUrl = "http://127.0.0.1:19989";
  const attach = typeof browser.attachUrl === "string" ? browser.attachUrl.trim() : "";
  browser.attachUrl = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d{1,5})?$/.test(attach) ? attach : "";
  browser.approveSubmit = browser.approveSubmit !== false;
  browser.groupTabs = browser.groupTabs === true;
  cfg.browser = browser;

  cfg.ui = { ...DEFAULT_CONFIG.ui, ...(cfg.ui || {}) };
  cfg.ui.theme = UI_THEMES.includes(cfg.ui.theme) ? cfg.ui.theme : DEFAULT_CONFIG.ui.theme;
  cfg.ui.accent = UI_ACCENTS.includes(cfg.ui.accent) ? cfg.ui.accent : DEFAULT_CONFIG.ui.accent;
  cfg.ui.mascot = UI_MASCOTS.includes(cfg.ui.mascot) ? cfg.ui.mascot : DEFAULT_CONFIG.ui.mascot;

  const approval = { ...DEFAULT_CONFIG.approval, ...(cfg.approval || {}) };
  approval.mode = ["ask", "auto"].includes(approval.mode) ? approval.mode : "ask";
  approval.away = Boolean(approval.away);
  const policy = approval.policy && typeof approval.policy === "object" ? approval.policy : {};
  const modeOf = (value) => (value === "always" ? "always" : "some");
  approval.policy = { connectors: modeOf(policy.connectors), web: modeOf(policy.web) };
  approval.unattendedExpireMs = Math.max(
    60000,
    Number(approval.unattendedExpireMs) || DEFAULT_CONFIG.approval.unattendedExpireMs
  );
  cfg.approval = approval;
  return cfg;
}

export function normalizeTimes(value, fallback = "08:00") {
  const list = Array.isArray(value) ? value : typeof value === "string" ? value.split(/[,;\s]+/) : [];
  const first = typeof fallback === "string" && /^\d{1,2}:\d{1,2}$/.test(fallback.trim()) ? normalizeTime(fallback) : "08:00";
  const out = [];
  for (const item of list) {
    if (typeof item !== "string" || !/^\d{1,2}:\d{1,2}$/.test(item.trim())) continue;
    const t = normalizeTime(item);
    if (!out.includes(t)) out.push(t);
  }
  if (!out.length) out.push(first);
  out.sort();
  return out.slice(0, 12);
}

export function normalizeTime(value) {
  if (typeof value !== "string") return "08:00";
  const m = /^(\d{1,2}):(\d{1,2})$/.exec(value.trim());
  if (!m) return "08:00";
  const h = Math.min(23, Math.max(0, Number(m[1])));
  const min = Math.min(59, Math.max(0, Number(m[2])));
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

export function loadConfig(configPath) {
  let raw = {};
  try {
    raw = JSON.parse(fs.readFileSync(configPath, "utf8"));
  } catch (err) {
    if (err.code !== "ENOENT") throw err;
  }
  const cfg = clampConfig(raw);
  if (!fs.existsSync(configPath)) {
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    fs.writeFileSync(configPath, JSON.stringify(cfg, null, 2) + "\n", "utf8");
  }
  return cfg;
}

export function saveConfig(configPath, next) {
  const cfg = clampConfig(next);
  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  const tmp = `${configPath}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2) + "\n", "utf8");
  fs.renameSync(tmp, configPath);
  return cfg;
}
