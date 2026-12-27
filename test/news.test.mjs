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

import { extractPageMeta, enrichNewsItems, isGoogleNewsArticleUrl, resolveGoogleNewsLink } from "../lib/news.mjs";

const fakeFetch = (htmlByUrl) => {
  return async (url, opts) => {
    const u = typeof url === "string" ? url : (url && url.href ? url.href : String(url));
    if (u.includes("/_/DotsSplashUi/data/batchexecute")) {
      const inner = JSON.stringify(["garturlres", "https://publisher.com/article/"]);
      const body = JSON.stringify([["wrb.fr", "Fbv4je", inner, 1], null, null, null, ""]);
      const enc = new TextEncoder();
      return { ok: true, status: 200, text: async () => body, arrayBuffer: async () => enc.encode(body), headers: { get: () => null } };
    }
    const body = htmlByUrl[u] || "";
    return {
      ok: true,
      status: 200,
      url: u,
      text: async () => String(body),
      arrayBuffer: async () => {
        const enc = new TextEncoder();
        return enc.encode(String(body));
      },
      headers: { get: () => null }
    };
  };
};

test("extractPageMeta pega og:title, og:image e primeiro paragrafo", () => {
  const html = '<title>Titulo Pagina</title><meta property="og:image" content="https://site.com/img.jpg"><meta name="description" content="descricao longa da pagina"><p>Primeiro paragrafo com mais de sessenta caracteres aqui.</p>';
  const m = extractPageMeta(html, "https://site.com/p");
  assert.equal(m.title, "Titulo Pagina");
  assert.equal(m.image, "https://site.com/img.jpg");
  assert.ok(m.description.includes("descricao longa"));
});

test("isGoogleNewsArticleUrl reconhece so artigos do Google News", () => {
  assert.equal(isGoogleNewsArticleUrl("https://news.google.com/rss/articles/ABC123"), true);
  assert.equal(isGoogleNewsArticleUrl("https://news.google.com/rss/search?q=x"), false);
  assert.equal(isGoogleNewsArticleUrl("https://example.com/noticia"), false);
});

test("resolveGoogleNewsLink decodifica via batchexecute", async () => {
  const fetchImpl = fakeFetch({ "https://news.google.com/rss/articles/ABC123": '<html>data-n-a-sg="sg" data-n-a-ts="123" data-n-a-id="ABC123"></html>' });
  const resolved = await resolveGoogleNewsLink("https://news.google.com/rss/articles/ABC123", { fetchImpl });
  assert.equal(resolved, "https://publisher.com/article/");
});

test("enrichNewsItems resolve link do Google News e adiciona imagem/resumo", async () => {
  const fetchImpl = fakeFetch({
    "https://news.google.com/rss/articles/ABC123": '<html>data-n-a-sg="sg" data-n-a-ts="123" data-n-a-id="ABC123"></html>',
    "https://publisher.com/article/": '<html><title>T</title><meta property="og:image" content="https://pub.com/im.jpg"><meta name="description" content="resumo da notícia completa aqui."><p>conteudo extra com mais de sessenta caracteres.</p></html>'
  });
  const items = [{ id: "n1", title: "Título", url: "https://news.google.com/rss/articles/ABC123", summary: "" }];
  const out = await enrichNewsItems(items, { fetchImpl, deadlineMs: 10000 });
  assert.equal(out[0].url, "https://publisher.com/article/");
  assert.equal(out[0].link, "https://publisher.com/article/");
  assert.equal(out[0].image, "https://pub.com/im.jpg");
  assert.ok(out[0].summary.includes("resumo da notícia"));
});
