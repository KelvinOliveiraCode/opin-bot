// Teto duro de execução: a pesquisa roda sem ferramentas, sem navegador e sem disco.

export const HARD_SANDBOX = Object.freeze({
  tools: false,
  browser: false,
  fileWrite: "memory-only",
  allowPrivateHosts: false,
});

const DEFAULT_MAX_FETCH_BYTES = 200000;
const MIN_FETCH_BYTES = 1000;
const MAX_FETCH_BYTES = 2000000;
const DEFAULT_TIMEOUT_MS = 8000;
const MIN_TIMEOUT_MS = 1000;
const MAX_TIMEOUT_MS = 30000;
const TIMEOUT_MESSAGE = "Tempo esgotado";
const DEFAULT_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const ACCEPT_HEADER =
  "application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.8, text/html, text/plain;q=0.7, */*;q=0.1";

function clampConfigInt(value, min, max, fallback) {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  const int = Math.trunc(value);
  if (int < min) return min;
  if (int > max) return max;
  return int;
}

function positiveInt(value, fallback) {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return fallback;
  return Math.max(1, Math.floor(value));
}

function nonNegativeInt(value, fallback) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return fallback;
  return Math.floor(value);
}

// Modos de escrita em disco. "off" nega qualquer gravação, "memory-only" só o diretório de memória,
// "workspace" libera as raízes declaradas em fileRoots, "unbounded" libera qualquer caminho.
export const FILE_WRITE_MODES = Object.freeze(["off", "memory-only", "workspace", "unbounded"]);

const DEFAULT_FILE_WRITE_MODE = "memory-only";

// Teto de raízes aceitas: o modelo de capabilities não precisa de mais e um valor absurdo vira lixo de estado.
const MAX_FILE_ROOTS = 16;

// Aceita boolean, string de modo ou objeto { allowed, mode, roots }. Qualquer coisa que não dê para
// interpretar cai no modo seguro em vez de herdar um valor permissivo por engano.
function resolveFileWrite(raw) {
  if (raw === undefined || raw === null) return { mode: DEFAULT_FILE_WRITE_MODE, roots: [] };
  if (typeof raw === "boolean") return { mode: raw ? "workspace" : "off", roots: [] };
  if (typeof raw === "string") {
    const mode = raw.trim().toLowerCase();
    return { mode: FILE_WRITE_MODES.includes(mode) ? mode : DEFAULT_FILE_WRITE_MODE, roots: [] };
  }
  if (typeof raw === "object") {
    const allowed = raw.allowed;
    const candidates = Array.isArray(raw.roots) ? raw.roots : [];
    const roots = candidates
      .filter((item) => typeof item === "string" && item.trim() !== "")
      .map((item) => item.trim())
      .slice(0, MAX_FILE_ROOTS);
    if (allowed === false) return { mode: "off", roots: [] };
    let mode = typeof raw.mode === "string" ? raw.mode.trim().toLowerCase() : "";
    if (!FILE_WRITE_MODES.includes(mode)) mode = allowed === true || roots.length > 0 ? "workspace" : DEFAULT_FILE_WRITE_MODE;
    // Sem raízes declaradas, "workspace" não tem o que liberar; cai para o modo de memória.
    if (mode === "workspace" && roots.length === 0) mode = DEFAULT_FILE_WRITE_MODE;
    return { mode, roots: mode === "workspace" ? roots : [] };
  }
  return { mode: DEFAULT_FILE_WRITE_MODE, roots: [] };
}

// Prove as capabilities a partir da mesma config, sem somá-las ao retorno de effectiveSandbox.
// A forma legada (tools/browser/fileWrite/allowPrivateHosts planos) é testada por igualdade exata em
// research.test.mjs, então o modelo novo vive aqui e effectiveSandbox continua com as chaves antigas.
export function sandboxCapabilities(config = {}) {
  const cfg = config && typeof config === "object" ? config : {};
  const browser = cfg.browser === true || cfg.browser?.enabled === true;
  const tools = cfg.tools === true || cfg.tools?.enabled === true;
  const fileWrite = resolveFileWrite(cfg.fileWrite);
  const allowPrivateHosts = cfg.allowPrivateHosts === true;
  return {
    browser: { enabled: browser, allowSubmit: cfg.browser?.allowSubmit === true },
    tools: { enabled: tools },
    fileWrite: { mode: fileWrite.mode, roots: fileWrite.roots },
    allowPrivateHosts,
  };
}

