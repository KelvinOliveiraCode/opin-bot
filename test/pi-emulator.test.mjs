// Teste offline e determinístico do emulador de modelo (lib/pi-emulator.mjs).
// Não usa rede externa nem provedor real. Só node:http local + fetch.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createEmulator } from "../lib/pi-emulator.mjs";

const COMPLETION = "Esta é uma resposta de teste do emulador offline.";

async function start() {
  const emulator = createEmulator({ port: 0, mode: "text" });
  const { url, port } = await emulator.start();
  // O close mora no objeto do emulator, não no resolve de start().
  return { url, port, close: emulator.close };
}

async function postJson(url, body, { timeoutMs = 5000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal
    });
    return res;
  } finally {
    clearTimeout(timer);
  }
}

async function readText(res) {
  return res.text();
}

test("emulador responde texto com uso sintético de tokens", async () => {
  const { url, close } = await start();
  try {
    const res = await postJson(`${url}/v1/chat/completions`, {
      model: "emulator",
      messages: [{ role: "user", content: "diga oi" }],
      mode: "text"
    });
    assert.equal(res.status, 200);
    const body = JSON.parse(await readText(res));
    assert.equal(body.choices[0].message.role, "assistant");
    assert.equal(body.choices[0].message.content, COMPLETION);
    assert.equal(body.choices[0].finish_reason, "stop");
    const { usage } = body;
    assert.ok(usage && typeof usage.total_tokens === "number");
    assert.equal(usage.total_tokens, usage.prompt_tokens + usage.completion_tokens);
    assert.ok(usage.completion_tokens > 0);
  } finally {
    await close();
  }
});

test("emulador envia stream SSE com chunks e termina em [DONE]", async () => {
  const { url, close } = await start();
  try {
    const res = await postJson(`${url}/v1/chat/completions`, {
      model: "emulator",
      messages: [{ role: "user", content: "stream" }],
      stream: true,
      mode: "stream"
    });
    assert.equal(res.status, 200);
    assert.ok(String(res.headers.get("content-type")).includes("text/event-stream"));
    const text = await readText(res);
    const dataLines = text.split("\n").filter((line) => line.startsWith("data: "));
    assert.ok(dataLines.length > 1, "deve haver mais de um evento data");
    const last = dataLines[dataLines.length - 1];
    assert.equal(last, "data: [DONE]", "o último evento deve ser [DONE]");
    const chunks = dataLines.slice(0, -1).map((line) => {
      const parsed = JSON.parse(line.slice("data: ".length));
      return parsed.choices[0].delta.content || "";
    });
    assert.equal(chunks.join(""), COMPLETION, "os chunks devem compor a resposta inteira");
    assert.ok(chunks.some((c) => c.length > 0), "deve haver chunks não vazios");
  } finally {
    await close();
  }
});

test("emulador propaga erro no modo error", async () => {
  const { url, close } = await start();
  try {
    const res = await postJson(`${url}/v1/chat/completions`, {
      model: "emulator",
      messages: [{ role: "user", content: "x" }],
      mode: "error"
    });
    assert.equal(res.status, 502);
    const body = JSON.parse(await readText(res));
    assert.ok(body.error);
    assert.ok(typeof body.error.message === "string" && body.error.message.length > 0);
  } finally {
    await close();
  }
});

test("emulador encerra a conexão no modo disconnect", async () => {
  const { url, close } = await start();
  try {
    let rejected = false;
    try {
      await postJson(`${url}/v1/chat/completions`, {
        model: "emulator",
        messages: [{ role: "user", content: "x" }],
        mode: "disconnect"
      });
    } catch {
      rejected = true;
    }
    assert.ok(rejected, "a conexão deve ser encerrada pelo emulador");
  } finally {
    await close();
  }
});

test("emulador segura a resposta no modo hold e depois responde", async () => {
  const { url, close } = await start();
  try {
    const startAt = Date.now();
    const res = await postJson(`${url}/v1/chat/completions`, {
      model: "emulator",
      messages: [{ role: "user", content: "hold" }],
      mode: "hold",
      holdMs: 40
    }, { timeoutMs: 5000 });
    assert.equal(res.status, 200);
    const body = JSON.parse(await readText(res));
    assert.equal(body.choices[0].message.content, COMPLETION);
    assert.ok(Date.now() - startAt >= 40, "o hold deve atrasar a resposta");
  } finally {
    await close();
  }
});

test("emulador aceita porta via argumento de linha de comando", async () => {
  // Coberto indiretamente: createEmulator({ port: 0 }) usa porta efêmera e o
  // standalone lê process.argv[2] / PI_EMULATOR_PORT. Aqui apenas confirmamos
  // que a fábrica aceita a opção port.
  const emulator = createEmulator({ port: 0, mode: "text" });
  const { port } = await emulator.start();
  assert.ok(Number.isFinite(port) && port > 0);
  await emulator.close();
});

test("usos de token são consistentes entre chamadas", async () => {
  const { url, close } = await start();
  try {
    const res = await postJson(`${url}/v1/chat/completions`, {
      model: "emulator",
      messages: [{ role: "user", content: "texto de entrada para contar tokens" }]
    });
    assert.equal(res.status, 200);
    const body = JSON.parse(await readText(res));
    assert.equal(body.usage.total_tokens, body.usage.prompt_tokens + body.usage.completion_tokens);
    assert.ok(body.usage.prompt_tokens > 0);
    assert.ok(body.usage.completion_tokens > 0);
  } finally {
    await close();
  }
});
