// Dicas de uso de sites: o modelo registra como usar um site que o usuário
// usa muito e o OPIN BOT devolve a dica quando o site volta a aparecer.
// As notas são dicas, não regras: o texto entra no contexto como dado bruto,
// um arquivo markdown por domínio dentro de data/site-notes.
import fs from "node:fs";
import path from "node:path";

const NOTES_DIR = "site-notes";
const NOTE_CAP_BYTES = 20000;
const NOTE_TEXT_CAP = 6000;
const LIST_CAP = 60;

// Domínio estável de uma URL ou de um nome solto: sem www, sem porta, minúsculo.
export function hostFromUrl(input) {
  const raw = String(input || "").trim();
  if (!raw) return "";
  let host = "";
  try {
    const url = new URL(raw.includes("://") ? raw : "https://" + raw);
    host = url.hostname.toLowerCase();
  } catch {
    return "";
  }
  host = host.replace(/^www\./, "").replace(/\.$/, "");
  if (!host || !/^[a-z0-9.-]+$/.test(host)) return "";
  return host.slice(0, 120);
}

function fileFor(dataDir, host) {
  const clean = hostFromUrl(host);
  if (!clean) return null;
  return path.join(dataDir, NOTES_DIR, clean + ".md");
}

export function readNote(dataDir, host) {
  const file = fileFor(dataDir, host);
  if (!file) return null;
  let text = "";
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return null;
  }
  const clean = text.trim();
  if (!clean) return null;
  return { host: hostFromUrl(host), text: clean };
}

// Anexa uma nota com carimbo de data; o arquivo inteiro tem teto de bytes.
export function appendNote(dataDir, host, text) {
  const clean = hostFromUrl(host);
  if (!clean) throw new Error("site inválido para anotar");
  const body = String(text || "").trim();
  if (!body) throw new Error("texto da nota vazio");
  const dir = path.join(dataDir, NOTES_DIR);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, clean + ".md");
  const stamp = new Date().toISOString();
  const block = `\n## ${stamp}\n${body.slice(0, NOTE_TEXT_CAP)}\n`;
  let current = "";
  try {
    current = fs.readFileSync(file, "utf8");
  } catch {}
  const next = (current + block).slice(-NOTE_CAP_BYTES);
  fs.writeFileSync(file, next, "utf8");
  return { host: clean, bytes: Buffer.byteLength(next, "utf8") };
}

export function forgetNote(dataDir, host) {
  const file = fileFor(dataDir, host);
  if (!file) return false;
  try {
    fs.unlinkSync(file);
    return true;
  } catch {
    return false;
  }
}

export function listNotes(dataDir) {
  const dir = path.join(dataDir, NOTES_DIR);
  let names = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  const out = [];
  for (const name of names.sort()) {
    if (!name.endsWith(".md")) continue;
    const host = name.slice(0, -3);
    const note = readNote(dataDir, host);
    if (!note) continue;
    out.push({ host, preview: note.text.replace(/\s+/g, " ").slice(0, 160) });
    if (out.length >= LIST_CAP) break;
  }
  return out;
}

// Trecho curto da nota de um host, para o cartão de confirmação da ação.
export function notePreview(dataDir, host, chars = 220) {
  const note = readNote(dataDir, host);
  if (!note) return "";
  return note.text.replace(/\s+/g, " ").slice(0, Math.max(40, Math.min(2000, Math.trunc(chars) || 220)));
}

// Contexto para o modelo: a nota inteira dos sites citados na mensagem e um
// índice curto dos demais, para o modelo saber que a dica existe.
export function siteNotesContext(dataDir, message, { maxChars = 1600 } = {}) {
  const notes = listNotes(dataDir);
  if (!notes.length) return "";
  const text = String(message || "").toLowerCase();
  const parts = [];
  let used = 0;
  for (const note of notes) {
    const first = note.host.split(".")[0];
    if (!text.includes(note.host) && !(first.length > 2 && text.includes(first))) continue;
    const full = readNote(dataDir, note.host);
    if (!full) continue;
    const chunk = full.text.slice(0, 1500);
    if (used + chunk.length > maxChars) break;
    parts.push(`[Dica salva para ${note.host} (não é regra, ajuda)]\n${chunk}`);
    used += chunk.length;
  }
  const index = `[Sites com dicas salvas: ${notes.map((n) => n.host).join(", ")}]`;
  if (used + index.length <= maxChars) parts.push(index);
  return parts.join("\n\n");
}
