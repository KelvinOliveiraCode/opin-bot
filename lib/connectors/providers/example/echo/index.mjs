import { ConnectorTool, validateStrictInput } from "../../../../connectors.mjs";

// Provedor de exemplo (stub) para demostrar o padrao provider-neutral.
// Desligado por padrão. Substitua por Gmail/Telegram quando chegar a hora.
// Fica em lib/connectors/providers/example/echo/index.mjs

const INPUT_SCHEMA = Object.freeze({
  type: "object",
  additionalProperties: false,
  required: ["texto"],
  properties: {
    texto: { type: "string", minLength: 1, maxLength: 1000 },
  },
});

export function createTool(descriptor) {
  return new ConnectorTool({
    name: "echo_conector",
    description: "Exemplo de conector provider-neutral. Devolve o texto recebido.",
    inputSchema: INPUT_SCHEMA,
    family: descriptor.family,
    providerId: descriptor.id,
    async call(args) {
      const check = validateStrictInput(INPUT_SCHEMA, args);
      if (!check.ok) throw new Error(check.error);
      return { ok: true, eco: args.texto };
    },
  });
}
