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
var remoteToken = "";
var eventSource = null;
var costFormDirty = false;
var liveReasoning = {};
var dockOpen = true;
var busySince = 0;
var statusTickTimer = null;
var chatAttachments = [];
var uploadingCount = 0;
var providersCache = null;
var providerModelDraft = [];
var editingProvider = "";
var newsTimesDraft = [];
var briefTimesDraft = [];
var newsTimesSig = "";
var briefTimesSig = "";
var activeAgentTab = "lista";
var activeArtifactId = "";
var artifactDetail = null;
var artifactFile = "";
var artifactEditingId = "";
var artifactDraftFiles = [];
var artifactDetailLoading = "";

var lightQuery = window.matchMedia ? window.matchMedia("(prefers-color-scheme: light)") : null;

var MODES = [
  { id: "claro", label: "Claro" },
  { id: "escuro", label: "Escuro" },
  { id: "sistema", label: "Sistema" },
  { id: "meia-noite", label: "Meia-noite" },
  { id: "oceano", label: "Oceano" },
  { id: "floresta", label: "Floresta" },
  { id: "areia", label: "Areia" },
  { id: "papel", label: "Papel" },
  { id: "contraste", label: "Contraste" }
];

var ACCENTS = [
  { id: "azul", label: "Azul", color: "#2f6fe4" },
  { id: "roxo", label: "Roxo", color: "#6b4fd8" },
  { id: "violeta", label: "Violeta", color: "#8e4fd8" },
  { id: "rosa", label: "Rosa", color: "#c8447f" },
  { id: "laranja", label: "Laranja", color: "#c65f1f" },
  { id: "verde", label: "Verde", color: "#2e8f57" },
  { id: "oliva", label: "Oliva", color: "#7c7a2e" },
  { id: "branco", label: "Branco", color: "#9a9aa2" },
  { id: "vermelho", label: "Vermelho", color: "#c93a35" },
  { id: "ciano", label: "Ciano", color: "#1a8fa3" }
];

var MASCOTS = [
  { id: "antena", label: "Antena" },
  { id: "foguete", label: "Foguete" },
  { id: "olho", label: "Olho" },
  { id: "nucleo", label: "Núcleo" },
  { id: "coroa", label: "Coroa" },
  { id: "brasa", label: "Brasa" }
];

var MASCOT_SHAPES = {
  antena: '<line x1="32" y1="18" x2="32" y2="9" stroke="var(--accent)" stroke-width="4" stroke-linecap="round"/><circle class="mascot-antenna" cx="32" cy="7" r="4" fill="var(--accent-text)"/><rect x="7" y="16" width="50" height="43" rx="16" fill="var(--accent)"/><rect class="mascot-eye" x="21" y="31" width="7" height="12" rx="3.5" fill="var(--on-accent)"/><rect class="mascot-eye" x="36" y="31" width="7" height="12" rx="3.5" fill="var(--on-accent)"/><path d="M26 46c3.4 3 8.6 3 12 0" fill="none" stroke="var(--on-accent)" stroke-width="3.5" stroke-linecap="round"/>',
  foguete: '<path d="M32 4c9 8 13 18 13 28 0 8-4 16-13 25-9-9-13-17-13-25 0-10 4-20 13-28z" fill="var(--accent)"/><circle cx="32" cy="26" r="8" fill="var(--on-accent)"/><circle class="mascot-eye" cx="29" cy="26" r="2.4" fill="var(--accent)"/><circle class="mascot-eye" cx="35" cy="26" r="2.4" fill="var(--accent)"/><path d="M24 53l8 7 8-7" fill="none" stroke="var(--accent-text)" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>',
  olho: '<ellipse cx="32" cy="32" rx="27" ry="19" fill="var(--accent)"/><circle cx="32" cy="32" r="12" fill="var(--on-accent)"/><circle class="mascot-eye" cx="32" cy="32" r="6" fill="var(--accent)"/><circle cx="34.5" cy="29.5" r="2" fill="var(--on-accent)"/>',
  nucleo: '<ellipse cx="32" cy="32" rx="28" ry="9" fill="none" stroke="var(--accent-text)" stroke-width="3" transform="rotate(-25 32 32)"/><circle cx="32" cy="32" r="18" fill="var(--accent)"/><circle class="mascot-antenna" cx="54" cy="22" r="4" fill="var(--accent-text)"/><rect class="mascot-eye" x="25" y="27" width="5" height="10" rx="2.5" fill="var(--on-accent)"/><rect class="mascot-eye" x="34" y="27" width="5" height="10" rx="2.5" fill="var(--on-accent)"/>',
  coroa: '<path d="M12 24l6 12 8-16 6 12 6-12 8 16 6-12v24a8 8 0 0 1-8 8H20a8 8 0 0 1-8-8z" fill="var(--accent)"/><rect class="mascot-eye" x="23" y="36" width="6" height="10" rx="3" fill="var(--on-accent)"/><rect class="mascot-eye" x="35" y="36" width="6" height="10" rx="3" fill="var(--on-accent)"/>',
  brasa: '<path d="M32 4c5 10 14 15 14 28 0 13-7 24-14 28-7-4-14-11-14-24 0-8 4-12 6-18 3 4 4 6 6 8 1-8 1-14 2-22z" fill="var(--accent)"/><rect class="mascot-eye" x="24" y="32" width="5" height="10" rx="2.5" fill="var(--on-accent)"/><rect class="mascot-eye" x="35" y="32" width="5" height="10" rx="2.5" fill="var(--on-accent)"/><path d="M27 47c3 3 7 3 10 0" fill="none" stroke="var(--on-accent)" stroke-width="3" stroke-linecap="round"/>'
};

var THEME_BG = {
  claro: "#f4f3f0",
  escuro: "#1b1b1d",
  "meia-noite": "#0d1017",
  oceano: "#0c1a24",
  floresta: "#101a13",
  areia: "#eee5d3",
  papel: "#f3ead8",
  contraste: "#000000"
};

function el(tag, cls, text) {
  var node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}

function byId(id) {
  return document.getElementById(id);
}

// Markdown: parser em /markdown.js (testado em node), aqui só vira DOM.
function markdownNode(text) {
  var root = el("div", "md");
  var api = window.OpinMarkdown;
  if (!api) { root.textContent = String(text || ""); return root; }
  root.innerHTML = api.markdownToHtml(text);
  var diagrams = root.querySelectorAll(".mermaid[data-src]");
  diagrams.forEach(function (node) {
    var raw = node.getAttribute("data-src") || "";
    try {
      node.setAttribute("data-src", decodeURIComponent(raw));
    } catch (err) {
      node.setAttribute("data-src", raw);
    }
  });
  return root;
}

var mermaidPromise = null;
function ensureMermaid() {
  if (window.mermaid) return Promise.resolve(window.mermaid);
  if (mermaidPromise) return mermaidPromise;
  mermaidPromise = new Promise(function (resolve, reject) {
    var script = document.createElement("script");
    script.src = "/vendor/mermaid.min.js";
    script.onload = function () {
      try {
        window.mermaid.initialize({
          startOnLoad: false,
          securityLevel: "strict",
          theme: document.documentElement.getAttribute("data-theme") === "claro" ? "default" : "dark"
        });
        resolve(window.mermaid);
      } catch (err) {
        reject(err);
      }
    };
    script.onerror = function () {
      reject(new Error("mermaid não carregou"));
    };
    document.head.appendChild(script);
  });
  return mermaidPromise;
}

function renderMermaidBlocks(scope) {
  var nodes = scope.querySelectorAll(".mermaid[data-src]");
  if (!nodes.length) return;
  ensureMermaid()
    .then(function (mermaid) {
      var idx = 0;
      nodes.forEach(function (node) {
        var src = node.getAttribute("data-src") || "";
        var id = "mmd-" + Date.now() + "-" + idx++;
        try {
          mermaid
            .render(id, src)
            .then(function (out) {
              node.innerHTML = out.svg;
            })
            .catch(function () {
              node.textContent = src;
              node.classList.add("mermaid-error");
            });
        } catch (err) {
          node.textContent = src;
          node.classList.add("mermaid-error");
        }
      });
    })
    .catch(function () {
      nodes.forEach(function (node) {
        node.textContent = node.getAttribute("data-src") || "";
        node.classList.add("mermaid-error");
      });
    });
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
  var opts = options ? Object.assign({}, options) : {};
  var headers = Object.assign({}, opts.headers || {});
  if (remoteToken) headers["X-OPIN-Token"] = remoteToken;
  opts.headers = headers;
  return fetch(path, opts).then(function (res) {
    var ct = res.headers.get("content-type") || "";
    var isJson = ct.indexOf("application/json") !== -1;
    if (!res.ok) {
      return (isJson ? res.json().catch(function () { return null; }) : Promise.resolve(null)).then(function (data) {
        var message = data && data.error ? data.error : "HTTP " + res.status;
        var err = new Error(message);
        err.status = res.status;
        err.remote = !!(data && data.remote);
        throw err;
      });
    }
    return isJson ? res.json() : null;
  });
}

function artifactHref(id) {
  var base = "/api/artifacts/" + encodeURIComponent(id);
  return remoteToken ? base + "?token=" + encodeURIComponent(remoteToken) : base;
}

function artifactFileHref(id, filePath, download) {
  var url = "/api/artifacts/" + encodeURIComponent(id) + "/file?path=" + encodeURIComponent(filePath || "") + (download ? "&download=1" : "");
  if (remoteToken) url += "&token=" + encodeURIComponent(remoteToken);
  return url;
}

function artifactOpenControl(label, id, cls) {
  var a = el("a", cls || "copy-btn", label);
  a.href = artifactHref(id);
  a.addEventListener("click", function (ev) {
    if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
    ev.preventDefault();
    openArtifact(id);
  });
  return a;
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

var DAY_SHORT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

function pad2(n) {
  return String(n).padStart(2, "0");
}

function formatClock(iso) {
  var d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return pad2(d.getHours()) + ":" + pad2(d.getMinutes());
}

function formatDayMonthYear(iso) {
  var d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return pad2(d.getDate()) + "." + pad2(d.getMonth() + 1) + "." + String(d.getFullYear()).slice(-2);
}

function relativeTime(iso) {
  var d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  var diff = Date.now() - d.getTime();
  if (diff < 0) return "";
  var min = Math.floor(diff / 60000);
  if (min < 1) return "Agora";
  if (min < 60) return "Há " + min + " min";
  var h = Math.floor(min / 60);
  if (h < 24) return "Há " + h + " h";
  var days = Math.floor(h / 24);
  if (days === 1) return "Ontem";
  if (days < 7) return "Há " + days + " dias";
  return formatDayMonthYear(iso);
}

function dayKeyOf(iso) {
  var d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
}

function dayLabelOf(iso) {
  var d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  var now = new Date();
  var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  var that = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  var diff = Math.round((today.getTime() - that.getTime()) / 86400000);
  if (diff === 0) return "Hoje";
  if (diff === 1) return "Ontem";
  if (diff < 7) return DAY_SHORT[d.getDay()];
  return pad2(d.getDate()) + "/" + pad2(d.getMonth() + 1) + "/" + d.getFullYear();
}

// Próxima execução de uma rotina sem gatilho: primeiro horário "at" futura que
// casa com os dias marcados (dias vazios ou completos = todos os dias).
function routineNextDate(routine, now) {
  if (!routine || routine.trigger) return null;
  var m = /^(\d{1,2}):(\d{2})$/.exec(String(routine.at || "").trim());
  if (!m) return null;
  var days = Array.isArray(routine.days) ? routine.days : [];
  var everyDay = !days.length || days.length >= 7;
  for (var offset = 0; offset <= 7; offset++) {
    var d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, Number(m[1]), Number(m[2]), 0, 0);
    if (d.getTime() <= now.getTime()) continue;
    if (everyDay || days.indexOf(d.getDay()) !== -1) return d;
  }
  return null;
}

function nextRunLabel(date, now) {
  if (!date) return "";
  var time = date.getHours() + ":" + pad2(date.getMinutes());
  var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  var that = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  var diff = Math.round((that.getTime() - today.getTime()) / 86400000);
  if (diff <= 0) return "Hoje às " + time;
  if (diff === 1) return "Amanhã às " + time;
  return DAY_SHORT[date.getDay()] + " às " + time;
}

function routineFrequency(routine) {
  if (!routine) return "";
  var trigger = routine.trigger;
  if (trigger && trigger.type === "change") return "Ao mudar o arquivo";
  if (trigger && trigger.type === "webhook") return "Por webhook";
  var days = Array.isArray(routine.days) ? routine.days : [];
  if (!days.length || days.length >= 7) return "Diariamente";
  return days.map(function (d) { return DAY_SHORT[d] || String(d); }).join(", ");
}

function reminderNextLabel(reminder, now) {
  var d = new Date(reminder && reminder.at);
  if (isNaN(d.getTime())) return "";
  if (d.getTime() <= now.getTime()) return "Horário passou";
  return nextRunLabel(d, now);
}

function lastActivityTs(kind) {
  var entries = (state && state.activity) || [];
  for (var i = entries.length - 1; i >= 0; i--) {
    if (entries[i] && entries[i].kind === kind) return entries[i].ts;
  }
  return null;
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
  if (meta) meta.setAttribute("content", THEME_BG[effective] || (effective === "claro" ? "#f4f3f0" : "#1b1b1d"));
}

function mascotShape(kind) {
  return MASCOT_SHAPES[kind] || MASCOT_SHAPES.antena;
}

function applyMascot(kind) {
  var current = state && state.config && state.config.ui ? state.config.ui.mascot : "";
  var id = MASCOT_SHAPES[kind] ? kind : MASCOT_SHAPES[current] ? current : "antena";
  var nodes = document.querySelectorAll(".mascot-svg");
  for (var i = 0; i < nodes.length; i++) {
    var node = nodes[i];
    if (node.getAttribute("data-mascot") === id) continue;
    node.setAttribute("data-mascot", id);
    node.innerHTML = mascotShape(id);
  }
}

function chooseMascot(kind) {
  applyMascot(kind);
  syncMascotControls(kind);
  postJSON("/api/config", { ui: { mascot: kind } })
    .then(function () { return refreshState(); })
    .catch(function () {
      setFeedback(byId("mascot-feedback"), "Não foi possível salvar a aparência", true);
      refreshState();
    });
}

function syncMascotControls(forced) {
  var grid = byId("mascot-grid");
  if (!grid) return;
  var ui = (state && state.config && state.config.ui) || {};
  var active = forced || ui.mascot || "antena";
  grid.textContent = "";
  MASCOTS.forEach(function (item) {
    var b = el("button", "theme-option mascot-option");
    b.type = "button";
    b.setAttribute("aria-pressed", item.id === active ? "true" : "false");
    var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 64 64");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    svg.setAttribute("class", "mascot-preview");
    svg.innerHTML = mascotShape(item.id);
    b.appendChild(svg);
    b.appendChild(el("span", null, item.label));
    b.addEventListener("click", function () { chooseMascot(item.id); });
    grid.appendChild(b);
  });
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
  if (name === "artefatos") renderArtifacts();
  if (name === "conversa") {
    nearBottom = true;
    scrollChatToBottom();
  }
  syncDockLayout();
}

function switchSettingsTab(name) {
  if (activeSettings === "custo" && name !== "custo") costFormDirty = false;
  activeSettings = name;
  var tabs = document.querySelectorAll(".set-tab");
  for (var i = 0; i < tabs.length; i++) {
    var on = tabs[i].getAttribute("data-set") === name;
    tabs[i].classList.toggle("active", on);
    tabs[i].setAttribute("aria-selected", on ? "true" : "false");
  }
  var panels = document.querySelectorAll(".set-panel");
  for (var j = 0; j < panels.length; j++) {
    panels[j].classList.toggle("active", panels[j].id === "set-" + name);
  }
  if (name === "modelos") {
    if (!providersCache) loadProviders();
    loadModels(false);
  }
  if (name === "custo") renderCostForm();
  if (name === "provedores") loadProviders();
  if (name === "seguranca") loadVault();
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

  var pt = byId("presence-toggle");
  if (pt) pt.classList.toggle("presence-active", !!(state.presence && state.presence.active));

  render();
}

function refreshState() {
  return api("/api/state").then(function (next) {
    hideLogin();
    applyState(next);
    return "ok";
  }).catch(function (err) {
    if (err && err.status === 429) {
      showLogin();
      return "locked";
    }
    if (err && err.status === 401) {
      showLogin();
      return "auth";
    }
    return "retry";
  });
}

function showLogin() {
  var gate = byId("login-gate");
  if (!gate) return;
  gate.hidden = false;
  var input = byId("login-token");
  if (input && !input.value) input.focus();
}

function hideLogin() {
  var gate = byId("login-gate");
  if (gate) gate.hidden = true;
}

// ---------- status ----------

function elapsedLabel(ms) {
  var total = Math.max(0, Math.floor(ms / 1000));
  if (total < 60) return total + "s";
  var min = Math.floor(total / 60);
  var sec = total % 60;
  if (min < 60) return min + "m " + (sec < 10 ? "0" + sec : sec) + "s";
  var hours = Math.floor(min / 60);
  return hours + "h " + (min % 60) + "m";
}

function renderStopButton(busy) {
  var stop = byId("chat-stop");
  if (!stop) return;
  stop.hidden = !busy;
  if (busy) {
    stop.disabled = false;
    stop.classList.remove("stopping");
  }
}

function ensureStatusTick() {
  if (statusTickTimer) return;
  statusTickTimer = setInterval(function () {
    if (busySince && state && state.bot && state.bot.status === "trabalhando") renderStatus();
  }, 1000);
}

function renderStatus() {
  var statusEl = byId("bot-status");
  var chip = byId("model-chip");
  if (state && state.bot && state.bot.name) document.title = state.bot.name;
  if (!state || !state.bot) {
    statusEl.textContent = "ocioso";
    statusEl.classList.remove("busy");
    chip.textContent = "Modelo";
    busySince = 0;
    renderStopButton(false);
    var idleMark = document.querySelector(".rail .mark");
    if (idleMark) idleMark.classList.remove("busy");
    return;
  }
  var busy = state.bot.status === "trabalhando";
  if (busy && !busySince) busySince = Date.now();
  if (!busy) busySince = 0;
  document.title = (state.bot && state.bot.name ? state.bot.name : "OPIN BOT") + " · OPIN BOT";
  var label = busy && state.bot.activity ? state.bot.activity : (state.bot.status || "ocioso");
  statusEl.textContent = busy && busySince ? label + " · " + elapsedLabel(Date.now() - busySince) : label;
  statusEl.classList.toggle("busy", busy);
  renderStopButton(busy);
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

  var pt = byId("presence-toggle");
  if (pt) {
    var active = !!(state.presence && state.presence.active);
    pt.classList.toggle("presence-active", active);
    pt.setAttribute("aria-pressed", active ? "true" : "false");
    pt.title = active ? "Modo ativo: o bot faz check-in a cada " + (state.presence.intervalMinutes || state.config.proactivity.intervalMinutes || 30) + " min. Clique para pausar" : "Modo ocioso: o bot não faz check-in por conta própria. Clique para ativar";
  }
}

// ---------- chat ----------

function scrollChatToBottom() {
  var scroller = byId("chat-scroll");
  if (scroller) scroller.scrollTop = scroller.scrollHeight;
}

function messageKey(m) {
  var att = Array.isArray(m.attachments)
    ? m.attachments.map(function (a) { return a && a.id; }).join(",")
    : "";
  return (m.role || "") + "\u0000" + (m.text || "") + "\u0000" + att;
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
    empty.appendChild(el("p", "hint", "Escreva abaixo. O bot também muda o próprio OPIN BOT pelo chat e as conversas paralelas ficam no botão do título."));
    var chips = el("div", "quick-chips");
    chips.setAttribute("role", "group");
    chips.setAttribute("aria-label", "Pedidos rápidos para o bot");
    [
      "Troque o tema para claro e a cor para verde",
      "Busque as principais notícias de agora",
      "Troque sua aparência para foguete",
      "Mude seu nome para Zeca",
      "Crie uma meta para esta semana"
    ].forEach(function (text) {
      var chip = el("button", "quick-chip", text);
      chip.type = "button";
      chip.addEventListener("click", function () { sendChat(text); });
      chips.appendChild(chip);
    });
    empty.appendChild(chips);
    log.appendChild(empty);
  }

  var lastDayKey = "";
  messages.forEach(function (m, index) {
    var key = messageKey(m);
    var fresh = sameConv && prev.keys[index] !== key;
    keys.push(key);
    var dayKey = dayKeyOf(m.ts);
    if (dayKey && dayKey !== lastDayKey) {
      log.appendChild(el("div", "chat-daysep", dayLabelOf(m.ts)));
      lastDayKey = dayKey;
    }
    if (m.role === "user") {
      var ub = el("div", "bubble user" + (fresh ? " enter" : ""), m.text);
      if (Array.isArray(m.attachments) && m.attachments.length) ub.appendChild(attachmentList(m.attachments));
      log.appendChild(ub);
      return;
    }
    var row = el("div", "msg assistant" + (fresh ? " enter" : ""));
    if (m.reasoning) row.appendChild(reasoningBlock(m.reasoning));
    var ab = el("div", "bubble assistant");
    if (m.btw) ab.appendChild(el("span", "btw-tag", "nota lateral"));
    ab.appendChild(markdownNode(m.text));
    row.appendChild(ab);
    if (m.card) row.appendChild(renderCard(m.card, m));
    if (Array.isArray(m.chatActions) && m.chatActions.length) row.appendChild(renderChatActions(m.chatActions));
    var actions = el("div", "msg-actions");
    actions.appendChild(messageActionButton("Copiar", function () { copyText(m.text, this); }));
    if (m.artifactId) {
      actions.appendChild(artifactOpenControl("Abrir artefato", m.artifactId));
    } else {
      actions.appendChild(messageActionButton("Salvar artefato", function () {
        saveMessageArtifact(m, this);
      }));
    }
    actions.appendChild(messageActionButton("Virar meta", function () {
      var title = (m.text || "").split(/\r?\n/)[0].slice(0, 80) || "Nova meta";
      postJSON("/api/goals", { title: title, detail: (m.text || "").slice(0, 600), conversationId: activeConversationId })
        .then(function () { return refreshState(); })
        .catch(function () {});
    }));
    actions.appendChild(messageActionButton("Virar ideia", function () {
      postJSON("/api/ideas", { text: (m.text || "").slice(0, 400), conversationId: activeConversationId })
        .then(function () { return refreshState(); })
        .catch(function () {});
    }));
    actions.appendChild(messageActionButton("Virar tarefa", function () {
      postJSON("/api/tasks", { text: (m.text || "").slice(0, 400), conversationId: activeConversationId })
        .then(function () { return refreshState(); })
        .catch(function () {});
    }));
    row.appendChild(actions);
    log.appendChild(row);
  });

  if (pendingItem) {
    var prow = el("div", "msg assistant");
    if (pendingItem.reasoning) prow.appendChild(liveReasoningBlock(pendingItem.reasoning));
    var pbubble = el("div", "bubble assistant");
    pbubble.textContent = pendingItem.text || "";
    if (!pendingItem.text) pbubble.classList.add("pending");
    prow.appendChild(pbubble);
    log.appendChild(prow);
    pendingItem.bubble = pbubble;
    pendingItem.reasonBox = prow.querySelector(".reasoning");
  }

  renderMermaidBlocks(log);
  chatRenderState = { convId: activeConversationId, keys: keys };
  if (nearBottom) scrollChatToBottom();
}

