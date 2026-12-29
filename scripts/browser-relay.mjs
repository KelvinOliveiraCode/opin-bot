// Relay de navegador local do OPIN BOT.
//
// Sobe um navegador Chromium (Edge ou Chrome) em modo headless e expõe em 127.0.0.1
// o contrato HTTP que lib/browser.mjs consome. Sem dependências npm: fala CDP pelo
// WebSocket global do Node 22+.
//
// Uso: node scripts/browser-relay.mjs [--port 19989] [--visible] [--profile main]
// Env: OPIN_RELAY_PORT, OPIN_RELAY_VISIBLE=1, OPIN_RELAY_PROFILE, OPIN_BROWSER_EXE
//
// O navegador só é aberto na primeira ação que precisa dele (/open, /read, /click,
// /type, /submit). O perfil fica em data/browser-profile/<profile>.
//
// Takeover humano: POST /takeover { enable: true, reason } relança o navegador
// visível (mesmo perfil, reabrindo as abas existentes quando há) e bloqueia
// /open /click /type /submit com 423 enquanto ativo, para que o bot não aja
// por cima do login ou do captcha que o humano está fazendo. /read e /tabs
// continuam disponíveis. GET /takeover lê o estado. O takeover encerra com
// POST /takeover { enable: false } ou após 10 minutos de inatividade.

import http from "node:http";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { acquireProfileFence, releaseProfileFence } from "../lib/profile-fence.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const HOST = "127.0.0.1";
const MAX_BODY_BYTES = 256 * 1024;
const MAX_URL = 2000;
const MAX_SELECTOR = 500;
const MAX_TEXT = 20000;
const MAX_READ_CHARS = 500000;
const CDP_TIMEOUT_MS = 15000;
const READY_TIMEOUT_MS = 25000;
const TAKEOVER_IDLE_MS = 10 * 60 * 1000;
const TAKEOVER_MIN_INTERVAL_MS = 2000;

function parseArgs(argv) {
  const out = {
    port: Number(process.env.OPIN_RELAY_PORT) || 19989,
    visible: process.env.OPIN_RELAY_VISIBLE === "1",
    profile: process.env.OPIN_RELAY_PROFILE || "",
    attach: process.env.OPIN_RELAY_ATTACH || "",
    group: process.env.OPIN_RELAY_GROUP === "1",
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--port") out.port = Number(argv[++i]);
    else if (arg === "--visible") out.visible = true;
    else if (arg === "--profile") out.profile = argv[++i] || "";
    else if (arg === "--attach") out.attach = argv[++i] || "";
    else if (arg === "--browse-group") out.group = true;
    else if (arg === "--help" || arg === "-h") out.help = true;
  }
  if (!Number.isInteger(out.port) || out.port < 1 || out.port > 65535) out.port = 19989;
  return out;
}

function configuredProfile() {
  try {
    const cfg = JSON.parse(readFileSync(path.join(ROOT, "config.json"), "utf8"));
    const value = cfg && cfg.browser && cfg.browser.profile;
    if (typeof value === "string" && /^[a-zA-Z0-9_-]{1,40}$/.test(value)) return value;
  } catch {
    // sem config legível: cai no perfil padrão.
  }
  return "main";
}

// Endereço do navegador já aberto para o relay se ligar em vez de lançar outro.
function configuredAttach() {
  try {
    const cfg = JSON.parse(readFileSync(path.join(ROOT, "config.json"), "utf8"));
    const value = cfg && cfg.browser && cfg.browser.attachUrl;
    if (typeof value === "string" && /^https?:\/\/(127\.0\.0\.1|localhost)(:\d{1,5})?$/.test(value.trim())) {
      return value.trim();
    }
  } catch {
    // sem config legível: sem attach.
  }
  return "";
}

// Janela própria do bot quando o navegador do usuário não está com a porta:
// ligado por padrão, desligável em Configurações (browser.ownFallback).
function cfgOwnFallback() {
  try {
    const cfg = JSON.parse(readFileSync(path.join(ROOT, "config.json"), "utf8"));
    return !(cfg && cfg.browser && cfg.browser.ownFallback === false);
  } catch {
    return true;
  }
}

const opts = parseArgs(process.argv.slice(2));
if (opts.help) {
  console.log("Uso: node scripts/browser-relay.mjs [--port 19989] [--visible] [--profile main]");
  process.exit(0);
}
const profileName = /^[a-zA-Z0-9_-]{1,40}$/.test(opts.profile) ? opts.profile : configuredProfile();

