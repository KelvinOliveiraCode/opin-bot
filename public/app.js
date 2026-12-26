"use strict";

var state = null;
var models = null;
var modelsLoadedAt = 0;
var activeView = "conversa";
var activeConversationId = "main";
var activeSettings = "geral";
var modelFormDirty = false;
var pending = {};
var nearBottom = true;
var currentMode = "escuro";
var currentAccent = "azul";
var themeSignature = "";
var renderedThemeSig = "";
var chatRenderState = { convId: null, keys: [] };
var themeShiftTimer = null;

var lightQuery = window.matchMedia ? window.matchMedia("(prefers-color-scheme: light)") : null;

var MODES = [
  { id: "claro", label: "Claro" },
  { id: "escuro", label: "Escuro" },
  { id: "sistema", label: "Sistema" }
];

var ACCENTS = [
  { id: "azul", label: "Azul", color: "#2f6fe4" },
  { id: "roxo", label: "Roxo", color: "#6b4fd8" },
  { id: "violeta", label: "Violeta", color: "#8e4fd8" },
  { id: "rosa", label: "Rosa", color: "#c8447f" },
  { id: "laranja", label: "Laranja", color: "#c65f1f" },
  { id: "verde", label: "Verde", color: "#2e8f57" },
  { id: "oliva", label: "Oliva", color: "#7c7a2e" },
  { id: "branco", label: "Branco", color: "#9a9aa2" }
];

function el(tag, cls, text) {
  var node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}

function byId(id) {
  return document.getElementById(id);
}

function val(id) {
  var node = byId(id);
  return node ? node.value : "";
}

function setVal(id, value) {
  var node = byId(id);
  if (node && document.activeElement !== node) node.value = value == null ? "" : String(value);
}

function api(path, options) {
  return fetch(path, options).then(function (res) {
    var ct = res.headers.get("content-type") || "";
    var isJson = ct.indexOf("application/json") !== -1;
    if (!res.ok) {
      return (isJson ? res.json().catch(function () { return null; }) : Promise.resolve(null)).then(function (data) {
        var message = data && data.error ? data.error : "HTTP " + res.status;
        throw new Error(message);
      });
    }
    return isJson ? res.json() : null;
  });
}

function postJSON(path, body, method) {
  return api(path, {
    method: method || "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body || {})
  });
}

function formatDate(iso) {
  if (!iso) return "";
  var d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function setFeedback(node, text, isError, ms) {
  if (!node) return;
  if (node._fbTimer) clearTimeout(node._fbTimer);
  node.textContent = text || "";
  node.classList.toggle("error", !!isError);
  if (text) {
    node.classList.remove("show");
    void node.offsetWidth;
    node.classList.add("show");
    node._fbTimer = setTimeout(function () {
      if (node.textContent === text) {
        node.textContent = "";
        node.classList.remove("error");
        node.classList.remove("show");
      }
    }, ms || 4000);
  } else {
    node.classList.remove("show");
  }
}

function svgIcon(paths, size) {
  var ns = "http://www.w3.org/2000/svg";
  var svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.8");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  if (size) {
    svg.setAttribute("width", String(size));
    svg.setAttribute("height", String(size));
  }
  paths.forEach(function (d) {
    var p = document.createElementNS(ns, "path");
    p.setAttribute("d", d);
    svg.appendChild(p);
  });
  return svg;
}

// ---------- tema ----------

function applyTheme(mode, accent) {
  var m = MODES.some(function (x) { return x.id === mode; }) ? mode : "escuro";
  var a = ACCENTS.some(function (x) { return x.id === accent; }) ? accent : "azul";
  var effective = m === "sistema" ? (lightQuery && lightQuery.matches ? "claro" : "escuro") : m;
  document.documentElement.setAttribute("data-theme", effective);
  document.documentElement.setAttribute("data-accent", a);
  try {
    localStorage.setItem("opin.theme", m);
    localStorage.setItem("opin.theme.effective", effective);
    localStorage.setItem("opin.accent", a);
  } catch (e) {}
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", effective === "claro" ? "#f4f3f0" : "#1b1b1d");
}

function chooseTheme(mode, accent) {
  var nextMode = mode || currentMode || "escuro";
  var nextAccent = accent || currentAccent || "azul";
  currentMode = nextMode;
  currentAccent = nextAccent;
  themeSignature = nextMode + ":" + nextAccent;
  document.documentElement.classList.add("theme-shift");
  if (themeShiftTimer) clearTimeout(themeShiftTimer);
  themeShiftTimer = setTimeout(function () {
    document.documentElement.classList.remove("theme-shift");
  }, 300);
  applyTheme(nextMode, nextAccent);
  var fb = byId("theme-feedback");
  setFeedback(fb, "Tema salvo");
  postJSON("/api/config", { ui: { theme: nextMode, accent: nextAccent } })
    .then(function () { return refreshState(); })
    .catch(function () {
      setFeedback(fb, "Não foi possível salvar o tema", true);
      refreshState();
    });
}