export function effectiveSandbox(config = {}) {
  const cfg = config && typeof config === "object" ? config : {};
  // Teto duro preservado: a config nunca eleva tools, browser, fileWrite ou allowPrivateHosts por aqui.
  // research.test.mjs trata esse retorno como garantia de segurança; o opt-in vive em sandboxCapabilities.
  return {
    researchEnabled: cfg.researchEnabled !== false,
    maxFetchBytes: clampConfigInt(cfg.maxFetchBytes, MIN_FETCH_BYTES, MAX_FETCH_BYTES, DEFAULT_MAX_FETCH_BYTES),
    timeoutMs: clampConfigInt(cfg.timeoutMs, MIN_TIMEOUT_MS, MAX_TIMEOUT_MS, DEFAULT_TIMEOUT_MS),
    allowPrivateHosts: false,
    tools: false,
    browser: false,
    fileWrite: DEFAULT_FILE_WRITE_MODE,
  };
}

function parseIPv4Part(part) {
  if (part.length === 0) return null;
  let radix = 10;
  let digits = part;
  if (part.startsWith("0x") || part.startsWith("0X")) {
    radix = 16;
    digits = part.slice(2);
    if (digits.length === 0 || !/^[0-9a-f]+$/.test(digits)) return null;
  } else if (part.length > 1 && part[0] === "0") {
    radix = 8;
    digits = part.slice(1);
    if (!/^[0-7]+$/.test(digits)) return null;
  } else if (!/^[0-9]+$/.test(digits)) {
    return null;
  }
  const value = parseInt(digits, radix);
  return Number.isSafeInteger(value) ? value : null;
}

// Aceita as formas legadas que os resolvedores ainda entendem: inteiro, hex, octal e menos de quatro segmentos.
function parseIPv4(host) {
  const parts = host.split(".");
  if (parts.length === 0 || parts.length > 4) return null;
  const nums = [];
  for (const part of parts) {
    const value = parseIPv4Part(part);
    if (value === null) return null;
    nums.push(value);
  }
  let value;
  if (nums.length === 1) {
    if (nums[0] > 0xffffffff) return null;
    value = nums[0];
  } else if (nums.length === 2) {
    if (nums[0] > 0xff || nums[1] > 0xffffff) return null;
    value = nums[0] * 0x1000000 + nums[1];
  } else if (nums.length === 3) {
    if (nums[0] > 0xff || nums[1] > 0xff || nums[2] > 0xffff) return null;
    value = nums[0] * 0x1000000 + nums[1] * 0x10000 + nums[2];
  } else {
    if (nums.some((n) => n > 0xff)) return null;
    value = nums[0] * 0x1000000 + nums[1] * 0x10000 + nums[2] * 0x100 + nums[3];
  }
  return value >>> 0;
}

function isPrivateIPv4(value) {
  const a = (value >>> 24) & 0xff;
  const b = (value >>> 16) & 0xff;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  // 224/4 multicast e 240/4 reservado cobrem todo o intervalo 224 a 255.
  return a >= 224;
}

function parseIPv6(raw) {
  let host = raw;
  if (host.includes(".")) {
    const idx = host.lastIndexOf(":");
    if (idx === -1) return null;
    const v4 = parseIPv4(host.slice(idx + 1));
    if (v4 === null) return null;
    host = host.slice(0, idx + 1) + ((v4 >>> 16) & 0xffff).toString(16) + ":" + (v4 & 0xffff).toString(16);
  }
  const doubleIdx = host.indexOf("::");
  if (doubleIdx !== -1 && host.indexOf("::", doubleIdx + 2) !== -1) return null;
  let groups;
  if (doubleIdx !== -1) {
    const head = host.slice(0, doubleIdx);
    const tail = host.slice(doubleIdx + 2);
    const headParts = head === "" ? [] : head.split(":");
    const tailParts = tail === "" ? [] : tail.split(":");
    const missing = 8 - headParts.length - tailParts.length;
    if (missing < 1) return null;
    groups = [...headParts, ...Array(missing).fill("0"), ...tailParts];
  } else {
    groups = host.split(":");
    if (groups.length !== 8) return null;
  }
  const out = [];
  for (const group of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(group)) return null;
    out.push(parseInt(group, 16));
  }
  return out;
}

