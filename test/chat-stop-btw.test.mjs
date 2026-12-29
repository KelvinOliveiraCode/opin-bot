// Parar a geracao e nota lateral (/btw): o stop derruba a rodada em curso e
// o /btw responde em sessao efemera sem esperar a rodada principal.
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "opin-bot-stop-"));
  const configPath = path.join(dir, "config.json");
  const config = deepMerge({
    server: { host: "127.0.0.1", port: 0 },
    news: { enabled: false },
    presence: { enabled: false },
    proactivity: { enabled: false }
  });
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
  return { dir, configPath, dataDir: path.join(dir, "data"), memoryDir: path.join(dir, "mem") };
}

// Chat principal trava no prompt ate ser parado; o cliente efemero responde.
function slowPiFactory(hooks) {
  return (opts) => {
    const ephemeral = opts && opts.ephemeral === true;
    return {
      opts,
      async start() {},
      async prompt() {
        if (ephemeral) return { text: "Resposta lateral curta." };
        return new Promise((resolve, reject) => {
          hooks.reject = reject;
          hooks.resolve = resolve;
        });
      },
      async stop() {
        if (!ephemeral && hooks.reject) hooks.reject(new Error("parado"));
      }
    };
  };
}

async function waitFor(fn, tries = 160) {
  for (let i = 0; i < tries; i++) {
    const value = await fn();
    if (value) return value;
    await new Promise((r) => setTimeout(r, 25));
  }
  return null;
}

test("stop interrompe a rodada e grava a mensagem de interrupcao", async () => {
  const setup = tempSetup();
  const hooks = {};
  const app = createApp({
    ...setup,
    rootDir,
    piFactory: slowPiFactory(hooks),
    collector: async () => ({ items: [], queries: [], sources: [] }),
    autoStartScheduler: false
  });
  try {
    const addr = await app.listen(0);
    const res = await fetch(`${addr.url}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ conversationId: "main", message: "tarefa longa" })
    });
    assert.equal(res.status, 200);

    const busy = await waitFor(async () => {
      const s = await (await fetch(`${addr.url}/api/state`)).json();
      return s.bot && s.bot.status === "trabalhando" ? s : null;
    });
    assert.ok(busy, "o bot deveria estar trabalhando");

    const stop = await fetch(`${addr.url}/api/chat/stop`, { method: "POST" });
    assert.equal(stop.status, 200);
    const stopBody = await stop.json();
    assert.equal(stopBody.ok, true);

    const stopped = await waitFor(async () => {
      const s = await (await fetch(`${addr.url}/api/state`)).json();
      const conv = (s.conversations || []).find((c) => c.id === "main");
      const last = conv && conv.messages[conv.messages.length - 1];
      return last && /interrompida/i.test(last.text || "") ? last : null;
    });
    assert.ok(stopped, "deveria gravar a mensagem de interrupcao");
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});

test("/btw responde enquanto a rodada principal continua", async () => {
  const setup = tempSetup();
  const hooks = {};
  const app = createApp({
    ...setup,
    rootDir,
    piFactory: slowPiFactory(hooks),
    collector: async () => ({ items: [], queries: [], sources: [] }),
    autoStartScheduler: false
  });
  try {
    const addr = await app.listen(0);
    await fetch(`${addr.url}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ conversationId: "main", message: "tarefa longa" })
    });
    const busy = await waitFor(async () => {
      const s = await (await fetch(`${addr.url}/api/state`)).json();
      return s.bot && s.bot.status === "trabalhando" ? s : null;
    });
    assert.ok(busy, "o bot deveria estar trabalhando");

    const btw = await fetch(`${addr.url}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ conversationId: "main", message: "/btw quanto e 2 + 2?" })
    });
    assert.equal(btw.status, 202);
    const body = await btw.json();
    assert.equal(body.btw, true);

    const side = await waitFor(async () => {
      const s = await (await fetch(`${addr.url}/api/state`)).json();
      const conv = (s.conversations || []).find((c) => c.id === "main");
      return (conv && conv.messages || []).find((m) => m.btw === true) || null;
    });
    assert.ok(side, "deveria existir a nota lateral");
    assert.match(side.text, /Resposta lateral curta/);

    const still = await (await fetch(`${addr.url}/api/state`)).json();
    assert.equal(still.bot.status, "trabalhando", "a rodada principal nao para no /btw");
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});
