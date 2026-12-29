import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createApp } from "../server.mjs";
import { deepMerge } from "../lib/config.mjs";
import { extractChatActions, parseChatActionBlock, parseRoutineDays } from "../lib/chatActions.mjs";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function tempSetup(cfgOverride = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "opin-bot-actions-"));
  const configPath = path.join(dir, "config.json");
  const config = deepMerge(
    { server: { host: "127.0.0.1", port: 0 }, news: { enabled: false }, memory: { autoUpdate: false } },
    cfgOverride
  );
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
  return { dir, configPath, dataDir: path.join(dir, "data"), memoryDir: path.join(dir, "mem") };
}

function fakePiFactory({ reply = "Olá do mock" } = {}) {
  return (opts) => ({
    opts,
    async start() {},
    async prompt() {
      return { text: reply };
    },
    async stop() {}
  });
}

test("extrai bloco ~~~opin e remove do texto da resposta", () => {
  const reply = [
    "Pronto, mudei o tema.",
    "",
    "~~~opin",
    "{\"acoes\":[{\"acao\":\"tema\",\"tema\":\"claro\",\"cor\":\"verde\"},{\"acao\":\"aparencia\",\"mascote\":\"foguete\"}]}",
    "~~~"
  ].join("\n");
  const result = extractChatActions(reply);
  assert.equal(result.text, "Pronto, mudei o tema.");
  assert.equal(result.errors.length, 0);
  assert.equal(result.actions.length, 2);
  assert.equal(result.actions[0].acao, "tema");
  assert.equal(result.actions[1].acao, "aparencia");
});

test("aceita bloco com cerca de crase e formato de objeto único", () => {
  const result = extractChatActions("Feito.\n```opin\n{\"acao\":\"nome\",\"nome\":\"Zeca\"}\n```");
  assert.equal(result.text, "Feito.");
  assert.equal(result.actions.length, 1);
  assert.equal(result.actions[0].nome, "Zeca");
});

test("bloco opin inválido é removido e registra erro sem tocar no resto do texto", () => {
  const result = extractChatActions("Oi.\n~~~opin\n{quebrado\n~~~\nTchau.");
  assert.equal(result.actions.length, 0);
  assert.equal(result.errors.length, 1);
  assert.equal(result.text, "Oi.\nTchau.");
});

test("sem bloco opin o texto passa intacto", () => {
  const result = extractChatActions("Só uma resposta normal.");
  assert.equal(result.text, "Só uma resposta normal.");
  assert.equal(result.actions.length, 0);
  assert.equal(result.errors.length, 0);
});

test("parseChatActionBlock ignora itens sem acao e limita a quaranta", () => {
  const list = [];
  for (let i = 0; i < 45; i++) list.push({ acao: "tarefa", texto: `t${i}` });
  list.push({ texto: "sem acao" });
  const parsed = parseChatActionBlock(JSON.stringify({ acoes: list }));
  assert.equal(parsed.actions.length, 40);
  assert.equal(parsed.skipped, 6);
  assert.equal(parseChatActionBlock("").error, "bloco de ações vazio");
});

test("parseRoutineDays aceita números e nomes com acento", () => {
  assert.deepEqual(parseRoutineDays([1, "2", 9]), [1, 2]);
  assert.deepEqual(parseRoutineDays("seg, qua, sexta"), [1, 3, 5]);
  assert.deepEqual(parseRoutineDays("terça-feira, SÁBADO"), [2, 6]);
});

test("chat aplica ações no config, na persona e no store com cartão de confirmação", async () => {
  const reply = [
    "Apliquei as mudanças.",
    "~~~opin",
    JSON.stringify({
      acoes: [
        { acao: "tema", tema: "claro", cor: "verde" },
        { acao: "aparencia", mascote: "foguete" },
        { acao: "nome", nome: "Zeca" },
        { acao: "noticias", horario: "07:30", limite: 9 },
        { acao: "tarefa", texto: "Revisar o bot" },
        { acao: "meta", titulo: "Publicar o release" },
        { acao: "proatividade", ativo: true, nivel: "alto", intervalo: 15 }
      ]
    }),
    "~~~"
  ].join("\n");
  const setup = tempSetup();
  const app = createApp({ ...setup, rootDir, piFactory: fakePiFactory({ reply }), collector: async () => ({ items: [], queries: [], sources: [] }), autoStartScheduler: false });
  try {
    const addr = await app.listen(0);
    const res = await fetch(addr.url + "/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ conversationId: "main", message: "Mude tudo" })
    });
    assert.equal(res.status, 200);
    let state = null;
    for (let i = 0; i < 80; i++) {
      state = await (await fetch(addr.url + "/api/state")).json();
      const conv = state.conversations.find((c) => c.id === "main");
      if (conv && conv.messages.length >= 2 && conv.messages[conv.messages.length - 1].role === "assistant") break;
      await new Promise((r) => setTimeout(r, 25));
    }
    assert.equal(state.config.ui.theme, "claro");
    assert.equal(state.config.ui.accent, "verde");
    assert.equal(state.config.ui.mascot, "foguete");
    assert.equal(state.config.persona.name, "Zeca");
    assert.equal(state.config.news.at, "07:30");
    assert.equal(state.config.news.limit, 9);
    assert.equal(state.config.proactivity.level, "alto");
    assert.equal(state.config.proactivity.intervalMinutes, 15);
    assert.ok(state.tasks.some((t) => t.text === "Revisar o bot"));
    assert.ok(state.goals.some((g) => g.title === "Publicar o release"));
    const saved = JSON.parse(fs.readFileSync(setup.configPath, "utf8"));
    assert.equal(saved.ui.mascot, "foguete");
    const conv = state.conversations.find((c) => c.id === "main");
    const assistant = conv.messages[conv.messages.length - 1];
    assert.equal(assistant.text, "Apliquei as mudanças.");
    assert.ok(Array.isArray(assistant.chatActions));
    assert.equal(assistant.chatActions.filter((a) => a.ok).length, 7);
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});

test("ação desconhecida ou tema inválido não altera nada e aparece como falha", async () => {
  const reply = "~~~opin\n{\"acoes\":[{\"acao\":\"tema\",\"tema\":\"neon\"},{\"acao\":\"apagar_tudo\"}]}\n~~~";
  const setup = tempSetup();
  const app = createApp({ ...setup, rootDir, piFactory: fakePiFactory({ reply }), collector: async () => ({ items: [], queries: [], sources: [] }), autoStartScheduler: false });
  try {
    const addr = await app.listen(0);
    await fetch(addr.url + "/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ conversationId: "main", message: "faz algo" })
    });
    let state = null;
    for (let i = 0; i < 80; i++) {
      state = await (await fetch(addr.url + "/api/state")).json();
      const conv = state.conversations.find((c) => c.id === "main");
      if (conv && conv.messages.length >= 2 && conv.messages[conv.messages.length - 1].role === "assistant") break;
      await new Promise((r) => setTimeout(r, 25));
    }
    assert.equal(state.config.ui.theme, "escuro");
    const assistant = state.conversations.find((c) => c.id === "main").messages.slice(-1)[0];
    assert.equal(assistant.chatActions.length, 2);
    assert.equal(assistant.chatActions.every((a) => a.ok === false), true);
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});