function syncThemeControls() {
  var ui = (state && state.config && state.config.ui) || {};
  var mode = ui.theme || "escuro";
  var accent = ui.accent || "azul";
  var sig = mode + ":" + accent;
  if (sig === renderedThemeSig) return;
  renderedThemeSig = sig;

  var grid = byId("theme-grid");
  grid.textContent = "";

  var modeGroup = el("div", "theme-group");
  modeGroup.appendChild(el("p", "theme-group-label", "Modo"));
  var modeOpts = el("div", "theme-options");
  MODES.forEach(function (item) {
    var b = el("button", "theme-option", item.label);
    b.type = "button";
    b.setAttribute("aria-pressed", item.id === mode ? "true" : "false");
    b.addEventListener("click", function () { chooseTheme(item.id, null); });
    modeOpts.appendChild(b);
  });
  modeGroup.appendChild(modeOpts);
  grid.appendChild(modeGroup);

  var colorGroup = el("div", "theme-group");
  colorGroup.appendChild(el("p", "theme-group-label", "Cor do tema"));
  var colorOpts = el("div", "theme-options");
  ACCENTS.forEach(function (item) {
    var b = el("button", "theme-option");
    b.type = "button";
    b.setAttribute("aria-pressed", item.id === accent ? "true" : "false");
    var dot = el("span", "swatch");
    dot.style.background = item.color;
    b.appendChild(dot);
    b.appendChild(el("span", null, item.label));
    b.addEventListener("click", function () { chooseTheme(null, item.id); });
    colorOpts.appendChild(b);
  });
  colorGroup.appendChild(colorOpts);
  grid.appendChild(colorGroup);
}

// ---------- navegação ----------

function switchView(name) {
  activeView = name;
  var views = document.querySelectorAll(".view");
  for (var i = 0; i < views.length; i++) {
    views[i].classList.toggle("active", views[i].id === "view-" + name);
  }
  var btns = document.querySelectorAll(".rail-btn");
  for (var j = 0; j < btns.length; j++) {
    var on = btns[j].getAttribute("data-view") === name;
    btns[j].classList.toggle("active", on);
    if (on) btns[j].setAttribute("aria-current", "page");
    else btns[j].removeAttribute("aria-current");
  }
  if (name === "config") loadModels(false);
  if (name === "conversa") {
    nearBottom = true;
    scrollChatToBottom();
  }
}

function switchSettingsTab(name) {
  activeSettings = name;
  var tabs = document.querySelectorAll(".set-tab");
  for (var i = 0; i < tabs.length; i++) {
    var on = tabs[i].getAttribute("data-set") === name;
    tabs[i].classList.toggle("active", on);
    if (on) tabs[i].setAttribute("aria-current", "true");
    else tabs[i].removeAttribute("aria-current");
  }
  var panels = document.querySelectorAll(".set-panel");
  for (var j = 0; j < panels.length; j++) {
    panels[j].classList.toggle("active", panels[j].id === "set-" + name);
  }
  if (name === "modelos") loadModels(false);
}

// ---------- estado ----------

function conversations() {
  return (state && state.conversations) || [];
}

function currentConversation() {
  var list = conversations();
  for (var i = 0; i < list.length; i++) {
    if (list[i].id === activeConversationId) return list[i];
  }
  activeConversationId = "main";
  for (var j = 0; j < list.length; j++) {
    if (list[j].id === "main") return list[j];
  }
  return null;
}

function conversationTitle(conv) {
  if (!conv) return "Conversa principal";
  if (conv.title && conv.title.trim()) return conv.title;
  return conv.parallel ? "Nova conversa" : "Conversa principal";
}

function applyState(next) {
  if (!next || typeof next !== "object") return;
  state = next;

  var list = conversations();
  var found = false;
  for (var i = 0; i < list.length; i++) {
    if (list[i].id === activeConversationId) {
      found = true;
      break;
    }
  }
  if (!found) activeConversationId = "main";

  if (!state.bot || state.bot.status !== "trabalhando") {
    for (var k in pending) {
      if (!Object.prototype.hasOwnProperty.call(pending, k)) continue;
      var item = pending[k];
      if (item.text || Date.now() - (item.at || 0) > 10000) delete pending[k];
    }
  }

  var ui = (state.config && state.config.ui) || {};
  var mode = ui.theme || "escuro";
  var accent = ui.accent || "azul";
  currentMode = mode;
  currentAccent = accent;
  var sig = mode + ":" + accent;
  if (sig !== themeSignature) {
    themeSignature = sig;
    applyTheme(mode, accent);
  }

  render();
}

function refreshState() {
  return api("/api/state").then(applyState).catch(function () {});
}

// ---------- status ----------

function renderStatus() {
  var statusEl = byId("bot-status");
  var chip = byId("model-chip");
  if (!state || !state.bot) {
    statusEl.textContent = "ocioso";
    statusEl.classList.remove("busy");
    chip.textContent = "Modelo";
    var idleMark = document.querySelector(".rail .mark");
    if (idleMark) idleMark.classList.remove("busy");
    return;
  }
  var busy = state.bot.status === "trabalhando";
  statusEl.textContent = busy && state.bot.activity ? state.bot.activity : (state.bot.status || "ocioso");
  statusEl.classList.toggle("busy", busy);
  statusEl.title = busy ? (state.bot.activity || state.bot.status || "") : "";
  var mark = document.querySelector(".rail .mark");
  if (mark) mark.classList.toggle("busy", busy);

  var chat = state.config && state.config.model && state.config.model.chat;
  if (chat && chat.model) {
    chip.textContent = chat.model;
    chip.title = "Modelo do chat: " + (chat.provider ? chat.provider + "/" : "") + chat.model + ". Trocar modelo";
  } else {
    chip.textContent = "Modelo";
    chip.title = "Trocar modelo";
  }
}

// ---------- chat ----------

function scrollChatToBottom() {
  var scroller = byId("chat-scroll");
  if (scroller) scroller.scrollTop = scroller.scrollHeight;
}

