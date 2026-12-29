// Controle de abas e páginas do navegador pela acao `abas`: listar, fechar por
// id, fechar mantendo grupo, navegar, executar JS, ler, clicar por seletor e
// por ref, digitar (substituir e anexar), tecla, rolar, esperar, buscar,
// extrair, selecionar e foto. O browse é um executável falso que grava as
// chamadas em um log para o teste conferir a forma dos argumentos.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createApp } from "../server.mjs";
import { deepMerge } from "../lib/config.mjs";
import { configureBrowse, resetBrowse } from "../lib/tabs.mjs";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const FAKE_BROWSE = `
import fs from "node:fs";
const args = process.argv.slice(2);
const logPath = process.env.FAKE_BROWSE_LOG;
if (logPath) fs.appendFileSync(logPath, JSON.stringify(args) + "\\n");
const out = (v) => { process.stdout.write(typeof v === "string" ? v : JSON.stringify(v)); };
const flag = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : ""; };
const cmd = args[0];
const sub = args[1];
if (cmd === "tabs" && sub === "list") {
  out({ tabs: [
    { tab: 11, url: "https://www.youtube.com/", title: "YouTube", group: "OPIN BOT", window: 1 },
    { tab: 12, url: "https://example.com/", title: "Example", group: "", window: 1 }
  ] });
} else if (cmd === "tabs" && sub === "close") {
  const ids = JSON.parse(flag("--tabs") || "[]");
  out({ closed: ids.length, ids });
} else if (cmd === "eval") {
  out('"resultado-eval"');
} else if (cmd === "navigate") {
  out({ url: args[1], title: "Navegou", tab: flag("--tab"), navigated: true });
} else if (cmd === "screenshot") {
  out({ path: flag("--output"), width: 10, height: 10 });
} else if (cmd === "click") {
  out({ clicked: true, url: "https://www.youtube.com/watch?v=1", navigated: false });
} else if (cmd === "fill" || cmd === "type") {
  out({ filled: 1, value: cmd === "type" ? args[2] : flag("--value") });
} else if (cmd === "press") {
  out({ pressed: args[2] });
} else if (cmd === "scroll") {
  out({ scrollY: 800, scrollHeight: 5000, viewportHeight: 800, atBottom: flag("--to") === "bottom" });
} else if (cmd === "select") {
  out({ selected: [args[2]] });
} else if (cmd === "wait_for") {
  out({ waited: true, text: flag("--text") });
} else if (cmd === "snapshot") {
  out('button "Salvar" [ref=e12]\\nlink "4k paisagem" [ref=e13]');
} else {
  out({});
}
`;

