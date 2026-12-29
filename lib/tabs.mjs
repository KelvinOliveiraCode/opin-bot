// Abas do navegador via CLI do browse: listar e fechar as abas do agente.
// Fecha apenas abas abertas pelo bot (owner do relay); aba emprestada volta ao
// usuário em vez de fechar, e o browse cuida disso.
import { spawn } from "node:child_process";

const DEFAULT_TIMEOUT_MS = 20000;

function runBrowse(args, { timeoutMs = DEFAULT_TIMEOUT_MS, bin = "browse.exe" } = {}) {
  return new Promise((resolve) => {
    let out = "";
    let done = false;
    let child;
    try {
      child = spawn(bin, args, { stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
    } catch {
      return resolve({ ok: false, error: "browse indisponível" });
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
    const parse = () => {
      const m = /\{[\s\S]*\}/.exec(out);
      if (!m) return null;
      try {
        return JSON.parse(m[0]);
      } catch {
        return null;
      }
    };
    const timer = setTimeout(() => finish({ ok: false, error: "tempo esgotado" }), timeoutMs);
    child.stdout.on("data", (d) => {
      out += d.toString("utf8");
    });
    child.on("error", () => finish({ ok: false, error: "browse indisponível" }));
    child.on("exit", (code) => {
      const json = parse();
      if (json) return finish({ ok: true, json });
      finish({ ok: false, error: "browse saiu com código " + code });
    });
  });
}

export async function listTabs(options = {}) {
  const res = await runBrowse(["tabs", "list"], options);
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
  const res = await runBrowse(["tabs", "close", "--tabs", JSON.stringify(ids)], options);
  if (!res.ok) return { ok: false, error: res.error, closed: 0 };
  return { ok: true, closed: ids.length };
}
