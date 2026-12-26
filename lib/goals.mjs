// Camada pura de decisão das metas: monta o prompt, valida a resposta do modelo,
// decide se vale tentar agora e calcula o avanço. Sem I/O e sem estado global,
// para o servidor e o agendador só chamarem funções.

// Kinds que o modelo pode propor. Precisa bater com o que o executor de aprovações
// do servidor sabe rodar, senão a aprovação aprova uma ação que ninguém executa.
export const ALLOWED_GOAL_KINDS = Object.freeze([
  "task.add",
  "reminder.add",
  "research",
  "browser.open",
  "browser.submit",
  "note",
]);

const KIND_SET = new Set(ALLOWED_GOAL_KINDS);

const MAX_ID = 60;
const MAX_TITLE = 120;
const MAX_RATIONALE = 400;
const MAX_TEXT = 400;
const MAX_URL = 300;
const MAX_PAYLOAD_KEYS = 8;
const MAX_PAYLOAD_STRING = 500;
const PROGRESS_BUMP = 5;

function asString(value) {
  return typeof value === "string" ? value : "";
}

function clip(text, limit) {
  return asString(text).trim().slice(0, limit);
}

function asList(value, limit) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (typeof item === "string") return item.trim();
      if (item && typeof item === "object") {
        // Tarefas e notícias chegam como objeto; o texto útil varia de campo.
        return asString(item.text || item.title || item.name).trim();
      }
      return "";
    })
    .filter((line) => line !== "")
    .slice(0, limit);
}

function section(label, lines) {
  if (!lines.length) return "";
  return `${label}:\n${lines.map((line) => `- ${line}`).join("\n")}`;
}

// Prompt em pt-BR. O modelo recebe o formato de resposta fechado porque
// interpretar texto livre depois virou erro silencioso: sem JSON válido não há ação.
export function buildGoalPrompt(goal, context = {}) {
  const g = goal && typeof goal === "object" ? goal : {};
  const ctx = context && typeof context === "object" ? context : {};

  const title = clip(g.title, MAX_TITLE) || "meta sem título";
  const progress = Number.isFinite(Number(g.progress)) ? Math.min(100, Math.max(0, Math.round(Number(g.progress)))) : 0;
  const status = clip(g.status, 40) || "ativa";
  const detail = clip(g.detail, MAX_RATIONALE);

  const kindList = ALLOWED_GOAL_KINDS.map((kind) => `- ${kind}`).join("\n");

  const blocks = [
    "Você decide o próximo passo concreto de uma meta do usuário.",
    `Meta: ${title}`,
    `Progresso atual: ${progress}%`,
    `Status: ${status}`,
  ];
  if (detail) blocks.push(`Detalhe da meta: ${detail}`);

  const tasks = asList(ctx.tasks, 8);
  const news = asList(ctx.news, 5);
  const lastActions = asList(ctx.lastActions, 5);
  const memory = clip(ctx.memory, 800);

  const contextBlocks = [
    section("Tarefas abertas", tasks),
    section("Notícias recentes", news),
    section("Últimas ações", lastActions),
    memory ? `Memória:\n${memory}` : "",
  ].filter((part) => part !== "");
  blocks.push(contextBlocks.length ? contextBlocks.join("\n\n") : "Sem contexto registrado.");

  blocks.push(
    [
      "Regras:",
      "- Proponha UMA única próxima ação concreta que faça a meta avançar.",
      "- Não invente fatos, nomes, datas, links ou números que não estejam no contexto.",
      "- Se faltar informação, proponha uma ação que a obtenha (por exemplo research).",
      "- Responda SOMENTE com um objeto JSON, sem texto antes ou depois, no formato:",
      '{"kind":"...","title":"...","rationale":"...","payload":{...}}',
      "- kind deve ser um destes:",
      kindList,
      "- title: frase curta e imperativa da ação.",
      "- rationale: uma ou duas frases explicando por que é o próximo passo.",
      "- payload: campos da ação. Use task.add {text}, reminder.add {text, at}, research {query}, browser.open {url}, browser.submit {url, data}, note {text}.",
    ].join("\n")
  );

  return blocks.join("\n");
}

function extractJsonCandidate(text) {
  const trimmed = text.trim();
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) return trimmed;

  // Fences ```json ... ``` e ``` ... ``` aparecem quando o modelo ignora o pedido.
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  if (fence) {
    const inner = fence[1].trim();
    if (inner.startsWith("{")) return inner;
  }

  // Prosa em volta: pega do primeiro "{" até o último "}".
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start !== -1 && end > start) return trimmed.slice(start, end + 1);

  return "";
}

