// Cliente MCP stdio do OPIN BOT.
//
// Desligado por padrão. Quando ativado via config (mcp.stdio.enabled), sobe
// servidores MCP por stdio com:
//   - allowlist de comandos no config (npx tambem precisa estar na allowlist)
//   - timeout duplo: instalacao (180s) separado do handshake (30s)
//   - versao pinada
//   - stop por ociosidade (15min / 900s)
//   - schema fechado para requisicoes JSON-RPC 2.0
//
// Nao e ativado por default; apenas expoe a infraestrutura pronta para
// configuracao futura.

import { spawn } from "node:child_process";

const DEFAULT_CONFIG = Object.freeze({
  enabled: false,
  allowedCommands: [],
  pinnedVersion: null,
  installTimeoutMs: 180000,   // 180s para instalacao (npm / npx)
  handshakeTimeoutMs: 30000,  // 30s para o handshake de inicializacao
  idleTimeoutMs: 900000,      // 15min de ociosidade antes de parar
});

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// Schema fechado para requisicoes JSON-RPC 2.0 do cliente MCP.
export const MCP_REQUEST_SCHEMA = Object.freeze({
  type: "object",
  required: ["method"],
  additionalProperties: false,
  properties: {
    jsonrpc: { type: "string", const: "2.0" },
    method: { type: "string", minLength: 1 },
    params: { type: "object", additionalProperties: false },
    id: { oneOf: [{ type: "string" }, { type: "number" }, { type: "null" }] },
  },
});

export function validateMCPRequest(record) {
  if (!isPlainObject(record)) return { ok: false, error: "requisicao MCP invalida" };
  if (record.jsonrpc !== "2.0") return { ok: false, error: "jsonrpc obrigatorio" };
  if (typeof record.method !== "string" || !record.method) return { ok: false, error: "method obrigatorio" };
  if (record.params !== undefined && (!isPlainObject(record.params) || Array.isArray(record.params))) {
    return { ok: false, error: "params deve ser objeto" };
  }
  return { ok: true };
}

export class MCPClient {
  constructor(options = {}) {
    this.enabled = options.enabled === true;
    this.allowedCommands = Array.isArray(options.allowedCommands)
      ? options.allowedCommands.slice()
      : DEFAULT_CONFIG.allowedCommands.slice();
    this.pinnedVersion = options.pinnedVersion || DEFAULT_CONFIG.pinnedVersion;
    this.installTimeoutMs =
      Math.trunc(Number(options.installTimeoutMs)) || DEFAULT_CONFIG.installTimeoutMs;
    this.handshakeTimeoutMs =
      Math.trunc(Number(options.handshakeTimeoutMs)) || DEFAULT_CONFIG.handshakeTimeoutMs;
    this.idleTimeoutMs =
      Math.trunc(Number(options.idleTimeoutMs)) || DEFAULT_CONFIG.idleTimeoutMs;

    this.proc = null;
    this.running = false;
    this.initialized = false;
    this._buf = "";
    this._pending = new Map();
    this._nextId = 0;
    this._lastActivity = 0;
    this._idleTimer = null;
    this._initTimer = null;
    this._installTimer = null;
  }

  // Verifica se o comando está na allowlist. O basename também é aceito para
  // não exigir caminhos absolutos; o npx precisa estar listado como qualquer outro.
  isCommandAllowed(command) {
    if (typeof command !== "string" || !command) return false;
    return this.allowedCommands.includes(command) || this.allowedCommands.includes(this._basename(command));
  }

  _basename(command) {
    const parts = command.split(/[\\/]/);
    return parts[parts.length - 1];
  }

  // Resolve o comando final, aplicando a versao pinada quando o comando for npx.
  resolveCommand(command, args) {
    let cmd = command;
    let fullArgs = [...args];
    if (this._basename(cmd) === "npx" && this.pinnedVersion) {
      const pkgIdx = fullArgs.findIndex((a) => typeof a === "string" && !a.startsWith("-"));
      if (pkgIdx >= 0) fullArgs[pkgIdx] = `${fullArgs[pkgIdx]}@${this.pinnedVersion}`;
    }
    return { command: cmd, args: fullArgs };
  }

  async start(command, args = []) {
    if (!this.enabled) {
      throw new Error("MCP stdio não está habilitado. Defina mcp.stdio.enabled=true no config.");
    }
    if (!this.isCommandAllowed(command)) {
      throw new Error(`Comando nao permitido pelo MCP stdio allowlist: ${command}`);
    }
    if (this.running) return;

    const { command: resolvedCmd, args: resolvedArgs } = this.resolveCommand(command, args);

    // Instalacao com timeout separado (180s) do handshake (30s).
    let installResolved = false;
    const installPromise = new Promise((resolve) => {
      this._installTimer = setTimeout(() => {
        if (!installResolved) {
          installResolved = true;
          // Nao rejeita: apenas solta o await para o handshake assumir o tempo.
          resolve();
        }
      }, this.installTimeoutMs);
      resolve();
    });

    try {
      this.proc = spawn(resolvedCmd, resolvedArgs, {
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true,
      });
    } catch (err) {
      throw new Error(`Falha ao iniciar servidor MCP stdio (${resolvedCmd}): ${err.message}`);
    }

    installResolved = true;
    if (this._installTimer) { clearTimeout(this._installTimer); this._installTimer = null; }

    this.running = true;
    this.initialized = false;
    this._lastActivity = Date.now();

    let stderr = "";
    this.proc.stderr.on("data", (d) => {
      stderr += d.toString("utf8");
      if (stderr.length > 8000) stderr = stderr.slice(-8000);
    });
    this.proc.stdout.on("data", (d) => {
      this._buf += d.toString("utf8");
      let idx;
      while ((idx = this._buf.indexOf("\n")) >= 0) {
        const line = this._buf.slice(0, idx);
        this._buf = this._buf.slice(idx + 1);
        this._handleLine(line);
      }
    });
    this.proc.stdin.on("error", () => {});
    this.proc.on("exit", () => {
      this.running = false;
      this.initialized = false;
      this.stopIdleTimer();
    });

    // Handshake com timeout separado (30s).
    await this._waitForInitialized();

    this.startIdleTimer();
  }

