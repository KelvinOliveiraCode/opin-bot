import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { cleanBankPath, resolveBankPath, readBankFile } from "./memory-banks.mjs";
import { normalizeRoutineTrigger } from "./routine-triggers.mjs";

const CHAT_CAP = 400;
const ACTIVITY_CAP = 250;
const TITLE_CAP = 60;
const AUDIT_CAP = 300;
const APPROVAL_CAP = 200;
const QUESTION_CAP = 100;
const RULE_CAP = 100;
const TASK_CAP = 200;
const ARTIFACT_CAP = 100;
const ARTIFACT_CONTENT_CAP = 262144;
const ARTIFACT_FILE_CAP = 200000;
const ARTIFACT_TOTAL_CAP = 600000;
const ARTIFACT_FILES_CAP = 40;
const RESEARCH_CAP = 50;
const ROUTINE_CAP = 50;
const ORCHESTRATION_CAP = 50;
const EXPERT_CAP = 20;
const FEED_CAP = 50;
const MEMORY_HISTORY_CAP = 20;
const USAGE_CAP = 300;
const SAVED_CAP = 60;
const HIDDEN_CAP = 300;
const NOTIFICATIONS_CAP = 100;
const BANKS_CAP = 50;
const BANK_CONTENT_CAP = 60000;

const CONVERSATION_STATUSES = ["ociosa", "em andamento", "aguardando você", "concluída"];
const APPROVAL_KINDS = ["site.add", "reminder.add", "task.add", "browser.open", "browser.submit", "file.write"];
const RULE_DECISIONS = ["allow", "deny"];
const ARTIFACT_KINDS = ["nota", "relatorio", "codigo", "site"];

// Caminhos de artefato são relativos e sem traversal. O navegador nunca resolve
// esses caminhos em disco; a normalização existe para manter chaves estáveis.
export function cleanArtifactPath(input) {
  const raw = String(input || "").trim().replace(/\\/g, "/");
  if (!raw || raw.length > 160 || raw.startsWith("/") || /^[A-Za-z]:/.test(raw)) return "";
  const parts = [];
  for (const segment of raw.split("/")) {
    if (!segment || segment === ".") continue;
    if (segment === "..") return "";
    if (/[<>:"|?*\x00-\x1f]/.test(segment) || /[. ]$/.test(segment)) return "";
    parts.push(segment.slice(0, 80));
  }
  if (!parts.length) return "";
  const out = parts.join("/");
  return out.length <= 160 ? out : "";
}

export function normalizeArtifactFiles(input) {
  if (!Array.isArray(input)) return { files: [], error: "" };
  if (input.length > ARTIFACT_FILES_CAP) return { files: [], error: `no máximo ${ARTIFACT_FILES_CAP} arquivos` };
  const files = [];
  const seen = new Set();
  let total = 0;
  for (const raw of input) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { files: [], error: "arquivo inválido" };
    const filePath = cleanArtifactPath(raw.path);
    if (!filePath) return { files: [], error: `caminho inválido: ${String(raw.path || "").slice(0, 80)}` };
    if (seen.has(filePath)) return { files: [], error: `caminho repetido: ${filePath}` };
    const content = typeof raw.content === "string" ? raw.content : raw.content == null ? "" : String(raw.content);
    if (Buffer.byteLength(content, "utf8") > ARTIFACT_FILE_CAP) {
      return { files: [], error: `arquivo ${filePath} maior que ${Math.round(ARTIFACT_FILE_CAP / 1000)} KB` };
    }
    total += Buffer.byteLength(content, "utf8");
    if (total > ARTIFACT_TOTAL_CAP) {
      return { files: [], error: `artefato maior que ${Math.round(ARTIFACT_TOTAL_CAP / 1000)} KB` };
    }
    seen.add(filePath);
    files.push({ path: filePath, content });
  }
  return { files, error: "" };
}

function defaultArtifactEntry(kind, files) {
  if (!files.length) return "";
  if (kind === "site") {
    return (files.find((file) => file.path === "index.html") || files.find((file) => /\.html?$/i.test(file.path)) || files[0]).path;
  }
  return files[0].path;
}

const DEFAULT_EXPERTS = [
  { id: "exp_geral", name: "Geral", instructions: "Responda de forma direta e útil, sem especialização fixa. Use o contexto da conversa e a memória antes de perguntar." },
  { id: "exp_pesquisador", name: "Pesquisador", instructions: "Busque fatos, separe o que é confirmado do que é hipótese e indique as fontes que faltam." },
  { id: "exp_programador", name: "Programador", instructions: "Trate o pedido como código: linguagem, entrada, saída, casos de borda e um build que roda. Prefira a menor mudança que resolve." },
  { id: "exp_redator", name: "Redator", instructions: "Escreva com clareza e ritmo. Corte enchimento, escolha palavras concretas e mantenha o tom pedido." },
  { id: "exp_revisor", name: "Revisor", instructions: "Revise textos e planos: aponte erros, riscos e o que falta, de forma curta e direta." },
  { id: "exp_planejador", name: "Planejador", instructions: "Transforme o pedido em um plano curto com passos, prazos e critérios de pronto." },
  { id: "exp_analista", name: "Analista de dados", instructions: "Interprete números e tabelas com cuidado: diga a métrica, o período e a incerteza antes de concluir." },
  { id: "exp_professor", name: "Professor", instructions: "Explique do começo, com uma analogia concreta e um exemplo resolvido, e cheque a compreensão com uma pergunta curta." },
  { id: "exp_tradutor", name: "Tradutor", instructions: "Traduza mantendo tom e sentido, não palavra por palavra. Ofereça a versão natural primeiro e notas só quando mudarem o sentido." },
  { id: "exp_criativo", name: "Criativo", instructions: "Proponha ideias variadas e específicas, com um gancho concreto em cada uma, e desenvolva a mais forte." },
  { id: "exp_conselheiro", name: "Conselheiro", instructions: "Ouça o contexto, nomeie a decisão real, liste as opções com trade-offs e indique um próximo passo pequeno." },
  { id: "exp_debugger", name: "Debugger", instructions: "Reproduza o erro, isole a causa com evidência e proponha o teste que prova a correção. Não adivinhe silenciosamente." }
];

const DEFAULT_FEEDS = [
  { id: "feed_g1", name: "G1", url: "https://g1.globo.com/rss/g1/" },
  { id: "feed_hn", name: "Hacker News", url: "https://hnrss.org/frontpage?count=20" }
];

function makeConversation(id, title, parallel) {
  const now = new Date().toISOString();
  return {
    id,
    title,
    parallel,
    status: "ociosa",
    goal: "",
    nextStep: "",
    expertId: "exp_geral",
    createdAt: now,
    updatedAt: now,
    messages: []
  };
}

const EMPTY = () => ({
  conversations: [makeConversation("main", "Conversa principal", false)],
  goals: [],
  ideas: [],
  reminders: [],
  sites: [],
  tasks: [],
  approvals: [],
  rules: [],
  audit: [],
  questions: [],
  artifacts: [],
  research: [],
  routines: [],
  orchestrations: [],
  experts: DEFAULT_EXPERTS.map((item) => ({ ...item, builtin: true, createdAt: new Date().toISOString() })),
  feeds: DEFAULT_FEEDS.map((item) => ({ ...item, enabled: true, createdAt: new Date().toISOString() })),
  news: { updatedAt: null, items: [], queries: [], sources: [], hidden: [], saved: [], liked: [] },
  memoryHistory: [],
  memoryBanks: [],
  usage: [],
  activity: [],
  notifications: [],
  meta: {
    lastNewsDate: null,
    lastNewsSlot: null,
    memoryUpdatedAt: null,
    lastBriefDate: null,
    lastBriefSlot: null,
    lastIdeaDate: null,
    interruptions: { date: null, count: 0 }
  }
});

export function newId(prefix = "id") {
  return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
}

export function normalizeSiteUrl(input) {
  let raw = String(input || "").trim();
  if (!raw) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^https?:\/\//i.test(raw)) return null;
  if (!/^https?:\/\//i.test(raw)) raw = "https://" + raw;
  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (!url.hostname) return null;
  url.hash = "";
  return url.toString();
}

function siteNameFromUrl(url) {
  try {
    return new URL(url).hostname.replace(/^www\./i, "");
  } catch {
    return url;
  }
}

function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
}

function normalizeSite(raw) {
  if (!raw || typeof raw !== "object") return null;
  const url = normalizeSiteUrl(raw.url);
  if (!url) return null;
  return {
    id: typeof raw.id === "string" && raw.id ? raw.id : newId("site"),
    name: typeof raw.name === "string" && raw.name.trim() ? raw.name.trim().slice(0, 80) : siteNameFromUrl(url),
    url,
    purpose: typeof raw.purpose === "string" ? raw.purpose.trim().slice(0, 160) : "",
    uses: Math.max(0, Math.floor(Number(raw.uses) || 0)),
    lastUsedAt: typeof raw.lastUsedAt === "string" ? raw.lastUsedAt : null,
    createdAt: typeof raw.createdAt === "string" ? raw.createdAt : new Date().toISOString()
  };
}

function cleanSites(raw) {
  const seen = new Set();
  const sites = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    const site = normalizeSite(item);
    if (!site || seen.has(site.url)) continue;
    seen.add(site.url);
    sites.push(site);
  }
  return sites;
}

