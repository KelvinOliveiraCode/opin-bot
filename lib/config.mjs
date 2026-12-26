import fs from "node:fs";
import path from "node:path";

export const DEFAULT_CONFIG = {
  server: { host: "127.0.0.1", port: 4780 },
  model: {
    chat: { provider: "kilo1", model: "nvidia/nemotron-3.5-super-vl:free" },
    background: { provider: "antseed", model: "deepseek-v4.1-flash" },
    dailyCapUsd: 1
  },
  news: {
    prompt: "principais notícias de tecnologia, inteligência artificial e Brasil hoje",
    interests: "inteligência artificial, programação, economia, tecnologia",
    at: "08:00",
    enabled: true,
    limit: 12
  },
  briefing: { enabled: false, at: "08:00" },
  proactivity: { level: "normal", quietHours: ["23:00", "07:00"], dailyCap: 5 },
  browser: { profile: "main", relayUrl: "http://127.0.0.1:19988", approveSubmit: true },
  memory: { mode: "general+temp", autoUpdate: true },
  ui: { theme: "escuro", accent: "azul" }
};

export const UI_THEMES = ["claro", "escuro", "sistema"];
export const UI_ACCENTS = ["azul", "roxo", "violeta", "rosa", "laranja", "verde", "oliva", "branco"];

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

export function clampConfig(input = {}) {
  const cfg = deepMerge(DEFAULT_CONFIG, input);
  const port = Number(cfg.server.port);
  cfg.server.port = Number.isFinite(port) && port > 0 && port < 65536 ? port : DEFAULT_CONFIG.server.port;
  cfg.server.host = "127.0.0.1";
  cfg.news.at = normalizeTime(cfg.news.at);
  cfg.briefing.at = normalizeTime(cfg.briefing.at);
  cfg.news.limit = Math.min(30, Math.max(3, Number(cfg.news.limit) || 12));
  cfg.news.enabled = Boolean(cfg.news.enabled);
  cfg.model.dailyCapUsd = Math.max(0, Number(cfg.model.dailyCapUsd) || 0);
  for (const role of ["chat", "background"]) {
    const m = cfg.model[role] || {};
    if (typeof m.provider !== "string") m.provider = DEFAULT_CONFIG.model[role].provider;
    if (typeof m.model !== "string") m.model = DEFAULT_CONFIG.model[role].model;
    cfg.model[role] = m;
  }
  cfg.memory = { ...DEFAULT_CONFIG.memory, ...(cfg.memory || {}) };
  cfg.memory.autoUpdate = cfg.memory.autoUpdate !== false;
  cfg.ui = { ...DEFAULT_CONFIG.ui, ...(cfg.ui || {}) };
  cfg.ui.theme = UI_THEMES.includes(cfg.ui.theme) ? cfg.ui.theme : DEFAULT_CONFIG.ui.theme;
  cfg.ui.accent = UI_ACCENTS.includes(cfg.ui.accent) ? cfg.ui.accent : DEFAULT_CONFIG.ui.accent;
  return cfg;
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
