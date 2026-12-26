// Regras de validade e politica das acoes que o bot pode propor.
// A execucao real fica no server.mjs, atrás da camada de aprovacao.

import { isPrivateHostname } from "./sandbox.mjs";

export const ACTION_KINDS = ["site.add", "reminder.add", "task.add", "browser.open", "browser.submit", "file.write"];

const MAX_TEXT = 400;
const MAX_CONTENT = 60000;
const MAX_FIELDS = 20;

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function cleanText(value, max = MAX_TEXT) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function parseHttpUrl(value) {
  let raw = cleanText(value, 2000);
  if (!raw) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(raw)) raw = "https://" + raw;
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (!url.hostname) return null;
    url.hash = "";
    return url.href;
  } catch {
    return null;
  }
}

function safeRelativePath(value) {
  const raw = cleanText(value, 400).replace(/\\/g, "/");
  if (!raw) return null;
  if (raw.startsWith("/") || /^[a-z]:/i.test(raw)) return null;
  const parts = raw.split("/").filter((part) => part && part !== ".");
  if (parts.some((part) => part === "..")) return null;
  return parts.join("/");
}

function normalizeFields(raw) {
  if (raw === undefined || raw === null) return {};
  if (!isPlainObject(raw)) return null;
  const out = {};
  let count = 0;
  for (const [key, value] of Object.entries(raw)) {
    if (count >= MAX_FIELDS) break;
    const name = cleanText(key, 80);
    if (!name) continue;
    out[name] = String(value ?? "").trim().slice(0, 2000);
    count += 1;
  }
  return out;
}

function insideRoots(path, roots) {
  if (!Array.isArray(roots) || roots.length === 0) return true;
  return roots.some((root) => {
    const cleanRoot = String(root || "").replace(/\\/g, "/").replace(/^\/+/, "").replace(/\/+$/, "");
    if (!cleanRoot) return false;
    return path === cleanRoot || path.startsWith(cleanRoot + "/");
  });
}

export function normalizeAction(kind, payload = {}) {
  const p = isPlainObject(payload) ? payload : {};
  if (kind === "site.add") {
    const out = { url: parseHttpUrl(p.url) || "", name: cleanText(p.name, 80) };
    const purpose = cleanText(p.purpose, 160);
    if (purpose) out.purpose = purpose;
    return out;
  }
  if (kind === "reminder.add") {
    const out = { text: cleanText(p.text) };
    const at = cleanText(p.at, 40);
    if (at) out.at = at;
    return out;
  }
  if (kind === "task.add") {
    return { text: cleanText(p.text) };
  }
  if (kind === "browser.open") {
    return { url: parseHttpUrl(p.url) || "" };
  }
  if (kind === "browser.submit") {
    const fields = normalizeFields(p.fields);
    return {
      url: parseHttpUrl(p.url) || "",
      selector: cleanText(p.selector, 400),
      fields: fields === null ? null : fields
    };
  }
  if (kind === "file.write") {
    return {
      path: safeRelativePath(p.path) || "",
      content: typeof p.content === "string" ? p.content.slice(0, MAX_CONTENT) : "",
      append: p.append === true
    };
  }
  return null;
}

export function validateAction(kind, payload = {}) {
  if (!ACTION_KINDS.includes(kind)) return { ok: false, error: "tipo de ação inválido" };
  const data = normalizeAction(kind, payload);
  if (kind === "site.add") {
    if (!data.url) return { ok: false, error: "url http ou https obrigatória" };
    return { ok: true };
  }
  if (kind === "reminder.add" || kind === "task.add") {
    if (!data.text) return { ok: false, error: "texto obrigatório" };
    return { ok: true };
  }
  if (kind === "browser.open") {
    if (!data.url) return { ok: false, error: "url http ou https obrigatória" };
    return { ok: true };
  }
  if (kind === "browser.submit") {
    if (!data.url) return { ok: false, error: "url http ou https obrigatória" };
    if (data.fields === null) return { ok: false, error: "campos inválidos" };
    const hasFields = Object.keys(data.fields).length > 0;
    if (!hasFields && !data.selector) return { ok: false, error: "seletor ou campos obrigatórios" };
    return { ok: true };
  }
  if (kind === "file.write") {
    if (!data.path) return { ok: false, error: "caminho relativo obrigatório" };
    const roots = isPlainObject(payload) && Array.isArray(payload.roots) ? payload.roots : [];
    if (!insideRoots(data.path, roots)) return { ok: false, error: "caminho fora das raízes permitidas" };
    return { ok: true };
  }
  return { ok: false, error: "tipo de ação desconhecido" };
}

export function actionTarget(kind, payload = {}) {
  const data = normalizeAction(kind, payload);
  if (!data) return "";
  if (kind === "site.add" || kind === "browser.open" || kind === "browser.submit") {
    if (data.url) {
      try {
        return new URL(data.url).hostname.toLowerCase();
      } catch {
        return "";
      }
    }
    return data.selector || "";
  }
  if (kind === "file.write") return data.path;
  if (kind === "reminder.add" || kind === "task.add") return data.text;
  return "";
}

function isPrivateUrl(value) {
  try {
    const url = new URL(value);
    return isPrivateHostname(url.hostname);
  } catch {
    return true;
  }
}

function resolveFileMode(sandbox) {
  const caps = isPlainObject(sandbox) ? sandbox.capabilities : null;
  const capMode = isPlainObject(caps) && isPlainObject(caps.fileWrite) ? caps.fileWrite.mode : "";
  const flat = isPlainObject(sandbox) && typeof sandbox.fileWrite === "string" ? sandbox.fileWrite : "";
  const mode = [flat, capMode].find((value) => ["off", "memory-only", "workspace", "unbounded"].includes(value));
  return {
    mode: mode || "memory-only",
    roots: isPlainObject(caps) && isPlainObject(caps.fileWrite) && Array.isArray(caps.fileWrite.roots) ? caps.fileWrite.roots : []
  };
}

// "allow" executa sem perguntar, "ask" vira aprovacao pendente, "deny" recusa na hora.
export function actionPolicy(kind, payload = {}, { sandbox = {}, config = {} } = {}) {
  if (!validateAction(kind, payload).ok) return "deny";
  const data = normalizeAction(kind, payload);
  const allowPrivateHosts = isPlainObject(sandbox) && sandbox.allowPrivateHosts === true;
  if (kind === "browser.open" || kind === "browser.submit") {
    if (!isPlainObject(sandbox) || sandbox.browser !== true) return "deny";
    if (!allowPrivateHosts && isPrivateUrl(data.url)) return "deny";
    return "ask";
  }
  if (kind === "file.write") {
    const { mode, roots } = resolveFileMode(sandbox);
    if (mode === "off") return "deny";
    if (mode === "unbounded") return "allow";
    if (mode === "workspace") {
      if (roots.length === 0) return "ask";
      return insideRoots(data.path, roots) ? "allow" : "deny";
    }
    return "ask";
  }
  return "ask";
}
