/* Open workflows as tabs under the top bar. Each tab keeps its own changes, undo steps and
   scroll position; all tabs are kept on this computer, so they are still there next time.
   Closing a tab with unsaved changes asks first (save, close without saving, cancel), and so
   does closing or reloading the page. New, Paste and Library open a tab; a workflow that is
   already open is shown instead of opened twice; an untouched new workflow is reused. */
(function (WF) {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const { h, icon } = WF.dom;
  const KEY = "tabs";
  const OLD_KEY = "draft"; // the one open workflow of older versions

  // ctx: { form, history, snapshot(state), prepare(state) -> { state, up }, save(), folderName(id), newBlank(), openNew(), openDialog(id), onSwitch() }
  let ctx = null;
  let tabs = []; // { id, state, saved (snapshot when last saved / loaded, or null), fresh, hist, scroll }
  let activeId = 0;
  let nextId = 1;
  let persistTimer = null;

  const active = () => tabs.find((t) => t.id === activeId) || null;
  const byId = (id) => tabs.find((t) => t.id === id) || null;
  const stateOf = (t) => (t.id === activeId && ctx.form.state ? ctx.form.state : t.state);
  const dirty = (t) => t.saved !== ctx.snapshot(stateOf(t));
  // a new workflow nobody changed yet: the next one opened takes its place
  const pristine = (t) => t.fresh && !dirty(t);

  /* ---------- keeping them ---------- */

  function persist(now) {
    clearTimeout(persistTimer);
    const write = () =>
      WF.storage.set(KEY, {
        active: Math.max(0, tabs.indexOf(active())),
        list: tabs.map((t) => ({ state: stateOf(t), clean: !dirty(t), fresh: !!t.fresh }))
      });
    if (now) return write();
    persistTimer = setTimeout(write, 400);
  }

  /** Tabs of the last session (or the draft of an older version). false: nothing to restore. */
  async function restore() {
    let data = await WF.storage.get(KEY, null);
    if (!data || !Array.isArray(data.list) || !data.list.length) {
      const draft = await WF.storage.get(OLD_KEY, null);
      if (!draft || !draft.meta || !Array.isArray(draft.actions)) return false;
      data = { active: 0, list: [{ state: draft, clean: false }] };
    }
    const lib = await WF.storage.get("library", []);
    const fixed = [];
    tabs = [];
    data.list.forEach((rec) => {
      if (!rec || !rec.state || !rec.state.meta || !Array.isArray(rec.state.actions)) return;
      const { state, up } = ctx.prepare(rec.state);
      // saved: as it is in the Library now; a workflow that is not there counts as saved only if it was
      const entry = (Array.isArray(lib) ? lib : []).find((x) => x.uid === state.docUid);
      let saved = entry ? ctx.snapshot(WF.model.normalize(entry.state)) : rec.clean ? ctx.snapshot(state) : null;
      if (up) {
        saved = null;
        fixed.push(up.fixed);
      }
      tabs.push({ id: nextId++, state, saved, fresh: !!rec.fresh && !entry, hist: null, scroll: 0 });
    });
    if (!tabs.length) return false;
    activate(tabs[Math.min(tabs.length - 1, Math.max(0, data.active | 0))]);
    WF.storage.remove(OLD_KEY);
    return { fixed: fixed.reduce((a, b) => a + b, 0) };
  }

  /* ---------- switching ---------- */

  // what is on screen goes back into its tab
  function stash() {
    const t = active();
    if (!t) return;
    t.state = ctx.form.state;
    t.hist = ctx.history.exportState();
    t.scroll = ctx.form.root ? ctx.form.root.scrollTop : 0;
  }

  function activate(t) {
    activeId = t.id;
    if (t.hist) ctx.history.importState(t.hist);
    else ctx.history.reset();
    ctx.form.setState(t.state);
    if (ctx.form.root) ctx.form.root.scrollTop = t.scroll || 0;
    render();
    persist();
    if (ctx.onSwitch) ctx.onSwitch();
  }

  function switchTo(id) {
    const t = byId(id);
    if (!t || id === activeId) return;
    stash();
    activate(t);
  }

  /** Open a workflow in a new tab (next to the open one). saved: its snapshot when it is saved
      as it is, else null. fresh: a new workflow (an untouched one is replaced by the next). */
  function open(state, opts) {
    const o = opts || {};
    const cur = active();
    stash();
    const t = { id: nextId++, state, saved: o.saved === undefined ? null : o.saved, fresh: !!o.fresh, hist: null, scroll: 0 };
    if (cur && pristine(cur)) tabs[tabs.indexOf(cur)] = t;
    else tabs.splice(cur ? tabs.indexOf(cur) + 1 : tabs.length, 0, t);
    activate(t);
    return t;
  }

  /** The tab that has this workflow open (by its uid), or null. */
  const findUid = (uid) => tabs.find((t) => stateOf(t).docUid === uid) || null;

  /* ---------- closing ---------- */

  let answer = null;
  /** Ask about a tab with unsaved changes: "save" | "discard" | "cancel". */
  function ask(t) {
    const st = stateOf(t);
    $("unsaved-text").textContent = "“" + (st.meta.name || "Untitled") + "” (#" + st.meta.id + ") has changes that are not saved in the Library.";
    return new Promise((resolve) => {
      answer = resolve;
      ctx.openDialog("dlg-unsaved");
      $("btn-unsaved-save").focus();
    });
  }
  function answered(what) {
    const r = answer;
    answer = null;
    if ($("dlg-unsaved").open) $("dlg-unsaved").close();
    if (r) r(what);
  }

  async function close(id) {
    const t = byId(id);
    if (!t) return false;
    if (dirty(t)) {
      switchTo(id); // so you see what you are asked about
      const what = await ask(t);
      if (what === "cancel") return false;
      if (what === "save") await ctx.save();
    }
    const i = tabs.indexOf(t);
    tabs.splice(i, 1);
    if (t.id === activeId) {
      activeId = 0;
      if (tabs.length) activate(tabs[Math.min(i, tabs.length - 1)]);
      else ctx.newBlank();
    } else {
      render();
      persist();
    }
    return true;
  }

  /* ---------- the strip ---------- */

  function tabEl(t) {
    const st = stateOf(t);
    const on = t.id === activeId;
    const isDirty = dirty(t);
    const folder = ctx.folderName(st.docFolder);
    const name = st.meta.name || "Untitled";
    return h(
      "div",
      {
        class: "wtab" + (on ? " on" : "") + (isDirty ? " dirty" : ""),
        role: "tab",
        tabindex: on ? "0" : "-1",
        "aria-selected": String(on),
        "data-tab": String(t.id),
        "data-tip": (folder ? folder + " / " : "") + name + " (#" + st.meta.id + ")" + (isDirty ? " (not saved)" : ""),
        onClick: () => switchTo(t.id),
        onAuxclick: (e) => {
          if (e.button === 1) {
            e.preventDefault();
            close(t.id);
          }
        },
        onKeydown: (e) => {
          if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
            const j = tabs.indexOf(t) + (e.key === "ArrowRight" ? 1 : -1);
            if (tabs[j]) {
              switchTo(tabs[j].id);
              const el = $("tabbar").querySelector('[data-tab="' + tabs[j].id + '"]');
              if (el) el.focus();
            }
          } else if (e.key === "Delete") close(t.id);
        }
      },
      h("span", { class: "wtab-id" }, "#" + st.meta.id),
      h("span", { class: "wtab-name" }, name),
      h(
        "button",
        {
          type: "button",
          class: "wtab-close",
          tabindex: "-1",
          "aria-label": "Close " + name,
          "data-tip": isDirty ? "Not saved. Close…" : "Close",
          onClick: (e) => {
            e.stopPropagation();
            close(t.id);
          }
        },
        h("span", { class: "wtab-dot", "aria-hidden": "true" }),
        h("span", { class: "wtab-x", "aria-hidden": "true" }, "✕")
      )
    );
  }

  function render() {
    const bar = $("tabbar");
    if (!bar) return;
    bar.replaceChildren(
      h("div", { class: "wtabs", role: "tablist", "aria-label": "Open workflows" }, tabs.map(tabEl)),
      h("button", { type: "button", class: "icon-btn wtab-add", "aria-label": "New workflow", "data-tip": "New workflow (in a new tab)", onClick: () => ctx.openNew() }, icon("plus"))
    );
    const on = bar.querySelector(".wtab.on");
    if (on && on.scrollIntoView) on.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  // after each change of the open workflow: only its own tab is drawn again
  function changed() {
    const t = active();
    if (!t) return;
    t.state = ctx.form.state;
    const el = $("tabbar") && $("tabbar").querySelector('[data-tab="' + t.id + '"]');
    if (el) el.replaceWith(tabEl(t));
    else render();
    persist();
  }

  /** The open workflow was saved. */
  function markSaved(state) {
    const t = active();
    if (!t) return;
    t.saved = ctx.snapshot(state);
    t.fresh = false;
    changed();
  }

  function setup(context) {
    ctx = context;
    $("btn-unsaved-save").addEventListener("click", () => answered("save"));
    $("btn-unsaved-discard").addEventListener("click", () => answered("discard"));
    $("btn-unsaved-cancel").addEventListener("click", () => answered("cancel"));
    $("dlg-unsaved").addEventListener("close", () => answered("cancel"));
    // closing or reloading the page with unsaved changes: the browser asks first
    window.addEventListener("beforeunload", (e) => {
      persist(true);
      if (tabs.some(dirty)) {
        e.preventDefault();
        e.returnValue = "";
      }
    });
  }

  WF.app = WF.app || {};
  WF.app.tabs = {
    setup,
    restore,
    open,
    close,
    switchTo,
    findUid,
    changed,
    markSaved,
    render,
    active,
    dirty: (t) => !!t && dirty(t),
    isDirty: () => !!active() && dirty(active()),
    anyDirty: () => tabs.some(dirty),
    /** fn(state, tab) for every open workflow. */
    each: (fn) => tabs.forEach((t) => fn(stateOf(t), t)),
    uids: () => new Set(tabs.map((t) => stateOf(t).docUid)),
    count: () => tabs.length
  };
})(window.WF);
