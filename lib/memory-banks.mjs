import fs from "node:fs";
import path from "node:path";

// Caminho de banco de memória: relativo, sem travessia, dentro da pasta de dados do OPIN BOT.
// O rótulo interno do arquivo (por exemplo "derived: trusted") não é fonte de confiança:
// a atribuição de fonte é sempre o caminho do próprio arquivo, e o conteúdo entra como dado bruto.
export function cleanBankPath(input) {
  const raw = String(input || "").trim().replace(/\\/g, "/");
  if (!raw || raw.length > 260 || raw.startsWith("/") || /^[A-Za-z]:/.test(raw)) return "";
  const parts = [];
  for (const segment of raw.split("/")) {
    if (!segment || segment === ".") continue;
    if (segment === "..") return "";
    if (/[<>:"|?*\x00-\x1f]/.test(segment) || /[. ]$/.test(segment)) return "";
    parts.push(segment.slice(0, 200));
  }
  if (!parts.length) return "";
  return parts.join("/");
}

export function resolveBankPath(dataDir, bankPath) {
  const clean = cleanBankPath(bankPath);
  if (!clean) return null;
  const resolved = path.resolve(dataDir, clean);
  const base = path.resolve(dataDir);
  if (resolved !== base && !resolved.startsWith(base + path.sep)) return null;
  return resolved;
}

export function readBankFile(filePath) {
  const content = fs.readFileSync(filePath, "utf8");
  return { content, bytes: Buffer.byteLength(content, "utf8") };
}
