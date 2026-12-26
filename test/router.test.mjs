import { test } from "node:test";
import assert from "node:assert/strict";
import { extractUsage } from "../lib/pi.mjs";
import {
  usageDateKey,
  normalizePrice,
  priceFor,
  computeCost,
  buildAttempts,
  emptyUsageDay,
  rollUsageDay,
  overBudget,
  remainingBudget,
  effectiveProactivity,
} from "../lib/router.mjs";

test("extractUsage lê input e output diretos", () => {
  assert.deepEqual(extractUsage({ input: 10, output: 20 }), { tokensIn: 10, tokensOut: 20 });
});

test("extractUsage lê promptTokens e completionTokens dentro de usage", () => {
  assert.deepEqual(extractUsage({ usage: { promptTokens: 7, completionTokens: 3 } }), { tokensIn: 7, tokensOut: 3 });
});

test("extractUsage lê inputTokens e outputTokens", () => {
  assert.deepEqual(extractUsage({ inputTokens: 4, outputTokens: 9 }), { tokensIn: 4, tokensOut: 9 });
});

test("extractUsage lê prompt_tokens e completion_tokens", () => {
  assert.deepEqual(extractUsage({ prompt_tokens: 11, completion_tokens: 5 }), { tokensIn: 11, tokensOut: 5 });
});

test("extractUsage devolve null quando não há campo numérico de tokens", () => {
  assert.equal(extractUsage({ role: "assistant", content: "oi" }), null);
  assert.equal(extractUsage({ usage: { total: 5 } }), null);
});

test("computeCost calcula pelo preço por milhão de tokens", () => {
  assert.equal(computeCost({ tokensIn: 100, tokensOut: 50 }, { inputPer1M: 1, outputPer1M: 2 }), 0.0002);
  assert.equal(computeCost({}, { inputPer1M: 1, outputPer1M: 2 }), 0);
  assert.equal(computeCost({ tokensIn: "x", tokensOut: null }, { inputPer1M: "a", outputPer1M: "b" }), 0);
});

test("normalizePrice aceita string numérica e ausente vira zero", () => {
  assert.deepEqual(normalizePrice({ inputPer1M: "1.25", outputPer1M: "0.5" }), { inputPer1M: 1.25, outputPer1M: 0.5 });
  assert.deepEqual(normalizePrice({}), { inputPer1M: 0, outputPer1M: 0 });
  assert.deepEqual(normalizePrice(null), { inputPer1M: 0, outputPer1M: 0 });
  assert.deepEqual(normalizePrice({ inputPer1M: "-2", outputPer1M: "abc" }), { inputPer1M: 0, outputPer1M: 0 });
  assert.deepEqual(normalizePrice({ inputPer1M: 3 }), { inputPer1M: 3, outputPer1M: 0 });
});

test("priceFor encontra por provider/model, depois por model, e cai para zeros", () => {
  const prices = {
    "antseed/modelo": { inputPer1M: 1.5, outputPer1M: "2.5" },
    modelo: { inputPer1M: 3, outputPer1M: 4 },
  };
  assert.deepEqual(priceFor(prices, "antseed", "modelo"), { inputPer1M: 1.5, outputPer1M: 2.5 });
  assert.deepEqual(priceFor(prices, "outro", "modelo"), { inputPer1M: 3, outputPer1M: 4 });
  assert.deepEqual(priceFor(prices, "x", "y"), { inputPer1M: 0, outputPer1M: 0 });
  assert.deepEqual(priceFor(undefined, "x", "y"), { inputPer1M: 0, outputPer1M: 0 });
});

