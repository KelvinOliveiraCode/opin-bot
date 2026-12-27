// Policy de sync de cookies extraída do Rakazo Browser Sync (apps/chrome do
// rakazo). O rakazo sincroniza sessões sign-in do Chrome real para o space com
// site-policy, tetos de lote, limite por site e dedup por hash.
//
// Aqui fica a camada de política reutilizável do OPIN BOT: validar hosts (bloqueando
// loopback e privados, como já faz a pesquisa e o navegador), aplicar allowlist,
// tetos de sites/bytes e dedup por hash. A leitura real dos cookies do Chrome
// exigiria SQLite + DPAPI e fica como ponto de integração futuro; o que viaja é
// este contrato fechado.
//
// Tetos alinhados ao rakazo: 15 sites por lote, 1,5 MB por lote, 580 KiB por site.

import crypto from "node:crypto";
import { isPrivateHostname } from "./sandbox.mjs";

export const MAX_SYNC_SITES = 15;
export const MAX_BATCH_BYTES = 1_500_000;
export const MAX_SITE_BYTES = 580 * 1024;
const MAX_HOST_LENGTH = 255;

// Normaliza e valida um host para sync. Bloqueia loopback e hosts privados (mesmo
// bloqueio da pesquisa/navegador) e hosts malformados ou longos demais.
export function normalizeSyncHost(raw) {
  if (typeof raw !== "string") return null;
  let host = raw.trim().toLowerCase();
  if (!host || host.length > MAX_HOST_LENGTH) return null;
  host = host.replace(/\.$/, "");
  if (!/^[a-z0-9.-]+$/.test(host)) return null;
  if (host.includes("..")) return null;
  if (host.startsWith(".") || host.startsWith("-")) return null;
  if (isPrivateHostname(host)) return null;
  return host;
}

// Hash estável de um cookie para deduplicação entre lotes.
export function hashCookie(cookie) {
  const payload = JSON.stringify({
    name: cookie && cookie.name,
    domain: cookie && cookie.domain,
    path: cookie && cookie.path,
    value: cookie && cookie.value
  });
  return crypto.createHash("sha256").update(payload).digest("hex").slice(0, 32);
}

// Valida um lote de sync de cookies. Devolve { ok, error } ou
// { ok, sites, bytes, hashes }. Aplica allowlist opcional, teto de sites, teto de
// bytes por site e do lote, e deduplica cookies por hash.
export function validateCookieSyncBatch(batch, { allowlist = [] } = {}) {
  if (!Array.isArray(batch)) return { ok: false, error: "lote deve ser uma lista" };
  if (batch.length > MAX_SYNC_SITES) return { ok: false, error: `no máximo ${MAX_SYNC_SITES} sites por lote` };

  const allowed =
    Array.isArray(allowlist) && allowlist.length
      ? allowlist.map((item) => String(item || "").trim().toLowerCase()).filter(Boolean)
      : null;

  const sites = [];
  const hashes = [];
  const seen = new Set();
  let totalBytes = 0;

  for (const entry of batch) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      return { ok: false, error: "entrada de site inválida" };
    }
    const host = normalizeSyncHost(entry.host);
    if (!host) return { ok: false, error: "host inválido, privado ou loopback" };
    if (allowed && !allowed.some((item) => host === item || host.endsWith("." + item))) {
      return { ok: false, error: `site fora da allowlist: ${host}` };
    }

    const cookies = Array.isArray(entry.cookies) ? entry.cookies : [];
    let siteBytes = 0;
    const siteHashes = [];
    for (const cookie of cookies) {
      if (!cookie || typeof cookie !== "object" || Array.isArray(cookie)) {
        return { ok: false, error: "cookie inválido" };
      }
      const hash = hashCookie(cookie);
      if (seen.has(hash)) continue; // dedup entre sites e dentro do site
      seen.add(hash);
      const size = Buffer.byteLength(JSON.stringify(cookie), "utf8");
      siteBytes += size;
      totalBytes += size;
      siteHashes.push(hash);
      if (siteBytes > MAX_SITE_BYTES) return { ok: false, error: `site ${host} excede o teto por site` };
      if (totalBytes > MAX_BATCH_BYTES) return { ok: false, error: "lote excede o teto total de bytes" };
    }
    sites.push({ host, cookieCount: siteHashes.length, hashes: siteHashes });
    hashes.push(...siteHashes);
  }

  return { ok: true, sites, bytes: totalBytes, hashes };
}