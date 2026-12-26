import test from "node:test";
import assert from "node:assert/strict";

import {
  HARD_SANDBOX,
  effectiveSandbox,
  isPrivateHostname,
  assertSafeUrl,
  normalizeSafeUrl,
  safeFetchText,
} from "../lib/sandbox.mjs";
import { buildResearchDigest, runResearch } from "../lib/research.mjs";

const bytesOf = (text) => Buffer.byteLength(text, "utf8");

function pad2(value) {
  return String(value).padStart(2, "0");
}

function localStamp(date) {
  return (
    pad2(date.getDate()) +
    "/" +
    pad2(date.getMonth() + 1) +
    "/" +
    date.getFullYear() +
    " " +
    pad2(date.getHours()) +
    ":" +
    pad2(date.getMinutes())
  );
}

function expectUnsafe(input, options) {
  assert.throws(
    () => assertSafeUrl(input, options),
    (err) => {
      assert.ok(err instanceof Error);
      assert.equal(err.code, "EUNSAFE");
      assert.equal(typeof err.message, "string");
      assert.ok(err.message.length > 0);
      return true;
    },
    "deveria rejeitar " + String(input),
  );
}

test("HARD_SANDBOX e effectiveSandbox aplicam o teto duro e os limites", () => {
  assert.deepEqual(HARD_SANDBOX, {
    tools: false,
    browser: false,
    fileWrite: "memory-only",
    allowPrivateHosts: false,
  });
  const expected = {
    researchEnabled: true,
    maxFetchBytes: 200000,
    timeoutMs: 8000,
    allowPrivateHosts: false,
    tools: false,
    browser: false,
    fileWrite: "memory-only",
  };
  assert.deepEqual(effectiveSandbox(), expected);
  assert.deepEqual(effectiveSandbox({}), expected);
  assert.deepEqual(effectiveSandbox(null), expected);

  const hardened = effectiveSandbox({
    researchEnabled: false,
    maxFetchBytes: 10,
    timeoutMs: 1,
    allowPrivateHosts: true,
    tools: true,
    browser: true,
    fileWrite: "disk",
  });
  assert.equal(hardened.researchEnabled, false);
  assert.equal(hardened.maxFetchBytes, 1000);
  assert.equal(hardened.timeoutMs, 1000);
  assert.equal(hardened.allowPrivateHosts, false);
  assert.equal(hardened.tools, false);
  assert.equal(hardened.browser, false);
  assert.equal(hardened.fileWrite, "memory-only");

  const capped = effectiveSandbox({ maxFetchBytes: 9000000, timeoutMs: 99000 });
  assert.equal(capped.maxFetchBytes, 2000000);
  assert.equal(capped.timeoutMs, 30000);

  const fraction = effectiveSandbox({ maxFetchBytes: 5432.9, timeoutMs: 2500.7 });
  assert.equal(fraction.maxFetchBytes, 5432);
  assert.equal(fraction.timeoutMs, 2500);

  const invalid = effectiveSandbox({ maxFetchBytes: "muito", timeoutMs: Number.NaN });
  assert.equal(invalid.maxFetchBytes, 200000);
  assert.equal(invalid.timeoutMs, 8000);

  assert.equal(effectiveSandbox({ researchEnabled: 0 }).researchEnabled, true);
  assert.equal(effectiveSandbox({ researchEnabled: "false" }).researchEnabled, true);
});

test("isPrivateHostname reconhece nomes locais e faixas IPv4 privadas", () => {
  const privates = [
    "localhost",
    "sub.localhost",
    "printer.local",
    "db.internal",
    "router.home.arpa",
    "localhost.",
    "127.0.0.1",
    "127.255.255.254",
    "10.0.0.5",
    "10.255.255.255",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.0.1",
    "192.168.255.254",
    "169.254.169.254",
    "0.0.0.0",
    "0.1.2.3",
    "100.64.0.1",
    "100.127.255.255",
    "224.0.0.1",
    "239.255.255.255",
    "240.0.0.1",
    "255.255.255.255",
    "",
    "   ",
    null,
    undefined,
  ];
  for (const host of privates) {
    assert.equal(isPrivateHostname(host), true, "deveria ser privado: " + String(host));
  }

  const publics = [
    "example.com",
    "www.example.com",
    "8.8.8.8",
    "1.1.1.1",
    "172.15.255.255",
    "172.32.0.1",
    "100.63.255.255",
    "100.128.0.0",
    "11.0.0.1",
    "192.169.0.1",
    "169.253.0.1",
    "localhost.com",
    "mylocal",
    "notinternal.com",
    "2001:4860:4860::8888",
    "::ffff:8.8.8.8",
  ];
  for (const host of publics) {
    assert.equal(isPrivateHostname(host), false, "deveria ser público: " + host);
  }
});

