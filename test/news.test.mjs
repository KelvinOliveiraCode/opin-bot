import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

import { parseRss, collectNews, dedupeItems } from "../lib/news.mjs";

const FAKE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>Google News</title>
    <item>
      <title>Governo anuncia plano de IA &amp; tecnologia - Folha de S.Paulo</title>
      <link>https://news.google.com/rss/articles/AAA111</link>
      <pubDate>Mon, 22 Dec 2026 10:30:00 GMT</pubDate>
      <description><![CDATA[<p>O governo anunciou <b>novo plano</b> para IA &amp; dados.&nbsp;Mais detalhes.</p>]]></description>
      <source url="https://www.folha.uol.com.br">Folha de S.Paulo</source>
    </item>
    <item>
      <title>Startup brasileira levanta rodada &ndash; Valor Econ&#244;mico</title>
      <link>https://news.google.com/rss/articles/BBB222</link>
      <pubDate>Tue, 23 Dec 2026 08:00:00 GMT</pubDate>
      <description>Aporte de R$ 50 milh&#245;es em tecnologia.</description>
    </item>
  </channel>
</rss>`;

test("parseRss extrai campos, limpa entidades e calcula id sha1", () => {
  const items = parseRss(FAKE_XML);
  assert.equal(items.length, 2);

  const first = items.find((item) => item.url === "https://news.google.com/rss/articles/AAA111");
  assert.ok(first, "primeiro item presente");
  assert.equal(first.title, "Governo anuncia plano de IA & tecnologia");
  assert.equal(first.source, "Folha de S.Paulo");
  assert.equal(first.url, "https://news.google.com/rss/articles/AAA111");
  assert.equal(first.publishedAt, "2026-12-22T10:30:00.000Z");
  assert.equal(first.summary, "O governo anunciou novo plano para IA & dados. Mais detalhes.");
  assert.equal(first.id, createHash("sha1").update(first.url).digest("hex"));

  const second = items.find((item) => item.url === "https://news.google.com/rss/articles/BBB222");
  assert.ok(second, "segundo item presente");
  assert.equal(second.source, "Valor Econômico");
  assert.equal(second.publishedAt, "2026-12-23T08:00:00.000Z");
  assert.equal(second.summary, "Aporte de R$ 50 milhões em tecnologia.");

  // mais recente primeiro
  assert.equal(items[0].url, "https://news.google.com/rss/articles/BBB222");
});

test("parseRss descarta link que não seja http ou https", () => {
  const items = parseRss(
    `<rss><channel>
      <item><title>Ruim</title><link>javascript:alert(1)</link></item>
      <item><title>Bom</title><link>https://x.com/ok</link></item>
    </channel></rss>`,
  );
  assert.equal(items.length, 1);
  assert.equal(items[0].url, "https://x.com/ok");
});

test("dedupeItems remove títulos duplicados normalizados", () => {
  const base = { source: "X", publishedAt: "", summary: "" };
  const items = [
    { ...base, id: "a", title: "Notícia Importante!", url: "https://x.com/a" },
    { ...base, id: "b", title: "noticia importante", url: "https://x.com/b" },
    { ...base, id: "c", title: "Outra coisa", url: "https://x.com/c" },
  ];
  const result = dedupeItems(items);
  assert.equal(result.length, 2);
  assert.deepEqual(
    result.map((item) => item.id),
    ["a", "c"],
  );

  const dup = parseRss(
    `<rss><channel>
      <item><title>Mesmo Título - Fonte</title><link>https://x.com/1</link></item>
      <item><title>Mesmo Título - Fonte</title><link>https://x.com/2</link></item>
    </channel></rss>`,
  );
  assert.equal(dup.length, 2, "parseRss não deduplica por conta própria");
  assert.equal(dedupeItems(dup).length, 1);
});

test("collectNews busca notícias ao vivo", { timeout: 20000 }, async () => {
  const result = await collectNews({ prompt: "inteligência artificial", limit: 5 });

  assert.ok(Array.isArray(result.items), "items é array");
  assert.equal(typeof result.fetchedAt, "string");
  assert.ok(Array.isArray(result.queries) && result.queries.length > 0, "queries preenchidas");

  for (const item of result.items) {
    assert.equal(typeof item.id, "string");
    assert.equal(typeof item.title, "string");
    assert.ok(item.title.length > 0, "title não vazio");
    assert.match(item.url, /^https?:\/\//, "url http(s)");
    assert.equal(typeof item.source, "string");
    assert.equal(typeof item.summary, "string");
    assert.ok(item.summary.length <= 320);
  }

  assert.ok(result.items.length <= 5, "respeita o limit");

  if (result.items.length === 0) {
    console.warn("Aviso: nenhum item retornado (rede indisponível ou bloqueada).");
  } else {
    for (const item of result.items) {
      assert.ok(item.summary.length <= 320);
    }
  }
});
