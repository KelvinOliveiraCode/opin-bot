import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createApp } from "../server.mjs";
import { clampConfig, deepMerge, DEFAULT_CONFIG } from "../lib/config.mjs";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function tempSetup(cfgOverride = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "opin-bot-feat-"));
  const configPath = path.join(dir, "config.json");
  const config = deepMerge({ server: { host: "127.0.0.1", port: 0 }, news: { enabled: false } }, cfgOverride);
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
  return { dir, configPath, dataDir: path.join(dir, "data"), memoryDir: path.join(dir, "mem") };
}

function fakePiFactory(opts = {}) {
  const calls = [];
  const clients = [];
  return {
    calls,
    clients,
    factory(o) {
      const client = {
        opts: o,
        running: false,
        async start() {
          this.running = true;
        },
        async prompt(text, { onDelta } = {}) {
          calls.push({ type: "prompt", text, opts: o });
          if (typeof opts.failOn === "function" && opts.failOn(o, text)) {
            throw new Error("modelo indisponível");
          }
          let reply = opts.reply || "Resposta mock";
          if (text.includes("Devolva apenas o JSON")) {
            reply = opts.memoryReply || JSON.stringify({ main: "Memória teste", temp: "Temp" });
          }
          if (typeof reply === "function") reply = reply(text, o);
          if (typeof onDelta === "function") onDelta(reply.slice(0, 2));
          return { text: reply, usage: opts.usage || { tokensIn: 100, tokensOut: 50 } };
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

async function waitFor(fn, { tries = 160, delay = 25 } = {}) {
  let last = null;
  for (let i = 0; i < tries; i++) {
    last = await fn();
    if (last) return last;
    await new Promise((r) => setTimeout(r, delay));
  }
  return last;
}

function postTo(base) {
  return (p, body, method = "POST", headers = {}) =>
    fetch(`${base}${p}`, {
      method,
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body || {})
    });
}

test("aprovações: pendente, aprovação com regra permanente, autoaprovação e negativa automática", async () => {
  const setup = tempSetup();
  const app = createApp({ ...setup, rootDir, piFactory: fakePiFactory().factory, collector: fakeCollector(), autoStartScheduler: false });
  try {
    const addr = await app.listen(0);
    const post = postTo(addr.url);

    const bad = await post("/api/approvals", { kind: "shell.exec", label: "Rodar comando" });
    assert.equal(bad.status, 400);

    const first = await (await post("/api/approvals", { kind: "reminder.add", label: "Beber água", payload: { text: "Beber água" } })).json();
    assert.equal(first.approval.status, "pendente");
    assert.equal(first.executed, false);

    const decided = await (await post(`/api/approvals/${first.approval.id}`, { decision: "approve", remember: true })).json();
    assert.equal(decided.status, "aprovada");
    let s = app.snapshot();
    assert.ok(s.reminders.some((r) => r.text === "Beber água"));
    assert.equal(s.rules.length, 1);
    assert.ok(s.audit.length >= 1);
    assert.equal(s.audit[0].actor, "usuário");

    const second = await (await post("/api/approvals", { kind: "reminder.add", payload: { text: "Alongar" } })).json();
    assert.equal(second.executed, true);
    assert.equal(second.approval.status, "auto_aprovada");
    assert.ok(app.snapshot().reminders.some((r) => r.text === "Alongar"));

    const ruleRes = await post("/api/rules", { kind: "task.add", pattern: "*", decision: "deny" });
    assert.equal(ruleRes.status, 201);
    const third = await (await post("/api/approvals", { kind: "task.add", payload: { text: "Pagar conta" } })).json();
    assert.equal(third.approval.status, "auto_negada");
    assert.equal(third.executed, false);
    assert.equal(app.snapshot().tasks.some((t) => t.text === "Pagar conta"), false);

    const audit = await (await fetch(`${addr.url}/api/audit`)).json();
    assert.ok(audit.audit.length >= 3);
    const permissions = await (await fetch(`${addr.url}/api/permissions`)).json();
    assert.equal(permissions.tools, true);
    assert.equal(permissions.browser, false);
    assert.equal(permissions.allowPrivateHosts, false);
    assert.equal(permissions.sandbox.researchEnabled, true);

    const denyRule = app.snapshot().rules.find((r) => r.kind === "task.add");
    const del = await post(`/api/rules/${denyRule.id}`, {}, "DELETE");
    assert.equal(del.status, 200);
    assert.equal(app.snapshot().rules.length, 1);
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});

test("memória: histórico de versões, busca, esquecer e restaurar", async () => {
  const setup = tempSetup();
  const app = createApp({ ...setup, rootDir, piFactory: fakePiFactory().factory, collector: fakeCollector(), autoStartScheduler: false });
  try {
    const addr = await app.listen(0);
    const post = postTo(addr.url);

    await post("/api/memory", { main: "Usuário gosta de café.\nMora em Recife.", temp: "Sessão sobre café." });
    await post("/api/memory", { main: "Usuário gosta de chá.\nMora em Recife.", temp: "Sessão sobre chá." });
    let s = app.snapshot();
    assert.equal(s.memoryHistory.length, 1);
    const firstVersion = s.memoryHistory[0].id;

    const search = await (await fetch(`${addr.url}/api/memory/search?q=cafe`)).json();
    assert.equal(search.current.length, 0);
    assert.ok(search.history.some((e) => /café/i.test(e.line)));
    const search2 = await (await fetch(`${addr.url}/api/memory/search?q=cha`)).json();
    assert.ok(search2.current.some((e) => /chá/i.test(e.line)));

    const forget = await (await post("/api/memory/forget", { term: "Recife" })).json();
    assert.equal(forget.removed, 1);
    assert.equal(/Recife/.test(forget.memory.main), false);

    const restored = await (await post(`/api/memory/restore/${firstVersion}`, {})).json();
    assert.match(restored.memory.main, /café/);
    assert.match(restored.memory.main, /Recife/);
    assert.equal((await post("/api/memory/restore/mem_nao_existe", {})).status, 404);
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});

test("tarefas: criar ligada à conversa, concluir e excluir", async () => {
  const setup = tempSetup();
  const app = createApp({ ...setup, rootDir, piFactory: fakePiFactory().factory, collector: fakeCollector(), autoStartScheduler: false });
  try {
    const addr = await app.listen(0);
    const post = postTo(addr.url);
    assert.equal((await post("/api/tasks", { text: "  " })).status, 400);
    const task = await (await post("/api/tasks", { text: "Revisar proposta", conversationId: "main" })).json();
    assert.equal(task.done, false);
    assert.equal(task.conversationId, "main");
    const patched = await (await post(`/api/tasks/${task.id}`, { done: true }, "PATCH")).json();
    assert.equal(patched.done, true);
    assert.ok(patched.doneAt);
    assert.ok(app.snapshot().tasks.some((t) => t.id === task.id && t.done));
    assert.equal((await post(`/api/tasks/${task.id}`, {}, "DELETE")).status, 200);
    assert.equal((await post(`/api/tasks/${task.id}`, {}, "DELETE")).status, 404);
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});

test("feeds RSS: cadastro, validação, coleta com feeds ativos e curadoria de notícias", async () => {
  const setup = tempSetup();
  const collector = fakeCollector();
  const app = createApp({ ...setup, rootDir, piFactory: fakePiFactory().factory, collector, autoStartScheduler: false });
  try {
    const addr = await app.listen(0);
    const post = postTo(addr.url);

    const feed = await (await post("/api/feeds", { name: "Meu feed", url: "https://example.org/rss.xml" })).json();
    assert.equal(feed.enabled, true);
    assert.equal((await post("/api/feeds", { name: "Outro", url: "https://example.org/rss.xml" })).status, 409);
    assert.equal((await post("/api/feeds", { url: "ftp://example.org/rss" })).status, 400);
    const off = await (await post(`/api/feeds/${feed.id}`, { enabled: false }, "PATCH")).json();
    assert.equal(off.enabled, false);

    assert.equal((await post("/api/news/refresh", {})).status, 200);
    await waitFor(async () => (app.snapshot().news.updatedAt ? true : false));
    const feedsArg = collector.calls[0].feeds;
    assert.ok(Array.isArray(feedsArg));
    assert.ok(feedsArg.some((f) => f.name === "G1"));
    assert.equal(feedsArg.some((f) => f.name === "Meu feed"), false);

    const item = app.snapshot().news.items[0];
    const saved = await (await post(`/api/news/item/${item.id}`, { action: "save" })).json();
    assert.equal(saved.saved, true);
    const hidden = await (await post(`/api/news/item/${item.id}`, { action: "hide" })).json();
    assert.equal(hidden.hidden, true);
    assert.equal(app.snapshot().news.items.length, 0);
    assert.equal((await post(`/api/news/item/${item.id}`, { action: "outra" })).status, 400);

    assert.equal((await post(`/api/feeds/${feed.id}`, {}, "DELETE")).status, 200);
    assert.equal((await post(`/api/feeds/${feed.id}`, {}, "DELETE")).status, 404);
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});

test("pesquisa de fundo: consulta, lê página, entrega card e artefato e propõe fontes", async () => {
  const setup = tempSetup();
  const collector = fakeCollector();
  const fetchCalls = [];
  const researchFetch = async (url) => {
    fetchCalls.push(String(url));
    return new Response(
      "<html><head><style>.x{}</style><script>bad()</script></head><body><p>Conteúdo útil sobre &amp; robótica.</p></body></html>",
      { status: 200, headers: { "content-type": "text/html" } }
    );
  };
  const app = createApp({ ...setup, rootDir, piFactory: fakePiFactory().factory, collector, researchFetch, autoStartScheduler: false });
  try {
    const addr = await app.listen(0);
    const post = postTo(addr.url);

    assert.equal((await post("/api/research", {})).status, 400);
    const res = await post("/api/research", { query: "robótica no Brasil" });
    assert.equal(res.status, 202);
    const body = await res.json();
    assert.ok(body.research.id);

    const done = await waitFor(() => {
      const s = app.snapshot();
      const j = s.research.find((x) => x.id === body.research.id);
      return j && j.status === "concluida" ? { s, j } : null;
    });
    assert.ok(done, "pesquisa deveria concluir");
    assert.equal(collector.calls[0].prompt, "robótica no Brasil");
    assert.match(done.j.summary, /Pesquisa: robótica no Brasil/);
    assert.equal(done.j.items.length, 1);
    assert.ok(done.j.pages[0].ok);
    assert.match(done.j.pages[0].excerpt, /Conteúdo útil sobre & robótica/);
    assert.equal(fetchCalls.length, 1);

    const main = done.s.conversations.find((c) => c.id === "main");
    const cardMsg = main.messages.find((m) => m.card);
    assert.ok(cardMsg);
    assert.ok(cardMsg.artifactId);
    const artRes = await fetch(`${addr.url}/api/artifacts/${cardMsg.artifactId}`);
    assert.equal(artRes.status, 200);
    assert.match(artRes.headers.get("content-type"), /text\/markdown/);
    assert.match(await artRes.text(), /robótica no Brasil/);

    assert.ok(done.s.sites.some((site) => site.url === "https://news.google.com/rss/search" && site.purpose === "Pesquisa"));
    assert.ok(done.s.activity.some((a) => a.kind === "research"));

    await post("/api/config", { sandbox: { researchEnabled: false } });
    assert.equal((await post("/api/research", { query: "qualquer" })).status, 403);
    await post("/api/config", { sandbox: { researchEnabled: true } });

    const del = await post(`/api/research/${body.research.id}`, {}, "DELETE");
    assert.equal(del.status, 200);
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});

test("brief proativo respeita horário de silêncio, orçamento de interrupções e entrega card no chat", async () => {
  const setup = tempSetup({
    briefing: { enabled: true, at: "09:00" },
    proactivity: { level: "normal", quietHours: ["00:00", "00:01"], dailyCap: 2 }
  });
  const app = createApp({ ...setup, rootDir, piFactory: fakePiFactory().factory, collector: fakeCollector(), autoStartScheduler: false });
  try {
    const addr = await app.listen(0);
    const post = postTo(addr.url);

    const quietNow = new Date();
    quietNow.setHours(0, 0, 0, 0);
    const quiet = await app.runBrief({ reason: "agenda", now: quietNow });
    assert.equal(quiet.delivered, false);
    assert.equal(quiet.skipped, "quiet");

    const okNow = new Date();
    okNow.setHours(12, 0, 0, 0);
    assert.equal((await app.runBrief({ reason: "agenda", now: okNow })).delivered, true);
    assert.equal((await app.runBrief({ reason: "agenda", now: okNow })).delivered, true);
    const over = await app.runBrief({ reason: "agenda", now: okNow });
    assert.equal(over.delivered, false);
    assert.equal(over.skipped, "budget");
    assert.equal(app.snapshot().interruptionsToday, 2);

    const manual = await (await post("/api/briefing/run", {})).json();
    assert.equal(manual.delivered, true);
    const main = app.snapshot().conversations.find((c) => c.id === "main");
    const card = main.messages.find((m) => m.card && /Resumo do dia/.test(m.text));
    assert.ok(card);
    assert.ok(card.card.lines.length >= 1);
    assert.ok(app.snapshot().activity.some((a) => a.kind === "brief"));
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});

test("rotinas: agendador executa no horário com modelo de fundo, uma vez por dia, e sob demanda", async () => {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, "0");
  const mm = String(now.getMinutes()).padStart(2, "0");
  const setup = tempSetup();
  const pi = fakePiFactory({ reply: "Resumo da rotina" });
  const app = createApp({ ...setup, rootDir, piFactory: pi.factory, collector: fakeCollector(), autoStartScheduler: false });
  try {
    const addr = await app.listen(0);
    const post = postTo(addr.url);
    const created = await (await post("/api/routines", {
      title: "Revisar tarefas",
      instruction: "Liste as tarefas abertas",
      at: `${hh}:${mm}`,
      days: [now.getDay()]
    })).json();
    assert.ok(created.id);

    await app.tickScheduler(now);
    await app.waitForRoutine();
    let s = app.snapshot();
    assert.ok(s.routines.find((r) => r.id === created.id).lastRunDate);
    const bg = pi.clients.find((c) => c.opts.ephemeral === true);
    assert.ok(bg);
    assert.equal(bg.opts.provider, "antseed");
    assert.ok(pi.calls.some((c) => c.text.includes("Revisar tarefas") && c.text.includes("Liste as tarefas abertas")));
    assert.ok(s.conversations.find((c) => c.id === "main").messages.some((m) => m.text === "Resumo da rotina"));

    await app.tickScheduler(now);
    await app.waitForRoutine();
    assert.equal(pi.calls.filter((c) => c.text.includes("Revisar tarefas")).length, 1);

    assert.equal((await post(`/api/routines/${created.id}/run`, {})).status, 202);
    await app.waitForRoutine();
    assert.equal(pi.calls.filter((c) => c.text.includes("Revisar tarefas")).length, 2);

    const off = await (await post(`/api/routines/${created.id}`, { enabled: false }, "PATCH")).json();
    assert.equal(off.enabled, false);
    assert.equal((await post(`/api/routines/${created.id}`, {}, "DELETE")).status, 200);
    assert.equal((await post(`/api/routines/${created.id}`, {}, "DELETE")).status, 404);
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});

test("especialistas: instruções entram no system prompt e a orquestração junta respostas com card e artefato", async () => {
  const setup = tempSetup({ memory: { autoUpdate: false } });
  const pi = fakePiFactory({
    reply: (text) => {
      if (text.includes("Junte o que for útil")) return "Síntese final";
      if (text.includes("Responda como")) return "Parecer do especialista";
      return "Resposta normal";
    }
  });
  const app = createApp({ ...setup, rootDir, piFactory: pi.factory, collector: fakeCollector(), autoStartScheduler: false });
  try {
    const addr = await app.listen(0);
    const post = postTo(addr.url);

    const initial = app.snapshot().experts;
    assert.ok(initial.length >= 12);
    const general = initial.find((e) => e.id === "exp_geral");
    assert.ok(general);
    assert.equal(general.name, "Geral");
    assert.equal((await post("/api/experts/exp_geral", {}, "DELETE")).status, 400);
    assert.ok(app.snapshot().experts.some((e) => e.id === "exp_geral"));
    const expert = await (await post("/api/experts", { name: "Advogado", instructions: "Cite a lei" })).json();
    assert.ok(expert.id);
    const patchedExpert = await (await post(`/api/experts/${expert.id}`, { instructions: "Cite a lei e o artigo" }, "PATCH")).json();
    assert.equal(patchedExpert.instructions, "Cite a lei e o artigo");

    const conv = await (await post("/api/conversations", {})).json();
    const updated = await (await post(`/api/conversations/${conv.id}`, {
      status: "aguardando você",
      goal: "Fechar contrato",
      nextStep: "Revisar cláusula",
      expertId: expert.id
    }, "PATCH")).json();
    assert.equal(updated.status, "aguardando você");
    assert.equal(updated.goal, "Fechar contrato");
    assert.equal(updated.nextStep, "Revisar cláusula");
    assert.equal(updated.expertId, expert.id);

    await post("/api/chat", { message: "Oi", conversationId: conv.id });
    await waitFor(async () => {
      const s = app.snapshot();
      const c = s.conversations.find((x) => x.id === conv.id);
      return c && c.messages.some((m) => m.role === "assistant") ? true : false;
    });
    await app.waitForIdle();
    const chatClient = pi.clients.find((c) => c.opts.sessionId === `opin-bot-${conv.id}`);
    assert.ok(chatClient, "cliente da conversa paralela deveria existir");
    const args = chatClient.opts.extraArgs;
    const sys = args[args.indexOf("--system-prompt") + 1];
    assert.match(sys, /Cite a lei e o artigo/);
    assert.match(sys, /Especialista ativo: Advogado/);

    const orchRes = await post("/api/orchestrate", { message: "Como fechar contrato?", conversationId: conv.id, expertIds: [expert.id] });
    assert.equal(orchRes.status, 200);
    const done = await waitFor(async () => {
      const s = app.snapshot();
      const c = s.conversations.find((x) => x.id === conv.id);
      return c && c.messages.some((m) => m.card && m.artifactId) ? s : null;
    });
    assert.ok(done, "orquestração deveria entregar card com artefato");
    const cardMsg = done.conversations.find((x) => x.id === conv.id).messages.find((m) => m.card && m.artifactId);
    assert.equal(cardMsg.text, "Síntese final");
    assert.match(cardMsg.card.title, /Orquestração de especialistas/);
    assert.ok(pi.clients.some((c) => c.opts.ephemeral === true && /Você está atuando como especialista Advogado/.test(c.opts.extraArgs.join(" "))));
    assert.equal(done.artifacts.some((a) => a.id === cardMsg.artifactId), true);

    const del = await post(`/api/experts/${expert.id}`, {}, "DELETE");
    assert.equal(del.status, 200);
    assert.equal(app.snapshot().conversations.find((x) => x.id === conv.id).expertId, "exp_geral");
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});

test("fallback de modelo registra uso, custo e adia a memória quando o teto diário estoura", async () => {
  let failChat = true;
  const setup = tempSetup({
    model: {
      chat: { provider: "kilo1", model: "nvidia/nemotron-3.5-super-vl:free" },
      fallbacks: [{ provider: "antseed", model: "deepseek-v4.1-flash" }],
      prices: {
        "kilo1/nvidia/nemotron-3.5-super-vl:free": { inputPer1M: 1, outputPer1M: 2 },
        "antseed/deepseek-v4.1-flash": { inputPer1M: 1, outputPer1M: 2 }
      },
      dailyCapUsd: 0
    },
    memory: { autoUpdate: true }
  });
  const pi = fakePiFactory({
    failOn: (o) => o.provider === "kilo1" && failChat,
    reply: "Resposta pelo reserva",
    memoryReply: JSON.stringify({ main: "Memória teste", temp: "Temp" })
  });
  const app = createApp({ ...setup, rootDir, piFactory: pi.factory, collector: fakeCollector(), autoStartScheduler: false });
  try {
    const addr = await app.listen(0);
    const post = postTo(addr.url);

    await post("/api/chat", { message: "Oi" });
    await waitFor(async () => {
      const main = app.snapshot().conversations.find((c) => c.id === "main");
      return main.messages.some((m) => m.role === "assistant") ? true : false;
    });
    await app.waitForIdle();

    const s = app.snapshot();
    assert.ok(s.usage.some((u) => u.role === "chat" && u.ok === false && u.provider === "kilo1"));
    const okEntry = s.usage.find((u) => u.role === "chat" && u.ok === true);
    assert.ok(okEntry);
    assert.equal(okEntry.provider, "antseed");
    assert.equal(okEntry.tokensIn, 100);
    assert.equal(okEntry.tokensOut, 50);
    assert.equal(okEntry.costUsd, 0.0002);
    assert.ok(s.activity.some((a) => a.kind === "model_fallback"));
    assert.equal(s.conversations.find((c) => c.id === "main").messages.find((m) => m.role === "assistant").text, "Resposta pelo reserva");
    assert.equal(s.memory.main.includes("Memória teste"), true);

    const usageRes = await (await fetch(`${addr.url}/api/usage`)).json();
    assert.equal(usageRes.capUsd, 0);
    assert.equal(usageRes.remainingUsd, null);
    assert.ok(usageRes.today.costUsd >= 0.0002);

    await post("/api/config", { model: { dailyCapUsd: 0.0001 } });
    failChat = false;
    await post("/api/chat", { message: "Segunda" });
    await waitFor(async () => {
      const main = app.snapshot().conversations.find((c) => c.id === "main");
      return main.messages.filter((m) => m.role === "assistant").length >= 2 ? true : false;
    });
    await app.waitForIdle();
    const s2 = app.snapshot();
    assert.ok(s2.activity.some((a) => a.kind === "budget" && /memória/.test(a.text)));
    assert.equal(pi.calls.filter((c) => c.text.includes("Devolva apenas o JSON")).length, 1);
    const usage2 = await (await fetch(`${addr.url}/api/usage`)).json();
    assert.equal(usage2.remainingUsd, 0);
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});

test("persona configurável muda o system prompt e o nome do bot", async () => {
  const setup = tempSetup({ memory: { autoUpdate: false } });
  const pi = fakePiFactory({ reply: "Oi" });
  const app = createApp({ ...setup, rootDir, piFactory: pi.factory, collector: fakeCollector(), autoStartScheduler: false });
  try {
    const addr = await app.listen(0);
    const post = postTo(addr.url);
    const cfg = await (await post("/api/config", { persona: { name: "Zé", tone: "calmo e objetivo", guidelines: "Fale pouco." } })).json();
    assert.equal(cfg.config.persona.name, "Zé");
    assert.equal(app.snapshot().bot.name, "Zé");

    await post("/api/chat", { message: "Oi" });
    await waitFor(async () => {
      const main = app.snapshot().conversations.find((c) => c.id === "main");
      return main.messages.some((m) => m.role === "assistant") ? true : false;
    });
    await app.waitForIdle();
    const args = pi.clients[0].opts.extraArgs;
    const sys = args[args.indexOf("--system-prompt") + 1];
    assert.match(sys, /Você é o Zé/);
    assert.match(sys, /calmo e objetivo/);
    assert.match(sys, /Fale pouco\./);
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});

test("acesso remoto: token obrigatório em /api, rotação invalida o antigo e desligar libera", async () => {
  const setup = tempSetup({ memory: { autoUpdate: false } });
  const app = createApp({ ...setup, rootDir, piFactory: fakePiFactory().factory, collector: fakeCollector(), autoStartScheduler: false });
  try {
    const addr = await app.listen(0);
    const post = postTo(addr.url);
    assert.equal((await fetch(`${addr.url}/api/state`)).status, 200);

    const on = await (await post("/api/config", { remote: { enabled: true } })).json();
    const token = on.config.remote.token;
    assert.ok(token.length >= 16);

    const noTok = await fetch(`${addr.url}/api/state`);
    assert.equal(noTok.status, 401);
    const noTokBody = await noTok.json();
    assert.equal(noTokBody.remote, true);
    assert.equal((await fetch(`${addr.url}/api/state`, { headers: { "x-opin-token": token } })).status, 200);
    assert.equal((await fetch(`${addr.url}/api/state?token=${token}`)).status, 200);
    assert.equal((await fetch(`${addr.url}/api/state`, { headers: { authorization: `Bearer ${token}` } })).status, 200);
    assert.equal((await fetch(`${addr.url}/api/state`, { headers: { "x-opin-token": "token-errado" } })).status, 401);

    const rotated = await (await post("/api/remote/rotate", {}, "POST", { "x-opin-token": token })).json();
    assert.notEqual(rotated.token, token);
    assert.equal((await fetch(`${addr.url}/api/state`, { headers: { "x-opin-token": token } })).status, 401);
    assert.equal((await fetch(`${addr.url}/api/state`, { headers: { "x-opin-token": rotated.token } })).status, 200);

    const offRes = await post("/api/config", { remote: { enabled: false } }, "POST", { "x-opin-token": rotated.token });
    assert.equal(offRes.status, 200);
    assert.equal((await fetch(`${addr.url}/api/state`)).status, 200);
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});

test("artefatos: criar, ler como markdown, listar no snapshot e excluir", async () => {
  const setup = tempSetup();
  const app = createApp({ ...setup, rootDir, piFactory: fakePiFactory().factory, collector: fakeCollector(), autoStartScheduler: false });
  try {
    const addr = await app.listen(0);
    const post = postTo(addr.url);
    assert.equal((await post("/api/artifacts", { title: "Vazia", content: "   " })).status, 400);
    const created = await (await post("/api/artifacts", { title: "Nota de teste", kind: "nota", content: "# Título\nlinha" })).json();
    assert.ok(created.id);
    assert.equal(app.snapshot().artifacts.some((a) => a.id === created.id), true);

    const res = await fetch(`${addr.url}/api/artifacts/${created.id}`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type"), /text\/markdown/);
    assert.equal(await res.text(), "# Título\nlinha");
    assert.equal((await fetch(`${addr.url}/api/artifacts/art_nao_existe`)).status, 404);

    assert.equal((await post(`/api/artifacts/${created.id}`, {}, "DELETE")).status, 200);
    assert.equal(app.snapshot().artifacts.length, 0);
    assert.equal((await post(`/api/artifacts/${created.id}`, {}, "DELETE")).status, 404);
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});

test("artefatos: mini site com arquivos, validação de caminhos, prévia, PATCH e download", async () => {
  const setup = tempSetup();
  const app = createApp({ ...setup, rootDir, piFactory: fakePiFactory().factory, collector: fakeCollector(), autoStartScheduler: false });
  try {
    const addr = await app.listen(0);
    const post = postTo(addr.url);
    const ge = (p, method = "GET", body = undefined) => post(p, body, method);

    assert.equal((await ge("/api/artifacts", "POST", {
      title: "Site ruim",
      kind: "site",
      files: [{ path: "../fora.html", content: "<h1>x</h1>" }]
    })).status, 400);
    assert.equal((await ge("/api/artifacts", "POST", {
      title: "Site duplicado",
      kind: "site",
      files: [{ path: "index.html", content: "a" }, { path: "index.html", content: "b" }]
    })).status, 400);
    assert.equal((await ge("/api/artifacts", "POST", {
      title: "Site absoluto",
      kind: "site",
      files: [{ path: "/index.html", content: "a" }]
    })).status, 400);
    assert.equal((await ge("/api/artifacts", "POST", {
      title: "Site sem html",
      kind: "site",
      files: [{ path: "style.css", content: "body{}" }]
    })).status, 400);
    assert.equal((await ge("/api/artifacts", "POST", {
      title: "Grande demais",
      kind: "codigo",
      files: [{ path: "a.txt", content: "x".repeat(200001) }]
    })).status, 400);
    const many = Array.from({ length: 41 }, (_, i) => ({ path: `f${i}.txt`, content: "x" }));
    assert.equal((await ge("/api/artifacts", "POST", { title: "Muitos", kind: "codigo", files: many })).status, 400);

    const createdRes = await ge("/api/artifacts", "POST", {
      title: "Site teste",
      kind: "site",
      entry: "index.html",
      language: "html",
      files: [
        { path: "index.html", content: '<!doctype html><html><head><link rel="stylesheet" href="style.css"></head><body><h1>Oi</h1><script src="app.js"></script></body></html>' },
        { path: "style.css", content: "body { color: red; }" },
        { path: "app.js", content: "console.log('ok');" }
      ]
    });
    assert.equal(createdRes.status, 201);
    const created = await createdRes.json();
    assert.ok(created.id);
    assert.equal(created.entry, "index.html");
    assert.equal(created.files.length, 3);
    const snap = app.snapshot().artifacts.find((a) => a.id === created.id);
    assert.equal(snap.kind, "site");
    assert.equal(snap.fileCount, 3);
    assert.deepEqual(snap.files, ["index.html", "style.css", "app.js"]);
    assert.equal(snap.language, "html");

    const site = await fetch(`${addr.url}/api/artifacts/${created.id}`);
    assert.equal(site.status, 200);
    assert.match(site.headers.get("content-type"), /text\/html/);
    assert.match(site.headers.get("content-security-policy") || "", /sandbox/);
    assert.match(await site.text(), /<h1>Oi<\/h1>/);

    const detail = await (await fetch(`${addr.url}/api/artifacts/${created.id}?format=json`)).json();
    assert.equal(detail.files.length, 3);
    assert.equal(detail.files[0].path, "index.html");

    const css = await fetch(`${addr.url}/api/artifacts/${created.id}/file?path=style.css`);
    assert.equal(css.status, 200);
    assert.match(css.headers.get("content-type"), /text\/css/);
    assert.equal(await css.text(), "body { color: red; }");

    const dl = await fetch(`${addr.url}/api/artifacts/${created.id}/file?path=index.html&download=1`);
    assert.equal(dl.status, 200);
    assert.match(dl.headers.get("content-type"), /text\/plain/);
    assert.match(dl.headers.get("content-disposition") || "", /attachment; filename="index.html"/);
    assert.equal((await fetch(`${addr.url}/api/artifacts/${created.id}/file?path=../fora.txt`)).status, 400);
    assert.equal((await fetch(`${addr.url}/api/artifacts/${created.id}/file?path=nao-existe.css`)).status, 404);

    const patched = await ge(`/api/artifacts/${created.id}`, "PATCH", {
      title: "Site editado",
      entry: "index.html",
      files: [
        { path: "index.html", content: "<h1>Novo</h1>" },
        { path: "extra.css", content: "p { margin: 0; }" }
      ]
    });
    assert.equal(patched.status, 200);
    const patchedBody = await patched.json();
    assert.equal(patchedBody.title, "Site editado");
    assert.equal(patchedBody.files.length, 2);
    assert.equal(patchedBody.entry, "index.html");
    assert.equal(patchedBody.files[0].content, "<h1>Novo</h1>");

    assert.equal((await ge(`/api/artifacts/${created.id}`, "PATCH", { entry: "sumiu.css" })).status, 400);
    assert.equal((await ge(`/api/artifacts/${created.id}`, "PATCH", { kind: "site", files: [{ path: "só.css", content: "a" }] })).status, 400);

    const code = await (await ge("/api/artifacts", "POST", {
      title: "Script",
      kind: "codigo",
      files: [{ path: "main.py", content: "print('oi')" }]
    })).json();
    const codeRes = await fetch(`${addr.url}/api/artifacts/${code.id}`);
    assert.match(codeRes.headers.get("content-type"), /text\/plain/);
    assert.equal(await codeRes.text(), "print('oi')");
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});

test("chat: blocos de artefato são extraídos, salvos e vinculados à mensagem", async () => {
  const setup = tempSetup({ memory: { autoUpdate: false } });
  const reply = [
    "Montei o mini site.",
    "",
    "```artifact",
    "title: Landing de teste",
    "kind: site",
    "entry: index.html",
    "language: html",
    "@@@ index.html",
    "<!doctype html><h1>Oi</h1>",
    "@@@ style.css",
    "body { color: red; }",
    "```",
    "",
    "```artifact",
    "title: Nota extra",
    "kind: nota",
    "@@@ nota.md",
    "# Nota extra",
    "```",
    "",
    "Pronto."
  ].join("\n");
  const pi = fakePiFactory({ reply });
  const app = createApp({ ...setup, rootDir, piFactory: pi.factory, collector: fakeCollector(), autoStartScheduler: false });
  try {
    const addr = await app.listen(0);
    const post = postTo(addr.url);
    const chatRes = await post("/api/chat", { message: "monte um mini site de teste", conversationId: "main" });
    assert.equal(chatRes.status, 200);
    const assistant = await waitFor(() => {
      const main = app.snapshot().conversations.find((c) => c.id === "main");
      const msg = main && main.messages.find((m) => m.role === "assistant");
      return msg || null;
    });
    await app.waitForIdle();
    assert.ok(assistant, "resposta deveria existir");
    assert.equal(assistant.text, "Montei o mini site.\n\nPronto.");
    assert.ok(assistant.artifactId);
    assert.equal(assistant.card.title, "2 artefatos criados");
    const arts = app.snapshot().artifacts;
    assert.equal(arts.length, 2);
    const site = arts.find((a) => a.id === assistant.artifactId);
    assert.equal(site.title, "Landing de teste");
    assert.equal(site.kind, "site");
    assert.equal(site.entry, "index.html");
    assert.deepEqual(site.files, ["index.html", "style.css"]);
    const nota = arts.find((a) => a.title === "Nota extra");
    assert.equal(nota.kind, "nota");
    assert.equal(nota.entry, "nota.md");

    const detail = await (await fetch(`${addr.url}/api/artifacts/${site.id}?format=json`)).json();
    assert.equal(detail.language, "html");
    assert.equal(detail.files.length, 2);
    assert.match(detail.files[0].content, /<h1>Oi<\/h1>/);
    const preview = await fetch(`${addr.url}/api/artifacts/${site.id}`);
    assert.match(preview.headers.get("content-security-policy") || "", /sandbox/);
    assert.match(await preview.text(), /<h1>Oi<\/h1>/);
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});

test("conversa paralela excluída apaga só as sessões Pi dela", async () => {
  const setup = tempSetup();
  const piSessionsDir = path.join(setup.dir, "pi-sessions");
  const app = createApp({ ...setup, rootDir, piSessionsDir, piFactory: fakePiFactory().factory, collector: fakeCollector(), autoStartScheduler: false });
  try {
    const addr = await app.listen(0);
    const post = postTo(addr.url);
    const conv = await (await post("/api/conversations", {})).json();
    assert.ok(conv.id);
    const slugA = path.join(piSessionsDir, "slug-a");
    const slugB = path.join(piSessionsDir, "slug-b", "nested");
    fs.mkdirSync(slugA, { recursive: true });
    fs.mkdirSync(slugB, { recursive: true });
    const ownA = path.join(slugA, `2026-01-01_opin-bot-${conv.id}.jsonl`);
    const ownB = path.join(slugB, `2026-01-02_opin-bot-${conv.id}.jsonl`);
    const mainFile = path.join(slugA, "2026-01-01_opin-bot-main.jsonl");
    const otherFile = path.join(slugA, "2026-01-01_opin-bot-outra.jsonl");
    for (const file of [ownA, ownB, mainFile, otherFile]) fs.writeFileSync(file, "{}\n");

    assert.equal((await post("/api/conversations/main", {}, "DELETE")).status, 400);
    assert.equal(fs.existsSync(mainFile), true);

    const del = await post(`/api/conversations/${conv.id}`, {}, "DELETE");
    assert.equal(del.status, 200);
    assert.equal(fs.existsSync(ownA), false);
    assert.equal(fs.existsSync(ownB), false);
    assert.equal(fs.existsSync(mainFile), true);
    assert.equal(fs.existsSync(otherFile), true);
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});

test("memória temporária é promovida para a principal e esvaziada", async () => {
  const setup = tempSetup();
  const app = createApp({ ...setup, rootDir, piFactory: fakePiFactory().factory, collector: fakeCollector(), autoStartScheduler: false });
  try {
    const addr = await app.listen(0);
    const post = postTo(addr.url);
    const saved = await post("/api/memory", {
      main: "<!-- pi-memory: general -->\nPrincipal firme\n",
      temp: "<!-- pi-memory-session: opin-bot-main -->\nRascunho da sessão\n"
    });
    assert.equal(saved.status, 200);

    const promoted = await post("/api/memory/promote", {});
    assert.equal(promoted.status, 200);
    const body = await promoted.json();
    assert.equal(body.ok, true);
    assert.match(body.memory.main, /Principal firme/);
    assert.match(body.memory.main, /Rascunho da sessão/);
    assert.equal(/Rascunho da sessão/.test(body.memory.temp), false);
    const snap = app.snapshot();
    assert.match(snap.memory.main, /Principal firme[\s\S]*Rascunho da sessão/);
    assert.equal(/Rascunho da sessão/.test(snap.memory.temp), false);

    const empty = await post("/api/memory/promote", {});
    assert.equal(empty.status, 400);
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});

test("pesquisa inclui sites cadastrados como fonte e item quando o termo casa", async () => {
  const setup = tempSetup();
  const fetchCalls = [];
  const researchFetch = async (url, opts) => {
    fetchCalls.push(String(url));
    const target = String(url);
    if (target.includes("example.org/robotica")) {
      return new Response(
        "<html><head><title>Robótica Aberta</title><meta name=\"description\" content=\"Guia de robótica no Brasil\"></head><body><p>Conteúdo sobre robótica.</p></body></html>",
        { status: 200, headers: { "content-type": "text/html" } }
      );
    }
    return new Response(
      "<html><head><title>Página externa</title></head><body><p>Texto neutro sem o termo.</p></body></html>",
      { status: 200, headers: { "content-type": "text/html" } }
    );
  };
  const collector = fakeCollector([
    { id: "n1", title: "Notícia de teste", source: "Fonte", url: "https://example.com/n1", publishedAt: new Date().toISOString(), summary: "Resumo" }
  ]);
  const app = createApp({ ...setup, rootDir, piFactory: fakePiFactory().factory, collector, researchFetch, autoStartScheduler: false });
  try {
    const addr = await app.listen(0);
    const post = postTo(addr.url);
    const siteRes = await post("/api/sites", { name: "Portal Robótica", url: "https://example.org/robotica", purpose: "Referência" });
    assert.equal(siteRes.status, 201);

    const res = await post("/api/research", { query: "robótica" });
    assert.equal(res.status, 202);
    const body = await res.json();
    const done = await waitFor(() => {
      const s = app.snapshot();
      const j = s.research.find((x) => x.id === body.research.id);
      return j && j.status === "concluida" ? { s, j } : null;
    });
    assert.ok(done, "pesquisa deveria concluir");
    assert.ok(fetchCalls.includes("https://example.org/robotica"));
    assert.ok(done.j.sources.some((src) => src.url === "https://example.org/robotica"));
    const siteItem = done.j.items.find((it) => it.url === "https://example.org/robotica");
    assert.ok(siteItem);
    assert.equal(siteItem.title, "Robótica Aberta");
    assert.equal(siteItem.source, "Portal Robótica");
    assert.ok(done.j.pages.some((p) => p.url === "https://example.org/robotica" && p.ok));
    assert.match(done.j.summary, /Portal Robótica/);
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});

test("teto diario de custo e opcional e vem desligado por padrao", () => {
  assert.equal(DEFAULT_CONFIG.model.dailyCapUsd, 0);
  assert.equal(clampConfig({}).model.dailyCapUsd, 0);
  assert.equal(clampConfig({ model: { dailyCapUsd: 1 } }).model.dailyCapUsd, 1);
});

test("bot proativo, ativo e com brief ligados por padrao; memoria compartilhada com o Pi por padrao", () => {
  const cfg = clampConfig({});
  assert.equal(DEFAULT_CONFIG.proactivity.active, true);
  assert.equal(DEFAULT_CONFIG.briefing.enabled, true);
  assert.equal(DEFAULT_CONFIG.memory.shared, true);
  assert.equal(cfg.proactivity.active, true);
  assert.equal(cfg.briefing.enabled, true);
  assert.equal(cfg.memory.shared, true);
  const off = clampConfig({
    proactivity: { active: false },
    briefing: { enabled: false },
    memory: { shared: false }
  });
  assert.equal(off.proactivity.active, false);
  assert.equal(off.briefing.enabled, false);
  assert.equal(off.memory.shared, false);
});

test("provedores: CRUD em models.json, chave mascarada e cache de modelos invalidado", async () => {
  const setup = tempSetup();
  const providersPath = path.join(setup.dir, "models.json");
  fs.writeFileSync(providersPath, JSON.stringify({ providers: {} }, null, 2));
  let modelCalls = 0;
  const modelsProvider = async () => {
    modelCalls += 1;
    return { groups: [{ provider: "fake", models: [{ id: "modelo-1" }] }] };
  };
  const app = createApp({
    ...setup,
    rootDir,
    providersPath,
    modelsProvider,
    piFactory: fakePiFactory().factory,
    collector: fakeCollector(),
    autoStartScheduler: false
  });
  try {
    const addr = await app.listen(0);
    const post = postTo(addr.url);
    const getJson = async (p) => (await fetch(`${addr.url}${p}`)).json();

    const payload = {
      name: "meu-provedor",
      baseUrl: "https://api.example.com/v1/",
      api: "openai-completions",
      apiKey: "sk-secret-abcd1234",
      models: [{
        id: "modelo-1",
        name: "Modelo 1",
        input: ["text", "image"],
        contextWindow: 128000,
        maxTokens: 8192,
        reasoning: true,
        cost: { input: 0.25, output: 0, cacheRead: 0.05, cacheWrite: 0.1, extraCost: "preservar" },
        compat: { thinking: true },
        extraFlag: "preservar"
      }]
    };
    const createRes = await post("/api/providers", payload);
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(created.name, "meu-provedor");
    assert.equal(created.baseUrl, "https://api.example.com/v1");
    assert.equal(created.hasKey, true);
    assert.equal(created.apiKeyLast4, "1234");
    assert.equal("apiKey" in created, false);
    assert.equal(created.models.length, 1);
    assert.deepEqual(created.models[0].input, ["text", "image"]);
    assert.equal(created.models[0].contextWindow, 128000);
    assert.equal(created.models[0].maxTokens, 8192);
    assert.equal(created.models[0].reasoning, true);
    assert.deepEqual(created.models[0].cost, { input: 0.25, output: 0, cacheRead: 0.05, cacheWrite: 0.1, extraCost: "preservar" });
    assert.deepEqual(created.models[0].compat, { thinking: true });
    assert.equal(created.models[0].extraFlag, "preservar");

    const disk = JSON.parse(fs.readFileSync(providersPath, "utf8"));
    assert.equal(disk.providers["meu-provedor"].apiKey, "sk-secret-abcd1234");
    assert.deepEqual(disk.providers["meu-provedor"].models[0].compat, { thinking: true });
    assert.equal(disk.providers["meu-provedor"].models[0].extraFlag, "preservar");
    assert.equal(disk.providers["meu-provedor"].models[0].cost.extraCost, "preservar");

    const list = await getJson("/api/providers");
    assert.equal(list.providers.length, 1);
    assert.equal(list.providers[0].hasKey, true);
    assert.equal("apiKey" in list.providers[0], false);
    assert.equal(list.providers[0].models[0].extraFlag, "preservar");

    const one = await getJson("/api/providers/meu-provedor");
    assert.equal(one.name, "meu-provedor");
    assert.equal(one.apiKeyLast4, "1234");
    assert.equal(one.models[0].cost.extraCost, "preservar");

    assert.equal((await post("/api/providers", payload)).status, 409);
    assert.equal((await post("/api/providers", { ...payload, name: "sem-modelos", models: [] })).status, 400);
    assert.equal((await post("/api/providers", { ...payload, name: "url-ruim", baseUrl: "ftp://x" })).status, 400);
    assert.equal((await post("/api/providers", { ...payload, name: "nome invalido" })).status, 400);

    await getJson("/api/models");
    await getJson("/api/models");
    assert.equal(modelCalls, 1);

    const patchRes = await post("/api/providers/meu-provedor", {
      baseUrl: "https://api2.example.com/v1/",
      models: [{ id: "modelo-2", name: "Modelo 2", input: ["text"], contextWindow: 64000 }]
    }, "PATCH");
    assert.equal(patchRes.status, 200);
    const patched = await patchRes.json();
    assert.equal(patched.baseUrl, "https://api2.example.com/v1");
    assert.equal(patched.models[0].id, "modelo-2");
    assert.equal(patched.hasKey, true);
    assert.equal(patched.apiKeyLast4, "1234");
    assert.equal(JSON.parse(fs.readFileSync(providersPath, "utf8")).providers["meu-provedor"].apiKey, "sk-secret-abcd1234");
    await getJson("/api/models");
    assert.equal(modelCalls, 2);

    const rekey = await (await post("/api/providers/meu-provedor", { apiKey: "sk-new-key-5678" }, "PATCH")).json();
    assert.equal(rekey.hasKey, true);
    assert.equal(rekey.apiKeyLast4, "5678");

    const cleared = await (await post("/api/providers/meu-provedor", { clearKey: true }, "PATCH")).json();
    assert.equal(cleared.hasKey, false);
    assert.equal(cleared.apiKeyLast4, "");
    assert.equal("apiKey" in JSON.parse(fs.readFileSync(providersPath, "utf8")).providers["meu-provedor"], false);
    await getJson("/api/models");
    assert.equal(modelCalls, 3);

    assert.equal((await post("/api/providers/nao-existe", { baseUrl: "https://x.example" }, "PATCH")).status, 404);
    assert.equal((await fetch(`${addr.url}/api/providers/nao-existe`)).status, 404);

    const delRes = await post("/api/providers/meu-provedor", {}, "DELETE");
    assert.equal(delRes.status, 200);
    assert.deepEqual(await delRes.json(), { ok: true, name: "meu-provedor" });
    assert.equal((await getJson("/api/providers")).providers.length, 0);
    assert.equal((await post("/api/providers/meu-provedor", {}, "DELETE")).status, 404);
    await getJson("/api/models");
    assert.equal(modelCalls, 4);
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});

test("anexos: upload, leitura, rejeição de lixo e caminho real injetado no prompt do chat", async () => {
  const setup = tempSetup({ memory: { autoUpdate: false } });
  const pi = fakePiFactory({ reply: "Li o anexo." });
  const app = createApp({ ...setup, rootDir, piFactory: pi.factory, collector: fakeCollector(), autoStartScheduler: false });
  try {
    const addr = await app.listen(0);
    const post = postTo(addr.url);
    const content = "conteudo do anexo 123";
    const upRes = await post("/api/uploads", {
      name: "nota.txt",
      type: "text/plain",
      data: "data:text/plain;base64," + Buffer.from(content, "utf8").toString("base64")
    });
    assert.equal(upRes.status, 201);
    const up = await upRes.json();
    assert.match(up.id, /^att_/);
    assert.equal(up.name, "nota.txt");
    assert.equal(up.type, "text/plain");
    assert.equal(up.size, Buffer.byteLength(content));
    assert.equal(up.url, `/api/uploads/${up.id}`);

    const dl = await fetch(`${addr.url}${up.url}`);
    assert.equal(dl.status, 200);
    assert.equal(dl.headers.get("content-type"), "text/plain");
    assert.equal(Buffer.from(await dl.arrayBuffer()).toString("utf8"), content);
    assert.equal((await fetch(`${addr.url}/api/uploads/att_nao_existe`)).status, 404);

    assert.equal((await post("/api/uploads", { name: "vazio.txt", type: "text/plain", data: "" })).status, 400);
    assert.equal((await post("/api/uploads", { name: "lixo.txt", type: "text/plain", data: "%%%nao-base64%%%" })).status, 400);

    const chatRes = await post("/api/chat", { message: "Leia o anexo", attachments: [{ id: up.id }] });
    assert.equal(chatRes.status, 200);
    const accepted = await chatRes.json();
    assert.equal(accepted.accepted, true);
    assert.equal(accepted.attachments.length, 1);
    assert.equal(accepted.attachments[0].id, up.id);

    await waitFor(async () => {
      const main = app.snapshot().conversations.find((c) => c.id === "main");
      return main.messages.some((m) => m.role === "assistant") ? true : false;
    });
    await app.waitForIdle();

    const main = app.snapshot().conversations.find((c) => c.id === "main");
    const userMsg = main.messages.find((m) => m.role === "user" && m.text === "Leia o anexo");
    assert.ok(userMsg);
    assert.equal(userMsg.attachments.length, 1);
    assert.equal(userMsg.attachments[0].name, "nota.txt");

    assert.equal(pi.calls.length, 1);
    const prompt = pi.calls[0].text;
    assert.ok(prompt.includes("[Anexos enviados nesta mensagem"));
    assert.ok(prompt.includes("nota.txt (text/plain,"));
    assert.ok(prompt.includes(path.join(setup.dataDir, "uploads")));
    assert.ok(prompt.includes("Leia o anexo"));
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});

test("notificações: pergunta, leitura, check-in manual sem aviso, brief e limpeza", async () => {
  const setup = tempSetup({ memory: { autoUpdate: false } });
  const app = createApp({ ...setup, rootDir, piFactory: fakePiFactory().factory, collector: fakeCollector(), autoStartScheduler: false });
  try {
    const addr = await app.listen(0);
    const post = postTo(addr.url);
    const getNotif = async () => (await (await fetch(`${addr.url}/api/notifications`)).json());

    const qRes = await post("/api/questions", { text: "Qual o prazo?", options: ["Hoje", "Amanhã"] });
    assert.equal(qRes.status, 201);
    let list = await getNotif();
    assert.equal(list.unread, 1);
    assert.equal(list.notifications.length, 1);
    assert.equal(list.notifications[0].kind, "question");
    const notifId = list.notifications[0].id;

    assert.equal((await post("/api/notifications/read", { id: "ntf_nao_existe" })).status, 404);
    const readOne = await (await post("/api/notifications/read", { id: notifId })).json();
    assert.equal(readOne.read, true);
    list = await getNotif();
    assert.equal(list.unread, 0);

    const presence = await (await post("/api/presence/run", {})).json();
    assert.equal(presence.delivered, true);
    assert.equal((await getNotif()).notifications.length, 1);

    const brief = await (await post("/api/briefing/run", {})).json();
    assert.equal(brief.delivered, true);
    list = await getNotif();
    assert.equal(list.notifications.length, 2);
    assert.equal(list.unread, 1);
    assert.equal(list.notifications[0].kind, "brief");
    assert.match(list.notifications[0].title, /^Brief das /);

    const all = await (await post("/api/notifications/read", {})).json();
    assert.deepEqual(all, { ok: true, all: true });
    assert.equal((await getNotif()).unread, 0);

    const cleared = await (await post("/api/notifications/clear", {})).json();
    assert.deepEqual(cleared, { ok: true });
    list = await getNotif();
    assert.equal(list.notifications.length, 0);
    assert.equal(app.snapshot().notifications.length, 0);
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});

test("agendador: múltiplos horários de notícias e brief entregam uma vez por slot", async () => {
  const setup = tempSetup({
    news: { enabled: true, times: ["08:00", "18:00"] },
    briefing: { enabled: true, times: ["08:00", "18:00"] },
    proactivity: { level: "normal", quietHours: ["00:00", "00:01"], dailyCap: 20 }
  });
  const collector = fakeCollector();
  const app = createApp({ ...setup, rootDir, piFactory: fakePiFactory().factory, collector, autoStartScheduler: false });
  const at = (h, m = 0) => new Date(2026, 11, 27, h, m, 0);
  const briefCards = () => {
    const main = app.snapshot().conversations.find((c) => c.id === "main");
    return main.messages.filter((m) => m.card && /^Brief das /i.test(m.card.title || ""));
  };
  const notifCount = (kind) => app.snapshot().notifications.filter((n) => n.kind === kind).length;
  try {
    await app.tickScheduler(at(8));
    assert.equal(collector.calls.length, 1);
    assert.equal(briefCards().length, 1);
    assert.match(briefCards()[0].card.title, /08:00/);
    assert.equal(notifCount("news"), 1);
    assert.equal(notifCount("brief"), 1);
    assert.equal(app.snapshot().news.items.length, 1);

    await app.tickScheduler(at(8));
    assert.equal(collector.calls.length, 1);
    assert.equal(briefCards().length, 1);
    assert.equal(notifCount("news"), 1);
    assert.equal(notifCount("brief"), 1);

    await app.tickScheduler(at(12));
    assert.equal(collector.calls.length, 1);
    assert.equal(briefCards().length, 1);

    await app.tickScheduler(at(18));
    assert.equal(collector.calls.length, 2);
    assert.equal(briefCards().length, 2);
    assert.match(briefCards()[1].card.title, /18:00/);
    assert.equal(notifCount("news"), 2);
    assert.equal(notifCount("brief"), 2);
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});

test("effort: --thinking segue o config, muda com reset do Pi e valor inválido vira medium", async () => {
  const setup = tempSetup({ memory: { autoUpdate: false } });
  const pi = fakePiFactory({ reply: "Ok" });
  const app = createApp({ ...setup, rootDir, piFactory: pi.factory, collector: fakeCollector(), autoStartScheduler: false });
  const assistantCount = () => {
    const main = app.snapshot().conversations.find((c) => c.id === "main");
    return main.messages.filter((m) => m.role === "assistant").length;
  };
  const thinkingOf = (client) => {
    const args = client.opts.extraArgs;
    return args[args.indexOf("--thinking") + 1];
  };
  try {
    const addr = await app.listen(0);
    const post = postTo(addr.url);
    assert.equal(app.cfg.model.effort, "medium");

    await post("/api/chat", { message: "Oi" });
    await waitFor(async () => assistantCount() >= 1);
    await app.waitForIdle();
    assert.equal(pi.clients.length, 1);
    assert.equal(thinkingOf(pi.clients[0]), "medium");

    const saved = await (await post("/api/config", { model: { effort: "low" } })).json();
    assert.equal(saved.config.model.effort, "low");
    assert.equal(app.cfg.model.effort, "low");

    await post("/api/chat", { message: "De novo" });
    await waitFor(async () => assistantCount() >= 2);
    await app.waitForIdle();
    assert.equal(pi.clients.length, 2);
    assert.equal(thinkingOf(pi.clients[1]), "low");

    const invalid = await (await post("/api/config", { model: { effort: "turbo" } })).json();
    assert.equal(invalid.config.model.effort, "medium");
    assert.equal(app.cfg.model.effort, "medium");
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});

test("notícias: sourceMode auto por padrão e custom usa feeds ativos", async () => {
  const setup = tempSetup();
  const collector = fakeCollector();
  const app = createApp({ ...setup, rootDir, piFactory: fakePiFactory().factory, collector, autoStartScheduler: false });
  try {
    const addr = await app.listen(0);
    const post = postTo(addr.url);
    assert.equal(app.snapshot().config.news.sourceMode, "auto");

    const feed = await (await post("/api/feeds", { name: "Feed Tech", url: "https://example.com/feed.xml" })).json();
    assert.ok(feed.id);
    assert.equal(feed.enabled, true);

    await app.refreshNews({ reason: "manual" });
    assert.equal(collector.calls.length, 1);
    assert.equal(collector.calls[0].sourceMode, "auto");
    assert.ok(collector.calls[0].feeds.some((f) => f.url === "https://example.com/feed.xml" && f.enabled !== false));

    const saved = await (await post("/api/config", { news: { sourceMode: "custom" } })).json();
    assert.equal(saved.config.news.sourceMode, "custom");
    await app.refreshNews({ reason: "manual" });
    assert.equal(collector.calls.length, 2);
    assert.equal(collector.calls[1].sourceMode, "custom");
    assert.ok(collector.calls[1].feeds.some((f) => f.url === "https://example.com/feed.xml"));

    const invalid = await (await post("/api/config", { news: { sourceMode: "qualquer" } })).json();
    assert.equal(invalid.config.news.sourceMode, "auto");
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});