function isPrivateIPv6(groups) {
  if (groups.every((group) => group === 0)) return true;
  if (groups.slice(0, 7).every((group) => group === 0) && groups[7] === 1) return true;
  if ((groups[0] & 0xfe00) === 0xfc00) return true;
  if ((groups[0] & 0xffc0) === 0xfe80) return true;
  if (groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff) {
    const mapped = ((groups[6] << 16) | groups[7]) >>> 0;
    return isPrivateIPv4(mapped);
  }
  return false;
}

export function isPrivateHostname(hostname) {
  if (typeof hostname !== "string") return true;
  let host = hostname.trim().toLowerCase();
  if (host === "") return true;
  if (host.startsWith("[") && host.endsWith("]")) host = host.slice(1, -1);
  if (host.endsWith(".")) host = host.slice(0, -1);
  if (host === "") return true;

  if (host.includes(":")) {
    const zoneIdx = host.indexOf("%");
    const plain = zoneIdx === -1 ? host : host.slice(0, zoneIdx);
    const groups = parseIPv6(plain);
    // Literal IPv6 malformado não tem uso público legítimo aqui, então é tratado como privado.
    return groups === null ? true : isPrivateIPv6(groups);
  }

  if (host === "localhost" || host === "home.arpa") return true;
  if (
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".home.arpa")
  ) {
    return true;
  }

  const v4 = parseIPv4(host);
  if (v4 !== null) return isPrivateIPv4(v4);
  return false;
}

function unsafeUrl(message) {
  const err = new Error(message);
  err.code = "EUNSAFE";
  return err;
}

export function assertSafeUrl(input, options = {}) {
  const opts = options && typeof options === "object" ? options : {};
  const allowPrivateHosts = opts.allowPrivateHosts === true;

  let url;
  if (input instanceof URL) {
    try {
      url = new URL(input.href);
    } catch {
      throw unsafeUrl("URL inválida");
    }
  } else if (typeof input === "string") {
    const raw = input.trim();
    if (raw === "") throw unsafeUrl("URL vazia");
    try {
      url = new URL(raw);
    } catch {
      throw unsafeUrl("URL inválida");
    }
  } else {
    throw unsafeUrl("URL inválida");
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw unsafeUrl("Protocolo não permitido: " + url.protocol);
  }
  if (url.username !== "" || url.password !== "") {
    throw unsafeUrl("URL com usuário ou senha não é permitida");
  }
  if (url.hostname === "") throw unsafeUrl("Host vazio");
  if (!allowPrivateHosts && isPrivateHostname(url.hostname)) {
    throw unsafeUrl("Host privado não permitido: " + url.hostname);
  }
  url.hash = "";
  return url;
}

export function normalizeSafeUrl(input, options) {
  try {
    return assertSafeUrl(input, options).href;
  } catch {
    return null;
  }
}

function shortMessage(err, aborted = false) {
  if (aborted) return TIMEOUT_MESSAGE;
  if (err && (err.name === "AbortError" || err.name === "TimeoutError" || err.code === "ABORT_ERR")) {
    return TIMEOUT_MESSAGE;
  }
  const message = err && typeof err.message === "string" ? err.message.trim() : "";
  return message === "" ? "Falha na requisição" : message.slice(0, 160);
}

function abortError() {
  const err = new Error(TIMEOUT_MESSAGE);
  err.name = "AbortError";
  return err;
}

async function discardBody(response) {
  try {
    const body = response && response.body;
    if (body && typeof body.cancel === "function") await body.cancel();
  } catch {
    // Descartar o corpo só serve para liberar a conexão antes do próximo salto.
  }
}

