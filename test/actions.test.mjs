import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ACTION_KINDS,
  validateAction,
  actionTarget,
  actionPolicy,
  normalizeAction,
} from "../lib/actions.mjs";
import { effectiveSandbox, sandboxCapabilities } from "../lib/sandbox.mjs";

// Sandbox permissivo reutilizado nos testes que precisam liberar capacidades.
function sandboxGeral(overrides = {}) {
  return {
    browser: false,
    tools: false,
    fileWrite: "memory-only",
    allowPrivateHosts: false,
    capabilities: { fileWrite: { mode: "memory-only", roots: [] } },
    ...overrides,
  };
}

test("ACTION_KINDS lista os três tipos legados e os três novos", () => {
  assert.deepEqual([...ACTION_KINDS], [
    "site.add",
    "reminder.add",
    "task.add",
    "browser.open",
    "browser.submit",
    "file.write",
  ]);
});

test("validateAction valida site.add: exige url http/https e recusa esquema exótico", () => {
  assert.equal(validateAction("site.add", { url: "https://exemplo.com" }).ok, true);
  assert.equal(validateAction("site.add", { url: "http://exemplo.com" }).ok, true);
  assert.equal(validateAction("site.add", {}).ok, false);
  assert.equal(validateAction("site.add", { url: "   " }).ok, false);
  assert.equal(validateAction("site.add", { url: "ftp://exemplo.com" }).ok, false);
  assert.equal(validateAction("site.add", { url: "javascript:alert(1)" }).ok, false);
});

test("validateAction valida reminder.add e task.add: exige texto", () => {
  assert.equal(validateAction("reminder.add", { text: "beber água" }).ok, true);
  assert.equal(validateAction("reminder.add", { text: "" }).ok, false);
  assert.equal(validateAction("task.add", { text: "revisar PR" }).ok, true);
  assert.equal(validateAction("task.add", {}).ok, false);
});

test("validateAction valida browser.open e browser.submit", () => {
  assert.equal(validateAction("browser.open", { url: "https://exemplo.com" }).ok, true);
  assert.equal(validateAction("browser.open", { url: "nao-e-url:/x" }).ok, false);
  assert.equal(validateAction("browser.open", {}).ok, false);
  assert.equal(validateAction("browser.submit", { url: "https://exemplo.com/form", fields: { nome: "Ana" } }).ok, true);
  assert.equal(validateAction("browser.submit", { url: "https://exemplo.com/form", fields: "x" }).ok, false);
});

test("validateAction valida file.write: caminho, travessia e raízes", () => {
  assert.equal(validateAction("file.write", { path: "notas/hoje.md", content: "oi" }).ok, true);
  assert.equal(validateAction("file.write", { path: "" }).ok, false);
  assert.equal(validateAction("file.write", { path: "../../etc/passwd" }).ok, false);
  assert.equal(validateAction("file.write", { path: "a/../../b.txt" }).ok, false);
  // Sem raízes declaradas no payload, a validação não barra por raiz; quem barra é a política.
  assert.equal(validateAction("file.write", { path: "qualquer/arquivo.txt" }).ok, true);
  // Com raízes declaradas, caminho fora da raiz reprova e dentro passa.
  assert.equal(validateAction("file.write", { path: "out/a.txt", roots: ["out"] }).ok, true);
  assert.equal(validateAction("file.write", { path: "out2/a.txt", roots: ["out"] }).ok, false);
});

test("validateAction recusa tipo desconhecido", () => {
  assert.equal(validateAction("coisa.esquisita", { url: "https://exemplo.com" }).ok, false);
});