test("isPrivateHostname cobre formulários numéricos alternativos de IPv4", () => {
  const privates = [
    "2130706433",
    "0x7f000001",
    "0x7F000001",
    "0177.0.0.1",
    "017700000001",
    "127.1",
    "127.0.1",
    "0x7f.0.0.1",
    "127.0.0.01",
    "10.1",
    "0xa9fea9fe",
    "3232235777",
    "0xc0a80101",
    "192.168.257",
    "0",
    "0x0",
  ];
  for (const host of privates) {
    assert.equal(isPrivateHostname(host), true, "deveria ser privado: " + host);
  }
  const publics = ["0x08080808", "8.8.8.8", "134744072", "0x5db8d822"];
  for (const host of publics) {
    assert.equal(isPrivateHostname(host), false, "deveria ser público: " + host);
  }
});

test("isPrivateHostname cobre IPv6 local, único e mapeado", () => {
  const privates = [
    "::1",
    "0:0:0:0:0:0:0:1",
    "[::1]",
    "0000:0000:0000:0000:0000:0000:0000:0001",
    "fc00::1",
    "fd12:3456:789a::1",
    "fe80::1",
    "febf::1",
    "::ffff:127.0.0.1",
    "::ffff:10.0.0.5",
    "::ffff:192.168.1.1",
    "::ffff:169.254.169.254",
    "::ffff:7f00:1",
    "[::ffff:10.0.0.5]",
    "::",
  ];
  for (const host of privates) {
    assert.equal(isPrivateHostname(host), true, "deveria ser privado: " + host);
  }
  const publics = ["2001:db8::1", "fec0::1", "::ffff:8.8.8.8", "2606:4700:4700::1111"];
  for (const host of publics) {
    assert.equal(isPrivateHostname(host), false, "deveria ser público: " + host);
  }
});

test("assertSafeUrl aceita URL pública com query e remove o hash", () => {
  const url = assertSafeUrl("https://example.com/a?b=1#parte");
  assert.ok(url instanceof URL);
  assert.equal(url.href, "https://example.com/a?b=1");
  assert.equal(url.hash, "");
  assert.equal(url.search, "?b=1");

  assert.equal(assertSafeUrl("http://example.com/x").href, "http://example.com/x");
  assert.equal(assertSafeUrl("  https://example.com/a?b=1  ").href, "https://example.com/a?b=1");
  assert.equal(assertSafeUrl(new URL("https://example.com/a?b=1#x")).href, "https://example.com/a?b=1");

  const local = assertSafeUrl("http://127.0.0.1:8080/x?y=1", { allowPrivateHosts: true });
  assert.equal(local.href, "http://127.0.0.1:8080/x?y=1");
});

test("assertSafeUrl rejeita entradas inseguras com código EUNSAFE", () => {
  const unsafe = [
    "",
    "   ",
    "nao e url",
    "javascript:alert(1)",
    "file:///c:/windows/win.ini",
    "ftp://example.com/arquivo",
    "data:text/html,oi",
    "http://127.0.0.1/",
    "http://localhost/",
    "http://localhost:3000/",
    "http://10.0.0.5/",
    "http://172.16.0.1/",
    "http://192.168.1.1/",
    "http://169.254.169.254/latest/meta-data/",
    "http://[::1]/",
    "http://[::1]:8080/",
    "http://0x7f000001/",
    "http://2130706433/",
    "http://0177.0.0.1/",
    "http://printer.local/",
    "http://servico.internal/",
    "https://user:senha@example.com/",
    "https://user@example.com/",
    "https://:senha@example.com/",
    null,
    undefined,
    123,
    {},
  ];
  for (const input of unsafe) expectUnsafe(input);

  const err = (() => {
    try {
      assertSafeUrl("http://127.0.0.1/");
    } catch (caught) {
      return caught;
    }
    return null;
  })();
  assert.ok(err && err.message.includes("Host privado"));
});

