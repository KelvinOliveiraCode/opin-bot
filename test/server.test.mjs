import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createApp, parseMemoryUpdate } from "../server.mjs";
import { deepMerge } from "../lib/config.mjs";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function tempSetup(cfgOverride = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "opin-bot-test-"));
  const configPath = path.join(dir, "config.json");
  const config = deepMerge({ server: { host: "127.0.0.1", port: 0 }, news: { enabled: false } }, cfgOverride);
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
  return { dir, configPath, dataDir: path.join(dir, "data"), memoryDir: path.join(dir, "mem") };
}

function fakePiFactory({ reply = "Olá do mock", memoryReply = null } = {}) {
  const calls = [];
  const clients = [];
  return {
    calls,
    clients,
    factory(opts) {
      const client = {
        opts,
        running: false,
        async start() {
          this.running = true;
        },
        async prompt(text, { onDelta } = {}) {
          calls.push({ type: "prompt", text, opts });
          if (memoryReply && text.includes("Devolva apenas o JSON")) {
            return { text: typeof memoryReply === "function" ? memoryReply(text) : memoryReply };
          }
          if (typeof onDelta === "function") onDelta(reply.slice(0, 3));
          return { text: reply };
        },
        async stop() {
          this.running = false;
        }
      };
      clients.push(client);
      return client;
    }
  };
}

function fakeCollector(items = null) {
  const calls = [];
  const fn = async (args) => {
    calls.push(args);
    return {
      items: items || [
        { id: "n1", title: "Notícia de teste", source: "Fonte", url: "https://example.com/n1", publishedAt: new Date().toISOString(), summary: "Resumo" }
      ],
      queries: ["teste"],
      fetchedAt: new Date().toISOString(),
      sources: [{ name: "Google News", url: "https://news.google.com/rss/search" }]
    };
  };
  fn.calls = calls;
  return fn;
}

async function waitFor(fn, { tries = 120, delay = 25 } = {}) {
  let last = null;
  for (let i = 0; i < tries; i++) {
    last = await fn();
    if (last) return last;
    await new Promise((r) => setTimeout(r, delay));
  }
  return last;
}

async function getState(base) {
  return (await fetch(`${base}/api/state`)).json();
}

function mainConversation(state) {
  return state.conversations.find((c) => c.id === "main");
}

test("estado inicial e interface estática são servidos", async () => {
  const setup = tempSetup();
  const pi = fakePiFactory();
  const app = createApp({ ...setup, rootDir, piFactory: pi.factory, collector: fakeCollector(), autoStartScheduler: false });
  try {
    const addr = await app.listen(0);
    const stateRes = await fetch(`${addr.url}/api/state`);
    assert.equal(stateRes.status, 200);
    const state = await stateRes.json();
    assert.equal(state.bot.name, "OPIN BOT");
    assert.equal(state.bot.status, "ocioso");
    assert.ok(Array.isArray(state.goals));
    assert.ok(state.config && state.config.news);
    assert.equal(state.config.ui.theme, "escuro");
    assert.equal(state.config.ui.accent, "azul");
    assert.equal(state.config.memory.autoUpdate, true);
    assert.ok(state.memory && typeof state.memory.main === "string");
    assert.ok(Array.isArray(state.conversations));
    assert.equal(state.conversations[0].id, "main");
    assert.equal(state.conversations[0].parallel, false);
    assert.ok(Array.isArray(state.conversations[0].messages));
    assert.ok(Array.isArray(state.sites));
    assert.ok(state.memoryFiles && state.memoryFiles.main && state.memoryFiles.temp);

    const htmlRes = await fetch(`${addr.url}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.match(html, /OPIN BOT/);
    assert.match(html, /id="threads-drawer"/);
    assert.match(html, /id="theme-grid"/);
    assert.match(html, /id="model-form"/);
    assert.match(html, /id="view-sites"/);
    assert.match(html, /class="mascot-svg"/);
    assert.match(html, /id="memory-file-path"/);

    const jsRes = await fetch(`${addr.url}/app.js`);
    assert.equal(jsRes.status, 200);
    assert.match(jsRes.headers.get("content-type"), /javascript/);

    const cssRes = await fetch(`${addr.url}/styles.css`);
    assert.equal(cssRes.status, 200);
    assert.match(cssRes.headers.get("content-type"), /css/);
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});

test("chat usa o Pi, guarda histórico na conversa principal e transmite estado", async () => {
  const setup = tempSetup({ memory: { autoUpdate: false } });
  const pi = fakePiFactory();
  const app = createApp({ ...setup, rootDir, piFactory: pi.factory, collector: fakeCollector(), autoStartScheduler: false });
  try {
    const addr = await app.listen(0);
    const res = await fetch(`${addr.url}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: "Oi bot" })
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.accepted, true);
    assert.equal(body.conversationId, "main");

    const state = await waitFor(async () => {
      const s = await getState(addr.url);
      const main = mainConversation(s);
      return main.messages.some((m) => m.role === "assistant") ? s : null;
    });
    assert.ok(state, "resposta do assistente deveria aparecer no estado");
    assert.equal(pi.calls.length, 1);
    assert.equal(pi.calls[0].type, "prompt");
    assert.match(pi.calls[0].text, /Oi bot/);
    const main = mainConversation(state);
    assert.equal(main.messages[0].role, "user");
    assert.equal(main.messages[0].text, "Oi bot");
    assert.equal(main.messages[1].role, "assistant");
    assert.equal(main.messages[1].text, "Olá do mock");
    assert.equal(state.bot.status, "ocioso");
    assert.ok(state.activity.some((a) => a.kind === "chat"));

    const client = pi.clients[0];
    assert.equal(client.opts.sessionId, "opin-bot-main");
    assert.equal(client.opts.extraArgs.includes("--no-tools"), false);
    assert.equal(client.opts.extraArgs.includes("--no-extensions"), true);
    assert.equal(client.opts.extraArgs.includes("--system-prompt"), true);
    assert.equal(client.running, true);
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});