// Cerca de geração (fencing): só uma instância do relay usa o perfil por vez.
// Uma instância antiga não sobrescreve o estado de uma mais nova.
const fenceProfileDir = path.join(ROOT, "data", "browser-profile", profileName);
const profileFence = acquireProfileFence(fenceProfileDir);
if (!profileFence.ok) {
  const holderPid = profileFence.holder && profileFence.holder.pid;
  console.error(`[browser-relay] o perfil "${profileName}" já está em uso por outra instância (pid ${holderPid}). Encerre a outra antes de iniciar.`);
  process.exit(1);
}

function relayError(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function browserCandidates() {
  const envExe = process.env.OPIN_BROWSER_EXE || "";
  const pf = process.env.ProgramFiles || "C:\\Program Files";
  const pf86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
  const local = process.env.LOCALAPPDATA || "";
  // Helium primeiro: é o navegador do usuário, então a janela do bot abre nele.
  // Sem Helium instalado, cai para Edge e depois Chrome.
  return [
    envExe,
    local ? path.join(local, "imput", "Helium", "Application", "chrome.exe") : "",
    local ? path.join(local, "Helium", "Application", "chrome.exe") : "",
    path.join(pf, "Helium", "Application", "chrome.exe"),
    path.join(pf86, "Helium", "Application", "chrome.exe"),
    path.join(pf86, "Microsoft", "Edge", "Application", "msedge.exe"),
    path.join(pf, "Microsoft", "Edge", "Application", "msedge.exe"),
    path.join(pf, "Google", "Chrome", "Application", "chrome.exe"),
    path.join(pf86, "Google", "Chrome", "Application", "chrome.exe"),
    local ? path.join(local, "Google", "Chrome", "Application", "chrome.exe") : "",
  ].filter(Boolean);
}

// ---------- navegador e CDP ----------

let browserChild = null;
let browserPort = 0;
let browserLaunch = null;
let launchVisible = false;
// Navegador já aberto do usuário: quando o attach responde, o relay usa a
// instância dele e não lança outra. botWindowId guarda a janela do bot.
let attachUrl = String(opts.attach || "").trim() || configuredAttach();
let attached = false;
let browseGroup = opts.group === true;
const takeover = { on: false, reason: "", since: 0 };
let takeoverTabId = "";

// Aba de instruções do OPIN BOT. Servida em HTTP para poder entrar no grupo
// de abas da extensão browse; o data: não é agrupável.
const HANDOFF_HTML =
  "<!doctype html><meta charset=utf-8><title>OPIN BOT · navegador</title>" +
  "<style>body{font:16px/1.5 system-ui;background:#111;color:#eee;display:grid;place-items:center;height:100vh;margin:0}" +
  "main{max-width:560px;padding:32px}h1{font-size:20px}p{margin:12px 0}</style>" +
  "<main><h1>OPIN BOT</h1>" +
  "<p>Esta janela é do OPIN BOT. Você está no controle.</p>" +
  "<p>Faça o login ou o captcha nas outras abas. Quando terminar, volte ao OPIN BOT e clique em Já fiz, liberar.</p>" +
  "<p>O bot não age no navegador enquanto você controla.</p></main>";

function instructionsUrl() {
  return "http://127.0.0.1:" + opts.port + "/handoff";
}

function takeoverDisable() {
  takeover.on = false;
  takeover.reason = "";
  takeover.since = 0;
}

async function takeoverCaptureTabs() {
  if (!browserChild || browserChild.exitCode !== null || !browserPort) return [];
  try {
    const targets = await listTargets();
    return targets
      .filter(
        (entry) =>
          entry.type === "page" &&
          typeof entry.url === "string" &&
          entry.url &&
          entry.url !== "about:blank" &&
          !entry.url.startsWith("data:") &&
          entry.url !== instructionsUrl(),
      )
      .map((entry) => entry.url);
  } catch {
    return [];
  }
}

function stopBrowser() {
  const child = browserChild;
  browserChild = null;
  browserPort = 0;
  takeoverTabId = "";
  attached = false;
  if (!child || child.exitCode !== null) return;
  try {
    if (process.platform === "win32") {
      spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
    } else {
      child.kill("SIGKILL");
    }
  } catch {
    // processo já saiu.
  }
}

async function fetchJson(url, timeoutMs = CDP_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { method: "GET", signal: controller.signal, redirect: "manual" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function launchBrowser(visible = launchVisible) {
  stopBrowser();
  launchVisible = Boolean(visible);
  const exe = browserCandidates().find((candidate) => existsSync(candidate));
  if (!exe) {
    throw relayError("Nenhum navegador Chromium encontrado. Instale um navegador Chromium ou defina OPIN_BROWSER_EXE.", 503);
  }

  const profileDir = path.join(ROOT, "data", "browser-profile", profileName);
  mkdirSync(profileDir, { recursive: true });
  const activePortFile = path.join(profileDir, "DevToolsActivePort");
  try {
    rmSync(activePortFile, { force: true });
  } catch {
    // arquivo antigo ausente ou travado; o teste abaixo decide.
  }

  const args = [
    "--remote-debugging-port=0",
    `--user-data-dir=${profileDir}`,
    "--remote-allow-origins=*",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-gpu",
    "--disable-extensions",
    "--mute-audio",
    "--disable-sync",
    "--disable-component-update",
    "--window-size=1366,900",
  ];
  if (!visible) args.push("--headless=new");
  args.push("about:blank");

  const child = spawn(exe, args, { stdio: "ignore", windowsHide: !visible });
  browserChild = child;
  child.on("error", () => {
    if (browserChild === child) {
      browserChild = null;
      browserPort = 0;
    }
  });
  child.on("exit", () => {
    if (browserChild === child) {
      browserChild = null;
      browserPort = 0;
    }
  });

  const deadline = Date.now() + READY_TIMEOUT_MS;
  let port = 0;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      stopBrowser();
      throw relayError("O navegador fechou antes de abrir a porta de depuração.", 502);
    }
    try {
      const raw = await readFile(activePortFile, "utf8");
      const first = raw.split(/\r?\n/)[0].trim();
      const parsed = Number(first);
      if (Number.isInteger(parsed) && parsed > 0 && parsed < 65536) {
        port = parsed;
        break;
      }
    } catch {
      // arquivo ainda não existe.
    }
    await sleep(100);
  }
  if (!port) {
    stopBrowser();
    throw relayError("O navegador não abriu a porta de depuração a tempo.", 504);
  }

  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      stopBrowser();
      throw relayError("O navegador fechou durante a inicialização.", 502);
    }
    try {
      const version = await fetchJson(`http://${HOST}:${port}/json/version`, 1000);
      if (version && typeof version.webSocketDebuggerUrl === "string" && version.webSocketDebuggerUrl) {
        browserPort = port;
        return port;
      }
    } catch {
      // endpoint ainda subindo.
    }
    await sleep(100);
  }
  stopBrowser();
  throw relayError("O navegador não respondeu ao CDP a tempo.", 504);
}