function tempSetup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "opin-bot-abas-"));
  const configPath = path.join(dir, "config.json");
  const config = deepMerge({
    server: { host: "127.0.0.1", port: 0 },
    news: { enabled: false },
    memory: { autoUpdate: false },
    sandbox: { browser: true }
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

test("abas controla abas e páginas do navegador pelo chat", async () => {
  const fakeDir = fs.mkdtempSync(path.join(os.tmpdir(), "opin-fake-browse-"));
  const fakePath = path.join(fakeDir, "fake-browse.mjs");
  fs.writeFileSync(fakePath, FAKE_BROWSE, "utf8");
  const logPath = path.join(fakeDir, "calls.jsonl");
  process.env.FAKE_BROWSE_LOG = logPath;
  configureBrowse({ bin: process.execPath, prefix: [fakePath] });

  const block1 = JSON.stringify({
    acoes: [
      { acao: "abas", modo: "listar" },
      { acao: "abas", modo: "fechar", id: "12" },
      { acao: "abas", modo: "fechar", grupo: "OPIN BOT", manter_grupo: true },
      { acao: "abas", modo: "navegar", tab: "11", url: "https://www.youtube.com/results?search_query=4k+paisagem" },
      { acao: "abas", modo: "executar", tab: "11", expressao: "document.title" },
      { acao: "abas", modo: "ler", tab: "11" },
      { acao: "abas", modo: "clicar", tab: "11", seletor: "a#video-title" },
      { acao: "abas", modo: "clicar", tab: "11", ref: "e12" },
      { acao: "abas", modo: "digitar", tab: "11", seletor: "input#search", texto: "4k paisagem" },
      { acao: "abas", modo: "digitar", tab: "11", seletor: "input#search", texto: "mais", anexar: true, submit: true },
      { acao: "abas", modo: "tecla", tab: "11", tecla: "Enter" },
      { acao: "abas", modo: "rolar", tab: "11", ate: "fundo" }
    ]
  });
  const block2 = JSON.stringify({
    acoes: [
      { acao: "abas", modo: "esperar", tab: "11", texto: "carregando", timeout: 5000 },
      { acao: "abas", modo: "buscar", tab: "11", texto: "salvar" },
      { acao: "abas", modo: "extrair", tab: "11", seletor: "a#video-title" },
      { acao: "abas", modo: "selecionar", tab: "11", seletor: "select#ordem", valores: ["data", "titulo"] },
      { acao: "abas", modo: "foto", tab: "11" }
    ]
  });
  const reply1 = ["Feito.", "~~~opin", block1, "~~~"].join("\n");
  const reply2 = ["Feito.", "~~~opin", block2, "~~~"].join("\n");

  const setup = tempSetup();
  const app = createApp({
    ...setup,
    rootDir,
    piFactory: fakePiFactory([reply1, reply2]),
    collector: async () => ({ items: [], queries: [], sources: [] }),
    autoStartScheduler: false,
  });

  async function postChat(message) {
    const addr = app.addr;
    const res = await fetch(addr.url + "/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ conversationId: "main", message }),
    });
    assert.equal(res.status, 200);
  }

  async function lastActions() {
    for (let i = 0; i < 200; i++) {
      const state = await (await fetch(app.addr.url + "/api/state")).json();
      const conv = state.conversations.find((c) => c.id === "main");
      const list = (conv && conv.messages) || [];
      const withActions = list.filter((m) => Array.isArray(m.chatActions) && m.chatActions.length);
      if (withActions.length >= expectedRounds) return withActions[withActions.length - 1].chatActions;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error("ações não apareceram no estado");
  }

  let expectedRounds = 1;
  try {
    const addr = await app.listen(0);
    app.addr = addr;
    await postChat("controla a aba");
    let actions = await lastActions();
    assert.equal(actions.length, 12);
    for (const item of actions) {
      assert.equal(item.ok, true, `${item.acao} (${item.label}) falhou: ${item.detalhe}`);
    }
    assert.match(actions[0].detalhe, /11/);
    assert.match(actions[3].detalhe, /Navegou/);
    assert.match(actions[9].detalhe, /mais/);
    assert.match(actions[11].detalhe, /fim da página/);

    expectedRounds = 2;
    await postChat("segue o resto");
    actions = await lastActions();
    assert.equal(actions.length, 5);
    for (const item of actions) {
      assert.equal(item.ok, true, `${item.acao} (${item.label}) falhou: ${item.detalhe}`);
    }
    assert.match(actions[1].detalhe, /e12|video-title/);
    assert.match(actions[4].detalhe, /opin-bot-aba-/);

    const calls = fs
      .readFileSync(logPath, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line));
    const has = (pred) => calls.some(pred);
    assert.ok(has((a) => a[0] === "tabs" && a[1] === "list"));
    assert.ok(has((a) => a[0] === "tabs" && a[1] === "close" && a.includes("--tabs")));
    assert.ok(has((a) => a[0] === "navigate" && a.includes("--tab") && a.includes("11")));
    assert.ok(has((a) => a[0] === "eval" && a.includes("--expression")));
    assert.ok(has((a) => a[0] === "click" && a.includes("--selector") && a.includes("a#video-title")));
    assert.ok(has((a) => a[0] === "click" && a.includes("--ref") && a.includes("e12")));
    assert.ok(has((a) => a[0] === "fill" && a.includes("--value") && a.includes("4k paisagem")));
    assert.ok(has((a) => a[0] === "type" && a[2] === "mais" && a.includes("--submit")));
    assert.ok(has((a) => a[0] === "press" && a[2] === "Enter"));
    assert.ok(has((a) => a[0] === "scroll" && a.includes("--to") && a.includes("bottom")));
    assert.ok(has((a) => a[0] === "wait_for" && a.includes("--text") && a.includes("carregando")));
    assert.ok(has((a) => a[0] === "snapshot" && a.includes("--find") && a.includes("salvar")));
    assert.ok(has((a) => a[0] === "select" && a[2] === "data,titulo" && a.includes("--selector")));
    assert.ok(has((a) => a[0] === "screenshot" && a.includes("--output")));
  } finally {
    delete process.env.FAKE_BROWSE_LOG;
    resetBrowse();
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
    fs.rmSync(fakeDir, { recursive: true, force: true });
  }
});