test("actionTarget devolve host para site e navegador, texto para tarefas e caminho para arquivo", () => {
  assert.equal(actionTarget("site.add", { url: "https://www.Exemplo.com/pagina" }), "www.exemplo.com");
  assert.equal(actionTarget("reminder.add", { text: "  beber água  " }), "beber água");
  assert.equal(actionTarget("task.add", { text: "revisar PR" }), "revisar PR");
  assert.equal(actionTarget("browser.open", { url: "https://noticias.exemplo.com/feed" }), "noticias.exemplo.com");
  assert.equal(actionTarget("browser.submit", { url: "http://forms.exemplo.com/x" }), "forms.exemplo.com");
  assert.equal(actionTarget("file.write", { path: "./notas//hoje.md" }), "notas/hoje.md");
  assert.equal(actionTarget("site.add", { url: "" }), "");
  assert.equal(actionTarget("file.write", { path: "../../x" }), "");
});

test("actionTarget espelha o store: site.add com host solto vira host", () => {
  assert.equal(actionTarget("site.add", { url: "exemplo.com" }), "exemplo.com");
});

test("actionPolicy nega host privado e libera quando allowPrivateHosts", () => {
  const base = sandboxGeral({ browser: true });
  assert.equal(actionPolicy("browser.open", { url: "http://127.0.0.1/admin" }, { sandbox: base }), "deny");
  assert.equal(actionPolicy("browser.open", { url: "http://localhost/x" }, { sandbox: base }), "deny");
  assert.equal(actionPolicy("browser.open", { url: "http://10.0.0.5/x" }, { sandbox: base }), "deny");

  const liberado = sandboxGeral({ browser: true, allowPrivateHosts: true });
  assert.equal(actionPolicy("browser.open", { url: "http://127.0.0.1/admin" }, { sandbox: liberado }), "ask");
  assert.equal(actionPolicy("browser.open", { url: "https://exemplo.com" }, { sandbox: base }), "ask");
});

test("actionPolicy nega navegador quando a capacidade está desligada", () => {
  const desligado = sandboxGeral({ browser: false });
  assert.equal(actionPolicy("browser.open", { url: "https://exemplo.com" }, { sandbox: desligado }), "deny");
  assert.equal(actionPolicy("browser.submit", { url: "https://exemplo.com" }, { sandbox: desligado }), "deny");
});

test("actionPolicy de file.write depende do modo e das raízes", () => {
  const memoria = sandboxGeral();
  assert.equal(actionPolicy("file.write", { path: "notas/a.md" }, { sandbox: memoria }), "ask");

  const desligado = sandboxGeral({ fileWrite: "off" });
  assert.equal(actionPolicy("file.write", { path: "notas/a.md" }, { sandbox: desligado }), "deny");

  const workspace = sandboxGeral({
    fileWrite: "workspace",
    capabilities: { fileWrite: { mode: "workspace", roots: ["out"] } },
  });
  assert.equal(actionPolicy("file.write", { path: "out/relatorio.md" }, { sandbox: workspace }), "allow");
  assert.equal(actionPolicy("file.write", { path: "out2/relatorio.md" }, { sandbox: workspace }), "deny");
  assert.equal(actionPolicy("file.write", { path: "../fuga.md" }, { sandbox: workspace }), "deny");

  const semRaiz = sandboxGeral({
    fileWrite: "workspace",
    capabilities: { fileWrite: { mode: "workspace", roots: [] } },
  });
  assert.equal(actionPolicy("file.write", { path: "qualquer/a.md" }, { sandbox: semRaiz }), "ask");

  const livre = sandboxGeral({ fileWrite: "unbounded" });
  assert.equal(actionPolicy("file.write", { path: "qualquer/a.md" }, { sandbox: livre }), "allow");
});

test("actionPolicy é 'ask' por padrão para os tipos legados", () => {
  assert.equal(actionPolicy("site.add", { url: "https://exemplo.com" }, { sandbox: sandboxGeral() }), "ask");
  assert.equal(actionPolicy("reminder.add", { text: "x" }, { sandbox: sandboxGeral() }), "ask");
  assert.equal(actionPolicy("task.add", { text: "x" }, { sandbox: sandboxGeral() }), "ask");
  // Sem contexto nenhum também não inventa allow.
  assert.equal(actionPolicy("task.add", { text: "x" }), "ask");
  assert.equal(actionPolicy("nao.existe", {}, { sandbox: sandboxGeral() }), "deny");
});