test("conversas paralelas têm histórico próprio, sessão Pi própria e podem ser excluídas", async () => {
  const setup = tempSetup({ memory: { autoUpdate: false } });
  const pi = fakePiFactory();
  const app = createApp({ ...setup, rootDir, piFactory: pi.factory, collector: fakeCollector(), autoStartScheduler: false });
  try {
    const addr = await app.listen(0);
    const post = (p, body, method = "POST") => fetch(`${addr.url}${p}`, {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body || {})
    });

    const mainRes = await post("/api/chat", { message: "Primeira na principal" });
    assert.equal(mainRes.status, 200);
    await waitFor(async () => mainConversation(await getState(addr.url)).messages.some((m) => m.role === "assistant"));

    const createdRes = await post("/api/conversations", {});
    assert.equal(createdRes.status, 201);
    const conv = await createdRes.json();
    assert.ok(conv.id && conv.id !== "main");
    assert.equal(conv.parallel, true);

    const missing = await post("/api/chat", { message: "Ninguém aqui", conversationId: "conv_nao_existe" });
    assert.equal(missing.status, 404);

    const chatRes = await post("/api/chat", { message: "Assunto paralelo sobre café", conversationId: conv.id });
    assert.equal(chatRes.status, 200);
    assert.equal((await chatRes.json()).conversationId, conv.id);

    const state = await waitFor(async () => {
      const s = await getState(addr.url);
      const target = s.conversations.find((c) => c.id === conv.id);
      return target && target.messages.some((m) => m.role === "assistant") ? s : null;
    });
    assert.ok(state, "resposta na conversa paralela deveria aparecer");
    const parallel = state.conversations.find((c) => c.id === conv.id);
    assert.equal(parallel.messages[0].text, "Assunto paralelo sobre café");
    assert.equal(parallel.messages[1].text, "Olá do mock");
    assert.equal(parallel.title, "Assunto paralelo sobre café");
    assert.equal(mainConversation(state).messages.some((m) => /paralelo/.test(m.text)), false);

    assert.equal(pi.clients.length, 2);
    assert.equal(pi.clients[0].opts.sessionId, "opin-bot-main");
    assert.equal(pi.clients[1].opts.sessionId, `opin-bot-${conv.id}`);
    assert.equal(pi.clients[0].running, false, "cliente antigo deve ser encerrado ao trocar de conversa");

    const delMain = await post("/api/conversations/main", {}, "DELETE");
    assert.equal(delMain.status, 400);
    const del = await post(`/api/conversations/${conv.id}`, {}, "DELETE");
    assert.equal(del.status, 200);
    const after = await getState(addr.url);
    assert.equal(after.conversations.some((c) => c.id === conv.id), false);
    assert.equal(await app.store.deleteConversation("nao_existe"), false);
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});

