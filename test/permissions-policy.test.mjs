import assert from "node:assert/strict";
import test from "node:test";
import {
  POLICY_MODES,
  POLICY_KIND_MAP,
  normalizePolicy,
  approvalPolicyFor,
  mustAlwaysAsk,
  summarizePermissions
} from "../lib/permissions-policy.mjs";

test("normalizePolicy cai em some para lixo", () => {
  assert.deepEqual(normalizePolicy(null), { connectors: "some", web: "some" });
  assert.deepEqual(normalizePolicy({ connectors: "always", web: "xpto" }), { connectors: "always", web: "some" });
  assert.deepEqual(normalizePolicy({ connectors: "nunca", web: "always" }), { connectors: "some", web: "always" });
  assert.ok(POLICY_MODES.includes("always"));
});

test("approvalPolicyFor separa web de conectores", () => {
  const policy = { connectors: "always", web: "some" };
  assert.equal(approvalPolicyFor("browser.open", policy), "some");
  assert.equal(approvalPolicyFor("browser.submit", policy), "some");
  assert.equal(approvalPolicyFor("site.add", policy), "always");
  assert.equal(approvalPolicyFor("file.write", policy), "always");
  assert.equal(approvalPolicyFor("desconhecido", policy), "always");
  assert.equal(POLICY_KIND_MAP["browser.open"], "web");
});

test("mustAlwaysAsk reflete a política efetiva", () => {
  assert.equal(mustAlwaysAsk("browser.open", { web: "always" }), true);
  assert.equal(mustAlwaysAsk("browser.open", { web: "some" }), false);
  assert.equal(mustAlwaysAsk("task.add", { connectors: "always" }), true);
  assert.equal(mustAlwaysAsk("task.add", {}), false);
});

test("summarizePermissions conta com state completo, vazio e nulo", () => {
  const state = {
    connectors: [{ enabled: true }, { enabled: false }],
    sites: [{}, {}],
    tasks: [{ done: false }, { done: true }, {}],
    routines: [{}],
    rules: [{}, {}, {}],
    approvals: [{ status: "pendente" }, { status: "aprovada" }, { status: "pendente" }]
  };
  assert.deepEqual(summarizePermissions(state), {
    connectors: 1,
    sites: 2,
    tasks: 2,
    routines: 1,
    rules: 3,
    approvalsPending: 2
  });
  assert.deepEqual(summarizePermissions({}), {
    connectors: 0,
    sites: 0,
    tasks: 0,
    routines: 0,
    rules: 0,
    approvalsPending: 0
  });
  assert.deepEqual(summarizePermissions(null), {
    connectors: 0,
    sites: 0,
    tasks: 0,
    routines: 0,
    rules: 0,
    approvalsPending: 0
  });
});
