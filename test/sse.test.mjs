import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createApp } from "../server.mjs";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("SSE transmite estado, delta de streaming e fim do chat", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "opin-sse-"));
  const configPath = path.join(dir, "config.json");
  fs.writeFileSync(configPath, JSON.stringify({ server: { host: "127.0.0.1", port: 0 }, news: { enabled: false }, memory: { autoUpdate: false } }));

  const piFactory = () => ({
    running: false,
    async start() {
      this.running = true;
    },
    async prompt(text, { onDelta }) {
      onDelta("Olá");
      await new Promise((r) => setTimeout(r, 20));
      onDelta(", mundo");
      return { text: "Olá, mundo" };
    },
    async stop() {
      this.running = false;
    }
  });

  const app = createApp({
    rootDir,
    configPath,
    dataDir: path.join(dir, "data"),
    memoryDir: path.join(dir, "mem"),
    piFactory,
    collector: async () => ({ items: [], queries: [] }),
    autoStartScheduler: false
  });

  const controller = new AbortController();
  try {
    const addr = await app.listen(0);
    const sseRes = await fetch(`${addr.url}/api/events`, { signal: controller.signal });
    assert.equal(sseRes.status, 200);
    assert.match(sseRes.headers.get("content-type"), /text\/event-stream/);

    const reader = sseRes.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    const pump = (async () => {
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          if (buffer.includes("event: chat_done") && buffer.includes("event: state")) break;
        }
      } catch {}
    })();

    const post = await fetch(`${addr.url}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: "Oi" })
    });
    assert.equal(post.status, 200);

    await Promise.race([pump, new Promise((_, reject) => setTimeout(() => reject(new Error("SSE sem chat_done a tempo")), 3000))]);
    controller.abort();

    assert.match(buffer, /event: state\ndata: /);
    assert.match(buffer, /event: chat_delta\ndata: \{"conversationId":"main","text":"Olá"\}/);
    assert.match(buffer, /event: chat_delta\ndata: \{"conversationId":"main","text":", mundo"\}/);
    assert.match(buffer, /event: chat_done\ndata: \{"conversationId":"main","text":"Olá, mundo"\}/);
    assert.ok(buffer.includes('"status":"trabalhando"'));
  } finally {
    controller.abort();
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
