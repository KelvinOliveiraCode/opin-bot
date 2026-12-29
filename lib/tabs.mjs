// Abas do navegador via CLI do browse: listar, fechar, navegar, executar JS e
// tirar foto. Fala com a extensão do browse, então funciona no navegador real
// do usuário mesmo sem a porta de depuração aberta.
import { spawn } from "node:child_process";
import os from "node:os";
import path from "node:path";

// Teto do spawn de cada chamada ao browse. Cobre navegação lenta e cliques em
// páginas pesadas sem deixar a chamada presa para sempre.
const DEFAULT_TIMEOUT_MS = 45000;

// Binário do browse. `configureBrowse` troca o comando e um prefixo de
// argumentos (usado nos testes com um executável falso via node).
let browseCommand = { bin: "browse.exe", prefix: [] };
export function configureBrowse(next = {}) {
  if (typeof next.bin === "string" && next.bin) browseCommand.bin = next.bin;
  if (Array.isArray(next.prefix)) browseCommand.prefix = next.prefix.slice();
}
export function resetBrowse() {
  browseCommand = { bin: "browse.exe", prefix: [] };
}

function runBrowseText(args, { timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  return new Promise((resolve) => {
    let out = "";
    let done = false;
    let child;
    try {
      child = spawn(browseCommand.bin, [...browseCommand.prefix, ...args], {
        stdio: ["ignore", "pipe", "ignore"],
        windowsHide: true,
      });
    } catch {
      return resolve({ ok: false, error: "browse indisponível", out: "" });
    }
    const finish = (value) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try {
        child.kill();
      } catch {}
      resolve(value);
    };
    const timer = setTimeout(() => finish({ ok: false, error: "tempo esgotado", out }), timeoutMs);
    child.stdout.on("data", (d) => {
      out += d.toString("utf8");
    });
    child.on("error", () => finish({ ok: false, error: "browse indisponível", out }));
    child.on("exit", (code) => {
      if (code !== 0 && !out.trim()) return finish({ ok: false, error: "browse saiu com código " + code, out });
      finish({ ok: true, out, code });
    });
  });
}

function parseJsonLoose(out) {
  const text = String(out || "").trim();
  if (!text) return { found: false };
  try {
    return { found: true, value: JSON.parse(text) };
  } catch {}
  const m = /\{[\s\S]*\}/.exec(text) || /\[[\s\S]*\]/.exec(text);
  if (!m) return { found: false };
  try {
    return { found: true, value: JSON.parse(m[0]) };
  } catch {
    return { found: false };
  }
}

function runBrowseJson(args, options) {
  return runBrowseText(args, options).then((res) => {
    if (!res.ok) return { ok: false, error: res.error };
    const parsed = parseJsonLoose(res.out);
    return parsed.found ? { ok: true, json: parsed.value } : { ok: false, error: "resposta não era JSON" };
  });
}

export async function listTabs(options = {}) {
  const res = await runBrowseJson(["tabs", "list"], options);
  if (!res.ok) return { ok: false, error: res.error, tabs: [] };
  const raw = Array.isArray(res.json?.tabs) ? res.json.tabs : [];
  return {
    ok: true,
    tabs: raw
      .filter((tab) => tab && (typeof tab.tab === "number" || typeof tab.tab === "string"))
      .map((tab) => ({
        id: tab.tab,
        url: typeof tab.url === "string" ? tab.url : "",
        title: typeof tab.title === "string" ? tab.title : "",
        group: typeof tab.group === "string" ? tab.group : "",
        window: tab.window ?? null,
        lent: tab.lent === true,
      })),
  };
}

export async function closeTabs(tabs, options = {}) {
  const ids = (Array.isArray(tabs) ? tabs : []).filter((id) => id !== null && id !== undefined && id !== "");
  if (!ids.length) return { ok: true, closed: 0 };
  const res = await runBrowseText(["tabs", "close", "--tabs", JSON.stringify(ids)], options);
  if (!res.ok) return { ok: false, error: res.error, closed: 0 };
  return { ok: true, closed: ids.length };
}

// Executa uma expressão JavaScript na aba. Devolve o valor já decodificado.
export async function evalTab(tab, expressao, options = {}) {
  const expr = String(expressao || "").trim();
  if (!expr) return { ok: false, error: "expressao vazia" };
  const res = await runBrowseText(["eval", String(tab), "--expression", expr], options);
  if (!res.ok) return { ok: false, error: res.error };
  const parsed = parseJsonLoose(res.out);
  return parsed.found
    ? { ok: true, value: parsed.value, raw: res.out.trim() }
    : { ok: true, value: res.out.trim(), raw: res.out.trim() };
}

export async function navigateTab(tab, url, options = {}) {
  const target = String(url || "").trim();
  if (!target) return { ok: false, error: "url vazia" };
  const res = await runBrowseJson(["navigate", target, "--tab", String(tab)], options);
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true, info: res.json };
}

export async function screenshotTab(tab, options = {}) {
  const dest = path.join(os.tmpdir(), "opin-bot-aba-" + Date.now() + ".png");
  const res = await runBrowseJson(["screenshot", String(tab), "--output", dest], options);
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true, info: res.json || { path: dest } };
}

