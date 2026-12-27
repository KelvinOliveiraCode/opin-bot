// Testes da cerca de geração do perfil (lib/profile-fence.mjs), extraída do
// rakazo: só uma instância detém o perfil e uma instância velha não solta a
// trava de uma mais nova.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { spawn } from "node:child_process";
import {
  acquireProfileFence,
  releaseProfileFence,
  profileGeneration,
  isProfileLocked
} from "../lib/profile-fence.mjs";

function tempProfileDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "opin-fence-"));
}

// Pid de um processo que já terminou, para testar tomada de trava antiga.
function deadPid() {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ["-e", ""], { stdio: "ignore" });
    const pid = child.pid;
    child.on("exit", () => resolve(pid));
  });
}

test("adquire a cerca, trava o perfil e libera", () => {
  const dir = tempProfileDir();
  try {
    assert.equal(isProfileLocked(dir), false);
    const first = acquireProfileFence(dir);
    assert.equal(first.ok, true);
    assert.equal(first.generation, 1);
    assert.equal(first.lock.pid, process.pid);
    assert.equal(isProfileLocked(dir), true);
    assert.equal(profileGeneration(dir), 1);

    assert.equal(releaseProfileFence(dir, first.generation), true);
    assert.equal(isProfileLocked(dir), false);
    assert.equal(profileGeneration(dir), 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("segunda aquisição falha enquanto a instância viva detém a cerca", () => {
  const dir = tempProfileDir();
  try {
    const first = acquireProfileFence(dir);
    assert.equal(first.ok, true);
    // Mesmo processo (pid vivo) detém: segunda aquisição é recusada.
    const second = acquireProfileFence(dir);
    assert.equal(second.ok, false);
    assert.equal(second.holder.pid, process.pid);
    assert.equal(profileGeneration(dir), 1);
    releaseProfileFence(dir, first.generation);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("release só funciona para o dono da trava", () => {
  const dir = tempProfileDir();
  try {
    const first = acquireProfileFence(dir);
    // Geração errada não libera.
    assert.equal(releaseProfileFence(dir, first.generation + 99), false);
    assert.equal(isProfileLocked(dir), true);
    assert.equal(releaseProfileFence(dir, first.generation), true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("trava de um pid morto pode ser assumida com geração nova", async () => {
  const dir = tempProfileDir();
  try {
    const pid = await deadPid();
    // Trava antiga de um processo que já morreu.
    fs.writeFileSync(
      path.join(dir, ".opin-lock.json"),
      JSON.stringify({ pid, generation: 7, acquiredAt: new Date().toISOString() })
    );
    assert.equal(isProfileLocked(dir), false); // pid morto não trava
    const taken = acquireProfileFence(dir);
    assert.equal(taken.ok, true);
    assert.equal(taken.lock.pid, process.pid);
    // Geração continua a contagem anterior (7 -> 8).
    assert.equal(taken.generation, 8);
    releaseProfileFence(dir, taken.generation);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});