test("normalizeSafeUrl devolve string segura ou null", () => {
  assert.equal(normalizeSafeUrl("https://example.com/a?b=1#x"), "https://example.com/a?b=1");
  assert.equal(normalizeSafeUrl("http://example.com/x"), "http://example.com/x");
  assert.equal(normalizeSafeUrl("javascript:alert(1)"), null);
  assert.equal(normalizeSafeUrl("http://127.0.0.1/"), null);
  assert.equal(normalizeSafeUrl("http://127.0.0.1/x", { allowPrivateHosts: true }), "http://127.0.0.1/x");
  assert.equal(normalizeSafeUrl(""), null);
  assert.equal(normalizeSafeUrl(null), null);
});

test("safeFetchText bloqueia URL insegura sem chamar fetchImpl", async () => {
  const unsafe = [
    "javascript:alert(1)",
    "file:///c:/windows/win.ini",
    "ftp://example.com/x",
    "http://127.0.0.1/",
    "http://localhost:3000/",
    "http://10.0.0.5/",
    "http://169.254.169.254/latest/meta-data/",
    "http://[::1]/",
    "https://user:senha@example.com/",
    "",
    "   ",
    "nao e url",
  ];
  for (const input of unsafe) {
    let calls = 0;
    const result = await safeFetchText(input, {
      fetchImpl: async () => {
        calls += 1;
        return new Response("nao deveria", { status: 200 });
      },
    });
    assert.equal(calls, 0, "fetchImpl nao podia ser chamado para " + input);
    assert.equal(result.ok, false);
    assert.equal(result.status, 0);
    assert.equal(result.text, "");
    assert.equal(result.bytes, 0);
    assert.equal(result.truncated, false);
    assert.equal(typeof result.error, "string");
    assert.ok(result.error.length > 0);
    assert.deepEqual(Object.keys(result).sort(), [
      "bytes",
      "error",
      "ok",
      "status",
      "text",
      "truncated",
      "url",
    ]);
  }

  const nullFetch = await safeFetchText("https://example.com/a", { fetchImpl: null });
  assert.equal(nullFetch.ok, false);
  assert.equal(nullFetch.text, "");
});

test("safeFetchText busca URL pública, envia cabeçalhos e mede bytes", async () => {
  const body = "Olá, mundo! <html>ok</html>";
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return new Response(body, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
  };
  const result = await safeFetchText("  https://example.com/pagina?x=1#topo  ", { fetchImpl });
  assert.equal(result.ok, true);
  assert.equal(result.status, 200);
  assert.equal(result.url, "https://example.com/pagina?x=1");
  assert.equal(result.text, body);
  assert.equal(result.bytes, bytesOf(body));
  assert.equal(result.truncated, false);
  assert.equal(result.error, null);

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://example.com/pagina?x=1");
  assert.equal(calls[0].init.method, "GET");
  assert.equal(calls[0].init.redirect, "manual");
  assert.ok(calls[0].init.signal instanceof AbortSignal);
  const headers = calls[0].init.headers;
  assert.match(headers["User-Agent"], /Mozilla\/5\.0/);
  assert.match(headers["User-Agent"], /Chrome\/131/);
  for (const token of ["rss", "xml", "html", "text"]) {
    assert.ok(headers.Accept.includes(token), "Accept deveria citar " + token);
  }

  const custom = await safeFetchText("https://example.com/a", {
    fetchImpl,
    userAgent: "OpinBot/1.0",
  });
  assert.equal(custom.ok, true);
  assert.equal(calls[1].init.headers["User-Agent"], "OpinBot/1.0");
});

