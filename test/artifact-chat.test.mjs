// Mini site criado pelo chat: o modelo emite um bloco ~~~artifact, o servidor
// extrai, guarda como artefato de site e serve o HTML na rota do artefato.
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "opin-bot-artifact-"));
  const configPath = path.join(dir, "config.json");
  const config = deepMerge({ server: { host: "127.0.0.1", port: 0 }, news: { enabled: false } });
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

test("chat cria mini site a partir do bloco artifact e serve o HTML", async () => {
  const html = "<!doctype html><html><head><title>QA</title></head><body><h1>QA site</h1></body></html>";
  const reply = [
    "Segue o mini site.",
    "~~~artifact",
    "title: Mini site QA",
    "kind: site",
    "entry: index.html",
    "@@@ index.html",
    html,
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
      body: JSON.stringify({ conversationId: "main", message: "Monte um mini site de teste" })
    });
    assert.equal(res.status, 200);

    let artifact = null;
    for (let i = 0; i < 120; i++) {
      const state = await (await fetch(`${addr.url}/api/state`)).json();
      artifact = (state.artifacts || []).find((item) => item.title === "Mini site QA");
      if (artifact) break;
      await new Promise((r) => setTimeout(r, 25));
    }
    assert.ok(artifact, "o artefato do mini site deveria ter sido criado");
    assert.equal(artifact.kind, "site");
    assert.equal(artifact.entry, "index.html");
    assert.ok((artifact.files || []).includes("index.html"));

    const page = await fetch(`${addr.url}/api/artifacts/${artifact.id}`);
    assert.equal(page.status, 200);
    assert.match(page.headers.get("content-type") || "", /text\/html/);
    const body = await page.text();
    assert.match(body, /<h1>QA site<\/h1>/);
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});