test("buildAttempts põe primary primeiro, deduplica, ignora inválidos e limita a 5", () => {
  const attempts = buildAttempts({ provider: "antseed", model: "principal" }, [
    { provider: "antseed", model: "principal" },
    { provider: "kilo", model: "m1" },
    { provider: "", model: "invalido" },
    null,
    { provider: "kilo", model: "m1" },
    { provider: "p2", model: "m2" },
    { provider: "p3", model: "m3" },
    { provider: "p4", model: "m4" },
    { provider: "p5", model: "m5" },
  ]);
  assert.equal(attempts.length, 5);
  assert.deepEqual(attempts, [
    { provider: "antseed", model: "principal", source: "primary" },
    { provider: "kilo", model: "m1", source: "fallback" },
    { provider: "p2", model: "m2", source: "fallback" },
    { provider: "p3", model: "m3", source: "fallback" },
    { provider: "p4", model: "m4", source: "fallback" },
  ]);
  assert.deepEqual(buildAttempts({ provider: "", model: "x" }, [{ provider: "a", model: "b" }]), [
    { provider: "a", model: "b", source: "fallback" },
  ]);
  assert.deepEqual(buildAttempts(null, "nao é lista"), []);
});

test("usageDateKey devolve YYYY-MM-DD no fuso local", () => {
  const key = usageDateKey(new Date(2026, 0, 5, 23, 30));
  assert.equal(key, "2026-01-05");
  assert.match(key, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(usageDateKey(), /^\d{4}-\d{2}-\d{2}$/);
});

test("rollUsageDay soma tentativas, tokens e custo sem mutar o objeto anterior", () => {
  const day = emptyUsageDay("2026-12-26");
  assert.deepEqual(day, { date: "2026-12-26", calls: 0, tokensIn: 0, tokensOut: 0, costUsd: 0 });

  const first = rollUsageDay(day, { tokensIn: 100, tokensOut: 50, costUsd: 0.0001 }, "2026-12-26");
  assert.deepEqual(first, { date: "2026-12-26", calls: 1, tokensIn: 100, tokensOut: 50, costUsd: 0.0001 });
  assert.deepEqual(day, { date: "2026-12-26", calls: 0, tokensIn: 0, tokensOut: 0, costUsd: 0 });

  const second = rollUsageDay(first, { tokensIn: 20, tokensOut: 10, costUsd: 0.0002 }, "2026-12-26");
  assert.deepEqual(second, { date: "2026-12-26", calls: 2, tokensIn: 120, tokensOut: 60, costUsd: 0.0003 });
  assert.equal(first.calls, 1);
  assert.equal(first.costUsd, 0.0001);

  const next = rollUsageDay(second, { tokensIn: 10, tokensOut: 0, costUsd: 0.0002 }, "2026-12-27");
  assert.deepEqual(next, { date: "2026-12-27", calls: 1, tokensIn: 10, tokensOut: 0, costUsd: 0.0002 });
  assert.equal(second.calls, 2);
  assert.equal(second.date, "2026-12-26");
});

test("overBudget e remainingBudget tratam teto zero e teto atingido", () => {
  assert.equal(overBudget({ costUsd: 999 }, 0), false);
  assert.equal(remainingBudget({ costUsd: 999 }, 0), null);
  assert.equal(overBudget({ costUsd: 999 }, -1), false);
  assert.equal(remainingBudget({ costUsd: 999 }, Number.NaN), null);

  assert.equal(overBudget({ costUsd: 0.5 }, 1), false);
  assert.equal(remainingBudget({ costUsd: 0.5 }, 1), 0.5);
  assert.equal(overBudget({ costUsd: 1 }, 1), true);
  assert.equal(remainingBudget({ costUsd: 1 }, 1), 0);
  assert.equal(overBudget({ costUsd: 1.2 }, 1), true);
  assert.equal(remainingBudget({ costUsd: 1.2 }, 1), 0);
  assert.equal(overBudget({ costUsd: "x" }, 1), false);
  assert.equal(remainingBudget(null, 2), 2);
});

test("effectiveProactivity aplica os níveis baixo, normal e alto", () => {
  assert.equal(effectiveProactivity("baixo", 5), 1);
  assert.equal(effectiveProactivity("normal", 5), 5);
  assert.equal(effectiveProactivity("alto", 5), 10);
  assert.equal(effectiveProactivity("desconhecido", 3), 3);
  assert.equal(effectiveProactivity("baixo", 0), 0);
  assert.equal(effectiveProactivity("normal", "abc"), 0);
  assert.equal(effectiveProactivity("alto", -4), 0);
  assert.equal(effectiveProactivity("normal", 2.9), 2);
});