async function attachProbe() {
  if (!attachUrl) return 0;
  try {
    const base = attachUrl.replace(/\/+$/, "");
    const info = await fetchJson(base + "/json/version", 3000);
    const wsUrl = info && info.webSocketDebuggerUrl;
    if (typeof wsUrl !== "string" || !wsUrl) return 0;
    const m = /:(\d+)\//.exec(wsUrl);
    return m ? Number(m[1]) : Number(new URL(base).port || 0);
  } catch {
    return 0;
  }
}

// Tenta usar o navegador já aberto do usuário. Devolve true quando está ligado.
async function tryAttach() {
  if (!attachUrl) return false;
  if (attached && browserPort > 0) {
    const still = await attachProbe();
    if (still) {
      browserPort = still;
      return true;
    }
    attached = false;
    browserPort = 0;
    return false;
  }
  const port = await attachProbe();
  if (!port) return false;
  attached = true;
  browserChild = null;
  browserPort = port;
  launchVisible = true;
  return true;
}

let lastBrowserMode = "";
let browseCache = { at: 0, ok: false };

// A extensão do browse abre abas no navegador real do usuário sem porta de
// depuração. Estado em cache curto para não pagar o custo em cada ação.
async function browseExtensionReady() {
  if (Date.now() - browseCache.at < 30000) return browseCache.ok;
  const ok = await new Promise((resolve) => {
    let out = "";
    let child;
    try {
      child = spawn("browse.exe", ["status", "--json"], { stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
    } catch {
      return resolve(false);
    }
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {}
      resolve(false);
    }, 8000);
    child.stdout.on("data", (d) => {
      out += d.toString("utf8");
    });
    child.on("error", () => {
      clearTimeout(timer);
      resolve(false);
    });
    child.on("exit", () => {
      clearTimeout(timer);
      try {
        const info = JSON.parse(out);
        resolve(info && info.connected === true && info.extension && info.extension.connected === true);
      } catch {
        resolve(false);
      }
    });
  });
  browseCache = { at: Date.now(), ok };
  return ok;
}