test("safeFetchText trunca corpo grande em maxBytes e marca truncated", async () => {
  const large = "a".repeat(10000);
  const truncated = await safeFetchText("https://example.com/grande", {
    fetchImpl: async () => new Response(large, { status: 200 }),
    maxBytes: 1000,
  });
  assert.equal(truncated.ok, true);
  assert.equal(truncated.bytes, 1000);
  assert.equal(truncated.text, "a".repeat(1000));
  assert.equal(truncated.truncated, true);
  assert.equal(truncated.error, null);

  const exact = await safeFetchText("https://example.com/exato", {
    fetchImpl: async () => new Response("b".repeat(1000), { status: 200 }),
    maxBytes: 1000,
  });
  assert.equal(exact.ok, true);
  assert.equal(exact.bytes, 1000);
  assert.equal(exact.text.length, 1000);
  assert.equal(exact.truncated, false);

  const small = await safeFetchText("https://example.com/pequeno", {
    fetchImpl: async () => new Response("curto", { status: 200 }),
    maxBytes: 1000,
  });
  assert.equal(small.ok, true);
  assert.equal(small.bytes, 5);
  assert.equal(small.text, "curto");
  assert.equal(small.truncated, false);
});

test("safeFetchText devolve erro em HTTP 404 e em falha de rede", async () => {
  const notFound = await safeFetchText("https://example.com/naoexiste", {
    fetchImpl: async () => new Response("nao encontrado", { status: 404 }),
  });
  assert.equal(notFound.ok, false);
  assert.equal(notFound.status, 404);
  assert.equal(notFound.url, "https://example.com/naoexiste");
  assert.equal(notFound.text, "");
  assert.equal(notFound.bytes, 0);
  assert.equal(notFound.truncated, false);
  assert.equal(notFound.error, "HTTP 404");

  const serverError = await safeFetchText("https://example.com/quebrado", {
    fetchImpl: async () => new Response("erro", { status: 503 }),
  });
  assert.equal(serverError.ok, false);
  assert.equal(serverError.status, 503);
  assert.equal(serverError.error, "HTTP 503");

  const network = await safeFetchText("https://example.com/rede", {
    fetchImpl: async () => {
      throw new Error("conexão recusada");
    },
  });
  assert.equal(network.ok, false);
  assert.equal(network.status, 0);
  assert.equal(network.url, "https://example.com/rede");
  assert.equal(network.text, "");
  assert.equal(network.bytes, 0);
  assert.equal(network.truncated, false);
  assert.equal(network.error, "conexão recusada");
});

test("safeFetchText segue redirecionamentos relativos e absolutos validando cada destino", async () => {
  const seen = [];
  const fetchImpl = async (url) => {
    seen.push(url);
    if (url === "https://example.com/a") {
      return new Response(null, { status: 301, headers: { location: "https://cdn.example.com/b?x=1" } });
    }
    if (url === "https://cdn.example.com/b?x=1") {
      return new Response(null, { status: 302, headers: { location: "../c" } });
    }
    if (url === "https://cdn.example.com/c") {
      return new Response("corpo final", { status: 200 });
    }
    return new Response("destino inesperado", { status: 500 });
  };
  const result = await safeFetchText("https://example.com/a", { fetchImpl });
  assert.equal(result.ok, true);
  assert.equal(result.status, 200);
  assert.equal(result.url, "https://cdn.example.com/c");
  assert.equal(result.text, "corpo final");
  assert.equal(result.bytes, bytesOf("corpo final"));
  assert.equal(result.truncated, false);
  assert.equal(result.error, null);
  assert.deepEqual(seen, [
    "https://example.com/a",
    "https://cdn.example.com/b?x=1",
    "https://cdn.example.com/c",
  ]);
});

test("safeFetchText bloqueia redirecionamento para host privado ou com credenciais sem chamar o destino", async () => {
  const targets = [
    "http://127.0.0.1/admin",
    "http://169.254.169.254/latest/meta-data/",
    "http://localhost:8080/x",
    "http://[::1]/",
    "http://0x7f000001/",
    "https://user:senha@example.com/x",
    "file:///c:/windows/win.ini",
    "javascript:alert(1)",
  ];
  for (const target of targets) {
    const seen = [];
    const fetchImpl = async (url) => {
      seen.push(url);
      if (seen.length === 1) return new Response(null, { status: 302, headers: { location: target } });
      return new Response("nao deveria", { status: 200 });
    };
    const result = await safeFetchText("https://example.com/inicio", { fetchImpl });
    assert.equal(result.ok, false, "deveria bloquear " + target);
    assert.deepEqual(seen, ["https://example.com/inicio"], "so a origem deveria ser buscada para " + target);
    assert.equal(result.text, "");
    assert.equal(result.bytes, 0);
    assert.equal(result.truncated, false);
    assert.equal(typeof result.error, "string");
    assert.ok(result.error.length > 0);
  }

  const missingSeen = [];
  const missingLocation = await safeFetchText("https://example.com/semdestino", {
    fetchImpl: async (url) => {
      missingSeen.push(url);
      return new Response(null, { status: 302 });
    },
  });
  assert.equal(missingLocation.ok, false);
  assert.equal(missingLocation.status, 302);
  assert.equal(missingSeen.length, 1);
  assert.ok(missingLocation.error.length > 0);

  const loopSeen = [];
  const loop = await safeFetchText("https://example.com/loop", {
    maxRedirects: 2,
    fetchImpl: async (url) => {
      loopSeen.push(url);
      return new Response(null, { status: 307, headers: { location: "/proximo" } });
    },
  });
  assert.equal(loop.ok, false);
  assert.equal(loopSeen.length, 3);
  assert.equal(loop.error, "Excesso de redirecionamentos");
});

