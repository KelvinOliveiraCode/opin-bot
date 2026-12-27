import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MCPClient,
  validateMCPRequest,
  MCP_REQUEST_SCHEMA,
  mcpStdioConfig,
} from "../lib/mcp.mjs";

test("MCPClient fica desligado por padrão e start recusa quando não habilitado", async () => {
  const client = new MCPClient();
  assert.equal(client.enabled, false);
  assert.equal(client.allowedCommands.length, 0);
  assert.equal(client.pinnedVersion, null);
  assert.equal(client.installTimeoutMs, 180000);
  assert.equal(client.handshakeTimeoutMs, 30000);
  assert.equal(client.idleTimeoutMs, 900000);
  await assert.rejects(() => client.start("npx", ["@modelcontextprotocol/server-filesystem"]), /não está habilitado/);
});

test("MCPClient respeita allowlist de comandos; npx também precisa estar listado", () => {
  const cliente = new MCPClient({
    enabled: true,
    allowedCommands: ["npx", "node"],
  });
  assert.equal(cliente.isCommandAllowed("npx"), true);
  assert.equal(cliente.isCommandAllowed("node"), true);
  assert.equal(cliente.isCommandAllowed("npm"), false);
  assert.equal(cliente.isCommandAllowed("caminho/para/npx"), true); // basename aceito
  assert.equal(cliente.isCommandAllowed(""), false);
  assert.equal(cliente.isCommandAllowed(null), false);
});

test("resolveCommand aplica versão pinada ao npx", () => {
  const cliente = new MCPClient({
    enabled: true,
    allowedCommands: ["npx"],
    pinnedVersion: "0.5.0",
  });
  const resolvido = cliente.resolveCommand("npx", ["@modelcontextprotocol/server-filesystem", "--args"]);
  assert.equal(resolvido.command, "npx");
  assert.equal(resolvido.args[0], "@modelcontextprotocol/server-filesystem@0.5.0");
  // sem versão pinada, não altera
  const cliente2 = new MCPClient({ enabled: true, allowedCommands: ["npx"] });
  const resolvido2 = cliente2.resolveCommand("npx", ["pkg"]);
  assert.equal(resolvido2.args[0], "pkg");
});

test("validateMCPRequest aceita JSON-RPC 2.0 fechado e rejeita campos extras", () => {
  assert.deepEqual(validateMCPRequest({ jsonrpc: "2.0", method: "initialize", params: {}, id: 1 }), { ok: true });
  assert.deepEqual(validateMCPRequest({ jsonrpc: "2.0", method: "tools/list" }), { ok: true });
  // jsonrpc obrigatório
  assert.equal(validateMCPRequest({ method: "x" }).ok, false);
  assert.equal(validateMCPRequest({ jsonrpc: "1.0", method: "x" }).ok, false);
  // method obrigatório
  assert.equal(validateMCPRequest({ jsonrpc: "2.0" }).ok, false);
  assert.equal(validateMCPRequest(null).ok, false);
  assert.equal(validateMCPRequest("texto").ok, false);
  // params deve ser objeto
  assert.equal(validateMCPRequest({ jsonrpc: "2.0", method: "x", params: [1, 2] }).ok, false);
});

test("MCP_REQUEST_SCHEMA é um schema fechado (additionalProperties: false)", () => {
  assert.equal(MCP_REQUEST_SCHEMA.additionalProperties, false);
  assert.deepEqual(MCP_REQUEST_SCHEMA.required, ["method"]);
  assert.ok(MCP_REQUEST_SCHEMA.properties.method);
});

test("mcpStdioConfig monta config a partir do config do OPIN BOT, desligado por padrão", () => {
  const cfg = { mcp: { stdio: { enabled: true, allowedCommands: ["npx"], pinnedVersion: "1.0.0" } } };
  const conf = mcpStdioConfig(cfg);
  assert.equal(conf.enabled, true);
  assert.deepEqual(conf.allowedCommands, ["npx"]);
  assert.equal(conf.pinnedVersion, "1.0.0");
  assert.equal(conf.installTimeoutMs, 180000);
  assert.equal(conf.handshakeTimeoutMs, 30000);
  assert.equal(conf.idleTimeoutMs, 900000);

  // sem mcp no config: tudo padrão, desligado
  const vazio = mcpStdioConfig({});
  assert.equal(vazio.enabled, false);
  assert.deepEqual(vazio.allowedCommands, []);
  assert.equal(vazio.pinnedVersion, null);
});