test("memória pode deixar de ser compartilhada com o Pi nas configurações", async () => {
  const setup = tempSetup();
  fs.mkdirSync(setup.memoryDir, { recursive: true });
  fs.writeFileSync(path.join(setup.memoryDir, "memory.md"), "Gosto de café.");
  fs.writeFileSync(path.join(setup.memoryDir, "memorytemp.md"), "Sessão compartilhada.");
  const app = createApp({ ...setup, rootDir, piFactory: fakePiFactory().factory, collector: fakeCollector(), autoStartScheduler: false });
  try {
    const addr = await app.listen(0);
    const post = (p, body) => fetch(addr.url + p, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body || {})
    }).then(async (r) => ({ status: r.status, json: await r.json().catch(() => ({})) }));
    const privDir = path.join(setup.dataDir, "memory");

    const initial = await getState(addr.url);
    assert.equal(initial.config.memory.shared, true);
    assert.equal(initial.memoryFiles.main, path.join(setup.memoryDir, "memory.md"));
    assert.equal(initial.memory.main, "Gosto de café.");

    const off = await post("/api/config", { memory: { shared: false } });
    assert.equal(off.status, 200);
    assert.equal(off.json.config.memory.shared, false);
    const stateOff = await getState(addr.url);
    assert.equal(stateOff.memoryFiles.main, path.join(privDir, "memory.md"));
    assert.equal(stateOff.memoryFiles.temp, path.join(privDir, "memorytemp.md"));
    assert.equal(stateOff.memory.main, "Gosto de café.");
    assert.equal(stateOff.memory.temp, "Sessão compartilhada.");

    await post("/api/memory", { main: "Nota privada." });
    assert.equal(fs.readFileSync(path.join(privDir, "memory.md"), "utf8"), "Nota privada.");
    assert.equal(fs.readFileSync(path.join(setup.memoryDir, "memory.md"), "utf8"), "Gosto de café.");

    const on = await post("/api/config", { memory: { shared: true } });
    assert.equal(on.status, 200);
    const stateOn = await getState(addr.url);
    assert.equal(stateOn.config.memory.shared, true);
    assert.equal(stateOn.memoryFiles.main, path.join(setup.memoryDir, "memory.md"));
    assert.equal(stateOn.memory.main, "Gosto de café.");
    assert.equal(fs.readFileSync(path.join(privDir, "memory.md"), "utf8"), "Nota privada.");
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});

test("memória lê e grava arquivos do Pi", async () => {
  const setup = tempSetup();
  const app = createApp({ ...setup, rootDir, piFactory: fakePiFactory().factory, collector: fakeCollector(), autoStartScheduler: false });
  try {
    const addr = await app.listen(0);
    const res = await fetch(`${addr.url}/api/memory`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ main: "Gosto de café.", temp: "Sessão de teste." })
    });
    assert.equal(res.status, 200);
    assert.equal(fs.readFileSync(path.join(setup.memoryDir, "memory.md"), "utf8"), "Gosto de café.");
    assert.equal(fs.readFileSync(path.join(setup.memoryDir, "memorytemp.md"), "utf8"), "Sessão de teste.");
    const state = await getState(addr.url);
    assert.equal(state.memory.main, "Gosto de café.");
    assert.equal(state.memory.temp, "Sessão de teste.");

    const rawMain = await fetch(`${addr.url}/api/memory/raw/main`);
    assert.equal(rawMain.status, 200);
    assert.match(rawMain.headers.get("content-type"), /text\/markdown/);
    assert.equal(await rawMain.text(), "Gosto de café.");
    const rawTemp = await fetch(`${addr.url}/api/memory/raw/temp`);
    assert.equal(rawTemp.status, 200);
    assert.equal(await rawTemp.text(), "Sessão de teste.");
    const rawMissing = await fetch(`${addr.url}/api/memory/raw/outro`);
    assert.equal(rawMissing.status, 404);
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});

