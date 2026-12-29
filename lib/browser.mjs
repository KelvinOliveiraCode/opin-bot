// Cliente do relay de navegador local do OPIN BOT.
//
// O relay é um processo separado que controla o navegador de verdade. Este módulo
// só fala HTTP com ele e não conhece o navegador. Sem dependências, sem estado global,
// sem efeito colateral: tudo entra pelo factory e sai pelas respostas.
//
// CONTRATO HTTP ESPERADO DO RELAY
// Base: {relayUrl} (ex.: http://127.0.0.1:19989). Todas as rotas fora /health exigem
// Content-Type: application/json no corpo enviado; o relay responde JSON em UTF-8.
//
//   GET  /health
//        -> 200 { ok: true }
//
//   GET  /tabs
//        -> 200 { tabs: [ { id: string, url: string, title: string }, ... ] }
//
//   POST /open    { url: string }
//        -> 200 { tabId: string }
//        o relay abre a url numa aba e devolve o identificador da aba.
//
//   POST /read    { tabId: string }
//        -> 200 { url: string, title: string, text: string }
//        text é o conteúdo textual da página, sem html.
//
//   POST /click   { tabId: string, selector: string }
//        -> 200 { ok: true }
//
//   POST /type    { tabId: string, selector: string, text: string }
//        -> 200 { ok: true }
//
//   POST /submit  { tabId: string, selector: string }
//        -> 200 { ok: true }
//
//   GET  /takeover
//        -> 200 { on: boolean, reason: string, visible: boolean, since: string|null }
//
//   POST /takeover { enable: boolean, reason?: string }
//        -> 200 { on: boolean, reason: string, visible: boolean, since: string|null }
//        enable true relança o navegador visível (preservando abas existentes)
//        e bloqueia /open /click /type /submit com 423 até enable false.
//
// Erros: qualquer status fora de 2xx é erro. O corpo de erro pode vir como
// { error: string } e, quando presente, essa mensagem é propagada no erro tipado.
// O cliente nunca redireciona (redirect manual) e nunca aceita resposta maior que maxBytes.

import { assertSafeUrl } from "./sandbox.mjs";

const DEFAULT_TIMEOUT_MS = 15000;
const DEFAULT_MAX_BYTES = 2 * 1024 * 1024;
const MIN_TIMEOUT_MS = 1000;
const MAX_TIMEOUT_MS = 120000;
const MIN_MAX_BYTES = 1024;
const MAX_MAX_BYTES = 32 * 1024 * 1024;
const TIMEOUT_MESSAGE = "Tempo esgotado";
const ABORTED_MESSAGE = "Requisição abortada";
const MAX_TEXT_FIELD = 20000;

function clampInt(value, min, max, fallback) {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  const int = Math.trunc(value);
  if (int < min) return min;
  if (int > max) return max;
  return int;
}

// O relay roda em loopback por design, então relayUrl não passa pelo bloqueio de host
// privado. O que nunca pode ser privado é a URL que o navegador vai abrir.
function parseRelayUrl(relayUrl) {
  if (typeof relayUrl !== "string" || relayUrl.trim() === "") {
    throw browserError("relayUrl obrigatória", 0);
  }
  let url;
  try {
    url = new URL(relayUrl.trim());
  } catch {
    throw browserError("relayUrl inválida", 0);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw browserError("Protocolo do relay não permitido: " + url.protocol, 0);
  }
  url.search = "";
  url.hash = "";
  return url.href.replace(/\/+$/, "");
}

function browserError(message, status, options = {}) {
  const err = new Error(message);
  err.status = typeof status === "number" ? status : 0;
  if (options.name) err.name = options.name;
  if (options.code) err.code = options.code;
  return err;
}

function abortError() {
  return browserError(TIMEOUT_MESSAGE, 0, { name: "AbortError", code: "ABORT_ERR" });
}

function stringOr(value, fallback) {
  return typeof value === "string" ? value : fallback;
}

