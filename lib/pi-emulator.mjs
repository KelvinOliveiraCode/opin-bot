// Emulador de modelo offline para testar o Pi real sem rede.
// Expõe um endpoint HTTP mínimo compatível com OpenAI (POST /v1/chat/completions).
// Zero dependências npm: só node:http. Porta via argumento ou variável de
// ambiente PI_EMULATOR_PORT (ou PORT). Padrão 0 = porta efêmera.
//
// Modos (por body.mode, ou opção mode ao criar):
//   text      -> resposta JSON única com texto (padrão)
//   stream    -> resposta SSE enviada aos poucos, terminando em [DONE]
//   tools     -> resposta com uma chamada de função (tool_calls)
//   error     -> HTTP 502 com corpo de erro
//   disconnect-> envia dados iniciais e encerra a conexão
//   hold      -> atrasa a resposta (holdMs) para testar timeout
//
// O uso de tokens é sintético (aproximadamente 4 caracteres por token) e vem
// no campo usage de toda resposta com sucesso.

import { createServer } from "node:http";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const CHAR_PER_TOKEN = 4;
const COMPLETION = "Esta é uma resposta de teste do emulador offline.";
const CHUNK_SIZE = 6;

function countTokens(text) {
  return Math.max(1, Math.ceil(String(text || "").length / CHAR_PER_TOKEN));
}

function splitChunks(text) {
  const chunks = [];
  for (let i = 0; i < text.length; i += CHUNK_SIZE) chunks.push(text.slice(i, i + CHUNK_SIZE));
  return chunks.length ? chunks : [""];
}

function jsonResponse(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error("JSON inválido"));
      }
    });
    req.on("error", reject);
  });
}

let responseCounter = 0;

function handle(req, res, emulator) {
  const url = new URL(req.url || "", `http://${req.headers.host || "127.0.0.1"}`);
  if (req.method !== "POST" || url.pathname !== "/v1/chat/completions") {
    jsonResponse(res, 404, { error: { message: "rota não encontrada", type: "emulator_error" } });
    return;
  }

  readBody(req).then((body) => {
    const mode = String(body.mode || emulator.mode || "text");
    const model = String(body.model || "emulator-model");
    const stream = body.stream === true;
    const holdMs = Number(body.holdMs ?? emulator.holdMs ?? 0);

    const messages = Array.isArray(body.messages) ? body.messages : [];
    const prompt = messages.map((m) => String((m && m.content) || "")).join("\n");
    const promptTokens = countTokens(prompt);

    if (mode === "error") {
      jsonResponse(res, 502, { error: { message: "erro sintético do emulador", type: "emulator_error" } });
      return;
    }

    const completion = mode === "tools" ? null : COMPLETION;
    const completionTokens = countTokens(completion || "");
    const usage = {
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      total_tokens: promptTokens + completionTokens
    };
    const created = Math.floor(Date.now() / 1000);
    const id = `chatcmpl_emu_${++responseCounter}`;

    const send = () => {
      if (stream) {
        res.writeHead(200, {
          "content-type": "text/event-stream; charset=utf-8",
          "cache-control": "no-cache",
          connection: "keep-alive"
        });
        for (const chunk of splitChunks(completion)) {
          const payload = {
            id,
            object: "chat.completion.chunk",
            created,
            model,
            choices: [{ index: 0, delta: { content: chunk }, finish_reason: null }]
          };
          res.write(`data: ${JSON.stringify(payload)}\n\n`);
        }
        res.write("data: [DONE]\n\n");
        res.end();
        return;
      }

      if (mode === "disconnect") {
        res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8" });
        const first = {
          id,
          object: "chat.completion.chunk",
          created,
          model,
          choices: [{ index: 0, delta: { content: "parcial " }, finish_reason: null }]
        };
        res.write(`data: ${JSON.stringify(first)}\n\n`);
        res.destroy();
        return;
      }

      let message;
      let finishReason = "stop";
      if (mode === "tools") {
        message = {
          role: "assistant",
          content: null,
          tool_calls: [{ id: "call_emu_1", type: "function", function: { name: "test_tool", arguments: "{}" } }]
        };
        finishReason = "tool_calls";
      } else {
        message = { role: "assistant", content: completion };
      }

      jsonResponse(res, 200, {
        id,
        object: "chat.completion",
        created,
        model,
        choices: [{ index: 0, message, finish_reason: finishReason }],
        usage
      });
    };

    if (holdMs > 0) {
      setTimeout(send, holdMs);
    } else {
      send();
    }
  }).catch((err) => {
    jsonResponse(res, 400, { error: { message: String(err?.message || err), type: "emulator_error" } });
  });
}

export function createEmulator(options = {}) {
  const port = Number(options.port ?? 0);
  const mode = options.mode || "text";
  const holdMs = Number(options.holdMs ?? 0);
  const emulator = { mode, holdMs };
  const server = createServer((req, res) => handle(req, res, emulator));

  function start() {
    return new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, "127.0.0.1", () => {
        const address = server.address();
        resolve({
          url: `http://127.0.0.1:${address.port}`,
          port: address.port,
          server
        });
      });
    });
  }

  function close() {
    return new Promise((resolve) => {
      // O fetch do Node mantém conexões keep-alive vivas; server.close() sozinho
      // esperaria por elas para sempre. Fecha as conexões ativas para liberar.
      if (typeof server.closeAllConnections === "function") server.closeAllConnections();
      server.close(() => resolve());
    });
  }

  return { start, close, server, port, mode, holdMs };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const portArg = Number(process.argv[2]);
  const port = Number.isFinite(portArg) ? portArg : Number(process.env.PI_EMULATOR_PORT || process.env.PORT || 0);
  createEmulator({ port }).start().then(({ url }) => {
    console.log(`Emulador Pi offline em ${url}`);
  }).catch((err) => {
    console.error("Falha ao iniciar o emulador Pi:", err?.stack || err);
    process.exit(1);
  });
  process.on("SIGINT", () => process.exit(0));
  process.on("SIGTERM", () => process.exit(0));
}
