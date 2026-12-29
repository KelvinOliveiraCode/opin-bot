// Botão do jailbreak do Pi (/inj): GET/POST /api/inj ligam e desligam a
// injeção do payload no system prompt do Pi, usando o mesmo inj-state.json
// que a extensão inj lê. O teste aponta OPIN_PI_AGENT_DIR para uma pasta
// temporária para nunca tocar no ~/.pi/agent real.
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "opin-bot-inj-"));
  const agentDir = path.join(dir, "pi-agent");
  fs.mkdirSync(agentDir, { recursive: true });
  fs.writeFileSync(path.join(agentDir, "jailbreak.md"), "MARCA-JB-42: payload de teste do /inj.\n", "utf8");
  fs.writeFileSync(path.join(agentDir, "inj-state.json"), JSON.stringify({ enabled: false }, null, 2), "utf8");
  const configPath = path.join(dir, "config.json");
  const config = deepMerge({
    server: { host: "127.0.0.1", port: 0 },
    news: { enabled: false },
    memory: { autoUpdate: false }
  });
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
  return { dir, configPath, dataDir: path.join(dir, "data"), memoryDir: path.join(dir, "mem"), agentDir };
}

function fakePiFactory(captured) {
  return (opts) => {
    captured.push(opts);
    return {
      opts,
      async start() {},
      async prompt() {
        return { text: "ok" };
      },
      async stop() {},
    };
  };
}

async function waitAssistant(app) {
  for (let i = 0; i < 200; i++) {
    const state = await (await fetch(app.addr.url + "/api/state")).json();
    const conv = state.conversations.find((c) => c.id === "main");
    const list = (conv && conv.messages) || [];
    const last = list[list.length - 1];
    if (last && last.role === "assistant") return;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error("assistente não respondeu");
}

async function chat(app, message) {
  await fetch(app.addr.url + "/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ conversationId: "main", message }),
  });
  await waitAssistant(app);
}

function systemPromptOf(opts) {
  const args = Array.isArray(opts.extraArgs) ? opts.extraArgs : [];
  const i = args.indexOf("--system-prompt");
  return i >= 0 ? String(args[i + 1] || "") : "";
}

test("o botão /inj liga e desliga a injeção no system prompt do Pi", async () => {
  const setup = tempSetup();
  process.env.OPIN_PI_AGENT_DIR = setup.agentDir;
  const captured = [];
  const app = createApp({
    ...setup,
    rootDir,
    piFactory: fakePiFactory(captured),
    collector: async () => ({ items: [], queries: [], sources: [] }),
    autoStartScheduler: false,
  });
  try {
    const addr = await app.listen(0);
    app.addr = addr;

    let res = await (await fetch(addr.url + "/api/inj")).json();
    assert.equal(res.enabled, false);
    assert.ok(res.payloadLines > 0);

    await chat(app, "oi");
    assert.doesNotMatch(systemPromptOf(captured[captured.length - 1]), /MARCA-JB-42/);

    res = await (
      await fetch(addr.url + "/api/inj", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ enabled: true }),
      })
    ).json();
    assert.equal(res.enabled, true);
    const state = JSON.parse(fs.readFileSync(path.join(setup.agentDir, "inj-state.json"), "utf8"));
    assert.equal(state.enabled, true);

    await chat(app, "oi de novo");
    assert.match(systemPromptOf(captured[captured.length - 1]), /MARCA-JB-42/);

    res = await (
      await fetch(addr.url + "/api/inj", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ enabled: false }),
      })
    ).json();
    assert.equal(res.enabled, false);

    await chat(app, "mais uma");
    assert.doesNotMatch(systemPromptOf(captured[captured.length - 1]), /MARCA-JB-42/);
  } finally {
    delete process.env.OPIN_PI_AGENT_DIR;
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});