function requireTabId(tabId) {
  if (typeof tabId !== "string" || tabId.trim() === "") {
    throw browserError("tabId obrigatório", 0);
  }
  return tabId.trim();
}

function requireSelector(selector) {
  if (typeof selector !== "string" || selector.trim() === "") {
    throw browserError("selector obrigatório", 0);
  }
  return selector;
}

function shortMessage(err, aborted) {
  if (aborted) return TIMEOUT_MESSAGE;
  if (err && (err.name === "AbortError" || err.name === "TimeoutError" || err.code === "ABORT_ERR")) {
    return TIMEOUT_MESSAGE;
  }
  const message = err && typeof err.message === "string" ? err.message.trim() : "";
  return message === "" ? "Falha na requisição" : message.slice(0, 200);
}

async function readBodyLimited(response, maxBytes, signal) {
  const parts = [];
  let bytes = 0;
  let truncated = false;
  const body = response && response.body;

  if (body && typeof body.getReader === "function") {
    const reader = body.getReader();
    try {
      while (true) {
        if (signal.aborted) throw abortError();
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;
        const chunk = value instanceof Uint8Array ? value : new Uint8Array(value);
        const remaining = maxBytes - bytes;
        if (chunk.byteLength > remaining) {
          if (remaining > 0) {
            parts.push(Buffer.from(chunk.subarray(0, remaining)));
            bytes += remaining;
          }
          truncated = true;
          break;
        }
        parts.push(Buffer.from(chunk));
        bytes += chunk.byteLength;
        if (bytes >= maxBytes) {
          truncated = true;
          break;
        }
      }
    } finally {
      try {
        await reader.cancel();
      } catch {
        // stream já fechado ou corpo consumido.
      }
    }
  } else if (response && typeof response.arrayBuffer === "function") {
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.byteLength > maxBytes) {
      truncated = true;
      parts.push(buffer.subarray(0, maxBytes));
      bytes = maxBytes;
    } else {
      parts.push(buffer);
      bytes = buffer.byteLength;
    }
  }

  if (truncated) {
    throw browserError("Resposta do relay excedeu maxBytes", 0, { code: "EBODY" });
  }
  return bytes === 0 ? "" : new TextDecoder("utf-8").decode(Buffer.concat(parts, bytes));
}