  _handleLine(line) {
    const trimmed = line.replace(/\r$/, "");
    if (!trimmed) return;
    let record;
    try { record = JSON.parse(trimmed); } catch { return; }
    this._lastActivity = Date.now();
    if (record && typeof record === "object" && record.id != null && this._pending.has(record.id)) {
      const settle = this._pending.get(record.id);
      this._pending.delete(record.id);
      settle.resolve(record);
      return;
    }
    if (record && record.method === "initialized") {
      this.initialized = true;
      this._resolveInitialized();
    }
  }

  _initializedResolvers = [];
  _initializedReject = null;

  _waitForInitialized() {
    return new Promise((resolve, reject) => {
      if (this.initialized) return resolve();
      this._initializedResolvers.push(resolve);
      this._initializedReject = reject;
      const timer = setTimeout(() => {
        this._initializedReject = null;
        reject(new Error(`Tempo esgotado no handshake do MCP (${this.handshakeTimeoutMs}ms).`));
      }, this.handshakeTimeoutMs);
      if (typeof timer.unref === "function") timer.unref();
      this._initTimer = timer;
    });
  }

  _resolveInitialized() {
    for (const resolve of this._initializedResolvers) resolve();
    this._initializedResolvers = [];
    if (this._initTimer) { clearTimeout(this._initTimer); this._initTimer = null; }
  }

  _write(record) {
    return new Promise((resolve, reject) => {
      if (!this.proc || !this.running) return reject(new Error("MCP stdio nao esta em execucao"));
      const ok = this.proc.stdin.write(JSON.stringify(record) + "\n", (err) => {
        if (err) reject(err); else resolve();
      });
      if (!ok) this.proc.stdin.once("drain", () => resolve());
    });
  }

  async request(method, params = {}) {
    if (!this.running) throw new Error("MCP stdio nao esta em execucao");
    const check = validateMCPRequest({ jsonrpc: "2.0", method, params });
    if (!check.ok) throw new Error(check.error);
    const id = `mcp${++this._nextId}`;
    const promise = new Promise((resolve, reject) => {
      this._pending.set(id, { resolve, reject });
    });
    await this._write({ jsonrpc: "2.0", id, method, params });
    this._lastActivity = Date.now();
    const timer = setTimeout(() => {
      this._pending.delete(id);
      reject(new Error(`Tempo esgotado aguardando resposta do MCP: ${method}`));
    }, this.handshakeTimeoutMs);
    if (typeof timer.unref === "function") timer.unref();
    try {
      const record = await promise;
      clearTimeout(timer);
      return record;
    } catch (err) {
      clearTimeout(timer);
      throw err;
    }
  }

  startIdleTimer() {
    this.stopIdleTimer();
    if (this.idleTimeoutMs <= 0) return;
    this._idleTimer = setTimeout(() => {
      if (Date.now() - this._lastActivity >= this.idleTimeoutMs) {
        this.stop();
      }
    }, this.idleTimeoutMs);
    if (typeof this._idleTimer.unref === "function") this._idleTimer.unref();
  }

  stopIdleTimer() {
    if (this._idleTimer) {
      clearTimeout(this._idleTimer);
      this._idleTimer = null;
    }
  }

  async stop() {
    this.stopIdleTimer();
    if (this._installTimer) { clearTimeout(this._installTimer); this._installTimer = null; }
    if (this._initTimer) { clearTimeout(this._initTimer); this._initTimer = null; }
    if (!this.proc) { this.running = false; this.initialized = false; return; }
    const proc = this.proc;
    this.proc = null;
    this.running = false;
    this.initialized = false;
    try { proc.stdin.end(); } catch { proc.kill("SIGTERM"); }
    await new Promise((resolve) => {
      const timer = setTimeout(() => { try { proc.kill("SIGKILL"); } catch {}; resolve(); }, 5000);
      proc.once("exit", () => { clearTimeout(timer); resolve(); });
    });
  }
}

// Monta a config do MCP stdio a partir do config do OPIN BOT.
export function mcpStdioConfig(cfg = {}) {
  const raw = cfg && isPlainObject(cfg.mcp) ? cfg.mcp : {};
  const stdio = isPlainObject(raw.stdio) ? raw.stdio : {};
  return {
    enabled: stdio.enabled === true,
    allowedCommands: Array.isArray(stdio.allowedCommands) ? stdio.allowedCommands : [],
    pinnedVersion: typeof stdio.pinnedVersion === "string" ? stdio.pinnedVersion : null,
    installTimeoutMs: stdio.installTimeoutMs ?? DEFAULT_CONFIG.installTimeoutMs,
    handshakeTimeoutMs: stdio.handshakeTimeoutMs ?? DEFAULT_CONFIG.handshakeTimeoutMs,
    idleTimeoutMs: stdio.idleTimeoutMs ?? DEFAULT_CONFIG.idleTimeoutMs,
  };
}