test("safeFetchText respeita timeout via AbortController", async () => {
  const rejecting = await safeFetchText("https://example.com/lento", {
    timeoutMs: 30,
    fetchImpl: (url, init) =>
      new Promise((resolve, reject) => {
        init.signal.addEventListener("abort", () => {
          const err = new Error("aborted");
          err.name = "AbortError";
          reject(err);
        });
      }),
  });
  assert.equal(rejecting.ok, false);
  assert.equal(rejecting.status, 0);
  assert.equal(rejecting.url, "https://example.com/lento");
  assert.equal(rejecting.text, "");
  assert.equal(rejecting.bytes, 0);
  assert.equal(rejecting.truncated, false);
  assert.equal(rejecting.error, "Tempo esgotado");

  const resolving = await safeFetchText("https://example.com/lento", {
    timeoutMs: 20,
    fetchImpl: (url, init) =>
      new Promise((resolve) => {
        init.signal.addEventListener("abort", () => resolve(new Response("tarde", { status: 200 })));
      }),
  });
  assert.equal(resolving.ok, false);
  assert.equal(resolving.error, "Tempo esgotado");
  assert.equal(resolving.text, "");
  assert.equal(resolving.bytes, 0);
});

const FAKE_PAGE_HTML =
  '<html><head><style>body{color:red}</style><script>alert("nao")</script></head>' +
  "<body><h1>Manchete &amp; detalhes</h1>" +
  "<p>Texto &lt;bom&gt; &quot;citado&quot; &#39;fim&#39;&nbsp;aqui.</p></body></html>";

