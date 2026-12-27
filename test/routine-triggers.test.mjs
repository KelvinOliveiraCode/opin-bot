// Testes dos gatilhos de rotina extraídos do rakazo: change-watch (arquivo) e
// webhook. Camada pura em lib/routine-triggers.mjs + rota webhook no server.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createApp } from "../server.mjs";
import { deepMerge } from "../lib/config.mjs";
import {
  normalizeRoutineTrigger,
  fileFingerprint,
  shouldRunFileWatch,
  seedFileWatch,
  markFileWatchRun
} from "../lib/routine-triggers.mjs";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function tempSetup(cfgOverride = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "opin-bot-triggers-"));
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

test("normalizeRoutineTrigger fecha change e webhook e rejeita o resto", () => {
  const change = normalizeRoutineTrigger({ type: "change", path: "C:\\temp\\a.txt", intervalMinutes: 10 });
  assert.equal(change.type, "change");
  assert.equal(change.path, "C:\\temp\\a.txt");
  assert.equal(change.intervalMinutes, 10);

  const webhook = normalizeRoutineTrigger({ type: "webhook", secret: "s3cret" });
  assert.equal(webhook.type, "webhook");
  assert.equal(webhook.secret, "s3cret");

  assert.equal(normalizeRoutineTrigger({ type: "change" }), null); // change exige path
  assert.equal(normalizeRoutineTrigger({ type: "cron" }), null); // tipo desconhecido
  assert.equal(normalizeRoutineTrigger(null), null);
});

test("fileFingerprint muda quando o arquivo muda", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "opin-fp-"));
  try {
    const file = path.join(dir, "a.txt");
    fs.writeFileSync(file, "um");
    const fp1 = fileFingerprint(file);
    fs.writeFileSync(file, "um do tamanho bem maior");
    const fp2 = fileFingerprint(file);
    assert.notEqual(fp1, fp2);
    assert.equal(fileFingerprint(path.join(dir, "nao-existe.txt")), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("shouldRunFileWatch só dispara após mudança e intervalo", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "opin-watch-"));
  try {
    const file = path.join(dir, "alvo.txt");
    fs.writeFileSync(file, "conteudo inicial");
    const now = new Date();
    const routine = { trigger: { type: "change", path: file, intervalMinutes: 5 } };

    // Primeira observação: não roda, só estabelece a base.
    assert.equal(shouldRunFileWatch(routine, now), false);
    seedFileWatch(routine, now);
    assert.ok(routine.lastWatchFingerprint);

    // Sem mudança: não roda.
    assert.equal(shouldRunFileWatch(routine, now), false);

    // Mudou o arquivo e o intervalo já passou (lastWatchRunAt ainda não marcado): roda.
    fs.writeFileSync(file, "conteudo novo bem diferente");
    assert.equal(shouldRunFileWatch(routine, now), true);
    markFileWatchRun(routine, now);

    // Logo após rodar, dentro do intervalo: não roda de novo.
    assert.equal(shouldRunFileWatch(routine, now), false);

    // Fora do intervalo, mesmo sem mudança: não roda.
    const future = new Date(now.getTime() + 10 * 60000);
    assert.equal(shouldRunFileWatch(routine, future), false);

    // Fora do intervalo e com mudança: roda.
    fs.writeFileSync(file, "mais uma mudanca de tamanho");
    assert.equal(shouldRunFileWatch(routine, future), true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("webhook dispara rotina de gatilho externo e respeita o segredo", async () => {
  const setup = tempSetup();
  const app = createApp({ ...setup, rootDir, piFactory: fakePiFactory().factory, collector: emptyCollector, autoStartScheduler: false });
  try {
    const addr = await app.listen(0);

    const created = await fetch(`${addr.url}/api/routines`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "Rotina webhook", instruction: "faça algo", trigger: { type: "webhook", secret: "abc123" } })
    });
    assert.equal(created.status, 201);
    const routine = await created.json();
    assert.equal(routine.trigger.type, "webhook");

    const bad = await fetch(`${addr.url}/api/webhooks/${routine.id}?secret=errado`, { method: "POST" });
    assert.equal(bad.status, 403);

    const good = await fetch(`${addr.url}/api/webhooks/${routine.id}?secret=abc123`, { method: "POST" });
    assert.equal(good.status, 202);

    const plain = await fetch(`${addr.url}/api/routines`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "Rotina comum" })
    });
    const plainRoutine = await plain.json();
    const notWebhook = await fetch(`${addr.url}/api/webhooks/${plainRoutine.id}`, { method: "POST" });
    assert.equal(notWebhook.status, 404);
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});