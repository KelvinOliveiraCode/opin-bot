// Notas de uso de sites: o modelo registra dicas por domínio e o OPIN BOT
// devolve a dica quando o site volta a aparecer no chat ou numa ação de
// navegador. As notas são dicas, não regras, e vivem em data/site-notes.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createApp } from "../server.mjs";
import { deepMerge } from "../lib/config.mjs";
import {
  appendNote,
  forgetNote,
  hostFromUrl,
  listNotes,
  notePreview,
  readNote,
  siteNotesContext
} from "../lib/site-notes.mjs";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("hostFromUrl normaliza domínio sem www nem porta", () => {
  assert.equal(hostFromUrl("https://www.youtube.com/watch?v=1"), "youtube.com");
  assert.equal(hostFromUrl("youtube.com"), "youtube.com");
  assert.equal(hostFromUrl("HTTP://WWW.Example.com:8080/a"), "example.com");
  assert.equal(hostFromUrl(""), "");
  assert.equal(hostFromUrl("não é url"), "");
});

test("notas de site: anexar, ler, listar e esquecer", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "opin-site-notes-"));
  try {
    const a = appendNote(dir, "youtube.com", "busca: /results?search_query=");
    assert.equal(a.host, "youtube.com");
    const note = readNote(dir, "youtube.com");
    assert.match(note.text, /busca:/);
    appendNote(dir, "youtube.com", "vídeo: click a#video-title");
    assert.match(readNote(dir, "youtube.com").text, /a#video-title/);
    assert.equal(listNotes(dir).length, 1);
    assert.match(notePreview(dir, "www.youtube.com", 400), /busca:/);
    assert.equal(forgetNote(dir, "example.com"), false);
    assert.equal(forgetNote(dir, "youtube.com"), true);
    assert.equal(readNote(dir, "youtube.com"), null);
    assert.equal(listNotes(dir).length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("siteNotesContext traz a nota do site citado e o índice dos demais", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "opin-site-ctx-"));
  try {
    appendNote(dir, "youtube.com", "dica de busca");
    appendNote(dir, "g1.globo.com", "dica de notícia");
    const ctx = siteNotesContext(dir, "abra o youtube");
    assert.match(ctx, /Dica salva para youtube\.com/);
    assert.match(ctx, /dica de busca/);
    assert.match(ctx, /Sites com dicas salvas: g1\.globo\.com, youtube\.com/);
    const other = siteNotesContext(dir, "fale do tempo");
    assert.doesNotMatch(other, /Dica salva para/);
    assert.match(other, /Sites com dicas salvas/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function tempSetup(relayUrl) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "opin-bot-sitenota-"));
  const configPath = path.join(dir, "config.json");
  const config = deepMerge({
    server: { host: "127.0.0.1", port: 0 },
    news: { enabled: false },
    memory: { autoUpdate: false },
    sandbox: { browser: true, allowPrivateHosts: true },
    browser: { relayUrl, groupTabs: false }
  });
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
  return { dir, configPath, dataDir: path.join(dir, "data"), memoryDir: path.join(dir, "mem") };
}

test("chat salva dica de site, devolve no contexto e no cartão do navegador", async () => {
  const opened = [];
  const relay = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      if (req.url === "/health") {
        res.writeHead(200, { "content-type": "application/json" });
        return res.end(JSON.stringify({ ok: true }));
      }
      if (req.url === "/open" && req.method === "POST") {
        opened.push(JSON.parse(Buffer.concat(chunks).toString("utf8")).url);
        res.writeHead(200, { "content-type": "application/json" });
        return res.end(JSON.stringify({ tabId: "tab-1" }));
      }
      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "rota desconhecida" }));
    });
  });
  const port = await new Promise((resolve) => relay.listen(0, "127.0.0.1", () => resolve(relay.address().port)));

  const prompts = [];
  let turn = 0;
  const fakePi = (opts) => ({
    opts,
    async start() {},
    async prompt(text) {
      const raw = String(text);
      prompts.push(raw);
      // Rodadas do laço agêntico fecham com texto simples; cada turno do
      // usuário recebe seu bloco.
      if (raw.startsWith("[Resultados das ações aplicadas")) return { text: "Pronto." };
      turn += 1;
      if (turn === 1) {
        return {
          text: [
            "~~~opin",
            JSON.stringify({
              acoes: [
                {
                  acao: "site_anotar",
                  modo: "salvar",
                  site: "youtube.com",
                  texto: "busca: /results?search_query=...; para mutar: document.querySelector('video').muted = true"
                }
              ]
            }),
            "~~~"
          ].join("\n")
        };
      }
      return {
        text: ["~~~opin", JSON.stringify({ acoes: [{ acao: "navegador", url: "https://www.youtube.com/" }] }), "~~~"].join("\n")
      };
    },
    async stop() {}
  });

  const setup = tempSetup("http://127.0.0.1:" + port);
  const app = createApp({
    ...setup,
    rootDir,
    piFactory: fakePi,
    collector: async () => ({ items: [], queries: [], sources: [] }),
    autoStartScheduler: false
  });

  async function lastActions(want) {
    for (let i = 0; i < 200; i++) {
      const state = await (await fetch(app.addr.url + "/api/state")).json();
      const conv = state.conversations.find((c) => c.id === "main");
      const list = (conv && conv.messages) || [];
      const withActions = list.filter((m) => Array.isArray(m.chatActions) && m.chatActions.length);
      if (withActions.length >= want) return withActions[withActions.length - 1].chatActions;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error("ações não apareceram no estado");
  }

  try {
    const addr = await app.listen(0);
    app.addr = addr;
    await fetch(addr.url + "/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ conversationId: "main", message: "anota como usar o youtube" })
    });
    let actions = await lastActions(1);
    assert.equal(actions.length, 1);
    assert.equal(actions[0].ok, true, actions[0].detalhe);
    assert.match(actions[0].detalhe, /youtube\.com/);

    await fetch(addr.url + "/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ conversationId: "main", message: "abra o youtube no meu navegador" })
    });
    actions = await lastActions(2);
    assert.equal(actions.length, 1);
    assert.equal(actions[0].ok, true, actions[0].detalhe);
    assert.deepEqual(opened, ["https://www.youtube.com/"]);
    assert.match(actions[0].detalhe, /dica salva/);
    const userPrompt = prompts.find((p) => p.includes("abra o youtube no meu navegador"));
    assert.ok(userPrompt, "o prompt do usuário deveria existir");
    assert.match(userPrompt, /Dica salva para youtube\.com/);
    assert.match(userPrompt, /muted = true/);
  } finally {
    await app.close();
    await new Promise((resolve) => relay.close(resolve));
    fs.rmSync(setup.dir, { recursive: true, force: true });
  }
});
