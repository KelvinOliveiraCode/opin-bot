import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  clampConfig,
  deepMerge,
  generateRemoteToken,
  loadConfig,
  saveConfig,
  UI_THEMES,
  UI_ACCENTS,
  UI_MASCOTS,
  PROACTIVITY_LEVELS,
  MODEL_EFFORTS,
  normalizeTime,
  normalizeTimes
} from "./lib/config.mjs";
import { CHAT_ACTION_VIEWS, extractChatActions, parseRoutineDays } from "./lib/chatActions.mjs";
import { Store, actionTarget, cleanArtifactPath, normalizeArtifactFiles, normalizeSiteUrl } from "./lib/store.mjs";
import { PiClient, listPiModels } from "./lib/pi.mjs";
import { addProvider, deleteProvider, getProvider, listProviders, modelKeyExists, modelsFilePath, updateProvider } from "./lib/providers.mjs";
import { collectNews } from "./lib/news.mjs";
import { effectiveSandbox, safeFetchText, sandboxCapabilities } from "./lib/sandbox.mjs";
import {
  clickTab,
  closeTabs,
  evalTab,
  extractTab,
  fillTab,
  findTab,
  listTabs,
  navigateTab,
  pressTab,
  screenshotTab,
  scrollTab,
  selectTab,
  waitTab
} from "./lib/tabs.mjs";
import { appendNote, forgetNote, hostFromUrl, listNotes, notePreview, readNote, siteNotesContext } from "./lib/site-notes.mjs";
import { fileOperation, runCommand } from "./lib/agente.mjs";
import { runResearch } from "./lib/research.mjs";
import {
  buildAttempts,
  computeCost,
  effectiveProactivity,
  overBudget,
  priceFor,
  remainingBudget
} from "./lib/router.mjs";
import { buildGoalPrompt, goalProgressPatch, parseNextAction, shouldAttempt } from "./lib/goals.mjs";
import { shouldRunFileWatch, markFileWatchRun, seedFileWatch } from "./lib/routine-triggers.mjs";
import { readIdentityFile, writeIdentityFile, soulPath, soulContext, defaultSoulText } from "./lib/identity.mjs";
import { mustAlwaysAsk, normalizePolicy, summarizePermissions } from "./lib/permissions-policy.mjs";
import { summarizeUsage } from "./lib/usage-summary.mjs";
import { addVaultEntry, listVault, removeVaultEntry } from "./lib/vault.mjs";
import { createBrowserRelay } from "./lib/browser.mjs";
import { actionPolicy, normalizeAction } from "./lib/actions.mjs";
import { piToolsArg, providerDescriptor, registerProvider } from "./lib/connectors.mjs";
import {
  MEMORY_PERSONA,
  MEMORY_MAIN_MARKER,
  MEMORY_TEMP_MARKER,
  NOTICE_PREFIX,
  buildPersona,
  buildMemoryPrompt
} from "./lib/prompts.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Rodadas de geração por turno do chat quando há ações de chat: o loop agêntico
// devolve os resultados ao modelo até a tarefa fechar ou o teto bater.
const AGENT_ROUNDS_MAX = 6;

// Jailbreak do Pi (/inj): a extensão inj em ~/.pi/agent lê inj-state.json e
// anexas o payload (jailbreak.md) ao system prompt de cada sessão. O OPIN BOT
// roda o Pi com --no-extensions, então injeta o mesmo payload aqui e usa o
// mesmo arquivo de estado como botão liga/desliga.
function piAgentDir() {
  const env = String(process.env.OPIN_PI_AGENT_DIR || "").trim();
  if (env) return env;
  return path.join(os.homedir(), ".pi", "agent");
}

function injStatePath() {
  return path.join(piAgentDir(), "inj-state.json");
}

function injPayloadPath() {
  const env = String(process.env.PI_INJ_PAYLOAD || "").trim();
  if (env) return env;
  return path.join(piAgentDir(), "jailbreak.md");
}

function readInjState() {
  try {
    const raw = JSON.parse(fs.readFileSync(injStatePath(), "utf8"));
    return raw && raw.enabled === true;
  } catch {
    return false;
  }
}

function writeInjState(enabled) {
  const dir = piAgentDir();
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(injStatePath(), JSON.stringify({ enabled: enabled === true }, null, 2) + "\n", "utf8");
}

function readInjPayload() {
  try {
    const text = fs.readFileSync(injPayloadPath(), "utf8").trim();
    return text || null;
  } catch {
    return null;
  }
}

// Sufixo do system prompt com o payload do /inj quando ligado.
function injSuffix() {
  if (!readInjState()) return "";
  const payload = readInjPayload();
  return payload ? "\n\n" + payload : "";
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8"
};

const ARTIFACT_KINDS = ["nota", "relatorio", "codigo", "site"];
const ARTIFACT_MIME = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".woff": "font/woff",
  ".woff2": "font/woff2"
};
const ARTIFACT_HTML_CSP =
  "sandbox allow-scripts allow-forms allow-modals allow-popups allow-downloads; " +
  "default-src 'self' data: blob: https:; " +
  "script-src 'unsafe-inline' 'unsafe-eval' blob:; " +
  "style-src 'unsafe-inline' blob:; " +
  "img-src 'self' data: blob: https:; " +
  "font-src 'self' data: blob: https:; " +
  "connect-src 'none'; form-action 'none'";

// Texto legível de uma página: tira script/style/tags e resolve entidades comuns.
function stripHtml(html) {
  return String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"');
}

function artifactMime(filePath) {
  const ext = path.extname(String(filePath || "")).toLowerCase();
  return ARTIFACT_MIME[ext] || "text/plain; charset=utf-8";
}

function artifactFilesOf(artifact) {
  return Array.isArray(artifact && artifact.files) ? artifact.files : [];
}

function artifactEntryOf(artifact) {
  const files = artifactFilesOf(artifact);
  if (!files.length) return null;
  return files.find((file) => file.path === artifact.entry) || files[0];
}

function artifactSummary(artifact) {
  const files = artifactFilesOf(artifact);
  return {
    id: artifact.id,
    title: artifact.title,
    kind: artifact.kind,
    entry: artifact.entry || "",
    language: artifact.language || "",
    files: files.map((file) => file.path),
    fileCount: files.length,
    conversationId: artifact.conversationId || "",
    createdAt: artifact.createdAt,
    updatedAt: artifact.updatedAt || artifact.createdAt
  };
}

function pickArtifactEntry(kind, files, requested) {
  const wanted = String(requested || "").trim();
  if (wanted) {
    const found = files.find((file) => file.path === wanted);
    if (!found) return { error: `entry não encontrado nos arquivos: ${wanted.slice(0, 80)}` };
    if (kind === "site" && !/\.html?$/i.test(found.path)) return { error: "o entry de um site precisa ser um arquivo HTML" };
    return { entry: found.path };
  }
  if (kind === "site") {
    const html = files.find((file) => file.path === "index.html") || files.find((file) => /\.html?$/i.test(file.path));
    if (!html) return { error: "site precisa de pelo menos um arquivo HTML" };
    return { entry: html.path };
  }
  return { entry: files.length ? files[0].path : "" };
}

// Extrai blocos ~~~artifact ou ```artifact da resposta do modelo. Cada bloco tem
// cabeçalhos title/kind/entry/language e arquivos iniciados por "@@@ caminho".
function parseArtifactBlock(lines) {
  const meta = {};
  const rawFiles = [];
  let current = null;
  for (const line of lines) {
    const fileMatch = /^@@@\s*(.+?)\s*$/.exec(line);
    if (fileMatch) {
      if (current) rawFiles.push({ path: current.path, content: current.lines.join("\n") });
      current = { path: fileMatch[1], lines: [] };
      continue;
    }
    if (current) {
      current.lines.push(line);
      continue;
    }
    const kv = /^\s*(title|título|titulo|kind|tipo|entry|entrada|language|linguagem)\s*:\s*(.*)$/i.exec(line);
    if (!kv) continue;
    const key = kv[1].toLowerCase();
    if (key === "title" || key === "titulo" || key === "título") meta.title = kv[2].trim();
    else if (key === "kind" || key === "tipo") meta.kind = kv[2].trim().toLowerCase();
    else if (key === "entry" || key === "entrada") meta.entry = kv[2].trim();
    else meta.language = kv[2].trim();
  }
  if (current) rawFiles.push({ path: current.path, content: current.lines.join("\n") });
  const files = rawFiles
    .map((file) => ({ path: cleanArtifactPath(file.path), content: file.content.replace(/\s+$/, "") }))
    .filter((file) => file.path);
  const normalized = normalizeArtifactFiles(files);
  if (normalized.error || !normalized.files.length) return null;
  const kind = ARTIFACT_KINDS.includes(meta.kind)
    ? meta.kind
    : normalized.files.some((file) => /\.html?$/i.test(file.path))
      ? "site"
      : "codigo";
  const filesForEntry = normalized.files.slice(0, 40);
  const entry = pickArtifactEntry(kind, filesForEntry, meta.entry);
  if (entry.error) return null;
  return {
    title: meta.title || "Artefato",
    kind,
    entry: entry.entry,
    language: meta.language || "",
    files: filesForEntry
  };
}

