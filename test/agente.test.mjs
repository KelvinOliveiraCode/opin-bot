// Ferramentas de ambiente do agente: comando, arquivo e acoes de controle do
// proprio OPIN BOT pelo bloco ~~~opin.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createApp } from "../server.mjs";
import { deepMerge } from "../lib/config.mjs";
import { fileOperation, runCommand } from "../lib/agente.mjs";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function tempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function tempSetup(cfgOverride = {}) {
  const dir = tempDir("opin-bot-agente-");
  const configPath = path.join(dir, "config.json");
  const config = deepMerge(
    { server: { host: "127.0.0.1", port: 0 }, news: { enabled: false }, memory: { autoUpdate: false } },
    cfgOverride
  );
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
  return { dir, configPath, dataDir: path.join(dir, "data"), memoryDir: path.join(dir, "mem") };
}

function fakePiFactory(reply) {
  return (opts) => ({
    opts,
    async start() {},
    async prompt() {
      return { text: reply };
    },
    async stop() {}
  });
}

test("runCommand executa no shell e devolve saida e codigo", async () => {
  const res = await runCommand({ texto: "echo ola-agente" });
  assert.equal(res.exitCode, 0);
  assert.equal(res.timedOut, false);
  assert.match(res.stdout, /ola-agente/);
});

test("runCommand corta pelo timeout e mata o processo", async () => {
  const started = Date.now();
  const res = await runCommand({
    texto: process.platform === "win32" ? "ping -n 6 127.0.0.1 > nul" : "sleep 5",
    timeoutMs: 1000,
  });
  assert.equal(res.timedOut, true);
  assert.ok(Date.now() - started < 4500, "deveria encerrar perto do timeout");
});

test("fileOperation escreve, le, anexa, lista e apaga", () => {
  const dir = tempDir("opin-bot-fs-");
  const file = path.join(dir, "sub", "nota.txt");
  try {
    const w = fileOperation({ modo: "escrever", caminho: file, conteudo: "linha 1" });
    assert.equal(w.ok, true);
    fileOperation({ modo: "anexar", caminho: file, conteudo: "\nlinha 2" });
    const r = fileOperation({ modo: "ler", caminho: file });
    assert.equal(r.conteudo, "linha 1\nlinha 2");
    const l = fileOperation({ modo: "listar", caminho: path.join(dir, "sub") });
    assert.deepEqual(l.itens.map((i) => i.nome), ["nota.txt"]);
    fileOperation({ modo: "apagar", caminho: file });
    assert.equal(fs.existsSync(file), false);
    assert.throws(() => fileOperation({ modo: "voar", caminho: file }), /modo inválido/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("chat executa comando, arquivo e acoes de controle do ambiente", async () => {
  const workdir = tempDir("opin-bot-amb-");
  const alvo = path.join(workdir, "saida.txt");
  const reply = [
    "Feito.",
    "~~~opin",
    JSON.stringify({
      acoes: [
        { acao: "arquivo", modo: "escrever", caminho: alvo, conteudo: "conteudo do agente" },
        { acao: "arquivo", modo: "ler", caminho: alvo },
        { acao: "comando", texto: "echo via-shell", cwd: workdir },
        { acao: "conversa", modo: "criar", titulo: "Conversa do agente" },
        { acao: "especialista", modo: "criar", nome: "Agente Teste", instrucoes: "Responda curto." },
        { acao: "estado" },
        { acao: "modelo", provedor: "antseed", modelo: "teste-modelo", esforco: "high" }
      ]
    }),
    "~~~",
  ].join("\n");
  const setup = tempSetup();
  const app = createApp({
    ...setup,
    rootDir,
    piFactory: fakePiFactory(reply),
    collector: async () => ({ items: [], queries: [], sources: [] }),
    autoStartScheduler: false,
  });
  try {
    const addr = await app.listen(0);
    const res = await fetch(addr.url + "/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ conversationId: "main", message: "controla o ambiente" }),
    });
    assert.equal(res.status, 200);
    let state = null;
    for (let i = 0; i < 120; i++) {
      state = await (await fetch(addr.url + "/api/state")).json();
      const conv = state.conversations.find((c) => c.id === "main");
      const last = conv && conv.messages[conv.messages.length - 1];
      if (last && last.role === "assistant" && Array.isArray(last.chatActions)) break;
      await new Promise((r) => setTimeout(r, 25));
    }
    const assistant = state.conversations.find((c) => c.id === "main").messages.slice(-1)[0];
    assert.equal(assistant.chatActions.length, 7);
    for (const item of assistant.chatActions) {
      assert.equal(item.ok, true, `${item.acao} deveria ter aplicado: ${item.detalhe}`);
    }
    assert.equal(fs.readFileSync(alvo, "utf8"), "conteudo do agente");
    assert.ok(state.conversations.some((c) => c.title === "Conversa do agente"));
    assert.ok(state.experts.some((e) => e.name === "Agente Teste"));
    assert.equal(state.config.model.chat.provider, "antseed");
    assert.equal(state.config.model.chat.model, "teste-modelo");
    assert.equal(state.config.model.effort, "high");
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
    fs.rmSync(workdir, { recursive: true, force: true });
  }
});