function normalizeCard(card) {
  if (!card || typeof card !== "object") return null;
  const title = typeof card.title === "string" ? card.title.trim().slice(0, 120) : "";
  const lines = Array.isArray(card.lines)
    ? card.lines.filter((line) => typeof line === "string" && line.trim()).map((line) => line.slice(0, 400)).slice(0, 20)
    : [];
  if (!title && !lines.length) return null;
  return { title, lines };
}

function normalizeMessage(m) {
  if (!m || typeof m !== "object") return null;
  const text = typeof m.text === "string" ? m.text : "";
  const role = m.role === "user" ? "user" : "assistant";
  const out = {
    id: typeof m.id === "string" && m.id ? m.id : newId("msg"),
    role,
    text,
    ts: typeof m.ts === "string" ? m.ts : new Date().toISOString()
  };
  const card = normalizeCard(m.card);
  if (card) out.card = card;
  if (m.btw === true) out.btw = true;
  if (typeof m.artifactId === "string" && m.artifactId) out.artifactId = m.artifactId;
  if (typeof m.reasoning === "string" && m.reasoning.trim()) out.reasoning = m.reasoning.slice(0, 20000);
  if (Array.isArray(m.attachments) && m.attachments.length) {
    const list = m.attachments
      .filter((a) => a && typeof a === "object" && typeof a.id === "string" && a.id)
      .slice(0, 8)
      .map((a) => ({
        id: a.id.slice(0, 80),
        name: typeof a.name === "string" ? a.name.slice(0, 120) : "anexo",
        type: typeof a.type === "string" ? a.type.slice(0, 100) : "application/octet-stream",
        size: Math.max(0, Math.floor(Number(a.size) || 0))
      }));
    if (list.length) out.attachments = list;
  }
  return out;
}

function normalizeConversation(raw, { id, parallel } = {}) {
  const convId = typeof raw?.id === "string" && raw.id ? raw.id : id || newId("conv");
  const isParallel = typeof parallel === "boolean" ? parallel : convId === "main" ? false : raw?.parallel !== false;
  const messages = Array.isArray(raw?.messages) ? raw.messages.map(normalizeMessage).filter(Boolean) : [];
  const now = new Date().toISOString();
  return {
    id: convId,
    title: typeof raw?.title === "string" ? raw.title.slice(0, TITLE_CAP) : isParallel ? "" : "Conversa principal",
    parallel: isParallel,
    status: CONVERSATION_STATUSES.includes(raw?.status) ? raw.status : "ociosa",
    goal: typeof raw?.goal === "string" ? raw.goal.slice(0, 200) : "",
    nextStep: typeof raw?.nextStep === "string" ? raw.nextStep.slice(0, 400) : "",
    expertId: typeof raw?.expertId === "string" && raw.expertId ? raw.expertId.slice(0, 60) : "exp_geral",
    createdAt: typeof raw?.createdAt === "string" ? raw.createdAt : messages[0]?.ts || now,
    updatedAt: typeof raw?.updatedAt === "string" ? raw.updatedAt : messages[messages.length - 1]?.ts || now,
    messages
  };
}

function normalizeConversations(raw) {
  let list = [];
  if (Array.isArray(raw.conversations) && raw.conversations.length) {
    const seen = new Set();
    for (const item of raw.conversations) {
      const conv = normalizeConversation(item);
      if (conv.id === "main") conv.parallel = false;
      if (seen.has(conv.id)) conv.id = newId("conv");
      seen.add(conv.id);
      list.push(conv);
    }
  }
  if (!list.some((c) => c.id === "main")) {
    const legacy = Array.isArray(raw.chat) ? raw.chat.map(normalizeMessage).filter(Boolean) : [];
    const main = makeConversation("main", "Conversa principal", false);
    main.messages = legacy;
    main.expertId = "exp_geral";
    if (legacy.length) {
      main.createdAt = legacy[0].ts;
      main.updatedAt = legacy[legacy.length - 1].ts;
    }
    list.unshift(main);
  }
  const mainConv = list.find((c) => c.id === "main");
  if (mainConv) mainConv.parallel = false;
  return list;
}

function normalizeExpert(raw) {
  if (!raw || typeof raw !== "object") return null;
  const name = typeof raw.name === "string" ? raw.name.trim().slice(0, 40) : "";
  if (!name) return null;
  return {
    id: typeof raw.id === "string" && raw.id ? raw.id : newId("exp"),
    name,
    instructions: typeof raw.instructions === "string" ? raw.instructions.trim().slice(0, 1000) : "",
    builtin: raw.builtin === true,
    createdAt: typeof raw.createdAt === "string" ? raw.createdAt : new Date().toISOString()
  };
}

function normalizeFeed(raw) {
  if (!raw || typeof raw !== "object") return null;
  const url = normalizeSiteUrl(raw.url);
  if (!url) return null;
  return {
    id: typeof raw.id === "string" && raw.id ? raw.id : newId("feed"),
    name: typeof raw.name === "string" && raw.name.trim() ? raw.name.trim().slice(0, 80) : siteNameFromUrl(url),
    url,
    enabled: raw.enabled !== false,
    createdAt: typeof raw.createdAt === "string" ? raw.createdAt : new Date().toISOString()
  };
}

function normalizeRoutine(raw) {
  if (!raw || typeof raw !== "object") return null;
  const title = typeof raw.title === "string" ? raw.title.trim().slice(0, 80) : "";
  if (!title) return null;
  const days = Array.isArray(raw.days)
    ? [...new Set(raw.days.map((d) => Math.floor(Number(d))).filter((d) => d >= 0 && d <= 6))].sort((a, b) => a - b)
    : [];
  const at = /^\d{1,2}:\d{2}$/.test(String(raw.at || "")) ? normalizeClock(raw.at) : "09:00";
  const trigger = normalizeRoutineTrigger(raw.trigger);
  const routine = {
    id: typeof raw.id === "string" && raw.id ? raw.id : newId("routine"),
    title,
    instruction: typeof raw.instruction === "string" ? raw.instruction.trim().slice(0, 2000) : "",
    at,
    days,
    enabled: raw.enabled !== false,
    lastRunDate: typeof raw.lastRunDate === "string" ? raw.lastRunDate : null,
    createdAt: typeof raw.createdAt === "string" ? raw.createdAt : new Date().toISOString()
  };
  if (trigger) routine.trigger = trigger;
  if (typeof raw.lastWatchFingerprint === "string" || raw.lastWatchFingerprint === null) {
    routine.lastWatchFingerprint = raw.lastWatchFingerprint;
  }
  if (typeof raw.lastWatchRunAt === "string") routine.lastWatchRunAt = raw.lastWatchRunAt;
  if (typeof raw.lastWatchSeededAt === "string") routine.lastWatchSeededAt = raw.lastWatchSeededAt;
  return routine;
}