// Abre a URL na aba do navegador do usuário pela extensão. Devolve o id da aba
// ou null quando a extensão não está disponível.
function browseExtensionOpen(url) {
  return new Promise((resolve) => {
    let out = "";
    let done = false;
    let child;
    try {
      child = spawn("browse.exe", ["navigate", url, "--group", "OPIN BOT", "--keepOpen"], {
        stdio: ["ignore", "pipe", "ignore"],
        windowsHide: true,
      });
    } catch {
      return resolve(null);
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
        const info = JSON.parse(m[0]);
        return info && info.tab ? info : null;
      } catch {
        return null;
      }
    };
    const timer = setTimeout(() => finish(parse()), 25000);
    child.stdout.on("data", (d) => {
      out += d.toString("utf8");
      const info = parse();
      if (info) finish(info);
    });
    child.on("error", () => finish(null));
    child.on("exit", () => finish(parse()));
  });
}

async function ensureBrowser() {
  if (await tryAttach()) {
    lastBrowserMode = "attach";
    return browserPort;
  }
  // Navegador do usuário configurado mas sem a porta: tenta abrir ele mesmo
  // com a flag. Se já houver uma instância comum rodando, o pedido é entregue
  // a ela e a porta continua fechada; nesse caso abre uma janela do bot.
  if (attachUrl) {
    const exe = browserCandidates().find((candidate) => existsSync(candidate));
    if (exe) {
      const port = Number(new URL(attachUrl).port || 9222);
      try {
        const child = spawn(exe, [`--remote-debugging-port=${port}`, "about:blank"], {
          stdio: "ignore",
          windowsHide: false,
          detached: true,
        });
        child.unref();
      } catch {
        // sem exe: cai para a janela do bot.
      }
      for (let i = 0; i < 20; i++) {
        const up = await attachProbe();
        if (up) {
          attached = true;
          browserChild = null;
          browserPort = up;
          launchVisible = true;
          lastBrowserMode = "attach";
          return browserPort;
        }
        await sleep(150);
      }
    }
    // Sem porta de depuração: abre a janela do bot, visível, para a ação não
    // morrer. O usuário vê e pode logar nela; a mensagem explica o motivo.
    if (cfgOwnFallback()) {
      if (browserChild && browserChild.exitCode === null && browserPort > 0) {
        lastBrowserMode = "own";
        return browserPort;
      }
      if (browserLaunch) {
        const port = await browserLaunch;
        lastBrowserMode = "own";
        return port;
      }
      browserLaunch = launchBrowser(true).finally(() => {
        browserLaunch = null;
      });
      const port = await browserLaunch;
      lastBrowserMode = "own";
      return port;
    }
    throw relayError(
      "O navegador configurado em " + attachUrl + " não respondeu. Feche-o por completo e abra pelo atalho com a porta de depuração.",
      503,
    );
  }
  if (browserChild && browserChild.exitCode === null && browserPort > 0) {
    lastBrowserMode = "own";
    return browserPort;
  }
  if (browserLaunch) {
    const port = await browserLaunch;
    lastBrowserMode = "own";
    return port;
  }
  browserLaunch = launchBrowser().finally(() => {
    browserLaunch = null;
  });
  const port = await browserLaunch;
  lastBrowserMode = "own";
  return port;
}

function openWebSocket(url, timeoutMs = CDP_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    if (typeof WebSocket !== "function") {
      reject(new Error("WebSocket global indisponível; o relay pede Node 22 ou superior."));
      return;
    }
    let ws;
    try {
      ws = new WebSocket(url);
    } catch (err) {
      reject(err);
      return;
    }
    const timer = setTimeout(() => {
      try {
        ws.close();
      } catch {
        // já fechado.
      }
      reject(new Error("Tempo esgotado ao conectar no navegador"));
    }, timeoutMs);
    ws.addEventListener(
      "open",
      () => {
        clearTimeout(timer);
        resolve(ws);
      },
      { once: true },
    );
    ws.addEventListener(
      "error",
      () => {
        clearTimeout(timer);
        reject(new Error("Falha ao conectar no navegador"));
      },
      { once: true },
    );
  });
}

