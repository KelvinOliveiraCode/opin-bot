import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildGoalPrompt,
  parseNextAction,
  shouldAttempt,
  goalProgressPatch,
  ALLOWED_GOAL_KINDS,
} from "../lib/goals.mjs";

const meta = { id: "goal_1", title: "Lançar landing page do curso", progress: 20, status: "ativa" };

test("buildGoalPrompt inclui título da meta, status e progresso", () => {
  const prompt = buildGoalPrompt(meta, {});
  assert.match(prompt, /Lançar landing page do curso/);
  assert.match(prompt, /20%/);
  assert.match(prompt, /ativa/);
});

test("buildGoalPrompt lista todos os kinds permitidos", () => {
  const prompt = buildGoalPrompt(meta, {});
  for (const kind of ALLOWED_GOAL_KINDS) {
    assert.ok(prompt.includes(kind), `faltou o kind ${kind}`);
  }
});

test("buildGoalPrompt instrui JSON único e proíbe inventar fatos", () => {
  const prompt = buildGoalPrompt(meta, {});
  assert.match(prompt, /SOMENTE/);
  assert.match(prompt, /"kind":"\.\.\."/);
  assert.match(prompt, /invente/i);
});

test("buildGoalPrompt inclui contexto de tarefas, notícias e memória", () => {
  const prompt = buildGoalPrompt(meta, {
    tasks: [{ text: "escrever copy" }, "revisar preço"],
    news: ["novo concurso aberto"],
    memory: "Prefere tom direto.",
    lastActions: ["pesquisa de concorrentes"],
  });
  assert.match(prompt, /escrever copy/);
  assert.match(prompt, /revisar preço/);
  assert.match(prompt, /novo concurso aberto/);
  assert.match(prompt, /Prefere tom direto/);
  assert.match(prompt, /pesquisa de concorrentes/);
});

test("buildGoalPrompt lida com goal e contexto ausentes", () => {
  const prompt = buildGoalPrompt(undefined, undefined);
  assert.match(prompt, /meta sem título/);
  assert.match(prompt, /Sem contexto registrado/);
});

test("parseNextAction aceita JSON puro", () => {
  const raw = JSON.stringify({
    kind: "task.add",
    title: "Criar wireframe",
    rationale: "A página precisa de estrutura antes do texto.",
    payload: { text: "criar wireframe da landing" },
  });
  const action = parseNextAction(raw);
  assert.equal(action.kind, "task.add");
  assert.equal(action.title, "Criar wireframe");
  assert.equal(action.payload.text, "criar wireframe da landing");
});

test("parseNextAction aceita JSON dentro de code fence", () => {
  const raw = '```json\n{"kind":"research","title":"Pesquisar preços","rationale":"Comparar o mercado.","payload":{"query":"curso online preço"}}\n```';
  const action = parseNextAction(raw);
  assert.equal(action.kind, "research");
  assert.equal(action.payload.query, "curso online preço");
});

test("parseNextAction aceita JSON cercado de prosa", () => {
  const raw = 'Claro, aqui está:\n{"kind":"note","title":"Anotar ideia","rationale":"Guardar para depois.","payload":{"text":"título da página"}}\nEspero ter ajudado.';
  const action = parseNextAction(raw);
  assert.equal(action.kind, "note");
  assert.equal(action.payload.text, "título da página");
});

test("parseNextAction rejeita kind desconhecido", () => {
  const raw = JSON.stringify({ kind: "delete.everything", title: "x", rationale: "y", payload: {} });
  assert.equal(parseNextAction(raw), null);
});

test("parseNextAction rejeita entrada malformada e vazia", () => {
  assert.equal(parseNextAction(""), null);
  assert.equal(parseNextAction("nada em JSON"), null);
  assert.equal(parseNextAction("{ quebrado"), null);
  assert.equal(parseNextAction("null"), null);
  assert.equal(parseNextAction(42), null);
});

test("parseNextAction rejeita campos obrigatórios ausentes", () => {
  assert.equal(parseNextAction(JSON.stringify({ kind: "note", rationale: "y", payload: {} })), null);
  assert.equal(parseNextAction(JSON.stringify({ kind: "note", title: "x", payload: {} })), null);
});

test("parseNextAction limita o tamanho dos campos", () => {
  const raw = JSON.stringify({
    kind: "task.add",
    title: "t".repeat(500),
    rationale: "r".repeat(900),
    payload: { text: "p".repeat(2000) },
  });
  const action = parseNextAction(raw);
  assert.ok(action.title.length <= 120);
  assert.ok(action.rationale.length <= 400);
  assert.ok(action.payload.text.length <= 500);
});

test("parseNextAction normaliza payload ausente para objeto vazio", () => {
  const raw = JSON.stringify({ kind: "note", title: "x", rationale: "y" });
  const action = parseNextAction(raw);
  assert.deepEqual(action.payload, {});
});

test("shouldAttempt respeita o cooldown", () => {
  const now = new Date("2026-12-26T12:00:00");
  const recent = new Date("2026-12-26T10:00:00"); // 120 min atrás, cooldown 180
  assert.equal(shouldAttempt(meta, now, { cooldownMinutes: 180, lastAttemptAt: recent }), false);

  const old = new Date("2026-12-26T08:00:00"); // 240 min atrás
  assert.equal(shouldAttempt(meta, now, { cooldownMinutes: 180, lastAttemptAt: old }), true);

  assert.equal(shouldAttempt(meta, now, {}), true);
});

test("shouldAttempt respeita o limite diário", () => {
  const now = new Date("2026-12-26T12:00:00");
  assert.equal(shouldAttempt(meta, now, { attemptsToday: 2, maxAttemptsPerDay: 3 }), true);
  assert.equal(shouldAttempt(meta, now, { attemptsToday: 3, maxAttemptsPerDay: 3 }), false);
  assert.equal(shouldAttempt(meta, now, { attemptsToday: 10 }), false);
});

test("shouldAttempt bloqueia meta que não está ativa", () => {
  const now = new Date("2026-12-26T12:00:00");
  assert.equal(shouldAttempt({ ...meta, status: "feita" }, now, {}), false);
  assert.equal(shouldAttempt({ ...meta, status: "arquivada" }, now, {}), false);
});

test("goalProgressPatch sobe 5 e gera nota", () => {
  const patch = goalProgressPatch(meta, { kind: "task.add", title: "Criar wireframe" });
  assert.equal(patch.progress, 25);
  assert.match(patch.note, /Lançar landing page do curso/);
  assert.match(patch.note, /Criar wireframe/);
});

test("goalProgressPatch limita em 100 e sinaliza conclusão", () => {
  const patch = goalProgressPatch({ ...meta, progress: 98 }, { kind: "note", title: "Revisar" });
  assert.equal(patch.progress, 100);
  assert.match(patch.note, /concluída/);

  const already = goalProgressPatch({ ...meta, progress: 100 }, { kind: "note", title: "x" });
  assert.equal(already.progress, 100);
});

test("goalProgressPatch não muta a meta original", () => {
  const before = JSON.stringify(meta);
  goalProgressPatch(meta, { kind: "note", title: "x" });
  assert.equal(JSON.stringify(meta), before);
});
