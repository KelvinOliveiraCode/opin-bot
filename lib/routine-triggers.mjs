// Gatilhos de rotina extraídos do rakazo: change-watch (arquivo) e webhook.
// Camada pura com I/O limitado; a execução da rotina e a fila ficam no server.mjs.
//
// change-watch observa um arquivo por impressão digital (mtime + tamanho) e só
// roda a rotina quando o arquivo muda e já passou o intervalo mínimo. Na primeira
// observação estabelece a base sem executar, para não disparar no primeiro tick.
// webhook é um gatilho externo por HTTP, com segredo opcional.

import fs from "node:fs";

// Normaliza o gatilho de uma rotina. Devolve null quando ausente ou inválido;
// nesse caso a rotina segue o agendamento por horário e dias.
export function normalizeRoutineTrigger(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const type = raw.type === "change" || raw.type === "webhook" ? raw.type : null;
  if (!type) return null;
  const out = { type };
  if (type === "change") {
    const path = typeof raw.path === "string" ? raw.path.trim().slice(0, 400) : "";
    if (!path) return null; // change exige um arquivo alvo
    out.path = path;
    const interval = Math.floor(Number(raw.intervalMinutes));
    out.intervalMinutes = Number.isFinite(interval) && interval > 0 ? Math.min(1440, interval) : 5;
  }
  if (type === "webhook") {
    const secret = typeof raw.secret === "string" ? raw.secret.trim().slice(0, 120) : "";
    if (secret) out.secret = secret;
  }
  return out;
}

// Impressão digital barata de um arquivo (mtime + tamanho). null se não lê.
export function fileFingerprint(path) {
  try {
    const st = fs.statSync(path);
    if (!st.isFile()) return null;
    return `${st.mtimeMs}:${st.size}`;
  } catch {
    return null;
  }
}

// Decide se um change-watch de arquivo deve rodar agora. Devolve false até a
// primeira observação estabelecer a base; depois só roda quando o fingerprint
// muda e o intervalo mínimo desde a última execução já passou.
export function shouldRunFileWatch(routine, now) {
  const trigger = routine && routine.trigger;
  if (!trigger || trigger.type !== "change" || !trigger.path) return false;
  const current = fileFingerprint(trigger.path);
  if (current === null) return false;
  if (routine.lastWatchFingerprint === undefined) return false; // base ainda não definida
  if (routine.lastWatchFingerprint === current) return false; // nada mudou
  const intervalMs = Math.max(1, Number(trigger.intervalMinutes) || 5) * 60000;
  const lastRun = routine.lastWatchRunAt ? new Date(routine.lastWatchRunAt).getTime() : 0;
  if (Number.isFinite(lastRun) && lastRun > 0 && now.getTime() - lastRun < intervalMs) return false;
  return true;
}

// Registra a observação/execução do watch no próprio objeto da rotina.
export function markFileWatchRun(routine, now) {
  if (!routine || !routine.trigger || routine.trigger.type !== "change") return routine;
  routine.lastWatchFingerprint = fileFingerprint(routine.trigger.path);
  routine.lastWatchRunAt = now.toISOString();
  return routine;
}

// Primeira observação: só grava a base, sem marcar execução.
export function seedFileWatch(routine, now) {
  if (!routine || !routine.trigger || routine.trigger.type !== "change") return routine;
  routine.lastWatchFingerprint = fileFingerprint(routine.trigger.path);
  routine.lastWatchSeededAt = now.toISOString();
  return routine;
}