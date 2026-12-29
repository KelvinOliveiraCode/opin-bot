// Controle de abas do navegador pela acao `abas`: listar, fechar por id,
// fechar mantendo grupo, navegar, executar JS, ler, clicar, digitar e foto.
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
const out = (v) => { process.stdout.write(typeof v === "string" ? v : JSON.stringify(v)); };
const flag = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : ""; };
if (args[0] === "tabs" && args[1] === "list") {
  out({ tabs: [
    { tab: 11, url: "https://www.youtube.com/", title: "YouTube", group: "OPIN BOT", window: 1 },
    { tab: 12, url: "https://example.com/", title: "Example", group: "", window: 1 }
  ] });
} else if (args[0] === "tabs" && args[1] === "close") {
  const ids = JSON.parse(flag("--tabs") || "[]");
  out({ closed: ids.length, ids });
} else if (args[0] === "eval") {
  out("resultado-eval");
} else if (args[0] === "navigate") {
  out({ url: args[1], title: "Navegou", tab: flag("--tab"), navigated: true });
} else if (args[0] === "screenshot") {
  out({ path: flag("--output"), width: 10, height: 10 });
} else {
  out({});
}
`;

function tempSetup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "opin-bot-abas-"));
  const configPath = path.join(dir, "config.json");
  const config = deepMerge({ server: { host: "127.0.0.1", port: 0 }, news: { enabled: false }, memory: { autoUpdate: false } });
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
    async stop() {},
  });
}

test("abas controla as abas do navegador pelo chat", async () => {
  const fakeDir = fs.mkdtempSync(path.join(os.tmpdir(), "opin-fake-browse-"));
  const fakePath = path.join(fakeDir, "fake-browse.mjs");
  fs.writeFileSync(fakePath, FAKE_BROWSE, "utf8");
  configureBrowse({ bin: process.execPath, prefix: [fakePath] });

  const reply = [
    "Feito.",
    "~~~opin",
    JSON.stringify({
      acoes: [
        { acao: "abas", modo: "listar" },
        { acao: "abas", modo: "fechar", id: "12" },
        { acao: "abas", modo: "fechar", grupo: "OPIN BOT", manter_grupo: true },
        { acao: "abas", modo: "navegar", tab: "11", url: "https://www.youtube.com/results?search_query=4k+paisagem" },
        { acao: "abas", modo: "executar", tab: "11", expressao: "document.title" },
        { acao: "abas", modo: "ler", tab: "11" },
        { acao: "abas", modo: "clicar", tab: "11", seletor: "a#video-title" },
        { acao: "abas", modo: "digitar", tab: "11", seletor: "input#search", texto: "4k paisagem" },
        { acao: "abas", modo: "foto", tab: "11" },
      ],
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
      body: JSON.stringify({ conversationId: "main", message: "controla a aba" }),
    });
    assert.equal(res.status, 200);
    let state = null;
    for (let i = 0; i < 150; i++) {
      state = await (await fetch(addr.url + "/api/state")).json();
      const conv = state.conversations.find((c) => c.id === "main");
      const last = conv && conv.messages[conv.messages.length - 1];
      if (last && last.role === "assistant" && Array.isArray(last.chatActions)) break;
      await new Promise((r) => setTimeout(r, 25));
    }
    const assistant = state.conversations.find((c) => c.id === "main").messages.slice(-1)[0];
    assert.equal(assistant.chatActions.length, 9);
    for (const item of assistant.chatActions) {
      assert.equal(item.ok, true, `${item.acao} (${item.label}) falhou: ${item.detalhe}`);
    }
    assert.match(assistant.chatActions[0].detalhe, /11/);
    assert.match(assistant.chatActions[8].detalhe, /opin-bot-aba-/);
  } finally {
    resetBrowse();
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
    fs.rmSync(fakeDir, { recursive: true, force: true });
  }
});
