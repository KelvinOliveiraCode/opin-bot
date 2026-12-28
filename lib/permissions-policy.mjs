// Política de permissões no estilo Muse: "perguntar para algumas ações" ou
// "sempre perguntar", por conectores e por web. Camada pura: o servidor decide
// com approvalPolicyFor/mustAlwaysAsk e a UI mostra summarizePermissions.

export const POLICY_MODES = ["some", "always"];

// Mapa explícito de tipo de ação para a família da política.
export const POLICY_KIND_MAP = Object.freeze({
  "site.add": "connectors",
  "reminder.add": "connectors",
  "task.add": "connectors",
  "browser.open": "web",
  "browser.submit": "web",
  "file.write": "connectors"
});

function mode(value) {
  return POLICY_MODES.includes(value) ? value : "some";
}

export function normalizePolicy(raw) {
  const policy = raw && typeof raw === "object" ? raw : {};
  return { connectors: mode(policy.connectors), web: mode(policy.web) };
}

export function approvalPolicyFor(kind, policy) {
  const family = POLICY_KIND_MAP[kind] || "connectors";
  const normalized = normalizePolicy(policy);
  return normalized[family];
}

export function mustAlwaysAsk(kind, policy) {
  return approvalPolicyFor(kind, policy) === "always";
}

export function summarizePermissions(state) {
  const safe = state && typeof state === "object" ? state : {};
  const list = (value) => (Array.isArray(value) ? value : []);
  const connectors = Array.isArray(safe.connectors) ? safe.connectors.filter((c) => c && c.enabled === true).length : 0;
  return {
    connectors,
    sites: list(safe.sites).length,
    tasks: list(safe.tasks).filter((t) => t && t.done !== true).length,
    routines: list(safe.routines).length,
    rules: list(safe.rules).length,
    approvalsPending: list(safe.approvals).filter((a) => a && a.status === "pendente").length
  };
}
