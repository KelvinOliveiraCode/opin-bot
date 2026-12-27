// Pesquisa web do OPIN BOT: coleta itens por um coletor externo e enriquece com trechos das páginas.

import { effectiveSandbox, normalizeSafeUrl, safeFetchText } from "./sandbox.mjs";
import { extractPageMeta } from "./news.mjs";

const MAX_QUERY = 200;
const MAX_TITLE = 200;
const MAX_SOURCE = 80;
const MAX_SUMMARY = 320;
const MAX_EXCERPT = 400;
const DIGEST_SUMMARY_LIMIT = 200;

const BASIC_ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  "#39": "'",
  "#x27": "'",
};

function crop(text, limit) {
  return text.trim().slice(0, limit);
}

function pad2(value) {
  return String(value).padStart(2, "0");
}

function formatLocalStamp(value) {
  if (value === undefined || value === null || value === "") return "";
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return (
    pad2(date.getDate()) +
    "/" +
    pad2(date.getMonth() + 1) +
    "/" +
    date.getFullYear() +
    " " +
    pad2(date.getHours()) +
    ":" +
    pad2(date.getMinutes())
  );
}

function positiveInt(value, fallback) {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return fallback;
  return Math.max(1, Math.floor(value));
}

function nonNegativeInt(value, fallback) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return fallback;
  return Math.floor(value);
}

function shortError(value) {
  if (typeof value === "string" && value.trim() !== "") return value.trim().slice(0, 160);
  return "Falha ao buscar página";
}

function cleanHtml(input) {
  if (typeof input !== "string" || input.length === 0) return "";
  let out = input.replace(/<!--[\s\S]*?-->/g, " ");
  // O trecho pode vir cortado no meio de um bloco, então o fechamento é opcional.
  out = out.replace(/<(script|style)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, " ");
  out = out.replace(/<[^>]*>/g, " ");
  out = out.replace(/&(amp|lt|gt|quot|apos|nbsp|#39|#x27);/gi, (match, name) => {
    const decoded = BASIC_ENTITIES[name.toLowerCase()];
    return decoded === undefined ? match : decoded;
  });
  return out.replace(/\s+/g, " ").trim();
}

function pageHost(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return typeof url === "string" ? url : "";
  }
}

export function buildResearchDigest({ query, items = [], sources = [], pages = [], fetchedAt } = {}) {
  const q = typeof query === "string" ? query.trim() : "";
  const title = "Pesquisa: " + q;
  const lines = [title];

  const sourceList = Array.isArray(sources) ? sources : [];
  const sourceNames = sourceList
    .map((entry) => (entry && typeof entry.name === "string" ? entry.name.trim() : ""))
    .filter((name) => name !== "");
  lines.push(sourceNames.length > 0 ? "Fontes consultadas: " + sourceNames.join(", ") : "Sem fontes registradas");

  const stamp = formatLocalStamp(fetchedAt);
  if (stamp !== "") lines.push("Horário: " + stamp);

  const itemList = Array.isArray(items) ? items : [];
  if (itemList.length === 0) {
    lines.push("Nenhum resultado encontrado.");
  } else {
    itemList.forEach((item, index) => {
      const itemTitle = item && typeof item.title === "string" ? item.title.trim() : "";
      const itemSource = item && typeof item.source === "string" ? item.source.trim() : "";
      lines.push(index + 1 + ". " + itemTitle + (itemSource === "" ? "" : " (" + itemSource + ")"));
      const itemSummary = item && typeof item.summary === "string" ? item.summary.trim() : "";
      if (itemSummary !== "") lines.push("   " + itemSummary.slice(0, DIGEST_SUMMARY_LIMIT));
    });
  }

  const pageList = Array.isArray(pages) ? pages : [];
  for (const page of pageList) {
    if (!page || page.ok !== true) continue;
    const excerpt = typeof page.excerpt === "string" ? page.excerpt.replace(/\s+/g, " ").trim() : "";
    if (excerpt === "") continue;
    lines.push("Trecho de " + pageHost(page.url) + ": " + excerpt);
  }

  return { title, lines, summary: lines.join("\n") };
}

function queryTokens(query) {
  return String(query || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 2);
}

