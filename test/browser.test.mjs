import test from "node:test";
import assert from "node:assert/strict";

import { createBrowserRelay } from "../lib/browser.mjs";

const RELAY = "http://127.0.0.1:19989";

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

// Registra cada chamada e responde por rota. Devolve também as chamadas para asfeições.
function fakeRelay(routes = {}) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const parsed = new URL(url);
    const key = init.method + " " + parsed.pathname;
    calls.push({ key, url, init });
    const handler = routes[key];
    if (typeof handler === "function") return handler(init, parsed);
    return jsonResponse({ error: "rota não prevista: " + key }, 404);
  };
  return { fetchImpl, calls };
}

test("health devolve ok true", async () => {
  const { fetchImpl, calls } = fakeRelay({
    "GET /health": () => jsonResponse({ ok: true }),
  });
  const relay = createBrowserRelay({ relayUrl: RELAY, fetchImpl });
  const out = await relay.health();
  assert.deepEqual(out, { ok: true });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].key, "GET /health");
});

test("tabs normaliza e descarta entradas inválidas", async () => {
  const { fetchImpl } = fakeRelay({
    "GET /tabs": () =>
      jsonResponse({
        tabs: [
          { id: "a", url: "https://example.com", title: "Exemplo" },
          { id: "", url: "https://ignorar.example.com", title: "sem id" },
          { url: "https://semid.example.com" },
          null,
          "lixo",
          { id: "b", title: 123 },
        ],
      }),
  });
  const relay = createBrowserRelay({ relayUrl: RELAY, fetchImpl });
  const out = await relay.tabs();
  assert.deepEqual(out, {
    tabs: [
      { id: "a", url: "https://example.com", title: "Exemplo" },
      { id: "b", url: "", title: "" },
    ],
  });
});

test("open rejeita file:// e 127.0.0.1 quando allowPrivateHosts é false", async () => {
  const { fetchImpl, calls } = fakeRelay({
    "POST /open": () => jsonResponse({ tabId: "t1" }),
  });
  const relay = createBrowserRelay({ relayUrl: RELAY, fetchImpl });

  await assert.rejects(relay.open("file:///c:/windows/win.ini"), (err) => {
    assert.equal(err.code, "EUNSAFE");
    return true;
  });
  await assert.rejects(relay.open("http://127.0.0.1:3000/painel"), (err) => {
    assert.equal(err.code, "EUNSAFE");
    return true;
  });
  await assert.rejects(relay.open("http://10.0.0.5/"), (err) => err.code === "EUNSAFE");
  assert.equal(calls.length, 0, "relay não pode ser chamado para url bloqueada");

  const ok = await relay.open("https://example.com/a#topo");
  assert.deepEqual(ok, { tabId: "t1", mode: "", note: "" });
  assert.equal(calls.length, 1);
  assert.deepEqual(JSON.parse(calls[0].init.body), { url: "https://example.com/a" });
});

test("open permite host privado quando allowPrivateHosts é true", async () => {
  const { fetchImpl, calls } = fakeRelay({
    "POST /open": () => jsonResponse({ tabId: "priv" }),
  });
  const relay = createBrowserRelay({ relayUrl: RELAY, fetchImpl, allowPrivateHosts: true });
  const out = await relay.open("http://127.0.0.1:3000/painel");
  assert.deepEqual(out, { tabId: "priv", mode: "", note: "" });
  assert.deepEqual(JSON.parse(calls[0].init.body), { url: "http://127.0.0.1:3000/painel" });
});

test("read aplica o corte de campo e o teto de maxBytes", async () => {
  const big = "x".repeat(5000);
  const { fetchImpl } = fakeRelay({
    "POST /read": (init, parsed) => {
      assert.equal(parsed.pathname, "/read");
      return jsonResponse({ url: "https://example.com", title: "Titulo", text: big });
    },
  });
  const relay = createBrowserRelay({ relayUrl: RELAY, fetchImpl, maxBytes: 4 * 1024 * 1024 });
  const out = await relay.read("t1");
  assert.equal(out.url, "https://example.com");
  assert.equal(out.title, "Titulo");
  assert.equal(out.text.length, 5000);

  // um corpo acima de maxBytes vira erro tipado em vez de leitura parcial silenciosa.
  const overflow = fakeRelay({
    "POST /read": () => new Response("y".repeat(4096), { status: 200 }),
  });
  const tight = createBrowserRelay({ relayUrl: RELAY, fetchImpl: overflow.fetchImpl, maxBytes: 1024 });
  await assert.rejects(tight.read("t1"), (err) => {
    assert.equal(err.code, "EBODY");
    return true;
  });

  // campo text acima do teto de exibição é cortado.
  const hugeText = fakeRelay({
    "POST /read": () => jsonResponse({ url: "https://example.com", title: "T", text: "z".repeat(50000) }),
  });
  const capped = createBrowserRelay({ relayUrl: RELAY, fetchImpl: hugeText.fetchImpl });
  const clipped = await capped.read("t1");
  assert.equal(clipped.text.length, 20000);
});