test("sites aceitam cadastro, rejeitam duplicado e URL inválida, registram uso em notícias e podem ser excluídos", async () => {
  const setup = tempSetup();
  const collector = fakeCollector();
  const app = createApp({ ...setup, rootDir, piFactory: fakePiFactory().factory, collector, autoStartScheduler: false });
  try {
    const addr = await app.listen(0);
    const post = (p, body, method = "POST") => fetch(`${addr.url}${p}`, {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body || {})
    });

    const bad = await post("/api/sites", { url: "javascript:alert(1)" });
    assert.equal(bad.status, 400);
    const empty = await post("/api/sites", {});
    assert.equal(empty.status, 400);

    const created = await post("/api/sites", { name: "Exemplo", url: "example.com", purpose: "Referência" });
    assert.equal(created.status, 201);
    const site = await created.json();
    assert.equal(site.url, "https://example.com/");
    assert.equal(site.name, "Exemplo");
    assert.equal(site.purpose, "Referência");
    assert.equal(site.uses, 0);
    assert.equal(site.lastUsedAt, null);

    const duplicate = await post("/api/sites", { name: "Outro", url: "https://example.com" });
    assert.equal(duplicate.status, 409);

    const fallback = await post("/api/sites", { url: "https://www.site-teste.dev/pagina" });
    assert.equal(fallback.status, 201);
    const fallbackSite = await fallback.json();
    assert.equal(fallbackSite.name, "site-teste.dev");

    const refresh = await post("/api/news/refresh", {});
    assert.equal(refresh.status, 200);
    const state = await waitFor(async () => {
      const s = await getState(addr.url);
      return s.news.updatedAt ? s : null;
    });
    assert.ok(state);
    const newsSite = state.sites.find((s) => s.url === "https://news.google.com/rss/search");
    assert.ok(newsSite, "site usado pelas notícias deve ser registrado");
    assert.equal(newsSite.name, "Google News");
    assert.equal(newsSite.uses, 1);
    assert.ok(newsSite.lastUsedAt);
    assert.equal(state.sites.some((s) => s.id === site.id), true);

    await new Promise((r) => setTimeout(r, 50));
    const secondRefresh = await post("/api/news/refresh", {});
    assert.equal(secondRefresh.status, 200);
    const after = await waitFor(async () => {
      const s = await getState(addr.url);
      const n = s.sites.find((x) => x.id === newsSite.id);
      return n && n.uses >= 2 ? s : null;
    });
    assert.ok(after, "segunda busca deve incrementar o uso do site");
    assert.equal(after.sites.find((s) => s.id === newsSite.id).uses, 2);

    const del = await post(`/api/sites/${site.id}`, {}, "DELETE");
    assert.equal(del.status, 200);
    const delMissing = await post("/api/sites/site_nao_existe", {}, "DELETE");
    assert.equal(delMissing.status, 404);
    const finalState = await getState(addr.url);
    assert.equal(finalState.sites.some((s) => s.id === site.id), false);
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});

test("memória é revisada pelo modelo de fundo depois da resposta", async () => {
  const setup = tempSetup();
  const pi = fakePiFactory({
    reply: "Olá, Ana!",
    memoryReply: JSON.stringify({ main: "O usuário se chama Ana.", temp: "Conversa sobre apresentação." })
  });
  const app = createApp({ ...setup, rootDir, piFactory: pi.factory, collector: fakeCollector(), autoStartScheduler: false });
  try {
    const addr = await app.listen(0);
    const res = await fetch(`${addr.url}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: "Meu nome é Ana" })
    });
    assert.equal(res.status, 200);
    await waitFor(async () => {
      const s = await getState(addr.url);
      return s.memoryUpdatedAt ? s : null;
    });
    await app.waitForIdle();

    const state = await getState(addr.url);
    const mainMemory = fs.readFileSync(path.join(setup.memoryDir, "memory.md"), "utf8");
    const tempMemory = fs.readFileSync(path.join(setup.memoryDir, "memorytemp.md"), "utf8");
    assert.match(mainMemory, /^<!-- pi-memory: general -->\n/);
    assert.match(mainMemory, /O usuário se chama Ana\./);
    assert.match(tempMemory, /^<!-- pi-memory-session: opin-bot-main -->\n/);
    assert.match(tempMemory, /Conversa sobre apresentação\./);
    assert.equal(state.memory.main, mainMemory);
    assert.equal(state.memory.temp, tempMemory);
    assert.ok(state.memoryUpdatedAt);
    assert.ok(state.activity.some((a) => a.kind === "memory"));

    const bgClient = pi.clients.find((c) => c.opts.ephemeral === true);
    assert.ok(bgClient, "o modelo de fundo deveria rodar em sessão efêmera");
    assert.equal(bgClient.opts.provider, "nvidia");
    assert.equal(bgClient.opts.model, "nvidia/nemotron-3.5-lightning-30b-a3b");
    assert.ok(pi.calls.some((c) => c.text.includes("[Memória principal atual]")));

    const second = await fetch(`${addr.url}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: "Outra mensagem" })
    });
    assert.equal(second.status, 200);
    await app.waitForIdle();
    const state2 = await getState(addr.url);
    assert.match(pi.calls.map((c) => c.text).join("\n"), /O usuário se chama Ana\./);
    assert.ok(state2.memory.main.includes("O usuário se chama Ana."));
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});

