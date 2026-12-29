// Acao "navegador": o modelo pede para abrir um site e o servidor chama o
// relay, que abre a aba no navegador do usuario.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createApp } from "../server.mjs";
import { deepMerge } from "../lib/config.mjs";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function tempSetup(relayUrl) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "opin-bot-nav-"));
  const configPath = path.join(dir, "config.json");
  const config = deepMerge({
    server: { host: "127.0.0.1", port: 0 },
    news: { enabled: false },
    sandbox: { browser: true, allowPrivateHosts: true },
    browser: { relayUrl, groupTabs: false }
  });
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

test("chat abre a URL no navegador e confirma a acao", async () => {
  const opened = [];
  const relay = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      if (req.url === "/health") {
        res.writeHead(200, { "content-type": "application/json" });
        return res.end(JSON.stringify({ ok: true }));
      }
      if (req.url === "/open" && req.method === "POST") {
        opened.push(JSON.parse(Buffer.concat(chunks).toString("utf8")).url);
        res.writeHead(200, { "content-type": "application/json" });
        return res.end(JSON.stringify({ tabId: "tab-1" }));
      }
      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "rota desconhecida" }));
    });
  });
  const port = await new Promise((resolve) => relay.listen(0, "127.0.0.1", () => resolve(relay.address().port)));

  const reply = [
    "Abrindo no seu navegador.",
    "~~~opin",
    JSON.stringify({ acoes: [{ acao: "navegador", url: "https://www.youtube.com/" }] }),
    "~~~"
  ].join("\n");

  const setup = tempSetup("http://127.0.0.1:" + port);
  const app = createApp({
    ...setup,
    rootDir,
    piFactory: fakePiFactory(reply),
    collector: async () => ({ items: [], queries: [], sources: [] }),
    autoStartScheduler: false
  });
  try {
    const addr = await app.listen(0);
    const res = await fetch(addr.url + "/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ conversationId: "main", message: "abre o youtube no meu navegador" })
    });
    assert.equal(res.status, 200);

    let message = null;
    for (let i = 0; i < 120; i++) {
      const state = await (await fetch(addr.url + "/api/state")).json();
      const conv = (state.conversations || []).find((c) => c.id === "main");
      const list = (conv && conv.messages) || [];
      const withAction = list.find((m) => Array.isArray(m.chatActions) && m.chatActions.length);
      if (withAction) {
        message = withAction;
        break;
      }
      await new Promise((r) => setTimeout(r, 25));
    }

    assert.deepEqual(opened, ["https://www.youtube.com/"]);
    assert.ok(message, "a mensagem deveria trazer o resultado da acao");
    assert.equal(message.chatActions[0].acao, "navegador");
    assert.equal(message.chatActions[0].ok, true);
  } finally {
    await app.close();
    await new Promise((resolve) => relay.close(resolve));
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});
