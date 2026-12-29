// Parser Markdown do chat: cobre blocos comuns e garante que HTML vindo do
// modelo nao passa cru, so as marcas que o parser monta.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

// public/ esta sob "type": "module", entao o arquivo e um script de browser:
// carrego o fonte e executo com module/exports proprios para testar o parser.
const here = path.dirname(fileURLToPath(import.meta.url));
const source = fs.readFileSync(path.join(here, "..", "public", "markdown.js"), "utf8");
const sandbox = { exports: {} };
new Function("module", "exports", "globalThis", source)(sandbox, sandbox.exports, {});
const md = sandbox.exports;
assert.equal(typeof md.markdownToHtml, "function");

test("markdown vira titulos, listas, tabelas e codigo", () => {
  const html = md.markdownToHtml(
    [
      "## Passos",
      "",
      "- primeiro",
      "- segundo",
      "",
      "1. um",
      "2. dois",
      "",
      "| Nome | Valor |",
      "| --- | --- |",
      "| a | 1 |",
      "",
      "~~antigo~~ **forte** `codigo`"
    ].join("\n")
  );
  assert.match(html, /<h3>Passos<\/h3>/);
  assert.match(html, /<ul class="md-list"><li>primeiro<\/li><li>segundo<\/li><\/ul>/);
  assert.match(html, /<ol class="md-list"><li>um<\/li><li>dois<\/li><\/ol>/);
  assert.match(html, /<table class="md-table">/);
  assert.match(html, /<th>Nome<\/th>/);
  assert.match(html, /<td>a<\/td>/);
  assert.match(html, /<del>antigo<\/del>/);
  assert.match(html, /<strong>forte<\/strong>/);
  assert.match(html, /<code>codigo<\/code>/);
});

test("bloco de codigo preserva o texto e escapa HTML", () => {
  const html = md.markdownToHtml(["```js", "const a = 1 < 2;", "```"].join("\n"));
  assert.match(html, /<pre class="md-code"><code class="lang-js">/);
  assert.match(html, /1 &lt; 2/);
});

test("mermaid vira placeholder com o codigo URI-encoded", () => {
  const html = md.markdownToHtml(["```mermaid", "graph TD", "A --> B", "```"].join("\n"));
  const match = /data-src="([^"]+)"/.exec(html);
  assert.ok(match, "deveria ter data-src");
  assert.equal(decodeURIComponent(match[1]), "graph TD\nA --> B");
  assert.match(html, /class="mermaid-box"/);
});

test("HTML do modelo nao passa cru", () => {
  const html = md.markdownToHtml('<img src=x onerror="alert(1)"> <script>alert(2)</script>');
  assert.doesNotMatch(html, /<img/);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /&lt;img/);
});
