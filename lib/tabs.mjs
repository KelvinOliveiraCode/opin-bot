// Abas do navegador via CLI do browse: listar, fechar, navegar, executar JS e
// tirar foto. Fala com a extensão do browse, então funciona no navegador real
// do usuário mesmo sem a porta de depuração aberta.
import { spawn } from "node:child_process";
import os from "node:os";
import path from "node:path";

const DEFAULT_TIMEOUT_MS = 20000;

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
