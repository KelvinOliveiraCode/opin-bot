import { spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// No pacote do Windows o Pi viaja junto em runtime/pi; fora do pacote vale o global.
const BUNDLED_CLI = fileURLToPath(
  new URL("../runtime/pi/dist/bundle/cli.js", import.meta.url),
);

const DEFAULT_CLI = join(
  process.env.APPDATA ?? "",
  "npm",
  "node_modules",
  "@earendil-works",
  "pi-coding-agent",
  "dist",
  "bundle",
  "cli.js",
);

function findCmdShim() {
  const ap = process.env.APPDATA;
  if (!ap) return null;
  const candidates = [join(ap, "npm", "pi.cmd"), join(ap, "npm", "pi.cmd")];
  for (const c of candidates) if (existsSync(c)) return c;
  return null;
}

// Descobre como invocar o Pi sem shell no Windows: prefere `node <cli.js>`; cai para o
// wrapper pi.cmd via cmd.exe /c quando o bundle não existe. Override por PI_BIN e options.bin.
export async function defaultPiCommand() {
  const override = process.env.PI_BIN;
  if (override && existsSync(override)) {
    if (/\.(c|m)?js$/i.test(override)) return { command: process.execPath, argsPrefix: [override] };
    if (/\.cmd$/i.test(override)) return { command: "cmd.exe", argsPrefix: ["/c", override] };
    return { command: override, argsPrefix: [] };
  }

  if (existsSync(BUNDLED_CLI)) return { command: process.execPath, argsPrefix: [BUNDLED_CLI] };

  if (existsSync(DEFAULT_CLI)) return { command: process.execPath, argsPrefix: [DEFAULT_CLI] };

  const shim = findCmdShim();
  if (shim) return { command: "cmd.exe", argsPrefix: ["/c", shim] };

  throw new Error(
    "Pi não encontrado. Use o pacote do Windows com runtime\\pi, instale @earendil-works/pi-coding-agent ou defina PI_BIN com o caminho do cli.js.",
  );
}

function extractAssistantText(message) {
  if (!message || message.role !== "assistant") return null;
  const c = message.content;
  if (typeof c === "string") return c;
  if (!Array.isArray(c)) return null;
  let out = "";
  for (const block of c) {
    if (block && block.type === "text" && typeof block.text === "string") out += block.text;
  }
  return out;
}

// Alguns modelos emitem o raciocínio em blocos próprios. Só aproveita o que vem marcado
// como pensamento; texto normal continua indo pelo canal de texto.
function extractReasoningText(message) {
  if (!message || message.role !== "assistant") return "";
  const c = message.content;
  if (!Array.isArray(c)) return "";
  let out = "";
  for (const block of c) {
    if (!block || typeof block !== "object") continue;
    const isThought = block.type === "thinking" || block.type === "reasoning" || block.type === "redacted_thinking";
    if (isThought && typeof block.text === "string") out += block.text;
  }
  return out;
}

export function extractUsage(value) {
  if (!value || typeof value !== "object") return null;
  const source = value.usage && typeof value.usage === "object" ? value.usage : value;
  const pick = (fields) => {
    for (const field of fields) {
      const n = source[field];
      if (typeof n === "number" && Number.isFinite(n) && n >= 0) return n;
    }
    return null;
  };
  const tokensIn = pick(["input", "inputTokens", "promptTokens", "prompt_tokens", "tokensIn"]);
  const tokensOut = pick(["output", "outputTokens", "completionTokens", "completion_tokens", "tokensOut"]);
  if (tokensIn == null && tokensOut == null) return null;
  return { tokensIn: tokensIn ?? 0, tokensOut: tokensOut ?? 0 };
}

export class PiClient {
  constructor(options = {}) {
    this.options = options;
    this.cwd = options.cwd ?? process.cwd();
    this.provider = options.provider;
    this.model = options.model;
    this.sessionId = options.sessionId;
    this.ephemeral = options.ephemeral ?? false;
    this.extraArgs = options.extraArgs ?? [];
    this.tools = options.tools;
    this.noSession = options.noSession ?? false;
    this.env = options.env;
    this.timeoutMs = options.timeoutMs ?? 180000;
    this.bin = options.bin;

    this._proc = null;
    this._running = false;
    this._lastError = null;
    this.lastStderr = "";
    this.lastErrorText = "";
    this._buf = "";
    this._pending = new Map();
    this._listeners = new Set();
    this._nextId = 0;
  }

  get running() {
    return this._running;
  }

  get lastError() {
    return this._lastError;
  }

  _emit(record) {
    for (const fn of this._listeners) fn(record);
  }

  _buildArgs(prefix) {
    const args = [...prefix, "--mode", "rpc"];
    if (this.provider) args.push("--provider", this.provider);
    if (this.model) args.push("--model", this.model);
    if (this.ephemeral || this.noSession) args.push("--no-session");
    else if (this.sessionId) args.push("--session-id", this.sessionId);
    if (this.tools) args.push("--tools", this.tools);
    args.push(...this.extraArgs);
    return args;
  }

  _handleLine(line) {
    const trimmed = line.replace(/\r$/, "");
    if (!trimmed) return;
    let record;
    try {
      record = JSON.parse(trimmed);
    } catch {
      return; // linha corrompida não é evento de protocolo; ignora
    }

    if (record.type === "response" && record.id != null) {
      const resolve = this._pending.get(record.id);
      if (resolve) {
        this._pending.delete(record.id);
        resolve(record);
      }
      return;
    }
    this._emit(record);
  }

  async start() {
    if (this._running) return;
    const { command, argsPrefix } = this.bin
      ? this._resolveBin(this.bin)
      : await defaultPiCommand();
    const args = this._buildArgs(argsPrefix);

    try {
      this._proc = spawn(command, args, {
        cwd: this.cwd,
        env: this.env ? { ...process.env, ...this.env } : process.env,
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true,
      });
    } catch (err) {
      this._lastError = err;
      throw new Error(`Falha ao iniciar o Pi (${command}): ${err.message}`);
    }

    let stderr = "";
    this._proc.stderr.on("data", (d) => {
      stderr += d.toString("utf8");
      if (stderr.length > 8000) stderr = stderr.slice(-8000);
      // Guardado para explicar resposta vazia (ex.: 401 do provider).
      this.lastStderr = stderr;
    });
    this._proc.stdout.on("data", (d) => {
      this._buf += d.toString("utf8");
      let idx;
      while ((idx = this._buf.indexOf("\n")) >= 0) {
        const line = this._buf.slice(0, idx);
        this._buf = this._buf.slice(idx + 1);
        this._handleLine(line);
      }
    });
    this._proc.stdin.on("error", () => {});

    let startupFailed = false;
    const earlyExit = new Promise((resolve) => {
      const onExit = (code, signal) => {
        startupFailed = true;
        this._running = false;
        const msg = `Pi encerrou ao iniciar (code ${code}, signal ${signal}).${stderr ? "\nstderr: " + stderr.trim() : ""}`;
        this._lastError = new Error(msg);
        resolve({ ok: false, error: this._lastError });
      };
      const onErr = (err) => {
        startupFailed = true;
        this._running = false;
        const msg = `Falha ao iniciar o Pi: ${err.message}${stderr ? "\nstderr: " + stderr.trim() : ""}`;
        this._lastError = new Error(msg);
        resolve({ ok: false, error: this._lastError });
      };
      this._proc.once("exit", onExit);
      this._proc.once("error", onErr);
      // Uma vez passada a janela de startup, estes handlers descartam-se para não marcar
      // um shutdown ordenado (code 0) como falha de inicialização.
      this._startupCleanup = () => {
        this._proc.off("exit", onExit);
        this._proc.off("error", onErr);
      };
    });

    const outcome = await Promise.race([
      earlyExit,
      new Promise((r) => setTimeout(() => r({ ok: true }), 500)),
    ]);
    if (!outcome.ok) throw outcome.error;
    if (startupFailed) throw this._lastError;
    this._startupCleanup?.();
    this._running = true;

    this._proc.on("exit", (code) => {
      this._running = false;
      if (code !== 0 && code !== null) {
        this._lastError = new Error(`Pi encerrou (code ${code}).${stderr ? "\nstderr: " + stderr.trim() : ""}`);
      }
    });
    this._proc.on("error", (err) => {
      this._running = false;
      this._lastError = err;
    });
  }

  _resolveBin(bin) {
    if (/\.(c|m)?js$/i.test(bin)) return { command: process.execPath, argsPrefix: [bin] };
    if (/\.cmd$/i.test(bin)) return { command: "cmd.exe", argsPrefix: ["/c", bin] };
    return { command: bin, argsPrefix: [] };
  }

  _write(record) {
    return new Promise((resolve, reject) => {
      const ok = this._proc.stdin.write(JSON.stringify(record) + "\n", (err) => {
        if (err) reject(err);
        else resolve();
      });
      if (!ok) this._proc.stdin.once("drain", () => resolve());
    });
  }

  async prompt(text, { onDelta, onReasoning, timeoutMs = this.timeoutMs } = {}) {
    if (!this._running) throw new Error("PiClient não está em execução; chame start() primeiro.");
    const id = `p${++this._nextId}`;

    let finalText = "";
    let finalReasoning = "";
    let usage = null;
    let aborted = false;
    let settled = false;
    let responseSeen = false;
    let resolveSettled;
    const settledPromise = new Promise((r) => (resolveSettled = r));

    const listener = (record) => {
      if (record.type === "message_update") {
        const ev = record.assistantMessageEvent;
        if (!ev) return;
        if (ev.type === "text_delta") {
          if (typeof ev.delta === "string" && onDelta) onDelta(ev.delta);
        } else if (ev.type === "thinking_delta" || ev.type === "reasoning_delta") {
          if (typeof ev.delta === "string" && onReasoning) onReasoning(ev.delta);
        } else if (ev.type === "reasoning" && typeof ev.text === "string" && onReasoning) {
          onReasoning(ev.text);
        }
      } else if (record.type === "message_end") {
        const t = extractAssistantText(record.message);
        if (t != null) finalText = t;
        const r = extractReasoningText(record.message);
        if (r) finalReasoning = r;
        const u = extractUsage(record.message ?? record);
        if (u) usage = u;
      } else if (record.type === "agent_settled") {
        aborted = record.aborted === true;
        settled = true;
        resolveSettled();
      } else if (record.type === "extension_error") {
        this._lastError = new Error(record.error ?? "extension_error");
      } else if (typeof record.type === "string" && /error/i.test(record.type)) {
        // Erro do provider (401, quota, modelo inexistente) vem como evento e
        // nao como texto: guarda para explicar a resposta vazia.
        const detail = record.error?.message || record.message || record.error || JSON.stringify(record);
        this.lastErrorText = String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 400);
      }
    };

    this._listeners.add(listener);

    let timer;
    let onExit = null;
    try {
      const respPromise = new Promise((resolve, reject) => {
        const checkExit = (code, signal) => {
          this._pending.delete(id);
          reject(new Error(`Pi encerrou durante o prompt (code ${code}, signal ${signal}).`));
        };
        onExit = checkExit;
        this._proc.on("exit", checkExit);
        this._pending.set(id, (rec) => {
          this._proc.off("exit", checkExit);
          resolve(rec);
        });
        this._write({ id, type: "prompt", message: text }).catch(reject);
      });

      const resp = await Promise.race([
        respPromise,
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error(`Timeout aguardando resposta do comando prompt (${timeoutMs}ms).`)), timeoutMs);
        }),
      ]);

      if (!resp.success) {
        throw new Error(`Comando prompt rejeitado: ${resp.error ?? "erro desconhecido"}`);
      }
      const disposition = resp.data?.disposition;

      if (disposition === "handled") {
        return { text: finalText, reasoning: finalReasoning, usage };
      }

      const settledResult = await Promise.race([
        settledPromise.then(() => "settled"),
        new Promise((_, reject) => {
          timer = setTimeout(async () => {
            try {
              await this._write({ id: `abort${this._nextId}`, type: "abort" });
            } catch {
              /* abort é best-effort */
              if (this._proc && this._running) this._proc.kill("SIGTERM");
            }
            reject(new Error(`Timeout aguardando agent_settled (${timeoutMs}ms).`));
          }, timeoutMs);
        }),
      ]);
      void settledResult;

      return { text: finalText, reasoning: finalReasoning, aborted, usage };
    } finally {
      clearTimeout(timer);
      if (onExit) this._proc.off("exit", onExit);
      this._listeners.delete(listener);
      this._pending.delete(id);
    }
  }

  async stop() {
    if (!this._proc || !this._running) {
      this._running = false;
      return;
    }
    const proc = this._proc;
    this._running = false;

    await new Promise((resolve) => {
      const done = () => resolve();
      // Dois estágios: SIGTERM para o Pi encerrar limpo, SIGKILL se ignorar.
      const termTimer = setTimeout(() => {
        try {
          proc.kill("SIGTERM");
        } catch {
          /* já morto */
        }
      }, 1200);
      const killTimer = setTimeout(() => {
        try {
          proc.kill("SIGKILL");
        } catch {
          /* já morto */
        }
        resolve();
      }, 3000);
      proc.once("exit", () => {
        clearTimeout(termTimer);
        clearTimeout(killTimer);
        done();
      });
      try {
        proc.stdin.end();
      } catch {
        proc.kill("SIGTERM");
      }
    });
  }
}

