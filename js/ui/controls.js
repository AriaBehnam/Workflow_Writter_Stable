/* Bound controls: each reads obj[key] and writes changes back, then refreshes or re-renders. */
(function (WF) {
  "use strict";
  const { h, icon, info, unit } = WF.dom;
  const F = WF.ui.form;
  const J = WF.json;

  function textInput(obj, key, opts) {
    opts = opts || {};
    const cls = ["input", opts.mono && "mono", opts.num && "num", opts.cls].filter(Boolean).join(" ");
    return h("input", {
      class: cls,
      type: opts.type || "text",
      value: obj[key] == null ? "" : String(obj[key]),
      placeholder: opts.placeholder,
      list: opts.list,
      min: opts.min,
      "aria-label": opts.label || opts.placeholder,
      spellcheck: "false",
      onInput: (e) => {
        obj[key] = e.target.value;
        F.refresh();
      },
      onChange: opts.renderOnChange ? () => F.render() : null
    });
  }

  function numberInput(obj, key, label) {
    return textInput(obj, key, { type: "number", num: true, label });
  }

  /** A number, or a variable such as @PRIORITY (suggestions from the variable list). */
  function numOrVarInput(obj, key, label) {
    return textInput(obj, key, { num: true, mono: true, label, placeholder: "number", list: "dl-vars" });
  }

  /** options: [{ value, label }]; a value not in the list (e.g. from another build) stays visible. */
  function selectInput(obj, key, options, opts) {
    opts = opts || {};
    const current = obj[key] == null ? "" : String(obj[key]);
    const list = options.slice();
    if (!list.some((o) => String(o.value) === current)) list.push({ value: current, label: opts.missing || current });
    return h(
      "select",
      {
        class: "select" + (opts.cls ? " " + opts.cls : ""),
        "aria-label": opts.label,
        value: current,
        onChange: (e) => {
          obj[key] = e.target.value;
          if (opts.onPick) opts.onPick(e.target.value);
          if (opts.structural === false) F.refresh();
          else F.render();
        }
      },
      list.map((o) => h("option", { value: o.value }, o.label == null ? o.value : o.label))
    );
  }

  /** A "+ Add …" dropdown: picking an entry calls onPick(value). */
  function addSelect(placeholder, options, onPick) {
    if (!options.length) return null;
    return h(
      "select",
      {
        class: "select add-select",
        "aria-label": placeholder,
        onChange: (e) => {
          const v = e.target.value;
          if (!v) return;
          onPick(v);
          F.render();
        }
      },
      h("option", { value: "" }, "+ " + placeholder),
      options.map((o) => h("option", { value: o.value }, o.label || o.value))
    );
  }

  function toggle(obj, key, label, opts) {
    opts = opts || {};
    return h(
      "label",
      { class: "toggle" },
      h("input", {
        type: "checkbox",
        checked: !!obj[key],
        onChange: (e) => {
          obj[key] = e.target.checked;
          if (opts.refreshOnly) F.refresh();
          else F.render();
        }
      }),
      h("span", { class: "track" }),
      label && h("span", { class: "toggle-label" }, label)
    );
  }

  function segmented(obj, key, options, label) {
    return h(
      "div",
      { class: "seg", role: "group", "aria-label": label },
      options.map((o) =>
        h(
          "button",
          {
            type: "button",
            class: obj[key] === o.value ? "on" : "",
            "aria-pressed": String(obj[key] === o.value),
            onClick: () => {
              obj[key] = o.value;
              F.render();
            }
          },
          o.label
        )
      )
    );
  }

  const yesNo = (obj, key, label) => segmented(obj, key, [{ value: true, label: "Yes" }, { value: false, label: "No" }], label);

  function iconBtn(name, label, fn, extra) {
    extra = extra || {};
    return h(
      "button",
      { type: "button", class: "icon-btn" + (extra.danger ? " danger" : ""), "data-tip": label, "aria-label": label, disabled: extra.disabled, onClick: fn },
      icon(name)
    );
  }

  function removeBtn(label, fn, disabled) {
    return iconBtn("trash", label, () => {
      fn();
      F.render();
    }, { danger: true, disabled });
  }

  function addBtn(label, fn) {
    return h("button", { type: "button", class: "btn small", onClick: () => { fn(); F.render(); } }, icon("plus"), label);
  }

  function labelRow(label, tip) {
    return h("span", { class: "label-row" }, h("span", { class: "label" }, label), info(tip));
  }

  function field(label, control, tip, cls) {
    return h("div", { class: "field" + (cls ? " " + cls : "") }, labelRow(label, tip), control);
  }

  /** A number that is only written when switched on: holder = { on, value }. */
  function optionalField(label, holder, unitText, tip) {
    return h(
      "div",
      { class: "field" },
      h("span", { class: "label-row" }, toggle(holder, "on", label), info(tip)),
      holder.on && h("div", { class: "row" }, numOrVarInput(holder, "value", label), unitText && unit(unitText))
    );
  }

  /** Toggle row that reveals a body: holder = { on, … }. */
  function option(title, codeKey, holder, bodyFn, tip) {
    return h(
      "div",
      { class: "opt" },
      h("div", { class: "opt-head" }, h("span", { class: "label-row grow" }, toggle(holder, "on", title), info(tip)), h("span", { class: "code-key" }, codeKey)),
      holder.on && h("div", { class: "opt-body" }, bodyFn())
    );
  }

  /** Always-open row with a title, e.g. for event lists. */
  function block(title, codeKey, body, tip) {
    return h(
      "div",
      { class: "opt" },
      h("div", { class: "opt-head" }, h("span", { class: "label-row grow" }, h("span", { class: "label" }, title), info(tip)), h("span", { class: "code-key" }, codeKey)),
      h("div", { class: "opt-body" }, body)
    );
  }

  function section(id, title, bodyFn, meta, tip) {
    const collapsed = !!F.collapsed[id];
    const flip = () => {
      F.collapsed[id] = !collapsed;
      F.render();
    };
    return h(
      "section",
      { class: "section section--" + id + (collapsed ? " collapsed" : "") },
      h(
        "div",
        {
          class: "section-head",
          role: "button",
          tabindex: "0",
          "aria-expanded": String(!collapsed),
          onClick: flip,
          onKeydown: (e) => {
            if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
              e.preventDefault();
              flip();
            }
          }
        },
        h("span", { class: "chev" }, icon("chevron")),
        h("h2", null, title),
        info(tip),
        h("span", { class: "grow" }),
        meta
      ),
      !collapsed && h("div", { class: "section-body" }, bodyFn())
    );
  }

  /** Outline inputs whose key is used more than once (JSON keys must be unique). */
  function markDuplicates(items, inputs, getKey) {
    F.live(() => {
      const dups = J.duplicateKeys(items, getKey);
      items.forEach((it, i) => {
        const bad = dups.has(String(getKey(it) || "").trim());
        inputs[i].classList.toggle("invalid", bad);
        if (bad) inputs[i].setAttribute("data-tip", "This key is used twice");
        else inputs[i].removeAttribute("data-tip");
      });
    });
  }

  /** Postman-like JSON editor with Beautify and a validity badge.
      bodyStyle: the outer { } may be left out and Beautify drops them. */
  function jsonEditor(obj, key, opts) {
    opts = opts || {};
    const status = h("span", { class: "lozenge" });
    const ta = h("textarea", {
      class: "textarea code-input",
      placeholder: opts.placeholder,
      "aria-label": opts.label || "JSON",
      spellcheck: "false",
      value: obj[key] || "",
      onInput: (e) => {
        obj[key] = e.target.value;
        grow();
        F.refresh();
      },
      onKeydown: (e) => {
        // Tab indents; press Esc first to leave the field with Tab.
        if (e.key === "Tab" && !e.shiftKey && !e.ctrlKey && !e.altKey && !ta.dataset.escaped) {
          e.preventDefault();
          const { selectionStart: a, selectionEnd: b, value } = ta;
          ta.value = value.slice(0, a) + "  " + value.slice(b);
          ta.selectionStart = ta.selectionEnd = a + 2;
          ta.dispatchEvent(new Event("input"));
        }
        if (e.key === "Escape") ta.dataset.escaped = "1";
      },
      onBlur: () => delete ta.dataset.escaped
    });
    function grow() {
      ta.rows = Math.min(18, Math.max(opts.minRows || 3, (ta.value.match(/\n/g) || []).length + 2));
    }
    grow();
    F.live(() => {
      const empty = !String(obj[key] || "").trim();
      const res = J.parseLooseJson(obj[key]);
      status.className = "lozenge " + (empty ? "" : res.ok ? "success" : "warn");
      status.textContent = empty ? "Empty" : res.ok ? "Valid JSON" : "Invalid JSON";
      if (!empty && !res.ok) status.setAttribute("data-tip", res.error);
      else status.removeAttribute("data-tip");
    });
    const beautify = h(
      "button",
      {
        type: "button",
        class: "btn small",
        "data-tip": "Format with indentation",
        onClick: () => {
          const res = J.beautify(obj[key], opts.bodyStyle);
          if (!res.ok || res.text === undefined) return;
          obj[key] = res.text;
          F.render();
        }
      },
      "Beautify"
    );
    const tip = (opts.bodyStyle ? "The outer { } can be left out. " : "") + "Trailing commas are ignored. Tab indents; press Esc first to move on with Tab.";
    return h("div", { class: "raw-body" }, ta, h("div", { class: "box-row" }, beautify, status, info(tip)));
  }

  WF.ui.controls = {
    textInput, numberInput, numOrVarInput, selectInput, addSelect, toggle, segmented, yesNo, iconBtn, removeBtn, addBtn,
    labelRow, field, optionalField, option, block, section, markDuplicates, jsonEditor
  };
})(window.WF);
