// Rotas do cofre: adicionar, listar mascarado e remover, sem devolver segredo.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createApp } from "../server.mjs";
import { deepMerge } from "../lib/config.mjs";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function tempSetup(cfgOverride = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "opin-bot-vault-"));
  const configPath = path.join(dir, "config.json");
  const config = deepMerge({ server: { host: "127.0.0.1", port: 0 }, news: { enabled: false } }, cfgOverride);
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
  return { dir, configPath, dataDir: path.join(dir, "data"), memoryDir: path.join(dir, "mem") };
}

function fakePiFactory() {
  return {
    factory() {
      return {
        async start() {},
        async prompt() {
          return { text: "ok" };
        },
        async stop() {}
      };
    }
  };
}

test("cofre: adiciona, lista mascarado, exporta sem segredo e remove", async () => {
  const setup = tempSetup();
  const app = createApp({
    ...setup,
    rootDir,
    piFactory: fakePiFactory().factory,
    collector: async () => ({ items: [], queries: [], sources: [] }),
    autoStartScheduler: false
  });
  try {
    const addr = await app.listen(0);

    const empty = await (await fetch(`${addr.url}/api/vault`)).json();
    assert.deepEqual(empty.entries, []);

    const created = await fetch(`${addr.url}/api/vault`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Teste", user: "kelvin@example.com", secret: "segredo-123" })
    });
    assert.equal(created.status, 201);
    const body = await created.json();
    assert.equal(body.entry.name, "Teste");
    assert.equal(body.entry.secret, undefined);
    assert.match(body.entry.user, /k\*\*\*@e\*\*\*/);

    const list = await (await fetch(`${addr.url}/api/vault`)).json();
    assert.equal(list.entries.length, 1);
    assert.equal(list.entries[0].secret, undefined);

    const exported = await (await fetch(`${addr.url}/api/export`)).text();
    assert.ok(!exported.includes("segredo-123"));
    const exportedJson = JSON.parse(exported);
    assert.equal(exportedJson.config.remote.token, "");

    const removed = await fetch(`${addr.url}/api/vault/${body.entry.id}`, { method: "DELETE" });
    assert.equal(removed.status, 200);
    const after = await (await fetch(`${addr.url}/api/vault`)).json();
    assert.deepEqual(after.entries, []);
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});