test("parseMemoryUpdate aceita JSON com cercas e rejeita lixo", () => {
  const parsed = parseMemoryUpdate('```json\n{"main":"Gosta de chá.","temp":"Sessão nova."}\n```', { main: "", temp: "" });
  assert.deepEqual(parsed, { main: "Gosta de chá.", temp: "Sessão nova." });
  assert.equal(parseMemoryUpdate("sem json aqui", { main: "a", temp: "b" }), null);
  assert.deepEqual(parseMemoryUpdate('{"temp":"Só temporária"}', { main: "Principal atual", temp: "" }), {
    main: "Principal atual",
    temp: "Só temporária"
  });
  assert.deepEqual(parseMemoryUpdate('{"main":""}', { main: "Principal atual", temp: "Temp atual" }), {
    main: "Principal atual",
    temp: "Temp atual"
  });
});

test("metas e ideias criam, atualizam e excluem", async () => {
  const setup = tempSetup();
  const app = createApp({ ...setup, rootDir, piFactory: fakePiFactory().factory, collector: fakeCollector(), autoStartScheduler: false });
  try {
    const addr = await app.listen(0);
    const post = (p, body, method = "POST") => fetch(`${addr.url}${p}`, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

    const goal = await (await post("/api/goals", { title: "Estudar Node", detail: "Curso" })).json();
    assert.ok(goal.id);
    assert.equal(goal.progress, 0);
    const patched = await (await post(`/api/goals/${goal.id}`, { progress: 55 }, "PATCH")).json();
    assert.equal(patched.progress, 55);
    const done = await (await post(`/api/goals/${goal.id}`, { status: "feita" }, "PATCH")).json();
    assert.equal(done.status, "feita");
    assert.equal(done.progress, 100);
    const archived = await (await post(`/api/goals/${goal.id}`, { status: "arquivada" }, "PATCH")).json();
    assert.equal(archived.status, "arquivada");
    const del = await (await post(`/api/goals/${goal.id}`, {}, "DELETE")).json();
    assert.equal(del.ok, true);

    const idea = await (await post("/api/ideas", { text: "Criar um resumo semanal" })).json();
    assert.equal(idea.status, "nova");
    const accepted = await (await post(`/api/ideas/${idea.id}`, { action: "accept" })).json();
    assert.equal(accepted.status, "aceita");
    const bad = await post(`/api/ideas/${idea.id}`, { action: "outra" });
    assert.equal(bad.status, 400);

    const state = await getState(addr.url);
    assert.equal(state.goals.length, 0);
    assert.equal(state.ideas.length, 1);
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});

test("notícias buscam pelo prompt configurado e persistem", async () => {
  const setup = tempSetup({
    news: { enabled: true, prompt: "IA hoje", interests: "robótica", at: "23:59", limit: 5 }
  });
  const collector = fakeCollector();
  const app = createApp({ ...setup, rootDir, piFactory: fakePiFactory().factory, collector, autoStartScheduler: false });
  try {
    const addr = await app.listen(0);
    const res = await fetch(`${addr.url}/api/news/refresh`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ prompt: "novo prompt" })
    });
    assert.equal(res.status, 200);
    const state = await waitFor(async () => {
      const s = await getState(addr.url);
      return s.news.updatedAt ? s : null;
    });
    assert.ok(state, "notícias deveriam ser atualizadas");
    assert.equal(collector.calls.length, 1);
    assert.equal(collector.calls[0].prompt, "novo prompt");
    assert.equal(collector.calls[0].interests, "robótica");
    assert.equal(collector.calls[0].limit, 5);
    assert.equal(state.news.items.length, 1);
    assert.equal(state.config.news.prompt, "novo prompt");
    assert.ok(state.activity.some((a) => a.kind === "news"));
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});

