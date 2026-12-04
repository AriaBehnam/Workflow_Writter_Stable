/* Simple view: what the workflow does, without the details — "Pickup from area @SOURCE",
   "Request → POST http://… (feedback_type=pickup_done)". Read-only; click an action to edit it. */
(function (WF) {
  "use strict";
  const { h } = WF.dom;
  const F = WF.ui.form;
  const R = WF.registry;
  const G = WF.generator;
  const S = WF.summary;

  /** Open the detailed view with this action unfolded and scrolled into view. */
  function editAction(index) {
    const a = F.state.actions[index];
    if (a) a.collapsed = false;
    F.collapsed.actions = false;
    F.setView("detailed");
    const card = F.root.querySelectorAll(".action-card")[index];
    if (card) {
      card.scrollIntoView({ block: "start" });
      card.classList.add("flash");
      setTimeout(() => card.classList.remove("flash"), 1200);
    }
  }

  /* ---------- colour coding ---------- */

  // label and colour of each action type come from the vocabulary (same as the detailed view)
  const typeDef = (t) => R.find("ACTION_TYPES", t) || {};
  const typeLabel = (t) => typeDef(t).label || String(t || "").replace(/_/g, " ");
  /** "Pickup from area X" -> "from area X" (the coloured type label says Pickup). */
  function headRest(a) {
    const label = typeLabel(a.type);
    return a.head.toLowerCase().startsWith(label.toLowerCase() + " ") ? a.head.slice(label.length + 1) : a.head;
  }

  /** Event name -> colour group: order events, action events, problems (timeouts, retries, errors). */
  function eventKind(name) {
    if (/timeout|retries|error|fail|cancel|protectivestop|abort/.test(name)) return "problem";
    if (/^order_/.test(name)) return "order";
    return "action";
  }

  /** Text with @VARIABLES, URLs, GET / POST, NOT and workflow / action links highlighted. */
  function rich(text) {
    const out = [];
    const re = /(@[A-Za-z_][\w.]*(?:;[^\s,()]+)*)|(https?:\/\/[^\s,()]+)|\b(GET|POST)\b|\b(NOT)\b|(request →)|(go to action #\S+|start workflow \d+)/g;
    let last = 0;
    let m;
    while ((m = re.exec(text))) {
      if (m.index > last) out.push(text.slice(last, m.index));
      const cls = m[1] ? "var-chip" : m[2] ? "tok-url" : m[3] ? "tok-method" : m[4] ? "tok-not" : m[5] ? "tok-req" : "tok-link";
      out.push(h(m[1] || m[2] ? "code" : "span", { class: cls }, m[0]));
      last = re.lastIndex;
    }
    if (last < text.length) out.push(text.slice(last));
    return out;
  }

  function card(kind, title, body, meta) {
    return h("section", { class: "section section--" + kind + " simple-card" }, h("div", { class: "section-head static" }, h("h2", null, title), h("span", { class: "grow" }), meta), h("div", { class: "section-body" }, body));
  }

  function events(list) {
    if (!list.length) return null;
    return h(
      "ul",
      { class: "simple-events" },
      list.map((e) => h("li", { "data-goto": e.goto == null ? null : String(e.goto) }, h("span", { class: "ev-name ev-" + eventKind(e.name) }, e.name.replace(/_/g, " ")), h("span", { class: "ev-arrow" }, "→"), h("span", null, rich(e.text))))
    );
  }

  function variablesCard() {
    const types = new Map(R.all("VAR_TYPES").map((t) => [t.value, t.label || t.value]));
    const declared = F.state.variables.filter((v) => String(v.name || "").trim());
    const names = new Set(declared.map((v) => G.cleanVarName(v.name)));
    const used = G.scanVariables(F.state).filter((u) => !u.special && !names.has(u.name));
    if (!declared.length && !used.length) return null;
    return card(
      "variables",
      "Variables (HMI)",
      h(
        "ul",
        { class: "simple-lines" },
        declared.map((v) => h("li", null, h("code", { class: "var-chip" }, "@" + G.cleanVarName(v.name)), " ", types.get(v.type) || v.type, v.desc ? h("span", { class: "muted" }, " · " + v.desc) : null)),
        used.map((u) => h("li", null, h("code", { class: "var-chip" }, "@" + u.name), h("span", { class: "muted" }, " used in the workflow")))
      ),
      h("span", { class: "section-count" }, String(declared.length + used.length))
    );
  }

  /* ---------- jump arrows (action_gotoN) ---------- */

  let observer = null;

  /** Lanes so that overlapping jumps do not share a line; shortest jumps closest to the steps. */
  function laneJumps(actions) {
    const jumps = [];
    actions.forEach((a) =>
      a.events.forEach((e, k) => {
        if (e.goto != null && e.goto >= 0 && e.goto < actions.length && e.goto !== a.index) jumps.push({ from: a.index, ev: k, to: e.goto });
      })
    );
    const lanes = [];
    jumps
      .sort((x, y) => Math.abs(x.to - x.from) - Math.abs(y.to - y.from))
      .forEach((j) => {
        const lo = Math.min(j.from, j.to);
        const hi = Math.max(j.from, j.to);
        let lane = lanes.findIndex((used) => used.every(([a, b]) => hi < a || lo > b));
        if (lane < 0) lane = lanes.push([]) - 1;
        lanes[lane].push([lo, hi]);
        j.lane = lane;
      });
    return { jumps, lanes: lanes.length };
  }

  const LANE = 10;
  const SVG = "http://www.w3.org/2000/svg";
  const gutter = (plan) => 6 + plan.lanes * LANE + 8;

  function marker(kind) {
    const m = document.createElementNS(SVG, "marker");
    m.setAttribute("id", "jump-head-" + kind);
    m.setAttribute("viewBox", "0 0 8 8");
    m.setAttribute("refX", "7");
    m.setAttribute("refY", "4");
    m.setAttribute("markerWidth", "7");
    m.setAttribute("markerHeight", "7");
    m.setAttribute("orient", "auto");
    m.setAttribute("class", "jump-head jump-" + kind);
    const p = document.createElementNS(SVG, "path");
    p.setAttribute("d", "M0 0 L8 4 L0 8 z");
    m.append(p);
    return m;
  }

  /** Draw the arrows: from the event line of the action to the number of the target action. */
  function drawJumps(wrap, svg, list, plan) {
    const box = wrap.getBoundingClientRect();
    if (!box.height) return;
    const steps = list.querySelectorAll(":scope > .simple-step");
    const edge = gutter(plan);
    svg.setAttribute("width", String(edge));
    svg.setAttribute("height", String(Math.ceil(box.height)));
    const defs = document.createElementNS(SVG, "defs");
    defs.append(marker("fwd"), marker("back"));
    svg.replaceChildren(defs);
    const mid = (el) => {
      const r = el.getBoundingClientRect();
      return Math.round(r.top - box.top + r.height / 2);
    };
    plan.jumps.forEach((j) => {
      const from = steps[j.from];
      const to = steps[j.to];
      if (!from || !to) return;
      const evLine = from.querySelectorAll(".simple-events > li")[j.ev];
      const y1 = mid(evLine || from.querySelector(".step-no"));
      const y2 = mid(to.querySelector(".step-no"));
      const x = 6 + (plan.lanes - 1 - j.lane) * LANE;
      const r = Math.min(5, Math.abs(y2 - y1) / 2);
      const dir = y2 > y1 ? 1 : -1;
      const kind = j.to < j.from ? "back" : "fwd";
      const path = document.createElementNS(SVG, "path");
      // out to the lane, along it, and back in to the target with an arrow head
      path.setAttribute("d", "M" + edge + " " + y1 + " H" + (x + r) + " Q" + x + " " + y1 + " " + x + " " + (y1 + dir * r) + " V" + (y2 - dir * r) + " Q" + x + " " + y2 + " " + (x + r) + " " + y2 + " H" + (edge - 2));
      path.setAttribute("class", "jump jump-" + kind);
      path.setAttribute("marker-end", "url(#jump-head-" + kind + ")");
      const title = document.createElementNS(SVG, "title");
      title.textContent = "#" + from.querySelector(".step-no").textContent + " → #" + to.querySelector(".step-no").textContent;
      path.append(title);
      svg.append(path);
    });
  }

  function stepList(sum) {
    const plan = laneJumps(sum.actions);
    const list = h(
      "ol",
      { class: "simple-steps" },
      sum.actions.map((a) => {
        const def = typeDef(a.type);
        return h(
          "li",
          {
            class: "simple-step",
            style: def.color ? "--kind: " + def.color : null,
            role: "button",
            tabindex: "0",
            "data-tip": "Edit this action",
            onClick: () => editAction(a.index),
            onKeydown: (e) => {
              if (e.key === "Enter") editAction(a.index);
            }
          },
          h("span", { class: "step-no" }, String(a.key)),
          h(
            "div",
            { class: "step-main" },
            h("div", { class: "step-head" }, h("span", { class: "step-type" }, typeLabel(a.type)), rich(headRest(a))),
            a.comment ? h("div", { class: "muted step-comment" }, a.comment) : null,
            a.details.length ? h("div", { class: "step-details" }, rich(a.details.join(" · "))) : null,
            events(a.events)
          )
        );
      })
    );
    if (observer) observer.disconnect();
    if (!plan.jumps.length) return list;
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("class", "jump-lines");
    svg.setAttribute("aria-hidden", "true");
    const wrap = h("div", { class: "simple-flow", style: "padding-left: " + gutter(plan) + "px" }, svg, list);
    // drawn once laid out, and again when the size changes (text wraps differently)
    observer = new ResizeObserver(() => drawJumps(wrap, svg, list, plan));
    observer.observe(list);
    return wrap;
  }

  function view() {
    const res = G.build(F.state);
    // brief: the main information; full: every detail (condition rules, retries …)
    const sum = S.summarize(res.id, res.workflow, { brief: !R.isDev() });
    const workflow = card(
      "workflow",
      "Workflow",
      h("div", { class: "simple-title" }, h("strong", null, "#" + sum.id), "  ", sum.name || "Untitled", sum.disabled ? h("span", { class: "lozenge warn" }, "Disabled") : null)
    );
    const order = card(
      "order",
      "Order",
      [h("ul", { class: "simple-lines" }, sum.order.map((line) => h("li", null, rich(line)))), events(sum.orderEvents)]
    );
    const actions = card(
      "actions",
      "Actions",
      sum.actions.length ? stepList(sum) : h("div", { class: "empty" }, "No actions yet."),
      h("span", { class: "section-count" }, String(sum.actions.length))
    );
    return [workflow, order, variablesCard(), actions];
  }

  WF.ui.simple = { view };
})(window.WF);
