// Amei nas notícias: toggle no estado, sem duplicar e sem virar salvamento.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { Store } from "../lib/store.mjs";

test("curateNewsItem alterna o Amei e guarda um registo unico", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "opin-like-"));
  try {
    const store = new Store(dir, path.join(dir, "mem"));
    store.setNews([
      { id: "not-1", title: "Notícia um", url: "https://example.com/1", source: "Exemplo" }
    ]);
    assert.equal(store.state.news.liked.length, 0);

    const on = store.curateNewsItem("not-1", "like");
    assert.equal(on.ok, true);
    assert.equal(on.liked, true);
    assert.equal(store.state.news.liked.length, 1);
    assert.equal(store.state.news.liked[0].title, "Notícia um");

    const off = store.curateNewsItem("not-1", "like");
    assert.equal(off.liked, false);
    assert.equal(store.state.news.liked.length, 0);

    assert.equal(store.curateNewsItem("nao-existe", "like"), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
