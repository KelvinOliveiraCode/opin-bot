// Rotas de identidade: SOUL.md editável e o snapshot expondo o SOUL e a data
// da memória para o painel do agente.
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "opin-bot-identity-"));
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

test("GET /api/identity expõe SOUL e MEMÓRIA, e POST salva o SOUL", async () => {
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

    // O servidor semeia o SOUL.md na primeira execução.
    const before = await (await fetch(`${addr.url}/api/identity`)).json();
    assert.equal(before.soul.exists, true);
    assert.match(before.soul.text, /avise o usuário/i);

    const post = await fetch(`${addr.url}/api/identity/soul`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: "SOUL de teste\ncom duas linhas" })
    });
    assert.equal(post.status, 200);
    const saved = await post.json();
    assert.equal(saved.soul.text, "SOUL de teste\ncom duas linhas\n");

    const after = await (await fetch(`${addr.url}/api/identity`)).json();
    assert.equal(after.soul.exists, true);
    assert.match(after.soul.updatedAt, /^\d{4}-\d{2}-\d{2}T/);

    const state = await (await fetch(`${addr.url}/api/state`)).json();
    assert.equal(state.identity.soul.exists, true);
    // O estado carrega o preview, não o texto inteiro.
    assert.match(state.identity.soul.preview, /SOUL de teste/);
    assert.equal(state.identity.soul.text, undefined);
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});
