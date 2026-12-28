// Cofre de credenciais do OPIN BOT. Os segredos são cifrados com DPAPI do
// Windows (escopo do usuário atual) via PowerShell, com o valor indo por stdin
// para nunca aparecer na linha de comando nem em log. O arquivo guarda apenas
// metadados e o blob cifrado; a listagem pública nunca devolve o segredo.

import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const PROTECT_SCRIPT = [
  "$ErrorActionPreference='Stop'",
  "Add-Type -AssemblyName System.Security",
  "$text=[Console]::In.ReadToEnd()",
  "$bytes=[Text.Encoding]::UTF8.GetBytes($text)",
  "$enc=[Security.Cryptography.ProtectedData]::Protect($bytes,$null,'CurrentUser')",
  "[Convert]::ToBase64String($enc)"
].join("; ");

const UNPROTECT_SCRIPT = [
  "$ErrorActionPreference='Stop'",
  "Add-Type -AssemblyName System.Security",
  "$b64=([Console]::In.ReadToEnd()).Trim()",
  "$enc=[Convert]::FromBase64String($b64)",
  "$bytes=[Security.Cryptography.ProtectedData]::Unprotect($enc,$null,'CurrentUser')",
  "[Text.Encoding]::UTF8.GetString($bytes)"
].join("; ");

function runPowerShell(script, input) {
  const out = spawnSync(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script],
    { input, encoding: "utf8", windowsHide: true, timeout: 20000 }
  );
  if (out.error) throw new Error("DPAPI indisponível: " + out.error.message);
  if (out.status !== 0) throw new Error("DPAPI falhou: " + String(out.stderr || "").trim().slice(0, 200));
  return String(out.stdout || "").trim();
}

export function protectSecret(secret) {
  const value = String(secret || "");
  if (!value) throw new Error("Segredo vazio");
  if (process.platform !== "win32") throw new Error("O cofre exige Windows (DPAPI)");
  return runPowerShell(PROTECT_SCRIPT, value);
}

export function unprotectSecret(blob) {
  const value = String(blob || "").trim();
  if (!value) throw new Error("Blob vazio");
  if (process.platform !== "win32") throw new Error("O cofre exige Windows (DPAPI)");
  return runPowerShell(UNPROTECT_SCRIPT, value);
}

export function vaultFile(dataDir) {
  return path.join(String(dataDir || ""), "vault.json");
}

function readVaultRaw(filePath) {
  try {
    const raw = JSON.parse(fs.readFileSync(filePath, "utf8"));
    if (raw && typeof raw === "object" && Array.isArray(raw.entries)) return raw;
  } catch {
    // arquivo ausente ou corrompido: começa vazio.
  }
  return { version: 1, entries: [] };
}

function writeVaultRaw(filePath, raw) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify({ version: 1, entries: raw.entries }, null, 2), "utf8");
}

function maskUser(user) {
  const value = String(user || "").trim();
  if (!value) return "";
  if (value.includes("@")) {
    const [name, domain] = value.split("@");
    return (name.slice(0, 1) || "") + "***@" + (domain.slice(0, 1) || "") + "***";
  }
  return (value.slice(0, 1) || "") + "***";
}

export function publicVaultEntry(entry) {
  return {
    id: entry.id,
    name: entry.name,
    user: maskUser(entry.user),
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt
  };
}

export function listVault(dataDir) {
  return readVaultRaw(vaultFile(dataDir)).entries.map(publicVaultEntry);
}

export function addVaultEntry(dataDir, { name, user = "", secret = "" } = {}) {
  const cleanName = String(name || "").trim().slice(0, 120);
  if (!cleanName) throw new Error("Nome da credencial obrigatório");
  if (!String(secret || "").trim()) throw new Error("Segredo obrigatório");
  const file = vaultFile(dataDir);
  const raw = readVaultRaw(file);
  if (raw.entries.some((entry) => entry.name.toLowerCase() === cleanName.toLowerCase())) {
    const err = new Error("Já existe uma credencial com esse nome");
    err.status = 409;
    throw err;
  }
  const now = new Date().toISOString();
  const entry = {
    id: crypto.randomUUID(),
    name: cleanName,
    user: String(user || "").trim().slice(0, 200),
    secret: protectSecret(String(secret)),
    createdAt: now,
    updatedAt: now
  };
  raw.entries.unshift(entry);
  writeVaultRaw(file, raw);
  return publicVaultEntry(entry);
}

export function removeVaultEntry(dataDir, id) {
  const file = vaultFile(dataDir);
  const raw = readVaultRaw(file);
  const before = raw.entries.length;
  raw.entries = raw.entries.filter((entry) => entry.id !== String(id || ""));
  if (raw.entries.length === before) return false;
  writeVaultRaw(file, raw);
  return true;
}

// Uso interno do agente: devolve o segredo em claro, sem passar pela API.
export function readVaultSecret(dataDir, id) {
  const entry = readVaultRaw(vaultFile(dataDir)).entries.find((item) => item.id === String(id || ""));
  if (!entry) return null;
  return { name: entry.name, user: entry.user, secret: unprotectSecret(entry.secret) };
}
