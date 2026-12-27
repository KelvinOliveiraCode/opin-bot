// Testes das aprovações extraídas do rakazo: modo auto, away e expiração
// sem supervisão (lib/store.mjs expireStaleApprovals + server.mjs).
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createApp } from "../server.mjs";
import { deepMerge } from "../lib/config.mjs";
import { Store } from "../lib/store.mjs";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function tempSetup(cfgOverride = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "opin-bot-approvals-"));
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

const emptyCollector = async () => ({ items: [], queries: [], sources: [] });

test("modo auto aprova categoria de baixo risco sem perguntar", async () => {
  const setup = tempSetup({ approval: { mode: "auto" } });
  const app = createApp({ ...setup, rootDir, piFactory: fakePiFactory().factory, collector: emptyCollector, autoStartScheduler: false });
  try {
    const addr = await app.listen(0);
    const res = await fetch(`${addr.url}/api/approvals`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "site.add", label: "Adicionar site", payload: { url: "https://example.com", name: "Example" } })
    });
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.approval.status, "auto_aprovada");
    assert.equal(body.executed, true);
    const state = await (await fetch(`${addr.url}/api/state`)).json();
    assert.ok(state.sites.some((s) => s.url.includes("example.com")), "site deve ter sido adicionado");
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});

test("modo ask (padrão) deixa site.add pendente", async () => {
  const setup = tempSetup();
  const app = createApp({ ...setup, rootDir, piFactory: fakePiFactory().factory, collector: emptyCollector, autoStartScheduler: false });
  try {
    const addr = await app.listen(0);
    const res = await fetch(`${addr.url}/api/approvals`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "site.add", label: "Adicionar site", payload: { url: "https://example.org", name: "Example" } })
    });
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.approval.status, "pendente");
    assert.equal(body.executed, false);
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});

test("modo away não aprova no automático mesmo com modo auto", async () => {
  const setup = tempSetup({ approval: { mode: "auto", away: true } });
  const app = createApp({ ...setup, rootDir, piFactory: fakePiFactory().factory, collector: emptyCollector, autoStartScheduler: false });
  try {
    const addr = await app.listen(0);
    const res = await fetch(`${addr.url}/api/approvals`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "site.add", label: "Adicionar site", payload: { url: "https://away.example", name: "Away" } })
    });
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.approval.status, "pendente");
    assert.equal(body.executed, false);
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});

test("expireStaleApprovals só expira sem supervisão e respeita o teto", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "opin-bot-expire-"));
  try {
    const store = new Store(dir, path.join(dir, "mem"));
    const approval = store.addApproval({ kind: "task.add", label: "velha", payload: { text: "x" }, status: "pendente" });
    // Envelhece a aprovação para além do teto de 30 minutos.
    store.state.approvals[0].createdAt = new Date(Date.now() - 60 * 60 * 1000).toISOString();

    // Presença recente (idleMs pequeno): nada expira.
    assert.equal(store.expireStaleApprovals(30 * 60 * 1000, { idleMs: 1000 }), 0);
    assert.equal(store.state.approvals.find((a) => a.id === approval.id).status, "pendente");

    // Sem supervisão (idleMs acima do teto): expira a aprovação velha.
    assert.equal(store.expireStaleApprovals(30 * 60 * 1000, { idleMs: 60 * 60 * 1000 }), 1);
    assert.equal(store.state.approvals.find((a) => a.id === approval.id).status, "expirada");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});