test("normalizeAction limpa o payload por tipo", () => {
  assert.deepEqual(normalizeAction("site.add", { url: " https://exemplo.com/x ", name: " Exemplo " }), {
    url: "https://exemplo.com/x",
    name: "Exemplo",
  });
  assert.deepEqual(normalizeAction("task.add", { text: "  revisar  " }), { text: "revisar" });
  assert.deepEqual(normalizeAction("browser.open", { url: "https://exemplo.com/a#topo" }), {
    url: "https://exemplo.com/a",
  });
  const submit = normalizeAction("browser.submit", {
    url: "https://exemplo.com/form",
    fields: { nome: "Ana", idade: 30 },
    selector: "#cadastro",
  });
  assert.equal(submit.url, "https://exemplo.com/form");
  assert.deepEqual(submit.fields, { nome: "Ana", idade: "30" });
  assert.equal(submit.selector, "#cadastro");
  const arquivo = normalizeAction("file.write", { path: "notas//hoje.md", content: "texto" });
  assert.equal(arquivo.path, "notas/hoje.md");
  assert.equal(arquivo.content, "texto");
  assert.equal(arquivo.append, false);
});

test("effectiveSandbox mantém as chaves legadas com padrões seguros", () => {
  const s = effectiveSandbox();
  assert.equal(s.tools, false);
  assert.equal(s.browser, false);
  assert.equal(s.fileWrite, "memory-only");
  assert.equal(s.allowPrivateHosts, false);
  assert.equal(s.researchEnabled, true);
  assert.equal(typeof s.maxFetchBytes, "number");
  assert.equal(typeof s.timeoutMs, "number");
  // A forma legada não ganha campos novos: research.test.mjs compara por igualdade exata.
  assert.deepEqual(Object.keys(s).sort(), [
    "allowPrivateHosts",
    "browser",
    "fileWrite",
    "maxFetchBytes",
    "researchEnabled",
    "timeoutMs",
    "tools",
  ]);
});

test("sandboxCapabilities expõe o modelo novo separado da forma legada", () => {
  const caps = sandboxCapabilities();
  assert.equal(caps.browser.enabled, false);
  assert.equal(caps.tools.enabled, false);
  assert.equal(caps.fileWrite.mode, "memory-only");
  assert.deepEqual(caps.fileWrite.roots, []);
  assert.equal(caps.allowPrivateHosts, false);
});

test("effectiveSandbox mantém o teto duro mesmo com config permissiva", () => {
  const cfg = {
    browser: { enabled: true, allowSubmit: true },
    tools: { enabled: true },
    fileWrite: { allowed: true, roots: ["out", "docs"] },
    allowPrivateHosts: true,
  };
  const s = effectiveSandbox(cfg);
  // Teto duro: nada da config eleva estes campos no retorno legado.
  assert.equal(s.browser, false);
  assert.equal(s.tools, false);
  assert.equal(s.fileWrite, "memory-only");
  assert.equal(s.allowPrivateHosts, false);
  // O opt-in aparece no modelo de capabilities, que é a fonte para a política.
  const caps = sandboxCapabilities(cfg);
  assert.equal(caps.browser.enabled, true);
  assert.equal(caps.browser.allowSubmit, true);
  assert.equal(caps.tools.enabled, true);
  assert.equal(caps.fileWrite.mode, "workspace");
  assert.deepEqual(caps.fileWrite.roots, ["out", "docs"]);
  assert.equal(caps.allowPrivateHosts, true);
});

test("effectiveSandbox ignora valores inválidos e mantém o padrão seguro", () => {
  const s = effectiveSandbox({ browser: "sim", tools: 1, fileWrite: "invalido", allowPrivateHosts: "true" });
  assert.equal(s.browser, false);
  assert.equal(s.tools, false);
  assert.equal(s.fileWrite, "memory-only");
  assert.equal(s.allowPrivateHosts, false);
});
