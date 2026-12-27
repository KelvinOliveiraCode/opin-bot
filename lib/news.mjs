// Coletor de notícias diárias do OPIN BOT.
// Busca no Google News RSS, com fallback para feeds diretos. Só módulos nativos.

import { createHash } from "node:crypto";
import { normalizeSafeUrl, safeFetchText } from "./sandbox.mjs";

const GOOGLE_NEWS = "https://news.google.com/rss/search";
const NEWS_PAGE_MAX_BYTES = 300000;
const GOOGLE_ARTICLE_MAX_BYTES = 900000;
const PAGE_TEXT_LIMIT = 320;
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const FALLBACK_FEEDS = [
  { name: "G1", url: "https://g1.globo.com/rss/g1/" },
  { name: "Hacker News", url: "https://hnrss.org/frontpage?count=20" },
];

const NAMED_ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "-",
  mdash: "-",
  hellip: "...",
  laquo: "«",
  raquo: "»",
  rsquo: "'",
  lsquo: "'",
  ldquo: '"',
  rdquo: '"',
  copy: "(c)",
  reg: "(r)",
  deg: "°",
  middot: "·",
};

export function decodeEntities(text) {
  if (typeof text !== "string" || text.length === 0) return "";
  return text.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, body) => {
    if (body[0] === "#") {
      const hex = body[1] === "x" || body[1] === "X";
      const code = parseInt(hex ? body.slice(2) : body.slice(1), hex ? 16 : 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return match;
      try {
        return String.fromCodePoint(code);
      } catch {
        return match;
      }
    }
    const named = NAMED_ENTITIES[body.toLowerCase()];
    return named === undefined ? match : named;
  });
}

