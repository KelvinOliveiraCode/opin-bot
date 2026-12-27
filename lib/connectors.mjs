// Padrão provider-neutral de conectores do OPIN BOT.
//
// Cada conector expõe uma ferramenta com inputSchema em JSON Schema estrito
// (additionalProperties: false em todo nível + required listando os campos
// obrigatórios), fechando argumentos surpresa do modelo. Provedores vivem em
// lib/connectors/providers/<familia>/<id>/, ficam desligados até serem
// configurados e os raramente usados são importados dinamicamente.
//
// Quando Gmail/Telegram chegarem, este blueprint já está pronto: basta
// adicionar a pasta do provedor, registrá-la e ativar pelo config.

import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Contrato de uma ferramenta de conector.
export class ConnectorTool {
  #name;
  #description;
  #inputSchema;
  #family;
  #providerId;
  #call;

  constructor({ name, description, inputSchema, family, providerId, call }) {
    if (typeof name !== "string" || !name.trim()) throw new Error("conector exige nome");
    if (typeof description !== "string" || !description.trim()) throw new Error("conector exige descricao");
    if (!inputSchema || typeof inputSchema !== "object") throw new Error("conector exige inputSchema");
    if (typeof call !== "function") throw new Error("conector exige funcao de chamada");
    this.#name = name;
    this.#description = description;
    this.#inputSchema = Object.freeze(inputSchema);
    this.#family = family;
    this.#providerId = providerId;
    this.#call = call;
  }

  get name() { return this.#name; }
  get description() { return this.#description; }
  get inputSchema() { return this.#inputSchema; }
  get family() { return this.#family; }
  get providerId() { return this.#providerId; }

  toPiDefinition() {
    return {
      name: this.#name,
      description: this.#description,
      inputSchema: this.#inputSchema,
    };
  }

  async call(args) {
    return this.#call(args);
  }
}

// Valida argumentos contra um JSON Schema fechado (additionalProperties: false +
// properties + required). Implementacao minima e suficiente para schemas planos
// que os conectores usam. Retorna { ok, error }.
export function validateStrictInput(inputSchema, args) {
  if (!inputSchema || typeof inputSchema !== "object") return { ok: false, error: "schema invalido" };
  if (args === null || typeof args !== "object" || Array.isArray(args)) {
    return { ok: false, error: "argumentos devem ser um objeto" };
  }
  const { properties, required, additionalProperties } = inputSchema;
  if (additionalProperties === false) {
    const allowed = properties && typeof properties === "object" ? Object.keys(properties) : [];
    for (const key of Object.keys(args)) {
      if (!allowed.includes(key)) {
        return { ok: false, error: `argumento não permitido: ${key}` };
      }
    }
  }
  if (Array.isArray(required)) {
    for (const field of required) {
      if (!(field in args)) {
        return { ok: false, error: `campo obrigatório ausente: ${field}` };
      }
    }
  }
  return { ok: true };
}

// Registro de provedores por família.
class ProviderDescriptor {
  constructor({ id, family, enabled = false, module, toolFactory }) {
    this.id = id;
    this.family = family;
    this.enabled = Boolean(enabled);
    this.module = module;
    this.toolFactory = toolFactory;
  }
}

const providers = new Map();

export function registerProvider(descriptor) {
  if (!descriptor.id || !descriptor.family) throw new Error("provedor exige id e family");
  providers.set(descriptor.id, descriptor);
  return descriptor;
}

export function listProviders() {
  return [...providers.values()].map((p) => ({
    id: p.id,
    family: p.family,
    enabled: p.enabled,
  }));
}

export function getProvider(id) {
  return providers.get(id) || null;
}

export function enableProvider(id) {
  const p = providers.get(id);
  if (!p) return false;
  p.enabled = true;
  return true;
}

export function disableProvider(id) {
  const p = providers.get(id);
  if (!p) return false;
  p.enabled = false;
  return true;
}

// Carrega um provedor sob demanda (importacao dinamica, usado raramente) e
// devolve o ConnectorTool instanciado.
export async function loadProvider(id) {
  const p = providers.get(id);
  if (!p) throw new Error(`provedor não registrado: ${id}`);
  if (!p.module) throw new Error(`provedor ${id} não declara módulo`);
  const mod = await import(pathToFileURL(p.module).href);
  if (!mod.createTool) throw new Error(`módulo ${p.module} não expõe createTool`);
  const tool = mod.createTool(p);
  if (!(tool instanceof ConnectorTool)) throw new Error(`createTool do provedor ${id} não devolveu ConnectorTool`);
  return tool;
}

// Lista definicoes de ferramenta ativas para passar ao Pi via --tools.
export async function activeToolDefinitions() {
  const defs = [];
  for (const p of providers.values()) {
    if (!p.enabled) continue;
    try {
      const tool = await loadProvider(p.id);
      defs.push(tool.toPiDefinition());
    } catch {
      // Provedor ativado mas modulo falhou: ignora e segue. O erro e visivel
      // apenas se alguem tentar chamar a ferramenta.
    }
  }
  return defs;
}

// Serializa as ferramentas ativas no formato esperado pelo Pi --tools (JSON).
export async function piToolsArg() {
  const defs = await activeToolDefinitions();
  return JSON.stringify(defs);
}

// Caminho base da pasta de provedores, para provedores construirem caminhos
// de modulo relativo quando necessário.
export function providersDir() {
  // connectors.mjs vive em lib/, então os provedores ficam em lib/connectors/providers.
  return path.join(__dirname, "connectors", "providers");
}

// Constrói um descritor de provedor seguindo a convenção
// lib/connectors/providers/<familia>/<id>/index.mjs.
export function providerDescriptor({ id, family, enabled = false, toolFactory }) {
  const module = path.join(__dirname, "connectors", "providers", family, id, "index.mjs");
  return new ProviderDescriptor({ id, family, enabled, module, toolFactory });
}