test("runResearch monta digest, preserva fontes e busca apenas os primeiros maxPages", async () => {
  const collectorCalls = [];
  const fetchCalls = [];
  const longTitle = "T".repeat(250);
  const longSource = "F".repeat(100);
  const longSummary = "S".repeat(400);

  const collector = async (args) => {
    collectorCalls.push(args);
    return {
      queries: ["ia brasil", 42, ""],
      sources: [
        { name: "Fonte A", url: "https://fontea.example.com/rss" },
        { name: "Sem Url" },
        null,
        { name: "Fonte B", url: "https://fonteb.example.com/feed" },
      ],
      items: [
        {
          title: "Item privado",
          url: "http://127.0.0.1/segredo",
          source: "Fonte A",
          summary: "Resumo do privado",
        },
        {
          title: longTitle,
          url: "https://news.example.com/a#topo",
          source: longSource,
          summary: longSummary,
          publishedAt: "2026-12-26T10:00:00.000Z",
        },
        { title: "Item público B", url: "https://news.example.com/b", source: "Fonte B" },
        { title: "Item sem http", url: "ftp://news.example.com/c" },
        { title: "Item javascript", url: "javascript:alert(1)" },
        { title: "   ", url: "https://news.example.com/vazio" },
        { title: 123, url: "https://news.example.com/numero" },
        null,
        { title: "Item relativo", url: "/relativo" },
      ],
    };
  };
  const fetchImpl = async (url) => {
    fetchCalls.push(url);
    return new Response(FAKE_PAGE_HTML, { status: 200, headers: { "content-type": "text/html" } });
  };

  const result = await runResearch({ query: "  inteligência artificial no Brasil  ", collector, fetchImpl });

  assert.equal(collectorCalls.length, 1);
  assert.deepEqual(collectorCalls[0], {
    prompt: "inteligência artificial no Brasil",
    interests: "",
    limit: 10,
  });
  assert.equal(result.query, "inteligência artificial no Brasil");
  assert.equal(result.title, "Pesquisa: inteligência artificial no Brasil");
  assert.deepEqual(result.queries, ["ia brasil"]);
  assert.deepEqual(result.sources, [
    { name: "Fonte A", url: "https://fontea.example.com/rss" },
    { name: "Fonte B", url: "https://fonteb.example.com/feed" },
  ]);

  assert.equal(result.items.length, 3);
  assert.deepEqual(result.items[0], {
    title: "Item privado",
    url: "http://127.0.0.1/segredo",
    source: "Fonte A",
    summary: "Resumo do privado",
  });
  assert.equal(result.items[1].title, "T".repeat(200));
  assert.equal(result.items[1].url, "https://news.example.com/a");
  assert.equal(result.items[1].source, "F".repeat(80));
  assert.equal(result.items[1].summary, "S".repeat(320));
  assert.equal(result.items[1].publishedAt, "2026-12-26T10:00:00.000Z");
  assert.equal(result.items[2].url, "https://news.example.com/b");

  assert.deepEqual(fetchCalls, ["https://news.example.com/a"]);
  assert.equal(result.pages.length, 2);
  assert.equal(result.pages[0].url, "http://127.0.0.1/segredo");
  assert.equal(result.pages[0].ok, false);
  assert.equal(result.pages[0].excerpt, "");
  assert.equal(typeof result.pages[0].error, "string");
  assert.ok(result.pages[0].error.length > 0);
  assert.equal(result.pages[1].url, "https://news.example.com/a");
  assert.equal(result.pages[1].ok, true);
  assert.equal(result.pages[1].error, null);
  assert.ok(result.pages[1].excerpt.includes("Manchete & detalhes"));
  assert.ok(result.pages[1].excerpt.includes("Texto <bom> \"citado\" 'fim' aqui."));
  assert.ok(!result.pages[1].excerpt.includes("nao"));
  assert.ok(!result.pages[1].excerpt.includes("color"));
  assert.ok(!result.pages[1].excerpt.includes("<h1"));
  assert.ok(!result.pages[1].excerpt.includes("<p"));

  assert.equal(result.lines[0], "Pesquisa: inteligência artificial no Brasil");
  assert.equal(result.lines[1], "Fontes consultadas: Fonte A, Fonte B");
  const stamp = localStamp(new Date(result.fetchedAt));
  assert.equal(result.lines[2], "Horário: " + stamp);
  assert.equal(result.lines[3], "1. Item privado (Fonte A)");
  assert.equal(result.lines[4], "   Resumo do privado");
  assert.equal(result.lines[5], "2. " + "T".repeat(200) + " (" + "F".repeat(80) + ")");
  assert.equal(result.lines[6], "   " + "S".repeat(200));
  assert.equal(result.lines[7], "3. Item público B (Fonte B)");
  assert.equal(result.lines[8], "Trecho de news.example.com: " + result.pages[1].excerpt);
  assert.equal(result.lines.length, 9);
  assert.equal(result.summary, result.lines.join("\n"));
  assert.equal(new Date(result.fetchedAt).toISOString(), result.fetchedAt);
});

test("runResearch limita itens, respeita maxPages zero e envia limit entre 3 e 30", async () => {
  const limits = [];
  const manyItems = Array.from({ length: 12 }, (_, index) => ({
    title: "Item " + (index + 1),
    url: "https://news.example.com/" + (index + 1),
  }));
  const collector = (args) => {
    limits.push(args.limit);
    return { items: manyItems, sources: [] };
  };
  let fetchCalls = 0;
  const fetchImpl = async () => {
    fetchCalls += 1;
    return new Response("ok", { status: 200 });
  };

  const four = await runResearch({ query: "teste", collector, fetchImpl, maxItems: 4, maxPages: 0 });
  assert.equal(four.items.length, 4);
  assert.deepEqual(
    four.items.map((item) => item.title),
    ["Item 1", "Item 2", "Item 3", "Item 4"],
  );
  assert.deepEqual(four.pages, []);
  assert.equal(fetchCalls, 0);

  const one = await runResearch({ query: "teste", collector, fetchImpl, maxItems: 1, maxPages: 0 });
  assert.equal(one.items.length, 1);

  await runResearch({ query: "teste", collector, fetchImpl, maxItems: 50, maxPages: 0 });
  await runResearch({ query: "teste", collector, fetchImpl, maxItems: 7, maxPages: 0 });
  assert.deepEqual(limits, [4, 3, 30, 7]);
});

