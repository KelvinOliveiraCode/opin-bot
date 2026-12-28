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

function tempSetup(cfgOverride = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "opin-bot-takeover-"));
  const configPath = path.join(dir, "config.json");
  const config = deepMerge(
    { server: { host: "127.0.0.1", port: 0 }, news: { enabled: false }, sandbox: { browser: true } },
    cfgOverride
  );
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
  return { dir, configPath, dataDir: path.join(dir, "data"), memoryDir: path.join(dir, "mem") };
}

function fakeRelay() {
  const state = { on: false, reason: "", visible: true, opens: 0, calls: [] };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    const send = (status, payload) => {
      res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify(payload));
    };
    if (req.method === "GET" && url.pathname === "/health") return send(200, { ok: true });
    if (req.method === "GET" && url.pathname === "/takeover") return send(200, state);
    if (req.method === "POST" && url.pathname === "/takeover") {
      let body = "";
      req.on("data", (chunk) => (body += chunk));
      req.on("end", () => {
        const parsed = body ? JSON.parse(body) : {};
        state.on = parsed.enable === true;
        state.reason = String(parsed.reason || "");
        state.calls.push(parsed);
        send(200, state);
      });
      return;
    }
    if (req.method === "POST" && url.pathname === "/open") {
      state.opens++;
      return send(200, { tabId: "fake-tab-" + state.opens });
    }
    send(404, { error: "rota falsa" });
  });
  return { server, state, port: () => new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server.address().port))) };
}

function fakePiFactory(reply) {
  return {
    factory() {
      return {
        async start() {},
        async prompt() {
          return { text: reply };
        },
        async stop() {}
      };
    }
  };
}

function waitFor(fn, { tries = 100, delay = 25 } = {}) {
  return new Promise((resolve, reject) => {
    let last = null;
    const attempt = async () => {
      try {
        last = await fn();
      } catch (err) {
        last = err;
      }
      if (last) return resolve(last);
      if (tries-- <= 0) return reject(new Error("tempo esgotado"));
      setTimeout(attempt, delay);
    };
    attempt();
  });
}

test("rota /api/browser/takeover proxyia o estado e registra auditoria", async () => {
  const relay = fakeRelay();
  const relayPort = await relay.port();
  const setup = tempSetup({ browser: { relayUrl: `http://127.0.0.1:${relayPort}` } });
  const app = createApp({
    ...setup,
    rootDir,
    piFactory: fakePiFactory("ok").factory,
    collector: async () => ({ items: [], queries: [], sources: [] }),
    autoStartScheduler: false
  });
  try {
    const addr = await app.listen(0);
    const get = await fetch(`${addr.url}/api/browser/takeover`);
    assert.equal(get.status, 200);
    assert.equal((await get.json()).on, false);

    const post = await fetch(`${addr.url}/api/browser/takeover`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ enable: true, reason: "captcha de teste" })
    });
    assert.equal(post.status, 200);
    const on = await post.json();
    assert.equal(on.on, true);
    assert.equal(on.reason, "captcha de teste");
    assert.equal(relay.state.calls.at(-1).enable, true);

    const state = await (await fetch(`${addr.url}/api/state`)).json();
    assert.ok(
      state.audit.some((entry) => entry.action === "entregou o navegador ao humano" || entry.text === "entregou o navegador ao humano"),
      JSON.stringify(state.audit.slice(-3))
    );
    // O chat recebe o aviso de entrega, com o que fazer na janela do bot.
    const main = state.conversations.find((c) => c.id === "main");
    const handover = main.messages.at(-1);
    assert.equal(handover.role, "assistant");
    assert.match(handover.text, /Navegador aberto para você/);
    assert.equal(handover.card.title, "Navegador sob seu controle");

    const off = await fetch(`${addr.url}/api/browser/takeover`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ enable: false })
    });
    assert.equal((await off.json()).on, false);
    assert.equal(relay.state.calls.at(-1).enable, false);
    const afterState = await (await fetch(`${addr.url}/api/state`)).json();
    const afterMain = afterState.conversations.find((c) => c.id === "main");
    assert.match(afterMain.messages.at(-1).text, /Navegador liberado para o bot/);
  } finally {
    await app.close();
    await new Promise((resolve) => relay.server.close(resolve));
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});

test("a tomada do chat ativa o takeover e bloqueia abrir o navegador durante o controle", async () => {
  const relay = fakeRelay();
  const relayPort = await relay.port();
  const setup = tempSetup({ browser: { relayUrl: `http://127.0.0.1:${relayPort}` } });
  const reply = "Ok.\n~~~opin\n{\"acoes\":[{\"acao\":\"tomada\",\"ativa\":true,\"motivo\":\"login no site\"}]}\n~~~";
  const app = createApp({
    ...setup,
    rootDir,
    piFactory: fakePiFactory(reply).factory,
    collector: async () => ({ items: [], queries: [], sources: [] }),
    autoStartScheduler: false
  });
  try {
    const addr = await app.listen(0);
    const res = await fetch(`${addr.url}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: "entrega o navegador para eu fazer o login" })
    });
    assert.equal(res.status, 200);

    await waitFor(() => relay.state.on === true);
    assert.equal(relay.state.reason, "login no site");

    const approval = await fetch(`${addr.url}/api/approvals`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "browser.open", label: "Abrir site", payload: { url: "https://example.com" } })
    });
    const pending = await approval.json();
    assert.equal(approval.status, 201, JSON.stringify(pending));
    const decidedRes = await fetch(`${addr.url}/api/approvals/${pending.approval.id}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ decision: "approve" })
    });
    const decidedBody = await decidedRes.json();
    assert.equal(decidedRes.status, 400, JSON.stringify(pending) + " / " + JSON.stringify(decidedBody));
    assert.match(String(decidedBody.error || ""), /controle humano/);
    assert.equal(relay.state.opens, 0);
  } finally {
    await app.close();
    await new Promise((resolve) => relay.server.close(resolve));
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});