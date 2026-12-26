function toNonNegative(value) {
  if (typeof value !== "number" && typeof value !== "string") return 0;
  if (typeof value === "string" && value.trim() === "") return 0;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function usageDateKey(date = new Date()) {
  const raw = date instanceof Date ? date : new Date(date);
  const d = Number.isNaN(raw.getTime()) ? new Date() : raw;
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${month}-${day}`;
}

export function normalizePrice(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  return {
    inputPer1M: toNonNegative(r.inputPer1M),
    outputPer1M: toNonNegative(r.outputPer1M),
  };
}

export function priceFor(prices = {}, provider, model) {
  const table = prices && typeof prices === "object" ? prices : {};
  const providerKey = provider == null ? "" : String(provider);
  const modelKey = model == null ? "" : String(model);
  const fullKey = `${providerKey}/${modelKey}`;
  const byProvider = table[fullKey];
  const chosen = byProvider !== undefined && byProvider !== null ? byProvider : table[modelKey];
  return normalizePrice(chosen);
}

export function computeCost(entry = {}, price = {}) {
  const { tokensIn = 0, tokensOut = 0 } = entry && typeof entry === "object" ? entry : {};
  const p = normalizePrice(price);
  const cost = (toNonNegative(tokensIn) / 1e6) * p.inputPer1M + (toNonNegative(tokensOut) / 1e6) * p.outputPer1M;
  return Number((Number.isFinite(cost) ? cost : 0).toFixed(6));
}

export function buildAttempts(primary, fallbacks = []) {
  const list = [];
  const seen = new Set();
  const add = (item, source) => {
    if (list.length >= 5 || !item || typeof item !== "object") return;
    if (typeof item.provider !== "string" || typeof item.model !== "string") return;
    const provider = item.provider.trim();
    const model = item.model.trim();
    if (!provider || !model) return;
    const key = `${provider}/${model}`;
    if (seen.has(key)) return;
    seen.add(key);
    list.push({ provider, model, source });
  };
  add(primary, "primary");
  const rest = Array.isArray(fallbacks) ? fallbacks : [];
  for (const item of rest) add(item, "fallback");
  return list;
}

export function emptyUsageDay(dateKey) {
  return { date: dateKey, calls: 0, tokensIn: 0, tokensOut: 0, costUsd: 0 };
}

export function rollUsageDay(current, entry = {}, dateKey) {
  const base = current && current.date === dateKey ? current : emptyUsageDay(dateKey);
  const e = entry && typeof entry === "object" ? entry : {};
  const sumCost = toNonNegative(base.costUsd) + toNonNegative(e.costUsd);
  return {
    date: base.date,
    calls: toNonNegative(base.calls) + 1,
    tokensIn: toNonNegative(base.tokensIn) + toNonNegative(e.tokensIn),
    tokensOut: toNonNegative(base.tokensOut) + toNonNegative(e.tokensOut),
    costUsd: Number(sumCost.toFixed(6)),
  };
}

export function overBudget(day, dailyCapUsd) {
  const cap = Number(dailyCapUsd);
  if (!Number.isFinite(cap) || cap <= 0) return false;
  const used = Number(day?.costUsd);
  return (Number.isFinite(used) ? used : 0) >= cap;
}

export function remainingBudget(day, dailyCapUsd) {
  const cap = Number(dailyCapUsd);
  if (!Number.isFinite(cap) || cap <= 0) return null;
  const used = Number(day?.costUsd);
  const safeUsed = Number.isFinite(used) ? used : 0;
  return Math.max(0, cap - safeUsed);
}

export function effectiveProactivity(level, dailyCap) {
  const cap = Number(dailyCap);
  const base = Number.isFinite(cap) && cap > 0 ? cap : 0;
  let limit = base;
  if (level === "baixo") limit = Math.min(base, 1);
  else if (level === "alto") limit = base * 2;
  return Math.max(0, Math.floor(limit));
}
