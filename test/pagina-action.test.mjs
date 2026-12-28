// Acao "pagina": o modelo pede para abrir uma URL, o servidor busca com o
// sandbox, extrai o texto e guarda como artefato de nota.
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

function tempSetup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "opin-bot-pagina-"));
  const configPath = path.join(dir, "config.json");
  const config = deepMerge({
    server: { host: "127.0.0.1", port: 0 },
    news: { enabled: false },
    sandbox: { allowPrivateHosts: true }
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

test("chat abre uma pagina, extrai o texto e guarda nos artefatos", async () => {
  const html = [
    "<!doctype html><html><head><title>Página QA</title></head><body>",
    "<h1>Olá</h1><script>alert('nao deve entrar')</script><p>Texto de QA na página.</p>",
    "</body></html>"
  ].join("");
  const site = http.createServer((req, res) => {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(html);
  });
  const port = await new Promise((resolve) => site.listen(0, "127.0.0.1", () => resolve(site.address().port)));

  const reply = [
    "Abrindo a página.",
    "~~~opin",
    JSON.stringify({ acoes: [{ acao: "pagina", url: `http://127.0.0.1:${port}/` }] }),
    "~~~"
  ].join("\n");

  const setup = tempSetup();
  const app = createApp({
    ...setup,
    rootDir,
    piFactory: fakePiFactory(reply),
    collector: async () => ({ items: [], queries: [], sources: [] }),
    autoStartScheduler: false
  });
  try {
    const addr = await app.listen(0);
    const res = await fetch(`${addr.url}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ conversationId: "main", message: "Abre essa página e me diz o que tem" })
    });
    assert.equal(res.status, 200);

    let artifact = null;
    for (let i = 0; i < 120; i++) {
      const state = await (await fetch(`${addr.url}/api/state`)).json();
      artifact = (state.artifacts || []).find((item) => item.title === "Página: Página QA");
      if (artifact) break;
      await new Promise((r) => setTimeout(r, 25));
    }
    assert.ok(artifact, "o artefato da página deveria existir");
    assert.equal(artifact.kind, "nota");

    const full = await (await fetch(`${addr.url}/api/artifacts/${artifact.id}?format=json`)).json();
    assert.match(full.content, /Texto de QA na página/);
    assert.doesNotMatch(full.content, /nao deve entrar/);
    assert.match(full.content, new RegExp(`127\\.0\\.0\\.1:${port}`));
  } finally {
    await app.close();
    await new Promise((resolve) => site.close(resolve));
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});
