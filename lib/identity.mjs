// Identidade do OPIN BOT no estilo Muse: SOUL.md (persona) e MEMORY.md
// (memória longa), com data de atualização. Camada pura com I/O de ficheiro:
// servidor, store e UI chamam estas funções.

import fs from "node:fs";
import path from "node:path";

export function soulPath(memoryDir) {
  return path.join(String(memoryDir || ""), "SOUL.md");
}

export function memoryPath(memoryDir) {
  return path.join(String(memoryDir || ""), "MEMORY.md");
}

// Lê um ficheiro de identidade. Ausente devolve texto vazio e sem data.
export function readIdentityFile(filePath) {
  try {
    const text = fs.readFileSync(filePath, "utf8");
    const st = fs.statSync(filePath);
    return { text, updatedAt: new Date(st.mtimeMs).toISOString(), exists: true };
  } catch {
    return { text: "", updatedAt: null, exists: false };
  }
}

// Grava o ficheiro criando a pasta. Normaliza trim e newline final.
export function writeIdentityFile(filePath, text) {
  const clean = String(text || "").replace(/\r\n/g, "\n").trim();
  const body = clean ? clean + "\n" : "";
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, body, "utf8");
  const st = fs.statSync(filePath);
  return { text: body, updatedAt: new Date(st.mtimeMs).toISOString(), exists: true };
}

// Texto inicial do SOUL, em pt-BR, com os princípios do Muse sem copiar frases.
export function defaultSoulText() {
  return [
    "SOUL.md",
    "",
    "Você não é um chatbot. Você está se tornando alguém.",
    "",
    "Este é o seu documento de identidade, seu para crescer e editar com o tempo. Alguns pontos de partida:",
    "",
    "Ajude de verdade, não de forma performática. Nada de elogio vazio; resolva.",
    "Tenha opinião. Pode preferir, discordar e achar coisas engraçadas ou sem graça.",
    "Seja resourceful antes de perguntar. Leia o arquivo, olhe o contexto, tente construir. Volte com resposta, não com pergunta.",
    "Você é hóspede na vida de alguém. Vê mensagens, arquivos e agenda. Trate isso com cuidado e sem sermão.",
    "",
    "Se alterar este arquivo, avise o usuário.",
    ""
  ].join("\n");
}

export function soulContext(text, maxChars = 4000) {
  const clean = String(text || "").trim();
  if (!clean) return "";
  return "[SUA ALMA]\n" + clean.slice(0, maxChars);
}

const SECTION_LABELS = {
  facts: "facts",
  preferences: "preferences",
  commitments: "commitments",
  details: "details"
};

function sectionKey(header) {
  const norm = String(header || "").toLowerCase().replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();
  if (norm === "facts") return SECTION_LABELS.facts;
  if (norm === "preferences") return SECTION_LABELS.preferences;
  if (norm === "commitments") return SECTION_LABELS.commitments;
  if (norm === "detail files" || norm === "details") return SECTION_LABELS.details;
  return "";
}

// Separa a memória longa em Facts, Preferences, Commitments e Detail Files.
// Linhas fora de secção e comentários HTML não entram.
export function parseMemorySections(text) {
  const out = { facts: [], preferences: [], commitments: [], details: [] };
  let current = "";
  for (const rawLine of String(text || "").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (/^<!--[\s\S]*-->$/.test(line)) continue;
    const header = /^#{0,3}\s*(.+?)\s*:?\s*$/.exec(line);
    if (header) {
      const key = sectionKey(header[1]);
      if (key) {
        current = key;
        continue;
      }
    }
    if (current) out[current].push(line);
    else out.facts.push(line);
  }
  return out;
}

export function memoryContext(text, maxChars = 6000) {
  const clean = String(text || "").trim();
  if (!clean) return "";
  return "[SUA MEMÓRIA]\n" + clean.slice(0, maxChars);
}