function reasoningBlock(text) {
  var details = el("details", "reasoning");
  details.appendChild(el("summary", null, "Raciocínio"));
  var body = el("div", "reasoning-body", text);
  details.appendChild(body);
  return details;
}

function liveReasoningBlock(text) {
  var box = el("div", "reasoning reasoning-live");
  box.setAttribute("role", "group");
  box.setAttribute("aria-label", "Raciocínio em andamento");
  box.appendChild(el("p", "reasoning-label", "Raciocínio"));
  var body = el("div", "reasoning-body", text);
  body.setAttribute("aria-live", "polite");
  box.appendChild(body);
  return box;
}

function messageActionButton(label, fn) {
  var b = el("button", "copy-btn", label);
  b.type = "button";
  b.addEventListener("click", function () {
    var fb = b.parentNode && b.parentNode.querySelector(".action-fb");
    if (!fb && b.parentNode) {
      fb = el("span", "copy-btn action-fb");
      b.parentNode.appendChild(fb);
    }
    var ret = fn.call(b);
    if (ret && typeof ret.then === "function") {
      ret.then(function () { setFeedback(fb, "Feito"); })
        .catch(function (err) { setFeedback(fb, err && err.message ? err.message : "Falhou", true); });
    }
  });
  return b;
}

function renderChatActions(list) {
  var box = el("div", "card action-card");
  var okCount = list.filter(function (item) { return item && item.ok; }).length;
  box.appendChild(el("p", "card-title", okCount ? "Alterações aplicadas no OPIN BOT" : "Alterações não aplicadas"));
  var ul = el("ul", "action-list");
  list.forEach(function (item) {
    var li = el("li", item && item.ok ? "action-ok" : "action-fail");
    li.appendChild(el("strong", null, (item && item.label) || "Ação"));
    var detail = item && item.detalhe ? String(item.detalhe) : "";
    if (detail) li.appendChild(el("span", "action-detail", detail));
    ul.appendChild(li);
  });
  box.appendChild(ul);
  return box;
}

function renderCard(card, m) {
  var box = el("div", "card");
  if (card.title) box.appendChild(el("p", "card-title", card.title));
  var list = el("ul", "card-lines");
  (card.lines || []).forEach(function (line) { list.appendChild(el("li", null, line)); });
  box.appendChild(list);
  if (m && m.artifactId) {
    box.appendChild(artifactOpenControl("Abrir artefato", m.artifactId, "card-link"));
  }
  return box;
}

function saveMessageArtifact(m, btn) {
  var title = (m.card && m.card.title) || (m.text || "").split(/\r?\n/)[0].slice(0, 80) || "Resposta";
  var content = (m.text || "") + (m.card && m.card.lines ? "\n\n" + m.card.lines.join("\n") : "");
  return postJSON("/api/artifacts", {
    title: title,
    kind: m.card ? "relatorio" : "nota",
    content: content,
    conversationId: activeConversationId
  }).then(function () {
    btn.textContent = "Artefato salvo";
    return refreshState();
  });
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
  btn.disabled = !input.value.trim() && !chatAttachments.length && !uploadingCount;
}

function attachmentHref(a) {
  var base = "/api/uploads/" + encodeURIComponent(a.id);
  return remoteToken ? base + "?token=" + encodeURIComponent(remoteToken) : base;
}

function attachmentList(list) {
  var wrap = el("div", "msg-attachments");
  list.forEach(function (a) {
    if (!a || !a.id) return;
    var link = el("a", "attach-link");
    link.href = attachmentHref(a);
    link.target = "_blank";
    link.rel = "noopener";
    if (a.type && a.type.indexOf("image/") === 0) {
      var img = document.createElement("img");
      img.className = "attach-thumb";
      img.alt = a.name || "anexo";
      img.loading = "lazy";
      img.src = link.href;
      link.appendChild(img);
    }
    link.appendChild(el("span", "attach-name", a.name || "anexo"));
    wrap.appendChild(link);
  });
  return wrap;
}

function renderAttachments() {
  var box = byId("attach-chips");
  if (!box) return;
  box.textContent = "";
  if (!chatAttachments.length && !uploadingCount) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  chatAttachments.forEach(function (a) {
    var chip = el("span", "attach-chip");
    chip.appendChild(el("span", "attach-chip-name", a.name || "anexo"));
    var rm = el("button", "attach-chip-remove", "×");
    rm.type = "button";
    rm.setAttribute("aria-label", "Remover anexo " + (a.name || ""));
    rm.addEventListener("click", function () {
      chatAttachments = chatAttachments.filter(function (x) { return x.id !== a.id; });
      renderAttachments();
      updateSendState();
    });
    chip.appendChild(rm);
    box.appendChild(chip);
  });
  if (uploadingCount) box.appendChild(el("span", "attach-chip uploading", "Enviando anexo..."));
}

function uploadFile(file) {
  if (!file) return Promise.resolve(null);
  if (file.size > 8 * 1024 * 1024) {
    setFeedback(byId("chat-feedback"), "Anexo maior que 8 MB: " + (file.name || "arquivo"), true, 6000);
    return Promise.resolve(null);
  }
  return new Promise(function (resolve) {
    var reader = new FileReader();
    reader.onerror = function () { resolve(null); };
    reader.onload = function () {
      uploadingCount += 1;
      updateSendState();
      postJSON("/api/uploads", {
        name: file.name || "anexo",
        type: file.type || "",
        data: String(reader.result || "")
      })
        .then(function (meta) {
          if (meta && meta.id) {
            chatAttachments.push(meta);
            if (meta.type && meta.type.indexOf("image/") === 0) {
              var input = byId("chat-input");
              if (input && !input.value.trim()) input.placeholder = "Pergunte algo sobre a imagem";
            }
          }
          resolve(meta);
        })
        .catch(function (err) {
          if (err && err.status === 401) showLogin();
          setFeedback(byId("chat-feedback"), err && err.message ? err.message : "Falha ao enviar o anexo", true, 6000);
          resolve(null);
        })
        .then(function () {
          uploadingCount = Math.max(0, uploadingCount - 1);
          renderAttachments();
          updateSendState();
        });
    };
    reader.readAsDataURL(file);
  });
}

function uploadFiles(fileList) {
  var files = [];
  if (fileList && fileList.length) {
    for (var i = 0; i < fileList.length; i++) files.push(fileList[i]);
  }
  return files.reduce(function (chain, file) {
    return chain.then(function () { return uploadFile(file); });
  }, Promise.resolve());
}

