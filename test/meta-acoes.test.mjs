// Acao `meta` alem de criar: listar, concluir, reabrir, atualizar e apagar
// metas pelo chat, com cartão de confirmação e estado persistido no store.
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "opin-bot-meta-"));
  const configPath = path.join(dir, "config.json");
  const config = deepMerge({
    server: { host: "127.0.0.1", port: 0 },
    news: { enabled: false },
    memory: { autoUpdate: false }
  });
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
  return { dir, configPath, dataDir: path.join(dir, "data"), memoryDir: path.join(dir, "mem") };
}

function fakePiFactory(replies) {
  let i = 0;
  return (opts) => ({
    opts,
    async start() {},
    async prompt() {
      const text = replies[Math.min(i, replies.length - 1)];
      i += 1;
      return { text };
    },
    async stop() {},
  });
}

const block = (acoes) => ["Feito.", "~~~opin", JSON.stringify({ acoes }), "~~~"].join("\n");

test("meta cria, lista, atualiza, conclui, reabre e apaga pelo chat", async () => {
  const replies = [
    block([{ acao: "meta", titulo: "Revisar pendências", detalhe: "fechar o que ficou aberto" }]),
    block([
      { acao: "meta", modo: "listar" },
      { acao: "meta", modo: "atualizar", titulo: "Revisar pendências", progresso: 40 }
    ]),
    block([{ acao: "meta", modo: "concluir", titulo: "Revisar pendências" }]),
    block([
      { acao: "meta", modo: "reabrir", titulo: "Revisar pendências" },
      { acao: "meta", modo: "apagar", titulo: "Revisar pendências" },
      { acao: "meta", modo: "listar" }
    ])
  ];

  const setup = tempSetup();
  const app = createApp({
    ...setup,
    rootDir,
    piFactory: fakePiFactory(replies),
    collector: async () => ({ items: [], queries: [], sources: [] }),
    autoStartScheduler: false,
  });

  async function lastActions(want) {
    for (let i = 0; i < 200; i++) {
      const state = await (await fetch(app.addr.url + "/api/state")).json();
      const conv = state.conversations.find((c) => c.id === "main");
      const list = (conv && conv.messages) || [];
      const withActions = list.filter((m) => Array.isArray(m.chatActions) && m.chatActions.length);
      if (withActions.length >= want) return { actions: withActions[withActions.length - 1].chatActions, state };
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error("ações não apareceram no estado");
  }

  async function post(message) {
    const res = await fetch(app.addr.url + "/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ conversationId: "main", message }),
    });
    assert.equal(res.status, 200);
  }

  try {
    const addr = await app.listen(0);
    app.addr = addr;
    // Um turno só: o laço agêntico emenda criar, listar/atualizar, concluir e
    // reabrir/apagar/listar, e fecha quando o último bloco se repete.
    await post("gerencia as metas");
    const { actions } = await lastActions(1);
    assert.equal(actions.length, 7);
    for (const item of actions) assert.equal(item.ok, true, item.detalhe);
    assert.match(actions[0].detalhe, /Revisar pendências/);
    assert.match(actions[1].detalhe, /ativa · 0%/);
    assert.match(actions[3].detalhe, /Revisar pendências/);
    assert.match(actions[6].detalhe, /nenhuma meta/);
    const state = await (await fetch(app.addr.url + "/api/state")).json();
    assert.equal(state.goals.length, 0);
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});
