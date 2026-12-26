// Coletor de notícias diárias do OPIN BOT.
// Busca no Google News RSS, com fallback para feeds diretos. Só módulos nativos.

import { createHash } from "node:crypto";

const GOOGLE_NEWS = "https://news.google.com/rss/search";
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

function buildItem({ title, link, pubDate, description, sourceTag, fallbackSource }) {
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

  return {
    id: hashId(url),
    title: split.title || cleanedTitle,
    source,
    url,
    publishedAt: toIsoDate(pubDate),
    summary,
  };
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
    if (queries.length < 3) queries.push(query);
  };

  if (cleanPrompt) {
    push(cleanPrompt);
    for (const interest of interestList) {
      if (queries.length >= 3) break;
      push(`${cleanPrompt} ${interest}`);
    }
  } else {
    for (const interest of interestList) push(interest);
  }

  if (queries.length === 0) queries.push("Brasil");
  return queries.slice(0, 3);
}

function googleNewsUrl(query) {
  return `${GOOGLE_NEWS}?q=${encodeURIComponent(query)}&hl=pt-BR&gl=BR&ceid=BR:pt-419`;
}

async function fetchText(url, timeoutMs) {
  const response = await fetch(url, {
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

export async function collectNews({ prompt = "", interests = "", limit = 12, timeoutMs = 9000, feeds = null } = {}) {
  const fetchedAt = new Date().toISOString();
  const queries = deriveQueries({ prompt, interests });
  const maxItems = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 12;
  const curated = Array.isArray(feeds)
    ? feeds
        .filter((feed) => feed && typeof feed.url === "string" && /^https?:\/\//i.test(feed.url))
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
        const xml = await fetchText(feed.url, timeoutMs);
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
      const xml = await fetchText(googleNewsUrl(query), timeoutMs);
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

  return { items, fetchedAt, queries, sources };
}
