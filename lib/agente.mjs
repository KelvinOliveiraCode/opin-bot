// Ferramentas de ambiente do agente: executar comandos e operar arquivos no
// computador do usuário. Usadas pelas ações de chat `comando` e `arquivo`.
//
// Tudo é limitado: tempo de comando, bytes de saída, tamanho de leitura e
// número de entradas de diretório. Nada aqui valida contra lista fechada de
// comandos: o agente pede, o servidor executa e o usuario ve o cartao.

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const COMMAND_TIMEOUT_DEFAULT_MS = 30000;
// Teto de um comando longo (build, download, teste grande). O teto antigo de
// 2 min cortava trabalhos que o modelo planeja fazer inteiros.
export const COMMAND_TIMEOUT_MAX_MS = 600000;
export const OUTPUT_CAP_BYTES = 262144;
export const READ_CAP_CHARS = 100000;
export const LIST_CAP = 200;

function resolvePath(input) {
  let raw = String(input || "").trim();
  if (!raw) throw new Error("caminho vazio");
  if (raw === "~" || raw.startsWith("~/") || raw.startsWith("~\\")) {
    raw = path.join(os.homedir(), raw.slice(1));
  }
  return path.resolve(raw);
}

function killTree(child) {
  if (!child || child.pid === undefined) return;
  if (process.platform === "win32") {
    try {
      spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
        stdio: "ignore",
        windowsHide: true,
      });
      return;
    } catch {}
  }
  try {
    child.kill("SIGKILL");
  } catch {}
}

// Executa um comando no shell do sistema. Resolve sempre (não rejeita por
// código de saída): devolve exitCode, stdout, stderr, timedOut e truncated.
export function runCommand({
  texto,
  cwd,
  timeoutMs = COMMAND_TIMEOUT_DEFAULT_MS,
  maxBytes = OUTPUT_CAP_BYTES,
} = {}) {
  const command = typeof texto === "string" ? texto.trim() : "";
  if (!command) return Promise.reject(new Error("comando vazio"));
  const workdir = cwd ? resolvePath(cwd) : process.cwd();
  const limit = Math.min(COMMAND_TIMEOUT_MAX_MS, Math.max(1000, Math.trunc(Number(timeoutMs)) || COMMAND_TIMEOUT_DEFAULT_MS));
  const cap = Math.max(1000, Math.trunc(Number(maxBytes)) || OUTPUT_CAP_BYTES);

  return new Promise((resolve, reject) => {
    if (!fs.existsSync(workdir)) return reject(new Error("pasta não encontrada: " + workdir));
    const isWin = process.platform === "win32";
    const bin = isWin ? process.env.ComSpec || "cmd.exe" : "/bin/sh";
    const args = isWin ? ["/d", "/s", "/c", command] : ["-c", command];

    let child;
    try {
      child = spawn(bin, args, {
        cwd: workdir,
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (err) {
      return reject(new Error("falha ao iniciar o comando: " + (err?.message || err)));
    }

    let stdout = "";
    let stderr = "";
    let total = 0;
    let truncated = false;
    let timedOut = false;
    let settled = false;

    const collect = (chunk, target) => {
      const text = chunk.toString("utf8");
      if (total >= cap) {
        truncated = true;
        return;
      }
      const room = cap - total;
      const piece = text.length > room ? text.slice(0, room) : text;
      if (text.length > room) truncated = true;
      total += piece.length;
      if (target === 0) stdout += piece;
      else stderr += piece;
    };

    child.stdout.on("data", (chunk) => collect(chunk, 0));
    child.stderr.on("data", (chunk) => collect(chunk, 1));

    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child);
    }, limit);

    const finish = (code, signal) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        exitCode: typeof code === "number" ? code : null,
        signal: signal || null,
        stdout,
        stderr,
        timedOut,
        truncated,
      });
    };

    child.on("error", (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error("falha ao executar o comando: " + (err?.message || err)));
    });
    child.on("close", (code, signal) => finish(code, signal));
  });
}

// Operações de arquivo: ler, escrever, anexar, listar, apagar.
export function fileOperation({ modo, caminho, conteudo } = {}) {
  const op = String(modo || "").trim().toLowerCase();
  const target = resolvePath(caminho);
  if (op === "ler") {
    const stat = fs.statSync(target);
    if (stat.isDirectory()) throw new Error("o caminho é uma pasta; use modo listar");
    const raw = fs.readFileSync(target, "utf8");
    const truncated = raw.length > READ_CAP_CHARS;
    return {
      ok: true,
      modo: op,
      caminho: target,
      bytes: stat.size,
      truncated,
      conteudo: truncated ? raw.slice(0, READ_CAP_CHARS) : raw,
    };
  }
  if (op === "escrever" || op === "anexar") {
    if (typeof conteudo !== "string") throw new Error("informe conteudo");
    fs.mkdirSync(path.dirname(target), { recursive: true });
    if (op === "escrever") fs.writeFileSync(target, conteudo, "utf8");
    else fs.appendFileSync(target, conteudo, "utf8");
    return { ok: true, modo: op, caminho: target, bytes: Buffer.byteLength(conteudo, "utf8") };
  }
  if (op === "listar") {
    const stat = fs.statSync(target);
    if (!stat.isDirectory()) throw new Error("o caminho não é uma pasta");
    const entries = fs.readdirSync(target, { withFileTypes: true });
    const listed = entries.slice(0, LIST_CAP).map((entry) => {
      let tamanho = null;
      try {
        tamanho = fs.statSync(path.join(target, entry.name)).size;
      } catch {}
      return {
        nome: entry.name,
        tipo: entry.isDirectory() ? "pasta" : entry.isFile() ? "arquivo" : "outro",
        tamanho,
      };
    });
    return {
      ok: true,
      modo: op,
      caminho: target,
      total: entries.length,
      truncated: entries.length > LIST_CAP,
      itens: listed,
    };
  }
  if (op === "apagar") {
    if (!fs.existsSync(target)) throw new Error("caminho não encontrado: " + target);
    const stat = fs.statSync(target);
    if (stat.isDirectory()) fs.rmSync(target, { recursive: true, force: true });
    else fs.unlinkSync(target);
    return { ok: true, modo: op, caminho: target, apagado: true };
  }
  throw new Error("modo inválido: use ler, escrever, anexar, listar ou apagar");
}
