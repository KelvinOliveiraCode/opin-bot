// Ações de chat: o modelo pede mudanças no aplicativo dentro de um bloco
// cercado com a linguagem "opin". O servidor valida cada ação contra uma
// lista fechada antes de aplicar qualquer coisa.

export const CHAT_ACTION_VIEWS = [
  "conversa",
  "artefatos",
  "noticias",
  "memoria",
  "metas",
  "ideias",
  "sites",
  "aprovacoes",
  "pesquisa",
  "atividade",
  "config"
];

export const CHAT_ACTION_MASCOTS = ["antena", "foguete", "olho", "nucleo", "coroa", "brasa"];

export const CHAT_ACTION_NAMES = [
  "tema",
  "aparencia",
  "nome",
  "tom",
  "idioma",
  "orientacoes",
  "aba",
  "noticias",
  "noticias_buscar",
  "pagina",
  "navegador",
  "abas",
  "comando",
  "arquivo",
  "conversa",
  "especialista",
  "artefato",
  "estado",
  "modelo",
  "feed_adicionar",
  "feed_remover",
  "site_adicionar",
  "site_remover",
  "site_anotar",
  "pesquisa",
  "tarefa",
  "meta",
  "ideia",
  "lembrete",
  "rotina",
  "memoria",
  "memoria_compartilhada",
  "proatividade",
  "briefing",
  "tomada"
];

function pickActionName(obj) {
  const raw = obj.acao !== undefined ? obj.acao : obj.action;
  return typeof raw === "string" ? raw.trim().toLowerCase() : "";
}

export function parseChatActionBlock(content) {
  let text = String(content || "").trim();
  if (!text) return { error: "bloco de ações vazio" };
  text = text.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "").trim();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { error: "JSON inválido no bloco de ações" };
  }
  let list;
  if (Array.isArray(data)) list = data;
  else if (data && typeof data === "object") {
    const nested = data.acoes !== undefined ? data.acoes : data.actions;
    if (Array.isArray(nested)) list = nested;
    else if (pickActionName(data)) list = [data];
    else return { error: "o bloco precisa de \"acoes\": [ ... ]" };
  } else {
    return { error: "o bloco precisa ser um objeto ou uma lista JSON" };
  }
  const actions = [];
  let skipped = 0;
  for (const item of list) {
    if (actions.length >= ACTION_CAP) {
      skipped++;
      continue;
    }
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      skipped++;
      continue;
    }
    const acao = pickActionName(item);
    if (!acao) {
      skipped++;
      continue;
    }
    actions.push({ ...item, acao });
  }
  if (!actions.length) return { error: "nenhuma ação válida no bloco" };
  return { actions, skipped };
}

// Teto de ações por bloco e por turno: alto o bastante para não limitar o
// modelo; o limite real é o julgamento dele, não a infraestrutura.
export const ACTION_CAP = 40;

// Remove da resposta os blocos ```opin / ~~~opin e devolve as ações pedidas.
export function extractChatActions(input) {
  const source = String(input || "");
  if (!source) return { text: source, actions: [], errors: [] };
  const lines = source.split(/\r?\n/);
  const kept = [];
  const actions = [];
  const errors = [];
  let i = 0;
  while (i < lines.length) {
    const open = /^\s*(`{3,}|~{3,})\s*opin\s*$/i.exec(lines[i]);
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
    const parsed = parseChatActionBlock(lines.slice(i + 1, j).join("\n"));
    if (parsed.error) errors.push(parsed.error);
    else actions.push(...parsed.actions);
    i = j + 1;
  }
  if (!actions.length && !errors.length) return { text: source, actions: [], errors: [] };
  const text = kept.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return { text, actions: actions.slice(0, ACTION_CAP), errors };
}

const DIA_ALIASES = {
  dom: 0, domingo: 0,
  seg: 1, segunda: 1, "segunda-feira": 1,
  ter: 2, terca: 2, "terca-feira": 2,
  qua: 3, quarta: 3, "quarta-feira": 3,
  qui: 4, quinta: 4, "quinta-feira": 4,
  sex: 5, sexta: 5, "sexta-feira": 5,
  sab: 6, sabado: 6, "sabado": 6
};

export function parseRoutineDays(value) {
  const list = Array.isArray(value) ? value : typeof value === "string" ? value.split(/[,;\s]+/) : [];
  const out = [];
  for (const item of list) {
    if (typeof item === "number" && item >= 0 && item <= 6) {
      if (!out.includes(item)) out.push(item);
      continue;
    }
    const key = String(item || "")
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
    if (!key) continue;
    if (/^[0-6]$/.test(key)) {
      const n = Number(key);
      if (!out.includes(n)) out.push(n);
      continue;
    }
    const day = DIA_ALIASES[key];
    if (day !== undefined && !out.includes(day)) out.push(day);
  }
  return out.sort((a, b) => a - b);
}