function cdpClient(ws) {
  let nextId = 0;
  const pending = new Map();

  const failPending = (message) => {
    for (const entry of pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(new Error(message));
    }
    pending.clear();
  };

  ws.addEventListener("message", (event) => {
    let msg;
    try {
      const raw = typeof event.data === "string" ? event.data : String(event.data);
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (!msg || typeof msg.id !== "number") return;
    const entry = pending.get(msg.id);
    if (!entry) return;
    pending.delete(msg.id);
    clearTimeout(entry.timer);
    if (msg.error) entry.reject(new Error(msg.error.message || "Erro CDP"));
    else entry.resolve(msg.result || {});
  });
  ws.addEventListener("close", () => failPending("Conexão CDP fechada"), { once: true });
  ws.addEventListener("error", () => failPending("Erro na conexão CDP"), { once: true });

  function send(method, params = {}, timeoutMs = CDP_TIMEOUT_MS) {
    return new Promise((resolve, reject) => {
      if (ws.readyState !== 1) {
        reject(new Error("Conexão CDP fechada"));
        return;
      }
      const id = ++nextId;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error("Tempo esgotado no comando " + method));
      }, timeoutMs);
      pending.set(id, { resolve, reject, timer });
      try {
        ws.send(JSON.stringify({ id, method, params }));
      } catch (err) {
        pending.delete(id);
        clearTimeout(timer);
        reject(err);
      }
    });
  }

  function close() {
    failPending("Conexão CDP encerrada");
    try {
      ws.close();
    } catch {
      // já fechado.
    }
  }

  return { send, close };
}

async function listTargets() {
  if (!browserPort) return [];
  const list = await fetchJson(`http://${HOST}:${browserPort}/json/list`, 5000);
  if (!Array.isArray(list)) return [];
  return list.filter((entry) => entry && entry.type === "page" && typeof entry.id === "string");
}

async function pageEvaluate(tabId, expression) {
  if (!browserPort) {
    throw relayError("Aba não encontrada: " + tabId, 404);
  }
  let targets;
  try {
    targets = await listTargets();
  } catch {
    stopBrowser();
    throw relayError("Navegador não respondeu", 502);
  }
  const target = targets.find((entry) => entry.id === tabId);
  if (!target) throw relayError("Aba não encontrada: " + tabId, 404);
  if (!target.webSocketDebuggerUrl) throw relayError("Aba sem WebSocket de depuração", 502);

  const ws = await openWebSocket(target.webSocketDebuggerUrl);
  const cdp = cdpClient(ws);
  try {
    const out = await cdp.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (out.exceptionDetails) {
      const details = out.exceptionDetails;
      const description =
        (details.exception && (details.exception.description || details.exception.value)) ||
        details.text ||
        "Erro ao executar na página";
      throw relayError(String(description).slice(0, 300), 500);
    }
    return out.result ? out.result.value : undefined;
  } finally {
    cdp.close();
  }
}

function readExpression() {
  return `(() => {
    const root = document.body || document.documentElement;
    const text = root ? (root.innerText || root.textContent || "") : "";
    return {
      url: String(location.href || ""),
      title: String(document.title || ""),
      text: String(text).slice(0, ${MAX_READ_CHARS})
    };
  })()`;
}

function clickExpression(selector) {
  return `(() => {
    const selector = ${JSON.stringify(selector)};
    const el = document.querySelector(selector);
    if (!el) return { ok: false, error: "Elemento não encontrado: " + selector };
    try { el.scrollIntoView({ block: "center", inline: "center" }); } catch (e) {}
    if (typeof el.click === "function") el.click();
    else el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    return { ok: true };
  })()`;
}

function typeExpression(selector, text) {
  return `(() => {
    const selector = ${JSON.stringify(selector)};
    const text = ${JSON.stringify(text)};
    const el = document.querySelector(selector);
    if (!el) return { ok: false, error: "Elemento não encontrado: " + selector };
    try { el.focus(); } catch (e) {}
    const tag = el.tagName;
    const proto = tag === "TEXTAREA" ? HTMLTextAreaElement.prototype : tag === "INPUT" ? HTMLInputElement.prototype : null;
    const descriptor = proto ? Object.getOwnPropertyDescriptor(proto, "value") : null;
    if (descriptor && typeof descriptor.set === "function") descriptor.set.call(el, text);
    else if ("value" in el) el.value = text;
    else if (el.isContentEditable) el.textContent = text;
    else return { ok: false, error: "Elemento não aceita texto" };
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return { ok: true };
  })()`;
}

function submitExpression(selector) {
  return `(() => {
    const selector = ${JSON.stringify(selector)};
    const el = document.querySelector(selector);
    if (!el) return { ok: false, error: "Elemento não encontrado: " + selector };
    const tag = el.tagName;
    const isSubmitControl = tag === "BUTTON" || (tag === "INPUT" && /^(submit|image)$/i.test(el.type || ""));
    if (isSubmitControl) {
      el.click();
      return { ok: true };
    }
    const form = tag === "FORM" ? el : (el.form || (typeof el.closest === "function" ? el.closest("form") : null));
    if (form) {
      if (typeof form.requestSubmit === "function") {
        try { form.requestSubmit(); return { ok: true }; } catch (e) {}
      }
      try { form.submit(); return { ok: true }; } catch (e) {}
      return { ok: false, error: "Não foi possível enviar o formulário" };
    }
    if (typeof el.click === "function") el.click();
    return { ok: true };
  })()`;
}