test("runResearch com researchEnabled false ou fetchImpl ausente não busca páginas", async () => {
  let fetchCalls = 0;
  const fetchImpl = async () => {
    fetchCalls += 1;
    return new Response("ok", { status: 200 });
  };
  const collector = () => ({
    items: [
      { title: "A", url: "https://example.com/a" },
      { title: "B", url: "https://example.com/b" },
    ],
    sources: [],
  });

  const disabled = await runResearch({ query: "teste", collector, fetchImpl, sandbox: { researchEnabled: false } });
  assert.equal(fetchCalls, 0);
  assert.deepEqual(disabled.pages, []);
  assert.equal(disabled.items.length, 2);
  assert.ok(disabled.lines.includes("1. A"));
  assert.ok(disabled.lines.includes("2. B"));

  const noFetch = await runResearch({ query: "teste", collector, fetchImpl: null });
  assert.equal(fetchCalls, 0);
  assert.deepEqual(noFetch.pages, []);
});

test("runResearch segue com listas vazias quando o collector falta, falha ou devolve inválido", async () => {
  const collectors = [
    undefined,
    null,
    "nao e funcao",
    () => {
      throw new Error("coletor quebrou");
    },
    () => "texto",
    () => [1, 2],
    async () => undefined,
    async () => {
      throw new Error("falha assincrona");
    },
  ];
  for (const collector of collectors) {
    const result = await runResearch({ query: "assunto", collector, maxPages: 0 });
    assert.deepEqual(result.items, []);
    assert.deepEqual(result.sources, []);
    assert.deepEqual(result.queries, ["assunto"]);
    assert.deepEqual(result.pages, []);
    assert.equal(result.title, "Pesquisa: assunto");
    assert.deepEqual(result.lines, [
      "Pesquisa: assunto",
      "Sem fontes registradas",
      "Horário: " + localStamp(new Date(result.fetchedAt)),
      "Nenhum resultado encontrado.",
    ]);
  }
});

test("runResearch rejeita consulta vazia e nunca lança por falha de rede", async () => {
  for (const query of ["", "   ", "\n\t", undefined, null, 42, {}]) {
    await assert.rejects(
      runResearch({ query, collector: () => ({ items: [] }) }),
      (err) => err instanceof Error && err.message === "Consulta de pesquisa vazia",
    );
  }
  await assert.rejects(runResearch(), (err) => err instanceof Error && err.message === "Consulta de pesquisa vazia");

  const longQuery = "q".repeat(250);
  let promptSeen = "";
  const longResult = await runResearch({
    query: "  " + longQuery + "  ",
    collector: async (args) => {
      promptSeen = args.prompt;
      return { items: [], sources: [] };
    },
    maxPages: 0,
  });
  assert.equal(promptSeen, "q".repeat(200));
  assert.equal(longResult.query, "q".repeat(200));
  assert.equal(longResult.title, "Pesquisa: " + "q".repeat(200));
  assert.deepEqual(longResult.queries, ["q".repeat(200)]);
});

test("runResearch registra falhas de página com erro curto", async () => {
  const collector = () => ({
    items: [
      { title: "A", url: "https://example.com/a" },
      { title: "B", url: "https://example.com/b" },
      { title: "C", url: "https://example.com/c" },
    ],
    sources: [],
  });
  const fetchImpl = async (url) => {
    if (url.endsWith("/a")) throw new Error("rede fora do ar");
    if (url.endsWith("/b")) return new Response("sumiu", { status: 404 });
    return new Response("<p>Texto da página C</p>", { status: 200 });
  };
  const result = await runResearch({ query: "teste", collector, fetchImpl, maxPages: 3 });
  assert.equal(result.pages.length, 3);
  assert.equal(result.pages[0].ok, false);
  assert.equal(result.pages[0].excerpt, "");
  assert.equal(result.pages[0].error, "rede fora do ar");
  assert.equal(result.pages[1].ok, false);
  assert.equal(result.pages[1].excerpt, "");
  assert.equal(result.pages[1].error, "HTTP 404");
  assert.equal(result.pages[2].ok, true);
  assert.equal(result.pages[2].excerpt, "Texto da página C");
  assert.equal(result.pages[2].error, null);
  assert.ok(result.lines.includes("Trecho de example.com: Texto da página C"));
  assert.ok(!result.lines.some((line) => line.startsWith("Trecho de example.com: sumiu")));
});