function messageKey(m) {
  return (m.role || "") + "\u0000" + (m.text || "");
}

function renderChat() {
  var conv = currentConversation();
  byId("current-thread-title").textContent = conversationTitle(conv);

  var log = byId("chat-log");
  log.textContent = "";
  var messages = (conv && conv.messages) || [];
  var pendingItem = pending[activeConversationId];
  var prev = chatRenderState || { convId: null, keys: [] };
  var sameConv = prev.convId === activeConversationId;
  var keys = [];

  if (!messages.length && !pendingItem) {
    var empty = el("div", "chat-empty");
    var logo = document.querySelector(".rail .mark .mascot-svg");
    if (logo) {
      var wrap = el("div", "empty-mascot");
      wrap.appendChild(logo.cloneNode(true));
      empty.appendChild(wrap);
    }
    empty.appendChild(el("p", "empty-title", "Como posso ajudar?"));
    empty.appendChild(el("p", "hint", "Escreva abaixo. As conversas paralelas ficam no botão do título, dividem a mesma memória e continuam de onde pararam."));
    log.appendChild(empty);
  }

  messages.forEach(function (m, index) {
    var key = messageKey(m);
    var fresh = sameConv && prev.keys[index] !== key;
    keys.push(key);
    if (m.role === "user") {
      log.appendChild(el("div", "bubble user" + (fresh ? " enter" : ""), m.text));
      return;
    }
    var row = el("div", "msg assistant" + (fresh ? " enter" : ""));
    row.appendChild(el("div", "bubble assistant", m.text));
    var copy = el("button", "copy-btn", "Copiar");
    copy.type = "button";
    copy.setAttribute("aria-label", "Copiar resposta");
    copy.addEventListener("click", function () { copyText(m.text, copy); });
    row.appendChild(copy);
    log.appendChild(row);
  });

  if (pendingItem) {
    var prow = el("div", "msg assistant");
    var pbubble = el("div", "bubble assistant");
    pbubble.textContent = pendingItem.text || "";
    if (!pendingItem.text) pbubble.classList.add("pending");
    prow.appendChild(pbubble);
    log.appendChild(prow);
    pendingItem.bubble = pbubble;
  }

  chatRenderState = { convId: activeConversationId, keys: keys };
  if (nearBottom) scrollChatToBottom();
}

function copyText(text, btn) {
  var done = function () {
    var old = btn.textContent;
    btn.textContent = "Copiado";
    setTimeout(function () {
      if (btn.textContent === "Copiado") btn.textContent = old;
    }, 1600);
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(done).catch(function () {
      if (fallbackCopy(text)) done();
    });
  } else if (fallbackCopy(text)) {
    done();
  }
}