// Sites cadastrados pelo usuário entram como fonte consultada em toda pesquisa.
// A página só vira item quando o texto ou o título casam com algum termo da consulta.
async function collectFromSites({ sites, query, limits, fetchImpl, userAgent }) {
  const list = Array.isArray(sites)
    ? sites.filter((site) => site && typeof site.url === "string" && site.url.trim() !== "").slice(0, 12)
    : [];
  const tokens = queryTokens(query);
  const sources = [];
  const pages = [];
  const items = [];
  for (const site of list) {
    const safeUrl = normalizeSafeUrl(site.url, { allowPrivateHosts: false });
    if (!safeUrl) continue;
    const sourceName = (typeof site.name === "string" && site.name.trim()) || pageHost(safeUrl);
    const fetched = await safeFetchText(safeUrl, {
      timeoutMs: limits.timeoutMs,
      maxBytes: limits.maxFetchBytes,
      allowPrivateHosts: false,
      fetchImpl,
      userAgent,
    });
    if (!fetched.ok) {
      pages.push({ url: safeUrl, ok: false, excerpt: "", error: shortError(fetched.error), source: "site" });
      continue;
    }
    const meta = extractPageMeta(fetched.text, safeUrl);
    const text = cleanHtml(fetched.text);
    const excerpt = (meta.description || text).slice(0, MAX_EXCERPT).trim();
    sources.push({ url: safeUrl, name: sourceName });
    pages.push({ url: safeUrl, ok: true, excerpt, error: null, source: "site" });
    const haystack = `${meta.title || ""} ${text}`.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const relevant = tokens.length > 0 && tokens.some((token) => haystack.includes(token));
    if (relevant) {
      items.push({
        title: crop(meta.title || sourceName, MAX_TITLE),
        url: safeUrl,
        source: crop(sourceName, MAX_SOURCE),
        summary: crop(meta.description || text, MAX_SUMMARY),
      });
    }
  }
  return { sources, pages, items };
}

export async function runResearch({
  query,
  collector,
  sandbox = {},
  fetchImpl = globalThis.fetch,
  maxItems = 10,
  maxPages = 2,
  userAgent,
  sites = [],
} = {}) {
  if (typeof query !== "string" || query.trim() === "") {
    throw new Error("Consulta de pesquisa vazia");
  }
  const q = query.trim().slice(0, MAX_QUERY).trim();
  const itemLimit = nonNegativeInt(maxItems, 10);
  const pageLimit = nonNegativeInt(maxPages, 2);
  const collectorLimit = Math.max(3, Math.min(30, itemLimit));

  let collected = null;
  if (typeof collector === "function") {
    try {
      const raw = await collector({ prompt: q, interests: "", limit: collectorLimit });
      if (raw && typeof raw === "object" && !Array.isArray(raw)) collected = raw;
    } catch {
      collected = null;
    }
  }
  const base = collected || {};

  const queries = Array.isArray(base.queries)
    ? base.queries.filter((entry) => typeof entry === "string" && entry.trim() !== "")
    : [];
  if (queries.length === 0) queries.push(q);

  const sources = Array.isArray(base.sources)
    ? base.sources.filter(
        (entry) =>
          entry &&
          typeof entry === "object" &&
          typeof entry.url === "string" &&
          entry.url.trim() !== "",
      )
    : [];

  const items = [];
  const rawItems = Array.isArray(base.items) ? base.items : [];
  for (const raw of rawItems) {
    if (items.length >= itemLimit) break;
    if (!raw || typeof raw !== "object") continue;
    if (typeof raw.title !== "string" || raw.title.trim() === "") continue;
    // allowPrivateHosts só aqui para validar o formato http ou https; o bloqueio de host fica na busca.
    const safeUrl = normalizeSafeUrl(typeof raw.url === "string" ? raw.url : "", { allowPrivateHosts: true });
    if (!safeUrl) continue;
    const item = { title: crop(raw.title, MAX_TITLE), url: safeUrl };
    if (typeof raw.source === "string" && raw.source.trim() !== "") item.source = crop(raw.source, MAX_SOURCE);
    if (typeof raw.summary === "string" && raw.summary.trim() !== "") item.summary = crop(raw.summary, MAX_SUMMARY);
    if (typeof raw.publishedAt === "string" && raw.publishedAt.trim() !== "") {
      item.publishedAt = raw.publishedAt.trim();
    }
    items.push(item);
  }

  const pages = [];
  const limits = effectiveSandbox(sandbox);
  if (limits.researchEnabled && typeof fetchImpl === "function" && pageLimit > 0) {
    for (const item of items.slice(0, pageLimit)) {
      const page = await safeFetchText(item.url, {
        timeoutMs: limits.timeoutMs,
        maxBytes: limits.maxFetchBytes,
        allowPrivateHosts: false,
        fetchImpl,
        userAgent,
      });
      if (page.ok) {
        const excerpt = cleanHtml(page.text).slice(0, MAX_EXCERPT).trim();
        pages.push({ url: item.url, ok: true, excerpt, error: null });
      } else {
        pages.push({ url: item.url, ok: false, excerpt: "", error: shortError(page.error) });
      }
    }
  }

  if (limits.researchEnabled && typeof fetchImpl === "function" && Array.isArray(sites) && sites.length) {
    const fromSites = await collectFromSites({ sites, query: q, limits, fetchImpl, userAgent });
    for (const source of fromSites.sources) {
      if (!sources.some((existing) => existing.url === source.url)) sources.push(source);
    }
    for (const item of fromSites.items) {
      if (items.length >= itemLimit) break;
      if (!items.some((existing) => existing.url === item.url)) items.push(item);
    }
    for (const page of fromSites.pages) pages.push(page);
  }

  const fetchedAt = new Date().toISOString();
  const digest = buildResearchDigest({ query: q, items, sources, pages, fetchedAt });
  return {
    query: q,
    title: digest.title,
    lines: digest.lines,
    summary: digest.summary,
    items,
    sources,
    queries,
    pages,
    fetchedAt,
  };
}
