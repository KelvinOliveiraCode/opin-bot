import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  protectSecret,
  unprotectSecret,
  addVaultEntry,
  listVault,
  removeVaultEntry,
  readVaultSecret
} from "../lib/vault.mjs";

test("DPAPI protege e devolve o segredo", () => {
  const blob = protectSecret("senha-super-secreta-42");
  assert.ok(blob.length > 20);
  assert.ok(!blob.includes("senha"));
  assert.equal(unprotectSecret(blob), "senha-super-secreta-42");
});

test("cofre adiciona, lista mascarado, lê o segredo e remove", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "opin-vault-"));
  try {
    const added = addVaultEntry(dir, { name: "GitHub", user: "kelvin@example.com", secret: "ghp_teste_123" });
    assert.equal(added.name, "GitHub");
    assert.match(added.user, /k\*\*\*@e\*\*\*/);
    assert.equal(added.secret, undefined);

    const list = listVault(dir);
    assert.equal(list.length, 1);
    assert.equal(list[0].secret, undefined);

    const file = fs.readFileSync(path.join(dir, "vault.json"), "utf8");
    assert.ok(!file.includes("ghp_teste_123"));

    const secret = readVaultSecret(dir, added.id);
    assert.equal(secret.secret, "ghp_teste_123");
    assert.equal(secret.user, "kelvin@example.com");

    assert.throws(() => addVaultEntry(dir, { name: "github", secret: "x" }), /Já existe/);
    assert.equal(removeVaultEntry(dir, added.id), true);
    assert.equal(listVault(dir).length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