function fallbackCopy(text) {
  try {
    var ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    var ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch (e) {
    return false;
  }
}

function autosize(input) {
  input.style.height = "auto";
  input.style.height = Math.min(180, Math.max(24, input.scrollHeight)) + "px";
}

function updateSendState() {
  var input = byId("chat-input");
  var btn = byId("chat-send");
  btn.disabled = !input.value.trim();
}

function sendChat(text) {
  var message = String(text || "").trim();
  if (!message) return;
  var conv = currentConversation();
  if (!conv) return;
  var convId = conv.id;
  var input = byId("chat-input");
  input.value = "";
  autosize(input);
  updateSendState();

  pending[convId] = { text: "", at: Date.now() };
  if (state) {
    if (!Array.isArray(conv.messages)) conv.messages = [];
    conv.messages.push({ id: "local", role: "user", text: message, ts: new Date().toISOString() });
  }
  nearBottom = true;
  renderChat();

  postJSON("/api/chat", { message: message, conversationId: convId })
    .then(function () { return refreshState(); })
    .catch(function () {
      delete pending[convId];
      if (!byId("chat-input").value) {
        byId("chat-input").value = message;
        autosize(byId("chat-input"));
        updateSendState();
      }
      refreshState();
    });
}

function onChatDelta(data) {
  if (!data) return;
  var convId = data.conversationId || "main";
  var text = data.text || "";
  if (!pending[convId]) pending[convId] = { text: "", at: Date.now() };
  pending[convId].text += text;
  if (convId !== activeConversationId) return;
  var item = pending[convId];
  if (item.bubble && item.bubble.parentNode) {
    item.bubble.classList.remove("pending");
    item.bubble.textContent = item.text;
  } else {
    renderChat();
  }
  if (nearBottom) scrollChatToBottom();
}

function onChatDone(data) {
  var convId = (data && data.conversationId) || "main";
  delete pending[convId];
  if (convId === activeConversationId) renderChat();
  refreshState();
}

function openConversation(id) {
  activeConversationId = id && id !== "main" ? id : "main";
  nearBottom = true;
  closeDrawer();
  renderChat();
  renderThreads();
  var input = byId("chat-input");
  if (activeView === "conversa" && input) input.focus();
}

// ---------- conversas (drawer) ----------

function openDrawer() {
  var drawer = byId("threads-drawer");
  var scrim = byId("drawer-scrim");
  drawer.hidden = false;
  scrim.hidden = false;
  byId("threads-toggle").setAttribute("aria-expanded", "true");
  renderThreads();
  var search = byId("thread-search");
  if (search) search.focus();
}

function closeDrawer() {
  var drawer = byId("threads-drawer");
  if (!drawer || drawer.hidden) return;
  drawer.hidden = true;
  byId("drawer-scrim").hidden = true;
  var toggle = byId("threads-toggle");
  toggle.setAttribute("aria-expanded", "false");
  if (document.activeElement && drawer.contains(document.activeElement)) toggle.focus();
}

function renderThreads() {
  var list = byId("thread-list");
  if (!list) return;
  list.textContent = "";
  var mainBtn = byId("thread-main-item");
  if (mainBtn) {
    mainBtn.textContent = conversationTitle(conversations().filter(function (c) { return c.id === "main"; })[0]);
    mainBtn.classList.toggle("active", activeConversationId === "main");
  }
  var q = (val("thread-search") || "").trim().toLowerCase();
  var parallels = conversations().filter(function (c) { return c.id !== "main"; });
  parallels.sort(function (a, b) {
    return String(b.updatedAt || "").localeCompare(String(a.updatedAt || ""));
  });

  var shown = 0;
  parallels.forEach(function (conv) {
    var title = conversationTitle(conv);
    if (q) {
      var hay = title + " " + (conv.messages || []).map(function (m) { return m.text || ""; }).join(" ");
      if (hay.toLowerCase().indexOf(q) === -1) return;
    }
    shown++;
    var li = el("li", "thread-item");
    var open = el("button", "thread-open" + (activeConversationId === conv.id ? " active" : ""), title);
    open.type = "button";
    open.title = title;
    open.addEventListener("click", function () { openConversation(conv.id); });
    li.appendChild(open);

    var del = el("button", "icon-btn thread-del");
    del.type = "button";
    del.setAttribute("aria-label", "Excluir conversa " + title);
    del.title = "Excluir conversa";
    del.appendChild(svgIcon([
      "M3 6h18",
      "M8 6V4h8v2",
      "M6 6l1 13a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-13",
      "M10 11v6",
      "M14 11v6"
    ]));
    del.addEventListener("click", function () { deleteConversation(conv.id, title); });
    li.appendChild(del);
    list.appendChild(li);
  });

  if (!shown) {
    list.appendChild(el("li", "thread-empty", q ? "Nenhuma conversa encontrada." : "Nenhuma conversa paralela ainda."));
  }
}

function createConversation() {
  var btn = byId("thread-new");
  if (btn.disabled) return;
  btn.disabled = true;
  postJSON("/api/conversations", {})
    .then(function (conv) {
      if (conv && conv.id) activeConversationId = conv.id;
      nearBottom = true;
      return refreshState();
    })
    .then(function () {
      closeDrawer();
      renderChat();
      renderThreads();
      var input = byId("chat-input");
      if (input) input.focus();
    })
    .catch(function () {})
    .then(function () { btn.disabled = false; });
}

function deleteConversation(id, title) {
  if (id === "main") return;
  var ok = window.confirm("Excluir a conversa \"" + title + "\"? As mensagens dela serão apagadas.");
  if (!ok) return;
  api("/api/conversations/" + encodeURIComponent(id), { method: "DELETE" })
    .then(function () {
      delete pending[id];
      if (activeConversationId === id) activeConversationId = "main";
      return refreshState();
    })
    .then(function () { renderChat(); renderThreads(); })
    .catch(function () {});
}

// ---------- notícias, memória, metas, ideias ----------

function renderNews() {
  var list = byId("news-list");
  var updated = byId("news-updated");
  list.textContent = "";
  var news = (state && state.news) || { items: [], updatedAt: null };
  var items = news.items || [];
  updated.textContent = news.updatedAt
    ? "Atualizado em " + formatDate(news.updatedAt)
    : "Ainda não buscado. Use o botão acima para buscar.";
  if (!items.length) {
    list.appendChild(el("li", "empty", "Nenhuma notícia ainda."));
    return;
  }
  items.forEach(function (item) {
    var li = el("li", "news-item");
    var a = el("a", null, item.title || "(sem título)");
    a.href = item.url || "#";
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    li.appendChild(a);
    var metaParts = [];
    if (item.source) metaParts.push(item.source);
    if (item.publishedAt) metaParts.push(formatDate(item.publishedAt));
    if (metaParts.length) li.appendChild(el("p", "news-meta", metaParts.join(" · ")));
    if (item.summary) li.appendChild(el("p", "news-summary", item.summary));
    list.appendChild(li);
  });
}

var MEMORY_MARKER_LINE = /^<!--\s*pi-memory[^>]*-->$/;
var MEMORY_MAIN_MARKER = "<!-- pi-memory: general -->";
var MEMORY_TEMP_MARKER = "<!-- pi-memory-session: opin-bot-main -->";

function splitMemoryMarker(text, fallback) {
  var lines = String(text || "").split(/\r?\n/);
  var first = (lines[0] || "").trim();
  var marker = MEMORY_MARKER_LINE.test(first) ? first : fallback;
  if (MEMORY_MARKER_LINE.test(first)) lines.shift();
  return { marker: marker, body: lines.join("\n").replace(/^\n+/, "").replace(/\s+$/, "") };
}

function joinMemoryMarker(body, marker) {
  var clean = String(body || "").trim();
  return clean ? marker + "\n" + clean + "\n" : marker + "\n";
}

function renderMemory() {
  if (!state || !state.memory) return;
  setVal("memory-main", splitMemoryMarker(state.memory.main, MEMORY_MAIN_MARKER).body);
  setVal("memory-temp", splitMemoryMarker(state.memory.temp, MEMORY_TEMP_MARKER).body);
  var cfg = state.config || {};
  var auto = !(cfg.memory && cfg.memory.autoUpdate === false);
  var text = "A conversa principal e as paralelas usam esta memória.";
  if (auto) text += " O modelo de fundo revisa e incrementa o conteúdo depois de cada resposta.";
  else text += " A revisão automática pelo modelo de fundo está desligada.";
  if (state.memoryUpdatedAt) text += " Última revisão automática em " + formatDate(state.memoryUpdatedAt) + ".";
  byId("memory-status").textContent = text;

  var files = state.memoryFiles || {};
  var pathEl = byId("memory-file-path");
  if (pathEl) {
    pathEl.textContent = files.main || files.temp
      ? "Principal: " + (files.main || "(indisponível)") + "\nTemporária: " + (files.temp || "(indisponível)")
      : "Arquivos em ~/.pi/agent";
  }
  var rawEl = byId("memory-raw-content");
  if (rawEl && state.memory) {
    rawEl.textContent = "memory.md\n" + (state.memory.main || "(vazio)") + "\n\nmemorytemp.md\n" + (state.memory.temp || "(vazio)");
  }

  var entries = (state.activity || []).filter(function (a) {
    return a.kind === "memory" || a.kind === "memory_error";
  }).slice(-6).reverse();
  var section = byId("memory-log-section");
  var list = byId("memory-log");
  list.textContent = "";
  section.hidden = entries.length === 0;
  entries.forEach(function (a) {
    list.appendChild(el("li", null, formatDate(a.ts) + " · " + a.text));
  });
}

function updateGoal(id, body) {
  postJSON("/api/goals/" + encodeURIComponent(id), body, "PATCH")
    .then(function () { return refreshState(); })
    .catch(function () {});
}

function deleteGoal(id) {
  api("/api/goals/" + encodeURIComponent(id), { method: "DELETE" })
    .then(function () { return refreshState(); })
    .catch(function () {});
}

function goalItem(goal, group) {
  var li = el("li", "goal-item");
  var head = el("div", "goal-head");
  head.appendChild(el("span", null, goal.title || "(sem título)"));
  head.appendChild(el("span", "goal-pct", (goal.progress || 0) + "%"));
  li.appendChild(head);
  if (goal.detail) li.appendChild(el("p", "goal-detail", goal.detail));

  if (group !== "arquivada") {
    var bar = el("div", "progress");
    var fill = el("span");
    fill.style.width = Math.max(0, Math.min(100, goal.progress || 0)) + "%";
    bar.appendChild(fill);
    li.appendChild(bar);
  }

  var actions = el("div", "goal-actions");
  function addAction(label, fn) {
    var b = el("button", "btn mini", label);
    b.type = "button";
    b.addEventListener("click", fn);
    actions.appendChild(b);
  }
  if (group === "ativa") {
    addAction("+10", function () {
      updateGoal(goal.id, { progress: Math.min(100, (goal.progress || 0) + 10) });
    });
    addAction("Concluir", function () { updateGoal(goal.id, { status: "feita" }); });
    addAction("Arquivar", function () { updateGoal(goal.id, { status: "arquivada" }); });
  } else {
    addAction("Reabrir", function () { updateGoal(goal.id, { status: "ativa" }); });
    if (group === "feita") addAction("Arquivar", function () { updateGoal(goal.id, { status: "arquivada" }); });
  }
  addAction("Excluir", function () { deleteGoal(goal.id); });
  li.appendChild(actions);
  return li;
}

function renderGoals() {
  var list = byId("goal-list");
  var doneList = byId("goal-done");
  var archivedList = byId("goal-archived");
  list.textContent = "";
  doneList.textContent = "";
  archivedList.textContent = "";
  var goals = (state && state.goals) || [];
  var active = goals.filter(function (g) { return g.status === "ativa"; });
  var done = goals.filter(function (g) { return g.status === "feita"; });
  var archived = goals.filter(function (g) { return g.status === "arquivada"; });

  if (!active.length) list.appendChild(el("li", "empty", "Nenhuma meta ativa."));
  active.forEach(function (g) { list.appendChild(goalItem(g, "ativa")); });
  if (!done.length) doneList.appendChild(el("li", "empty", "Nenhuma meta concluída."));
  done.forEach(function (g) { doneList.appendChild(goalItem(g, "feita")); });
  byId("goal-archived-wrap").hidden = archived.length === 0;
  archived.forEach(function (g) { archivedList.appendChild(goalItem(g, "arquivada")); });
}

function ideaItem(idea, isNew) {
  var li = el("li", "idea-item");
  li.appendChild(el("p", "idea-text", idea.text || ""));
  if (isNew) {
    var actions = el("div", "idea-actions");
    var accept = el("button", "btn mini", "Aceitar");
    accept.type = "button";
    accept.addEventListener("click", function () {
      postJSON("/api/ideas/" + encodeURIComponent(idea.id), { action: "accept" })
        .then(function () { return refreshState(); })
        .catch(function () {});
    });
    var dismiss = el("button", "btn mini", "Dispensar");
    dismiss.type = "button";
    dismiss.addEventListener("click", function () {
      postJSON("/api/ideas/" + encodeURIComponent(idea.id), { action: "dismiss" })
        .then(function () { return refreshState(); })
        .catch(function () {});
    });
    actions.appendChild(accept);
    actions.appendChild(dismiss);
    li.appendChild(actions);
  } else {
    li.appendChild(el("p", "news-meta", idea.status === "aceita" ? "Aceita" : "Dispensada"));
  }
  return li;
}

function renderIdeas() {
  var newList = byId("idea-new");
  var doneList = byId("idea-done");
  newList.textContent = "";
  doneList.textContent = "";
  var ideas = (state && state.ideas) || [];
  var fresh = ideas.filter(function (i) { return i.status === "nova"; });
  var resolved = ideas.filter(function (i) { return i.status !== "nova"; });
  if (!fresh.length) newList.appendChild(el("li", "empty", "Nenhuma ideia nova."));
  if (!resolved.length) doneList.appendChild(el("li", "empty", "Nenhuma ideia resolvida."));
  fresh.forEach(function (idea) { newList.appendChild(ideaItem(idea, true)); });
  resolved.forEach(function (idea) { doneList.appendChild(ideaItem(idea, false)); });
}

// ---------- sites ----------

function siteUsageText(site) {
  var uses = Math.max(0, Math.floor(Number(site.uses) || 0));
  if (!uses) return "não usado";
  return uses === 1 ? "1 uso" : uses + " usos";
}

function deleteSite(id) {
  api("/api/sites/" + encodeURIComponent(id), { method: "DELETE" })
    .then(function () { return refreshState(); })
    .catch(function () {});
}

function renderSites() {
  var list = byId("site-list");
  if (!list) return;
  list.textContent = "";
  var sites = (state && state.sites) || [];
  if (!sites.length) {
    list.appendChild(el("li", "empty", "Nenhum site cadastrado ainda. Quando o bot consultar uma fonte, ela aparece aqui."));
    return;
  }
  sites.forEach(function (site) {
    var li = el("li", "site-item");
    var head = el("div", "goal-head");
    var link = el("a", "site-name", site.name || site.url);
    link.href = site.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    head.appendChild(link);
    head.appendChild(el("span", "goal-pct", siteUsageText(site)));
    li.appendChild(head);
    li.appendChild(el("p", "goal-detail", site.url));
    if (site.purpose) li.appendChild(el("p", "goal-detail", site.purpose));
    if (site.lastUsedAt) li.appendChild(el("p", "goal-detail", "Último uso em " + formatDate(site.lastUsedAt)));
    var actions = el("div", "goal-actions");
    var del = el("button", "btn mini", "Excluir");
    del.type = "button";
    del.addEventListener("click", function () { deleteSite(site.id); });
    actions.appendChild(del);
    li.appendChild(actions);
    list.appendChild(li);
  });
}

// ---------- configurações ----------

function renderConfig() {
  if (!state) return;
  var cfg = state.config || {};
  var news = cfg.news || {};

  setVal("config-prompt", news.prompt || "");
  setVal("config-interests", news.interests || "");
  setVal("config-at", news.at || "");
  setVal("news-prompt-inline", news.prompt || "");
  setVal("news-interests-inline", news.interests || "");

  var enabled = byId("config-enabled");
  if (enabled && document.activeElement !== enabled) enabled.checked = !!news.enabled;

  var auto = byId("config-memory-auto");
  if (auto && document.activeElement !== auto) {
    auto.checked = !(cfg.memory && cfg.memory.autoUpdate === false);
  }

  renderModelSelects();
}

// ---------- modelos ----------

function addGroupModel(groups, provider, model) {
  if (!provider) return;
  var group = null;
  for (var i = 0; i < groups.length; i++) {
    if (groups[i].provider === provider) {
      group = groups[i];
      break;
    }
  }
  if (!group) {
    group = { provider: provider, models: [] };
    groups.push(group);
  }
  if (model && !group.models.some(function (m) { return m.id === model; })) {
    group.models.push({ id: model });
  }
}

function modelGroupsFor(targets) {
  var source = Array.isArray(models) ? models : [];
  var groups = source.map(function (g) {
    return {
      provider: g.provider,
      models: (g.models || []).map(function (m) { return { id: m.id }; })
    };
  });
  targets.forEach(function (t) {
    if (t) addGroupModel(groups, t.provider, t.model);
  });
  return groups;
}

function setOptions(sel, values, value) {
  var sig = values.join("\u0001");
  if (sel._sig !== sig) {
    sel._sig = sig;
    sel.textContent = "";
    values.forEach(function (v) {
      var o = document.createElement("option");
      o.value = v;
      o.textContent = v;
      sel.appendChild(o);
    });
  }
  sel.value = values.indexOf(value) !== -1 ? value : (values[0] || "");
}

function fillProviderSelect(sel, groups, value) {
  var providers = [];
  groups.forEach(function (g) {
    if (g.provider && providers.indexOf(g.provider) === -1) providers.push(g.provider);
  });
  if (value && providers.indexOf(value) === -1) providers.push(value);
  setOptions(sel, providers, value || "");
}

function fillModelSelect(sel, groups, provider, value) {
  var ids = [];
  groups.forEach(function (g) {
    if (g.provider !== provider) return;
    (g.models || []).forEach(function (m) {
      if (m.id && ids.indexOf(m.id) === -1) ids.push(m.id);
    });
  });
  if (value && ids.indexOf(value) === -1) ids.push(value);
  setOptions(sel, ids, value || "");
}

function fillRoleSelects(role, target, groups) {
  var selP = byId("model-" + role + "-provider");
  var selM = byId("model-" + role + "-model");
  if (!selP || !selM) return;
  fillProviderSelect(selP, groups, target.provider || "");
  var provider = selP.value;
  fillModelSelect(selM, groups, provider, target.provider === provider ? (target.model || "") : "");
}

function applyModelSelects(chatTarget, bgTarget) {
  var groups = modelGroupsFor([chatTarget, bgTarget]);
  fillRoleSelects("chat", chatTarget, groups);
  fillRoleSelects("bg", bgTarget, groups);
}

function renderModelSelects() {
  if (!state) return;
  var cfgModel = (state.config && state.config.model) || {};
  var chatCfg = cfgModel.chat || {};
  var bgCfg = cfgModel.background || {};
  if (!modelFormDirty) {
    applyModelSelects(
      { provider: chatCfg.provider || "", model: chatCfg.model || "" },
      { provider: bgCfg.provider || "", model: bgCfg.model || "" }
    );
    return;
  }
  applyModelSelects(
    { provider: val("model-chat-provider"), model: val("model-chat-model") },
    { provider: val("model-bg-provider"), model: val("model-bg-model") }
  );
}

function onProviderChange(role) {
  modelFormDirty = true;
  var chat = { provider: val("model-chat-provider"), model: val("model-chat-model") };
  var bg = { provider: val("model-bg-provider"), model: val("model-bg-model") };
  if (role === "chat") chat.model = "";
  else bg.model = "";
  applyModelSelects(chat, bg);
  setFeedback(byId("model-feedback"), "");
}

function loadModels(force) {
  if (!force && models && Date.now() - modelsLoadedAt < 60000) {
    renderModelSelects();
    return Promise.resolve();
  }
  var fb = byId("model-feedback");
  return api("/api/models")
    .then(function (data) {
      models = Array.isArray(data && data.groups) ? data.groups : [];
      modelsLoadedAt = Date.now();
      renderModelSelects();
      if (data && data.error && fb) setFeedback(fb, "Aviso ao listar modelos: " + data.error, true, 6000);
    })
    .catch(function () {
      if (!models) models = [];
      modelsLoadedAt = Date.now();
      renderModelSelects();
      if (fb) setFeedback(fb, "Não foi possível carregar a lista de modelos", true);
    });
}

// ---------- render geral ----------

function render() {
  if (!state) return;
  renderStatus();
  renderChat();
  renderThreads();
  renderNews();
  renderMemory();
  renderGoals();
  renderIdeas();
  renderSites();
  renderConfig();
  syncThemeControls();
}

// ---------- SSE ----------

function connectEvents() {
  if (typeof EventSource === "undefined") return;
  var source = new EventSource("/api/events");

  source.addEventListener("state", function (ev) {
    try {
      applyState(JSON.parse(ev.data));
    } catch (e) {}
  });

  source.addEventListener("chat_delta", function (ev) {
    try {
      onChatDelta(JSON.parse(ev.data));
    } catch (e) {}
  });

  source.addEventListener("chat_done", function (ev) {
    var data = {};
    try {
      data = JSON.parse(ev.data) || {};
    } catch (e) {}
    onChatDone(data);
  });

  source.addEventListener("memory_updated", function () { refreshState(); });
  source.addEventListener("news_done", function () { refreshState(); });

  source.onerror = function () {
    source.close();
    setTimeout(function () {
      refreshState().then(connectEvents);
    }, 2500);
  };
}

// ---------- setup ----------

function setup() {
  try {
    currentMode = localStorage.getItem("opin.theme") || "escuro";
    currentAccent = localStorage.getItem("opin.accent") || "azul";
  } catch (e) {}
  applyTheme(currentMode, currentAccent);

  if (lightQuery) {
    var onSchemeChange = function () {
      if (currentMode === "sistema") applyTheme("sistema", currentAccent);
    };
    if (lightQuery.addEventListener) lightQuery.addEventListener("change", onSchemeChange);
    else if (lightQuery.addListener) lightQuery.addListener(onSchemeChange);
  }

  var railBtns = document.querySelectorAll(".rail-btn");
  for (var i = 0; i < railBtns.length; i++) {
    (function (btn) {
      btn.addEventListener("click", function () {
        switchView(btn.getAttribute("data-view"));
      });
    })(railBtns[i]);
  }

  var setTabs = document.querySelectorAll(".set-tab");
  for (var t = 0; t < setTabs.length; t++) {
    (function (tab) {
      tab.addEventListener("click", function () {
        switchSettingsTab(tab.getAttribute("data-set"));
      });
    })(setTabs[t]);
  }

  byId("model-chip").addEventListener("click", function () {
    switchView("config");
    switchSettingsTab("modelos");
  });

  // chat
  var chatForm = byId("chat-form");
  var chatInput = byId("chat-input");
  chatForm.addEventListener("submit", function (ev) {
    ev.preventDefault();
    sendChat(chatInput.value);
  });
  chatInput.addEventListener("keydown", function (ev) {
    if (ev.key === "Enter" && !ev.shiftKey && !ev.isComposing) {
      ev.preventDefault();
      sendChat(chatInput.value);
    }
  });
  chatInput.addEventListener("input", function () {
    autosize(chatInput);
    updateSendState();
  });
  updateSendState();

  var scroller = byId("chat-scroll");
  scroller.addEventListener("scroll", function () {
    nearBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 80;
  });

  // drawer
  byId("threads-toggle").addEventListener("click", openDrawer);
  byId("threads-close").addEventListener("click", closeDrawer);
  byId("drawer-scrim").addEventListener("click", closeDrawer);
  byId("thread-new").addEventListener("click", createConversation);
  byId("thread-main-item").addEventListener("click", function () { openConversation("main"); });
  byId("thread-search").addEventListener("input", renderThreads);
  document.addEventListener("keydown", function (ev) {
    if (ev.key === "Escape") closeDrawer();
  });

  // memória
  byId("memory-save").addEventListener("click", function () {
    var fb = byId("memory-feedback");
    var saved = (state && state.memory) || { main: "", temp: "" };
    postJSON("/api/memory", {
      main: joinMemoryMarker(val("memory-main"), splitMemoryMarker(saved.main, MEMORY_MAIN_MARKER).marker),
      temp: joinMemoryMarker(val("memory-temp"), splitMemoryMarker(saved.temp, MEMORY_TEMP_MARKER).marker)
    })
      .then(function () {
        setFeedback(fb, "Memória salva");
        return refreshState();
      })
      .catch(function () { setFeedback(fb, "Falha ao salvar a memória", true); });
  });

  // metas
  byId("goal-form").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var title = byId("goal-title");
    var detail = byId("goal-detail");
    if (!title.value.trim()) return;
    postJSON("/api/goals", { title: title.value.trim(), detail: detail.value.trim() })
      .then(function () {
        title.value = "";
        detail.value = "";
        return refreshState();
      })
      .catch(function () {});
  });

  // ideias
  byId("idea-form").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var input = byId("idea-input");
    if (!input.value.trim()) return;
    postJSON("/api/ideas", { text: input.value.trim() })
      .then(function () {
        input.value = "";
        return refreshState();
      })
      .catch(function () {});
  });

  // sites
  byId("site-form").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var fb = byId("sites-feedback");
    var url = val("site-url").trim();
    if (!url) {
      setFeedback(fb, "Informe o endereço do site", true);
      return;
    }
    postJSON("/api/sites", {
      name: val("site-name").trim(),
      url: url,
      purpose: val("site-purpose").trim()
    })
      .then(function () {
        byId("site-name").value = "";
        byId("site-url").value = "";
        byId("site-purpose").value = "";
        setFeedback(fb, "Site salvo");
        return refreshState();
      })
      .catch(function (err) {
        setFeedback(fb, err && err.message ? err.message : "Falha ao salvar o site", true);
      });
  });

  // notícias
  byId("news-refresh").addEventListener("click", function () {
    var btn = this;
    var fb = byId("news-feedback");
    btn.disabled = true;
    postJSON("/api/news/refresh", {
      prompt: val("news-prompt-inline"),
      interests: val("news-interests-inline")
    })
      .then(function () { setFeedback(fb, "Busca iniciada"); })
      .catch(function () { setFeedback(fb, "Falha ao iniciar a busca", true); })
      .then(function () {
        setTimeout(function () { btn.disabled = false; }, 3000);
      });
  });

  byId("news-save-inline").addEventListener("click", function () {
    var fb = byId("news-feedback");
    postJSON("/api/config", {
      news: {
        prompt: val("news-prompt-inline"),
        interests: val("news-interests-inline")
      }
    })
      .then(function () {
        setFeedback(fb, "Preferências salvas");
        return refreshState();
      })
      .catch(function () { setFeedback(fb, "Falha ao salvar", true); });
  });

  // configurações: notícias
  byId("config-news-form").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var fb = byId("config-feedback");
    postJSON("/api/config", {
      news: {
        prompt: val("config-prompt"),
        interests: val("config-interests"),
        at: val("config-at"),
        enabled: byId("config-enabled").checked
      }
    })
      .then(function () {
        setFeedback(fb, "Notícias salvas");
        return refreshState();
      })
      .catch(function () { setFeedback(fb, "Falha ao salvar as notícias", true); });
  });

  // configurações: memória
  byId("config-memory-form").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var fb = byId("config-memory-feedback");
    postJSON("/api/config", { memory: { autoUpdate: byId("config-memory-auto").checked } })
      .then(function () {
        setFeedback(fb, "Preferência salva");
        return refreshState();
      })
      .catch(function () { setFeedback(fb, "Falha ao salvar a preferência", true); });
  });

  // configurações: modelos
  byId("model-chat-provider").addEventListener("change", function () { onProviderChange("chat"); });
  byId("model-bg-provider").addEventListener("change", function () { onProviderChange("bg"); });
  byId("model-chat-model").addEventListener("change", function () {
    modelFormDirty = true;
    setFeedback(byId("model-feedback"), "");
  });
  byId("model-bg-model").addEventListener("change", function () {
    modelFormDirty = true;
    setFeedback(byId("model-feedback"), "");
  });

  byId("model-form").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var fb = byId("model-feedback");
    var chatProvider = val("model-chat-provider");
    var chatModel = val("model-chat-model");
    var bgProvider = val("model-bg-provider");
    var bgModel = val("model-bg-model");
    if (!chatProvider || !chatModel || !bgProvider || !bgModel) {
      setFeedback(fb, "Escolha provider e modelo nas duas seções", true);
      return;
    }
    postJSON("/api/config", {
      model: {
        chat: { provider: chatProvider, model: chatModel },
        background: { provider: bgProvider, model: bgModel }
      }
    })
      .then(function () {
        modelFormDirty = false;
        setFeedback(fb, "Modelos salvos. O chat usa o novo modelo na próxima mensagem.");
        return refreshState();
      })
      .catch(function () { setFeedback(fb, "Falha ao salvar os modelos", true); });
  });

  byId("models-reload").addEventListener("click", function () {
    models = null;
    modelsLoadedAt = 0;
    loadModels(true);
  });

  refreshState().then(function () {
    connectEvents();
    loadModels(false);
  });
  if (typeof EventSource === "undefined") {
    loadModels(false);
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", setup);
} else {
  setup();
}