function sendChat(text) {
  var message = String(text || "").trim();
  if (uploadingCount) return;
  var attachments = chatAttachments.slice();
  if (!message && attachments.length) message = "Analise os anexos enviados.";
  if (!message) return;
  var conv = currentConversation();
  if (!conv) return;
  var convId = conv.id;
  var input = byId("chat-input");
  input.value = "";
  autosize(input);
  chatAttachments = [];
  renderAttachments();
  updateSendState();

  pending[convId] = { text: "", at: Date.now() };
  if (state) {
    if (!Array.isArray(conv.messages)) conv.messages = [];
    conv.messages.push({ id: "local", role: "user", text: message, ts: new Date().toISOString(), attachments: attachments });
  }
  nearBottom = true;
  renderChat();

  postJSON("/api/chat", {
    message: message,
    conversationId: convId,
    attachments: attachments.map(function (a) { return a.id; })
  })
    .then(function () { return refreshState(); })
    .catch(function () {
      delete pending[convId];
      if (!byId("chat-input").value) {
        byId("chat-input").value = message === "Analise os anexos enviados." ? "" : message;
        autosize(byId("chat-input"));
      }
      chatAttachments = attachments.concat(chatAttachments);
      renderAttachments();
      updateSendState();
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

function onChatReasoning(data) {
  if (!data) return;
  var convId = data.conversationId || "main";
  var text = data.text || "";
  if (!pending[convId]) pending[convId] = { text: "", at: Date.now() };
  pending[convId].reasoning = (pending[convId].reasoning || "") + text;
  if (convId !== activeConversationId) return;
  if (activeView !== "conversa") return;
  var item = pending[convId];
  if (item.reasonBox && item.reasonBox.parentNode) {
    var body = item.reasonBox.querySelector(".reasoning-body");
    if (body) body.textContent = item.reasoning;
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
}function openConversation(id) {
  activeConversationId = id && id !== "main" ? id : "main";
  nearBottom = true;
  closeDrawer();
  renderChat();
  renderThreads();
  renderHandoff();
  var input = byId("chat-input");
  if (activeView === "conversa" && input) input.focus();
}

// ---------- perguntas ----------

function renderQuestions() {
  var stack = byId("question-stack");
  if (!stack) return;
  stack.textContent = "";
  if (!state) return;
  var list = (state.questions || []).filter(function (q) {
    return q && q.status === "aberta" && (q.conversationId || "main") === activeConversationId;
  });
  if (!list.length) {
    stack.hidden = true;
    return;
  }
  stack.hidden = false;
  list.forEach(function (q) { stack.appendChild(questionCard(q)); });
}

function questionCard(q) {
  var card = el("div", "question-card");
  card.appendChild(el("p", "question-text", q.text || "Pergunta"));
  var fb = el("p", "feedback question-feedback");
  fb.setAttribute("role", "status");
  fb.setAttribute("aria-live", "polite");
  var busy = false;

  function answer(body) {
    if (busy) return;
    busy = true;
    postJSON("/api/questions/" + encodeURIComponent(q.id) + "/answer", body)
      .then(function () { return refreshState(); })
      .catch(function (err) {
        busy = false;
        setFeedback(fb, err && err.message ? err.message : "Falha ao responder", true);
      });
  }

  var options = q.options || [];
  if (options.length) {
    var row = el("div", "question-options");
    options.forEach(function (opt) {
      var b = el("button", "btn question-choice", opt.label || opt.id);
      b.type = "button";
      b.addEventListener("click", function () { answer({ choice: opt.id, text: "" }); });
      row.appendChild(b);
    });
    card.appendChild(row);
  }

  if (q.allowFreeText) {
    var field = el("div", "question-free");
    var label = el("label", "sr-only", "Resposta em texto");
    var areaId = "question-text-" + q.id;
    label.setAttribute("for", areaId);
    var area = el("textarea");
    area.id = areaId;
    area.rows = 2;
    area.placeholder = "Escreva a resposta";
    field.appendChild(label);
    field.appendChild(area);
    var send = el("button", "btn primary question-send", "Enviar resposta");
    send.type = "button";
    send.addEventListener("click", function () {
      var text = String(area.value || "").trim();
      if (!text) {
        setFeedback(fb, "Escreva a resposta antes de enviar", true);
        area.focus();
        return;
      }
      answer({ choice: null, text: text });
    });
    field.appendChild(send);
    card.appendChild(field);
  }

  card.appendChild(fb);
  return card;
}

// ---------- listas de trabalho (painel do agente) ----------

function dockGoalItem(goal) {
  var li = el("li", "dock-item");
  var head = el("div", "dock-item-head");
  head.appendChild(el("span", "dock-item-title", goal.title || "(sem título)"));
  head.appendChild(el("span", "dock-pct", Math.max(0, Math.min(100, goal.progress || 0)) + "%"));
  li.appendChild(head);
  var bar = el("div", "progress");
  var fill = el("span");
  fill.style.width = Math.max(0, Math.min(100, goal.progress || 0)) + "%";
  bar.appendChild(fill);
  li.appendChild(bar);
  return li;
}

function dockTaskItem(task) {
  var li = el("li", "dock-item");
  var label = el("label", "check task-check dock-check");
  var box = el("input");
  box.type = "checkbox";
  box.checked = !!task.done;
  box.addEventListener("change", function () {
    box.disabled = true;
    postJSON("/api/tasks/" + encodeURIComponent(task.id), { done: box.checked }, "PATCH")
      .then(function () { return refreshState(); })
      .catch(function () {
        box.checked = !box.checked;
        box.disabled = false;
      });
  });
  label.appendChild(box);
  label.appendChild(el("span", task.done ? "task-done" : null, task.text || ""));
  li.appendChild(label);
  return li;
}

function dockDoneItem(text) {
  var li = el("li", "dock-item dock-done-item");
  li.appendChild(el("span", "dock-check-mark", null));
  li.appendChild(el("span", "dock-done-text", text));
  return li;
}

function renderDock() {
  if (!byId("workspace-dock")) return;
  var goals = (state && state.goals) || [];
  var tasks = (state && state.tasks) || [];
  var activeGoals = goals.filter(function (g) { return g.status === "ativa"; });
  var doneGoals = goals.filter(function (g) { return g.status === "feita"; });
  var openTasks = tasks.filter(function (t) { return t.done === false; });
  var doneTasks = tasks.filter(function (t) { return t.done === true; });

  var goalsList = byId("dock-goals");
  goalsList.textContent = "";
  if (!activeGoals.length) goalsList.appendChild(el("li", "empty", "Nenhuma meta ativa."));
  activeGoals.slice(0, 4).forEach(function (g) { goalsList.appendChild(dockGoalItem(g)); });

  var openList = byId("dock-open");
  openList.textContent = "";
  if (!openTasks.length) openList.appendChild(el("li", "empty", "Nada em andamento."));
  openTasks.slice(0, 6).forEach(function (t) { openList.appendChild(dockTaskItem(t)); });

  var doneList = byId("dock-done");
  doneList.textContent = "";
  var doneItems = [];
  doneTasks.slice(0, 4).forEach(function (t) { doneItems.push(t.text || ""); });
  doneGoals.slice(0, 3).forEach(function (g) { doneItems.push(g.title || ""); });
  if (!doneItems.length) doneList.appendChild(el("li", "empty", "Nada concluído ainda."));
  doneItems.slice(0, 5).forEach(function (text) { doneList.appendChild(dockDoneItem(text)); });

  var activityList = byId("dock-activity");
  activityList.textContent = "";
  var activity = ((state && state.activity) || []).slice(-4).reverse();
  if (!activity.length) activityList.appendChild(el("li", "empty", "Sem atividade."));
  activity.forEach(function (entry) {
    var li = el("li", "dock-activity-item");
    li.appendChild(el("span", "dock-activity-text", entry.text || ""));
    li.appendChild(el("span", "dock-activity-time", formatDate(entry.ts)));
    activityList.appendChild(li);
  });
}

function syncDockLayout() {
  var dock = byId("workspace-dock");
  if (!dock) return;
  dock.classList.toggle("dock-collapsed", !dockOpen);
  var toggle = byId("dock-toggle");
  if (toggle) toggle.setAttribute("aria-expanded", dockOpen ? "true" : "false");
  var railToggle = byId("rail-agent-toggle");
  if (railToggle) railToggle.setAttribute("aria-expanded", dockOpen ? "true" : "false");
}

function toggleDock() {
  dockOpen = !dockOpen;
  syncDockLayout();
  if (dockOpen) renderDock();
}

function closeAgentPanel() {
  if (!dockOpen) return;
  dockOpen = false;
  syncDockLayout();
  try { localStorage.setItem("opin.dock", "fechado"); } catch (e) {}
}

// ---------- painel do agente ----------

var AGENT_TABS = ["lista", "aprovacoes", "identidade", "caixa"];

var AGENT_ICONS = {
  bell: ["M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9", "M13.7 21a2 2 0 0 1-3.4 0"],
  news: ["M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2Zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2", "M18 14h-8", "M15 18h-5", "M10 6h8v4h-8V6Z"],
  shield: ["M12 3l7 3v6c0 4.4-2.9 7.6-7 9-4.1-1.4-7-4.6-7-9V6z", "M9 12l2.4 2.4 4-4.4"],
  sun: ["M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z", "M12 2v2", "M12 20v2", "M4.9 4.9l1.4 1.4", "M17.7 17.7l1.4 1.4", "M2 12h2", "M20 12h2", "M4.9 19.1l1.4-1.4", "M17.7 6.3l1.4-1.4"],
  pulse: ["M22 12h-4l-3 8L9 4l-3 8H2"],
  question: ["M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z", "M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3", "M12 17h.01"],
  globe: ["M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z", "M3 12h18", "M12 3c2.5 2.3 4 5.4 4 9s-1.5 6.7-4 9c-2.5-2.3-4-5.4-4-9s1.5-6.7 4-9z"],
  check: ["M9 11l3 3 7-7", "M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"],
  file: ["M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z", "M14 2v6h6"],
  browser: ["M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z", "M3 12h18"],
  bulb: ["M9 18h6", "M10 22h4", "M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.2 1 2V17h6v-.3c0-.8.4-1.5 1-2A7 7 0 0 0 12 2z"],
  chevron: ["M6 9l6 6 6-6"]
};

function agentIcon(name, size) {
  var paths = AGENT_ICONS[name] || AGENT_ICONS.bell;
  var svg = svgIcon(paths, size || 16);
  svg.setAttribute("class", "agent-ic");
  return svg;
}

function switchAgentTab(name) {
  if (AGENT_TABS.indexOf(name) === -1) return;
  activeAgentTab = name;
  var tabs = document.querySelectorAll(".agent-tab");
  for (var i = 0; i < tabs.length; i++) {
    var on = tabs[i].getAttribute("data-agent-tab") === name;
    tabs[i].classList.toggle("active", on);
    tabs[i].setAttribute("aria-selected", on ? "true" : "false");
  }
  var panes = document.querySelectorAll(".agent-pane");
  for (var j = 0; j < panes.length; j++) {
    panes[j].classList.toggle("active", panes[j].id === "agent-pane-" + name);
  }
  var tabsBox = byId("agent-tabs");
  if (tabsBox) tabsBox.style.setProperty("--agent-tab-index", String(AGENT_TABS.indexOf(name)));
}

function toggleAgentAccordion(sectionId, headId) {
  var section = byId(sectionId);
  var head = byId(headId);
  if (!section || !head) return;
  var collapsed = section.classList.toggle("collapsed");
  head.setAttribute("aria-expanded", collapsed ? "false" : "true");
}

function setAgentConnected(connected) {
  var wrap = byId("agent-status");
  if (!wrap) return;
  wrap.classList.toggle("agent-status-off", !connected);
  var text = byId("agent-status-text");
  if (text) text.textContent = connected ? "Conectado" : "Reconectando...";
}

function agentApprovalIcon(kind) {
  if (kind === "site.add") return "globe";
  if (kind === "reminder.add") return "bell";
  if (kind === "task.add") return "check";
  if (kind === "browser.open" || kind === "browser.submit") return "browser";
  if (kind === "file.write") return "file";
  return "shield";
}

function agentApprovalImpact(a) {
  var p = a.payload || {};
  var target = a.target || "";
  if (a.kind === "site.add") return "Adicionar o site" + (target ? " " + target : "") + " à lista que o bot consulta.";
  if (a.kind === "reminder.add") return "Criar o lembrete \"" + (p.text || target || "") + "\".";
  if (a.kind === "task.add") return "Criar a tarefa \"" + (p.text || target || "") + "\".";
  if (a.kind === "browser.open") return "Abrir " + (target || "uma página") + " no navegador do bot.";
  if (a.kind === "browser.submit") return "Enviar o formulário em " + (target || "uma página") + " pelo navegador do bot.";
  if (a.kind === "file.write") return "Escrever o arquivo " + (target || "fora da memória") + ".";
  return a.note || "Ação proposta pelo bot.";
}

function agentApprovalChip(a) {
  var auto = a.status === "auto_aprovada" || a.status === "auto_negada";
  if (a.status === "aprovada" || a.status === "auto_aprovada") return { label: auto ? "Permitido · auto" : "Permitido", cls: "chip-allow" };
  if (a.status === "negada" || a.status === "auto_negada") return { label: auto ? "Negado · auto" : "Negado", cls: "chip-deny" };
  if (a.status === "expirada") return { label: "Expirada", cls: "chip-exp" };
  return { label: "Pendente", cls: "chip-wait" };
}

function renderAgentRoutines() {
  var list = byId("agent-routines");
  var title = byId("agent-routines-title");
  if (!list || !state) return;
  list.textContent = "";
  var now = new Date();
  var routines = ((state.routines) || []).filter(function (r) { return r.enabled !== false; });
  var reminders = ((state.reminders) || []).filter(function (r) { return !r.done; });
  var count = routines.length + reminders.length;
  if (title) {
    title.textContent = count === 0
      ? "Tarefas programadas"
      : count + (count === 1 ? " tarefa programada" : " tarefas programadas");
  }
  if (!count) {
    list.appendChild(el("li", "empty", "Nada programado ainda."));
    return;
  }
  routines.forEach(function (routine) {
    var li = el("li", "agent-routine");
    var top = el("div", "agent-routine-top");
    top.appendChild(el("span", "agent-routine-title", routine.title || "Rotina"));
    top.appendChild(el("span", "agent-routine-freq", routineFrequency(routine)));
    li.appendChild(top);
    var next = routine.trigger ? "Sem horário fixo" : nextRunLabel(routineNextDate(routine, now), now);
    if (next) li.appendChild(el("span", "agent-routine-next", next));
    list.appendChild(li);
  });
  reminders.forEach(function (reminder) {
    var li = el("li", "agent-routine");
    var top = el("div", "agent-routine-top");
    top.appendChild(el("span", "agent-routine-title", reminder.text || "Lembrete"));
    top.appendChild(el("span", "agent-routine-freq", "Uma vez"));
    li.appendChild(top);
    var next = reminderNextLabel(reminder, now);
    if (next) li.appendChild(el("span", "agent-routine-next", next));
    list.appendChild(li);
  });
}

function renderAgentToday() {
  var list = byId("agent-today");
  var title = byId("agent-today-title");
  if (!list || !state) return;
  list.textContent = "";
  var todayKey = dayKeyOf(new Date().toISOString());
  var entries = ((state.activity) || []).filter(function (entry) {
    return entry && entry.ts && dayKeyOf(entry.ts) === todayKey;
  });
  if (title) title.textContent = entries.length ? "Hoje · " + entries.length : "Hoje";
  if (!entries.length) {
    list.appendChild(el("li", "empty", "Nada registrado hoje ainda."));
    return;
  }
  entries.slice(-40).reverse().forEach(function (entry) {
    var li = el("li", "agent-today-item");
    li.appendChild(agentIcon("check", 14));
    li.appendChild(el("span", "agent-today-text", entry.text || ""));
    li.appendChild(el("span", "agent-today-time", formatClock(entry.ts)));
    list.appendChild(li);
  });
}

function renderAgentApprovals() {
  var list = byId("agent-approvals");
  if (!list || !state) return;
  list.textContent = "";
  var approvals = state.approvals || [];
  var history = approvals.filter(function (a) { return a.status !== "pendente"; }).slice(0, 20);
  if (!history.length) {
    list.appendChild(el("li", "empty", "Nenhuma decisão ainda."));
    return;
  }
  history.forEach(function (a) {
    var li = el("li", "agent-approval");
    var head = el("div", "agent-approval-head");
    head.appendChild(agentIcon(agentApprovalIcon(a.kind)));
    head.appendChild(el("span", "agent-approval-title", a.label || approvalKindLabel(a.kind)));
    var chip = agentApprovalChip(a);
    head.appendChild(el("span", "agent-chip " + chip.cls, chip.label));
    li.appendChild(head);
    li.appendChild(el("p", "agent-approval-impact", agentApprovalImpact(a)));
    var meta = el("div", "agent-approval-meta");
    meta.appendChild(el("span", "agent-approval-time", relativeTime(a.decidedAt || a.createdAt)));
    var more = el("button", "agent-approval-more");
    more.type = "button";
    more.setAttribute("aria-expanded", "false");
    more.setAttribute("aria-label", "Ver detalhes técnicos");
    more.appendChild(svgIcon(AGENT_ICONS.chevron, 14));
    meta.appendChild(more);
    li.appendChild(meta);
    var payload = el("pre", "agent-approval-payload");
    payload.textContent = JSON.stringify({ kind: a.kind, target: a.target || "", payload: a.payload || {}, note: a.note || "" }, null, 2);
    payload.hidden = true;
    more.addEventListener("click", function () {
      payload.hidden = !payload.hidden;
      more.setAttribute("aria-expanded", payload.hidden ? "false" : "true");
      li.classList.toggle("open", !payload.hidden);
    });
    li.appendChild(payload);
    list.appendChild(li);
  });
}

function fillAgentGradientCard(card, label, preview, iso, onEdit) {
  if (!card) return;
  card.textContent = "";
  card.appendChild(el("p", "agent-card-label", label));
  card.appendChild(el("p", "agent-card-preview", preview));
  var foot = el("div", "agent-card-foot");
  var meta = el("div", "agent-card-meta");
  meta.appendChild(el("span", "agent-card-caption", "ACESSE COM CUIDADO"));
  meta.appendChild(el("span", "agent-card-date", iso ? formatDayMonthYear(iso) : "sem registro"));
  foot.appendChild(meta);
  var edit = el("button", "agent-card-edit", "Editar");
  edit.type = "button";
  edit.addEventListener("click", onEdit);
  foot.appendChild(edit);
  card.appendChild(foot);
}

function renderAgentIdentity() {
  var box = byId("agent-identity");
  if (!box || !state) return;
  box.textContent = "";
  var name = (state.bot && state.bot.name) || "OPIN BOT";
  var row = el("div", "agent-identity-row");
  var text = el("div", "agent-identity-text");
  text.appendChild(el("p", "agent-identity-name", name));
  text.appendChild(el("p", "agent-identity-sub", "Persona, tom e idioma do bot"));
  row.appendChild(text);
  var edit = el("button", "btn mini", "Editar");
  edit.type = "button";
  edit.addEventListener("click", function () {
    switchView("config");
    switchSettingsTab("persona");
  });
  row.appendChild(edit);
  box.appendChild(row);

  var identity = state.identity || {};
  var soulFile = identity.soul || {};
  var persona = (state.config && state.config.persona) || {};
  var soulText = String(soulFile.preview || soulFile.text || "").trim();
  var soulPreview;
  if (soulText) {
    soulPreview = soulText.replace(/^#.*(\r?\n)+/, "").replace(/\s+/g, " ").trim().slice(0, 260);
  } else {
    soulPreview = (persona.tone || "Sem tom definido ainda.") + (persona.guidelines ? " " + String(persona.guidelines).replace(/\s+/g, " ").trim() : "");
    soulPreview = soulPreview.slice(0, 260);
  }
  fillAgentGradientCard(byId("agent-soul"), "SOUL", soulPreview, soulFile.updatedAt || lastActivityTs("chat_action"), openSoulEditor);

  var mem = splitMemoryMarker((state.memory || {}).main || "", "").body.replace(/\s+/g, " ").trim();
  var memPreview = mem ? mem.slice(0, 220) : "Memória vazia. O bot aprende com as conversas.";
  fillAgentGradientCard(byId("agent-memory"), "MEMÓRIA", memPreview, (identity.memoryUpdatedAt || state.memoryUpdatedAt) || lastActivityTs("memory"), function () {
    switchView("memoria");
  });
}

function loadVault() {
  var list = byId("vault-list");
  if (!list) return;
  api("/api/vault")
    .then(function (out) {
      list.textContent = "";
      var entries = (out && out.entries) || [];
      if (!entries.length) {
        list.appendChild(el("li", "empty", "Nenhuma credencial guardada."));
        return;
      }
      entries.forEach(function (entry) {
        var li = el("li", "vault-item");
        var col = el("div", "vault-col");
        col.appendChild(el("strong", "", entry.name));
        if (entry.user) col.appendChild(el("span", "hint", entry.user));
        li.appendChild(col);
        var del = el("button", "btn mini", "Remover");
        del.type = "button";
        del.addEventListener("click", function () {
          postJSON("/api/vault/" + encodeURIComponent(entry.id), {}, "DELETE")
            .then(function () { loadVault(); })
            .catch(function () { setFeedback(byId("vault-feedback"), "Falha ao remover", true); });
        });
        li.appendChild(del);
        list.appendChild(li);
      });
    })
    .catch(function () {
      list.textContent = "";
      list.appendChild(el("li", "empty", "Falha ao carregar o cofre."));
    });
}

function openSoulEditor() {
  var scrim = byId("soul-scrim");
  var area = byId("soul-text");
  if (!scrim || !area) return;
  var soul = (state && state.identity && state.identity.soul) || {};
  var initial = soul.text || soul.preview || "";
  area.value = initial;
  var fb = byId("soul-feedback");
  if (fb) {
    fb.textContent = "";
    fb.classList.remove("bad");
  }
  scrim.hidden = false;
  area.focus();
  // O estado carrega só o preview; o texto completo vem da rota ao abrir.
  api("/api/identity")
    .then(function (out) {
      if (!out || !out.soul || typeof out.soul.text !== "string") return;
      if (area.value === initial) area.value = out.soul.text;
    })
    .catch(function () {});
}

function closeSoulEditor() {
  var scrim = byId("soul-scrim");
  if (scrim) scrim.hidden = true;
}

function agentNotificationIcon(kind) {
  if (kind === "news") return "news";
  if (kind === "approval") return "shield";
  if (kind === "brief" || kind === "presence") return "sun";
  if (kind === "question") return "question";
  if (kind === "orchestrator" || kind === "orchestrator_error") return "pulse";
  return "bell";
}

function renderAgentInbox() {
  var list = byId("agent-inbox");
  if (!list || !state) return;
  list.textContent = "";
  var items = state.notifications || [];
  if (!items.length) {
    list.appendChild(el("li", "empty", "Sua caixa está limpa."));
    return;
  }
  items.slice(0, 40).forEach(function (n) {
    var li = el("li", "agent-inbox-item" + (n.read ? "" : " unread"));
    var btn = el("button", "agent-inbox-row");
    btn.type = "button";
    btn.appendChild(agentIcon(agentNotificationIcon(n.kind)));
    var col = el("span", "agent-inbox-col");
    col.appendChild(el("span", "agent-inbox-title", n.title || n.kind || "Aviso"));
    if (n.text) col.appendChild(el("span", "agent-inbox-preview", n.text));
    btn.appendChild(col);
    btn.appendChild(el("span", "agent-inbox-time", relativeTime(n.ts)));
    btn.title = "Marcar como lida" + (n.link ? " e abrir" : "");
    btn.addEventListener("click", function () {
      markNotificationRead(n.id).then(function () {
        if (n.link && byId("view-" + n.link)) switchView(n.link);
      }).catch(function () {});
    });
    li.appendChild(btn);
    list.appendChild(li);
  });
}

// Sinalização das abas: um ponto no canto quando há pendências (aprovações)
// ou não lidas (caixa). A lista do pane é a superfície única de notificações.
function setAgentTabBadge(tab, count) {
  var btn = byId("agent-tab-" + tab);
  if (!btn) return;
  var badge = btn.querySelector(".agent-tab-badge");
  if (!count) {
    if (badge) badge.remove();
    return;
  }
  if (!badge) {
    badge = el("span", "agent-tab-badge");
    badge.setAttribute("aria-hidden", "true");
    btn.appendChild(badge);
  }
}

function renderAgentPanel() {
  if (!byId("workspace-dock")) return;
  var nameEl = byId("agent-name");
  if (nameEl && state && state.bot && state.bot.name) nameEl.textContent = state.bot.name;
  renderAgentRoutines();
  renderAgentToday();
  renderAgentApprovals();
  renderAgentIdentity();
  renderAgentInbox();
  var pendingApprovals = ((state && state.approvals) || []).filter(function (a) { return a.status === "pendente"; }).length;
  var unread = ((state && state.notifications) || []).filter(function (n) { return !n.read; }).length;
  setAgentTabBadge("aprovacoes", pendingApprovals);
  setAgentTabBadge("caixa", unread);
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
  var active = document.activeElement;
  var wasInside = !!(active && drawer.contains(active));
  drawer.hidden = true;
  byId("drawer-scrim").hidden = true;
  var toggle = byId("threads-toggle");
  toggle.setAttribute("aria-expanded", "false");
  if (wasInside) toggle.focus();
}

function focusableElements(container) {
  if (!container) return [];
  var nodes = container.querySelectorAll(
    'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
  );
  var out = [];
  for (var i = 0; i < nodes.length; i++) {
    var node = nodes[i];
    if (node.hidden || node.getClientRects().length === 0) continue;
    out.push(node);
  }
  return out;
}

function trapFocusIn(ev, container) {
  var items = focusableElements(container);
  if (!items.length) {
    ev.preventDefault();
    return;
  }
  var first = items[0];
  var last = items[items.length - 1];
  var active = document.activeElement;
  var inside = container.contains(active);
  if (ev.shiftKey) {
    if (!inside || active === first) {
      ev.preventDefault();
      last.focus();
    }
  } else if (!inside || active === last) {
    ev.preventDefault();
    first.focus();
  }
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
    open.title = title + (conv.status ? " (" + conv.status + ")" : "");
    open.addEventListener("click", function () { openConversation(conv.id); });
    li.appendChild(open);
    if (conv.status && conv.status !== "ociosa") {
      li.appendChild(el("span", "thread-state", conv.status));
    }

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

function curateNews(id, action) {
  postJSON("/api/news/item/" + encodeURIComponent(id), { action: action })
    .then(function () { return refreshState(); })
    .catch(function () { setFeedback(byId("news-feedback"), "Falha ao atualizar a notícia", true); });
}

function renderNews() {
  var list = byId("news-list");
  var updated = byId("news-updated");
  list.textContent = "";
  var news = (state && state.news) || { items: [], updatedAt: null };
  var items = news.items || [];
  updated.textContent = news.updatedAt
    ? "Atualizado em " + formatDate(news.updatedAt)
    : "Ainda não buscado. Use o botão acima para buscar.";
  var savedHint = byId("news-saved-hint");
  var sourceHint = byId("news-source-hint");
  if (sourceHint) {
    var newsCfg = (state && state.config && state.config.news) || {};
    var newsTimesCfg = Array.isArray(newsCfg.times) && newsCfg.times.length ? newsCfg.times : [newsCfg.at || "08:00"];
    sourceHint.textContent = (newsCfg.sourceMode === "custom"
      ? "Fontes: personalizado (feeds ativos + buscas por prompt e interesses)."
      : "Fontes: automático (Google News pelas buscas do prompt e interesses; feeds ignorados).")
      + " Horários: " + newsTimesCfg.join(", ") + ".";
  }
  if (savedHint) {
    var savedCount = (news.saved || []).length;
    savedHint.textContent = savedCount
      ? (savedCount === 1 ? "1 notícia salva." : savedCount + " notícias salvas.")
      : "";
  }
  if (!items.length) {
    list.appendChild(el("li", "empty", "Nenhuma notícia ainda."));
    renderFeeds();
    return;
  }
  var savedIds = {};
  (news.saved || []).forEach(function (savedItem) {
    if (savedItem && savedItem.id) savedIds[savedItem.id] = true;
  });
  var likedIds = {};
  (news.liked || []).forEach(function (likedItem) {
    if (likedItem && likedItem.id) likedIds[likedItem.id] = true;
  });
  items.forEach(function (item) {
    var li = el("li", "news-item");
    if (item.image && /^https?:\/\//i.test(item.image)) {
      var img = document.createElement("img");
      img.className = "news-image";
      img.loading = "lazy";
      img.alt = "";
      img.referrerPolicy = "no-referrer";
      img.onerror = function () { if (img.parentNode) img.parentNode.removeChild(img); };
      img.src = item.image;
      li.appendChild(img);
    }
    var a = el("a", null, item.title || "(sem título)");
    a.href = /^https?:\/\//i.test(item.url || "") ? item.url : "#";
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    li.appendChild(a);
    var metaParts = [];
    if (item.source) metaParts.push(item.source);
    if (item.publishedAt) metaParts.push(formatDate(item.publishedAt));
    if (metaParts.length) li.appendChild(el("p", "news-meta", metaParts.join(" · ")));
    if (item.summary) li.appendChild(el("p", "news-summary", item.summary));
    var actions = el("div", "goal-actions");
    var talk = el("button", "btn mini", "Conversar");
    talk.type = "button";
    talk.addEventListener("click", function () {
      var input = byId("chat-input");
      if (!input) return;
      var summary = String(item.summary || "").replace(/\s+/g, " ").trim().slice(0, 160);
      var line = "Quero discutir esta notícia: \"" + (item.title || "(sem título)") + "\"." + (summary ? " Resumo: " + summary : "") + " Me dê contexto e próximos passos.";
      input.value = line;
      autosize(input);
      updateSendState();
      switchView("conversa");
      input.focus();
    });
    actions.appendChild(talk);
    if (item.id) {
      var like = el("button", "btn mini" + (likedIds[item.id] ? " primary" : ""), "Amei");
      like.type = "button";
      like.setAttribute("aria-pressed", likedIds[item.id] ? "true" : "false");
      like.addEventListener("click", function () { curateNews(item.id, "like"); });
      actions.appendChild(like);
      if (savedIds[item.id]) {
        actions.appendChild(el("span", "news-meta", "Salva"));
      } else {
        var save = el("button", "btn mini", "Salvar");
        save.type = "button";
        save.addEventListener("click", function () { curateNews(item.id, "save"); });
        actions.appendChild(save);
      }
      var hide = el("button", "btn mini", "Dispensar");
      hide.type = "button";
      hide.addEventListener("click", function () { curateNews(item.id, "hide"); });
      actions.appendChild(hide);
    }
    li.appendChild(actions);
    list.appendChild(li);
  });
  renderFeeds();
}

function renderFeeds() {
  var list = byId("feed-list");
  if (!list) return;
  list.textContent = "";
  var feeds = (state && state.feeds) || [];
  if (!feeds.length) {
    list.appendChild(el("li", "empty", "Nenhum feed cadastrado."));
    return;
  }
  feeds.forEach(function (feed) {
    var li = el("li", "site-item");
    var head = el("div", "goal-head");
    head.appendChild(el("span", "site-name", feed.name || feed.url));
    head.appendChild(el("span", "goal-pct", feed.enabled === false ? "desligado" : "ativo"));
    li.appendChild(head);
    li.appendChild(el("p", "goal-detail", feed.url));
    var actions = el("div", "goal-actions");
    var toggle = el("button", "btn mini", feed.enabled === false ? "Ativar" : "Desligar");
    toggle.type = "button";
    toggle.addEventListener("click", function () {
      postJSON("/api/feeds/" + encodeURIComponent(feed.id), { enabled: feed.enabled === false }, "PATCH")
        .then(function () { return refreshState(); })
        .catch(function () { setFeedback(byId("feed-feedback"), "Falha ao atualizar o feed", true); });
    });
    var del = el("button", "btn mini", "Excluir");
    del.type = "button";
    del.addEventListener("click", function () {
      api("/api/feeds/" + encodeURIComponent(feed.id), { method: "DELETE" })
        .then(function () { return refreshState(); })
        .catch(function () { setFeedback(byId("feed-feedback"), "Falha ao excluir o feed", true); });
    });
    actions.appendChild(toggle);
    actions.appendChild(del);
    li.appendChild(actions);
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
  var shared = !(cfg.memory && cfg.memory.shared === false);
  var text = "A conversa principal e as paralelas usam esta memória.";
  if (shared) text += " Ela está compartilhada com o Pi (~/.pi/agent).";
  else text += " Ela é privada do OPIN BOT (data/memory) e não é compartilhada com o Pi.";
  if (auto) text += " O modelo de fundo revisa e incrementa o conteúdo depois de cada resposta.";
  else text += " A revisão automática pelo modelo de fundo está desligada.";
  if (state.memoryUpdatedAt) text += " Última revisão automática em " + formatDate(state.memoryUpdatedAt) + ".";
  byId("memory-status").textContent = text;

  var files = state.memoryFiles || {};
  var pathEl = byId("memory-file-path");
  if (pathEl) {
    pathEl.textContent = files.main || files.temp
      ? "Principal: " + (files.main || "(indisponível)") + "\nTemporária: " + (files.temp || "(indisponível)")
      : "Caminhos da memória indisponíveis";
  }
  var rawEl = byId("memory-raw-content");
  if (rawEl && state.memory) {
    rawEl.textContent = "memory.md\n" + (state.memory.main || "(vazio)") + "\n\nmemorytemp.md\n" + (state.memory.temp || "(vazio)");
  }

  var openMain = byId("memory-open-main");
  if (openMain) openMain.href = "/api/memory/raw/main" + (remoteToken ? "?token=" + encodeURIComponent(remoteToken) : "");
  var openTemp = byId("memory-open-temp");
  if (openTemp) openTemp.href = "/api/memory/raw/temp" + (remoteToken ? "?token=" + encodeURIComponent(remoteToken) : "");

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

  var history = (state.memoryHistory || []).slice().reverse();
  var hSection = byId("memory-history-section");
  var hList = byId("memory-history-list");
  if (hSection && hList) {
    hList.textContent = "";
    hSection.hidden = history.length === 0;
    history.forEach(function (item) {
      var li = el("li", "history-item");
      li.appendChild(el("span", null, formatDate(item.ts) + " · " + (item.reason || "versão")));
      var restore = el("button", "btn mini", "Restaurar");
      restore.type = "button";
      restore.addEventListener("click", function () {
        postJSON("/api/memory/restore/" + encodeURIComponent(item.id), {})
          .then(function () {
            setFeedback(byId("memory-feedback"), "Versão restaurada");
            return refreshState();
          })
          .catch(function () { setFeedback(byId("memory-feedback"), "Falha ao restaurar", true); });
      });
      li.appendChild(restore);
      hList.appendChild(li);
    });
  }
}

function updateGoal(id, body) {
  var fb = byId("goal-feedback");
  setFeedback(fb, "");
  postJSON("/api/goals/" + encodeURIComponent(id), body, "PATCH")
    .then(function () {
      setFeedback(fb, "Meta atualizada");
      return refreshState();
    })
    .catch(function (err) {
      setFeedback(fb, err && err.message ? err.message : "Falha ao atualizar a meta", true);
    });
}

function deleteGoal(id) {
  var fb = byId("goal-feedback");
  setFeedback(fb, "");
  api("/api/goals/" + encodeURIComponent(id), { method: "DELETE" })
    .then(function () {
      setFeedback(fb, "Meta excluída");
      return refreshState();
    })
    .catch(function (err) {
      setFeedback(fb, err && err.message ? err.message : "Falha ao excluir a meta", true);
    });
}

function goalStatusChip(status) {
  if (status === "feita") return { label: "Concluída", cls: "chip-allow" };
  if (status === "arquivada") return { label: "Arquivada", cls: "chip-exp" };
  return { label: "Em andamento", cls: "chip-wait" };
}

function goalLiveLine(goal) {
  if (goal.detail) return String(goal.detail).replace(/\s+/g, " ").trim();
  if (goal.status === "feita") return "Concluída.";
  var pct = Math.max(0, Math.min(100, goal.progress || 0));
  if (pct > 0) return pct + "% do caminho andado.";
  return "Ainda sem progresso registrado.";
}

function goalItem(goal, group) {
  var li = el("li", "goal-item");
  var head = el("div", "goal-head");
  head.appendChild(el("span", "goal-title-text", goal.title || "(sem título)"));
  var chip = goalStatusChip(goal.status);
  head.appendChild(el("span", "agent-chip " + chip.cls, chip.label));
  li.appendChild(head);
  var live = el("p", "goal-live", goalLiveLine(goal));
  if (goal.detail) live.title = String(goal.detail);
  li.appendChild(live);

  if (group !== "arquivada") {
    var barRow = el("div", "goal-bar-row");
    var bar = el("div", "progress");
    var fill = el("span");
    fill.style.width = Math.max(0, Math.min(100, goal.progress || 0)) + "%";
    bar.appendChild(fill);
    barRow.appendChild(bar);
    barRow.appendChild(el("span", "goal-pct", (goal.progress || 0) + "%"));
    li.appendChild(barRow);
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

function ideaContractLine(idea) {
  if (idea.status === "aceita") return "Você aceitou. Fica registrada como decisão; o bot não executa nada por conta própria.";
  if (idea.status === "dispensada") return "Você dispensou. O bot não traz de volta sem você pedir.";
  return "Sugestão do bot. Nada acontece até você aceitar ou dispensar.";
}

function ideaItem(idea, isNew) {
  var li = el("li", "idea-item");
  var head = el("div", "idea-head");
  head.appendChild(agentIcon("bulb", 18));
  head.appendChild(el("p", "idea-text", idea.text || ""));
  li.appendChild(head);
  var statusLabel = idea.status === "aceita" ? "aceita" : idea.status === "dispensada" ? "dispensada" : "nova";
  li.appendChild(el("p", "idea-meta", "Ideia " + statusLabel + (idea.createdAt ? " · " + formatDayMonthYear(idea.createdAt) : "")));
  li.appendChild(el("p", "idea-contract", ideaContractLine(idea)));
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

// ---------- notificações ----------
// A superfície única é o pane Caixa do painel do agente; o header não tem sino.

function markNotificationRead(id) {
  return postJSON("/api/notifications/read", id && id !== "all" ? { id: id } : {})
    .then(function () { return refreshState(); });
}

// ---------- provedores ----------

var PROVIDER_MODEL_KEYS = ["id", "name", "input", "contextWindow", "maxTokens", "reasoning", "cost"];
var PROVIDER_COST_FIELDS = [
  { field: "costInput", key: "input" },
  { field: "costOutput", key: "output" },
  { field: "costCacheRead", key: "cacheRead" },
  { field: "costCacheWrite", key: "cacheWrite" }
];

function blankProviderModel() {
  return { id: "", name: "", input: ["text"] };
}

function cloneProviderModel(model) {
  var src = model && typeof model === "object" ? model : {};
  var out = {};
  Object.keys(src).forEach(function (key) {
    if (key === "input" || key === "cost") return;
    if (key === "__proto__" || key === "prototype" || key === "constructor") return;
    out[key] = src[key];
  });
  out.input = Array.isArray(src.input) ? src.input.slice() : ["text"];
  if (src.cost && typeof src.cost === "object" && !Array.isArray(src.cost)) {
    var cost = {};
    Object.keys(src.cost).forEach(function (key) {
      if (key === "__proto__" || key === "prototype" || key === "constructor") return;
      cost[key] = src.cost[key];
    });
    out.cost = cost;
  }
  return out;
}

function providerModelTopExtras(model) {
  var out = {};
  Object.keys(model || {}).forEach(function (key) {
    if (PROVIDER_MODEL_KEYS.indexOf(key) !== -1) return;
    if (key === "__proto__" || key === "prototype" || key === "constructor") return;
    out[key] = model[key];
  });
  return out;
}

function providerModelCostExtraKeys(model) {
  if (!model || !model.cost || typeof model.cost !== "object" || Array.isArray(model.cost)) return [];
  return Object.keys(model.cost).filter(function (key) {
    return ["input", "output", "cacheRead", "cacheWrite"].indexOf(key) === -1;
  });
}

function providerModelField(labelText, inputEl, id) {
  var field = el("div", "field");
  var label = el("label", null, labelText);
  label.setAttribute("for", id);
  field.appendChild(label);
  field.appendChild(inputEl);
  return field;
}

function providerModelTextInput(id, field, value, placeholder) {
  var input = document.createElement("input");
  input.type = "text";
  input.id = id;
  input.value = value == null ? "" : String(value);
  input.placeholder = placeholder || "";
  input.setAttribute("data-field", field);
  input.spellcheck = false;
  return input;
}

function providerModelNumberInput(id, field, value, placeholder, min, step) {
  var input = document.createElement("input");
  input.type = "number";
  input.id = id;
  input.value = value == null ? "" : String(value);
  input.placeholder = placeholder || "";
  input.min = String(min);
  if (step) input.step = String(step);
  input.inputMode = "decimal";
  input.setAttribute("data-field", field);
  return input;
}

function providerModelCheck(labelText, field, checked, disabled) {
  var label = el("label", "check");
  var input = document.createElement("input");
  input.type = "checkbox";
  input.checked = !!checked;
  input.disabled = !!disabled;
  input.setAttribute("data-field", field);
  label.appendChild(input);
  label.appendChild(el("span", null, labelText));
  return label;
}

function buildProviderModelRow(model, index) {
  var m = cloneProviderModel(model || blankProviderModel());
  var row = el("div", "model-row");
  row.setAttribute("data-index", String(index));
  var head = el("div", "model-row-head");
  head.appendChild(el("strong", "model-row-title", "Modelo " + (index + 1)));
  var remove = el("button", "btn mini model-remove", "Remover");
  remove.type = "button";
  remove.addEventListener("click", function () { removeProviderModelRow(index); });
  head.appendChild(remove);
  row.appendChild(head);

  var top = el("div", "field-row");
  var idInput = providerModelTextInput("provider-model-" + index + "-id", "id", m.id || "", "ex.: deepseek-v4.1-flash");
  idInput.maxLength = 160;
  top.appendChild(providerModelField("ID do modelo", idInput, idInput.id));
  var nameInput = providerModelTextInput("provider-model-" + index + "-name", "name", m.name || "", "Nome exibido");
  nameInput.maxLength = 120;
  top.appendChild(providerModelField("Nome", nameInput, nameInput.id));
  row.appendChild(top);

  var caps = el("div", "model-caps");
  caps.appendChild(providerModelCheck("Texto", "text", true, true));
  caps.appendChild(providerModelCheck("Visão", "image", (m.input || []).indexOf("image") !== -1, false));
  caps.appendChild(providerModelCheck("Raciocínio", "reasoning", m.reasoning === true, false));
  row.appendChild(caps);

  var grid = el("div", "model-grid");
  var ctxInput = providerModelNumberInput("provider-model-" + index + "-context", "contextWindow", m.contextWindow == null ? "" : m.contextWindow, "128000", 1, 1);
  grid.appendChild(providerModelField("Contexto (tokens)", ctxInput, ctxInput.id));
  var maxInput = providerModelNumberInput("provider-model-" + index + "-max", "maxTokens", m.maxTokens == null ? "" : m.maxTokens, "16384", 1, 1);
  grid.appendChild(providerModelField("Saída máxima (tokens)", maxInput, maxInput.id));
  var costLabels = {
    costInput: "Custo de entrada",
    costOutput: "Custo de saída",
    costCacheRead: "Cache de leitura",
    costCacheWrite: "Cache de escrita"
  };
  PROVIDER_COST_FIELDS.forEach(function (def) {
    var value = m.cost && m.cost[def.key] != null ? m.cost[def.key] : "";
    var input = providerModelNumberInput("provider-model-" + index + "-" + def.field, def.field, value, "0", 0, "any");
    grid.appendChild(providerModelField(costLabels[def.field] + " (US$/1M)", input, input.id));
  });
  row.appendChild(grid);

  var extrasField = el("div", "field model-extras-field");
  var extrasLabel = el("label", null, "Campos extras (JSON)");
  extrasLabel.setAttribute("for", "provider-model-" + index + "-extras");
  var extrasArea = document.createElement("textarea");
  extrasArea.id = "provider-model-" + index + "-extras";
  extrasArea.className = "model-extras";
  extrasArea.rows = 2;
  extrasArea.spellcheck = false;
  extrasArea.placeholder = '{"campoExtra": "valor"}';
  extrasArea.setAttribute("data-field", "extras");
  var topExtras = providerModelTopExtras(m);
  extrasArea.value = Object.keys(topExtras).length ? JSON.stringify(topExtras, null, 2) : "";
  extrasField.appendChild(extrasLabel);
  extrasField.appendChild(extrasArea);
  row.appendChild(extrasField);

  var costExtras = providerModelCostExtraKeys(m);
  if (costExtras.length) {
    row.appendChild(el("p", "hint model-extra-note", "Campos de custo extras preservados: " + costExtras.join(", ")));
  }
  return row;
}

function renderProviderModelRows() {
  var box = byId("provider-model-rows");
  if (!box) return;
  box.textContent = "";
  if (!providerModelDraft.length) {
    box.appendChild(el("p", "hint", "Nenhum modelo. Clique em Adicionar modelo."));
    return;
  }
  providerModelDraft.forEach(function (model, index) {
    box.appendChild(buildProviderModelRow(model, index));
  });
}

function collectProviderModelRows() {
  var box = byId("provider-model-rows");
  var out = [];
  var invalid = false;
  var invalidMessage = "";
  if (!box) return { models: out, invalid: invalid, invalidMessage: invalidMessage };
  var rows = box.querySelectorAll(".model-row");
  for (var i = 0; i < rows.length; i++) {
    var row = rows[i];
    var index = Number(row.getAttribute("data-index"));
    var base = providerModelDraft[index] ? cloneProviderModel(providerModelDraft[index]) : blankProviderModel();
    var idEl = row.querySelector('[data-field="id"]');
    var nameEl = row.querySelector('[data-field="name"]');
    var id = idEl ? idEl.value.trim() : "";
    var name = nameEl ? nameEl.value.trim() : "";
    base.id = id;
    base.name = name || id;
    var input = ["text"];
    var imageEl = row.querySelector('[data-field="image"]');
    if (imageEl && imageEl.checked) input.push("image");
    base.input = input;
    var reasoningEl = row.querySelector('[data-field="reasoning"]');
    if (reasoningEl && reasoningEl.checked) base.reasoning = true;
    else delete base.reasoning;

    [["contextWindow", "contextWindow", 1], ["maxTokens", "maxTokens", 1]].forEach(function (def) {
      var inputEl = row.querySelector('[data-field="' + def[0] + '"]');
      var raw = inputEl ? inputEl.value.trim() : "";
      if (raw === "") {
        delete base[def[1]];
        return;
      }
      var n = Number(raw);
      if (Number.isFinite(n) && n >= def[2]) base[def[1]] = Math.round(n);
      else {
        invalid = true;
        delete base[def[1]];
      }
    });

    var cost = {};
    if (base.cost && typeof base.cost === "object" && !Array.isArray(base.cost)) {
      Object.keys(base.cost).forEach(function (key) { cost[key] = base.cost[key]; });
    }
    PROVIDER_COST_FIELDS.forEach(function (def) {
      var inputEl = row.querySelector('[data-field="' + def.field + '"]');
      var raw = inputEl ? inputEl.value.trim() : "";
      if (raw === "") {
        if (def.key in cost) delete cost[def.key];
        return;
      }
      var n = Number(raw);
      if (Number.isFinite(n) && n >= 0) cost[def.key] = n;
      else {
        invalid = true;
        delete cost[def.key];
      }
    });
    if (Object.keys(cost).length) base.cost = cost;
    else delete base.cost;

    var extrasEl = row.querySelector('[data-field="extras"]');
    var extrasRaw = extrasEl ? extrasEl.value.trim() : "";
    Object.keys(providerModelTopExtras(base)).forEach(function (key) { delete base[key]; });
    if (extrasRaw) {
      var parsed;
      var parseOk = true;
      try {
        parsed = JSON.parse(extrasRaw);
      } catch (e) {
        parseOk = false;
      }
      if (!parseOk || !parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        invalid = true;
        invalidMessage = invalidMessage || "Campos extras do modelo precisam ser um objeto JSON";
      } else {
        Object.keys(parsed).forEach(function (key) {
          if (key === "__proto__" || key === "prototype" || key === "constructor" || PROVIDER_MODEL_KEYS.indexOf(key) !== -1) {
            invalid = true;
            invalidMessage = invalidMessage || "Campo extra não permitido: " + key;
            return;
          }
          base[key] = parsed[key];
        });
      }
    }
    out.push(base);
  }
  if (invalid && !invalidMessage) {
    invalidMessage = "Confira os números do modelo: contexto e saída acima de zero, custos iguais ou maiores que zero";
  }
  return { models: out, invalid: invalid, invalidMessage: invalidMessage };
}

function providerModelRowHasContent(model) {
  return !!(model && (
    model.name ||
    model.contextWindow != null ||
    model.maxTokens != null ||
    model.cost ||
    model.reasoning ||
    (Array.isArray(model.input) && model.input.indexOf("image") !== -1) ||
    Object.keys(providerModelTopExtras(model)).length > 0 ||
    providerModelCostExtraKeys(model).length > 0
  ));
}

function addProviderModelRow() {
  providerModelDraft = collectProviderModelRows().models;
  providerModelDraft.push(blankProviderModel());
  renderProviderModelRows();
}

function removeProviderModelRow(index) {
  providerModelDraft = collectProviderModelRows().models;
  providerModelDraft.splice(index, 1);
  renderProviderModelRows();
}

function resetProviderForm() {
  editingProvider = "";
  var nameInput = byId("provider-name");
  if (nameInput) {
    nameInput.value = "";
    nameInput.removeAttribute("readonly");
  }
  var baseInput = byId("provider-baseurl");
  if (baseInput) baseInput.value = "";
  var keyInput = byId("provider-apikey");
  if (keyInput) {
    keyInput.value = "";
    keyInput.placeholder = "Cole a chave ou deixe em branco";
  }
  providerModelDraft = [blankProviderModel()];
  renderProviderModelRows();
  var apiSel = byId("provider-api");
  if (apiSel) apiSel.value = "openai-completions";
  var clearWrap = byId("provider-clear-key-wrap");
  if (clearWrap) clearWrap.hidden = true;
  var clearBox = byId("provider-clear-key");
  if (clearBox) clearBox.checked = false;
  var submit = byId("provider-submit");
  if (submit) submit.textContent = "Adicionar provedor";
  var cancel = byId("provider-cancel");
  if (cancel) cancel.hidden = true;
}

function editProvider(name) {
  var list = providersCache || [];
  var p = null;
  for (var i = 0; i < list.length; i++) {
    if (list[i].name === name) { p = list[i]; break; }
  }
  if (!p) return;
  editingProvider = p.name;
  var nameInput = byId("provider-name");
  if (nameInput) {
    nameInput.value = p.name;
    nameInput.setAttribute("readonly", "readonly");
  }
  setVal("provider-baseurl", p.baseUrl || "");
  var apiSel = byId("provider-api");
  if (apiSel) apiSel.value = p.api || "openai-completions";
  var keyInput = byId("provider-apikey");
  if (keyInput) {
    keyInput.value = "";
    keyInput.placeholder = p.hasKey ? "Chave salva (termina em " + (p.apiKeyLast4 || "????") + "); deixe em branco para manter" : "Sem chave salva";
  }
  providerModelDraft = (p.models || []).map(cloneProviderModel);
  if (!providerModelDraft.length) providerModelDraft = [blankProviderModel()];
  renderProviderModelRows();
  var clearWrap = byId("provider-clear-key-wrap");
  if (clearWrap) clearWrap.hidden = !p.hasKey;
  var clearBox = byId("provider-clear-key");
  if (clearBox) clearBox.checked = false;
  var submit = byId("provider-submit");
  if (submit) submit.textContent = "Salvar alterações";
  var cancel = byId("provider-cancel");
  if (cancel) cancel.hidden = false;
  setFeedback(byId("provider-feedback"), "");
  switchSettingsTab("provedores");
}

function renderProviders() {
  var list = byId("provider-list");
  if (!list) return;
  list.textContent = "";
  if (!providersCache) {
    list.appendChild(el("li", "empty", "Carregando provedores..."));
    return;
  }
  if (!providersCache.length) {
    list.appendChild(el("li", "empty", "Nenhum provedor cadastrado."));
    return;
  }
  providersCache.forEach(function (p) {
    var li = el("li", "goal-item");
    var head = el("div", "goal-head");
    head.appendChild(el("span", "site-name", p.name));
    head.appendChild(el("span", "goal-pct", (p.api || "openai-completions") + (p.hasKey ? " · chave ..." + (p.apiKeyLast4 || "") : " · sem chave")));
    li.appendChild(head);
    li.appendChild(el("p", "goal-detail", p.baseUrl || ""));
    var modelText = (p.models || []).map(function (m) {
      var caps = (m.input || ["text"]).join("+");
      return (m.id || "") + " (" + caps + (m.contextWindow ? ", " + m.contextWindow + " tokens" : "") + ")";
    }).join("; ");
    if (modelText) li.appendChild(el("p", "goal-detail", modelText));
    var actions = el("div", "goal-actions");
    var edit = el("button", "btn mini", "Editar");
    edit.type = "button";
    edit.addEventListener("click", function () { editProvider(p.name); });
    var del = el("button", "btn mini", "Excluir");
    del.type = "button";
    del.addEventListener("click", function () {
      api("/api/providers/" + encodeURIComponent(p.name), { method: "DELETE" })
        .then(function () {
          if (editingProvider === p.name) resetProviderForm();
          models = null;
          modelsLoadedAt = 0;
          setFeedback(byId("provider-feedback"), "Provedor removido");
          return Promise.all([loadProviders(), loadModels(true), refreshState()]);
        })
        .catch(function (err) { setFeedback(byId("provider-feedback"), err && err.message ? err.message : "Falha ao excluir o provedor", true); });
    });
    actions.appendChild(edit);
    actions.appendChild(del);
    li.appendChild(actions);
    list.appendChild(li);
  });
}

function loadProviders() {
  return api("/api/providers")
    .then(function (data) {
      providersCache = Array.isArray(data && data.providers) ? data.providers : [];
      renderProviders();
      renderModelCapabilities();
    })
    .catch(function () {
      if (!providersCache) providersCache = [];
      renderProviders();
      renderModelCapabilities();
    });
}

function findModelMeta(provider, model) {
  var list = providersCache || [];
  for (var i = 0; i < list.length; i++) {
    if (list[i].name !== provider) continue;
    var models = list[i].models || [];
    for (var j = 0; j < models.length; j++) {
      if (models[j].id === model) return models[j];
    }
  }
  return null;
}

function formatTokens(n) {
  var num = Number(n) || 0;
  if (num >= 1000000) return (num / 1000000).toFixed(num % 1000000 === 0 ? 0 : 1) + "M";
  if (num >= 1000) return Math.round(num / 1000) + "k";
  return String(num);
}

function renderModelCapabilities() {
  var box = byId("model-capabilities");
  if (!box || !state) return;
  box.textContent = "";
  var cfgModel = (state.config && state.config.model) || {};
  var chat = cfgModel.chat || {};
  if (modelFormDirty) {
    chat = { provider: val("model-chat-provider") || chat.provider, model: val("model-chat-model") || chat.model };
  }
  var meta = findModelMeta(chat.provider, chat.model);
  var hasImage = meta ? (meta.input || []).indexOf("image") !== -1 : /(vl|vision|omni|4o|gemini)/i.test(chat.model || "");
  var effort = val("model-effort") || cfgModel.effort || "medium";
  var chips = [];
  chips.push({ label: (chat.provider ? chat.provider + "/" : "") + (chat.model || "sem modelo"), cls: "cap-model" });
  chips.push({ label: "Texto", cls: "cap-yes" });
  chips.push({ label: hasImage ? "Visão" : "Sem visão", cls: hasImage ? "cap-yes" : "cap-no" });
  if (meta && meta.reasoning) chips.push({ label: "Raciocínio", cls: "cap-yes" });
  if (meta && meta.contextWindow) chips.push({ label: "Contexto " + formatTokens(meta.contextWindow), cls: "cap-info" });
  if (meta && meta.maxTokens) chips.push({ label: "Saída " + formatTokens(meta.maxTokens), cls: "cap-info" });
  chips.push({ label: "Esforço " + effort, cls: "cap-info" });
  chips.forEach(function (c) {
    box.appendChild(el("span", "cap-chip " + (c.cls || ""), c.label));
  });
  if (!meta) {
    box.appendChild(el("span", "hint cap-note", providersCache === null
      ? "Carregando metadados de models.json..."
      : "Sem metadados em models.json para este modelo; visão inferida pelo nome."));
  }
}

// ---------- tempos múltiplos ----------

function normalizeTimeInput(value) {
  var m = /^(\d{1,2}):(\d{2})$/.exec(String(value || "").trim());
  if (!m) return "";
  var h = Number(m[1]);
  var mi = Number(m[2]);
  if (!isFinite(h) || !isFinite(mi) || h > 23 || mi > 59) return "";
  return ("0" + h).slice(-2) + ":" + ("0" + mi).slice(-2);
}

function addTimeToList(listName, value) {
  var norm = normalizeTimeInput(value);
  if (!norm) return false;
  var list = listName === "news" ? newsTimesDraft : briefTimesDraft;
  if (list.indexOf(norm) === -1) list.push(norm);
  list.sort();
  if (list.length > 12) list.length = 12;
  renderTimeChips();
  return true;
}

function renderTimeChips() {
  var pairs = [
    { id: "news-times-list", list: newsTimesDraft },
    { id: "briefing-times-list", list: briefTimesDraft }
  ];
  pairs.forEach(function (pair) {
    var box = byId(pair.id);
    if (!box) return;
    box.textContent = "";
    if (!pair.list.length) {
      box.appendChild(el("span", "hint", "Nenhum horário; será usado 08:00."));
      return;
    }
    pair.list.forEach(function (t) {
      var chip = el("span", "time-chip");
      chip.appendChild(el("span", null, t));
      var rm = el("button", "time-chip-remove", "×");
      rm.type = "button";
      rm.setAttribute("aria-label", "Remover horário " + t);
      rm.addEventListener("click", function () {
        var list = pair.id === "news-times-list" ? newsTimesDraft : briefTimesDraft;
        var idx = list.indexOf(t);
        if (idx !== -1) list.splice(idx, 1);
        renderTimeChips();
      });
      chip.appendChild(rm);
      box.appendChild(chip);
    });
  });
}

// ---------- configurações ----------

function renderConfig() {
  if (!state) return;
  var cfg = state.config || {};
  var news = cfg.news || {};

  setVal("config-prompt", news.prompt || "");
  setVal("config-interests", news.interests || "");
  setVal("config-at", news.at || "08:00");
  setVal("news-prompt-inline", news.prompt || "");
  setVal("news-interests-inline", news.interests || "");
  var sourceSel = byId("news-source-mode");
  if (sourceSel && document.activeElement !== sourceSel) {
    sourceSel.value = news.sourceMode === "custom" ? "custom" : "auto";
  }

  var newsTimes = Array.isArray(news.times) && news.times.length ? news.times : [news.at || "08:00"];
  var newsSig = newsTimes.join(",");
  if (newsSig !== newsTimesSig) {
    newsTimesSig = newsSig;
    newsTimesDraft = newsTimes.slice();
  }

  var enabled = byId("config-enabled");
  if (enabled && document.activeElement !== enabled) enabled.checked = !!news.enabled;

  var auto = byId("config-memory-auto");
  if (auto && document.activeElement !== auto) {
    auto.checked = !(cfg.memory && cfg.memory.autoUpdate === false);
  }
  var sharedBox = byId("config-memory-shared");
  if (sharedBox && document.activeElement !== sharedBox) {
    sharedBox.checked = !(cfg.memory && cfg.memory.shared === false);
  }

  var persona = cfg.persona || {};
  setVal("persona-name", persona.name || "");
  setVal("persona-language", persona.language || "");
  setVal("persona-tone", persona.tone || "");
  setVal("persona-guidelines", persona.guidelines || "");

  var briefing = cfg.briefing || {};
  var briefingOn = byId("briefing-enabled");
  if (briefingOn && document.activeElement !== briefingOn) briefingOn.checked = !!briefing.enabled;
  setVal("briefing-at", briefing.at || "08:00");
  var briefTimes = Array.isArray(briefing.times) && briefing.times.length ? briefing.times : [briefing.at || "08:00"];
  var briefSig = briefTimes.join(",");
  if (briefSig !== briefTimesSig) {
    briefTimesSig = briefSig;
    briefTimesDraft = briefTimes.slice();
  }
  renderTimeChips();
  var pro = cfg.proactivity || {};
  var level = byId("proactivity-level");
  if (level && document.activeElement !== level) level.value = pro.level || "normal";
  var quiet = pro.quietHours || ["23:00", "07:00"];
  setVal("quiet-start", quiet[0] || "23:00");
  setVal("quiet-end", quiet[1] || "07:00");
  setVal("proactivity-cap", pro.dailyCap == null ? 5 : pro.dailyCap);
  var proActive = byId("proactivity-active");
  if (proActive && document.activeElement !== proActive) proActive.checked = pro.active === true;
  setVal("proactivity-interval", pro.intervalMinutes == null ? 30 : pro.intervalMinutes);

  var sandbox = cfg.sandbox || {};
  var research = byId("sandbox-research");
  var toolsBox = byId("sandbox-tools");
  if (toolsBox && document.activeElement !== toolsBox) toolsBox.checked = sandbox.tools !== false;
  if (research && document.activeElement !== research) research.checked = sandbox.researchEnabled !== false;
  setVal("sandbox-maxbytes", sandbox.maxFetchBytes || 200000);
  setVal("sandbox-timeout", sandbox.timeoutMs || 8000);
  var browserCfg = cfg.browser || {};
  setVal("browser-attach", browserCfg.attachUrl || "");
  var groupBox = byId("browser-group");
  if (groupBox && document.activeElement !== groupBox) groupBox.checked = browserCfg.groupTabs === true;
  var policyCfg = (cfg.approval && cfg.approval.policy) || {};
  setVal("policy-connectors", policyCfg.connectors === "always" ? "always" : "some");
  setVal("policy-web", policyCfg.web === "always" ? "always" : "some");
  var countsEl = byId("permissions-counts");
  if (countsEl && state) {
    var pendingApprovals = (state.approvals || []).filter(function (a) { return a && a.status === "pendente"; }).length;
    var openTasks = (state.tasks || []).filter(function (t) { return t && !t.done; }).length;
    countsEl.textContent =
      "Sites " + (state.sites || []).length +
      ", tarefas " + openTasks +
      ", rotinas " + (state.routines || []).length +
      ", regras " + (state.rules || []).length +
      ", aprovações pendentes " + pendingApprovals + ".";
  }
  var deviceInfo = byId("device-info");
  if (deviceInfo && state) {
    var srv = cfg.server || {};
    var rem = cfg.remote || {};
    deviceInfo.textContent =
      "Servidor em " + (srv.host || "127.0.0.1") + ":" + (srv.port || 4780) +
      ". Acesso remoto " + (rem.enabled ? "ligado, exige token." : "desligado; só esta máquina acessa.") +
      " Este é o dispositivo atual.";
  }

  var remote = cfg.remote || {};
  var remoteOn = byId("remote-enabled");
  if (remoteOn && document.activeElement !== remoteOn) remoteOn.checked = !!remote.enabled;
  setVal("remote-token", remote.token || "");

  renderCostForm();
  syncMascotControls();

  var effortSel = byId("model-effort");
  if (effortSel && document.activeElement !== effortSel && !modelFormDirty) {
    effortSel.value = ((cfg.model || {}).effort || "medium");
  }
  renderModelSelects();
  renderModelCapabilities();
}

function renderCostForm() {
  if (!state || costFormDirty) return;
  var cfg = state.config || {};
  var model = cfg.model || {};
  setVal("cost-cap", model.dailyCapUsd == null ? 0 : model.dailyCapUsd);
  setVal("cost-prices", JSON.stringify(model.prices || {}, null, 2));
  var rows = byId("fallback-rows");
  if (rows && !rows.contains(document.activeElement)) {
    rows.textContent = "";
    (model.fallbacks || []).forEach(function (item) { addFallbackRow(item.provider, item.model); });
  }
  var usage = state.usageToday || { calls: 0, tokensIn: 0, tokensOut: 0, costUsd: 0 };
  var cap = Number(model.dailyCapUsd) || 0;
  var summary = byId("cost-summary");
  if (summary) {
    var capText = cap > 0 ? "US$ " + Number(usage.costUsd || 0).toFixed(4) + " de US$ " + cap.toFixed(2) : "US$ " + Number(usage.costUsd || 0).toFixed(4) + " (sem teto)";
    var byProvider = {};
    (state.usage || []).forEach(function (entry) {
      if (!entry || !entry.provider) return;
      var row = byProvider[entry.provider] || { calls: 0, cost: 0 };
      row.calls += 1;
      row.cost += Number(entry.costUsd) || 0;
      byProvider[entry.provider] = row;
    });
    var providerText = Object.keys(byProvider)
      .map(function (key) { return { name: key, calls: byProvider[key].calls, cost: byProvider[key].cost }; })
      .sort(function (a, b) { return b.cost - a.cost || b.calls - a.calls; })
      .slice(0, 4)
      .map(function (row) { return row.name + " " + row.calls + " chamada(s) US$ " + row.cost.toFixed(4); })
      .join("; ");
    summary.textContent = "Hoje: " + (usage.calls || 0) + " chamada(s), " + (usage.tokensIn || 0) + " tokens de entrada, " + (usage.tokensOut || 0) + " de saída, " + capText + "." + (providerText ? " Por provedor: " + providerText + "." : "");
  }
  var list = byId("usage-list");
  if (list) {
    list.textContent = "";
    var recent = (state.usage || []).slice(-10).reverse();
    if (!recent.length) list.appendChild(el("li", null, "Nenhuma chamada registrada ainda."));
    recent.forEach(function (u) {
      list.appendChild(el("li", null, formatDate(u.ts) + " · " + (u.role || "chat") + " · " + (u.provider ? u.provider + "/" : "") + (u.model || "") + " · " + (u.ok ? "ok" : "falhou") + " · US$ " + Number(u.costUsd || 0).toFixed(4) + (u.note ? " · " + u.note : "")));
    });
  }
}

function addFallbackRow(provider, model) {
  var rows = byId("fallback-rows");
  if (!rows) return;
  if (rows.children.length >= 5) return;
  var row = el("div", "field-row fallback-row");
  var pField = el("div", "field");
  pField.appendChild(el("label", null, "Provider"));
  var pInput = el("input");
  pInput.type = "text";
  pInput.className = "fb-provider";
  pInput.placeholder = "antseed";
  pInput.value = provider || "";
  pField.appendChild(pInput);
  row.appendChild(pField);
  var mField = el("div", "field");
  mField.appendChild(el("label", null, "Modelo"));
  var mInput = el("input");
  mInput.type = "text";
  mInput.className = "fb-model";
  mInput.placeholder = "deepseek-v4.1-flash";
  mInput.value = model || "";
  mField.appendChild(mInput);
  row.appendChild(mField);
  var remove = el("button", "icon-btn", "×");
  remove.type = "button";
  remove.setAttribute("aria-label", "Remover reserva");
  remove.addEventListener("click", function () {
    costFormDirty = true;
    rows.removeChild(row);
  });
  row.appendChild(remove);
  rows.appendChild(row);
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
    renderModelCapabilities();
    return Promise.resolve();
  }
  var fb = byId("model-feedback");
  return api("/api/models")
    .then(function (data) {
      models = Array.isArray(data && data.groups) ? data.groups : [];
      modelsLoadedAt = Date.now();
      renderModelSelects();
      renderModelCapabilities();
      if (data && data.error && fb) setFeedback(fb, "Aviso ao listar modelos: " + data.error, true, 6000);
    })
    .catch(function () {
      if (!models) models = [];
      modelsLoadedAt = Date.now();
      renderModelSelects();
      renderModelCapabilities();
      if (fb) setFeedback(fb, "Não foi possível carregar a lista de modelos", true);
    });
}

// ---------- aprovações ----------

function approvalKindLabel(kind) {
  if (kind === "site.add") return "Site";
  if (kind === "reminder.add") return "Lembrete";
  if (kind === "task.add") return "Tarefa";
  return String(kind || "");
}

function approvalDetail(approval) {
  var p = approval.payload || {};
  if (approval.kind === "site.add") return p.url || "";
  return p.text || "";
}

function decideApproval(id, decision) {
  var fb = byId("approval-feedback");
  var rememberBox = byId("approval-remember");
  postJSON("/api/approvals/" + encodeURIComponent(id), {
    decision: decision,
    remember: !!(rememberBox && rememberBox.checked)
  })
    .then(function () {
      setFeedback(fb, decision === "approve" ? "Ação aprovada" : "Ação negada");
      return refreshState();
    })
    .catch(function (err) {
      setFeedback(fb, err && err.message ? err.message : "Falha ao decidir", true);
    });
}

function approvalStatusLabel(status) {
  if (status === "aprovada") return "aprovada";
  if (status === "negada") return "negada";
  if (status === "auto_aprovada") return "auto aprovada";
  if (status === "auto_negada") return "auto negada";
  if (status === "pendente") return "pendente";
  return status || "";
}

function approvalItem(a, pending) {
  var li = el("li", "goal-item");
  var head = el("div", "goal-head");
  head.appendChild(el("span", null, a.label || approvalKindLabel(a.kind)));
  head.appendChild(el("span", "goal-pct", pending ? approvalKindLabel(a.kind) : approvalStatusLabel(a.status)));
  li.appendChild(head);
  var detail = approvalDetail(a);
  if (detail) li.appendChild(el("p", "goal-detail", detail));
  var meta = (a.createdAt ? formatDate(a.createdAt) : "");
  if (a.note) meta += (meta ? " · " : "") + a.note;
  if (meta) li.appendChild(el("p", "news-meta", meta));
  if (pending) {
    var actions = el("div", "goal-actions");
    var approve = el("button", "btn mini primary", "Aprovar");
    approve.type = "button";
    approve.addEventListener("click", function () { decideApproval(a.id, "approve"); });
    var deny = el("button", "btn mini", "Negar");
    deny.type = "button";
    deny.addEventListener("click", function () { decideApproval(a.id, "deny"); });
    actions.appendChild(approve);
    actions.appendChild(deny);
    li.appendChild(actions);
  }
  return li;
}

function renderApprovals() {
  var pendingList = byId("approval-pending");
  if (!pendingList) return;
  var approvals = (state && state.approvals) || [];
  var pending = approvals.filter(function (a) { return a.status === "pendente"; });
  var history = approvals.filter(function (a) { return a.status !== "pendente"; }).slice(0, 20);

  pendingList.textContent = "";
  if (!pending.length) pendingList.appendChild(el("li", "empty", "Nenhuma aprovação pendente."));
  pending.forEach(function (a) { pendingList.appendChild(approvalItem(a, true)); });

  var historyList = byId("approval-history");
  historyList.textContent = "";
  if (!history.length) historyList.appendChild(el("li", "empty", "Nenhuma decisão ainda."));
  history.forEach(function (a) { historyList.appendChild(approvalItem(a, false)); });

  var ruleList = byId("rule-list");
  ruleList.textContent = "";
  var rules = (state && state.rules) || [];
  if (!rules.length) ruleList.appendChild(el("li", null, "Nenhuma regra permanente."));
  rules.forEach(function (rule) {
    var li = el("li", "history-item");
    li.appendChild(el("span", null, (rule.decision === "allow" ? "permitir" : "negar") + " " + approvalKindLabel(rule.kind === "*" ? "qualquer" : rule.kind) + " quando o alvo casa com \"" + (rule.pattern || "*") + "\""));
    var del = el("button", "btn mini", "Excluir");
    del.type = "button";
    del.addEventListener("click", function () {
      api("/api/rules/" + encodeURIComponent(rule.id), { method: "DELETE" })
        .then(function () { return refreshState(); })
        .catch(function () { setFeedback(byId("approval-feedback"), "Falha ao excluir a regra", true); });
    });
    li.appendChild(del);
    ruleList.appendChild(li);
  });

  var auditList = byId("audit-list");
  auditList.textContent = "";
  var audit = ((state && state.audit) || []).slice(0, 15);
  if (!audit.length) auditList.appendChild(el("li", null, "Nada auditado ainda."));
  audit.forEach(function (entry) {
    auditList.appendChild(el("li", null, formatDate(entry.ts) + " · " + entry.actor + " " + entry.action + (entry.target ? " · " + entry.target : "") + (entry.detail ? " · " + entry.detail : "")));
  });
}

// ---------- pesquisa ----------

function researchStatusLabel(status) {
  if (status === "concluida") return "concluída";
  if (status === "executando") return "executando";
  if (status === "erro") return "erro";
  return status || "";
}

function renderResearch() {
  var list = byId("research-list");
  if (!list) return;
  list.textContent = "";
  var jobs = (state && state.research) || [];
  if (!jobs.length) {
    list.appendChild(el("li", "empty", "Nenhuma pesquisa ainda."));
    return;
  }
  jobs.forEach(function (job) {
    var li = el("li", "goal-item");
    var head = el("div", "goal-head");
    head.appendChild(el("span", null, job.query || "(sem consulta)"));
    head.appendChild(el("span", "goal-pct", researchStatusLabel(job.status)));
    li.appendChild(head);
    var sourceCount = typeof job.sourceCount === "number" ? job.sourceCount : (job.sources ? job.sources.length : 0);
    var itemCount = typeof job.itemCount === "number" ? job.itemCount : (job.items ? job.items.length : 0);
    li.appendChild(el("p", "news-meta", formatDate(job.createdAt) + (sourceCount ? " · " + sourceCount + " fonte(s)" : "") + (itemCount ? " · " + itemCount + " item(ns)" : "")));
    if (job.error) li.appendChild(el("p", "goal-detail", job.error));
    if (job.summary) li.appendChild(el("pre", "research-summary", job.summary));
    var actions = el("div", "goal-actions");
    if (job.artifactId) {
      actions.appendChild(artifactOpenControl("Abrir relatório", job.artifactId, "btn mini"));
    }
    var del = el("button", "btn mini", "Excluir");
    del.type = "button";
    del.addEventListener("click", function () {
      api("/api/research/" + encodeURIComponent(job.id), { method: "DELETE" })
        .then(function () { return refreshState(); })
        .catch(function () { setFeedback(byId("research-feedback"), "Falha ao excluir a pesquisa", true); });
    });
    actions.appendChild(del);
    li.appendChild(actions);
    list.appendChild(li);
  });
}

// ---------- atividade ----------

function renderActivity() {
  var list = byId("activity-list");
  if (!list) return;
  var usage = (state && state.usageToday) || { calls: 0, costUsd: 0 };
  var cfg = (state && state.config) || {};
  var cap = Number(cfg.model && cfg.model.dailyCapUsd) || 0;
  var interruptions = (state && state.interruptionsToday) || 0;
  var capBrief = Number(cfg.proactivity && cfg.proactivity.dailyCap);
  if (!isFinite(capBrief)) capBrief = 0;
  var summary = byId("activity-summary");
  if (summary) {
    summary.textContent = "Hoje: " + (usage.calls || 0) + " chamada(s) ao modelo, US$ " + Number(usage.costUsd || 0).toFixed(4) + (cap > 0 ? " de US$ " + cap.toFixed(2) : " sem teto") + ". Interrupções proativas: " + interruptions + (capBrief > 0 ? " de " + capBrief : "") + ".";
  }
  list.textContent = "";
  var activity = ((state && state.activity) || []).slice().reverse();
  if (!activity.length) {
    list.appendChild(el("li", null, "Nada aconteceu ainda."));
    return;
  }
  activity.slice(0, 120).forEach(function (entry) {
    list.appendChild(el("li", null, formatDate(entry.ts) + " · " + entry.text));
  });
}

// ---------- tarefas ----------

function conversationLabel(id) {
  if (!id) return "";
  if (id === "main") return "principal";
  var list = conversations();
  for (var i = 0; i < list.length; i++) {
    if (list[i].id === id) return conversationTitle(list[i]);
  }
  return id;
}

function renderTasks() {
  var list = byId("task-list");
  if (!list) return;
  list.textContent = "";
  var tasks = (state && state.tasks) || [];
  if (!tasks.length) {
    list.appendChild(el("li", "empty", "Nenhuma tarefa ainda."));
    return;
  }
  tasks.forEach(function (task) {
    var li = el("li", "site-item");
    var label = el("label", "check task-check");
    var box = el("input");
    box.type = "checkbox";
    box.checked = !!task.done;
    box.addEventListener("change", function () {
      postJSON("/api/tasks/" + encodeURIComponent(task.id), { done: box.checked }, "PATCH")
        .then(function () { return refreshState(); })
        .catch(function () {
          box.checked = !box.checked;
          setFeedback(byId("task-feedback"), "Falha ao atualizar a tarefa", true);
        });
    });
    label.appendChild(box);
    var text = el("span", task.done ? "task-done" : null, task.text || "");
    label.appendChild(text);
    li.appendChild(label);
    if (task.conversationId) li.appendChild(el("p", "news-meta", "Ligada à conversa " + conversationLabel(task.conversationId)));
    var actions = el("div", "goal-actions");
    var del = el("button", "btn mini", "Excluir");
    del.type = "button";
    del.addEventListener("click", function () {
      api("/api/tasks/" + encodeURIComponent(task.id), { method: "DELETE" })
        .then(function () { return refreshState(); })
        .catch(function () { setFeedback(byId("task-feedback"), "Falha ao excluir a tarefa", true); });
    });
    actions.appendChild(del);
    li.appendChild(actions);
    list.appendChild(li);
  });
}

// ---------- rotinas ----------

function dayNames(days) {
  var names = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
  if (!days || !days.length) return "todos os dias";
  return days.map(function (d) { return names[d] || String(d); }).join(", ");
}

function renderRoutines() {
  var list = byId("routine-list");
  if (!list) return;
  list.textContent = "";
  var routines = (state && state.routines) || [];
  if (!routines.length) {
    list.appendChild(el("li", "empty", "Nenhuma rotina cadastrada."));
    return;
  }
  routines.forEach(function (routine) {
    var li = el("li", "goal-item");
    var head = el("div", "goal-head");
    head.appendChild(el("span", null, routine.title));
    head.appendChild(el("span", "goal-pct", routine.at + " · " + (routine.enabled ? "ativa" : "desligada")));
    li.appendChild(head);
    li.appendChild(el("p", "news-meta", dayNames(routine.days) + (routine.lastRunDate ? " · última execução " + routine.lastRunDate : "")));
    if (routine.instruction) li.appendChild(el("p", "goal-detail", routine.instruction));
    var actions = el("div", "goal-actions");
    var run = el("button", "btn mini primary", "Executar agora");
    run.type = "button";
    run.addEventListener("click", function () {
      var fb = byId("routine-feedback");
      postJSON("/api/routines/" + encodeURIComponent(routine.id) + "/run", {})
        .then(function () { setFeedback(fb, "Rotina iniciada: " + routine.title); })
        .catch(function () { setFeedback(fb, "Falha ao iniciar a rotina", true); });
    });
    var toggle = el("button", "btn mini", routine.enabled ? "Desligar" : "Ativar");
    toggle.type = "button";
    toggle.addEventListener("click", function () {
      postJSON("/api/routines/" + encodeURIComponent(routine.id), { enabled: !routine.enabled }, "PATCH")
        .then(function () { return refreshState(); })
        .catch(function () { setFeedback(byId("routine-feedback"), "Falha ao atualizar a rotina", true); });
    });
    var del = el("button", "btn mini", "Excluir");
    del.type = "button";
    del.addEventListener("click", function () {
      api("/api/routines/" + encodeURIComponent(routine.id), { method: "DELETE" })
        .then(function () { return refreshState(); })
        .catch(function () { setFeedback(byId("routine-feedback"), "Falha ao excluir a rotina", true); });
    });
    actions.appendChild(run);
    actions.appendChild(toggle);
    actions.appendChild(del);
    li.appendChild(actions);
    list.appendChild(li);
  });
}

// ---------- especialistas ----------

function renderExperts() {
  var list = byId("expert-list");
  if (!list) return;
  list.textContent = "";
  var experts = (state && state.experts) || [];
  if (!experts.length) {
    list.appendChild(el("li", "empty", "Nenhum especialista cadastrado."));
    return;
  }
  experts.forEach(function (expert) {
    var li = el("li", "goal-item");
    var head = el("div", "goal-head");
    head.appendChild(el("span", null, expert.name));
    head.appendChild(el("span", "goal-pct", expert.builtin ? "padrão" : "personalizado"));
    li.appendChild(head);
    if (expert.instructions) li.appendChild(el("p", "goal-detail", expert.instructions));
    var actions = el("div", "goal-actions");
    var del = el("button", "btn mini", "Excluir");
    del.type = "button";
    del.addEventListener("click", function () {
      api("/api/experts/" + encodeURIComponent(expert.id), { method: "DELETE" })
        .then(function () { return refreshState(); })
        .catch(function () { setFeedback(byId("expert-feedback"), "Falha ao excluir o especialista", true); });
    });
    actions.appendChild(del);
    li.appendChild(actions);
    list.appendChild(li);
  });
}

// ---------- handoff da conversa ----------

function renderHandoff() {
  var form = byId("handoff-form");
  if (!form) return;
  var conv = currentConversation();
  if (!conv) return;
  var statusSel = byId("handoff-status");
  if (statusSel && document.activeElement !== statusSel) statusSel.value = conv.status || "ociosa";
  setVal("handoff-goal", conv.goal || "");
  setVal("handoff-next", conv.nextStep || "");
  var expertSel = byId("handoff-expert");
  if (expertSel) {
    var experts = (state && state.experts) || [];
    var ids = [""].concat(experts.map(function (e) { return e.id; }));
    var sig = ids.join("|");
    if (expertSel._sig !== sig) {
      expertSel._sig = sig;
      expertSel.textContent = "";
      var none = document.createElement("option");
      none.value = "";
      none.textContent = "Nenhum";
      expertSel.appendChild(none);
      experts.forEach(function (e) {
        var o = document.createElement("option");
        o.value = e.id;
        o.textContent = e.name;
        expertSel.appendChild(o);
      });
    }
    if (document.activeElement !== expertSel) expertSel.value = conv.expertId || "";
  }
}

// ---------- artefatos ----------

var ARTIFACT_KIND_LABELS = {
  nota: "Nota",
  relatorio: "Relatório",
  codigo: "Código",
  site: "Mini site"
};

var ARTIFACT_MIME_MAP = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".woff": "font/woff",
  ".woff2": "font/woff2"
};

function artifactKindLabel(kind) {
  return ARTIFACT_KIND_LABELS[kind] || kind || "Artefato";
}

function artifactMimeFor(filePath) {
  var lower = String(filePath || "").toLowerCase();
  var dot = lower.lastIndexOf(".");
  var ext = dot !== -1 ? lower.slice(dot) : "";
  return (ARTIFACT_MIME_MAP[ext] || "text/plain; charset=utf-8").replace(/;\s+/g, ";");
}

function artifactIsHtml(filePath) {
  return /\.html?$/i.test(String(filePath || ""));
}

function artifactDefaultPath(kind) {
  if (kind === "site") return "index.html";
  if (kind === "codigo") return "index.txt";
  return "index.md";
}

function artifactFilesOfDetail(detail) {
  if (!detail) return [];
  if (Array.isArray(detail.files) && detail.files.length) {
    return detail.files.map(function (file) {
      return { path: String(file.path || ""), content: String(file.content || "") };
    });
  }
  return [{ path: artifactDefaultPath(detail.kind), content: String(detail.content || "") }];
}

function artifactEntryPath(detail) {
  var files = artifactFilesOfDetail(detail);
  if (!files.length) return "";
  if (detail && detail.entry) {
    for (var i = 0; i < files.length; i++) {
      if (files[i].path === detail.entry) return detail.entry;
    }
  }
  if (detail && detail.kind === "site") {
    for (var j = 0; j < files.length; j++) {
      if (artifactIsHtml(files[j].path)) return files[j].path;
    }
  }
  return files[0].path;
}

function artifactActiveFile(detail) {
  if (!detail) return null;
  var files = artifactFilesOfDetail(detail);
  if (!files.length) return null;
  for (var i = 0; i < files.length; i++) {
    if (files[i].path === artifactFile) return files[i];
  }
  var entry = artifactEntryPath(detail);
  for (var j = 0; j < files.length; j++) {
    if (files[j].path === entry) return files[j];
  }
  return files[0];
}

function artifactFindByPath(files, filePath) {
  for (var i = 0; i < files.length; i++) {
    if (files[i].path === filePath) return files[i];
  }
  return null;
}

function artifactResolveRelative(basePath, ref, files) {
  var clean = String(ref || "").trim();
  if (!clean || /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(clean)) return "";
  clean = clean.split("#")[0].split("?")[0];
  if (!clean) return "";
  try {
    clean = decodeURIComponent(clean);
  } catch (e) {}
  var baseDir = String(basePath || "").split("/").slice(0, -1).join("/");
  var combined = clean.charAt(0) === "/" ? clean.slice(1) : (baseDir ? baseDir + "/" + clean : clean);
  var parts = [];
  combined.split("/").forEach(function (part) {
    if (!part || part === ".") return;
    if (part === "..") {
      parts.pop();
      return;
    }
    parts.push(part);
  });
  var wanted = parts.join("/");
  if (!wanted) return "";
  var lower = wanted.toLowerCase();
  for (var i = 0; i < files.length; i++) {
    if (files[i].path === wanted || files[i].path.toLowerCase() === lower) return files[i].path;
  }
  return "";
}

function artifactDataUrl(file) {
  var mime = artifactMimeFor(file.path);
  var content = String(file.content || "");
  if (/^data:/i.test(content.trim())) return content.trim();
  if (mime.indexOf("image/") === 0) {
    try {
      return "data:" + mime + ";base64," + btoa(unescape(encodeURIComponent(content)));
    } catch (e) {}
  }
  return "data:" + mime + "," + encodeURIComponent(content);
}

function inlineArtifactCss(css, cssPath, files) {
  return String(css || "").replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/gi, function (all, quote, ref) {
    var resolved = artifactResolveRelative(cssPath, ref, files);
    if (!resolved) return all;
    var file = artifactFindByPath(files, resolved);
    return file ? 'url("' + artifactDataUrl(file) + '")' : all;
  });
}

function inlineArtifactAttrUrls(html, basePath, files) {
  return html.replace(/\b(src|poster|data)\s*=\s*(["'])(.*?)\2/gi, function (all, attr, quote, ref) {
    var resolved = artifactResolveRelative(basePath, ref, files);
    if (!resolved) return all;
    var file = artifactFindByPath(files, resolved);
    if (!file) return all;
    return attr + "=" + quote + artifactDataUrl(file) + quote;
  });
}

function inlineArtifactStyleAttrs(html, basePath, files) {
  return html.replace(/\bstyle\s*=\s*(["'])(.*?)\1/gi, function (all, quote, css) {
    return "style=" + quote + inlineArtifactCss(css, basePath, files) + quote;
  });
}

function buildSiteDocument(detail, entryPath) {
  var files = artifactFilesOfDetail(detail);
  var entry = artifactFindByPath(files, entryPath) || artifactActiveFile(detail);
  if (!entry) return "<!doctype html><html><head></head><body></body></html>";
  var html = String(entry.content || "");
  var marker = "@@OPIN_INLINE_";
  while (html.indexOf(marker) !== -1) marker += "_";
  var chunks = [];
  function stash(content) {
    var key = marker + chunks.length + "@@";
    chunks.push(content);
    return key;
  }

  html = html.replace(/<link\b[^>]*>/gi, function (tag) {
    var hrefMatch = /\bhref\s*=\s*(["'])(.*?)\1/i.exec(tag);
    if (!hrefMatch) return tag;
    var resolved = artifactResolveRelative(entry.path, hrefMatch[2], files);
    var file = resolved ? artifactFindByPath(files, resolved) : null;
    if (!file) return tag;
    if (/\brel\s*=\s*(["']?)[^"'>]*stylesheet/i.test(tag)) {
      var css = inlineArtifactCss(file.content, file.path, files).replace(/<\/style/gi, "<\\/style");
      return stash("<style>" + css + "</style>");
    }
    if (/\brel\s*=\s*(["']?)[^"'>]*icon/i.test(tag)) {
      return '<link rel="icon" href="' + artifactDataUrl(file) + '">';
    }
    return tag;
  });

  html = html.replace(/<script\b([^>]*)>\s*<\/script>/gi, function (tag, attrs) {
    var srcMatch = /\bsrc\s*=\s*(["'])(.*?)\1/i.exec(attrs);
    if (!srcMatch) return tag;
    var resolved = artifactResolveRelative(entry.path, srcMatch[2], files);
    var file = resolved ? artifactFindByPath(files, resolved) : null;
    if (!file) return tag;
    var js = String(file.content || "").replace(/<\/script/gi, "<\\/script");
    var typeMatch = /\btype\s*=\s*(["'])(.*?)\1/i.exec(attrs);
    var typeAttr = typeMatch ? ' type="' + typeMatch[2].replace(/"/g, "&quot;") + '"' : "";
    return stash("<script" + typeAttr + ">" + js + "</script>");
  });

  html = inlineArtifactAttrUrls(html, entry.path, files);
  html = inlineArtifactStyleAttrs(html, entry.path, files);

  for (var i = 0; i < chunks.length; i++) {
    html = html.split(marker + i + "@@").join(chunks[i]);
  }

  var csp = "default-src 'none'; img-src data: blob:; media-src data: blob:; style-src 'unsafe-inline' data:; script-src 'unsafe-inline' data:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'";
  var metaTag = '<meta http-equiv="Content-Security-Policy" content="' + csp + '">';
  if (/<head\b[^>]*>/i.test(html)) {
    html = html.replace(/<head\b[^>]*>/i, function (match) { return match + "\n" + metaTag; });
  } else if (/<html\b[^>]*>/i.test(html)) {
    html = html.replace(/<html\b[^>]*>/i, function (match) { return match + "\n<head>" + metaTag + "</head>"; });
  } else {
    html = metaTag + "\n" + html;
  }
  return html;
}

function escapeHtml(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderInlineMarkdown(text) {
  var raw = String(text == null ? "" : text);
  var parts = raw.split(/(`[^`]*`)/g);
  var out = "";
  for (var i = 0; i < parts.length; i++) {
    var part = parts[i];
    if (part.length >= 2 && part.charAt(0) === "`" && part.charAt(part.length - 1) === "`") {
      out += "<code>" + escapeHtml(part.slice(1, -1)) + "</code>";
      continue;
    }
    var s = escapeHtml(part);
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, function (all, label, href) {
      var decoded = href.replace(/&amp;/g, "&");
      if (!/^(https?:|mailto:|#|\/)/i.test(decoded)) return all;
      return '<a href="' + href + '" target="_blank" rel="noopener noreferrer">' + label + "</a>";
    });
    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>");
    out += s;
  }
  return out;
}

function renderMarkdown(text) {
  var lines = String(text || "").replace(/\r\n?/g, "\n").split("\n");
  var html = [];
  var para = [];
  var list = null;
  function flushPara() {
    if (!para.length) return;
    html.push("<p>" + renderInlineMarkdown(para.join("\n")) + "</p>");
    para = [];
  }
  function flushList() {
    if (!list) return;
    html.push("<" + list.tag + ">" + list.items.map(function (item) {
      return "<li>" + renderInlineMarkdown(item) + "</li>";
    }).join("") + "</" + list.tag + ">");
    list = null;
  }
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i];
    var fence = /^\s*(```|~~~)\s*([\w+-]*)\s*$/.exec(line);
    if (fence) {
      flushPara();
      flushList();
      var code = [];
      i++;
      while (i < lines.length && !new RegExp("^\\s*" + fence[1] + "\\s*$").test(lines[i])) {
        code.push(lines[i]);
        i++;
      }
      html.push('<pre class="artifact-md-code"><code>' + escapeHtml(code.join("\n")) + "</code></pre>");
      continue;
    }
    if (!line.trim()) {
      flushPara();
      flushList();
      continue;
    }
    var heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (heading) {
      flushPara();
      flushList();
      var level = Math.min(6, heading[1].length + 2);
      html.push("<h" + level + ">" + renderInlineMarkdown(heading[2]) + "</h" + level + ">");
      continue;
    }
    var ul = /^\s*[-*+]\s+(.*)$/.exec(line);
    var ol = /^\s*(\d+)[.)]\s+(.*)$/.exec(line);
    if (ul || ol) {
      flushPara();
      var tag = ul ? "ul" : "ol";
      if (!list || list.tag !== tag) {
        flushList();
        list = { tag: tag, items: [] };
      }
      list.items.push(ul ? ul[1] : ol[2]);
      continue;
    }
    if (/^\s*>\s?/.test(line)) {
      flushPara();
      flushList();
      html.push("<blockquote>" + renderInlineMarkdown(line.replace(/^\s*>\s?/, "")) + "</blockquote>");
      continue;
    }
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      flushPara();
      flushList();
      html.push("<hr>");
      continue;
    }
    flushList();
    para.push(line);
  }
  flushPara();
  flushList();
  return html.join("\n");
}

function renderArtifacts() {
  var list = byId("artifact-list");
  if (list) {
    list.textContent = "";
    var items = (state && state.artifacts) || [];
    if (!items.length) {
      list.appendChild(el("li", "empty", "Nenhum artefato ainda. Crie um aqui ou peça ao bot para montar um."));
    } else {
      items.forEach(function (item) {
        var li = el("li", "artifact-item");
        var open = el("button", "artifact-open" + (item.id === activeArtifactId ? " active" : ""));
        open.type = "button";
        open.appendChild(el("span", "artifact-item-title", item.title || "Artefato"));
        var bits = [artifactKindLabel(item.kind)];
        if (item.fileCount) bits.push(item.fileCount + (item.fileCount === 1 ? " arquivo" : " arquivos"));
        if (item.updatedAt) bits.push(formatDate(item.updatedAt));
        open.appendChild(el("span", "artifact-item-meta", bits.join(" · ")));
        open.addEventListener("click", function () { openArtifact(item.id); });
        li.appendChild(open);
        list.appendChild(li);
      });
    }
  }
  renderArtifactViewer();
}

function renderArtifactViewer() {
  var viewer = byId("artifact-viewer");
  if (!viewer) return;
  var form = byId("artifact-form");
  if (!activeArtifactId || (form && !form.hidden)) {
    viewer.hidden = true;
    return;
  }
  viewer.hidden = false;
  var summary = ((state && state.artifacts) || []).filter(function (a) {
    return a.id === activeArtifactId;
  })[0] || null;
  var detail = artifactDetail && artifactDetail.id === activeArtifactId ? artifactDetail : null;
  byId("artifact-viewer-kind").textContent = artifactKindLabel((detail && detail.kind) || (summary && summary.kind));
  byId("artifact-viewer-title").textContent = (detail && detail.title) || (summary && summary.title) || "Artefato";
  var tabs = byId("artifact-tabs");
  var frameWrap = byId("artifact-frame-wrap");
  var frame = byId("artifact-frame");
  var codeEl = byId("artifact-code");
  var mdEl = byId("artifact-markdown");
  var meta = byId("artifact-viewer-meta");
  tabs.textContent = "";
  frameWrap.hidden = true;
  frame.removeAttribute("srcdoc");
  codeEl.hidden = true;
  codeEl.textContent = "";
  mdEl.hidden = true;
  mdEl.innerHTML = "";
  if (!detail) {
    meta.textContent = artifactDetailLoading === activeArtifactId ? "Carregando artefato..." : "";
    return;
  }

  var files = artifactFilesOfDetail(detail);
  var entryPath = artifactEntryPath(detail);
  var activePath = "";
  for (var i = 0; i < files.length; i++) {
    if (files[i].path === artifactFile) activePath = artifactFile;
  }
  if (!activePath) activePath = entryPath;
  var active = artifactFindByPath(files, activePath);
  if (!active && files.length) {
    active = files[0];
    activePath = active.path;
  }

  files.forEach(function (file) {
    var tab = el("button", "artifact-tab" + (file.path === activePath ? " active" : ""), file.path);
    tab.type = "button";
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-selected", file.path === activePath ? "true" : "false");
    tab.addEventListener("click", function () {
      artifactFile = file.path;
      renderArtifactViewer();
    });
    tabs.appendChild(tab);
  });

  var info = [files.length === 1 ? "1 arquivo" : files.length + " arquivos"];
  if (entryPath) info.push("entrada: " + entryPath);
  if (detail.language) info.push(detail.language);
  if (detail.updatedAt) info.push("atualizado em " + formatDate(detail.updatedAt));
  meta.textContent = info.join(" · ");
  if (!active) return;

  if (detail.kind === "site" && artifactIsHtml(active.path)) {
    frameWrap.hidden = false;
    frame.title = "Prévia de " + (detail.title || "site");
    frame.srcdoc = buildSiteDocument(detail, active.path);
    return;
  }
  if ((detail.kind === "nota" || detail.kind === "relatorio") && !artifactIsHtml(active.path)) {
    mdEl.hidden = false;
    mdEl.innerHTML = renderMarkdown(active.content);
    return;
  }
  codeEl.hidden = false;
  codeEl.textContent = active.content;
}

function loadArtifactDetail(id) {
  if (!id) return Promise.resolve();
  return api("/api/artifacts/" + encodeURIComponent(id) + "?format=json")
    .then(function (detail) {
      if (artifactDetailLoading !== id || activeArtifactId !== id) return;
      artifactDetailLoading = "";
      if (!detail || !detail.id) return;
      artifactDetail = detail;
      var files = artifactFilesOfDetail(detail);
      var keep = artifactFile && files.some(function (file) { return file.path === artifactFile; });
      if (!keep) artifactFile = artifactEntryPath(detail);
      renderArtifacts();
    })
    .catch(function () {
      if (artifactDetailLoading !== id) return;
      artifactDetailLoading = "";
      setFeedback(byId("artifact-feedback"), "Falha ao carregar o artefato", true);
      renderArtifacts();
    });
}

function openArtifact(id) {
  if (!id) return;
  activeArtifactId = id;
  artifactFile = "";
  artifactEditingId = "";
  if (!artifactDetail || artifactDetail.id !== id) artifactDetail = null;
  artifactDetailLoading = id;
  var form = byId("artifact-form");
  if (form) form.hidden = true;
  setFeedback(byId("artifact-feedback"), "");
  if (activeView !== "artefatos") switchView("artefatos");
  else renderArtifacts();
  loadArtifactDetail(id);
}

function artifactCurrentFile() {
  var detail = artifactDetail && artifactDetail.id === activeArtifactId ? artifactDetail : null;
  return detail ? artifactActiveFile(detail) : null;
}

function deleteActiveArtifact() {
  if (!activeArtifactId) return;
  var title = (artifactDetail && artifactDetail.title) || "este artefato";
  if (!window.confirm('Excluir "' + title + '"? O artefato e todos os arquivos serão apagados.')) return;
  var id = activeArtifactId;
  api("/api/artifacts/" + encodeURIComponent(id), { method: "DELETE" })
    .then(function () {
      if (activeArtifactId === id) {
        activeArtifactId = "";
        artifactDetail = null;
        artifactFile = "";
        artifactDetailLoading = "";
      }
      setFeedback(byId("artifact-feedback"), "Artefato excluído");
      return refreshState();
    })
    .catch(function (err) {
      setFeedback(byId("artifact-feedback"), err && err.message ? err.message : "Falha ao excluir o artefato", true);
    });
}

function renderArtifactFileEditor() {
  var box = byId("artifact-files-editor");
  if (!box) return;
  box.textContent = "";
  if (!artifactDraftFiles.length) {
    artifactDraftFiles = [{ path: artifactDefaultPath(val("artifact-kind")), content: "" }];
  }
  artifactDraftFiles.forEach(function (file, index) {
    var row = el("div", "artifact-file-row");
    var head = el("div", "artifact-file-head");
    var pathInput = document.createElement("input");
    pathInput.type = "text";
    pathInput.className = "artifact-file-path";
    pathInput.value = file.path || "";
    pathInput.placeholder = "caminho (ex.: index.html, style.css)";
    pathInput.maxLength = 160;
    pathInput.spellcheck = false;
    pathInput.setAttribute("data-field", "path");
    pathInput.setAttribute("aria-label", "Caminho do arquivo " + (index + 1));
    head.appendChild(pathInput);
    var remove = el("button", "btn mini", "Remover");
    remove.type = "button";
    remove.disabled = artifactDraftFiles.length <= 1;
    remove.addEventListener("click", function () {
      artifactDraftFiles = collectArtifactFormFiles();
      artifactDraftFiles.splice(index, 1);
      if (!artifactDraftFiles.length) {
        artifactDraftFiles = [{ path: artifactDefaultPath(val("artifact-kind")), content: "" }];
      }
      renderArtifactFileEditor();
    });
    head.appendChild(remove);
    row.appendChild(head);
    var area = document.createElement("textarea");
    area.className = "artifact-file-content";
    area.rows = 8;
    area.value = file.content || "";
    area.placeholder = "Conteúdo do arquivo";
    area.spellcheck = false;
    area.setAttribute("data-field", "content");
    area.setAttribute("aria-label", "Conteúdo de " + (file.path || "arquivo " + (index + 1)));
    row.appendChild(area);
    box.appendChild(row);
  });
}

function collectArtifactFormFiles() {
  var box = byId("artifact-files-editor");
  var files = [];
  if (!box) return files;
  var rows = box.querySelectorAll(".artifact-file-row");
  for (var i = 0; i < rows.length; i++) {
    var pathEl = rows[i].querySelector('[data-field="path"]');
    var contentEl = rows[i].querySelector('[data-field="content"]');
    files.push({
      path: pathEl ? pathEl.value.trim() : "",
      content: contentEl ? contentEl.value : ""
    });
  }
  return files;
}

function openArtifactForm(detail) {
  var form = byId("artifact-form");
  if (!form) return;
  artifactEditingId = detail && detail.id ? detail.id : "";
  byId("artifact-form-title").textContent = artifactEditingId ? "Editar artefato" : "Novo artefato";
  byId("artifact-submit").textContent = artifactEditingId ? "Salvar alterações" : "Salvar artefato";
  byId("artifact-title").value = detail && detail.title ? detail.title : "";
  byId("artifact-kind").value = detail && ARTIFACT_KIND_LABELS[detail.kind] ? detail.kind : "nota";
  byId("artifact-entry").value = detail && detail.entry ? detail.entry : "";
  byId("artifact-language").value = detail && detail.language ? detail.language : "";
  artifactDraftFiles = detail
    ? artifactFilesOfDetail(detail)
    : [{ path: artifactDefaultPath(byId("artifact-kind").value), content: "" }];
  renderArtifactFileEditor();
  form.hidden = false;
  var viewer = byId("artifact-viewer");
  if (viewer) viewer.hidden = true;
  setFeedback(byId("artifact-form-feedback"), "");
  var title = byId("artifact-title");
  if (title) title.focus();
}

function addArtifactFileRow() {
  artifactDraftFiles = collectArtifactFormFiles();
  artifactDraftFiles.push({ path: "", content: "" });
  renderArtifactFileEditor();
  var box = byId("artifact-files-editor");
  var inputs = box ? box.querySelectorAll(".artifact-file-path") : [];
  if (inputs.length) inputs[inputs.length - 1].focus();
}

function submitArtifactForm() {
  var fb = byId("artifact-form-feedback");
  var title = val("artifact-title").trim();
  if (!title) {
    setFeedback(fb, "Informe um título", true);
    byId("artifact-title").focus();
    return;
  }
  var files = collectArtifactFormFiles().filter(function (file) {
    return file.path || file.content;
  });
  if (!files.length) {
    setFeedback(fb, "Adicione pelo menos um arquivo com conteúdo", true);
    return;
  }
  for (var i = 0; i < files.length; i++) {
    if (!files[i].path) {
      setFeedback(fb, "Todos os arquivos precisam de um caminho", true);
      return;
    }
  }
  var payload = {
    title: title,
    kind: val("artifact-kind"),
    entry: val("artifact-entry").trim(),
    language: val("artifact-language").trim(),
    files: files,
    conversationId: activeConversationId
  };
  var editing = artifactEditingId;
  var request = editing
    ? postJSON("/api/artifacts/" + encodeURIComponent(editing), payload, "PATCH")
    : postJSON("/api/artifacts", payload);
  request
    .then(function (saved) {
      artifactEditingId = "";
      var form = byId("artifact-form");
      if (form) form.hidden = true;
      if (saved && saved.id) {
        activeArtifactId = saved.id;
        artifactDetail = saved;
        artifactFile = artifactEntryPath(saved);
        artifactDetailLoading = "";
      }
      setFeedback(byId("artifact-feedback"), editing ? "Artefato atualizado" : "Artefato salvo");
      return refreshState();
    })
    .catch(function (err) {
      setFeedback(fb, err && err.message ? err.message : "Falha ao salvar o artefato", true);
    });
}

// ---------- render geral ----------

function render() {
  if (!state) return;
  renderStatus();
  applyMascot();
  renderAttachments();
  renderChat();
  renderQuestions();
  renderDock();
  renderAgentPanel();
  renderHandoff();
  renderThreads();
  renderNews();
  renderMemory();
  renderTasks();
  renderGoals();
  renderIdeas();
  renderSites();
  renderArtifacts();
  renderApprovals();
  renderResearch();
  renderActivity();
  renderRoutines();
  renderExperts();
  renderConfig();
  syncThemeControls();
}

// ---------- SSE ----------

function connectEvents() {
  if (typeof EventSource === "undefined") return;
  if (eventSource) {
    try { eventSource.close(); } catch (e) {}
  }
  var url = "/api/events" + (remoteToken ? "?token=" + encodeURIComponent(remoteToken) : "");
  var source = new EventSource(url);
  eventSource = source;
  setAgentConnected(true);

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

  source.addEventListener("chat_reasoning", function (ev) {
    try {
      onChatReasoning(JSON.parse(ev.data));
    } catch (e) {}
  });

  source.addEventListener("question_open", function () { refreshState(); });
  source.addEventListener("question_answered", function () { refreshState(); });

  source.addEventListener("chat_done", function (ev) {
    var data = {};
    try {
      data = JSON.parse(ev.data) || {};
    } catch (e) {}
    onChatDone(data);
  });

  source.addEventListener("chat_reset", function (ev) {
    var data = {};
    try {
      data = JSON.parse(ev.data) || {};
    } catch (e) {}
    var convId = data.conversationId || "main";
    delete pending[convId];
    if (convId === activeConversationId) renderChat();
  });

  source.addEventListener("ui_command", function (ev) {
    var data = {};
    try {
      data = JSON.parse(ev.data) || {};
    } catch (e) {}
    if (data.view) switchView(data.view);
  });

  source.addEventListener("memory_updated", function () { refreshState(); });
  source.addEventListener("news_done", function () { refreshState(); });
  source.addEventListener("research_done", function () { refreshState(); });
  source.addEventListener("brief_done", function () { refreshState(); });
  source.addEventListener("notification", function () { refreshState(); });

  source.onerror = function () {
    source.close();
    if (eventSource === source) eventSource = null;
    setAgentConnected(false);
    scheduleReconnect();
  };
}

function scheduleReconnect() {
  setTimeout(function () {
    refreshState().then(function (result) {
      if (result === "ok" && state) connectEvents();
      else if (result === "retry") scheduleReconnect();
    });
  }, 2500);
}

// ---------- setup ----------

function setup() {
  try {
    currentMode = localStorage.getItem("opin.theme") || "escuro";
    currentAccent = localStorage.getItem("opin.accent") || "azul";
    remoteToken = localStorage.getItem("opin.remoteToken") || "";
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
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-selected", tab.classList.contains("active") ? "true" : "false");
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
  var stopBtn = byId("chat-stop");
  if (stopBtn) {
    stopBtn.addEventListener("click", function () {
      if (stopBtn.disabled) return;
      stopBtn.disabled = true;
      stopBtn.classList.add("stopping");
      // Limpa já o que está na tela: botão, bolha em streaming e raciocínio.
      renderStopButton(false);
      delete pending[activeConversationId];
      liveReasoning = {};
      renderChat();
      setFeedback(byId("chat-feedback"), "Interrompendo a geração.", false, 4000);
      api("/api/chat/stop", { method: "POST" })
        .then(function () {
          setTimeout(function () { refreshState(); }, 600);
        })
        .catch(function (err) {
          setFeedback(byId("chat-feedback"), err && err.message ? err.message : "Falha ao interromper", true, 5000);
          refreshState();
        });
    });
  }
  ensureStatusTick();
  chatInput.addEventListener("input", function () {
    autosize(chatInput);
    updateSendState();
  });
  updateSendState();

  // anexos: botão, colar e arrastar
  var chatFile = byId("chat-file");
  byId("chat-attach").addEventListener("click", function () { chatFile.click(); });
  chatFile.addEventListener("change", function () {
    if (!chatFile.files || !chatFile.files.length) return;
    uploadFiles(chatFile.files).then(function () {
      chatFile.value = "";
      renderAttachments();
      updateSendState();
      chatInput.focus();
    });
  });
  chatInput.addEventListener("paste", function (ev) {
    var data = ev.clipboardData || window.clipboardData;
    var files = data && data.files;
    if (files && files.length) {
      ev.preventDefault();
      uploadFiles(files).then(function () { chatInput.focus(); });
    }
  });
  chatForm.addEventListener("dragover", function (ev) {
    ev.preventDefault();
    chatForm.classList.add("dragging");
  });
  chatForm.addEventListener("dragleave", function () { chatForm.classList.remove("dragging"); });
  chatForm.addEventListener("drop", function (ev) {
    ev.preventDefault();
    chatForm.classList.remove("dragging");
    if (ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files.length) {
      uploadFiles(ev.dataTransfer.files).then(function () { chatInput.focus(); });
    }
  });

  // caixa de notificações (pane Caixa do painel do agente)
  var notifReadAll = byId("notif-read-all");
  if (notifReadAll) {
    notifReadAll.addEventListener("click", function () {
      markNotificationRead("all").catch(function () {});
    });
  }
  var notifClear = byId("notif-clear");
  if (notifClear) {
    notifClear.addEventListener("click", function () {
      postJSON("/api/notifications/clear", {})
        .then(function () { return refreshState(); })
        .catch(function () {});
    });
  }

  // SOUL.md
  var soulSave = byId("soul-save");
  if (soulSave) {
    soulSave.addEventListener("click", function () {
      var fb = byId("soul-feedback");
      postJSON("/api/identity/soul", { text: val("soul-text") })
        .then(function () {
          closeSoulEditor();
          setFeedback(fb, "SOUL salvo");
          return refreshState();
        })
        .catch(function () { setFeedback(fb, "Falha ao salvar o SOUL", true); });
    });
  }
  var soulCancel = byId("soul-cancel");
  if (soulCancel) soulCancel.addEventListener("click", closeSoulEditor);
  var soulScrimEl = byId("soul-scrim");
  if (soulScrimEl) {
    soulScrimEl.addEventListener("click", function (ev) {
      if (ev.target === soulScrimEl) closeSoulEditor();
    });
  }

  // modo ativo
  byId("presence-toggle").addEventListener("click", function () {
    var active = !!(state && state.presence && state.presence.active);
    postJSON("/api/presence", { active: !active })
      .then(function () { return refreshState(); })
      .catch(function () { setFeedback(byId("handoff-feedback"), "Falha ao alternar o modo ativo", true); });
  });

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
    var gate = byId("login-gate");
    var drawerEl = byId("threads-drawer");
    if (ev.key === "Tab") {
      if (gate && !gate.hidden) {
        trapFocusIn(ev, gate);
        return;
      }
      if (drawerEl && !drawerEl.hidden) {
        trapFocusIn(ev, drawerEl);
        return;
      }
    }
    if (ev.key !== "Escape") return;
    var soulScrimNow = byId("soul-scrim");
    if (soulScrimNow && !soulScrimNow.hidden) {
      closeSoulEditor();
      return;
    }
    if (typeof dockOpen !== "undefined" && dockOpen && window.innerWidth <= 899) {
      dockOpen = false;
      syncDockLayout();
      try { localStorage.setItem("opin.dock", "fechado"); } catch (e) {}
    }
    closeDrawer();
  });

  // listas de trabalho (painel do agente)
  // Em janela estreita o painel abre sobre o chat; começa fechado, a menos que
  // o usuário tenha deixado aberto de propósito.
  var storedDock = null;
  try {
    storedDock = localStorage.getItem("opin.dock");
  } catch (e) {}
  dockOpen = storedDock ? storedDock !== "fechado" : window.innerWidth > 899;
  syncDockLayout();
  var dockToggle = byId("dock-toggle");
  if (dockToggle) {
    dockToggle.addEventListener("click", function () {
      toggleDock();
      try { localStorage.setItem("opin.dock", dockOpen ? "aberto" : "fechado"); } catch (e) {}
    });
  }

  // painel do agente
  var agentClose = byId("agent-close");
  if (agentClose) agentClose.addEventListener("click", closeAgentPanel);
  var railAgent = byId("rail-agent-toggle");
  if (railAgent) railAgent.addEventListener("click", function () {
    if (activeView !== "conversa") {
      switchView("conversa");
      if (!dockOpen) {
        dockOpen = true;
        syncDockLayout();
        try { localStorage.setItem("opin.dock", "aberto"); } catch (e) {}
      }
      return;
    }
    toggleDock();
    try { localStorage.setItem("opin.dock", dockOpen ? "aberto" : "fechado"); } catch (e) {}
  });
  var agentTabBtns = document.querySelectorAll(".agent-tab");
  for (var agentTabIdx = 0; agentTabIdx < agentTabBtns.length; agentTabIdx++) {
    (function (tab) {
      tab.addEventListener("click", function () { switchAgentTab(tab.getAttribute("data-agent-tab")); });
      tab.addEventListener("keydown", function (ev) {
        if (ev.key !== "ArrowRight" && ev.key !== "ArrowLeft") return;
        var idx = AGENT_TABS.indexOf(tab.getAttribute("data-agent-tab"));
        if (idx === -1) return;
        var nextIdx = ev.key === "ArrowRight" ? (idx + 1) % AGENT_TABS.length : (idx - 1 + AGENT_TABS.length) % AGENT_TABS.length;
        ev.preventDefault();
        var target = byId("agent-tab-" + AGENT_TABS[nextIdx]);
        if (target) {
          target.focus();
          switchAgentTab(AGENT_TABS[nextIdx]);
        }
      });
    })(agentTabBtns[agentTabIdx]);
  }
  var routinesAccToggle = byId("agent-routines-toggle");
  if (routinesAccToggle) {
    routinesAccToggle.addEventListener("click", function () { toggleAgentAccordion("agent-routines-acc", "agent-routines-toggle"); });
  }
  var todayAccToggle = byId("agent-today-toggle");
  if (todayAccToggle) {
    todayAccToggle.addEventListener("click", function () { toggleAgentAccordion("agent-today-acc", "agent-today-toggle"); });
  }
  var routinesAllLink = byId("agent-routines-all");
  if (routinesAllLink) {
    routinesAllLink.addEventListener("click", function () {
      switchView("config");
      switchSettingsTab("rotinas");
    });
  }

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

  byId("memory-promote-temp").addEventListener("click", function () {
    var fb = byId("memory-feedback");
    var saved = (state && state.memory) || { main: "", temp: "" };
    var main = joinMemoryMarker(val("memory-main"), splitMemoryMarker(saved.main, MEMORY_MAIN_MARKER).marker);
    var temp = joinMemoryMarker(val("memory-temp"), splitMemoryMarker(saved.temp, MEMORY_TEMP_MARKER).marker);
    if (!splitMemoryMarker(temp, MEMORY_TEMP_MARKER).body.trim()) {
      setFeedback(fb, "A memória temporária está vazia", true);
      return;
    }
    postJSON("/api/memory", { main: main, temp: temp })
      .then(function () { return postJSON("/api/memory/promote", {}); })
      .then(function () {
        setFeedback(fb, "Memória temporária promovida para a principal");
        return refreshState();
      })
      .catch(function (err) {
        setFeedback(fb, err && err.message ? err.message : "Falha ao promover a memória", true);
      });
  });

  // meta criação com feedback
  byId("goal-form").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var fb = byId("goal-feedback");
    var title = byId("goal-title");
    var detail = byId("goal-detail");
    if (!title.value.trim()) return;
    postJSON("/api/goals", { title: title.value.trim(), detail: detail.value.trim() })
      .then(function () {
        title.value = "";
        detail.value = "";
        setFeedback(fb, "Meta adicionada");
        return refreshState();
      })
      .catch(function (err) {
        setFeedback(fb, err && err.message ? err.message : "Falha ao adicionar a meta", true);
      });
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

  // pesquisa de fundo
  byId("research-form").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var fb = byId("research-feedback");
    var input = byId("research-query");
    var query = String(input.value || "").trim();
    if (!query) return;
    postJSON("/api/research", { query: query })
      .then(function () {
        input.value = "";
        setFeedback(fb, "Pesquisa iniciada");
        return refreshState();
      })
      .catch(function (err) {
        setFeedback(fb, err && err.message ? err.message : "Falha ao iniciar a pesquisa", true);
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
  byId("news-time-add").addEventListener("click", function () {
    if (!addTimeToList("news", val("config-at"))) setFeedback(byId("config-feedback"), "Informe um horário válido", true);
    else setFeedback(byId("config-feedback"), "");
  });
  byId("config-news-form").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var fb = byId("config-feedback");
    var times = newsTimesDraft.slice();
    var typed = normalizeTimeInput(val("config-at"));
    if (typed && times.indexOf(typed) === -1) times.push(typed);
    times.sort();
    if (!times.length) times = ["08:00"];
    postJSON("/api/config", {
      news: {
        prompt: val("config-prompt"),
        interests: val("config-interests"),
        sourceMode: val("news-source-mode") === "custom" ? "custom" : "auto",
        times: times,
        at: times[0],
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
    postJSON("/api/config", { memory: { autoUpdate: byId("config-memory-auto").checked, shared: byId("config-memory-shared").checked } })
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
    renderModelCapabilities();
    setFeedback(byId("model-feedback"), "");
  });
  byId("model-bg-model").addEventListener("change", function () {
    modelFormDirty = true;
    setFeedback(byId("model-feedback"), "");
  });
  byId("model-effort").addEventListener("change", function () {
    modelFormDirty = true;
    renderModelCapabilities();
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
        background: { provider: bgProvider, model: bgModel },
        effort: val("model-effort") || "medium"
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

  // provedores
  resetProviderForm();
  byId("provider-add-model").addEventListener("click", function () { addProviderModelRow(); });
  byId("provider-form").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var fb = byId("provider-feedback");
    var name = val("provider-name").trim();
    var baseUrl = val("provider-baseurl").trim();
    if (!name) {
      setFeedback(fb, "Informe o nome do provedor", true);
      return;
    }
    if (!baseUrl) {
      setFeedback(fb, "Informe o endereço base", true);
      return;
    }
    var collected = collectProviderModelRows();
    if (collected.invalid) {
      setFeedback(fb, collected.invalidMessage || "Confira os números do modelo: contexto e saída acima de zero, custos iguais ou maiores que zero", true);
      return;
    }
    var modelsList = [];
    var partialRow = false;
    collected.models.forEach(function (model) {
      if (!(model.id || "").trim()) {
        if (providerModelRowHasContent(model)) partialRow = true;
        return;
      }
      modelsList.push(model);
    });
    if (partialRow) {
      setFeedback(fb, "Informe o ID de todos os modelos ou remova as linhas vazias", true);
      return;
    }
    if (!modelsList.length) {
      setFeedback(fb, "Adicione pelo menos um modelo com ID", true);
      return;
    }
    var payload = {
      baseUrl: baseUrl,
      api: val("provider-api"),
      apiKey: val("provider-apikey").trim(),
      models: modelsList,
      clearKey: !!(byId("provider-clear-key") && byId("provider-clear-key").checked)
    };
    var editing = editingProvider;
    var request = editing
      ? postJSON("/api/providers/" + encodeURIComponent(editing), payload, "PATCH")
      : postJSON("/api/providers", Object.assign({ name: name }, payload));
    request
      .then(function () {
        resetProviderForm();
        models = null;
        modelsLoadedAt = 0;
        setFeedback(fb, editing ? "Provedor atualizado" : "Provedor adicionado");
        return Promise.all([loadProviders(), loadModels(true), refreshState()]);
      })
      .catch(function (err) {
        setFeedback(fb, err && err.message ? err.message : "Falha ao salvar o provedor", true);
      });
  });
  byId("provider-cancel").addEventListener("click", function () {
    resetProviderForm();
    setFeedback(byId("provider-feedback"), "");
  });

  // login remoto
  byId("login-form").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var token = val("login-token").trim();
    if (!token) return;
    remoteToken = token;
    try { localStorage.setItem("opin.remoteToken", token); } catch (e) {}
    refreshState().then(function (result) {
      if (result === "ok") {
        setFeedback(byId("login-feedback"), "");
        byId("login-token").value = "";
        connectEvents();
        var input = byId("chat-input");
        if (input) input.focus();
      } else if (result === "locked") {
        setFeedback(byId("login-feedback"), "Muitas tentativas. Aguarde um minuto.", true);
      } else {
        remoteToken = "";
        try { localStorage.removeItem("opin.remoteToken"); } catch (e) {}
        setFeedback(byId("login-feedback"), "Token recusado", true);
      }
    });
  });

  // handoff
  byId("handoff-toggle").addEventListener("click", function () {
    var form = byId("handoff-form");
    form.hidden = !form.hidden;
    this.setAttribute("aria-expanded", form.hidden ? "false" : "true");
    if (!form.hidden) renderHandoff();
  });

  byId("handoff-form").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var fb = byId("handoff-feedback");
    postJSON("/api/conversations/" + encodeURIComponent(activeConversationId), {
      status: val("handoff-status"),
      goal: val("handoff-goal"),
      nextStep: val("handoff-next"),
      expertId: val("handoff-expert")
    }, "PATCH")
      .then(function () {
        setFeedback(fb, "Detalhes salvos");
        return refreshState();
      })
      .catch(function (err) { setFeedback(fb, err && err.message ? err.message : "Falha ao salvar", true); });
  });

  byId("orchestrate-btn").addEventListener("click", function () {
    var fb = byId("handoff-feedback");
    var input = byId("chat-input");
    var message = String(input.value || "").trim();
    if (!message) {
      setFeedback(fb, "Escreva no campo do chat o pedido a orquestrar", true, 5000);
      input.focus();
      return;
    }
    postJSON("/api/orchestrate", { message: message, conversationId: activeConversationId })
      .then(function () {
        input.value = "";
        autosize(input);
        updateSendState();
        setFeedback(fb, "Orquestração iniciada");
        return refreshState();
      })
      .catch(function (err) { setFeedback(fb, err && err.message ? err.message : "Falha ao orquestrar", true); });
  });

  // memória: busca e esquecer
  byId("memory-search-form").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var q = val("memory-search").trim();
    var list = byId("memory-search-results");
    list.textContent = "";
    if (!q) return;
    api("/api/memory/search?q=" + encodeURIComponent(q))
      .then(function (data) {
        var current = (data && data.current) || [];
        var history = (data && data.history) || [];
        if (!current.length && !history.length) {
          list.appendChild(el("li", null, "Nada encontrado."));
          return;
        }
        current.forEach(function (entry) {
          list.appendChild(el("li", null, "atual (" + entry.field + "): " + entry.line));
        });
        history.slice(0, 10).forEach(function (entry) {
          list.appendChild(el("li", null, "versão " + formatDate(entry.ts) + " (" + entry.field + "): " + entry.line));
        });
      })
      .catch(function () { list.appendChild(el("li", null, "Falha na busca.")); });
  });

  byId("memory-forget-btn").addEventListener("click", function () {
    var fb = byId("memory-edit-feedback");
    var term = val("memory-forget").trim();
    if (!term) {
      setFeedback(fb, "Informe um termo", true);
      return;
    }
    postJSON("/api/memory/forget", { term: term })
      .then(function (data) {
        var removed = (data && data.removed) || 0;
        setFeedback(fb, removed ? (removed === 1 ? "1 linha removida" : removed + " linhas removidas") : "Nada correspondia ao termo");
        byId("memory-forget").value = "";
        return refreshState();
      })
      .catch(function () { setFeedback(fb, "Falha ao esquecer", true); });
  });

  // artefatos
  byId("artifact-new").addEventListener("click", function () {
    artifactEditingId = "";
    artifactDraftFiles = [];
    openArtifactForm(null);
  });
  byId("artifact-add-file").addEventListener("click", function () {
    if (byId("artifact-form").hidden) return;
    addArtifactFileRow();
  });
  byId("artifact-form").addEventListener("submit", function (ev) {
    ev.preventDefault();
    submitArtifactForm();
  });
  byId("artifact-cancel").addEventListener("click", function () {
    var form = byId("artifact-form");
    if (form) form.hidden = true;
    artifactEditingId = "";
    artifactDraftFiles = [];
    setFeedback(byId("artifact-form-feedback"), "");
    renderArtifacts();
    var newBtn = byId("artifact-new");
    if (newBtn) newBtn.focus();
  });
  byId("artifact-kind").addEventListener("change", function () {
    var kind = byId("artifact-kind").value;
    var files = collectArtifactFormFiles();
    if (files.length === 1 && !String(files[0].content || "").trim() && /^index\.(md|html|txt)$/i.test(files[0].path || "")) {
      files[0].path = artifactDefaultPath(kind);
    }
    artifactDraftFiles = files;
    renderArtifactFileEditor();
    byId("artifact-entry").placeholder = artifactDefaultPath(kind);
  });
  byId("artifact-edit").addEventListener("click", function () {
    if (!artifactDetail || artifactDetail.id !== activeArtifactId) {
      setFeedback(byId("artifact-feedback"), "Aguarde o carregamento do artefato para editar", true);
      return;
    }
    openArtifactForm(artifactDetail);
  });
  byId("artifact-download").addEventListener("click", function () {
    var file = artifactCurrentFile();
    if (!file || !activeArtifactId) return;
    var link = document.createElement("a");
    link.href = artifactFileHref(activeArtifactId, file.path, true);
    link.download = String(file.path || "arquivo.txt").split("/").pop() || "arquivo.txt";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  });
  byId("artifact-copy").addEventListener("click", function () {
    var file = artifactCurrentFile();
    var fb = byId("artifact-feedback");
    if (!file) return;
    var text = String(file.content || "");
    var ok = function () { setFeedback(fb, "Conteúdo copiado"); };
    var fail = function () { setFeedback(fb, "Falha ao copiar", true); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(ok).catch(function () {
        if (fallbackCopy(text)) ok(); else fail();
      });
    } else if (fallbackCopy(text)) ok();
    else fail();
  });
  byId("artifact-delete").addEventListener("click", deleteActiveArtifact);
  byId("artifact-close").addEventListener("click", function () {
    activeArtifactId = "";
    artifactDetail = null;
    artifactFile = "";
    artifactDetailLoading = "";
    var form = byId("artifact-form");
    if (form) form.hidden = true;
    renderArtifacts();
  });

  // tarefas
  byId("task-form").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var input = byId("task-input");
    var text = String(input.value || "").trim();
    if (!text) return;
    postJSON("/api/tasks", { text: text })
      .then(function () {
        input.value = "";
        return refreshState();
      })
      .catch(function () {});
  });

  // feeds
  byId("feed-form").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var fb = byId("feed-feedback");
    postJSON("/api/feeds", { name: val("feed-name").trim(), url: val("feed-url").trim() })
      .then(function () {
        byId("feed-name").value = "";
        byId("feed-url").value = "";
        setFeedback(fb, "Feed adicionado");
        return refreshState();
      })
      .catch(function (err) { setFeedback(fb, err && err.message ? err.message : "Falha ao adicionar feed", true); });
  });

  // configurações: persona
  byId("persona-form").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var fb = byId("persona-feedback");
    postJSON("/api/config", {
      persona: {
        name: val("persona-name"),
        language: val("persona-language"),
        tone: val("persona-tone"),
        guidelines: val("persona-guidelines")
      }
    })
      .then(function () {
        setFeedback(fb, "Persona salva");
        return refreshState();
      })
      .catch(function () { setFeedback(fb, "Falha ao salvar a persona", true); });
  });

  // configurações: proatividade
  byId("briefing-time-add").addEventListener("click", function () {
    if (!addTimeToList("brief", val("briefing-at"))) setFeedback(byId("proactivity-feedback"), "Informe um horário válido", true);
    else setFeedback(byId("proactivity-feedback"), "");
  });
  byId("proactivity-form").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var fb = byId("proactivity-feedback");
    var capRaw = String(val("proactivity-cap") || "").trim();
    var currentCap = state && state.config && state.config.proactivity && state.config.proactivity.dailyCap != null
      ? state.config.proactivity.dailyCap
      : 5;
    var cap = capRaw === "" ? currentCap : Number(capRaw);
    if (!isFinite(cap) || cap < 0 || cap > 20) {
      setFeedback(fb, "Informe um limite entre 0 e 20", true);
      return;
    }
    var briefTimes = briefTimesDraft.slice();
    var briefTyped = normalizeTimeInput(val("briefing-at"));
    if (briefTyped && briefTimes.indexOf(briefTyped) === -1) briefTimes.push(briefTyped);
    briefTimes.sort();
    if (!briefTimes.length) briefTimes = ["08:00"];
    postJSON("/api/config", {
      briefing: { enabled: byId("briefing-enabled").checked, times: briefTimes, at: briefTimes[0] },
      proactivity: {
        level: val("proactivity-level"),
        quietHours: [val("quiet-start"), val("quiet-end")],
        dailyCap: cap,
        active: byId("proactivity-active").checked,
        intervalMinutes: Math.min(1440, Math.max(1, Number(val("proactivity-interval")) || 30))
      }
    })
      .then(function () {
        setFeedback(fb, "Proatividade salva");
        return refreshState();
      })
      .catch(function () { setFeedback(fb, "Falha ao salvar a proatividade", true); });
  });

  byId("presence-run").addEventListener("click", function () {
    var fb = byId("proactivity-feedback");
    postJSON("/api/presence/run", {})
      .then(function (data) {
        setFeedback(fb, data && data.delivered ? "Check-in entregue no chat" : "Check-in não entregue");
        return refreshState();
      })
      .catch(function () { setFeedback(fb, "Falha ao entregar o check-in", true); });
  });

  byId("brief-run").addEventListener("click", function () {
    var fb = byId("proactivity-feedback");
    postJSON("/api/briefing/run", {})
      .then(function (data) {
        setFeedback(fb, data && data.delivered ? "Brief entregue no chat" : "Brief não entregue");
        return refreshState();
      })
      .catch(function () { setFeedback(fb, "Falha ao entregar o brief", true); });
  });

  // configurações: rotinas
  byId("routine-form").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var fb = byId("routine-feedback");
    var title = val("routine-title").trim();
    if (!title) return;
    var days = [];
    var boxes = document.querySelectorAll("#routine-days input[type=checkbox]");
    for (var i = 0; i < boxes.length; i++) {
      if (boxes[i].checked) days.push(Number(boxes[i].value));
    }
    postJSON("/api/routines", {
      title: title,
      instruction: val("routine-instruction"),
      at: val("routine-at") || "09:00",
      days: days
    })
      .then(function () {
        byId("routine-title").value = "";
        byId("routine-instruction").value = "";
        for (var j = 0; j < boxes.length; j++) boxes[j].checked = false;
        setFeedback(fb, "Rotina adicionada");
        return refreshState();
      })
      .catch(function (err) { setFeedback(fb, err && err.message ? err.message : "Falha ao adicionar rotina", true); });
  });

  // configurações: permissões
  byId("sandbox-form").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var fb = byId("sandbox-feedback");
    postJSON("/api/config", {
      sandbox: {
        tools: byId("sandbox-tools").checked,
        researchEnabled: byId("sandbox-research").checked,
        maxFetchBytes: Number(val("sandbox-maxbytes")) || 200000,
        timeoutMs: Number(val("sandbox-timeout")) || 8000
      },
      browser: {
        attachUrl: val("browser-attach").trim(),
        groupTabs: byId("browser-group") ? byId("browser-group").checked : false
      },
      approval: { policy: { connectors: val("policy-connectors") || "some", web: val("policy-web") || "some" } }
    })
      .then(function () {
        setFeedback(fb, "Permissões salvas");
        return refreshState();
      })
      .catch(function () { setFeedback(fb, "Falha ao salvar permissões", true); });
  });

  // configurações: cofre de credenciais
  var vaultForm = byId("vault-form");
  if (vaultForm) {
    vaultForm.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var fb = byId("vault-feedback");
      postJSON("/api/vault", { name: val("vault-name"), user: val("vault-user"), secret: byId("vault-secret").value })
        .then(function () {
          setFeedback(fb, "Credencial guardada");
          vaultForm.reset();
          loadVault();
        })
        .catch(function (err) { setFeedback(fb, (err && err.message) || "Falha ao guardar", true); });
    });
  }

  // configurações: exportar dados
  var exportBtn = byId("export-btn");
  if (exportBtn) {
    exportBtn.addEventListener("click", function () {
      var headers = {};
      if (remoteToken) headers["X-OPIN-Token"] = remoteToken;
      fetch("/api/export", { headers: headers })
        .then(function (res) {
          if (!res.ok) throw new Error("falha");
          return res.blob();
        })
        .then(function (blob) {
          var url = URL.createObjectURL(blob);
          var a = document.createElement("a");
          a.href = url;
          a.download = "opin-bot-export.json";
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
          setFeedback(byId("data-feedback"), "Exportado");
        })
        .catch(function () { setFeedback(byId("data-feedback"), "Falha ao exportar", true); });
    });
  }

  // configurações: acesso remoto
  function applyRemoteToken(token) {
    remoteToken = token || "";
    try {
      if (remoteToken) localStorage.setItem("opin.remoteToken", remoteToken);
      else localStorage.removeItem("opin.remoteToken");
    } catch (e) {}
    var field = byId("remote-token");
    if (field) field.value = remoteToken;
    connectEvents();
  }

  byId("remote-form").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var fb = byId("remote-feedback");
    var enabled = byId("remote-enabled").checked;
    postJSON("/api/config", { remote: { enabled: enabled } })
      .then(function (data) {
        var token = data && data.config && data.config.remote ? data.config.remote.token : "";
        if (enabled) applyRemoteToken(token || remoteToken);
        else applyRemoteToken("");
        setFeedback(fb, enabled ? "Token exigido nas rotas de API" : "Acesso remoto desligado");
        return refreshState();
      })
      .catch(function (err) { setFeedback(fb, err && err.message ? err.message : "Falha ao salvar", true); });
  });

  byId("remote-rotate").addEventListener("click", function () {
    var fb = byId("remote-feedback");
    postJSON("/api/remote/rotate", {})
      .then(function (data) {
        var token = data && data.token ? data.token : "";
        if (token) applyRemoteToken(token);
        setFeedback(fb, "Novo token gerado");
        return refreshState();
      })
      .catch(function () { setFeedback(fb, "Falha ao gerar token", true); });
  });

  // configurações: especialistas
  byId("expert-form").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var fb = byId("expert-feedback");
    var name = val("expert-name").trim();
    if (!name) return;
    postJSON("/api/experts", { name: name, instructions: val("expert-instructions") })
      .then(function () {
        byId("expert-name").value = "";
        byId("expert-instructions").value = "";
        setFeedback(fb, "Especialista adicionado");
        return refreshState();
      })
      .catch(function () { setFeedback(fb, "Falha ao adicionar especialista", true); });
  });

  // configurações: custo
  byId("cost-form").addEventListener("input", function () { costFormDirty = true; });
  byId("fallback-add").addEventListener("click", function () {
    costFormDirty = true;
    addFallbackRow("", "");
  });
  byId("cost-form").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var fb = byId("cost-feedback");
    var prices = {};
    var raw = val("cost-prices").trim();
    if (raw) {
      try {
        prices = JSON.parse(raw);
      } catch (e) {
        setFeedback(fb, "JSON de preços inválido", true);
        return;
      }
      if (!prices || typeof prices !== "object" || Array.isArray(prices)) {
        setFeedback(fb, "Preços devem ser um objeto JSON", true);
        return;
      }
      var priceKeys = Object.keys(prices);
      for (var k = 0; k < priceKeys.length; k++) {
        var entry = prices[priceKeys[k]];
        var inPrice = entry && Number(entry.inputPer1M);
        var outPrice = entry && Number(entry.outputPer1M);
        if (!entry || typeof entry !== "object" || Array.isArray(entry) ||
            !isFinite(inPrice) || inPrice < 0 || !isFinite(outPrice) || outPrice < 0) {
          setFeedback(fb, "Cada preço precisa de inputPer1M e outputPer1M numéricos", true);
          return;
        }
      }
    }
    var capRaw = String(val("cost-cap") || "").trim();
    var currentCap = state && state.config && state.config.model && state.config.model.dailyCapUsd != null
      ? state.config.model.dailyCapUsd
      : 0;
    var capUsd = capRaw === "" ? currentCap : Number(capRaw);
    if (!isFinite(capUsd) || capUsd < 0) {
      setFeedback(fb, "Informe um teto em dólares igual ou maior que zero", true);
      return;
    }
    var fallbacks = [];
    var rows = document.querySelectorAll("#fallback-rows .fallback-row");
    for (var i = 0; i < rows.length; i++) {
      var p = rows[i].querySelector(".fb-provider");
      var m = rows[i].querySelector(".fb-model");
      if (p && m && p.value.trim() && m.value.trim()) {
        fallbacks.push({ provider: p.value.trim(), model: m.value.trim() });
      }
    }
    postJSON("/api/config", {
      model: {
        fallbacks: fallbacks,
        dailyCapUsd: capUsd,
        prices: prices
      }
    })
      .then(function () {
        costFormDirty = false;
        setFeedback(fb, "Custo salvo");
        return refreshState();
      })
      .catch(function (err) { setFeedback(fb, err && err.message ? err.message : "Falha ao salvar custo", true); });
  });

  refreshState().then(function () {
    if (state) connectEvents();
    loadModels(false);
    loadProviders();
  });
  if (typeof EventSource === "undefined") {
    loadModels(false);
    loadProviders();
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", setup);
} else {
  setup();
}