test("agendador dispara notícia uma vez por dia e entrega lembrete na conversa principal", async () => {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, "0");
  const mm = String(now.getMinutes()).padStart(2, "0");
  const setup = tempSetup({ news: { enabled: true, at: `${hh}:${mm}`, prompt: "teste", interests: "", limit: 4 } });
  const collector = fakeCollector();
  const app = createApp({ ...setup, rootDir, piFactory: fakePiFactory().factory, collector, autoStartScheduler: false });
  try {
    await app.listen(0);
    const past = new Date(now.getTime() - 1000).toISOString();
    const reminder = app.store.addReminder({ text: "Tomar água", at: past });

    await app.tickScheduler(now);
    assert.equal(collector.calls.length, 1);
    let state = app.snapshot();
    assert.equal(state.news.items.length, 1);
    assert.equal(state.reminders[0].done, true);
    assert.ok(mainConversation(state).messages.some((m) => m.text.includes("Tomar água")));

    await app.tickScheduler(now);
    assert.equal(collector.calls.length, 1);
    assert.equal(app.store.state.reminders.find((r) => r.id === reminder.id).done, true);
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});

test("config rejeita porta inválida, normaliza notícias e valida tema", async () => {
  const setup = tempSetup();
  const app = createApp({ ...setup, rootDir, piFactory: fakePiFactory().factory, collector: fakeCollector(), autoStartScheduler: false });
  try {
    const addr = await app.listen(0);
    const res = await fetch(`${addr.url}/api/config`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        server: { host: "0.0.0.0", port: -5 },
        news: { at: "7:5", limit: 999 },
        ui: { theme: "neon", accent: "dourado" },
        memory: { autoUpdate: false }
      })
    });
    const data = await res.json();
    assert.equal(data.config.server.host, "127.0.0.1");
    assert.equal(data.config.server.port, 4780);
    assert.equal(data.config.news.at, "07:05");
    assert.equal(data.config.news.limit, 30);
    assert.equal(data.config.ui.theme, "escuro");
    assert.equal(data.config.ui.accent, "azul");
    assert.equal(data.config.memory.autoUpdate, false);
    const saved = JSON.parse(fs.readFileSync(setup.configPath, "utf8"));
    assert.equal(saved.news.limit, 30);
    assert.equal(saved.ui.accent, "azul");

    const okRes = await fetch(`${addr.url}/api/config`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ui: { theme: "claro", accent: "verde" } })
    });
    const okData = await okRes.json();
    assert.equal(okData.config.ui.theme, "claro");
    assert.equal(okData.config.ui.accent, "verde");
    const got = await (await fetch(`${addr.url}/api/config`)).json();
    assert.equal(got.ui.theme, "claro");
    assert.equal(got.ui.accent, "verde");
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});


test("presenca alterna ativo/ocioso e grava no config", async () => {
  const setup = tempSetup({ news: { enabled: false } });
  const app = createApp({ ...setup, collector: fakeCollector(), autoStartScheduler: false });
  try {
    const addr = await app.listen(0);
    const post = (p, body) => fetch(addr.url + p, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body || {})
    }).then(async r => ({ status: r.status, json: await r.json().catch(() => ({})) }));
    const perm = await (await fetch(addr.url + "/api/permissions")).json();
    assert.equal(perm.tools, true);
    const on = await post("/api/presence", { active: true, intervalMinutes: 10 });
    assert.equal(on.status, 200);
    assert.equal(on.json.active, true);
    assert.equal(on.json.intervalMinutes, 10);
    const off = await post("/api/presence", { active: false });
    assert.equal(off.json.active, false);
    const state = await (await fetch(addr.url + "/api/state")).json();
    assert.equal(state.config.proactivity.active, false);
    assert.equal(state.presence.active, false);
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});

test("config desliga ferramentas e o chat ainda funciona sem --no-tools", async () => {
  const setup = tempSetup({ news: { enabled: false }, sandbox: { tools: false } });
  const app = createApp({ ...setup, piFactory: fakePiFactory().factory, collector: fakeCollector(), autoStartScheduler: false });
  try {
    const addr = await app.listen(0);
    const res = await fetch(addr.url + "/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ conversationId: "main", message: "oi" })
    });
    assert.equal(res.status, 200);
    await new Promise(r => setTimeout(r, 200));
    const perm = await (await fetch(addr.url + "/api/permissions")).json();
    assert.equal(perm.tools, false);
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});

