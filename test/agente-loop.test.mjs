// Loop agêntico do chat: depois de aplicar ações, os resultados voltam para o
// modelo na mesma rodada, que continua até a tarefa fechar ou o teto de rodadas.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createApp } from "../server.mjs";
import { deepMerge } from "../lib/config.mjs";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function tempSetup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "opin-bot-loop-"));
  const configPath = path.join(dir, "config.json");
  const config = deepMerge({
    server: { host: "127.0.0.1", port: 0 },
    news: { enabled: false },
    memory: { autoUpdate: false }
  });
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
  return { dir, configPath, dataDir: path.join(dir, "data"), memoryDir: path.join(dir, "mem") };
}

// Fábrica com respostas ordenadas e gravação de todos os prompts recebidos.
function loopPi(replies) {
  const prompts = [];
  const factory = (opts) => ({
    opts,
    async start() {},
    async prompt(text) {
      prompts.push(String(text));
      const reply = replies[Math.min(prompts.length - 1, replies.length - 1)];
      return { text: typeof reply === "function" ? reply(prompts.length) : reply };
    },
    async stop() {},
  });
  return { factory, prompts };
}

const block = (acoes) => ["~~~opin", JSON.stringify({ acoes }), "~~~"].join("\n");

async function waitForActions(app, want) {
  for (let i = 0; i < 200; i++) {
    const state = await (await fetch(app.addr.url + "/api/state")).json();
    const conv = state.conversations.find((c) => c.id === "main");
    const list = (conv && conv.messages) || [];
    const withActions = list.filter((m) => Array.isArray(m.chatActions) && m.chatActions.length);
    if (withActions.length >= want) return withActions[withActions.length - 1];
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error("mensagem com ações não apareceu");
}

test("o modelo continua a tarefa com os resultados das ações na mesma rodada", async () => {
  const { factory, prompts } = loopPi([
    block([{ acao: "tarefa", texto: "Revisar o bot" }]),
    "Revisão registrada como tarefa."
  ]);
  const setup = tempSetup();
  const app = createApp({
    ...setup,
    rootDir,
    piFactory: factory,
    collector: async () => ({ items: [], queries: [], sources: [] }),
    autoStartScheduler: false,
  });
  try {
    const addr = await app.listen(0);
    app.addr = addr;
    await fetch(addr.url + "/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ conversationId: "main", message: "revise o bot" }),
    });
    const message = await waitForActions(app, 1);
    assert.equal(prompts.length, 2, "o laço deveria dar uma segunda rodada ao modelo");
    assert.match(prompts[1], /Resultados das ações aplicadas/);
    assert.match(prompts[1], /tarefa/);
    assert.equal(message.text, "Revisão registrada como tarefa.");
    assert.equal(message.chatActions.length, 1);
    assert.equal(message.chatActions[0].ok, true);
    const state = await (await fetch(app.addr.url + "/api/state")).json();
    assert.ok(state.tasks.some((t) => t.text === "Revisar o bot"));
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});

test("o laço para no teto de rodadas quando o modelo insiste em ações", async () => {
  // Ações diferentes a cada rodada: o guarda de auto-repetição não dispara e
  // o laço só para no teto.
  const { factory, prompts } = loopPi([(n) => block([{ acao: "tarefa", texto: `mais uma ${n}` }])]);
  const setup = tempSetup();
  const app = createApp({
    ...setup,
    rootDir,
    piFactory: factory,
    collector: async () => ({ items: [], queries: [], sources: [] }),
    autoStartScheduler: false,
  });
  try {
    const addr = await app.listen(0);
    app.addr = addr;
    await fetch(addr.url + "/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ conversationId: "main", message: "não pare" }),
    });
    const message = await waitForActions(app, 1);
    assert.equal(prompts.length, 6, "teto de seis rodadas");
    assert.equal(message.chatActions.length, 6);
    assert.ok(message.chatActions.every((a) => a.ok));
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});
