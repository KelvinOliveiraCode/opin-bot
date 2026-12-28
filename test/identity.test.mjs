import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  soulPath,
  memoryPath,
  readIdentityFile,
  writeIdentityFile,
  defaultSoulText,
  soulContext,
  parseMemorySections,
  memoryContext
} from "../lib/identity.mjs";

test("soulPath e memoryPath montam os caminhos na pasta de memória", () => {
  const dir = path.join(os.tmpdir(), "opin-id");
  assert.equal(soulPath(dir), path.join(dir, "SOUL.md"));
  assert.equal(memoryPath(dir), path.join(dir, "MEMORY.md"));
});

test("readIdentityFile devolve vazio quando o ficheiro não existe", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "opin-id-"));
  try {
    const out = readIdentityFile(path.join(dir, "SOUL.md"));
    assert.equal(out.exists, false);
    assert.equal(out.text, "");
    assert.equal(out.updatedAt, null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("writeIdentityFile grava normalizado e devolve data ISO", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "opin-id-"));
  try {
    const file = soulPath(dir);
    const out = writeIdentityFile(file, "  linha um\nlinha dois  ");
    assert.equal(out.exists, true);
    assert.equal(out.text, "linha um\nlinha dois\n");
    assert.match(out.updatedAt, /^\d{4}-\d{2}-\d{2}T/);
    const read = readIdentityFile(file);
    assert.equal(read.text, "linha um\nlinha dois\n");
    assert.equal(read.exists, true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("defaultSoulText tem os princípios e a nota de aviso", () => {
  const text = defaultSoulText();
  assert.match(text, /de verdade/i);
  assert.match(text, /opini/i);
  assert.match(text, /resourceful/i);
  assert.match(text, /hóspede/i);
  assert.match(text, /avise o usuário/i);
});

test("soulContext e memoryContext vazios e cortados", () => {
  assert.equal(soulContext(""), "");
  assert.equal(soulContext("   "), "");
  assert.equal(memoryContext(""), "");
  const long = "x".repeat(50);
  assert.equal(soulContext(long, 10), "[SUA ALMA]\n" + "x".repeat(10));
  assert.equal(memoryContext(long, 5), "[SUA MEMÓRIA]\n" + "x".repeat(5));
});

test("parseMemorySections reconhece as secções e ignora comentários", () => {
  const text = [
    "linha solta vira fact",
    "<!-- comentário -->",
    "Facts",
    "- Estuda no IFPA",
    "Preferences",
    "- Prefere respostas curtas",
    "Commitments",
    "- Entregar o relatório",
    "Detail Files",
    "- ~/memory/topics/a.md"
  ].join("\n");
  const out = parseMemorySections(text);
  assert.deepEqual(out.facts, ["linha solta vira fact", "- Estuda no IFPA"]);
  assert.deepEqual(out.preferences, ["- Prefere respostas curtas"]);
  assert.deepEqual(out.commitments, ["- Entregar o relatório"]);
  assert.deepEqual(out.details, ["- ~/memory/topics/a.md"]);
});