function parsePayload(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out = {};
  let count = 0;
  for (const [key, value] of Object.entries(raw)) {
    if (count >= MAX_PAYLOAD_KEYS) break;
    const cleanKey = asString(key).trim().slice(0, 40);
    if (!cleanKey) continue;
    if (typeof value === "string") {
      out[cleanKey] = value.trim().slice(0, MAX_PAYLOAD_STRING);
    } else if (typeof value === "number" || typeof value === "boolean") {
      out[cleanKey] = value;
    } else if (value && typeof value === "object" && !Array.isArray(value)) {
      // browser.submit carrega data como objeto plano de campos do formulário.
      const nested = {};
      for (const [k2, v2] of Object.entries(value).slice(0, MAX_PAYLOAD_KEYS)) {
        if (typeof v2 === "string" || typeof v2 === "number" || typeof v2 === "boolean") {
          nested[asString(k2).trim().slice(0, 40)] = typeof v2 === "string" ? v2.slice(0, MAX_PAYLOAD_STRING) : v2;
        }
      }
      out[cleanKey] = nested;
    }
    count += 1;
  }
  return out;
}

// A resposta do modelo é texto bruto: pode vir com fence, com prosa, ou quebrada.
// Aqui anything que não vire { kind conhecido, title, rationale } volta null para
// o chamador simplesmente não criar aprovação em vez de criar uma inválida.
export function parseNextAction(rawText) {
  if (typeof rawText !== "string" || rawText.trim() === "") return null;

  const candidate = extractJsonCandidate(rawText);
  if (!candidate) return null;

  let data;
  try {
    data = JSON.parse(candidate);
  } catch {
    return null;
  }

  if (!data || typeof data !== "object" || Array.isArray(data)) return null;

  const kind = clip(data.kind, 40);
  if (!KIND_SET.has(kind)) return null;

  const title = clip(data.title, MAX_TITLE);
  const rationale = clip(data.rationale, MAX_RATIONALE);
  if (!title || !rationale) return null;

  return {
    kind,
    title,
    rationale,
    payload: parsePayload(data.payload),
  };
}

function toDate(value) {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === "string" || typeof value === "number") {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

function isSameLocalDay(a, b) {
  return (
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
  );
}

// Decide se o loop de fundo pode tentar avançar a meta agora. Cooldown evita
// rajada, cap diário evita custo. Meta não ativa nunca tenta, mesmo sem cooldown.
export function shouldAttempt(goal, now, options = {}) {
  const g = goal && typeof goal === "object" ? goal : {};
  const nowDate = toDate(now) || new Date();
  const opts = options && typeof options === "object" ? options : {};

  if (g.status !== undefined && g.status !== "ativa") return false;

  const cooldownMinutes = Number.isFinite(Number(opts.cooldownMinutes)) ? Number(opts.cooldownMinutes) : 180;
  const maxAttemptsPerDay = Number.isFinite(Number(opts.maxAttemptsPerDay)) ? Math.floor(Number(opts.maxAttemptsPerDay)) : 3;

  const lastAttemptAt = toDate(opts.lastAttemptAt);
  if (lastAttemptAt && cooldownMinutes > 0) {
    const elapsedMinutes = (nowDate.getTime() - lastAttemptAt.getTime()) / 60000;
    if (elapsedMinutes < cooldownMinutes) return false;
  }

  const attemptsToday = Number(opts.attemptsToday);
  const used = Number.isFinite(attemptsToday) && attemptsToday > 0 ? Math.floor(attemptsToday) : 0;
  if (used >= maxAttemptsPerDay) return false;

  return true;
}

export function goalProgressPatch(goal, action = {}) {
  const g = goal && typeof goal === "object" ? goal : {};
  const a = action && typeof action === "object" ? action : {};

  const current = Number.isFinite(Number(g.progress)) ? Math.min(100, Math.max(0, Math.round(Number(g.progress)))) : 0;
  const progress = Math.min(100, current + PROGRESS_BUMP);

  const title = clip(g.title, MAX_TITLE) || "meta";
  const actionTitle = clip(a.title, MAX_TITLE);
  const kind = clip(a.kind, 40);

  let note;
  if (actionTitle) {
    note = `Avanço de ${PROGRESS_BUMP}% em "${title}": ${actionTitle}`;
  } else if (kind) {
    note = `Avanço de ${PROGRESS_BUMP}% em "${title}": ação ${kind}`;
  } else {
    note = `Avanço de ${PROGRESS_BUMP}% em "${title}"`;
  }
  if (progress >= 100) note += " (meta concluída)";

  return { progress, note: note.slice(0, MAX_RATIONALE + 120) };
}
