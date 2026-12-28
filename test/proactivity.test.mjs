// Testes da proatividade nova: check-in que não repete conteúdo e proposta de
// ideias diária que nunca executa nada sem o usuário dizer "pode fazer".
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createApp } from "../server.mjs";
import { deepMerge } from "../lib/config.mjs";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function tempSetup(cfgOverride = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "opin-bot-proactivity-"));
  const configPath = path.join(dir, "config.json");
  const config = deepMerge({ server: { host: "127.0.0.1", port: 0 }, news: { enabled: false } }, cfgOverride);
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
  return { dir, configPath, dataDir: path.join(dir, "data"), memoryDir: path.join(dir, "mem") };
}

function fakePiForIdeas(reply) {
  return {
    factory(opts) {
      return {
        opts,
        async start() {},
        async prompt() {
          return { text: reply };
        },
        async stop() {}
      };
    }
  };
}

const emptyCollector = async () => ({ items: [], queries: [], sources: [] });

function lastAssistantMessage(app) {
  const messages = app.store.state.conversations[0].messages;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === "assistant") return messages[i];
  }
  return null;
}

test("check-in entrega, adia conteúdo repetido e volta quando algo muda", async () => {
  const setup = tempSetup({ proactivity: { active: true, quietHours: ["00:00", "00:01"], intervalMinutes: 1, dailyCap: 10 } });
  const app = createApp({ ...setup, rootDir, piFactory: fakePiForIdeas("ok").factory, collector: emptyCollector, autoStartScheduler: false });
  try {
    app.store.addTask({ text: "Revisar o relatório" });

    const first = await app.runPresenceCheck({ reason: "manual", now: new Date("2026-12-28T10:00:00") });
    assert.equal(first.delivered, true);
    assert.match(first.lines.join(" "), /Revisar o relatório/);
    assert.match(lastAssistantMessage(app).card.title, /Atualização das 10:00/);

    const repeated = await app.runPresenceCheck({ reason: "manual", now: new Date("2026-12-28T10:30:00") });
    assert.equal(repeated.delivered, false);
    assert.equal(repeated.skipped, "same");

    app.store.addTask({ text: "Publicar o site" });
    const changed = await app.runPresenceCheck({ reason: "manual", now: new Date("2026-12-28T11:00:00") });
    assert.equal(changed.delivered, true);
    assert.match(changed.lines.join(" "), /Publicar o site/);
    // O título rotaciona para não soar igual toda vez.
    assert.match(lastAssistantMessage(app).card.title, /Check-in das 11:00/);
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});

test("proposta de ideias roda no slot diário, guarda como nova e não executa", async () => {
  const reply = JSON.stringify({
    ideias: [
      "Posso preparar um resumo dos pontos abertos do relatório para você revisar amanhã cedo. Preparo tudo e não envio nada até você dizer pode fazer.",
      "Posso montar um checklist de publicação do site com os passos que faltam. Deixo pronto e não mexo em nada até você dizer pode fazer."
    ]
  });
  const setup = tempSetup({ proactivity: { active: true, quietHours: ["00:00", "00:01"], intervalMinutes: 999, dailyCap: 10 } });
  const fake = fakePiForIdeas(reply);
  const app = createApp({ ...setup, rootDir, piFactory: fake.factory, collector: emptyCollector, autoStartScheduler: false });
  try {
    app.store.addTask({ text: "Publicar o portfólio" });

    await app.tickScheduler(new Date("2026-12-28T09:10:00"));
    await app.waitForIdeas();

    assert.equal(app.store.state.ideas.length, 2);
    assert.ok(app.store.state.ideas.every((i) => i.status === "nova"));
    const message = lastAssistantMessage(app);
    assert.match(message.text, /pode fazer/);
    assert.equal(message.card.lines.length, 2);

    // No dia seguinte a mesma resposta não vira ideia duplicada.
    await app.tickScheduler(new Date("2026-12-29T09:10:00"));
    await app.waitForIdeas();
    assert.equal(app.store.state.ideas.length, 2);
  } finally {
    await app.close();
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});