async function readBody(response, maxBytes, signal) {
  const parts = [];
  let bytes = 0;
  let truncated = false;
  const body = response.body;

  if (body && typeof body.getReader === "function") {
    const reader = body.getReader();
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
        try {
          await reader.cancel();
        } catch {
          // O stream já pode estar fechado.
        }
        break;
      }
      parts.push(Buffer.from(chunk));
      bytes += chunk.byteLength;
    }
  } else if (typeof response.arrayBuffer === "function") {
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

  const text = bytes === 0 ? "" : new TextDecoder("utf-8").decode(Buffer.concat(parts, bytes));
  return { text, bytes, truncated };
}

export async function safeFetchText(input, options = {}) {
  const opts = options && typeof options === "object" ? options : {};
  const timeoutMs = positiveInt(opts.timeoutMs, DEFAULT_TIMEOUT_MS);
  const maxBytes = positiveInt(opts.maxBytes, DEFAULT_MAX_FETCH_BYTES);
  const maxRedirects = nonNegativeInt(opts.maxRedirects, 3);
  const allowPrivateHosts = opts.allowPrivateHosts === true;
  const fetchImpl = opts.fetchImpl === undefined ? globalThis.fetch : opts.fetchImpl;
  const userAgent =
    typeof opts.userAgent === "string" && opts.userAgent.trim() !== ""
      ? opts.userAgent.trim()
      : DEFAULT_USER_AGENT;
  const initialUrl = input instanceof URL ? input.href : typeof input === "string" ? input.trim() : "";

  const fail = (error, status, url) => ({
    ok: false,
    status,
    url,
    text: "",
    bytes: 0,
    truncated: false,
    error,
  });

  if (initialUrl === "") return fail("URL vazia", 0, "");
  if (typeof fetchImpl !== "function") return fail("fetch indisponível", 0, initialUrl);

  let currentUrl = initialUrl;
  let lastStatus = 0;
  let lastUrl = initialUrl;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  if (typeof timer.unref === "function") timer.unref();

  try {
    let redirects = 0;
    while (true) {
      let safe;
      try {
        safe = assertSafeUrl(currentUrl, { allowPrivateHosts });
      } catch (err) {
        return fail(shortMessage(err, controller.signal.aborted), lastStatus, lastUrl);
      }
      currentUrl = safe.href;
      lastUrl = currentUrl;
      if (controller.signal.aborted) return fail(TIMEOUT_MESSAGE, lastStatus, lastUrl);

      const response = await fetchImpl(currentUrl, {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: { "User-Agent": userAgent, Accept: ACCEPT_HEADER },
      });
      if (controller.signal.aborted) {
        await discardBody(response);
        return fail(TIMEOUT_MESSAGE, lastStatus, lastUrl);
      }
      if (!response || typeof response.status !== "number") {
        return fail("Resposta inválida", lastStatus, lastUrl);
      }

      const status = response.status;
      lastStatus = status;

      if (status >= 300 && status < 400) {
        const headers = response.headers;
        const location = headers && typeof headers.get === "function" ? headers.get("location") : null;
        await discardBody(response);
        if (typeof location !== "string" || location.trim() === "") {
          return fail("Redirecionamento sem destino", status, currentUrl);
        }
        if (redirects >= maxRedirects) {
          return fail("Excesso de redirecionamentos", status, currentUrl);
        }
        let nextRaw;
        try {
          nextRaw = new URL(location, currentUrl);
        } catch {
          return fail("Destino de redirecionamento inválido", status, currentUrl);
        }
        let nextSafe;
        try {
          nextSafe = assertSafeUrl(nextRaw.href, { allowPrivateHosts });
        } catch (err) {
          return fail(shortMessage(err, controller.signal.aborted), status, nextRaw.href);
        }
        redirects += 1;
        currentUrl = nextSafe.href;
        continue;
      }

      if (status >= 400) {
        await discardBody(response);
        return fail("HTTP " + status, status, currentUrl);
      }

      const body = await readBody(response, maxBytes, controller.signal);
      if (controller.signal.aborted) return fail(TIMEOUT_MESSAGE, status, currentUrl);
      return {
        ok: true,
        status,
        url: currentUrl,
        text: body.text,
        bytes: body.bytes,
        truncated: body.truncated,
        error: null,
      };
    }
  } catch (err) {
    return fail(shortMessage(err, controller.signal.aborted), lastStatus, lastUrl);
  } finally {
    clearTimeout(timer);
  }
}
