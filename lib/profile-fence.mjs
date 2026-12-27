// Cercas de perfil do navegador (generation fencing) extraídas do rakazo.
//
// O rakazo impede que desktops concorrentes escrevam no mesmo perfil Chromium e
// que uma instância antiga sobrescreva o estado de uma mais nova. Aqui a mesma
// ideia vira uma trava por geração na pasta do perfil: só uma instância do relay
// detém a cerca por vez, e quem assume gera uma geração nova. Uma instância velha
// não solta a trava de uma mais nova.

import fs from "node:fs";
import path from "node:path";

function lockFile(profileDir) {
  return path.join(profileDir, ".opin-lock.json");
}

function readLock(profileDir) {
  try {
    const parsed = JSON.parse(fs.readFileSync(lockFile(profileDir), "utf8"));
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

// Testa se um pid ainda existe. Sinal 0 não envia nada, só verifica. EPERM conta
// como vivo (existe, mas de outro dono); ESRCH conta como morto.
function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return Boolean(err) && err.code === "EPERM";
  }
}

// Tenta adquirir a cerca do perfil. Se outra instância viva detém a trava, devolve
// { ok: false, holder }. Caso contrário assume a trava com geração nova.
export function acquireProfileFence(profileDir) {
  fs.mkdirSync(profileDir, { recursive: true });
  const current = readLock(profileDir);
  if (current && isProcessAlive(current.pid)) {
    return { ok: false, holder: current };
  }
  const generation = current && Number.isInteger(current.generation) ? current.generation + 1 : 1;
  const lock = { pid: process.pid, generation, acquiredAt: new Date().toISOString() };
  fs.writeFileSync(lockFile(profileDir), JSON.stringify(lock, null, 2), "utf8");
  return { ok: true, generation, lock };
}

// Libera a trava apenas se ela ainda é desta instância e geração. Isso evita que
// uma instância antiga apague a trava de uma mais nova que já assumiu.
export function releaseProfileFence(profileDir, generation) {
  const current = readLock(profileDir);
  if (!current) return false;
  if (current.pid !== process.pid) return false;
  if (Number.isInteger(generation) && current.generation !== generation) return false;
  try {
    fs.rmSync(lockFile(profileDir), { force: true });
    return true;
  } catch {
    return false;
  }
}

// Geração atual do perfil, ou 0 se nunca foi travado.
export function profileGeneration(profileDir) {
  const current = readLock(profileDir);
  return current && Number.isInteger(current.generation) ? current.generation : 0;
}

// A trava está detida por uma instância viva?
export function isProfileLocked(profileDir) {
  const current = readLock(profileDir);
  return Boolean(current && isProcessAlive(current.pid));
}