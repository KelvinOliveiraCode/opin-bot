// Resumo de uso por provedor, para a visão de quota do OPIN BOT.

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

function round6(value) {
  return Math.round(value * 1e6) / 1e6;
}

export function summarizeUsage(entries) {
  const totals = { calls: 0, inputTokens: 0, outputTokens: 0, costUsd: 0 };
  const providers = new Map();
  const list = Array.isArray(entries) ? entries : [];
  for (const entry of list) {
    if (!entry || typeof entry !== "object") continue;
    const provider = typeof entry.provider === "string" && entry.provider.trim() ? entry.provider.trim() : "desconhecido";
    const inputTokens = num(entry.inputTokens);
    const outputTokens = num(entry.outputTokens);
    const costUsd = num(entry.costUsd);
    totals.calls += 1;
    totals.inputTokens += inputTokens;
    totals.outputTokens += outputTokens;
    totals.costUsd += costUsd;
    const row = providers.get(provider) || { provider, calls: 0, inputTokens: 0, outputTokens: 0, costUsd: 0 };
    row.calls += 1;
    row.inputTokens += inputTokens;
    row.outputTokens += outputTokens;
    row.costUsd += costUsd;
    providers.set(provider, row);
  }
  totals.costUsd = round6(totals.costUsd);
  const byProvider = [...providers.values()]
    .map((row) => ({ ...row, costUsd: round6(row.costUsd) }))
    .sort((a, b) => b.costUsd - a.costUsd || b.calls - a.calls);
  return { totals, byProvider };
}