var takeoverState = { on: false, reason: "" };
var takeoverRelayOnline = true;

function renderTakeover() {
  var btn = byId("browser-takeover-btn");
  var banner = byId("browser-takeover-banner");
  if (!btn || !banner) return;
  var on = takeoverState.on === true;
  btn.setAttribute("aria-pressed", on ? "true" : "false");
  btn.setAttribute(
    "aria-label",
    on ? "Liberar o navegador para o bot" : "Entregar o navegador ao humano para login ou captcha"
  );
  btn.classList.toggle("relay-off", !takeoverRelayOnline);
  btn.title = !takeoverRelayOnline
    ? "Relay do navegador fora do ar. Inicie com: node scripts/browser-relay.mjs"
    : on ? "Liberar o navegador para o bot" : "Entregar o navegador ao humano para login ou captcha";
  banner.hidden = !on;
  byId("browser-takeover-title").textContent = on ? "Navegador entregue ao humano" : "Navegador liberado para o bot";
  byId("browser-takeover-detail").textContent = on
    ? (takeoverState.reason ? takeoverState.reason + ". " : "") + "O bot não age no navegador até você liberar."
    : "O bot voltou a agir no navegador.";
}

function refreshTakeover() {
  return api("/api/browser/takeover")
    .then(function (out) {
      takeoverState = out || { on: false, reason: "" };
      takeoverRelayOnline = true;
      renderTakeover();
    })
    .catch(function () {
      takeoverState = { on: false, reason: "" };
      takeoverRelayOnline = false;
      renderTakeover();
    });
}