export function createBrowserRelay(options = {}) {
  const opts = options && typeof options === "object" ? options : {};
  const fetchImpl = opts.fetchImpl === undefined ? globalThis.fetch : opts.fetchImpl;
  const timeoutMs = clampInt(opts.timeoutMs, MIN_TIMEOUT_MS, MAX_TIMEOUT_MS, DEFAULT_TIMEOUT_MS);
  const maxBytes = clampInt(opts.maxBytes, MIN_MAX_BYTES, MAX_MAX_BYTES, DEFAULT_MAX_BYTES);
  const allowPrivateHosts = opts.allowPrivateHosts === true;
  const requireApproval = typeof opts.requireApproval === "function" ? opts.requireApproval : null;
  const baseUrl = parseRelayUrl(opts.relayUrl);

  if (typeof fetchImpl !== "function") {
    throw browserError("fetch indisponível", 0);
  }

  async function request(method, path, body) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    if (typeof timer.unref === "function") timer.unref();

    try {
      const init = {
        method,
        signal: controller.signal,
        redirect: "manual",
        headers: { Accept: "application/json" },
      };
      if (body !== undefined) {
        init.headers["Content-Type"] = "application/json";
        init.body = JSON.stringify(body);
      }

      let response;
      try {
        response = await fetchImpl(baseUrl + path, init);
      } catch (err) {
        if (controller.signal.aborted) throw abortError();
        throw browserError(shortMessage(err, false), 0, { code: "ENETWORK" });
      }

      if (!response || typeof response.status !== "number") {
        throw browserError("Resposta inválida do relay", 0);
      }

      const raw = await readBodyLimited(response, maxBytes, controller.signal);
      const status = response.status;
      let parsed = null;
      if (raw !== "") {
        try {
          parsed = JSON.parse(raw);
        } catch {
          parsed = null;
        }
      }

      if (status < 200 || status >= 300) {
        const message =
          parsed && typeof parsed.error === "string" && parsed.error.trim() !== ""
            ? parsed.error.trim()
            : "HTTP " + status;
        throw browserError(message, status);
      }

      if (parsed === null) {
        throw browserError("Corpo do relay não é JSON válido", status);
      }
      return parsed;
    } finally {
      clearTimeout(timer);
    }
  }

  async function approve(action, descriptor) {
    if (!requireApproval) return;
    let decision;
    try {
      decision = await requireApproval(descriptor);
    } catch (err) {
      throw browserError(shortMessage(err, false), 403, { code: "EAPPROVAL" });
    }
    if (decision !== true) {
      throw browserError("Ação não aprovada", 403, { code: "EAPPROVAL" });
    }
  }

  function validateTarget(input) {
    return assertSafeUrl(input, { allowPrivateHosts }).href;
  }

  return {
    async health() {
      const out = await request("GET", "/health");
      return { ok: out && out.ok === true };
    },

    async tabs() {
      const out = await request("GET", "/tabs");
      const list = out && Array.isArray(out.tabs) ? out.tabs : [];
      const tabs = [];
      for (const entry of list) {
        if (!entry || typeof entry !== "object") continue;
        const id = stringOr(entry.id, "");
        if (id === "") continue;
        tabs.push({
          id,
          url: stringOr(entry.url, ""),
          title: stringOr(entry.title, ""),
        });
      }
      return { tabs };
    },

    async open(url) {
      const target = validateTarget(url);
      await approve("open", { action: "open", url: target, tabId: null, selector: null });
      const out = await request("POST", "/open", { url: target });
      const tabId = out && typeof out.tabId === "string" ? out.tabId : "";
      if (tabId === "") throw browserError("Relay não devolveu tabId", 0);
      return {
        tabId,
        mode: out && typeof out.mode === "string" ? out.mode : "",
        note: out && typeof out.note === "string" ? out.note : "",
      };
    },

    async read(tabId) {
      const id = requireTabId(tabId);
      const out = await request("POST", "/read", { tabId: id });
      const text = stringOr(out && out.text, "");
      return {
        url: stringOr(out && out.url, ""),
        title: stringOr(out && out.title, ""),
        text: text.length > MAX_TEXT_FIELD ? text.slice(0, MAX_TEXT_FIELD) : text,
      };
    },

    async click(tabId, selector) {
      const id = requireTabId(tabId);
      const sel = requireSelector(selector);
      await approve("click", { action: "click", url: null, tabId: id, selector: sel });
      const out = await request("POST", "/click", { tabId: id, selector: sel });
      return { ok: out && out.ok === true };
    },

    async type(tabId, selector, text) {
      const id = requireTabId(tabId);
      const sel = requireSelector(selector);
      if (typeof text !== "string") throw browserError("text obrigatório", 0);
      await approve("type", { action: "type", url: null, tabId: id, selector: sel });
      const out = await request("POST", "/type", { tabId: id, selector: sel, text });
      return { ok: out && out.ok === true };
    },

    async submit(tabId, selector) {
      const id = requireTabId(tabId);
      const sel = requireSelector(selector);
      await approve("submit", { action: "submit", url: null, tabId: id, selector: sel });
      const out = await request("POST", "/submit", { tabId: id, selector: sel });
      return { ok: out && out.ok === true };
    },

    async takeover(enable, reason = "") {
      const out = await request(
        "POST",
        "/takeover",
        { enable: enable === true, reason: String(reason || "").slice(0, 200) },
      );
      return {
        on: out && out.on === true,
        reason: stringOr(out && out.reason, ""),
        visible: out && out.visible === true,
        since: stringOr(out && out.since, ""),
      };
    },

    async takeoverStatus() {
      const out = await request("GET", "/takeover");
      return {
        on: out && out.on === true,
        reason: stringOr(out && out.reason, ""),
        visible: out && out.visible === true,
        since: stringOr(out && out.since, ""),
      };
    },
  };
}