// Lista os modelos que o Pi conhece (`pi --list-models`) e agrupa por provider.
export function parseModelList(text) {
  const groups = [];
  const byProvider = new Map();
  for (const rawLine of String(text || "").split(/\r?\n/)) {
    const line = rawLine.trimEnd();
    if (!line || /^provider\s+/i.test(line)) continue;
    const cols = line.split(/\s{2,}/).map((s) => s.trim()).filter(Boolean);
    if (cols.length < 6) continue;
    const [provider, model, context, maxOut, thinking, images] = cols;
    if (!provider || !model) continue;
    let group = byProvider.get(provider);
    if (!group) {
      group = { provider, models: [] };
      byProvider.set(provider, group);
      groups.push(group);
    }
    if (!group.models.some((m) => m.id === model)) {
      group.models.push({ id: model, context, maxOut, thinking: thinking === "yes", images: images === "yes" });
    }
  }
  return groups;
}

export function runPiModels(options = {}) {
  const timeoutMs = options.timeoutMs ?? 20000;
  return defaultPiCommand().then(
    ({ command, argsPrefix }) =>
      new Promise((resolve, reject) => {
        let proc;
        try {
          proc = spawn(command, [...argsPrefix, "--list-models"], {
            cwd: options.cwd,
            env: process.env,
            stdio: ["ignore", "pipe", "pipe"],
            windowsHide: true
          });
        } catch (err) {
          reject(err);
          return;
        }
        let out = "";
        let errOut = "";
        let done = false;
        const finish = (fn, value) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          try {
            proc.kill();
          } catch {}
          fn(value);
        };
        const timer = setTimeout(() => finish(reject, new Error("Tempo esgotado ao listar os modelos do Pi.")), timeoutMs);
        proc.stdout.on("data", (d) => {
          out += d.toString("utf8");
        });
        proc.stderr.on("data", (d) => {
          errOut += d.toString("utf8");
        });
        proc.on("error", (err) => finish(reject, err));
        proc.on("close", (code) => {
          const groups = parseModelList(out);
          if (groups.length) finish(resolve, groups);
          else finish(reject, new Error(`O Pi não listou modelos (código ${code}). ${errOut.trim().slice(0, 300)}`));
        });
      })
  );
}

export async function listPiModels(options = {}) {
  const groups = await runPiModels(options);
  return { groups };
}