function applyTakeover(enable, reason) {
  return postJSON("/api/browser/takeover", { enable: enable === true, reason: String(reason || "") })
    .then(function (out) {
      takeoverState = out || takeoverState;
      takeoverRelayOnline = true;
      renderTakeover();
      return out;
    })
    .catch(function (err) {
      setFeedback(byId("chat-feedback"), err && err.message ? err.message : "Falha ao alterar o navegador", true);
      throw err;
    });
}

function bindTakeover() {
  var btn = byId("browser-takeover-btn");
  if (btn) {
    btn.addEventListener("click", function () {
      if (takeoverState.on === true) {
        applyTakeover(false, "").then(refreshTakeover).catch(function () {});
      } else {
        applyTakeover(true, "Você pediu a janela para fazer login ou captcha").then(refreshTakeover).catch(function () {});
      }
    });
  }
  var done = byId("takeover-done");
  var skip = byId("takeover-skip");
  if (done) done.addEventListener("click", function () { applyTakeover(false, "").then(refreshTakeover).catch(function () {}); });
  if (skip) skip.addEventListener("click", function () { applyTakeover(false, "").then(refreshTakeover).catch(function () {}); });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", function () {
    bindTakeover();
    refreshTakeover();
  });
} else {
  bindTakeover();
  refreshTakeover();
}