export function cleanText(text) {
  if (typeof text !== "string" || text.length === 0) return "";
  let out = text.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
  for (let i = 0; i < 2; i++) {
    out = out.replace(/<[^>]*>/g, " ");
    out = decodeEntities(out);
  }
  return out.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

export function normalizeTitle(title) {
  return String(title || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function hashId(url) {
  return createHash("sha1").update(String(url || "")).digest("hex");
}

function extractTag(block, ...names) {
  for (const name of names) {
    const re = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name}>`, "i");
    const match = block.match(re);
    if (match) {
      const raw = match[1];
      const cdata = raw.match(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/);
      return cdata ? cdata[1] : raw;
    }
  }
  return "";
}

function extractLink(block) {
  const plain = block.match(/<link(?:\s[^>]*)?>([\s\S]*?)<\/link>/i);
  if (plain && cleanText(plain[1])) {
    const value = cleanText(plain[1]);
    if (/^https?:\/\//i.test(value)) return value;
  }
  const atom = block.match(/<link\b([^>]*)\/?>/i);
  if (atom) {
    const href = atom[1].match(/\bhref\s*=\s*["']([^"']+)["']/i);
    if (href) return decodeEntities(href[1]).trim();
  }
  return "";
}

function extractSourceTag(block) {
  const match = block.match(/<source(?:\s[^>]*)?>([\s\S]*?)<\/source>/i);
  return match ? cleanText(match[1]) : "";
}

function splitTitleSource(title) {
  const index = title.lastIndexOf(" - ");
  if (index > 0 && index < title.length - 3) {
    const suffix = title.slice(index + 3).trim();
    if (suffix.length > 0 && suffix.length <= 60) {
      return { title: title.slice(0, index).trim(), source: suffix };
    }
  }
  return { title, source: "" };
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

function toIsoDate(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const time = Date.parse(raw);
  if (Number.isNaN(time)) return raw;
  return new Date(time).toISOString();
}

function extractFeedImage(block) {
  const patterns = [
    /<media:content\b[^>]*\burl\s*=\s*["']([^"']+)["']/i,
    /<enclosure\b[^>]*\burl\s*=\s*["']([^"']+)["']/i,
    /<media:thumbnail\b[^>]*\burl\s*=\s*["']([^"']+)["']/i,
    /<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/i,
  ];
  for (const re of patterns) {
    const match = block.match(re);
    if (!match) continue;
    const url = decodeEntities(match[1]).trim();
    if (/^https?:\/\//i.test(url)) return url;
  }
  return "";
}

function buildItem({ title, link, pubDate, description, sourceTag, fallbackSource, image = "" }) {
  const cleanedTitle = cleanText(title);
  const url = String(link || "").trim();
  if (!cleanedTitle || !/^https?:\/\//i.test(url)) return null;

  const split = splitTitleSource(cleanedTitle);
  const source = sourceTag || split.source || fallbackSource || hostOf(url);

  let summary = cleanText(description).slice(0, 320).trim();
  if (summary) {
    const nsum = normalizeTitle(summary);
    const ntitle = normalizeTitle(cleanedTitle);
    const nsourceless = normalizeTitle(split.title || cleanedTitle);
    const nsource = normalizeTitle(source);
    const justTitle = nsum === ntitle || nsum === nsourceless;
    const titlePlusSource = nsum.startsWith(nsourceless) && nsum.slice(nsourceless.length).trim().length <= nsource.length + 3;
    if (justTitle || titlePlusSource) summary = "";
  }

  const item = {
    id: hashId(url),
    title: split.title || cleanedTitle,
    source,
    url,
    publishedAt: toIsoDate(pubDate),
    summary,
  };
  if (image) item.image = image;
  return item;
}

export function parseRss(xml, fallbackSource = "") {
  if (typeof xml !== "string" || xml.trim() === "") return [];

  const blocks = [];
  const itemRe = /<item\b[\s\S]*?<\/item>/gi;
  const entryRe = /<entry\b[\s\S]*?<\/entry>/gi;
  let match;
  while ((match = itemRe.exec(xml)) !== null) blocks.push(match[0]);
  while ((match = entryRe.exec(xml)) !== null) blocks.push(match[0]);

  const items = [];
  for (const block of blocks) {
    const item = buildItem({
      title: extractTag(block, "title"),
      link: extractLink(block),
      pubDate: extractTag(block, "pubDate", "published", "updated", "dc:date"),
      description: extractTag(block, "description", "summary", "content:encoded", "content"),
      sourceTag: extractSourceTag(block),
      fallbackSource,
      image: extractFeedImage(block),
    });
    if (item) items.push(item);
  }
  return sortItems(items);
}

export function dedupeItems(items) {
  const seen = new Set();
  const seenUrls = new Set();
  const result = [];
  for (const item of Array.isArray(items) ? items : []) {
    if (!item || !item.url) continue;
    const key = normalizeTitle(item.title);
    if (key && seen.has(key)) continue;
    if (seenUrls.has(item.url)) continue;
    if (key) seen.add(key);
    seenUrls.add(item.url);
    result.push(item);
  }
  return result;
}

function timestamp(item) {
  const time = Date.parse(item.publishedAt);
  return Number.isNaN(time) ? null : time;
}

export function sortItems(items) {
  return [...items].sort((a, b) => {
    const ta = timestamp(a);
    const tb = timestamp(b);
    if (ta === null && tb === null) return 0;
    if (ta === null) return 1;
    if (tb === null) return -1;
    return tb - ta;
  });
}

function splitInterests(interests) {
  return String(interests || "")
    .split(/[,;\n]+/)
    .map((part) => part.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

export function deriveQueries({ prompt = "", interests = "" } = {}) {
  const cleanPrompt = String(prompt || "").replace(/\s+/g, " ").trim();
  const interestList = splitInterests(interests);
  const queries = [];

  const push = (value) => {
    const query = String(value || "").replace(/\s+/g, " ").trim();
    if (!query) return;
    const key = query.toLowerCase();
    if (queries.some((existing) => existing.toLowerCase() === key)) return;
    if (queries.length < 4) queries.push(query);
  };

  if (cleanPrompt) push(cleanPrompt);
  for (const interest of interestList) push(interest);

  if (queries.length === 0) queries.push("Brasil");
  return queries.slice(0, 4);
}

function googleNewsUrl(query) {
  return `${GOOGLE_NEWS}?q=${encodeURIComponent(query)}&hl=pt-BR&gl=BR&ceid=BR:pt-419`;
}

async function fetchText(url, timeoutMs, fetchImpl = globalThis.fetch) {
  const response = await fetchImpl(url, {
    headers: {
      "User-Agent": USER_AGENT,
      Accept: "application/rss+xml, application/xml, text/xml, */*",
      "Accept-Language": "pt-BR,pt;q=0.9,en;q=0.8",
    },
    signal: AbortSignal.timeout(timeoutMs),
    redirect: "follow",
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} em ${url}`);
  }
  return await response.text();
}

function parseTagAttributes(tag) {
  const attrs = {};
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  let match;
  while ((match = re.exec(tag)) !== null) {
    const name = match[1].toLowerCase();
    const value = match[2] ?? match[3] ?? match[4] ?? "";
    attrs[name] = decodeEntities(value);
  }
  return attrs;
}

function cleanMetaText(text) {
  return cleanText(String(text || "")).replace(/\s+/g, " ").trim();
}

function resolveAssetUrl(raw, baseUrl) {
  const value = String(raw || "").trim();
  if (!value || /^data:/i.test(value) || /^javascript:/i.test(value)) return "";
  let candidate;
  try {
    candidate = baseUrl ? new URL(value, baseUrl) : new URL(value);
  } catch {
    return "";
  }
  const safe = normalizeSafeUrl(candidate.href, { allowPrivateHosts: false });
  return safe || "";
}

function pickSrcsetUrl(srcset) {
  const first = String(srcset || "").split(",")[0];
  if (!first) return "";
  return first.trim().split(/\s+/)[0] || "";
}

function looksLikeDecorativeImage(url) {
  const lower = String(url || "").toLowerCase();
  if (/\.svg(?:$|[?#])/.test(lower)) return true;
  return /(?:^|[/_.-])(logo|icon|sprite|favicon|avatar|pixel|spacer|blank)(?:[/_.-]|$)/.test(lower);
}

function pickParagraphText(html, title) {
  const blocks = [];
  const article = html.match(/<article\b[\s\S]*?<\/article>/i);
  if (article) blocks.push(article[0]);
  blocks.push(html);
  const normalizedTitle = normalizeTitle(title || "");
  for (const block of blocks) {
    const cleaned = block.replace(/<(script|style|noscript|svg)\b[\s\S]*?<\/\1>/gi, " ");
    const pRe = /<p\b[^>]*>([\s\S]*?)<\/p>/gi;
    let match;
    while ((match = pRe.exec(cleaned)) !== null) {
      const text = cleanMetaText(match[1]);
      if (text.length < 60) continue;
      if (normalizedTitle && normalizeTitle(text) === normalizedTitle) continue;
      return text.slice(0, PAGE_TEXT_LIMIT).trim();
    }
  }
  return "";
}

export function extractPageMeta(html, baseUrl = "") {
  if (typeof html !== "string" || html.trim() === "") return { title: "", description: "", image: "" };

  const descriptions = new Map();
  const images = new Map();
  let pageTitle = "";

  const metaRe = /<meta\b[^>]*>/gi;
  let match;
  while ((match = metaRe.exec(html)) !== null) {
    const attrs = parseTagAttributes(match[0]);
    const key = String(attrs.property || attrs.name || attrs.itemprop || "").toLowerCase();
    const content = attrs.content || "";
    if (!key || !content) continue;
    if (key === "og:description") descriptions.set("og:description", content);
    else if (key === "twitter:description") descriptions.set("twitter:description", content);
    else if (key === "description") descriptions.set("description", content);
    else if (key === "og:title" && !pageTitle) pageTitle = content;
    else if (key === "og:image" || key === "og:image:secure_url" || key === "og:image:url") images.set(key, content);
    else if (key === "twitter:image" || key === "twitter:image:src") images.set(key, content);
  }

  if (!pageTitle) {
    const titleMatch = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    if (titleMatch) pageTitle = cleanMetaText(titleMatch[1]);
  }

  let description = "";
  for (const key of ["og:description", "twitter:description", "description"]) {
    const value = cleanMetaText(descriptions.get(key) || "");
    if (value.length >= 20) {
      description = value.slice(0, PAGE_TEXT_LIMIT).trim();
      break;
    }
  }

  let image = "";
  for (const key of ["og:image", "og:image:secure_url", "og:image:url", "twitter:image", "twitter:image:src"]) {
    const resolved = resolveAssetUrl(images.get(key), baseUrl);
    if (resolved) {
      image = resolved;
      break;
    }
  }

  if (!image) {
    const linkRe = /<link\b[^>]*>/gi;
    while ((match = linkRe.exec(html)) !== null) {
      const attrs = parseTagAttributes(match[0]);
      if (String(attrs.rel || "").toLowerCase() !== "image_src") continue;
      const resolved = resolveAssetUrl(attrs.href, baseUrl);
      if (resolved) {
        image = resolved;
        break;
      }
    }
  }

  if (!image) {
    const article = html.match(/<article\b[\s\S]*?<\/article>/i);
    const sources = article ? [article[0], html] : [html];
    for (const source of sources) {
      const imgRe = /<img\b[^>]*>/gi;
      while ((match = imgRe.exec(source)) !== null) {
        const attrs = parseTagAttributes(match[0]);
        const width = Number(attrs.width);
        const height = Number(attrs.height);
        if (Number.isFinite(width) && width > 0 && width < 120) continue;
        if (Number.isFinite(height) && height > 0 && height < 120) continue;
        const raw = attrs.src || attrs["data-src"] || attrs["data-lazy-src"] || attrs["data-original"] || pickSrcsetUrl(attrs.srcset || attrs["data-srcset"]);
        const resolved = resolveAssetUrl(raw, baseUrl);
        if (!resolved || looksLikeDecorativeImage(resolved)) continue;
        image = resolved;
        break;
      }
      if (image) break;
    }
  }

  if (!description) description = pickParagraphText(html, pageTitle);

  return { title: pageTitle, description, image };
}

export function isGoogleNewsArticleUrl(url) {
  try {
    const parsed = new URL(String(url || ""));
    return parsed.hostname === "news.google.com" && /\/articles\//.test(parsed.pathname);
  } catch {
    return false;
  }
}

function findGarturlres(text) {
  const lines = String(text || "").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("[")) continue;
    try {
      const parsed = JSON.parse(trimmed);
      for (const row of Array.isArray(parsed) ? parsed : []) {
        const inner = Array.isArray(row) ? row[2] : null;
        if (typeof inner !== "string" || !inner.includes("garturlres")) continue;
        const decoded = JSON.parse(inner);
        if (decoded[0] === "garturlres" && typeof decoded[1] === "string") return decoded[1];
      }
    } catch {
      // linha que não é JSON do batchexecute é ignorada
    }
  }
  const raw = String(text || "");
  const match = raw.match(/garturlres\\?",\\?"(https?:\\?\/\\?\/[^"\\]+)/);
  if (match && match[1]) {
    try {
      return JSON.parse(`"${match[1]}"`);
    } catch {
      return match[1].replace(/\\\//g, "/");
    }
  }
  return "";
}

export async function resolveGoogleNewsLink(url, { fetchImpl = globalThis.fetch, timeoutMs = 5000 } = {}) {
  if (!isGoogleNewsArticleUrl(url)) return "";
  if (typeof fetchImpl !== "function") return "";
  try {
    const page = await safeFetchText(url, {
      fetchImpl,
      timeoutMs,
      maxBytes: GOOGLE_ARTICLE_MAX_BYTES,
      allowPrivateHosts: false,
    });
    if (!page.ok) return "";
    const signature = (page.text.match(/data-n-a-sg="([^"]+)"/) || [])[1];
    const timestamp = (page.text.match(/data-n-a-ts="([^"]+)"/) || [])[1];
    if (!signature || !timestamp) return "";
    const articleId = (page.text.match(/data-n-a-id="([^"]+)"/) || [])[1] || new URL(url).pathname.split("/").filter(Boolean).pop();
    if (!articleId) return "";
    const payload = JSON.stringify([
      "garturlreq",
      [
        ["X", "X", ["X", "X"], null, null, 1, 1, "US:en", null, 1, null, null, null, null, null, 0, 1],
        "X",
        "X",
        1,
        [1, 1, 1],
        1,
        1,
        null,
        0,
        0,
        null,
        0,
      ],
      articleId,
      Number(timestamp),
      signature,
    ]);
    const body = "f.req=" + encodeURIComponent(JSON.stringify([[["Fbv4je", payload]]]));
    const response = await fetchImpl("https://news.google.com/_/DotsSplashUi/data/batchexecute", {
      method: "POST",
      headers: {
        "User-Agent": USER_AGENT,
        "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
      },
      body,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) return "";
    const text = await response.text();
    const resolved = findGarturlres(text);
    return resolved ? normalizeSafeUrl(resolved, { allowPrivateHosts: false }) || "" : "";
  } catch {
    return "";
  }
}

function mergeDescription(current, pageDescription, title) {
  const existing = String(current || "").trim();
  const incoming = String(pageDescription || "").trim().slice(0, PAGE_TEXT_LIMIT).trim();
  if (!incoming) return existing;
  if (!existing) return incoming;
  if (normalizeTitle(existing) === normalizeTitle(title || "")) return incoming;
  return incoming.length > existing.length ? incoming : existing;
}

export async function enrichNewsItems(
  items,
  {
    fetchImpl = globalThis.fetch,
    timeoutMs = 5000,
    maxBytes = NEWS_PAGE_MAX_BYTES,
    concurrency = 5,
    deadlineMs = 12000,
    resolveGoogle = true,
  } = {},
) {
  const list = Array.isArray(items) ? items : [];
  if (!list.length) return list;
  const started = Date.now();
  let cursor = 0;
  const workerCount = Math.max(1, Math.min(Math.floor(concurrency) || 5, list.length));

  async function processItem(item) {
    if (!item || typeof item !== "object") return;
    if (!/^https?:\/\//i.test(String(item.url || ""))) return;
    if (Date.now() - started > deadlineMs) return;
    let target = item.url;
    try {
      if (isGoogleNewsArticleUrl(target)) {
        if (!resolveGoogle) return;
        const resolved = await resolveGoogleNewsLink(target, { fetchImpl, timeoutMs });
        if (!resolved) return;
        target = resolved;
        item.link = resolved;
        item.url = resolved;
      }
      if (Date.now() - started > deadlineMs) return;
      const page = await safeFetchText(target, {
        fetchImpl,
        timeoutMs,
        maxBytes,
        allowPrivateHosts: false,
      });
      if (!page.ok || !page.text) return;
      const meta = extractPageMeta(page.text, page.url || target);
      item.summary = mergeDescription(item.summary, meta.description, item.title).slice(0, PAGE_TEXT_LIMIT).trim();
      if (meta.image) item.image = meta.image;
    } catch {
      // item mantém o resumo do feed e segue sem imagem
    }
  }

  async function worker() {
    for (;;) {
      const index = cursor++;
      if (index >= list.length) return;
      await processItem(list[index]);
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return list;
}

export async function collectNews({
  prompt = "",
  interests = "",
  limit = 12,
  timeoutMs = 9000,
  feeds = null,
  sourceMode = "auto",
  enrich = true,
  pageTimeoutMs = 5000,
  pageMaxBytes = NEWS_PAGE_MAX_BYTES,
  enrichDeadlineMs = 12000,
  enrichConcurrency = 5,
  fetchImpl = globalThis.fetch,
} = {}) {
  const fetchedAt = new Date().toISOString();
  const queries = deriveQueries({ prompt, interests });
  const maxItems = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 12;
  const customMode = sourceMode === "custom";
  const curated = customMode && Array.isArray(feeds)
    ? feeds
        .filter((feed) => feed && feed.enabled !== false && typeof feed.url === "string" && /^https?:\/\//i.test(feed.url))
        .map((feed) => ({ name: String(feed.name || "Feed").slice(0, 80), url: feed.url }))
    : null;

  let items = [];
  let primaryFailed = true;
  const sources = [];
  const addSource = (name, url) => {
    if (!sources.some((source) => source.url === url)) sources.push({ name, url });
  };

  const collectFeeds = async (list) => {
    const results = await Promise.allSettled(
      list.map(async (feed) => {
        const xml = await fetchText(feed.url, timeoutMs, fetchImpl);
        return parseRss(xml, feed.name);
      }),
    );
    results.forEach((result, index) => {
      if (result.status !== "fulfilled") return;
      const feed = list[index];
      if (result.value.length > 0) addSource(feed.name, feed.url);
      items.push(...result.value);
    });
  };

  const results = await Promise.allSettled(
    queries.map(async (query) => {
      const xml = await fetchText(googleNewsUrl(query), timeoutMs, fetchImpl);
      return parseRss(xml, "Google News");
    }),
  );

  for (const result of results) {
    if (result.status === "fulfilled") {
      addSource("Google News", GOOGLE_NEWS);
      if (result.value.length > 0) primaryFailed = false;
      items.push(...result.value);
    }
  }

  items = dedupeItems(items);

  if (curated !== null) {
    if (curated.length) await collectFeeds(curated);
  } else if (primaryFailed || items.length === 0) {
    await collectFeeds(FALLBACK_FEEDS);
  }

  items = dedupeItems(items);
  items = sortItems(items).slice(0, maxItems);

  if (enrich && items.length) {
    await enrichNewsItems(items, {
      fetchImpl,
      timeoutMs: pageTimeoutMs,
      maxBytes: pageMaxBytes,
      deadlineMs: enrichDeadlineMs,
      concurrency: enrichConcurrency,
    });
  }

  return { items, fetchedAt, queries, sources };
}