export function extractArtifacts(input) {
  const source = String(input || "");
  if (!source) return { text: source, artifacts: [] };
  const lines = source.split(/\r?\n/);
  const kept = [];
  const artifacts = [];
  let i = 0;
  while (i < lines.length) {
    const open = /^\s*(`{3,}|~{3,})\s*artifact\s*$/i.exec(lines[i]);
    if (!open) {
      kept.push(lines[i]);
      i++;
      continue;
    }
    const fenceChar = open[1][0] === "`" ? "`" : "~";
    const closeRe = new RegExp(`^\\s*${fenceChar}{${open[1].length},}\\s*$`);
    let j = i + 1;
    while (j < lines.length && !closeRe.test(lines[j])) j++;
    if (j >= lines.length) {
      kept.push(lines[i]);
      i++;
      continue;
    }
    const artifact = artifacts.length < 5 ? parseArtifactBlock(lines.slice(i + 1, j)) : null;
    if (artifact) {
      artifacts.push(artifact);
    } else {
      kept.push(...lines.slice(i, j + 1));
    }
    i = j + 1;
  }
  if (!artifacts.length) return { text: source, artifacts: [] };
  const text = kept.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return { text, artifacts };
}



export function parseMemoryUpdate(rawText, current = { main: "", temp: "" }) {
  let text = String(rawText || "").trim();
  if (!text) return null;
  text = text
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  let obj;
  try {
    obj = JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
  if (!obj || typeof obj !== "object") return null;
  const pick = (v) => (typeof v === "string" ? v.trim() : null);
  let main = pick(obj.main);
  let temp = pick(obj.temp);
  if (main === null && temp === null) return null;
  const currentMain = String(current?.main || "").trim();
  if (main === null || (main === "" && currentMain)) main = currentMain;
  if (temp === null) temp = String(current?.temp || "").trim();
  main = String(main).slice(0, 12000).trim();
  temp = String(temp).slice(0, 4000).trim();
  return { main, temp };
}

function preserveMarker(nextText, previousText, fallback) {
  const prevFirst = String(previousText || "").split(/\r?\n/)[0].trim();
  const marker = /^<!--\s*pi-memory[^>]*-->$/.test(prevFirst) && fallback === MEMORY_MAIN_MARKER ? prevFirst : fallback;
  const body = String(nextText || "")
    .replace(/^\s*<!--\s*pi-memory[^>]*-->\s*/, "")
    .trim();
  return body ? `${marker}\n${body}\n` : `${marker}\n`;
}

function localDateKey(d) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function localTimeKey(d) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function clockMinutes(value) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(value || ""));
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

function inQuietHours(now, quiet) {
  if (!Array.isArray(quiet) || quiet.length < 2) return false;
  const start = clockMinutes(quiet[0]);
  const end = clockMinutes(quiet[1]);
  if (start === null || end === null || start === end) return false;
  const current = now.getHours() * 60 + now.getMinutes();
  return start < end ? current >= start && current < end : current >= start || current < end;
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(body);
}

async function readBody(req, maxBytes = 1024 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      const err = new Error("corpo grande demais");
      err.status = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    const err = new Error("JSON inválido");
    err.status = 400;
    throw err;
  }
}

const APPROVAL_KINDS = ["site.add", "reminder.add", "task.add", "browser.open", "browser.submit", "file.write"];
// No modo auto só estas categorias de baixo risco executam sem perguntar;
// navegador e escrita em disco continuam exigindo aprovação.
const LOW_RISK_APPROVAL_KINDS = new Set(["site.add", "reminder.add", "task.add"]);

// Quando o relay do navegador está fora do ar o fetch do Node devolve "fetch
// failed" cru. A interface mostra isso como se fosse um bug; aqui vira a
// mensagem honesta em pt-BR com o comando para ligar o relay.
function relayErrorMessage(err) {
  const msg = String((err && err.message) || err);
  const code = err && (err.code || (err.cause && err.cause.code));
  const unreachable =
    code === "ECONNREFUSED" ||
    code === "EHOSTUNREACH" ||
    code === "ETIMEDOUT" ||
    /fetch failed|network/i.test(msg);
  return unreachable
    ? "O relay do navegador não está no ar. Inicie com: node scripts/browser-relay.mjs"
    : msg;
}

export function createApp(options = {}) {
  const rootDir = options.rootDir || __dirname;
  const configPath = options.configPath || path.join(rootDir, "config.json");
  const dataDir = options.dataDir || path.join(rootDir, "data");
  const sharedMemoryDir = options.memoryDir || path.join(os.homedir(), ".pi", "agent");
  const privateMemoryDir = path.join(dataDir, "memory");
  const publicDir = options.publicDir || path.join(rootDir, "public");
  const piFactory = options.piFactory || ((opts) => new PiClient(opts));
  const collector = options.collector || collectNews;
  const researchFetch = options.researchFetch || globalThis.fetch;
  const modelsProvider = options.modelsProvider || listPiModels;
  const providersPath = options.providersPath || modelsFilePath();
  const piSessionsDir = options.piSessionsDir || path.join(os.homedir(), ".pi", "agent", "sessions");
  const autoStartScheduler = options.autoStartScheduler !== false;

  // Registra o provedor de exemplo (echo) seguindo o padrao provider-neutral.
  // Fica desligado até ser habilitado pelo config. Gmail/Telegram se registram
  // da mesma forma quando chegarem.
  registerProvider(
    providerDescriptor({
      id: "echo",
      family: "example",
      enabled: false,
    })
  );

  let cfg = loadConfig(configPath);
  const memoryDirFor = (config) => (config?.memory?.shared === false ? privateMemoryDir : sharedMemoryDir);
  const store = new Store(dataDir, memoryDirFor(cfg));
  // Semeia o SOUL.md na primeira execução, para a identidade já nascer com texto.
  if (!readIdentityFile(soulPath(store.memoryDir)).exists) {
    writeIdentityFile(soulPath(store.memoryDir), defaultSoulText());
  }
  const uploadsDir = path.join(dataDir, "uploads");

  // Alterna a pasta da memória conforme a escolha do usuário. Ao sair do modo
  // compartilhado, copia o conteúdo atual para a pasta privada se ela ainda
  // estiver vazia, para o bot não perder a memória; ao voltar, usa a memória do Pi
  // sem sobrescrever o que o Pi gravou lá e sem apagar a cópia privada.
  function applyMemorySharing(wasShared, willShare) {
    if (wasShared === willShare) return;
    if (willShare) {
      store.setMemoryDir(sharedMemoryDir);
      logActivity("memory", "Memória voltou a ser compartilhada com o Pi");
    } else {
      const current = store.readMemory();
      store.setMemoryDir(privateMemoryDir);
      const priv = store.readMemory();
      if (!priv.main.trim() && !priv.temp.trim() && (current.main.trim() || current.temp.trim())) {
        store.writeMemory({ main: current.main, temp: current.temp, reason: "cópia para a memória privada do OPIN BOT" });
      }
      logActivity("memory", "Memória passou a ser privada do OPIN BOT");
    }
    broadcast("memory_updated", { updatedAt: store.state.meta.memoryUpdatedAt || null });
  }
  const UPLOAD_MAX_BYTES = 8 * 1024 * 1024;

  const bot = { status: "ocioso", activity: "" };
  const sseClients = new Set();
  let lastPresenceAt = Date.now();
  let lastCheckinSignature = "";
  let checkinTurn = 0;
  const CHECKIN_TITLES = ["Atualização", "Check-in", "Panorama", "Resumo"];

  function notify({ kind = "aviso", title = "", text = "", link = "" } = {}) {
    const entry = store.addNotification({ kind, title, text, link });
    broadcast("notification", { notification: entry });
    return entry;
  }

  function readUploadsIndex() {
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(uploadsDir, "index.json"), "utf8"));
      return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
    } catch {
      return {};
    }
  }

  function writeUploadsIndex(index) {
    fs.mkdirSync(uploadsDir, { recursive: true });
    const file = path.join(uploadsDir, "index.json");
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(index, null, 2) + "\n", "utf8");
    fs.renameSync(tmp, file);
  }

  function saveUpload({ name = "", type = "", data = "" } = {}) {
    const raw = typeof data === "string" ? data : "";
    const match = /^data:([^;,]+)?;base64,(.*)$/s.exec(raw);
    const declaredType = match ? (match[1] || "") : String(type || "");
    const b64 = (match ? match[2] : raw).replace(/\s+/g, "");
    if (!b64 || !/^[A-Za-z0-9+/=_-]+$/.test(b64)) {
      const err = new Error("conteúdo do anexo inválido");
      err.status = 400;
      throw err;
    }
    const buffer = Buffer.from(b64, "base64");
    if (!buffer.length) {
      const err = new Error("anexo vazio");
      err.status = 400;
      throw err;
    }
    if (buffer.length > UPLOAD_MAX_BYTES) {
      const err = new Error("anexo maior que 8 MB");
      err.status = 413;
      throw err;
    }
    const id = "att_" + crypto.randomBytes(6).toString("hex");
    const base = path.basename(String(name || "anexo")).replace(/[^\w.\-() ]+/g, "_").slice(0, 80) || "anexo";
    const file = `${id}__${base}`;
    fs.mkdirSync(uploadsDir, { recursive: true });
    fs.writeFileSync(path.join(uploadsDir, file), buffer);
    const mime = /^[\w.+-]+\/[\w.+-]+$/.test(declaredType) ? declaredType : "application/octet-stream";
    const meta = { id, name: base, type: mime, size: buffer.length, file, path: path.join(uploadsDir, file), ts: new Date().toISOString() };
    const index = readUploadsIndex();
    index[id] = meta;
    const ids = Object.keys(index);
    if (ids.length > 300) {
      for (const oldId of ids.slice(0, ids.length - 300)) {
        try { fs.unlinkSync(path.join(uploadsDir, index[oldId].file)); } catch {}
        delete index[oldId];
      }
    }
    writeUploadsIndex(index);
    return meta;
  }

  function getUpload(id) {
    const index = readUploadsIndex();
    return index[id] || null;
  }

  function publicAttachment(meta) {
    return {
      id: meta.id,
      name: meta.name,
      type: meta.type,
      size: meta.size,
      url: `/api/uploads/${meta.id}`
    };
  }

  // Cache da identidade: lê o SOUL só quando o ficheiro muda e manda para o
  // estado apenas o preview, não o texto inteiro, a cada broadcast SSE.
  let identityCache = { key: "", value: null };
  function identitySnapshot() {
    const file = soulPath(store.memoryDir);
    let st = null;
    try {
      st = fs.statSync(file);
    } catch {
      // sem SOUL: cai no preview vazio.
    }
    const key = file + ":" + (st ? `${st.mtimeMs}:${st.size}` : "0");
    if (identityCache.key !== key) {
      const soul = readIdentityFile(file);
      identityCache = {
        key,
        value: {
          soul: {
            preview: soul.text.replace(/\s+/g, " ").trim().slice(0, 400),
            updatedAt: soul.updatedAt,
            exists: soul.exists
          }
        }
      };
    }
    let memoryUpdatedAt = null;
    try {
      const ms = fs.statSync(store.memoryMainPath);
      memoryUpdatedAt = new Date(ms.mtimeMs).toISOString();
    } catch {
      // memória ainda não criada.
    }
    return { ...identityCache.value, memoryUpdatedAt };
  }

  function snapshot() {
    return {
      now: new Date().toISOString(),
      bot: { name: cfg.persona?.name || "OPIN BOT", ...bot },
      presence: {
        active: cfg.proactivity.active === true,
        intervalMinutes: cfg.proactivity.intervalMinutes,
        lastCheckinAt: new Date(lastPresenceAt).toISOString()
      },
      config: cfg,
      memory: store.readMemory(),
      identity: identitySnapshot(),
      conversations: store.listConversations(),
      goals: store.state.goals,
      ideas: store.state.ideas,
      reminders: store.state.reminders,
      sites: store.state.sites,
      tasks: store.state.tasks,
      approvals: store.state.approvals,
      rules: store.state.rules,
      questions: store.state.questions,
      audit: store.state.audit,
      artifacts: store.state.artifacts.map((artifact) => ({
        id: artifact.id,
        title: artifact.title,
        kind: artifact.kind,
        entry: artifact.entry || "",
        language: artifact.language || "",
        files: artifactFilesOf(artifact).map((file) => file.path),
        fileCount: artifactFilesOf(artifact).length,
        conversationId: artifact.conversationId,
        createdAt: artifact.createdAt,
        updatedAt: artifact.updatedAt || artifact.createdAt
      })),
      research: store.state.research,
      routines: store.state.routines,
      experts: store.state.experts,
      feeds: store.state.feeds,
      memoryHistory: store.state.memoryHistory,
      usage: store.state.usage.slice(-30),
      usageToday: store.todayUsage(),
      interruptionsToday: store.interruptionsToday(localDateKey(new Date())),
      memoryFiles: {
        main: store.memoryMainPath,
        temp: store.memoryTempPath
      },
      news: store.state.news,
      activity: store.state.activity,
      notifications: store.state.notifications.slice(-60).reverse(),
      memoryUpdatedAt: store.state.meta.memoryUpdatedAt || null
    };
  }

  function broadcast(type, data) {
    const frame = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of sseClients) {
      try {
        res.write(frame);
      } catch {}
    }
  }

  // No SSE a pesquisa vai leve: o cliente só usa contagens, não os trechos das páginas.
  function sseSnapshot() {
    const full = snapshot();
    full.research = (full.research || []).map((job) => {
      const { items, pages, queries, sources, ...rest } = job;
      return {
        ...rest,
        sourceCount: Array.isArray(sources) ? sources.length : 0,
        itemCount: Array.isArray(items) ? items.length : 0
      };
    });
    return full;
  }

  function broadcastState() {
    broadcast("state", sseSnapshot());
  }

  function setBot(status, activity) {
    bot.status = status;
    bot.activity = activity || "";
    broadcastState();
  }

  function logActivity(kind, text) {
    store.addActivity(kind, text);
  }

  // ---------- modelo, uso e orçamento ----------

  function overDailyBudget() {
    return overBudget(store.todayUsage(), cfg.model.dailyCapUsd);
  }

  function recordModelUsage({ role, provider, model, result, ok = true, note = "" }) {
    const usage = result?.usage || {};
    const tokensIn = Math.max(0, Number(usage.tokensIn) || 0);
    const tokensOut = Math.max(0, Number(usage.tokensOut) || 0);
    const costUsd = ok ? computeCost({ tokensIn, tokensOut }, priceFor(cfg.model.prices, provider, model)) : 0;
    return store.recordUsage({ role, provider, model, ok, tokensIn, tokensOut, costUsd, note });
  }

  // ---------- Pi chat ----------

  let pi = null;
  let piConversationId = null;
  let piModelKey = null;
  let piExpertKey = "";
  let piPersonaKey = "";
  let chatQueue = Promise.resolve();
  let btwQueue = Promise.resolve();
  let chatStopRequested = false;

  async function stopPiInstance(client) {
    if (client && typeof client.stop === "function") {
      try {
        await client.stop();
      } catch {}
    }
  }

  function expertSuffix(expertId) {
    if (!expertId) return "";
    const expert = store.getExpert(expertId);
    if (!expert) return "";
    return `\n\n[Especialista ativo: ${expert.name}]\n${expert.instructions}`.trimEnd();
  }

  async function getPi(conversationId, target, { expertId = "", attachments = [] } = {}) {
    const effort = cfg.model.effort || "medium";
    const modelKey = `${target.provider}/${target.model}@${effort}`;
    const toolsEnabled = cfg.sandbox?.tools !== false;
    const openIdeas = store.state.ideas.filter((i) => i.status === "nova").slice(0, 5);
    const ideasContext = openIdeas.length
      ? " Ideias propostas ao usuário e ainda não aprovadas: " +
        openIdeas.map((i) => `"${i.text.replace(/\s+/g, " ").slice(0, 180)}"`).join("; ") +
        '. Só comece uma ideia depois que o usuário disser explicitamente "pode fazer"; ao começar, diga em uma frase o que vai fazer.'
      : "";
    const soulText = readIdentityFile(soulPath(store.memoryDir)).text;
    const soulBlock = soulContext(soulText);
    const systemPrompt =
      buildPersona(cfg, { tools: toolsEnabled }) +
      expertSuffix(expertId) +
      ideasContext +
      (soulBlock ? " " + soulBlock : "") +
      injSuffix();
    const personaKey = crypto.createHash("sha1").update(systemPrompt).digest("hex");
    if (
      pi &&
      pi.running &&
      piConversationId === conversationId &&
      piModelKey === modelKey &&
      piExpertKey === expertId &&
      piPersonaKey === personaKey
    ) {
      return pi;
    }
    if (pi) {
      const old = pi;
      pi = null;
      piConversationId = null;
      piModelKey = null;
      await stopPiInstance(old);
    }
    const sessionId = conversationId === "main" ? "opin-bot-main" : `opin-bot-${conversationId}`;
    let toolsArg = undefined;
    if (toolsEnabled) {
      try {
        toolsArg = await piToolsArg();
      } catch {
        // Se a montagem das ferramentas falhar, segue sem --tools (Pi usa seus built-ins).
        toolsArg = undefined;
      }
    }
    const client = piFactory({
      cwd: rootDir,
      provider: target.provider,
      model: target.model,
      sessionId,
      ephemeral: false,
      tools: toolsArg,
      extraArgs: [
        "--system-prompt", systemPrompt,
        "--thinking", effort,
        "--no-extensions",
        ...(toolsEnabled ? [] : ["--no-tools"])
      ],
      timeoutMs: 300000
    });
    if (typeof client.start === "function") await client.start();
    pi = client;
    piConversationId = conversationId;
    piModelKey = modelKey;
    piExpertKey = expertId;
    piPersonaKey = personaKey;
    return client;
  }

  function resetPi() {
    const old = pi;
    pi = null;
    piConversationId = null;
    piModelKey = null;
    piExpertKey = "";
    piPersonaKey = "";
    if (old && typeof old.stop === "function") {
      try {
        Promise.resolve(old.stop()).catch(() => {});
      } catch {}
    }
  }

  // Sessões Pi ficam em <piSessionsDir>/<cwd-slug>/<timestamp>_<sessionId>.jsonl.
  // Ao excluir uma conversa paralela, apaga só os arquivos daquela sessão.
  function removePiSessions(conversationId) {
    if (!conversationId || conversationId === "main") return 0;
    if (!/^[A-Za-z0-9_-]+$/.test(conversationId)) return 0;
    const suffix = `_opin-bot-${conversationId}.jsonl`;
    let removed = 0;
    const scan = (dir, depth) => {
      if (depth > 3) return;
      let entries;
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          scan(full, depth + 1);
        } else if (entry.isFile() && entry.name.endsWith(suffix)) {
          try {
            fs.unlinkSync(full);
            removed += 1;
          } catch {}
        }
      }
    };
    scan(piSessionsDir, 0);
    return removed;
  }

  // ---------- ações pedidas pelo modelo no chat ----------

  function pickText(value, max = 400) {
    return typeof value === "string" ? value.trim().slice(0, max) : "";
  }

  function pickBool(value) {
    return value === true || value === "true" || value === 1 || value === "1";
  }

  function findFeedByRef(ref) {
    const wanted = pickText(ref, 300).toLowerCase();
    if (!wanted) return null;
    return (
      store.state.feeds.find((feed) => feed.id === ref) ||
      store.state.feeds.find((feed) => String(feed.name || "").toLowerCase() === wanted) ||
      store.state.feeds.find((feed) => String(feed.url || "").toLowerCase() === wanted) ||
      store.state.feeds.find((feed) => String(feed.url || "").toLowerCase().includes(wanted)) ||
      null
    );
  }

  function findSiteByRef(ref) {
    const wanted = pickText(ref, 300).toLowerCase();
    if (!wanted) return null;
    return (
      store.state.sites.find((site) => site.id === ref) ||
      store.state.sites.find((site) => String(site.name || "").toLowerCase() === wanted) ||
      store.state.sites.find((site) => String(site.url || "").toLowerCase() === wanted) ||
      store.state.sites.find((site) => String(site.url || "").toLowerCase().includes(wanted)) ||
      null
    );
  }

  // Aplica as ações de um turno do chat. Cada ação é validada contra a lista
  // fechada de lib/chatActions.mjs; nada fora dela toca no config ou no store.
  async function applyChatActions(actions, { conversationId = "main" } = {}) {
    const results = [];
    const push = (acao, label, ok, detalhe = "") => results.push({ acao, label, ok, detalhe });
    if (!Array.isArray(actions) || !actions.length) return results;

    const previous = cfg;
    const next = { ...cfg };
    let configDirty = false;
    let personaDirty = false;
    let sharedTouched = false;
    const markNext = (key, patch) => {
      next[key] = { ...(next[key] || cfg[key] || {}), ...patch };
      configDirty = true;
    };

    for (const raw of actions) {
      const acao = pickText(raw.acao, 40).toLowerCase();
      try {
        if (acao === "tema") {
          const patch = {};
          if (raw.tema !== undefined) {
            const theme = pickText(raw.tema, 30).toLowerCase();
            if (!UI_THEMES.includes(theme)) throw new Error(`tema desconhecido: ${theme || "(vazio)"}`);
            patch.theme = theme;
          }
          if (raw.cor !== undefined) {
            const accent = pickText(raw.cor, 30).toLowerCase();
            if (!UI_ACCENTS.includes(accent)) throw new Error(`cor desconhecida: ${accent || "(vazio)"}`);
            patch.accent = accent;
          }
          if (!Object.keys(patch).length) throw new Error("informe tema ou cor");
          markNext("ui", patch);
          push(acao, "Tema atualizado", true, [patch.theme, patch.accent].filter(Boolean).join(", "));
        } else if (acao === "aparencia") {
          const mascot = pickText(raw.mascote || raw.mascot, 30).toLowerCase();
          if (!UI_MASCOTS.includes(mascot)) throw new Error(`mascote desconhecido: ${mascot || "(vazio)"}`);
          markNext("ui", { mascot });
          push(acao, "Aparência atualizada", true, mascot);
        } else if (acao === "nome" || acao === "tom" || acao === "idioma" || acao === "orientacoes") {
          const map = { nome: "name", tom: "tone", idioma: "language", orientacoes: "guidelines" };
          const field = map[acao];
          const source = acao === "nome" ? raw.nome : acao === "tom" ? raw.tom : acao === "idioma" ? raw.idioma : raw.texto;
          const text = pickText(source, acao === "orientacoes" ? 2000 : acao === "nome" ? 40 : 200);
          if (!text) throw new Error("texto obrigatório");
          markNext("persona", { [field]: text });
          personaDirty = true;
          const labels = { nome: "Nome atualizado", tom: "Tom atualizado", idioma: "Idioma atualizado", orientacoes: "Orientações atualizadas" };
          push(acao, labels[acao], true, text.slice(0, 80));
        } else if (acao === "aba") {
          const view = pickText(raw.nome, 30).toLowerCase();
          if (!CHAT_ACTION_VIEWS.includes(view)) throw new Error(`aba desconhecida: ${view || "(vazio)"}`);
          broadcast("ui_command", { view });
          push(acao, "Aba aberta", true, view);
        } else if (acao === "noticias") {
          const patch = {};
          if (raw.ativo !== undefined) patch.enabled = pickBool(raw.ativo);
          if (raw.prompt !== undefined) patch.prompt = pickText(raw.prompt, 400);
          if (raw.interesses !== undefined) patch.interests = pickText(raw.interesses, 400);
          if (raw.limite !== undefined) {
            const n = Math.trunc(Number(raw.limite));
            if (Number.isFinite(n)) patch.limit = Math.min(30, Math.max(3, n));
          }
          if (raw.horarios !== undefined || raw.horario !== undefined) {
            const times = normalizeTimes(raw.horarios !== undefined ? raw.horarios : raw.horario, next.news?.at || cfg.news.at);
            patch.times = times;
            patch.at = times[0];
          }
          if (!Object.keys(patch).length) throw new Error("nada para alterar em notícias");
          markNext("news", patch);
          push(acao, "Notícias atualizadas", true, Object.keys(patch).join(", "));
        } else if (acao === "noticias_buscar") {
          if (raw.consulta !== undefined || raw.interesses !== undefined) {
            const patch = {};
            if (raw.consulta !== undefined) patch.prompt = pickText(raw.consulta, 400);
            if (raw.interesses !== undefined) patch.interests = pickText(raw.interesses, 400);
            markNext("news", patch);
          }
          refreshNews({ reason: "chat" });
          push(acao, "Busca de notícias iniciada", true, "");
        } else if (acao === "pagina") {
          const target = pickText(raw.url || raw.endereco, 2000);
          if (!target) throw new Error("endereço da página vazio");
          const allowPrivate = cfg.sandbox?.allowPrivateHosts === true;
          const page = await safeFetchText(target, { allowPrivateHosts: allowPrivate, maxBytes: 300000, timeoutMs: 12000 });
          if (!page.ok) throw new Error(page.error || "falha ao abrir a página");
          const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(page.text);
          const title = (titleMatch ? titleMatch[1].replace(/\s+/g, " ").trim() : "") || page.url;
          const text = stripHtml(page.text).replace(/\s+/g, " ").trim().slice(0, 20000);
          store.addArtifact({
            title: "Página: " + title.slice(0, 80),
            kind: "nota",
            content: (page.url ? "Fonte: " + page.url + "\n\n" : "") + (text || "(sem texto legível)"),
            conversationId
          });
          push(acao, "Página lida", true, (title + " · " + (text.slice(0, 180) || "sem texto")).slice(0, 240));
        } else if (acao === "navegador") {
          const target = pickText(raw.url || raw.endereco, 2000);
          if (!target) throw new Error("endereço da página vazio");
          const caps = sandboxCapabilities(cfg.sandbox);
          if (!caps.browser.enabled) throw new Error("navegador desligado nas permissões");
          const up = await ensureRelayUp();
          if (!up) throw new Error("o relay do navegador não subiu; verifique Configurações, Permissões");
          try {
            const opened = await getBrowserRelay().open(target);
            const nota = notePreview(dataDir, hostFromUrl(target));
            const base = target + " · aba " + opened.tabId + (opened.note ? " · " + opened.note : "");
            push(acao, "Aberto no navegador", true, (base + (nota ? " · dica salva: " + nota : "")).slice(0, 400));
          } catch (err) {
            throw new Error(String(err?.message || err));
          }
        } else if (acao === "abas") {
          const capsAbas = sandboxCapabilities(cfg.sandbox);
          if (!capsAbas.browser.enabled) throw new Error("navegador desligado nas permissões");
          const modo = (pickText(raw.modo || raw.subacao, 20) || "listar").toLowerCase();
          const grupo = pickText(raw.grupo, 60);
          const tabId = pickText(raw.tab || raw.id, 60) || (Number.isFinite(Number(raw.tab)) ? String(raw.tab) : "");
          const ref = pickText(raw.ref, 40);
          const seletor = pickText(raw.seletor || raw.selector, 500);
          const needTab = () => {
            if (!tabId) throw new Error("informe tab");
            return tabId;
          };
          const list = await listTabs();
          if (!list.ok) throw new Error(list.error || "não consegui listar as abas");
          if (modo === "listar") {
            const resumo = list.tabs
              .map((tab) => (tab.group ? "[" + tab.group + "] " : "") + (tab.title || tab.url || String(tab.id)) + " (" + tab.id + ")")
              .join(" · ")
              .slice(0, 400);
            push(acao, "Abas do navegador", true, resumo || "nenhuma aba do bot");
          } else if (modo === "fechar") {
            const explicit = Array.isArray(raw.ids)
              ? raw.ids.map((id) => String(id)).filter(Boolean)
              : tabId
                ? [tabId]
                : [];
            let alvo;
            if (explicit.length) alvo = list.tabs.filter((tab) => explicit.includes(String(tab.id)));
            else if (grupo && raw.manter_grupo !== false) alvo = list.tabs.filter((tab) => tab.group !== grupo);
            else if (grupo) alvo = list.tabs.filter((tab) => tab.group === grupo);
            else alvo = list.tabs.filter((tab) => !tab.group);
            if (!explicit.length && grupo && raw.manter_grupo === false) {
              // Fecha o grupo informado inteiro.
            }
            const res = await closeTabs(alvo.map((tab) => tab.id));
            if (!res.ok) throw new Error(res.error || "não consegui fechar as abas");
            push(
              acao,
              "Abas fechadas",
              true,
              res.closed + " fechada(s) · mantidas " + (list.tabs.length - res.closed)
            );
          } else if (modo === "navegar") {
            const url = pickText(raw.url || raw.endereco, 2000);
            needTab();
            if (!url) throw new Error("informe url");
            const out = await navigateTab(tabId, url);
            if (!out.ok) throw new Error(out.error || "não consegui navegar");
            const info = out.info || {};
            const nota = notePreview(dataDir, hostFromUrl(url));
            push(acao, "Aba navegou", true, ((info.title || info.url || url) + (nota ? " · dica salva: " + nota : "")).slice(0, 400));
          } else if (modo === "executar") {
            const expr = typeof raw.expressao === "string" ? raw.expressao : typeof raw.script === "string" ? raw.script : "";
            if (!tabId) throw new Error("informe tab");
            if (!expr.trim()) throw new Error("informe expressao");
            const out = await evalTab(tabId, expr);
            if (!out.ok) throw new Error(out.error || "falha ao executar");
            const val = typeof out.value === "string" ? out.value : JSON.stringify(out.value);
            push(acao, "Aba executou", true, (val || "(vazio)").replace(/\s+/g, " ").slice(0, 400));
          } else if (modo === "ler") {
            needTab();
            const out = await evalTab(tabId, "document.title + '\\n' + document.body.innerText.slice(0, 4000)");
            if (!out.ok) throw new Error(out.error || "falha ao ler");
            const val = typeof out.value === "string" ? out.value : JSON.stringify(out.value);
            let detalhe = val || "(vazio)";
            if (detalhe.length > 600) {
              const art = store.addArtifact({ title: "Leitura de página", kind: "nota", content: detalhe, conversationId });
              detalhe = detalhe.slice(0, 300) + " · artefato " + art.id;
            }
            push(acao, "Aba lida", true, detalhe.replace(/\s+/g, " ").slice(0, 400));
          } else if (modo === "clicar") {
            needTab();
            if (!seletor && !ref) throw new Error("informe seletor ou ref");
            const out = await clickTab(tabId, { seletor, ref });
            if (!out.ok) throw new Error(out.error || "falha ao clicar");
            const info = out.info || {};
            const mudou = info.navigated || info.urlChanged ? " · a página mudou" : "";
            push(acao, "Aba clicou", true, (ref || seletor) + mudou);
          } else if (modo === "digitar") {
            needTab();
            if (!seletor && !ref) throw new Error("informe seletor ou ref");
            const texto = typeof raw.texto === "string" ? raw.texto : raw.texto !== undefined ? String(raw.texto) : "";
            const out = await fillTab(tabId, { seletor, ref, texto, anexar: pickBool(raw.anexar), submit: pickBool(raw.submit) });
            if (!out.ok) throw new Error(out.error || "falha ao digitar");
            push(acao, "Aba digitou", true, (ref || seletor) + " · " + texto.slice(0, 80));
          } else if (modo === "tecla") {
            needTab();
            const tecla = pickText(raw.tecla || raw.key, 40);
            if (!tecla) throw new Error("informe tecla");
            const out = await pressTab(tabId, { tecla, seletor, ref });
            if (!out.ok) throw new Error(out.error || "falha ao pressionar tecla");
            push(acao, "Aba pressionou tecla", true, tecla);
          } else if (modo === "rolar") {
            needTab();
            const out = await scrollTab(tabId, {
              deltaY: raw.deltaY !== undefined ? raw.deltaY : raw.pixels,
              ate: raw.ate || raw.posicao
            });
            if (!out.ok) throw new Error(out.error || "falha ao rolar");
            const info = out.info || {};
            push(
              acao,
              "Aba rolou",
              true,
              `y ${info.scrollY ?? "?"} de ${info.scrollHeight ?? "?"}${info.atBottom === true ? " · fim da página" : ""}`
            );
          } else if (modo === "esperar") {
            needTab();
            const textoEspera = pickText(raw.texto || raw.text, 200);
            const urlEspera = pickText(raw.url, 500);
            if (!textoEspera && !seletor && !urlEspera) throw new Error("informe texto, seletor ou url");
            const out = await waitTab(tabId, { texto: textoEspera, seletor, url: urlEspera, timeout: raw.timeout });
            if (!out.ok) throw new Error(out.error || "não esperou");
            push(acao, "Aba esperou", true, (textoEspera || seletor || urlEspera).slice(0, 120));
          } else if (modo === "buscar") {
            needTab();
            const needle = pickText(raw.texto || raw.text || raw.busca, 200);
            if (!needle) throw new Error("informe texto");
            const out = await findTab(tabId, needle);
            if (!out.ok) throw new Error(out.error || "falha ao buscar");
            let detalhe = out.text || "(nada encontrado)";
            if (detalhe.length > 600) {
              const art = store.addArtifact({ title: "Busca: " + needle.slice(0, 60), kind: "nota", content: detalhe, conversationId });
              detalhe = detalhe.slice(0, 300) + " · artefato " + art.id;
            }
            push(acao, "Aba buscou", true, detalhe.replace(/\s+/g, " ").slice(0, 400));
          } else if (modo === "extrair") {
            needTab();
            const out = await extractTab(tabId, { seletor });
            if (!out.ok) throw new Error(out.error || "falha ao extrair");
            const val = typeof out.value === "string" ? out.value : JSON.stringify(out.value);
            let detalhe = val || "(vazio)";
            if (detalhe.length > 600) {
              const art = store.addArtifact({ title: "Extração de página", kind: "nota", content: detalhe, conversationId });
              detalhe = detalhe.slice(0, 300) + " · artefato " + art.id;
            }
            push(acao, "Aba extraiu", true, detalhe.replace(/\s+/g, " ").slice(0, 400));
          } else if (modo === "selecionar") {
            needTab();
            if (!seletor && !ref) throw new Error("informe seletor ou ref");
            const valores = raw.valores !== undefined ? raw.valores : raw.valor;
            const out = await selectTab(tabId, { seletor, ref, valores });
            if (!out.ok) throw new Error(out.error || "falha ao selecionar");
            const lista = Array.isArray(valores) ? valores.join(",") : String(valores || "");
            push(acao, "Aba selecionou", true, (ref || seletor) + " · " + lista.slice(0, 80));
          } else if (modo === "foto") {
            needTab();
            const out = await screenshotTab(tabId);
            if (!out.ok) throw new Error(out.error || "falha ao tirar foto");
            const p = out.info && out.info.path ? out.info.path : "";
            push(acao, "Foto da aba", true, p || "capturada");
          } else {
            throw new Error(
              "modo inválido: use listar, fechar, navegar, executar, ler, clicar, digitar, tecla, rolar, esperar, buscar, extrair, selecionar ou foto"
            );
          }
        } else if (acao === "comando") {
          const texto = pickText(raw.texto || raw.comando || raw.command, 2000);
          if (!texto) throw new Error("comando vazio");
          const cwd = pickText(raw.cwd || raw.pasta, 500) || undefined;
          const timeoutMs = Math.min(120000, Math.max(1000, Math.trunc(Number(raw.timeout)) || 30000));
          const run = await runCommand({ texto, cwd, timeoutMs });
          const saida = [run.stdout, run.stderr].filter(Boolean).join("\n").trim();
          let detalhe = (run.timedOut ? "tempo esgotado · " : "") + (saida || "(sem saída)");
          if (saida.length > 400) {
            const art = store.addArtifact({
              title: "Saída do comando: " + texto.replace(/\s+/g, " ").slice(0, 60),
              kind: "nota",
              content: saida,
              conversationId
            });
            detalhe = (run.timedOut ? "tempo esgotado · " : "") + saida.slice(0, 300) + " · artefato " + art.id;
          }
          const ok = !run.timedOut && run.exitCode === 0;
          push(acao, ok ? "Comando executado" : run.timedOut ? "Comando: tempo esgotado" : "Comando falhou (código " + run.exitCode + ")", ok, detalhe.slice(0, 800));
          broadcastState();
        } else if (acao === "arquivo") {
          const res = fileOperation({
            modo: pickText(raw.modo || raw.op, 20),
            caminho: pickText(raw.caminho || raw.path, 1000),
            conteudo: raw.conteudo !== undefined ? String(raw.conteudo) : undefined
          });
          let detalhe;
          if (res.modo === "ler") detalhe = res.conteudo.slice(0, 400) + (res.conteudo.length > 400 ? " …" : "");
          else if (res.modo === "listar") detalhe = res.itens.map((item) => item.nome + (item.tipo === "pasta" ? "/" : "")).join(" · ").slice(0, 400);
          else detalhe = res.caminho;
          push(acao, res.modo === "ler" ? "Arquivo lido" : res.modo === "escrever" ? "Arquivo escrito" : res.modo === "anexar" ? "Arquivo atualizado" : res.modo === "listar" ? "Pasta listada" : "Arquivo apagado", true, detalhe);
        } else if (acao === "conversa") {
          const modo = (pickText(raw.modo || raw.subacao, 20) || "listar").toLowerCase();
          if (modo === "listar") {
            const lista = store.listConversations().map((c) => c.id + ": " + (c.title || "(sem título)") + " [" + (c.status || "ociosa") + "]").join(" · ").slice(0, 400);
            push(acao, "Conversas", true, lista || "nenhuma conversa");
          } else if (modo === "criar") {
            const conv = store.createConversation(pickText(raw.titulo || raw.title, 80));
            broadcastState();
            push(acao, "Conversa criada", true, conv.id + (conv.title ? " · " + conv.title : ""));
          } else if (modo === "renomear") {
            const id = pickText(raw.id, 60);
            const titulo = pickText(raw.titulo || raw.title, 80);
            if (!id || !titulo) throw new Error("informe id e titulo");
            const conv = store.renameConversation(id, titulo);
            if (!conv) throw new Error("conversa não encontrada ou protegida");
            broadcastState();
            push(acao, "Conversa renomeada", true, conv.title);
          } else if (modo === "apagar") {
            const id = pickText(raw.id, 60);
            if (!id) throw new Error("informe id");
            if (!store.deleteConversation(id)) throw new Error("conversa não encontrada ou protegida");
            broadcastState();
            push(acao, "Conversa apagada", true, id);
          } else if (modo === "status") {
            const id = pickText(raw.id, 60) || conversationId;
            const status = pickText(raw.status || raw.valor, 40).toLowerCase();
            const conv = store.setConversationStatus(id, status);
            if (!conv || conv.status !== status) throw new Error("conversa ou status inválido");
            broadcastState();
            push(acao, "Status da conversa atualizado", true, id + " · " + status);
          } else {
            throw new Error("modo inválido: use listar, criar, renomear, apagar ou status");
          }
        } else if (acao === "especialista") {
          const modo = (pickText(raw.modo || raw.subacao, 20) || "listar").toLowerCase();
          if (modo === "listar") {
            const lista = store.state.experts.map((e) => e.id + ": " + e.name).join(" · ").slice(0, 400);
            push(acao, "Especialistas", true, lista || "nenhum especialista");
          } else if (modo === "criar") {
            const exp = store.addExpert({
              name: pickText(raw.nome || raw.name, 40),
              instructions: pickText(raw.instrucoes || raw.instructions, 1000)
            });
            if (!exp) throw new Error("nome obrigatório");
            resetPi();
            broadcastState();
            push(acao, "Especialista criado", true, exp.id + " · " + exp.name);
          } else if (modo === "editar") {
            const id = pickText(raw.id, 60);
            if (!id) throw new Error("informe id");
            const exp = store.updateExpert(id, {
              name: raw.nome !== undefined || raw.name !== undefined ? pickText(raw.nome || raw.name, 40) : undefined,
              instructions: raw.instrucoes !== undefined || raw.instructions !== undefined ? pickText(raw.instrucoes || raw.instructions, 1000) : undefined
            });
            if (!exp) throw new Error("especialista não encontrado");
            resetPi();
            broadcastState();
            push(acao, "Especialista editado", true, exp.id + " · " + exp.name);
          } else if (modo === "apagar") {
            const id = pickText(raw.id, 60);
            if (!id) throw new Error("informe id");
            if (!store.deleteExpert(id)) throw new Error("especialista não encontrado ou protegido");
            resetPi();
            broadcastState();
            push(acao, "Especialista apagado", true, id);
          } else {
            throw new Error("modo inválido: use listar, criar, editar ou apagar");
          }
        } else if (acao === "artefato") {
          const modo = (pickText(raw.modo || raw.subacao, 20) || "listar").toLowerCase();
          if (modo === "listar") {
            const lista = store.state.artifacts.slice(0, 40).map((a) => a.id + ": " + a.title).join(" · ").slice(0, 400);
            push(acao, "Artefatos", true, lista || "nenhum artefato");
          } else if (modo === "ler") {
            const id = pickText(raw.id, 60);
            const art = store.getArtifact(id);
            if (!art) throw new Error("artefato não encontrado");
            push(acao, "Artefato lido", true, (art.content || "").replace(/\s+/g, " ").slice(0, 20000));
          } else if (modo === "apagar") {
            const id = pickText(raw.id, 60);
            if (!id) throw new Error("informe id");
            if (!store.deleteArtifact(id)) throw new Error("artefato não encontrado");
            broadcastState();
            push(acao, "Artefato apagado", true, id);
          } else {
            throw new Error("modo inválido: use listar, ler ou apagar");
          }
        } else if (acao === "estado") {
          const s = store.state;
          const caps = sandboxCapabilities(cfg.sandbox);
          const resumo = [
            "modelo " + cfg.model.chat.provider + "/" + cfg.model.chat.model + " (" + (cfg.model.effort || "medium") + ")",
            "tools " + (cfg.sandbox?.tools === false ? "off" : "on"),
            "browser " + (caps.browser.enabled ? "on" : "off"),
            "conversas " + s.conversations.length,
            "artefatos " + s.artifacts.length,
            "metas " + s.goals.length,
            "tarefas " + s.tasks.length,
            "rotinas " + s.routines.length,
            "especialistas " + s.experts.length,
            "modo ativo " + (cfg.proactivity.active ? "on" : "off")
          ].join(" · ");
          push(acao, "Estado do OPIN BOT", true, resumo.slice(0, 500));
        } else if (acao === "modelo") {
          const provedor = pickText(raw.provedor || raw.provider, 60);
          const modelo = pickText(raw.modelo || raw.model, 120);
          const esforco = pickText(raw.esforco || raw.effort, 20).toLowerCase();
          const patch = {};
          if (provedor || modelo) {
            if (!provedor || !modelo) throw new Error("informe provedor e modelo");
            patch.chat = { provider: provedor, model: modelo };
          }
          if (esforco) {
            if (!MODEL_EFFORTS.includes(esforco)) throw new Error("esforço desconhecido: " + esforco);
            patch.effort = esforco;
          }
          if (!Object.keys(patch).length) throw new Error("informe provedor e modelo, ou esforco");
          markNext("model", patch);
          const chat = patch.chat ? patch.chat.provider + "/" + patch.chat.model : cfg.model.chat.provider + "/" + cfg.model.chat.model;
          push(acao, "Modelo atualizado", true, chat + (patch.effort ? " · esforço " + patch.effort : ""));
        } else if (acao === "feed_adicionar") {
          const feed = store.addFeed({ name: pickText(raw.nome, 80), url: pickText(raw.url, 500) });
          broadcastState();
          push(acao, "Feed adicionado", true, feed.name);
        } else if (acao === "feed_remover") {
          const feed = findFeedByRef(raw.id || raw.nome || raw.url);
          if (!feed) throw new Error("feed não encontrado");
          store.deleteFeed(feed.id);
          broadcastState();
          push(acao, "Feed removido", true, feed.name);
        } else if (acao === "site_adicionar") {
          const site = store.addSite({ name: pickText(raw.nome, 80), url: pickText(raw.url, 500), purpose: pickText(raw.proposito, 160) });
          broadcastState();
          push(acao, "Site adicionado", true, site.name);
        } else if (acao === "site_remover") {
          const site = findSiteByRef(raw.id || raw.nome || raw.url);
          if (!site) throw new Error("site não encontrado");
          store.deleteSite(site.id);
          broadcastState();
          push(acao, "Site removido", true, site.name);
        } else if (acao === "site_anotar") {
          const modo = (pickText(raw.modo || raw.subacao, 20) || "salvar").toLowerCase();
          if (modo === "listar") {
            const notes = listNotes(dataDir);
            push(
              acao,
              "Dicas de sites",
              true,
              notes.length ? notes.map((n) => n.host).join(" · ").slice(0, 400) : "nenhuma dica salva"
            );
          } else {
            let host = hostFromUrl(pickText(raw.site || raw.dominio || raw.url, 200));
            if (!host && raw.tab !== undefined && raw.tab !== null && raw.tab !== "") {
              const tabs = await listTabs();
              const tab = (tabs.ok ? tabs.tabs : []).find((t) => String(t.id) === String(raw.tab));
              if (tab) host = hostFromUrl(tab.url);
            }
            if (!host) throw new Error("informe site ou tab");
            if (modo === "ler") {
              const note = readNote(dataDir, host);
              push(acao, "Dicas do site", true, note ? note.text.replace(/\s+/g, " ").slice(0, 800) : "sem dicas para " + host);
            } else if (modo === "esquecer") {
              const apagou = forgetNote(dataDir, host);
              push(acao, apagou ? "Dicas apagadas" : "Nada para apagar", apagou, host);
            } else {
              const texto = raw.texto !== undefined ? String(raw.texto) : raw.nota !== undefined ? String(raw.nota) : "";
              const res = appendNote(dataDir, host, texto);
              push(acao, "Dica salva", true, res.host + " · " + res.bytes + " bytes");
            }
          }
        } else if (acao === "pesquisa") {
          const query = pickText(raw.consulta || raw.query, 200);
          if (!query) throw new Error("consulta obrigatória");
          if (!effectiveSandbox(cfg.sandbox).researchEnabled) throw new Error("pesquisa desativada nas permissões");
          const job = store.addResearch({ query, conversationId: store.getConversation(conversationId) ? conversationId : "main" });
          logActivity("research", `Pesquisa iniciada: ${job.query}`.slice(0, 140));
          broadcastState();
          enqueueResearch(job);
          push(acao, "Pesquisa iniciada", true, job.query);
        } else if (acao === "tarefa") {
          const text = pickText(raw.texto || raw.text, 400);
          if (!text) throw new Error("texto obrigatório");
          const task = store.addTask({ text, conversationId });
          logActivity("task", `Nova tarefa: ${task.text.slice(0, 60)}`);
          broadcastState();
          push(acao, "Tarefa adicionada", true, task.text);
        } else if (acao === "meta") {
          const temTitulo = raw.titulo !== undefined || raw.title !== undefined;
          const modo = (pickText(raw.modo || raw.subacao, 20) || (temTitulo ? "criar" : "")).toLowerCase();
          if (!modo) throw new Error("informe modo ou titulo");
          if (modo === "listar") {
            const resumo = store.state.goals
              .map((g) => `${g.id} · ${g.title} [${g.status || "ativa"} · ${g.progress ?? 0}%]`)
              .join(" · ")
              .slice(0, 400);
            push(acao, "Metas", true, resumo || "nenhuma meta");
          } else if (modo === "criar") {
            const title = pickText(raw.titulo || raw.title, 200);
            if (!title) throw new Error("título obrigatório");
            const goal = store.addGoal({ title, detail: pickText(raw.detalhe || raw.detail, 600), conversationId });
            logActivity("goal", `Nova meta: ${goal.title}`);
            broadcastState();
            push(acao, "Meta adicionada", true, goal.title);
          } else if (!["concluir", "reabrir", "atualizar", "apagar"].includes(modo)) {
            throw new Error("modo inválido: use criar, listar, concluir, reabrir, atualizar ou apagar");
          } else {
            const ids = Array.isArray(raw.ids)
              ? raw.ids.map((v) => String(v || "").trim()).filter(Boolean)
              : raw.id !== undefined && raw.id !== null && raw.id !== ""
                ? [String(raw.id)]
                : [];
            const wanted = pickText(raw.titulo || raw.title || raw.busca, 200).toLowerCase();
            let alvo = ids.length ? store.state.goals.filter((g) => ids.includes(g.id)) : [];
            if (!alvo.length && wanted) {
              alvo = store.state.goals.filter((g) => String(g.title || "").toLowerCase().includes(wanted));
            }
            if (!alvo.length) throw new Error("meta não encontrada: informe id ou titulo");
            if (modo === "concluir") {
              for (const g of alvo) store.updateGoal(g.id, { status: "feita" });
              logActivity("goal", `Metas concluídas: ${alvo.map((g) => g.title.slice(0, 40)).join(", ")}`.slice(0, 140));
              broadcastState();
              push(acao, "Metas concluídas", true, alvo.map((g) => g.title).join(" · ").slice(0, 200));
            } else if (modo === "reabrir") {
              for (const g of alvo) store.updateGoal(g.id, { status: "ativa" });
              broadcastState();
              push(acao, "Metas reabertas", true, alvo.map((g) => g.title).join(" · ").slice(0, 200));
            } else if (modo === "atualizar") {
              const patch = {};
              if (raw.titulo !== undefined || raw.title !== undefined) patch.title = pickText(raw.titulo || raw.title, 200);
              if (raw.detalhe !== undefined || raw.detail !== undefined) {
                patch.detail = String(raw.detalhe !== undefined ? raw.detalhe : raw.detail);
              }
              if (raw.progresso !== undefined || raw.progress !== undefined) {
                patch.progress = Math.trunc(Number(raw.progresso !== undefined ? raw.progresso : raw.progress));
              }
              if (!Object.keys(patch).length) throw new Error("nada para alterar na meta");
              for (const g of alvo) store.updateGoal(g.id, patch);
              broadcastState();
              push(acao, "Meta atualizada", true, alvo.map((g) => g.title).join(" · ").slice(0, 200));
            } else {
              for (const g of alvo) store.deleteGoal(g.id);
              logActivity("goal", `Metas apagadas: ${alvo.map((g) => g.title.slice(0, 40)).join(", ")}`.slice(0, 140));
              broadcastState();
              push(acao, "Metas apagadas", true, alvo.map((g) => g.title).join(" · ").slice(0, 200));
            }
          }
        } else if (acao === "ideia") {
          const text = pickText(raw.texto || raw.text, 400);
          if (!text) throw new Error("texto obrigatório");
          const idea = store.addIdea(text, conversationId);
          logActivity("idea", "Nova ideia registrada");
          broadcastState();
          push(acao, "Ideia registrada", true, idea.text.slice(0, 80));
        } else if (acao === "lembrete") {
          const text = pickText(raw.texto || raw.text, 300);
          if (!text) throw new Error("texto obrigatório");
          const reminder = store.addReminder({ text, at: pickText(raw.quando || raw.at, 40), conversationId });
          broadcastState();
          push(acao, "Lembrete criado", true, reminder.at ? `${reminder.text.slice(0, 60)} (${reminder.at})` : reminder.text.slice(0, 60));
        } else if (acao === "rotina") {
          const routine = store.addRoutine({
            title: pickText(raw.titulo || raw.title, 80),
            instruction: pickText(raw.instrucao || raw.instruction, 2000),
            at: pickText(raw.horario || raw.at, 10) || "09:00",
            days: parseRoutineDays(raw.dias !== undefined ? raw.dias : raw.days),
            enabled: raw.ativo !== undefined ? pickBool(raw.ativo) : true
          });
          if (!routine) throw new Error("título obrigatório");
          logActivity("routine", `Nova rotina: ${routine.title}`);
          broadcastState();
          push(acao, "Rotina criada", true, `${routine.title} (${routine.at})`);
        } else if (acao === "memoria") {
          const main = raw.principal !== undefined ? String(raw.principal || "") : undefined;
          const temp = raw.temporaria !== undefined ? String(raw.temporaria || "") : undefined;
          const forget = pickText(raw.esquecer, 200);
          if (main !== undefined || temp !== undefined) {
            store.writeMemory({ main, temp, reason: "pedido no chat" });
          }
          if (forget) {
            const res = store.forgetMemory(forget);
            push(acao, "Memória atualizada", true, `${res.removed} linha(s) removida(s)`);
          } else if (main !== undefined || temp !== undefined) {
            push(acao, "Memória atualizada", true, "");
          } else {
            throw new Error("informe principal, temporaria ou esquecer");
          }
          broadcastState();
        } else if (acao === "memoria_compartilhada") {
          if (raw.ativo === undefined) throw new Error("informe ativo");
          markNext("memory", { shared: pickBool(raw.ativo) });
          sharedTouched = true;
          push(acao, pickBool(raw.ativo) ? "Memória compartilhada com o Pi" : "Memória privada do OPIN BOT", true, "");
        } else if (acao === "proatividade") {
          const patch = {};
          if (raw.ativo !== undefined) patch.active = pickBool(raw.ativo);
          if (raw.nivel !== undefined) {
            const level = pickText(raw.nivel, 20).toLowerCase();
            if (!PROACTIVITY_LEVELS.includes(level)) throw new Error(`nível desconhecido: ${level || "(vazio)"}`);
            patch.level = level;
          }
          if (raw.intervalo !== undefined) {
            const n = Math.trunc(Number(raw.intervalo));
            if (Number.isFinite(n)) patch.intervalMinutes = Math.min(1440, Math.max(1, n));
          }
          if (raw.teto !== undefined) {
            const n = Math.trunc(Number(raw.teto));
            if (Number.isFinite(n)) patch.dailyCap = Math.min(20, Math.max(0, n));
          }
          if (!Object.keys(patch).length) throw new Error("nada para alterar");
          markNext("proactivity", patch);
          push(acao, "Proatividade atualizada", true, Object.keys(patch).join(", "));
        } else if (acao === "briefing") {
          const patch = {};
          if (raw.ativo !== undefined) patch.enabled = pickBool(raw.ativo);
          if (raw.horario !== undefined) {
            const times = normalizeTimes(raw.horario, next.briefing?.at || cfg.briefing.at);
            patch.times = times;
            patch.at = times[0];
          }
          if (!Object.keys(patch).length) throw new Error("nada para alterar");
          markNext("briefing", patch);
          push(acao, "Briefing atualizado", true, Object.keys(patch).join(", "));
        } else if (acao === "tomada") {
          const on = raw.ativa !== false;
          const reason = pickText(raw.motivo || raw.reason, 200);
          if (on) await ensureRelayUp();
          const relay = getTakeoverRelay();
          const out = on ? await relay.takeover(true, reason) : await relay.takeover(false, "");
          broadcast("takeover", out);
          push(
            acao,
            on ? "Navegador entregue ao humano" : "Navegador liberado para o bot",
            out.on === on,
            on ? "controle humano ativo" : "controle humano encerrado",
          );
        } else {
          throw new Error(`ação desconhecida: ${acao}`);
        }
      } catch (err) {
        push(acao, "Não aplicada", false, String(err?.message || err).slice(0, 200));
      }
    }

    if (configDirty) {
      cfg = saveConfig(configPath, next);
      if (sharedTouched) applyMemorySharing(previous.memory?.shared !== false, cfg.memory?.shared !== false);
      const chatChanged = JSON.stringify(cfg.model.chat) !== JSON.stringify(previous.model.chat);
      const effortChanged = cfg.model.effort !== previous.model.effort;
      const personaChanged = personaDirty || JSON.stringify(cfg.persona) !== JSON.stringify(previous.persona);
      const notificationChanged = JSON.stringify(cfg.ui) !== JSON.stringify(previous.ui) || JSON.stringify(cfg.news) !== JSON.stringify(previous.news) || JSON.stringify(cfg.proactivity) !== JSON.stringify(previous.proactivity);
      if (notificationChanged) broadcast("config_updated", { config: cfg });
      if (chatChanged || effortChanged || personaChanged) resetPi();
      broadcastState();
    }
    if (results.some((r) => r.ok)) {
      logActivity("chat_action", `Chat aplicou ${results.filter((r) => r.ok).length} alteração(ões) no OPIN BOT`);
    }
    return results;
  }

  function enqueueChat(job) {
    const normalized = typeof job === "string" ? { conversationId: "main", message: job } : job;
    chatQueue = chatQueue
      .then(() => handleChat(normalized))
      .catch((err) => {
        console.error("[opin-bot] falha na fila do chat:", err?.message || err);
      });
    return chatQueue;
  }

  function enqueueBtw(conversationId, question) {
    btwQueue = btwQueue
      .then(() => runBtw(conversationId, question))
      .catch((err) => console.error("[opin-bot] btw:", err?.message || err));
    return btwQueue;
  }

  // Nota lateral (/btw): responde em uma sessão efêmera com o contexto recente,
  // sem tocar na rodada principal que continua rodando.
  async function runBtw(conversationId, question) {
    const target = { ...cfg.model.background };
    const soul = soulContext(readIdentityFile(soulPath(store.memoryDir)).text);
    const conv = store.getConversation(conversationId);
    const recent = (conv?.messages || [])
      .slice(-10)
      .map((m) => `${m.role}: ${String(m.text || "").replace(/\s+/g, " ").slice(0, 300)}`)
      .join("\n");
    const memory = store.readMemory();
    const system =
      buildPersona(cfg, { tools: false }) + injSuffix() +
      (soul ? " " + soul : "") +
      " Você responde a uma pergunta lateral enquanto a tarefa principal continua. Seja curto e direto, sem interromper a tarefa.";
    const prompt = [
      memory.main.trim() ? "[Memória]\n" + memory.main.trim().slice(0, 4000) : "",
      recent ? "[Conversa recente]\n" + recent : "",
      "[Pergunta lateral do usuário]\n" + question
    ]
      .filter(Boolean)
      .join("\n\n");
    const client = piFactory({
      cwd: rootDir,
      provider: target.provider,
      model: target.model,
      ephemeral: true,
      extraArgs: ["--system-prompt", system, "--no-tools", "--no-extensions"],
      timeoutMs: 120000
    });
    let text = "";
    try {
      if (client && typeof client.start === "function") await client.start();
      const result = await client.prompt(prompt);
      text = String(result?.text || "").trim();
    } catch (err) {
      text = "Não consegui responder a nota lateral: " + String(err?.message || err).slice(0, 200);
    } finally {
      await stopPiInstance(client);
    }
    if (!text) text = "Não consegui responder a nota lateral agora.";
    store.addMessage(conversationId, "assistant", text, {
      btw: true,
      card: { title: "Nota lateral", lines: [question.slice(0, 200)] }
    });
    logActivity("chat", "Respondeu uma pergunta lateral (/btw)");
    broadcast("chat_done", { conversationId, text });
    broadcastState();
  }

  async function handleChat({ conversationId = "main", message, attachments = [] }) {
    const conv = store.getConversation(conversationId);
    if (!conv) return;
    chatStopRequested = false;
    store.setConversationStatus(conversationId, "em andamento");
    setBot("trabalhando", "lendo sua mensagem");
    let reply = null;
    try {
      const memory = store.readMemory();
      const contextParts = [];
      if (memory.main.trim()) contextParts.push(`[Memória principal do usuário]\n${memory.main.trim().slice(0, 6000)}`);
      if (memory.temp.trim()) contextParts.push(`[Memória temporária da sessão]\n${memory.temp.trim().slice(0, 3000)}`);
      const fileParts = (Array.isArray(attachments) ? attachments : [])
        .map((a) => getUpload(a && a.id))
        .filter(Boolean)
        .map((meta) => `- ${meta.name} (${meta.type}, ${meta.size} bytes): ${meta.path}`);
      if (fileParts.length) {
        contextParts.push(`[Anexos enviados nesta mensagem: abra os arquivos pelo caminho quando precisar]\n${fileParts.join("\n")}`);
      }
      const notesCtx = siteNotesContext(dataDir, message);
      if (notesCtx) contextParts.push(notesCtx);
      const promptText = contextParts.length ? `${contextParts.join("\n\n")}\n\n[Mensagem do usuário]\n${message}` : message;
      const attempts = buildAttempts(cfg.model.chat, cfg.model.fallbacks);
      // Reserva embutida: se o modelo escolhido devolver vazio ou falhar, tenta
      // o lightning da NIM, que responde de forma estável no RPC do Pi.
      const safeModel = { provider: "nim", model: "nvidia/nemotron-3.5-lightning-30b-a3b", source: "fallback" };
      if (
        !attempts.some((a) => a.provider === safeModel.provider && a.model === safeModel.model) &&
        modelKeyExists(modelsFilePath(), safeModel.provider, safeModel.model)
      ) {
        attempts.push(safeModel);
      }
      let lastError = null;
      for (let i = 0; i < attempts.length; i++) {
        const target = attempts[i];
        let streamed = false;
        let reasoning = "";
        try {
          const client = await getPi(conversationId, target, { expertId: conv.expertId || "", attachments: fileParts });
          setBot("trabalhando", "pensando");
          const result = await client.prompt(promptText, {
            onDelta: (delta) => {
              streamed = true;
              broadcast("chat_delta", { conversationId, text: delta });
            },
            onReasoning: (delta) => {
              reasoning += delta;
              broadcast("chat_reasoning", { conversationId, text: delta });
            }
          });
          const resultText = String(result?.text || "").trim();
          if (!resultText) {
            const diag = String(client.lastErrorText || "")
              .trim()
              .slice(0, 240) ||
              String(client.lastStderr || "")
                .trim()
                .split(/\r?\n/)
                .filter((line) => /error|401|403|429|invalid|unauthor|quota/i.test(line))
                .slice(-2)
                .join(" ")
                .slice(0, 240);
            lastError = new Error(
              "o modelo " + target.model + " (" + target.provider + ") devolveu resposta vazia" + (diag ? ": " + diag : "")
            );
            recordModelUsage({ role: "chat", ...target, result, ok: false, note: target.source });
            resetPi();
            if (i < attempts.length - 1) {
              logActivity(
                "model_fallback",
                `Modelo ${target.model} (${target.provider}) respondeu vazio${diag ? " [" + diag.slice(0, 120) + "]" : ""}; tentando ${attempts[i + 1].model}`
              );
              broadcastState();
              continue;
            }
          }
          recordModelUsage({ role: "chat", ...target, result, ok: true, note: target.source });
          const rawReply = resultText || "O modelo não devolveu texto nesta rodada. Tente de novo ou troque o modelo em Configurações.";
          const actionExtract = extractChatActions(rawReply);
          const extracted = extractArtifacts(actionExtract.text);
          const saved = extracted.artifacts.map((block) => store.addArtifact({ ...block, conversationId }));
          for (const artifact of saved) logActivity("artifact", `Artefato criado: ${artifact.title}`);
          let actionResults = [];
          if (actionExtract.actions.length || actionExtract.errors.length) {
            actionResults = await applyChatActions(actionExtract.actions, { conversationId });
            for (const message of actionExtract.errors) {
              actionResults.push({ acao: "bloco", label: "Bloco de ações inválido", ok: false, detalhe: message });
            }
          }
          let text = saved.length ? extracted.text || `Artefato criado: ${saved[0].title}` : extracted.text;
          const extra = { reasoning: String(result?.reasoning || reasoning).trim() };
          if (saved.length) extra.artifactId = saved[0].id;
          if (saved.length > 1) extra.card = { title: `${saved.length} artefatos criados`, lines: saved.map((item) => item.title) };
          if (actionResults.length) broadcast("chat_actions", { conversationId, actions: actionResults });

          // Loop agêntico: os resultados aplicados voltam para o modelo na
          // mesma rodada, para ele continuar a tarefa sem esperar mensagem
          // nova do usuário. O teto é de rodadas e de orçamento, não de
          // infraestrutura: o modelo decide quando a tarefa fecha.
          let rounds = 1;
          // Repetir a mesma ação em rodadas seguidas não muda nada além do
          // custo: quando o bloco é idêntico ao anterior, o laço fecha.
          let lastSig = JSON.stringify(actionExtract.actions || []);
          while (actionResults.length && rounds < AGENT_ROUNDS_MAX && !chatStopRequested && !overDailyBudget()) {
            rounds += 1;
            const feed = actionResults
              .map(
                (item) =>
                  `- ${item.acao}: ${item.label} ${item.ok ? "ok" : "falhou"} — ${String(item.detalhe || "")
                    .replace(/\s+/g, " ")
                    .slice(0, 300)}`
              )
              .join("\n");
            const roundPrompt =
              "[Resultados das ações aplicadas nesta rodada]\n" +
              feed +
              "\n\nSe a tarefa ainda pede passos, emita as próximas ações no bloco ~~~opin. Se terminou, responda ao usuário em texto simples, sem bloco.";
            let roundResult = null;
            try {
              roundResult = await client.prompt(roundPrompt, {
                onDelta: (delta) => {
                  streamed = true;
                  broadcast("chat_delta", { conversationId, text: delta });
                },
                onReasoning: (delta) => {
                  reasoning += delta;
                  broadcast("chat_reasoning", { conversationId, text: delta });
                }
              });
            } catch (roundErr) {
              logActivity("chat_error", `Rodada ${rounds} do loop falhou: ${String(roundErr?.message || roundErr).slice(0, 160)}`);
              break;
            }
            const roundText = String(roundResult?.text || "").trim();
            recordModelUsage({
              role: "chat",
              ...target,
              result: roundResult,
              ok: Boolean(roundText),
              note: target.source + ` (rodada ${rounds})`
            });
            if (!roundText) break;
            const roundExtract = extractChatActions(roundText);
            const roundSig = JSON.stringify(roundExtract.actions || []);
            if (roundExtract.actions.length && roundSig === lastSig) break;
            lastSig = roundSig;
            const roundArt = extractArtifacts(roundExtract.text);
            const roundSaved = roundArt.artifacts.map((block) => store.addArtifact({ ...block, conversationId }));
            for (const artifact of roundSaved) logActivity("artifact", `Artefato criado: ${artifact.title}`);
            saved.push(...roundSaved);
            if (roundSaved.length && !extra.artifactId) extra.artifactId = roundSaved[0].id;
            let roundResults = [];
            if (roundExtract.actions.length || roundExtract.errors.length) {
              roundResults = await applyChatActions(roundExtract.actions, { conversationId });
              for (const message of roundExtract.errors) {
                roundResults.push({ acao: "bloco", label: "Bloco de ações inválido", ok: false, detalhe: message });
              }
            }
            if (roundSaved.length > 1) {
              extra.card = { title: `${saved.length} artefatos criados`, lines: saved.map((item) => item.title) };
            }
            if (roundResults.length) {
              broadcast("chat_actions", { conversationId, actions: roundResults });
              actionResults = actionResults.concat(roundResults);
            }
            text = roundArt.text || text;
            if (!roundResults.length) break;
          }

          if (actionResults.length && !text) {
            const okCount = actionResults.filter((item) => item.ok).length;
            text = okCount ? `Alterações aplicadas no OPIN BOT (${okCount}).` : "Não consegui aplicar as alterações pedidas.";
          }
          if (!text) text = "Não consegui montar uma resposta agora.";
          if (actionResults.length) extra.chatActions = actionResults;
          store.addMessage(conversationId, "assistant", text, extra);
          reply = text;
          lastError = null;
          break;
        } catch (err) {
          lastError = err;
          recordModelUsage({ role: "chat", ...target, ok: false, note: target.source });
          resetPi();
          if (streamed) {
            lastError = err;
            broadcast("chat_reset", { conversationId });
          }
          if (i < attempts.length - 1) {
            logActivity("model_fallback", `Modelo ${target.model} falhou; tentando ${attempts[i + 1].model}`);
            broadcastState();
          }
        }
      }
      if (reply === null) throw lastError || new Error("falha desconhecida");
      store.updateConversation(conversationId, { status: conv.parallel ? "aguardando você" : "ociosa" });
      logActivity("chat", conversationId === "main" ? "Respondeu no chat principal" : "Respondeu em conversa paralela");
      broadcast("chat_done", { conversationId, text: reply });
      broadcastState();
    } catch (err) {
      const detail = String(err?.message || err).slice(0, 400);
      if (chatStopRequested) {
        const stopText = "Geração interrompida.";
        store.addMessage(conversationId, "assistant", stopText);
        store.updateConversation(conversationId, { status: "ociosa" });
        logActivity("chat_stop", "Geração interrompida pelo usuário");
        broadcast("chat_done", { conversationId, text: stopText });
        broadcastState();
      } else {
        console.error("[opin-bot] erro no chat:", detail);
        const notice = `${NOTICE_PREFIX}${detail}`;
        store.addMessage(conversationId, "assistant", notice);
        store.updateConversation(conversationId, { status: "ociosa" });
        logActivity("chat_error", "Falha ao chamar o Pi: " + detail.slice(0, 160));
        broadcast("chat_done", { conversationId, text: notice });
        broadcastState();
      }
    } finally {
      setBot("ocioso", "");
    }
    if (reply) scheduleMemoryUpdate(message, reply);
  }

  // ---------- memória incremental ----------

  let memoryQueue = Promise.resolve();

  async function runMemoryUpdate(userText, assistantText) {
    if (overDailyBudget()) {
      logActivity("budget", "Revisão da memória adiada: teto diário de custo atingido");
      broadcastState();
      return;
    }
    const bgModel = cfg.model.background || cfg.model.chat;
    const client = piFactory({
      cwd: rootDir,
      provider: bgModel.provider,
      model: bgModel.model,
      ephemeral: true,
      extraArgs: ["--system-prompt", MEMORY_PERSONA, "--no-tools", "--no-extensions"],
      timeoutMs: 120000
    });
    let raw = "";
    let usageResult = null;
    let failed = "";
    try {
      if (client && typeof client.start === "function") await client.start();
      const result = await client.prompt(buildMemoryPrompt(store.readMemory(), userText, assistantText));
      usageResult = result;
      raw = String(result?.text || "");
    } catch (err) {
      failed = String(err?.message || err);
    } finally {
      await stopPiInstance(client);
    }
    if (failed) {
      recordModelUsage({ role: "background", provider: bgModel.provider, model: bgModel.model, ok: false });
      throw new Error(failed);
    }
    recordModelUsage({ role: "background", provider: bgModel.provider, model: bgModel.model, result: usageResult, ok: true });
    const current = store.readMemory();
    const parsed = parseMemoryUpdate(raw, current);
    if (!parsed) {
      logActivity("memory_error", "O modelo de fundo não devolveu uma memória válida");
      broadcastState();
      return;
    }
    const nextMain = preserveMarker(parsed.main, current.main, MEMORY_MAIN_MARKER);
    const nextTemp = preserveMarker(parsed.temp, current.temp, MEMORY_TEMP_MARKER);
    if (nextMain === current.main && nextTemp === current.temp) return;
    store.writeMemory({ main: nextMain, temp: nextTemp, reason: "revisão automática" });
    store.markMemoryUpdated();
    logActivity("memory", "Memória revisada pelo modelo de fundo");
    broadcast("memory_updated", { updatedAt: store.state.meta.memoryUpdatedAt });
    broadcastState();
  }

  function scheduleMemoryUpdate(userText, assistantText) {
    if (!cfg.memory || cfg.memory.autoUpdate === false) return memoryQueue;
    memoryQueue = memoryQueue
      .then(() => runMemoryUpdate(userText, assistantText))
      .catch((err) => {
        console.error("[opin-bot] falha ao consolidar memória:", err?.message || err);
        try {
          logActivity("memory_error", "Falha ao revisar a memória: " + String(err?.message || err).slice(0, 160));
          broadcastState();
        } catch {}
      });
    return memoryQueue;
  }

  // ---------- notícias ----------

  let refreshingNews = false;

  async function refreshNews({ reason = "manual" } = {}) {
    if (refreshingNews) return { accepted: true, already: true };
    refreshingNews = true;
    setBot("trabalhando", "buscando notícias");
    try {
      const result = await collector({
        prompt: cfg.news.prompt,
        interests: cfg.news.interests,
        limit: cfg.news.limit,
        sourceMode: cfg.news.sourceMode || "auto",
        feeds: store.enabledFeeds()
      });
      const items = Array.isArray(result?.items) ? result.items : [];
      store.setNews(items, Array.isArray(result?.queries) ? result.queries : [], Array.isArray(result?.sources) ? result.sources : []);
      if (Array.isArray(result?.sources) && result.sources.length) {
        store.recordSiteUses(result.sources, "Notícias");
      }
      logActivity("news", `Buscou ${items.length} notícia${items.length === 1 ? "" : "s"} (${reason})`);
      if (reason === "agenda") {
        notify({ kind: "news", title: "Notícias atualizadas", text: `${items.length} notícia${items.length === 1 ? "" : "s"} buscada${items.length === 1 ? "" : "s"}.`, link: "noticias" });
      }
      broadcast("news_done", { count: items.length });
    } catch (err) {
      const detail = String(err?.message || err).slice(0, 300);
      console.error("[opin-bot] erro nas notícias:", detail);
      logActivity("news_error", `Falha ao buscar notícias: ${detail}`);
    } finally {
      refreshingNews = false;
      setBot("ocioso", "");
    }
    return { accepted: true };
  }

  // ---------- aprovações, regras e auditoria ----------

  function capabilitySandbox() {
    const caps = sandboxCapabilities(cfg.sandbox);
    const fileMode = caps.fileWrite?.mode || "memory-only";
    return {
      browser: caps.browser?.enabled === true,
      allowPrivateHosts: caps.allowPrivateHosts === true,
      fileWrite: fileMode,
      capabilities: { fileWrite: { mode: fileMode, roots: caps.fileWrite?.roots || [] } }
    };
  }

  function getBrowserRelay() {
    const b = cfg.browser || {};
    const relayUrl = typeof b.relayUrl === "string" && b.relayUrl ? b.relayUrl : "http://127.0.0.1:19989";
    return createBrowserRelay({ relayUrl, allowPrivateHosts: false, timeoutMs: 15000 });
  }

  function getTakeoverRelay() {
    const b = cfg.browser || {};
    const relayUrl = typeof b.relayUrl === "string" && b.relayUrl ? b.relayUrl : "http://127.0.0.1:19989";
    return createBrowserRelay({ relayUrl, allowPrivateHosts: false, timeoutMs: 90000 });
  }

  // Sobe o relay do navegador sob demanda: clicar no botão de takeover não deve
  // exigir que o usuário rode comando. Spawn oculto e detached, espera /health.
  async function ensureRelayUp() {
    const b = cfg.browser || {};
    const relayUrl = (typeof b.relayUrl === "string" && b.relayUrl ? b.relayUrl : "http://127.0.0.1:19989").replace(/\/+$/, "");
    const probe = async () => {
      try {
        const res = await fetch(relayUrl + "/health", { signal: AbortSignal.timeout(2000) });
        return res.ok;
      } catch {
        return false;
      }
    };
    if (await probe()) return true;
    const relayPath = path.join(rootDir, "scripts", "browser-relay.mjs");
    if (!fs.existsSync(relayPath)) return false;
    let port = 19989;
    try {
      const parsed = new URL(relayUrl);
      if (parsed.port) port = Number(parsed.port);
    } catch {
      // relayUrl inválida cai no padrão; a chamada seguinte devolve erro claro.
    }
    try {
      const relayArgs = [relayPath, "--port", String(port)];
      const attach = typeof cfg.browser?.attachUrl === "string" ? cfg.browser.attachUrl.trim() : "";
      if (attach) relayArgs.push("--attach", attach);
      if (cfg.browser?.groupTabs === true) relayArgs.push("--browse-group");
      const child = spawn(process.execPath, relayArgs, {
        cwd: rootDir,
        detached: true,
        stdio: "ignore",
        windowsHide: true
      });
      child.on("error", () => {});
      child.unref();
    } catch {
      return false;
    }
    for (let i = 0; i < 48; i++) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      if (await probe()) return true;
    }
    return false;
  }

  async function executeApprovalAction(kind, payload = {}) {
    if (kind === "site.add") {
      const site = store.addSite({ name: payload.name, url: payload.url, purpose: payload.purpose || "Aprovado pelo usuário" });
      return { siteId: site.id, url: site.url };
    }
    if (kind === "reminder.add") {
      const text = String(payload.text || "").trim();
      if (!text) {
        const err = new Error("Lembrete sem texto");
        err.status = 400;
        throw err;
      }
      const reminder = store.addReminder({ text, at: payload.at || new Date().toISOString(), conversationId: payload.conversationId || "" });
      return { reminderId: reminder.id };
    }
    if (kind === "task.add") {
      const text = String(payload.text || "").trim();
      if (!text) {
        const err = new Error("Tarefa sem texto");
        err.status = 400;
        throw err;
      }
      const task = store.addTask({ text, conversationId: payload.conversationId || "" });
      return { taskId: task.id };
    }
    if (kind === "browser.open" || kind === "browser.submit") {
      const data = normalizeAction(kind, payload);
      if (!data || !data.url) {
        const err = new Error("Endereço inválido para o navegador");
        err.status = 400;
        throw err;
      }
      if (!(await ensureRelayUp())) {
        const err = new Error("O relay do navegador não subiu automaticamente");
        err.status = 503;
        throw err;
      }
      const takeover = await getTakeoverRelay().takeoverStatus();
      if (takeover.on) {
        const err = new Error("Navegador sob controle humano. Encerrar o controle antes de agir.");
        err.status = 409;
        throw err;
      }
      const relay = getBrowserRelay();
      const opened = await relay.open(data.url);
      const tabId = opened && opened.tabId != null ? opened.tabId : opened;
      if (kind === "browser.submit") {
        if (!data.selector) {
          const err = new Error("Seletor obrigatório para enviar");
          err.status = 400;
          throw err;
        }
        await relay.submit(tabId, data.selector);
      }
      return { tabId };
    }
    if (kind === "file.write") {
      const data = normalizeAction(kind, payload);
      if (!data || !data.path) {
        const err = new Error("Caminho inválido para escrita");
        err.status = 400;
        throw err;
      }
      const baseDir = path.join(rootDir, "data", "files");
      const target = path.resolve(baseDir, data.path);
      if (!target.startsWith(path.resolve(baseDir) + path.sep)) {
        const err = new Error("Caminho fora da pasta permitida");
        err.status = 400;
        throw err;
      }
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, String(data.content || ""), "utf8");
      return { path: target };
    }
    const err = new Error("Tipo de ação desconhecido");
    err.status = 400;
    throw err;
  }

  async function proposeApproval({ kind, label = "", payload = {} } = {}) {
    if (!APPROVAL_KINDS.includes(kind)) {
      const err = new Error("Tipo de aprovação inválido");
      err.status = 400;
      throw err;
    }
    if (kind === "browser.open" || kind === "browser.submit" || kind === "file.write") {
      const policy = actionPolicy(kind, payload, { sandbox: capabilitySandbox(), config: cfg });
      if (policy === "deny") {
        const blockedTarget = actionTarget(kind, payload);
        const blocked = store.addApproval({ kind, label, payload, status: "auto_negada", note: "Política de permissões negou" });
        store.addAudit("regra", "ação negada pela política", blockedTarget, kind);
        logActivity("approval", `Ação ${kind} negada pela política: ${blockedTarget}`.slice(0, 140));
        broadcastState();
        return { approval: blocked, executed: false };
      }
    }
    const rule = store.findRule(kind, payload);
    const target = actionTarget(kind, payload);
    if (rule && rule.decision === "deny") {
      const approval = store.addApproval({ kind, label, payload, status: "auto_negada", ruleId: rule.id, note: "Regra permanente negou" });
      store.addAudit("regra", "ação negada automaticamente", target, `${kind} por regra ${rule.pattern || "*"}`);
      logActivity("approval", `Ação ${kind} negada por regra: ${target}`.slice(0, 140));
      broadcastState();
      return { approval, executed: false };
    }
    if (rule && rule.decision === "allow") {
      let executed = false;
      let note = "Regra permanente aprovou";
      try {
        await executeApprovalAction(kind, payload);
        executed = true;
      } catch (err) {
        note = "Regra aprovou, mas a ação falhou: " + String(err?.message || err).slice(0, 100);
      }
      const approval = store.addApproval({ kind, label, payload, status: executed ? "auto_aprovada" : "auto_negada", ruleId: rule.id, note });
      store.addAudit("regra", executed ? "ação executada automaticamente" : "ação automática falhou", target, `${kind} por regra ${rule.pattern || "*"}`);
      logActivity("approval", `Ação ${kind} ${executed ? "executada" : "negada"} por regra: ${target}`.slice(0, 140));
      broadcastState();
      return { approval, executed };
    }
    // Política "sempre perguntar": sem regra explícita, a ação fica pendente
    // mesmo no modo auto. Regras allow continuam valendo como permissão dada.
    if (mustAlwaysAsk(kind, cfg.approval.policy)) {
      const approval = store.addApproval({ kind, label, payload, status: "pendente", note: "Política: sempre perguntar" });
      store.addAudit("política", "ação sempre pede aprovação", target, kind);
      logActivity("approval", `Ação ${kind} aguardando aprovação (sempre perguntar): ${target}`.slice(0, 140));
      broadcastState();
      return { approval, executed: false };
    }
    // Modo auto (fora do away): categorias de baixo risco executam sem perguntar.
    // Regras permanentes acima têm precedência; o padrão "ask" não muda nada.
    if (cfg.approval.mode === "auto" && cfg.approval.away !== true && LOW_RISK_APPROVAL_KINDS.has(kind)) {
      let executed = false;
      try {
        await executeApprovalAction(kind, payload);
        executed = true;
      } catch {
        executed = false;
      }
      const approval = store.addApproval({
        kind,
        label,
        payload,
        status: executed ? "auto_aprovada" : "auto_negada",
        note: executed ? "Modo auto aprovou" : "Modo auto tentou executar e falhou"
      });
      store.addAudit("auto", executed ? "ação aprovada no modo auto" : "ação do modo auto falhou", target, kind);
      logActivity("approval", `Ação ${kind} ${executed ? "executada" : "falhou"} no modo auto: ${target}`.slice(0, 140));
      broadcastState();
      return { approval, executed };
    }
    const approval = store.addApproval({ kind, label, payload, status: "pendente" });
    logActivity("approval", `Aprovação pendente: ${kind} ${target}`.slice(0, 140));
    notify({ kind: "approval", title: "Ação aguardando aprovação", text: `${label || kind}: ${target}`.slice(0, 300), link: "aprovacoes" });
    broadcastState();
    return { approval, executed: false };
  }

  async function decideApproval(id, { decision, remember = false, note = "" } = {}) {
    const approval = store.state.approvals.find((item) => item.id === id);
    if (!approval) {
      const err = new Error("Aprovação não encontrada");
      err.status = 404;
      throw err;
    }
    if (approval.status !== "pendente") {
      const err = new Error("Aprovação já decidida");
      err.status = 409;
      throw err;
    }
    if (decision !== "approve" && decision !== "deny") {
      const err = new Error("Decisão inválida");
      err.status = 400;
      throw err;
    }
    const target = actionTarget(approval.kind, approval.payload);
    let ruleId = null;
    if (remember) {
      const pattern = approval.kind === "site.add" ? target : "*";
      const rule = store.addRule({ kind: approval.kind, pattern, decision: decision === "approve" ? "allow" : "deny" });
      if (rule) ruleId = rule.id;
    }
    if (decision === "approve") {
      try {
        await executeApprovalAction(approval.kind, approval.payload);
      } catch (err) {
        const e = new Error("Não foi possível executar: " + String(err?.message || err));
        e.status = 400;
        throw e;
      }
      store.updateApproval(id, { status: "aprovada", ruleId: ruleId || approval.ruleId || null, note });
    } else {
      store.updateApproval(id, { status: "negada", ruleId: ruleId || approval.ruleId || null, note });
    }
    store.addAudit(
      "usuário",
      decision === "approve" ? "aprovou ação" : "negou ação",
      target,
      `${approval.kind}${ruleId ? " com regra permanente" : ""}`
    );
    logActivity("approval", `Ação ${approval.kind} ${decision === "approve" ? "aprovada" : "negada"}: ${target}`.slice(0, 140));
    broadcastState();
    return store.state.approvals.find((item) => item.id === id);
  }

  function hasSiteOrPendingApproval(url) {
    const normalized = normalizeSiteUrl(url);
    if (!normalized) return true;
    if (store.state.sites.some((site) => site.url === normalized)) return true;
    return store.state.approvals.some(
      (item) => item.kind === "site.add" && item.status === "pendente" && normalizeSiteUrl(item.payload?.url) === normalized
    );
  }

  // ---------- pesquisa de fundo somente leitura ----------

  let researchQueue = Promise.resolve();

  function researchMarkdown(result) {
    const parts = [`# ${result.title}`, "", result.summary, "", "## Itens"];
    result.items.forEach((item, index) => {
      parts.push(`${index + 1}. [${item.title}](${item.url})${item.source ? ` (${item.source})` : ""}`);
    });
    return parts.join("\n");
  }

  function enqueueResearch(job) {
    researchQueue = researchQueue
      .then(() => executeResearch(job))
      .catch((err) => console.error("[opin-bot] pesquisa:", err?.message || err));
    return researchQueue;
  }

  async function executeResearch(job) {
    try {
      const result = await runResearch({
        query: job.query,
        collector,
        sandbox: cfg.sandbox,
        fetchImpl: researchFetch,
        sites: store.state.sites.map((site) => ({ name: site.name, url: site.url }))
      });
      if (result.sources.length) store.recordSiteUses(result.sources, "Pesquisa");
      const artifact = store.addArtifact({
        title: result.title,
        kind: "relatorio",
        content: researchMarkdown(result),
        conversationId: job.conversationId
      });
      const cardLines = result.lines.slice(0, 12);
      const entry = store.addMessage(job.conversationId, "assistant", `Pesquisa concluída: ${job.query}`, {
        card: { title: result.title, lines: cardLines },
        artifactId: artifact.id
      });
      store.updateResearch(job.id, {
        status: "concluida",
        summary: result.summary,
        items: result.items,
        sources: result.sources,
        pages: result.pages,
        queries: result.queries,
        artifactId: artifact.id,
        messageId: entry?.id || ""
      });
      logActivity("research", `Pesquisa concluída: ${job.query}`.slice(0, 140));
      for (const source of result.sources.slice(0, 3)) {
        if (!source || !source.url || hasSiteOrPendingApproval(source.url)) continue;
        await proposeApproval({
          kind: "site.add",
          label: `Guardar fonte ${source.name || source.url}`.slice(0, 160),
          payload: { name: source.name || "", url: source.url, purpose: `Fonte da pesquisa: ${job.query}`.slice(0, 160) }
        });
      }
      broadcast("research_done", { id: job.id, status: "concluida" });
    } catch (err) {
      const detail = String(err?.message || err).slice(0, 300);
      store.updateResearch(job.id, { status: "erro", error: detail });
      logActivity("research_error", `Pesquisa falhou: ${detail}`.slice(0, 200));
    }
    broadcastState();
  }

  // ---------- brief e proatividade ----------

  function buildBriefLines(now = new Date()) {
    const lines = [];
    const news = store.state.news;
    if (news.items?.length) {
      lines.push(`Notícias (${news.items.length}):`);
      news.items.slice(0, 3).forEach((item, index) => {
        lines.push(`${index + 1}. ${item.title}${item.source ? ` (${item.source})` : ""}`);
      });
    } else {
      lines.push("Notícias: nenhuma busca ainda. Use Buscar agora na tela de Notícias.");
    }
    const activeGoals = store.state.goals.filter((g) => g.status === "ativa");
    if (activeGoals.length) {
      lines.push(`Metas ativas (${activeGoals.length}):`);
      activeGoals.slice(0, 3).forEach((g) => lines.push(`${g.title} (${g.progress || 0}%)`));
    }
    const openTasks = store.state.tasks.filter((t) => !t.done);
    if (openTasks.length) {
      lines.push(`Tarefas abertas (${openTasks.length}):`);
      openTasks.slice(0, 3).forEach((t) => lines.push(t.text));
    }
    const pendingApprovals = store.state.approvals.filter((a) => a.status === "pendente");
    if (pendingApprovals.length) lines.push(`Aprovações pendentes: ${pendingApprovals.length}.`);
    const openIdeas = store.state.ideas.filter((i) => i.status === "nova");
    if (openIdeas.length) lines.push(`Ideias novas: ${openIdeas.length}.`);
    if (lines.length === 0) lines.push("Nada novo por aqui. Bom trabalho.");
    return lines;
  }

  async function runBrief({ reason = "manual", now = new Date() } = {}) {
    try {
      if (reason === "agenda") {
        if (inQuietHours(now, cfg.proactivity.quietHours)) {
          logActivity("brief", "Brief adiado: horário de silêncio");
          broadcastState();
          return { delivered: false, skipped: "quiet" };
        }
        const dateKey = localDateKey(now);
        const cap = effectiveProactivity(cfg.proactivity.level, cfg.proactivity.dailyCap);
        if (store.interruptionsToday(dateKey) >= cap) {
          logActivity("brief", "Brief adiado: orçamento de interrupções do dia esgotado");
          broadcastState();
          return { delivered: false, skipped: "budget" };
        }
        store.noteInterruption(dateKey);
      }
      const lines = buildBriefLines(now);
      const hour = now.getHours();
      const greeting = hour < 12 ? "Bom dia" : hour < 18 ? "Boa tarde" : "Boa noite";
      const title = `Brief das ${localTimeKey(now)}`;
      const entry = store.addMessage("main", "assistant", `${greeting}. Resumo do dia:`, { card: { title, lines } });
      logActivity("brief", `Brief entregue (${reason})`);
      notify({ kind: "brief", title, text: lines[0] || "", link: "conversa" });
      broadcast("brief_done", { delivered: true });
      broadcastState();
      return { delivered: true, lines, messageId: entry?.id || "" };
    } catch (err) {
      logActivity("brief_error", "Falha ao montar o brief: " + String(err?.message || err).slice(0, 120));
      broadcastState();
      return { delivered: false, skipped: "error", error: String(err?.message || err) };
    }
  }

  function checkinSections() {
    const sections = [];
    const reminders = store.state.reminders.filter((r) => !r.done);
    if (reminders.length) {
      sections.push({ label: `Lembretes pendentes (${reminders.length}):`, items: reminders.slice(0, 3).map((r) => r.text) });
    }
    const openTasks = store.state.tasks.filter((t) => !t.done);
    if (openTasks.length) {
      sections.push({ label: `Tarefas abertas (${openTasks.length}):`, items: openTasks.slice(0, 3).map((t) => t.text) });
    }
    const activeGoals = store.state.goals.filter((g) => g.status === "ativa");
    if (activeGoals.length) {
      sections.push({ label: `Metas ativas (${activeGoals.length}):`, items: activeGoals.slice(0, 3).map((g) => `${g.title} (${g.progress || 0}%)`) });
    }
    const news = store.state.news;
    if (news.items?.length) {
      sections.push({
        label: `Notícias recentes (${news.items.length}):`,
        items: news.items.slice(0, 2).map((item) => item.title + (item.source ? ` (${item.source})` : ""))
      });
    }
    const pendingApprovals = store.state.approvals.filter((a) => a.status === "pendente");
    if (pendingApprovals.length) {
      sections.push({ label: "Aprovações pendentes:", items: [`${pendingApprovals.length} aguardando você`] });
    }
    const openIdeas = store.state.ideas.filter((i) => i.status === "nova");
    if (openIdeas.length) {
      sections.push({ label: "Ideias propostas:", items: openIdeas.slice(0, 2).map((i) => i.text.slice(0, 120)) });
    }
    return sections;
  }

  // Assinatura do conteúdo, independente da ordem: se nada mudou, não repete.
  function checkinSignature(sections) {
    return sections
      .map((s) => s.label + "|" + s.items.join("|"))
      .sort()
      .join("\n");
  }

  async function runPresenceCheck({ reason = "agenda", now = new Date(), checkQuiet = true, force = false } = {}) {
    try {
      if (checkQuiet && inQuietHours(now, cfg.proactivity.quietHours)) {
        return { delivered: false, skipped: "quiet" };
      }
      const sections = checkinSections();
      const signature = checkinSignature(sections) || "vazio";
      if (!force && signature === lastCheckinSignature) {
        // Mesma informação de antes: não vale repetir e gastar a paciência do usuário.
        lastPresenceAt = Date.now();
        logActivity("presence", "Check-in adiado: nada mudou desde o último");
        return { delivered: false, skipped: "same" };
      }
      let lines;
      if (!sections.length) {
        lines = ["Nada pendente agora. Tudo em dia."];
      } else {
        lines = [];
        for (let i = 0; i < sections.length; i++) {
          const section = sections[(i + checkinTurn) % sections.length];
          if (section.label) lines.push(section.label);
          for (const item of section.items) lines.push(item);
        }
      }
      const title = `${CHECKIN_TITLES[checkinTurn % CHECKIN_TITLES.length]} das ${localTimeKey(now)}`;
      const entry = store.addMessage("main", "assistant", `${title}:`, { card: { title, lines } });
      lastCheckinSignature = signature;
      checkinTurn += 1;
      logActivity("presence", `Check-in entregue (${reason})`);
      lastPresenceAt = Date.now();
      if (reason === "agenda") notify({ kind: "presence", title, text: lines[0] || "", link: "conversa" });
      broadcastState();
      return { delivered: true, lines, messageId: entry?.id || "" };
    } catch (err) {
      logActivity("presence_error", "Falha no check-in: " + String(err?.message || err).slice(0, 120));
      broadcastState();
      return { delivered: false, skipped: "error", error: String(err?.message || err) };
    }
  }

  // ---------- ideias ----------

  function normalizeIdeaText(text) {
    return String(text || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9 ]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function ideasLookAlike(a, b) {
    const words = (t) => new Set(normalizeIdeaText(t).split(" ").filter((w) => w.length > 3));
    const A = words(a);
    const B = words(b);
    if (!A.size || !B.size) return false;
    let overlap = 0;
    for (const w of A) if (B.has(w)) overlap += 1;
    return overlap / Math.min(A.size, B.size) >= 0.6;
  }

  function parseIdeaList(raw) {
    const out = [];
    const match = String(raw || "").match(/\{[\s\S]*\}/);
    if (match) {
      try {
        const obj = JSON.parse(match[0]);
        const arr = Array.isArray(obj.ideias) ? obj.ideias : Array.isArray(obj.ideas) ? obj.ideas : [];
        for (const item of arr) if (typeof item === "string" && item.trim()) out.push(item.trim());
      } catch {
        // JSON quebrado cai na leitura por linha.
      }
    }
    if (!out.length) {
      for (const line of String(raw || "").split(/\r?\n/)) {
        const clean = line.replace(/^[\s\-*\d.)]+/, "").trim();
        if (clean.length >= 20) out.push(clean);
      }
    }
    return out.slice(0, 4);
  }

  let ideaQueue = Promise.resolve();

  function enqueueIdeaProposal(now) {
    ideaQueue = ideaQueue
      .then(() => runIdeaProposal(now))
      .catch((err) => console.error("[opin-bot] ideias:", err?.message || err));
    return ideaQueue;
  }

  // Propõe ideias com base no contexto do usuário. Nada é executado: a ideia só
  // vira ação depois que o usuário disser "pode fazer" no chat.
  async function runIdeaProposal(now = new Date()) {
    const context = [];
    const activeGoals = store.state.goals.filter((g) => g.status === "ativa").slice(0, 4);
    if (activeGoals.length) context.push("Metas ativas: " + activeGoals.map((g) => `${g.title} (${g.progress || 0}%)`).join("; "));
    const openTasks = store.state.tasks.filter((t) => !t.done).slice(0, 5);
    if (openTasks.length) context.push("Tarefas abertas: " + openTasks.map((t) => t.text).join("; "));
    const news = store.state.news.items.slice(0, 5);
    if (news.length) context.push("Notícias recentes: " + news.map((n) => n.title).join("; "));
    const liked = Array.isArray(store.state.news.liked) ? store.state.news.liked.slice(-5) : [];
    if (liked.length) context.push("Notícias marcadas com Amei (o usuário gostou): " + liked.map((n) => n.title).join("; "));
    const memory = store.readMemory().main.replace(/<!--[\s\S]*?-->/g, "").trim().slice(0, 900);
    if (memory) context.push("Memória: " + memory);
    const conv = store.getConversation("main");
    const userLines = (conv?.messages || [])
      .filter((m) => m.role === "user")
      .slice(-4)
      .map((m) => String(m.text || "").replace(/\s+/g, " ").slice(0, 180));
    if (userLines.length) context.push("Últimas mensagens do usuário: " + userLines.join(" | "));
    const openIdeas = store.state.ideas.slice(0, 8).map((i) => i.text.slice(0, 120));
    if (openIdeas.length) context.push("Ideias já propostas (não repetir): " + openIdeas.join(" | "));
    if (!context.length) {
      logActivity("idea", "Proposta de ideias adiada: sem contexto do usuário");
      return { ok: false, skipped: "empty" };
    }
    if (overDailyBudget()) {
      logActivity("idea", "Proposta de ideias adiada: teto de custo atingido");
      return { ok: false, skipped: "budget" };
    }
    const target = { ...cfg.model.background };
    const client = piFactory({
      cwd: rootDir,
      provider: target.provider,
      model: target.model,
      ephemeral: true,
      extraArgs: ["--system-prompt", buildPersona(cfg) + injSuffix(), "--no-tools", "--no-extensions"],
      timeoutMs: 120000
    });
    let result = null;
    let error = "";
    try {
      if (client && typeof client.start === "function") await client.start();
      result = await client.prompt(
        [
          "[Proposta de ideias]",
          "Leia o contexto abaixo e proponha 2 ideias novas, concretas e úteis para o usuário, ligadas ao que ele já quer ou está fazendo.",
          "Cada ideia deve ter de 1 a 2 frases e terminar declarando o contrato de autonomia: você prepara, mas não executa nada até o usuário dizer pode fazer.",
          "Não repita ideias já propostas. Nada de generalidades.",
          "",
          "[Contexto do usuário]",
          context.join("\n"),
          "",
          "Responda apenas com JSON válido no formato {\"ideias\":[\"...\",\"...\"]}, sem cercas de código."
        ].join("\n")
      );
    } catch (err) {
      error = String(err?.message || err).slice(0, 300);
    } finally {
      await stopPiInstance(client);
    }
    recordModelUsage({ role: "idea", ...target, result, ok: !error });
    const text = String(result?.text || "").trim();
    if (error || !text) {
      logActivity("idea_error", "Falha ao propor ideias: " + (error || "resposta vazia"));
      broadcastState();
      return { ok: false, skipped: "error" };
    }
    const candidates = parseIdeaList(text);
    const fresh = [];
    const known = store.state.ideas.map((i) => i.text);
    for (const candidate of candidates) {
      const clean = String(candidate).replace(/\s+/g, " ").trim().slice(0, 400);
      if (clean.length < 20) continue;
      if (known.some((k) => ideasLookAlike(k, clean))) continue;
      if (fresh.some((k) => ideasLookAlike(k, clean))) continue;
      fresh.push(clean);
      if (fresh.length >= 2) break;
    }
    if (!fresh.length) {
      logActivity("idea", "Nenhuma ideia nova: todas parecidas com as existentes");
      return { ok: true, added: 0 };
    }
    for (const ideaText of fresh) store.addIdea(ideaText, "main");
    const title = "Ideias novas";
    const entry = store.addMessage("main", "assistant", "Separei ideias novas. Faço só depois que você disser pode fazer:", {
      card: { title, lines: fresh }
    });
    notify({ kind: "idea", title, text: fresh[0].slice(0, 120), link: "conversa" });
    store.addAudit("agente", "propôs ideias", fresh.map((t) => t.slice(0, 80)).join(" | "), "idea");
    logActivity("idea", `Propôs ${fresh.length} ideia${fresh.length === 1 ? "" : "s"}`);
    broadcastState();
    return { ok: true, added: fresh.length, messageId: entry?.id || "" };
  }

  // ---------- rotinas ----------

  function routineContext() {
    const parts = [];
    const goals = store.state.goals.filter((g) => g.status === "ativa").slice(0, 5).map((g) => `${g.title} (${g.progress || 0}%)`);
    if (goals.length) parts.push("Metas ativas: " + goals.join("; "));
    const tasks = store.state.tasks.filter((t) => !t.done).slice(0, 5).map((t) => t.text);
    if (tasks.length) parts.push("Tarefas abertas: " + tasks.join("; "));
    const news = store.state.news.items.slice(0, 5).map((n) => n.title);
    if (news.length) parts.push("Notícias recentes: " + news.join("; "));
    const memory = store.readMemory().main.replace(/<!--[\s\S]*?-->/g, "").trim().slice(0, 800);
    if (memory) parts.push("Memória: " + memory);
    return parts.join("\n") || "Sem contexto registrado.";
  }

  let routineQueue = Promise.resolve();

  function enqueueRoutine(routine, opts) {
    routineQueue = routineQueue
      .then(() => runRoutine(routine, opts))
      .catch((err) => console.error("[opin-bot] rotina:", err?.message || err));
    return routineQueue;
  }

  async function runRoutine(routine, { reason = "agenda" } = {}) {
    if (overDailyBudget()) {
      logActivity("budget", `Rotina "${routine.title}" adiada: teto diário de custo atingido`);
      broadcastState();
      return { ok: false, skipped: "budget" };
    }
    const target = { ...cfg.model.background };
    const client = piFactory({
      cwd: rootDir,
      provider: target.provider,
      model: target.model,
      ephemeral: true,
      extraArgs: ["--system-prompt", buildPersona(cfg) + injSuffix(), "--no-tools", "--no-extensions"],
      timeoutMs: 120000
    });
    let result = null;
    let error = "";
    try {
      if (client && typeof client.start === "function") await client.start();
      result = await client.prompt(
        [
          `[Rotina: ${routine.title}]`,
          routine.instruction || routine.title,
          "",
          "[Contexto atual]",
          routineContext(),
          "",
          "Execute a rotina e devolva um resumo curto em português do Brasil."
        ].join("\n")
      );
    } catch (err) {
      error = String(err?.message || err).slice(0, 300);
    } finally {
      await stopPiInstance(client);
    }
    const text = String(result?.text || "").trim();
    if (error || !text) {
      recordModelUsage({ role: "routine", ...target, result, ok: false });
      logActivity("routine_error", `Rotina "${routine.title}" falhou${error ? ": " + error.slice(0, 120) : ""}`);
      broadcastState();
      return { ok: false, error: error || "resposta vazia" };
    }
    recordModelUsage({ role: "routine", ...target, result, ok: true });
    store.addMessage("main", "assistant", text);
    logActivity("routine", `Rotina "${routine.title}" executada (${reason})`);
    broadcastState();
    return { ok: true, text };
  }

  // ---------- orquestrador de especialistas ----------

  let orchestrateQueue = Promise.resolve();

  function enqueueOrchestration(job) {
    orchestrateQueue = orchestrateQueue
      .then(() => executeOrchestration(job))
      .catch((err) => console.error("[opin-bot] orquestração:", err?.message || err));
    return orchestrateQueue;
  }

  async function executeOrchestration({ message, expertIds, conversationId }) {
    const conv = store.getConversation(conversationId);
    if (!conv) return;
    setBot("trabalhando", "orquestrando especialistas");
    try {
      const experts = Array.isArray(expertIds) && expertIds.length
        ? expertIds.map((id) => store.getExpert(id)).filter(Boolean)
        : store.state.experts.slice(0, 3);
      const list = experts.slice(0, 4);
      if (!list.length) {
        store.addMessage(conversationId, "assistant", "Nenhum especialista cadastrado para orquestrar.");
        logActivity("orchestrator", "Orquestração sem especialistas cadastrados");
        return;
      }
      const summaries = [];
      for (const expert of list) {
        const target = { ...cfg.model.chat };
        const client = piFactory({
          cwd: rootDir,
          provider: target.provider,
          model: target.model,
          ephemeral: true,
          extraArgs: [
            "--system-prompt",
            `${buildPersona(cfg) + injSuffix()} Você está atuando como especialista ${expert.name}. ${expert.instructions}`,
            "--no-tools",
            "--no-extensions"
          ],
          timeoutMs: 120000
        });
        let text = "";
        let ok = false;
        try {
          if (client && typeof client.start === "function") await client.start();
          const res = await client.prompt(
            ["[Pedido do usuário]", message, "", `Responda como ${expert.name}, de forma curta e útil.`].join("\n")
          );
          text = String(res?.text || "").trim();
          ok = Boolean(text);
          recordModelUsage({ role: "orchestrator", ...target, result: res, ok });
        } catch (err) {
          text = "falhou: " + String(err?.message || err).slice(0, 120);
          recordModelUsage({ role: "orchestrator", ...target, ok: false });
        } finally {
          await stopPiInstance(client);
        }
        summaries.push({ expert: expert.name, text: text || "sem resposta" });
      }
      const synthTarget = { ...cfg.model.chat };
      let synthesis = "";
      const synthClient = piFactory({
        cwd: rootDir,
        provider: synthTarget.provider,
        model: synthTarget.model,
        ephemeral: true,
        extraArgs: ["--system-prompt", buildPersona(cfg) + injSuffix(), "--no-tools", "--no-extensions"],
        timeoutMs: 120000
      });
      try {
        if (synthClient && typeof synthClient.start === "function") await synthClient.start();
        const res = await synthClient.prompt(
          [
            "[Pedido do usuário]",
            message,
            "",
            "[Respostas dos especialistas]",
            ...summaries.map((item) => `${item.expert}: ${item.text}`),
            "",
            "Junte o que for útil numa resposta final curta e direta. Não cite os especialistas pelo nome."
          ].join("\n")
        );
        synthesis = String(res?.text || "").trim();
        recordModelUsage({ role: "orchestrator", ...synthTarget, result: res, ok: Boolean(synthesis) });
      } catch {
        synthesis = "";
      } finally {
        await stopPiInstance(synthClient);
      }
      const fallback = summaries.map((item) => `${item.expert}: ${item.text}`).join("\n\n");
      const text = synthesis || fallback || "Não consegui orquestrar os especialistas agora.";
      const artifact = store.addArtifact({
        title: `Orquestração: ${message.slice(0, 50)}`,
        kind: "relatorio",
        content: `Pedido: ${message}\n\n${summaries.map((item) => `## ${item.expert}\n${item.text}`).join("\n\n")}\n\n## Resposta final\n${text}`,
        conversationId
      });
      store.addMessage(conversationId, "assistant", text, {
        card: {
          title: "Orquestração de especialistas",
          lines: summaries.map((item) => `${item.expert}: ${item.text.replace(/\s+/g, " ").slice(0, 180)}`)
        },
        artifactId: artifact.id
      });
      logActivity("orchestrator", `Orquestrou ${list.length} especialista${list.length === 1 ? "" : "s"}`);
      // Subagente não bloqueante: a resposta chega sozinha na conversa, então
      // avisamos para o usuário não precisar ficar olhando a tela.
      notify({ kind: "orchestrator", title: "Orquestração concluída", text: "A resposta dos especialistas está pronta na conversa.", link: "conversa" });
    } catch (err) {
      const detail = String(err?.message || err).slice(0, 300);
      logActivity("orchestrator_error", `Falha na orquestração: ${detail}`);
      store.addMessage(conversationId, "assistant", "Não consegui concluir a orquestração agora.");
      notify({ kind: "orchestrator_error", title: "Orquestração falhou", text: detail, link: "conversa" });
    } finally {
      setBot("ocioso", "");
      broadcastState();
    }
  }

  // ---------- loop de meta ----------

  let goalRunQueue = Promise.resolve();
  let lastGoalRunAt = 0;
  const GOAL_CYCLE_MS = 30 * 60 * 1000;

  function maybeRunGoalCycle(now = new Date()) {
    if (Date.now() - lastGoalRunAt < GOAL_CYCLE_MS) return goalRunQueue;
    lastGoalRunAt = Date.now();
    goalRunQueue = goalRunQueue
      .then(() => runGoalCycle(now))
      .catch((err) => console.error("[opin-bot] meta:", err?.message || err));
    return goalRunQueue;
  }

  async function runGoalCycle(now) {
    if (overDailyBudget()) return { skipped: "budget" };
    if (inQuietHours(now, cfg.proactivity.quietHours)) return { skipped: "quiet" };
    const dateKey = localDateKey(now);
    const candidates = store.state.goals
      .filter((goal) => goal.status === "ativa" && (goal.progress || 0) < 100)
      .filter((goal) =>
        shouldAttempt(goal, now, {
          lastAttemptAt: goal.lastAttemptAt,
          attemptsToday: goal.attemptDate === dateKey ? goal.attemptsToday || 0 : 0
        })
      );
    if (!candidates.length) return { skipped: "none" };
    const goal = candidates[0];
    const context = {
      tasks: store.state.tasks.filter((t) => !t.done).slice(0, 8).map((t) => t.text),
      news: store.state.news.items.slice(0, 5).map((n) => n.title),
      memory: store.readMemory().main.replace(/<!--[\s\S]*?-->/g, "").trim().slice(0, 800),
      lastActions: store.state.activity.filter((a) => a.kind === "goal").slice(0, 5).map((a) => a.text)
    };
    const bgModel = cfg.model.background || cfg.model.chat;
    const client = piFactory({
      cwd: rootDir,
      provider: bgModel.provider,
      model: bgModel.model,
      ephemeral: true,
      extraArgs: ["--system-prompt", buildPersona(cfg) + injSuffix(), "--no-tools", "--no-extensions"],
      timeoutMs: 120000
    });
    let raw = "";
    let usageResult = null;
    try {
      if (client && typeof client.start === "function") await client.start();
      usageResult = await client.prompt(buildGoalPrompt(goal, context));
      raw = String(usageResult?.text || "");
    } catch (err) {
      recordModelUsage({ role: "goal", provider: bgModel.provider, model: bgModel.model, ok: false });
      logActivity("goal_error", `Meta "${goal.title}": falha ao consultar o modelo`);
      broadcastState();
      return { skipped: "model", error: String(err?.message || err).slice(0, 200) };
    } finally {
      await stopPiInstance(client);
    }
    recordModelUsage({ role: "goal", provider: bgModel.provider, model: bgModel.model, result: usageResult, ok: Boolean(raw) });
    const action = parseNextAction(raw);
    store.noteGoalAttempt(goal.id, dateKey);
    if (!action) {
      logActivity("goal", `Meta "${goal.title}": nenhuma ação válida nesta rodada`);
      broadcastState();
      return { skipped: "noaction" };
    }
    const outcome = await executeGoalAction(goal, action);
    logActivity("goal", `Meta "${goal.title}": ${outcome}`.slice(0, 140));
    broadcastState();
    return { action, outcome };
  }

  async function executeGoalAction(goal, action) {
    const payload = action.payload || {};
    const title = String(action.title || "").trim().slice(0, 160);
    const bump = () => {
      const patch = goalProgressPatch(goal, action);
      store.updateGoal(goal.id, { progress: patch.progress });
      return patch;
    };
    if (action.kind === "task.add") {
      const text = String(payload.text || title || "").trim();
      if (text) store.addTask({ text: text.slice(0, 400), goalId: goal.id });
      store.addMessage("main", "assistant", `Avanço na meta "${goal.title}": tarefa ${text}`.trim());
      bump();
      return "tarefa criada";
    }
    if (action.kind === "reminder.add") {
      const text = String(payload.text || title || "").trim();
      if (text) store.addReminder({ text: text.slice(0, 400), at: payload.at || new Date(Date.now() + 3600 * 1000).toISOString() });
      store.addMessage("main", "assistant", `Avanço na meta "${goal.title}": lembrete ${text}`.trim());
      bump();
      return "lembrete criado";
    }
    if (action.kind === "research") {
      const query = String(payload.query || title || goal.title).trim().slice(0, 200);
      const job = store.addResearch({ query, conversationId: "main" });
      enqueueResearch(job);
      bump();
      return "pesquisa iniciada";
    }
    if (action.kind === "note") {
      store.addMessage("main", "assistant", `${title}: ${String(action.rationale || "").trim()}`.trim());
      bump();
      return "nota registrada";
    }
    if (action.kind === "browser.open" || action.kind === "browser.submit") {
      await proposeApproval({ kind: action.kind, label: title, payload });
      return "aguardando aprovação do navegador";
    }
    return "sem execução";
  }

  // ---------- agendador ----------

  let schedulerTimer = null;
  const reminderLocks = new Set();

  async function tickScheduler(now = new Date()) {
    const dateKey = localDateKey(now);
    const timeKey = localTimeKey(now);
    const dayOfWeek = now.getDay();

    // Aprovações pendentes expiram quando o usuário está ausente: modo away força
    // a expiração; fora dele só expira se a ausência real superar o teto.
    {
      const maxAgeMs = cfg.approval.unattendedExpireMs;
      const idleMs = now.getTime() - lastPresenceAt;
      const away = cfg.approval.away === true;
      const effectiveIdle = away ? Math.max(idleMs, maxAgeMs + 1) : idleMs;
      const expired = store.expireStaleApprovals(maxAgeMs, { idleMs: effectiveIdle });
      if (expired > 0) {
        logActivity("approval", `${expired} aprovação(ões) expiraram sem supervisão`);
        broadcastState();
      }
    }

    const newsTimes = Array.isArray(cfg.news.times) && cfg.news.times.length ? cfg.news.times : [cfg.news.at];
    const newsSlot = `${dateKey}|${timeKey}`;
    if (cfg.news.enabled && newsTimes.includes(timeKey) && !store.newsSlotRan(newsSlot)) {
      store.markNewsSlot(newsSlot, dateKey);
      await refreshNews({ reason: "agenda" });
    }

    const briefTimes = Array.isArray(cfg.briefing.times) && cfg.briefing.times.length ? cfg.briefing.times : [cfg.briefing.at];
    const briefSlot = `${dateKey}|${timeKey}`;
    if (cfg.briefing.enabled && briefTimes.includes(timeKey) && !store.briefSlotRan(briefSlot)) {
      store.markBriefSlot(briefSlot, dateKey);
      await runBrief({ reason: "agenda", now });
    }

    // Uma proposta de ideias por dia, só no modo ativo. Nunca executa nada.
    if (cfg.proactivity.active === true && timeKey === "09:10" && store.state.meta.lastIdeaDate !== dateKey) {
      store.noteIdeaProposal(dateKey);
      enqueueIdeaProposal(now);
    }

    for (const routine of store.state.routines) {
      // Rotina com gatilho (change-watch ou webhook) não roda por horário.
      if (routine.trigger) continue;
      if (!routine.enabled || routine.at !== timeKey || routine.lastRunDate === dateKey) continue;
      if (routine.days.length && !routine.days.includes(dayOfWeek)) continue;
      store.markRoutineRun(routine.id, dateKey);
      await enqueueRoutine(routine, { reason: "agenda" });
    }

    // Change-watch: roda a rotina quando o arquivo observado muda e já passou o
    // intervalo mínimo. Na primeira observação só estabelece a base, sem disparar.
    for (const routine of store.state.routines) {
      if (!routine.enabled || !routine.trigger || routine.trigger.type !== "change") continue;
      if (routine.lastWatchFingerprint === undefined) {
        seedFileWatch(routine, now);
        store.noteRoutineWatch(routine.id, routine.lastWatchFingerprint, null);
        continue;
      }
      if (shouldRunFileWatch(routine, now)) {
        markFileWatchRun(routine, now);
        store.noteRoutineWatch(routine.id, routine.lastWatchFingerprint, routine.lastWatchRunAt);
        logActivity("routine", `Change-watch disparou a rotina "${routine.title}"`);
        await enqueueRoutine(routine, { reason: "change" });
      }
    }

    for (const reminder of store.state.reminders) {
      if (reminder.done || reminderLocks.has(reminder.id)) continue;
      const due = new Date(reminder.at);
      if (!Number.isNaN(due.getTime()) && due.getTime() <= now.getTime()) {
        reminderLocks.add(reminder.id);
        reminder.done = true;
        store.addChat("assistant", `Lembrete: ${reminder.text}`);
        logActivity("reminder", `Entregou lembrete: ${reminder.text}`);
        notify({ kind: "reminder", title: "Lembrete", text: reminder.text, link: "conversa" });
        broadcastState();
      }
    }

    maybeRunGoalCycle(now);

    if (cfg.proactivity.active === true && !refreshingNews) {
      const interval = Math.max(1, Number(cfg.proactivity.intervalMinutes) || 30) * 60000;
      if (now.getTime() - lastPresenceAt >= interval) {
        await runPresenceCheck({ reason: "agenda", now });
      }
    }
  }

  function startScheduler() {
    if (schedulerTimer) return;
    schedulerTimer = setInterval(() => {
      tickScheduler().catch((err) => console.error("[opin-bot] agendador:", err?.message || err));
    }, 15000);
    schedulerTimer.unref?.();
  }

  // ---------- modelos do Pi ----------

  let modelsCache = null;

  function fallbackModelGroups() {
    const groups = [];
    for (const role of ["chat", "background"]) {
      const m = cfg.model[role];
      if (!m || !m.provider || !m.model) continue;
      let group = groups.find((g) => g.provider === m.provider);
      if (!group) {
        group = { provider: m.provider, models: [] };
        groups.push(group);
      }
      if (!group.models.some((x) => x.id === m.model)) group.models.push({ id: m.model });
    }
    return groups;
  }

  async function getModels() {
    const now = Date.now();
    if (!modelsCache || now - modelsCache.at > (modelsCache.error ? 60000 : 300000)) {
      try {
        const result = await modelsProvider({ cwd: rootDir });
        const groups = Array.isArray(result?.groups) ? result.groups : [];
        if (!groups.length) throw new Error("lista vazia");
        modelsCache = { at: now, groups, error: "" };
      } catch (err) {
        modelsCache = { at: now, groups: null, error: String(err?.message || err).slice(0, 200) };
      }
    }
    if (modelsCache.groups) return { groups: modelsCache.groups };
    return { groups: fallbackModelGroups(), error: modelsCache.error || "não foi possível listar os modelos do Pi" };
  }

  // ---------- acesso remoto ----------

  const authFailures = new Map();

  function authBlocked(key) {
    const record = authFailures.get(key);
    if (!record) return false;
    if (Date.now() - record.at > 60000) {
      authFailures.delete(key);
      return false;
    }
    return record.count >= 10;
  }

  function noteAuthFailure(key) {
    const record = authFailures.get(key);
    if (!record || Date.now() - record.at > 60000) authFailures.set(key, { at: Date.now(), count: 1 });
    else record.count += 1;
  }

  function tokenMatches(candidate) {
    if (!candidate || !cfg.remote.token) return false;
    const a = crypto.createHash("sha256").update(String(candidate)).digest();
    const b = crypto.createHash("sha256").update(cfg.remote.token).digest();
    return crypto.timingSafeEqual(a, b);
  }

  function requestToken(req, url) {
    const header = req.headers["x-opin-token"];
    if (typeof header === "string" && header) return header;
    const auth = req.headers.authorization;
    if (typeof auth === "string" && /^Bearer\s+/i.test(auth)) return auth.replace(/^Bearer\s+/i, "").trim();
    const query = url.searchParams.get("token");
    if (query) return query;
    return "";
  }

  function checkRemoteAuth(req, res, url) {
    const key = req.socket?.remoteAddress || "local";
    if (authBlocked(key)) {
      sendJson(res, 429, { error: "muitas tentativas; aguarde um minuto" });
      return false;
    }
    if (!tokenMatches(requestToken(req, url))) {
      noteAuthFailure(key);
      sendJson(res, 401, { error: "acesso remoto exige token", remote: true });
      return false;
    }
    return true;
  }

  // ---------- HTTP ----------

  function serveStatic(res, pathname) {
    const rel = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
    const target = path.resolve(publicDir, rel);
    if (!target.startsWith(path.resolve(publicDir) + path.sep) && target !== path.resolve(publicDir, "index.html")) {
      sendJson(res, 403, { error: "proibido" });
      return true;
    }
    let data;
    try {
      data = fs.readFileSync(target);
    } catch {
      return false;
    }
    const type = MIME[path.extname(target).toLowerCase()] || "application/octet-stream";
    res.writeHead(200, { "content-type": type, "cache-control": "no-store" });
    res.end(data);
    return true;
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || "/", "http://127.0.0.1");
      const pathname = decodeURIComponent(url.pathname);
      const method = req.method || "GET";

      if (pathname.startsWith("/api/")) {
        if (cfg.remote.enabled && !checkRemoteAuth(req, res, url)) return;
        return await handleApi(req, res, pathname, method, url);
      }
      if (method === "GET" && serveStatic(res, pathname)) return;
      sendJson(res, 404, { error: "não encontrado" });
    } catch (err) {
      const status = err?.status || 500;
      if (status >= 500) console.error("[opin-bot] erro HTTP:", err?.stack || err);
      if (!res.headersSent) sendJson(res, status, { error: String(err?.message || err) });
      else res.end();
    }
  });

  function invalid(message) {
    const err = new Error(message);
    err.status = 400;
    return err;
  }

  async function handleApi(req, res, pathname, method, url) {
    let m;
    if (method === "GET" && pathname === "/api/state") return sendJson(res, 200, snapshot());

    if (method === "GET" && pathname === "/api/models") {
      const data = await getModels();
      return sendJson(res, 200, data);
    }

    // ---------- provedores (models.json do Pi) ----------

    if (method === "GET" && pathname === "/api/providers") {
      return sendJson(res, 200, { providers: listProviders(providersPath) });
    }

    if (method === "POST" && pathname === "/api/providers") {
      const body = await readBody(req);
      const provider = addProvider(providersPath, {
        name: body.name,
        baseUrl: body.baseUrl,
        api: body.api,
        apiKey: body.apiKey,
        models: body.models
      });
      modelsCache = null;
      resetPi();
      logActivity("provider", `Provedor cadastrado: ${provider.name}`);
      broadcastState();
      return sendJson(res, 201, provider);
    }

    m = /^\/api\/providers\/([^/]+)$/.exec(pathname);
    if (m && method === "GET") {
      const provider = getProvider(providersPath, m[1]);
      if (!provider) return sendJson(res, 404, { error: "provedor não encontrado" });
      return sendJson(res, 200, provider);
    }
    if (m && (method === "PATCH" || method === "PUT")) {
      const body = await readBody(req);
      const provider = updateProvider(providersPath, m[1], {
        baseUrl: body.baseUrl,
        api: body.api,
        apiKey: body.apiKey,
        clearKey: body.clearKey === true,
        models: body.models
      });
      modelsCache = null;
      resetPi();
      logActivity("provider", `Provedor atualizado: ${provider.name}`);
      broadcastState();
      return sendJson(res, 200, provider);
    }
    if (m && method === "DELETE") {
      const result = deleteProvider(providersPath, m[1]);
      modelsCache = null;
      resetPi();
      logActivity("provider", `Provedor removido: ${result.name}`);
      broadcastState();
      return sendJson(res, 200, result);
    }

    // ---------- anexos ----------

    if (method === "POST" && pathname === "/api/uploads") {
      const body = await readBody(req, Math.ceil((UPLOAD_MAX_BYTES * 4) / 3) + 65536);
      const meta = saveUpload({ name: body.name, type: body.type, data: body.data });
      logActivity("upload", `Anexo salvo: ${meta.name} (${meta.size} bytes)`);
      broadcastState();
      return sendJson(res, 201, publicAttachment(meta));
    }

    m = /^\/api\/uploads\/([^/]+)$/.exec(pathname);
    if (m && method === "GET") {
      const meta = getUpload(m[1]);
      if (!meta) return sendJson(res, 404, { error: "anexo não encontrado" });
      let data;
      try {
        data = fs.readFileSync(meta.path);
      } catch {
        return sendJson(res, 404, { error: "arquivo do anexo ausente" });
      }
      const safeName = encodeURIComponent(meta.name).replace(/'/g, "%27");
      res.writeHead(200, {
        "content-type": meta.type || "application/octet-stream",
        "content-disposition": `inline; filename*=UTF-8''${safeName}`,
        "content-length": String(data.length),
        "cache-control": "no-store"
      });
      return res.end(data);
    }

    // ---------- notificações ----------

    if (method === "GET" && pathname === "/api/notifications") {
      const list = store.state.notifications.slice(-60).reverse();
      return sendJson(res, 200, {
        notifications: list,
        unread: list.filter((n) => !n.read).length
      });
    }

    if (method === "POST" && pathname === "/api/notifications/read") {
      const body = await readBody(req);
      const result = store.markNotificationRead(typeof body.id === "string" && body.id ? body.id : "all");
      if (!result) return sendJson(res, 404, { error: "notificação não encontrada" });
      broadcastState();
      return sendJson(res, 200, result);
    }

    if (method === "POST" && pathname === "/api/notifications/clear") {
      const result = store.clearNotifications();
      broadcastState();
      return sendJson(res, 200, result);
    }

    if (method === "GET" && pathname === "/api/events") {
      res.writeHead(200, {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache, no-transform",
        connection: "keep-alive"
      });
      res.write("retry: 3000\n\n");
      res.write(`event: state\ndata: ${JSON.stringify(snapshot())}\n\n`);
      sseClients.add(res);
      const ping = setInterval(() => {
        try {
          res.write(": ping\n\n");
        } catch {}
      }, 20000);
      ping.unref?.();
      req.on("close", () => {
        clearInterval(ping);
        sseClients.delete(res);
      });
      return;
    }

    if (method === "GET" && pathname === "/api/activity") {
      return sendJson(res, 200, { activity: store.state.activity.slice().reverse() });
    }

    if (method === "GET" && pathname === "/api/usage") {
      const today = store.todayUsage();
      return sendJson(res, 200, {
        today,
        recent: store.state.usage.slice(-50).reverse(),
        summary: summarizeUsage(store.state.usage),
        capUsd: cfg.model.dailyCapUsd,
        remainingUsd: remainingBudget(today, cfg.model.dailyCapUsd)
      });
    }

    if (method === "GET" && pathname === "/api/identity") {
      const soul = readIdentityFile(soulPath(store.memoryDir));
      const memory = readIdentityFile(store.memoryMainPath);
      return sendJson(res, 200, { soul, memory });
    }

    if (method === "POST" && pathname === "/api/identity/soul") {
      const body = await readBody(req);
      const text = typeof body.text === "string" ? body.text : "";
      if (text.length > 20000) return sendJson(res, 400, { error: "SOUL muito longo" });
      const saved = writeIdentityFile(soulPath(store.memoryDir), text);
      store.addAudit("usuário", "editou o SOUL", "", "identity");
      logActivity("identity", "SOUL atualizado");
      resetPi();
      broadcastState();
      return sendJson(res, 200, { soul: saved });
    }

    if (method === "GET" && pathname === "/api/audit") {
      return sendJson(res, 200, { audit: store.state.audit });
    }

    if (method === "GET" && pathname === "/api/export") {
      // Exporta o estado sem segredos: o token remoto e o cofre ficam fora.
      const exportData = {
        exportedAt: new Date().toISOString(),
        config: { ...cfg, remote: { ...cfg.remote, token: "" } },
        state: store.state,
        memory: store.readMemory(),
        identity: {
          soul: readIdentityFile(soulPath(store.memoryDir)),
          memory: readIdentityFile(store.memoryMainPath)
        }
      };
      res.writeHead(200, {
        "content-type": "application/json; charset=utf-8",
        "content-disposition": 'attachment; filename="opin-bot-export.json"',
        "cache-control": "no-store"
      });
      res.end(JSON.stringify(exportData, null, 2));
      return;
    }

    if (method === "GET" && pathname === "/api/vault") {
      return sendJson(res, 200, { entries: listVault(dataDir) });
    }

    if (method === "POST" && pathname === "/api/vault") {
      const body = await readBody(req);
      try {
        const entry = addVaultEntry(dataDir, { name: body.name, user: body.user, secret: body.secret });
        store.addAudit("usuário", "adicionou credencial ao cofre", entry.name, "vault");
        return sendJson(res, 201, { entry });
      } catch (err) {
        return sendJson(res, err.status || 400, { error: String(err.message || err) });
      }
    }

    m = /^\/api\/vault\/([^/]+)$/.exec(pathname);
    if (m && method === "DELETE") {
      if (!removeVaultEntry(dataDir, m[1])) return sendJson(res, 404, { error: "credencial não encontrada" });
      store.addAudit("usuário", "removeu credencial do cofre", m[1], "vault");
      return sendJson(res, 200, { ok: true });
    }

    if (method === "GET" && pathname === "/api/permissions") {
      const caps = sandboxCapabilities(cfg.sandbox);
      return sendJson(res, 200, {
        sandbox: effectiveSandbox(cfg.sandbox),
        tools: caps.tools.enabled,
        browser: caps.browser.enabled,
        fileWrite: caps.fileWrite.mode,
        allowPrivateHosts: caps.allowPrivateHosts,
        remote: { enabled: cfg.remote.enabled },
        policy: normalizePolicy(cfg.approval.policy),
        counts: summarizePermissions(store.state)
      });
    }

    if (method === "POST" && pathname === "/api/approvals") {
      const body = await readBody(req);
      const result = await proposeApproval({ kind: body.kind, label: body.label, payload: body.payload });
      return sendJson(res, 201, result);
    }

    m = /^\/api\/approvals\/([^/]+)$/.exec(pathname);
    if (m && method === "POST") {
      const body = await readBody(req);
      const approval = await decideApproval(m[1], {
        decision: body.decision,
        remember: body.remember === true || body.remember === "always" || body.remember === "never" ? body.remember : false,
        note: typeof body.note === "string" ? body.note : ""
      });
      return sendJson(res, 200, approval);
    }

    if (method === "POST" && pathname === "/api/rules") {
      const body = await readBody(req);
      const rule = store.addRule({
        kind: body.kind,
        pattern: body.pattern,
        decision: body.decision
      });
      if (!rule) return sendJson(res, 400, { error: "regra inválida" });
      store.addAudit("usuário", "criou regra permanente", `${rule.kind}:${rule.pattern || "*"}`, rule.decision === "allow" ? "permitir" : "negar");
      broadcastState();
      return sendJson(res, 201, rule);
    }

    m = /^\/api\/rules\/([^/]+)$/.exec(pathname);
    if (m && method === "DELETE") {
      if (!store.deleteRule(m[1])) return sendJson(res, 404, { error: "regra não encontrada" });
      store.addAudit("usuário", "removeu regra permanente", m[1], "");
      broadcastState();
      return sendJson(res, 200, { ok: true });
    }

    if (method === "GET" && pathname === "/api/inj") {
      const payload = readInjPayload();
      return sendJson(res, 200, {
        enabled: readInjState(),
        payloadPath: injPayloadPath(),
        payloadLines: payload ? payload.split("\n").length : 0
      });
    }

    if (method === "POST" && pathname === "/api/inj") {
      const body = await readBody(req);
      const enabled = body.enabled === true;
      writeInjState(enabled);
      resetPi();
      store.addAudit("usuário", enabled ? "ligou o jailbreak do Pi (/inj)" : "desligou o jailbreak do Pi (/inj)", "", enabled ? "on" : "off");
      broadcastState();
      return sendJson(res, 200, { enabled, payloadPath: injPayloadPath() });
    }

    if (method === "GET" && pathname === "/api/browser/takeover") {
    try {
      if (!(await ensureRelayUp())) {
        return sendJson(res, 503, { error: "O relay do navegador não subiu automaticamente. Verifique o Node e tente de novo." });
      }
      return sendJson(res, 200, await getTakeoverRelay().takeoverStatus());
    } catch (err) {
      return sendJson(res, 503, { error: relayErrorMessage(err) });
    }
  }

  if (method === "POST" && pathname === "/api/browser/takeover") {
    const body = await readBody(req);
    const enable = body.enable === true;
    try {
      if (!(await ensureRelayUp())) {
        return sendJson(res, 503, { error: "O relay do navegador não subiu automaticamente. Verifique o Node e tente de novo." });
      }
      const out = await getTakeoverRelay().takeover(enable, body.reason);
      broadcast("takeover", out);
      store.addAudit(
        "usuário",
        enable ? "entregou o navegador ao humano" : "liberou o navegador para o bot",
        String(body.reason || "").slice(0, 200),
        enable ? "on" : "off",
      );
      // Aviso no chat: a janela abre e o usuário precisa saber o que fazer.
      if (enable) {
        // Sonda o navegador configurado para saber se a janela aberta é a do
        // usuário ou a própria. Sem a porta, o relay cai na janela do bot e o
        // usuário merece a explicação em vez de achar que o botão quebrou.
        const attachCfg = typeof cfg.browser?.attachUrl === "string" ? cfg.browser.attachUrl.trim() : "";
        let attachDown = false;
        if (attachCfg) {
          try {
            const probe = await fetch(attachCfg.replace(/\/+$/, "") + "/json/version", { signal: AbortSignal.timeout(1500) });
            attachDown = !probe.ok;
            if (probe.body) await probe.body.cancel();
          } catch {
            attachDown = true;
          }
        }
        const lines = ["O bot não age no navegador até você liberar."];
        if (attachDown) {
          lines.push("O seu navegador não respondeu em " + attachCfg + "; abri a janela própria do bot.");
          lines.push("Feche e reabra o seu navegador pelo atalho para o bot usar a sua instância.");
        } else {
          lines.push("A janela é do OPIN BOT: assuma e devolva no aviso do topo.");
        }
        store.addMessage(
          "main",
          "assistant",
          attachDown
            ? "Navegador aberto na janela do bot: o seu navegador não respondeu. Faça o login ou o captcha e clique em Já fiz, liberar."
            : "Navegador aberto para você. Faça o login ou o captcha na janela do OPIN BOT; quando terminar, clique em Já fiz, liberar no aviso do topo.",
          {
            card: {
              title: "Navegador sob seu controle",
              lines
            }
          }
        );
        notify({ kind: "takeover", title: "Navegador entregue a você", text: "Faça o login e devolva quando terminar.", link: "conversa" });
      } else {
        store.addMessage("main", "assistant", "Navegador liberado para o bot.");
        notify({ kind: "takeover", title: "Navegador liberado", text: "O bot voltou a agir no navegador.", link: "conversa" });
      }
      broadcastState();
      return sendJson(res, 200, out);
    } catch (err) {
      return sendJson(res, 503, { error: relayErrorMessage(err) });
    }
  }

  if (method === "POST" && pathname === "/api/questions") {
      const body = await readBody(req);
      const question = store.addQuestion({
        text: body.text,
        options: body.options,
        allowFreeText: body.allowFreeText === true,
        conversationId: typeof body.conversationId === "string" ? body.conversationId : "main"
      });
      if (!question) return sendJson(res, 400, { error: "texto obrigatório" });
      logActivity("question", `Pergunta aberta: ${question.text.slice(0, 80)}`);
      notify({ kind: "question", title: "Pergunta aguardando resposta", text: question.text, link: "conversa" });
      broadcast("question_open", { questionId: question.id });
      broadcastState();
      return sendJson(res, 201, { question });
    }

    m = /^\/api\/questions\/([^/]+)\/answer$/.exec(pathname);
    if (m && method === "POST") {
      const body = await readBody(req);
      const question = store.answerQuestion(m[1], { choice: body.choice ?? null, text: body.text || "" });
      if (!question) return sendJson(res, 400, { error: "pergunta não encontrada ou resposta inválida" });
      const chosenLabel = question.answer.choice
        ? (question.options.find((opt) => opt.id === question.answer.choice)?.label || "")
        : "";
      const answerText = chosenLabel || question.answer.text;
      store.addMessage(question.conversationId, "user", `Resposta: ${answerText}`);
      logActivity("question", `Pergunta respondida: ${answerText}`.slice(0, 140));
      broadcast("question_answered", { questionId: question.id });
      broadcastState();
      enqueueChat({ conversationId: question.conversationId, message: `Resposta à sua pergunta: ${answerText}` });
      return sendJson(res, 200, { question });
    }

    m = /^\/api\/questions\/([^/]+)\/cancel$/.exec(pathname);
    if (m && method === "POST") {
      const question = store.cancelQuestion(m[1]);
      if (!question) return sendJson(res, 400, { error: "pergunta não encontrada" });
      broadcast("question_answered", { questionId: question.id });
      broadcastState();
      return sendJson(res, 200, { question });
    }

    if (method === "POST" && pathname === "/api/chat/stop") {
      chatStopRequested = true;
      const target = pi;
      const conversationId = piConversationId || "main";
      pi = null;
      piConversationId = null;
      piModelKey = null;
      // Responde já e derruba o processo em segundo plano: a interface não deve
      // esperar o encerramento para limpar o botão e o raciocínio.
      broadcast("chat_reset", { conversationId });
      void stopPiInstance(target);
      return sendJson(res, 200, { ok: true, conversationId });
    }

    if (method === "POST" && pathname === "/api/chat") {
      const body = await readBody(req);
      const message = String(body.message || "").trim();
      const conversationId = String(body.conversationId || "main");
      if (!message) return sendJson(res, 400, { error: "mensagem vazia" });
      const conv = store.getConversation(conversationId);
      if (!conv) return sendJson(res, 404, { error: "conversa não encontrada" });
      const btwMatch = /^\/btw\b\s*([\s\S]*)$/i.exec(message);
      if (btwMatch) {
        const question = btwMatch[1].trim();
        store.addMessage(conversationId, "user", message, { attachments: [] });
        broadcastState();
        if (!question) return sendJson(res, 400, { error: "pergunta lateral vazia" });
        if (bot.status === "trabalhando") {
          enqueueBtw(conversationId, question);
          return sendJson(res, 202, { accepted: true, btw: true, conversationId });
        }
        enqueueChat({ conversationId, message: question, attachments: [] });
        return sendJson(res, 200, { accepted: true, conversationId, attachments: [] });
      }
      const attachmentIds = Array.isArray(body.attachments)
        ? body.attachments.map((a) => (typeof a === "string" ? a : a && a.id)).filter(Boolean).slice(0, 8)
        : [];
      const attachments = attachmentIds.map((id) => getUpload(String(id))).filter(Boolean).map(publicAttachment);
      store.addMessage(conversationId, "user", message, { attachments });
      if (conv.parallel && !conv.title.trim()) store.autoTitleConversation(conversationId, message);
      broadcastState();
      sendJson(res, 200, { accepted: true, conversationId, attachments });
      enqueueChat({ conversationId, message, attachments });
      return;
    }

    if (method === "POST" && pathname === "/api/orchestrate") {
      const body = await readBody(req);
      const message = String(body.message || "").trim();
      if (!message) return sendJson(res, 400, { error: "mensagem vazia" });
      const conversationId = String(body.conversationId || "main");
      const conv = store.getConversation(conversationId);
      if (!conv) return sendJson(res, 404, { error: "conversa não encontrada" });
      store.addMessage(conversationId, "user", message);
      broadcastState();
      sendJson(res, 200, { accepted: true, conversationId });
      enqueueOrchestration({
        message,
        expertIds: Array.isArray(body.expertIds) ? body.expertIds.map(String) : [],
        conversationId
      });
      return;
    }

    if (method === "POST" && pathname === "/api/conversations") {
      const body = await readBody(req);
      const conv = store.createConversation(typeof body.title === "string" ? body.title : "");
      logActivity("conversation", "Nova conversa paralela");
      broadcastState();
      return sendJson(res, 201, conv);
    }

    m = /^\/api\/conversations\/([^/]+)$/.exec(pathname);
    if (m && method === "PATCH") {
      const body = await readBody(req);
      const conv = store.getConversation(m[1]);
      if (!conv) return sendJson(res, 404, { error: "conversa não encontrada" });
      if (typeof body.title === "string" && m[1] === "main") {
        return sendJson(res, 400, { error: "a conversa principal não pode ser renomeada" });
      }
      const previousExpert = conv.expertId;
      const updated = store.updateConversation(m[1], {
        title: body.title,
        status: body.status,
        goal: body.goal,
        nextStep: body.nextStep,
        expertId: body.expertId
      });
      if (!updated) return sendJson(res, 400, { error: "atualização inválida" });
      if (updated.expertId !== previousExpert) resetPi();
      broadcastState();
      return sendJson(res, 200, updated);
    }
    if (m && method === "DELETE") {
      if (m[1] === "main") return sendJson(res, 400, { error: "a conversa principal não pode ser excluída" });
      const ok = store.deleteConversation(m[1]);
      if (!ok) return sendJson(res, 404, { error: "conversa não encontrada" });
      if (piConversationId === m[1]) resetPi();
      removePiSessions(m[1]);
      logActivity("conversation", "Conversa paralela excluída");
      broadcastState();
      return sendJson(res, 200, { ok: true });
    }

    if (method === "POST" && pathname === "/api/memory/promote") {
      const memory = store.promoteTempMemory();
      if (!memory) return sendJson(res, 400, { error: "memória temporária vazia" });
      logActivity("memory", "Memória temporária promovida para a principal");
      store.addAudit("usuário", "promoveu memória temporária", "memory", "conteúdo anexado à memória principal");
      broadcastState();
      return sendJson(res, 200, { ok: true, memory });
    }

    if (method === "POST" && pathname === "/api/memory") {
      const body = await readBody(req);
      const memory = store.writeMemory({
        main: typeof body.main === "string" ? body.main : undefined,
        temp: typeof body.temp === "string" ? body.temp : undefined,
        reason: typeof body.reason === "string" ? body.reason : "edição manual"
      });
      broadcastState();
      return sendJson(res, 200, { ok: true, memory });
    }

    if (method === "POST" && pathname === "/api/memory/forget") {
      const body = await readBody(req);
      const term = String(body.term || "").trim();
      if (!term) return sendJson(res, 400, { error: "termo obrigatório" });
      const result = store.forgetMemory(term);
      if (result.removed > 0) {
        logActivity("memory", `Memória: ${result.removed} linha${result.removed === 1 ? "" : "s"} removida${result.removed === 1 ? "" : "s"} por esquecer "${term.slice(0, 50)}"`);
        store.addAudit("usuário", "esqueceu na memória", term.slice(0, 120), `${result.removed} linha(s) removida(s)`);
      }
      broadcastState();
      return sendJson(res, 200, { ok: true, removed: result.removed, memory: result.memory });
    }

    if (method === "GET" && pathname === "/api/memory/search") {
      const q = url?.searchParams.get("q") || "";
      return sendJson(res, 200, store.searchMemory(q));
    }

    m = /^\/api\/memory\/restore\/([^/]+)$/.exec(pathname);
    if (m && method === "POST") {
      const memory = store.restoreMemoryHistory(m[1]);
      if (!memory) return sendJson(res, 404, { error: "versão não encontrada" });
      logActivity("memory", "Memória restaurada para uma versão anterior");
      store.addAudit("usuário", "restaurou versão da memória", m[1], "");
      broadcastState();
      return sendJson(res, 200, { ok: true, memory });
    }

    const memoryRaw = /^\/api\/memory\/raw\/(main|temp)$/.exec(pathname);
    if (memoryRaw && method === "GET") {
      const which = memoryRaw[1];
      const text = store.readMemory()[which] || "";
      const filename = which === "main" ? "memory.md" : "memorytemp.md";
      res.writeHead(200, {
        "content-type": "text/markdown; charset=utf-8",
        "content-disposition": `inline; filename="${filename}"`,
        "cache-control": "no-store"
      });
      return res.end(text);
    }

    if (method === "POST" && pathname === "/api/sites") {
      const body = await readBody(req);
      const site = store.addSite({
        name: typeof body.name === "string" ? body.name : "",
        url: typeof body.url === "string" ? body.url : "",
        purpose: typeof body.purpose === "string" ? body.purpose : ""
      });
      logActivity("site", `Site adicionado: ${site.name}`);
      broadcastState();
      return sendJson(res, 201, site);
    }

    const siteMatch = /^\/api\/sites\/([^/]+)$/.exec(pathname);
    if (siteMatch && method === "DELETE") {
      const ok = store.deleteSite(siteMatch[1]);
      if (!ok) return sendJson(res, 404, { error: "site não encontrado" });
      broadcastState();
      return sendJson(res, 200, { ok: true });
    }

    if (method === "POST" && pathname === "/api/feeds") {
      const body = await readBody(req);
      const feed = store.addFeed({
        name: typeof body.name === "string" ? body.name : "",
        url: typeof body.url === "string" ? body.url : ""
      });
      logActivity("feed", `Feed adicionado: ${feed.name}`);
      broadcastState();
      return sendJson(res, 201, feed);
    }

    m = /^\/api\/feeds\/([^/]+)$/.exec(pathname);
    if (m && method === "PATCH") {
      const body = await readBody(req);
      const feed = store.updateFeed(m[1], { name: body.name, enabled: body.enabled });
      if (!feed) return sendJson(res, 404, { error: "feed não encontrado" });
      broadcastState();
      return sendJson(res, 200, feed);
    }
    if (m && method === "DELETE") {
      if (!store.deleteFeed(m[1])) return sendJson(res, 404, { error: "feed não encontrado" });
      broadcastState();
      return sendJson(res, 200, { ok: true });
    }

    const newsItem = /^\/api\/news\/item\/([^/]+)$/.exec(pathname);
    if (newsItem && method === "POST") {
      const body = await readBody(req);
      const result = store.curateNewsItem(newsItem[1], body.action);
      if (!result) return sendJson(res, 400, { error: "item ou ação inválida" });
      broadcastState();
      return sendJson(res, 200, result);
    }

    if (method === "POST" && pathname === "/api/tasks") {
      const body = await readBody(req);
      const text = String(body.text || "").trim();
      if (!text) return sendJson(res, 400, { error: "texto obrigatório" });
      const task = store.addTask({
        text,
        conversationId: typeof body.conversationId === "string" ? body.conversationId : "",
        goalId: typeof body.goalId === "string" ? body.goalId : ""
      });
      logActivity("task", `Nova tarefa: ${task.text.slice(0, 60)}`);
      broadcastState();
      return sendJson(res, 201, task);
    }

    m = /^\/api\/tasks\/([^/]+)$/.exec(pathname);
    if (m && method === "PATCH") {
      const body = await readBody(req);
      const task = store.updateTask(m[1], { done: body.done, text: body.text });
      if (!task) return sendJson(res, 404, { error: "tarefa não encontrada" });
      broadcastState();
      return sendJson(res, 200, task);
    }
    if (m && method === "DELETE") {
      if (!store.deleteTask(m[1])) return sendJson(res, 404, { error: "tarefa não encontrada" });
      broadcastState();
      return sendJson(res, 200, { ok: true });
    }

    if (method === "POST" && pathname === "/api/research") {
      const body = await readBody(req);
      const query = String(body.query || "").trim();
      if (!query) return sendJson(res, 400, { error: "consulta obrigatória" });
      if (!effectiveSandbox(cfg.sandbox).researchEnabled) {
        return sendJson(res, 403, { error: "pesquisa desativada nas permissões" });
      }
      const job = store.addResearch({ query, conversationId: body.conversationId || "main" });
      logActivity("research", `Pesquisa iniciada: ${job.query}`.slice(0, 140));
      broadcastState();
      sendJson(res, 202, { accepted: true, research: job });
      enqueueResearch(job);
      return;
    }

    m = /^\/api\/research\/([^/]+)$/.exec(pathname);
    if (m && method === "DELETE") {
      if (!store.deleteResearch(m[1])) return sendJson(res, 404, { error: "pesquisa não encontrada" });
      broadcastState();
      return sendJson(res, 200, { ok: true });
    }

    if (method === "POST" && pathname === "/api/routines") {
      const body = await readBody(req);
      const routine = store.addRoutine({
        title: typeof body.title === "string" ? body.title : "",
        instruction: typeof body.instruction === "string" ? body.instruction : "",
        at: typeof body.at === "string" ? body.at : "09:00",
        days: Array.isArray(body.days) ? body.days : [],
        enabled: body.enabled !== false,
        trigger: body.trigger
      });
      if (!routine) return sendJson(res, 400, { error: "título obrigatório" });
      logActivity("routine", `Nova rotina: ${routine.title}`);
      broadcastState();
      return sendJson(res, 201, routine);
    }

    m = /^\/api\/routines\/([^/]+)$/.exec(pathname);
    if (m && method === "PATCH") {
      const body = await readBody(req);
      const routine = store.updateRoutine(m[1], {
        title: body.title,
        instruction: body.instruction,
        at: body.at,
        days: body.days,
        enabled: body.enabled,
        trigger: body.trigger
      });
      if (!routine) return sendJson(res, 404, { error: "rotina não encontrada" });
      broadcastState();
      return sendJson(res, 200, routine);
    }
    if (m && method === "DELETE") {
      if (!store.deleteRoutine(m[1])) return sendJson(res, 404, { error: "rotina não encontrada" });
      broadcastState();
      return sendJson(res, 200, { ok: true });
    }

    m = /^\/api\/routines\/([^/]+)\/run$/.exec(pathname);
    if (m && method === "POST") {
      const routine = store.state.routines.find((item) => item.id === m[1]);
      if (!routine) return sendJson(res, 404, { error: "rotina não encontrada" });
      broadcastState();
      sendJson(res, 202, { accepted: true });
      enqueueRoutine(routine, { reason: "manual" });
      return;
    }

    // Gatilho webhook: dispara uma rotina de gatilho externo, com segredo opcional.
    m = /^\/api\/webhooks\/([^/]+)$/.exec(pathname);
    if (m && method === "POST") {
      const routine = store.state.routines.find((item) => item.id === m[1]);
      if (!routine || !routine.trigger || routine.trigger.type !== "webhook") {
        return sendJson(res, 404, { error: "webhook não encontrado" });
      }
      const secret = routine.trigger.secret;
      if (secret) {
        const reqUrl = new URL(req.url, "http://127.0.0.1");
        const provided = reqUrl.searchParams.get("secret") || req.headers["x-webhook-secret"] || "";
        if (provided !== secret) return sendJson(res, 403, { error: "segredo do webhook inválido" });
      }
      logActivity("routine", `Webhook disparou a rotina "${routine.title}"`);
      broadcastState();
      sendJson(res, 202, { accepted: true });
      enqueueRoutine(routine, { reason: "webhook" });
      return;
    }

    if (method === "POST" && pathname === "/api/experts") {
      const body = await readBody(req);
      const expert = store.addExpert({
        name: typeof body.name === "string" ? body.name : "",
        instructions: typeof body.instructions === "string" ? body.instructions : ""
      });
      if (!expert) return sendJson(res, 400, { error: "nome obrigatório" });
      logActivity("expert", `Novo especialista: ${expert.name}`);
      broadcastState();
      return sendJson(res, 201, expert);
    }

    m = /^\/api\/experts\/([^/]+)$/.exec(pathname);
    if (m && method === "PATCH") {
      const body = await readBody(req);
      const expert = store.updateExpert(m[1], { name: body.name, instructions: body.instructions });
      if (!expert) return sendJson(res, 404, { error: "especialista não encontrado" });
      resetPi();
      broadcastState();
      return sendJson(res, 200, expert);
    }
    if (m && method === "DELETE") {
      if (m[1] === "exp_geral") return sendJson(res, 400, { error: "o especialista Geral é o padrão e não pode ser excluído" });
      if (!store.deleteExpert(m[1])) return sendJson(res, 404, { error: "especialista não encontrado" });
      resetPi();
      broadcastState();
      return sendJson(res, 200, { ok: true });
    }

    if (method === "POST" && pathname === "/api/artifacts") {
      const body = await readBody(req, 2 * 1024 * 1024);
      const hasFiles = Array.isArray(body.files);
      const content = typeof body.content === "string" ? body.content : "";
      if (!hasFiles && !content.trim()) return sendJson(res, 400, { error: "conteúdo obrigatório" });
      const requestedKind = typeof body.kind === "string" && ARTIFACT_KINDS.includes(body.kind) ? body.kind : "";
      let files;
      let entry = "";
      let kind = requestedKind;
      if (hasFiles) {
        const normalized = normalizeArtifactFiles(body.files);
        if (normalized.error) return sendJson(res, 400, { error: normalized.error });
        if (!normalized.files.length) return sendJson(res, 400, { error: "os arquivos do artefato estão vazios" });
        files = normalized.files;
        kind = requestedKind || (files.some((file) => /\.html?$/i.test(file.path)) ? "site" : "codigo");
        const picked = pickArtifactEntry(kind, files, body.entry);
        if (picked.error) return sendJson(res, 400, { error: picked.error });
        entry = picked.entry;
      }
      const artifact = store.addArtifact({
        title: typeof body.title === "string" ? body.title : "",
        kind: kind || "nota",
        content,
        files,
        entry,
        language: typeof body.language === "string" ? body.language : "",
        conversationId: typeof body.conversationId === "string" ? body.conversationId : ""
      });
      logActivity("artifact", `Artefato salvo: ${artifact.title}`);
      broadcastState();
      return sendJson(res, 201, artifact);
    }

    const artifactFileMatch = /^\/api\/artifacts\/([^/]+)\/file$/.exec(pathname);
    if (artifactFileMatch && method === "GET") {
      const artifact = store.getArtifact(artifactFileMatch[1]);
      if (!artifact) return sendJson(res, 404, { error: "artefato não encontrado" });
      const wanted = url.searchParams.get("path") ? cleanArtifactPath(url.searchParams.get("path")) : "";
      if (url.searchParams.get("path") && !wanted) return sendJson(res, 400, { error: "caminho inválido" });
      const file = wanted ? artifactFilesOf(artifact).find((item) => item.path === wanted) : artifactEntryOf(artifact);
      if (!file) return sendJson(res, 404, { error: "arquivo não encontrado no artefato" });
      const headers = {
        // HTML é servido como texto para visualização; a renderização sandboxed é feita pela interface ou pela rota do site.
        "content-type": /\.html?$/i.test(file.path) ? "text/plain; charset=utf-8" : artifactMime(file.path),
        "cache-control": "no-store",
        "x-content-type-options": "nosniff"
      };
      if (url.searchParams.get("download") === "1") {
        const base = path.basename(file.path).replace(/["\\\r\n]/g, "_");
        headers["content-disposition"] = `attachment; filename="${base}"`;
      }
      res.writeHead(200, headers);
      return res.end(file.content);
    }

    m = /^\/api\/artifacts\/([^/]+)$/.exec(pathname);
    if (m && method === "GET") {
      const artifact = store.getArtifact(m[1]);
      if (!artifact) return sendJson(res, 404, { error: "artefato não encontrado" });
      if (url.searchParams.get("format") === "json") return sendJson(res, 200, artifact);
      if (artifact.kind === "site") {
        const entryFile = artifactEntryOf(artifact);
        if (!entryFile || !/\.html?$/i.test(entryFile.path)) {
          return sendJson(res, 404, { error: "site sem arquivo HTML de entrada" });
        }
        res.writeHead(200, {
          "content-type": "text/html; charset=utf-8",
          "content-security-policy": ARTIFACT_HTML_CSP,
          "x-content-type-options": "nosniff",
          "cache-control": "no-store"
        });
        return res.end(entryFile.content);
      }
      if (artifact.kind === "codigo") {
        const entryFile = artifactEntryOf(artifact);
        res.writeHead(200, {
          "content-type": "text/plain; charset=utf-8",
          "x-content-type-options": "nosniff",
          "cache-control": "no-store"
        });
        return res.end(entryFile ? entryFile.content : artifact.content);
      }
      res.writeHead(200, {
        "content-type": "text/markdown; charset=utf-8",
        "content-disposition": `inline; filename="${artifact.id}.md"`,
        "x-content-type-options": "nosniff",
        "cache-control": "no-store"
      });
      return res.end(artifact.content);
    }
    if (m && method === "PATCH") {
      const current = store.getArtifact(m[1]);
      if (!current) return sendJson(res, 404, { error: "artefato não encontrado" });
      const body = await readBody(req, 2 * 1024 * 1024);
      const patch = {};
      if (typeof body.title === "string") patch.title = body.title;
      if (typeof body.kind === "string") {
        if (!ARTIFACT_KINDS.includes(body.kind)) return sendJson(res, 400, { error: "tipo de artefato inválido" });
        patch.kind = body.kind;
      }
      if (typeof body.language === "string") patch.language = body.language;
      const nextKind = patch.kind || current.kind;
      if (Array.isArray(body.files)) {
        const normalized = normalizeArtifactFiles(body.files);
        if (normalized.error) return sendJson(res, 400, { error: normalized.error });
        if (!normalized.files.length) return sendJson(res, 400, { error: "os arquivos do artefato estão vazios" });
        patch.files = normalized.files;
        const wantedEntry = body.entry !== undefined ? body.entry : current.entry;
        const picked = pickArtifactEntry(nextKind, normalized.files, wantedEntry);
        if (picked.error) return sendJson(res, 400, { error: picked.error });
        patch.entry = picked.entry;
      } else if (typeof body.entry === "string") {
        const picked = pickArtifactEntry(nextKind, artifactFilesOf(current), body.entry);
        if (picked.error) return sendJson(res, 400, { error: picked.error });
        patch.entry = picked.entry;
      } else if (nextKind === "site" && current.kind !== "site") {
        const picked = pickArtifactEntry("site", artifactFilesOf(current), "");
        if (picked.error) return sendJson(res, 400, { error: picked.error });
        patch.entry = picked.entry;
      }
      if (typeof body.content === "string") patch.content = body.content;
      const updated = store.updateArtifact(m[1], patch);
      if (!updated) return sendJson(res, 400, { error: "não foi possível atualizar o artefato" });
      logActivity("artifact", `Artefato atualizado: ${updated.title}`);
      broadcastState();
      return sendJson(res, 200, updated);
    }
    if (m && method === "DELETE") {
      if (!store.deleteArtifact(m[1])) return sendJson(res, 404, { error: "artefato não encontrado" });
      logActivity("artifact", "Artefato excluído");
      broadcastState();
      return sendJson(res, 200, { ok: true });
    }

    if (method === "POST" && pathname === "/api/briefing/run") {
      const result = await runBrief({ reason: "manual", now: new Date() });
      return sendJson(res, 200, result);
    }

    if (method === "POST" && pathname === "/api/remote/rotate") {
      cfg = saveConfig(configPath, { ...cfg, remote: { ...cfg.remote, token: generateRemoteToken() } });
      store.addAudit("usuário", "gerou novo token de acesso remoto", "remote", "");
      broadcastState();
      return sendJson(res, 200, { ok: true, token: cfg.remote.token, remote: cfg.remote });
    }

    if (method === "POST" && pathname === "/api/goals") {
      const body = await readBody(req);
      if (!String(body.title || "").trim()) return sendJson(res, 400, { error: "título obrigatório" });
      const goal = store.addGoal({
        title: body.title,
        detail: body.detail,
        conversationId: typeof body.conversationId === "string" ? body.conversationId : ""
      });
      logActivity("goal", `Nova meta: ${goal.title}`);
      broadcastState();
      return sendJson(res, 201, goal);
    }

    m = /^\/api\/goals\/([^/]+)$/.exec(pathname);
    if (m && method === "PATCH") {
      const body = await readBody(req);
      const goal = store.updateGoal(m[1], body);
      if (!goal) return sendJson(res, 404, { error: "meta não encontrada" });
      broadcastState();
      return sendJson(res, 200, goal);
    }
    if (m && method === "DELETE") {
      const ok = store.deleteGoal(m[1]);
      if (!ok) return sendJson(res, 404, { error: "meta não encontrada" });
      broadcastState();
      return sendJson(res, 200, { ok: true });
    }

    if (method === "POST" && pathname === "/api/ideas") {
      const body = await readBody(req);
      if (!String(body.text || "").trim()) return sendJson(res, 400, { error: "texto obrigatório" });
      const idea = store.addIdea(body.text, typeof body.conversationId === "string" ? body.conversationId : "");
      logActivity("idea", "Nova ideia registrada");
      broadcastState();
      return sendJson(res, 201, idea);
    }

    m = /^\/api\/ideas\/([^/]+)$/.exec(pathname);
    if (m && method === "POST") {
      const body = await readBody(req);
      const idea = store.resolveIdea(m[1], body.action);
      if (!idea) return sendJson(res, 400, { error: "ideia ou ação inválida" });
      logActivity("idea", `Ideia ${idea.status}: ${idea.text.slice(0, 80)}`);
      broadcastState();
      return sendJson(res, 200, idea);
    }

    if (method === "POST" && pathname === "/api/reminders") {
      const body = await readBody(req);
      if (!String(body.text || "").trim()) return sendJson(res, 400, { error: "texto obrigatório" });
      const reminder = store.addReminder(body);
      broadcastState();
      return sendJson(res, 201, reminder);
    }

    if (method === "POST" && pathname === "/api/news/refresh") {
      const body = await readBody(req);
      let changed = false;
      if (typeof body.prompt === "string") {
        cfg.news.prompt = body.prompt;
        changed = true;
      }
      if (typeof body.interests === "string") {
        cfg.news.interests = body.interests;
        changed = true;
      }
      if (changed) {
        cfg = saveConfig(configPath, cfg);
        broadcastState();
      }
      sendJson(res, 200, { accepted: true });
      refreshNews({ reason: "manual" });
      return;
    }

    if (method === "POST" && pathname === "/api/config") {
      const body = await readBody(req);
      // Compatibilidade: um `at` isolado continua valendo como horário único.
      if (body.news && typeof body.news === "object" && !Array.isArray(body.news) && body.news.at !== undefined && body.news.times === undefined) {
        body.news.times = [body.news.at];
      }
      if (body.briefing && typeof body.briefing === "object" && !Array.isArray(body.briefing) && body.briefing.at !== undefined && body.briefing.times === undefined) {
        body.briefing.times = [body.briefing.at];
      }
      const previous = cfg;
      cfg = saveConfig(configPath, deepMerge(cfg, body));
      applyMemorySharing(previous.memory?.shared !== false, cfg.memory?.shared !== false);
      const chatChanged = JSON.stringify(cfg.model.chat) !== JSON.stringify(previous.model.chat);
      const effortChanged = cfg.model.effort !== previous.model.effort;
      const personaChanged = JSON.stringify(cfg.persona) !== JSON.stringify(previous.persona);
      if (chatChanged || effortChanged || personaChanged) resetPi();
      broadcastState();
      return sendJson(res, 200, { ok: true, config: cfg });
    }

    if (method === "GET" && pathname === "/api/config") return sendJson(res, 200, cfg);

    if (method === "POST" && pathname === "/api/presence/run") {
      const result = await runPresenceCheck({ reason: "manual", now: new Date(), checkQuiet: false, force: true });
      return sendJson(res, 200, result);
    }

    if (method === "POST" && pathname === "/api/presence") {
      const body = await readBody(req);
      if (body.active !== undefined) cfg.proactivity.active = body.active === true;
      if (body.intervalMinutes !== undefined) {
        const n = Math.trunc(Number(body.intervalMinutes));
        cfg.proactivity.intervalMinutes = Number.isFinite(n) ? Math.min(1440, Math.max(1, n)) : cfg.proactivity.intervalMinutes;
      }
      cfg = saveConfig(configPath, cfg);
      if (cfg.proactivity.active === true) lastPresenceAt = Date.now();
      logActivity("presence", `Modo ${cfg.proactivity.active ? "ativo" : "ocioso"}${cfg.proactivity.active ? `, intervalo de ${cfg.proactivity.intervalMinutes} min` : ""}`);
      broadcastState();
      return sendJson(res, 200, { ok: true, active: cfg.proactivity.active, intervalMinutes: cfg.proactivity.intervalMinutes });
    }

    return sendJson(res, 404, { error: "rota não encontrada" });
  }

  async function listen(portOverride) {
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(portOverride ?? cfg.server.port, cfg.server.host, () => {
        server.off("error", reject);
        resolve();
      });
    });
    if (autoStartScheduler) startScheduler();
    const address = server.address();
    return { host: cfg.server.host, port: address.port, url: `http://${cfg.server.host}:${address.port}` };
  }

  async function close() {
    if (schedulerTimer) clearInterval(schedulerTimer);
    schedulerTimer = null;
    for (const res of sseClients) {
      try {
        res.end();
      } catch {}
    }
    sseClients.clear();
    resetPi();
    await new Promise((resolve) => server.close(() => resolve()));
  }

  return {
    server,
    store,
    get cfg() {
      return cfg;
    },
    snapshot,
    listen,
    close,
    tickScheduler,
    refreshNews,
    runBrief,
    runPresenceCheck,
    enqueueChat,
    enqueueResearch,
    enqueueRoutine,
    enqueueOrchestration,
    waitForMemory: () => memoryQueue,
    waitForResearch: () => researchQueue,
    waitForRoutine: () => routineQueue,
    waitForOrchestration: () => orchestrateQueue,
    waitForIdeas: () => ideaQueue,
    async waitForIdle() {
      for (;;) {
        const queues = [chatQueue, routineQueue, researchQueue, orchestrateQueue, memoryQueue];
        await Promise.all(queues);
        await new Promise((resolve) => setImmediate(resolve));
        const after = [chatQueue, routineQueue, researchQueue, orchestrateQueue, memoryQueue];
        if (queues.every((q, i) => q === after[i])) break;
      }
    }
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const app = createApp();
  app
    .listen()
    .then((addr) => {
      console.log(`OPIN BOT em ${addr.url}`);
    })
    .catch((err) => {
      if (err?.code === "EADDRINUSE") console.error(`Porta ${app.cfg.server.port} em uso. Feche a outra instância ou troque a porta em config.json.`);
      else console.error("Falha ao subir o OPIN BOT:", err?.stack || err);
      process.exit(1);
    });
  const shutdown = async () => {
    try {
      await app.close();
    } catch {}
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
