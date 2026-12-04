/* Composite editors: typed values, key/value pairs, requests, conditions, events,
   targets, barcode and extra attributes. Choices come from WF.registry. */
(function (WF) {
  "use strict";
  const { h, info, unit } = WF.dom;
  const F = WF.ui.form;
  const C = WF.ui.controls;
  const R = WF.registry;
  const S = WF.schema;
  const M = WF.model;
  const G = WF.generator;

  // Types shown inline next to their name; everything else gets its own block below.
  const INLINE_TYPES = ["bool", "number", "string", "enum", "opnumber", "list", "listOne", "numListOne", "semaphore", "stationTarget", "indexedNumbers", "surrogate"];
  // Vehicle families as in the manual's permitted_vehicles screens (10.6.7).
  const VEHICLE_FAMILIES = [{ value: "0", label: "0 · AGILOX ONE" }, { value: "1", label: "1 · AGILOX OC" }, { value: "2", label: "2 · AGILOX ODM" }];
  const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  // AGILOX IO output numbers (10.10): 0–7 set with timeout, 8–15 set without timeout, 16–23 reset.
  const IO_OUTPUTS = Array.from({ length: 24 }, (_, n) => ({
    value: String(n),
    label: n + " · " + (n < 8 ? "set output " + n + " with timeout" : n < 16 ? "set output " + (n - 8) + " without timeout" : "reset output " + (n - 16))
  }));

  /* ---------- typed value (see schema.js) ---------- */

  function typedValueEditor(item, def) {
    def = def || { type: item.type };
    switch (item.type) {
      case "bool":
        return C.yesNo(item, "bool", def.label || def.value);
      case "number":
        return h("span", { class: "row" }, C.numberInput(item, "value", def.value), def.unit && unit(def.unit));
      case "string":
        return C.textInput(item, "value", { placeholder: def.placeholder, mono: true, cls: "grow", list: "dl-vars", label: def.value });
      case "enum":
        return C.selectInput(item, "value", (def.options || []).map((v) => ({ value: v })), { label: def.value, structural: false });
      case "opnumber":
        return h(
          "span",
          { class: "row" },
          C.selectInput(item, "op", S.COMPARE_OPS, { label: "Comparison" }),
          C.numberInput(item, "value", def.value),
          item.op === "range" && [unit("and"), C.numberInput(item, "value2", "upper value")],
          def.unit && unit(def.unit)
        );
      case "list":
      case "listOne":
      case "numListOne":
      case "semaphore":
        return C.textInput(item, "names", { placeholder: def.placeholder || "A1, A2", mono: true, cls: "grow", label: def.value });
      case "stationTarget":
        if (!item.tkey) item.tkey = "station"; // saved before 1.7.2
        return h(
          "span",
          { class: "row" },
          C.selectInput(item, "tkey", [{ value: "station", label: "Station(s)" }, { value: "stationarea", label: "Station area(s)" }, { value: "stationorarea", label: "Station or area" }], { label: "Target type", structural: false }),
          C.textInput(item, "names", { placeholder: "A1, A2", mono: true, label: def.value })
        );
      case "indexedNumbers":
        return C.textInput(item, "names", { placeholder: "1200, 1000, 800", mono: true, cls: "grow", label: def.value });
      case "json":
        return C.jsonEditor(item, "json", { placeholder: def.template, label: def.value });
      case "condition":
        return conditionEditor(item.cond);
      case "request":
        return requestEditor(item.req);
      case "fields":
        return fieldsEditor(item);
      case "boolMap":
        return boolMapEditor(item);
      case "pairs":
        return pairsEditor(item.pairs, "key", "value");
      case "coordinates":
        return coordinatesEditor(item);
      case "time":
        return timeEditor(item);
      case "schedule":
        return scheduleEditor(item);
      case "ioOutput":
        return ioOutputEditor(item);
      case "active":
        return activeEditor(item);
      case "expression":
        return conditionEditor(item.cond);
      case "permitted":
        return permittedEditor(item);
      case "surrogate":
        return h(
          "span",
          { class: "row" },
          C.segmented(item, "smode", [{ value: "false", label: "False" }, { value: "true", label: "True" }, { value: "text", label: "Text" }, { value: "station", label: "Station" }], "Surrogate"),
          item.smode === "text" && C.textInput(item, "value", { placeholder: "Text", mono: true, label: "Surrogate text" }),
          item.smode === "station" && C.textInput(item, "names", { placeholder: "A1", mono: true, label: "Surrogate station" })
        );
      default:
        return C.textInput(item, "value", { mono: true, cls: "grow" });
    }
  }

  /** A row "badge · control · remove"; structured values go on their own line below. */
  function typedRow(badge, item, def, extraHead, remove) {
    const editor = typedValueEditor(item, def);
    if (!INLINE_TYPES.includes(item.type)) {
      return h("div", { class: "typed-block" }, h("div", { class: "box-row" }, badge, info(def && def.hint), extraHead, h("span", { class: "grow" }), remove), editor);
    }
    return h("div", { class: "box-row" }, badge, info(def && def.hint), extraHead, editor, h("span", { class: "grow" }), remove);
  }

  /* ---------- structured values: boxes instead of JSON ---------- */

  function fieldsEditor(item) {
    return h(
      "div",
      { class: "fields" },
      (item.f || []).map((sub) =>
        h(
          "div",
          { class: "subfield" },
          h("span", { class: "label" }, sub.label || sub.key, sub.optional && h("span", { class: "unit" }, " (optional)")),
          typedValueEditor(sub, { value: sub.label || sub.key, unit: sub.unit, options: sub.options, placeholder: sub.placeholder })
        )
      )
    );
  }

  function boolMapEditor(item) {
    const keys = item.rows.map((r) => C.textInput(r, "key", { placeholder: "Station, e.g. A1", mono: true, label: "Station" }));
    C.markDuplicates(item.rows, keys, (r) => r.key);
    return h(
      "div",
      { class: "box-list" },
      item.rows.map((r, i) =>
        h(
          "div",
          { class: "box-row" },
          keys[i],
          unit("occupied"),
          C.segmented(r, "val", [{ value: true, label: "Yes" }, { value: false, label: "No" }], "Occupied"),
          C.removeBtn("Remove", () => item.rows.splice(i, 1))
        )
      ),
      C.addBtn("Add station", () => item.rows.push(M.newIoEntry("", true)))
    );
  }

  function coordinatesEditor(item) {
    return h(
      "div",
      { class: "box-list" },
      item.rows.map((r, i) =>
        h(
          "div",
          { class: "box-row" },
          ["x", "y", "angle"].map((k) => h("span", { class: "row" }, h("span", { class: "label" }, k), C.numberInput(r, k, k))),
          unit("mm, angle in 1/100 °"),
          C.removeBtn("Remove", () => item.rows.splice(i, 1), item.rows.length === 1)
        )
      ),
      C.addBtn("Add coordinate", () => item.rows.push({ uid: M.uid(), x: "", y: "", angle: "" }))
    );
  }

  function dayButtons(item) {
    return h(
      "div",
      { class: "seg", role: "group", "aria-label": "Days of the week" },
      DAYS.map((d, i) => {
        const n = i + 1;
        const on = item.days.includes(n);
        return h(
          "button",
          {
            type: "button",
            class: on ? "on" : "",
            "aria-pressed": String(on),
            onClick: () => {
              item.days = on ? item.days.filter((x) => x !== n) : item.days.concat(n);
              F.render();
            }
          },
          d
        );
      })
    );
  }

  function timeEditor(item) {
    return h(
      "div",
      { class: "fields" },
      h("div", { class: "subfield grow" }, h("span", { class: "label" }, "Timespans"), C.textInput(item, "spans", { placeholder: "07:00-20:30, 21:00-22:00", mono: true, label: "Timespans" })),
      h("div", { class: "subfield" }, h("span", { class: "label" }, "Days"), dayButtons(item))
    );
  }

  function scheduleEditor(item) {
    return h(
      "div",
      { class: "box-list" },
      DAYS.map((d, i) =>
        h("div", { class: "box-row" }, h("span", { class: "label day-label" }, d), C.textInput(item.sched, String(i + 1), { placeholder: "06:00-12:00, 13:00-17:00", mono: true, cls: "grow", label: d + " timespans" }))
      )
    );
  }

  /** AGILOX IO request (10.10): output numbers, or commands defined in the database. */
  function ioOutputEditor(item) {
    const modes = [{ value: "output", label: "Outputs" }, { value: "command", label: "Commands" }, { value: "text", label: "Text / @MAPPING" }];
    if (item.ioMode === "text") {
      return h(
        "div",
        { class: "box-row" },
        C.textInput(item, "ioName", { placeholder: "IO name (optional)", mono: true, label: "IO name" }),
        C.segmented(item, "ioMode", modes, "IO request"),
        C.textInput(item, "io", { placeholder: "@MAPPING;Commands;@PALLETIZER", mono: true, cls: "grow", list: "dl-vars", label: "AGILOX IO request" }),
        info('A text, e.g. a @MAPPING lookup that returns the commands. With an IO name it is written as { "IO name": "text" }, without one the text is the whole IO request.')
      );
    }
    const isOutput = item.ioMode !== "command";
    const keys = item.ioRows.map((r) =>
      isOutput
        ? C.selectInput(r, "key", IO_OUTPUTS, { label: "Output", structural: false })
        : C.textInput(r, "key", { placeholder: "Command, e.g. pickup_start", mono: true, label: "Command" })
    );
    C.markDuplicates(item.ioRows, keys, (r) => r.key);
    return h(
      "div",
      { class: "typed-block" },
      h(
        "div",
        { class: "box-row" },
        C.textInput(item, "io", { placeholder: "IO name, e.g. conveyor1", mono: true, cls: "grow", label: "IO name" }),
        C.segmented(item, "ioMode", modes, "IO request"),
        info("Outputs: set or reset outputs by number (0–7 with timeout, 8–15 without timeout, 16–23 reset). Commands: named commands defined for this IO in the database.")
      ),
      h(
        "div",
        { class: "io-entries" },
        item.ioRows.map((r, i) =>
          h(
            "div",
            { class: "box-row" },
            keys[i],
            !isOutput && C.segmented(r, "val", [{ value: true, label: "True" }, { value: false, label: "False" }], "Command value"),
            C.removeBtn("Remove", () => item.ioRows.splice(i, 1), item.ioRows.length === 1)
          )
        ),
        C.addBtn(isOutput ? "Add output" : "Add command", () => item.ioRows.push(M.newIoEntry(isOutput ? "8" : "", true)))
      )
    );
  }

  function permittedEditor(item) {
    const families = item.rows.map((r) => C.selectInput(r, "family", VEHICLE_FAMILIES, { label: "Vehicle family", structural: false }));
    C.markDuplicates(item.rows, families, (r) => r.family);
    return h(
      "div",
      { class: "box-list" },
      item.rows.map((r, i) =>
        h(
          "div",
          { class: "box-row" },
          families[i],
          C.textInput(r, "types", { placeholder: "Types, e.g. 1, 6 (empty = all)", mono: true, cls: "grow", label: "Permitted types" }),
          C.removeBtn("Remove", () => item.rows.splice(i, 1), item.rows.length === 1)
        )
      ),
      C.addBtn("Add vehicle family", () => item.rows.push({ uid: M.uid(), family: String(item.rows.length), types: "" }))
    );
  }

  function activeEditor(item) {
    return h(
      "div",
      { class: "typed-block" },
      C.segmented(item, "activeMode", [{ value: "io", label: "AGILOX IO" }, { value: "request", label: "Webservice request" }], "While active"),
      item.activeMode === "request" ? requestEditor(item.req) : ioOutputEditor(item)
    );
  }

  /* ---------- extra attributes ---------- */

  const isConditionAttr = (d) => d.type === "condition";

  /** Condition attributes (e.g. action_remain) are toggle rows like "Skip if…", not list entries. */
  function conditionOptions(kind, holder) {
    const listName = "ATTR." + kind;
    const defs = R.all(listName).filter((d) => isConditionAttr(d) && (R.isDev() || holder.extras.some((x) => x.key === d.value)));
    return defs.map((d) => {
      const existing = holder.extras.find((x) => x.key === d.value);
      const toggle = h(
        "label",
        { class: "toggle" },
        h("input", {
          type: "checkbox",
          checked: !!existing,
          onChange: (e) => {
            if (e.target.checked) holder.extras.push(M.newAttribute(d));
            else holder.extras.splice(holder.extras.indexOf(existing), 1);
            F.render();
          }
        }),
        h("span", { class: "track" }),
        h("span", { class: "toggle-label" }, d.label || d.value)
      );
      return h(
        "div",
        { class: "opt" },
        h("div", { class: "opt-head" }, h("span", { class: "label-row grow" }, toggle, info(d.hint)), h("span", { class: "code-key" }, d.value)),
        existing && h("div", { class: "opt-body" }, conditionEditor(existing.cond))
      );
    });
  }

  function attributesEditor(kind, holder) {
    const listName = "ATTR." + kind;
    const isCondition = (key) => {
      const d = R.find(listName, key);
      return d ? isConditionAttr(d) : false;
    };
    const offered = R.options(listName).filter((d) => !isConditionAttr(d) && !holder.extras.some((x) => x.key === d.value));
    const listed = holder.extras.filter((x) => !isCondition(x.key));
    if (!listed.length && !offered.length) return null;
    const rows = listed.map((x) => {
      const def = R.find(listName, x.key) || { value: x.key, type: x.type };
      const badge = h("span", { class: "code-key attr-key" }, x.key);
      return typedRow(badge, x, def, null, C.removeBtn("Remove " + x.key, () => holder.extras.splice(holder.extras.indexOf(x), 1)));
    });
    return C.block(
      "More attributes",
      kind,
      h(
        "div",
        { class: "box" },
        rows,
        C.addSelect("Add attribute", offered, (key) => holder.extras.push(M.newAttribute(R.find(listName, key))))
      ),
      "Further attributes of this object from the Workflow Definition Language."
    );
  }

  /* ---------- key / value pairs ---------- */

  function pairsEditor(pairs, kp, vp) {
    const keyInputs = pairs.map((p) => C.textInput(p, "k", { placeholder: kp, mono: true, cls: "grow", label: "Key" }));
    C.markDuplicates(pairs, keyInputs, (p) => p.k);
    return h(
      "div",
      { class: "box-list" },
      pairs.map((p, i) =>
        h(
          "div",
          { class: "box-row" },
          keyInputs[i],
          C.textInput(p, "v", { placeholder: vp, mono: true, cls: "grow", list: "dl-vars", label: "Value" }),
          C.removeBtn("Remove", () => pairs.splice(i, 1))
        )
      ),
      C.addBtn("Add", () => pairs.push(M.newPair()))
    );
  }

  /* ---------- request ---------- */

  function msToggle(holder, label, tip) {
    return [
      h("span", { class: "label-row" }, C.toggle(holder, "on", label), info(tip)),
      holder.on && C.numberInput(holder, "value", label + " in ms"),
      holder.on && unit("ms")
    ];
  }

  /** Switches for fixed request addresses that packs register in "REQUEST_PRESETS" (none in the core). */
  function presetSwitches(req) {
    const presets = R.options("REQUEST_PRESETS").slice();
    // a preset that is already in use stays visible (and can be turned off) even where presets are not offered
    if (req.preset && !presets.some((p) => p.value === req.preset)) presets.push(R.find("REQUEST_PRESETS", req.preset) || { value: req.preset, label: "Fixed address" });
    return presets.map((p) =>
      h(
        "span",
        { class: "label-row" },
        h(
          "label",
          { class: "toggle" },
          h("input", {
            type: "checkbox",
            checked: req.preset === p.value,
            onChange: (e) => {
              req.preset = e.target.checked ? p.value : "";
              F.render();
            }
          }),
          h("span", { class: "track" }),
          h("span", { class: "toggle-label" }, p.label)
        ),
        info(p.hint || p.value)
      )
    );
  }

  function requestEditor(req) {
    return h(
      "div",
      { class: "box" },
      h(
        "div",
        { class: "box-row" },
        C.segmented(req, "method", [{ value: "", label: "not set" }, { value: "get", label: "GET" }, { value: "post", label: "POST" }], "Method"),
        req.preset
          ? h("input", { class: "input mono grow", type: "text", value: req.preset, readonly: true, "aria-label": "URI (fixed)" })
          : C.textInput(req, "uri", { placeholder: "http://192.168.0.100/wms/get_target", mono: true, cls: "grow", label: "URI" }),
        presetSwitches(req)
      ),
      C.labelRow("Headers", "Any HTTP headers, e.g. a token or Authorization for the API."),
      pairsEditor(req.headers, "token", "Bearer 0123456789ABCDEF"),
      h(
        "div",
        { class: "box-row" },
        C.labelRow("Data", "POST: sent as the body. GET: appended to the URI as ?key=value. Values can use variables such as @BARCODE."),
        C.segmented(req, "dataMode", [{ value: "kv", label: "Key / value" }, { value: "raw", label: "Raw JSON" }], "Data format"),
        h(
          "span",
          { class: "label-row" },
          h("span", { class: "label" }, "as"),
          C.selectInput(req, "bodyKey", [{ value: "", label: "workflow setting" }, { value: "data", label: "data" }, { value: "post", label: "post" }], { label: "Body key", structural: false }),
          info('The key the body is written under: "data", or "post" for older AGILOX versions. "workflow setting" follows the "post" body switch in the code toolbar.')
        )
      ),
      req.dataMode === "raw"
        ? C.jsonEditor(req, "raw", { bodyStyle: true, minRows: 4, label: "Raw JSON body", placeholder: '"feedback_type": "order_canceled",\n"id": "@ORDERID",\n"vehicle": "@SERIALNUMBER"' })
        : pairsEditor(req.data, "barcode", "@BARCODE"),
      h(
        "div",
        { class: "box-row" },
        msToggle(req.timeout, "Timeout", "How long to wait for an answer, in milliseconds. When off, the vehicle uses 5000 ms."),
        msToggle(req.interval, "Interval", "Time between two requests of the same type, in milliseconds. When off, the vehicle uses 200 ms."),
        h("span", { class: "label-row" }, C.toggle(req, "json", "Response is JSON", { refreshOnly: true }), info("Turn on when the web service answers with JSON, so fields like @RESPONSE.body.target can be used."))
      ),
      h(
        "div",
        { class: "box-row" },
        h("span", { class: "label-row" }, C.toggle(req.surrogate, "on", "Surrogate"), info("Value used when there is no valid response after the timeout. In a condition, False makes the rule fail when the web service does not answer.")),
        req.surrogate.on && typedValueEditor(req.surrogate)
      ),
      attributesEditor("request", req)
    );
  }

  /* ---------- conditions ---------- */

  function ioEditor(it) {
    const isInput = it.ioMode !== "state";
    const keyInputs = it.ioEntries.map((e) =>
      C.textInput(e, "key", {
        placeholder: isInput ? "Signal no., e.g. 0" : "State, e.g. readyfordrop",
        mono: true,
        type: isInput ? "number" : "text",
        min: isInput ? "0" : null,
        label: isInput ? "Input signal number" : "State name"
      })
    );
    C.markDuplicates(it.ioEntries, keyInputs, (e) => e.key);
    return h(
      "div",
      { class: "io-entries" },
      it.ioEntries.map((e, j) =>
        h(
          "div",
          { class: "box-row" },
          keyInputs[j],
          unit("is"),
          C.segmented(e, "val", [{ value: true, label: "True" }, { value: false, label: "False" }], "Expected value"),
          C.removeBtn("Remove", () => it.ioEntries.splice(j, 1), it.ioEntries.length === 1)
        )
      ),
      h(
        "div",
        { class: "box-row" },
        C.addBtn(isInput ? "Add signal" : "Add state", () => it.ioEntries.push(M.newIoEntry(isInput ? String(it.ioEntries.length) : "", true))),
        isInput && it.ioEntries.length > 1 && h("span", { class: "label-row" }, C.toggle(it, "ioOr", "Any signal is enough", { refreshOnly: true }), info('Adds "operator": "or". Off = all signals must match.'))
      )
    );
  }

  function conditionRow(cond, it, i) {
    const def = R.find("CONDITION_KINDS", it.kind) || { value: it.kind, type: it.type };
    const remove = C.removeBtn("Remove rule", () => cond.items.splice(i, 1));
    const badge = h("span", { class: "lozenge blue" }, def.label || it.kind);
    // Negation ("!" before the key) is offered only while the dev flag is on; a saved one stays visible.
    const negate = (R.isDev() || it.neg) && C.toggle(it, "neg", "NOT", { refreshOnly: true });

    if (it.type === "io") {
      return h(
        "div",
        { class: "typed-block" },
        h(
          "div",
          { class: "box-row" },
          badge,
          negate,
          C.textInput(it, "io", { placeholder: it.ioMode === "text" ? "IO name (optional)" : "IO name, e.g. conveyor1", mono: true, cls: "grow", label: "IO name" }),
          C.segmented(it, "ioMode", [{ value: "input", label: "Input signal" }, { value: "state", label: "State" }, { value: "text", label: "Text / @MAPPING" }], "Check"),
          info('Input signal: number of the input on the AGILOX IO, True = 1, False = 0. State: a state defined for this IO in the database, True / False. Text: e.g. a @MAPPING lookup; with an IO name it is written as { "IO name": "text" }.'),
          remove
        ),
        it.ioMode === "text"
          ? h("div", { class: "box-row" }, C.textInput(it, "ioText", { placeholder: "@MAPPING;IO;@SOURCE", mono: true, cls: "grow", list: "dl-vars", label: "AGILOX IO text" }))
          : ioEditor(it)
      );
    }
    if (it.type === "toggles") {
      return h(
        "div",
        { class: "box-row" },
        badge,
        negate,
        C.textInput(it, "names", { placeholder: "Charge1, Charge2", cls: "grow", label: "Toggle names" }),
        h("span", { class: "label-row" }, C.toggle(it, "or", "Any of them", { refreshOnly: true }), info('With several toggles: adds "operator": "or". Off = all must match.')),
        remove
      );
    }
    return typedRow(badge, it, def, negate, remove);
  }

  function conditionEditor(cond) {
    // Each rule type is one JSON key, so it can be added only once per condition.
    const unused = R.options("CONDITION_KINDS").filter((k) => !cond.items.some((it) => it.kind === k.value));
    const add = (kind) => cond.items.push(M.newConditionItem(kind));
    const adder =
      unused.length > 6
        ? C.addSelect("Add rule", unused, add)
        : unused.map((k) => C.addBtn(k.label, () => add(k.value)));
    return h(
      "div",
      { class: "box" },
      h(
        "div",
        { class: "box-row" },
        h("span", { class: "label" }, "Match"),
        C.segmented(cond, "operator", [{ value: "and", label: "All rules (and)" }, { value: "or", label: "Any rule (or)" }], "Operator")
      ),
      cond.items.length ? cond.items.map((it, i) => conditionRow(cond, it, i)) : h("div", { class: "empty" }, "No rules yet."),
      h("div", { class: "row" }, adder)
    );
  }

  /* ---------- events ---------- */

  function allowedEvents(scope) {
    return R.options("EVENTS").filter((e) => (R.isDev() ? e.scope === "both" || e.scope === scope : e.basic === scope));
  }

  /** Picking a typed reaction copies its value fields (rows, sub-fields …) onto the event. */
  function setReactionKind(ev, kind) {
    const def = R.find("HANDLER_KINDS", kind) || {};
    ev.wrap = def.wrap || "";
    if (!def.type) {
      ev.type = "";
      return;
    }
    const fresh = M.newTypedItem(def);
    delete fresh.uid;
    Object.assign(ev, fresh);
  }

  /** Further reactions of an event: everything except a method, which cannot be combined. */
  function moreReactions(ev, scope) {
    if (ev.kind === "method") return null;
    const kinds = R.options("HANDLER_KINDS").filter((k) => k.value !== "method");
    return [
      (ev.more || []).map((m, j) =>
        h(
          "div",
          { class: "box more-reaction" },
          h(
            "div",
            { class: "box-row" },
            h("span", { class: "label" }, "and"),
            C.selectInput(m, "kind", kinds, { label: "Reaction", onPick: (k) => setReactionKind(m, k) }),
            h("span", { class: "grow" }),
            C.removeBtn("Remove reaction", () => ev.more.splice(j, 1))
          ),
          reactionBody(Object.assign(m, { name: ev.name }), scope)
        )
      ),
      h(
        "div",
        { class: "row" },
        C.addBtn("Add reaction", () => {
          const m = M.newEvent(ev.name);
          m.kind = "request";
          (ev.more = ev.more || []).push(m);
        }),
        info("One event can do several things at once, e.g. send a request and start a workflow.")
      )
    ];
  }

  function eventRow(events, ev, i, allowed, scope) {
    const def = R.find("EVENTS", ev.name);
    const body = reactionBody(ev, scope);
    // Offer only events not used by another row: each event is one JSON key.
    const names = allowed.filter((e) => e.value === ev.name || !events.some((o) => o !== ev && o.name === e.value));
    return h(
      "div",
      { class: "box" },
      h(
        "div",
        { class: "box-row" },
        h("span", { class: "label" }, "When"),
        C.selectInput(ev, "name", names.map((e) => ({ value: e.value })), { label: "Event" }),
        def && info(def.hint),
        h("span", { class: "label" }, "do"),
        C.selectInput(ev, "kind", R.options("HANDLER_KINDS"), { label: "Reaction", onPick: (k) => setReactionKind(ev, k) }),
        h("span", { class: "grow" }),
        C.removeBtn("Remove event", () => events.splice(i, 1))
      ),
      body,
      moreReactions(ev, scope)
    );
  }

  /** The controls of one reaction (method, notification, toggle, workflow, request, typed …). */
  function reactionBody(ev, scope) {
    let body = null;
    switch (ev.kind) {
      case "method": {
        const methods = R.options("METHODS").filter((m) => scope === "action" || !m.actionOnly);
        const m = R.find("METHODS", ev.method);
        body = h(
          "div",
          { class: "box-row" },
          C.selectInput(ev, "method", methods.map((x) => ({ value: x.value, label: x.value === "action_goto" ? "action_goto…" : x.value })), { label: "Method" }),
          ev.method === "action_goto" &&
            scope === "action" &&
            C.selectInput(
              ev,
              "gotoUid",
              [{ value: "", label: "Choose action…" }].concat(F.state.actions.map((a, idx) => ({ value: a.uid, label: WF.ui.sections.actionLabel(a, idx) }))),
              { label: "Jump to action", structural: false, missing: "Deleted action – choose again" }
            ),
          m && info(m.hint)
        );
        break;
      }
      case "notification":
        body = h(
          "div",
          { class: "box-row" },
          C.textInput(ev, "text", { placeholder: "Text shown on the scanner", cls: "grow", label: "Notification text" }),
          info("The text is shown on the scanner; the vehicle stops and lights the start button.")
        );
        break;
      case "toggle":
        body = h(
          "div",
          { class: "box-row" },
          C.segmented(ev, "toggleOn", [{ value: true, label: "Switch ON" }, { value: false, label: "Switch OFF" }], "Toggle direction"),
          C.textInput(ev, "toggleName", { placeholder: "Toggle name, e.g. Toggle1", cls: "grow", label: "Toggle name" })
        );
        break;
      case "workflow":
        body = [
          h("div", { class: "box-row" }, h("span", { class: "label" }, "Workflow id"), C.numberInput(ev, "wfId", "Workflow id")),
          C.labelRow("Variables to pass", "Values for the variables the started workflow needs, e.g. @SOURCE = @CURRENT_STATION."),
          pairsEditor(ev.wfVars, "@SOURCE", "@CURRENT_STATION")
        ];
        break;
      case "request":
        body = requestEditor(ev.request);
        break;
      default: {
        const kd = R.find("HANDLER_KINDS", ev.kind) || { value: ev.kind, type: ev.type };
        body = h("div", { class: "typed-block" }, kd.hint && C.labelRow(kd.label || kd.value, kd.hint), typedValueEditor(ev, kd));
      }
    }
    return body;
  }

  function eventsEditor(events, scope) {
    const allowed = allowedEvents(scope);
    const used = new Set(events.map((e) => e.name));
    const next = allowed.find((e) => !used.has(e.value));
    return h(
      "div",
      { class: "box" },
      events.length ? events.map((ev, i) => eventRow(events, ev, i, allowed, scope)) : h("div", { class: "empty" }, "No events."),
      h(
        "div",
        { class: "row" },
        next
          ? C.addBtn("Add event", () => {
              const ev = M.newEvent(next.value);
              if (scope === "order") ev.kind = "request";
              events.push(ev);
            })
          : h("span", { class: "unit" }, "Every event is already used.")
      )
    );
  }

  /* ---------- target ---------- */

  function uniqueVarName(base) {
    const names = new Set(F.state.variables.map((v) => G.cleanVarName(v.name)));
    if (!names.has(base)) return base;
    let n = 2;
    while (names.has(base + n)) n++;
    return base + n;
  }

  function variablePicker(a, t) {
    const vars = F.state.variables;
    const createVar = () => {
      const pick = a.type === "pickup";
      const v = M.newVariable(uniqueVarName(pick ? "SOURCE" : "DESTINATION"), pick ? "Pickup source" : "Drop destination", "station");
      vars.push(v);
      t.varUid = v.uid;
      F.collapsed.variables = false;
    };
    if (!vars.length) return h("div", { class: "row" }, h("span", { class: "empty" }, "No variables yet."), C.addBtn("Create variable", createVar));
    return h(
      "div",
      { class: "row" },
      C.selectInput(
        t,
        "varUid",
        [{ value: "", label: "Choose variable…" }].concat(vars.map((v) => ({ value: v.uid, label: "@" + G.cleanVarName(v.name) + " – " + v.desc + " (" + v.type + ")" }))),
        { label: "Variable", cls: "grow", missing: "Deleted variable – choose again" }
      ),
      C.addBtn("New variable", createVar),
      h(
        "span",
        { class: "label-row" },
        h("span", { class: "label" }, "Write as"),
        C.selectInput(
          t,
          "varKey",
          [{ value: "", label: "from type" }, { value: "station", label: "station" }, { value: "stationarea", label: "stationarea" }, { value: "stationorarea", label: "stationorarea" }],
          { label: "Write the variable as", structural: false }
        ),
        info('The target key in front of the variable. "from type" follows the variable type (Station → station, Station area → stationarea). Choose stationorarea when the chosen value can be a station or a station area.')
      )
    );
  }

  function targetEditor(a) {
    const t = a.target;
    const mode = R.find("TARGET_MODES", t.mode) || {};
    let body = null;
    switch (t.mode) {
      case "stations":
        body = C.textInput(t, "stations", { placeholder: "A1, A2", mono: true, label: "Stations" });
        break;
      case "areas":
        body = C.textInput(t, "areas", { placeholder: "Storage, Buffer", mono: true, label: "Station areas" });
        break;
      case "stationorarea":
        body = h(
          "div",
          { class: "row" },
          C.textInput(t, "mixed", { placeholder: "C1, B, D2", mono: true, cls: "grow", label: "Stations and station areas" }),
          C.toggle(t, "sequential", "Keep this order", { refreshOnly: true })
        );
        break;
      case "variable":
        body = variablePicker(a, t);
        break;
      case "expression":
        body = C.textInput(t, "expr", { placeholder: "@REQUEST", mono: true, list: "dl-target-expr", label: "Target expression" });
        break;
    }
    const def = R.find("ACTION_TYPES", a.type);
    const required = def ? !!def.needsTarget : !!a.needsTarget;
    const head = h(
      "span",
      { class: "label-row" },
      C.toggle(a, "targetOn", "Target"),
      info(a.targetOn ? mode.hint : required ? "This action needs a target (manual 10.7)." : "Optional for this action; written only when switched on."),
      !a.targetOn && required && h("span", { class: "lozenge warn" }, "needed")
    );
    if (!a.targetOn) return h("div", { class: "field wide" }, head);
    return h("div", { class: "field wide" }, head, C.segmented(t, "mode", R.options("TARGET_MODES"), "Target type"), body, attributesEditor("target", t));
  }

  /* ---------- barcode ---------- */

  function barcodeEditor(a) {
    const bc = a.barcode;
    const pickup = a.type === "pickup";
    const types = (pickup ? S.BARCODE_READ_TYPES : S.BARCODE_PROCESS_TYPES).map((v) => ({ value: v, label: v || "any type" }));
    return [
      h(
        "div",
        { class: "box-row" },
        C.labelRow(
          "Type",
          pickup
            ? "Pickup: reads barcodes while entering the station. A later action with Barcode on turns them into @BARCODE."
            : 'Processes the barcodes read in an earlier pickup into @BARCODE for this action. "any type" writes "barcode": true.'
        ),
        C.selectInput(bc, "type", types, { label: "Barcode type", structural: false }),
        pickup && C.toggle(bc, "light", "Reader light", { refreshOnly: true })
      ),
      pickup &&
        h(
          "div",
          { class: "box-row" },
          h("span", { class: "label-row" }, C.toggle(bc.crop, "on", "Crop image"), info("Read only part of the camera image, in % of width/height. Speeds up and improves reading.")),
          bc.crop.on && ["width", "height", "left", "top"].map((k) => h("span", { class: "row" }, h("span", { class: "label" }, k), C.numberInput(bc.crop, k, "Crop " + k + " %"), unit("%")))
        ),
      attributesEditor("barcode", bc)
    ];
  }

  WF.ui.editors = {
    typedValueEditor, attributesEditor, conditionOptions, pairsEditor, requestEditor, conditionEditor, eventsEditor,
    targetEditor, barcodeEditor, uniqueVarName
  };
})(window.WF);