test("runResearch aplica os limites do sandbox e corta o trecho em 400 chars", async () => {
  const collector = () => ({
    items: [{ title: "A", url: "https://example.com/a" }],
    sources: [],
  });
  const longHtml = "<p>" + "a".repeat(1500) + "FIM</p>";
  const result = await runResearch({
    query: "teste",
    collector,
    sandbox: { maxFetchBytes: 1000, timeoutMs: 1500 },
    fetchImpl: async () => new Response(longHtml, { status: 200 }),
  });
  assert.equal(result.pages.length, 1);
  assert.equal(result.pages[0].ok, true);
  assert.equal(result.pages[0].excerpt, "a".repeat(400));
  assert.ok(!result.pages[0].excerpt.includes("FIM"));

  const shortResult = await runResearch({
    query: "teste",
    collector,
    fetchImpl: async () => new Response("<p>" + "z".repeat(900) + "</p>", { status: 200 }),
  });
  assert.equal(shortResult.pages[0].excerpt.length, 400);
});

test("buildResearchDigest é determinístico e mantém summary igual a lines.join", () => {
  const input = {
    query: "  clima em São Paulo  ",
    items: [
      { title: "Chuva forte", source: "Folha", summary: "x".repeat(260) },
      { title: "Sem resumo" },
    ],
    sources: [
      { name: "Folha", url: "https://folha.example.com" },
      { name: "G1", url: "https://g1.example.com" },
    ],
    pages: [
      { url: "https://folha.example.com/materia", ok: true, excerpt: "Trecho limpo" },
      { url: "https://ruim.example.com/x", ok: false, excerpt: "ignorado" },
      { url: "https://vazio.example.com/x", ok: true, excerpt: "   " },
    ],
    fetchedAt: "2026-12-26T15:04:00.000Z",
  };
  const first = buildResearchDigest(input);
  const second = buildResearchDigest(input);
  assert.deepEqual(first, second);
  assert.equal(first.title, "Pesquisa: clima em São Paulo");
  assert.equal(first.lines[0], "Pesquisa: clima em São Paulo");
  assert.equal(first.lines[1], "Fontes consultadas: Folha, G1");
  assert.equal(first.lines[2], "Horário: " + localStamp(new Date(input.fetchedAt)));
  assert.equal(first.lines[3], "1. Chuva forte (Folha)");
  assert.equal(first.lines[4], "   " + "x".repeat(200));
  assert.equal(first.lines[5], "2. Sem resumo");
  assert.equal(first.lines[6], "Trecho de folha.example.com: Trecho limpo");
  assert.equal(first.lines.length, 7);
  assert.equal(first.summary, first.lines.join("\n"));
  assert.deepEqual(input.items[0].summary, "x".repeat(260));
});

test("buildResearchDigest trata listas vazias, fonte sem nome e fetchedAt inválido", () => {
  const digest = buildResearchDigest({ query: "nada", fetchedAt: "nao e data" });
  assert.equal(digest.title, "Pesquisa: nada");
  assert.deepEqual(digest.lines, [
    "Pesquisa: nada",
    "Sem fontes registradas",
    "Nenhum resultado encontrado.",
  ]);
  assert.equal(digest.summary, "Pesquisa: nada\nSem fontes registradas\nNenhum resultado encontrado.");

  const withoutNames = buildResearchDigest({
    query: "sem nomes",
    sources: [{ url: "https://a.example.com" }, { name: "   " }],
    fetchedAt: "2026-12-26T15:04:00.000Z",
  });
  assert.equal(withoutNames.lines[1], "Sem fontes registradas");

  const empty = buildResearchDigest();
  assert.equal(empty.title, "Pesquisa: ");
  assert.ok(!empty.lines.some((line) => line.startsWith("Horário:")));
  assert.ok(empty.lines.includes("Nenhum resultado encontrado."));
  assert.equal(empty.summary, empty.lines.join("\n"));
});

