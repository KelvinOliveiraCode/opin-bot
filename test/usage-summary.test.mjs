import assert from "node:assert/strict";
import test from "node:test";
import { summarizeUsage } from "../lib/usage-summary.mjs";

test("summarizeUsage agrega por provedor e ordena por custo", () => {
  const out = summarizeUsage([
    { provider: "nvidia", inputTokens: 100, outputTokens: 50, costUsd: 0.01 },
    { provider: "nvidia", inputTokens: 20, outputTokens: 10, costUsd: 0.005 },
    { provider: "antseed", inputTokens: 5, outputTokens: 5, costUsd: 0.2 }
  ]);
  assert.equal(out.totals.calls, 3);
  assert.equal(out.totals.inputTokens, 125);
  assert.equal(out.totals.outputTokens, 65);
  assert.equal(out.totals.costUsd, 0.215);
  assert.equal(out.byProvider[0].provider, "antseed");
  assert.equal(out.byProvider[1].provider, "nvidia");
  assert.equal(out.byProvider[1].calls, 2);
  assert.equal(out.byProvider[1].costUsd, 0.015);
});

test("summarizeUsage tolera entrada vazia, nula e inválida", () => {
  assert.deepEqual(summarizeUsage([]), {
    totals: { calls: 0, inputTokens: 0, outputTokens: 0, costUsd: 0 },
    byProvider: []
  });
  assert.equal(summarizeUsage(null).totals.calls, 0);
  const out = summarizeUsage([null, 3, { provider: "", inputTokens: -5, outputTokens: "x", costUsd: "y" }]);
  assert.equal(out.totals.calls, 1);
  assert.equal(out.totals.inputTokens, 0);
  assert.equal(out.byProvider[0].provider, "desconhecido");
});
