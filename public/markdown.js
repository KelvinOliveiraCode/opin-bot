// Renderizador Markdown do chat: seguro por construção (escapa tudo e só
// reabre as marcas que ele mesmo monta). Diagramas ```mermaid saem como
// placeholder com o código em data-src (URI-encoded) para o app montar.
(function (root) {
  "use strict";

  function escapeHtml(text) {
    return String(text == null ? "" : text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function inline(text) {
    var out = escapeHtml(text);
    out = out.replace(/`([^`\n]+)`/g, function (_, code) {
      return "<code>" + code + "</code>";
    });
    out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, function (_, label, url) {
      return '<a href="' + url.replace(/"/g, "%22") + '" target="_blank" rel="noopener noreferrer">' + label + "</a>";
    });
    out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    out = out.replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?:;]|$)/g, "$1<em>$2</em>");
    out = out.replace(/~~([^~]+)~~/g, "<del>$1</del>");
    return out;
  }

  function markdownToHtml(text) {
    var lines = String(text || "").replace(/\r\n/g, "\n").split("\n");
    var out = [];
    var para = [];
    var i = 0;

    function flushPara() {
      if (!para.length) return;
      out.push("<p>" + para.map(inline).join("<br>") + "</p>");
      para = [];
    }

    while (i < lines.length) {
      var line = lines[i];
      var fence = /^\s*(`{3,}|~{3,})\s*([a-z0-9_-]*)\s*$/i.exec(line);
      if (fence) {
        flushPara();
        var marker = fence[1];
        var lang = String(fence[2] || "").toLowerCase();
        var buf = [];
        i++;
        var close = new RegExp("^\\s*" + marker[0] + "{" + marker.length + ",}\\s*$");
        while (i < lines.length && !close.test(lines[i])) {
          buf.push(lines[i]);
          i++;
        }
        i++;
        var body = buf.join("\n");
        if (lang === "mermaid") {
          out.push(
            '<div class="mermaid-box"><div class="mermaid" data-src="' +
              encodeURIComponent(body) +
              '"></div></div>'
          );
        } else {
          out.push(
            "<pre class=\"md-code\"><code" +
              (lang ? ' class="lang-' + lang + '"' : "") +
              ">" +
              escapeHtml(body) +
              "</code></pre>"
          );
        }
        continue;
      }

      var heading = /^\s*(#{1,6})\s+(.+)$/.exec(line);
      if (heading) {
        flushPara();
        var level = Math.min(6, heading[1].length + 1);
        out.push("<h" + level + ">" + inline(heading[2]) + "</h" + level + ">");
        i++;
        continue;
      }

      if (/^\s*(?:---+|\*\*\*+|___+)\s*$/.test(line)) {
        flushPara();
        out.push("<hr>");
        i++;
        continue;
      }

      var isRow = /^\s*\|.*\|\s*$/.test(line);
      if (isRow && i + 1 < lines.length && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1])) {
        flushPara();
        var headers = line.split("|").slice(1, -1).map(function (s) { return s.trim(); });
        i += 2;
        var rows = [];
        while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) {
          rows.push(lines[i].split("|").slice(1, -1).map(function (s) { return s.trim(); }));
          i++;
        }
        var html = ['<table class="md-table"><thead><tr>'];
        headers.forEach(function (cell) { html.push("<th>" + inline(cell) + "</th>"); });
        html.push("</tr></thead><tbody>");
        rows.forEach(function (cells) {
          html.push("<tr>");
          cells.forEach(function (cell) { html.push("<td>" + inline(cell) + "</td>"); });
          html.push("</tr>");
        });
        html.push("</tbody></table>");
        out.push(html.join(""));
        continue;
      }

      var ulRe = /^\s*[-*+]\s+(.+)$/;
      var olRe = /^\s*\d+[.)]\s+(.+)$/;
      var firstUl = ulRe.exec(line);
      var firstOl = olRe.exec(line);
      if (firstUl || firstOl) {
        flushPara();
        var ordered = !firstUl;
        var items = [];
        var itemRe = ordered ? olRe : ulRe;
        while (i < lines.length) {
          var m = itemRe.exec(lines[i]);
          if (!m) break;
          items.push(m[1]);
          i++;
        }
        var tag = ordered ? "ol" : "ul";
        out.push(
          "<" + tag + ' class="md-list">' +
            items.map(function (item) { return "<li>" + inline(item) + "</li>"; }).join("") +
            "</" + tag + ">"
        );
        continue;
      }

      var quote = /^\s*>\s?(.*)$/.exec(line);
      if (quote) {
        flushPara();
        out.push("<blockquote>" + inline(quote[1]) + "</blockquote>");
        i++;
        continue;
      }

      if (!line.trim()) {
        flushPara();
        i++;
        continue;
      }

      para.push(line);
      i++;
    }

    flushPara();
    return out.length ? out.join("") : '<p class="md-empty"></p>';
  }

  var api = { escapeHtml: escapeHtml, inline: inline, markdownToHtml: markdownToHtml };
  root.OpinMarkdown = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
