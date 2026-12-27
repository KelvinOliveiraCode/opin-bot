import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import {
  ConnectorTool,
  validateStrictInput,
  registerProvider,
  listProviders,
  getProvider,
  enableProvider,
  disableProvider,
  loadProvider,
  activeToolDefinitions,
  piToolsArg,
  providerDescriptor,
} from "../lib/connectors.mjs";

test("ConnectorTool expõe nome, descricao, inputSchema, family e providerId", () => {
  const schema = Object.freeze({
    type: "object",
    additionalProperties: false,
    required: ["texto"],
    properties: { texto: { type: "string" } },
  });
  const tool = new ConnectorTool({
    name: "eco",
    description: "devolve o texto",
    inputSchema: schema,
    family: "exemplo",
    providerId: "echo",
    async call(args) {
      return args.texto;
    },
  });
  assert.equal(tool.name, "eco");
  assert.equal(tool.description, "devolve o texto");
  assert.equal(tool.family, "exemplo");
  assert.equal(tool.providerId, "echo");
  assert.deepEqual(tool.inputSchema, schema);
  const def = tool.toPiDefinition();
  assert.equal(def.name, "eco");
  assert.equal(def.description, "devolve o texto");
  assert.deepEqual(def.inputSchema, schema);
});

test("ConnectorTool rejeita construção inválida", () => {
  const schema = { type: "object", additionalProperties: false, required: [], properties: {} };
  assert.throws(() => new ConnectorTool({ name: "", description: "x", inputSchema: schema, family: "f", providerId: "p", async call() {} }), /nome/);
  assert.throws(() => new ConnectorTool({ name: "x", description: "", inputSchema: schema, family: "f", providerId: "p", async call() {} }), /descricao/);
  assert.throws(() => new ConnectorTool({ name: "x", description: "d", inputSchema: null, family: "f", providerId: "p", async call() {} }), /inputSchema/);
  assert.throws(() => new ConnectorTool({ name: "x", description: "d", inputSchema: schema, family: "f", providerId: "p", call: null }), /funcao de chamada/);
});

test("validateStrictInput fecha argumentos surpresa com additionalProperties: false", () => {
  const schema = Object.freeze({
    type: "object",
    additionalProperties: false,
    required: ["texto"],
    properties: { texto: { type: "string" }, numero: { type: "number" } },
  });
  assert.deepEqual(validateStrictInput(schema, { texto: "oi", numero: 1 }), { ok: true });
  // campo extra não permitido
  const extra = validateStrictInput(schema, { texto: "oi", campoExtra: 2 });
  assert.equal(extra.ok, false);
  assert.equal(extra.error, "argumento não permitido: campoExtra");
  // campo obrigatório ausente
  const faltando = validateStrictInput(schema, { numero: 1 });
  assert.equal(faltando.ok, false);
  assert.equal(faltando.error, "campo obrigatório ausente: texto");
  // argumentos não são objeto
  assert.equal(validateStrictInput(schema, null).ok, false);
  assert.equal(validateStrictInput(schema, [1, 2]).ok, false);
  assert.equal(validateStrictInput(schema, "texto").ok, false);
  // schema inválido
  assert.equal(validateStrictInput(null, {}).ok, false);
});

test("registro de provedores: cadastrar, listar, obter, ativar e desativar", () => {
  const desc = providerDescriptor({ id: "echo", family: "example", enabled: false });
  registerProvider(desc);
  assert.equal(getProvider("echo").id, "echo");
  assert.equal(getProvider("echo").enabled, false);
  const list = listProviders();
  assert.equal(list.find((p) => p.id === "echo").family, "example");
  assert.equal(list.find((p) => p.id === "echo").enabled, false);

  assert.equal(enableProvider("echo"), true);
  assert.equal(getProvider("echo").enabled, true);
  assert.equal(disableProvider("echo"), true);
  assert.equal(getProvider("echo").enabled, false);
  assert.equal(enableProvider("nao.existe"), false);
  assert.equal(disableProvider("nao.existe"), false);
});

test("activeToolDefinitions retorna vazio quando nenhum provedor está ativo", async () => {
  const defs = await activeToolDefinitions();
  assert.deepEqual(defs, []);
});

test("piToolsArg retorna JSON array vazio sem provedores ativos", async () => {
  const arg = await piToolsArg();
  assert.equal(arg, "[]");
});

test("loadProvider carrega o provedor de exemplo por importação dinâmica", async () => {
  registerProvider(providerDescriptor({ id: "echo", family: "example", enabled: false }));
  const tool = await loadProvider("echo");
  assert.ok(tool);
  assert.equal(tool.name, "echo_conector");
  assert.equal(tool.family, "example");
  assert.equal(tool.providerId, "echo");
  const result = await tool.call({ texto: "opa" });
  assert.equal(result.eco, "opa");
  // argumentos surpresa são fechados pelo schema estrito
  await assert.rejects(
    () => tool.call({ texto: "opa", surpresa: 1 }),
    /argumento não permitido: surpresa/
  );
  // campo obrigatório ausente
  await assert.rejects(() => tool.call({}), /campo obrigatório ausente: texto/);
});

test("providerDescriptor monta o caminho do módulo na convenção providers/<familia>/<id>/index.mjs", () => {
  const desc = providerDescriptor({ id: "gmail", family: "email", enabled: false });
  const esperado = path.join("lib", "connectors", "providers", "email", "gmail", "index.mjs");
  assert.equal(desc.module.endsWith(path.resolve(esperado)), true);
});