test("click, type e submit usam o caminho e o corpo corretos", async () => {
  const { fetchImpl, calls } = fakeRelay({
    "POST /click": () => jsonResponse({ ok: true }),
    "POST /type": () => jsonResponse({ ok: true }),
    "POST /submit": () => jsonResponse({ ok: true }),
  });
  const relay = createBrowserRelay({ relayUrl: RELAY, fetchImpl });

  assert.deepEqual(await relay.click("t1", "#botao"), { ok: true });
  assert.deepEqual(await relay.type("t1", "#campo", "olá"), { ok: true });
  assert.deepEqual(await relay.submit("t1", "form"), { ok: true });

  assert.equal(calls[0].key, "POST /click");
  assert.deepEqual(JSON.parse(calls[0].init.body), { tabId: "t1", selector: "#botao" });
  assert.equal(calls[1].key, "POST /type");
  assert.deepEqual(JSON.parse(calls[1].init.body), { tabId: "t1", selector: "#campo", text: "olá" });
  assert.equal(calls[2].key, "POST /submit");
  assert.deepEqual(JSON.parse(calls[2].init.body), { tabId: "t1", selector: "form" });
});

test("requireApproval false gera erro 403 antes de chamar o relay", async () => {
  const { fetchImpl, calls } = fakeRelay({
    "POST /open": () => jsonResponse({ tabId: "t1" }),
    "POST /click": () => jsonResponse({ ok: true }),
    "POST /type": () => jsonResponse({ ok: true }),
    "POST /submit": () => jsonResponse({ ok: true }),
  });
  const seen = [];
  const relay = createBrowserRelay({
    relayUrl: RELAY,
    fetchImpl,
    requireApproval: (descriptor) => {
      seen.push(descriptor);
      return false;
    },
  });

  for (const run of [
    () => relay.open("https://example.com"),
    () => relay.click("t1", "#a"),
    () => relay.type("t1", "#campo", "texto"),
    () => relay.submit("t1", "form"),
  ]) {
    await assert.rejects(run, (err) => {
      assert.equal(err.status, 403);
      return true;
    });
  }
  assert.equal(calls.length, 0, "relay não pode ser chamado quando aprovacao nega");
  assert.equal(seen.length, 4);
  assert.deepEqual(seen[0], { action: "open", url: "https://example.com/", tabId: null, selector: null });
  assert.deepEqual(seen[1], { action: "click", url: null, tabId: "t1", selector: "#a" });
});

test("requireApproval true deixa passar e recebe o descritor certo", async () => {
  const { fetchImpl, calls } = fakeRelay({
    "POST /submit": () => jsonResponse({ ok: true }),
  });
  const seen = [];
  const relay = createBrowserRelay({
    relayUrl: RELAY,
    fetchImpl,
    requireApproval: (descriptor) => {
      seen.push(descriptor);
      return true;
    },
  });
  const out = await relay.submit("t9", "form#envio");
  assert.deepEqual(out, { ok: true });
  assert.equal(calls.length, 1);
  assert.deepEqual(seen[0], { action: "submit", url: null, tabId: "t9", selector: "form#envio" });
});

test("timeout dispara erro de abort", async () => {
  const fetchImpl = (url, init) =>
    new Promise((resolve, reject) => {
      init.signal.addEventListener("abort", () => {
        const err = new Error("aborted");
        err.name = "AbortError";
        reject(err);
      });
    });
  const relay = createBrowserRelay({ relayUrl: RELAY, fetchImpl, timeoutMs: 1000 });
  await assert.rejects(relay.health(), (err) => {
    assert.equal(err.name, "AbortError");
    assert.equal(err.message, "Tempo esgotado");
    return true;
  });
});

test("status de erro do relay vira erro tipado com status e mensagem", async () => {
  const { fetchImpl } = fakeRelay({
    "POST /open": () => jsonResponse({ error: "aba cheia" }, 429),
  });
  const relay = createBrowserRelay({ relayUrl: RELAY, fetchImpl });
  await assert.rejects(relay.open("https://example.com"), (err) => {
    assert.equal(err.status, 429);
    assert.equal(err.message, "aba cheia");
    return true;
  });
});

test("relayUrl inválida ou ausente lança na criação", () => {
  assert.throws(() => createBrowserRelay({}), (err) => typeof err.status === "number");
  assert.throws(() => createBrowserRelay({ relayUrl: "ftp://127.0.0.1" }), (err) => typeof err.status === "number");
  assert.throws(
    () => createBrowserRelay({ relayUrl: RELAY, fetchImpl: null }),
    (err) => typeof err.status === "number",
  );
});