async function waitForReady(tabId) {
  const started = Date.now();
  const deadline = started + READY_TIMEOUT_MS;
  let lastError = "";
  while (Date.now() < deadline) {
    try {
      const state = await pageEvaluate(tabId, "({ ready: document.readyState, url: String(location.href || '') })");
      const ready = state && state.ready;
      const url = state && state.url;
      if (url && url !== "about:blank") {
        if (ready === "complete") return;
        if (ready === "interactive" && Date.now() - started > 3000) return;
      }
    } catch (err) {
      lastError = err && err.message ? err.message : "";
    }
    await sleep(150);
  }
  throw relayError("A página não terminou de carregar" + (lastError ? ": " + lastError : ""), 504);
}

// Abre a aba pelo CLI do browse, para a extensão agrupar as abas do agente na
// janela atual. Devolve o id do alvo novo, ou "" para o fallback por CDP.
async function browseNavigate(url) {
  let before;
  try {
    before = new Set((await listTargets()).map((entry) => entry.id));
  } catch {
    return "";
  }
  let failed = false;
  let child;
  try {
    child = spawn("browse.exe", ["navigate", String(url)], { stdio: "ignore", windowsHide: true });
  } catch {
    return "";
  }
  child.on("error", () => {
    failed = true;
  });
  child.on("exit", (code) => {
    if (code !== 0) failed = true;
  });
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    await sleep(400);
    if (failed) return "";
    try {
      const targets = await listTargets();
      const fresh = targets.find((entry) => entry.id && !before.has(entry.id));
      if (fresh) return fresh.id;
    } catch {
      // sem lista: tenta de novo até o prazo.
    }
  }
  return "";
}

async function openUrl(url) {
  const port = await ensureBrowser();
  if (attached && browseGroup) {
    const viaBrowse = await browseNavigate(url);
    if (viaBrowse) return viaBrowse;
  }
  const version = await fetchJson(`http://${HOST}:${port}/json/version`, 5000);
  const browserWsUrl = version && version.webSocketDebuggerUrl;
  if (typeof browserWsUrl !== "string" || browserWsUrl === "") {
    throw relayError("Navegador sem WebSocket de controle", 502);
  }
  const ws = await openWebSocket(browserWsUrl);
  const cdp = cdpClient(ws);
  let targetId = "";
  try {
    // Anexado ao navegador do usuário, a aba nasce na janela atual. Sem
    // newWindow: nada de janela nova ao fundo. Grupo nativo de abas não é
    // scriptável via CDP sem extensão; a aba fica identificada pelo título.
    const created = await cdp.send("Target.createTarget", { url, background: false });
    targetId = created && typeof created.targetId === "string" ? created.targetId : "";
  } finally {
    cdp.close();
  }
  if (!targetId) throw relayError("Navegador não criou a aba", 502);
  await waitForReady(targetId);
  return targetId;
}

// Traz a aba para a frente, o que também levanta a janela do navegador.
async function activateTarget(targetId) {
  try {
    if (!targetId || !browserPort) return;
    const version = await fetchJson(`http://${HOST}:${browserPort}/json/version`, 5000);
    const ws = await openWebSocket(version.webSocketDebuggerUrl);
    const cdp = cdpClient(ws);
    try {
      await cdp.send("Target.activateTarget", { targetId });
    } finally {
      cdp.close();
    }
  } catch {
    // sem foco: a janela ainda abre, só pode não vir para frente.
  }
}

async function ensureInstructionsTab() {
  try {
    if (takeoverTabId) {
      const targets = await listTargets();
      if (targets.some((entry) => entry.targetId === takeoverTabId)) {
        await activateTarget(takeoverTabId);
        return takeoverTabId;
      }
    }
    takeoverTabId = await openUrl(instructionsUrl());
    await activateTarget(takeoverTabId);
    return takeoverTabId;
  } catch {
    return "";
  }
}