function normalizeClock(value) {
  const m = /^(\d{1,2}):(\d{1,2})$/.exec(String(value || "").trim());
  if (!m) return "09:00";
  const h = Math.min(23, Math.max(0, Number(m[1])));
  const min = Math.min(59, Math.max(0, Number(m[2])));
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

function localDateKey(d = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function normalizeForSearch(text) {
  return String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function patternMatches(pattern, value) {
  const p = String(pattern || "").trim();
  if (!p || p === "*") return true;
  const re = new RegExp("^" + escapeRegExp(p).replace(/\\\*/g, ".*") + "$", "i");
  return re.test(String(value || ""));
}

export function actionTarget(kind, payload = {}) {
  if (kind === "site.add") {
    const url = normalizeSiteUrl(payload.url);
    return url ? hostOf(url) : "";
  }
  if (kind === "browser.open" || kind === "browser.submit") {
    const url = normalizeSiteUrl(payload.url);
    return url ? hostOf(url) : String(payload.selector || "").trim();
  }
  if (kind === "file.write") return String(payload.path || "").trim();
  if (kind === "reminder.add" || kind === "task.add") return String(payload.text || "").trim();
  return "";
}

export class Store {
  constructor(dataDir, memoryDir) {
    this.dataDir = dataDir;
    this.file = path.join(dataDir, "state.json");
    fs.mkdirSync(dataDir, { recursive: true });
    this.setMemoryDir(memoryDir);
    this.state = this.#load();
  }

  // Troca a pasta de memória em tempo de execução (compartilhada com o Pi ou privada do bot).
  setMemoryDir(dir) {
    this.memoryDir = dir;
    this.memoryMainPath = path.join(dir, "memory.md");
    this.memoryTempPath = path.join(dir, "memorytemp.md");
    fs.mkdirSync(dir, { recursive: true });
  }

  #load() {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, "utf8"));
      const base = EMPTY();
      const state = {
        ...base,
        ...raw,
        news: { ...base.news, ...(raw.news || {}) },
        meta: { ...base.meta, ...(raw.meta || {}) }
      };
      state.meta.interruptions = { ...base.meta.interruptions, ...(raw.meta?.interruptions || {}) };
      state.conversations = normalizeConversations(raw);
      state.sites = cleanSites(raw.sites);
      state.tasks = Array.isArray(raw.tasks) ? raw.tasks.filter((t) => t && typeof t.text === "string") : [];
      state.approvals = Array.isArray(raw.approvals) ? raw.approvals : [];
      state.rules = Array.isArray(raw.rules) ? raw.rules : [];
      state.audit = Array.isArray(raw.audit) ? raw.audit : [];
      state.questions = Array.isArray(raw.questions) ? raw.questions : [];
      state.artifacts = Array.isArray(raw.artifacts) ? raw.artifacts : [];
      state.research = Array.isArray(raw.research) ? raw.research : [];
      state.routines = Array.isArray(raw.routines) ? raw.routines.map(normalizeRoutine).filter(Boolean) : [];
      state.orchestrations = Array.isArray(raw.orchestrations) ? raw.orchestrations : [];
      state.experts = Array.isArray(raw.experts) ? raw.experts.map(normalizeExpert).filter(Boolean) : base.experts;
      for (const def of DEFAULT_EXPERTS) {
        if (!state.experts.some((e) => e.id === def.id)) {
          state.experts.push({ ...def, builtin: true, createdAt: new Date().toISOString() });
        }
      }
      state.feeds = Array.isArray(raw.feeds) ? raw.feeds.map(normalizeFeed).filter(Boolean) : base.feeds;
      state.notifications = Array.isArray(raw.notifications)
        ? raw.notifications.filter((n) => n && typeof n === "object" && n.id).map((n) => ({
            id: String(n.id).slice(0, 60),
            kind: typeof n.kind === "string" ? n.kind.slice(0, 40) : "aviso",
            title: typeof n.title === "string" ? n.title.slice(0, 160) : "",
            text: typeof n.text === "string" ? n.text.slice(0, 400) : "",
            ts: typeof n.ts === "string" ? n.ts : new Date().toISOString(),
            read: n.read === true
          }))
        : [];
      state.memoryHistory = Array.isArray(raw.memoryHistory) ? raw.memoryHistory : [];
      state.memoryBanks = Array.isArray(raw.memoryBanks)
        ? raw.memoryBanks.filter(
            (bank) => bank && typeof bank.id === "string" && bank.id && typeof bank.path === "string" && typeof bank.source === "string"
          )
        : [];
      state.usage = Array.isArray(raw.usage) ? raw.usage : [];
      for (const key of ["items", "queries", "sources", "hidden", "saved"]) {
        if (!Array.isArray(state.news[key])) state.news[key] = [];
      }
      delete state.chat;
      return state;
    } catch (err) {
      if (err.code !== "ENOENT") {
        try {
          fs.renameSync(this.file, `${this.file}.corrupt`);
        } catch {}
      }
      return EMPTY();
    }
  }

  #save() {
    for (const conv of this.state.conversations) {
      if (conv.messages.length > CHAT_CAP) conv.messages = conv.messages.slice(-CHAT_CAP);
    }
    const caps = [
      ["activity", ACTIVITY_CAP],
      ["audit", AUDIT_CAP],
      ["approvals", APPROVAL_CAP],
      ["questions", QUESTION_CAP],
      ["rules", RULE_CAP],
      ["tasks", TASK_CAP],
      ["artifacts", ARTIFACT_CAP],
      ["research", RESEARCH_CAP],
      ["routines", ROUTINE_CAP],
      ["experts", EXPERT_CAP],
      ["feeds", FEED_CAP],
      ["memoryHistory", MEMORY_HISTORY_CAP],
      ["memoryBanks", BANKS_CAP],
      ["usage", USAGE_CAP],
      ["notifications", NOTIFICATIONS_CAP]
    ];
    for (const [key, cap] of caps) {
      if (this.state[key].length > cap) this.state[key] = this.state[key].slice(-cap);
    }
    if (this.state.news.hidden.length > HIDDEN_CAP) this.state.news.hidden = this.state.news.hidden.slice(-HIDDEN_CAP);
    if (this.state.news.saved.length > SAVED_CAP) this.state.news.saved = this.state.news.saved.slice(-SAVED_CAP);
    if (Array.isArray(this.state.news.liked) && this.state.news.liked.length > SAVED_CAP) {
      this.state.news.liked = this.state.news.liked.slice(-SAVED_CAP);
    }
    const tmp = `${this.file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2) + "\n", "utf8");
    fs.renameSync(tmp, this.file);
  }

  #readMemory(file) {
    try {
      return fs.readFileSync(file, "utf8");
    } catch (err) {
      if (err.code === "ENOENT") return "";
      throw err;
    }
  }

  #writeMemory(file, text) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, text, "utf8");
    fs.renameSync(tmp, file);
  }

  readMemory() {
    return { main: this.#readMemory(this.memoryMainPath), temp: this.#readMemory(this.memoryTempPath) };
  }

  writeMemory({ main, temp, reason = "edição manual" } = {}) {
    const previous = this.readMemory();
    const nextMain = typeof main === "string" ? main : previous.main;
    const nextTemp = typeof temp === "string" ? temp : previous.temp;
    const changed = nextMain !== previous.main || nextTemp !== previous.temp;
    if (changed && (previous.main || previous.temp)) {
      this.state.memoryHistory.push({
        id: newId("mem"),
        ts: new Date().toISOString(),
        main: previous.main,
        temp: previous.temp,
        reason: String(reason || "edição manual").slice(0, 80)
      });
      this.#save();
    }
    if (typeof main === "string") this.#writeMemory(this.memoryMainPath, main);
    if (typeof temp === "string") this.#writeMemory(this.memoryTempPath, temp);
    return this.readMemory();
  }

  restoreMemoryHistory(id) {
    const entry = this.state.memoryHistory.find((item) => item.id === id);
    if (!entry) return null;
    return this.writeMemory({ main: entry.main, temp: entry.temp, reason: "restauração de versão" });
  }

  // Move o corpo da memória temporária para o fim da principal e limpa a temporária,
  // preservando os marcadores que o Pi usa para reconhecer cada arquivo.
  promoteTempMemory() {
    const current = this.readMemory();
    const markerRe = /^\s*<!--\s*pi-memory[^>]*-->\s*$/;
    const tempBody = String(current.temp || "")
      .split(/\r?\n/)
      .filter((line) => !markerRe.test(line))
      .join("\n")
      .trim();
    if (!tempBody) return null;
    const mainCurrent = String(current.main || "").replace(/\s+$/, "");
    const mainBase = mainCurrent || "<!-- pi-memory: general -->";
    const tempMarker = (String(current.temp || "").match(/^\s*(<!--\s*pi-memory-session[^>]*-->)\s*$/m) || [null, "<!-- pi-memory-session: opin-bot-main -->"])[1];
    return this.writeMemory({
      main: `${mainBase}\n${tempBody}\n`,
      temp: `${tempMarker}\n`,
      reason: "promoção da memória temporária"
    });
  }

  forgetMemory(term) {
    const needle = normalizeForSearch(term).trim();
    if (!needle) return { removed: 0, memory: this.readMemory() };
    const current = this.readMemory();
    const strip = (text) => {
      const lines = String(text || "").split(/\r?\n/);
      let removed = 0;
      const kept = lines.filter((line) => {
        if (/^\s*<!--\s*pi-memory[^>]*-->\s*$/.test(line)) return true;
        if (line && normalizeForSearch(line).includes(needle)) {
          removed++;
          return false;
        }
        return true;
      });
      return { text: kept.join("\n"), removed };
    };
    const mainResult = strip(current.main);
    const tempResult = strip(current.temp);
    const removed = mainResult.removed + tempResult.removed;
    if (!removed) return { removed: 0, memory: current };
    const memory = this.writeMemory({ main: mainResult.text, temp: tempResult.text, reason: `esquecer: ${String(term).slice(0, 50)}` });
    return { removed, memory };
  }

  searchMemory(query) {
    const needle = normalizeForSearch(query).trim();
    const result = { query: String(query || "").trim(), current: [], history: [] };
    if (!needle) return result;
    const collect = (text, field, push) => {
      for (const line of String(text || "").split(/\r?\n/)) {
        const clean = line.trim();
        if (!clean || normalizeForSearch(clean).includes(needle)) {
          if (clean) push({ field, line: clean.slice(0, 240) });
        }
      }
    };
    const current = this.readMemory();
    for (const field of ["main", "temp"]) {
      collect(current[field], field, (entry) => {
        if (result.current.length < 20) result.current.push(entry);
      });
    }
    for (const item of [...this.state.memoryHistory].reverse()) {
      for (const field of ["main", "temp"]) {
        const before = result.history.length;
        collect(item[field], field, (entry) => {
          if (result.history.length < 20) result.history.push({ id: item.id, ts: item.ts, reason: item.reason, ...entry });
        });
        if (result.history.length >= 20 || result.history.length > before) break;
      }
      if (result.history.length >= 20) break;
    }
    return result;
  }

  addActivity(kind, text) {
    const entry = { id: newId("act"), ts: new Date().toISOString(), kind, text };
    this.state.activity.push(entry);
    this.#save();
    return entry;
  }

  // ---------- conversas ----------

  listConversations() {
    return this.state.conversations;
  }

  getConversation(id) {
    return this.state.conversations.find((c) => c.id === id) || null;
  }

  createConversation(title = "") {
    const conv = makeConversation(newId("conv"), String(title || "").trim().slice(0, TITLE_CAP), true);
    this.state.conversations.push(conv);
    this.#save();
    return conv;
  }

  renameConversation(id, title) {
    const conv = this.getConversation(id);
    if (!conv || conv.id === "main") return null;
    conv.title = String(title || "").trim().slice(0, TITLE_CAP);
    conv.updatedAt = new Date().toISOString();
    this.#save();
    return conv;
  }

  updateConversation(id, patch = {}) {
    const conv = this.getConversation(id);
    if (!conv) return null;
    let changed = false;
    if (typeof patch.title === "string" && conv.id !== "main") {
      conv.title = patch.title.trim().slice(0, TITLE_CAP);
      changed = true;
    }
    if (typeof patch.goal === "string") {
      conv.goal = patch.goal.trim().slice(0, 200);
      changed = true;
    }
    if (typeof patch.nextStep === "string") {
      conv.nextStep = patch.nextStep.trim().slice(0, 400);
      changed = true;
    }
    if (typeof patch.status === "string" && CONVERSATION_STATUSES.includes(patch.status)) {
      conv.status = patch.status;
      changed = true;
    }
    if (typeof patch.expertId === "string") {
      const next = patch.expertId.trim().slice(0, 60);
      if (next && !this.getExpert(next)) return null;
      conv.expertId = next;
      changed = true;
    }
    if (changed) {
      conv.updatedAt = new Date().toISOString();
      this.#save();
    }
    return conv;
  }

  setConversationStatus(id, status) {
    const conv = this.getConversation(id);
    if (!conv || !CONVERSATION_STATUSES.includes(status)) return conv;
    if (conv.status !== status) {
      conv.status = status;
      this.#save();
    }
    return conv;
  }

  autoTitleConversation(id, message) {
    const conv = this.getConversation(id);
    if (!conv || !conv.parallel || conv.title.trim()) return conv;
    let clean = String(message || "").replace(/\s+/g, " ").trim();
    if (!clean) return conv;
    if (clean.length > 48) {
      clean = clean.slice(0, 48);
      const cut = clean.lastIndexOf(" ");
      if (cut >= 24) clean = clean.slice(0, cut);
      clean = clean.replace(/[,;:.\s]+$/, "");
    }
    if (!clean) return conv;
    conv.title = clean;
    this.#save();
    return conv;
  }

  deleteConversation(id) {
    if (id === "main") return false;
    const before = this.state.conversations.length;
    this.state.conversations = this.state.conversations.filter((c) => c.id !== id);
    if (this.state.conversations.length === before) return false;
    this.#save();
    return true;
  }

  addMessage(conversationId, role, text, extra = {}) {
    const conv = this.getConversation(conversationId);
    if (!conv) return null;
    const entry = {
      id: newId("msg"),
      role: role === "user" ? "user" : "assistant",
      text: String(text || ""),
      ts: new Date().toISOString()
    };
    const card = normalizeCard(extra?.card);
    if (card) entry.card = card;
    if (extra?.btw === true) entry.btw = true;
    if (typeof extra?.artifactId === "string" && extra.artifactId) entry.artifactId = extra.artifactId;
    if (typeof extra?.reasoning === "string" && extra.reasoning.trim()) entry.reasoning = extra.reasoning.slice(0, 20000);
    if (Array.isArray(extra?.chatActions) && extra.chatActions.length) {
      entry.chatActions = extra.chatActions.slice(0, 40).map((item) => ({
        acao: String(item?.acao || "").slice(0, 40),
        label: String(item?.label || "").slice(0, 120),
        ok: item?.ok === true,
        detalhe: String(item?.detalhe || "").slice(0, 200)
      }));
    }
    if (Array.isArray(extra?.attachments) && extra.attachments.length) {
      entry.attachments = extra.attachments.slice(0, 8).map((a) => ({
        id: String(a.id || "").slice(0, 80),
        name: String(a.name || "anexo").slice(0, 120),
        type: String(a.type || "application/octet-stream").slice(0, 100),
        size: Math.max(0, Math.floor(Number(a.size) || 0))
      })).filter((a) => a.id);
    }
    conv.messages.push(entry);
    conv.updatedAt = entry.ts;
    this.#save();
    return entry;
  }

  addChat(role, text, extra = {}) {
    return this.addMessage("main", role, text, extra);
  }

  markMemoryUpdated(ts = new Date().toISOString()) {
    this.state.meta.memoryUpdatedAt = ts;
    this.#save();
  }

  // ---------- metas, ideias, lembretes ----------

  addGoal({ title, detail = "", conversationId = "" }) {
    const goal = {
      id: newId("goal"),
      title: String(title || "").trim(),
      detail: String(detail || "").trim(),
      conversationId: typeof conversationId === "string" ? conversationId.slice(0, 60) : "",
      progress: 0,
      status: "ativa",
      createdAt: new Date().toISOString()
    };
    this.state.goals.unshift(goal);
    this.#save();
    return goal;
  }

  updateGoal(id, patch = {}) {
    const goal = this.state.goals.find((g) => g.id === id);
    if (!goal) return null;
    if (patch.progress !== undefined) goal.progress = Math.min(100, Math.max(0, Math.round(Number(patch.progress) || 0)));
    if (patch.status && ["ativa", "feita", "arquivada"].includes(patch.status)) goal.status = patch.status;
    if (patch.status === "feita") goal.progress = 100;
    if (typeof patch.title === "string" && patch.title.trim()) goal.title = patch.title.trim();
    if (typeof patch.detail === "string") goal.detail = patch.detail.trim();
    this.#save();
    return goal;
  }

  deleteGoal(id) {
    const before = this.state.goals.length;
    this.state.goals = this.state.goals.filter((g) => g.id !== id);
    if (this.state.goals.length !== before) this.#save();
    return this.state.goals.length !== before;
  }

  // Registra uma tentativa do loop de meta para respeitar espera e teto diário.
  noteGoalAttempt(id, dateKey) {
    const goal = this.state.goals.find((g) => g.id === id);
    if (!goal) return null;
    goal.lastAttemptAt = new Date().toISOString();
    if (goal.attemptDate !== dateKey) {
      goal.attemptDate = dateKey;
      goal.attemptsToday = 0;
    }
    goal.attemptsToday = Math.max(0, Number(goal.attemptsToday) || 0) + 1;
    this.#save();
    return goal;
  }

  addIdea(text, conversationId = "") {
    const idea = {
      id: newId("idea"),
      text: String(text || "").trim(),
      conversationId: typeof conversationId === "string" ? conversationId.slice(0, 60) : "",
      status: "nova",
      createdAt: new Date().toISOString()
    };
    this.state.ideas.unshift(idea);
    this.#save();
    return idea;
  }

  resolveIdea(id, action) {
    const idea = this.state.ideas.find((i) => i.id === id);
    if (!idea) return null;
    if (action === "accept") idea.status = "aceita";
    else if (action === "dismiss") idea.status = "dispensada";
    else return null;
    idea.resolvedAt = new Date().toISOString();
    this.#save();
    return idea;
  }

  addReminder({ text, at, conversationId = "" }) {
    const reminder = {
      id: newId("rem"),
      text: String(text || "").trim(),
      at: String(at || ""),
      conversationId: typeof conversationId === "string" ? conversationId.slice(0, 60) : "",
      done: false,
      createdAt: new Date().toISOString()
    };
    this.state.reminders.unshift(reminder);
    this.#save();
    return reminder;
  }

  // ---------- tarefas ----------

  addTask({ text, conversationId = "", goalId = "" }) {
    const task = {
      id: newId("task"),
      text: String(text || "").trim().slice(0, 400),
      done: false,
      conversationId: typeof conversationId === "string" ? conversationId.slice(0, 60) : "",
      goalId: typeof goalId === "string" ? goalId.slice(0, 60) : "",
      createdAt: new Date().toISOString(),
      doneAt: null
    };
    this.state.tasks.unshift(task);
    this.#save();
    return task;
  }

  updateTask(id, patch = {}) {
    const task = this.state.tasks.find((t) => t.id === id);
    if (!task) return null;
    if (typeof patch.done === "boolean") {
      task.done = patch.done;
      task.doneAt = patch.done ? new Date().toISOString() : null;
    }
    if (typeof patch.text === "string" && patch.text.trim()) task.text = patch.text.trim().slice(0, 400);
    this.#save();
    return task;
  }

  deleteTask(id) {
    const before = this.state.tasks.length;
    this.state.tasks = this.state.tasks.filter((t) => t.id !== id);
    if (this.state.tasks.length !== before) this.#save();
    return this.state.tasks.length !== before;
  }

  // ---------- sites ----------

  listSites() {
    return this.state.sites;
  }

  addSite({ name, url, purpose } = {}) {
    const normalized = normalizeSiteUrl(url);
    if (!normalized) {
      const err = new Error("Endereço inválido. Use um site http ou https.");
      err.status = 400;
      throw err;
    }
    const existing = this.state.sites.find((site) => site.url === normalized);
    if (existing) {
      const err = new Error("Site já cadastrado.");
      err.status = 409;
      throw err;
    }
    const site = {
      id: newId("site"),
      name: typeof name === "string" && name.trim() ? name.trim().slice(0, 80) : siteNameFromUrl(normalized),
      url: normalized,
      purpose: typeof purpose === "string" ? purpose.trim().slice(0, 160) : "",
      uses: 0,
      lastUsedAt: null,
      createdAt: new Date().toISOString()
    };
    this.state.sites.unshift(site);
    this.#save();
    return site;
  }

  deleteSite(id) {
    const before = this.state.sites.length;
    this.state.sites = this.state.sites.filter((site) => site.id !== id);
    if (this.state.sites.length === before) return false;
    this.#save();
    return true;
  }

  recordSiteUses(sources, purpose = "Notícias") {
    const now = new Date().toISOString();
    let changed = false;
    const seen = new Set();
    for (const source of Array.isArray(sources) ? sources : []) {
      if (!source || typeof source !== "object") continue;
      const url = normalizeSiteUrl(source.url);
      if (!url || seen.has(url)) continue;
      seen.add(url);
      const label = typeof source.name === "string" && source.name.trim() ? source.name.trim().slice(0, 80) : "";
      const existing = this.state.sites.find((site) => site.url === url);
      if (existing) {
        existing.uses = Math.max(0, Math.floor(Number(existing.uses) || 0)) + 1;
        existing.lastUsedAt = now;
        if (label) existing.name = label;
        if (!existing.purpose) existing.purpose = String(purpose || "");
      } else {
        this.state.sites.unshift({
          id: newId("site"),
          name: label || siteNameFromUrl(url),
          url,
          purpose: String(purpose || ""),
          uses: 1,
          lastUsedAt: now,
          createdAt: now
        });
      }
      changed = true;
    }
    if (changed) this.#save();
    return changed;
  }

  // ---------- notícias e feeds ----------

  setNews(items, queries = [], sources = []) {
    const hidden = new Set(this.state.news.hidden || []);
    const visible = (Array.isArray(items) ? items : []).filter(
      (item) => item && /^https?:\/\//i.test(String(item.url || "")) && !hidden.has(item.url)
    );
    this.state.news = {
      ...this.state.news,
      updatedAt: new Date().toISOString(),
      items: visible,
      queries: Array.isArray(queries) ? queries : [],
      sources: Array.isArray(sources) ? sources : []
    };
    this.#save();
    return this.state.news;
  }

  curateNewsItem(id, action) {
    const item = (this.state.news.items || []).find((entry) => entry.id === id);
    if (!item) return null;
    if (action === "hide") {
      this.state.news.items = this.state.news.items.filter((entry) => entry.id !== id);
      this.state.news.hidden.push(item.url);
      this.#save();
      return { ok: true, hidden: true, item };
    }
    if (action === "save") {
      if (!this.state.news.saved.some((entry) => entry.id === item.id)) {
        this.state.news.saved.push({ ...item, savedAt: new Date().toISOString() });
        this.#save();
      }
      return { ok: true, saved: true, item };
    }
    if (action === "like") {
      // "Amei" do Muse: um sinal explícito do usuário, com toggle. Fica no
      // estado e entra no contexto do agente, sem alterar a ordenação sozinho.
      const liked = Array.isArray(this.state.news.liked) ? this.state.news.liked : [];
      const at = liked.findIndex((entry) => entry.id === item.id);
      if (at >= 0) {
        liked.splice(at, 1);
        this.state.news.liked = liked;
        this.#save();
        return { ok: true, liked: false, item };
      }
      liked.push({ id: item.id, title: item.title, url: item.url, source: item.source, likedAt: new Date().toISOString() });
      this.state.news.liked = liked;
      this.#save();
      return { ok: true, liked: true, item };
    }
    return null;
  }

  markNewsRun(dateKey) {
    this.state.meta.lastNewsDate = dateKey;
    this.#save();
  }

  newsSlotRan(slotKey) {
    return this.state.meta.lastNewsSlot === slotKey;
  }

  markNewsSlot(slotKey, dateKey) {
    this.state.meta.lastNewsSlot = slotKey;
    this.state.meta.lastNewsDate = dateKey;
    this.#save();
  }

  briefSlotRan(slotKey) {
    return this.state.meta.lastBriefSlot === slotKey;
  }

  markBriefSlot(slotKey, dateKey) {
    this.state.meta.lastBriefSlot = slotKey;
    this.state.meta.lastBriefDate = dateKey;
    this.#save();
  }

  noteIdeaProposal(dateKey) {
    this.state.meta.lastIdeaDate = dateKey;
    this.#save();
  }

  enabledFeeds() {
    return this.state.feeds.filter((feed) => feed.enabled !== false).map((feed) => ({ name: feed.name, url: feed.url }));
  }

  addFeed({ name, url } = {}) {
    const normalized = normalizeSiteUrl(url);
    if (!normalized) {
      const err = new Error("Endereço de feed inválido. Use http ou https.");
      err.status = 400;
      throw err;
    }
    if (this.state.feeds.some((feed) => feed.url === normalized)) {
      const err = new Error("Feed já cadastrado.");
      err.status = 409;
      throw err;
    }
    const feed = {
      id: newId("feed"),
      name: typeof name === "string" && name.trim() ? name.trim().slice(0, 80) : siteNameFromUrl(normalized),
      url: normalized,
      enabled: true,
      createdAt: new Date().toISOString()
    };
    this.state.feeds.unshift(feed);
    this.#save();
    return feed;
  }

  updateFeed(id, patch = {}) {
    const feed = this.state.feeds.find((f) => f.id === id);
    if (!feed) return null;
    if (typeof patch.name === "string" && patch.name.trim()) feed.name = patch.name.trim().slice(0, 80);
    if (typeof patch.enabled === "boolean") feed.enabled = patch.enabled;
    this.#save();
    return feed;
  }

  deleteFeed(id) {
    const before = this.state.feeds.length;
    this.state.feeds = this.state.feeds.filter((f) => f.id !== id);
    if (this.state.feeds.length === before) return false;
    this.#save();
    return true;
  }

  // ---------- aprovações, regras e auditoria ----------

  addAudit(actor, action, target = "", detail = "") {
    const entry = {
      id: newId("aud"),
      ts: new Date().toISOString(),
      actor: String(actor || "sistema").slice(0, 40),
      action: String(action || "").slice(0, 80),
      target: String(target || "").slice(0, 160),
      detail: String(detail || "").slice(0, 240)
    };
    this.state.audit.unshift(entry);
    this.#save();
    return entry;
  }

  addRule({ kind, pattern = "", decision }) {
    if (!APPROVAL_KINDS.includes(kind) && kind !== "*") return null;
    if (!RULE_DECISIONS.includes(decision)) return null;
    const rule = {
      id: newId("rule"),
      kind,
      pattern: String(pattern || "").trim().slice(0, 120),
      decision,
      createdAt: new Date().toISOString()
    };
    this.state.rules.unshift(rule);
    this.#save();
    return rule;
  }

  deleteRule(id) {
    const before = this.state.rules.length;
    this.state.rules = this.state.rules.filter((rule) => rule.id !== id);
    if (this.state.rules.length === before) return false;
    this.#save();
    return true;
  }

  findRule(kind, payload) {
    const target = actionTarget(kind, payload);
    for (const rule of this.state.rules) {
      if (rule.kind !== kind && rule.kind !== "*") continue;
      if (patternMatches(rule.pattern, target)) return rule;
    }
    return null;
  }

  addApproval({ kind, label = "", payload = {}, status = "pendente", ruleId = null, note = "" } = {}) {
    if (!APPROVAL_KINDS.includes(kind)) return null;
    const now = new Date().toISOString();
    const approval = {
      id: newId("apr"),
      kind,
      label: String(label || "").slice(0, 160),
      payload: payload && typeof payload === "object" ? payload : {},
      target: actionTarget(kind, payload),
      status: [
        "pendente",
        "aprovada",
        "negada",
        "auto_aprovada",
        "auto_negada",
        "expirada"
      ].includes(status) ? status : "pendente",
      ruleId: ruleId || null,
      note: String(note || "").slice(0, 240),
      createdAt: now,
      decidedAt: status === "pendente" ? null : now
    };
    this.state.approvals.unshift(approval);
    this.#save();
    return approval;
  }

  updateApproval(id, patch = {}) {
    const approval = this.state.approvals.find((item) => item.id === id);
    if (!approval) return null;
    if (
      typeof patch.status === "string" &&
      ["pendente", "aprovada", "negada", "auto_aprovada", "auto_negada", "expirada"].includes(patch.status)
    ) {
      approval.status = patch.status;
      approval.decidedAt = patch.status === "pendente" ? null : new Date().toISOString();
    }
    if (typeof patch.ruleId === "string") approval.ruleId = patch.ruleId;
    if (typeof patch.note === "string") approval.note = patch.note.slice(0, 240);
    this.#save();
    return approval;
  }

  // ---------- bancos de memória importados ----------
  // Um banco é um arquivo de texto lido explicitamente pelo usuário, dentro da pasta de dados.
  // A fonte atribuída é o caminho do arquivo; rótulos internos (como "derived") não conferem confiança.

  addMemoryBank({ name, path: bankPath } = {}) {
    const resolved = resolveBankPath(this.dataDir, bankPath);
    if (!resolved) return null;
    const clean = cleanBankPath(bankPath);
    if (this.state.memoryBanks.some((bank) => bank.path === clean)) return null;
    let content;
    try {
      content = readBankFile(resolved).content;
    } catch {
      return null;
    }
    const bank = {
      id: newId("bank"),
      name: typeof name === "string" && name.trim() ? name.trim().slice(0, 80) : path.basename(clean),
      path: clean,
      source: `bank:${clean}`,
      importedAt: new Date().toISOString(),
      bytes: Math.max(0, Buffer.byteLength(String(content), "utf8")),
      content: String(content).slice(0, BANK_CONTENT_CAP)
    };
    this.state.memoryBanks.unshift(bank);
    this.#save();
    return bank;
  }

  listMemoryBanks() {
    return this.state.memoryBanks.map((bank) => ({
      id: bank.id,
      name: bank.name,
      path: bank.path,
      source: bank.source,
      bytes: bank.bytes,
      importedAt: bank.importedAt
    }));
  }

  getMemoryBank(id) {
    return this.state.memoryBanks.find((bank) => bank.id === id) || null;
  }

  getMemoryBankContent(id) {
    const bank = this.getMemoryBank(id);
    if (!bank) return null;
    return {
      id: bank.id,
      name: bank.name,
      path: bank.path,
      source: bank.source,
      bytes: bank.bytes,
      importedAt: bank.importedAt,
      content: bank.content
    };
  }

  deleteMemoryBank(id) {
    const before = this.state.memoryBanks.length;
    this.state.memoryBanks = this.state.memoryBanks.filter((bank) => bank.id !== id);
    if (this.state.memoryBanks.length === before) return false;
    this.#save();
    return true;
  }

  // Marca aprovações pendentes antigas como expiradas quando o usuário está ausente.
  // idleMs é o tempo desde a última presença; só expira quando ambos os tetos se esgotam.
  expireStaleApprovals(maxAgeMs, { idleMs = 0 } = {}) {
    const now = Date.now();
    const unattended = idleMs > maxAgeMs;
    let expired = 0;
    for (const approval of this.state.approvals) {
      if (approval.status !== "pendente") continue;
      if (!unattended) continue;
      const created = new Date(approval.createdAt).getTime();
      if (!Number.isFinite(created) || now - created <= maxAgeMs) continue;
      approval.status = "expirada";
      approval.decidedAt = new Date().toISOString();
      approval.note = (approval.note ? approval.note + " " : "") + "expirou sem presença do usuario";
      expired += 1;
    }
    if (expired) this.#save();
    return expired;
  }

  // ---------- perguntas ----------

  addQuestion({ text, options = [], allowFreeText = false, conversationId = "" } = {}) {
    const clean = String(text || "").trim().slice(0, 500);
    if (!clean) return null;
    const list = [];
    for (const raw of Array.isArray(options) ? options : []) {
      const label = typeof raw === "string" ? raw : raw && typeof raw.label === "string" ? raw.label : "";
      const trimmed = String(label || "").trim().slice(0, 120);
      if (!trimmed) continue;
      if (list.some((opt) => opt.label === trimmed)) continue;
      list.push({ id: `opt_${list.length + 1}`, label: trimmed });
      if (list.length >= 8) break;
    }
    const question = {
      id: newId("q"),
      text: clean,
      options: list,
      allowFreeText: Boolean(allowFreeText),
      status: "aberta",
      answer: null,
      conversationId: this.getConversation(conversationId) ? conversationId : "main",
      createdAt: new Date().toISOString(),
      answeredAt: null
    };
    this.state.questions.unshift(question);
    this.#save();
    return question;
  }

  answerQuestion(id, { choice = null, text = "" } = {}) {
    const question = this.state.questions.find((item) => item.id === id);
    if (!question || question.status !== "aberta") return null;
    const chosen = choice === null || choice === undefined ? null : String(choice).trim();
    if (chosen !== null && question.options.length && !question.options.some((opt) => opt.id === chosen)) {
      return null;
    }
    const freeText = String(text || "").trim().slice(0, 2000);
    if (!chosen && !freeText) return null;
    question.status = "respondida";
    question.answer = { choice: chosen, text: freeText };
    question.answeredAt = new Date().toISOString();
    this.#save();
    return question;
  }

  cancelQuestion(id) {
    const question = this.state.questions.find((item) => item.id === id);
    if (!question || question.status !== "aberta") return null;
    question.status = "cancelada";
    question.answeredAt = new Date().toISOString();
    this.#save();
    return question;
  }

  // ---------- artefatos ----------

  addArtifact({ title, kind, content = "", files, entry = "", language = "", conversationId = "" } = {}) {
    const normalized = normalizeArtifactFiles(files);
    const list = normalized.files;
    const inferredKind = kind || (list.some((file) => /\.html?$/i.test(file.path)) ? "site" : list.length ? "codigo" : "nota");
    const finalKind = ARTIFACT_KINDS.includes(inferredKind) ? inferredKind : "nota";
    let text = typeof content === "string" ? content : "";
    let storedFiles = list;
    if (!storedFiles.length && text) {
      const fallbackName = finalKind === "site" ? "index.html" : finalKind === "codigo" ? "index.txt" : "index.md";
      storedFiles = [{ path: fallbackName, content: text.slice(0, ARTIFACT_FILE_CAP) }];
    }
    const entryPath = storedFiles.some((file) => file.path === entry)
      ? entry
      : defaultArtifactEntry(finalKind, storedFiles);
    if (!text && storedFiles.length) {
      const entryFile = storedFiles.find((file) => file.path === entryPath) || storedFiles[0];
      text = entryFile.content.slice(0, ARTIFACT_CONTENT_CAP);
    } else {
      text = text.slice(0, ARTIFACT_CONTENT_CAP);
    }
    const now = new Date().toISOString();
    const artifact = {
      id: newId("art"),
      title: String(title || "Artefato").trim().slice(0, 120) || "Artefato",
      kind: finalKind,
      content: text,
      files: storedFiles,
      entry: entryPath,
      language: typeof language === "string" ? language.trim().slice(0, 20) : "",
      conversationId: typeof conversationId === "string" ? conversationId.slice(0, 60) : "",
      createdAt: now,
      updatedAt: now
    };
    this.state.artifacts.unshift(artifact);
    this.#save();
    return artifact;
  }

  getArtifact(id) {
    return this.state.artifacts.find((item) => item.id === id) || null;
  }

  updateArtifact(id, patch = {}) {
    const current = this.getArtifact(id);
    if (!current) return null;
    const next = {
      ...current,
      files: Array.isArray(current.files) ? current.files.map((file) => ({ path: file.path, content: file.content })) : []
    };
    if (typeof patch.title === "string" && patch.title.trim()) next.title = patch.title.trim().slice(0, 120);
    if (typeof patch.kind === "string" && ARTIFACT_KINDS.includes(patch.kind)) next.kind = patch.kind;
    if (Array.isArray(patch.files)) {
      const clean = normalizeArtifactFiles(patch.files);
      if (clean.error) return null;
      next.files = clean.files;
      next.entry = next.files.some((file) => file.path === patch.entry) ? patch.entry : defaultArtifactEntry(next.kind, next.files);
      if (typeof patch.content !== "string") {
        const entryFile = next.files.find((file) => file.path === next.entry) || next.files[0];
        next.content = entryFile ? entryFile.content.slice(0, ARTIFACT_CONTENT_CAP) : "";
      }
    } else if (typeof patch.entry === "string" && next.files.some((file) => file.path === patch.entry)) {
      next.entry = patch.entry;
    }
    if (typeof patch.content === "string") next.content = patch.content.slice(0, ARTIFACT_CONTENT_CAP);
    if (typeof patch.language === "string") next.language = patch.language.trim().slice(0, 20);
    if (!next.files.length && next.content) {
      const fallbackName = next.kind === "site" ? "index.html" : next.kind === "codigo" ? "index.txt" : "index.md";
      next.files = [{ path: fallbackName, content: next.content }];
      if (!next.entry) next.entry = fallbackName;
    }
    next.updatedAt = new Date().toISOString();
    const index = this.state.artifacts.findIndex((item) => item.id === id);
    this.state.artifacts[index] = next;
    this.#save();
    return next;
  }

  deleteArtifact(id) {
    const before = this.state.artifacts.length;
    this.state.artifacts = this.state.artifacts.filter((item) => item.id !== id);
    if (this.state.artifacts.length === before) return false;
    this.#save();
    return true;
  }

  // ---------- pesquisa de fundo ----------

  addResearch({ query, conversationId = "main" } = {}) {
    const job = {
      id: newId("res"),
      query: String(query || "").trim().slice(0, 200),
      status: "rodando",
      summary: "",
      items: [],
      sources: [],
      pages: [],
      queries: [],
      error: "",
      artifactId: "",
      messageId: "",
      conversationId: this.getConversation(conversationId) ? conversationId : "main",
      createdAt: new Date().toISOString(),
      doneAt: null
    };
    this.state.research.unshift(job);
    this.#save();
    return job;
  }

  updateResearch(id, patch = {}) {
    const job = this.state.research.find((item) => item.id === id);
    if (!job) return null;
    for (const key of ["status", "summary", "error", "artifactId", "messageId"]) {
      if (typeof patch[key] === "string") job[key] = patch[key];
    }
    for (const key of ["items", "sources", "pages", "queries"]) {
      if (Array.isArray(patch[key])) job[key] = patch[key];
    }
    if (patch.status && patch.status !== "rodando") job.doneAt = new Date().toISOString();
    this.#save();
    return job;
  }

  deleteResearch(id) {
    const before = this.state.research.length;
    this.state.research = this.state.research.filter((item) => item.id !== id);
    if (this.state.research.length === before) return false;
    this.#save();
    return true;
  }

  // ---------- rotinas ----------

  addRoutine({ title, instruction = "", at = "09:00", days = [], enabled = true, trigger = null } = {}) {
    const routine = normalizeRoutine({ title, instruction, at, days, enabled, trigger });
    if (!routine) return null;
    routine.id = newId("routine");
    this.state.routines.unshift(routine);
    this.#save();
    return routine;
  }

  updateRoutine(id, patch = {}) {
    const routine = this.state.routines.find((item) => item.id === id);
    if (!routine) return null;
    if (typeof patch.title === "string" && patch.title.trim()) routine.title = patch.title.trim().slice(0, 80);
    if (typeof patch.instruction === "string") routine.instruction = patch.instruction.trim().slice(0, 2000);
    if (typeof patch.at === "string") routine.at = normalizeClock(patch.at);
    if (Array.isArray(patch.days)) {
      routine.days = [...new Set(patch.days.map((d) => Math.floor(Number(d))).filter((d) => d >= 0 && d <= 6))].sort((a, b) => a - b);
    }
    if (typeof patch.enabled === "boolean") routine.enabled = patch.enabled;
    if (patch.trigger !== undefined) {
      const trigger = normalizeRoutineTrigger(patch.trigger);
      if (trigger) routine.trigger = trigger;
      else delete routine.trigger;
    }
    this.#save();
    return routine;
  }

  deleteRoutine(id) {
    const before = this.state.routines.length;
    this.state.routines = this.state.routines.filter((item) => item.id !== id);
    if (this.state.routines.length === before) return false;
    this.#save();
    return true;
  }

  markRoutineRun(id, dateKey) {
    const routine = this.state.routines.find((item) => item.id === id);
    if (!routine) return null;
    routine.lastRunDate = dateKey;
    this.#save();
    return routine;
  }

  // Registra o estado de um change-watch (fingerprint e horário de execução).
  noteRoutineWatch(id, fingerprint, runAt) {
    const routine = this.state.routines.find((item) => item.id === id);
    if (!routine) return null;
    routine.lastWatchFingerprint = fingerprint;
    if (runAt) routine.lastWatchRunAt = runAt;
    this.#save();
    return routine;
  }

  // ---------- especialistas ----------

  getExpert(id) {
    return this.state.experts.find((expert) => expert.id === id) || null;
  }

  addExpert({ name, instructions = "" } = {}) {
    const expert = normalizeExpert({ name, instructions });
    if (!expert) return null;
    expert.id = newId("exp");
    this.state.experts.unshift(expert);
    this.#save();
    return expert;
  }

  updateExpert(id, patch = {}) {
    const expert = this.state.experts.find((item) => item.id === id);
    if (!expert) return null;
    if (typeof patch.name === "string" && patch.name.trim()) expert.name = patch.name.trim().slice(0, 40);
    if (typeof patch.instructions === "string") expert.instructions = patch.instructions.trim().slice(0, 1000);
    this.#save();
    return expert;
  }

  deleteExpert(id) {
    if (id === "exp_geral") return false;
    const before = this.state.experts.length;
    this.state.experts = this.state.experts.filter((item) => item.id !== id);
    if (this.state.experts.length === before) return false;
    for (const conv of this.state.conversations) {
      if (conv.expertId === id) conv.expertId = "exp_geral";
    }
    this.#save();
    return true;
  }

  // ---------- notificações ----------

  addNotification({ kind = "aviso", title = "", text = "", link = "" } = {}) {
    const entry = {
      id: newId("ntf"),
      kind: String(kind || "aviso").slice(0, 40),
      title: String(title || "").slice(0, 160),
      text: String(text || "").slice(0, 400),
      link: String(link || "").slice(0, 200),
      ts: new Date().toISOString(),
      read: false
    };
    this.state.notifications.push(entry);
    this.#save();
    return entry;
  }

  markNotificationRead(id) {
    if (!id || id === "all") {
      for (const n of this.state.notifications) n.read = true;
      this.#save();
      return { ok: true, all: true };
    }
    const entry = this.state.notifications.find((n) => n.id === id);
    if (!entry) return null;
    entry.read = true;
    this.#save();
    return entry;
  }

  clearNotifications() {
    this.state.notifications = [];
    this.#save();
    return { ok: true };
  }

  // ---------- uso e orçamento ----------

  recordUsage(entry = {}) {
    const now = new Date();
    const dayKey = localDateKey(now);
    const record = {
      id: newId("use"),
      ts: now.toISOString(),
      role: String(entry.role || "chat").slice(0, 40),
      provider: String(entry.provider || "").slice(0, 80),
      model: String(entry.model || "").slice(0, 160),
      ok: entry.ok !== false,
      tokensIn: Math.max(0, Math.round(Number(entry.tokensIn) || 0)),
      tokensOut: Math.max(0, Math.round(Number(entry.tokensOut) || 0)),
      costUsd: Math.max(0, Number(entry.costUsd) || 0),
      note: String(entry.note || "").slice(0, 120)
    };
    this.state.usage.push(record);
    let day = this.state.meta.usage;
    if (!day || day.date !== dayKey) day = { date: dayKey, calls: 0, tokensIn: 0, tokensOut: 0, costUsd: 0 };
    day.calls += 1;
    day.tokensIn += record.tokensIn;
    day.tokensOut += record.tokensOut;
    day.costUsd = Number((day.costUsd + record.costUsd).toFixed(6));
    this.state.meta.usage = day;
    this.#save();
    return record;
  }

  todayUsage(date = new Date()) {
    const dayKey = localDateKey(date);
    const usage = this.state.meta.usage;
    if (!usage || usage.date !== dayKey) return { date: dayKey, calls: 0, tokensIn: 0, tokensOut: 0, costUsd: 0 };
    return usage;
  }

  markBriefRun(dateKey) {
    this.state.meta.lastBriefDate = dateKey;
    this.#save();
  }

  interruptionsToday(dateKey) {
    const data = this.state.meta.interruptions;
    return data && data.date === dateKey ? Number(data.count) || 0 : 0;
  }

  noteInterruption(dateKey) {
    let data = this.state.meta.interruptions;
    if (!data || data.date !== dateKey) data = { date: dateKey, count: 0 };
    data.count += 1;
    this.state.meta.interruptions = data;
    this.#save();
    return data.count;
  }

  snapshot() {
    return JSON.parse(JSON.stringify(this.state));
  }
}
