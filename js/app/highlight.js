/* Read-only JSON code view, editor style:
   - syntax colors; @VARIABLES get their own color
   - vertical indent guides
   - hovering a line highlights the object / array around it, its brackets and its guide
   - fold arrows (▾ / ▸) to collapse objects; folds are remembered by JSON path */
(function (root) {
  "use strict";

  const TOKEN = /("(?:\\.|[^"\\])*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false|null)\b|([{}[\],:])/g;
  const folds = new Set();
  let host = null;
  let model = null;
  let lineEls = [];

  function esc(s) {
    return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  function markVars(escaped) {
    return escaped.replace(/@[A-Za-z_][A-Za-z0-9_.]*/g, (m) => '<span class="syn-var">' + m + "</span>");
  }

  function analyze(text) {
    const lines = text.split("\n");
    const blocks = [];
    const stack = [];
    let pendingKey = null;

    const rows = lines.map((line, l) => {
      const indent = line.match(/^ */)[0].length;
      const guides = Math.floor(indent / 2);
      const rest = line.slice(guides * 2);
      let html = "";
      let last = 0;
      rest.replace(TOKEN, (m, str, colon, number, bool, punct, offset) => {
        html += esc(rest.slice(last, offset));
        last = offset + m.length;
        if (str && colon) {
          pendingKey = str.slice(1, -1);
          html += '<span class="syn-key">' + markVars(esc(str)) + '</span><span class="syn-p">' + esc(colon) + "</span>";
        } else if (str) {
          pendingKey = null;
          html += '<span class="syn-str">' + markVars(esc(str)) + "</span>";
        } else if (number) {
          pendingKey = null;
          html += '<span class="syn-num">' + number + "</span>";
        } else if (bool) {
          pendingKey = null;
          html += '<span class="syn-bool">' + bool + "</span>";
        } else if (punct === "{" || punct === "[") {
          const parent = stack[stack.length - 1];
          const seg = pendingKey !== null ? pendingKey : parent ? "#" + parent.children++ : "root";
          pendingKey = null;
          const b = { id: blocks.length, open: l, close: l, depth: stack.length, key: (parent ? parent.key + "/" : "") + seg, children: 0 };
          blocks.push(b);
          stack.push(b);
          html += '<span class="syn-p br" data-b="' + b.id + '">' + punct + "</span>";
        } else if (punct === "}" || punct === "]") {
          const b = stack.pop();
          if (b) b.close = l;
          html += '<span class="syn-p br"' + (b ? ' data-b="' + b.id + '"' : "") + ">" + punct + "</span>";
        } else {
          html += '<span class="syn-p">' + esc(punct) + "</span>";
        }
        return m;
      });
      html += esc(rest.slice(last));
      return { guides, html };
    });

    // opener[l]: multi-line block starting on line l; inner[l]: innermost block that contains line l
    const opener = [];
    const inner = [];
    blocks.forEach((b) => {
      if (b.close > b.open) {
        opener[b.open] = b;
        for (let l = b.open + 1; l <= b.close; l++) inner[l] = b;
      }
    });
    return { rows, blocks, opener, inner };
  }

  function draw() {
    const { rows, opener } = model;
    const hidden = new Array(rows.length).fill(false);
    let html = "";
    rows.forEach((row, l) => {
      if (hidden[l]) return;
      const b = opener[l];
      const folded = b && folds.has(b.key);
      let content = row.html;
      if (folded) {
        for (let k = b.open + 1; k <= b.close; k++) hidden[k] = true;
        content += '<span class="fold-ph" data-fold="' + b.id + '" data-tip="Expand">⋯</span>' + rows[b.close].html;
      }
      const marker = b
        ? '<span class="fold-btn" data-fold="' + b.id + '" role="button" aria-label="' + (folded ? "Expand" : "Collapse") + '">' + (folded ? "▸" : "▾") + "</span>"
        : "";
      let guides = "";
      for (let g = 0; g < row.guides; g++) guides += '<span class="ig" data-g="' + g + '">  </span>';
      html +=
        '<div class="cl" data-l="' + l + '"><span class="ln">' + (l + 1) + '</span><span class="fg">' + marker + '</span><span class="lc">' + guides + (content || " ") + "</span></div>";
    });
    host.innerHTML = html;
    lineEls = [];
    host.querySelectorAll(".cl").forEach((el) => (lineEls[Number(el.dataset.l)] = el));
  }

  function clearHover() {
    if (!host) return;
    host.querySelectorAll(".hover-line, .in-block, .br-on, .ig-on").forEach((el) => el.classList.remove("hover-line", "in-block", "br-on", "ig-on"));
  }

  function hover(l) {
    clearHover();
    const lineEl = lineEls[l];
    if (!lineEl) return;
    lineEl.classList.add("hover-line");
    const b = model.opener[l] || model.inner[l];
    if (!b) return;
    for (let k = b.open; k <= b.close; k++) {
      const el = lineEls[k];
      if (!el) continue;
      el.classList.add("in-block");
      if (k > b.open && k < b.close) {
        const g = el.querySelector('.ig[data-g="' + b.depth + '"]');
        if (g) g.classList.add("ig-on");
      }
    }
    host.querySelectorAll('.br[data-b="' + b.id + '"]').forEach((el) => el.classList.add("br-on"));
  }

  function attach(el) {
    host = el;
    el.addEventListener("mousemove", (e) => {
      const line = e.target.closest && e.target.closest(".cl");
      if (line) hover(Number(line.dataset.l));
    });
    el.addEventListener("mouseleave", clearHover);
    el.addEventListener("click", (e) => {
      const t = e.target.closest && e.target.closest("[data-fold]");
      if (!t) return;
      const b = model.blocks[Number(t.dataset.fold)];
      if (!b) return;
      if (folds.has(b.key)) folds.delete(b.key);
      else folds.add(b.key);
      draw();
      hover(b.open);
    });
  }

  function render(el, text) {
    if (host !== el) attach(el);
    model = analyze(text);
    draw();
  }

  root.WF = root.WF || {};
  root.WF.highlight = { render, expandAll: () => { folds.clear(); if (model) draw(); } };
})(window);