async function takeoverEnable(reason) {
  if (takeover.on) return true;
  if (await tryAttach()) {
    // Navegador do usuário: não relança, só entrega a janela do bot e o foco.
    await ensureInstructionsTab();
    takeover.on = true;
    takeover.reason = String(reason || "").trim().slice(0, 200);
    takeover.since = Date.now();
    return true;
  }
  if (attachUrl) {
    throw relayError("O navegador configurado em " + attachUrl + " não respondeu. Abra-o com a porta de depuração ou limpe o campo em Configurações.", 503);
  }
  const urls = await takeoverCaptureTabs();
  launchVisible = true;
  try {
    await launchBrowser(true);
  } catch (err) {
    launchVisible = false;
    throw err;
  }
  await Promise.all(
    urls.slice(0, 20).map(async (url) => {
      try {
        await openUrl(url);
      } catch {
        // aba não recriada: o perfil preserva o login, a URL continua acessível.
      }
    }),
  );
  await ensureInstructionsTab();
  takeover.on = true;
  takeover.reason = String(reason || "").trim().slice(0, 200);
  takeover.since = Date.now();
  return true;
}

function takeoverStatus() {
  return {
    on: takeover.on,
    reason: takeover.reason,
    visible: launchVisible,
    attached,
    since: takeover.since ? new Date(takeover.since).toISOString() : null,
  };
}

// ---------- validação e HTTP ----------

function requireString(value, name, max, allowEmpty = false) {
  if (typeof value !== "string") throw relayError(name + " deve ser texto", 400);
  if (!allowEmpty && value.trim() === "") throw relayError(name + " obrigatório", 400);
  if (value.length > max) throw relayError(name + " excede " + max + " caracteres", 400);
  return value;
}

function requireTabId(value) {
  return requireString(value, "tabId", 200).trim();
}

function requireSelector(value) {
  return requireString(value, "selector", MAX_SELECTOR);
}

function validateHttpUrl(value) {
  const raw = requireString(value, "url", MAX_URL);
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw relayError("url inválida", 400);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw relayError("url precisa ser http ou https", 400);
  }
  return parsed.href;
}

function sendJson(res, status, payload) {
  if (res.writableEnded) return;
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const type = String(req.headers["content-type"] || "").toLowerCase();
    if (!type.includes("application/json")) {
      reject(relayError("Content-Type deve ser application/json", 415));
      req.resume();
      return;
    }
    const chunks = [];
    let size = 0;
    let tooLarge = false;
    let settled = false;
    const fail = (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    };
    req.on("data", (chunk) => {
      if (settled) return;
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        tooLarge = true;
        chunks.length = 0;
        return;
      }
      if (!tooLarge) chunks.push(chunk);
    });
    req.on("end", () => {
      if (settled) return;
      if (tooLarge) return fail(relayError("Corpo muito grande", 413));
      if (size === 0) {
        settled = true;
        resolve({});
        return;
      }
      let parsed;
      try {
        parsed = JSON.parse(Buffer.concat(chunks, size).toString("utf8"));
      } catch {
        return fail(relayError("JSON inválido", 400));
      }
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return fail(relayError("JSON deve ser um objeto", 400));
      }
      settled = true;
      resolve(parsed);
    });
    req.on("error", () => fail(relayError("Falha ao ler a requisição", 400)));
  });
}

const MUTATOR_ROUTES = new Set(["/open", "/click", "/type", "/submit"]);

