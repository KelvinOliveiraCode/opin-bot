import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const CHAT_CAP = 400;
const ACTIVITY_CAP = 250;
const TITLE_CAP = 60;

function makeConversation(id, title, parallel) {
  const now = new Date().toISOString();
  return { id, title, parallel, createdAt: now, updatedAt: now, messages: [] };
}

const EMPTY = () => ({
  conversations: [makeConversation("main", "Conversa principal", false)],
  goals: [],
  ideas: [],
  reminders: [],
  sites: [],
  news: { updatedAt: null, items: [], queries: [] },
  activity: [],
  meta: { lastNewsDate: null, memoryUpdatedAt: null }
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

function normalizeMessage(m) {
  if (!m || typeof m !== "object") return null;
  const text = typeof m.text === "string" ? m.text : "";
  const role = m.role === "user" ? "user" : "assistant";
  return {
    id: typeof m.id === "string" && m.id ? m.id : newId("msg"),
    role,
    text,
    ts: typeof m.ts === "string" ? m.ts : new Date().toISOString()
  };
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
    if (legacy.length) {
      main.createdAt = legacy[0].ts;
      main.updatedAt = legacy[legacy.length - 1].ts;
    }
    list.unshift(main);
  }
  return list;
}

export class Store {
  constructor(dataDir, memoryDir) {
    this.dataDir = dataDir;
    this.memoryDir = memoryDir;
    this.file = path.join(dataDir, "state.json");
    this.memoryMainPath = path.join(memoryDir, "memory.md");
    this.memoryTempPath = path.join(memoryDir, "memorytemp.md");
    fs.mkdirSync(dataDir, { recursive: true });
    fs.mkdirSync(memoryDir, { recursive: true });
    this.state = this.#load();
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
      state.conversations = normalizeConversations(raw);
      state.sites = cleanSites(raw.sites);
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
    this.state.activity = this.state.activity.slice(-ACTIVITY_CAP);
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

  writeMemory({ main, temp } = {}) {
    if (typeof main === "string") this.#writeMemory(this.memoryMainPath, main);
    if (typeof temp === "string") this.#writeMemory(this.memoryTempPath, temp);
    return this.readMemory();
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

  addMessage(conversationId, role, text) {
    const conv = this.getConversation(conversationId);
    if (!conv) return null;
    const entry = {
      id: newId("msg"),
      role: role === "user" ? "user" : "assistant",
      text: String(text || ""),
      ts: new Date().toISOString()
    };
    conv.messages.push(entry);
    conv.updatedAt = entry.ts;
    this.#save();
    return entry;
  }

  addChat(role, text) {
    return this.addMessage("main", role, text);
  }

  markMemoryUpdated(ts = new Date().toISOString()) {
    this.state.meta.memoryUpdatedAt = ts;
    this.#save();
  }

  // ---------- metas, ideias, lembretes, notícias ----------

  addGoal({ title, detail = "" }) {
    const goal = { id: newId("goal"), title: String(title || "").trim(), detail: String(detail || "").trim(), progress: 0, status: "ativa", createdAt: new Date().toISOString() };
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

  addIdea(text) {
    const idea = { id: newId("idea"), text: String(text || "").trim(), status: "nova", createdAt: new Date().toISOString() };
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

  addReminder({ text, at }) {
    const reminder = { id: newId("rem"), text: String(text || "").trim(), at: String(at || ""), done: false, createdAt: new Date().toISOString() };
    this.state.reminders.unshift(reminder);
    this.#save();
    return reminder;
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

  setNews(items, queries = []) {
    this.state.news = { updatedAt: new Date().toISOString(), items, queries };
    this.#save();
    return this.state.news;
  }

  markNewsRun(dateKey) {
    this.state.meta.lastNewsDate = dateKey;
    this.#save();
  }

  snapshot() {
    return JSON.parse(JSON.stringify(this.state));
  }
}
