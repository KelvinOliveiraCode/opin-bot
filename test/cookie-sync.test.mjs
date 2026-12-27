// Testes da policy de sync de cookies extraída do Rakazo Browser Sync
// (lib/cookie-sync.mjs): site-policy, allowlist, tetos e dedup por hash.
import assert from "node:assert/strict";
import test from "node:test";
import {
  normalizeSyncHost,
  hashCookie,
  validateCookieSyncBatch,
  MAX_SYNC_SITES,
  MAX_SITE_BYTES
} from "../lib/cookie-sync.mjs";

test("normalizeSyncHost aceita público e bloqueia privado/loopback/malformado", () => {
  assert.equal(normalizeSyncHost("example.com"), "example.com");
  assert.equal(normalizeSyncHost("GitHub.com"), "github.com");
  assert.equal(normalizeSyncHost("localhost"), null);
  assert.equal(normalizeSyncHost("127.0.0.1"), null);
  assert.equal(normalizeSyncHost("192.168.1.10"), null);
  assert.equal(normalizeSyncHost("app.local"), null);
  assert.equal(normalizeSyncHost(""), null);
  assert.equal(normalizeSyncHost("host..duplo"), null);
  assert.equal(normalizeSyncHost(null), null);
});

test("hashCookie é estável e depende do conteúdo", () => {
  const a = { name: "session", domain: "example.com", path: "/", value: "abc" };
  const b = { name: "session", domain: "example.com", path: "/", value: "abc" };
  const c = { name: "session", domain: "example.com", path: "/", value: "xyz" };
  assert.equal(hashCookie(a), hashCookie(b));
  assert.notEqual(hashCookie(a), hashCookie(c));
});

test("validateCookieSyncBatch aplica allowlist, tetos e dedup", () => {
  const ok = validateCookieSyncBatch([
    { host: "example.com", cookies: [{ name: "a", domain: "example.com", path: "/", value: "1" }] }
  ]);
  assert.equal(ok.ok, true);
  assert.equal(ok.sites[0].host, "example.com");
  assert.equal(ok.sites[0].cookieCount, 1);

  const notAllowed = validateCookieSyncBatch([{ host: "outro.com", cookies: [] }], { allowlist: ["example.com"] });
  assert.equal(notAllowed.ok, false);

  const sub = validateCookieSyncBatch([{ host: "app.example.com", cookies: [] }], { allowlist: ["example.com"] });
  assert.equal(sub.ok, true);

  const many = Array.from({ length: MAX_SYNC_SITES + 1 }, (_, i) => ({ host: `site${i}.com`, cookies: [] }));
  assert.equal(validateCookieSyncBatch(many).ok, false);

  const big = { name: "big", domain: "example.com", path: "/", value: "x".repeat(MAX_SITE_BYTES + 10) };
  assert.equal(validateCookieSyncBatch([{ host: "example.com", cookies: [big] }]).ok, false);

  const dup = { name: "d", domain: "example.com", path: "/", value: "v" };
  const dedup = validateCookieSyncBatch([{ host: "example.com", cookies: [dup, dup, dup] }]);
  assert.equal(dedup.ok, true);
  assert.equal(dedup.sites[0].cookieCount, 1);
  assert.equal(dedup.hashes.length, 1);

  assert.equal(validateCookieSyncBatch([{ host: "localhost", cookies: [] }]).ok, false);
});