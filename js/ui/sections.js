/* The form's sections: Workflow, Order, Variables and Actions (with drag and drop). */
(function (WF) {
  "use strict";
  const { h, icon, info, unit } = WF.dom;
  const F = WF.ui.form;
  const C = WF.ui.controls;
  const E = WF.ui.editors;
  const R = WF.registry;
  const M = WF.model;
  const G = WF.generator;
  const J = WF.json;

  /* ---------- helpers ---------- */

  function datalists() {
    const vars = R.options("SPECIAL_VARS").map((v) => h("option", { value: v.value }, v.hint));
    F.state.variables.forEach((v) => {
      const n = G.cleanVarName(v.name);
      if (n) vars.push(h("option", { value: G.varDeclaration(v) }, "Your variable @" + n));
    });
    foundVariables().filter((u) => !u.special).forEach((u) => vars.push(h("option", { value: "@" + u.name }, "Used in " + u.where.join(", "))));
    const exprs = ["@REQUEST", "@RESPONSE.body", "@RESPONSE.body.target", "@MAPPING;target;@BARCODE"].map((v) => h("option", { value: v }));
    const ids = R.options("SPECIAL_WORKFLOW_IDS").map((x) => h("option", { value: x.value }, x.hint));
    return [h("datalist", { id: "dl-vars" }, vars), h("datalist", { id: "dl-target-expr" }, exprs), h("datalist", { id: "dl-wf-ids" }, ids)];
  }

  /** @VARIABLES typed into text fields that are not declared in the Variables section,
      including special variables (@ORDERID, @SERIALNUMBER …). */
  function foundVariables() {
    const declared = new Set(F.state.variables.map((v) => G.cleanVarName(v.name)));
    return G.scanVariables(F.state).filter((u) => u.special || !declared.has(u.name));
  }

  function needsTarget(a) {
    const def = R.find("ACTION_TYPES", a.type);
    return def ? !!def.needsTarget : !!a.needsTarget;
  }

  function summaryText(a) {
    const time = String(a.time == null ? "" : a.time).trim();
    if (a.type === "wait" && !a.targetOn) return time ? time + " s" : "60 s (default)";
    if (a.type === "charge" && !a.targetOn) return "nearest charging station";
    if (!a.targetOn) return needsTarget(a) ? "no target" : "";
    const t = a.target;
    switch (t.mode) {
      case "stations":
        return J.list(t.stations).join(", ") || "no station yet";
      case "areas":
        return "area " + (J.list(t.areas).join(", ") || "?");
      case "stationorarea":
        return J.list(t.mixed).join(", ") || "no station yet";
      case "variable": {
        const v = F.state.variables.find((x) => x.uid === t.varUid);
        return v ? "@" + G.cleanVarName(v.name) : "variable?";
      }
      case "barcode":
        return "@BARCODE";
      case "expression":
        return t.expr || "?";
    }
    return "";
  }

  function actionLabel(a, i) {
    const s = summaryText(a);
    return String(i) + " · " + a.type + (s ? " → " + s : "");
  }

  function reuid(obj) {
    if (Array.isArray(obj)) obj.forEach(reuid);
    else if (obj && typeof obj === "object") {
      if ("uid" in obj) obj.uid = M.uid();
      Object.keys(obj).forEach((k) => reuid(obj[k]));
    }
    return obj;
  }

  /* ---------- Workflow ---------- */

  function workflowSection() {
    const m = F.state.meta;
    const status = h("span", { class: "lozenge" });
    F.live(() => {
      const off = Number(m.status) === 99;
      status.className = "lozenge " + (off ? "" : "success");
      status.textContent = off ? "Disabled" : "Enabled";
    });
    // Special ids (e.g. purge) are offered only when a pack registers them.
    const specialIds = R.options("SPECIAL_WORKFLOW_IDS").length > 0;
    const idInput = specialIds
      ? C.textInput(m, "id", { label: "Workflow id", list: "dl-wf-ids", mono: true })
      : C.textInput(m, "id", { type: "number", label: "Workflow id", min: "0" });
    const statusToggle = h(
      "label",
      { class: "toggle" },
      h("input", {
        type: "checkbox",
        checked: Number(m.status) !== 99,
        onChange: (e) => {
          m.status = e.target.checked ? 0 : 99;
          F.refresh();
        }
      }),
      h("span", { class: "track" }),
      h("span", { class: "toggle-label" }, "Enabled")
    );
    return C.section(
      "workflow",
      "Workflow",
      () => [
        h(
          "div",
          { class: "grid" },
          C.field("Workflow id", idInput, "Unique integer, e.g. 17. Not 1a or 23.2."),
          C.field("Name", C.textInput(m, "name", { placeholder: "Friendly name", label: "Name" }), "Friendly name shown on the HMI."),
          C.field("Status", statusToggle, "Enabled = 0. Disabled = 99, which also hides it on the HMI.")
        ),
        h("div", { class: "options" }, E.attributesEditor("workflow", m))
      ],
      status
    );
  }

  /* ---------- Order ---------- */

  function orderSection() {
    const o = F.state.order;
    return C.section(
      "order",
      "Order",
      () => [
        h(
          "div",
          { class: "grid" },
          C.optionalField("Priority", o.priority, null, "Lower value = higher priority. May be negative. Default 50."),
          C.optionalField("Repeat", o.repeat, "times", "How often the order runs. Default 1."),
          C.optionalField(
            "Concurrency",
            o.concurrency,
            "%",
            "If other vehicles already work in the same target area (e.g. the same block-storage channel) as the first action of this order, the order is not started while other orders are waiting. Avoids two vehicles blocking each other. Value in %, default 0."
          ),
          h("div", { class: "field" }, h("span", { class: "label-row" }, C.toggle(o.unique, "on", "Unique", { refreshOnly: true }), info("Only one order of this workflow can run at a time. A second one is rejected with an error.")))
        ),
        h(
          "div",
          { class: "grid" },
          C.field(
            "Recipient",
            [
              C.segmented(o.recipient, "mode", [{ value: "none", label: "Any vehicle" }, { value: "self", label: "This vehicle (@SERIALNUMBER)" }, { value: "list", label: "Specific" }], "Recipient"),
              o.recipient.mode === "list" &&
                h(
                  "div",
                  { class: "row" },
                  C.textInput(o.recipient, "serials", { placeholder: "Serial numbers: 12345678, 87654321", mono: true, cls: "grow", label: "Serial numbers" }),
                  C.textInput(o.recipient, "collectives", { placeholder: "Collectives: col1, col2", mono: true, cls: "grow", label: "Collectives" })
                ),
              o.recipient.indexed &&
                h("span", { class: "label-row" }, C.toggle(o.recipient, "indexed", 'Written as {"0": { … }}', { refreshOnly: true }), info("The form of the manual's calibration example (10.11.4). Switch off to write the recipient directly."))
            ],
            "Which vehicles may run the order. This vehicle = the one that created the order.",
            "wide"
          )
        ),
        h(
          "div",
          { class: "options" },
          C.option("Start condition", "start", o.start, () => E.conditionEditor(o.start.cond), "The order waits until this is true before it starts."),
          C.option("Create condition", "create", o.create, () => E.conditionEditor(o.create.cond), "The order is only created when this is true."),
          E.conditionOptions("order", o),
          C.block("Order events", "event", E.eventsEditor(o.events, "order"), "Events of the whole order: created, started, done, canceled. Events of a single action are set on the action."),
          E.attributesEditor("order", o)
        )
      ],
      null,
      "Settings of the order that the workflow creates."
    );
  }

  /* ---------- Variables ---------- */

  /** Variables typed into fields (requests, notifications …), listed live while typing. */
  function foundVariablesList() {
    const box = h("div", { class: "found-vars" });
    F.live(() => {
      const found = foundVariables();
      box.replaceChildren(
        ...(found.length
          ? [
              h("span", { class: "label-row" }, h("span", { class: "label" }, "Used in the workflow"), WF.dom.info("Variables written in text fields such as requests. Add one to the list above to pick it as a target or give it an HMI description.")),
              // user variables first, then special ones
              ...found
                .slice()
                .sort((a, b) => Number(a.special) - Number(b.special))
                .map((u) =>
                  h(
                    "div",
                    { class: "box-row found-var" },
                    h("span", { class: "lozenge" + (u.special ? " blue" : "") }, u.special ? "special" : "auto"),
                    h("span", { class: "code-key attr-key" }, "@" + u.name),
                    u.special ? u.hint && h("span", { class: "unit" }, u.hint) : (u.desc || u.type) && h("span", { class: "unit" }, [u.desc, u.type].filter(Boolean).join(" · ")),
                    h("span", { class: "unit grow" }, "in " + u.where.join(", ")),
                    !u.special && C.addBtn("Add to variables", () => F.state.variables.push(M.newVariable(u.name, u.desc, R.find("VAR_TYPES", u.type) ? u.type : "station")))
                  )
                )
            ]
          : [])
      );
    });
    return box;
  }

  /** @MAPPING;group;key lookups and the /mapping entries they need, listed live while typing. */
  function mappingList() {
    const box = h("div", { class: "found-vars mapping-list" });
    const asText = (list) =>
      "/mapping entries needed by workflow " + F.state.meta.id + " (" + (F.state.meta.name || "Untitled") + "):\n" +
      list
        .map((u) => "- group \"" + u.group + "\", " + (u.dynamic ? "key " + u.key + ": " + u.keyNote : "key \"" + u.key + "\"") + " → " + u.purposes.join(" / ") + " (used in " + u.where.join(", ") + ")")
        .join("\n");
    F.live(() => {
      const list = G.scanMappings(F.state);
      if (!list.length) return box.replaceChildren();
      const copy = h(
        "button",
        {
          type: "button",
          class: "btn small",
          onClick: async () => {
            try {
              await navigator.clipboard.writeText(asText(G.scanMappings(F.state)));
              copy.textContent = "Copied";
            } catch (e) {
              copy.textContent = "Copy failed";
            }
            setTimeout(() => (copy.textContent = "Copy list"), 1500);
          }
        },
        "Copy list"
      );
      box.replaceChildren(
        h(
          "div",
          { class: "box-row" },
          h("span", { class: "label-row grow" }, h("span", { class: "label" }, "Mapping entries needed"), WF.dom.info("Every @MAPPING;group;key lookup in this workflow. Each one needs an entry in the /mapping collection (manual 11.9): the group, the key, and a value of the kind shown.")),
          copy
        ),
        ...list.map((u) =>
          h(
            "div",
            { class: "box-row found-var" },
            h("span", { class: "lozenge blue" }, "mapping"),
            h("span", { class: "code-key attr-key" }, u.group),
            h("span", { class: "unit" }, "key"),
            h("span", { class: "code-key attr-key" }, u.dynamic ? u.key : u.key || "—"),
            u.dynamic && h("span", { class: "unit" }, "(" + u.keyNote + ")"),
            h("span", { class: "unit" }, "→ " + u.purposes.join(" / ")),
            h("span", { class: "unit grow" }, "in " + u.where.join(", "))
          )
        )
      );
    });
    return box;
  }

  function variablesSection() {
    const vars = F.state.variables;
    const count = h("span", { class: "section-count" });
    F.live(() => (count.textContent = String(vars.length + foundVariables().filter((u) => !u.special).length)));
    return C.section(
      "variables",
      "Variables (HMI)",
      () => {
        const nameInputs = vars.map((v) => C.textInput(v, "name", { placeholder: "SOURCE", mono: true, label: "Variable name", renderOnChange: true }));
        C.markDuplicates(vars, nameInputs, (v) => G.cleanVarName(v.name));
        const types = R.options("VAR_TYPES").map((x) => ({ value: x.value, label: x.label }));
        return h(
          "div",
          { class: "var-list" },
          vars.length
            ? vars.map((v, i) => {
                // A 4th field (filter, list items, default …) exists only for types a pack describes.
                const extraDef = R.options("VAR_EXTRA").find((x) => x.value === v.type);
                const extra = (extraDef || v.extra) && C.textInput(v, "extra", { placeholder: extraDef ? extraDef.label : "4th field", mono: true, label: extraDef ? extraDef.label : "4th field" });
                return h(
                  "div",
                  { class: "box-row var-row" + (extra ? " var-row--extra" : "") },
                  h("span", { class: "label" }, "@"),
                  nameInputs[i],
                  C.textInput(v, "desc", { placeholder: "Description shown on the HMI", label: "Description", renderOnChange: true }),
                  C.selectInput(v, "type", types, { label: "Variable type" }),
                  extra,
                  C.removeBtn("Remove variable", () => vars.splice(i, 1))
                );
              })
            : h("div", { class: "empty" }, "No variables."),
          h("div", { class: "row" }, C.addBtn("Add variable", () => vars.push(M.newVariable(E.uniqueVarName(vars.length ? "VAR" : "SOURCE"), "", "station")))),
          foundVariablesList(),
          mappingList()
        );
      },
      count,
      "Let the operator choose a station or station area on the HMI when starting the workflow. Pick the variable as an action target. Written as @NAME;Description;type."
    );
  }

  /* ---------- Actions ---------- */

  function actionHead(a, i) {
    const def = R.find("ACTION_TYPES", a.type) || {};
    const actions = F.state.actions;
    const step = F.state.output.stepTen ? 10 : 1;
    const flip = () => {
      if (justDragged) return;
      a.collapsed = !a.collapsed;
      F.render();
    };
    const summary = h("span", { class: "summary", onClick: flip });
    F.live(() => {
      const tags = [];
      if (a.skip.on || a.skip2.on) tags.push("skip");
      if (a.request.on) tags.push("request");
      if (a.barcode.on) tags.push("barcode");
      if (a.events.length) tags.push(a.events.length + (a.events.length === 1 ? " event" : " events"));
      if (a.extras.length) tags.push(a.extras.length + " attr.");
      summary.textContent = summaryText(a) + (tags.length ? "  ·  " + tags.join(" · ") : "");
    });
    const move = (to) => {
      actions.splice(to, 0, actions.splice(i, 1)[0]);
      F.render();
    };
    return h(
      "div",
      // Press anywhere on the header (except its controls) and drag to move the action.
      { class: "action-head", onPointerdown: (e) => startDrag(e, i) },
      h("span", { class: "drag-handle", "data-tip": "Drag to move" }, icon("grip")),
      typeIcon(a.type),
      h("span", { class: "key" }, "#" + i * step),
      C.selectInput(a, "type", R.options("ACTION_TYPES").map((t) => ({ value: t.value, label: t.label })), {
        label: "Action type",
        onPick: (type) => {
          const d = R.find("ACTION_TYPES", type);
          a.needsTarget = !!(d && d.needsTarget);
        }
      }),
      info(def.hint),
      summary,
      C.iconBtn("up", "Move up", () => move(i - 1), { disabled: i === 0 }),
      C.iconBtn("down", "Move down", () => move(i + 1), { disabled: i === actions.length - 1 }),
      C.iconBtn("copy", "Duplicate", () => {
        actions.splice(i + 1, 0, reuid(JSON.parse(JSON.stringify(a))));
        F.render();
      }),
      C.removeBtn("Delete action", () => actions.splice(i, 1)),
      h("button", { type: "button", class: "icon-btn", "data-tip": a.collapsed ? "Expand" : "Collapse", "aria-label": a.collapsed ? "Expand" : "Collapse", "aria-expanded": String(!a.collapsed), onClick: flip }, icon("chevron"))
    );
  }

  function actionBody(a) {
    return h(
      "div",
      { class: "action-body" },
      h(
        "div",
        { class: "grid" },
        E.targetEditor(a),
        a.type === "wait" && C.field("Wait time", h("div", { class: "row" }, C.numOrVarInput(a, "time", "Seconds"), unit("seconds")), "Leave empty to wait the default 60 seconds; a wait with a condition or trigger usually has no time."),
        C.field("Comment", C.textInput(a, "comment", { placeholder: "Optional note", label: "Comment" }), 'Stored as "comment" in the action. Only one comment per action.', "wide")
      ),
      h(
        "div",
        { class: "options" },
        C.option("Skip if…", "action_skip", a.skip, () => E.conditionEditor(a.skip.cond), "The action is skipped when the condition is true."),
        C.option("Skip this and next if…", "action_skip2", a.skip2, () => E.conditionEditor(a.skip2.cond), "This and the following action are skipped when the condition is true."),
        E.conditionOptions("action", a),
        C.option("Webservice request", "request", a.request, () => E.requestEditor(a.request.req), "Sent when the action starts. Its response is available as @REQUEST in this action."),
        C.option("Barcode", "barcode", a.barcode, () => E.barcodeEditor(a), "Read barcodes (pickup) or turn earlier reads into @BARCODE (other actions)."),
        C.option("Ignore barriers", "ignore_barrier", a.ignoreBarrier, () => C.textInput(a.ignoreBarrier, "value", { placeholder: "barrier1, barrier2", mono: true, label: "Barriers" }), "Barriers this action ignores, comma separated."),
        C.option("Max speed", "max_speed", a.maxSpeed, () => h("div", { class: "row" }, C.numOrVarInput(a.maxSpeed, "value", "Max speed"), unit("mm/s")), "Limits the speed for this action. It can only slow the vehicle down."),
        C.option("Retry interval", "retry", a.retry, () => h("div", { class: "row" }, C.numOrVarInput(a.retry, "value", "Retry seconds"), unit("seconds")), "Seconds until retrying when the action cannot be fulfilled. Default 10."),
        C.option("Max retries", "max_retries", a.maxRetries, () => h("div", { class: "row" }, C.numOrVarInput(a.maxRetries, "value", "Max retries"), unit("times")), "When exceeded, the max_retries event fires."),
        E.attributesEditor("action", a),
        C.block("Events on this action", "event", E.eventsEditor(a.events, "action"), "React to things that happen during this action, e.g. no_station_left → order_cancel.")
      )
    );
  }

  /** Coloured icon of an action type (colour and icon from the vocabulary). */
  function typeIcon(type) {
    const def = R.find("ACTION_TYPES", type) || {};
    return h("span", { class: "type-icon t-" + type, style: def.color ? "background: " + def.color : null }, icon(type));
  }

  function actionCard(a, i) {
    const head = actionHead(a, i);
    return h("div", { class: a.collapsed ? "action-card collapsed" : "action-card" }, head, a.collapsed ? null : actionBody(a));
  }

  /* ---------- drag to reorder (pointer events: mouse, pen and touch) ---------- */

  let justDragged = false;

  function startDrag(e, from) {
    if (e.button !== 0) return;
    // Controls in the header keep working normally.
    if (e.target.closest("input, select, textarea, button, a, .info")) return;
    const root = F.root;
    const cards = [...root.querySelectorAll(".action-card")];
    const card = cards[from];
    const startY = e.clientY;
    let dragging = false;
    let slot = from;

    const clearMarks = () => cards.forEach((c) => c.classList.remove("drop-before", "drop-after"));

    const onMove = (ev) => {
      if (!dragging) {
        if (Math.abs(ev.clientY - startY) < 5) return;
        dragging = true;
        card.classList.add("dragging");
        document.body.classList.add("is-dragging");
      }
      ev.preventDefault();
      // Scroll the form when the pointer reaches its top or bottom edge.
      const box = root.getBoundingClientRect();
      if (ev.clientY < box.top + 40) root.scrollTop -= 12;
      else if (ev.clientY > box.bottom - 40) root.scrollTop += 12;
      // The slot is the first card whose middle is below the pointer.
      slot = cards.length;
      for (let j = 0; j < cards.length; j++) {
        const r = cards[j].getBoundingClientRect();
        if (ev.clientY < r.top + r.height / 2) {
          slot = j;
          break;
        }
      }
      clearMarks();
      if (slot < cards.length) cards[slot].classList.add("drop-before");
      else cards[cards.length - 1].classList.add("drop-after");
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      if (!dragging) return;
      clearMarks();
      card.classList.remove("dragging");
      document.body.classList.remove("is-dragging");
      // Ignore the click that follows the drag (it would collapse the card).
      justDragged = true;
      setTimeout(() => (justDragged = false), 0);
      let to = slot > from ? slot - 1 : slot;
      if (to === from) return;
      const actions = F.state.actions;
      actions.splice(to, 0, actions.splice(from, 1)[0]);
      F.render();
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }

  function addActionBar() {
    const actions = F.state.actions;
    const add = (type) => {
      actions.forEach((x) => (x.collapsed = true));
      actions.push(M.newAction(type));
    };
    const types = R.options("ACTION_TYPES");
    return h(
      "div",
      { class: "add-bar" },
      types.filter((t) => !t.dev).map((t) =>
        h(
          "button",
          { type: "button", class: "btn", "data-tip": t.hint, onClick: () => { add(t.value); F.render(); } },
          typeIcon(t.value),
          t.label
        )
      ),
      C.addSelect("More actions", types.filter((t) => t.dev).map((t) => ({ value: t.value, label: t.label })), add)
    );
  }

  function actionsSection() {
    const actions = F.state.actions;
    return C.section(
      "actions",
      "Actions",
      () => [actions.length ? actions.map(actionCard) : h("div", { class: "empty", style: "margin-top:12px" }, "No actions yet."), addActionBar()],
      h("span", { class: "section-count" }, String(actions.length)),
      "The steps of the order, processed in order. Drag an action by its header, or use the arrows, to reorder."
    );
  }

  function viewBar() {
    const opt = (value, label, tip) =>
      h("button", { type: "button", class: F.view === value ? "on" : "", "aria-pressed": String(F.view === value), "data-tip": tip, onClick: () => F.setView(value) }, label);
    const allFolded = ["workflow", "order", "variables", "actions"].every((k) => F.collapsed[k]);
    return h(
      "div",
      { class: "view-bar" },
      h(
        "div",
        { class: "seg", role: "group", "aria-label": "View" },
        opt("detailed", "Detailed", "Every setting, to edit the workflow"),
        opt("simple", "Simple", "Only what the workflow does: targets, conditions, events and requests")
      ),
      h("span", { class: "grow" }),
      F.view === "detailed" &&
        h(
          "button",
          {
            type: "button",
            class: "btn subtle small",
            onClick: () => {
              ["workflow", "order", "variables", "actions"].forEach((k) => (F.collapsed[k] = !allFolded));
              F.render();
            }
          },
          allFolded ? "Unfold all" : "Fold all"
        )
    );
  }

  /** Everything the form shows, in order. */
  function all() {
    if (F.view === "simple") return [viewBar(), WF.ui.simple.view()];
    return [viewBar(), datalists(), workflowSection(), orderSection(), variablesSection(), actionsSection()];
  }

  WF.ui.sections = { all, actionLabel, summaryText };
})(window.WF);