const server = http.createServer(async (req, res) => {
  try {
    const route = new URL(req.url || "/", "http://127.0.0.1").pathname;

    if (takeover.on && MUTATOR_ROUTES.has(route)) {
      req.resume();
      sendJson(res, 423, { error: "Navegador sob controle humano. Encerrar o controle para retomar as ações do bot." });
      return;
    }

    if (route === "/health") {
      if (req.method !== "GET") return sendJson(res, 405, { error: "Método não permitido" });
      return sendJson(res, 200, { ok: true });
    }

    if (route === "/handoff") {
      if (req.method !== "GET") return sendJson(res, 405, { error: "Método não permitido" });
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      res.end(HANDOFF_HTML);
      return;
    }

    if (route === "/tabs") {
      if (req.method !== "GET") return sendJson(res, 405, { error: "Método não permitido" });
      let tabs = [];
      try {
        const targets = await listTargets();
        tabs = targets.map((entry) => ({
          id: entry.id,
          url: typeof entry.url === "string" ? entry.url : "",
          title: typeof entry.title === "string" ? entry.title : "",
        }));
      } catch {
        stopBrowser();
      }
      return sendJson(res, 200, { tabs });
    }

    if (route === "/takeover") {
      if (req.method === "GET") return sendJson(res, 200, takeoverStatus());
      if (req.method !== "POST") return sendJson(res, 405, { error: "Método não permitido" });
      const body = await readJsonBody(req);
      if (body.enable === true) {
        await takeoverEnable(body.reason);
        return sendJson(res, 200, takeoverStatus());
      }
      if (body.enable === false) {
        takeoverDisable();
        return sendJson(res, 200, takeoverStatus());
      }
      return sendJson(res, 400, { error: "enable precisa ser true ou false" });
    }

    if (route === "/open" || route === "/read" || route === "/click" || route === "/type" || route === "/submit") {
      if (req.method !== "POST") return sendJson(res, 405, { error: "Método não permitido" });
      const body = await readJsonBody(req);

      if (route === "/open") {
        const target = validateHttpUrl(body.url);
        // Sem porta de depuração, a extensão abre no navegador real do usuário.
        if (!(await tryAttach()) && attachUrl && (await browseExtensionReady())) {
          const viaExt = await browseExtensionOpen(target);
          if (viaExt) {
            return sendJson(res, 200, {
              tabId: String(viaExt.tab),
              mode: "extension",
              note: "Aberto no seu navegador pela extensão.",
            });
          }
        }
        const tabId = await openUrl(target);
        // Traz a aba aberta para a frente: o usuário acompanha o bot trabalhando.
        await activateTarget(tabId);
        const note =
          lastBrowserMode === "own" && attachUrl
            ? "Abri uma janela do OPIN BOT porque o seu navegador configurado não estava com a porta de depuração aberta. Para usar o seu, feche-o por completo e abra pelo atalho."
            : "";
        return sendJson(res, 200, { tabId, mode: lastBrowserMode || "own", note });
      }

      const tabId = requireTabId(body.tabId);

      if (route === "/read") {
        const out = await pageEvaluate(tabId, readExpression());
        const value = out && typeof out === "object" ? out : {};
        return sendJson(res, 200, {
          url: typeof value.url === "string" ? value.url : "",
          title: typeof value.title === "string" ? value.title : "",
          text: typeof value.text === "string" ? value.text : "",
        });
      }

      if (route === "/click") {
        const selector = requireSelector(body.selector);
        const out = await pageEvaluate(tabId, clickExpression(selector));
        if (!out || out.ok !== true) throw relayError((out && out.error) || "Elemento não encontrado", 404);
        return sendJson(res, 200, { ok: true });
      }

      if (route === "/type") {
        const selector = requireSelector(body.selector);
        const text = requireString(body.text, "text", MAX_TEXT, true);
        const out = await pageEvaluate(tabId, typeExpression(selector, text));
        if (!out || out.ok !== true) throw relayError((out && out.error) || "Falha ao digitar", 400);
        return sendJson(res, 200, { ok: true });
      }

      const selector = requireSelector(body.selector);
      const out = await pageEvaluate(tabId, submitExpression(selector));
      if (!out || out.ok !== true) throw relayError((out && out.error) || "Falha ao enviar", 404);
      return sendJson(res, 200, { ok: true });
    }

    return sendJson(res, 404, { error: "Rota não encontrada" });
  } catch (err) {
    const status = Number.isInteger(err && err.status) ? err.status : 500;
    const message = err && err.message ? err.message : "Erro interno";
    sendJson(res, status, { error: String(message).slice(0, 400) });
  }
});

server.requestTimeout = 45000;
server.headersTimeout = 15000;
server.keepAliveTimeout = 5000;
server.on("error", (err) => {
  if (err && err.code === "EADDRINUSE") {
    console.error(`[browser-relay] porta ${opts.port} já está em uso`);
  } else {
    console.error("[browser-relay] erro:", err && err.message ? err.message : err);
  }
  process.exit(1);
});

const takeoverTimer = setInterval(() => {
  if (takeover.on && Date.now() - takeover.since > TAKEOVER_IDLE_MS) {
    console.log("[browser-relay] takeover encerrado por tempo de inatividade");
    takeoverDisable();
  }
}, 30000);
takeoverTimer.unref();

server.listen(opts.port, HOST, () => {
  console.log(`[browser-relay] ouvindo em http://${HOST}:${opts.port} (perfil ${profileName})`);
});

let closing = false;
function shutdown() {
  if (closing) return;
  closing = true;
  stopBrowser();
  releaseProfileFence(fenceProfileDir, profileFence.generation);
  try {
    server.close(() => process.exit(0));
  } catch {
    process.exit(0);
  }
  const timer = setTimeout(() => process.exit(0), 1000);
  if (timer.unref) timer.unref();
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
process.on("SIGBREAK", shutdown);
