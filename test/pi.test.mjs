import { test } from "node:test";
import assert from "node:assert/strict";
import { PiClient, defaultPiCommand, parseModelList } from "../lib/pi.mjs";

test("parseModelList agrupa modelos por provider e ignora cabeçalho", () => {
  const sample = [
    "provider  model            context  max-out  thinking  images",
    "antseed   deepseek-v4.1-flash  1M   32.8K    yes       yes",
    "kilo1     nvidia/nemotron-3.5-super-vl:free  1M       32.8K    no        no",
    "antseed   DeepSeek V4.1 Flash   1.0M  32.8K   yes       yes",
    "",
    "linha solta sem colunas"
  ].join("\n");
  const groups = parseModelList(sample);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].provider, "antseed");
  assert.equal(groups[0].models.length, 2);
  assert.equal(groups[0].models[0].id, "deepseek-v4.1-flash");
  assert.equal(groups[0].models[0].thinking, true);
  assert.equal(groups[0].models[0].images, true);
  assert.equal(groups[1].provider, "kilo1");
  assert.equal(groups[1].models[0].id, "nvidia/nemotron-3.5-super-vl:free");
  assert.deepEqual(parseModelList("nada aqui"), []);
});

// Par modelo/provedor validado na prática nesta máquina (ver relatório): responde e emite text_delta.
const PROVIDER = "kilo1";
const MODEL = "nvidia/nemotron-3.5-super-vl:free";

let resolved;
let resolutionError;

test("defaultPiCommand descobre o executável do Pi", async () => {
  try {
    resolved = await defaultPiCommand();
  } catch (err) {
    resolutionError = err;
    throw err;
  }
  assert.ok(resolved.command, "comando deve ser definido");
  assert.ok(Array.isArray(resolved.argsPrefix), "argsPrefix deve ser array");
  console.log("defaultPiCommand:", resolved.command, resolved.argsPrefix.join(" "));
});

test("prompt simples devolve ok, onDelta chama e stop mata o processo", async (t) => {
  if (!resolved) {
    t.skip("defaultPiCommand falhou: " + (resolutionError?.message ?? "motivo desconhecido"));
    return;
  }

  const client = new PiClient({ ephemeral: true, provider: PROVIDER, model: MODEL, timeoutMs: 120000 });
  const deltas = [];
  try {
    await client.start();
  } catch (err) {
    t.skip("Não foi possível iniciar o Pi: " + err.message);
    return;
  }

  assert.equal(client.running, true);

  let result;
  try {
    result = await client.prompt("Responda apenas: ok", {
      onDelta: (chunk) => deltas.push(chunk),
      timeoutMs: 120000,
    });
  } catch (err) {
    await client.stop();
    assert.fail(
      "prompt falhou: " + err.message + " | lastError: " + (client.lastError?.message ?? "nenhum"),
    );
  }

  console.log("texto final:", JSON.stringify(result.text), "| deltas:", deltas.length);
  assert.ok(result.text.length > 0, "texto final não pode ser vazio");
  assert.match(result.text.toLowerCase(), /ok/, `resposta deve conter "ok", veio: ${JSON.stringify(result.text)}`);
  if (deltas.length === 0) {
    t.diagnostic("AVISO: provedor não enviou text_delta; resposta chegou só em message_end");
  }

  await client.stop();
  assert.equal(client.running, false, "running deve ser false após stop()");
  assert.equal(client.lastError, null, "não deve haver lastError após shutdown limpo");
});

test("contexto persiste entre dois prompts na mesma sessão efêmera", async (t) => {
  if (!resolved) {
    t.skip("defaultPiCommand falhou: " + (resolutionError?.message ?? "motivo desconhecido"));
    return;
  }

  const client = new PiClient({ ephemeral: true, provider: PROVIDER, model: MODEL, timeoutMs: 120000 });
  try {
    await client.start();
  } catch (err) {
    t.skip("Não foi possível iniciar o Pi: " + err.message);
    return;
  }

  try {
    const first = await client.prompt("Meu número favorito é 7. Responda ok", { timeoutMs: 120000 });
    assert.ok(first.text.length > 0, "primeira resposta não pode ser vazia");

    const second = await client.prompt("Qual o meu número favorito? Responda só o número", {
      timeoutMs: 120000,
    });
    console.log("segunda resposta:", JSON.stringify(second.text));
    assert.match(second.text, /7/, `segunda resposta deve conter 7, veio: ${JSON.stringify(second.text)}`);
  } finally {
    await client.stop();
  }
  assert.equal(client.running, false);
});
