/* App start: code pane, copy / download, workflow tabs (kept automatically), resizable panels,
   and wiring of the form, library, settings and tooltips. Packs hook in through WF.registry
   ("app.start"). */
(function (WF) {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const F = WF.ui.form;
  const T = () => WF.app.tabs;

  let currentText = "";

  /* ---------- small UI services ---------- */

  let toastTimer = null;
  function toast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 1800);
  }

  function openDialog(id) {
    const d = $(id);
    if (d.open) return;
    if (typeof d.showModal === "function") d.showModal();
    else d.setAttribute("open", "");
  }

  /** Every [data-close] button closes its dialog (Templates, Library, Settings). */
  function setupDialogs() {
    document.querySelectorAll("dialog [data-close]").forEach((b) => b.addEventListener("click", () => b.closest("dialog").close()));
  }

  function downloadFile(name, text) {
    const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const safeName = (s) => String(s || "workflow").replace(/[^\w.-]+/g, "_").slice(0, 60);

  /* ---------- code pane ---------- */

  function renderWarnings(warnings) {
    const items = (warnings.length ? warnings : ["No problems found."]).map((w) => {
      const li = document.createElement("li");
      li.textContent = w;
      return li;
    });
    $("warnings-list").replaceChildren(...items);
    const count = $("warnings-count");
    count.textContent = String(warnings.length);
    count.className = "lozenge " + (warnings.length ? "warn" : "success");
  }

  function onStateChange(s) {
    const res = WF.generator.toText(s);
    currentText = res.text;
    WF.highlight.render($("code"), res.text);
    renderWarnings(res.warnings);

    $("crumb-name").textContent = (s.meta.name || "Untitled") + " (#" + s.meta.id + ")";
    $("crumb-folder").textContent = WF.app.library.folderName(s.docFolder) || "Workflows";
    document.querySelectorAll("#mode-seg button").forEach((b) => {
      const on = b.dataset.mode === s.output.mode;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", String(on));
    });
    $("step-ten").checked = !!s.output.stepTen;
    $("post-key").checked = !!s.output.postKey;

    WF.app.history.record(s);
    T().changed(); // its tab (name, "not saved" mark), kept for next time
  }

  const recognised = (n) => (n === 1 ? "1 part saved as JSON is now recognised. Save to keep it." : n + " parts saved as JSON are now recognised. Save to keep them.");

  /** A workflow ready to open: normalized, with a uid. up: parts an older version kept as JSON are recognised now. */
  function prepare(s) {
    let st = WF.model.normalize(s);
    if (!st.docUid) st.docUid = WF.model.uid();
    const up = WF.importer.refresh(st);
    if (up) st = WF.model.normalize(up.state);
    return { state: st, up };
  }

  /** Open a workflow in a new tab. fresh: a new one, not in the Library yet. */
  function load(s, fresh) {
    const { state, up } = prepare(s);
    // a recognised part counts as a change, so it is saved into the Library
    T().open(state, { saved: up ? null : WF.app.history.snapshot(state), fresh });
    if (up) setTimeout(() => toast(recognised(up.fixed)), 50);
  }

  /** Open another workflow in a tab: "new" (template), "paste" or "open" (from the Library).
      One that is open already is shown; nothing is replaced or saved on the way. */
  async function replaceWith(state, how) {
    if (how === "open") {
      const there = T().findUid(state.docUid);
      if (there) {
        T().switchTo(there.id);
        return null;
      }
    }
    if (how === "new" || how === "paste") {
      state.docUid = WF.model.uid();
      state.docFolder = WF.app.library.currentFolder(); // saved into the folder chosen last
    }
    // a new workflow takes the last chosen "post" option; a pasted one keeps its own
    if (how === "new") state.output.postKey = !!WF.app.settings.settings.postKey;
    load(state, how === "new");
    return null;
  }

  /** A new workflow from the first template (at the start, or when the last tab is closed). */
  function newBlank() {
    const first = WF.templates.find((t) => t.id === "pick-drop-hmi").make();
    first.docUid = WF.model.uid();
    first.docFolder = WF.app.library.currentFolder();
    first.output.postKey = !!WF.app.settings.settings.postKey;
    load(first, true);
  }

  /** Workflows were moved to another folder in the Library (no folder: only refresh).
      which(state): the open workflows it is about (default: the one shown). */
  function moveOpen(folder, which) {
    if (folder !== undefined) {
      T().each((st, tab) => {
        if (!(which ? which(st) : tab === T().active())) return;
        const clean = !T().dirty(tab);
        st.docFolder = folder;
        if (clean) tab.saved = WF.app.history.snapshot(st);
      });
      T().render();
    }
    if (F.state) onStateChange(F.state);
  }

  function undoRedo(redo) {
    const done = redo ? WF.app.history.redo(F.state) : WF.app.history.undo(F.state);
    if (!done) toast(redo ? "Nothing to redo" : "Nothing to undo");
  }

  function updateUndoButtons() {
    $("btn-undo").disabled = !WF.app.history.canUndo();
    $("btn-redo").disabled = !WF.app.history.canRedo();
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(currentText);
    } catch (e) {
      const ta = document.createElement("textarea");
      ta.value = currentText;
      document.body.append(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    toast("Workflow copied to clipboard");
  }

  /* ---------- layout ---------- */

  function setupDivider() {
    const divider = $("divider");
    const form = $("form");
    divider.addEventListener("pointerdown", (e) => {
      divider.setPointerCapture(e.pointerId);
      divider.classList.add("dragging");
      const move = (ev) => (form.style.flexBasis = Math.min(75, Math.max(30, (ev.clientX / window.innerWidth) * 100)) + "%");
      const up = () => {
        divider.classList.remove("dragging");
        divider.removeEventListener("pointermove", move);
        divider.removeEventListener("pointerup", up);
      };
      divider.addEventListener("pointermove", move);
      divider.addEventListener("pointerup", up);
    });
  }

  function setupCodePane() {
    $("warnings-chev").append(WF.dom.icon("chevron"));
    $("btn-copy").prepend(WF.dom.icon("copy"));
    $("btn-download").append(WF.dom.icon("download"));
    $("btn-copy").addEventListener("click", copy);
    $("btn-download").addEventListener("click", () => downloadFile("workflow-" + safeName(F.state.meta.id) + "-" + safeName(F.state.meta.name) + ".json", currentText));
    document.querySelectorAll("#mode-seg button").forEach((b) =>
      b.addEventListener("click", () => {
        F.state.output.mode = b.dataset.mode;
        onStateChange(F.state);
      })
    );
    $("step-ten").addEventListener("change", (e) => {
      F.state.output.stepTen = e.target.checked;
      F.render();
    });
    $("post-key").addEventListener("change", (e) => {
      F.state.output.postKey = e.target.checked;
      WF.app.settings.settings.postKey = e.target.checked; // remembered for new workflows
      WF.app.settings.save();
      onStateChange(F.state);
    });
    const flipWarnings = () => $("warnings").classList.toggle("collapsed");
    $("warnings-head").addEventListener("click", flipWarnings);
    $("warnings-head").addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        flipWarnings();
      }
    });
  }

  /* ---------- start ---------- */

  async function start() {
    const version = WF.updater.currentVersion();
    $("app-version").textContent = version === "dev" ? "dev" : "v" + version;

    F.mount($("form"), onStateChange);
    F.onViewChange = (v) => {
      WF.app.settings.settings.view = v; // remembered for next time
      WF.app.settings.save();
    };
    WF.app.tooltips.setup($("tip"));
    setupDialogs();
    setupDivider();
    setupCodePane();
    WF.app.history.setup({ apply: (st) => F.setState(st), update: updateUndoButtons });
    await WF.app.library.setup({ getState: () => F.state, openUids: () => T().uids(), replaceWith, moveOpen, onSaved: (st) => T().markSaved(st), toast, openDialog, downloadFile });
    T().setup({
      form: F,
      history: WF.app.history,
      snapshot: WF.app.history.snapshot,
      prepare,
      save: () => WF.app.library.save(),
      folderName: (id) => WF.app.library.folderName(id),
      newBlank,
      openNew: () => $("btn-new").click(),
      openDialog
    });
    WF.app.settings.setup({ openDialog, onChange: () => F.render() });
    WF.app.paste.setup({ replaceWith, toast, openDialog });
    WF.app.netscan.setup({ toast, openDialog });

    $("btn-undo").append(WF.dom.icon("undo"));
    $("btn-redo").append(WF.dom.icon("redo"));
    $("btn-undo").addEventListener("click", () => undoRedo(false));
    $("btn-redo").addEventListener("click", () => undoRedo(true));

    document.addEventListener("keydown", (e) => {
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && key === "s") {
        e.preventDefault();
        WF.app.library.save();
      }
      // Inside a text field the browser's own undo applies to the typed text.
      const typing = e.target.closest && e.target.closest("input:not([type=checkbox]), textarea, select");
      if (mod && !typing && (key === "z" || key === "y")) {
        e.preventDefault();
        undoRedo(key === "y" || e.shiftKey);
      }
    });

    const settings = await WF.app.settings.load();
    F.view = settings.view === "simple" ? "simple" : "detailed";
    // Packs restore their own state from the settings before the first render.
    WF.registry.each("app.start", { settings, toast });

    // the tabs of the last session, with changes that were never saved
    const restored = await T().restore();
    if (!restored) newBlank();
    else if (restored.fixed) setTimeout(() => toast(recognised(restored.fixed)), 50);

    WF.app.settings.checkOnStart();
  }

  start();
})(window.WF);