// Alvo de um elemento: ref de snapshot tem prioridade sobre seletor CSS.
function targetArgs(ref, seletor) {
  if (ref) return ["--ref", String(ref)];
  if (seletor) return ["--selector", String(seletor)];
  return null;
}

// Clique confiável: o browse espera o elemento, rola até ele e clica.
export async function clickTab(tab, { seletor, ref } = {}, options = {}) {
  const target = targetArgs(ref, seletor);
  if (!target) return { ok: false, error: "informe seletor ou ref" };
  const res = await runBrowseJson(["click", String(tab), ...target], options);
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true, info: res.json || {} };
}

// Preenche campo com entrada confiável. `anexar` usa type (tecla a tecla,
// sem limpar); sem ele, fill substitui o valor.
export async function fillTab(tab, { seletor, ref, texto, anexar, submit } = {}, options = {}) {
  const target = targetArgs(ref, seletor);
  if (!target) return { ok: false, error: "informe seletor ou ref" };
  const value = typeof texto === "string" ? texto : texto !== undefined ? String(texto) : "";
  const args = anexar
    ? ["type", String(tab), value, ...target]
    : ["fill", String(tab), ...target, "--value", value];
  if (submit) args.push("--submit");
  const res = await runBrowseJson(args, options);
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true, info: res.json || {} };
}

// Pressiona tecla ou atalho: "Enter", "Escape", "Tab", "Control+A" etc.
export async function pressTab(tab, { tecla, seletor, ref } = {}, options = {}) {
  const key = String(tecla || "").trim();
  if (!key) return { ok: false, error: "informe tecla" };
  const target = targetArgs(ref, seletor);
  const args = ["press", String(tab), key];
  if (target) args.push(...target);
  const res = await runBrowseJson(args, options);
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true, info: res.json || {} };
}

// Rola a página: pixels (deltaY) ou borda (ate: topo|fundo).
export async function scrollTab(tab, { deltaY, ate } = {}, options = {}) {
  const args = ["scroll", String(tab)];
  const edge = String(ate || "").trim().toLowerCase();
  if (edge === "topo" || edge === "top") args.push("--to", "top");
  else if (edge === "fundo" || edge === "fim" || edge === "bottom") args.push("--to", "bottom");
  else {
    const px = Math.trunc(Number(deltaY));
    args.push("--deltaY", String(Number.isFinite(px) && px !== 0 ? Math.max(-20000, Math.min(20000, px)) : 800));
  }
  const res = await runBrowseJson(args, options);
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true, info: res.json || {} };
}

// Escolhe opções de um <select> por valor ou rótulo.
export async function selectTab(tab, { seletor, ref, valores } = {}, options = {}) {
  const target = targetArgs(ref, seletor);
  if (!target) return { ok: false, error: "informe seletor ou ref" };
  const list = Array.isArray(valores) ? valores : String(valores || "").split(",");
  const clean = list.map((v) => String(v || "").trim()).filter(Boolean);
  if (!clean.length) return { ok: false, error: "informe valores" };
  const res = await runBrowseJson(["select", String(tab), clean.join(","), ...target], options);
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true, info: res.json || {} };
}

// Aguarda texto, seletor ou URL na aba. O teto de espera do CLI fica abaixo
// do teto do spawn para não cortar a resposta no meio.
export async function waitTab(tab, { texto, seletor, url, timeout } = {}, options = {}) {
  const ms = Math.max(1000, Math.min(30000, Math.trunc(Number(timeout)) || 10000));
  const args = ["wait_for", String(tab), "--timeout", String(ms)];
  if (texto) args.push("--text", String(texto));
  if (seletor) args.push("--selector", String(seletor));
  if (url) args.push("--url", String(url));
  const res = await runBrowseJson(args, { ...options, timeoutMs: ms + 5000 });
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true, info: res.json || {} };
}

// Procura texto na página via snapshot --find: devolve as linhas com contexto.
export async function findTab(tab, texto, options = {}) {
  const needle = String(texto || "").trim();
  if (!needle) return { ok: false, error: "informe texto" };
  const res = await runBrowseText(["snapshot", String(tab), "--find", needle], options);
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true, text: res.out.trim() };
}

// Extrai itens estruturados (texto, href, src) de um seletor, com teto de itens.
export async function extractTab(tab, { seletor } = {}, options = {}) {
  const sel = String(seletor || "").trim() || "a[href]";
  const expr =
    `(() => { const all = Array.from(document.querySelectorAll(${JSON.stringify(sel)})); ` +
    `const itens = all.slice(0, 40).map((el) => ({ ` +
    `tag: el.tagName.toLowerCase(), ` +
    `texto: (el.innerText || el.textContent || "").trim().replace(/\\s+/g, " ").slice(0, 200), ` +
    `href: el.getAttribute ? el.getAttribute("href") : null, ` +
    `src: el.getAttribute ? el.getAttribute("src") : null })); ` +
    `return { total: all.length, itens }; })()`;
  return evalTab(tab, expr, options);
}
